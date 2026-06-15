// ============================================================
// STEALTH / ANTI-DETECCION (v2 — más agresivo)
//
// Capas para que el bot parezca humano y NO sea baneado por WhatsApp:
//   - Typing presence (composing) con pausa de "lectura" previa
//   - Delay proporcional al largo del texto, jittered, mínimo realista (≥400ms)
//   - Rate limit por chat (humano: ~8 msg/min)
//   - Rate limit global (~20 msg/min)
//   - Cola serial por chat
//   - Read receipts probabilísticos muy bajos
//   - 🆕 Períodos AFK aleatorios (simula distracción/sueño)
//   - 🆕 Modo "Sleep" nocturno opcional (00:30 — 07:00 hora local del bot)
//   - 🆕 Panic Mode: si llega ban warning, drop a humano absoluto + sleep 4h
//   - 🆕 KeepAlive presencia jittered (no exactamente cada 55s)
//   - Dedupe entrantes por msg.key.id
//   - Resolucion automatica de LIDs a telefonos
// ============================================================

const { rewriteContentForMentions } = require('../utils/lidResolver')

const STEALTH = {
  // ── Delays de escritura ──
  baseDelayMs: 900,             // arranque mínimo antes de "composing" (era 120)
  perCharMs: 35,                // velocidad realista ~30-40 WPM (era 8)
  jitterMs: 500,                // ruido aleatorio (era 200)
  minDelayMs: 600,              // INHUMANO debajo de esto (era 60)
  maxDelayMs: 8000,             // máximo razonable que un humano "piensa" (era 2000)
  readingPauseMin: 500,         // 🆕 pausa para "leer" antes de empezar a escribir
  readingPauseMax: 2500,        // 🆕
  showTyping: true,

  // ── Rate limits ──
  rateLimitPerChat: 8,          // 8 msg/min por chat (era 20)
  rateLimitWindowMs: 60_000,
  globalRateLimit: 20,          // 20 msg/min global (era 45)
  globalWindowMs: 60_000,

  // ── Read receipts ──
  readReceiptProbability: 0.18, // 18% (era 35%) — humanos no leen todo al instante

  // ── 🆕 AFK aleatorio ──
  // Cada N min hay X% de chance de que el bot entre en AFK (silencio total) por T minutos.
  afkCheckIntervalMs: 5 * 60_000, // chequear cada 5 min
  afkProbability: 0.06,           // 6% chance por chequeo (≈1 vez cada 80 min)
  afkMinMs: 4 * 60_000,           // mín AFK 4 min
  afkMaxMs: 18 * 60_000,          // máx AFK 18 min

  // ── 🆕 Sleep nocturno ──
  // Si activado, entre las horas X y Y el bot responde DRAMATICAMENTE menos
  // (drop probability 95%) para parecer un usuario real durmiendo.
  sleepModeEnabled: true,
  sleepStartHour: 0,            // 00:30
  sleepStartMin: 30,
  sleepEndHour: 7,              // 07:00
  sleepEndMin: 0,
  sleepDropProbability: 0.92,   // 92% de mensajes se ignoran en sleep mode

  // ── 🆕 Panic mode ──
  panicUntilTs: 0,              // si > Date.now() → modo pánico activo
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

// ── Estado AFK actual ──
let afkUntil = 0
function isAfk() { return Date.now() < afkUntil }
function enterAfk(ms, reason = 'random') {
  afkUntil = Date.now() + ms
  console.log(`💤 STEALTH AFK ${Math.round(ms/1000)}s (${reason}) — bot silencioso hasta ${new Date(afkUntil).toLocaleTimeString('es-CO')}`)
}

// ── Sleep nocturno ──
function isSleepHour() {
  if (!STEALTH.sleepModeEnabled) return false
  const now = new Date()
  const hr = now.getHours()
  const mn = now.getMinutes()
  const curMins = hr * 60 + mn
  const startMins = STEALTH.sleepStartHour * 60 + STEALTH.sleepStartMin
  const endMins = STEALTH.sleepEndHour * 60 + STEALTH.sleepEndMin
  // Caso normal: start < end (mismo día)
  if (startMins < endMins) {
    return curMins >= startMins && curMins < endMins
  }
  // Caso cruza medianoche: start > end
  return curMins >= startMins || curMins < endMins
}

// ── Panic mode (drop 90% de mensajes + sleep prolongado) ──
function isPanicMode() { return Date.now() < STEALTH.panicUntilTs }
function enterPanicMode(durationMs = 4 * 60 * 60_000) {
  STEALTH.panicUntilTs = Date.now() + durationMs
  console.log(`🚨 STEALTH PANIC MODE activado por ${Math.round(durationMs/60000)} min`)
}
function exitPanicMode() {
  STEALTH.panicUntilTs = 0
  console.log('✅ STEALTH PANIC MODE desactivado manualmente')
}

// ── 🆕 Decide si DEBE saltar el envío ──
// (Sleep mode + panic mode + AFK ya gestionado por gate)
// Si el content tiene `__bypassStealth: true`, NUNCA se dropea (respuestas
// críticas: /panic, /afk, /stealthstatus, /botoff, /boton, errores, etc.)
function shouldDropMessage(content) {
  if (content && content.__bypassStealth === true) return { drop: false }
  // AFK total: bloquea TODO
  if (isAfk()) return { drop: true, reason: 'afk' }
  // Panic: drop 90%
  if (isPanicMode() && Math.random() < 0.9) return { drop: true, reason: 'panic' }
  // Sleep nocturno: drop 92%
  if (isSleepHour() && Math.random() < STEALTH.sleepDropProbability) return { drop: true, reason: 'sleep-hour' }
  return { drop: false }
}

function humanDelayFor(text = '') {
  const len = typeof text === 'string' ? text.length : 0
  // En sleep mode, los delays son MÁS largos (simula somnolencia)
  const sleepMultiplier = isSleepHour() ? 1.8 : 1
  let d = STEALTH.baseDelayMs + len * STEALTH.perCharMs
  d += (Math.random() * 2 - 1) * STEALTH.jitterMs
  d *= sleepMultiplier
  return Math.max(STEALTH.minDelayMs, Math.min(STEALTH.maxDelayMs, Math.round(d)))
}

function readingPause() {
  return STEALTH.readingPauseMin + Math.floor(Math.random() * (STEALTH.readingPauseMax - STEALTH.readingPauseMin))
}

// Rate limiter GLOBAL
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

// Rate limiter por chat
const chatSendHistory = new Map()
async function rateLimitGate(jid) {
  if (!jid) return
  await globalRateLimitGate()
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

// Cola serial por chat
const chatSendQueue = new Map()
function enqueuePerChat(jid, fn) {
  const prev = chatSendQueue.get(jid) || Promise.resolve()
  const next = prev.catch(() => {}).then(fn)
  chatSendQueue.set(jid, next.finally(() => {
    if (chatSendQueue.get(jid) === next) chatSendQueue.delete(jid)
  }))
  return next
}

// Dedupe de mensajes entrantes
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

// Limpieza de texto invisible/whitespace.
function cleanTextForEmptyCheck(text) {
  if (typeof text !== 'string') return ''
  return text
    .replace(/[​-‏‪-‮⁠-⁯︀-️﻿]/g, '')
    .replace(/[  -   　]/g, ' ')
    .replace(/[ --]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// Buffer de últimos 100 mensajes outgoing — debug.
const outgoingHistory = []
function pushOutgoingHistory(entry) {
  outgoingHistory.push({ ts: Date.now(), ...entry })
  if (outgoingHistory.length > 100) outgoingHistory.shift()
}
function getOutgoingHistory(jidFilter = null, limit = 30) {
  let h = outgoingHistory
  if (jidFilter) h = h.filter(e => e.jid === jidFilter)
  return h.slice(-limit)
}

// 🆕 Scheduler de AFK — corre indefinidamente
// Tiene grace period: NO entra en AFK durante los primeros 20 min de arranque
// (para que el dueño tenga ventana de hacer pruebas / mandar /panic /afk).
let afkSchedulerStarted = false
let afkSchedulerStartedAt = 0
const AFK_GRACE_MS = 20 * 60 * 1000 // 20 min
function startAfkScheduler() {
  if (afkSchedulerStarted) return
  afkSchedulerStarted = true
  afkSchedulerStartedAt = Date.now()
  setInterval(() => {
    // Grace period: no AFK los primeros 20 min
    if (Date.now() - afkSchedulerStartedAt < AFK_GRACE_MS) return
    if (isAfk()) return
    if (Math.random() < STEALTH.afkProbability) {
      const dur = STEALTH.afkMinMs + Math.floor(Math.random() * (STEALTH.afkMaxMs - STEALTH.afkMinMs))
      enterAfk(dur, 'random distraction')
    }
  }, STEALTH.afkCheckIntervalMs)
  console.log(`💤 STEALTH AFK scheduler iniciado (grace ${AFK_GRACE_MS/60000}min, después c/${STEALTH.afkCheckIntervalMs/1000}s, ${(STEALTH.afkProbability*100).toFixed(0)}% chance)`)
}

// 🆕 Cancela AFK actual — útil cuando Ache manda /panic o /afk para responder
function cancelAfk() {
  if (afkUntil > Date.now()) {
    console.log(`💤 STEALTH AFK cancelado (estaba hasta ${new Date(afkUntil).toLocaleTimeString('es-CO')})`)
  }
  afkUntil = 0
}

function applyStealth(sock, opts = {}) {
  const orig = sock.sendMessage.bind(sock)
  const isGifDisabled = typeof opts.isGifDisabled === 'function' ? opts.isGifDisabled : () => false

  // Inicia el AFK scheduler una sola vez por proceso
  startAfkScheduler()

  sock.sendMessage = function (jid, content, options) {
    // 1) Filtros de empty/inválido (igual que antes)
    if (content && typeof content === 'object' && 'text' in content) {
      const t = content.text
      if (t == null) {
        console.log('⚠️ EMPTY-BLOCK[text=null/undefined] jid=' + (jid || '?').slice(-15))
        return Promise.resolve(null)
      }
      if (typeof t === 'string') {
        const cleaned = cleanTextForEmptyCheck(t)
        if (!cleaned) {
          console.log(`⚠️ EMPTY-BLOCK[empty/whitespace] jid=${(jid || '?').slice(-15)} raw="${t.slice(0,60).replace(/\n/g, '\\n')}" len=${t.length}`)
          return Promise.resolve(null)
        }
        if (cleaned.length <= 3 && !/[\w]/u.test(cleaned) && !/\p{Emoji}/u.test(cleaned)) {
          console.log(`⚠️ EMPTY-BLOCK[solo-simbolos] cleaned="${cleaned}" jid=${(jid || '?').slice(-15)}`)
          return Promise.resolve(null)
        }
        if (/^(undefined|null|\[object Object\]|NaN)$/i.test(cleaned)) {
          console.log(`⚠️ EMPTY-BLOCK[stringify-accidental] cleaned="${cleaned}" jid=${(jid || '?').slice(-15)}`)
          return Promise.resolve(null)
        }
      }
    }

    if (content && typeof content === 'object') {
      const VISIBLE_KEYS = ['text', 'image', 'video', 'audio', 'sticker', 'document',
        'react', 'poll', 'location', 'contacts', 'delete', 'forward',
        'buttons', 'templateButtons', 'listMessage', 'edit', 'caption']
      const hasAnyVisible = VISIBLE_KEYS.some(k => k in content && content[k] != null)
      if (!hasAnyVisible) {
        console.log('⚠️ EMPTY-BLOCK[no-visible-keys] keys=' + Object.keys(content).join(','))
        return Promise.resolve(null)
      }
    }

    if (content && typeof content === 'object') {
      const MEDIA_KEYS = ['image', 'video', 'audio', 'sticker', 'document']
      for (const k of MEDIA_KEYS) {
        if (!(k in content)) continue
        const val = content[k]
        if (val == null) continue
        if (Buffer.isBuffer(val)) {
          if (val.length < 100) {
            console.log(`⚠️ EMPTY-BLOCK[media-buffer-tiny] key=${k} size=${val.length}`)
            return Promise.resolve(null)
          }
        }
        if (typeof val === 'object' && 'url' in val) {
          if (!val.url || (typeof val.url === 'string' && !val.url.trim())) {
            console.log(`⚠️ EMPTY-BLOCK[media-url-empty] key=${k}`)
            return Promise.resolve(null)
          }
        }
        if (typeof val === 'object' && typeof val.length === 'number' && val.length === 0) {
          console.log(`⚠️ EMPTY-BLOCK[media-length-0] key=${k}`)
          return Promise.resolve(null)
        }
      }
    }

    // 1.5) Filtro de GIFs si el grupo tiene gifsDisabled
    if (content && typeof content === 'object' && content.gifPlayback === true && isGifDisabled(jid)) {
      const fallbackText = content.caption || content.text || ''
      if (fallbackText) {
        return orig(jid, { text: String(fallbackText), mentions: content.mentions || [] }, options)
      }
      console.log('⚠️ sendMessage bloqueado: GIF en grupo con /gifsoff')
      return Promise.resolve(null)
    }

    // 🆕 2) DROP por AFK / sleep / panic
    // Excepción: reacciones, deletes y polls SIEMPRE permitidos (de bajo riesgo)
    const isReaction = !!content?.react
    const isDelete   = !!content?.delete
    const isPoll     = !!content?.poll
    if (!isReaction && !isDelete) {
      const dropCheck = shouldDropMessage(content)
      if (dropCheck.drop) {
        console.log(`🤫 STEALTH DROP[${dropCheck.reason}] jid=${(jid||'?').slice(-15)}`)
        return Promise.resolve(null)
      }
    }
    // Limpiar la flag antes de enviar a Baileys (no debe ir en el wire)
    if (content && content.__bypassStealth) delete content.__bypassStealth

    // Resolucion de LIDs en mentions y texto
    content = rewriteContentForMentions(content)

    const skipTyping = isReaction || isDelete || isPoll

    return enqueuePerChat(jid, async () => {
      try {
        const textForTiming = (content?.text || content?.caption || '').toString()
        const delayMs = humanDelayFor(textForTiming)

        await rateLimitGate(jid)

        if (skipTyping) {
          await sleep(50 + Math.floor(Math.random() * 150))
        } else if (STEALTH.showTyping && textForTiming) {
          // 🆕 Pausa de "lectura" antes de empezar a escribir
          const readMs = readingPause()
          await sleep(readMs)
          try { await sock.sendPresenceUpdate('composing', jid) } catch {}
          // El typing debe durar lo proporcional al largo, no instantáneo
          await sleep(Math.min(delayMs, 6500))
          try { await sock.sendPresenceUpdate('paused', jid) } catch {}
        } else {
          // No-text: una pausa más larga (no instantáneo como antes)
          await sleep(400 + Math.floor(Math.random() * 800))
        }

        // Re-check FINAL antes del send real
        if (content && typeof content === 'object' && typeof content.text === 'string') {
          const finalCleaned = cleanTextForEmptyCheck(content.text)
          if (!finalCleaned) {
            console.log(`⚠️ EMPTY-BLOCK[FINAL-pre-send] text="${content.text.slice(0,40)}" jid=${(jid||'?').slice(-15)}`)
            return null
          }
        }
        // 📤 TRACE outgoing
        try {
          const keys = Object.keys(content || {}).filter(k => content[k] != null)
          const preview = content?.text
            ? `text="${String(content.text).slice(0,40).replace(/\n/g, ' ')}"`
            : content?.caption
              ? `caption="${String(content.caption).slice(0,40)}"`
              : `keys=[${keys.slice(0,4).join(',')}]`
          if (jid?.includes('@g.us')) console.log(`📤 OUT [${jid.slice(-15)}] ${preview}`)
          pushOutgoingHistory({
            jid: jid?.slice(-20) || '?',
            preview,
            keys,
            textLen: typeof content?.text === 'string' ? content.text.length : 0,
            captionLen: typeof content?.caption === 'string' ? content.caption.length : 0,
          })
        } catch {}
        return await orig(jid, content, options)
      } catch (err) {
        console.log('Error en sendMessage stealth:', err?.message)
        try { return await orig(jid, content, options) }
        catch (err2) { console.log('Fallback send tambien fallo:', err2?.message); return null }
      }
    })
  }

  // Read receipts probabilisticos (más bajos que antes)
  sock.ev.on('messages.upsert', ({ messages }) => {
    if (!STEALTH.showTyping) return
    for (const m of messages || []) {
      if (!m.key || m.key.fromMe) continue
      // En sleep mode / AFK, NUNCA leemos (parece offline)
      if (isAfk() || isSleepHour()) continue
      if (Math.random() < STEALTH.readReceiptProbability) {
        // Pequeño delay antes de marcar como leído (no instantáneo)
        setTimeout(() => sock.readMessages([m.key]).catch(() => {}), 800 + Math.floor(Math.random() * 2500))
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
  cleanTextForEmptyCheck,
  getOutgoingHistory,
  isAfk,
  isSleepHour,
  isPanicMode,
  enterPanicMode,
  exitPanicMode,
  enterAfk,
  cancelAfk,
}
