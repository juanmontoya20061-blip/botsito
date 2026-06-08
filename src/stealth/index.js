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
  baseDelayMs: 120,         // un poco más lento para parecer humano
  perCharMs: 8,             // ≈ 150 wpm — velocidad humana normal
  jitterMs: 200,
  minDelayMs: 60,
  maxDelayMs: 2000,         // hasta 2s para mensajes largos
  showTyping: true,
  rateLimitPerChat: 20,     // máx 20 msg/min por chat
  rateLimitWindowMs: 60_000,
  globalRateLimit: 45,      // máx 45 msg/min GLOBAL (todos los chats)
  globalWindowMs: 60_000,
  readReceiptProbability: 0.35,  // un poco menos agresivo
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

function humanDelayFor(text = '') {
  const len = typeof text === 'string' ? text.length : 0
  let d = STEALTH.baseDelayMs + len * STEALTH.perCharMs
  d += (Math.random() * 2 - 1) * STEALTH.jitterMs
  return Math.max(STEALTH.minDelayMs, Math.min(STEALTH.maxDelayMs, Math.round(d)))
}

// ── Rate limiter GLOBAL (anti-ban) ──
let globalSendHistory = []
async function globalRateLimitGate() {
  const now = Date.now()
  globalSendHistory = globalSendHistory.filter(t => now - t < STEALTH.globalWindowMs)
  if (globalSendHistory.length >= STEALTH.globalRateLimit) {
    const waitMs = STEALTH.globalWindowMs - (now - globalSendHistory[0]) + 100
    console.log(`⚠️ STEALTH GLOBAL rate-limit: ${globalSendHistory.length} msgs/min, esperando ${waitMs}ms`)
    await sleep(waitMs)
  }
  globalSendHistory.push(Date.now())
}

// ── Rate limiter por chat ──
const chatSendHistory = new Map()
async function rateLimitGate(jid) {
  if (!jid) return
  // Primero verificar límite global
  await globalRateLimitGate()
  // Luego límite por chat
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
    // 1) Filtros sincrónicos: text vacío o solo símbolos sin sentido
    if (content && typeof content === 'object' && 'text' in content) {
      const t = content.text
      if (t == null) {
        console.log('⚠️ sendMessage bloqueado: text null/undefined', new Error().stack?.split('\n').slice(1,4).join(' | '))
        return Promise.resolve(null)
      }
      if (typeof t === 'string') {
        const cleaned = t
          .replace(/[​-‍﻿]/g, '')  // chars invisibles
          .replace(/^[\s ]+|[\s ]+$/g, '')  // whitespace incluido nbsp
        if (!cleaned) {
          console.log(`⚠️ sendMessage bloqueado: text vacío/whitespace ("${t.slice(0,30)}")`, new Error().stack?.split('\n').slice(1,4).join(' | '))
          return Promise.resolve(null)
        }
        // Bloquear si solo tiene 1-3 caracteres no alfanuméricos (ej. ".", "..", "·")
        if (cleaned.length <= 3 && !/[\w]/u.test(cleaned)) {
          console.log(`⚠️ sendMessage bloqueado: solo símbolos ("${cleaned}")`)
          return Promise.resolve(null)
        }
      }
    }

    // 1.1) Bloquear si NO hay ningún tipo de contenido visible
    // (ej: solo mentions sin texto/imagen/audio)
    if (content && typeof content === 'object') {
      const VISIBLE_KEYS = ['text', 'image', 'video', 'audio', 'sticker', 'document',
        'react', 'poll', 'location', 'contacts', 'delete', 'forward',
        'buttons', 'templateButtons', 'listMessage', 'edit', 'caption']
      const hasAnyVisible = VISIBLE_KEYS.some(k => k in content && content[k] != null)
      if (!hasAnyVisible) {
        console.log('⚠️ sendMessage bloqueado: sin contenido visible. Keys:', Object.keys(content).join(','))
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
          await sleep(20 + Math.floor(Math.random() * 60))
        } else if (STEALTH.showTyping && textForTiming) {
          try { await sock.sendPresenceUpdate('composing', jid) } catch {}
          await sleep(Math.min(delayMs, 900))
          try { await sock.sendPresenceUpdate('paused', jid) } catch {}
        } else {
          await sleep(100 + Math.floor(Math.random() * 200))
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
