// ============================================================
// STEALTH / ANTI-DETECCIÓN
// Hace que el bot parezca humano para que WhatsApp no banee.
//   - Typing presence (composing) antes de cada mensaje de texto
//   - Delay jittered proporcional al largo del texto (≈ velocidad humana)
//   - Rate limit por chat (max N msg/min)
//   - Cola serial por chat (nunca dos sends simultáneos al mismo jid)
//   - Read receipts probabilísticos
//   - Dedupe de mensajes entrantes por msg.key.id
//   - Resolución automática de LIDs a teléfonos en mentions+text
// ============================================================

const { rewriteContentForMentions } = require('../utils/lidResolver')

const STEALTH = {
  // Delays bajados: más rápido, sigue siendo "humano" pero menos tedioso.
  baseDelayMs: 150,        // antes 350
  perCharMs: 12,           // antes 28 — velocidad de escritura ≈ 100 wpm
  jitterMs: 250,           // antes 600
  minDelayMs: 80,          // antes 250
  maxDelayMs: 2200,        // antes 4500
  showTyping: true,        // sigue mostrando "escribiendo..."
  rateLimitPerChat: 25,    // antes 20 — un poco más permisivo
  rateLimitWindowMs: 60_000,
  readReceiptProbability: 0.55,
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

function humanDelayFor(text = '') {
  const len = typeof text === 'string' ? text.length : 0
  let d = STEALTH.baseDelayMs + len * STEALTH.perCharMs
  d += (Math.random() * 2 - 1) * STEALTH.jitterMs
  return Math.max(STEALTH.minDelayMs, Math.min(STEALTH.maxDelayMs, Math.round(d)))
}

// ── Rate limiter por chat ──
const chatSendHistory = new Map()
async function rateLimitGate(jid) {
  if (!jid) return
  const now = Date.now()
  const hist = (chatSendHistory.get(jid) || []).filter(t => now - t < STEALTH.rateLimitWindowMs)
  if (hist.length >= STEALTH.rateLimitPerChat) {
    const waitMs = STEALTH.rateLimitWindowMs - (now - hist[0]) + 50
    console.log(`STEALTH rate-limit en ${jid}: esperando ${waitMs}ms`)
    await sleep(waitMs)
  }
  const hist2 = (chatSendHistory.get(jid) || []).filter(t => Date.now() - t < STEALTH.rateLimitWindowMs)
  hist2.push(Date.now())
  chatSendHistory.set(jid, hist2)
}

// ── Cola serial por chat ──
const chatSendQueue = new Map()
function enqueuePerChat(jid, fn) {
  const prev = chatSendQueue.get(jid) || Promise.resolve()
  const next = prev.catch(() => {}).then(fn)
  chatSendQueue.set(jid, next.finally(() => {
    if (chatSendQueue.get(jid) === next) chatSendQueue.delete(jid)
  }))
  return next
}

// ── Dedupe de mensajes entrantes ──
const processedMessages = new Map()
const PROCESSED_TTL_MS = 120 * 1000
function alreadyProcessed(msgId) {
  if (!msgId) return false
  const now = Date.now()
  if (processedMessages.size > 500) {
    for (const [k, ts] of processedMessages) {
      if (now - ts > PROCESSED_TTL_MS) processedMessages.delete(k)
    }
  }
  if (processedMessages.has(msgId)) return true
  processedMessages.set(msgId, now)
  return false
}

/**
 * Aplica anti-detección a un socket de Baileys.
 * Reemplaza sock.sendMessage por una versión con typing+delay+rate-limit.
 * Devuelve la función original por si la necesitas en bypass.
 *
 * @param {Object} sock - socket Baileys
 * @param {Object} opts
 * @param {(jid: string) => boolean} [opts.isGifDisabled] - callback para bloquear GIFs en grupos donde el setting está OFF
 */
function applyStealth(sock, opts = {}) {
  const orig = sock.sendMessage.bind(sock)
  const isGifDisabled = typeof opts.isGifDisabled === 'function' ? opts.isGifDisabled : () => false

  sock.sendMessage = function (jid, content, options) {
    // 1) Filtros sincrónicos: text vacío
    if (content && typeof content === 'object' && 'text' in content) {
      const t = content.text
      if (t == null || (typeof t === 'string' && !t.trim())) {
        console.log('⚠️ sendMessage bloqueado: text vacío')
        return Promise.resolve(null)
      }
    }

    // 1.5) Filtro de GIFs si el grupo tiene gifsDisabled
    // Cualquier video con gifPlayback=true es un GIF — lo convertimos a texto (caption)
    if (content && typeof content === 'object' && content.gifPlayback === true && isGifDisabled(jid)) {
      const fallbackText = content.caption || content.text || ''
      if (fallbackText) {
        return orig(jid, { text: String(fallbackText), mentions: content.mentions || [] }, options)
      }
      console.log('⚠️ sendMessage bloqueado: GIF en grupo con /gifsoff')
      return Promise.resolve(null)
    }

    // Resolución de LIDs en mentions y texto (Bug 9)
    // Convierte @62543783579866 (LID) → @573106013616 (teléfono)
    // tanto en el array de mentions como en el texto/caption.
    content = rewriteContentForMentions(content)

    const isReaction = !!content?.react
    const isDelete   = !!content?.delete
    const isPoll     = !!content?.poll
    const skipTyping = isReaction || isDelete || isPoll

    return enqueuePerChat(jid, async () => {
      try {
        const textForTiming = (content?.text || content?.caption || '').toString()
        const delayMs = humanDelayFor(textForTiming)

        await rateLimitGate(jid)

        if (skipTyping) {
          // Reacciones/deletes: pequeño delay 40-150ms
          await sleep(40 + Math.floor(Math.random() * 110))
        } else if (STEALTH.showTyping && textForTiming) {
          try { await sock.sendPresenceUpdate('composing', jid) } catch {}
          await sleep(Math.min(delayMs, 1800)) // antes 3500
          try { await sock.sendPresenceUpdate('paused', jid) } catch {}
        } else {
          // Media sin caption: delay corto 200-500ms
          await sleep(200 + Math.floor(Math.random() * 300))
        }

        return await orig(jid, content, options)
      } catch (err) {
        console.log('Error en sendMessage stealth:', err?.message)
        try { return await orig(jid, content, options) }
        catch (err2) { console.log('Fallback send también falló:', err2?.message); return null }
      }
    })
  }

  // Read receipts probabilísticos
  sock.ev.on('messages.upsert', ({ messages }) => {
    if (!STEALTH.showTyping) return
    for (const m of messages || []) {
      if (!m.key || m.key.fromMe) continue
      if (Math.random() < STEALTH.readReceiptProbability) {
        sock.readMessages([m.key]).catch(() => {})
      }
    }
  })

  return orig
}

module.exports = {
  STEALTH,
  applyStealth,
  alreadyProcessed,
  humanDelayFor,
  sleep,
}
