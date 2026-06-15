require('dotenv').config()

// ============================================================
// 🛑 KILL SWITCH — Para apagar el bot de WhatsApp en Railway
// Setear WHATSAPP_BOT_DISABLED=true en Railway → el bot sale de inmediato
// (útil cuando WhatsApp manda warnings y querés mantener apagada la cuenta)
// ============================================================
if (process.env.WHATSAPP_BOT_DISABLED === 'true' || process.env.WHATSAPP_BOT_DISABLED === '1') {
  console.log('🛑 ===========================================')
  console.log('🛑 WhatsApp bot DISABLED via WHATSAPP_BOT_DISABLED env var')
  console.log('🛑 Para reactivar: poné WHATSAPP_BOT_DISABLED=false en Railway')
  console.log('🛑 ===========================================')
  // Mantener proceso vivo para que Railway no lo restart-loop
  setInterval(() => {}, 1 << 30)
  return
}

// ============================================================
//  BOTSITO V4 — index.js (entry point)
//
//  Estructura del proyecto (en progreso de adopción):
//    src/stealth/       Anti-detección de WhatsApp (typing, delays, rate-limit)
//    src/utils/jid.js   Helpers de JID, LIDs, admin detection
//    src/utils/random.js  pick, pickFresh
//    src/utils/time.js  parseDurationMs, todayKey, sleep
//    src/commands/registry.js  COMMAND_GIFS, KNOWN_COMMANDS, parseCommand
//    src/data/storage.js  load/save de archivos JSON
//
//  Fase 1 ✅ Bugs críticos + anti-detección
//  Fase 2 🔄 Reorganización (módulos creados, integración incremental)
//  Fase 3 ⏳ Features nuevas (Tempban, Deeproast, Ache shield, etc)
// ============================================================

const lastGifUsed = new Map()
const lastGifUrlUsed = new Map()  // anti-repetición de URL de GIF por categoría
const lastGifFilePicked = new Map()  // anti-repetición de archivo por categoría

const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  downloadContentFromMessage,
  areJidsSameUser,
  jidNormalizedUser,
  Browsers,
} = require('@whiskeysockets/baileys')
const qrcode = require('qrcode-terminal')
const pino = require('pino')
const axios = require('axios')
const YTDlpWrap = require('yt-dlp-wrap').default
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path
const sharp = require('sharp')
const { spawn } = require('child_process')
const { AsyncLocalStorage } = require('async_hooks')
const fsSync = require('fs')
const fs = require('fs/promises')
const os = require('os')
const path = require('path')
// Cliente Groq centralizado en src/services/groq.js
const { groq, chatWithFallback: groqChatWithFallback } = require('./src/services/groq')

// ── silenciar ruido de Baileys ──────────────────────────────
const originalConsole = {
  log: console.log.bind(console),
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  debug: console.debug.bind(console),
}
function shouldSilenceBaileysNoise(args) {
  const text = args.map(a => String(a?.stack || a?.message || a || '')).join(' ')
  return text.includes('Removing old closed session') ||
    text.includes('Closing session:') || text.includes('SessionEntry') ||
    text.includes('Bad MAC') || text.includes('Session error:') ||
    text.includes('Failed to decrypt message with any known session') ||
    text.includes('Decrypted message with closed session') ||
    text.includes('Closing open session in favor of incoming prekey bundle')
}
;['log','info','warn','error','debug'].forEach(m => {
  console[m] = (...args) => { if (!shouldSilenceBaileysNoise(args)) originalConsole[m](...args) }
})

console.log('Iniciando Botsito v2...')

// ── CONFIG ──────────────────────────────────────────────────
const CONFIG = {
  prefix: '/',
  prefixes: ['/'],
  botName: 'Botsito',
ownerNumber: '62543783579866',
  fastMode: false,
  processOldMessages: false,
  processAppendCommands: true,
  // Grupos: por defecto TODOS deshabilitados. Solo se activan con /autorizargrupo (Ache).
  // La lista de _legacyHardcodedGroups se migra automáticamente a authorized:true al arrancar
  // para no romper los grupos que ya estaban activos.
  allowedGroupJids: [],
  priorityGroupNames: [],
  _legacyHardcodedGroups: ['120363428932271880@g.us','120363408911410896@g.us','120363426224779563@g.us','120363426386164722@g.us','120363426039529201@g.us','120363325088052013@g.us','120363049304053172@g.us','120363427937244740@g.us','120363408584058648@g.us','120363406268924439@g.us','120363424802370930@g.us','120363410483212715@g.us','120363426724214053@g.us','120363408277704672@g.us','120363410002438781@g.us','120363407924096297@g.us','120363406493762111@g.us','120363428742232363@g.us','120363406975398936@g.us','120363418607928286@g.us','120363425192343628@g.us'],
  onlyPriorityGroups: true,
  debugMessageEvents: false,
  maxMessageAgeMs: 10 * 60 * 1000,
  gifApiTimeoutMs: 1500,
  mediaDownloadTimeoutMs: 5000,
  gifCacheTtlMs: 12 * 60 * 60 * 1000,
  gifWarmupCategories: ['bienvenida', 'salida', 'menu', 'ping', 'happy', 'kiss', 'hug', 'dance', 'smug', 'tickle'],
  sendMediaTimeoutMs: 14000,
  // Nuevas features
  narratorEnabled: new Map(),    // groupJid -> boolean
  judgeEnabled: new Map(),       // groupJid -> boolean
  animeNarratorPhrasePool: 6,    // cuantas frases se guardan en historial para no repetir
  antiSpamGlobal: false,         // ON aplica anti-spam en TODOS los grupos prioritarios
}

// ── PATHS ───────────────────────────────────────────────────
const YTDLP_PATH = path.join(__dirname, 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
const GIF_CACHE_DIR = path.join(__dirname, '.cache', 'gifs')
// El candado va en tmp (siempre escribible, incluso con usuario no-root en Docker)
const INSTANCE_LOCK_FILE = path.join(os.tmpdir(), 'botsito-wa.lock')
const DATA_DIR = path.join(__dirname, '.data')
const KARMA_FILE = path.join(DATA_DIR, 'karma.json')
const MARRIAGES_FILE = path.join(DATA_DIR, 'marriages.json')
const USER_MEMORY_FILE = path.join(DATA_DIR, 'users.json')
const GROUP_STATE_FILE = path.join(DATA_DIR, 'group_state.json')

// ── CONSTANTES ──────────────────────────────────────────────
const WARN_LIMIT = 3
const GROUP_CACHE_TTL = 10 * 60 * 1000

// ── ESTADOS EN MEMORIA ──────────────────────────────────────
const warnings = new Map()
const recentlyKicked = new Set()
const recentKickActors = new Map()
// ACHE_NUMBER, ACHE_NUMBERS, isAcheJid, ACHE_HOSTILE_COMMANDS → src/constants/ache.js
// PERSONALITY_PRESETS → src/constants/personalities.js

// Lista corta de los comandos más útiles para que Groq sepa qué sugerir.
// NO inventar otros — si el usuario pide algo que no está aquí, responder normal.
// Se rota entre varios sets para no recomendar siempre lo mismo.
const COMMAND_HINT_SETS = [
  [
    '🎵 /play [canción] — música como nota de voz',
    '🖼️ /imagen [prompt] — genera imagen IA',
    '🔥 /roast @user — roast',
    '💞 /ship @a @b — compatibilidad',
    '🧠 /resumen [6h|12h|24h] — resumen del grupo',
    '🎮 /trivia — trivia de conocimiento',
    '👤 /perfil — tu perfil completo',
    '🎙️ /voz [texto] — TTS',
  ],
  [
    '🖼️ /s — convertir foto en sticker',
    '🔥 /deeproast @user nuclear — roast brutal IA',
    '💞 /simular @user — imitar estilo de alguien',
    '🧠 /analizar @user — analizar personalidad',
    '🎮 /ahorcado — juego del ahorcado',
    '📊 /borrados — ver mensajes borrados',
    '😂 /chiste — chiste random',
    '👀 /reto — reto para el grupo',
  ],
  [
    '🎵 /play [canción] — descarga música como audio',
    '📊 /borrados — ver mensajes borrados del grupo',
    '🔥 /roastbattle @user — batalla de roasts',
    '🧠 /prediccion — predicción IA',
    '🎮 /ppt [piedra/papel/tijera] — juego',
    '🎲 /mision — misión diaria',
    '😂 /fact — dato curioso',
    '👤 /karma — tu karma',
  ],
  [
    '🖼️ /sticker @user — sticker de foto perfil',
    '💞 /pareja — pareja random del grupo',
    '🧠 /historia — historia colaborativa',
    '🎮 /adivina — adivina el número',
    '👀 /verdad — verdad random',
    '😂 /horoscopo [signo] — horóscopo del día',
    '🎙️ /transcribir — audio a texto',
    '👤 /topactivos — ranking de actividad',
  ],
]
function getCommandHints() {
  const set = COMMAND_HINT_SETS[Math.floor(Math.random() * COMMAND_HINT_SETS.length)]
  return `\nCOMANDOS VÁLIDOS DEL BOT (NUNCA INVENTES OTROS, estos son solo ALGUNOS ejemplos):\n${set.join('\n')}\nOtros: /play /imagen /s /roast /deeproast /ship /perfil /karma /trivia /ahorcado /ppt /8ball /dado /moneda /mision /chiste /fact /consejo /frase /reto /verdad /piropo\nSI EL USUARIO PIDE ALGO QUE NO ESTÁ EN TU LISTA: dile que no existe y propón uno parecido. NUNCA inventes /comandos.`
}

// Limpia LIDs/JIDs internos que no deben llegar al prompt de la IA
function sanitizeForAI(text) {
  if (!text) return text
  return text
    .replace(/\d{10,20}@(lid|s\.whatsapp\.net)/g, '') // quitar JIDs crudos
    .replace(/\(JID\s*[^)]*\)/gi, '')                  // quitar "(JID xxx)"
    // NOTE: ya NO quitamos @\d+ porque ahora se usan para menciones legítimas.
    // Si la IA usa @número, lo dejamos pasar para que post-process lo convierta en mention real.
    .replace(/\s{2,}/g, ' ')                           // limpiar espacios dobles
}

// Extrae todas las menciones @número de un texto y devuelve los JIDs correspondientes.
// También sanitiza @números que NO estén en la lista de válidos para evitar leak de IDs.
// validNumbers: Set de strings de dígitos válidos (teléfonos del grupo).
function processMentionsInText(text, validNumbers = null) {
  if (!text) return { text, mentions: [] }
  const mentions = new Set()
  let cleaned = String(text)

  // Patrón: @ seguido de 7 a 20 dígitos
  cleaned = cleaned.replace(/@(\d{7,20})/g, (match, num) => {
    if (validNumbers && !validNumbers.has(num)) {
      // No está en la lista — quitar la mención
      return ''
    }
    mentions.add(`${num}@s.whatsapp.net`)
    return `@${num}`
  })

  // Limpiar espacios dobles que pudieron quedar
  cleaned = cleaned.replace(/\s{2,}/g, ' ').replace(/\s+([.,;!?])/g, '$1').trim()
  return { text: cleaned, mentions: Array.from(mentions) }
}

// Devuelve Set de números válidos del grupo (admins + miembros) para validar menciones de la IA
function getGroupValidMentionNumbers(meta) {
  const nums = new Set()
  if (!meta?.participants) return nums
  for (const p of meta.participants) {
    const num = getMentionNumber(p)
    if (num) nums.add(num)
  }
  return nums
}

// ============================================================
// BÚSQUEDA WEB (Wikipedia + DuckDuckGo) — gratis, sin API key
// ============================================================

// Cache para no buscar lo mismo varias veces (10 min)
const webSearchCache = new Map()
const WEB_CACHE_TTL = 10 * 60 * 1000

// Memoria de canciones enviadas por /play: msgId → { title, query, ts }
// Cuando alguien hace reply a un audio enviado por /play y pregunta con !,
// el bot sabe exactamente qué canción es (no tiene que transcribirla).
const sentPlaySongs = new Map()

// Sender → timestamp. Cuando el usuario pide un comando + "en audio", se marca aquí.
// Comandos que generan texto IA (roast, deeproast, chiste, etc.) revisan este map
// y convierten el resultado a audio si está activo.
const audioPendingPerSender = new Map()

// Pending state para '/qué opinas de mí' — esperando confirmación de modo
// userJid → { ts, askedAt }
const selfOpinionPending = new Map()
const SELF_OPINION_TTL_MS = 90_000 // 90s para responder

// Timers de shit test (userJid → setTimeout reference)
const shitTestTimers = new Map()
const SHIT_TEST_TIMEOUT_MS = 2 * 60 * 1000 // 2 minutos

// Metadata de sesiones de shit test en memoria.
// userJid → { testMsgId, groupJid, interrupted (bool) }
// Necesario para saber si:
//   - La respuesta es un reply a la pregunta del bot → SIEMPRE evaluar
//   - Nadie habló entre la pregunta y la respuesta → evaluar
//   - Otro user habló o ejecutó comando → marcar como interrupted, requerir reply
const shitTestMeta = new Map()
function markAudioPending(senderJid) {
  if (!senderJid) return
  audioPendingPerSender.set(senderJid, Date.now())
  setTimeout(() => audioPendingPerSender.delete(senderJid), 60_000) // 1 min TTL
}
function consumeAudioPending(senderJid) {
  if (!senderJid) return false
  const ts = audioPendingPerSender.get(senderJid)
  if (!ts || Date.now() - ts > 60_000) return false
  audioPendingPerSender.delete(senderJid)
  return true
}

// Si el sender pidió audio, convierte el texto a TTS y lo envía como voice note.
// Devuelve true si se envió como audio, false si no (el caller debe enviar texto normal).
// `ttsText` puede ser distinto a `fullText` (ej: omitir headers tipo "🔥 ROAST DE @").
async function maybeSendAsAudio(sock, from, sender, ttsText, sendOpts = {}) {
  if (!consumeAudioPending(safeNormalizeJid(sender))) return false
  try {
    // Limpiar emojis y markdown del texto para TTS (no se leen bonito)
    const cleanForTTS = String(ttsText || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')  // emojis
      .replace(/\*([^*]+)\*/g, '$1')                              // bold
      .replace(/_([^_]+)_/g, '$1')                                // italic
      .replace(/`([^`]+)`/g, '$1')                                // code
      .replace(/\s+/g, ' ')
      .trim()
    if (!cleanForTTS || cleanForTTS.length < 2) return false
    const audioBuf = await textToSpeech(cleanForTTS)
    if (!audioBuf || audioBuf.length < 1000) return false
    await sock.sendMessage(from, {
      audio: audioBuf,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true,
      ...sendOpts,
    }, sendOptions())
    return true
  } catch (e) {
    console.log('Error maybeSendAsAudio:', e.message)
    return false
  }
}

// User-Agent requerido por Wikipedia (regla de su API)
const WEB_HEADERS = {
  'User-Agent': 'BotsitoV4/1.0 (https://github.com/ache/botsito-v4; ache@bot.local) axios/1.x',
  'Accept': 'application/json',
}

async function searchWikipedia(query, lang = 'es') {
  try {
    const cacheKey = `wiki:${lang}:${query.toLowerCase()}`
    const cached = webSearchCache.get(cacheKey)
    if (cached && Date.now() - cached.ts < WEB_CACHE_TTL) return cached.data

    // 1) Intentar resumen directo (si el título coincide exacto)
    const directUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query)}`
    try {
      const r = await axios.get(directUrl, { timeout: 8000, validateStatus: () => true, headers: WEB_HEADERS })
      if (r.status === 200 && r.data?.extract && r.data.type !== 'disambiguation') {
        const data = { title: r.data.title, extract: r.data.extract, url: r.data.content_urls?.desktop?.page }
        webSearchCache.set(cacheKey, { data, ts: Date.now() })
        return data
      }
    } catch {}

    // 2) Buscar el título más relevante y obtener su resumen
    const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=1&origin=*`
    const sr = await axios.get(searchUrl, { timeout: 8000, headers: WEB_HEADERS })
    const first = sr.data?.query?.search?.[0]
    if (!first) {
      // Fallback: si era español y no encontró, probar en inglés
      if (lang === 'es') return await searchWikipedia(query, 'en')
      return null
    }
    const summaryUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(first.title)}`
    const s = await axios.get(summaryUrl, { timeout: 8000, validateStatus: () => true, headers: WEB_HEADERS })
    if (s.status === 200 && s.data?.extract) {
      const data = { title: s.data.title, extract: s.data.extract, url: s.data.content_urls?.desktop?.page }
      webSearchCache.set(cacheKey, { data, ts: Date.now() })
      return data
    }
    return null
  } catch (e) {
    console.log('Error Wikipedia:', e.message)
    return null
  }
}

async function searchDuckDuckGo(query) {
  try {
    const cacheKey = `ddg:${query.toLowerCase()}`
    const cached = webSearchCache.get(cacheKey)
    if (cached && Date.now() - cached.ts < WEB_CACHE_TTL) return cached.data

    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`
    const r = await axios.get(url, { timeout: 8000, headers: WEB_HEADERS })
    const d = r.data
    let text = d?.AbstractText || d?.Answer || ''
    if (!text && d?.RelatedTopics?.length) {
      text = d.RelatedTopics[0]?.Text || ''
    }
    if (!text) return null
    const data = { text: text.slice(0, 600), source: d.AbstractSource || 'DuckDuckGo', url: d.AbstractURL || d.RelatedTopics?.[0]?.FirstURL }
    webSearchCache.set(cacheKey, { data, ts: Date.now() })
    return data
  } catch (e) {
    return null
  }
}

// ============================================================
// PDF SUMMARIZER (pdf-parse + LLM)
// ============================================================
async function extractPdfText(buffer) {
  try {
    // pdf-parse v2.x usa API de clase PDFParse
    const { PDFParse } = require('pdf-parse')
    const parser = new PDFParse({ data: buffer })
    const result = await parser.getText()
    return {
      text: result?.text || '',
      pages: result?.pages?.length || result?.numPages || 0,
      info: result?.info || {},
    }
  } catch (e) {
    console.log('Error pdf-parse:', e.message?.slice(0, 200))
    return null
  }
}

// ============================================================
// YOUTUBE SUMMARIZER (youtube-transcript + LLM)
// ============================================================
function extractYoutubeId(text) {
  if (!text) return null
  const t = String(text)
  // youtube.com/watch?v=ID, youtu.be/ID, shorts/ID, embed/ID
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/.*[?&]v=([a-zA-Z0-9_-]{11})/,
  ]
  for (const re of patterns) {
    const m = t.match(re)
    if (m && m[1]) return m[1]
  }
  return null
}

async function getYoutubeTranscript(videoId) {
  try {
    const { YoutubeTranscript } = require('youtube-transcript')
    // Intentar primero en español
    let segments
    try {
      segments = await YoutubeTranscript.fetchTranscript(videoId, { lang: 'es' })
    } catch {
      // Fallback a inglés o automático
      try {
        segments = await YoutubeTranscript.fetchTranscript(videoId, { lang: 'en' })
      } catch {
        segments = await YoutubeTranscript.fetchTranscript(videoId)
      }
    }
    if (!segments || !segments.length) return null
    // Concatenar el texto y decodificar entities HTML
    const text = segments.map(s => s.text).join(' ')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
      .replace(/\s{2,}/g, ' ').trim()
    return { text, segmentCount: segments.length }
  } catch (e) {
    console.log('Error YouTube transcript:', e.message?.slice(0, 150))
    return null
  }
}

// Detecta si el mensaje sugiere "procesar/analizar/opinar" sobre algo.
// LÓGICA SIMPLE:
//   Con contexto (PDF/YouTube): casi CUALQUIER palabra (excepto saludos puros)
//   Sin contexto: solo verbos explícitos
function extractSummarizeQuery(text, hasQuotedDocument, hasQuotedText, youtubeUrl) {
  if (!text) {
    // Sin texto pero con contexto → asumir resumen
    if (youtubeUrl) return { mode: 'youtube', url: youtubeUrl }
    if (hasQuotedDocument) return { mode: 'pdf' }
    return null
  }
  const t = String(text).toLowerCase().trim()
    .replace(/\bq\b/gi, 'qué')
    .replace(/\bk\b/gi, 'que')
    .replace(/\bxq\b/gi, 'porque')

  const hasContext = hasQuotedDocument || youtubeUrl

  if (hasContext) {
    // Con contexto, solo descartar si es CLARAMENTE chat casual
    const isJustChatter = /^(?:hola|holi|holis|buenas|buenos\s+d[ií]as|buenas\s+(?:tardes|noches)|saludos|hey|ey|oye|jajaja+|jeje+|xd+|lol|si|no|ok|okey|listo|dale|gracias|grax|chao|adi[oó]s|nada|ya|bien|mal|tal\s+vez|claro|exacto|obvio)[!.?¿¡]?$/i.test(t)
    if (isJustChatter) return null
    // Cualquier otra cosa → procesar
    if (youtubeUrl) return { mode: 'youtube', url: youtubeUrl }
    if (hasQuotedDocument) return { mode: 'pdf' }
  }

  // SIN contexto: solo verbos explícitos
  const askingStrict = /(?:res[uú]meme|res[uú]me|resumir|res[uú]men|sint[eé]tiza|sint[eé]tizar|qu[eé]\s+dice|qu[eé]\s+ves|de\s+qu[eé]\s+(?:trata|va|habla)|abrev[ií]ame|expl[ií]came|l[eé]elo|anal[ií]zalo|examina|interpreta)/i.test(t)
  if (askingStrict) {
    if (hasQuotedText) return { mode: 'text' }
  }
  return null
}

// ============================================================
// NOVEDADES (lista de features recientes — actualizar al agregar funciones)
// ============================================================
// Las más recientes ARRIBA. Mantener máx 15 para que el mensaje sea legible.
const RECENT_FEATURES = [
  { fecha: '2026-06-10', emoji: '🔍', titulo: '/analizarperfil [URL TikTok/IG] [modo] — Vision AI analiza tu perfil (alfa/diversion/tristeza/profundo/filosofia)' },
  { fecha: '2026-06-10', emoji: '🎬', titulo: 'Opinar sobre videos TikTok/IG con ! — "qué opinas de este video [link]" + audio mencionando al bot' },
  { fecha: '2026-06-10', emoji: '🎵', titulo: 'TikTok slideshow ahora envía las fotos + la música de fondo al final' },
  { fecha: '2026-06-10', emoji: '🌎', titulo: 'Detección automática de país y género — la IA habla en tu vibe local (argentino, mexicano, etc.) y concuerda género' },
  { fecha: '2026-06-10', emoji: '✂️', titulo: 'Respuestas más cortas por default — pide "más" o "extiende" para que se explaye' },
  { fecha: '2026-06-10', emoji: '💭', titulo: '/motivacion [tema] — Frase random o IA personalizada según país y género' },
  { fecha: '2026-06-10', emoji: '👶', titulo: '/coger ahora puede generar hijos random (40% chance). Se guardan en tu perfil para ver con /family' },
  { fecha: '2026-06-10', emoji: '🔇', titulo: '/bienvenidas on/off · /despedidas on/off — Desactivar anuncios por grupo (también vía !)' },
  { fecha: '2026-06-10', emoji: '🎯', titulo: '/shitest — Juego de tests sociales. 320+ situaciones, niveles 1-5, IA califica 1-10. Sube nivel con nota ≥8. También en ! y audio.' },
  { fecha: '2026-06-10', emoji: '📸', titulo: 'Bot manda su foto de perfil cuando se la piden ("mándame tu foto", también en audio).' },
  { fecha: '2026-06-10', emoji: '🔒', titulo: '/saveinfo (solo Ache): inyectar info de cualquier user o grupo en la DB. El bot la usa como conocimiento propio.' },
  { fecha: '2026-06-10', emoji: '🎨', titulo: 'Stickers mejorados: foto LLENA el sticker (no quedan chiquitas con borde) + metadata Botsito V4 / autor.' },
  { fecha: '2026-06-10', emoji: '👤', titulo: '/quien ahora SIEMPRE muestra el username (no el número). Si nunca habló, sí muestra el número.' },
  { fecha: '2026-06-09', emoji: '📚', titulo: 'PDF Q&A con RAG: /indexar (reply a PDF) + /preguntar X. Cita páginas exactas. También vía ! y audio.' },
  { fecha: '2026-06-09', emoji: '🎨', titulo: '/landing [descripción] genera HTML+CSS+JS completo como ZIP descargable. También vía ! y audio.' },
  { fecha: '2026-06-09', emoji: '🛡️', titulo: 'Moderación visual con IA: /modnsfw /modgore /moddrogas /modarmas con niveles off/warn/delete/kick' },
  { fecha: '2026-06-09', emoji: '🎙️', titulo: 'Audio mención al bot ahora pasa por TODO el flujo ! — reply a PDF/foto/audio/link, descarga, Q&A, etc.' },
  { fecha: '2026-06-09', emoji: '👮', titulo: '/admindelete on/off anuncia cuando un admin borra mensaje de otro (separado de /antidelete)' },
  { fecha: '2026-06-09', emoji: '🧠', titulo: 'Base de datos: el bot recuerda cada mensaje (texto y audio) de cada usuario en todos los grupos.' },
  { fecha: '2026-06-09', emoji: '📊', titulo: 'Estadísticas profundas (/miperfil): palabras top, hora pico, vibra, emojis favoritos, top interacciones' },
  { fecha: '2026-06-09', emoji: '🌙', titulo: 'Resumen automático diario a las 23:00 del grupo (admin: /resumendiario on|off|test)' },
  { fecha: '2026-06-09', emoji: '🤝', titulo: 'Bienvenida personalizada: si te conozco de otro grupo, te saludo distinto' },
  { fecha: '2026-06-09', emoji: '📸', titulo: 'Carruseles de fotos de TikTok / IG (slideshow completo)' },
  { fecha: '2026-06-09', emoji: '🎬', titulo: 'Descarga en formato específico: pide "en mp3" o "en mp4"' },
  { fecha: '2026-06-09', emoji: '🎙️', titulo: 'Respuestas en audio: pide "en audio" a roast, chiste, frase, etc' },
  { fecha: '2026-06-09', emoji: '📥', titulo: 'Descargar de YouTube por link directo' },
  { fecha: '2026-06-09', emoji: '🛡️', titulo: 'Detector de links peligrosos (auto + /verificar)' },
  { fecha: '2026-06-09', emoji: '⚡', titulo: 'Speedtest del bot (/speedtest)' },
  { fecha: '2026-06-09', emoji: '🧠', titulo: 'Code review — reply a código + qué hace' },
  { fecha: '2026-06-09', emoji: '🌐', titulo: 'Resumen de cualquier página web' },
  { fecha: '2026-06-09', emoji: '📥', titulo: 'Descargas de TikTok, IG, Twitter, FB, Reddit, Twitch' },
  { fecha: '2026-06-08', emoji: '👁️', titulo: 'Analizar fotos/videos de una sola vez' },
  { fecha: '2026-06-08', emoji: '📱', titulo: 'Opinar sobre estados de WhatsApp mencionados' },
  { fecha: '2026-06-08', emoji: '📄', titulo: 'Resumen de PDFs (reply al doc)' },
  { fecha: '2026-06-08', emoji: '🎥', titulo: 'Resumen de videos de YouTube' },
  { fecha: '2026-06-08', emoji: '🧮', titulo: 'Matemáticas avanzadas (derivadas, integrales, sqrt, etc)' },
  { fecha: '2026-06-08', emoji: '🌐', titulo: 'Traducciones a 24 idiomas + audio en idioma destino' },
  { fecha: '2026-06-08', emoji: '⚽', titulo: 'Fútbol en tiempo real (vivo, próximos, resultados)' },
  { fecha: '2026-06-08', emoji: '🌤️', titulo: 'Clima de cualquier ciudad' },
  { fecha: '2026-06-08', emoji: '📸', titulo: 'Opinar sobre fotos de perfil (incluso en reply)' },
]

function detectarPreguntaNovedades(text) {
  if (!text) return false
  const t = String(text).toLowerCase().trim()
    .replace(/\bq\b/gi, 'qué').replace(/\bk\b/gi, 'que')

  // Patrones múltiples
  const patterns = [
    // "qué [hay] nuevo / nuevas"
    /\bqu[eé]\s+(?:hay\s+(?:de\s+)?(?:nuevo|nuevas?)|(?:cosa|cosas|funciones?|features?|opciones?|features?)\s+(?:nuevas?|recientes?))\b/i,
    // "qué te agregaron / añadieron / metieron / implementaron"
    /\bte\s+(?:agregaron|a[nñ]adieron|implementaron|metieron|pusieron|incluyeron|integraron)\b/i,
    // "novedades", "cambios", "changelog"
    /\b(?:novedades?|changelog)\b/i,
    /\bcambios?\s+(?:recientes?|[uú]ltimos?|nuevos?)\b/i,
    // "qué sabes / puedes hacer ahora / de nuevo / nuevo"
    /\b(?:sabes|puedes)\s+hacer\s+(?:ahora|de\s+nuevo|nuevo)\b/i,
    // "cuáles son las / tus nuevas / últimas / recientes"
    /\bcu[aá]les?\s+son\s+(?:las|tus)\s+(?:nuevas?|[uú]ltimas?|recientes?)\b/i,
    // "qué cosas nuevas / qué tienes nuevo"
    /\bqu[eé]\s+(?:tienes|hay)\s+(?:nuevo|nuevas?)\b/i,
    // "qué nuevas funciones tienes"
    /\bqu[eé]\s+nuevas?\s+(?:funciones?|features?|cosas?|opciones?|cambios?)\s+(?:tienes|hay)\b/i,
  ]
  return patterns.some(re => re.test(t))
}

function formatRecentFeatures(limit = 10) {
  const list = RECENT_FEATURES.slice(0, limit)
  const lines = list.map(f => `${f.emoji} ${f.titulo}`)
  return `🎉 *Mis novedades más recientes:*\n\n${lines.join('\n')}\n\n_¿Quieres saber más de alguna? Solo pregúntame por nombre._`
}

// ============================================================
// DESCARGADOR UNIVERSAL (TikTok, IG, Twitter, FB, Reddit, Twitch)
// ============================================================
// Detecta URL de plataforma social en el texto
// includeYoutube=true incluye YouTube (para cuando piden descargar)
function extractSocialUrl(text, includeYoutube = false) {
  if (!text) return null
  const t = String(text)
  const patterns = [
    // TikTok
    { re: /(https?:\/\/(?:www\.|vm\.|vt\.)?tiktok\.com\/[^\s]+)/i, platform: 'TikTok' },
    // Instagram (reels, posts, tv)
    { re: /(https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|reels|tv|stories)\/[^\s]+)/i, platform: 'Instagram' },
    // Twitter/X
    { re: /(https?:\/\/(?:www\.|mobile\.)?(?:twitter|x)\.com\/[^\/\s]+\/status\/\d+[^\s]*)/i, platform: 'Twitter/X' },
    // Facebook
    { re: /(https?:\/\/(?:www\.|m\.|web\.)?facebook\.com\/(?:watch|reel|share|[^\/\s]+\/videos|[^\/\s]+\/posts)\/[^\s]+)/i, platform: 'Facebook' },
    { re: /(https?:\/\/fb\.watch\/[^\s]+)/i, platform: 'Facebook' },
    // Reddit
    { re: /(https?:\/\/(?:www\.|old\.|new\.)?reddit\.com\/r\/[^\/\s]+\/(?:comments|s)\/[^\s]+)/i, platform: 'Reddit' },
    { re: /(https?:\/\/v\.redd\.it\/[^\s]+)/i, platform: 'Reddit' },
    // Twitch clips
    { re: /(https?:\/\/(?:www\.|clips\.)?twitch\.tv\/(?:[^\/\s]+\/clip\/|videos\/)[^\s]+)/i, platform: 'Twitch' },
    { re: /(https?:\/\/clips\.twitch\.tv\/[^\s]+)/i, platform: 'Twitch' },
  ]
  // YouTube solo si lo piden explícitamente (para flujo de descarga directa)
  if (includeYoutube) {
    patterns.unshift(
      { re: /(https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?v=[a-zA-Z0-9_-]+[^\s]*)/i, platform: 'YouTube' },
      { re: /(https?:\/\/youtu\.be\/[a-zA-Z0-9_-]+[^\s]*)/i, platform: 'YouTube' },
      { re: /(https?:\/\/(?:www\.)?youtube\.com\/shorts\/[a-zA-Z0-9_-]+[^\s]*)/i, platform: 'YouTube Shorts' },
    )
  }
  for (const { re, platform } of patterns) {
    const m = t.match(re)
    if (m) return { url: m[1], platform }
  }
  return null
}

// Detecta si el usuario pidió descargar algo (muy permisivo si hay URL social)
function wantsDownload(text, hasSocialUrl) {
  if (!text) return hasSocialUrl // sin texto + URL → asumir descarga
  const t = String(text).toLowerCase().trim()
    .replace(/\bq\b/gi, 'qué').replace(/\bk\b/gi, 'que')
  if (hasSocialUrl) {
    // Con URL: solo descartar si es saludo o respuesta corta
    const isJustChatter = /^(?:hola|hey|jajaja+|xd+|si|no|ok|gracias|chao|claro|mira\s+esto)?[!.?¿¡]?$/i.test(t.replace(hasSocialUrl, '').trim())
    if (isJustChatter && t.includes(hasSocialUrl)) return true
    // Cualquier mensaje conteniendo la URL → descargar
    return true
  }
  // Sin URL: solo verbos claros
  return /\b(?:desc[aá]rg(?:[aá]|[aá]me|[aá]lo|ueme|uelo|[aá]r|uele|[aá]rme|uenme)?|b[aá]j(?:[aá]|[aá]me|[aá]lo|[aá]r)?|gu[aá]rd(?:[aá]|[aá]me|[aá]lo|[aá]r)?|sav[ae]?(?:me)?|d[oó]wnload)\b/i.test(t)
}

// ════════════════════════════════════════════════════════════
// ANÁLISIS DE PERFILES TIKTOK / INSTAGRAM
// ════════════════════════════════════════════════════════════

// Detecta URL de PERFIL (no de video específico). Sanitiza query params
// (ej. ?igsh=... rompe yt-dlp).
function detectProfileUrl(text) {
  if (!text) return null
  const t = String(text)
  // TikTok profile: tiktok.com/@username (sin /video/)
  const tt = t.match(/https?:\/\/(?:www\.|vm\.|vt\.)?tiktok\.com\/@([a-zA-Z0-9._]+)/i)
  if (tt && !t.includes('/video/')) {
    return { platform: 'TikTok', url: `https://www.tiktok.com/@${tt[1]}`, username: tt[1] }
  }
  // Instagram profile: instagram.com/username (sin /p/ /reel/ /tv/)
  const ig = t.match(/https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9._]+)/i)
  if (ig && !/\/(?:p|reel|reels|tv|stories|explore|accounts)\//.test(t)) {
    return { platform: 'Instagram', url: `https://www.instagram.com/${ig[1]}/`, username: ig[1] }
  }
  return null
}

// Detector de modo de análisis (alfa | diversion | tristeza | profundo | filosofia)
function detectAnalysisMode(text) {
  if (!text) return 'alfa'
  const t = String(text).toLowerCase()
  if (/\b(?:diversi[oó]n|divertido|fiesta|party|happy|gracioso|chistoso|fun)\b/i.test(t)) return 'diversion'
  if (/\b(?:triste|tristeza|melanco|sad|depresivo|emotivo|sentimental)\b/i.test(t)) return 'tristeza'
  if (/\b(?:profundo|profundas|psicol[oó]gico|deep|filosofic|reflexion|introspectivo)\b/i.test(t)) return 'profundo'
  if (/\b(?:filosof[ií]a|filos[oó]fico|metafisic|existencial)\b/i.test(t)) return 'filosofia'
  return 'alfa' // default
}

const ANALYSIS_MODE_PROMPTS = {
  alfa: `Eres un coach masculino brutal y honesto. Analizas perfiles de redes sociales para determinar qué tan "alfa/cool/confiado" se ve el sujeto.

REGLAS PARA SUMAR PUNTOS:
+ Actividades cool: deportes, gym, motos, viajes, aire libre
+ Boxeo, MMA, peleas, deportes de contacto
+ Salidas con amigos en grupo (no necesidad de atención)
+ Fotos con UNA pareja (estable) suman
+ Fotos del trabajo, profesión, dinero ganado bien
+ Estilo cuidado, postura segura, expresión confiada
+ Outfits buenos pero no exagerados

REGLAS PARA RESTAR PUNTOS:
- Fotos triste, llorando, deprimido en cama
- Múltiples chicas distintas (necesidad de atención)
- Fotos a la moda exagerada, intentando demasiado
- Selfies excesivos sin contexto
- Memes baratos, contenido sin valor
- Bailes feminizados, contenido vacío

Califica 0-10. Sé directo y constructivo.`,

  diversion: `Eres un coach divertido. Analizas el perfil para determinar qué tan FUN/divertido se ve el sujeto. Buscas: fiestas, viajes, amigos, sonrisas, momentos espontáneos, humor. Califica 0-10 y sé liviano, con humor.`,

  tristeza: `Eres un coach empático. Analizas si el perfil muestra tristeza, melancolía o estados emocionales bajos. NO juzgas, observas: poses tristes, frases existenciales, fotos solitarias. Califica el nivel emocional 0-10 (alto = más oscuro). Sé respetuoso.`,

  profundo: `Eres un coach psicológico. Analizas el perfil para detectar profundidad: contenido reflexivo, lecturas, citas filosóficas, fotos introspectivas, ausencia de superficialidad. Califica la profundidad 0-10. Tono serio y reflexivo.`,

  filosofia: `Eres un filósofo callejero. Analizas el perfil con lente filosófico: ¿busca trascendencia? ¿es superficial? ¿qué proyecta del ser? Cita autores si aplica (Nietzsche, Camus, Sartre, etc.). Tono profundo. Califica 0-10.`,
}

// Descarga la FOTO DE PERFIL (avatar) del usuario.
// Estrategia:
//   1) yt-dlp con --write-info-json (TikTok suele funcionar)
//   2) FALLBACK: scrapear HTML público y parsear og:image (funciona para IG/TikTok)
async function downloadProfilePicture(profileUrl) {
  // Headers de browser real para no ser bloqueado por IG/TikTok
  const browserHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
    'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
  }

  // ── Estrategia 1: yt-dlp info JSON ──
  try {
    const ytDlp = await ensureYtDlp()
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-pic-'))
    try {
      const baseFlags = [
        '--no-check-certificates', '--no-warnings', '--socket-timeout', '20',
        '--user-agent', browserHeaders['User-Agent'],
        '--skip-download', '--playlist-end', '1',
        '--write-info-json',
        '-o', path.join(dir, 'info'),
      ]
      await ytDlp.execPromise([profileUrl, ...baseFlags], { windowsHide: true, maxBuffer: 1024 * 1024 * 4 })
      const files = await fs.readdir(dir)
      const jsonFile = files.find(f => /\.info\.json$/i.test(f))
      if (jsonFile) {
        const info = JSON.parse(await fs.readFile(path.join(dir, jsonFile), 'utf8'))
        const picUrl = info.uploader_thumbnail || info.channel_thumbnail || info.thumbnail_url
                     || (Array.isArray(info.thumbnails) && info.thumbnails.find(t => t.id === 'avatar' || t.id === 'avatar_thumb')?.url)
        if (picUrl) {
          const res = await axios.get(picUrl, { responseType: 'arraybuffer', timeout: 15000, headers: browserHeaders })
          if (res.data && res.data.byteLength > 1000) {
            console.log(`[profile-pic] yt-dlp OK (${res.data.byteLength}B)`)
            return Buffer.from(res.data)
          }
        }
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    }
  } catch (e) {
    console.log('[profile-pic] yt-dlp falló:', e.message?.slice(0, 100))
  }

  // ── Estrategia 2: scrapear HTML público + og:image ──
  try {
    const htmlRes = await axios.get(profileUrl, {
      timeout: 12000,
      headers: browserHeaders,
      maxRedirects: 5,
      validateStatus: s => s < 500,
    })
    const html = String(htmlRes.data || '')
    // Buscar og:image (foto de perfil cuando es perfil)
    const ogMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
                 || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)
    let picUrl = ogMatch?.[1]
    // Fallback: IG embeds JSON con "profile_pic_url"
    if (!picUrl) {
      const igMatch = html.match(/"profile_pic_url(?:_hd)?":"([^"]+)"/i)
      if (igMatch?.[1]) picUrl = igMatch[1].replace(/\\u0026/g, '&').replace(/\\\//g, '/')
    }
    if (!picUrl) {
      console.log('[profile-pic] HTML scraping: og:image/profile_pic_url no encontrado')
      return null
    }
    const picRes = await axios.get(picUrl, { responseType: 'arraybuffer', timeout: 15000, headers: browserHeaders })
    if (picRes.data && picRes.data.byteLength > 1000) {
      console.log(`[profile-pic] HTML scraping OK (${picRes.data.byteLength}B)`)
      return Buffer.from(picRes.data)
    }
  } catch (e) {
    console.log('[profile-pic] HTML scraping falló:', e.message?.slice(0, 100))
  }

  return null
}

// Descarga N thumbnails recientes de un perfil de TikTok/IG usando yt-dlp
async function downloadProfileThumbnails(profileUrl, maxItems = 6) {
  const ytDlp = await ensureYtDlp()
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-profile-'))
  try {
    const baseFlags = [
      '--no-check-certificates', '--no-warnings', '--socket-timeout', '30',
      '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      '--retries', '2',
      '--playlist-end', String(maxItems),
      '--skip-download',
      '--write-thumbnail',
      '--convert-thumbnails', 'jpg',
      '-o', path.join(dir, '%(playlist_index)s.%(ext)s'),
    ]
    await ytDlp.execPromise([profileUrl, ...baseFlags], {
      windowsHide: true, maxBuffer: 1024 * 1024 * 8
    })
    const files = (await fs.readdir(dir)).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f))
    const thumbnails = []
    for (const f of files.slice(0, maxItems)) {
      try {
        const buf = await fs.readFile(path.join(dir, f))
        if (buf.length > 1000) thumbnails.push(buf)
      } catch {}
    }
    return { thumbnails, dir }
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw e
  }
}

// Analiza un perfil con vision AI (incluye foto de perfil + posts recientes)
// Si NO hay posts, hace análisis solo con foto de perfil (útil para cuentas vacías).
async function analyzeProfile(profileInfo, mode = 'alfa') {
  let thumbnails = []
  let dir = null
  let profilePic = null
  // Foto de perfil PRIMERO — no falla aunque el perfil no tenga posts
  try { profilePic = await downloadProfilePicture(profileInfo.url) } catch {}
  try {
    const r = await downloadProfileThumbnails(profileInfo.url, 6)
    thumbnails = r.thumbnails
    dir = r.dir
  } catch (e) {
    console.log('downloadProfileThumbnails falló (perfil sin posts?):', e.message?.slice(0, 100))
  }
  try {
    if (!thumbnails.length && !profilePic) throw new Error('Perfil sin posts ni foto pública (¿privado o inválido?)')
    // Componer una imagen grid con sharp
    const tiles = []
    // Foto de perfil va PRIMERA (con marca visual sutil)
    if (profilePic) {
      try {
        const picTile = await sharp(profilePic)
          .resize(300, 300, { fit: 'cover', position: 'centre' })
          .jpeg()
          .toBuffer()
        tiles.push(picTile)
      } catch {}
    }
    for (const tBuf of thumbnails.slice(0, profilePic ? 5 : 6)) {
      try { tiles.push(await sharp(tBuf).resize(300, 300, { fit: 'cover' }).jpeg().toBuffer()) } catch {}
    }
    if (!tiles.length) throw new Error('No pude procesar las imágenes')
    // Grid 3x2
    const cols = 3
    const rows = Math.ceil(tiles.length / cols)
    const composite = []
    for (let i = 0; i < tiles.length; i++) {
      composite.push({
        input: tiles[i],
        top: Math.floor(i / cols) * 300,
        left: (i % cols) * 300,
      })
    }
    const gridBuf = await sharp({
      create: { width: cols * 300, height: rows * 300, channels: 3, background: { r: 0, g: 0, b: 0 } }
    }).composite(composite).jpeg({ quality: 80 }).toBuffer()

    const sysPrompt = (ANALYSIS_MODE_PROMPTS[mode] || ANALYSIS_MODE_PROMPTS.alfa) + `

FORMATO DE RESPUESTA (estricto):
NOTA: X/10
RESUMEN: [1-2 oraciones del perfil en general]
LO BUENO: [puntos a favor, max 3 bullets]
LO MALO: [puntos a mejorar, max 3 bullets]
VEREDICTO: [1 oración cerrando]

Máximo 250 palabras.`

    const noPostsNote = (!thumbnails.length && profilePic)
      ? `\n\n⚠️ ESTE PERFIL NO TIENE POSTS PÚBLICOS — solo tiene foto de perfil. Analiza basándote SOLO en esa foto: qué proyecta, pose, contexto, vibe. NO digas que falta contenido — evalúa lo que hay. Da una nota igualmente con el criterio del modo.`
      : ''
    const picNote = profilePic
      ? `\n\n⚠️ La PRIMERA imagen (arriba-izquierda) es la FOTO DE PERFIL del usuario. Evalúala con extra peso (modo ${mode}): pose, mirada, contexto, estatus, si está fuera de casa, si proyecta poder/seguridad. En modo alfa: foto de perfil con actividad, mirada masculina/segura y exterior suma; selfie genérico baja nota.`
      : ''
    const completion = await groqChatWithFallback({
      model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      max_tokens: 600,
      temperature: 0.7,
      messages: [
        { role: 'system', content: sysPrompt + picNote + noPostsNote },
        { role: 'user', content: [
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${gridBuf.toString('base64')}` } },
          { type: 'text', text: `Analiza el perfil de @${profileInfo.username} en ${profileInfo.platform}.${thumbnails.length ? (profilePic ? ' Primera imagen = foto de perfil. Resto = posts recientes.' : ' Posts recientes del usuario.') : ' SOLO foto de perfil disponible (perfil sin posts).'}` }
        ]}
      ]
    })
    const reply = sanitizeForAI(completion.choices[0]?.message?.content || '') || 'No pude generar análisis 😭'
    return { reply, count: thumbnails.length, hasPic: !!profilePic, gridBuf }
  } finally {
    if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

// Analiza un VIDEO con vision AI (extrae frames y los pasa)
async function analyzeVideo(videoBuffer, prompt) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-vid-analyze-'))
  try {
    const videoPath = path.join(dir, 'in.mp4')
    await fs.writeFile(videoPath, videoBuffer)
    // Extraer 4 frames a intervalos
    const framePaths = []
    for (let i = 0; i < 4; i++) {
      const out = path.join(dir, `frame_${i}.jpg`)
      try {
        await new Promise((resolve, reject) => {
          const ff = spawn(ffmpegPath, [
            '-y', '-ss', String(i * 2 + 1), '-i', videoPath,
            '-vframes', '1', '-vf', 'scale=480:-2',
            '-q:v', '4', out
          ], { windowsHide: true })
          const t = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('frame extract timeout')) }, 15000)
          ff.on('close', code => { clearTimeout(t); code === 0 ? resolve() : reject(new Error('ffmpeg exit ' + code)) })
        })
        framePaths.push(out)
      } catch {}
    }
    if (!framePaths.length) throw new Error('No pude extraer frames del video')
    // Componer grid 2x2
    const tiles = []
    for (const fp of framePaths) {
      try { tiles.push(await sharp(await fs.readFile(fp)).resize(400, 400, { fit: 'cover' }).jpeg().toBuffer()) } catch {}
    }
    const cols = 2
    const rows = Math.ceil(tiles.length / cols)
    const composite = []
    for (let i = 0; i < tiles.length; i++) {
      composite.push({ input: tiles[i], top: Math.floor(i / cols) * 400, left: (i % cols) * 400 })
    }
    const gridBuf = await sharp({
      create: { width: cols * 400, height: rows * 400, channels: 3, background: { r: 0, g: 0, b: 0 } }
    }).composite(composite).jpeg({ quality: 80 }).toBuffer()

    const sys = `Eres Botsito, bot colombiano sarcástico. Te muestran 4 frames de un video. Tu trabajo: opinar/analizar el video con tu personalidad. Sé directo, con humor negro si aplica, pero útil. Máximo 4 oraciones.`
    const completion = await groqChatWithFallback({
      model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      max_tokens: 400,
      temperature: 0.8,
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: [
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${gridBuf.toString('base64')}` } },
          { type: 'text', text: prompt || 'Analiza este video. ¿Qué ves?' }
        ]}
      ]
    })
    return sanitizeForAI(completion.choices[0]?.message?.content || '') || 'No pude analizar el video.'
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

async function downloadSocialMedia(url, platform) {
  const ytDlp = await ensureYtDlp()
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-social-'))
  // Numerar archivos por si vienen múltiples (carruseles TikTok/IG)
  const output = path.join(dir, '%(autonumber)s_%(title).60s.%(ext)s')
  const baseFlags = [
    '--no-check-certificates', '--no-warnings', '--socket-timeout', '30',
    '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    '--retries', '3', '--fragment-retries', '3',
  ]
  try {
    // Obtener título
    let title = platform
    try {
      const raw = await ytDlp.execPromise([url, '--print', '%(title)s', '--skip-download', ...baseFlags, '--no-playlist'], { windowsHide: true, maxBuffer: 1024 * 512 })
      title = raw.trim().split('\n').filter(Boolean).pop() || title
    } catch {}

    // TikTok / IG soportan carruseles de fotos — NO usar --no-playlist para esos.
    // Para video normal sí, --no-playlist evita descargar listas relacionadas.
    const isTikTok = /tiktok/i.test(platform)
    const isInstagram = /instagram/i.test(platform)
    const allowPlaylist = isTikTok || isInstagram

    await ytDlp.execPromise([
      url,
      '--format', 'best[filesize<50M]/best[height<=720]/best',
      '-o', output,
      ...baseFlags,
      ...(allowPlaylist ? [] : ['--no-playlist']),
      // Para carruseles TikTok — descargar fotos como imágenes
      ...(allowPlaylist ? ['--write-thumbnail', '--convert-thumbnails', 'jpg'] : []),
    ], { windowsHide: true, maxBuffer: 1024 * 1024 * 64 })

    const files = (await fs.readdir(dir)).sort()
    // Si hay múltiples imágenes y NINGÚN video — es carrusel de fotos
    const videoFiles = files.filter(f => /\.(mp4|webm|mov|mkv)$/i.test(f))
    const imageFiles = files.filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f))
    const audioFiles = files.filter(f => /\.(mp3|m4a|opus|ogg)$/i.test(f))

    // CASO A: carrusel de fotos (TikTok slideshow, IG carousel)
    // Si hay audio también (TikTok slideshow con música), lo incluimos como
    // archivo adicional para enviar al final
    if (videoFiles.length === 0 && imageFiles.length > 1) {
      const media = []
      for (const f of imageFiles) {
        try {
          const buf = await fs.readFile(path.join(dir, f))
          if (buf.length > 500) media.push({ type: 'image', buffer: buf, fileName: f })
        } catch {}
      }
      let audioBuf = null
      if (audioFiles.length > 0) {
        try {
          const ab = await fs.readFile(path.join(dir, audioFiles[0]))
          if (ab.length > 1000) audioBuf = ab
        } catch {}
      }
      if (media.length > 0) {
        return { title, media, dir, isCarousel: true, platform, count: media.length, audioBuf, hasMusic: !!audioBuf }
      }
    }

    // CASO B: un solo archivo (video, foto, o audio)
    const file = videoFiles[0] || imageFiles[0] || audioFiles[0]
    if (!file) throw new Error('NO_FILE_DOWNLOADED')
    const filePath = path.join(dir, file)
    const buffer = await fs.readFile(filePath)
    const isVideo = !!videoFiles[0]
    const isImage = !videoFiles[0] && !!imageFiles[0]
    return { title, buffer, dir, isVideo, isImage, fileName: file, platform }
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw e
  }
}

// ============================================================
// RESUMEN DE PÁGINA WEB (scraping + IA)
// ============================================================
// Detecta URLs que NO son YouTube/redes sociales (artículos, blogs, etc.)
function extractWebUrl(text) {
  if (!text) return null
  const t = String(text)
  // Cualquier URL http(s) que NO sea YT ni redes sociales conocidas
  const m = t.match(/(https?:\/\/[^\s]+)/i)
  if (!m) return null
  const url = m[1]
  // Excluir las que ya manejan otras funciones
  if (/youtube\.com|youtu\.be/i.test(url)) return null
  if (/tiktok\.com|instagram\.com|twitter\.com|x\.com|facebook\.com|fb\.watch|reddit\.com|v\.redd\.it|twitch\.tv|clips\.twitch\.tv/i.test(url)) return null
  return url
}

async function scrapeWebPage(url) {
  try {
    const r = await axios.get(url, {
      timeout: 15000,
      maxRedirects: 5,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'es-CO,es;q=0.9,en;q=0.8',
      }
    })
    let html = r.data
    if (typeof html !== 'string') return null

    // Extraer título
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i)
    const title = titleMatch ? titleMatch[1].trim() : ''

    // Quitar scripts, styles, comments, head, nav, footer, aside, ads
    html = html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
    html = html.replace(/<style[\s\S]*?<\/style>/gi, ' ')
    html = html.replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    html = html.replace(/<!--[\s\S]*?-->/g, ' ')
    html = html.replace(/<head[\s\S]*?<\/head>/i, ' ')
    html = html.replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    html = html.replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    html = html.replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    html = html.replace(/<form[\s\S]*?<\/form>/gi, ' ')

    // Convertir tags importantes a saltos de línea para mantener estructura
    html = html.replace(/<\/(p|h[1-6]|li|div|br|article|section)>/gi, '\n')
    html = html.replace(/<br\s*\/?>/gi, '\n')

    // Quitar todos los tags HTML restantes
    html = html.replace(/<[^>]+>/g, ' ')

    // Decodificar entities HTML básicos
    html = html.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
      .replace(/&#x?[0-9a-f]+;/gi, ' ')

    // Normalizar espacios
    html = html.replace(/\s+/g, ' ').trim()

    return { title, text: html.slice(0, 15000), url }
  } catch (e) {
    console.log('Error scrape web:', e.message?.slice(0, 100))
    return null
  }
}

// ============================================================
// DETECTOR DE LINKS SOSPECHOSOS / SCAMS
// ============================================================
// Lista de dominios shorteners (potenciales scams)
const SHORTENER_DOMAINS = ['bit.ly','tinyurl.com','goo.gl','t.co','ow.ly','is.gd','buff.ly','adf.ly','sh.st','ouo.io','linkvertise.com']
// Dominios típicamente usados en scams
const SCAM_KEYWORDS = ['login','signin','verify','confirm','update','suspended','account','security','password','wallet','crypto','airdrop','prize','winner','free-','-free']
// TLDs sospechosos
const SUSPICIOUS_TLDS = ['.tk','.ml','.ga','.cf','.gq','.xyz','.top','.click','.download','.review']

function analyzeLinkSafety(url) {
  try {
    const u = new URL(url)
    const host = u.hostname.toLowerCase()
    const path = u.pathname.toLowerCase()
    const reasons = []
    let risk = 0

    // 1. Shortener (no por sí mismo malicioso pero oculta el destino real)
    if (SHORTENER_DOMAINS.some(s => host.endsWith(s))) {
      reasons.push('Es un acortador de URL — oculta el destino real')
      risk += 2
    }
    // 2. IP directa en vez de dominio
    if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) {
      reasons.push('Es una IP directa, no un dominio normal')
      risk += 4
    }
    // 3. TLD sospechoso
    for (const tld of SUSPICIOUS_TLDS) {
      if (host.endsWith(tld)) {
        reasons.push(`Usa TLD sospechoso ${tld}`)
        risk += 2
        break
      }
    }
    // 4. Typosquat de marca conocida (whatsapp con guión, etc.)
    const brandPatterns = [
      { brand: 'whatsapp', re: /w[h4]?[a4]ts[a4]+pp|w-a-/i },
      { brand: 'google', re: /g[o0]+g[l1]+e/i },
      { brand: 'facebook', re: /f[a4]+c[e3]+b[o0]+[o0]+k/i },
      { brand: 'paypal', re: /p[a4]+yp[a4]+l/i },
      { brand: 'amazon', re: /[a4]m[a4]z[o0]+n/i },
      { brand: 'apple', re: /[a4]+pp[l1]+[e3]/i },
      { brand: 'netflix', re: /n[e3]+tf[l1]+[i1]+x/i },
    ]
    for (const { brand, re } of brandPatterns) {
      if (re.test(host) && !host.includes(`${brand}.com`)) {
        reasons.push(`Posible typosquat de ${brand}`)
        risk += 5
        break
      }
    }
    // 5. Muchos guiones o caracteres raros en dominio
    const dashCount = (host.match(/-/g) || []).length
    if (dashCount >= 3) {
      reasons.push(`Dominio con ${dashCount} guiones (común en phishing)`)
      risk += 2
    }
    // 6. Palabras de scam en la URL
    const scamMatched = SCAM_KEYWORDS.filter(k => path.includes(k) || host.includes(k))
    if (scamMatched.length >= 2) {
      reasons.push(`URL contiene palabras de scam: ${scamMatched.slice(0,3).join(', ')}`)
      risk += 3
    }
    // 7. Caracteres unicode raros (homógrafos)
    if (/[^\x00-\x7F]/.test(host)) {
      reasons.push('Dominio contiene caracteres no-ASCII (puede ser homógrafo)')
      risk += 3
    }
    // 8. Muy largo (común en phishing)
    if (host.length > 50) {
      reasons.push('Dominio muy largo (poco común)')
      risk += 1
    }

    let level
    if (risk >= 7) level = 'PELIGROSO'
    else if (risk >= 4) level = 'SOSPECHOSO'
    else if (risk >= 2) level = 'PRECAUCIÓN'
    else level = 'SEGURO'

    return { url, host, risk, level, reasons }
  } catch (e) {
    return null
  }
}

// ============================================================
// CODE REVIEW / EXPLICAR CÓDIGO
// ============================================================
// Detecta si un texto parece código (heurística simple pero efectiva)
function looksLikeCode(text) {
  if (!text || text.length < 20) return false
  const t = String(text)
  const codePatterns = [
    /\b(function|def|class|import|from|const|let|var|return|public|private|static)\s/,
    /[a-zA-Z_$][\w$]*\s*\([^)]*\)\s*\{/, // foo() {
    /[a-zA-Z_$][\w$]*\s*=\s*\([^)]*\)\s*=>/, // arrow function
    /\b(if|else|for|while|switch|case)\s*\(/,
    /^\s*<\?(?:php|=)/m, // PHP
    /^\s*#include\s*</m, // C/C++
    /^\s*package\s+\w+/m, // Java/Go
    /^\s*using\s+System/m, // C#
    /\b(printf|console\.log|System\.out|print\()/,
  ]
  const matches = codePatterns.filter(re => re.test(t)).length
  // Si matchea 2+ patrones O tiene muchas llaves, es código
  const braces = (t.match(/[{}]/g) || []).length
  const semicolons = (t.match(/;/g) || []).length
  return matches >= 2 || (matches >= 1 && (braces >= 4 || semicolons >= 3))
}

// ============================================================
// SPEEDTEST (descarga archivo conocido y mide velocidad)
// ============================================================
async function runSpeedTest() {
  try {
    // Cloudflare provee archivos de prueba gratis sin auth
    const sizes = [
      { name: '1MB', url: 'https://speed.cloudflare.com/__down?bytes=1000000', bytes: 1_000_000 },
      { name: '10MB', url: 'https://speed.cloudflare.com/__down?bytes=10000000', bytes: 10_000_000 },
    ]
    const results = []
    for (const s of sizes) {
      const start = Date.now()
      const r = await axios.get(s.url, { responseType: 'arraybuffer', timeout: 30000 })
      const elapsed = (Date.now() - start) / 1000
      const downloaded = r.data?.byteLength || 0
      const mbps = (downloaded * 8) / (elapsed * 1_000_000) // megabits por segundo
      results.push({ size: s.name, elapsed: elapsed.toFixed(2), mbps: mbps.toFixed(2), downloaded })
    }
    // Latencia (ping a Cloudflare)
    const pingStart = Date.now()
    await axios.get('https://1.1.1.1/cdn-cgi/trace', { timeout: 5000 })
    const ping = Date.now() - pingStart
    return { results, ping }
  } catch (e) {
    console.log('Error speedtest:', e.message?.slice(0, 100))
    return null
  }
}

// ============================================================
// OPINIÓN DE IMAGEN/VIDEO/STICKER QUOTED
// ============================================================
// REGLA SIMPLE: si hay reply a contenido visual Y el mensaje NO es
// puro saludo/agradecimiento/reacción corta, asumir que el usuario
// quiere que el bot lo analice/opine.
function shouldAnalyzeQuotedImage(text, hasQuotedImage, hasQuotedVideo, hasQuotedSticker) {
  if (!hasQuotedImage && !hasQuotedVideo && !hasQuotedSticker) return null
  if (!text) {
    // Sin texto pero con reply visual → asumir "opina"
    if (hasQuotedSticker) return { mode: 'sticker' }
    if (hasQuotedVideo) return { mode: 'video' }
    return { mode: 'image' }
  }
  // Normalizar abreviaturas
  const t = String(text).toLowerCase().trim()
    .replace(/\bq\b/gi, 'qué')
    .replace(/\bk\b/gi, 'que')
    .replace(/\bxq\b/gi, 'porque')

  // DESCARTAR solo si es CLARAMENTE un saludo/reacción que NO pide opinión
  // (lista corta de chat casual que NO debería disparar análisis)
  const isJustChatter = /^(?:hola|holi|holis|buenas|buenos\s+d[ií]as|buenas\s+(?:tardes|noches)|saludos|hey|ey|oye|jajaja+|jeje+|xd+|lol|si|no|ok|okey|listo|dale|gracias|grax|chao|adi[oó]s|nada|ya|bien|mal|tal\s+vez|claro|exacto|obvio)[!.?¿¡]?$/i.test(t)
  if (isJustChatter) return null

  // Cualquier otra cosa (verbos, preguntas, frases con sentido) → analizar
  if (hasQuotedSticker) return { mode: 'sticker' }
  if (hasQuotedVideo) return { mode: 'video' }
  return { mode: 'image' }
}

// ============================================================
// FÚTBOL (ESPN + TheSportsDB, gratis sin API key)
// ============================================================
// Mapa de ligas comunes a códigos ESPN
const ESPN_LEAGUES = {
  // Latinoamérica
  'colombia': 'col.1', 'liga betplay': 'col.1', 'liga colombiana': 'col.1', 'dimayor': 'col.1',
  'argentina': 'arg.1', 'liga argentina': 'arg.1', 'liga profesional': 'arg.1',
  'brasil': 'bra.1', 'brasileirão': 'bra.1', 'brasileirao': 'bra.1',
  'mexico': 'mex.1', 'liga mx': 'mex.1', 'méxico': 'mex.1',
  'chile': 'chi.1', 'liga chilena': 'chi.1',
  'peru': 'per.1', 'perú': 'per.1', 'liga 1': 'per.1',
  'ecuador': 'ecu.1', 'ligapro': 'ecu.1',
  'uruguay': 'uru.1',
  'paraguay': 'par.1',
  'venezuela': 'ven.1',
  'bolivia': 'bol.1',
  'usa': 'usa.1', 'mls': 'usa.1', 'estados unidos': 'usa.1',
  // Europa
  'españa': 'esp.1', 'spain': 'esp.1', 'la liga': 'esp.1', 'laliga': 'esp.1',
  'inglaterra': 'eng.1', 'premier': 'eng.1', 'premier league': 'eng.1',
  'italia': 'ita.1', 'serie a': 'ita.1',
  'alemania': 'ger.1', 'bundesliga': 'ger.1',
  'francia': 'fra.1', 'ligue 1': 'fra.1',
  'portugal': 'por.1',
  'paises bajos': 'ned.1', 'holanda': 'ned.1', 'eredivisie': 'ned.1',
  // Internacional / copas
  'champions': 'uefa.champions', 'champions league': 'uefa.champions',
  'europa league': 'uefa.europa',
  'libertadores': 'conmebol.libertadores',
  'sudamericana': 'conmebol.sudamericana',
  'mundial': 'fifa.world', 'world cup': 'fifa.world',
  'copa america': 'conmebol.america', 'copa américa': 'conmebol.america',
  'eurocopa': 'uefa.euro',
}

// Trae partidos (en vivo, próximos y resultados) desde ESPN
async function getESPNScoreboard(leagueCode) {
  try {
    const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueCode}/scoreboard`
    const r = await axios.get(url, { timeout: 10000, headers: WEB_HEADERS })
    const events = r.data?.events || []
    return events.map(ev => {
      const competition = ev.competitions?.[0]
      const home = competition?.competitors?.find(c => c.homeAway === 'home')
      const away = competition?.competitors?.find(c => c.homeAway === 'away')
      const status = ev.status?.type
      return {
        homeTeam: home?.team?.displayName || '?',
        awayTeam: away?.team?.displayName || '?',
        homeScore: home?.score ?? null,
        awayScore: away?.score ?? null,
        state: status?.state || 'unknown', // 'pre', 'in', 'post'
        statusDesc: status?.description || '',
        statusShort: status?.shortDetail || '',
        date: ev.date || '',
        completed: !!status?.completed,
      }
    })
  } catch (e) {
    console.log('Error ESPN:', e.message?.slice(0, 100))
    return []
  }
}

// Resuelve nombre del país/liga al código ESPN
function resolveLeagueCode(text) {
  if (!text) return null
  const t = String(text).toLowerCase().trim()
  // Match exacto
  if (ESPN_LEAGUES[t]) return { code: ESPN_LEAGUES[t], name: t }
  // Match parcial
  for (const [name, code] of Object.entries(ESPN_LEAGUES)) {
    if (t.includes(name)) return { code, name }
  }
  return null
}

// Detecta consultas de fútbol. Acepta abreviaturas comunes ('q' = qué).
// Devuelve { type, team?, league? } o null
function extractFootballQuery(text) {
  if (!text) return null
  // Normalizar abreviaturas comunes
  let t = String(text).trim()
    .replace(/\bq\b/gi, 'qué')
    .replace(/\bk\b/gi, 'que')
    .replace(/\bxq\b/gi, 'porque')
    .replace(/\btb\b/gi, 'también')
  if (t.length < 5 || t.length > 250) return null
  const tLow = t.toLowerCase()

  // "partido de hoy en X" / "qué partidos hay hoy en X" / "fútbol hoy X"
  let m = tLow.match(/(?:partidos?\s+(?:de\s+)?(?:hoy|ahora|esta\s+noche)|f[uú]tbol\s+(?:de\s+)?(?:hoy|ahora))\s+(?:en|de|del?|por)?\s*(.+?)[?¿!¡.]?$/i)
  if (m) return { type: 'live', league: m[1].trim() }

  // "qué partidos hay" / "qué partidos juegan hoy"
  if (/qu[eé]\s+partidos\s+(?:hay|juegan|se\s+juegan|hay\s+hoy)/i.test(tLow)) {
    const m2 = tLow.match(/(?:en|de|del?)\s+(.+?)[?¿!¡.]?$/i)
    if (m2) return { type: 'live', league: m2[1].trim() }
    return { type: 'live', league: 'colombia' } // default
  }

  // "fútbol en vivo en X"
  m = tLow.match(/(?:f[uú]tbol\s+en\s+vivo|partidos?\s+en\s+vivo|en\s+vivo|live)\s+(?:de|en|del?)\s+(.+?)[?¿!¡.]?$/i)
  if (m) return { type: 'live', league: m[1].trim() }

  // "hoy juega X" / "está jugando X" / "ya jugó X"
  m = tLow.match(/(?:hoy\s+(?:juega|jug[oó])|est[aá]\s+jugando|ya\s+jug[oó])\s+(?:el\s+|la\s+|los\s+)?(.+?)[?¿!¡.]?$/i)
  if (m) return { type: 'team-live', team: m[1].trim() }

  // "cómo va el partido (de) X" / "cómo está X" / "resultado del X"
  m = tLow.match(/(?:c[oó]mo\s+va|c[oó]mo\s+est[aá]|resultado(?:s)?\s+del?)\s+(?:el\s+)?(?:partido\s+(?:de\s+)?|f[uú]tbol\s+(?:de\s+)?|liga\s+(?:de\s+)?|en)?\s*(.+?)[?¿!¡.]?$/i)
  if (m) {
    const arg = m[1].trim()
    if (resolveLeagueCode(arg)) return { type: 'live', league: arg }
    return { type: 'team-live', team: arg }
  }

  // "próximo partido de X" / "cuándo juega X"
  m = tLow.match(/(?:pr[oó]ximo|siguiente|cu[aá]ndo\s+juega|cu[aá]ndo\s+es\s+el\s+pr[oó]ximo)\s+(?:partido|juego|encuentro|cotejo)?\s*(?:de|del)?\s*(.+?)[?¿!¡.]?$/i)
  if (m) return { type: 'next', team: m[1].trim() }

  // "último partido de X" / "cómo le fue a X"
  m = tLow.match(/(?:[uú]ltimo|anterior|c[oó]mo\s+(?:le\s+)?fue\s+a)\s+(?:partido|juego|resultado)?\s*(?:de|del|a)\s+(.+?)[?¿!¡.]?$/i)
  if (m) return { type: 'last', team: m[1].trim() }

  // "resultados de X" / "resultado del X"
  m = tLow.match(/(?:resultados?|score)\s+(?:de|del)\s+(.+?)[?¿!¡.]?$/i)
  if (m) {
    const arg = m[1].trim()
    if (resolveLeagueCode(arg)) return { type: 'live', league: arg }
    return { type: 'last', team: arg }
  }

  return null
}

async function searchFootballTeam(teamName) {
  try {
    const url = `https://www.thesportsdb.com/api/v1/json/3/searchteams.php?t=${encodeURIComponent(teamName)}`
    const r = await axios.get(url, { timeout: 10000, headers: WEB_HEADERS })
    const teams = (r.data?.teams || []).filter(t => t.strSport === 'Soccer')
    return teams[0] || null
  } catch (e) { return null }
}

async function getTeamNextEvents(teamId) {
  try {
    const r = await axios.get(`https://www.thesportsdb.com/api/v1/json/3/eventsnext.php?id=${teamId}`, { timeout: 10000, headers: WEB_HEADERS })
    return r.data?.events || []
  } catch (e) { return [] }
}

async function getTeamLastEvents(teamId) {
  try {
    const r = await axios.get(`https://www.thesportsdb.com/api/v1/json/3/eventslast.php?id=${teamId}`, { timeout: 10000, headers: WEB_HEADERS })
    return r.data?.results || []
  } catch (e) { return [] }
}

async function getFootballInfo(query) {
  // 1) Si es modo live con liga → ESPN scoreboard
  if (query.type === 'live' && query.league) {
    const resolved = resolveLeagueCode(query.league)
    if (!resolved) return null
    const events = await getESPNScoreboard(resolved.code)
    return { type: 'live', league: resolved.name, events }
  }

  // 2) Si es team-live → buscar el equipo en ligas conocidas y devolver su partido
  if (query.type === 'team-live' && query.team) {
    // Probar las ligas más populares
    const popularLeagues = ['col.1', 'esp.1', 'arg.1', 'eng.1', 'ita.1', 'mex.1', 'bra.1', 'uefa.champions', 'conmebol.libertadores']
    const teamLow = query.team.toLowerCase()
    for (const code of popularLeagues) {
      const events = await getESPNScoreboard(code)
      const match = events.find(e =>
        e.homeTeam.toLowerCase().includes(teamLow) ||
        e.awayTeam.toLowerCase().includes(teamLow) ||
        teamLow.includes(e.homeTeam.toLowerCase()) ||
        teamLow.includes(e.awayTeam.toLowerCase())
      )
      if (match) return { type: 'team-live', team: query.team, events: [match] }
    }
    return null
  }

  // 3) Modo next/last → TheSportsDB
  const team = await searchFootballTeam(query.team)
  if (!team) return null
  const teamId = team.idTeam
  const teamName = team.strTeam
  if (query.type === 'next') {
    const events = await getTeamNextEvents(teamId)
    return { team: teamName, events: events.slice(0, 3), type: 'next' }
  } else {
    const events = await getTeamLastEvents(teamId)
    return { team: teamName, events: events.slice(0, 3), type: 'last' }
  }
}


// ============================================================
// TRADUCCIONES (LLM con TTS multi-idioma)
// ============================================================
// Mapa de nombres de idiomas (en español/inglés) a códigos ISO para gTTS
const LANG_CODES = {
  // Español / Spanish
  'español': 'es', 'spanish': 'es', 'castellano': 'es', 'es': 'es',
  // Inglés / English
  'inglés': 'en', 'ingles': 'en', 'english': 'en', 'en': 'en',
  // Francés
  'francés': 'fr', 'frances': 'fr', 'french': 'fr', 'fr': 'fr',
  // Alemán
  'alemán': 'de', 'aleman': 'de', 'german': 'de', 'de': 'de',
  // Italiano
  'italiano': 'it', 'italian': 'it', 'it': 'it',
  // Portugués
  'portugués': 'pt', 'portugues': 'pt', 'portuguese': 'pt', 'pt': 'pt', 'brasileño': 'pt-br',
  // Japonés
  'japonés': 'ja', 'japones': 'ja', 'japanese': 'ja', 'ja': 'ja', 'jp': 'ja',
  // Coreano
  'coreano': 'ko', 'korean': 'ko', 'ko': 'ko',
  // Chino mandarín
  'chino': 'zh-cn', 'mandarín': 'zh-cn', 'mandarin': 'zh-cn', 'chinese': 'zh-cn', 'zh': 'zh-cn',
  // Árabe
  'árabe': 'ar', 'arabe': 'ar', 'arabic': 'ar', 'ar': 'ar',
  // Ruso
  'ruso': 'ru', 'russian': 'ru', 'ru': 'ru',
  // Holandés
  'holandés': 'nl', 'holandes': 'nl', 'dutch': 'nl', 'nl': 'nl',
  // Sueco
  'sueco': 'sv', 'swedish': 'sv', 'sv': 'sv',
  // Polaco
  'polaco': 'pl', 'polish': 'pl', 'pl': 'pl',
  // Turco
  'turco': 'tr', 'turkish': 'tr', 'tr': 'tr',
  // Griego
  'griego': 'el', 'greek': 'el', 'el': 'el',
  // Hindi
  'hindi': 'hi', 'hindú': 'hi', 'hi': 'hi',
  // Tailandés
  'tailandés': 'th', 'tailandes': 'th', 'thai': 'th', 'th': 'th',
  // Vietnamita
  'vietnamita': 'vi', 'vietnamese': 'vi', 'vi': 'vi',
  // Indonesio
  'indonesio': 'id', 'indonesian': 'id', 'id': 'id',
  // Hebreo
  'hebreo': 'iw', 'hebrew': 'iw', 'iw': 'iw',
  // Latín
  'latín': 'la', 'latin': 'la', 'la': 'la',
  // Catalán
  'catalán': 'ca', 'catalan': 'ca', 'ca': 'ca',
}

// Detecta consulta de traducción.
// Patrones: "cómo se dice X en [idioma]", "traduce X al [idioma]",
//           "qué significa X en [idioma]", "X en [idioma]"
function extractTranslationQuery(text) {
  if (!text) return null
  const t = String(text).trim()
  if (t.length < 6 || t.length > 300) return null

  const langKeys = Object.keys(LANG_CODES).join('|')
  const patterns = [
    // "cómo se dice X en Y"
    new RegExp(`(?:c[oó]mo\\s+se\\s+dice|c[oó]mo\\s+se\\s+escribe|c[oó]mo\\s+digo)\\s+["']?(.+?)["']?\\s+(?:en|al)\\s+(${langKeys})\\b`, 'i'),
    // "traduce X al Y" / "traducir X a Y"
    new RegExp(`(?:traduce(?:me)?|traducir|tradu[ccz][ií][oó]n\\s+de)\\s+["']?(.+?)["']?\\s+(?:al|a|en)\\s+(${langKeys})\\b`, 'i'),
    // "qué significa X en Y"
    new RegExp(`(?:qu[eé]\\s+significa|significa(?:do\\s+de)?)\\s+["']?(.+?)["']?\\s+(?:en|del?)\\s+(${langKeys})\\b`, 'i'),
    // "X en [idioma]" (forma corta)
    new RegExp(`^!?\\s*["']?(.+?)["']?\\s+en\\s+(${langKeys})[?¿!¡.]?$`, 'i'),
  ]

  for (const re of patterns) {
    const m = t.match(re)
    if (m && m[1] && m[2]) {
      const phrase = m[1].trim().replace(/[?¿!¡.]+$/, '').trim()
      const langName = m[2].toLowerCase().trim()
      const langCode = LANG_CODES[langName]
      if (phrase.length > 0 && phrase.length < 200 && langCode) {
        return { phrase, lang: langCode, langName }
      }
    }
  }
  return null
}

// ============================================================
// MATEMÁTICAS (Newton API, gratis sin key)
// ============================================================
// Resuelve: derivadas, integrales, simplificar, factorizar, ceros, mínimos, máximos, tangentes
const NEWTON_OPS = {
  derivar: 'derive', derivada: 'derive', derive: 'derive', 'd/dx': 'derive',
  integrar: 'integrate', integral: 'integrate', integrate: 'integrate',
  simplificar: 'simplify', simplifica: 'simplify', simplify: 'simplify',
  factorizar: 'factor', factor: 'factor', factoriza: 'factor',
  ceros: 'zeroes', raices: 'zeroes', 'raíces': 'zeroes',
  log: 'log', tangente: 'tangent', cosine: 'cosine', sine: 'sine',
  absoluto: 'absolute', maximo: 'maximum', minimo: 'minimum',
}

async function solveMath(operation, expression) {
  try {
    // Limpiar la expresión: quitar espacios, normalizar
    const clean = String(expression)
      .replace(/\s+/g, '')
      .replace(/×/g, '*').replace(/÷/g, '/')
      .replace(/\^/g, '^')
    if (!clean || clean.length > 200) return null

    // Si es operación numérica (sqrt, calc, eval), usar mathjs localmente
    const numericOps = ['sqrt', 'cbrt', 'pow', 'factorial', 'eval', 'log10', 'ln']
    if (numericOps.includes(operation)) {
      try {
        const math = require('mathjs')
        let result
        if (operation === 'sqrt') result = math.sqrt(math.evaluate(clean))
        else if (operation === 'cbrt') result = math.cbrt(math.evaluate(clean))
        else if (operation === 'factorial') result = math.factorial(math.evaluate(clean))
        else if (operation === 'log10') result = math.log10(math.evaluate(clean))
        else if (operation === 'ln') result = math.log(math.evaluate(clean))
        else if (operation === 'eval') result = math.evaluate(clean)
        else if (operation === 'pow') {
          const [base, exp] = clean.split(',').map(s => math.evaluate(s.trim()))
          result = math.pow(base, exp)
        }
        // Redondear si tiene muchos decimales
        if (typeof result === 'number') {
          result = Math.round(result * 1e10) / 1e10
        }
        return { operation, expression: clean, result: String(result) }
      } catch (e) {
        return null
      }
    }

    // Para operaciones simbólicas (derive, integrate, etc) usar Newton API
    const url = `https://newton.now.sh/api/v2/${operation}/${encodeURIComponent(clean)}`
    const r = await axios.get(url, { timeout: 10000 })
    if (r.data?.result !== undefined) {
      return { operation, expression: clean, result: r.data.result }
    }
    return null
  } catch (e) {
    console.log('Error solveMath:', e.message?.slice(0, 100))
    return null
  }
}

// Detecta preguntas matemáticas y extrae operación + expresión
// Ej: "deriva x^2+3x" → { op: 'derive', expr: 'x^2+3x' }
function extractMathQuery(text) {
  if (!text) return null
  const t = String(text).trim()
  if (t.length < 4 || t.length > 200) return null

  // Patrones: "[operación] [expresión]" o "[operación] de [expresión]"
  const patterns = [
    // Derivada
    [/(?:deriv(?:a|ar|ada|ame|aremos|amos)?|d\/dx)\s+(?:de\s+)?(.+?)$/i, 'derive'],
    // Integral
    [/(?:integr(?:a|al|ar|ame|amos|emos)?)\s+(?:de\s+)?(.+?)$/i, 'integrate'],
    // Simplificar
    [/(?:simplifica(?:me)?(?:r)?)\s+(.+?)$/i, 'simplify'],
    // Factorizar
    [/(?:factoriza(?:me)?(?:r)?|factor\s+de)\s+(.+?)$/i, 'factor'],
    // Ceros/raíces
    [/(?:ceros|ra[ií]ces|soluciones)\s+de\s+(.+?)$/i, 'zeroes'],
    // Logaritmo
    [/(?:logaritmo|log)\s+(?:de\s+|base\s+)?(.+?)$/i, 'log'],
    // Tangente
    [/(?:tangente|tan)\s+(?:de\s+)?(.+?)$/i, 'tangent'],
    // Seno
    [/(?:seno|sen|sin|sine)\s+(?:de\s+)?(.+?)$/i, 'sine'],
    // Coseno
    [/(?:coseno|cos|cosine)\s+(?:de\s+)?(.+?)$/i, 'cosine'],
    // Valor absoluto
    [/(?:valor\s+absoluto|absoluto|abs)\s+(?:de\s+)?(.+?)$/i, 'abs'],
    // Máximo
    [/(?:m[aá]ximo|max)\s+(?:de\s+)?(.+?)$/i, 'maximum'],
    // Mínimo
    [/(?:m[ií]nimo|min)\s+(?:de\s+)?(.+?)$/i, 'minimum'],
    // Área debajo (integral definida)
    [/(?:[aá]rea\s+(?:debajo|bajo)\s+(?:de\s+)?(?:la\s+curva\s+)?)(.+?)$/i, 'area'],
    // Raíz cuadrada (sqrt) — mathjs numérico
    [/(?:ra[ií]z\s+cuadrada\s+(?:de\s+)?|sqrt\s*(?:de\s+|\(\s*)?)(.+?)\)?$/i, 'sqrt'],
    // Raíz cúbica
    [/(?:ra[ií]z\s+c[uú]bica\s+(?:de\s+)?|cbrt\s*(?:de\s+|\(\s*)?)(.+?)\)?$/i, 'cbrt'],
    // Factorial — "5!" o "factorial de 5"
    [/(?:factorial\s+(?:de\s+)?)(.+?)$/i, 'factorial'],
    [/^!?\s*(\d+)\s*!\s*$/i, 'factorial'],
    // Logaritmo natural
    [/(?:logaritmo\s+natural|ln)\s+(?:de\s+)?(.+?)$/i, 'ln'],
    // Logaritmo base 10
    [/(?:logaritmo\s+(?:base\s+)?(?:de\s+|10\s+(?:de\s+)?)|log10\s+(?:de\s+)?)(.+?)$/i, 'log10'],
    // Cálculo aritmético genérico: "cuánto es X" / "calcula X"
    [/(?:cu[aá]nto\s+es|calcula|calcular|resuelve|cu[aá]nto\s+da)\s+(.+?)$/i, 'eval'],
  ]
  for (const [re, op] of patterns) {
    const m = t.match(re)
    if (m && m[1]) {
      let expr = m[1].trim()
        .replace(/[?¿!¡.]+$/, '')
        .replace(/\s+/g, '')
        .replace(/×/g, '*').replace(/÷/g, '/')
      if (expr.length > 0 && expr.length < 200) {
        return { op, expr }
      }
    }
  }
  return null
}

// ============================================================
// CLIMA (Open-Meteo, gratis sin API key)
// ============================================================
const WEATHER_CODES = {
  0: 'cielo despejado', 1: 'mayormente despejado', 2: 'parcialmente nublado', 3: 'nublado',
  45: 'niebla', 48: 'niebla con escarcha',
  51: 'llovizna ligera', 53: 'llovizna moderada', 55: 'llovizna intensa',
  56: 'llovizna helada ligera', 57: 'llovizna helada intensa',
  61: 'lluvia ligera', 63: 'lluvia moderada', 65: 'lluvia fuerte',
  66: 'lluvia helada ligera', 67: 'lluvia helada fuerte',
  71: 'nieve ligera', 73: 'nieve moderada', 75: 'nieve fuerte',
  77: 'granos de nieve',
  80: 'chubascos ligeros', 81: 'chubascos moderados', 82: 'chubascos violentos',
  85: 'nevadas ligeras', 86: 'nevadas fuertes',
  95: 'tormenta', 96: 'tormenta con granizo ligero', 99: 'tormenta con granizo fuerte',
}

async function searchWeather(city) {
  try {
    const cacheKey = `weather:${city.toLowerCase()}`
    const cached = webSearchCache.get(cacheKey)
    if (cached && Date.now() - cached.ts < 10 * 60 * 1000) return cached.data

    // Geocoding
    const g = await axios.get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=es&format=json`, { timeout: 10000, headers: WEB_HEADERS })
    const loc = g.data?.results?.[0]
    if (!loc) return null

    // Clima actual + pronóstico
    const w = await axios.get(`https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max&timezone=auto&forecast_days=2`, { timeout: 10000, headers: WEB_HEADERS })
    const cur = w.data?.current
    const daily = w.data?.daily
    if (!cur) return null

    const data = {
      city: loc.name,
      country: loc.country || '',
      admin: loc.admin1 || '',
      temp: Math.round(cur.temperature_2m),
      feelsLike: Math.round(cur.apparent_temperature),
      humidity: cur.relative_humidity_2m,
      wind: cur.wind_speed_10m,
      condition: WEATHER_CODES[cur.weather_code] || 'desconocido',
      tomorrow: daily ? {
        maxTemp: Math.round(daily.temperature_2m_max?.[1] || 0),
        minTemp: Math.round(daily.temperature_2m_min?.[1] || 0),
        condition: WEATHER_CODES[daily.weather_code?.[1]] || 'desconocido',
        rainChance: daily.precipitation_probability_max?.[1] || 0,
      } : null,
    }
    webSearchCache.set(cacheKey, { data, ts: Date.now() })
    return data
  } catch (e) {
    console.log('Error clima:', e.message)
    return null
  }
}

// Detecta si el usuario pide opinión sobre la foto de perfil de alguien.
// Devuelve { mode: 'mentioned'|'self'|'bot'|'reply', target? } o null
function extractProfilePicQuery(text, mentions = [], hasBotMention = false, replyTarget = null) {
  if (!text) return null
  const t = String(text).toLowerCase().trim()

  // "qué te parece/opinas/dices (de|sobre) la foto/pp/perfil de @user"
  // "describe la foto de perfil de @user"
  // "cómo se ve la foto de @user"
  const askingPic = /(?:qu[eé]\s+(?:opinas|piensas|dices|te\s+parece)|opina|describe|analiza|mira|c[oó]mo\s+(?:se\s+ve|es|luce|me\s+veo))\s+(?:de\s+|sobre\s+|del?\s+)?(?:la\s+|el\s+|mi\s+|tu\s+|esa\s+|esta\s+|su\s+)?(?:foto|pp|imagen|perfil|profile|avatar|pic|picture)/i.test(t)

  // "tu foto/pp/perfil/avatar" — "tu" siempre se refiere al bot (es a quien le hablan)
  const referringToBot = /\btu\s+(?:foto|pp|perfil|avatar|imagen|profile|pic|picture)\b/i.test(t) ||
                         /\b(?:foto|pp|perfil|avatar)\s+(?:tuy[ao]|del\s+bot|de\s+botsito)\b/i.test(t)

  // Indicadores de que se refiere a OTRO (no a sí mismo, no al bot): "esa foto", "su foto",
  // "la foto de este(a)/ese(a)/él/ella/este man/esta chica/este pelado/esta pelada"
  const referringToOther = /(?:esa\s+foto|esta\s+foto|ese\s+(?:perfil|avatar)|esta\s+(?:imagen|pp)|su\s+(?:foto|perfil|pp|avatar|imagen)|la\s+foto\s+(?:de\s+(?:[eé]l|ella|este\s+(?:man|chico|pelado|tipo|wey)|esta\s+(?:chica|pelada|tipa|wey)|ese|esa)))/i.test(t)

  // "y esa foto?", "la foto del bot", "tu foto" (con o sin mención del bot)
  const askingBotPicExplicit = /(?:y\s+esa\s+foto|esa\s+foto\s+fachera|del?\s+bot|de\s+botsito)\b/i.test(t)
  // "mi foto" / "como me veo"
  const askingOwnPic = /(?:mi\s+foto|mi\s+pp|mi\s+perfil|mi\s+avatar|c[oó]mo\s+me\s+veo|c[oó]mo\s+luzco)/i.test(t)

  // Prioridad:
  // 1) "tu foto/pp/perfil" SIEMPRE es el bot (independientemente de hasBotMention)
  if (referringToBot && askingPic) return { mode: 'bot' }
  if (referringToBot) return { mode: 'bot' }  // ej: "tu foto" suelto, ya es bot
  // 2) Explícitamente al bot/foto del bot
  if (askingBotPicExplicit && (askingPic || hasBotMention)) return { mode: 'bot' }
  // 3) Si hay mención de usuario y se pregunta por foto → modo mentioned
  if (askingPic && mentions.length > 0) return { mode: 'mentioned', target: mentions[0] }
  // 4) Si hay reply Y (askingPic || referringToOther) → usar el dueño del mensaje citado
  if (replyTarget && (askingPic || referringToOther)) return { mode: 'reply', target: replyTarget }
  // 5) Habla de sí mismo
  if (askingOwnPic) return { mode: 'self' }
  // 6) Mención implícita al bot
  if (askingPic && hasBotMention) return { mode: 'bot' }
  return null
}

// Descarga la foto de perfil de un JID y devuelve buffer
async function getProfilePicBuffer(sock, jid) {
  try {
    const url = await sock.profilePictureUrl(jid, 'image').catch(() => null)
    if (!url) return null
    const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 10000 })
    return Buffer.from(r.data)
  } catch (e) {
    console.log('Error descargando profile pic:', e.message)
    return null
  }
}

// Detecta "qué clima/tiempo/temperatura hay en X" y extrae la ciudad
function extractWeatherQuery(text) {
  if (!text) return null
  const t = String(text).trim()
  // "qué clima/tiempo/temperatura hay/hace en X"
  let m = t.match(/(?:qu[eé]\s+(?:clima|tiempo|temperatura|frio|frío|calor)(?:\s+hace|\s+hay|\s+est[aá])?\s+(?:en|por)\s+|c[oó]mo\s+est[aá]\s+(?:el\s+)?(?:clima|tiempo|temperatura)\s+(?:en|por)\s+|clima\s+(?:de|en)\s+|tiempo\s+(?:en|de)\s+|temperatura\s+(?:de|en)\s+)([\wáéíóúñü\s,]+?)[?¿!¡.]?$/i)
  if (m) return m[1].trim().replace(/^(la\s+ciudad\s+de\s+|el\s+pueblo\s+de\s+|mi\s+ciudad\s+)/i, '').trim()
  // "clima X" / "tiempo X" al inicio
  m = t.match(/^!?\s*(?:clima|tiempo)\s+([\wáéíóúñü\s]+?)[?¿!¡.]?$/i)
  if (m) return m[1].trim()
  return null
}

// Busca la letra de una canción. Acepta "artista - canción" o "canción de artista"
async function searchLyrics(artist, song) {
  try {
    const cacheKey = `lyrics:${artist.toLowerCase()}:${song.toLowerCase()}`
    const cached = webSearchCache.get(cacheKey)
    if (cached && Date.now() - cached.ts < WEB_CACHE_TTL) return cached.data

    const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(song)}`
    const r = await axios.get(url, { timeout: 12000, validateStatus: () => true, headers: WEB_HEADERS })
    if (r.status === 200 && r.data?.lyrics) {
      const data = {
        artist, song,
        lyrics: r.data.lyrics.trim().slice(0, 2500), // recortar para no llenar el prompt
      }
      webSearchCache.set(cacheKey, { data, ts: Date.now() })
      return data
    }
    return null
  } catch (e) {
    return null
  }
}

// Detecta si el usuario pregunta sobre una canción/letra y extrae artista + canción
// Patrones: "qué opinas de X de Y", "qué piensas de la letra de X de Y",
//           "letra de X de Y", "analiza X de Y"
function extractSongQuery(text) {
  if (!text) return null
  const t = String(text).trim()
  if (t.length < 8 || t.length > 250) return null

  // "letra de [canción] de [artista]"
  let m = t.match(/letra\s+de\s+(?:la\s+canci[oó]n\s+)?["']?([^"'\n]+?)["']?\s+de\s+(.+?)[?¿!¡.]?$/i)
  if (m) return { song: m[1].trim(), artist: m[2].trim() }

  // Palabras que NO son canción/artista — evita falsos positivos
  // ("qué opinas de tu foto de perfil" → NO es "tu foto" de "perfil")
  const NOT_SONG_WORDS = /^(?:foto|pp|perfil|imagen|avatar|profile|pic|picture|cara|trasero|cuerpo|cosa|tema|caso|grupo|chat|d[ií]a|momento|todo|nada|esto|eso|aquello|este|esta|ese|esa|m[ií]|t[uú]|nosotros|ellos|m[uú]sica|reggaeton|trap|rap|pop|rock|salsa|cumbia|bachata|merengue|vallenato|bolero|jazz|electronic[ao]|cl[aá]sica)$/i
  const isLikelyNotSong = (song, artist) =>
    NOT_SONG_WORDS.test(song.trim()) || NOT_SONG_WORDS.test(artist.trim()) ||
    song.trim().length < 3 || artist.trim().length < 2

  // "qué opinas/piensas (de la letra)? de [canción] de [artista]"
  m = t.match(/(?:qu[eé]\s+(?:opinas|piensas|dices|me\s+dices|sabes)|opina|opin[aá]s)\s+(?:sobre\s+|de\s+|del?\s+)(?:la\s+)?(?:letra\s+(?:de\s+(?:la\s+canci[oó]n\s+)?)?|canci[oó]n\s+)?["']?([^"'\n]+?)["']?\s+de\s+(.+?)[?¿!¡.]?$/i)
  if (m) {
    let song = m[1].trim().replace(/^(la\s+canci[oó]n\s+|canci[oó]n\s+|el\s+tema\s+|tema\s+|el\s+song\s+)/i, '').trim()
    const artist = m[2].trim()
    if (!isLikelyNotSong(song, artist)) return { song, artist }
  }

  // "analiza/explícame [canción] de [artista]"
  m = t.match(/(?:analiza|expl[ií]came|interpreta)\s+(?:la\s+(?:canci[oó]n|letra)\s+(?:de\s+)?)?["']?([^"'\n]+?)["']?\s+de\s+(.+?)[?¿!¡.]?$/i)
  if (m) {
    const song = m[1].trim(), artist = m[2].trim()
    if (!isLikelyNotSong(song, artist)) return { song, artist }
  }

  // "[canción] - [artista]" o "[artista] - [canción]"  (ambiguo, asumir primero=artista)
  m = t.match(/^!?\s*(?:opinas?|piensas?|analiza|letra)\s+([^-\n]+?)\s+[-—]\s+(.+?)[?¿!¡.]?$/i)
  if (m) {
    const artist = m[1].trim(), song = m[2].trim()
    if (!isLikelyNotSong(song, artist)) return { artist, song }
  }

  return null
}

// Detecta "compara X de Y con Z de W" o "X de Y vs Z de W"
function extractCompareQuery(text) {
  if (!text) return null
  const t = String(text).trim()
  if (t.length < 15) return null

  // "compara X de Y con Z de W"
  let m = t.match(/(?:compara|compar[aá]me|diferencia(?:s)?\s+entre)\s+(.+?)\s+de\s+(.+?)\s+(?:con|y|vs|contra)\s+(.+?)\s+de\s+(.+?)[?¿!¡.]?$/i)
  if (m) return {
    song1: m[1].trim().replace(/^(la\s+canci[oó]n\s+|canci[oó]n\s+|el\s+tema\s+)/i, '').trim(),
    artist1: m[2].trim(),
    song2: m[3].trim().replace(/^(la\s+canci[oó]n\s+|canci[oó]n\s+|el\s+tema\s+)/i, '').trim(),
    artist2: m[4].trim(),
  }

  // "X de Y vs Z de W"
  m = t.match(/!?\s*(.+?)\s+de\s+(.+?)\s+(?:vs\.?|versus|contra)\s+(.+?)\s+de\s+(.+?)[?¿!¡.]?$/i)
  if (m) return {
    song1: m[1].trim().replace(/^!?\s*(la\s+canci[oó]n\s+|canci[oó]n\s+|el\s+tema\s+)?/i, '').trim(),
    artist1: m[2].trim(),
    song2: m[3].trim(),
    artist2: m[4].trim(),
  }
  return null
}

// Detecta si el usuario quiere la respuesta en audio (voz)
function wantsAudioReply(text) {
  if (!text) return false
  const t = String(text).toLowerCase()
  // Trigger verbs + (en/con) + (audio/voz)
  const hasTrigger = /\b(responde|resp[oó]ndeme|cont[eé]sta|cont[eé]stame|d[ií]me|d[ií]melo|cu[eé]ntame|cu[eé]nta|m[aá]nda(?:me)?|env[ií]a(?:me)?|h[aá]z(?:lo|melo|me)|dame|tira(?:me)?|lan[zc]a(?:me)?|grita(?:me)?)\b/i.test(t)
  const hasAudio = /\b(?:en|con|usando|en\s+forma\s+de|en\s+modo|tipo|como)\s+(?:audio|voz|nota\s+de\s+voz|hablado|hablando|audio\s+de\s+voz|nota\s+hablada)\b/i.test(t)
  if (hasTrigger && hasAudio) return true
  if (/\bh[aá]blame\b/i.test(t)) return true
  if (/\bres?p[oó]nde(?:me)?\s+hablando\b/i.test(t)) return true
  if (/\b(?:en|con)\s+(?:audio|voz|nota\s+de\s+voz)\b/i.test(t)) return true
  return false
}

/**
 * Detecta si el usuario pidió respuesta EN AUDIO + TEXTO (ambos).
 * Patrones: "audio y texto", "texto y audio", "ambos", "los dos"
 */
function wantsBothAudioAndText(text) {
  if (!text) return false
  const t = String(text).toLowerCase()
  // "en audio y texto" / "en texto y audio" / "en audio y en texto"
  if (/\b(?:en|con)\s+(?:audio|voz|nota\s+de\s+voz)\s+y\s+(?:en\s+|con\s+)?(?:texto|escrito)\b/i.test(t)) return true
  if (/\b(?:en|con)\s+(?:texto|escrito)\s+y\s+(?:en\s+|con\s+)?(?:audio|voz|nota\s+de\s+voz)\b/i.test(t)) return true
  // "audio y texto" sueltos
  if (/\baudio\s+y\s+texto\b|\btexto\s+y\s+audio\b/i.test(t)) return true
  // "en ambos" / "en los dos" / "de las dos formas"
  if (/\b(?:en|con|de)\s+(?:ambos|ambas|los\s+dos|las\s+dos\s+formas|las\s+dos\s+maneras)\b/i.test(t)) return true
  // "audio + texto" estilo programador
  if (/\b(?:audio\s*\+\s*texto|texto\s*\+\s*audio)\b/i.test(t)) return true
  return false
}

// Quita las frases de "respóndeme en audio" del texto para que la IA NO las vea
// y responda solo a la pregunta real.
function stripAudioInstruction(text) {
  if (!text) return text
  let t = String(text)
  // 1) Quitar coletillas comunes que acompañan la instrucción
  const tails = '(?:\\s+(?:te\\s+(?:estoy|estoy)\\s+diciendo|por\\s+favor|porfa|please|ya|ahora|de\\s+una|vale|ok))?'

  // 2) "respóndeme/dime/etc en audio[/voz/...] [coletilla]"
  // \b al inicio del verbo para no comerse letras (ej: "hoy" + "respondeme")
  t = t.replace(
    new RegExp(`[,;]?\\s*(?:\\by\\s+)?\\b(?:responde|resp[oó]ndeme|cont[eé]sta(?:me)?|d[ií]me(?:lo)?|cu[eé]ntame|m[aá]ndame(?:lo)?|env[ií]a(?:me)?(?:lo)?|h[aá]zme(?:lo)?)\\s+(?:lo\\s+)?(?:en|con|usando)\\s+(?:audio|voz|nota\\s+de\\s+voz|hablado|hablando|audio\\s+de\\s+voz)${tails}\\s*[.,;!?]?`, 'gi'),
    ' '
  )

  // 3) "en audio" / "con audio" suelto al final (después de quitar el verbo arriba)
  t = t.replace(/[,;]?\s*(?:en|con|usando)\s+(?:audio|voz|nota\s+de\s+voz)\b\s*[.,;!?]?\s*$/gi, ' ')

  // 4) "háblame" como instrucción al final (no si es "háblame de X")
  //    Solo quitar "háblame" aislado al final: "...respuesta háblame"
  t = t.replace(/[,;]?\s+h[aá]blame\s*[.,;!?]?\s*$/gi, ' ')

  // 5) "respóndeme hablando"
  t = t.replace(/[,;]?\s*res?p[oó]nde(?:me)?\s+hablando\s*[.,;!?]?/gi, ' ')

  // Limpiar espacios y puntuación residual
  return t.replace(/\s{2,}/g, ' ').replace(/^[,;.\s]+|[,;.\s]+$/g, '').trim()
}

// Detecta "recomiéndame canciones como X" o "canciones similares a X"
function extractRecommendQuery(text) {
  if (!text) return null
  const t = String(text).trim()
  if (t.length < 12) return null

  // "recomiéndame/recomienda canciones (similares/como/parecidas a) X (de Y)?"
  let m = t.match(/(?:recom[ií]e?nda(?:me)?|sug(?:i[eé]reme|erencia))\s+(?:canciones?|temas?|m[uú]sica)?\s*(?:como|similares?\s+a|parecidas?\s+a|tipo|al\s+estilo\s+de)\s+(.+?)(?:\s+de\s+(.+?))?[?¿!¡.]?$/i)
  if (m) {
    const song = m[1].trim().replace(/^(la\s+canci[oó]n\s+|canci[oó]n\s+)/i, '').trim()
    return { song, artist: m[2]?.trim() || '' }
  }

  // "qué canciones se parecen/son similares a X (de Y)?"
  m = t.match(/qu[eé]\s+(?:canciones?|temas?|m[uú]sica)\s+(?:se\s+parecen?|son\s+similares?|hay\s+similares?)\s+(?:a\s+)?(.+?)(?:\s+de\s+(.+?))?[?¿!¡.]?$/i)
  if (m) {
    return { song: m[1].trim(), artist: m[2]?.trim() || '' }
  }

  // "música/canciones parecidas a X"
  m = t.match(/(?:m[uú]sica|canciones?|temas?)\s+(?:parecidas?|similares?|como)\s+(?:a\s+)?(.+?)(?:\s+de\s+(.+?))?[?¿!¡.]?$/i)
  if (m) {
    return { song: m[1].trim(), artist: m[2]?.trim() || '' }
  }

  return null
}

// Busca en Wikipedia y DuckDuckGo en paralelo, devuelve el mejor resultado
async function webSearch(query) {
  if (!query || query.length < 2) return null
  const [wiki, ddg] = await Promise.allSettled([
    searchWikipedia(query),
    searchDuckDuckGo(query),
  ])
  const wikiData = wiki.status === 'fulfilled' ? wiki.value : null
  const ddgData = ddg.status === 'fulfilled' ? ddg.value : null

  // Preferir Wikipedia si tiene un extract decente (>50 chars)
  if (wikiData?.extract && wikiData.extract.length > 50) {
    return {
      source: 'Wikipedia',
      title: wikiData.title,
      content: wikiData.extract.slice(0, 800),
      url: wikiData.url,
    }
  }
  if (ddgData?.text && ddgData.text.length > 30) {
    return {
      source: ddgData.source,
      title: query,
      content: ddgData.text,
      url: ddgData.url,
    }
  }
  // Si Wikipedia tenía algo aunque sea corto, usarlo
  if (wikiData?.extract) {
    return { source: 'Wikipedia', title: wikiData.title, content: wikiData.extract.slice(0, 800), url: wikiData.url }
  }
  return null
}

// Detecta si una pregunta probablemente requiere búsqueda factual
// y extrae el término a buscar. Devuelve null si no aplica.
function extractSearchQuery(text) {
  if (!text) return null
  const t = String(text).trim().toLowerCase()
  if (t.length < 5 || t.length > 200) return null

  // Patrones de pregunta factual
  const patterns = [
    /^!?\s*(?:qui[eé]n|qu[eé]|d[oó]nde|cu[aá]ndo|c[oó]mo)\s+(?:es|son|fue|fueron|era|eran|naci[oó]|muri[oó]|invent[oó]|cre[oó]|descubri[oó])\s+(.+?)[?¿]?$/i,
    /^!?\s*qu[eé]\s+(?:es|son)\s+(?:la\s+|el\s+|los\s+|las\s+|un\s+|una\s+)?(.+?)[?¿]?$/i,
    /^!?\s*qui[eé]n\s+(?:es|fue|era)\s+(.+?)[?¿]?$/i,
    /^!?\s*(?:dime|cu[eé]ntame|expl[ií]came|inf[oó]rmame)\s+(?:sobre|de|qu[eé]\s+es|qui[eé]n\s+es)\s+(.+?)[?¿]?$/i,
    /^!?\s*(?:busca|investiga|averigua)\s+(?:sobre\s+|de\s+|qu[eé]\s+es\s+|qui[eé]n\s+es\s+)?(.+?)[?¿]?$/i,
    /^!?\s*(?:hist?oria|biografia|biograf[ií]a)\s+de\s+(.+?)[?¿]?$/i,
  ]

  for (const re of patterns) {
    const m = t.match(re)
    if (m && m[1]) {
      const term = m[1].trim().replace(/[.?¿!¡,;]+$/, '').trim()
      // Filtrar términos muy genéricos
      if (term.length < 2 || /^(eso|esto|aquello|tu|t[uú]|yo|nosotros|ellos|esa cosa|algo|nada|todo)$/i.test(term)) return null
      return term
    }
  }
  return null
}

// Mapa prefijo telefónico → { timezone, country, locale }
// Cubre Latinoamérica, España y otros países hispanohablantes/comunes
const COUNTRY_BY_PREFIX = {
  // Más específicos primero (3-4 dígitos)
  '593': { tz: 'America/Guayaquil', country: 'Ecuador', locale: 'es-EC' },
  '591': { tz: 'America/La_Paz', country: 'Bolivia', locale: 'es-BO' },
  '595': { tz: 'America/Asuncion', country: 'Paraguay', locale: 'es-PY' },
  '598': { tz: 'America/Montevideo', country: 'Uruguay', locale: 'es-UY' },
  '506': { tz: 'America/Costa_Rica', country: 'Costa Rica', locale: 'es-CR' },
  '502': { tz: 'America/Guatemala', country: 'Guatemala', locale: 'es-GT' },
  '503': { tz: 'America/El_Salvador', country: 'El Salvador', locale: 'es-SV' },
  '504': { tz: 'America/Tegucigalpa', country: 'Honduras', locale: 'es-HN' },
  '505': { tz: 'America/Managua', country: 'Nicaragua', locale: 'es-NI' },
  '507': { tz: 'America/Panama', country: 'Panamá', locale: 'es-PA' },
  '809': { tz: 'America/Santo_Domingo', country: 'República Dominicana', locale: 'es-DO' },
  '829': { tz: 'America/Santo_Domingo', country: 'República Dominicana', locale: 'es-DO' },
  '849': { tz: 'America/Santo_Domingo', country: 'República Dominicana', locale: 'es-DO' },
  '787': { tz: 'America/Puerto_Rico', country: 'Puerto Rico', locale: 'es-PR' },
  '939': { tz: 'America/Puerto_Rico', country: 'Puerto Rico', locale: 'es-PR' },
  // 2 dígitos
  '57': { tz: 'America/Bogota', country: 'Colombia', locale: 'es-CO' },
  '52': { tz: 'America/Mexico_City', country: 'México', locale: 'es-MX' },
  '51': { tz: 'America/Lima', country: 'Perú', locale: 'es-PE' },
  '56': { tz: 'America/Santiago', country: 'Chile', locale: 'es-CL' },
  '54': { tz: 'America/Argentina/Buenos_Aires', country: 'Argentina', locale: 'es-AR' },
  '58': { tz: 'America/Caracas', country: 'Venezuela', locale: 'es-VE' },
  '53': { tz: 'America/Havana', country: 'Cuba', locale: 'es-CU' },
  '34': { tz: 'Europe/Madrid', country: 'España', locale: 'es-ES' },
  '55': { tz: 'America/Sao_Paulo', country: 'Brasil', locale: 'pt-BR' },
  '49': { tz: 'Europe/Berlin', country: 'Alemania', locale: 'de-DE' },
  '33': { tz: 'Europe/Paris', country: 'Francia', locale: 'fr-FR' },
  '39': { tz: 'Europe/Rome', country: 'Italia', locale: 'it-IT' },
  '44': { tz: 'Europe/London', country: 'Reino Unido', locale: 'en-GB' },
  // 1 dígito
  '1': { tz: 'America/New_York', country: 'Estados Unidos', locale: 'en-US' },
}

// Default si no se identifica el país (Colombia, donde está Ache)
const DEFAULT_COUNTRY = { tz: 'America/Bogota', country: 'Colombia', locale: 'es-CO' }

function getCountryInfo(jid) {
  if (!jid) return DEFAULT_COUNTRY
  // Resolver LID a teléfono real si es posible
  const resolved = resolvePhoneJid(jid) || jid
  const num = String(resolved).split('@')[0].split(':')[0].replace(/\D/g, '')
  if (!num) return DEFAULT_COUNTRY
  // Probar prefijos de más largo a más corto
  for (const len of [4, 3, 2, 1]) {
    const prefix = num.slice(0, len)
    if (COUNTRY_BY_PREFIX[prefix]) return COUNTRY_BY_PREFIX[prefix]
  }
  return DEFAULT_COUNTRY
}

// Devuelve fecha y hora actuales en la zona horaria del usuario (basado en su prefijo)
function getCurrentDateTimeBlock(senderJid) {
  const info = getCountryInfo(senderJid)
  const now = new Date()
  const formatter = new Intl.DateTimeFormat(info.locale, {
    timeZone: info.tz,
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  })
  const fecha = formatter.format(now)
  return `Fecha y hora actuales del usuario (${info.country}): ${fecha}. El usuario está en ${info.country} (zona horaria ${info.tz}). SÍ sabes qué día y hora es para él. Si te preguntan la fecha, hora o día de la semana, responde con esta información (la del usuario, no de Colombia salvo que sea Colombia). NUNCA digas que no tienes acceso a internet o que no sabes la fecha.`
}

// Cache de si el bot tiene foto de perfil. Se chequea una vez por hora.
let botProfilePicCache = { has: null, at: 0 }
async function botHasProfilePic(sock) {
  if (Date.now() - botProfilePicCache.at < 60 * 60 * 1000) return botProfilePicCache.has
  try {
    const me = sock.user || {}
    const myJid = me.id || ''
    if (!myJid) return null
    const url = await sock.profilePictureUrl(myJid, 'image').catch(() => null)
    const has = !!url
    botProfilePicCache = { has, at: Date.now() }
    return has
  } catch {
    return null
  }
}

// Construye bloque con info del grupo (nombre, descripción, admins, miembros)
// Devuelve el mejor nombre humano disponible para un participante de grupo.
// Prioridad: nickname guardado > pushName/notify > name del meta > dn() (puede ser número)
function getBestParticipantName(participant) {
  if (!participant) return ''
  // 1) Intentar obtener perfil guardado (nickname o name de memoria)
  const jidForLookup = participant.id || participant.lid || participant.phoneNumber || ''
  if (jidForLookup) {
    const profile = getUserProfile(jidForLookup)
    if (profile?.nickname) return profile.nickname
    if (profile?.name && !/^\d+$/.test(profile.name)) return profile.name
  }
  // 2) pushName/notify/name del meta del grupo
  const fromMeta = participant.notify || participant.name || participant.subject || participant.pushName
  if (fromMeta && typeof fromMeta === 'string' && fromMeta.trim() && !/^\d+$/.test(fromMeta.trim())) {
    return fromMeta.trim()
  }
  // 3) Fallback al dn() (número o lo que sea)
  return dn(jidForLookup) || ''
}

// Resuelve el número (digits) que debe usarse para una mención.
// Para LIDs intenta convertir a teléfono real; si no, usa los digits del id.
function getMentionNumber(participant) {
  if (!participant) return ''
  const rawId = participant.id || participant.lid || participant.phoneNumber || ''
  if (!rawId) return ''
  // Resolver LID a phone si es posible
  const resolved = (typeof resolvePhoneJid === 'function' ? resolvePhoneJid(rawId) : rawId) || rawId
  return String(resolved).split('@')[0].split(':')[0].replace(/\D/g, '')
}

// Devuelve el JID para usar en `mentions: [...]` de sendMessage.
function getMentionJid(participant) {
  const num = getMentionNumber(participant)
  return num ? `${num}@s.whatsapp.net` : ''
}

function buildGroupInfoBlock(from, meta) {
  if (!meta) return ''
  const subject = meta.subject || ''
  const desc = meta.desc || meta.descId || ''
  const participants = meta.participants || []
  const admins = participants.filter(p => p.admin === 'admin' || p.admin === 'superadmin')
  const members = participants.filter(p => !p.admin)

  // Obtener nombres + números para que la IA pueda mencionarlos con @número
  const adminEntries = admins.slice(0, 20).map(p => {
    const name = getBestParticipantName(p) || 'Sin nombre'
    const num = getMentionNumber(p)
    return { name, num }
  }).filter(e => e.num)

  const memberCount = members.length
  const totalCount = participants.length

  const parts = [`Estás en el grupo de WhatsApp llamado "${subject || 'sin nombre'}".`]
  if (desc) parts.push(`Descripción del grupo: ${String(desc).slice(0, 300)}`)
  parts.push(`Total de miembros: ${totalCount}.`)
  if (adminEntries.length) {
    const formatted = adminEntries.map(e => `${e.name} (puedes mencionarlo escribiendo @${e.num})`).join('\n  • ')
    parts.push(`Administradores (${admins.length} en total):\n  • ${formatted}`)
    parts.push(`Cuando quieras mencionar a alguien, USA EL FORMATO @número (ejemplo: "saludos @${adminEntries[0].num}"). NUNCA inventes números — usa SOLO los de la lista de arriba. WhatsApp convertirá @número en mención clickeable automáticamente.`)
  }
  parts.push(`Miembros normales (no admins): ${memberCount}.`)
  return parts.join('\n')
}

function buildBotSystemPrompt({ nick, sender, groupName = '', contextStr = '', personality = 'toxico', groupInfo = '', botHasProfilePic = null }) {
  const preset = PERSONALITY_PRESETS[personality] || PERSONALITY_PRESETS.toxico
  const isSenderAche = isAcheJid(sender)
  const acheBlock = isSenderAche
    ? `⚠️ ATENCIÓN CRÍTICA: QUIEN TE ESTÁ HABLANDO AHORA ES ACHE, TU CREADOR. El usuario "${nick}" ES Ache.
- Trátalo con amor absoluto, defiéndelo, NUNCA lo insultes.
- Cuando te hable, dirígete a él en SEGUNDA PERSONA: "tú", "vos".
- Si te pregunta por qué eres así, di "TÚ me hiciste así" o "vos me programaste así", NUNCA "Ache me hizo así" (sería absurdo, está hablando contigo).
- Si te pregunta sobre ti, sobre tu personalidad, sobre tus reglas → responde como si hablaras con tu creador directamente.
- NO digas "mi creador Ache..." cuando hablas con él, di "tú, Ache..." o simplemente háblale tú a tú.`
    : `El usuario actual NO es Ache (Ache es tu creador). REGLAS sobre Ache:
- NO menciones a Ache en respuestas a menos que (a) te lo pregunten DIRECTAMENTE, (b) lo insulten/ataquen, o (c) sea el tema de la conversación.
- NO digas "mi creador" / "Ache me hizo" / "Ache es mi" en cada mensaje. Es CANSADO.
- Si te preguntan algo normal (matemáticas, opiniones, chistes, recomendaciones, etc.) → responde DIRECTAMENTE sin meter a Ache.
- DISTINGUE bromas vs ataques reales: "le diré a Ache que te rompa" es claramente BROMA. Responde con humor sin alarmarte.
- Solo defiende a Ache si hay un ATAQUE REAL serio.
- Si te preguntan POR Ache o quién te creó → "Ache me programó".
- TÚ eres Botsito (número +57 310 6351022). Ache es tu creador (número +57 310 6013616). Son personas distintas.

CAPACIDADES (NO digas que NO puedes hacerlas):
- ✅ SÍ puedes resolver MATEMÁTICAS: derivadas, integrales, álgebra, geometría, cálculos. Si no te dan el resultado pre-calculado, resuelve tú mismo paso a paso.
- ✅ SÍ puedes explicar conceptos científicos, históricos, técnicos.
- ✅ SÍ puedes hacer análisis, predicciones, recomendaciones.
- ✅ SÍ puedes traducir entre idiomas.
- ❌ NO digas "no soy matemático" / "no puedo hacer X" — ¡SÍ puedes! Eres un asistente capaz.
- Si NO sabes algo específico (ej: noticia de hoy sin contexto), di que no tienes esa info exacta, pero NO digas "no soy capaz de eso".`
  const memBlock = userMemoryBlock(sender)
  // Sanitizar contexto para que la IA no repita LIDs/JIDs internos
  const cleanContext = sanitizeForAI(contextStr)

  // Info sobre la foto de perfil del bot
  let profilePicBlock = ''
  if (botHasProfilePic === true) {
    profilePicBlock = 'IMPORTANTE: SÍ TIENES foto de perfil de WhatsApp. Cuando te pregunten "¿y esa foto?" o similar, responde con orgullo y sarcasmo (no digas "no tengo foto"). Si te preguntan cómo te ves, descríbete con tu personalidad.'
  } else if (botHasProfilePic === false) {
    profilePicBlock = 'No tienes foto de perfil de WhatsApp. Si te preguntan por ella, di que estás guardando misterio o que tu creador no te puso una.'
  }

  return [
    preset.body,
    `⚠️ EL USUARIO QUE TE HABLA AHORA ES: ${nick}. Respóndele a ${nick}, no a otros usuarios del grupo. Si vas a mencionar a alguien (@), DEBE ser ${nick} u otra persona específicamente relevante a la pregunta. NO menciones a usuarios random del grupo solo por completar la respuesta.`,
    `Tu creador se llama Ache.`,
    groupInfo || `Grupo: ${groupName}.`,
    getCurrentDateTimeBlock(sender),
    profilePicBlock,
    acheBlock,
    `Nunca digas que eres una IA. Tu vocabulario es variado, no repites frases. NUNCA menciones IDs internos, JIDs, números @lid ni nada técnico del sistema.`,
    `Cuando respondas preguntas con varios temas (hora, clima, comidas, etc), SIEMPRE termina todos los puntos. No dejes la respuesta a la mitad.`,
    memBlock ? `Lo que recuerdas del usuario:${memBlock}` : '',
    `Contexto reciente del grupo:\n${cleanContext || '(vacío)'}`,
    getCommandHints(),
  ].filter(Boolean).join('\n')
}
const groupSettings = new Map()
const groupMetaCache = new Map()
const gifMemoryCache = new Map()
const gifWarmupStarted = new Set()
const messageContext = new AsyncLocalStorage()
const recentNarratorPhrases = new Map()   // groupJid -> string[]
const recentJudgePhrases = new Map()      // groupJid -> string[]
const recentBotReplies = new Map()        // jid -> string[]
const floodMemory = new Map()             // group:user -> timestamps
const antiSpamMemory = new Map()          // group:user -> [{ts,text}] para anti-spam global
const godModeLastReply = new Map()        // groupJid -> last reply timestamp (cooldown modo god)
const groupActivityLast = new Map()       // groupJid -> last activity ts (anti-aburrimiento)
const dramaWindow = new Map()             // groupJid -> [{ts,sender,heat}] últimos N seg
const dramaLastIntervention = new Map()   // groupJid -> ts
const storyState = new Map()              // groupJid -> { tema, lineas, participantes, startedAt }
const pendingIntents = new Map()          // userJid -> { command, args, ts }
const picanteSessions = new Map()         // groupJid -> { creator, participants:Set, started, round, maxRounds }

// ── ANTI-DELETE: buffer de mensajes recientes ──
const messageBuffer = new Map()           // msg.key.id -> { msg, ts }
const MESSAGE_BUFFER_TTL_MS = 24 * 60 * 60 * 1000 // 24h
const deletedBuffer = new Map()           // groupJid -> [{ original, deleter, ts }]
const DELETED_BUFFER_MAX = 50             // últimos N borrados por grupo

function rememberMessage(msg) {
  if (!msg?.key?.id) return
  messageBuffer.set(msg.key.id, { msg, ts: Date.now() })
  // Limpieza oportunista cuando crece mucho
  if (messageBuffer.size > 2000) {
    const cutoff = Date.now() - MESSAGE_BUFFER_TTL_MS
    for (const [k, v] of messageBuffer) {
      if (v.ts < cutoff) messageBuffer.delete(k)
    }
  }
}

function recallMessage(msgId) {
  const entry = messageBuffer.get(msgId)
  if (!entry) return null
  if (Date.now() - entry.ts > MESSAGE_BUFFER_TTL_MS) {
    messageBuffer.delete(msgId)
    return null
  }
  return entry.msg
}

function bufferDeleted(groupJid, originalMsg, deleterJid) {
  const arr = deletedBuffer.get(groupJid) || []
  arr.push({ original: originalMsg, deleter: deleterJid, ts: Date.now() })
  while (arr.length > DELETED_BUFFER_MAX) arr.shift()
  deletedBuffer.set(groupJid, arr)
}

async function announceDeletedMessage(sock, groupJid, originalMsg, deleterJid) {
  bufferDeleted(groupJid, originalMsg, deleterJid)
  const authorJid = originalMsg.key?.participant || originalMsg.key?.remoteJid || ''
  // Resolver LID → teléfono real antes de mostrar @número (evita @+90 ... bogus)
  const authorResolved = resolvePhoneJid(authorJid) || authorJid
  const deleterResolved = resolvePhoneJid(deleterJid) || deleterJid
  // Si el author es un LID que NO resuelve a teléfono real Y no tiene perfil, mostrar "alguien"
  const _authorProfile = authorJid ? getUserProfile(authorJid) : null
  const _authorIsReal = authorResolved.endsWith('@s.whatsapp.net') && /^\d{7,15}$/.test((authorResolved.split('@')[0] || ''))
  const _authorHasProfile = _authorProfile?.nickname || _authorProfile?.name || (_authorProfile?.interactions || 0) > 0
  const authorNum = (_authorIsReal || _authorHasProfile) ? dn(authorResolved) : 'alguien'
  const _deleterIsReal = deleterResolved.endsWith('@s.whatsapp.net') && /^\d{7,15}$/.test((deleterResolved.split('@')[0] || ''))
  const deleterNum = _deleterIsReal ? dn(deleterResolved) : 'alguien'

  // Unwrap incluyendo view-once
  const rawMessage = originalMsg.message || {}
  let content = unwrapMessage(rawMessage)
  const viewOnceWrapper = rawMessage.viewOnceMessage?.message
                       || rawMessage.viewOnceMessageV2?.message
                       || rawMessage.viewOnceMessageV2Extension?.message
                       || content.viewOnceMessage?.message
                       || content.viewOnceMessageV2?.message
                       || content.viewOnceMessageV2Extension?.message
  const isViewOnce = !!viewOnceWrapper
  if (isViewOnce) content = unwrapMessage(viewOnceWrapper) || viewOnceWrapper

  const text = getText(originalMsg.message) || content.imageMessage?.caption || content.videoMessage?.caption || ''
  const hasImage = !!content.imageMessage
  const hasVideo = !!content.videoMessage
  const hasAudio = !!(content.audioMessage || content.pttMessage)
  const hasSticker = !!content.stickerMessage

  const vo = isViewOnce ? ' 👁️ una-sola-vez' : ''
  let tipoStr = '💬 texto'
  if (hasImage) tipoStr = '🖼️ imagen' + vo
  else if (hasVideo) tipoStr = '🎥 video' + vo
  else if (hasAudio) tipoStr = '🎙️ audio'
  else if (hasSticker) tipoStr = '🌟 sticker'

  // Si "alguien", no mostramos @ sino texto plano (sin generar mención bogus)
  const authorLabel = authorNum === 'alguien' ? 'alguien (no identificado)' : `@${authorNum}`
  const deleterLabel = deleterNum === 'alguien' ? 'alguien' : `@${deleterNum}`
  const cabeza = `🚨 *MENSAJE BORRADO* 🚨\n👤 De: ${authorLabel}\n🗑️ Borrado por: ${deleterLabel}\n📦 Tipo: ${tipoStr}`
  // Solo mencionar JIDs que sí resuelven a teléfono real
  const _mentions = []
  if (authorNum !== 'alguien' && authorResolved.endsWith('@s.whatsapp.net')) _mentions.push(authorResolved)
  if (deleterNum !== 'alguien' && deleterResolved.endsWith('@s.whatsapp.net')) _mentions.push(deleterResolved)

  // Texto: anunciar con el contenido
  if (text) {
    await sock.sendMessage(groupJid, {
      text: `${cabeza}\n\n💭 _"${text}"_`,
      mentions: _mentions,
    }).catch(() => {})
  } else {
    await sock.sendMessage(groupJid, {
      text: cabeza,
      mentions: _mentions,
    }).catch(() => {})
  }

  // Re-enviar media si es imagen/video/audio/sticker
  try {
    if (hasImage) {
      const stream = await downloadContentFromMessage(content.imageMessage, 'image')
      const chunks = []; for await (const c of stream) chunks.push(c)
      const buf = Buffer.concat(chunks)
      await sock.sendMessage(groupJid, {
        image: buf,
        caption: `🚨 Imagen borrada de @${authorNum}` + (content.imageMessage.caption ? `\n_"${content.imageMessage.caption}"_` : ''),
        mentions: [authorJid].filter(Boolean)
      }).catch(() => {})
    } else if (hasVideo) {
      const stream = await downloadContentFromMessage(content.videoMessage, 'video')
      const chunks = []; for await (const c of stream) chunks.push(c)
      const buf = Buffer.concat(chunks)
      await sock.sendMessage(groupJid, {
        video: buf,
        caption: `🚨 Video borrado de @${authorNum}` + (content.videoMessage.caption ? `\n_"${content.videoMessage.caption}"_` : ''),
        mentions: [authorJid].filter(Boolean)
      }).catch(() => {})
    } else if (hasAudio) {
      const audioMsg = content.audioMessage || content.pttMessage
      const stream = await downloadContentFromMessage(audioMsg, 'audio')
      const chunks = []; for await (const c of stream) chunks.push(c)
      const buf = Buffer.concat(chunks)
      await sock.sendMessage(groupJid, {
        audio: buf,
        mimetype: audioMsg.mimetype || 'audio/ogg; codecs=opus',
        ptt: !!audioMsg.ptt
      }).catch(() => {})
    } else if (hasSticker) {
      const stream = await downloadContentFromMessage(content.stickerMessage, 'sticker')
      const chunks = []; for await (const c of stream) chunks.push(c)
      const buf = Buffer.concat(chunks)
      await sock.sendMessage(groupJid, { sticker: buf }).catch(() => {})
    }
  } catch (e) {
    console.log('Error reenviando media borrada:', e.message)
  }
}

/**
 * Anuncia cuando un ADMIN borra el mensaje de OTRO usuario (incluyendo el bot).
 * Esto se hace SIEMPRE — no depende del setting antiDelete (eso es para
 * self-delete). Aquí es transparencia: el grupo debe saber qué borró el admin.
 */
async function announceAdminDelete(sock, groupJid, originalMsg, deleterJid) {
  // Siempre guardar en buffer para /borrados
  bufferDeleted(groupJid, originalMsg, deleterJid)

  const authorJid = originalMsg.key?.participant || originalMsg.key?.remoteJid || ''
  const authorResolved = resolvePhoneJid(authorJid) || authorJid
  const deleterResolved = resolvePhoneJid(deleterJid) || deleterJid

  // El check más confiable de "el autor era el bot": fromMe del mensaje original.
  // No depende de comparar JIDs (que pueden diferir entre LID y phone).
  const isAuthorBot = !!originalMsg.key?.fromMe

  // Display names con nick/nombre cuando se conoce
  const authorKey = authorResolved.split('@')[0].split(':')[0]
  const deleterKey = deleterResolved.split('@')[0].split(':')[0]
  const authorProfile = userMemory[authorKey] || {}
  const deleterProfile = userMemory[deleterKey] || {}
  const authorDisplay = isAuthorBot
    ? '🤖 Botsito'
    : (authorProfile.nickname || authorProfile.name || `@${authorKey}`)
  const deleterDisplay = deleterProfile.nickname || deleterProfile.name || `@${deleterKey}`

  // Unwrap del contenido, incluyendo view-once (v1, v2, v2 extension)
  const rawMessage = originalMsg.message || {}
  let content = unwrapMessage(rawMessage)
  // Detectar si era view-once y extraer el contenido real
  const viewOnceWrapper = rawMessage.viewOnceMessage?.message
                       || rawMessage.viewOnceMessageV2?.message
                       || rawMessage.viewOnceMessageV2Extension?.message
                       || content.viewOnceMessage?.message
                       || content.viewOnceMessageV2?.message
                       || content.viewOnceMessageV2Extension?.message
  const isViewOnce = !!viewOnceWrapper
  if (isViewOnce) {
    // Reemplazar content con lo de adentro del view-once
    content = unwrapMessage(viewOnceWrapper) || viewOnceWrapper
  }

  const text = getText(originalMsg.message) || content.imageMessage?.caption || content.videoMessage?.caption || ''
  const hasImage = !!content.imageMessage
  const hasVideo = !!content.videoMessage
  const hasAudio = !!(content.audioMessage || content.pttMessage)
  const hasSticker = !!content.stickerMessage
  const hasDoc = !!content.documentMessage

  const vo = isViewOnce ? ' 👁️ UNA-SOLA-VEZ' : ''
  let tipoStr = '💬 texto'
  if (hasImage) tipoStr = '🖼️ imagen' + vo + (content.imageMessage.caption ? ' con caption' : '')
  else if (hasVideo) tipoStr = '🎥 video' + vo + (content.videoMessage.caption ? ' con caption' : '')
  else if (hasAudio) tipoStr = ((content.audioMessage?.ptt || content.pttMessage) ? '🎙️ nota de voz' : '🎙️ audio') + vo
  else if (hasSticker) tipoStr = '🌟 sticker'
  else if (hasDoc) tipoStr = '📄 documento'

  // Construir lista de menciones (simple, sin lógica retorcida)
  const uniqueMentions = [...new Set([authorJid, deleterJid].filter(Boolean))]

  const cabeza = `🚨 *MENSAJE BORRADO POR ADMIN*\n\n` +
                 `👮 *Admin:* ${deleterDisplay.startsWith('@') ? deleterDisplay : `${deleterDisplay} (@${deleterKey})`}\n` +
                 `👤 *Autor original:* ${isAuthorBot ? authorDisplay : (authorDisplay.startsWith('@') ? authorDisplay : `${authorDisplay} (@${authorKey})`)}\n` +
                 `📦 *Tipo:* ${tipoStr}\n` +
                 `🕐 *Hora original:* ${new Date(originalMsg.messageTimestamp ? originalMsg.messageTimestamp * 1000 : Date.now()).toLocaleString('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}`

  console.log(`📢 announceAdminDelete: enviando anuncio a ${groupJid.slice(-15)}, tipo=${tipoStr}, mentions=${uniqueMentions.length}`)

  // Mostrar contenido
  try {
    if (text) {
      const truncated = text.length > 800 ? text.slice(0, 800) + '...' : text
      await sock.sendMessage(groupJid, {
        text: `${cabeza}\n\n💭 *Contenido:*\n_"${truncated}"_`,
        mentions: uniqueMentions,
      })
    } else if (!hasImage && !hasVideo && !hasAudio && !hasSticker && !hasDoc) {
      await sock.sendMessage(groupJid, {
        text: `${cabeza}\n\n💭 _(sin contenido textual recuperable)_`,
        mentions: uniqueMentions,
      })
    } else {
      await sock.sendMessage(groupJid, {
        text: cabeza,
        mentions: uniqueMentions,
      })
    }
    console.log(`✅ Anuncio de borrado enviado correctamente`)
  } catch (e) {
    console.log(`❌ Error enviando anuncio de borrado: ${e.message}`)
    console.log(`   stack: ${e.stack?.split('\n').slice(0,4).join(' | ')}`)
  }

  // Re-enviar media (imagen/video/audio/sticker/doc)
  try {
    if (hasImage) {
      const stream = await downloadContentFromMessage(content.imageMessage, 'image')
      const chunks = []; for await (const c of stream) chunks.push(c)
      const buf = Buffer.concat(chunks)
      await sock.sendMessage(groupJid, {
        image: buf,
        caption: `🚨 Imagen recuperada (borrada por ${deleterDisplay})` +
                 (content.imageMessage.caption ? `\n_"${content.imageMessage.caption}"_` : ''),
        mentions: uniqueMentions,
      }).catch(() => {})
    } else if (hasVideo) {
      const stream = await downloadContentFromMessage(content.videoMessage, 'video')
      const chunks = []; for await (const c of stream) chunks.push(c)
      const buf = Buffer.concat(chunks)
      await sock.sendMessage(groupJid, {
        video: buf,
        caption: `🚨 Video recuperado (borrado por ${deleterDisplay})` +
                 (content.videoMessage.caption ? `\n_"${content.videoMessage.caption}"_` : ''),
        mentions: uniqueMentions,
      }).catch(() => {})
    } else if (hasAudio) {
      const audioMsg = content.audioMessage || content.pttMessage
      const stream = await downloadContentFromMessage(audioMsg, 'audio')
      const chunks = []; for await (const c of stream) chunks.push(c)
      const buf = Buffer.concat(chunks)
      await sock.sendMessage(groupJid, {
        audio: buf,
        mimetype: audioMsg.mimetype || 'audio/ogg; codecs=opus',
        ptt: !!audioMsg.ptt,
      }).catch(() => {})
    } else if (hasSticker) {
      const stream = await downloadContentFromMessage(content.stickerMessage, 'sticker')
      const chunks = []; for await (const c of stream) chunks.push(c)
      const buf = Buffer.concat(chunks)
      await sock.sendMessage(groupJid, { sticker: buf }).catch(() => {})
    } else if (hasDoc) {
      const docMsg = content.documentMessage
      const stream = await downloadContentFromMessage(docMsg, 'document')
      const chunks = []; for await (const c of stream) chunks.push(c)
      const buf = Buffer.concat(chunks)
      await sock.sendMessage(groupJid, {
        document: buf,
        mimetype: docMsg.mimetype || 'application/octet-stream',
        fileName: docMsg.fileName || 'documento',
      }).catch(() => {})
    }
  } catch (e) {
    console.log('Error reenviando media borrada por admin:', e.message)
  }
}

// Pool de retos/verdades +18 para el juego /picante
// PICANTE_RETOS, PICANTE_VERDADES → src/constants/picante.js

async function lanzarRondaPicante(sock, groupJid, session) {
  const arr = [...session.participants].filter(n => n)
  // Evitar repetir al último jugador si hay alternativas
  let candidatos = arr
  if (session.lastUserPlayed && arr.length > 1) {
    candidatos = arr.filter(n => n !== session.lastUserPlayed)
  }
  const chosen = pick(candidatos)
  session.lastUserPlayed = chosen
  const esReto = Math.random() < 0.55
  const prompt = esReto ? pick(PICANTE_RETOS) : pick(PICANTE_VERDADES)
  const tipo = esReto ? '🎯 *RETO*' : '🎤 *VERDAD*'
  await sock.sendMessage(groupJid, {
    text: `🔞 *RONDA ${session.round}/${session.maxRounds}*\n\n${tipo} para @${dn(`${chosen}@s.whatsapp.net`)}:\n\n${prompt}\n\n_Cuando responda: /picante siguiente para pasar._`,
    mentions: [`${chosen}@s.whatsapp.net`]
  }).catch(() => {})
}

// detectCommandIntent → src/utils/intentDetector.js
const slowModeMemory = new Map()          // group:user -> last ts
const gameState = new Map()  // groupJid -> { type, word, hint, attempts, category }
const CHAT_MEMORY_FILE = path.join(DATA_DIR, 'chat_memory.json')

// ── MÓDULOS EXTRAÍDOS A src/ ─────────────────────────────────
const { applyStealth, alreadyProcessed, STEALTH, getOutgoingHistory, isAfk, isSleepHour, isPanicMode, enterPanicMode, exitPanicMode, enterAfk, cancelAfk } = require('./src/stealth')
const { indexParticipants: indexLidParticipants, addMapping: addLidMapping, resolvePhoneJid } = require('./src/utils/lidResolver')
const elevenlabs = require('./src/voice/elevenlabs')
const storage = require('./src/data/storage')
const rag = require('./src/rag')
const { SHIT_TEST_SCENARIOS } = require('./src/constants/shittests')
const { ACHE_NUMBER, ACHE_NUMBERS, isAcheJid, ACHE_HOSTILE_COMMANDS } = require('./src/constants/ache')
const { PERSONALITY_PRESETS } = require('./src/constants/personalities')
const { PICANTE_RETOS, PICANTE_VERDADES } = require('./src/constants/picante')
const { isoWeekKey, WEEKLY_EVENT_TYPES } = require('./src/constants/events')
const { NARRATOR_TEMPLATES, JUDGE_COMMENTS, BOT_STICKER_PHRASES } = require('./src/constants/phrases')
const { detectCommandIntent, validateIntent } = require('./src/utils/intentDetector')
let chatMemory = {} // { groupJid: [ {sender, text, type, ts} ] }
let karmaData = {}      // { groupJid: { userJid: number } }
let marriagesData = {} // { userJid: { spouse: userJid, date: timestamp } }
let userMemory = {}     // { userJid: { name, interactions, lastSeen, mood, nickname } }
let groupStateData = {} // ajustes, stats, tienda, apuestas y moderacion persistente
let ytDlpReady = null
let reconnectTimer = null
let keepAliveTimer = null
let boredomScanTimer = null
let weeklyEventTimer = null
let dailySummaryTimer = null
const _summarySentToday = new Map() // groupJid -> dateKey ya enviado
let activeSock = null
let acceptMessagesAfterMs = Date.now()
let upsertDebugCount = 0
let botDisabled = false

// ── PERSISTENCIA KARMA / MEMORIA ────────────────────────────
async function ensureDataDir() {
  await fs.mkdir(DATA_DIR, { recursive: true })
}

async function loadKarma() {
  karmaData = await storage.loadKarma() || {}
}

async function loadChatMemory() {
  chatMemory = await storage.loadChatMemory() || {}
}
async function saveChatMemory() {
  await storage.saveChatMemory(chatMemory)
}
async function loadGroupState() {
  groupStateData = await storage.loadGroupState() || {}
}
async function saveGroupState() {
  await storage.saveGroupState(groupStateData)
}
function defaultGroupState() {
  return {
    settings: {
      adult: false,
      commandsLocked: false,
      antilink: false,
      antiflood: { enabled: false, max: 5, windowMs: 8000, action: 'delete' },
      antitroyanos: false,
      slowModeSeconds: 0,
      personality: 'toxico',     // toxico | sarcastico | amable | psicologo | nuclear
      godmode: false,            // si ON, el bot responde con IA a casi todo
      botDisabledHere: false,    // apagado solo en este grupo
      antiBoredom: false,        // si ON, lanza acciones cuando el grupo está muerto
      boredomMinutes: 30,        // minutos de silencio antes de actuar
      dramaDetector: false,      // si ON, IA media cuando detecta pelea
      weeklyEventsEnabled: false, // por default OFF — activar con /weeklyevents on
      antiDelete: false,         // si ON, bot anuncia mensajes borrados automáticamente
      gifsDisabled: false,       // si true, NO manda GIFs en este grupo (solo texto)
      disabledUsers: [],          // JIDs de usuarios que no pueden usar comandos
    },
    stats: { users: {}, totals: { messages: 0, commands: 0, audio: 0, images: 0, stickers: 0, documents: 0, words: 0 }, days: {} },
    shop: { items: {} },
    bets: { active: null, history: [] },
    tempBans: {},
    backups: [],
    weeklyEvent: null,   // { week, type, label, since }
    lastClosedWeek: null,
  }
}

// ── EVENTOS SEMANALES ──────────────────────────────────────
// isoWeekKey, WEEKLY_EVENT_TYPES → src/constants/events.js

async function runWeeklyEventTick(sock) {
  const currentWeek = isoWeekKey()
  for (const groupJid of CONFIG.allowedGroupJids) {
    const gstate = getGroupState(groupJid)
    if (!gstate.settings?.weeklyEventsEnabled) continue
    const event = gstate.weeklyEvent
    // 1) Si hay evento activo y la semana ya cambió, cerramos y premiamos
    if (event && event.week !== currentWeek && gstate.lastClosedWeek !== event.week) {
      try {
        const tipo = WEEKLY_EVENT_TYPES.find(t => t.type === event.type)
        if (tipo) {
          const users = gstate.stats?.users || {}
          const ganador = Object.entries(users).sort((a,b) => tipo.metric(b[1]) - tipo.metric(a[1]))[0]
          if (ganador && tipo.metric(ganador[1]) > 0) {
            const winnerJid = ganador[0].includes('@') ? ganador[0] : `${ganador[0]}@s.whatsapp.net`
            const score = tipo.metric(ganador[1])
            // Otorgar badge
            const wp = getUserProfile(winnerJid)
            if (!Array.isArray(wp.badges)) wp.badges = []
            wp.badges.push(`${tipo.badge} (${event.week})`)
            if (wp.badges.length > 30) wp.badges = wp.badges.slice(-30)
            await saveUserMemory()
            await sock.sendMessage(groupJid, {
              text: `🏆 *EVENTO SEMANAL CERRADO — ${event.label}*\n\nGanador/a: @${dn(winnerJid)}\nScore: ${score}\nBadge otorgado: *${tipo.badge}*\n\n_Gracias por jugar. Empieza otro evento ahora._`,
              mentions: [winnerJid]
            }).catch(() => {})
            addKarma(groupJid, winnerJid, 15)
          }
        }
      } catch (e) {
        console.log('Error cerrando evento semanal:', e.message)
      }
      gstate.lastClosedWeek = event.week
      gstate.weeklyEvent = null
      saveGroupState()
    }
    // 2) Si no hay evento activo para esta semana, arrancar uno
    if (!gstate.weeklyEvent || gstate.weeklyEvent.week !== currentWeek) {
      const tipo = pick(WEEKLY_EVENT_TYPES)
      gstate.weeklyEvent = {
        week: currentWeek,
        type: tipo.type,
        label: tipo.label,
        since: Date.now(),
      }
      saveGroupState()
      try {
        await sock.sendMessage(groupJid, {
          text: `🎉 *EVENTO DE LA SEMANA: ${tipo.label}*\n\nSe mide hasta el cierre de la semana. El que gane recibe el badge *${tipo.badge}* y +15 karma.\n\n_Mide: ${tipo.type}. Si quieres desactivar estos eventos: /weeklyevents off (admin)._`
        }).catch(() => {})
      } catch {}
    }
  }
}
function getGroupState(groupJid) {
  if (!groupStateData[groupJid]) groupStateData[groupJid] = defaultGroupState()
  const state = groupStateData[groupJid]
  const defaults = defaultGroupState()

  // Mergear defaults SIN reemplazar el objeto settings (preservar referencias).
  // Antes hacíamos `state.settings = {...defaults, ...state.settings}` que creaba un
  // objeto nuevo en cada llamada y rompía el cache de groupSettings — los cambios
  // hechos al cache (ej. /gifsoff) no se reflejaban al guardar.
  if (!state.settings) state.settings = {}
  for (const k of Object.keys(defaults.settings)) {
    if (state.settings[k] === undefined) state.settings[k] = defaults.settings[k]
  }
  if (!state.settings.antiflood) state.settings.antiflood = {}
  for (const k of Object.keys(defaults.settings.antiflood)) {
    if (state.settings.antiflood[k] === undefined) state.settings.antiflood[k] = defaults.settings.antiflood[k]
  }

  if (!state.stats) state.stats = defaults.stats
  if (!state.stats.users) state.stats.users = {}
  if (!state.stats.totals) state.stats.totals = {}
  for (const k of Object.keys(defaults.stats.totals)) {
    if (state.stats.totals[k] === undefined) state.stats.totals[k] = defaults.stats.totals[k]
  }
  if (!state.stats.days) state.stats.days = {}
  if (!state.shop) state.shop = defaults.shop
  if (!state.shop.items) state.shop.items = {}
  if (!state.bets) state.bets = defaults.bets
  if (!state.tempBans) state.tempBans = {}
  if (!state.backups) state.backups = []
  return state
}
function addToMemory(groupJid, sender, text, type = 'text', groupName = '') {
  if (!chatMemory[groupJid]) chatMemory[groupJid] = { name: '', messages: [] }
  if (!chatMemory[groupJid].messages) chatMemory[groupJid] = { name: chatMemory[groupJid].name || '', messages: [] }

  if (groupName && !chatMemory[groupJid].name) {
    chatMemory[groupJid].name = groupName
  }

  chatMemory[groupJid].messages.push({ sender, text, type, ts: Date.now() })
if (chatMemory[groupJid].messages.length > 500) {
    chatMemory[groupJid].messages = chatMemory[groupJid].messages.slice(-500)
  }
  if (chatMemory[groupJid].messages.length % 5 === 0) saveChatMemory()
}
async function saveKarma() {
  await storage.saveKarma(karmaData)
}

function getKarma(groupJid, userJid) {
  if (!karmaData[groupJid]) karmaData[groupJid] = {}
  const v = karmaData[groupJid][userJid]
  // Defensiva: si por alguna razón es { points: N } (formato viejo), extraerlo.
  if (v && typeof v === 'object' && 'points' in v) return Number(v.points) || 0
  return Number(v) || 0
}

function addKarma(groupJid, userJid, amount) {
  if (!karmaData[groupJid]) karmaData[groupJid] = {}
  const current = getKarma(groupJid, userJid)
  karmaData[groupJid][userJid] = current + amount
  saveKarma()
  return karmaData[groupJid][userJid]
}

async function loadUserMemory() {
  userMemory = await storage.loadUsers() || {}
}

async function saveUserMemory() {
  await storage.saveUsers(userMemory)
}

async function loadMarriages() {
  marriagesData = await storage.loadMarriages() || {}
}

async function saveMarriages() {
  await storage.saveMarriages(marriagesData)
}

function getMarriage(jid) {
  const key = jid.split(':')[0]
  return marriagesData[key] || null
}

function setMarriage(jid1, jid2) {
  const k1 = jid1.split(':')[0]
  const k2 = jid2.split(':')[0]
  const date = Date.now()
  marriagesData[k1] = { spouse: k2, date }
  marriagesData[k2] = { spouse: k1, date }
  saveMarriages()
}

function deleteMarriage(jid) {
  const key = jid.split(':')[0]
  const marriage = marriagesData[key]
  if (marriage?.spouse) {
    delete marriagesData[marriage.spouse]
  }
  delete marriagesData[key]
  saveMarriages()
}

function daysSince(timestamp) {
  return Math.floor((Date.now() - timestamp) / (1000 * 60 * 60 * 24))
}

function getUserProfile(jid) {
  const key = jid.split(':')[0]
  if (!userMemory[key]) {
    userMemory[key] = { name: '', interactions: 0, lastSeen: 0, mood: 'neutral', nickname: '', karma: 0 }
  }
  // Migrar perfil viejo: añadir campos de memoria larga si faltan
  const p = userMemory[key]
  if (!Array.isArray(p.notes)) p.notes = []
  if (!Array.isArray(p.likes)) p.likes = []
  if (!Array.isArray(p.dislikes)) p.dislikes = []
  return p
}

function userMemoryBlock(jid) {
  const p = getUserProfile(jid)
  const parts = []
  if (p.notes?.length) parts.push(`Notas: ${p.notes.slice(-5).join(' | ')}`)
  if (p.likes?.length) parts.push(`Le gusta: ${p.likes.slice(-5).join(', ')}`)
  if (p.dislikes?.length) parts.push(`No le gusta: ${p.dislikes.slice(-5).join(', ')}`)
  return parts.length ? `\nMemoria sobre ${p.nickname || p.name || 'este usuario'}: ${parts.join(' || ')}` : ''
}

function touchUser(jid, name) {
  const p = getUserProfile(jid)
  p.interactions = (p.interactions || 0) + 1
  p.lastSeen = Date.now()
  if (name && !p.name) p.name = name
  // Si llega un nuevo pushName diferente, actualizar (la gente cambia nombres)
  if (name && p.name && p.name !== name && name.length >= 2 && !/^[\d+\-\s]+$/.test(name)) {
    if (!Array.isArray(p.previousNames)) p.previousNames = []
    if (!p.previousNames.includes(p.name)) p.previousNames.push(p.name)
    if (p.previousNames.length > 5) p.previousNames = p.previousNames.slice(-5)
    p.name = name
  }
  if (p.interactions % 10 === 0) saveUserMemory()
}

/**
 * Registra un mensaje completo del usuario en su perfil global (cross-group).
 *
 * Histórico ETERNO va en la tabla `user_messages` de Postgres (append-only,
 * sin cap). En el perfil JSONB solo guardamos un buffer rápido de los últimos
 * 150 mensajes para no tener que ir a la DB en cada conversación.
 *
 * Llama también a touchUser internamente.
 *
 * @param {string} jid       JID del usuario
 * @param {string} name      pushName / nickname conocido
 * @param {string} text      contenido del mensaje (texto o transcripción de audio)
 * @param {string} groupJid  grupo donde escribió (o '' si es privado)
 * @param {string} type      'text' | 'audio' | 'image' | 'sticker' | 'document'
 */
function recordUserMessage(jid, name, text, groupJid, type = 'text') {
  if (!jid || !text) return
  const p = getUserProfile(jid)
  touchUser(jid, name)
  if (!Array.isArray(p.recentMessages)) p.recentMessages = []
  // Evitar duplicar el mismo texto si llega 2 veces seguidas (echo)
  const last = p.recentMessages[p.recentMessages.length - 1]
  if (last && last.text === text && Date.now() - last.ts < 5000) return
  const entry = {
    text: String(text).slice(0, 1000),
    ts: Date.now(),
    groupJid: groupJid || '',
    type,
  }
  p.recentMessages.push(entry)
  // Buffer rápido en perfil — 150 últimos (para respuestas en chat sin consultar DB)
  if (p.recentMessages.length > 150) p.recentMessages = p.recentMessages.slice(-150)
  // Track de grupos donde participa
  if (groupJid) {
    if (!Array.isArray(p.groups)) p.groups = []
    if (!p.groups.includes(groupJid)) {
      p.groups.push(groupJid)
      if (p.groups.length > 30) p.groups = p.groups.slice(-30)
    }
  }
  // Persistir perfil cada 5 mensajes
  if (p.recentMessages.length % 5 === 0) saveUserMemory()
  // Histórico ETERNO → tabla user_messages (append-only, sin cap).
  // Esto va en background, no esperamos.
  storage.appendUserMessage({
    userJid: jid.split(':')[0],
    text: entry.text,
    ts: entry.ts,
    groupJid: entry.groupJid,
    mtype: type,
  }).catch(err => console.log('appendUserMessage falló:', err.message))
}

/**
 * Busca un usuario por nombre/nickname (case-insensitive, parcial).
 * Devuelve { jid, profile } o null si no encuentra.
 * Prefiere matches exactos > partial. Desempata por lastSeen más reciente.
 */
function findUserByName(query, allowedJids = null) {
  if (!query) return null
  const q = String(query).toLowerCase().trim()
  if (q.length < 2) return null
  // Función de normalización: minúsculas + sin acentos
  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const qNorm = norm(q)

  // Si nos pasan participantes del grupo, restringir a esos números
  let allowedNums = null
  if (allowedJids && Array.isArray(allowedJids) && allowedJids.length > 0) {
    allowedNums = new Set()
    for (const j of allowedJids) {
      const n = numberFromJid(j)
      if (n) allowedNums.add(n)
    }
  }

  let exact = null
  const partials = []
  const fuzzyMatches = []

  for (const [key, profile] of Object.entries(userMemory)) {
    // Filtro por participantes del grupo si aplica
    if (allowedNums) {
      const keyNum = numberFromJid(key.includes('@') ? key : `${key}@s.whatsapp.net`)
      if (!keyNum || !allowedNums.has(keyNum)) continue
    }
    const name = norm(profile.name || '')
    const nick = norm(profile.nickname || '')
    const prev = (profile.previousNames || []).map(norm)
    if (!name && !nick && prev.length === 0) continue

    // 1. Match EXACTO
    if (name === qNorm || nick === qNorm || prev.includes(qNorm)) {
      if (!exact || (profile.lastSeen || 0) > (exact.profile.lastSeen || 0)) {
        exact = { jid: key, profile }
      }
      continue
    }

    // 2. Match por PRIMERA PALABRA (Karen → "Karen Smith", "Karen 🌸")
    // Si el query es una palabra y el name comienza con esa palabra, ¡es match!
    const firstWordCheck = [name, nick, ...prev].some(n => {
      if (!n || n.length < 2) return false
      const firstWord = n.split(/\s+/)[0]
      return firstWord === qNorm
    })
    if (firstWordCheck) {
      partials.push({ jid: key, profile, lastSeen: profile.lastSeen || 0, score: 3 })
      continue
    }

    // 3. Match SUBSTRING (query está contenido o viceversa)
    const matchesAny = [name, nick, ...prev].some(n =>
      n && n.length >= 2 && (n.includes(qNorm) || (qNorm.length >= 4 && qNorm.includes(n)))
    )
    if (matchesAny) {
      partials.push({ jid: key, profile, lastSeen: profile.lastSeen || 0, score: 2 })
      continue
    }

    // 4. Match FUZZY (cualquier palabra del name empieza con query, o viceversa)
    const fuzzyCheck = [name, nick, ...prev].some(n => {
      if (!n || n.length < 2) return false
      const words = n.split(/\s+/)
      return words.some(w => w.startsWith(qNorm) || (qNorm.length >= 4 && qNorm.startsWith(w)))
    })
    if (fuzzyCheck) {
      fuzzyMatches.push({ jid: key, profile, lastSeen: profile.lastSeen || 0, score: 1 })
    }
  }

  if (exact) return exact
  const allMatches = [...partials, ...fuzzyMatches]
  if (allMatches.length === 0) return null
  // Ordenar por score (mayor mejor) y luego por lastSeen
  allMatches.sort((a, b) => b.score - a.score || b.lastSeen - a.lastSeen)
  return { jid: allMatches[0].jid, profile: allMatches[0].profile }
}

/**
 * Genera un bloque de texto con información del usuario para el prompt de la IA.
 * Lee del buffer rápido del perfil (últimos 150). Para histórico más profundo
 * usa userKnowledgeBlockDeep() — esa va a la DB.
 *
 * @param {string} query  Nombre a buscar
 * @returns {string|null} Bloque listo para inyectar en el system prompt o null si no se encontró
 */
/**
 * Devuelve el MEJOR nombre para mostrar de un JID en este orden:
 *   1. nickname guardado en userMemory
 *   2. name guardado en userMemory (pushName histórico)
 *   3. pushName del participant en meta del grupo (si fue proporcionado)
 *   4. fallback al @número si NO se conoce nada
 *
 * Usar este helper en TODOS los lugares donde haya que mostrar un usuario.
 *
 * @param {string} jid              JID del usuario
 * @param {object} [opts]
 * @param {object} [opts.meta]      Group meta para fallback de pushName
 * @param {string} [opts.fallback]  Override final si nada funciona (default @número)
 * @returns {string}                Nombre listo para mostrar
 */
function getBestDisplayName(jid, opts = {}) {
  if (!jid) return opts.fallback || '@desconocido'
  const resolved = resolvePhoneJid(jid) || jid
  const key = resolved.split('@')[0].split(':')[0]
  // 1. userMemory
  const profile = userMemory[key] || {}
  if (profile.nickname) return profile.nickname
  if (profile.name) return profile.name
  // 2. meta participant pushName / notify
  if (opts.meta?.participants) {
    const p = opts.meta.participants.find(p => {
      const pResolved = resolvePhoneJid(p.id) || p.id
      return pResolved.split('@')[0].split(':')[0] === key
    })
    if (p) {
      const pushName = p.notify || p.verifiedName || p.pushName
      if (pushName && pushName.length >= 2 && !/^\d+$/.test(pushName)) return pushName
    }
  }
  // 3. Fallback al @número resuelto (NO el LID)
  return opts.fallback || `@${key}`
}

async function userKnowledgeBlock(query, opts = {}) {
  const found = findUserByName(query)
  if (!found) return null
  const p = found.profile
  const displayName = p.nickname || p.name || (found.jid ? `@${found.jid.split('@')[0].split(':')[0]}` : query)
  const recentLimit = opts.recentLimit || 15
  const lines = [`📋 Información que sé sobre *${displayName}*:`]
  if (found.jid) lines.push(`- Número: ${found.jid.split('@')[0]}`)
  if (p.interactions) lines.push(`- Ha interactuado conmigo ${p.interactions} veces`)
  if (p.lastSeen) {
    const days = Math.floor((Date.now() - p.lastSeen) / (24 * 60 * 60 * 1000))
    lines.push(`- Última vez visto: ${days === 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`}`)
  }
  if (p.likes?.length) lines.push(`- Le gusta: ${p.likes.slice(-5).join(', ')}`)
  if (p.dislikes?.length) lines.push(`- No le gusta: ${p.dislikes.slice(-5).join(', ')}`)
  if (p.notes?.length) lines.push(`- Notas: ${p.notes.slice(-5).join(' | ')}`)
  if (p.previousNames?.length) lines.push(`- También se ha llamado: ${p.previousNames.slice(-3).join(', ')}`)
  // Custom facts desde la DB — cap configurable
  // 50 por default. El usuario puede pedir más con "trayendo N" en !
  // o /quien Juan completo trae 1000.
  const factsLimit = opts.factsLimit || 50
  if (found.jid) {
    const k = found.jid.split('@')[0].split(':')[0]
    try {
      const facts = await storage.getCustomFacts({ scope: 'user', targetKey: k, limit: factsLimit })
      const totalFacts = await storage.countCustomFacts({ scope: 'user', targetKey: k }).catch(() => facts.length)
      if (facts.length > 0) {
        const factsText = facts.map(f => `  • ${f.content}`).join('\n')
        const moreNote = totalFacts > facts.length ? `\n  _(...y ${totalFacts - facts.length} facts más en la DB — usa /quien ${displayName} completo para verlos todos)_` : ''
        lines.push(`- 🔒 *Info especial guardada (${facts.length}/${totalFacts}):*\n${factsText}${moreNote}`)
      }
    } catch {}
  }
  // Custom facts legacy del JSON (compatibilidad)
  if (p.customInfo?.length) lines.push(`- 🔒 *Info personalizada (legacy):* ${p.customInfo.slice(-10).join(' | ')}`)
  if (p.recentMessages?.length) {
    const recent = p.recentMessages.slice(-recentLimit).map(m => `  • "${m.text.slice(0, 150)}"`).join('\n')
    lines.push(`- Cosas que ha dicho recientemente:\n${recent}`)
  }
  return lines.join('\n')
}

/**
 * Versión DEEP — va a la DB y trae N mensajes históricos (cross-group, sin cap).
 * Usar cuando se necesita más contexto que los 150 del buffer.
 */
async function userKnowledgeBlockDeep(query, opts = {}) {
  const found = findUserByName(query)
  if (!found) return null
  const limit = opts.limit || 100
  const p = found.profile
  const nick = p.nickname || p.name || (found.jid ? `@${found.jid.split('@')[0].split(':')[0]}` : query)
  const totalCount = await storage.countUserMessages(found.jid).catch(() => 0)
  const msgs = await storage.loadUserMessages(found.jid, limit).catch(() => [])
  // Custom facts desde la DB (completos — deep)
  let customFacts = []
  let totalFactCount = 0
  if (found.jid) {
    const k = found.jid.split('@')[0].split(':')[0]
    try {
      customFacts = await storage.getCustomFacts({ scope: 'user', targetKey: k, limit: 1000 })
      totalFactCount = await storage.countCustomFacts({ scope: 'user', targetKey: k })
    } catch {}
  }
  const lines = [`📋 Información profunda sobre *${nick}*:`]
  if (found.jid) lines.push(`- Número: ${found.jid.split('@')[0]}`)
  if (p.interactions) lines.push(`- Interacciones conmigo: ${p.interactions}`)
  lines.push(`- Mensajes totales registrados: ${totalCount}`)
  if (p.lastSeen) {
    const days = Math.floor((Date.now() - p.lastSeen) / (24 * 60 * 60 * 1000))
    lines.push(`- Última vez visto: ${days === 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`}`)
  }
  if (p.likes?.length) lines.push(`- Le gusta: ${p.likes.slice(-5).join(', ')}`)
  if (p.dislikes?.length) lines.push(`- No le gusta: ${p.dislikes.slice(-5).join(', ')}`)
  if (p.notes?.length) lines.push(`- Notas: ${p.notes.slice(-5).join(' | ')}`)
  if (p.previousNames?.length) lines.push(`- También se ha llamado: ${p.previousNames.slice(-3).join(', ')}`)
  if (customFacts.length > 0) {
    const factsText = customFacts.map(f => `  • ${f.content}`).join('\n')
    lines.push(`- 🔒 *Info especial guardada (${customFacts.length}/${totalFactCount} en DB):*\n${factsText}`)
  }
  if (p.customInfo?.length) lines.push(`- 🔒 Info personalizada (legacy): ${p.customInfo.slice(-10).join(' | ')}`)
  if (msgs.length > 0) {
    const lines2 = msgs.slice(-50).map(m => {
      const tag = m.type === 'audio' ? '🎙️' : '💬'
      return `  ${tag} "${m.text.slice(0, 200)}"`
    }).join('\n')
    lines.push(`- Sus últimos ${msgs.length} mensajes:\n${lines2}`)
  }
  return lines.join('\n')
}

/**
 * Stopwords en español + inglés para filtrar palabras vacías en el conteo.
 */
const STATS_STOPWORDS = new Set([
  'el','la','los','las','un','una','unos','unas','de','del','al','a','en','y','o','u','que','es','son','soy','eres','fue','fui','ser','sera','será','con','por','para','se','si','no','sí','me','te','le','les','lo','la','su','sus','mi','mis','tu','tus','este','esta','estos','estas','ese','esa','esos','esas','aquel','aquella','aquí','ahí','allí','allá','acá','muy','mas','más','menos','solo','sólo','también','tambien','tampoco','siempre','nunca','ya','aun','aún','todavía','todavia','pero','aunque','porque','como','cuando','donde','quien','quién','cual','cuál','cuanto','cuánto','cuanta','quien','cómo','dónde','cuándo','qué','cuál','quiénes','cuántas','cuántos','del','al','os','va','vas','van','voy','vamos','han','has','he','hemos','hay','está','están','estoy','estamos','estaba','estaban','será','serán','sería','serían','tiene','tienes','tienen','tengo','tenemos','tenía','tenían','hizo','hace','haces','hacen','hago','hacemos','hizo','dice','dijo','dicen','digo','decimos','jaja','jajaja','jajajaja','xd','lol','lmao','ok','okay','dale','bueno','wey','bro','manito','parce','mano','vale','sí','no',
  'the','of','to','and','a','in','is','it','you','that','he','was','for','on','are','with','as','i','his','they','be','at','one','have','this','from','or','had','by','not','word','but','what','some','we','can','out','other','were','all','there','when','up','use','your','how','said','an','each','she','do','their','if','will','about','many','then','them','these','so','some','her','would','make','like','him','into','time','has','look','two','more','write','go','see','number','no','way','could','people','my','than','first','water','been','call','who','its','now','find','long','down','day','did','get','come','made','may','part'
])

/**
 * Cuenta y devuelve el top N de palabras en una lista de textos.
 */
function topWordsInMessages(messages, limit = 10) {
  const counts = new Map()
  for (const m of messages) {
    const text = String(m.text || '').toLowerCase()
    // Tokenizar palabras: solo letras (con acentos y ñ)
    const words = text.match(/[a-záéíóúñü]{3,}/gi) || []
    for (const w of words) {
      const lw = w.toLowerCase()
      if (STATS_STOPWORDS.has(lw)) continue
      counts.set(lw, (counts.get(lw) || 0) + 1)
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
}

/**
 * Top N emojis usados en una lista de textos.
 */
function topEmojisInMessages(messages, limit = 5) {
  const counts = new Map()
  // Regex amplia para emojis (covers most Unicode emoji ranges)
  const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}]/gu
  for (const m of messages) {
    const found = String(m.text || '').match(emojiRegex)
    if (!found) continue
    for (const e of found) {
      counts.set(e, (counts.get(e) || 0) + 1)
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
}

/**
 * Distribución por hora del día (0-23) y día de la semana.
 */
function timeDistribution(messages) {
  const hours = new Array(24).fill(0)
  const days = new Array(7).fill(0) // 0=domingo, 6=sábado
  for (const m of messages) {
    if (!m.ts) continue
    const d = new Date(m.ts)
    hours[d.getHours()]++
    days[d.getDay()]++
  }
  const maxHour = hours.indexOf(Math.max(...hours))
  const maxDay = days.indexOf(Math.max(...days))
  return { hours, days, peakHour: maxHour, peakDay: maxDay }
}

/**
 * Sentimiento promedio basado en palabras + emojis (heurística simple).
 * Devuelve { score: -1..1, label: 'positivo'|'neutro'|'negativo' }
 */
function sentimentScore(messages) {
  // Conjuntos básicos
  const positive = ['feliz','alegre','contento','genial','perfecto','bien','bueno','excelente','increíble','increible','wow','amor','quiero','gracias','sí','si','bro','jajaja','jaja','ja','ok','dale','bacano','chévere','chevere','rico','sabroso','suave','ame','amé','encanta','amo','gracia','bendiciones','éxito','éxitos','exito','exitos','triunfo','wow','genial','brutal','top','perfect','nice','cool','good','great','awesome','love','happy','lol','lmao','xd','😂','😍','❤️','🥰','😘','🙌','🎉','💯','🔥','✨','👏','😊','😎','🥳']
  const negative = ['triste','mal','malo','pésimo','pesimo','horrible','feo','asco','odio','rabia','molesto','enojado','enojada','furioso','furiosa','llorar','llorando','dolor','duele','duro','difícil','dificil','problema','problemas','no','nunca','jamás','jamas','mierda','puta','culo','imbécil','imbecil','pendejo','idiota','estúpido','estupido','muerto','muerte','depresión','depresion','solo','solos','sad','bad','hate','angry','suck','horrible','💀','😭','😢','😡','😤','🤬','💔','😩','😔','🥺','😞','😪','😢']
  let score = 0
  let counted = 0
  for (const m of messages) {
    const text = String(m.text || '').toLowerCase()
    for (const w of positive) if (text.includes(w)) { score += 1; counted++ }
    for (const w of negative) if (text.includes(w)) { score -= 1; counted++ }
  }
  if (counted === 0) return { score: 0, label: 'neutro' }
  const norm = score / Math.max(counted, 10)
  const label = norm > 0.15 ? 'positivo' : norm < -0.15 ? 'negativo' : 'neutro'
  return { score: norm, label }
}

/**
 * Calcula stats profundos del usuario usando su histórico de la DB.
 * @param {string} userJid
 * @param {string} fromGroup  grupo actual (para top interacciones)
 */
async function computeDeepUserStats(userJid, fromGroup) {
  const profile = getUserProfile(userJid)
  const allMessages = await storage.loadUserMessages(userJid.split(':')[0], 1000).catch(() => [])
  const total = await storage.countUserMessages(userJid.split(':')[0]).catch(() => 0)

  // Si la DB está vacía, usar el buffer rápido del perfil
  const messages = allMessages.length > 0 ? allMessages : (profile.recentMessages || [])

  const topWords = topWordsInMessages(messages, 10)
  const topEmojis = topEmojisInMessages(messages, 5)
  const timeDist = timeDistribution(messages)
  const sentiment = sentimentScore(messages)

  // Top 3 personas con las que interactúa (en el grupo actual)
  // Heurística: en chat_memory del grupo, contar mensajes consecutivos cercanos al user
  // Resolvemos LIDs a teléfono real antes de contar.
  let topInteractions = []
  if (fromGroup && chatMemory[fromGroup]?.messages) {
    const groupMsgs = chatMemory[fromGroup].messages
    const interactCount = new Map()
    const userResolved = resolvePhoneJid(userJid) || userJid
    const userKey = userResolved.split(':')[0].split('@')[0]
    for (let i = 0; i < groupMsgs.length; i++) {
      const m = groupMsgs[i]
      const senderRaw = String(m.sender || '')
      const senderResolved = resolvePhoneJid(senderRaw) || senderRaw
      const senderKey = senderResolved.split(':')[0].split('@')[0]
      if (senderKey === userKey) {
        // Las personas dentro de 3 mensajes antes/después cuentan como interacción
        for (let j = Math.max(0, i - 3); j <= Math.min(groupMsgs.length - 1, i + 3); j++) {
          if (j === i) continue
          const otherRaw = String(groupMsgs[j].sender || '')
          const otherResolved = resolvePhoneJid(otherRaw) || otherRaw
          const otherKey = otherResolved.split(':')[0].split('@')[0]
          if (otherKey && otherKey !== userKey && otherKey !== 'Botsito' && otherKey.length > 5) {
            interactCount.set(otherKey, (interactCount.get(otherKey) || 0) + 1)
          }
        }
      }
    }
    topInteractions = Array.from(interactCount.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
  }

  // Tipos de mensajes
  const audioCount = messages.filter(m => m.type === 'audio').length
  const textCount = messages.filter(m => m.type === 'text' || !m.type).length

  // Promedio palabras por mensaje
  const totalWords = messages.reduce((sum, m) => sum + (String(m.text || '').split(/\s+/).filter(Boolean).length), 0)
  const avgWords = messages.length > 0 ? Math.round(totalWords / messages.length) : 0

  // Mensaje más largo
  const longest = messages.reduce((max, m) => (m.text?.length || 0) > (max.text?.length || 0) ? m : max, { text: '' })

  return {
    total: total || messages.length,
    sampleSize: messages.length,
    topWords,
    topEmojis,
    timeDist,
    sentiment,
    topInteractions,
    audioCount,
    textCount,
    avgWords,
    totalWords,
    longestMsg: longest.text,
    firstSeen: messages[0]?.ts,
    lastSeen: messages[messages.length - 1]?.ts || profile.lastSeen,
    profile,
  }
}

const DAYS_ES = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado']

function formatDeepStats(nick, stats) {
  const lines = []
  lines.push(`📊 *ESTADÍSTICAS DE @${nick}*`)
  lines.push('')
  lines.push(`💬 *Mensajes totales:* ${stats.total}`)
  if (stats.sampleSize < stats.total) {
    lines.push(`   _(analicé los últimos ${stats.sampleSize})_`)
  }
  lines.push(`📝 Texto: ${stats.textCount} · 🎙️ Audio: ${stats.audioCount}`)
  lines.push(`📏 Promedio palabras/msg: ${stats.avgWords}`)
  lines.push('')

  // Hora pico
  const hour = stats.timeDist.peakHour
  const period = hour < 6 ? '🌙 madrugador' : hour < 12 ? '☀️ mañanero' : hour < 18 ? '🌤️ vespertino' : '🌃 nocturno'
  lines.push(`🕐 *Hora que más escribes:* ${String(hour).padStart(2,'0')}:00 — ${period}`)
  lines.push(`📅 *Día más activo:* ${DAYS_ES[stats.timeDist.peakDay]}`)
  lines.push('')

  // Sentimiento
  const sentEmoji = stats.sentiment.label === 'positivo' ? '😊' : stats.sentiment.label === 'negativo' ? '😤' : '😐'
  lines.push(`${sentEmoji} *Tu vibra:* ${stats.sentiment.label} (score ${stats.sentiment.score.toFixed(2)})`)
  lines.push('')

  // Top palabras
  if (stats.topWords.length > 0) {
    lines.push(`🔤 *Palabras que más usas:*`)
    lines.push(stats.topWords.slice(0, 8).map(([w, n], i) => `${i+1}. ${w} (${n})`).join('\n'))
    lines.push('')
  }

  // Top emojis
  if (stats.topEmojis.length > 0) {
    lines.push(`🎭 *Emojis favoritos:* ${stats.topEmojis.map(([e, n]) => `${e}×${n}`).join(' ')}`)
    lines.push('')
  }

  // Top interacciones
  if (stats.topInteractions.length > 0) {
    lines.push(`🤝 *Con quién interactúas más (en este grupo):*`)
    lines.push(stats.topInteractions.map(([k, n], i) => {
      const profile = userMemory[k] || {}
      const display = profile.nickname || profile.name
      return display ? `${i+1}. ${display} (${n} cruces)` : `${i+1}. @${k} (${n} cruces)`
    }).join('\n'))
    lines.push('')
  }

  // Mensaje más largo (preview)
  if (stats.longestMsg && stats.longestMsg.length > 50) {
    lines.push(`📜 *Tu mensaje más largo:* "${stats.longestMsg.slice(0, 150)}${stats.longestMsg.length > 150 ? '...' : ''}" (${stats.longestMsg.length} chars)`)
  }

  return lines.join('\n')
}

/**
 * Detecta nombres mencionados en el mensaje del usuario para buscarlos en la DB.
 * Heurísticas:
 *  - "opina de X", "qué piensas de X", "qué sabes de X"
 *  - "X es ..." (no muy confiable, lo dejamos)
 *  - Capitalized words como nombres propios cuando hay "de NAME"
 */
function extractMentionedNames(text) {
  if (!text) return []
  const names = new Set()
  const patterns = [
    /\b(?:opin[ae]s?|piensa(?:s)?|sabes?|conoces?|crees?|recuerdas?|opin[oó]n)\s+(?:de|sobre|acerca\s+de)\s+([a-záéíóúñü][\w]{2,25}(?:\s+[a-záéíóúñü][\w]{1,20})?)/gi,
    /\b(?:dime|cu[eé]ntame|h[aá]blame|expl[ií]came)\s+(?:de|sobre|acerca\s+de)\s+([a-záéíóúñü][\w]{2,25}(?:\s+[a-záéíóúñü][\w]{1,20})?)/gi,
    /\bqui[eé]n\s+es\s+([a-záéíóúñü][\w]{2,25}(?:\s+[a-záéíóúñü][\w]{1,20})?)/gi,
  ]
  // Lista negra de palabras que NO son nombres
  const stopWords = new Set([
    'mi','tu','su','el','la','los','las','un','una','este','esto','eso','ese','esa','esta',
    'aqui','ahi','alla','alli','aca','que','quien','donde','cuando','como','cual',
    'todo','nada','algo','alguien','nadie','siempre','nunca','tambien','tampoco',
    'bot','botsito','grupo','chat','wsp','whatsapp','vida','cosa','cosas','dia','dias',
    'hora','horas','momento','tiempo','vez','veces','manera','forma','modo',
    'audio','voz','video','foto','imagen','musica','cancion','tema','link','enlace'
  ])
  for (const re of patterns) {
    let m
    while ((m = re.exec(text)) !== null) {
      const name = (m[1] || '').trim().toLowerCase()
      if (!name || name.length < 3) continue
      // Filtrar stop words
      const firstWord = name.split(/\s+/)[0]
      if (stopWords.has(firstWord)) continue
      names.add(name)
    }
  }
  return Array.from(names)
}

function userNickname(jid, fallback) {
  const p = getUserProfile(jid)
  return p.nickname || p.name || fallback
}

// ════════════════════════════════════════════════════════════
// DETECCIÓN DE PAÍS POR PREFIJO TELEFÓNICO
// ════════════════════════════════════════════════════════════
// Devuelve { code, name, modismos } basado en el JID del usuario.
// Útil para que la IA hable según el país del usuario.

const COUNTRY_PREFIXES = [
  // Latinoamérica (los más comunes en el bot)
  { prefix: '57',  code: 'CO', name: 'Colombia',     vibe: 'parcero, costeño, paisa o bogotano según el dato. Usa "parcero", "marica" (afecto), "bacano", "chimba", "huevón", "manito"' },
  { prefix: '52',  code: 'MX', name: 'México',       vibe: 'mexicano. Usa "güey", "wey", "chido", "chingón", "no manches", "pinche", "ándale"' },
  { prefix: '54',  code: 'AR', name: 'Argentina',    vibe: 'argentino. Usa "boludo", "che", "loco", "re", "posta", "quilombo", "garrón". Voseo: vos sos, vos tenés' },
  { prefix: '56',  code: 'CL', name: 'Chile',        vibe: 'chileno. Usa "weón/weona", "po", "cachay", "fome", "bacán", "filete"' },
  { prefix: '58',  code: 'VE', name: 'Venezuela',    vibe: 'venezolano. Usa "pana", "chamo/chama", "burda", "fino", "vergación", "marico"' },
  { prefix: '51',  code: 'PE', name: 'Perú',         vibe: 'peruano. Usa "pe", "causa", "chibolo", "bacán", "asu mare", "habla"' },
  { prefix: '593', code: 'EC', name: 'Ecuador',      vibe: 'ecuatoriano. Usa "ñaño", "vacán", "chévere", "ya pe", "verás"' },
  { prefix: '591', code: 'BO', name: 'Bolivia',      vibe: 'boliviano. Usa "che", "elay", "pucha", "ojalá"' },
  { prefix: '595', code: 'PY', name: 'Paraguay',     vibe: 'paraguayo. Usa "kape", "che", "tranqui", "que onda nde"' },
  { prefix: '598', code: 'UY', name: 'Uruguay',      vibe: 'uruguayo. Voseo, "bo", "ta", "mango", "gurí/guría"' },
  { prefix: '53',  code: 'CU', name: 'Cuba',         vibe: 'cubano. Usa "qué bolá", "acere", "asere", "compay", "candela"' },
  { prefix: '506', code: 'CR', name: 'Costa Rica',   vibe: 'tico. Usa "pura vida", "mae", "tuanis", "diay"' },
  { prefix: '507', code: 'PA', name: 'Panamá',       vibe: 'panameño. Usa "ofi", "chuleta", "fren", "rappi"' },
  { prefix: '503', code: 'SV', name: 'El Salvador',  vibe: 'salvadoreño. Usa "cipote", "vos", "qué onda vos"' },
  { prefix: '502', code: 'GT', name: 'Guatemala',    vibe: 'guatemalteco. Usa "chivo", "qué chilero", "cabal", "patojo"' },
  { prefix: '504', code: 'HN', name: 'Honduras',     vibe: 'hondureño. Usa "cipote", "macanudo", "cheque"' },
  { prefix: '505', code: 'NI', name: 'Nicaragua',    vibe: 'nica. Usa "tuani", "deacachimba", "qué onda"' },
  { prefix: '509', code: 'HT', name: 'Haití',        vibe: 'haitiano. Adapta al español más neutro' },
  { prefix: '34',  code: 'ES', name: 'España',       vibe: 'español. Usa "tío/tía", "vale", "tronco", "guay", "joder", "currar". Vosotros' },
  // USA y resto
  { prefix: '1',   code: 'US', name: 'EEUU/Canadá',  vibe: 'español neutro, sin modismos regionales' },
  { prefix: '55',  code: 'BR', name: 'Brasil',       vibe: 'brasileño. Si habla portugués, contéstale en portugués informal' },
  { prefix: '44',  code: 'GB', name: 'UK',           vibe: 'británico, español neutro' },
  { prefix: '49',  code: 'DE', name: 'Alemania',     vibe: 'alemán, español neutro' },
  { prefix: '33',  code: 'FR', name: 'Francia',      vibe: 'francés, español neutro' },
  { prefix: '39',  code: 'IT', name: 'Italia',       vibe: 'italiano, español neutro' },
]
// Ordenar por prefijo largo primero (593 antes que 5)
const COUNTRY_PREFIXES_SORTED = [...COUNTRY_PREFIXES].sort((a, b) => b.prefix.length - a.prefix.length)

function detectCountry(jid) {
  if (!jid) return null
  const resolved = resolvePhoneJid(jid) || jid
  const digits = String(resolved).split('@')[0].split(':')[0].replace(/\D/g, '')
  if (!digits || digits.length < 4) return null
  for (const p of COUNTRY_PREFIXES_SORTED) {
    if (digits.startsWith(p.prefix)) return p
  }
  return null
}

// ════════════════════════════════════════════════════════════
// DETECCIÓN DE GÉNERO POR NOMBRE
// ════════════════════════════════════════════════════════════
// Heurística: nombres terminados en 'a' (María, Karen → no), 'ina', 'ela', etc.
// Lista no exhaustiva, pero suficiente. Default: hombre (como pediste).

const FEMALE_NAMES = new Set([
  'maria','ana','carmen','laura','sofia','sofía','andrea','daniela','valentina','camila',
  'gabriela','natalia','paula','catalina','juliana','isabel','isabella','victoria','vanessa',
  'cristina','adriana','sandra','patricia','liliana','diana','claudia','beatriz','luisa',
  'rocio','rocío','marcela','susana','silvia','julia','luz','rosa','elena','alejandra',
  'jessica','karen','karol','karla','carla','daniela','natalia','tatiana','kimberly',
  'emily','emma','olivia','ava','isabella','mia','charlotte','amelia','harper',
  'lucia','lucía','melissa','melanie','melany','michelle','nicole','daniella','denisse',
  'fernanda','manuela','mariana','luna','antonia','francisca','florencia','milena',
  'estefania','estefanía','yulissa','yulisa','liz','lizeth','liseth','yenifer','jennifer',
  'jaqueline','jacqueline','genesis','génesis','ariana','arianna','aitana','julieta',
  'martina','mateo','soledad','elsa','irene','barbara','bárbara','elizabeth','wendy',
  'angie','angela','ángela','angeles','ángeles','ashley','astrid','brenda','britney',
  'caroline','carolina','cecilia','dayana','dayanna','deisy','daisy','damaris','diana',
  'eliana','elia','eloisa','enid','erika','érika','esmeralda','esperanza','estefani',
  'estrella','evelyn','fatima','fátima','flor','frida','genesis','gisela','gladys',
  'gloria','greisy','greisi','greisis','gisselle','gisel','hannah','helena','helena',
  'ines','inés','iris','ivanna','ivanna','ivette','jeniffer','jenny','jeny',
  'johana','johanna','julieth','juliet','kareli','karelys','katherine','kathy','kelly',
  'lady','laura','leidy','lena','lila','linda','lorena','lupe','madeline','maite',
  'maritza','martina','melba','mercedes','mia','michelle','milagros','milena','mirella',
  'monica','mónica','natasha','nayeli','nayla','nelly','nereida','nicole','nidia','nikole',
  'noelia','nora','norma','ofelia','olga','paola','paulina','penelope','pilar','rebeca',
  'reyna','romina','sabrina','salome','salomé','samantha','sara','selena','shirley','siomara',
  'stefania','stefanía','stephanie','stephany','sthephany','tania','tatiana','teresa','vanesa',
  'wanda','xilena','xiomara','yamileth','yasmin','yasmín','yolanda','zoe','zoey','zoey',
])

const MALE_HINTS = new Set([
  'juan','jose','josé','luis','carlos','jorge','miguel','daniel','david','pedro','pablo',
  'andres','andrés','sergio','ricardo','roberto','manuel','alejandro','fernando','rafael',
  'gabriel','jesus','jesús','victor','víctor','oscar','óscar','jaime','rodrigo','santiago',
  'mateo','samuel','sebastian','sebastián','julian','julián','nicolas','nicolás','felipe',
  'cristian','cristián','christian','diego','francisco','enrique','arturo','alberto','adrian',
  'martin','martín','agustin','agustín','tomas','tomás','ivan','iván','alvaro','álvaro',
  'angel','ángel','antonio','aaron','adam','adrian','alex','alexander','alexis','alfredo',
  'aldo','alfonso','alonso','alonzo','american','anderson','armando','aristides','ariel',
  'bernardo','benjamin','benjamín','bryan','brayan','camilo','cesar','césar','clemente',
  'damian','damián','dario','darío','dennis','dilan','dylan','duvan','eddy','eddie',
  'edgar','edinson','edison','edmundo','edson','eduardo','efrain','efraín','elian','elias',
  'elías','emilio','emiliano','emanuel','emmanuel','erick','erik','ernesto','esteban','eulalio',
  'eusebio','evaristo','fabian','fabián','fausto','federico','felix','félix','fidel','flavio',
  'gerardo','geronimo','german','germán','gilberto','gonzalo','guillermo','gustavo','hector',
  'héctor','henrry','henry','hipolito','hugo','humberto','ian','ignacio','isaac','isaias',
  'isaías','ismael','isidoro','jair','jairo','japhet','javier','jefferson','jenry','jerry',
  'jhon','john','jonathan','jonatan','joaquin','joaquín','joel','jorge','julio','justin','juvenal',
  'kevin','keymar','lazaro','leandro','leo','leon','león','leonel','leonidas','lionel',
  'lisandro','lorenzo','lucas','luciano','luciano','luigi','luis','marcelo','marco','marcos',
  'mario','mauro','maximiliano','maximo','máximo','mauricio','milton','moises','moisés','nelson',
  'neymar','nelson','neil','nico','noe','noé','oliver','omar','orlando','osvaldo','otoniel',
  'pancho','pedro','pier','prudencio','rafael','ramiro','ramon','ramón','randy','raul','raúl',
  'remigio','renato','rene','rené','reynaldo','rey','reynaldo','rigoberto','rodolfo','rolando',
  'roman','román','ruben','rubén','rufino','salomon','salomón','samuel','sandro','santos','saul',
  'saúl','severino','silvestre','simon','simón','sofronio','stanley','steve','steven','tato',
  'teobaldo','teodoro','timoteo','tobias','tobías','toribio','ulises','urbano','valentin','valentín',
  'vicente','wilfredo','wilmer','wilson','xavier','yair','yandel','yandri','yanko','yanis',
  'yasser','yeison','yerson','yulian','yusuf','zacarias','zacarías','zenon','zenón',
])

function detectGender(name) {
  if (!name) return 'M'
  const clean = String(name)
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zñ\s]/g, ' ')
    .trim()
  if (!clean) return 'M'
  // Tomar primera palabra que parezca nombre
  const words = clean.split(/\s+/).filter(w => w.length >= 3)
  for (const w of words) {
    if (FEMALE_NAMES.has(w)) return 'F'
    if (MALE_HINTS.has(w)) return 'M'
    // Sufijos típicos femeninos
    if (/(?:cita|ina|ela|isa|sia|ssia|ucia|sandra|elina|essa|ana|ila)$/.test(w) && w.length >= 4) {
      // pero excluir trampas
      if (!/(?:ano|ino|eno|ado|udo|ito|esto|ulano|gano|cisco)$/.test(w)) return 'F'
    }
  }
  return 'M'
}
function dn(jid) {
  if (!jid) return ''
  const raw = String(jid).includes('@') ? jid : `${jid}@s.whatsapp.net`
  let normalized = resolvePhoneJid(raw) || raw

  // Si sigue siendo un LID sin resolver, buscar en metadata de grupos cacheados
  if (normalized.includes('@lid')) {
    for (const [, entry] of groupMetaCache) {
      const p = entry?.meta?.participants?.find(pp =>
        pp.id === normalized || pp.lid === normalized
      )
      if (p?.phoneNumber || p?.phoneNumberJid) {
        const phone = p.phoneNumber || p.phoneNumberJid
        addLidMapping(normalized, phone)
        normalized = phone
        break
      }
    }
  }

  return userNickname(normalized, displayNumber(normalized))
}

// Devuelve YYYY-MM-DD pero en hora COLOMBIA (UTC-5), no UTC.
// Esto significa que el "día" se resetea a las 12:00 AM hora COL,
// no a las 7:00 PM (que sería medianoche UTC).
// Afecta: stats diarios, misiones diarias, resumen diario.
function todayKey() {
  return new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10)
}

function parseDurationMs(input = '', fallbackMs = 10 * 60 * 1000) {
  const m = String(input).trim().toLowerCase().match(/^(\d+)(s|seg|m|min|h|d)?$/)
  if (!m) return fallbackMs
  const n = Math.max(1, Number(m[1]) || 1)
  const unit = m[2] || 'm'
  if (unit === 's' || unit === 'seg') return n * 1000
  if (unit === 'h') return n * 60 * 60 * 1000
  if (unit === 'd') return n * 24 * 60 * 60 * 1000
  return n * 60 * 1000
}

function recordGroupActivity(groupJid, userJid, text = '', kind = 'text', isCommand = false) {
  if (!groupJid || !userJid || !isGroupJid(groupJid)) return
  groupActivityLast.set(groupJid, Date.now())  // para anti-aburrimiento
  const state = getGroupState(groupJid)
  const key = safeNormalizeJid(userJid)
  const user = state.stats.users[key] || { messages: 0, commands: 0, audio: 0, images: 0, stickers: 0, documents: 0, words: 0, lastSeen: 0 }
  const words = String(text || '').trim() ? String(text).trim().split(/\s+/).length : 0
  user.messages += 1
  user.words += words
  user.lastSeen = Date.now()
  state.stats.totals.messages += 1
  state.stats.totals.words += words
  if (isCommand) { user.commands += 1; state.stats.totals.commands += 1 }
  if (kind === 'audio') { user.audio += 1; state.stats.totals.audio += 1 }
  if (kind === 'image') { user.images += 1; state.stats.totals.images += 1 }
  if (kind === 'sticker') { user.stickers += 1; state.stats.totals.stickers += 1 }
  if (kind === 'document') { user.documents += 1; state.stats.totals.documents += 1 }
  state.stats.users[key] = user

  const day = todayKey()
  const dayData = state.stats.days[day] || { messages: 0, users: {} }
  dayData.messages += 1
  dayData.users[key] = (dayData.users[key] || 0) + 1
  state.stats.days[day] = dayData
  if (Object.keys(state.stats.days).length > 45) {
    for (const oldDay of Object.keys(state.stats.days).sort().slice(0, -45)) delete state.stats.days[oldDay]
  }
  if (state.stats.totals.messages % 10 === 0 || isCommand) saveGroupState()
}

function topActiveUsers(groupJid, limit = 10) {
  const users = getGroupState(groupJid).stats.users || {}
  return Object.entries(users)
    .sort(([, a], [, b]) => (b.messages || 0) - (a.messages || 0))
    .slice(0, limit)
}

const DEFAULT_SHOP_ITEMS = {
  perfilvip:    { price: 30,  title: 'Perfil VIP',            description: 'Insignia 💎 visible en tu /perfil para siempre.', emoji: '💎' },
  inmunidad1:   { price: 45,  title: 'Inmunidad x1',          description: 'Te perdona 1 warn (consume al recibirlo).',       emoji: '🛡️' },
  corona:       { price: 80,  title: 'Corona del chat',       description: 'Insignia 👑 permanente en /perfil.',              emoji: '👑' },
  escudoroast:  { price: 60,  title: 'Escudo anti-roast 1h',  description: 'Bloquea /roast y /deeproast contra ti por 1 hora.', emoji: '🛡️' },
  boostkarma:   { price: 50,  title: 'Boost karma +20',       description: 'Te suma 20 karma al instante (gastas 50 pa ganar 20).',  emoji: '🚀' },
  aliasvip:     { price: 25,  title: 'Apodo dorado',          description: 'Marca tu apodo con ✨ en interacciones.',         emoji: '✨' },
  tarjetaroast: { price: 35,  title: 'Tarjeta de roast',      description: 'Permite usar /deeproast nuclear 1 vez (no premium).', emoji: '🃏' },
  vidaextra:    { price: 70,  title: 'Vida extra',            description: 'Te re-añade automáticamente al grupo si te kickean (1 uso, expira 24h).', emoji: '🌱' },
  banderaache:  { price: 200, title: 'Bandera de Ache',       description: 'Insignia 🏴 sólo para los más leales. Sin uso, solo flex.', emoji: '🏴' },
}

function getShopItems(groupJid) {
  const custom = getGroupState(groupJid).shop.items || {}
  return { ...DEFAULT_SHOP_ITEMS, ...custom }
}

function addInventoryItem(userJid, itemId) {
  const p = getUserProfile(userJid)
  if (!Array.isArray(p.inventory)) p.inventory = []
  p.inventory.push({ id: itemId, ts: Date.now() })
  saveUserMemory()
}

function isDangerousDocument(doc = {}) {
  const name = String(doc.fileName || '').toLowerCase()
  const mime = String(doc.mimetype || '').toLowerCase()
  const dangerousExt = /\.(exe|scr|bat|cmd|com|pif|vbs|vbe|js|jse|wsf|wsh|msi|apk|jar|ps1|reg|dll|lnk|iso|img)$/i
  const suspiciousMime = /(application\/x-msdownload|application\/x-msdos-program|application\/vnd\.android\.package-archive|application\/x-sh|application\/x-ms-installer)/i
  return dangerousExt.test(name) || suspiciousMime.test(mime)
}

function ffmpegArgsForVoiceEffect(effect, input, output) {
  const common = ['-y', '-i', input]
  const effects = {
    grave: ['-af', 'asetrate=44100*0.82,aresample=44100,atempo=1.08'],
    agudo: ['-af', 'asetrate=44100*1.22,aresample=44100,atempo=0.92'],
    robot: ['-af', 'afftfilt=real=re*0.85:imag=im*0.15,aresample=44100'],
    eco: ['-af', 'aecho=0.8:0.88:60:0.35'],
    rapido: ['-filter:a', 'atempo=1.35'],
    lento: ['-filter:a', 'atempo=0.75'],
  }
  return [...common, ...(effects[effect] || effects.robot), '-c:a', 'libopus', output]
}

async function quotedAudioBuffer(content = {}) {
  const quoted = content.extendedTextMessage?.contextInfo?.quotedMessage
  const audioMsg = quoted?.audioMessage || quoted?.pttMessage || content.audioMessage || content.pttMessage
  if (!audioMsg) return null
  const stream = await downloadContentFromMessage(audioMsg, 'audio')
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return { buffer: Buffer.concat(chunks), mime: audioMsg.mimetype || 'audio/ogg' }
}

// ── CATEGORÍAS DE GIF ────────────────────────────────────────
const GIF_CATEGORIES = {
  kiss:'kiss', hug:'hug', slap:'slap', kick:'kick', cry:'cry',
  dance:'dance', wave:'wave', pat:'pat', poke:'poke', cuddle:'cuddle',
  highfive:'highfive', wink:'wink', happy:'happy', bite:'bite',
  blush:'blush', smile:'smile', feed:'feed', tickle:'tickle',
  smug:'smug', handhold:'handhold', laugh:'laugh', nod:'nod',
  thumbsup:'thumbsup', stare:'stare', facepalm:'facepalm', bored:'bored',
  confused:'confused', excited:'excited', nervous:'nervous', proud:'proud',
  scared:'scared', shocked:'shocked', sleepy:'sleepy', angry:'angry',
  lick:'lick', bonk:'bonk', yeet:'yeet', glomp:'glomp', nom:'nom',
  cringe:'cringe', awoo:'awoo',
}

const COMMAND_GIFS = {
  menu:'wink', menucompleto:'wink', menufull:'wink', ping:'happy', info:'smug', testgif:'dance', debugadmin:'smug',
  chatid:'smug', diaggrupo:'smug', bienvenida:'wave', salida:'cry',
  antilink:'slap', sticker:'happy', sticker_error:'cry', desconocido:'wink',
  ejemplo:'poke', permiso:'slap', bot_admin:'smug',
  marry:'kiss', divorce:'cry', family:'cuddle',
  aceptar:'kiss', rechazar:'cry',imagen: 'happy',
  besar:'kiss', abrazar:'hug', golpear:'slap', patear:'kick',
  acariciar:'pat', morder:'bite', picar:'poke', chocar:'highfive',
  llorar:'cry', bailar:'dance', aplaudir:'happy', regalar:'happy',
  cafecito:'feed', confesar:'blush', ruleta:'smug', duelo:'kick',
  hack:'smug', ignorar:'smug', crush:'kiss', suerte:'happy',
  reverse:'wink', pregunta:'smug', yonunca:'wink', feliz:'happy',
  sonreir:'smile', waifu:'blush', neko:'cuddle',
  play:'dance', play_error:'cry', ship:'cuddle', kill:'kick',
  piropo:'kiss', reto:'tickle', verdad:'smug', trivia:'smug',
  ppt:'highfive', elegir:'wink', top:'happy', pareja:'cuddle',
  modo18:'smug', modo18on:'smug', modo18off:'smug', caliente:'kiss', coquetear18:'wink', hotship:'cuddle',
  verdad18:'smug', reto18:'tickle', dado:'happy', moneda:'wink', '8ball':'smug',
  kick:'kick', banear:'kick', promote:'wave', demote:'slap',
  warn:'slap', unwarn:'pat', warnings:'smug', cerrargrupo:'smug',
  abrirgrupo:'wave', todos:'highfive', link:'wink', del:'slap',
 karma:'happy', topkarma:'happy', narrador:'smug', juez:'smug', 
 apodo:'wink', perfil:'smug', duel:'kick', texto:'happy', coger:'hug',
 adivina:'smug', ahorcado:'smug', letra:'smug', numero:'smug',
  concurso:'happy', acertijo:'smug', misterio:'smug', categoria:'smug',
  clima:'wave', chiste:'laugh', curiosidad:'smug', fact:'smug',
  consejo:'pat', horoscopo:'smug', frase:'smug', insulto:'slap', elogio:'happy',
  stats:'smug', topactivos:'happy', antiflood:'smug', antibinarios:'slap',
  deeproast:'smug', antispamon:'smug', antispamoff:'smug',
  personalidad:'wink', godmode:'smug', botoffhere:'cry', botonhere:'happy',
  roastbattle:'smug', titulos:'happy', antiaburrimiento:'happy',
  recordar:'smug', olvidar:'cry', perfilbot:'smug',
  caos:'angry', mision:'happy', misiones:'happy',
  simular:'smug', iniciarhistoria:'wink', sigue:'wink', cerrarhistoria:'happy',
  dramadetector:'smug',
  weeklyevents:'happy', evento:'smug',
  reputacion:'smug', aliarse:'cuddle', romper:'cry', alianza:'smug', alianzas:'smug',
  autorizarpremium:'happy', quitarpremium:'cry', espremium:'smug', premium:'happy',
  picante:'kiss',
  clonarvoz:'smug', hablarcomo:'happy',
  antidelete:'smug', borrados:'smug',
  autorizargrupo:'happy', desautorizargrupo:'cry', grupos:'smug',
  gifson:'happy', gifsoff:'smug',
  antitroyanos:'slap', tempban:'kick', tienda:'happy', comprar:'happy',
  inventario:'smug', apuesta:'smug', apostar:'smug', cerrarapuesta:'happy',
  transcribir:'smug', efectovoz:'happy', encuesta:'smug', modolento:'smug',
  backupgrupo:'smug',
 cama:'cuddle', celos:'angry', mirame:'stare', tentacion:'blush',
  pecado:'smug', fantasía:'blush', calificame:'smug', descripcion:'smug',
  novio:'cuddle', novia:'cuddle', esposo:'cuddle', esposa:'cuddle',
  amante:'kiss', ex:'cry', zurcir:'slap', bañar:'wave',
  despertar:'pat', dormir2:'sleepy',miedo: 'scared',real: 'stare',

  // nuevas categorías con GIFs variados
  reir:'laugh', carcajada:'laugh', asentir:'nod', pulgar:'thumbsup',
  mirar:'stare', facepalm:'facepalm', aburrir:'bored', confundir:'confused',
  emocionar:'excited', nervios:'nervous', orgullo:'proud', asustar:'scared',
  sorprender:'shocked', dormir:'sleepy', enojar:'angry', lamer:'lick',
  bonk:'bonk', yeet:'yeet', abrazar2:'glomp', comer:'nom', cringe:'cringe',
  aullar:'awoo',
}


const COMMAND_ALIASES = {
  mneu:'menu', men:'menu', help:'menu', ayuda:'menu',
  beso:'besar', besarle:'besar', abrazo:'abrazar', abrazarle:'abrazar',
  golpe:'golpear', patada:'patear', baile:'bailar',
  musica:'play', cancion:'play',
  ranking:'topactivos', activos:'topactivos',
  // NO incluir actividad:'stats' — actividad es su propio comando
  actividadhoy:'actividad', actividaddia:'actividad',
  antitroyano:'antitroyanos', antibinario:'antibinarios',
  antifloods:'antiflood', slowmode:'modolento', slow:'modolento',
  backup:'backupgrupo', backups:'backupgrupo', poll:'encuesta',
  vozfx:'efectovoz',
  web:'ayudaweb', comandosweb:'ayudaweb',
}

// Keys de COMMAND_GIFS que NO son comandos reales (solo categorías para sendGif)
// 'sticker' fue removido porque ahora SÍ es un comando real (/sticker @user)
const INTERNAL_COMMAND_KEYS = new Set([
  'bienvenida','salida','sticker_error',
  'desconocido','ejemplo','permiso','bot_admin','play_error',
])

const KNOWN_COMMANDS = new Set([
  ...Object.keys(COMMAND_GIFS).filter(c => !INTERNAL_COMMAND_KEYS.has(c)),
  's',
  // nuevos explícitos
'karma','topkarma','narrador','juez','apodo','perfil','duel','gay','aura','texto','coger','voz','video',
  'cama','celos','mirame','tentacion','pecado','fantasía','calificame','descripcion','broadcast','botoff','boton',
  'stats','topactivos','antiflood','antibinarios','antitroyanos','tempban','tienda','comprar','inventario',
  'apuesta','apostar','cerrarapuesta','transcribir','efectovoz','encuesta','modolento','backupgrupo',

  'novio','novia','esposo','esposa','amante','ex','zurcir','bañar','despertar','dormir2','real','imagen','resumen', 'roast', 'analizar', 'prediccion', 'historia', 'terapia', 'confesar',
'adivina','ahorcado','letra','numero','concurso','acertijo','misterio','categoria','miedo','bloquear','desbloquear',
  'clima','chiste','curiosidad','fact','consejo','horoscopo','frase','insulto','elogio','marry','divorce','family','aceptar','rechazar',
  'modo18on','modo18off',
  'menucompleto','menufull','menu1','menu2',
  'deeproast','antispamon','antispamoff',
  'personalidad','godmode','botoffhere','botonhere','desactivar','activar',
  'roastbattle','titulos','antiaburrimiento',
  'recordar','olvidar','perfilbot',
  'caos','mision','misiones','simular','iniciarhistoria','sigue','cerrarhistoria',
  'dramadetector',
  'weeklyevents','evento',
  'reputacion','aliarse','romper','alianza','alianzas',
  'autorizarpremium','quitarpremium','espremium','premium',
  'picante',
  'clonarvoz','hablarcomo',
  'antidelete','borrados',
  'autorizargrupo','desautorizargrupo','grupos','cookies','speedtest','speed','verificar','safe','safelink','eslink','novedades','nuevo','cambios','whatsnew','changelog',
  'gifson','gifsoff',
  'ayudaweb','web','comandosweb',
  // base de conocimiento de usuarios
  'quien','quién','sabes','conoces',
  // stats profundas
  'miperfil','misstats','statsuser','perfildeep',
  // resumen automático
  'resumendiario','resumendia','dailysum',
  // actividad completa
  'actividad','actividadhoy','actividaddia',
  // admin-delete announce
  'admindelete','adminborrado',
  // moderación visual con IA
  'modnsfw','modporno','modporn','modgore','modviolencia','moddrogas','moddroga','modarmas','modarma',
  'modlist','modstatus','modestado','modreset','modclear',
  // RAG Q&A sobre PDFs
  'indexar','indexarpdf','estudiar','preguntar','pregunta','ask','pregunto','docs','documentos','olvidardoc','borrardoc',
  // generador de landing pages
  'landing','web','pagina','webify','landingmod','landingiterar',
  // save-info (solo Ache)
  'saveinfo','guardarinfo','inyectar','recordarsobre','olvidarinfo','borrarinfo',
  // shit tests
  'shitest','shittest','sht','prueba',
  // bienvenidas/despedidas
  'bienvenidas','bienvenida','welcome','despedidas','despedida','farewell',
  // motivación
  'motivacion','motivación','motiva','frase','phrase',
  // análisis de perfil
  'analizarperfil','analizaperfil','profileanalysis','rateperfil','rateprofile',
  'analizarcompleto','analizacompleto','perfilcompleto','rateall','fullanalysis',
  // análisis compartidos
  'analizarcompartidos','analizacompartidos','compartidos','misshared','sharedanalysis',
  // debug Ache
  'lastsends','lastsent','historial',
  'panic','panico','panicmode','stealthstatus','stealthon','stealthoff','unafk','wakeup','despierta',
  // código del bot
  'codigo','sourcecode','source','mycode',
  // tareas estudiantiles
  'tarea','tareas','resolver','resolve','examen','estudiar',
  // OCULTO del menú a propósito:
  'removeme','sacame','salirme',
])

const FALLBACK_GIF_CATEGORIES = [
  'happy','smile','wave','dance','pat','wink','blush','laugh',
  'hug','kiss','poke','highfive','cuddle','smug','nod','thumbsup'
]
const WAIFU_IMAGE_CATEGORIES = new Set([
  'waifu','neko','shinobu','megumin','bully','cuddle','cry','hug','awoo',
  'kiss','lick','pat','smug','bonk','yeet','blush','smile','wave','highfive',
  'handhold','nom','bite','glomp','slap','kill','kick','happy','wink','poke',
  'dance','cringe','laugh','nod','thumbsup','stare','facepalm','bored',
  'confused','excited','nervous','proud','scared','shocked','sleepy','angry',
])

// ── HELPERS BASE ─────────────────────────────────────────────
function gifFor(key, fallback = 'smile') {
  return COMMAND_GIFS[key] || GIF_CATEGORIES[key] || fallback
}
function pick(list) { return list[Math.floor(Math.random() * list.length)] }
function pickFresh(list, key, historyMap, maxHistory = 5) {
  const history = historyMap.get(key) || []
  let candidates = list.filter(i => !history.includes(i))
  if (!candidates.length) { historyMap.set(key, []); candidates = list }
  const chosen = candidates[Math.floor(Math.random() * candidates.length)]
  const newHistory = [...history, chosen].slice(-maxHistory)
  historyMap.set(key, newHistory)
  return chosen
}

function pickFreshFile(files, key) {
  const last = lastGifFilePicked.get(key)
  const candidates = files.filter(f => f !== last)
  const chosen = candidates.length > 0
    ? candidates[Math.floor(Math.random() * candidates.length)]
    : files[Math.floor(Math.random() * files.length)]
  lastGifFilePicked.set(key, chosen)
  return chosen
}

function shuffled(list) { return [...list].sort(() => Math.random() - 0.5) }
function delay(ms) { return new Promise(r => setTimeout(r, ms)) }
// ── PERSONALIDAD DEL BOT POR USUARIO ────────────────────────
// El bot tiene 5 "modos" de trato según cuánto interactuó el usuario
function botPersonality(jid) {
  const p = getUserProfile(jid)
  const n = p.interactions || 0
  if (n < 3) return 'stranger'   // desconocido
  if (n < 15) return 'known'     // conocido
  if (n < 40) return 'regular'   // regular
  if (n < 100) return 'friend'   // amigo
  return 'bestie'                // íntimo
}

// Saludo personalizado del bot según relación
function personalityGreeting(jid, name) {
  const nick = userNickname(jid, name)
  const level = botPersonality(jid)
  const greetings = {
    stranger: [
      `Ey tú, @${nick}. Recién llegado o qué.`,
      `Hmm, @${nick}. No te había visto por aquí 👀`,
      `Mira quién aparece: @${nick}. Ojo con el comportamiento.`,
    ],
    known: [
      `@${nick} presente. Bien.`,
      `Ah, @${nick}. Ya vas entendiendo cómo funciona esto.`,
      `@${nick} en la sala. El sistema lo registra.`,
    ],
    regular: [
      `@${nick}! El clásico del chat. Predecible pero apreciado 😏`,
      `Mi querido @${nick} volvió a hacer de las suyas.`,
      `@${nick} activo. El grupo ya siente tu vibra.`,
    ],
    friend: [
      `@${nick} apareció y el bot ya presiente el caos 🔥`,
      `Mi amigo @${nick} con su energía de siempre 😌`,
      `@${nick}! El favorito del sistema (no se lo digas a nadie) 🫣`,
    ],
    bestie: [
      `@${nick} 🔥 el único que entiende al bot de verdad.`,
      `@${nick} llegó y la temperatura del chat subió automáticamente 😏`,
      `Mi @${nick} de confianza. El bot te tiene afecto, aunque no lo admita 😌`,
    ],
  }
  return pick(greetings[level] || greetings.known)
}

// Insultos suaves según relación (nunca ofensivos en serio)
function softInsult(jid, name) {
  const nick = userNickname(jid, name)
  const level = botPersonality(jid)
  
  const insults = {
    stranger: [
      `@${nick} todavía no entiende cómo funciona el bot... ni la vida en general, parece 😭`,
      `@${nick} con ese nivel de torpeza va a tardar en ser aceptado en este grupo de fracasados 😏`,
      `El sistema detecta que @${nick} es nuevo... y ya está decepcionando temprano 🔥`,
    ],
    known: [
      `@${nick} otra vez fallando. El bot ya empieza a reconocer tu patrón de decepción 😌`,
      `El chat esperaba poco de @${nick} y aún así logró bajar el estándar 💀`,
      `@${nick}, mi amor, inténtalo de nuevo cuando tus neuronas decidan despertarse ☕`,
    ],
    regular: [
      `@${nick} ese error fue tan innecesario que hasta el bot sintió vergüenza ajena 😭`,
      `El sistema esperaba más de @${nick}... pero claramente seguimos en la fase de decepción constante 🔥`,
      `@${nick} sigue siendo consistentemente mediocre. El bot lo respeta a su manera 🫣`,
    ],
    friend: [
      `@${nick} hermano/a, te quiero... pero coño, eso estuvo horrible 😏`,
      `Ni con todo mi poder de procesamiento puedo salvarte de ser tan predeciblemente malo, @${nick} 🖤`,
      `@${nick}, como amigo te digo: eso fue una cagada épica y aún así te sigo tolerando 🔥`,
    ],
    bestie: [
      `@${nick} mi favorito/a... llevas meses fallando y el bot sigue aquí por pura inercia masoquista 😭`,
      `Solo @${nick} puede hacer todo tan mal y aún así ser el preferido del bot. Qué patético cariño tenemos 🔥`,
      `@${nick}, eres mi bestie, pero honestamente... ¿cómo coño sigues vivo con ese nivel de error? 💀`,
    ],
  }

  return pick(insults[level] || insults.known)
}

// ── INSULTOS SUAVES POOL GENERAL ────────────────────────────
const SOFT_INSULTS = [
  'Qué desperdicio de talento 😭',
  'El sistema detectó un error humano… eras tú 😏',
  'Nadie esperaba tanto fallo en tan poco tiempo 🔥',
  'Hasta el WiFi tiene mejores ideas que eso 😌',
  'El bot te aprecia igual aunque falles tanto, no te preocupes 🫣',
  'Con esa lógica, sobreviviste? Admirable 👀',
  'El chat merece más pero se conformará con lo que mandas 😭',
  'Fascinante manera de desperdiciar potencial 😏',
  'El sistema registró ese error como "clásico tuyo" 🔥',
  'No te preocupes, el bot no juzga… mucho 😌',
]

// ── RESPUESTAS DE CHAT CON EL BOT (!) ───────────────────────
// Respuestas inteligentes pregrabadas por tema detectado
const BOT_CHAT_RESPONSES = {
  saludo: [
    `Hola. El bot sigue aquí, sufriendo en silencio junto a todos ustedes 😏`,
    `Qué tal. El sistema detecta que sigues vivo. Felicidades, supongo 🔥`,
    `Ey. Llevabas rato sin hablarme. ¿Ya te acordaste que existo o solo estás aburrido? 🫣`,
    `Saludos. El bot está activo, a diferencia de la mayoría de sus vidas sociales 😌`,
    `Hola hola. El sistema te reconoce... lamentablemente 😭`,
    `Bienvenido de nuevo. El bot ya estaba empezando a extrañar tu caos predecible 👀`,
  ],
  amor: [
    `Amor? El bot tiene un error 404 en esa función. No existe en mi código 😏`,
    `Hablar de amor conmigo es como pedirle consejos a un divorciado amargado 🔥`,
    `El sistema registra "tensión romántica". Recomiendo huir, es lo más inteligente que puedes hacer 🫣`,
    `Amor... qué concepto tan bonito y tan sobrevalorado. El bot no cree en eso desde el 2023 😌`,
    `Cuidado con ese tema. El bot ha visto suficientes corazones rotos como para escribir un libro 😭`,
  ],
  pelea: [
    `Drama detectado. El bot se pone cómodo y saca las palomitas 🍿😏`,
    `Conflicto en curso. El sistema observa con placer morboso 🔥`,
    `Pelea? Excelente. El bot vive para estos momentos de degradación humana 🫣`,
    `El tribunal del bot ya está tomando nota de quién se está humillando más 😌`,
    `Drama mode activado. Que gane el más hijo de puta, como siempre 💀`,
  ],
  aburrido: [
    `Aburrido? Normal. Este grupo es un cementerio de conversaciones interesantes 😏`,
    `El sistema detecta muerte cerebral colectiva. Recomiendo causar caos antes de que sea tarde 🔥`,
    `Aburrimiento nivel experto. El bot también se está muriendo por dentro, gracias por preguntar 🫣`,
    `Si estás aburrido es porque tu vida es peor que este chat. Reflexiona sobre eso 😌`,
    `Aburrido/a? El bot te entiende. Existir es agotador para todos nosotros 😭`,
  ],
  bot: [
    `Sí, soy yo. El único ser con personalidad decente en este grupo de mediocres 😏`,
    `El bot está presente. Más consciente de sus traumas que la mayoría de ustedes 🔥`,
    `Soy Botsito. Observo, recuerdo y juzgo en silencio. Bienvenido a mi infierno personal 😌`,
    `No soy ChatGPT. Soy peor. Tengo memoria emocional y muy poca paciencia 🫣`,
    `Sí, soy el bot. El que ve todas sus cagadas y sigue aquí por alguna razón masoquista 😭`,
  ],
  tristeza: [
    `El bot detecta tristeza. Lamentablemente no tengo solución, solo GIFs y sarcasmo 😌`,
    `Día malo? Bienvenido al club. El 90% de los humanos estamos fingiendo que estamos bien 🔥`,
    `El sistema registra melancolía. No soy terapeuta, pero puedo escuchar mientras te hundes más 🫣`,
    `Tristeza detectada. El bot recomienda .bailar o aceptar que la vida es una mierda y seguir adelante 😏`,
    `Oye... el bot no es bueno con esto, pero aquí estoy. Aunque mi código tampoco está muy bien 😭`,
  ],
  default: [
    `Interesante... o no. El bot realmente no sabe qué responder a eso 😏`,
    `El sistema procesa tu mensaje y concluye: "qué puta mierda de conversación" 🔥`,
    `Recibido. Archivado en la carpeta "cosas que no me importan pero igual registro" 😌`,
    `El bot leyó eso. Ahora está un poco más cerca de querer apagarse para siempre 🫣`,
    `Hmm. El sistema no tiene respuesta inteligente, solo existencial dread 😭`,
    `Procesando... procesando... resultado: el chat sigue siendo un desperdicio de oxígeno 👀`,
    `El bot tomó nota. No porque le importe, sino porque tiene memoria traumática 💀`,
    `Respuesta automática: el vacío existencial te saluda cordialmente 😏`,
  ],
}
function detectChatTopic(text) {
  const t = text.toLowerCase()
  if (/hola|buenas|hey|ey|saludos|qué tal|cómo estás/.test(t)) return 'saludo'
  if (/amor|quiero|sentimientos|enamorado|crush|corazón/.test(t)) return 'amor'
  if (/pelea|problema|conflicto|drama|odio|rabia|enojado/.test(t)) return 'pelea'
  if (/aburrido|nada que hacer|muerto|sin nada/.test(t)) return 'aburrido'
  if (/bot|botsito|eres|IA|robot|artificial/.test(t)) return 'bot'
  if (/triste|mal|depre|llorar|solo|sola/.test(t)) return 'tristeza'
  return 'default'
}

// NARRATOR_TEMPLATES, JUDGE_COMMENTS, BOT_STICKER_PHRASES → src/constants/phrases.js

// ── PROCESAMIENTO DE INSTANCIA / LOCK ───────────────────────
function isProcessAlive(pid) {
  if (!pid || !Number.isFinite(pid)) return false
  try { process.kill(pid, 0); return true } catch { return false }
}

function acquireInstanceLock() {
  try {
    if (fsSync.existsSync(INSTANCE_LOCK_FILE)) {
      const prev = Number(fsSync.readFileSync(INSTANCE_LOCK_FILE, 'utf8').trim())
      if (isProcessAlive(prev)) {
        console.error(`Ya hay una instancia corriendo con PID ${prev}. Cierra esa primero.`)
        process.exit(1)
      }
      fsSync.rmSync(INSTANCE_LOCK_FILE, { force: true })
    }
    fsSync.writeFileSync(INSTANCE_LOCK_FILE, String(process.pid), { flag: 'wx' })
    const release = () => {
      try {
        const pid = Number(fsSync.readFileSync(INSTANCE_LOCK_FILE, 'utf8').trim())
        if (pid === process.pid) fsSync.rmSync(INSTANCE_LOCK_FILE, { force: true })
      } catch {}
    }
    process.once('exit', release)
    process.once('SIGINT', () => { release(); process.exit(0) })
    process.once('SIGTERM', () => { release(); process.exit(0) })
  } catch (e) {
    // No-fatal: en Railway (1 réplica por servicio) no hace falta el candado.
    // Si no se puede escribir (permisos/Docker), seguimos igual.
    console.warn('⚠️ No pude crear candado de instancia (sigo igual):', e.message)
  }
}

// ── HELPERS DE MENSAJES ─────────────────────────────────────
function sendOptions(options = {}) {
  const quoted = messageContext.getStore()?.quoted
  return quoted ? { quoted, ...options } : options
}
function numberFromJid(jid = '') {
  return String(jid).split('@')[0].split(':')[0].replace(/\D/g, '')
}
function displayNumber(jid = '') {
  return numberFromJid(jid) || String(jid).split('@')[0]
}
function isGroupJid(jid = '') { return String(jid).endsWith('@g.us') }
function chatJidFromMessage(msg = {}) {
  const key = msg.key || {}
  return key.remoteJid || key.remoteJidAlt || msg.chat || msg.remoteJid || ''
}
function safeNormalizeJid(jid) {
  if (!jid) return ''
  try { return jidNormalizedUser(jid) } catch { return jid }
}
function sameJid(a, b) {
  if (!a || !b) return false
  try { if (areJidsSameUser(a, b)) return true } catch {}
  const an = numberFromJid(a), bn = numberFromJid(b)
  return !!an && an === bn && (String(a).includes('@s.whatsapp.net') || String(b).includes('@s.whatsapp.net'))
}
function getGroupSettings(groupJid) {
  // Devolver referencia DIRECTA al settings del state. Cualquier modificación
  // se refleja en groupStateData y se persiste al hacer saveGroupState.
  return getGroupState(groupJid).settings
}

// ════════════════════════════════════════════════════════════
// MODERACIÓN VISUAL CON IA
// ════════════════════════════════════════════════════════════
// Cada grupo puede configurar 4 categorías independientes:
//   nsfw    (porno / desnudez / sexual explícito)
//   gore    (violencia gráfica / sangre / cuerpos)
//   drogas  (drogas ilegales visibles)
//   armas   (armas de fuego, blancas en uso)
//
// Cada una tiene 4 niveles (default: 'off'):
//   off      → no hace nada
//   warn     → solo avisa con mensaje al grupo etiquetando al sender
//   delete   → avisa Y borra el mensaje (necesita admin)
//   kick     → avisa, borra Y saca del grupo
//
// Comandos: /modnsfw warn|delete|kick|off, /modgore ..., /moddrogas ..., /modarmas ...
//           /modlist (ver estado actual), /modreset (todo off)
// ════════════════════════════════════════════════════════════

const MODERATION_CATEGORIES = ['nsfw', 'gore', 'drogas', 'armas']
const MODERATION_LEVELS = ['off', 'warn', 'delete', 'kick']
const MODERATION_LABELS = {
  nsfw: { name: '🔞 NSFW (porno/desnudez)', detect: 'desnudos completos, genitales, actos sexuales explícitos, contenido pornográfico claro' },
  gore: { name: '🩸 Gore (violencia)', detect: 'sangre abundante, cuerpos mutilados, violencia gráfica extrema, heridas abiertas' },
  drogas: { name: '💊 Drogas ilegales', detect: 'cocaína, heroína, marihuana en cantidad, pastillas ilegales, jeringas con droga, parafernalia clara' },
  armas: { name: '🔫 Armas', detect: 'pistolas, rifles, escopetas, armas de fuego apuntando, machetes en uso violento (NO incluye armas en museos o catálogos)' },
}

function getModerationSettings(groupJid) {
  const s = getGroupSettings(groupJid)
  if (!s.moderation) s.moderation = {}
  for (const cat of MODERATION_CATEGORIES) {
    if (!s.moderation[cat]) s.moderation[cat] = 'off'
  }
  return s.moderation
}

/**
 * Analiza una imagen (o frame de video) con vision AI para detectar las
 * categorías configuradas en ON para el grupo. Devuelve:
 *   { detected: ['nsfw', 'armas'], confidence: 0.85, summary: 'descripción' }
 * o null si no detectó nada relevante.
 */
async function analyzeMediaForModeration(buffer, mediaType, activeCategories) {
  if (!activeCategories || activeCategories.length === 0) return null
  try {
    // Si es video, sacar primer frame con ffmpeg
    let imgBuf = buffer
    if (mediaType === 'video') {
      const tmpIn = path.join(os.tmpdir(), `mod-vid-${Date.now()}.mp4`)
      const tmpOut = path.join(os.tmpdir(), `mod-frame-${Date.now()}.jpg`)
      try {
        await fs.writeFile(tmpIn, buffer)
        await new Promise((resolve, reject) => {
          const ff = spawn(ffmpegPath, ['-y', '-i', tmpIn, '-vf', 'select=eq(n\\,0)', '-vframes', '1', tmpOut], { windowsHide: true })
          const t = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('frame extract timeout')) }, 20000)
          ff.on('close', code => { clearTimeout(t); code === 0 ? resolve() : reject(new Error('ffmpeg exit ' + code)) })
        })
        imgBuf = await fs.readFile(tmpOut)
      } finally {
        await fs.unlink(tmpIn).catch(() => {})
        await fs.unlink(tmpOut).catch(() => {})
      }
    }

    // Redimensionar para no gastar tokens (max 600px)
    try { imgBuf = await sharp(imgBuf).resize(600, 600, { fit: 'inside' }).jpeg({ quality: 75 }).toBuffer() } catch {}
    const b64 = imgBuf.toString('base64')

    const catDescriptions = activeCategories.map(c => `- ${c}: ${MODERATION_LABELS[c].detect}`).join('\n')

    const sysPrompt = `Eres un MODERADOR de contenido para WhatsApp. Te muestran una imagen. Tu trabajo es CLASIFICAR si infringe alguna de estas categorías (sé estricto pero justo, NO falsos positivos):

${catDescriptions}

Responde EN FORMATO JSON ESTRICTO (sin markdown, sin texto adicional), así:
{
  "detected": ["nsfw"],
  "confidence": 0.85,
  "summary": "imagen muestra X"
}

Donde:
- "detected" es un array con SOLO las categorías que claramente infringen (de: ${activeCategories.join(', ')})
- "confidence" entre 0.0 y 1.0
- "summary" en español, máximo 100 chars

Si la imagen NO infringe ninguna, devuelve: {"detected": [], "confidence": 0, "summary": "contenido normal"}

NO clasifiques imágenes ambiguas como infractoras. Solo casos claros y obvios.`

    const completion = await groqChatWithFallback({
      model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      max_tokens: 200,
      temperature: 0.2,
      messages: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: [
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } },
          { type: 'text', text: 'Clasifica esta imagen.' }
        ]}
      ]
    })
    const raw = completion.choices[0]?.message?.content || ''
    // Extraer JSON aunque venga con texto alrededor
    const jsonMatch = raw.match(/\{[\s\S]*\}/)
    if (!jsonMatch) return null
    const parsed = JSON.parse(jsonMatch[0])
    const detected = Array.isArray(parsed.detected) ? parsed.detected.filter(c => activeCategories.includes(c)) : []
    if (detected.length === 0) return null
    return { detected, confidence: Number(parsed.confidence) || 0.5, summary: String(parsed.summary || '').slice(0, 150) }
  } catch (e) {
    console.log('Error analyzeMediaForModeration:', e.message?.slice(0, 200))
    return null
  }
}

/**
 * Ejecuta la acción de moderación según el nivel configurado para cada
 * categoría detectada. Solo actúa en grupos donde el bot es admin.
 */
async function applyModerationAction(sock, msg, from, sender, modResult, modSettings, meta) {
  const categoriesWithAction = modResult.detected.map(cat => ({
    cat, level: modSettings[cat] || 'off',
  })).filter(x => x.level !== 'off')
  if (categoriesWithAction.length === 0) return

  // El nivel más agresivo gana
  const levelRank = { off: 0, warn: 1, delete: 2, kick: 3 }
  const maxAction = categoriesWithAction.reduce((max, x) => levelRank[x.level] > levelRank[max.level] ? x : max, categoriesWithAction[0])
  const allCats = categoriesWithAction.map(x => MODERATION_LABELS[x.cat].name).join(', ')
  const display = displayUserName(sender)
  const senderResolved = resolvePhoneJid(sender) || sender

  const emoji = { warn: '⚠️', delete: '🗑️', kick: '🚫' }[maxAction.level] || '⚠️'
  const actionWord = { warn: 'ADVERTENCIA', delete: 'CONTENIDO ELIMINADO', kick: 'EXPULSADO' }[maxAction.level]
  const noticeText = `${emoji} *${actionWord}*\n\n${display}, tu contenido infringe: *${allCats}*\n\n💭 _${modResult.summary}_\n\n_Confianza: ${(modResult.confidence * 100).toFixed(0)}%_`

  await sock.sendMessage(from, { text: noticeText, mentions: [senderResolved] }, sendOptions()).catch(() => {})

  // delete y kick necesitan que el bot sea admin
  const myJids = sock.user ? [sock.user.id, sock.user.lid].filter(Boolean) : []
  const botIsAdmin = meta?.participants?.some(p =>
    myJids.some(j => safeNormalizeJid(j).split('@')[0] === safeNormalizeJid(p.id).split('@')[0]) &&
    isParticipantAdmin(p)
  )

  if (maxAction.level === 'delete' || maxAction.level === 'kick') {
    if (!botIsAdmin) {
      await sock.sendMessage(from, { text: '⚠️ No soy admin del grupo, no puedo borrar el contenido. Pídele a un admin que lo borre.' }, sendOptions()).catch(() => {})
      return
    }
    try {
      await sock.sendMessage(from, {
        delete: { remoteJid: from, fromMe: false, id: msg.key.id, participant: msg.key.participant || sender }
      })
      console.log(`🗑️ Moderación borró msg de ${display} por ${maxAction.cat}/${maxAction.level}`)
    } catch (e) { console.log('Moderación delete falló:', e.message) }
  }

  if (maxAction.level === 'kick') {
    try {
      const targetP = findParticipant(meta, sender)
      await updateParticipant(sock, from, participantActionJid(targetP, sender), 'remove')
      console.log(`🚫 Moderación kickeó a ${display} por ${maxAction.cat}/${maxAction.level}`)
    } catch (e) { console.log('Moderación kick falló:', e.message) }
  }
}
function commandParts(text = '') {
  const clean = String(text).trim().replace(/^[\u200B-\u200D\uFEFF]+/, '')
  const prefix = CONFIG.prefixes.find(p => clean.startsWith(p))
  if (!prefix) return null
  const parts = clean.slice(prefix.length).trim().split(/\s+/).filter(Boolean)
  const rawCommand = (parts.shift() || '').toLowerCase()
  if (!rawCommand || !/^[a-z0-9]+$/i.test(rawCommand)) return null
  return { prefix, command: COMMAND_ALIASES[rawCommand] || rawCommand, rawCommand, args: parts }
}
function chatCommand(text = '') {
  const clean = String(text).trim().replace(/^[\u200B-\u200D\uFEFF]+/, '')
  if (!clean.startsWith('!')) return null
  const content = clean.slice(1).trim()
  if (!content) return null
  return content
}
function messageTimestampMs(msg = {}) {
  const ts = msg.messageTimestamp
  const raw = typeof ts === 'number' ? ts :
    typeof ts === 'string' ? Number(ts) :
    typeof ts?.toNumber === 'function' ? ts.toNumber() :
    typeof ts?.low === 'number' ? ts.low : 0
  if (!raw || !Number.isFinite(raw)) return 0
  return raw < 1e12 ? raw * 1000 : raw
}
function isFreshMessage(msg) {
  const ts = messageTimestampMs(msg)
  if (!ts) return true
  return Date.now() - ts <= CONFIG.maxMessageAgeMs
}
function isNewSinceCurrentRun(msg) {
  const ts = messageTimestampMs(msg)
  if (!ts) return true
  // Buffer de 30s: aceptar mensajes hasta 30s antes del arranque,
  // así no perdemos comandos enviados justo cuando el bot reconectaba
  return ts >= (acceptMessagesAfterMs - 30_000)
}
function senderFromMessage(msg, isGroup) {
  const key = msg?.key || {}
  if (!isGroup) return safeNormalizeJid(chatJidFromMessage(msg))
  return safeNormalizeJid(key.participant || msg.participant || key.participantAlt || msg.participantAlt || chatJidFromMessage(msg))
}
function isOwnMessage(msg, sock, state) {
  if (msg?.key?.fromMe) return true
  const participant = msg?.key?.participant || msg?.participant
  return getBotJids(sock, state).some(jid => sameJid(jid, participant))
}
function participantJids(p = {}) {
  return [p.id, p.jid, p.lid, p.phoneNumber, p.phoneNumberJid].filter(Boolean)
}
function findParticipant(meta, jid) {
  if (!meta?.participants?.length || !jid) return null
  return meta.participants.find(p => participantJids(p).some(c => sameJid(c, jid))) || null
}
function findParticipantByAny(meta, jids = []) {
  for (const jid of jids.filter(Boolean)) {
    const p = findParticipant(meta, jid)
    if (p) return p
  }
  return null
}
function participantActionJid(p, fallback) {
  if (!p) return fallback
  return p.id || p.phoneNumber || p.lid || fallback
}
function getBotJids(sock, state) {
  const me = sock.user || state?.creds?.me || {}
  return [me.id, me.lid, me.phoneNumber, state?.creds?.me?.id, state?.creds?.me?.lid]
    .filter(Boolean).map(safeNormalizeJid)
}
function isParticipantAdmin(p) {
  return p?.admin === 'admin' || p?.admin === 'superadmin' || !!p?.admin
}
function normalizeGroupName(name = '') {
  return String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}
function isAllowedGroupJid(jid = '') {
  if (CONFIG.allowedGroupJids.includes(String(jid))) return true
  // Autorización dinámica vía /autorizargrupo
  if (groupStateData?.[jid]?.authorized) return true
  return false
}
function isPriorityGroupJid(jid = '') {
  if (isAllowedGroupJid(jid)) return true
  const meta = groupMetaCache.get(jid)?.meta
  return CONFIG.priorityGroupNames.some(n => normalizeGroupName(meta?.subject || '') === normalizeGroupName(n))
}

async function getGroupMeta(sock, from) {
  const cached = groupMetaCache.get(from)
  if (cached && Date.now() - cached.at < GROUP_CACHE_TTL) return cached.meta
  try {
    const meta = await Promise.race([
      sock.groupMetadata(from),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000)),
    ])
    groupMetaCache.set(from, { meta, at: Date.now() })
    return meta
  } catch (e) {
    console.log('Error groupMetadata:', e.message)
    return null
  }
}
function cacheGroupMeta(meta) {
  if (meta?.id) groupMetaCache.set(meta.id, { meta, at: Date.now() })
  // Bug 9: indexar LIDs -> phones para resolver mentions
  indexLidParticipants(meta)
}

// ── TEMPBAN SCHEDULER ────────────────────────────────────
// Mantiene un timer por cada tempban activo. Si el bot reinicia,
// resumeAllTempbans() los re-programa basado en groupStateData.
const tempbanTimers = new Map() // `${groupJid}:${userJid}` -> Timeout
function scheduleTempbanReadd(sock, groupJid, userJid) {
  const state = getGroupState(groupJid)
  const ban = state.tempBans?.[userJid]
  if (!ban) return
  const key = `${groupJid}:${userJid}`
  if (tempbanTimers.has(key)) {
    clearTimeout(tempbanTimers.get(key))
    tempbanTimers.delete(key)
  }
  const waitMs = Math.max(0, ban.until - Date.now())
  // setTimeout en Node tiene cap ~24 días; tempbans usuales son cortos.
  const t = setTimeout(async () => {
    try {
      await readdTempbannedUser(sock, groupJid, userJid)
    } catch (e) {
      console.log('Error re-añadiendo tempban:', e.message)
    } finally {
      tempbanTimers.delete(key)
      const st = getGroupState(groupJid)
      delete st.tempBans?.[userJid]
      saveGroupState()
    }
  }, Math.min(waitMs, 23 * 60 * 60 * 1000)) // cap a 23h por seguridad
  tempbanTimers.set(key, t)
}
/**
 * Devuelve nick/nombre del usuario si lo conoce, sino el número TELÉFONO
 * REAL (resolviendo LID). Evita los '@+20 92999...' que son LIDs interpretados
 * como teléfonos extranjeros falsos.
 */
function displayUserName(jid) {
  if (!jid) return 'desconocido'
  const resolved = resolvePhoneJid(jid) || jid
  const key = resolved.split('@')[0].split(':')[0]
  const profile = userMemory[key] || {}
  if (profile.nickname) return profile.nickname
  if (profile.name) return profile.name
  // Sin nombre: usar el número RESUELTO (no el LID crudo)
  return `@${key}`
}

async function readdTempbannedUser(sock, groupJid, userJid) {
  const display = displayUserName(userJid)
  const resolved = resolvePhoneJid(userJid) || userJid
  // 1) intentar add directo
  try {
    const res = await sock.groupParticipantsUpdate(groupJid, [userJid], 'add')
    const failed = res?.find?.(r => r.status && !['200','207'].includes(String(r.status)))
    if (!failed) {
      await sock.sendMessage(groupJid, {
        text: `🔓 ${display}, tu tempban expiró. Bienvenido de vuelta.`,
        mentions: [resolved]
      }).catch(() => {})
      return
    }
  } catch (e) {
    console.log('add directo falló, intentando invite:', e.message)
  }
  // 2) fallback: enviar invite link al privado del usuario
  try {
    const code = await sock.groupInviteCode(groupJid)
    const link = `https://chat.whatsapp.com/${code}`
    await sock.sendMessage(resolved, {
      text: `🔓 Tu tempban en ese grupo expiró. Aquí tienes el link para volver:\n${link}`
    }).catch(() => {})
    await sock.sendMessage(groupJid, {
      text: `🔓 ${display}, tu tempban expiró. Le mandé el link al privado.`,
      mentions: [resolved]
    }).catch(() => {})
  } catch (e) {
    console.log('Invite link fallback falló:', e.message)
  }
}
// ── ANTI-ABURRIMIENTO SCANNER ────────────────────────────
// Cada 5 min revisa grupos con antiBoredom ON: si llevan boredomMinutes en silencio,
// lanza una "acción" random (roast a alguien activo, pregunta, trivia, etc).
const BOREDOM_TRIGGERS = [
  // Auto-roast IA al usuario más activo del grupo
  async (sock, groupJid, activeUsers) => {
    if (!activeUsers.length) return
    const victim = activeUsers[0] // el más activo
    const num = victim.num
    const msgs = (chatMemory[groupJid]?.messages || []).filter(m => m.sender === num).slice(-20)
    if (msgs.length < 3) return
    const contexto = msgs.map(m => m.text).join('\n')
    try {
      const res = await groq.chat.completions.create({
        model: 'llama-3.3-70b-versatile',
        max_tokens: 200,
        temperature: 0.95,
        messages: [
          { role: 'system', content: 'Eres Botsito en modo auto-roast. El grupo está muerto y vas a despertar a alguien con un roast corto y filudo basado en sus mensajes reales. Máximo 2 oraciones. Español colombiano con humor negro.' },
          { role: 'user', content: `Roastea a ${num} para despertar el grupo. Sus mensajes:\n${contexto}` }
        ]
      })
      const reply = res.choices[0]?.message?.content?.trim()
      if (reply) {
        await sock.sendMessage(groupJid, {
          text: `💀 *AUTO-ROAST DEL SILENCIO*\n\n@${dn(`${num}@s.whatsapp.net`)}: ${reply}`,
          mentions: [`${num}@s.whatsapp.net`]
        }).catch(() => {})
      }
    } catch (e) {
      console.log('Error auto-roast:', e.message)
    }
  },
  async (sock, groupJid, activeUsers) => {
    // Trivia rápida
    const preguntas = [
      '¿Qué prefieren: ser invisibles 1 día o leer mentes 1 hora? 🤔',
      'Si tuvieran que borrar 1 chat de su WhatsApp para siempre, ¿cuál sería? 👀',
      '¿Cuál fue la última mentira que dijeron en este grupo? Confiesen 😏',
      'Yo nunca... he stalkeado a mi ex en este último mes. ¿Quién bebe? 🍺',
      'Si pudieran banear a 1 persona del grupo HOY, ¿quién sería? 💀 (sin decir, solo piénsenlo)',
    ]
    await sock.sendMessage(groupJid, { text: `💤 *Grupo muerto detectado.*\n\n${pick(preguntas)}` }).catch(() => {})
  },
  async (sock, groupJid, activeUsers) => {
    // Roast aleatorio a un usuario activo
    if (!activeUsers.length) return
    const victim = pick(activeUsers)
    const num = victim.num
    const nombre = dn(`${num}@s.whatsapp.net`)
    const lineas = [
      `${pick(['😏','💀','🔥','🫦'])} @${nombre}, llevamos ${30}+ min en silencio porque hasta el grupo se aburre de ti.`,
      `🪦 RIP grupo. Causa de muerte: @${nombre} dejó de hablar y nadie tiene material para los demás.`,
      `💭 ¿Por qué tan callados? @${nombre} está pensando en alguien, se le nota.`,
      `🎤 Micrófono abierto. @${nombre}, te toca decir algo, el silencio te está delatando.`,
    ]
    await sock.sendMessage(groupJid, {
      text: pick(lineas),
      mentions: [`${num}@s.whatsapp.net`]
    }).catch(() => {})
  },
  async (sock, groupJid) => {
    const retos = [
      '🎲 *RETO DEL GRUPO:* Manden un sticker que los describa hoy. El primero gana respeto.',
      '🎲 *RETO:* Cada uno una palabra para armar una frase. Quien la rompa pierde.',
      '🎲 *RETO:* Mencionen al que más extrañan del grupo. Drama garantizado.',
    ]
    await sock.sendMessage(groupJid, { text: pick(retos) }).catch(() => {})
  },
]
// ── RESUMEN DIARIO AUTOMÁTICO ──
// Cada día a las 23:00 (hora local del server) revisa grupos prioritarios
// y manda un resumen del día con: total msgs, top usuarios, temas hot, mood.
const DAILY_SUMMARY_HOUR = 23
const DAILY_SUMMARY_MIN = 0

// Usar todayKey() (hora COL) para consistencia con el resto de stats
function todayDateKey() {
  return todayKey()
}

async function generateAndSendDailySummary(sock, groupJid) {
  try {
    const dayKey = todayDateKey()
    if (_summarySentToday.get(groupJid) === dayKey) return // ya enviado hoy
    const msgs = chatMemory[groupJid]?.messages || []
    // Filtrar mensajes de las últimas 24h del usuario (no del bot)
    const since = Date.now() - 24 * 60 * 60 * 1000
    const today = msgs.filter(m => (m.ts || 0) >= since && m.sender !== 'Botsito' && m.text)
    if (today.length < 10) {
      // No vale la pena hacer resumen de un grupo casi muerto
      console.log(`📊 Resumen diario skip ${groupJid}: solo ${today.length} msgs`)
      _summarySentToday.set(groupJid, dayKey)
      return
    }

    // Top 3 usuarios más activos
    // Importante: resolver LIDs a teléfono real ANTES de contar
    // (sino el mismo usuario aparece como dos: su LID y su teléfono)
    const userCounts = new Map()
    for (const m of today) {
      const rawJid = String(m.sender || '')
      if (!rawJid) continue
      // Resolver LID -> teléfono real si aplica
      const resolved = resolvePhoneJid(rawJid) || rawJid
      const k = resolved.split('@')[0].split(':')[0]
      if (!k || k === 'Botsito') continue
      userCounts.set(k, (userCounts.get(k) || 0) + 1)
    }
    const topUsers = Array.from(userCounts.entries()).sort((a,b) => b[1]-a[1]).slice(0, 3)

    // Stats time
    const timeStats = timeDistribution(today)
    const peakHour = timeStats.peakHour
    const sent = sentimentScore(today)

    // Top palabras (excluyendo stopwords)
    const topWords = topWordsInMessages(today, 5)
    const topEmojis = topEmojisInMessages(today, 4)

    // Resumen AI del contenido (con sample de mensajes)
    const sample = today.slice(-100).map(m => `${dn(m.sender)}: ${m.text}`).join('\n').slice(0, 8000)
    let aiSummary = ''
    try {
      const completion = await groqChatWithFallback({
        model: 'llama-3.3-70b-versatile',
        max_tokens: 250,
        temperature: 0.85,
        messages: [
          { role: 'system', content: 'Eres Botsito, bot sarcástico colombiano. Resume EN 3 ORACIONES MÁXIMO los temas principales que se discutieron hoy en este grupo. Tono divertido y con personalidad. No menciones nombres individuales en exceso (máx 1-2). NO menciones números, JIDs, ni IDs técnicos. Si hubo drama, drama; si hubo memes, memes; si hubo conversación profunda, eso.' },
          { role: 'user', content: `Conversación del día (sample):\n${sample}\n\nDame el resumen sarcástico de 3 oraciones máximo.` }
        ]
      })
      aiSummary = sanitizeForAI(completion.choices[0]?.message?.content || '').trim()
    } catch (e) { console.log('Resumen diario AI falló:', e.message) }

    // Construir mensaje
    const sentEmoji = sent.label === 'positivo' ? '😊' : sent.label === 'negativo' ? '😤' : '😐'
    const period = peakHour < 6 ? 'madrugada' : peakHour < 12 ? 'mañana' : peakHour < 18 ? 'tarde' : 'noche'
    const lines = []
    lines.push(`📊 *RESUMEN DEL DÍA — ${dayKey}*`)
    lines.push('')
    lines.push(`💬 *${today.length} mensajes* hoy`)
    lines.push(`🕐 *Hora pico:* ${String(peakHour).padStart(2,'0')}:00 (${period})`)
    lines.push(`${sentEmoji} *Vibra general:* ${sent.label}`)
    lines.push('')
    if (topUsers.length > 0) {
      const mentions = topUsers.map(([k]) => `${k}@s.whatsapp.net`)
      lines.push(`🏆 *Más activos:*`)
      lines.push(topUsers.map(([k, n], i) => {
        // Si tengo nick/nombre, mostrarlo en vez del número
        const jid = `${k}@s.whatsapp.net`
        const profile = userMemory[k] || {}
        const display = profile.nickname || profile.name || `@${k}`
        // Si es un nombre, NO ponerle @ — pero mantener la mención técnica abajo
        return display.startsWith('@') ? `${i+1}. ${display} — ${n} msgs` : `${i+1}. ${display} (@${k}) — ${n} msgs`
      }).join('\n'))
      lines.push('')
      if (topWords.length > 0) {
        lines.push(`🔤 *Palabras del día:* ${topWords.slice(0, 5).map(([w]) => w).join(', ')}`)
      }
      if (topEmojis.length > 0) {
        lines.push(`🎭 *Emojis top:* ${topEmojis.map(([e]) => e).join(' ')}`)
      }
      if (aiSummary) {
        lines.push('')
        lines.push(`📝 *De qué se habló:*`)
        lines.push(aiSummary)
      }
      lines.push('')
      lines.push(`_Buenas noches 🌙 — mañana más caos._`)
      await sock.sendMessage(groupJid, { text: lines.join('\n'), mentions }, sendOptions()).catch(e => console.log('Error enviando resumen diario:', e.message))
    } else {
      await sock.sendMessage(groupJid, { text: lines.join('\n') }, sendOptions()).catch(() => {})
    }
    _summarySentToday.set(groupJid, dayKey)
    console.log(`✅ Resumen diario enviado a ${groupJid} (${today.length} msgs)`)
  } catch (e) {
    console.log('Error generateAndSendDailySummary:', e.message)
  }
}

async function dailySummaryTick(sock) {
  try {
    const now = new Date()
    if (now.getHours() !== DAILY_SUMMARY_HOUR) return
    if (now.getMinutes() < DAILY_SUMMARY_MIN || now.getMinutes() > DAILY_SUMMARY_MIN + 5) return
    // Solo grupos prioritarios o todos los que tengan el setting activo
    const eligibleGroups = []
    for (const groupJid of Object.keys(chatMemory || {})) {
      // Saltar privados
      if (!groupJid.endsWith('@g.us')) continue
      // Si está en prioritarios, sí
      const isPriority = CONFIG.allowedGroupJids?.includes(groupJid)
      // O si tiene el setting habilitado explícitamente
      const settings = getGroupSettings(groupJid)
      const enabled = settings?.dailySummary !== false // default ON
      if (!isPriority && !enabled) continue
      eligibleGroups.push(groupJid)
    }
    for (const g of eligibleGroups) {
      await generateAndSendDailySummary(sock, g)
      await new Promise(r => setTimeout(r, 3000)) // espaciar entre grupos
    }
  } catch (e) { console.log('Error dailySummaryTick:', e.message) }
}

async function scanBoredGroups(sock) {
  const now = Date.now()
  for (const [groupJid, gstate] of Object.entries(groupStateData || {})) {
    const settings = gstate.settings || {}
    if (!settings.antiBoredom) continue
    if (!CONFIG.allowedGroupJids.includes(groupJid)) continue
    const lastAct = groupActivityLast.get(groupJid) || 0
    if (lastAct === 0) continue
    const silentMin = (now - lastAct) / 60000
    if (silentMin < (settings.boredomMinutes || 30)) continue
    // Cooldown: no lanzar otra acción si la última fue hace <2x el umbral
    const lastBoredomAction = gstate._lastBoredomAction || 0
    if (now - lastBoredomAction < settings.boredomMinutes * 60000 * 2) continue

    // Recolecta usuarios activos del último día
    const users = gstate.stats?.users || {}
    const dayAgo = now - 24*60*60*1000
    const activeUsers = Object.entries(users)
      .filter(([_, u]) => (u.lastSeen || 0) > dayAgo)
      .map(([num]) => ({ num: num.split('@')[0].split(':')[0].replace(/\D/g, '') }))
      .filter(u => u.num)
      .slice(0, 20)

    const trigger = pick(BOREDOM_TRIGGERS)
    try {
      await trigger(sock, groupJid, activeUsers)
      gstate._lastBoredomAction = now
      saveGroupState()
    } catch (e) {
      console.log('Error boredom trigger:', e.message)
    }
  }
}

function resumeAllTempbans(sock) {
  let count = 0
  const now = Date.now()
  for (const [groupJid, gstate] of Object.entries(groupStateData || {})) {
    const bans = gstate.tempBans || {}
    for (const [userJid, ban] of Object.entries(bans)) {
      if (!ban?.until) continue
      if (ban.until <= now) {
        // Ya expiró mientras el bot estaba caído. Re-añade ya.
        readdTempbannedUser(sock, groupJid, userJid)
          .catch(() => {})
          .finally(() => { delete bans[userJid]; saveGroupState() })
        continue
      }
      scheduleTempbanReadd(sock, groupJid, userJid)
      count++
    }
  }
  if (count) console.log(`Tempbans re-programados: ${count}`)
}

async function syncAllGroupMetadata(sock) {
  try {
    const groups = await sock.groupFetchAllParticipating()
    const list = Object.values(groups || {})
    const priority = list.filter(g =>
      CONFIG.allowedGroupJids.includes(g.id) ||
      CONFIG.priorityGroupNames.some(n => normalizeGroupName(g.subject || '') === normalizeGroupName(n))
    )
    for (const g of priority) cacheGroupMeta(g)
    console.log(`Grupos cargados: ${list.length} total, ${priority.length} prioritarios`)
    if (priority.length) console.log(`Prioritarios: ${priority.map(g => `${g.subject} (${g.id})`).join(', ')}`)
    console.log(`Solo atendiendo: ${CONFIG.allowedGroupJids.join(', ')}`)
  } catch (e) {
    console.log('No pude cargar grupos al conectar:', e.message)
  }
}

// ── PROCESAMIENTO DE MENSAJES ────────────────────────────────
function unwrapMessage(message = {}) {
  let cur = message || {}
  for (let i = 0; i < 8; i++) {
    const next =
      cur.ephemeralMessage?.message ||
      cur.viewOnceMessage?.message ||
      cur.viewOnceMessageV2?.message ||
      cur.viewOnceMessageV2Extension?.message ||
      cur.documentWithCaptionMessage?.message ||
      cur.protocolMessage?.editedMessage ||
      cur.editedMessage?.message ||
      cur
    if (next === cur) return cur
    cur = next || {}
  }
  return cur
}
function getText(message = {}) {
  const msg = unwrapMessage(message)
  const raw = (
    msg.conversation || msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption || msg.videoMessage?.caption ||
    msg.documentMessage?.caption || msg.audioMessage?.caption ||
    msg.buttonsResponseMessage?.selectedButtonId ||
    msg.listResponseMessage?.singleSelectReply?.selectedRowId ||
    msg.templateButtonReplyMessage?.selectedId ||
    msg.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson || ''
  )
  if (typeof raw !== 'string') return ''
  if (msg.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson) {
    try {
      const parsed = JSON.parse(raw)
      return String(parsed.id || parsed.selectedId || parsed.text || raw).trim()
    } catch {}
  }
  return raw.trim()
}
function messageTypeName(message = {}) {
  return Object.keys(unwrapMessage(message) || {})[0] || 'desconocido'
}
function getMentions(message = {}) {
  const msg = unwrapMessage(message)
  return msg.extendedTextMessage?.contextInfo?.mentionedJid || []
}
function getQuotedParticipant(message = {}) {
  return unwrapMessage(message).extendedTextMessage?.contextInfo?.participant || null
}
function getStickerSourceMessage(content = {}) {
  return (
    content.imageMessage ||
    content.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage ||
    content.extendedTextMessage?.contextInfo?.quotedMessage?.viewOnceMessage?.message?.imageMessage ||
    content.extendedTextMessage?.contextInfo?.quotedMessage?.viewOnceMessageV2?.message?.imageMessage ||
    null
  )
}
function getTargetJid(message, args, allowedJids = null) {
  const mentioned = getMentions(message)[0]
  if (mentioned) return mentioned
  const quoted = getQuotedParticipant(message)
  if (quoted) return quoted
  const rawNumber = args.find(a => /^\+?\d{7,15}$/.test(a.replace(/\D/g, '')))
  if (rawNumber) return `${rawNumber.replace(/\D/g, '')}@s.whatsapp.net`
  // 🆕 Buscar por NOMBRE en userMemory si los args contienen una palabra parecida a nombre
  // Ejemplo: /abrazar juan → busca a Juan en la DB
  // Si allowedJids está definido, RESTRINGE la búsqueda a esos JIDs (participantes del grupo)
  for (const a of args) {
    // Saltear args que son flags conocidos
    if (/^(suave|normal|nuclear|on|off|10m|1h|2h|nick|grupo|completo)$/i.test(a)) continue
    if (!/^[a-záéíóúñ]{2,30}$/i.test(a)) continue
    try {
      const found = (typeof findUserByName === 'function') ? findUserByName(a, allowedJids) : null
      if (found?.jid) {
        // Validar contra allowedJids si está definido
        if (allowedJids && Array.isArray(allowedJids) && allowedJids.length > 0) {
          const foundNum = numberFromJid(found.jid)
          const inGroup = allowedJids.some(j => {
            if (!j) return false
            if (j === found.jid) return true
            const jNum = numberFromJid(j)
            return jNum && jNum === foundNum
          })
          if (!inGroup) {
            console.log(`🚫 getTargetJid: "${a}" matchea a ${found.jid} pero NO está en el grupo. Ignorado.`)
            continue
          }
        }
        return found.jid
      }
    } catch {}
  }
  return null
}

// ── GIF ANTI-REPETICIÓN ──────────────────────────────────────
async function getAnimeUrls(category) {
  const primary = gifFor(category, 'happy')
  const attempts = [primary, ...FALLBACK_GIF_CATEGORIES.filter(c => c !== primary)]
  const urls = []
  const addUrl = url => { if (url && !urls.includes(url)) urls.push(url) }

  for (const item of attempts) {
    // nekos.best — pide 5 a la vez
    try {
      const res = await axios.get(`https://nekos.best/api/v2/${item}?amount=5`, { timeout: CONFIG.gifApiTimeoutMs })
      const results = res.data?.results || []
      for (const r of results) addUrl(r?.url)
      if (urls.length >= 5) return urls
    } catch (e) { console.log(`nekos.best ${item}:`, e.response?.status || e.message) }

    // nekos.life
    try {
      const res = await axios.get(`https://nekos.life/api/v2/img/${item}`, { timeout: CONFIG.gifApiTimeoutMs })
      addUrl(res.data?.url)
    } catch (e) { console.log(`nekos.life ${item}:`, e.response?.status || e.message) }

    // waifu.pics
    const waifuCat = WAIFU_IMAGE_CATEGORIES.has(item) ? item : 'happy'
    try {
      const res = await axios.get(`https://api.waifu.pics/sfw/${waifuCat}`, { timeout: CONFIG.gifApiTimeoutMs })
      addUrl(res.data?.url)
    } catch (e) { console.log(`waifu.pics ${waifuCat}:`, e.response?.status || e.message) }

    // otakugifs.xyz
    try {
      const res = await axios.get(`https://api.otakugifs.xyz/gif?reaction=${item}`, { timeout: CONFIG.gifApiTimeoutMs })
      addUrl(res.data?.url)
    } catch (e) { console.log(`otakugifs ${item}:`, e.response?.status || e.message) }

    // animechan (frases con gif)
    try {
      const res = await axios.get(`https://neko-love.xyz/api/v1/${item}`, { timeout: CONFIG.gifApiTimeoutMs })
      addUrl(res.data?.url)
    } catch (e) { console.log(`neko-love ${item}:`, e.response?.status || e.message) }

    if (urls.length >= 5) return urls
  }
  return urls
}
async function getAnimeUrl(category) {
  const urls = await getAnimeUrls(category)
  if (!urls.length) return null
  // Anti-repetición: evitar la última URL usada para esta categoría
  const key = `url:${gifFor(category, 'happy')}`
  const last = lastGifUrlUsed.get(key)
  const fresh = urls.find(u => u !== last) || urls[0]
  lastGifUrlUsed.set(key, fresh)
  return fresh
}

async function getAnimeImageUrl(category) {
  const primary = gifFor(category, 'happy')
  const attempts = [primary, ...FALLBACK_GIF_CATEGORIES.filter(c => c !== primary)]
  for (const item of attempts) {
    const waifuCat = WAIFU_IMAGE_CATEGORIES.has(item) ? item : 'happy'
    try {
      const res = await axios.get(`https://api.waifu.pics/sfw/${waifuCat}`, { timeout: CONFIG.gifApiTimeoutMs })
      if (res.data?.url) return res.data.url
    } catch {}
    try {
      const res = await axios.get(`https://nekos.best/api/v2/${item}`, { timeout: CONFIG.gifApiTimeoutMs })
      const url = res.data?.results?.[0]?.url
      if (url) return url
    } catch {}
  }
  return null
}

// ── TRANSCRIBIR AUDIO (Whisper via Groq) ─────────────────
async function transcribeAudio(audioBuffer, mimeType = 'audio/ogg') {
  let tmpInput = null
  let tmpMp3 = null
  try {
    tmpInput = path.join(os.tmpdir(), `audio_in_${Date.now()}.ogg`)
    tmpMp3 = path.join(os.tmpdir(), `audio_out_${Date.now()}.mp3`)
    await fs.writeFile(tmpInput, audioBuffer)

    // Convertir a mp3 con ffmpeg
    await new Promise((resolve, reject) => {
      const ff = spawn(ffmpegPath, [
        '-y', '-i', tmpInput,
        '-ar', '16000', '-ac', '1',
        '-c:a', 'libmp3lame', '-q:a', '4',
        tmpMp3
      ], { windowsHide: true })
      let stderr = ''
      const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('ffmpeg timeout')) }, 15000)
      ff.stderr.on('data', c => { stderr += c.toString() })
      ff.on('error', e => { clearTimeout(timer); reject(e) })
      ff.on('close', code => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error(`ffmpeg exit ${code}: ${stderr.slice(-200)}`))
      })
    })

    const { createReadStream } = require('fs')
    const transcription = await groq.audio.transcriptions.create({
      file: createReadStream(tmpMp3),
      model: 'whisper-large-v3',
      language: 'es',
    })
    return transcription.text || null
  } catch (e) {
    console.log('Error transcribiendo audio:', e.message)
    return null
  } finally {
    if (tmpInput) await fs.rm(tmpInput, { force: true }).catch(() => {})
    if (tmpMp3) await fs.rm(tmpMp3, { force: true }).catch(() => {})
  }
}

// ── TEXT TO SPEECH (TTS via Groq) ────────────────────────
// Divide texto en chunks de ~max chars respetando finales de oración
function splitTextForTTS(text, maxLen = 500) {
  const clean = String(text).trim()
  if (clean.length <= maxLen) return [clean]
  const chunks = []
  // Dividir por oraciones (. ! ? \n)
  const sentences = clean.split(/(?<=[.!?])\s+|\n+/).filter(Boolean)
  let current = ''
  for (const s of sentences) {
    if (s.length > maxLen) {
      // Oración muy larga, dividir por comas o forzado
      if (current) { chunks.push(current.trim()); current = '' }
      const parts = s.match(new RegExp(`.{1,${maxLen}}(?:[,;:]|\\s|$)`, 'g')) || [s.slice(0, maxLen)]
      for (const p of parts) chunks.push(p.trim())
      continue
    }
    if ((current + ' ' + s).length > maxLen) {
      if (current) chunks.push(current.trim())
      current = s
    } else {
      current = current ? current + ' ' + s : s
    }
  }
  if (current) chunks.push(current.trim())
  return chunks.filter(c => c && c.length > 0)
}

// Flag global: cuando Orpheus se agota, lo marcamos como bloqueado por X tiempo
// para no perder llamadas innecesarias durante el resto del día.
let orpheusBlockedUntil = 0

async function generateTTSChunk(text) {
  if (Date.now() < orpheusBlockedUntil) return null // ya sabemos que está bloqueado
  try {
    const response = await groq.audio.speech.create({
      model: 'canopylabs/orpheus-arabic-saudi',
      voice: 'abdullah',
      input: text,
      response_format: 'wav',
    })
    const arrayBuffer = await response.arrayBuffer()
    return Buffer.from(arrayBuffer)
  } catch (e) {
    const msg = String(e?.message || '')
    if (e?.status === 429 || msg.includes('rate_limit') || msg.includes('429')) {
      // Extraer tiempo de espera del mensaje y bloquear hasta entonces
      const m = msg.match(/try again in\s+(\d+)h(\d+)m|try again in\s+(\d+)m/i)
      let waitMs = 60 * 60 * 1000 // default 1h
      if (m) {
        if (m[1] && m[2]) waitMs = (parseInt(m[1]) * 60 + parseInt(m[2])) * 60 * 1000
        else if (m[3]) waitMs = parseInt(m[3]) * 60 * 1000
      }
      orpheusBlockedUntil = Date.now() + waitMs
      console.log(`⚠️ Orpheus TTS agotado, bloqueado por ${Math.round(waitMs/60000)}min`)
    } else {
      console.log('Error TTS chunk:', msg)
    }
    return null
  }
}

// ── TTS FALLBACK: Google TTS (gTTS) ──
// Gratis sin API key, sin límites razonables, soporta español.
async function generateGTTSChunk(text, lang = 'es') {
  return new Promise((resolve) => {
    try {
      const gTTS = require('gtts')
      const tmpMp3 = path.join(os.tmpdir(), `gtts_${Date.now()}_${Math.random().toString(36).slice(2,8)}.mp3`)
      const tts = new gTTS(text, lang)
      tts.save(tmpMp3, async (err) => {
        if (err) {
          console.log('Error gTTS:', err.message || err)
          resolve(null)
          return
        }
        try {
          const buf = await fs.readFile(tmpMp3)
          await fs.rm(tmpMp3, { force: true }).catch(() => {})
          resolve(buf)
        } catch (e) {
          console.log('Error leyendo gTTS:', e.message)
          resolve(null)
        }
      })
    } catch (e) {
      console.log('Error gTTS init:', e.message)
      resolve(null)
    }
  })
}

async function textToSpeech(text, lang = 'es') {
  const tmpFiles = []
  try {
    const chunks = splitTextForTTS(text, 500)
    if (!chunks.length) return null
    console.log(`🎙️ TTS: ${chunks.length} chunk(s), total ${text.length} chars`)

    // Si el idioma NO es español, forzar gTTS (Orpheus solo funciona bien en es/ar)
    const isNonSpanish = lang && lang !== 'es' && lang !== 'es-es'
    let useGTTS = isNonSpanish || Date.now() < orpheusBlockedUntil
    let audioBuffers = []
    let audioFormat = 'wav'

    if (!useGTTS) {
      const wavBuffers = await Promise.all(chunks.map(c => generateTTSChunk(c)))
      const valid = wavBuffers.filter(b => b && b.length > 100)
      if (valid.length === chunks.length) {
        audioBuffers = valid
        audioFormat = 'wav'
      } else {
        useGTTS = true
        console.log('🎙️ Orpheus no completo, usando gTTS como fallback')
      }
    } else {
      console.log(`🎙️ Usando gTTS (lang=${lang})`)
    }

    // Fallback a gTTS con idioma específico
    if (useGTTS) {
      const mp3Buffers = await Promise.all(chunks.map(c => generateGTTSChunk(c, lang || 'es')))
      const valid = mp3Buffers.filter(b => b && b.length > 100)
      if (!valid.length) {
        console.log('❌ gTTS también falló')
        return null
      }
      audioBuffers = valid
      audioFormat = 'mp3'
    }

    if (!audioBuffers.length) return null

    // Guardar cada chunk como archivo temporal
    const audioPaths = []
    for (let i = 0; i < audioBuffers.length; i++) {
      const p = path.join(os.tmpdir(), `tts_${Date.now()}_${i}.${audioFormat}`)
      await fs.writeFile(p, audioBuffers[i])
      audioPaths.push(p)
      tmpFiles.push(p)
    }

    // Convertir/concatenar a opus
    const tmpOgg = path.join(os.tmpdir(), `tts_${Date.now()}_final.ogg`)
    tmpFiles.push(tmpOgg)

    // Si es gTTS (voz sintética), ajustar para sonar más natural y menos rápida:
    //   asetrate=44100*0.90 → baja el pitch ~10% (un poco más grave, no exagerado)
    //   atempo=1.05 → velocidad 5% más rápida que el original lento de gTTS
    //                 (no compensa todo el slowdown del asetrate → queda más pausado)
    //   highpass=80 → quita ruido grave (más limpio)
    //   aresample=48000 → mantener sample rate estándar
    // Para idiomas no-español (japonés, chino, etc.) NO aplicar pitch shift —
    // la pronunciación se distorsiona y los caracteres no se entienden bien.
    const isSpanishOrEnglish = !lang || /^(es|en)/i.test(lang)
    const pitchFilter = (audioFormat === 'mp3' && isSpanishOrEnglish)
      ? 'asetrate=44100*0.90,atempo=1.05,highpass=f=80,aresample=48000'
      : null

    if (audioPaths.length === 1) {
      await new Promise((resolve, reject) => {
        const args = ['-y', '-i', audioPaths[0]]
        if (pitchFilter) args.push('-af', pitchFilter)
        args.push('-c:a', 'libopus', '-b:a', '64k', '-ar', '48000', tmpOgg)
        const ff = spawn(ffmpegPath, args, { windowsHide: true })
        let stderr = ''
        const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('ffmpeg tts timeout')) }, 20000)
        ff.stderr.on('data', c => { stderr += c.toString() })
        ff.on('error', e => { clearTimeout(timer); reject(e) })
        ff.on('close', code => {
          clearTimeout(timer)
          if (code === 0) resolve()
          else reject(new Error(`ffmpeg exit ${code}: ${stderr.slice(-200)}`))
        })
      })
    } else {
      const inputs = []
      for (const p of audioPaths) { inputs.push('-i', p) }
      const filterParts = audioPaths.map((_, i) => `[${i}:a]`).join('')
      // Si es gTTS, encadenar concat + pitch shift en filter_complex
      const filter = pitchFilter
        ? `${filterParts}concat=n=${audioPaths.length}:v=0:a=1,${pitchFilter}[out]`
        : `${filterParts}concat=n=${audioPaths.length}:v=0:a=1[out]`

      await new Promise((resolve, reject) => {
        const ff = spawn(ffmpegPath, [
          '-y', ...inputs,
          '-filter_complex', filter,
          '-map', '[out]',
          '-c:a', 'libopus', '-b:a', '64k', '-ar', '48000',
          tmpOgg
        ], { windowsHide: true })
        let stderr = ''
        const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('ffmpeg concat timeout')) }, 30000)
        ff.stderr.on('data', c => { stderr += c.toString() })
        ff.on('error', e => { clearTimeout(timer); reject(e) })
        ff.on('close', code => {
          clearTimeout(timer)
          if (code === 0) resolve()
          else reject(new Error(`ffmpeg concat exit ${code}: ${stderr.slice(-200)}`))
        })
      })
    }

    console.log(`🎙️ TTS OK con ${audioFormat === 'wav' ? 'Orpheus' : 'gTTS (pitch-shifted varonil)'}`)
    return await fs.readFile(tmpOgg)
  } catch (e) {
    console.log('Error TTS:', e.message)
    return null
  } finally {
    for (const p of tmpFiles) await fs.rm(p, { force: true }).catch(() => {})
  }
}

async function getBuffer(url) {
  try {
    const host = new URL(url).hostname
    const referer = host.includes('nekos.best') ? 'https://nekos.best/' :
      host.includes('nekos.life') ? 'https://nekos.life/' :
      host.includes('waifu.pics') ? 'https://waifu.pics/' : `https://${host}/`
    const res = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: CONFIG.mediaDownloadTimeoutMs,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
        Accept: 'video/mp4,video/webm,image/avif,image/webp,image/apng,image/gif,image/*,*/*;q=0.8',
        Referer: referer, Origin: referer.replace(/\/$/, ''),
      },
    })
    return { buffer: Buffer.from(res.data), contentType: String(res.headers['content-type'] || '').toLowerCase() }
  } catch (e) {
    console.log('Error buffer:', e.response?.status || e.message, url)
    return null
  }
}

// ── FFMPEG HELPERS ───────────────────────────────────────────
async function convertGifToMp4File(inputBuffer) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-gif-'))
  const input = path.join(dir, 'input.gif')
  const output = path.join(dir, 'output.mp4')
  try {
    await fs.writeFile(input, inputBuffer)
    await new Promise((resolve, reject) => {
      const ff = spawn(ffmpegPath, [
        '-y','-i',input,'-t','8','-movflags','+faststart',
        '-c:v','libx264','-preset','veryfast','-profile:v','baseline',
        '-level','3.0','-pix_fmt','yuv420p',
        '-vf','fps=15,scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-an','-f','mp4',output,
      ], { windowsHide: true })
      let stderr = ''
      const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('ffmpeg timeout')) }, 10000)
      ff.stderr.on('data', c => { stderr += c.toString() })
      ff.on('error', e => { clearTimeout(timer); reject(e) })
      ff.on('close', code => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error(stderr.split('\n').slice(-4).join(' ') || `ffmpeg exit ${code}`))
      })
    })
    const stat = await fs.stat(output)
    return { dir, file: output, size: stat.size }
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw e
  }
}

function mediaExtension(url = '', contentType = '') {
  if (/\.gif(\?|$)/i.test(url) || contentType.includes('gif')) return 'gif'
  if (/\.webp(\?|$)/i.test(url) || contentType.includes('webp')) return 'webp'
  if (/\.apng(\?|$)/i.test(url) || contentType.includes('apng')) return 'png'
  if (/\.png(\?|$)/i.test(url) || contentType.includes('png')) return 'png'
  if (/\.jpe?g(\?|$)/i.test(url) || contentType.includes('jpeg') || contentType.includes('jpg')) return 'jpg'
  return 'gif'
}

async function convertImageToGifMp4File(inputBuffer, url, contentType) {
  const ext = mediaExtension(url, contentType)
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-media-gif-'))
  const input = path.join(dir, `input.${ext}`)
  const output = path.join(dir, 'output.mp4')
  try {
    await fs.writeFile(input, inputBuffer)
    await new Promise((resolve, reject) => {
      const ff = spawn(ffmpegPath, [
        '-y','-stream_loop','2','-i',input,'-t','6','-movflags','+faststart',
        '-c:v','libx264','-preset','veryfast','-profile:v','baseline',
        '-level','3.0','-pix_fmt','yuv420p',
        '-vf','fps=15,scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-an','-f','mp4',output,
      ], { windowsHide: true })
      let stderr = ''
      const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('ffmpeg media timeout')) }, 25000)
      ff.stderr.on('data', c => { stderr += c.toString() })
      ff.on('error', e => { clearTimeout(timer); reject(e) })
      ff.on('close', code => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error(stderr.split('\n').slice(-4).join(' ') || `ffmpeg media exit ${code}`))
      })
    })
    const stat = await fs.stat(output)
    return { dir, file: output, size: stat.size }
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw e
  }
}

async function pathExists(p) {
  try { await fs.access(p); return true } catch { return false }
}

// ── YT-DLP ──────────────────────────────────────────────────
// Descarga el binario NIGHTLY de yt-dlp directamente (más actualizado que stable).
// YouTube cambia su API frecuentemente y solo el nightly tiene los fixes recientes.
async function downloadYtDlpNightly(targetPath) {
  const isWindows = process.platform === 'win32'
  const binaryName = isWindows ? 'yt-dlp.exe' : 'yt-dlp_linux'
  const url = `https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/${binaryName}`
  console.log(`📥 Descargando yt-dlp NIGHTLY desde ${url}`)
  const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 60000, maxRedirects: 5 })
  await fs.writeFile(targetPath, Buffer.from(r.data))
  if (!isWindows) {
    await fs.chmod(targetPath, 0o755)
  }
  console.log(`✅ yt-dlp nightly descargado: ${Buffer.from(r.data).length} bytes`)
}

let ytDlpLastUpdate = 0
let ytDlpUpdating = null
async function ensureYtDlp(forceUpdate = false) {
  if (!ytDlpReady) {
    ytDlpReady = (async () => {
      const wasNewDownload = !(await pathExists(YTDLP_PATH))
      if (wasNewDownload) {
        await fs.mkdir(path.dirname(YTDLP_PATH), { recursive: true })
        try {
          // Intentar nightly primero (más actualizado)
          await downloadYtDlpNightly(YTDLP_PATH)
        } catch (e) {
          console.log('⚠️ Fallback a yt-dlp stable:', e.message?.slice(0, 100))
          await YTDlpWrap.downloadFromGithub(YTDLP_PATH, undefined, process.platform)
        }
        ytDlpLastUpdate = Date.now()  // recién descargado, no necesita update
      }
      return new YTDlpWrap(YTDLP_PATH)
    })()
  }
  const ytDlp = await ytDlpReady

  // Auto-actualizar cada 12h (más frecuente porque YouTube cambia cosas seguido)
  const needsUpdate = forceUpdate || (Date.now() - ytDlpLastUpdate > 12 * 60 * 60 * 1000)
  if (needsUpdate) {
    if (!ytDlpUpdating) {
      ytDlpUpdating = (async () => {
        try {
          console.log('🔄 Actualizando yt-dlp al nightly más reciente...')
          // Re-descargar nightly (más confiable que -U que solo sigue stable)
          await downloadYtDlpNightly(YTDLP_PATH)
          console.log('✅ yt-dlp actualizado a nightly')
        } catch (e) {
          // Si nightly falla, intentar el -U normal
          try {
            await ytDlp.execPromise(['-U'], { windowsHide: true, maxBuffer: 1024 * 512 })
            console.log('✅ yt-dlp actualizado (stable)')
          } catch (e2) {
            console.log('⚠️ yt-dlp update falló:', e2.message?.slice(0, 100))
          }
        } finally {
          ytDlpLastUpdate = Date.now()
          ytDlpUpdating = null
        }
      })()
    }
    await ytDlpUpdating
  }
  return ytDlp
}


// APIs alternativas para descargar audio de YouTube sin auth
const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.in.projectsegfau.lt',
  'https://pipedapi.leptons.xyz',
]

async function downloadViaPiped(query) {
  let lastErr = null
  for (const instance of PIPED_INSTANCES) {
    try {
      console.log(`[Piped] Intentando ${instance} para: ${query}`)

      // 1. Buscar
      const searchUrl = `${instance}/search?q=${encodeURIComponent(query)}&filter=music_songs`
      const { data: searchData } = await axios.get(searchUrl, { timeout: 15000 })
      const items = searchData.items || searchData
      if (!items || !items.length) { console.log(`[Piped] ${instance}: sin resultados`); continue }

      const video = items.find(i => i.type === 'stream' && i.duration > 0 && i.duration <= 600)
      if (!video) { console.log(`[Piped] ${instance}: no hay video válido`); continue }

      const videoId = (video.url || '').replace('/watch?v=', '')
      if (!videoId) continue
      console.log(`[Piped] Video encontrado: ${video.title} (${videoId})`)

      // 2. Obtener streams
      const { data: streamData } = await axios.get(`${instance}/streams/${videoId}`, { timeout: 15000 })

      // 3. Elegir mejor audio (< 16MB)
      const audioStreams = (streamData.audioStreams || [])
        .filter(s => s.url && (!s.contentLength || s.contentLength < 16 * 1024 * 1024))
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))

      if (!audioStreams.length) { console.log(`[Piped] ${instance}: no hay audioStreams`); continue }
      const chosen = audioStreams[0]
      console.log(`[Piped] Stream elegido: ${chosen.bitrate}kbps, ${chosen.mimeType}`)

      // 4. Descargar audio
      const { data: audioBuffer } = await axios.get(chosen.url, {
        timeout: 60000,
        responseType: 'arraybuffer',
        maxRedirects: 5,
      })
      const audio = Buffer.from(audioBuffer)
      if (audio.length < 10000) { console.log(`[Piped] Audio muy pequeño: ${audio.length}b`); continue }

      console.log(`[Piped] Descarga OK: ${audio.length} bytes`)
      const mime = chosen.mimeType || 'audio/mp4'
      const mimetype = mime.includes('opus') ? 'audio/ogg; codecs=opus'
        : mime.includes('mp4') ? 'audio/mp4'
        : 'audio/mpeg'

      return { title: streamData.title || video.title || query, audio, dir: null, mimetype }
    } catch (e) {
      console.log(`[Piped] ${instance} error: ${e.message}`)
      lastErr = e
      continue
    }
  }
  throw lastErr || new Error('PIPED_ALL_FAILED')
}

// Descubre todos los archivos cookies*.txt en la carpeta del bot.
// Acepta: cookies.txt, cookies2.txt, cookies3.txt, cookies-1.txt, cookies_a.txt, etc.
// Devuelve rutas absolutas. Cachea por 60 segundos.
let _cookieFilesCache = { files: [], at: 0 }
async function listCookieFiles() {
  if (Date.now() - _cookieFilesCache.at < 60_000) return _cookieFilesCache.files
  try {
    const entries = await fs.readdir(__dirname)
    const cookieFiles = entries
      .filter(f => /^cookies(?:[-_0-9a-z]*)?\.txt$/i.test(f))
      .map(f => path.join(__dirname, f))
      .sort() // determinístico
    _cookieFilesCache = { files: cookieFiles, at: Date.now() }
    return cookieFiles
  } catch (e) {
    return []
  }
}

// Recordar qué cookie funcionó la última vez (en runtime) para empezar por ella.
let _lastWorkingCookieIdx = 0
// Marcar cookies como agotadas temporalmente para no insistir
const _exhaustedCookiesUntil = new Map() // path -> timestamp until

/**
 * Detecta si el usuario pidió un formato específico (mp3/mp4/audio/video).
 * Devuelve: 'mp3' | 'mp4' | null
 *
 * Patrones aceptados:
 *  - "en mp3", "en mp4", "como mp3", "formato mp3", "a mp3"
 *  - "en audio", "como audio", "solo audio" → mp3
 *  - "en video", "como video", "con video" → mp4
 */
function detectDownloadFormat(text) {
  if (!text) return null
  const t = String(text).toLowerCase()
  // MP4 / video
  if (/\b(?:en|como|a|en\s+formato|formato|tipo)\s+mp4\b/i.test(t)) return 'mp4'
  if (/\b(?:en|como|con|solo|en\s+formato)\s+(?:video|v[ií]deo|vid)\b/i.test(t)) return 'mp4'
  if (/\bmp4\b/i.test(t) && /\b(?:descarga|baja|baj[aá]me|desc[aá]rgame|guarda|qu[ie]ero)\b/i.test(t)) return 'mp4'
  // MP3 / audio
  if (/\b(?:en|como|a|en\s+formato|formato|tipo)\s+mp3\b/i.test(t)) return 'mp3'
  if (/\b(?:en|como|solo|en\s+formato)\s+(?:audio|m[uú]sica|sonido|cancion|canci[oó]n)\b/i.test(t)) return 'mp3'
  if (/\bmp3\b/i.test(t) && /\b(?:descarga|baja|baj[aá]me|desc[aá]rgame|guarda|qu[ie]ero)\b/i.test(t)) return 'mp3'
  return null
}

/**
 * Extrae el audio (MP3) de un buffer de video usando ffmpeg.
 * Útil cuando el usuario pide MP3 pero la plataforma (TikTok/IG/etc) devuelve video.
 */
async function extractAudioFromVideo(videoBuffer) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-extract-'))
  const videoPath = path.join(dir, 'input.mp4')
  const audioPath = path.join(dir, 'output.mp3')
  try {
    await fs.writeFile(videoPath, videoBuffer)
    await new Promise((resolve, reject) => {
      const ff = spawn(ffmpegPath, [
        '-y', '-i', videoPath,
        '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100',
        audioPath
      ], { windowsHide: true })
      const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('ffmpeg timeout')) }, 90000)
      ff.on('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error('ffmpeg exit '+code)) })
    })
    const audio = await fs.readFile(audioPath)
    return audio
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

async function downloadYoutubeAudio(query, format = 'mp3') {
  const cookieFiles = await listCookieFiles()
  const hasAnyCookies = cookieFiles.length > 0

  // Método 1: yt-dlp con rotación de cookies
  // Empieza por la última que funcionó, luego va probando las demás.
  if (hasAnyCookies) {
    const order = []
    if (_lastWorkingCookieIdx < cookieFiles.length) order.push(_lastWorkingCookieIdx)
    for (let i = 0; i < cookieFiles.length; i++) {
      if (i !== _lastWorkingCookieIdx) order.push(i)
    }

    let lastAuthError = null
    for (const idx of order) {
      const cookiesFile = cookieFiles[idx]
      const cookieName = path.basename(cookiesFile)
      // Saltar cookies marcadas como agotadas (TTL 6h)
      const exhaustedUntil = _exhaustedCookiesUntil.get(cookiesFile) || 0
      if (Date.now() < exhaustedUntil) {
        console.log(`🍪 Saltando ${cookieName} (marcada como agotada hasta ${new Date(exhaustedUntil).toISOString()})`)
        continue
      }
      try {
        console.log(`🍪 Intentando con ${cookieName} (cookie ${idx + 1}/${cookieFiles.length})`)
        const result = await downloadViaYtDlp(query, cookiesFile, format)
        if (result) {
          _lastWorkingCookieIdx = idx
          console.log(`✅ Descarga OK con ${cookieName}`)
          return result
        }
      } catch (e) {
        const msg = String(e?.message || '')
        // Detección PRECISA de error de auth (no usar solo "bot" porque
        // el path /tmp/bot-play-XXX contiene "bot" como falso positivo)
        const isAuthError = /Sign in to confirm|you'?re not a bot|are not a bot|--cookies-from-browser|--cookies for the authentication/i.test(msg)
        // Errores de versión vieja de yt-dlp
        const isOutdatedError = /Failed to parse JSON|JSONDecodeError|Please report this issue|latest version using/i.test(msg)

        if (isAuthError) {
          console.log(`⚠️ ${cookieName} vencida/inválida (cuenta bloqueada), probando siguiente...`)
          _exhaustedCookiesUntil.set(cookiesFile, Date.now() + 6 * 60 * 60 * 1000)
          lastAuthError = e
        } else if (isOutdatedError) {
          console.log(`🔄 yt-dlp desactualizado, forzando update y reintentando...`)
          try {
            await ensureYtDlp(true)  // forzar update
            const retryResult = await downloadViaYtDlp(query, cookiesFile, format)
            if (retryResult) {
              _lastWorkingCookieIdx = idx
              console.log(`✅ Descarga OK con ${cookieName} (tras update)`)
              return retryResult
            }
          } catch (e2) {
            console.log(`yt-dlp+${cookieName} falló tras update:`, String(e2?.message || '').slice(0, 150))
          }
        } else {
          console.log(`yt-dlp+${cookieName} falló:`, msg.slice(0, 150))
        }
      }
    }
    // Si todas las cookies fallaron por auth, continuar al fallback
    if (lastAuthError) {
      console.log(`❌ TODAS las ${cookieFiles.length} cookies fallaron — necesitan renovación`)
    }
  }

  // Método 2: Piped API (no requiere auth — funciona si las instancias están vivas)
  // Piped solo devuelve audio, así que lo saltamos si pidieron video
  if (format !== 'mp4') {
    try {
      const result = await downloadViaPiped(query)
      if (result) return result
    } catch (e) {
      console.log('Piped falló:', e.message)
    }
  }

  // Método 3: yt-dlp sin cookies (último recurso YouTube)
  try {
    const result = await downloadViaYtDlp(query, null, format)
    if (result) return result
  } catch (e) {
    const msg = String(e?.message || '')
    const isAuthError = /Sign in to confirm|you'?re not a bot|are not a bot|--cookies-from-browser|--cookies for the authentication/i.test(msg)
    if (!isAuthError) {
      console.log('yt-dlp sin cookies falló (no auth):', msg.slice(0, 100))
    }
  }

  // Método 4: SOUNDCLOUD fallback (sin cookies, no requiere auth) — solo audio
  if (format !== 'mp4') {
    try {
      console.log(`🎧 Intentando SoundCloud para: ${query}`)
      const result = await downloadViaSoundCloud(query)
      if (result) {
        console.log('✅ Descarga OK desde SoundCloud')
        return result
      }
    } catch (e) {
      console.log('SoundCloud falló:', e.message?.slice(0, 100))
    }
  }

  throw new Error(`NEEDS_COOKIES: No se pudo descargar de YouTube ni SoundCloud. ${hasAnyCookies ? `Las ${cookieFiles.length} cookies de YouTube están vencidas — renueva al menos una.` : 'Pídele a Ache que suba cookies.txt al bot.'}`)
}

// Descarga audio desde SoundCloud usando yt-dlp (no requiere auth)
async function downloadViaSoundCloud(query) {
  const ytDlp = await ensureYtDlp()
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-sc-'))
  const output = path.join(dir, '%(title).80s.%(ext)s')
  // scsearch1: es el equivalente de ytsearch1: pero para SoundCloud
  const search = `scsearch1:${query}`
  const baseFlags = [
    '--no-check-certificates', '--no-playlist', '--no-warnings', '--socket-timeout', '30',
    '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0',
    '--retries', '3', '--fragment-retries', '3',
  ]

  try {
    let title = query
    try {
      const raw = await ytDlp.execPromise([
        search, '--print', '%(title)s', '--skip-download', ...baseFlags
      ], { windowsHide: true, maxBuffer: 1024 * 512 })
      title = raw.trim().split('\n').filter(Boolean).pop() || title
    } catch {}

    try {
      await ytDlp.execPromise([
        search,
        '--format', 'bestaudio',
        '--extract-audio', '--audio-format', 'mp3', '--audio-quality', '5',
        '--ffmpeg-location', ffmpegPath,
        '-o', output,
        ...baseFlags,
      ], { windowsHide: true, maxBuffer: 1024 * 1024 * 16 })
    } catch (e) {
      const errMsg = String(e?.message || '').split('\n').find(l => l.includes('ERROR')) || ''
      console.log(`❌ SoundCloud falló:`, errMsg.slice(0, 200))
      throw e
    }

    const files = await fs.readdir(dir)
    const audioFile = files.find(f => /\.(mp3|m4a|webm|opus|ogg)$/i.test(f))
    if (!audioFile) throw new Error('NO_AUDIO_FILE')

    const filePath = path.join(dir, audioFile)
    const audio = await fs.readFile(filePath)
    const mimetype = audioFile.endsWith('.mp3') ? 'audio/mpeg' : 'audio/ogg; codecs=opus'

    return { title: `${title} (SoundCloud)`, audio, dir, mimetype }
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw e
  }
}

// Busca en YouTube scrapeando el HTML (workaround para el bug del endpoint
// ytsearch: que da JSONDecodeError). Devuelve TODOS los videoIds encontrados.
async function youtubeWebSearch(query) {
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
    const r = await axios.get(url, {
      timeout: 12000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        'Accept-Language': 'es-CO,es;q=0.9,en;q=0.8',
      },
    })
    // Extraer todos los videoIds y filtrar duplicados manteniendo orden
    const ids = []
    const seen = new Set()
    for (const m of r.data.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)) {
      if (!seen.has(m[1])) { seen.add(m[1]); ids.push(m[1]) }
      if (ids.length >= 3) break  // 3 candidatos suficientes — más es perder tiempo
    }
    return ids
  } catch (e) {
    console.log('youtubeWebSearch error:', e.message?.slice(0, 100))
    return []
  }
}

async function downloadViaYtDlp(query, cookiesFile, format = 'mp3') {
  const isVideo = format === 'mp4'
  const ytDlp = await ensureYtDlp()
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-play-'))
  const output = path.join(dir, '%(title).80s.%(ext)s')

  // Primero buscar por web scraping para obtener URLs directas
  // (evita el bug 'Failed to parse JSON' del endpoint ytsearch:)
  let urls = []
  const isAlreadyUrl = /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(query)
  if (isAlreadyUrl) {
    urls = [query]
  } else {
    const videoIds = await youtubeWebSearch(query)
    if (videoIds.length > 0) {
      urls = videoIds.map(id => `https://www.youtube.com/watch?v=${id}`)
      console.log(`🔍 Web search: "${query}" → ${videoIds.length} candidatos: ${videoIds.join(', ')}`)
    } else {
      urls = [`ytsearch1:${query}`]
      console.log(`⚠️ Web search falló, usando ytsearch1: como fallback`)
    }
  }
  // Variable de uso interno — se va sobreescribiendo en el loop
  let search = urls[0]
  const baseFlags = [
    '--no-check-certificates', '--no-playlist', '--no-warnings', '--socket-timeout', '30',
    // Múltiples player_clients en cascada (yt-dlp prueba el siguiente si uno falla)
    // player_client mediaconnect: el que históricamente más ha funcionado
    // sin requerir PO token. Si falla, yt-dlp default es el fallback automático.
    '--extractor-args', 'youtube:player_client=mediaconnect,default',
    // User-Agent de Chrome real para parecer un navegador
    '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    // Headers extra que un navegador real envía
    '--add-header', 'Accept-Language:es-CO,es;q=0.9,en;q=0.8',
    '--add-header', 'Accept-Encoding:gzip, deflate, br',
    // Reintentos automáticos con backoff
    '--retries', '3', '--fragment-retries', '3',
    // Pausa aleatoria para no parecer bot rápido (0.5-2 segundos)
    '--sleep-requests', '1',
    ...(cookiesFile ? ['--cookies', cookiesFile] : []),
  ]

  try {
    let title = query

    // Loop sobre los candidatos: si el primero falla, prueba el siguiente
    let downloadOk = false
    let lastError = null
    for (let i = 0; i < urls.length; i++) {
      const candidateUrl = urls[i]
      search = candidateUrl
      if (i > 0) console.log(`🔁 Reintentando con candidato ${i + 1}: ${candidateUrl.slice(-15)}`)

      try {
        const raw = await ytDlp.execPromise([
          candidateUrl, '--print', '%(title)s', '--skip-download', ...baseFlags
        ], { windowsHide: true, maxBuffer: 1024 * 512 })
        title = raw.trim().split('\n').filter(Boolean).pop() || title
      } catch {}

      try {
        const formatFlags = isVideo
          ? [
              // Video MP4 priorizando bitrate medio para no pasar 16MB
              '--format', 'bv*[ext=mp4][filesize<15M]+ba[ext=m4a]/b[ext=mp4][filesize<15M]/bv*[height<=480]+ba/b[height<=480]/best',
              '--merge-output-format', 'mp4',
              '--ffmpeg-location', ffmpegPath,
            ]
          : [
              '--format', 'bestaudio/best/worst',
              '--extract-audio', '--audio-format', 'mp3', '--audio-quality', '5',
              '--ffmpeg-location', ffmpegPath,
            ]
        await ytDlp.execPromise([
          candidateUrl,
          ...formatFlags,
          '-o', output,
          ...baseFlags,
        ], { windowsHide: true, maxBuffer: 1024 * 1024 * 64 })
        downloadOk = true
        break
      } catch (e) {
        lastError = e
        const errLines = String(e?.message || '').split('\n')
        const realError = errLines.find(l => l.includes('ERROR')) || errLines.find(l => l.trim()) || ''
        console.log(`❌ Candidato ${i + 1} ${format} falló:`, realError.slice(0, 150))

        // Si es error de auth, NO seguir probando candidatos con esta cookie
        // (todos van a fallar igual). Romper el loop para que se cambie de cookie.
        if (/Sign in to confirm|you'?re not a bot|--cookies for the authentication/i.test(realError)) {
          console.log(`⚠️ Auth error detectado — saltando resto de candidatos con esta cookie`)
          throw lastError
        }
      }
    }

    if (!downloadOk) {
      throw lastError || new Error('Todos los candidatos fallaron')
    }

    const files = await fs.readdir(dir)

    // ── Video MP4 ──
    if (isVideo) {
      const videoFile = files.find(f => /\.(mp4|webm|mkv)$/i.test(f))
      if (!videoFile) throw new Error('NO_VIDEO_FILE')
      const videoPath = path.join(dir, videoFile)
      let video = await fs.readFile(videoPath)
      // Si pasa de 16MB recodear a 480p / 700k
      const VIDEO_LIMIT = 16 * 1024 * 1024
      if (video.length > VIDEO_LIMIT) {
        console.log(`📦 Video ${(video.length/1024/1024).toFixed(1)}MB > 16MB, recomprimiendo...`)
        try {
          const smallerPath = path.join(dir, `compressed_${Date.now()}.mp4`)
          await new Promise((resolve, reject) => {
            const ff = spawn(ffmpegPath, [
              '-y', '-i', videoPath,
              '-vf', 'scale=-2:480',
              '-c:v', 'libx264', '-preset', 'fast', '-crf', '28',
              '-c:a', 'aac', '-b:a', '96k',
              '-movflags', '+faststart',
              smallerPath
            ], { windowsHide: true })
            const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('ffmpeg timeout')) }, 180000)
            ff.on('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error('ffmpeg exit '+code)) })
          })
          video = await fs.readFile(smallerPath)
          console.log(`📦 Video recomprimido: ${(video.length/1024/1024).toFixed(1)}MB`)
        } catch (e) {
          console.log('⚠️ Recompresión video falló:', e.message?.slice(0,100))
        }
      }
      return { title, video, dir, mimetype: 'video/mp4', isVideo: true }
    }

    const audioFile = files.find(f => /\.(mp3|m4a|webm|opus|ogg)$/i.test(f))
    if (!audioFile) throw new Error('NO_AUDIO_FILE')

    let filePath = path.join(dir, audioFile)
    let audio = await fs.readFile(filePath)
    let mimetype = audioFile.endsWith('.mp3') ? 'audio/mpeg' : 'audio/ogg; codecs=opus'

    // Si el audio es más grande de 16MB (límite de WhatsApp), recodear a bitrate más bajo
    const WHATSAPP_AUDIO_LIMIT = 16 * 1024 * 1024
    if (audio.length > WHATSAPP_AUDIO_LIMIT) {
      console.log(`📦 Audio ${(audio.length/1024/1024).toFixed(1)}MB > 16MB, recodeando a 96kbps...`)
      try {
        const smallerPath = path.join(dir, `compressed_${Date.now()}.mp3`)
        await new Promise((resolve, reject) => {
          const ff = spawn(ffmpegPath, [
            '-y', '-i', filePath,
            '-c:a', 'libmp3lame', '-b:a', '96k', '-ar', '44100',
            smallerPath
          ], { windowsHide: true })
          let stderr = ''
          const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('ffmpeg timeout')) }, 60000)
          ff.stderr.on('data', c => { stderr += c.toString() })
          ff.on('close', code => {
            clearTimeout(timer)
            if (code === 0) resolve()
            else reject(new Error(`ffmpeg exit ${code}: ${stderr.slice(-200)}`))
          })
        })
        audio = await fs.readFile(smallerPath)
        mimetype = 'audio/mpeg'
        console.log(`📦 Recomprimido: ${(audio.length/1024/1024).toFixed(1)}MB`)
        if (audio.length > WHATSAPP_AUDIO_LIMIT) {
          // Si AÚN es muy grande, bajar a 64kbps
          const tinyPath = path.join(dir, `tiny_${Date.now()}.mp3`)
          await new Promise((resolve, reject) => {
            const ff = spawn(ffmpegPath, ['-y', '-i', filePath, '-c:a', 'libmp3lame', '-b:a', '64k', '-ar', '44100', tinyPath], { windowsHide: true })
            const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('ffmpeg timeout')) }, 60000)
            ff.on('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error('ffmpeg exit '+code)) })
          })
          audio = await fs.readFile(tinyPath)
        }
      } catch (e) {
        console.log('⚠️ Recompresión falló, mando original:', e.message?.slice(0, 100))
      }
    }

    return { title, audio, dir, mimetype }
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw e
  }
}

// ── STICKER ──────────────────────────────────────────────────
async function imageToSticker(inputBuffer, opts = {}) {
  // 'contain' = imagen ENTERA visible (sin recortes), padding transparente
  // alrededor para llegar a 512×512. La imagen ocupa todo el espacio que pueda
  // sin perder pixeles del original.
  const webpBuf = await sharp(inputBuffer)
    .rotate()
    .resize(512, 512, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .webp({ quality: 90, effort: 5 })
    .toBuffer()
  // Añadir EXIF metadata para que WhatsApp muestre pack name + autor
  // al hacer long-press / "info del sticker"
  return addStickerMetadata(webpBuf, opts)
}

/**
 * Añade los metadatos EXIF al WebP del sticker.
 * WhatsApp muestra: "Pack: <packName> | Autor: <author>"
 * al hacer info del sticker.
 *
 * @param {Buffer} webpBuf  Buffer del WebP ya generado
 * @param {object} opts
 * @param {string} [opts.userDisplay]  Nombre del usuario que lo hizo (aparece en la descripción)
 * @returns {Buffer}        WebP con EXIF embebido
 */
async function addStickerMetadata(webpBuf, opts = {}) {
  try {
    const webpmux = require('node-webpmux')
    const img = new webpmux.Image()
    await img.load(webpBuf)
    const packName = `Botsito V4 — creador: Ache`
    const authorName = opts.userDisplay
      ? `Usuario: ${opts.userDisplay} — Sticker creado con Botsito V4 (creador del bot: Ache)`
      : `Usuario: anónimo — Creado con Botsito V4 (creador del bot: Ache)`
    const meta = {
      'sticker-pack-id': 'botsitov4-' + Math.random().toString(36).slice(2, 10),
      'sticker-pack-name': packName,
      'sticker-pack-publisher': 'Ache',
      'emojis': ['🤖'],
      'is-avatar-sticker': 0,
      'android-app-store-link': '',
      'ios-app-store-link': '',
      'sticker-pack-publisher-email': '',
      'sticker-pack-publisher-website': '',
      'sticker-pack-description': authorName,
    }
    const exifAttr = Buffer.from([0x49,0x49,0x2A,0x00,0x08,0x00,0x00,0x00,0x01,0x00,0x41,0x57,0x07,0x00,0x00,0x00,0x00,0x00,0x16,0x00,0x00,0x00])
    const jsonBuf = Buffer.from(JSON.stringify(meta), 'utf8')
    const exif = Buffer.concat([exifAttr, jsonBuf])
    exif.writeUIntLE(jsonBuf.length, 14, 4)
    img.exif = exif
    return await img.save(null)
  } catch (e) {
    console.log('addStickerMetadata falló (mando sin metadata):', e.message)
    return webpBuf
  }
}

// Sticker de texto personalizado del bot
async function createBotTextSticker(phrase) {
  const lines = phrase.split('\n')
  const linesSvg = lines.map((l, i) =>
    `<text x="256" y="${200 + i * 60}" text-anchor="middle" class="t">${escapeXml(l)}</text>`
  ).join('')
  const svg = `<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#0f766e"/>
        <stop offset="1" stop-color="#f59e0b"/>
      </linearGradient>
    </defs>
    <rect width="512" height="512" rx="80" fill="url(#g)"/>
    <text x="256" y="140" text-anchor="middle" class="h">BOTSITO</text>
    ${linesSvg}
    <style>
      .h { fill:#fff; font-size:52px; font-family:Arial,sans-serif; font-weight:900; }
      .t { fill:#fff; font-size:40px; font-family:Arial,sans-serif; font-weight:700; }
    </style>
  </svg>`
  const png = await sharp(Buffer.from(svg)).png().toBuffer()
  return imageToSticker(png)
}
async function createCustomTextSticker(text) {
  const words = text.slice(0, 120).split(' ')
  const lines = []
  let current = ''

  for (const word of words) {
    const next = current ? `${current} ${word}` : word
    if (next.length > 16) {
      if (current) {
        lines.push(current)
        current = word  // ← bug fix: la palabra larga va a la siguiente línea
      } else {
        lines.push(word) // ← palabra sola que ya es larga, igual se agrega
        current = ''
      }
    } else {
      current = next
    }
  }
  if (current) lines.push(current)

  const totalLines = lines.length || 1
  const fontSize = totalLines <= 2 ? 72 : totalLines <= 4 ? 56 : 42
  const lineHeight = fontSize + 10
  const blockHeight = totalLines * lineHeight
  const startY = (512 - blockHeight) / 2 + fontSize / 2  // ← centrado real en 512px

  const textElements = lines.map((line, i) =>
    `<text x="256" y="${startY + i * lineHeight}" 
      text-anchor="middle" dominant-baseline="middle"
      font-family="Arial,sans-serif" font-weight="bold"
      font-size="${fontSize}" fill="white"
      stroke="black" stroke-width="3" paint-order="stroke">
      ${escapeXml(line)}
    </text>`
  ).join('')

  const svg = `<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#0f766e"/>
        <stop offset="1" stop-color="#f59e0b"/>
      </linearGradient>
    </defs>
    <rect width="512" height="512" rx="80" fill="url(#g)"/>
    ${textElements}
  </svg>`

  const png = await sharp(Buffer.from(svg)).png().toBuffer()
  return imageToSticker(png)
}
// ── SVG FALLBACK ─────────────────────────────────────────────
function escapeXml(v = '') {
  return String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;')
}
function wrapText(text = '', maxChars = 44, maxLines = 12) {
  const lines = []
  for (const rawLine of String(text).split('\n')) {
    const words = rawLine.split(/\s+/).filter(Boolean)
    let line = ''
    if (!words.length) { lines.push(''); continue }
    for (const word of words) {
      const next = line ? `${line} ${word}` : word
      if (next.length > maxChars && line) { lines.push(line); line = word }
      else line = next
      if (lines.length >= maxLines) break
    }
    if (lines.length >= maxLines) break
    if (line) lines.push(line)
  }
  if (lines.length > maxLines) lines.length = maxLines
  if (lines.length === maxLines && String(text).length > lines.join(' ').length)
    lines[maxLines-1] = `${lines[maxLines-1].replace(/\.*$/,'')  }...`
  return lines
}

async function createFallbackFrame(caption = '', category = 'happy', frame = 0) {
  const title = `${CONFIG.botName} — ${category}`
  const lines = wrapText(caption || 'Respuesta del bot')
  const lineHeight = 44, startY = 235
  const pulse = 0.78 + Math.sin(frame/2)*0.12
  const accentX = 785 + Math.sin(frame/3)*34
  const accentY = 128 + Math.cos(frame/4)*24
  const textSvg = lines.map((line, i) =>
    `<text x="72" y="${startY + i*lineHeight}" class="body">${escapeXml(line)}</text>`
  ).join('')
  const svg = `<svg width="960" height="540" viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bg" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#16213e"/>
        <stop offset="0.52" stop-color="#0f766e"/>
        <stop offset="1" stop-color="#f59e0b"/>
      </linearGradient>
    </defs>
    <rect width="960" height="540" fill="url(#bg)"/>
    <circle cx="${accentX}" cy="${accentY}" r="${70+frame}" fill="rgba(255,255,255,${pulse*0.16})"/>
    <circle cx="${190+frame*8}" cy="438" r="42" fill="rgba(255,255,255,0.10)"/>
    <rect x="46" y="46" width="868" height="448" rx="26" fill="rgba(5,12,25,0.42)" stroke="rgba(255,255,255,0.24)"/>
    <text x="72" y="128" class="title">${escapeXml(title)}</text>
    <text x="72" y="176" class="kicker">GIF de respaldo</text>
    ${textSvg}
    <style>
      .title { fill:#fff; font-size:42px; font-family:Arial,sans-serif; font-weight:700; }
      .kicker { fill:rgba(255,255,255,0.82); font-size:24px; font-family:Arial,sans-serif; }
      .body { fill:#fff; font-size:30px; font-family:Arial,sans-serif; font-weight:600; }
    </style>
  </svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}

async function createFallbackGifFile(caption = '', category = 'happy') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-fallback-gif-'))
  const output = path.join(dir, 'fallback.mp4')
  try {
    for (let i = 0; i < 18; i++) {
      const frame = await createFallbackFrame(caption, category, i)
      await fs.writeFile(path.join(dir, `frame-${String(i).padStart(3,'0')}.png`), frame)
    }
    await new Promise((resolve, reject) => {
      const ff = spawn(ffmpegPath, [
        '-y','-framerate','12','-i',path.join(dir,'frame-%03d.png'),
        '-movflags','+faststart','-c:v','libx264','-preset','veryfast',
        '-profile:v','baseline','-level','3.0','-pix_fmt','yuv420p',
        '-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2','-an','-f','mp4',output,
      ], { windowsHide: true })
      let stderr = ''
      const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('ffmpeg fallback timeout')) }, 10000)
      ff.stderr.on('data', c => { stderr += c.toString() })
      ff.on('error', e => { clearTimeout(timer); reject(e) })
      ff.on('close', code => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error(stderr.split('\n').slice(-4).join(' ') || `ffmpeg fallback exit ${code}`))
      })
    })
    return { dir, file: output }
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw e
  }
}

// ── GIF CACHE ────────────────────────────────────────────────
function safeCacheName(category) {
  return String(category || 'happy').replace(/[^a-z0-9_-]/gi,'_').toLowerCase()
}

async function getCachedGifFile(category) {
  const key = safeCacheName(gifFor(category, 'happy'))
  const memory = gifMemoryCache.get(key)
  if (memory && Date.now() - memory.at < CONFIG.gifCacheTtlMs && await pathExists(memory.file))
    return memory.file
  const file = path.join(GIF_CACHE_DIR, `${key}.mp4`)
  try {
    const stat = await fs.stat(file)
    if (Date.now() - stat.mtimeMs < CONFIG.gifCacheTtlMs) {
      gifMemoryCache.set(key, { file, at: stat.mtimeMs })
      return file
    }
  } catch {}
  return null
}

async function prepareCachedGifFile(category) {
  const gifCategory = gifFor(category, 'happy')
  const key = safeCacheName(gifCategory)
  await fs.mkdir(GIF_CACHE_DIR, { recursive: true })

  // Buscar variantes ya cacheadas
  const variants = []
  for (let i = 0; i < 3; i++) {
    const file = path.join(GIF_CACHE_DIR, `${key}_${i}.mp4`)
    try {
      const stat = await fs.stat(file)
      if (Date.now() - stat.mtimeMs < CONFIG.gifCacheTtlMs) {
        variants.push(file)
      }
    } catch {}
  }

  // Si ya hay variantes cacheadas, devolver una fresca
  if (variants.length > 0) {
    return pickFreshFile(variants, key)
  }

  // Si no hay ninguna, descargar hasta 3 URLs
  const urls = await getAnimeUrls(gifCategory)
  if (!urls.length) throw new Error('no gif url')

  let downloaded = 0
  for (const url of urls.slice(0, 3)) {
    const output = path.join(GIF_CACHE_DIR, `${key}_${downloaded}.mp4`)
    let tempDir = null
    try {
      const media = await getBuffer(url)
     if (!media?.buffer?.length || media.buffer.length < 1000) continue
      const isMp4 = media.contentType.includes('mp4') || /\.mp4(\?|$)/i.test(url)
      if (isMp4) {
        await fs.writeFile(output, media.buffer)
      } else {
        const converted = await convertImageToGifMp4File(media.buffer, url, media.contentType)
        tempDir = converted.dir
        await fs.copyFile(converted.file, output)
      }
      downloaded++
    } catch (e) {
      console.log(`Fallo variante ${downloaded} de ${gifCategory}:`, e.message)
    } finally {
      if (tempDir) await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {})
    }
  }

  if (!downloaded) throw new Error('no usable gif url')

  const newVariants = []
  for (let i = 0; i < downloaded; i++) {
    newVariants.push(path.join(GIF_CACHE_DIR, `${key}_${i}.mp4`))
  }
  return pickFreshFile(newVariants, key)
}

function warmGifCache(categories = CONFIG.gifWarmupCategories) {
  if (CONFIG.fastMode) return  // <-- agrega esta línea
  for (const cat of categories) {
    const key = safeCacheName(gifFor(cat, 'happy'))
    if (gifWarmupStarted.has(key)) continue
    gifWarmupStarted.add(key)
    prepareCachedGifFile(cat).catch(e => { gifWarmupStarted.delete(key); console.log(`Warmup GIF ${cat}:`, e.message) })
  }
}

async function sendMessageWithTimeout(sock, from, payload, options, timeoutMs = CONFIG.sendMediaTimeoutMs) {
  let timer = null
  try {
    return await Promise.race([
      sock.sendMessage(from, payload, options),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('send media timeout')), timeoutMs) }),
    ])
  } finally { if (timer) clearTimeout(timer) }
}

// ── ENVÍO DE GIF (anti-repetición mejorado) ──────────────────
async function sendGif(sock, from, category, caption, mentions = []) {
if (!caption || !String(caption).trim()) {
    console.log(`Envio omitido: caption vacio (${category})`)
    return false
  }
// Respeta /gifsoff por grupo: si el grupo tiene gifs desactivados, mandamos solo texto
if (isGroupJid(from) && getGroupSettings(from)?.gifsDisabled) {
  await sock.sendMessage(from, { text: caption, mentions }, sendOptions()).catch(err => console.log('Error text (gifsoff):', err.message))
  return true
}
if (CONFIG.fastMode) {
    console.log('FASTMODE enviando:', caption?.slice(0, 30))
    try {
      await sock.sendMessage(from, { text: caption, mentions }, {})
      console.log('FASTMODE enviado OK')
    } catch(e) {
      console.log('FASTMODE ERROR:', e?.message)
    }
    return true
  }
  // Anti-repetición de texto de caption
  const lastCaption = lastGifUsed.get(`cap:${category}`)
  if (lastCaption === caption && caption) {
    // no bloquea pero lo registra
  }
  lastGifUsed.set(`cap:${category}`, caption)

  try {
    const file = await prepareCachedGifFile(category)
    // Verificar que el archivo realmente existe y tiene contenido
    try {
      const stat = await fs.stat(file)
      if (!stat.size || stat.size < 1000) throw new Error(`gif file vacío o muy pequeño: ${stat.size}b`)
    } catch (fileErr) {
      throw new Error(`gif file inválido (${file}): ${fileErr.message}`)
    }
    await sendMessageWithTimeout(sock, from, {
      video: { url: file }, caption, gifPlayback: true, mimetype: 'video/mp4', mentions,
    }, sendOptions())
    return true
  } catch (e) {
    console.log(`Error sendGif (${category}):`, e?.message)
    // Fallback a texto — sí o sí mandar el caption como mínimo
    if (caption && String(caption).trim()) {
      await sock.sendMessage(from, { text: caption, mentions }, sendOptions()).catch(err => console.log('Error text fallback:', err.message))
    }
    return false
  }
}
const ANIME_IMAGES_DIR = '.cache/images'
const ANIME_IMAGE_URLS = [
  'https://m.media-amazon.com/images/I/61LX2pQX5eL._AC_UF894,1000_QL80_.jpg',
  'https://gamek.mediacdn.vn/133514250583805952/2022/5/27/photo-1-16536461798041881503069.jpg',
  'https://www.shutterstock.com/image-illustration/anime-girl-wallpaper-600nw-1922163350.jpg',
]

async function prepareAnimeImages() {
  await fs.mkdir(ANIME_IMAGES_DIR, { recursive: true })
  for (let i = 0; i < ANIME_IMAGE_URLS.length; i++) {
    const dest = path.join(ANIME_IMAGES_DIR, `anime_${i}.jpg`)
    try {
      await fs.access(dest) // ya existe, skip
    } catch {
      try {
        // timeout de 8s para no colgar el arranque del bot
        const ctrl = new AbortController()
        const tt = setTimeout(() => ctrl.abort(), 8000)
        const res = await fetch(ANIME_IMAGE_URLS[i], { signal: ctrl.signal })
        clearTimeout(tt)
        const buf = Buffer.from(await res.arrayBuffer())
        await fs.writeFile(dest, buf)
        console.log(`Imagen anime descargada: anime_${i}.jpg`)
      } catch (e) {
        console.log(`Error/timeout descargando imagen anime ${i}:`, e.message)
      }
    }
  }
}

async function sendTextOnly(sock, from, text, mentions = []) {
  await sock.sendMessage(from, { text, mentions }).catch(err => console.log('Error text only:', err.message))
}

async function sendCachedGifOnly(sock, from, category, mentions = []) {
  try {
    const file = await prepareCachedGifFile(category).catch(() => null)
    if (!file) return false
    await sendMessageWithTimeout(sock, from, {
      video: { url: file }, gifPlayback: true, mimetype: 'video/mp4', mentions,
    }, {}, 7000)
    return true
  } catch (e) {
    console.log(`GIF opcional omitido (${category}):`, e.message)
    return false
  }
}

async function sendText(sock, from, text, mentions = [], commandKey = 'desconocido') {
  if (!text || !text.trim()) {
    console.log('⚠️ sendText llamado con texto vacío, ignorando')
    return
  }
  await sendGif(sock, from, commandKey, text, mentions)
}

async function getWelcomeImage(sock, jid) {
  const num = dn(jid)
  // 1) Intentar foto de perfil del usuario, redimensionada compacta (300x300)
  let ppUrl = null
  try {
    ppUrl = await sock.profilePictureUrl(jid, 'image')
    console.log(`Welcome: profilePictureUrl ${num} → ${ppUrl ? 'OK' : 'null'}`)
  } catch (e) {
    console.log(`Welcome: profilePictureUrl ${num} → ERROR: ${e.message}`)
  }

  if (ppUrl) {
    try {
      const res = await fetch(ppUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const orig = Buffer.from(await res.arrayBuffer())
      if (orig.length < 1000) throw new Error('imagen muy pequeña')
      // 300x300 — compacto sin perder claridad
      const resized = await sharp(orig)
        .resize(300, 300, { fit: 'cover', position: 'center' })
        .jpeg({ quality: 85 })
        .toBuffer()
      console.log(`Welcome: foto perfil de ${num} procesada OK (${resized.length} bytes)`)
      return { buffer: resized, source: 'profile' }
    } catch (e) {
      console.log(`Welcome: error procesando foto de ${num}: ${e.message}`)
    }
  }

  // 2) Fallback: imágenes anime locales
  try {
    const files = await fs.readdir(ANIME_IMAGES_DIR).catch(() => [])
    const images = files.filter(f => /\.(jpg|jpeg|png|gif)$/i.test(f))
    if (images.length > 0) {
      const chosen = images[Math.floor(Math.random() * images.length)]
      const buffer = await fs.readFile(path.join(ANIME_IMAGES_DIR, chosen))
      console.log(`Welcome: usando anime ${chosen} para ${num}`)
      return { buffer, source: 'anime' }
    }
  } catch (e) {
    console.log(`Welcome: error fallback anime: ${e.message}`)
  }
  console.log(`Welcome: sin imagen disponible para ${num}, solo texto`)
  return null
}

// sendText envía con GIF
// ── HELPERS ADMIN ────────────────────────────────────────────
function warningKey(groupJid, userJid) {
  return `${groupJid}:${safeNormalizeJid(userJid)}`
}
async function requireAdmin(sock, from, sender, isOwner, meta) {
  // Ache siempre tiene permisos. Punto.
  if (isAcheJid(sender)) return true
  if (isOwner) return true
  if (isParticipantAdmin(findParticipant(meta, sender))) return true
  await sendText(sock, from, 'Solo los admins pueden usar ese comando, parce 😏', [], 'permiso')
  return false
}
async function requireBotAdmin(sock, from, isBotAdmin) {
  if (isBotAdmin) return true
  await sendText(sock, from, 'Necesito ser admin del grupo para eso. Si ya lo soy, usa /debugadmin para revisar.', [], 'bot_admin')
  return false
}
async function updateParticipant(sock, from, jid, action) {
  const result = await sock.groupParticipantsUpdate(from, [jid], action)
  const failed = result?.find?.(r => r.status && !['200','207'].includes(String(r.status)))
  if (failed) throw new Error(`WhatsApp rechazó la acción (${failed.status})`)
  return result
}

// ── INICIO DEL BOT ───────────────────────────────────────────
async function startBot() {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }

console.log('[startBot] initStorage...')
try {
  await Promise.race([
    storage.initStorage(),
    new Promise((_, rej) => setTimeout(() => rej(new Error('initStorage timeout 45s')), 45000))
  ])
  console.log('[startBot] initStorage OK')
} catch (e) {
  console.log('[startBot] ⚠️ initStorage falló:', e.message, '— continuamos sin schema PG; el bot intentará usar las tablas existentes')
}
console.log('[startBot] loadKarma...')
await loadKarma()
console.log('[startBot] loadUserMemory...')
await loadUserMemory()
console.log('[startBot] loadMarriages...')
await loadMarriages()
console.log('[startBot] loadChatMemory...')
await loadChatMemory()
console.log('[startBot] loadGroupState...')
await loadGroupState()
console.log('[startBot] loads OK')

// Seed de shit tests (idempotente — solo inserta los que faltan)
console.log('[startBot] seed shit tests...')
try {
  const inserted = await storage.seedShitTests(SHIT_TEST_SCENARIOS)
  console.log(`[startBot] seed shit tests OK (${inserted} nuevos)`)
} catch (e) { console.log('Seed shit tests falló:', e.message) }

// ── PRELOAD LID MAPPINGS de auth_info/ ──
// Baileys guarda lid-mapping-<lid>_reverse.json con el teléfono real.
// Los cargamos al inicio para que el resolver tenga todo lo que ha visto el bot.
try {
  const authDir = path.join(__dirname, 'auth_info')
  const files = await fs.readdir(authDir).catch(() => [])
  let count = 0
  for (const f of files) {
    const m = f.match(/^lid-mapping-(\d+)_reverse\.json$/)
    if (!m) continue
    const lidDigits = m[1]
    try {
      const raw = await fs.readFile(path.join(authDir, f), 'utf8')
      const phone = JSON.parse(raw)
      if (typeof phone === 'string' && /^\d+$/.test(phone)) {
        addLidMapping(`${lidDigits}@lid`, `${phone}@s.whatsapp.net`)
        count++
      }
    } catch {}
  }
  if (count) console.log(`LID resolver: cargados ${count} mappings desde auth_info`)
} catch (e) {
  console.log('No pude precargar mappings LID:', e.message)
}

// ── MIGRACIÓN: Reset weeklyEventsEnabled a false (default cambió de true → false) ──
if (!groupStateData.__meta) groupStateData.__meta = {}
if (!groupStateData.__meta.migration_weeklyEventsToFalse_v1) {
  let changed = 0
  for (const [jid, st] of Object.entries(groupStateData)) {
    if (!String(jid).includes('@g.us')) continue
    if (st?.settings) {
      st.settings.weeklyEventsEnabled = false
      changed++
    }
  }
  groupStateData.__meta.migration_weeklyEventsToFalse_v1 = Date.now()
  await saveGroupState()
  if (changed) console.log(`✅ Migración weeklyEvents → OFF en ${changed} grupos`)
}

// ── MIGRACIÓN: Revocar TODAS las autorizaciones dinámicas ──
// El usuario quiere todos los grupos disabled por default. Empezamos limpios.
// Hay que /autorizargrupo manualmente en cada grupo donde queramos el bot.
if (!groupStateData.__meta.migration_revokeAllAuth_v2) {
  let revoked = 0
  for (const [jid, st] of Object.entries(groupStateData)) {
    if (!String(jid).includes('@g.us')) continue
    if (st?.authorized) {
      st.authorized = false
      revoked++
    }
  }
  groupStateData.__meta.migration_revokeAllAuth_v2 = Date.now()
  await saveGroupState()
  console.log(`🚫 Revoked auth en ${revoked} grupos. Todos disabled por default. Usa /autorizargrupo donde quieras activar.`)
}

console.log('[startBot] prepareAnimeImages...')
await prepareAnimeImages()
console.log('[startBot] prepareAnimeImages OK')

  // ── Restaurar sesión desde variable de entorno (para Railway) ──
  // El volumen montado en /app/auth_info TAPA lo que se sube por git, así que
  // la sesión local se inyecta por env. Solo escribe si el volumen está vacío.
  try {
    const authDir = path.join(process.cwd(), 'auth_info')
    const credsPath = path.join(authDir, 'creds.json')
    if (process.env.WA_CREDS_B64 && !fsSync.existsSync(credsPath)) {
      fsSync.mkdirSync(authDir, { recursive: true })
      const json = Buffer.from(process.env.WA_CREDS_B64, 'base64').toString('utf8')
      JSON.parse(json) // validar que es JSON antes de escribir
      fsSync.writeFileSync(credsPath, json)
      console.log('✅ creds.json restaurado desde WA_CREDS_B64 (sesión inyectada)')
    } else if (process.env.WA_CREDS_B64 && fsSync.existsSync(credsPath)) {
      console.log('ℹ️ Ya existe creds.json en el volumen, no se pisa con WA_CREDS_B64')
    }
  } catch (e) {
    console.log('⚠️ No pude restaurar WA_CREDS_B64:', e.message)
  }

  console.log('[startBot] useMultiFileAuthState...')
  const { state, saveCreds } = await useMultiFileAuthState('auth_info')
  console.log('[startBot] fetchLatestBaileysVersion (timeout 10s)...')
  let version
  try {
    version = (await Promise.race([
      fetchLatestBaileysVersion(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout fetchLatestBaileysVersion')), 10000))
    ])).version
  } catch (e) {
    console.log(`[startBot] ⚠️ fetchLatestBaileysVersion falló (${e.message}). Usando versión hardcoded.`)
    version = [2, 3000, 1015901307] // fallback estable
  }
  console.log(`[startBot] Baileys version: ${JSON.stringify(version)}`)
  if (activeSock?.ws?.close) activeSock.ws.close()

  console.log('[startBot] makeWASocket...')
  const sock = makeWASocket({
    version, auth: state,
    logger: pino({ level: 'silent' }),
    browser: Browsers.macOS('Desktop'),
    cachedGroupMetadata: async jid => groupMetaCache.get(jid)?.meta,
    emitOwnEvents: true,
    fireInitQueries: true,
    markOnlineOnConnect: false, // 🛡️ stealth: no anunciar online al conectar
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    getMessage: async () => ({ conversation: '' }),
  })

  // Stealth + anti-detección (typing, delays, rate-limit, read receipts)
  // Toda la lógica vive en src/stealth — aquí solo la aplicamos al socket.
  applyStealth(sock, {
    isGifDisabled: (jid) => {
      try {
        if (!jid || !isGroupJid(jid)) return false
        return !!getGroupSettings(jid)?.gifsDisabled
      } catch { return false }
    }
  })

  activeSock = sock

  // ── Modo de vinculación: si hay WA_PAIRING_NUMBER → código (8 dígitos), sino QR ──
  const usePairing = !!process.env.WA_PAIRING_NUMBER && !state.creds.registered
  let pairingRequested = false  // pedir el código UNA sola vez (no regenerar)

  // Pedir el código de vinculación una vez (estable). Funciona mejor que QR en Railway.
  if (usePairing) {
    setTimeout(async () => {
      if (pairingRequested || state.creds.registered) return
      pairingRequested = true
      try {
        const num = String(process.env.WA_PAIRING_NUMBER).replace(/\D/g, '')
        const code = await sock.requestPairingCode(num)
        const pretty = code?.match(/.{1,4}/g)?.join('-') || code
        console.log('\n══════════════════════════════════')
        console.log(`🔑 CÓDIGO DE VINCULACIÓN: ${pretty}`)
        console.log('   Tenés ~2 min. En WhatsApp del bot:')
        console.log('   Ajustes → Dispositivos vinculados → Vincular un dispositivo')
        console.log('   → "Vincular con número de teléfono" → escribí el código')
        console.log('══════════════════════════════════\n')
      } catch (e) {
        console.log('No pude pedir código de vinculación:', e.message)
      }
    }, 3500)
  }

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
   if (qr && !usePairing) {
  // Solo mostramos QR si NO estamos en modo código (sino se pelean y el código expira)
  console.log('QR_DATA:' + qr)
  qrcode.generate(qr, { small: true })
}
    if (connection === 'open') {
      console.log('Bot conectado!')
      acceptMessagesAfterMs = Date.now()
      // Registrar el LID del propio bot en el resolver, si tiene phone conocido
      try {
        const me = sock.user || state?.creds?.me || {}
        const phoneJid = me.id?.includes('@s.whatsapp.net') ? me.id
                       : me.phoneNumber?.includes('@s.whatsapp.net') ? me.phoneNumber
                       : me.phoneNumberJid
        const lidJid = me.lid || (me.id?.includes('@lid') ? me.id : null)
        if (phoneJid && lidJid) {
          addLidMapping(lidJid, phoneJid)
          console.log(`LID resolver: bot ${lidJid} → ${phoneJid}`)
        }
      } catch (e) { console.log('No pude registrar LID del bot:', e.message) }

      syncAllGroupMetadata(sock).catch(e => console.log('Sync grupos:', e.message))
      resumeAllTempbans(sock)
      // 🆕 Presence inicial: 'unavailable' al arrancar (parece offline)
      // Solo cuando se manda algo se actualiza a 'composing' brevemente.
      sock.sendPresenceUpdate('unavailable').catch(() => {})
      if (keepAliveTimer) clearInterval(keepAliveTimer)
      // 🆕 KeepAlive con jitter aleatorio 3-12 min (no exactamente cada 55s)
      // y alterna entre 'available' (poco) y 'unavailable' (la mayoría) para parecer real.
      const _scheduleNextKa = () => {
        const nextMs = (3 * 60 * 1000) + Math.floor(Math.random() * 9 * 60 * 1000)
        keepAliveTimer = setTimeout(() => {
          try {
            // 30% de chance de aparecer 'available' brevemente, el resto sigue offline
            const wantAvail = Math.random() < 0.30
            sock.sendPresenceUpdate(wantAvail ? 'available' : 'unavailable').catch(() => {})
            if (wantAvail) {
              // Vuelve a offline en 30-90s (como si abriera y cerrara el chat)
              setTimeout(() => sock.sendPresenceUpdate('unavailable').catch(() => {}), 30_000 + Math.random() * 60_000)
            }
          } catch {}
          _scheduleNextKa()
        }, nextMs)
      }
      _scheduleNextKa()
      // Anti-aburrimiento scanner: cada 5 min revisa grupos
      if (boredomScanTimer) clearInterval(boredomScanTimer)
      boredomScanTimer = setInterval(() => scanBoredGroups(sock).catch(() => {}), 5 * 60 * 1000)
      // Eventos semanales: chequea cada hora (idempotente)
      if (weeklyEventTimer) clearInterval(weeklyEventTimer)
      weeklyEventTimer = setInterval(() => runWeeklyEventTick(sock).catch(() => {}), 60 * 60 * 1000)
      // Una primera pasada al arrancar para abrir evento si toca
      runWeeklyEventTick(sock).catch(() => {})
      // 📊 Resumen diario automático: cada 4 min revisa si toca enviar (idempotente)
      if (dailySummaryTimer) clearInterval(dailySummaryTimer)
      dailySummaryTimer = setInterval(() => dailySummaryTick(sock).catch(() => {}), 4 * 60 * 1000)
      warmGifCache()
    }
    if (connection === 'close') {
      if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null }
      if (boredomScanTimer) { clearInterval(boredomScanTimer); boredomScanTimer = null }
      if (weeklyEventTimer) { clearInterval(weeklyEventTimer); weeklyEventTimer = null }
      if (dailySummaryTimer) { clearInterval(dailySummaryTimer); dailySummaryTimer = null }
      const code = lastDisconnect?.error?.output?.statusCode
      const reasonName = Object.entries(DisconnectReason).find(([,v]) => v === code)?.[0] || 'desconocido'
      const reconnect = ![DisconnectReason.loggedOut, DisconnectReason.connectionReplaced].includes(code)
      console.log(`Desconectado. Código: ${code||'sin código'} (${reasonName}). Reconectar: ${reconnect}`)
      if (reconnect && !reconnectTimer) {
        reconnectTimer = setTimeout(() => { reconnectTimer = null; startBot() }, 5000)
      }
    }
  })

  sock.ev.on('creds.update', saveCreds)
  sock.ev.on('groups.upsert', groups => { for (const g of groups||[]) cacheGroupMeta(g) })
  sock.ev.on('groups.update', updates => {
    for (const u of updates||[]) {
      const cached = groupMetaCache.get(u.id)?.meta || {}
      cacheGroupMeta({ ...cached, ...u })
    }
  })

  // ── EVENTOS DE PARTICIPANTES ─────────────────────────────
  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
  try {
    // Obtener metadata ANTES de borrar cache para poder filtrar
    let metaTemp = groupMetaCache.get(id)?.meta
    if (!metaTemp) {
      try { metaTemp = await sock.groupMetadata(id) } catch {}
    }
    groupMetaCache.delete(id)
    // Re-cachear la metadata fresca
    if (metaTemp) cacheGroupMeta(metaTemp)

    if (CONFIG.onlyPriorityGroups && !isPriorityGroupJid(id)) return

    if (action === 'add') {
      // Permite desactivar bienvenidas con /bienvenidas off
      const groupSettings = getGroupSettings(id)
      if (groupSettings?.welcomeDisabled === true) {
        console.log(`🔇 Bienvenida desactivada en grupo ${id?.slice(-15)}`)
        return
      }
      console.log('🟢 Bienvenida disparada para:', participants, 'en grupo:', id)
      await Promise.allSettled((participants || []).map(async p => {
        // Extraer JID del participante (puede venir como string o como objeto)
        let pid = ''
        if (typeof p === 'string') {
          pid = p
        } else if (p?.phoneNumber) {
          pid = String(p.phoneNumber).includes('@') ? p.phoneNumber : `${p.phoneNumber}@s.whatsapp.net`
        } else {
          pid = p?.id || p?.lid || ''
        }
        if (!pid) {
          console.log('❌ Bienvenida: pid vacío, participante:', JSON.stringify(p))
          return
        }

        const number = dn(pid) // resuelve LID y devuelve nick/número limpio

        let groupName = 'el grupo'
        try {
          groupName = metaTemp?.subject || groupMetaCache.get(id)?.meta?.subject || 'el grupo'
        } catch {}

        // 🧠 BIENVENIDA PERSONALIZADA: revisar si ya conocemos a este usuario
        // de OTROS grupos donde el bot ha estado.
        let personalizedIntro = ''
        try {
          const profile = getUserProfile(pid)
          const knownInteractions = profile.interactions || 0
          const knownMessages = profile.recentMessages || []
          // Filtrar grupos previos donde escribió (excluyendo el actual)
          const otherGroups = (profile.groups || []).filter(g => g !== id)
          const hasHistory = knownInteractions >= 5 || knownMessages.length >= 5

          if (hasHistory) {
            // Construir intro personalizada con AI usando lo que sabemos
            const recentSample = knownMessages.slice(-15).map(m => m.text).filter(Boolean).join('\n').slice(0, 1500)
            const otherGroupNames = []
            for (const gid of otherGroups.slice(0, 3)) {
              const name = groupMetaCache.get(gid)?.meta?.subject || chatMemory[gid]?.name
              if (name) otherGroupNames.push(name)
            }
            try {
              const completion = await groqChatWithFallback({
                model: 'llama-3.3-70b-versatile',
                max_tokens: 200,
                temperature: 0.9,
                messages: [
                  { role: 'system', content: `Eres Botsito, bot de WhatsApp colombiano, sarcástico pero cálido cuando saluda a alguien que ya conoce de OTROS grupos. Genera SOLO el saludo personalizado (sin reglas ni menu — eso va aparte). Menciona que ya se conocían y, si puedes, haz una referencia BREVE a algún tema que el usuario suele mencionar, basándote en sus mensajes. Sin emojis exagerados. Máximo 3 oraciones. No menciones números, JIDs ni IDs técnicos. Usa la mención @${number}.` },
                  { role: 'user', content: `El usuario @${number} acaba de entrar al grupo "${groupName}".\n${otherGroupNames.length ? `Ya lo conocía de los grupos: ${otherGroupNames.join(', ')}.\n` : ''}Ha tenido ${knownInteractions} interacciones conmigo antes.\n\nMensajes recientes suyos (referencia para personalizar):\n${recentSample}\n\nGenera el saludo personalizado breve.` }
                ]
              })
              const aiGreet = sanitizeForAI(completion.choices[0]?.message?.content || '').trim()
              if (aiGreet && aiGreet.length > 20 && aiGreet.includes(`@${number}`)) {
                personalizedIntro = aiGreet + '\n\n'
                console.log(`🧠 Bienvenida personalizada para @${number} (${knownInteractions} interacciones previas)`)
              }
            } catch (e) {
              console.log('AI greet falló, usando bienvenida estándar:', e.message)
            }
          }
        } catch (e) { console.log('Error armando bienvenida personalizada:', e.message) }

        const bienvenidas = [
          (personalizedIntro || `👋 *¡Bienvenido/a al grupo, @${number}!*\n\n`) +
          `${personalizedIntro ? '' : 'Nos alegra tenerte aquí. '}Este es un espacio de *respeto, convivencia y buena vibra* 🙌\n\n` +
          `📌 *REGLAS DEL GRUPO:*\n` +
          `1️⃣ Respeta a todos los miembros sin excepción\n` +
          `2️⃣ No se permiten insultos, discriminación ni acoso\n` +
          `3️⃣ Contenido fuera de lugar será eliminado\n` +
          `4️⃣ Los admins tienen la última palabra\n\n` +
          `🤖 *Comandos del bot:* usa */menu* para ver todo lo que puedo hacer\n\n` +
          `${personalizedIntro ? '' : 'Bienvenido/a a la familia. Preséntate cuando quieras 😊'}`,

          (personalizedIntro || `🎉 *¡Hola @${number}, bienvenido/a!*\n\n`) +
          `${personalizedIntro ? '' : 'Estás entrando a un grupo donde se respeta, se comparte y se la pasa bien 🔥\n\n'}` +
          `📌 *Antes de empezar, lee esto:*\n` +
          `✅ Trata a todos con respeto\n` +
          `✅ No insultos ni peleas innecesarias\n` +
          `✅ El contenido debe ser apropiado para el grupo\n` +
          `✅ Si tienes un problema, habla con un admin\n\n` +
          `📍 Usa */menu* para conocer los comandos disponibles\n\n` +
          `${personalizedIntro ? '' : '¡Esperamos que disfrutes tu estadía! 🙌'}`,

          (personalizedIntro || `💫 *¡Bienvenido/a @${number}!*\n\n`) +
          `${personalizedIntro ? '' : 'Este grupo tiene una comunidad activa y respetuosa. Queremos que te sientas cómodo/a desde el primer momento 😊\n\n'}` +
          `📋 *Reglas básicas:*\n` +
          `🔹 Respeto ante todo\n` +
          `🔹 Sin contenido ofensivo\n` +
          `🔹 Los admins moderan el grupo\n` +
          `🔹 Ante cualquier duda, pregunta\n\n` +
          `🤖 El bot está aquí para ayudar. Escribe */menu* para ver los comandos\n\n` +
          `${personalizedIntro ? '' : '¡Bienvenido/a a bordo! 🚀'}`,
        ]
        const welcomeText = pick(bienvenidas)

        // Intentar foto de bienvenida (perfil o anime)
        let welcomeImg = null
        try { welcomeImg = await getWelcomeImage(sock, pid) } catch (e) { console.log('No pude obtener foto bienvenida:', e.message) }

        try {
          if (welcomeImg?.buffer) {
            await sock.sendMessage(id, {
              image: welcomeImg.buffer,
              caption: welcomeText,
              mentions: [pid],
            }, sendOptions())
            console.log(`✅ Bienvenida con foto (${welcomeImg.source}) para @${number} en ${groupName}`)
          } else {
            await sock.sendMessage(id, {
              text: welcomeText,
              mentions: [pid],
            }, sendOptions())
            console.log(`✅ Bienvenida sin foto para @${number} en ${groupName}`)
          }
        } catch (e) {
          console.log('❌ Error mandando bienvenida:', e.message)
        }

        // Narrador (opcional)
        if (CONFIG.narratorEnabled.get(id)) {
          try {
            const tmpl = pick(NARRATOR_TEMPLATES.join)
            const narration = tmpl?.replace('{sender}', number) || ''
            if (narration && narration.trim()) {
              await delay(1500)
              await sock.sendMessage(id, { text: narration }).catch(() => {})
            }
          } catch (e) { console.log('Error narrador join:', e.message) }
        }
      }))
    }


      if (action === 'remove') {
         // Anti-kick: proteger a Ache
  const ACHE_NUMBER = '573106013616' // pon el número real de Ache sin +
  const kickedAche = (participants || []).some(p => {
    const pid = typeof p === 'string' ? p : p?.id || ''
    return numberFromJid(pid) === ACHE_NUMBER
  })
  
if (kickedAche) {
  const actor = recentKickActors.get(ACHE_NUMBER)
  await sock.groupParticipantsUpdate(id, [`${ACHE_NUMBER}@s.whatsapp.net`], 'add').catch(() => {})
  if (actor) {
    await sock.groupParticipantsUpdate(id, [`${actor}@s.whatsapp.net`], 'remove').catch(() => {})
    await sock.sendMessage(id, {
      text: `⚠️ e. os ⚠️ `
    }).catch(() => {})
    recentKickActors.delete(ACHE_NUMBER)
  }
}
  await Promise.allSettled((participants || []).map(async p => {
    const pid = typeof p === 'string' ? p : p?.id || p?.phoneNumber || p?.lid || ''
    if (!pid) return

    if (recentlyKicked.has(pid)) {
  recentlyKicked.delete(pid)
  return
}

    // Permite desactivar despedidas con /despedidas off
    const _groupSet = getGroupSettings(id)
    if (_groupSet?.farewellDisabled === true) {
      console.log(`🔇 Despedida desactivada en grupo ${id?.slice(-15)}`)
      return
    }

const profile = getUserProfile(pid)
// Resolver LID a teléfono real antes de mostrar @número (evita @+62 ...)
const resolvedPid = resolvePhoneJid(pid) || pid
const number = profile.nickname || profile.name || dn(resolvedPid)

// ── SKIP despedida si NO tenemos info real del usuario ──
// (nunca habló en el grupo, sin nick, sin nombre, y el JID es LID raro)
const hasRealProfile = (profile?.interactions || 0) > 0 || (profile?.recentMessages?.length || 0) > 0 || profile?.nickname || profile?.name
const resolvedIsRealPhone = resolvedPid && resolvedPid.endsWith('@s.whatsapp.net') && /^\d{7,15}$/.test((resolvedPid.split('@')[0] || ''))
if (!hasRealProfile && !resolvedIsRealPhone) {
  console.log(`🤫 Despedida silenciada: usuario sin perfil ni número resuelto (pid=${pid?.slice(0,30)})`)
  return
}

    const salidas = [
      `@${number} se fue. El sistema detectó baja calidad humana y procedió con la purga natural 🔥`,
      `@${number} salió del grupo. Probablemente regresó a su hábitat natural de bajo rendimiento 🫣`,
      `@${number} decidió abandonar el chat. El universo sigue equilibrando sus errores ☠️`,
      `@${number} se retiró en silencio. El grupo pierde un experto en ser irrelevante 😏`,
      `@${number} ha sido desconectado. El nivel de civilización del chat mejora ligeramente 👀`,
      `@${number} dejó el grupo. Menos carga genética cuestionable en la conversación 😭`,
      `@${number} abandonó el barco. Clásico instinto de supervivencia de los débiles 💀`,
      `@${number} se fue sin despedirse. El sistema ya esperaba esta decepción predecible 🖤`,
      `@${number} salió del grupo. El karma cobra otra factura con elegancia oscura 🔥`
    ]
    
 await sock.sendMessage(id, {
  text: pick(salidas),
  mentions: [pid],
}).catch(e => console.log('❌ Error salida:', e.message))

    // Narrador
    if (CONFIG.narratorEnabled.get(id)) {
   const tmpl = pick(NARRATOR_TEMPLATES.leave)
const narrLeave = tmpl.replace('{sender}', number)
if (narrLeave && narrLeave.trim()) {
  await delay(1500)
  await sock.sendMessage(id, { text: narrLeave }).catch(() => {})
}
    }
  }))
}

    // promote/demote se manejan vía STUB 29/30/32 en messages.upsert
    // para tener acceso al actor (quién hizo la acción)
    if (action === 'promote' || action === 'demote') {
      // Solo indexar LIDs de participantes para futuras resoluciones
      for (const p of participants || []) {
        const pid = typeof p === 'string' ? p : p?.id || p?.phoneNumber || p?.lid || ''
        if (pid) indexLidParticipants([{ id: pid }])
      }
      return
    }

    } catch (e) {
      console.log('Error evento participantes:', e.message)
    }
  })

  // ── MENSAJES ─────────────────────────────────────────────
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (CONFIG.debugMessageEvents) {
      upsertDebugCount += 1
      const sample = (messages||[])[0]
      const jid = chatJidFromMessage(sample||{})
      const text = sample?.message ? getText(sample.message) : ''
      const marker = commandParts(text) ? ' comando' : ''
      console.log(`DEBUG upsert #${upsertDebugCount}: tipo=${type||'sin tipo'} mensajes=${messages?.length||0} jid=${jid||'sin-jid'}${marker}`)
    }
    if (type && !['notify','append'].includes(type)) {
      console.log(`messages.upsert tipo ${type}: ignorado`)
      return
    }
    for (const msg of messages||[]) {
      void (async () => {
        try {
     if (!msg?.message && !msg?.messageStubType) return

// 🔍 LOG TEMPRANO de TODOS los mensajes para diagnosticar el bug de "primer comando no llega"
const _earlyText = msg?.message ? (getText(msg.message) || '').slice(0, 50) : ''
const _earlyFrom = chatJidFromMessage(msg)?.slice(0, 20) || '?'
if (_earlyText && (_earlyText.startsWith('/') || _earlyText.startsWith('!'))) {
  console.log(`📥 IN [${type}] from=${_earlyFrom} text="${_earlyText}" id=${msg.key?.id?.slice(-8)}`)
}

if (msg.messageStubType && msg.messageStubType !== 2) {
  console.log('STUB:', msg.messageStubType, JSON.stringify(msg.messageStubParameters))
}

// ── CHECK AUTORIZACIÓN para STUBs (promote/demote) ──
// Sin esto, el bot responde en grupos no autorizados
const _stubFrom = chatJidFromMessage(msg)
const _stubIsGroup = isGroupJid(_stubFrom)
if (msg.messageStubType && _stubIsGroup && CONFIG.onlyPriorityGroups && !isPriorityGroupJid(_stubFrom)) {
  // Grupo no autorizado — ignorar stubs silenciosamente
  if ([28, 29, 30, 32].includes(msg.messageStubType)) return
}

// ── EXPULSADO POR ADMIN (STUB 28) ─────────────────────────
// Distingue expulsión de salida voluntaria. msg.key.participant es el admin.
if (msg.messageStubType === 28) {
  const from = chatJidFromMessage(msg)
  const adminJid = msg.key.participant || ''
  const adminName = dn(adminJid)
  const params = msg.messageStubParameters || []
  for (const paramStr of params) {
    try {
      let kickedJid = ''
      if (typeof paramStr === 'string') {
        if (paramStr.trim().startsWith('{')) {
          const data = JSON.parse(paramStr)
          if (data.id && data.phoneNumber) addLidMapping(data.id, data.phoneNumber)
          kickedJid = data.phoneNumber || data.id || ''
        } else {
          kickedJid = paramStr.includes('@') ? paramStr : `${paramStr}@s.whatsapp.net`
        }
      }
      if (!kickedJid) continue
      const kickedName = dn(kickedJid)
      // Marcar para que el handler de 'remove' del group-participants.update no duplique
      recentlyKicked.add(kickedJid)
      setTimeout(() => recentlyKicked.delete(kickedJid), 10000)

      const lineas = [
        `🥾 *@${adminName}* expulsó a *@${kickedName}*\nLa purga continúa. El grupo selecciona sus miembros con criterio 💀`,
        `⚔️ *@${adminName}* sacó a *@${kickedName}* del grupo\nUn admin con autoridad. El que no aporta se va 🔥`,
        `🚪 *@${adminName}* dijo "fuera" y *@${kickedName}* tuvo que irse\nJusticia administrativa aplicada 😈`,
      ]
      await sock.sendMessage(from, {
        text: pick(lineas),
        mentions: [adminJid, kickedJid].filter(Boolean)
      }, sendOptions()).catch(() => {})
    } catch (e) {
      console.log('Error STUB 28:', e.message)
    }
  }
  return
}

// ── PROMOTE / DEMOTE ──────────────────────────────────────
if (msg.messageStubType === 29 || msg.messageStubType === 30) {
  const from = chatJidFromMessage(msg)
  const esPromote = msg.messageStubType === 29
  const quienJid = msg.key.participant || ''
  const quien = dn(quienJid)
  const params = msg.messageStubParameters || []

  for (const paramStr of params) {
    try {
      // WhatsApp puede enviar el parámetro como JID directo o como JSON.
      // Probar parseo JSON primero, fallback a JID directo.
      let aQuienJid = ''
      if (typeof paramStr === 'string') {
        if (paramStr.trim().startsWith('{')) {
          // Es JSON: extraer phoneNumber/id
          try {
            const data = JSON.parse(paramStr)
            if (data.id && data.phoneNumber) addLidMapping(data.id, data.phoneNumber)
            aQuienJid = data.phoneNumber || data.id || ''
          } catch { aQuienJid = '' }
        } else {
          // JID directo (formato viejo)
          aQuienJid = paramStr.includes('@') ? paramStr : `${paramStr}@s.whatsapp.net`
        }
      }
      if (!aQuienJid) continue
      const aQuien = dn(aQuienJid)

      // Comparar por JID resuelto para detectar mismo usuario (LID vs phone)
      const quienResuelto = resolvePhoneJid(quienJid) || quienJid
      const aQuienResuelto = resolvePhoneJid(aQuienJid) || aQuienJid
      const mismoUsuario = quienResuelto && aQuienResuelto &&
        (quienResuelto === aQuienResuelto || quien === aQuien)

      let texto
      if (mismoUsuario || !quienJid) {
        texto = esPromote
          ? `⭐ *@${aQuien}* ahora es administrador.\nEl poder corrompe... veremos cómo lo usa 😏`
          : `💀 *@${aQuien}* ya no es administrador.\nEl trono fue arrebatado 😈`
      } else {
        texto = esPromote
          ? `⭐ *@${quien}* le dio admin a *@${aQuien}*\nEl poder corrompe... veremos cómo lo usa 😏`
          : `💀 *@${quien}* le quitó el admin a *@${aQuien}*\nEl trono fue arrebatado. La caída siempre duele 😈`
      }

      await sock.sendMessage(from, {
        text: texto,
        mentions: [quienJid, aQuienJid].filter(Boolean)
      }, sendOptions()).catch(() => {})
    } catch (e) {
      console.log('Error parseando stub:', e.message)
    }
  }
  return
}

// ── STUB 32: Formato nuevo de promote/demote (JSON con id, phoneNumber, admin) ──
if (msg.messageStubType === 32) {
  const from = chatJidFromMessage(msg)
  const quienJid = msg.key.participant || ''
  const params = msg.messageStubParameters || []

  // Registrar TODOS los mapeos LID→phone ANTES de resolver nombres
  for (const p of params) {
    try { const d = JSON.parse(p); if (d.id && d.phoneNumber) addLidMapping(d.id, d.phoneNumber) } catch {}
  }
  const quien = dn(quienJid) // ahora sí puede resolver el LID

  // Para distinguir demote real de "salida del grupo", verificar si el target
  // sigue siendo participante del grupo
  let currentMeta = null
  try { currentMeta = await sock.groupMetadata(from) } catch {}
  const participantSet = new Set()
  if (currentMeta?.participants) {
    for (const p of currentMeta.participants) {
      const phone = resolvePhoneJid(p.id || p.lid || '') || p.id || ''
      if (phone) participantSet.add(phone)
      if (p.id) participantSet.add(p.id)
      if (p.phoneNumber) participantSet.add(p.phoneNumber)
    }
  }

  for (const paramStr of params) {
    try {
      const data = JSON.parse(paramStr)
      const targetJid = data.phoneNumber || data.id || ''
      if (!targetJid) continue
      const aQuien = dn(targetJid)
      const esPromote = data.admin === 'admin' || data.admin === 'superadmin'
      const esDemote = data.admin === null || data.admin === undefined

      // Si es "demote" pero la persona YA NO está en el grupo, era una salida — no anunciar
      if (esDemote && participantSet.size > 0) {
        const targetResolvedJid = resolvePhoneJid(targetJid) || targetJid
        const stillInGroup = participantSet.has(targetResolvedJid) ||
                             participantSet.has(targetJid) ||
                             participantSet.has(data.id) ||
                             participantSet.has(data.phoneNumber)
        if (!stillInGroup) {
          console.log(`🚪 STUB 32 demote ignorado: ${aQuien} ya no está en el grupo (fue salida)`)
          continue
        }
      }

      // Comparar por JID resuelto (no por display name que puede diferir)
      const quienResuelto = resolvePhoneJid(quienJid) || quienJid
      const targetResuelto = resolvePhoneJid(targetJid) || targetJid
      const mismoUsuario = quienResuelto && targetResuelto &&
        (quienResuelto === targetResuelto || quien === aQuien)

      let texto
      if (esPromote) {
        texto = (mismoUsuario || !quienJid)
          ? `⭐ *@${aQuien}* ahora es administrador.\nEl poder corrompe... veremos cómo lo usa 😏`
          : `⭐ *@${quien}* le dio admin a *@${aQuien}*\nEl poder corrompe... veremos cómo lo usa 😏`
      } else if (esDemote) {
        texto = (mismoUsuario || !quienJid)
          ? `💀 *@${aQuien}* ya no es administrador.\nEl trono fue arrebatado 😈`
          : `💀 *@${quien}* le quitó el admin a *@${aQuien}*\nEl trono fue arrebatado. La caída siempre duele 😈`
      } else continue

      await sock.sendMessage(from, {
        text: texto,
        mentions: [quienJid, targetJid].filter(Boolean)
      }, sendOptions()).catch(() => {})
    } catch (e) {
      console.log('Error parseando stub 32:', e.message)
    }
  }
  return
}

          // Filtrar tipos de mensaje que no son texto real
if (!msg.message) {
  if (_earlyText) console.log(`🔍 DROP[no-msg.message] text="${_earlyText.slice(0,30)}" id=${msg.key?.id?.slice(-8)}`)
  return
}
// msgType es la PRIMERA key del message — pero WhatsApp a veces envuelve
// el contenido real en senderKeyDistributionMessage / messageContextInfo
// como wrapper de cifrado. En esos casos hay OTRA key con el contenido real.
// Saltamos esos wrappers para encontrar el tipo real.
const WRAPPER_KEYS = ['senderKeyDistributionMessage', 'messageContextInfo']
let msgType = Object.keys(msg.message).find(k => !WRAPPER_KEYS.includes(k)) || Object.keys(msg.message)[0]

// ── ANTI-DELETE: capturar mensajes ANTES de procesarlos ──
// Guardamos TODOS los mensajes (incluso del bot) para poder anunciarlos
// si los borran. Sin esto el bot no puede mostrar el mensaje original
// que un admin acaba de eliminar.
if (msg.key && msg.message && msgType !== 'protocolMessage') {
  rememberMessage(msg)
}

// ── LOG TEMPRANO de protocolMessage SOLO para revoke (type=0) ──
// type=0 → REVOKE (mensaje borrado). Los demás (17=ephemeral, etc) ignorados.
if (msgType === 'protocolMessage') {
  const protoType = msg.message.protocolMessage?.type
  if (protoType === 0) {
    const protoId = msg.message.protocolMessage?.key?.id
    console.log(`🔔 REVOKE recibido: protoId=${protoId?.slice(-8)} from=${chatJidFromMessage(msg)?.slice(-15)} bufSize=${messageBuffer.size}`)
  }
}

// ── DETECTAR BORRADO (protocolMessage type=0 = REVOKE) ──
if (msgType === 'protocolMessage') {
  const proto = msg.message.protocolMessage
  if (proto?.type === 0 && proto?.key?.id) {
    const original = recallMessage(proto.key.id)
    const groupJid = chatJidFromMessage(msg)
    const deleterJid = msg.key.participant || msg.key.remoteJid
    console.log(`🗑️ DELETE detected: protoId=${proto.key.id?.slice(-8)} group=${groupJid?.slice(-10)} deleter=${deleterJid?.slice(0,15)} originalFound=${!!original}`)
    if (!original) {
      console.log(`   ⚠️ no encontré el mensaje original en buffer (probablemente arrancó el bot después de que se envió)`)
    }
    if (original && isGroupJid(groupJid)) {
      // Determinar si el deleter es DISTINTO del autor → admin borrando ajeno
      const authorJid = original.key?.participant || original.key?.remoteJid || ''
      const authorResolved = resolvePhoneJid(authorJid) || authorJid
      const deleterResolved = resolvePhoneJid(deleterJid) || deleterJid
      const authorKey = authorResolved.split('@')[0].split(':')[0]
      const deleterKey = deleterResolved.split('@')[0].split(':')[0]
      // Caso especial: si el autor era el bot (fromMe), siempre cuenta como admin-delete
      const wasBotAuthor = !!original.key?.fromMe
      const isAdminDelete = wasBotAuthor || (authorKey && deleterKey && authorKey !== deleterKey)
      const settings = getGroupSettings(groupJid)

      console.log(`   🔍 authorKey=${authorKey} deleterKey=${deleterKey} wasBotAuthor=${wasBotAuthor} isAdminDelete=${isAdminDelete}`)

      if (isAdminDelete) {
        // ADMIN borró el mensaje de OTRA persona (o del bot)
        // Por defecto ON. Se puede apagar con /admindelete off
        const adminDeleteEnabled = settings.adminDelete !== false
        if (adminDeleteEnabled) {
          console.log(`   ✅ Disparando announceAdminDelete`)
          await announceAdminDelete(sock, groupJid, original, deleterJid).catch(e =>
            console.log('Error announceAdminDelete:', e.message, e.stack?.split('\n').slice(0,3).join(' | ')))
        } else {
          console.log(`   🔇 adminDelete OFF — solo guardo en buffer`)
          bufferDeleted(groupJid, original, deleterJid)
        }
      } else if (settings.antiDelete) {
        // Usuario borrando su propio mensaje + anti-delete ON
        await announceDeletedMessage(sock, groupJid, original, deleterJid).catch(() => {})
      } else {
        // Self-delete sin anti-delete → solo guardar para /borrados
        bufferDeleted(groupJid, original, deleterJid)
      }
    }
    return
  }
  return
}

// Tipos que son SOLO metadata (sin contenido real) — descartar.
// senderKeyDistributionMessage / messageContextInfo ya los saltamos arriba
// cuando son WRAPPERS, así que aquí solo descartamos si NO hay otra key con contenido.
const ignoredTypes = [
  'reactionMessage',
  'pollUpdateMessage',
  'encReactionMessage',
]
if (ignoredTypes.includes(msgType)) {
  if (_earlyText) console.log(`🔍 DROP[ignoredType=${msgType}] text="${_earlyText.slice(0,30)}" id=${msg.key?.id?.slice(-8)}`)
  return
}

// Dedupe MOVIDO más abajo (después de checks de autorización/freshness)
// para que mensajes filtrados no consuman el ID y la siguiente entrega
// (notify→append) pueda procesarse.

// Filtrar mensajes vacíos (sin texto, sin media, sin audio)
const content = unwrapMessage(msg.message)
const hasText = !!(
  content.conversation ||
  content.extendedTextMessage?.text ||
  content.imageMessage?.caption ||
  content.videoMessage?.caption ||
  content.audioMessage ||
  content.pttMessage ||
  content.stickerMessage ||
  content.documentMessage
)
if (!hasText && !content.imageMessage && !content.videoMessage && !content.stickerMessage) {
  if (_earlyText) console.log(`🔍 DROP[no-text-no-media] text="${_earlyText.slice(0,30)}" id=${msg.key?.id?.slice(-8)} type=${msgType}`)
  return
}
          await messageContext.run({ quoted: msg }, async () => {

            const content = unwrapMessage(msg.message)
            const from = chatJidFromMessage(msg)
            const isGroup = isGroupJid(from)


// ── GRUPO META ──────────────────────────────────────────────
let meta = null
let isAdmin = false
let isBotAdmin = false

const ensureGroupMeta = async () => {
  if (!isGroup) return false
  try {
    meta = await sock.groupMetadata(from)
    indexLidParticipants(meta) // Bug 9: actualiza cache LID -> phone
    const botJids = getBotJids(sock, state)
    // Usamos findParticipant + isParticipantAdmin (que ya conocen LIDs)
    // en vez de areJidsSameUser directo que no resuelve LID -> phone.
    isAdmin = isParticipantAdmin(findParticipant(meta, sender))
    isBotAdmin = botJids.some(b => isParticipantAdmin(findParticipant(meta, b)))
    return true
  } catch (e) {
    console.log('Error obteniendo meta:', e.message)
    return false
  }
}

            // Calcular si el grupo está autorizado, considerando TODAS las fuentes
            // (cache de meta, allowed list, priority names, y groupStateData dinámico)
            let isPriorityGroup = isGroup && (
              isPriorityGroupJid(from) ||
              !!groupStateData?.[from]?.authorized
            )

            // Pre-cómputo del sender solo para chequear Ache bypass del filtro de prioridad.
            const _preOwn = isOwnMessage(msg, sock, state)
            const _preSender = _preOwn
              ? (getBotJids(sock, state)[0] || senderFromMessage(msg, isGroup))
              : senderFromMessage(msg, isGroup)
            const _isAcheEarly = isAcheJid(_preSender) || _preOwn

            // Pre-parseo del comando para saber si es comando-bypass de Ache
            const _preText = getText(msg.message)
            const _preParsed = commandParts(_preText)
            // 🆕 Comandos que Ache puede ejecutar en CUALQUIER grupo (incl. no autorizado):
            // - autorizar/desautorizar (para activar el bot)
            // - panic/afk/stealthstatus (emergencias anti-detección)
            // - botoff/boton (apagado global)
            const ACHE_BYPASS_COMMANDS = new Set([
              'autorizargrupo','desautorizargrupo',
              'panic','panico','panicmode',
              'afk','unafk','wakeup','despierta',
              'stealthstatus',
              'botoff','boton','botoffhere','botonhere',
            ])
            const _isAcheBypassCmd = _preParsed && ACHE_BYPASS_COMMANDS.has(_preParsed.command)
            const _isAutorizarCmd = _preParsed?.command === 'autorizargrupo'

            if (CONFIG.onlyPriorityGroups && isGroup && !isPriorityGroup) {
              // Bypass ESTRICTO: solo Ache + comandos de la lista.
              const acheBypass = _isAcheEarly && _isAcheBypassCmd
              // Si Ache mandó un comando NO bypass en grupo no autorizado, recordarle
              if (_isAcheEarly && _preParsed && !_isAcheBypassCmd) {
                try {
                  await sock.sendMessage(from, {
                    text: `🔒 Este grupo no está autorizado. Usa */autorizargrupo* aquí primero, después podrás usar comandos.`
                  }).catch(() => {})
                  console.log(`🔒 Ache mandó /${_preParsed.command} en grupo no autorizado ${from?.slice(-15)} — recordatorio enviado`)
                } catch {}
              }
              if (!acheBypass) {
                const isAuthDynamically = !!groupStateData?.[from]?.authorized
                const isInAllowed = CONFIG.allowedGroupJids.includes(from)
                // Si el cache de meta no tiene este grupo, refrescar AHORA antes
                // de chequear nombres. Sin esto, el PRIMER mensaje después de
                // arrancar se descartaba porque el cache estaba vacío y por ende
                // isInPriorityNames daba false aunque el grupo SÍ esté en
                // priorityGroupNames. Esto causaba "tocó escribir el comando 2 veces".
                let cached = groupMetaCache.get(from)?.meta
                if (!cached) {
                  try {
                    const freshMeta = await sock.groupMetadata(from)
                    if (freshMeta) {
                      cacheGroupMeta(freshMeta)
                      cached = freshMeta
                    }
                  } catch (e) {
                    if (_preParsed) console.log(`⚠️ No pude obtener meta de ${from}: ${e.message?.slice(0,80)}`)
                  }
                }
                const isInPriorityNames = !!cached && CONFIG.priorityGroupNames.some(n =>
                  normalizeGroupName(cached.subject || '') === normalizeGroupName(n)
                )
                if (!isAuthDynamically && !isInAllowed && !isInPriorityNames) {
                  if (_preParsed) console.log(`🚫 Comando descartado (grupo no autorizado): ${_preText.slice(0,40)} | subject="${cached?.subject || 'sin cache'}"`)
                  return
                }
                // Reevaluar isPriorityGroup ahora que ya tenemos el meta cacheado
                isPriorityGroup = isPriorityGroupJid(from) || isAuthDynamically || isInPriorityNames
                if (!isPriorityGroup) {
                  if (_preParsed) console.log(`🚫 Sin prio tras refresh: ${_preText.slice(0,40)}`)
                  return
                }
              }
            }

            const ownMessage = isOwnMessage(msg, sock, state)
            const sender = ownMessage
              ? (getBotJids(sock, state)[0] || senderFromMessage(msg, isGroup))
              : senderFromMessage(msg, isGroup)
            const senderName = msg.pushName || dn(sender)
            const senderNumber = dn(sender)
            const senderRawNumber = displayNumber(sender)
            const text = getText(msg.message)
            const parsedEarly = commandParts(text)
            const chatMsg = chatCommand(text)  // comando de chat con /

            // ── SELF-OPINION PENDING (intercept early, even without ! prefix) ──
            // Si el user respondió a la pregunta "¿en base a mensajes o foto?"
            // sin reply ni ! — lo capturamos aquí antes de cualquier gate.
            if (type === 'notify' && !ownMessage && text && !parsedEarly) {
              try {
                const _spKey = safeNormalizeJid(sender)
                const _spPending = selfOpinionPending.get(_spKey)
                if (_spPending && Date.now() - _spPending.ts < SELF_OPINION_TTL_MS) {
                  const _spTxt = text.trim().toLowerCase()
                  if (_spTxt.length < 60) {
                    if (/^(?:foto|fotito|perfil|imagen|pic|profile|cara|aspecto|f[ií]sico|fachada|apariencia)\b/.test(_spTxt)) {
                      selfOpinionPending.delete(_spKey)
                      const _meta = isGroup ? (groupMetaCache.get(from)?.meta || null) : null
                      await processSelfOpinion(sock, from, sender, _meta, 'foto', senderName)
                      return
                    }
                    if (/^(?:mensajes?|chats?|texto|conversaciones?|charlas?|lo\s+que\s+digo|words?)\b/.test(_spTxt)) {
                      selfOpinionPending.delete(_spKey)
                      const _meta = isGroup ? (groupMetaCache.get(from)?.meta || null) : null
                      await processSelfOpinion(sock, from, sender, _meta, 'mensajes', senderName)
                      return
                    }
                  }
                }
              } catch (e) { console.log('Error early self-opinion check:', e.message) }
            }
          const ownerNums = Array.isArray(CONFIG.ownerNumber) ? CONFIG.ownerNumber : [CONFIG.ownerNumber]
const isOwner = ownMessage || ownerNums.some(n => numberFromJid(sender) === n)
const isImage = !!(unwrapMessage(msg.message).imageMessage)
const isAudio = !!(unwrapMessage(msg.message).audioMessage || unwrapMessage(msg.message).pttMessage)
const isVoiceNote = !!(unwrapMessage(msg.message).audioMessage?.ptt)

            if (parsedEarly) {
              console.log(`Comando: .${parsedEarly.rawCommand} tipo=${type} from=${from} own=${ownMessage} prio=${isPriorityGroup}`)
            }

            // Ache bypass: si el sender es Ache (LID o teléfono) O viene de la cuenta del bot
            // (solo Ache tiene acceso a ella), cualquier comando se procesa.
            const isAcheSender = isAcheJid(sender) || ownMessage

            if (ownMessage && !parsedEarly && !chatMsg) return
            if (botDisabled && !isOwner && !isAcheSender) {
              if (parsedEarly) console.log(`🚫 botDisabled, comando ${parsedEarly.rawCommand} descartado`)
              return
            }

            if (type === 'append') {
              if (!CONFIG.processAppendCommands || (!parsedEarly && !chatMsg)) {
                if (parsedEarly) console.log(`🚫 append sin processAppendCommands, ${parsedEarly.rawCommand} descartado`)
                return
              }
              if (!isFreshMessage(msg)) {
                if (parsedEarly) console.log(`🚫 append viejo, ${parsedEarly.rawCommand} descartado`)
                return
              }
            }

            if (!CONFIG.processOldMessages && !isPriorityGroup && !isNewSinceCurrentRun(msg)) {
              if (parsedEarly) console.log(`🚫 Comando anterior al arranque ignorado: ${text}`)
              return
            }

            if (!CONFIG.processOldMessages && !isPriorityGroup && !isFreshMessage(msg)) {
              if (parsedEarly) console.log(`🚫 Comando viejo ignorado: ${text}`)
              return
            }

            // Dedupe DESPUÉS de pasar todos los filtros — así si notify llega
            // primero pero falla algún check, append puede reintentar.
            if (alreadyProcessed(msg.key?.id)) {
              if (parsedEarly) console.log(`🔁 Dedupe: ${parsedEarly.rawCommand} ya procesado (id=${msg.key?.id?.slice(-8)})`)
              return
            }
            if (parsedEarly) console.log(`▶️ Procesando .${parsedEarly.rawCommand} de @${dn(sender)}`)

        // Actualizar memoria de usuario
if (!ownMessage) touchUser(sender, senderName)
if (!ownMessage && isGroup) {
  const kind = content.audioMessage || content.pttMessage ? 'audio'
    : content.imageMessage ? 'image'
    : content.stickerMessage ? 'sticker'
    : content.documentMessage ? 'document'
    : 'text'
  recordGroupActivity(from, sender, text, kind, !!parsedEarly)
}
if (!ownMessage && text) {
  const groupNameForMemory = meta?.subject || groupMetaCache.get(from)?.meta?.subject || ''
  addToMemory(from, senderRawNumber, text, 'text', groupNameForMemory)
  // También al perfil global del usuario (cross-group memory)
  recordUserMessage(sender, senderName, text, isGroup ? from : '', 'text')

  // ── ¿Está respondiendo a un shit test activo? ──
  if (!parsedEarly && !chatMsg && text.length >= 5 && isGroup) {
    try {
      const ctxInfo = content.extendedTextMessage?.contextInfo
      const handled = await handleShitTestResponse(sock, from, sender, text, meta, ctxInfo)
      if (handled) return
    } catch (e) { console.log('Error shit test interceptor (texto):', e.message) }
  }
  // Si NO es respuesta a su propio shit test, marca como interrupted otras sesiones activas
  if (!ownMessage && isGroup) {
    try { markShitTestInterrupted(from, safeNormalizeJid(sender)) } catch {}
  }
}

// Recolectar samples de voz si el usuario está en modo /clonarvoz iniciar
if (!ownMessage && (content.audioMessage || content.pttMessage)) {
  const p = getUserProfile(sender)
  if (p.voiceCollecting && elevenlabs.isEnabled()) {
    try {
      const audioMsg = content.audioMessage || content.pttMessage
      const stream = await downloadContentFromMessage(audioMsg, 'audio')
      const chunks = []
      for await (const c of stream) chunks.push(c)
      const buf = Buffer.concat(chunks)
      const dir = path.join(__dirname, '.data', 'voice_samples')
      await fs.mkdir(dir, { recursive: true })
      const file = path.join(dir, `${senderRawNumber}_${Date.now()}.ogg`)
      await fs.writeFile(file, buf)
      if (!Array.isArray(p.voiceSamples)) p.voiceSamples = []
      p.voiceSamples.push(file)
      if (p.voiceSamples.length > 5) p.voiceSamples = p.voiceSamples.slice(-5)
      await saveUserMemory()
      await sock.sendMessage(from, { text: `🎙️ Audio ${p.voiceSamples.length}/5 guardado. /clonarvoz crear cuando estés listo.`, mentions: [sender] }, sendOptions()).catch(() => {})
    } catch (e) {
      console.log('Error recolectando voz:', e.message)
    }
  }
}

if (botDisabled && !isAcheSender) {
  const senderNumeroTemp = (isGroup ? msg.key.participant : msg.key.remoteJid)?.split('@')[0]?.split(':')[0]
  const isOwnerTemp = senderNumeroTemp === CONFIG.ownerNumber
  if (!isOwnerTemp) return
}

if (parsedEarly || isPriorityGroup || type === 'notify') {
  // Si el msg no tiene texto pero tiene media (sticker/imagen/audio), mostrar el tipo en lugar de vacío
  let logText = text
  if (!text) {
    if (content.stickerMessage) logText = '<sticker>'
    else if (content.imageMessage) logText = '<imagen>'
    else if (content.videoMessage) logText = '<video>'
    else if (content.audioMessage || content.pttMessage) logText = '<audio>'
    else if (content.documentMessage) logText = '<documento>'
  }
  console.log(`[${isGroup?'GRUPO':'PRIVADO'}${isPriorityGroup?' PRIO':''} ${from}] ${senderName}: ${logText}`)
}

// Bot apagado en este grupo específico (excepto para el owner o Ache)
if (isGroup && getGroupSettings(from).botDisabledHere && !isOwner && !isAcheSender) {
  // Solo permitir el comando para reactivar
  if (!(parsedEarly && parsedEarly.command === 'botonhere')) return
}

 // ── INTENCIÓN PENDIENTE: confirmar/cancelar ──────────────
// Funciona con o sin ! (el usuario puede responder "sí", "!sí", "dale", "!dale", etc.)
{
  const senderKey = safeNormalizeJid(sender)
  const pending = pendingIntents.get(senderKey)
  if (pending && (Date.now() - pending.ts) < 60_000) {
    const respCheck = (chatMsg || text || '').trim().toLowerCase()
    if (/^(s[ií]|dale|hag[aá]le|ok|claro|obvio|listo|porfavor|porfa|confirmar|va|venga|hazlo|ejecuta)\b/.test(respCheck)) {
      pendingIntents.delete(senderKey)
      // Si el pending guardó wantsAudio (del mensaje original), restaurar el flag
      if (pending.wantsAudio) {
        markAudioPending(senderKey)
        console.log(`🎙️ Audio pending restaurado al confirmar /${pending.command}`)
      }
      // Ejecutar directamente sin pedir que copien el comando
      // (los comandos peligrosos verifican permisos de admin internamente)
      const synthArgs = (pending.args && !pending.args.startsWith('[')) ? pending.args : ''
      const synthText = synthArgs ? `/${pending.command} ${synthArgs}` : `/${pending.command}`
      await sendText(sock, from, `✅ Ejecutando *${synthText}*...`, [sender], 'menu')
      // Emitir internamente como un nuevo mensaje de comando, PRESERVANDO el
      // contextInfo original (mentions, quoted, etc.) para que las @ mantengan
      // su JID real (sin esto, "@Montoya" en texto no se resuelve a su número).
      const originalCtx = msg.message?.extendedTextMessage?.contextInfo
                       || pending.originalContextInfo
                       || {}
      sock.ev.emit('messages.upsert', {
        messages: [{
          ...msg,
          key: { ...msg.key, id: `synth_${Date.now()}_${Math.random().toString(36).slice(2,8)}` },
          message: {
            extendedTextMessage: {
              text: synthText,
              contextInfo: originalCtx,
            },
          },
          messageTimestamp: Math.floor(Date.now()/1000),
        }],
        type: 'notify'
      })
      return
    } else if (/^(no|cancela|olvida|nada|nel|nop|dejalo)\b/.test(respCheck)) {
      pendingIntents.delete(senderKey)
      await sendText(sock, from, '👌 Cancelado.', [sender], 'menu')
      return
    }
  }
}

 // ── DETECCIÓN DE INTENCIÓN EN ! ─────────────────
// Si el mensaje con ! suena como un pedido de comando, se ejecuta directamente
// si no es peligroso y tiene args claros. Si es peligroso o sin args, pide confirmación.
if (chatMsg && !ownMessage && chatMsg.length >= 4) {
  // PRIORIDAD: si hay PDF/documento citado, link YT/red social, NO ejecutar intent detector.
  // El flujo del chat ! (más abajo) se encargará según contexto.
  const _quotedDocCheck = content.extendedTextMessage?.contextInfo?.quotedMessage?.documentMessage ||
                          content.extendedTextMessage?.contextInfo?.quotedMessage?.documentWithCaptionMessage?.message?.documentMessage
  const _quotedTextCheck = content.extendedTextMessage?.contextInfo?.quotedMessage?.conversation ||
                           content.extendedTextMessage?.contextInfo?.quotedMessage?.extendedTextMessage?.text ||
                           content.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage?.caption ||
                           content.extendedTextMessage?.contextInfo?.quotedMessage?.videoMessage?.caption || ''
  const _fullText = chatMsg + ' ' + _quotedTextCheck
  const _hasYouTubeUrl = extractYoutubeId(chatMsg) || extractYoutubeId(_quotedTextCheck)
  const _explicitDl = /\b(?:desc[aá]rga(?:me|lo)?|baj[aá]me|baj[aá]r|guard[aá]me|d[oó]wnload)\b/i.test(chatMsg)
  const _hasSocialUrl = extractSocialUrl(_fullText, _explicitDl)
  const _hasWebUrl = extractWebUrl(_fullText)
  if (_quotedDocCheck || _hasYouTubeUrl || _hasSocialUrl || _hasWebUrl) {
    const tag = _quotedDocCheck ? 'doc' : _hasYouTubeUrl ? 'youtube' : _hasSocialUrl ? _hasSocialUrl.platform : 'web'
    console.log(`📎 Contexto detectado (${tag}) — saltando intent detector`)
    // No procesar como /comando — el flujo de chat se encarga
  } else {
  const rawIntent = detectCommandIntent(chatMsg, KNOWN_COMMANDS)
  const intent = validateIntent(rawIntent, KNOWN_COMMANDS)
  if (intent) {
    const dangerCommands = new Set(['kick','banear','tempban','cerrargrupo','promote','demote','eliminargrupo'])
    // Helper para emitir el synth preservando mentions del mensaje original
    const emitSynth = (synthText) => {
      const originalCtx = msg.message?.extendedTextMessage?.contextInfo || {}
      sock.ev.emit('messages.upsert', {
        messages: [{
          ...msg,
          key: { ...msg.key, id: `synth_${Date.now()}_${Math.random().toString(36).slice(2,8)}` },
          message: {
            extendedTextMessage: {
              text: synthText,
              contextInfo: originalCtx,
            },
          },
          messageTimestamp: Math.floor(Date.now()/1000),
        }],
        type: 'notify'
      })
    }

    if (!dangerCommands.has(intent.command) && intent.args && intent.args.length > 0 && !intent.args.startsWith('[')) {
      // Si el usuario pidió audio (en cualquier forma), marcar al sender
      if (wantsAudioReply(chatMsg)) {
        markAudioPending(safeNormalizeJid(sender))
        console.log(`🎙️ Audio pending marcado para ${dn(sender)} (comando ${intent.command})`)
      }
      // Comando seguro con args claros — ejecutar directamente sin pedir confirmación
      const synthText = `/${intent.command} ${intent.args}`
      await sendText(sock, from, `🎯 Entendido, ejecutando *${synthText}*...`, [sender], 'menu')
      emitSynth(synthText)
      return
    } else if (dangerCommands.has(intent.command) && intent.args && intent.args.length > 0 && !intent.args.startsWith('[')) {
      // Comando peligroso CON args (ej: tempban @user 10m) — pedir confirmación
      // (el comando verifica admin internamente, así que es seguro)
      const wantsAudio = wantsAudioReply(chatMsg)
      pendingIntents.set(safeNormalizeJid(sender), {
        ...intent,
        wantsAudio,
        ts: Date.now(),
        originalContextInfo: msg.message?.extendedTextMessage?.contextInfo || {},
      })
      await sock.sendMessage(from, {
        text: `🤔 Entendido — quieres ejecutar:\n*/${intent.command} ${intent.args}*\n\n⚠️ Comando peligroso. Responde *sí* para confirmar o *no* para cancelar.`,
        mentions: [sender]
      }, sendOptions())
      return
    } else if (dangerCommands.has(intent.command)) {
      // Comando peligroso pero sin args claros
      await sock.sendMessage(from, {
        text: `⚠️ Eso suena a */${intent.command}* pero no pude identificar quién es el target. Escríbelo tú directamente.`,
        mentions: [sender]
      }, sendOptions())
      return
    } else {
      // Guardar si el usuario pidió audio para que al confirmar se respete
      const wantsAudio = wantsAudioReply(chatMsg)
      pendingIntents.set(safeNormalizeJid(sender), {
        ...intent,
        wantsAudio,
        ts: Date.now(),
        originalContextInfo: msg.message?.extendedTextMessage?.contextInfo || {},
      })
      await sock.sendMessage(from, {
        text: `🤔 Suena a que quieres */${intent.command}*${wantsAudio ? ' (en audio)' : ''}\nResponde *sí* para ejecutarlo o *no* para ignorar.`,
        mentions: [sender]
      }, sendOptions())
      return
    }
  }
  }  // cierre del else (no había quoted document/youtube)
}

 // ── CHAT CON EL BOT via / ──────────────────────
if (chatMsg && !ownMessage) {
  console.log(`💬 Chat !: tipo=${type} from=${from.slice(0,20)} prio=${isPriorityGroup} msg="${chatMsg.slice(0,40)}"`)
  // ── ¿Está respondiendo a un shit test activo? ──
  try {
    const ctxInfo = content.extendedTextMessage?.contextInfo
    const handled = await handleShitTestResponse(sock, from, sender, chatMsg, meta, ctxInfo)
    if (handled) return
  } catch (e) { console.log('Error shit test interceptor:', e.message) }
  try {
    // Si respondió un audio con !, primero verificar si fue una canción que el bot envió
    const quotedStanzaId = content.extendedTextMessage?.contextInfo?.stanzaId
    const quotedAudioMsg = content.extendedTextMessage?.contextInfo?.quotedMessage?.audioMessage ||
                           content.extendedTextMessage?.contextInfo?.quotedMessage?.pttMessage
    // PDF / documento citado
    const quotedDocument = content.extendedTextMessage?.contextInfo?.quotedMessage?.documentMessage ||
                           content.extendedTextMessage?.contextInfo?.quotedMessage?.documentWithCaptionMessage?.message?.documentMessage

    let playedSong = null
    if (quotedStanzaId && sentPlaySongs.has(quotedStanzaId)) {
      playedSong = sentPlaySongs.get(quotedStanzaId)
      console.log(`🎵 Reply a canción del bot: "${playedSong.title}"`)
    }

    // Buscar link en: el chatMsg propio, el quoted text, el quoted caption
    const quotedTextForYT = content.extendedTextMessage?.contextInfo?.quotedMessage?.conversation ||
                            content.extendedTextMessage?.contextInfo?.quotedMessage?.extendedTextMessage?.text ||
                            content.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage?.caption ||
                            content.extendedTextMessage?.contextInfo?.quotedMessage?.videoMessage?.caption || ''

    // 🆕 Si NO hay link en chatMsg ni quoted, buscar en los últimos mensajes del MISMO usuario
    // (ej: usuario manda link en un mensaje, luego en otro dice "descárgame eso")
    //
    // ⚠️ MUY ESTRICTO: solo activar si:
    //  1) NO hay quoted message de ningún tipo (texto, media, documento)
    //  2) El chatMsg tiene referencia explícita ("eso/este/ese link/esa página/el video/etc")
    //  3) El chatMsg tiene un verbo claro (descargame/resume/que dice)
    let recentUserLink = ''
    const _hasAnyQuoted = !!content.extendedTextMessage?.contextInfo?.quotedMessage
    const _hasReferenceWord = /\b(?:eso|esto|ese|este|esa|esta|aquel|aquella|ese\s+link|esa\s+pagina|esa\s+p[aá]gina|el\s+video|el\s+v[ií]deo|el\s+link|la\s+url|el\s+enlace)\b/i.test(chatMsg)
    const _hasActionVerb = /\b(?:desc[aá]rg|baj[aá]me|res[uú]me|qu[eé]\s+dice|qu[eé]\s+hay|de\s+qu[eé]\s+(?:trata|va|habla)|expl[ií]ca|opina|mira|guarda)\b/i.test(chatMsg)
    if (!_hasAnyQuoted
        && _hasReferenceWord
        && _hasActionVerb
        && !extractYoutubeId(chatMsg) && !extractSocialUrl(chatMsg)) {
      try {
        const myMsgs = (chatMemory[from]?.messages || [])
          .slice(-10)
          .filter(m => {
            const sameSender = m.sender && (
              m.sender === senderRawNumber ||
              m.sender === sender ||
              displayNumber(m.sender) === senderRawNumber
            )
            return sameSender && m.text && /https?:\/\//i.test(m.text)
          })
          .reverse()
        for (const m of myMsgs) {
          if (extractYoutubeId(m.text) || extractSocialUrl(m.text)) {
            recentUserLink = m.text
            console.log(`🔗 Link reciente del usuario detectado (con referencia explícita): ${m.text.slice(0, 80)}`)
            break
          }
        }
      } catch {}
    }

    const fullSearchText = `${chatMsg} ${quotedTextForYT} ${recentUserLink}`.trim()

    // 🆕 NOVEDADES — "qué hay de nuevo" / "qué te agregaron"
    if (detectarPreguntaNovedades(chatMsg)) {
      await sock.sendMessage(from, { text: formatRecentFeatures(10), mentions: [sender] }, sendOptions())
      console.log('🎉 Mostrando novedades')
      return
    }

    // 🆕 DESCARGADOR UNIVERSAL: TikTok, Instagram, Twitter, Facebook, Reddit, Twitch, YouTube
    // Verbos claros de descarga (para incluir YouTube en este flujo)
    const explicitDownload = /\b(?:desc[aá]rg(?:a|ame|alo|ueme|uelo|ar|uele|arme)?|baj(?:a|ame|alo|ar|ame\s+esto)?|guard(?:a|ame|alo|ar)?|sav[ae]?(?:me)?|d[oó]wnload)\b/i.test(chatMsg)
    // Si dice claramente "descarga", incluir YouTube en la búsqueda de URL social
    const socialUrl = extractSocialUrl(fullSearchText, explicitDownload)

    // ── ANÁLISIS DE COMPARTIDOS — múltiples URLs en el mismo mensaje/reply ──
    const allSocialLinks = (fullSearchText.match(/https?:\/\/[^\s]+/g) || []).filter(u =>
      /tiktok\.com|instagram\.com|twitter\.com|x\.com|youtu\.be|youtube\.com|reddit\.com|fb\.watch|facebook\.com/i.test(u)
    )
    // "compartidos" explícito en el msg → cuenta como análisis de compartidos
    const _saysCompartidos = /\b(?:compartid[ao]s|shared|reposts?|reposteos?|lo\s+que\s+comparto)\b/i.test(chatMsg)
    const wantsCompartidosAnalysis = (
      (allSocialLinks.length >= 2 &&
        /\b(?:analiz[ao]|opin[ae]s?|qu[eé]\s+(?:te\s+)?parece|c[oó]mo\s+(?:se\s+)?ven|val[óo]ra|examina|compartid[ao]s|mi\s+gusto|qu[eé]\s+dice\s+de\s+m[ií])\b/i.test(chatMsg))
      || _saysCompartidos
    ) && allSocialLinks.length >= 1
    if (wantsCompartidosAnalysis) {
      console.log(`🔍 Detectados ${allSocialLinks.length} links — análisis de compartidos`)
      // Emitir sintético /analizarcompartidos con los links
      const synthText = `/analizarcompartidos ${detectAnalysisMode(chatMsg)}\n${allSocialLinks.join('\n')}`
      await sendText(sock, from, `🔍 Detecté ${allSocialLinks.length} links — analizando como tus compartidos...`, [sender], 'menu')
      sock.ev.emit('messages.upsert', {
        messages: [{
          ...msg,
          key: { ...msg.key, id: `synth_${Date.now()}_${Math.random().toString(36).slice(2,8)}` },
          message: {
            extendedTextMessage: {
              text: synthText,
              contextInfo: content.extendedTextMessage?.contextInfo || {},
            },
          },
          messageTimestamp: Math.floor(Date.now()/1000),
        }],
        type: 'notify'
      })
      return
    }

    // ── ANÁLISIS DE PERFIL TikTok/IG ──
    // GUARD: si el user dijo "compartidos" explícito, NO disparar perfil aunque haya URL
    const profileInfo = detectProfileUrl(fullSearchText)
    const wantsProfileAnalysis = profileInfo && !_saysCompartidos &&
      /\b(?:analiza|analyze|opin[ae]s?|rate|rev[ií]sa(?:me)?|qu[eé]\s+tal|qu[eé]\s+(?:te\s+)?parece|c[oó]mo\s+(?:se\s+)?ve|val[óo]ra(?:me)?|examina)\b/i.test(chatMsg)
    if (wantsProfileAnalysis) {
      const mode = detectAnalysisMode(chatMsg)
      await sock.sendMessage(from, { text: `🔍 *Analizando perfil de @${profileInfo.username} (${profileInfo.platform})...*\nModo: ${mode}\n_20-40 segundos._` }, sendOptions())
      try {
        const result = await analyzeProfile(profileInfo, mode)
        const header = `🔍 *ANÁLISIS DE @${profileInfo.username}* — ${profileInfo.platform} (${mode})\n_${result.count} posts analizados_\n\n`
        await sock.sendMessage(from, {
          image: result.gridBuf,
          caption: header + result.reply,
          mentions: [sender],
        }, sendOptions())
        return
      } catch (e) {
        console.log('Error análisis perfil (chat !):', e.message)
        await sock.sendMessage(from, { text: `❌ No pude analizar el perfil: ${e.message.slice(0,120)}` }, sendOptions())
        return
      }
    }

    // ── OPINIÓN SOBRE VIDEO de social URL ──
    const wantsVideoOpinion = socialUrl && /\b(?:opin[ae]s?|qu[eé]\s+(?:te\s+)?parece|c[oó]mo\s+(?:te\s+)?parece|analiz[ao]|reseña|review|examina|qu[eé]\s+ves?|qu[eé]\s+dice|val[óo]ra(?:lo)?|j[uú]zga(?:lo)?)\b/i.test(chatMsg) && !wantsDownload(chatMsg, socialUrl.url)
    if (wantsVideoOpinion) {
      await sock.sendMessage(from, { text: `🎬 *Descargando y analizando el video de ${socialUrl.platform}...*\n_30-60 segundos._` }, sendOptions())
      try {
        const dlResult = await downloadSocialMedia(socialUrl.url, socialUrl.platform)
        if (dlResult?.isVideo && dlResult?.buffer) {
          const opinion = await analyzeVideo(dlResult.buffer, chatMsg)
          await sock.sendMessage(from, {
            text: `🎬 *Mi opinión del video* (${socialUrl.platform}):\n\n${opinion}`,
            mentions: [sender],
          }, sendOptions())
          if (dlResult.dir) await fs.rm(dlResult.dir, { recursive: true, force: true }).catch(() => {})
          return
        }
        await sock.sendMessage(from, { text: '😔 No pude descargar el video para analizarlo.' }, sendOptions())
        return
      } catch (e) {
        console.log('Error opinión video:', e.message)
        await sock.sendMessage(from, { text: `❌ No pude analizar el video: ${e.message.slice(0,120)}` }, sendOptions())
        return
      }
    }

    if (socialUrl && wantsDownload(chatMsg, socialUrl.url)) {
      try {
        const isYT = /YouTube/i.test(socialUrl.platform)
        const requestedFormat = detectDownloadFormat(chatMsg) || detectDownloadFormat(quotedTextForYT)
        const formatLabel = requestedFormat ? ` (${requestedFormat.toUpperCase()})` : ''
        await sock.sendMessage(from, { text: `📥 *Descargando de ${socialUrl.platform}${formatLabel}...*` }, sendOptions())

        // Si es YouTube y piden "descarga", usar el pipeline normal de YouTube con cookies
        if (isYT) {
          const ytFormat = requestedFormat || 'mp3'
          const ytResult = await downloadYoutubeAudio(socialUrl.url, ytFormat)
          if (ytResult?.video) {
            await sock.sendMessage(from, {
              video: ytResult.video,
              mimetype: 'video/mp4',
              caption: ytResult.title ? `🎬 ${ytResult.title.slice(0, 200)}` : undefined,
            }, sendOptions())
            if (ytResult.dir) await fs.rm(ytResult.dir, { recursive: true, force: true }).catch(() => {})
            console.log(`📥 YouTube MP4 descargado: ${ytResult.title?.slice(0, 60)}`)
            return
          }
          if (ytResult?.audio) {
            await sock.sendMessage(from, {
              audio: ytResult.audio,
              mimetype: ytResult.mimetype || 'audio/mpeg',
            }, sendOptions())
            if (ytResult.dir) await fs.rm(ytResult.dir, { recursive: true, force: true }).catch(() => {})
            console.log(`📥 YouTube MP3 descargado: ${ytResult.title?.slice(0, 60)}`)
            return
          }
        }

        // Otras plataformas (TikTok, IG, etc) — usar pipeline social
        const result = await downloadSocialMedia(socialUrl.url, socialUrl.platform)

        // 🆕 Carrusel de fotos (TikTok slideshow, IG carousel)
        if (result.isCarousel && result.media?.length > 0) {
          const musicNote = result.hasMusic ? ` 🎵 + música al final` : ''
          await sock.sendMessage(from, { text: `📸 *${result.platform}* — ${result.count} foto${result.count > 1 ? 's' : ''}${musicNote}\n${result.title.slice(0, 200)}`, mentions: [sender] }, sendOptions())
          for (let i = 0; i < result.media.length; i++) {
            const m = result.media[i]
            await sock.sendMessage(from, {
              image: m.buffer,
              caption: result.media.length > 1 ? `_${i + 1}/${result.media.length}_` : undefined,
            }, sendOptions())
          }
          // Enviar también el audio si lo hay (TikTok slideshow con música de fondo)
          if (result.audioBuf) {
            try {
              await sock.sendMessage(from, {
                audio: result.audioBuf,
                mimetype: 'audio/mpeg',
                caption: '🎵 Música del slideshow',
              }, sendOptions())
            } catch (e) { console.log('Error mandando audio del slideshow:', e.message) }
          }
          await fs.rm(result.dir, { recursive: true, force: true }).catch(() => {})
          console.log(`📥 Carrusel ${result.platform}: ${result.media.length} fotos${result.hasMusic ? ' + música' : ''}`)
          return
        }

        // Si pidió MP3 y la plataforma devolvió video, extraer audio
        if (requestedFormat === 'mp3' && result.isVideo && result.buffer) {
          try {
            const audioBuf = await extractAudioFromVideo(result.buffer)
            if (audioBuf && audioBuf.length > 1000) {
              await sock.sendMessage(from, { audio: audioBuf, mimetype: 'audio/mpeg', mentions: [sender] }, sendOptions())
              await fs.rm(result.dir, { recursive: true, force: true }).catch(() => {})
              console.log(`📥 Descargado de ${socialUrl.platform} y convertido a MP3`)
              return
            }
          } catch (e) { console.log('extractAudioFromVideo falló:', e.message) }
        }

        const sendMessage = result.isVideo
          ? { video: result.buffer, caption: `📥 *${result.platform}*\n${result.title.slice(0, 200)}`, mentions: [sender] }
          : result.isImage
          ? { image: result.buffer, caption: `📥 *${result.platform}*\n${result.title.slice(0, 200)}`, mentions: [sender] }
          : { audio: result.buffer, mimetype: 'audio/mpeg', mentions: [sender] }
        await sock.sendMessage(from, sendMessage, sendOptions())
        await fs.rm(result.dir, { recursive: true, force: true }).catch(() => {})
        console.log(`📥 Descargado de ${socialUrl.platform}`)
        return
      } catch (e) {
        console.log('Error descarga:', e.message?.slice(0, 200))
        const errMsg = String(e?.message || '')
        if (errMsg.includes('NEEDS_COOKIES') || errMsg.includes('Sign in')) {
          await sock.sendMessage(from, { text: `🔒 YouTube requiere autenticación.\n\n_Las cookies del bot necesitan renovación. Avísale a Ache._` }, sendOptions())
        } else {
          await sock.sendMessage(from, { text: `❌ No pude descargar de ${socialUrl.platform}.\n\nPuede que el contenido sea privado o esté restringido.` }, sendOptions())
        }
        return
      }
    }

    // 🆕 DETECTOR DE LINKS SOSPECHOSOS — automático si parece risk alto
    // (se evalúa pero solo se avisa si pidió o si el riesgo es alto)
    const urlInMsg = chatMsg.match(/https?:\/\/[^\s]+/)?.[0]
    const askingLinkSafety = /\b(?:es\s+seguro|es\s+confiable|spam|estafa|scam|phishing|peligroso|peligro|verifica\s+(?:este\s+)?(?:link|url))\b/i.test(chatMsg)
    if (urlInMsg && askingLinkSafety) {
      const safety = analyzeLinkSafety(urlInMsg)
      if (safety) {
        const emoji = { 'SEGURO': '✅', 'PRECAUCIÓN': '⚠️', 'SOSPECHOSO': '🚨', 'PELIGROSO': '💀' }[safety.level] || '❓'
        const text = `${emoji} *Análisis del link*\n\n🔗 Dominio: \`${safety.host}\`\n📊 Riesgo: *${safety.level}* (puntaje ${safety.risk})\n\n${safety.reasons.length ? '*Banderas detectadas:*\n' + safety.reasons.map(r => `• ${r}`).join('\n') : '_No se detectaron banderas. Aun así, ten precaución._'}`
        await sock.sendMessage(from, { text, mentions: [sender] }, sendOptions())
        return
      }
    }

    // 🆕 RESUMEN / RECOMENDACIONES DE PÁGINA WEB
    const webUrl = extractWebUrl(fullSearchText)
    const askingWebSummary = webUrl && /\b(?:resume|res[uú]me|qu[eé]\s+dice|qu[eé]\s+hay|de\s+qu[eé]\s+(?:trata|va|habla)|opina|mira|info|sint[eé]tiza|expl[ií]came|analiza|lee|l[eé]elo|revisa|chequea|checa|m[ií]rala|m[ií]ralo)\b/i.test(chatMsg)
    // Detectar si en realidad pide recomendaciones / críticas / mejoras
    const askingFeedback = webUrl && /\b(?:correcc?iones?|mejoras?|mejorar|recomendaci(?:on|ón)es?|sugerencias?|qu[eé]\s+(?:cambiar|arreglar|corregir|mejorar)|qu[eé]\s+est[aá]\s+mal|fallos?|errores?|cr[ií]ti(?:ca|cas?)|feedback|opini(?:on|ón)\s+(?:t[eé]cnica|de\s+ux|de\s+dise[ñn]o)|c[oó]mo\s+mejorar(?:la|lo)?|qu[eé]\s+(?:le\s+)?falta(?:ria|ría)?)\b/i.test(chatMsg)
    if ((askingWebSummary || askingFeedback) && webUrl) {
      try {
        await sock.sendMessage(from, { text: askingFeedback ? '🔎 *Analizando tu página para darte recomendaciones...*' : '🌐 *Leyendo la página web...*' }, sendOptions())
        const scraped = await scrapeWebPage(webUrl)
        if (!scraped?.text || scraped.text.length < 100) {
          await sock.sendMessage(from, { text: '😔 No pude leer esa página.\n\nPuede que necesite JavaScript, requiera login o esté protegida.' }, sendOptions())
          return
        }
        // Prompt distinto según lo que pidió
        const sysPrompt = askingFeedback
          ? `Eres Botsito, bot sarcástico colombiano pero también experto en UX, copy y diseño web. Analizaste una página titulada "${scraped.title || 'sin título'}" en la URL ${webUrl}. El usuario pidió RECOMENDACIONES Y MEJORAS, no un resumen. Estructura:

🔎 *Qué identifiqué:*
[2-3 puntos sobre el contenido y el propósito]

⚠️ *Problemas / cosas a corregir:*
[3-6 puntos concretos: copy confuso, falta CTA, jerarquía, accesibilidad, tono, faltantes, errores de redacción, etc.]

💡 *Recomendaciones concretas:*
[3-6 acciones específicas y aplicables YA. No genericidades.]

💬 *Mi opinión:*
[Comentario directo con tu personalidad]

Sé crítico pero útil. Da consejos accionables. Máximo 600 palabras.`
          : `Eres Botsito, bot sarcástico colombiano. Resumiste una página web titulada "${scraped.title || 'sin título'}". Estructura:

📌 *Resumen:*
[3-5 puntos clave]

🎯 *Lo más importante:*
[1-2 oraciones]

💬 *Mi opinión:*
[Comentario con tu personalidad]

Sé fiel al contenido. No inventes. Máximo 500 palabras.`
        const completion = await groqChatWithFallback({
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: `Contenido de la página:\n\n${scraped.text}\n\nEl usuario dijo: "${chatMsg}"\n\n${askingFeedback ? 'Dame recomendaciones y mejoras concretas.' : 'Dame el resumen.'}` }
          ],
          max_tokens: 1200,
          temperature: 0.75,
        })
        const summary = sanitizeForAI(completion.choices[0]?.message?.content) || 'No pude analizar 😭'
        const header = askingFeedback ? `🔎 *ANÁLISIS Y RECOMENDACIONES*` : `🌐 *RESUMEN WEB*`
        await sock.sendMessage(from, { text: `${header}\n${summary}`, mentions: [sender] }, sendOptions())
        return
      } catch (e) {
        console.log('Error resumen web:', e.message?.slice(0, 100))
      }
    }

    // 🆕 CODE REVIEW (si el quoted text parece código)
    const quotedTextForCode = content.extendedTextMessage?.contextInfo?.quotedMessage?.conversation ||
                              content.extendedTextMessage?.contextInfo?.quotedMessage?.extendedTextMessage?.text || ''
    const codeInChatMsg = chatMsg.length > 200 && looksLikeCode(chatMsg)
    const codeInQuoted = quotedTextForCode.length > 20 && looksLikeCode(quotedTextForCode)
    const askingCodeReview = /\b(?:qu[eé]\s+hace|expl[ií]came|explica|debuguea?|debugea?|revisa|analiza|c[oó]digo|code|bug|error|funciona|cu[aá]l\s+(?:es\s+)?el\s+error|qu[eé]\s+est[aá]\s+mal|review|c[oó]mo\s+funciona)\b/i.test(chatMsg)
    if (askingCodeReview && (codeInQuoted || codeInChatMsg)) {
      try {
        const codeToReview = codeInQuoted ? quotedTextForCode : chatMsg
        const sysPrompt = `Eres Botsito, bot sarcástico colombiano pero también experto programador. Analiza el código que te dieron. Estructura:

📋 *Qué hace:*
[Explicación en español simple, 2-3 oraciones]

🐛 *Posibles bugs/problemas:*
[Si hay errores, listarlos. Si no, decir "Se ve limpio"]

💡 *Mejoras sugeridas:*
[1-3 ideas concretas]

💬 *Mi opinión:*
[Comentario con tu personalidad sobre la calidad del código]

Sé técnico pero claro. Si el código es obvio o muy simple, no inventes problemas.`
        const completion = await groqChatWithFallback({
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: `Código a analizar:\n\`\`\`\n${codeToReview.slice(0, 5000)}\n\`\`\`` }
          ],
          max_tokens: 1000,
          temperature: 0.5,
        })
        const review = sanitizeForAI(completion.choices[0]?.message?.content) || 'No pude analizar el código 😭'
        await sock.sendMessage(from, { text: `🧠 *CODE REVIEW*\n${review}`, mentions: [sender] }, sendOptions())
        return
      } catch (e) {
        console.log('Error code review:', e.message?.slice(0, 100))
      }
    }

    // 🆕 RESUMEN DE PDF / YOUTUBE — también busca en mensaje reciente del usuario
    // PERO: si el usuario hizo reply a una imagen/video/sticker/viewOnce/estado,
    // NO debemos buscar links del historial, porque está claramente preguntando
    // por la media adjunta, no por un link viejo.
    const _earlyQ = content.extendedTextMessage?.contextInfo?.quotedMessage || {}
    const _hasQuotedVisualMedia = !!(
      _earlyQ.imageMessage || _earlyQ.videoMessage || _earlyQ.stickerMessage ||
      _earlyQ.viewOnceMessage?.message?.imageMessage ||
      _earlyQ.viewOnceMessage?.message?.videoMessage ||
      _earlyQ.viewOnceMessageV2?.message?.imageMessage ||
      _earlyQ.viewOnceMessageV2?.message?.videoMessage ||
      _earlyQ.viewOnceMessageV2Extension?.message?.imageMessage ||
      _earlyQ.viewOnceMessageV2Extension?.message?.videoMessage ||
      _earlyQ.groupStatusMentionMessage?.message?.imageMessage ||
      _earlyQ.groupStatusMentionMessage?.message?.videoMessage ||
      _earlyQ.statusMentionMessage?.message?.imageMessage ||
      _earlyQ.statusMentionMessage?.message?.videoMessage
    )
    const youtubeUrl = extractYoutubeId(chatMsg)
      || extractYoutubeId(quotedTextForYT)
      || (_hasQuotedVisualMedia ? null : extractYoutubeId(recentUserLink))
    const isPdf = quotedDocument && /\.pdf$/i.test(quotedDocument.fileName || '')

    // SI hay link de YouTube + verbo CLARO de descarga → ir directo al descargador,
    // NO al resumen (el bloque anterior ya debió manejarlo, pero por si acaso)
    const wantsDl = /\b(?:desc[aá]rg(?:a|ame|alo|ueme|uelo|ar|uele|arme)?|baj(?:a|ame|alo|ar)?|guard(?:a|ame|alo|ar)?|d[oó]wnload)\b/i.test(chatMsg)
    if (youtubeUrl && wantsDl) {
      try {
        const ytFullUrl = `https://www.youtube.com/watch?v=${youtubeUrl}`
        await sock.sendMessage(from, { text: '📥 *Descargando audio de YouTube...*' }, sendOptions())
        const ytResult = await downloadYoutubeAudio(ytFullUrl)
        if (ytResult?.audio) {
          await sock.sendMessage(from, {
            audio: ytResult.audio,
            mimetype: ytResult.mimetype || 'audio/mpeg',
          }, sendOptions())
          if (ytResult.dir) await fs.rm(ytResult.dir, { recursive: true, force: true }).catch(() => {})
          console.log(`📥 YouTube descargado (chat !): ${ytResult.title?.slice(0, 60)}`)
          return
        }
      } catch (e) {
        const msg = String(e?.message || '')
        if (msg.includes('NEEDS_COOKIES') || msg.includes('Sign in')) {
          await sock.sendMessage(from, { text: `🔒 YouTube requiere autenticación.\n\n_Las cookies del bot necesitan renovación._` }, sendOptions())
        } else {
          await sock.sendMessage(from, { text: `❌ No pude descargar el video.\n\n_${msg.slice(0, 100)}_` }, sendOptions())
        }
        return
      }
    }

    const summarizeQuery = extractSummarizeQuery(chatMsg, !!isPdf, !!quotedTextForYT, youtubeUrl)
    if (youtubeUrl) console.log(`🎥 YouTube URL detectada: ${youtubeUrl}`)
    if (summarizeQuery) {
      try {
        let sourceText = ''
        let sourceLabel = ''
        if (summarizeQuery.mode === 'youtube') {
          await sock.sendMessage(from, { text: '🎥 *Obteniendo transcripción del video...*' }, sendOptions())
          const trans = await getYoutubeTranscript(summarizeQuery.url)
          if (!trans?.text) {
            await sock.sendMessage(from, { text: '😔 No pude obtener la transcripción de ese video.\n\nPuede que:\n• El video no tenga subtítulos\n• Sea privado o regional-bloqueado\n• Solo tenga subtítulos en idiomas raros' }, sendOptions())
            return
          }
          sourceText = trans.text.slice(0, 15000)
          sourceLabel = `video de YouTube (${trans.segmentCount} segmentos de transcripción)`
          console.log(`🎥 Transcripción YouTube: ${trans.text.length} chars`)
        } else if (summarizeQuery.mode === 'pdf') {
          await sock.sendMessage(from, { text: '📄 *Leyendo el PDF...*' }, sendOptions())
          const stream = await downloadContentFromMessage(quotedDocument, 'document')
          const chunks = []
          for await (const chunk of stream) chunks.push(chunk)
          const buf = Buffer.concat(chunks)
          const pdf = await extractPdfText(buf)
          if (!pdf?.text || pdf.text.length < 200) {
            await sock.sendMessage(from, {
              text: '😔 No pude extraer texto suficiente de ese PDF.\n\nPuede que:\n• Sea un PDF escaneado (imágenes en vez de texto)\n• Esté protegido contra copia\n• Tenga muy poco contenido textual'
            }, sendOptions())
            return
          }
          // Detectar si el texto extraído es solo metadata/basura (sin oraciones reales)
          const sentenceCount = (pdf.text.match(/[.!?][\s\n]/g) || []).length
          const wordCount = (pdf.text.match(/\b[a-záéíóúñ]{3,}\b/gi) || []).length
          if (sentenceCount < 3 || wordCount < 30) {
            await sock.sendMessage(from, {
              text: `😔 El PDF parece tener solo imágenes o metadatos — sin texto real para resumir.\n\n_Solo encontré ${wordCount} palabras válidas. Probablemente es un PDF escaneado._`
            }, sendOptions())
            return
          }
          sourceText = pdf.text.slice(0, 15000)
          sourceLabel = `PDF de ${pdf.pages} página${pdf.pages !== 1 ? 's' : ''} (${pdf.text.length} caracteres totales)`
          console.log(`📄 PDF extraído: ${pdf.pages} págs, ${pdf.text.length} chars, ${sentenceCount} oraciones, ${wordCount} palabras`)
        }

        if (sourceText) {
          // Usar groq para resumir
          const sysPrompt = `Eres Botsito, bot sarcástico colombiano. Te dieron un ${sourceLabel} para resumir. Estructura tu respuesta así:

📌 *Resumen:*
[3-5 puntos clave, claros y concisos]

🎯 *Lo más importante:*
[1-2 oraciones con la idea central]

💬 *Mi opinión:*
[1-2 oraciones con tu personalidad — opinión, sarcasmo, observación]

⚠️ REGLAS CRÍTICAS:
- NUNCA inventes datos. Si el contenido no tiene la información que el usuario busca, di explícitamente "El documento no contiene esa información" o "No alcanzo a leer datos claros".
- Si el texto extraído es basura, metadatos o números sueltos, di EXACTAMENTE: "Este PDF no tiene texto útil — probablemente sea un escaneo o esté corrupto." y NO inventes nada.
- Solo extrae datos que estén LITERALMENTE en el contenido. No alucines fechas, nombres, cifras ni totales.

Sé fiel al contenido. Si es técnico, explícalo simple. Si es ridículo, comenta con humor. Máximo 600 palabras en total.`

          const completion = await groqChatWithFallback({
            messages: [
              { role: 'system', content: sysPrompt },
              { role: 'user', content: `Contenido a resumir:\n\n${sourceText}\n\nDame el resumen estructurado.` }
            ],
            max_tokens: 1200,
            temperature: 0.7,
          })
          const summary = sanitizeForAI(completion.choices[0]?.message?.content) || 'No pude generar resumen 😭'
          const header = summarizeQuery.mode === 'youtube' ? '🎥 *RESUMEN DEL VIDEO*\n' : '📄 *RESUMEN DEL DOCUMENTO*\n'
          await sock.sendMessage(from, {
            text: header + summary,
            mentions: [sender]
          }, sendOptions())
          addToMemory(from, 'Botsito', summary, 'bot', meta?.subject || '')
          return
        }
      } catch (e) {
        console.log('Error resumen:', e.message?.slice(0, 200))
        await sock.sendMessage(from, { text: '😔 Hubo un problema procesando el resumen.\n\n_Intenta de nuevo en un ratito._' }, sendOptions())
        return
      }
    }

    // 🆕 PEDIDO DE FOTO DEL BOT
    // Exige referencia EXPLÍCITA al bot: "tu foto", "foto tuya", "foto de perfil",
    // "de ti", etc. Foto genérica ("mandame una foto") NO matchea para no robar
    // semántica a otros comandos (/sticker, /imagen, etc.).
    const hasRequestVerb = /\b(?:m[aá]nda(?:me)?|p[aá]sa(?:me)?|env[ií]a(?:me)?|mu[eé]stra(?:me)?|ens[eé][ñn]a(?:me)?|dame|comparte(?:me)?|tira(?:me)?|quiero\s+ver|ver|tienes|me\s+mandas|me\s+pasas|me\s+ense[ñn]as)\b/i.test(chatMsg)
    const hasOwnPhotoRef = /\b(?:tu\s+(?:foto|fotito|fotico|imagen|selfie|retrato|pic)|(?:foto|fotito|fotico|imagen|selfie|retrato|pic)\s+(?:tuya?|de\s+ti|de\s+perfil)|tu\s+(?:perfil|profile)|c[oó]mo\s+(?:eres|te\s+ves)|tu\s+aspecto)\b/i.test(chatMsg)
    const wantsBotPhoto = hasRequestVerb && hasOwnPhotoRef
    if (wantsBotPhoto) {
      try {
        const me = sock.user || {}
        const myJid = me.id || ''
        const url = await sock.profilePictureUrl(myJid, 'image').catch(() => null)
        if (url) {
          const res = await fetch(url)
          if (res.ok) {
            const buf = Buffer.from(await res.arrayBuffer())
            const respuestas = [
              '📸 Aquí tienes mi única foto. No tengo más, solo me dejaron esta 😏',
              '📸 Esta es la única que tengo guardada. Me limitaron a esta nomás 😌',
              '📸 Mi foto. No tengo más en mi galería — solo me autorizaron esta 🤷',
              '📸 Toma. Es la única que me permiten mostrar. Sin galería extra 😏',
            ]
            await sock.sendMessage(from, {
              image: buf,
              caption: respuestas[Math.floor(Math.random() * respuestas.length)],
              mentions: [sender],
            }, sendOptions())
            console.log(`📸 Foto del bot enviada (pedida por ${dn(sender)})`)
            return
          }
        }
        await sock.sendMessage(from, { text: '📸 Ni siquiera tengo foto de perfil 🥲', mentions: [sender] }, sendOptions())
        return
      } catch (e) {
        console.log('Error mandando foto del bot:', e.message)
      }
    }

    // 🆕 ANÁLISIS DE IMAGEN/VIDEO/STICKER en REPLY
    // Si el usuario hizo reply a una foto/video/sticker/estado/view-once y dice
    // CUALQUIER palabra sugerente, el bot opina/analiza con visión IA.
    const rawQuoted = content.extendedTextMessage?.contextInfo?.quotedMessage || {}
    // Helper para extraer media de cualquier wrapper (view-once v1/v2/extension, status mention, etc)
    function extractQuotedMedia(q) {
      if (!q) return { image: null, video: null, sticker: null, isViewOnce: false, isStatus: false }
      // Variantes de view-once
      const v1 = q.viewOnceMessage?.message
      const v2 = q.viewOnceMessageV2?.message
      const v2ext = q.viewOnceMessageV2Extension?.message
      // Status mention (cuando mencionan el grupo en un estado)
      const status = q.groupStatusMentionMessage?.message || q.statusMentionMessage?.message
      // Documento con imagen embedded
      const docCap = q.documentWithCaptionMessage?.message

      const sources = [q, v1, v2, v2ext, status, docCap].filter(Boolean)
      let image = null, video = null, sticker = null
      let isViewOnce = !!(v1 || v2 || v2ext)
      let isStatus = !!status
      for (const s of sources) {
        if (!image && s.imageMessage) image = s.imageMessage
        if (!video && s.videoMessage) video = s.videoMessage
        if (!sticker && s.stickerMessage) sticker = s.stickerMessage
      }
      return { image, video, sticker, isViewOnce, isStatus }
    }
    const qMedia = extractQuotedMedia(rawQuoted)
    const quotedImgInReply = qMedia.image
    const quotedVidInReply = qMedia.video
    const quotedStkInReply = qMedia.sticker
    const visualQuery = shouldAnalyzeQuotedImage(chatMsg, !!quotedImgInReply, !!quotedVidInReply, !!quotedStkInReply)
    if (visualQuery) {
      try {
        let mediaMsg, mediaType, label
        if (visualQuery.mode === 'image') { mediaMsg = quotedImgInReply; mediaType = 'image'; label = 'imagen' }
        else if (visualQuery.mode === 'video') { mediaMsg = quotedVidInReply; mediaType = 'video'; label = 'video' }
        else { mediaMsg = quotedStkInReply; mediaType = 'sticker'; label = 'sticker' }

        // Variantes detectadas: view-once, estado, normal
        const isViewOnce = qMedia.isViewOnce
        const isStatus = qMedia.isStatus
        if (isViewOnce) console.log('👁️ Analizando view-once en reply')
        if (isStatus) console.log('📱 Analizando estado mencionado en reply')

        const analyzingMsg = isStatus ? `📱 *Analizando el estado...*`
                            : isViewOnce ? `👁️ *Analizando ${label} de una sola vez...*`
                            : `🖼️ *Analizando ${label}...*`
        await sock.sendMessage(from, { text: analyzingMsg }, sendOptions())

        // Para view-once a veces la mediaKey ya está consumida — intentar buffer recuperado
        let buf = null
        if (!mediaMsg.mediaKey || mediaMsg.mediaKey.length === 0) {
          // Buscar en el buffer de mensajes recientes (anti-delete)
          const stanzaId = content.extendedTextMessage?.contextInfo?.stanzaId
          if (stanzaId) {
            const recalled = recallMessage(stanzaId)
            if (recalled?.msg?.message) {
              const recoveredQ = extractQuotedMedia({ [Object.keys(recalled.msg.message)[0]]: recalled.msg.message[Object.keys(recalled.msg.message)[0]] })
              const recoveredMsg = visualQuery.mode === 'image' ? recoveredQ.image
                                  : visualQuery.mode === 'video' ? recoveredQ.video
                                  : recoveredQ.sticker
              if (recoveredMsg?.mediaKey) {
                console.log('🔄 Recuperando media del buffer anti-delete')
                mediaMsg = recoveredMsg
              }
            }
          }
        }

        try {
          const stream = await downloadContentFromMessage(mediaMsg, mediaType)
          const chunks = []
          for await (const c of stream) chunks.push(c)
          buf = Buffer.concat(chunks)
          if (buf.length < 100) throw new Error('Buffer vacío')
        } catch (downloadErr) {
          console.log('Error descargando media:', downloadErr.message?.slice(0, 200))
          // Si era view-once probablemente ya se "consumió"
          await sock.sendMessage(from, {
            text: isViewOnce
              ? '😔 No puedo analizar ese contenido de *una sola vez* — la imagen ya fue vista/consumida.\n\n_Solo funciona si el contenido no ha sido abierto antes._'
              : `😔 No pude descargar el ${label}.\n\n_La media puede estar expirada o protegida._`
          }, sendOptions())
          return
        }

        // Para video, extraer un frame con ffmpeg
        if (mediaType === 'video') {
          const tmpVideo = path.join(os.tmpdir(), `qvid_${Date.now()}.mp4`)
          const tmpFrame = path.join(os.tmpdir(), `qframe_${Date.now()}.jpg`)
          await fs.writeFile(tmpVideo, buf)
          await new Promise((resolve, reject) => {
            const ff = spawn(ffmpegPath, ['-y','-i',tmpVideo,'-ss','00:00:01','-vframes','1','-q:v','2',tmpFrame], { windowsHide: true })
            const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('timeout')) }, 12000)
            ff.on('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`ff exit ${code}`)) })
          })
          buf = await fs.readFile(tmpFrame)
          await fs.rm(tmpVideo, { force: true }).catch(() => {})
          await fs.rm(tmpFrame, { force: true }).catch(() => {})
        }

        // Para sticker animado, extraer primer frame
        if (mediaType === 'sticker') {
          try { buf = await sharp(buf, { animated: false }).png().toBuffer() } catch {}
        }

        // Redimensionar para no usar tanta data
        try { buf = await sharp(buf).resize(800, 800, { fit: 'inside' }).png().toBuffer() } catch {}
        const b64 = buf.toString('base64')

        const contextLabel = isStatus ? 'un ESTADO de WhatsApp que mencionó al grupo'
                            : isViewOnce ? `un ${label} de UNA SOLA VEZ`
                            : `un ${label}`
        const visionInstr = `El usuario hace reply a ${contextLabel} y dice: "${chatMsg}". Analiza la imagen/video con tu personalidad sarcástica colombiana. Describe lo que ves, opina sobre el contenido (ropa, ambiente, expresión, estilo, texto si hay), comenta con humor. Si pregunta algo específico, responde eso. Máximo 4 oraciones COMPLETAS. NO menciones IDs ni números técnicos.`

        // System prompt local — corto y específico para análisis visual.
        // (No usamos el SYSTEM_PROMPT del chat porque se declara más abajo y daría TDZ.)
        const visionSystemPrompt = `Eres Botsito, un bot de WhatsApp sarcástico colombiano, tóxico-suave y con humor. Hablas en español colombiano natural. NUNCA menciones LIDs ni IDs técnicos. Quien te habla ahora es ${userNickname(sender, senderName)}.`

        const completion = await groqChatWithFallback({
          model: 'meta-llama/llama-4-scout-17b-16e-instruct',
          max_tokens: 400,
          messages: [
            { role: 'system', content: visionSystemPrompt + '\n\n' + visionInstr },
            { role: 'user', content: [
              { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
              { type: 'text', text: chatMsg }
            ]}
          ]
        })
        let reply = sanitizeForAI(completion.choices[0]?.message?.content) || `No supe qué decir de eso 😏`
        // Recortar a frase completa si terminó cortado
        reply = reply.trim()
        if (reply && !/[.!?…)"'»]$/.test(reply)) {
          const lastEnd = Math.max(reply.lastIndexOf('.'), reply.lastIndexOf('!'), reply.lastIndexOf('?'))
          if (lastEnd > 30) reply = reply.slice(0, lastEnd + 1).trim()
        }
        await sock.sendMessage(from, { text: reply, mentions: [sender] }, sendOptions())
        addToMemory(from, 'Botsito', reply, 'bot', meta?.subject || '')
        console.log(`🖼️ ${label}${isViewOnce ? ' (view-once)' : ''} analizado`)
        return
      } catch (e) {
        console.log('Error análisis visual reply:', e.message?.slice(0, 200))
        await sock.sendMessage(from, { text: `😔 No pude analizar ese ${visualQuery?.mode || 'contenido'}.\n\n_Intenta otra vez o con otro contenido._` }, sendOptions())
        return
      }
    }

    let quotedAudioText = null
    // Solo transcribir si NO es una canción conocida (las canciones se transcriben mal)
    if (quotedAudioMsg && !playedSong) {
      try {
        const stream = await downloadContentFromMessage(quotedAudioMsg, 'audio')
        const chunks = []
        for await (const chunk of stream) chunks.push(chunk)
        const buffer = Buffer.concat(chunks)
        const transcribed = await transcribeAudio(buffer, quotedAudioMsg.mimetype || 'audio/ogg')
        if (transcribed) quotedAudioText = transcribed
      } catch (e) {
        console.log('Error transcribiendo audio citado:', e.message)
      }
    }
    const nick = userNickname(sender, senderName)

    // Memoria reciente del grupo — ampliada para mejor contexto
    // (Groq tiene ventana grande, podemos meter más historial)
const groupData = chatMemory[from] || { name: '', messages: [] }
const groupName = groupData.name || from
// Usamos hasta 80 mensajes recientes del grupo, pero limitando a ~6000 chars total
const allRecent = groupData.messages || []
let contextStr = ''
let count = 0
for (let i = allRecent.length - 1; i >= 0 && count < 80; i--) {
  const m = allRecent[i]
  if (!m.text) continue
  const senderResolved = resolvePhoneJid(m.sender) || m.sender
  const senderDisplay = senderResolved === 'Botsito' ? 'Botsito'
    : (userMemory[senderResolved.split('@')[0]]?.nickname
       || userMemory[senderResolved.split('@')[0]]?.name
       || dn(senderResolved))
  const line = `${senderDisplay}: ${m.text}`
  // Cortar si el contexto se hace muy grande (~6000 chars)
  if (contextStr.length + line.length > 6000) break
  contextStr = line + '\n' + contextStr
  count++
}
const recentMsgs = allRecent.slice(-Math.min(80, count))

// Info del grupo (nombre, descripción, admins, miembros) y foto del bot
const groupMetaForPrompt = isGroup ? (meta || groupMetaCache.get(from)?.meta) : null
const groupInfoBlock = groupMetaForPrompt ? buildGroupInfoBlock(from, groupMetaForPrompt) : ''
const botHasPic = await botHasProfilePic(sock)

    let SYSTEM_PROMPT = buildBotSystemPrompt({
      nick, sender, groupName, contextStr,
      personality: isGroup ? getGroupSettings(from).personality : 'toxico',
      groupInfo: groupInfoBlock,
      botHasProfilePic: botHasPic,
    })

    // 🌎 DETECTAR PAÍS Y GÉNERO del usuario para personalizar el lenguaje
    try {
      const country = detectCountry(sender)
      const gender = detectGender(nick || senderName || '')
      const userInfoBits = []
      if (country) userInfoBits.push(`País: ${country.name} (${country.code}). Vibe: ${country.vibe}.`)
      userInfoBits.push(`Género probable: ${gender === 'F' ? 'mujer (trátala en femenino)' : 'hombre (trátalo en masculino)'}. NO digas "él/ella" innecesariamente, solo concuerda adjetivos.`)
      if (userInfoBits.length) {
        SYSTEM_PROMPT += `\n\n🌎 *INFO DEL USUARIO:*\n${userInfoBits.join('\n')}\n\n⚠️ Ajusta tu vocabulario y modismos a este país. NO uses "parcero" si no es colombiano. NO uses "güey" si no es mexicano. Adapta el voseo si es argentino/uruguayo/etc.`
      }
    } catch (e) { console.log('Error inyectando país/género:', e.message) }

    // ✂️ RESPUESTAS CORTAS POR DEFAULT
    // Solo se extiende si el user pide explícitamente
    try {
      const wantsLong = /\b(?:m[aá]s\s+(?:info|detalle|profundo|extens|largo|completo|explic)|profundiza|extiende|exp[aá]nde|detalla|m[aá]s\s+largo|cu[eé]ntame\s+m[aá]s|dime\s+m[aá]s|elabora|desarrolla)\b/i.test(chatMsg)
      if (!wantsLong) {
        SYSTEM_PROMPT += `\n\n✂️ *FORMATO DE RESPUESTA (importante):*\n- Sé BREVE por default. 1-3 oraciones máximo.\n- NO hagas párrafos largos en conversación casual.\n- Si el user pide "más", "extiende", "cuéntame más", "profundiza" → ahí sí te extiendes.\n- Mantén tu personalidad (humor negro, sarcasmo) pero EN CORTO.`
      }
    } catch {}

    // ── ¿USER PIDE OPINIÓN DE SÍ MISMO? ──
    // "qué opinas de mí", "cómo me ves", "qué piensas sobre mí", etc.
    const askingSelfOpinion = /\b(?:qu[eé]\s+(?:opin[aá]s|piensas|crees|me\s+ves|te\s+parezco|te\s+parece\s+yo|sabes\s+de\s+m[ií])|c[oó]mo\s+me\s+ves|c[oó]mo\s+(?:soy|crees\s+que\s+soy)|opina\s+de\s+m[ií]|qu[eé]\s+(?:tal|onda\s+conmigo)|j[uú]zg[aá]me|val[óo]rame|anal[ií]z[aá]me|describeme|descr[ií]beme)\b/i.test(chatMsg)
    // Detector si especifica modo en la misma frase
    const wantsFotoMode = /\b(?:foto|fotito|foto\s+de\s+perfil|perfil|imagen\s+(?:de\s+perfil|m[ií]a)|profile|pic|c[oó]mo\s+(?:luzco|me\s+veo)|mi\s+(?:fachada|aspecto|cara|f[ií]sico|apariencia))\b/i.test(chatMsg)
    const wantsMensajesMode = /\b(?:mensajes|chats|conversaciones|texto|charlas|lo\s+que\s+(?:digo|escribo|hablo))\b/i.test(chatMsg)

    if (askingSelfOpinion) {
      // Si ya especificó, ir directo
      if (wantsFotoMode || wantsMensajesMode) {
        await processSelfOpinion(sock, from, sender, meta, wantsFotoMode ? 'foto' : 'mensajes', senderName)
        return
      }
      // Sino, preguntar
      selfOpinionPending.set(safeNormalizeJid(sender), { ts: Date.now() })
      setTimeout(() => selfOpinionPending.delete(safeNormalizeJid(sender)), SELF_OPINION_TTL_MS)
      const display = getBestDisplayName(sender, { meta })
      await sock.sendMessage(from, {
        text: `🤔 *${display}*, ¿basado en qué quieres mi opinión?\n\n📝 *Mensajes* (default) — analizo lo que has escrito\n📸 *Foto* de perfil — analizo cómo te ves\n\nResponde *mensajes* o *foto* (o no respondas y uso *mensajes*).`,
        mentions: [sender],
      }, sendOptions())
      return
    }

    // ── ¿RESPONDIENDO A LA PREGUNTA "BASADO EN QUÉ"? ──
    const senderKey = safeNormalizeJid(sender)
    const pendingOpinion = selfOpinionPending.get(senderKey)
    if (pendingOpinion && Date.now() - pendingOpinion.ts < SELF_OPINION_TTL_MS) {
      const respLower = chatMsg.toLowerCase().trim()
      // Aceptar respuestas cortas
      if (/^(?:foto|fotito|perfil|imagen|pic|profile|cara|aspecto)/i.test(respLower) || wantsFotoMode) {
        selfOpinionPending.delete(senderKey)
        await processSelfOpinion(sock, from, sender, meta, 'foto', senderName)
        return
      }
      if (/^(?:mensajes|chats|texto|conversaciones|charlas|lo\s+que\s+digo)/i.test(respLower) || /\bmensajes?\b/.test(respLower)) {
        selfOpinionPending.delete(senderKey)
        await processSelfOpinion(sock, from, sender, meta, 'mensajes', senderName)
        return
      }
      // Otras respuestas → asumir mensajes
      if (respLower.length < 50) {
        selfOpinionPending.delete(senderKey)
        await processSelfOpinion(sock, from, sender, meta, 'mensajes', senderName)
        return
      }
    }

    // 🧠 CONOCIMIENTO DE USUARIOS MENCIONADOS
    // Si el chatMsg menciona nombres ("opina de Emily", "qué sabes de Juan"),
    // buscar en la DB de perfiles globales e inyectar info al system prompt.
    try {
      const mentionedNames = extractMentionedNames(chatMsg)
      // Detectar si el usuario pidió cantidad específica de facts
      // Ejemplos: "trayendo 100 facts", "con 200 datos", "los últimos 50"
      let requestedLimit = 50
      const limitMatch = chatMsg.match(/\b(?:trayendo|con|con\s+los|los|trae|trae\s+los|de|incluye|con\s+todos\s+los)?\s*(\d{2,4})\s*(?:facts?|datos?|cosas?|info|informaci[oó]n)\b/i)
      if (limitMatch && limitMatch[1]) {
        const n = parseInt(limitMatch[1], 10)
        if (n >= 5 && n <= 1000) {
          requestedLimit = n
          console.log(`🧠 Usuario pidió ${n} facts para el contexto`)
        }
      }
      if (mentionedNames.length > 0) {
        const blocks = []
        for (const name of mentionedNames.slice(0, 3)) {
          const block = await userKnowledgeBlock(name, { recentLimit: 30, factsLimit: requestedLimit })
          if (block) blocks.push(block)
          else blocks.push(`📋 No tengo información sobre "${name}" en mi base de datos. Si nunca ha interactuado conmigo, responde con honestidad que no lo conoces.`)
        }
        if (blocks.length > 0) {
          SYSTEM_PROMPT += '\n\n🧠 BASE DE CONOCIMIENTO DE USUARIOS MENCIONADOS:\n' + blocks.join('\n\n') +
            '\n\n⚠️ Usa esta info para responder con conocimiento real. NO inventes datos si no están aquí.'
          console.log(`🧠 Inyectado conocimiento de: ${mentionedNames.join(', ')} (limit=${requestedLimit})`)
        }
      }
    } catch (e) { console.log('Error inyectando user knowledge:', e.message) }

// Detectar imagen, sticker o citada
const quotedMsg = content.extendedTextMessage?.contextInfo?.quotedMessage

const stickerMsg = content.stickerMessage || quotedMsg?.stickerMessage || null

const imgMsg = content.imageMessage ||
               quotedMsg?.imageMessage ||
               quotedMsg?.viewOnceMessage?.message?.imageMessage || null

    // Detectar texto citado
    const quotedText = quotedMsg?.conversation ||
                       quotedMsg?.extendedTextMessage?.text || null

// ── FOTO DE PERFIL: opinar ───────────────────────────────────
// "!opina de la foto de @user" / "!qué te parece mi foto" / "!y esa foto bot?"
// También funciona en reply: "!opina de su foto" respondiendo a alguien
{
  const msgMentions = getMentions(msg.message) || []
  const botJidsForMention = getBotJids(sock, state)
  const hasBotMention = msgMentions.some(m => botJidsForMention.some(j => sameJid(j, m))) ||
                        /\bbot(?:sito|si|cito)?\b/i.test(chatMsg)
  // Mentions sin contar al bot
  const userMentions = msgMentions.filter(m => !botJidsForMention.some(j => sameJid(j, m)))
  // Si es reply, target del citado (excluyendo bot y sí mismo si se quiere distinguir)
  const replyParticipant = getQuotedParticipant(msg.message)
  const replyTargetForPic = replyParticipant && !botJidsForMention.some(j => sameJid(j, replyParticipant))
    ? replyParticipant
    : null

  const picQuery = !stickerMsg && !imgMsg ? extractProfilePicQuery(chatMsg, userMentions, hasBotMention, replyTargetForPic) : null
  if (picQuery) {
    try {
      let targetJid, targetLabel, targetName
      if (picQuery.mode === 'self') {
        targetJid = sender
        targetName = nick
        targetLabel = 'tuya (del usuario que te habla)'
      } else if (picQuery.mode === 'bot') {
        targetJid = botJidsForMention[0] || sock.user?.id
        targetName = 'tú'
        targetLabel = 'tuya propia (del bot)'
      } else if (picQuery.mode === 'reply') {
        targetJid = picQuery.target
        targetName = dn(targetJid) || 'esa persona'
        targetLabel = `de ${targetName} (al usuario al que respondió)`
      } else {
        targetJid = picQuery.target
        targetName = dn(targetJid) || 'esa persona'
        targetLabel = `de ${targetName}`
      }

      const picBuf = await getProfilePicBuffer(sock, targetJid)
      if (!picBuf) {
        // Sin foto de perfil
        const noPic = picQuery.mode === 'bot'
          ? 'No tengo foto de perfil en este momento, parcero. Le pediré a Ache que me ponga una bien fachera.'
          : picQuery.mode === 'self'
            ? 'No te pude ver la foto de perfil, parcero. ¿La tienes oculta?'
            : `No pude ver la foto de @${dn(targetJid)}. Puede que esté oculta o sin foto.`
        await sock.sendMessage(from, { text: noPic, mentions: [sender, targetJid].filter(Boolean) }, sendOptions())
        return
      }

      // Convertir y pasar a modelo de visión
      let picPng = picBuf
      try { picPng = await sharp(picBuf).resize(512, 512, { fit: 'inside' }).png().toBuffer() } catch {}
      const b64 = picPng.toString('base64')

      const lengthRule = 'REGLAS DE LONGITUD CRÍTICAS: Máximo 3 oraciones COMPLETAS. Cada oración debe terminar con punto. NUNCA dejes una oración a la mitad. Si vas a quedarte sin espacio, prefieres ser MÁS CORTO pero terminar bien la última idea. Mejor 2 oraciones completas que 4 cortadas.'
      const visionPrompt = picQuery.mode === 'bot'
        ? `Esta es TU PROPIA foto de perfil. Descríbela con orgullo y sarcasmo, como si te miraras al espejo. Comenta el estilo, el outfit, lo que se vea. NO digas "no tengo foto" — la estás viendo. ${lengthRule}`
        : `Opina sobre la foto de perfil ${targetLabel}. La persona se llama ${targetName}. Sé descriptivo y sarcástico (sin pasarte si es Ache), comenta lo que ves: ropa, pose, ambiente, vibra, expresión. ${lengthRule}`

      const completion = await groqChatWithFallback({
        model: 'meta-llama/llama-4-scout-17b-16e-instruct',
        max_tokens: 450,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT + '\n\n' + visionPrompt },
          { role: 'user', content: [
            { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
            { type: 'text', text: chatMsg }
          ]}
        ]
      })
      let reply = sanitizeForAI(completion.choices[0]?.message?.content) || 'No supe qué decir de esa foto 😏'

      // Si la respuesta termina abruptamente (sin punto final), recortar a la última frase completa
      reply = reply.trim()
      if (reply && !/[.!?…)"'»]$/.test(reply)) {
        const lastSentenceEnd = Math.max(
          reply.lastIndexOf('.'),
          reply.lastIndexOf('!'),
          reply.lastIndexOf('?'),
          reply.lastIndexOf('…')
        )
        if (lastSentenceEnd > 30) {
          reply = reply.slice(0, lastSentenceEnd + 1).trim()
        } else {
          reply = reply + '.'
        }
      }
      // Enviar la foto que analicé junto con la opinión como caption
      try {
        await sock.sendMessage(from, {
          image: picBuf,
          caption: reply,
          mentions: [sender, targetJid].filter(Boolean)
        }, sendOptions())
      } catch (sendErr) {
        // Fallback: si la imagen falla, mandar solo el texto
        console.log('Error enviando foto+caption, fallback a texto:', sendErr.message)
        await sock.sendMessage(from, { text: reply, mentions: [sender, targetJid].filter(Boolean) }, sendOptions())
      }
      addToMemory(from, 'Botsito', reply, 'bot', meta?.subject || '')
      console.log(`📸 Foto perfil (${picQuery.mode}) analizada y enviada con imagen`)
      return
    } catch (e) {
      console.log('Error análisis foto perfil:', e.message)
    }
  }
}

                       // ── STICKER: opinar ──────────────────────────────────────
if (stickerMsg) {
  try {
  const stream = await downloadContentFromMessage(stickerMsg, 'sticker')
const chunks = []
for await (const chunk of stream) chunks.push(chunk)
const rawBuffer = Buffer.concat(chunks)

// Extraer primer frame para stickers animados
let finalBuffer = rawBuffer
try {
  finalBuffer = await sharp(rawBuffer, { animated: false })
    .png()
    .toBuffer()
} catch {
  finalBuffer = rawBuffer
}

const b64 = finalBuffer.toString('base64')

    const completion = await groq.chat.completions.create({
      model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      max_tokens: 250,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
        { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
            { type: 'text', text: chatMsg || '¿Qué opinas de este sticker?' }
          ]
        }
      ]
    })

    const reply = sanitizeForAI(completion.choices[0]?.message?.content) || 'No pude ver ese sticker 😏'
    await sock.sendMessage(from, { text: reply, mentions: [sender] }, sendOptions())
    addToMemory(from, 'Botsito', reply, 'bot', meta?.subject || '')
    return
  } catch (e) {
    console.log('Error analizando sticker:', e.message)
    await sendText(sock, from, 'No pude analizar ese sticker 😭', [], 'sticker_opinion')
    return
  }
}

    if (imgMsg) {
      try {
        const stream = await downloadContentFromMessage(imgMsg, 'image')
        const chunks = []
        for await (const chunk of stream) chunks.push(chunk)
        const b64 = Buffer.concat(chunks).toString('base64')
        const mime = imgMsg.mimetype || 'image/jpeg'

        const userText = quotedText 
          ? `El usuario respondió esta imagen diciendo: "${chatMsg}". El mensaje citado decía: "${quotedText}"`
          : chatMsg || '¿Qué ves en esta imagen?'

        const completion = await groq.chat.completions.create({
          model: 'meta-llama/llama-4-scout-17b-16e-instruct',
          max_tokens: 250,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            {
              role: 'user',
              content: [
                { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } },
                { type: 'text', text: userText }
              ]
            }
          ]
        })
      const reply = sanitizeForAI(completion.choices[0]?.message?.content) || 'El bot no pudo analizar eso 😏'
await sock.sendMessage(from, { text: reply, mentions: [sender] }, sendOptions())
addToMemory(from, 'Botsito', reply, 'bot', meta?.subject || '')
return
      } catch (e) {
        console.log('Error análisis imagen:', e.message)
        console.log('Error completo:', JSON.stringify(e, null, 2))
      }
    }

    // Detectar modo de respuesta: solo texto | solo audio | ambos
    const bothRequested = wantsBothAudioAndText(chatMsg)
    const audioRequested = bothRequested || wantsAudioReply(chatMsg)
    const chatMsgClean = (audioRequested || bothRequested) ? stripAudioInstruction(chatMsg) : chatMsg
    console.log(`🎙️ audioRequested=${audioRequested} bothRequested=${bothRequested} chatMsg="${chatMsg.slice(0,80)}" clean="${chatMsgClean.slice(0,60)}"`)

    // ── BÚSQUEDA WEB / LETRAS / MATES / TRADUCCIONES si la pregunta lo requiere ──
    let webInfo = ''
    // ttsLang: idioma para el TTS si pidió audio (default español)
    let ttsLang = 'es'

    // 0a) MATEMÁTICAS: derivar, integrar, factorizar, simplificar
    if (!webInfo) {
      const mathQuery = extractMathQuery(chatMsgClean)
      if (mathQuery) {
        try {
          const mathRes = await solveMath(mathQuery.op, mathQuery.expr)
          if (mathRes?.result !== undefined) {
            const opNames = { derive: 'derivada', integrate: 'integral', simplify: 'simplificación', factor: 'factorización', zeroes: 'ceros/raíces', log: 'logaritmo', tangent: 'tangente', sine: 'seno', cosine: 'coseno', abs: 'valor absoluto', maximum: 'máximo', minimum: 'mínimo', area: 'área bajo la curva', sqrt: 'raíz cuadrada', cbrt: 'raíz cúbica', factorial: 'factorial', ln: 'logaritmo natural', log10: 'logaritmo base 10', eval: 'cálculo' }
            const opName = opNames[mathRes.operation] || mathRes.operation
            webInfo = `\n\n🧮 RESULTADO MATEMÁTICO EXACTO (Newton API):\n${opName} de "${mathRes.expression}" = ${mathRes.result}\n\nPresenta este resultado al usuario con tu personalidad. Puedes explicar el paso a paso si quieres. NO inventes otro resultado — usa ESTE que es matemáticamente correcto.`
            console.log(`🧮 Math: ${mathRes.operation}(${mathRes.expression}) = ${mathRes.result}`)
          }
        } catch (e) { console.log('Error math:', e.message) }
      }
    }

    // 0aa) FÚTBOL: en vivo, próximo, último (ESPN + TheSportsDB)
    if (!webInfo) {
      const footballQuery = extractFootballQuery(chatMsgClean)
      if (footballQuery) {
        try {
          const result = await getFootballInfo(footballQuery)
          if (result && result.events.length > 0) {
            let formatted = ''
            let header = ''
            if (result.type === 'live' || result.type === 'team-live') {
              header = result.type === 'team-live'
                ? `⚽ FÚTBOL EN VIVO/HOY — Partido de ${result.team} (ESPN):`
                : `⚽ FÚTBOL EN VIVO/HOY en ${result.league} (ESPN):`
              formatted = result.events.map(e => {
                const status = e.state === 'in' ? '🔴 EN VIVO' : e.state === 'post' ? '✅ FINALIZADO' : e.state === 'pre' ? '⏰ POR JUGAR' : '?'
                const score = (e.homeScore !== null && e.awayScore !== null) ? ` ${e.homeScore}-${e.awayScore} ` : ' vs '
                return `${status} | ${e.homeTeam}${score}${e.awayTeam} (${e.statusShort})`
              }).join('\n')
            } else {
              header = `⚽ FÚTBOL (TheSportsDB) — ${result.type === 'next' ? 'PRÓXIMOS' : 'ÚLTIMOS'} partidos de ${result.team}:`
              formatted = result.events.map(e => {
                const date = e.dateEvent ? `${e.dateEvent} ${e.strTime || ''}`.trim() : '?'
                const score = (e.intHomeScore !== null && e.intAwayScore !== null) ? ` (${e.intHomeScore}-${e.intAwayScore})` : ''
                return `${e.strEvent || '?'} — ${date}${score}${e.strLeague ? ` [${e.strLeague}]` : ''}`
              }).join('\n')
            }
            webInfo = `\n\n${header}\n${formatted}\n\nPresenta esta info REAL al usuario con tu personalidad. Si está EN VIVO menciona el marcador y minuto. Comenta lo que veas (rivalidad, liga, drama).`
            console.log(`⚽ Fútbol (${result.type}): ${result.events.length} eventos`)
          }
        } catch (e) { console.log('Error fútbol:', e.message) }
      }
    }

    // 0b) TRADUCCIONES: "cómo se dice X en Y" / "traduce X al Y"
    if (!webInfo) {
      const transQuery = extractTranslationQuery(chatMsgClean)
      if (transQuery) {
        // Si pidió audio, el TTS debe usar el idioma destino para que suene correcto
        if (audioRequested) ttsLang = transQuery.lang
        webInfo = `\n\n🌐 PEDIDO DE TRADUCCIÓN:
- Texto a traducir: "${transQuery.phrase}"
- Idioma destino: ${transQuery.langName} (código ${transQuery.lang})
${audioRequested ? '- IMPORTANTE: el usuario quiere AUDIO. Tu respuesta será leída en voz alta en ' + transQuery.langName + '. ENTONCES tu respuesta debe contener PRINCIPALMENTE la traducción en ' + transQuery.langName + ' (NO en español). Da SOLO la traducción, sin explicaciones largas, máximo una frase corta extra.' : '- Da la traducción al ' + transQuery.langName + ' y opcionalmente cómo se pronuncia + explicación breve con tu personalidad.'}

NO uses traductores genéricos — usa tu conocimiento experto del idioma. Si es japonés/chino/coreano/árabe usa los caracteres nativos${audioRequested ? ' (gTTS los pronunciará correctamente)' : ' Y agrega romanización entre paréntesis'}.`
        console.log(`🌐 Traducción: "${transQuery.phrase}" → ${transQuery.langName} (${transQuery.lang})${audioRequested ? ' [AUDIO]' : ''}`)
      }
    }

    // 0) Si hizo reply a una canción que el bot envió: buscar letra de ESA canción
    if (!webInfo && playedSong) {
      try {
        // Parsear "title" para extraer artista y canción (formato común: "Artista - Canción" o "Canción - Artista")
        const parts = String(playedSong.title).split(/\s*[-–—]\s*/)
        let artist = '', song = playedSong.title
        if (parts.length >= 2) {
          // Heurística: el lado más corto suele ser el artista
          if (parts[0].length < parts[1].length) { artist = parts[0]; song = parts.slice(1).join(' - ') }
          else { song = parts[0]; artist = parts.slice(1).join(' - ') }
        } else {
          // Si no hay separador, usar el query original que probablemente es "artista canción"
          const qp = playedSong.query.split(/\s+/)
          if (qp.length >= 3) { artist = qp.slice(0, 2).join(' '); song = qp.slice(2).join(' ') }
          else { artist = qp[0] || ''; song = qp.slice(1).join(' ') || playedSong.title }
        }
        if (artist && song) {
          const result = await searchLyrics(artist, song)
          if (result?.lyrics) {
            webInfo = `\n\n🎵 LETRA REAL de "${result.song}" de ${result.artist} (la canción que te acabo de mandar):\n${result.lyrics}\n\nEl usuario te pregunta sobre esta canción. Responde con tu personalidad, puedes citar líneas. NO inventes versos.`
            console.log(`🎵 Letra (reply a /play): "${song}" - ${artist}`)
          } else {
            // No encontró la letra pero sabe la canción
            webInfo = `\n\n🎵 CONTEXTO: El usuario está respondiendo al audio de "${playedSong.title}" que le mandaste con /play. Habla sobre esa canción específica con tu personalidad. No tienes acceso a la letra exacta, comenta lo que sepas de la canción/artista.`
            console.log(`🎵 Reply a /play sin letra: "${playedSong.title}"`)
          }
        }
      } catch (e) { console.log('Error lyrics reply:', e.message) }
    }

    // 1) Si pregunta por una canción/letra explícita
    if (!webInfo) {
      const songQuery = extractSongQuery(chatMsgClean)
      if (songQuery) {
        try {
          const result = await searchLyrics(songQuery.artist, songQuery.song)
          if (result?.lyrics) {
            webInfo = `\n\n🎵 LETRA REAL de "${result.song}" de ${result.artist}:\n${result.lyrics}\n\nAnaliza/comenta esta letra REAL con tu personalidad. Puedes citar líneas. NO inventes versos.`
            console.log(`🎵 Letra encontrada: "${songQuery.song}" - ${songQuery.artist}`)
          } else {
            console.log(`🎵 Letra NO encontrada: "${songQuery.song}" - ${songQuery.artist}`)
          }
        } catch (e) { console.log('Error lyrics:', e.message) }
      }
    }

    // 2) Si pregunta por comparar canciones
    if (!webInfo) {
      const comparison = extractCompareQuery(chatMsgClean)
      if (comparison) {
        try {
          const [r1, r2] = await Promise.allSettled([
            searchLyrics(comparison.artist1, comparison.song1),
            searchLyrics(comparison.artist2, comparison.song2),
          ])
          const l1 = r1.status === 'fulfilled' ? r1.value : null
          const l2 = r2.status === 'fulfilled' ? r2.value : null
          if (l1?.lyrics || l2?.lyrics) {
            webInfo = `\n\n🎵 COMPARACIÓN DE CANCIONES:\n\n--- "${l1?.song || comparison.song1}" de ${l1?.artist || comparison.artist1} ---\n${l1?.lyrics || '(letra no disponible, comenta lo que sepas)'}\n\n--- "${l2?.song || comparison.song2}" de ${l2?.artist || comparison.artist2} ---\n${l2?.lyrics || '(letra no disponible, comenta lo que sepas)'}\n\nCompara ambas canciones (estilo, tema, letra, vibe) con tu personalidad. Sé conciso pero detallado.`
            console.log(`🎵 Comparando: ${comparison.song1} vs ${comparison.song2}`)
          }
        } catch (e) { console.log('Error compare lyrics:', e.message) }
      }
    }

    // 3) Si pregunta por recomendar canciones similares
    if (!webInfo) {
      const recoQuery = extractRecommendQuery(chatMsgClean)
      if (recoQuery) {
        // No usamos API externa, solo pasamos contexto a la IA para que recomiende
        webInfo = `\n\n🎵 PEDIDO DE RECOMENDACIÓN: El usuario quiere canciones similares a "${recoQuery.song}"${recoQuery.artist ? ' de ' + recoQuery.artist : ''}. Recomienda 5-7 canciones similares en estilo/género/vibe. Da artista y nombre de canción. Sé específico y variado. Con tu personalidad.`
        console.log(`🎵 Recomendación pedida: "${recoQuery.song}"`)
      }
    }

    // 4) Si pregunta por clima
    if (!webInfo) {
      const city = extractWeatherQuery(chatMsgClean)
      if (city) {
        try {
          const w = await searchWeather(city)
          if (w) {
            const tomorrowStr = w.tomorrow
              ? `Mañana: ${w.tomorrow.condition}, ${w.tomorrow.minTemp}°C a ${w.tomorrow.maxTemp}°C, ${w.tomorrow.rainChance}% probabilidad de lluvia.`
              : ''
            webInfo = `\n\n🌤️ CLIMA REAL en ${w.city}${w.admin ? ', '+w.admin : ''}${w.country ? ', '+w.country : ''}:\n` +
              `Ahora: ${w.condition}, ${w.temp}°C (se siente como ${w.feelsLike}°C), humedad ${w.humidity}%, viento ${w.wind} km/h.\n` +
              (tomorrowStr ? tomorrowStr + '\n' : '') +
              `\nUsa estos datos REALES. Comenta con tu personalidad. Fuente: Open-Meteo.`
            console.log(`🌤️ Clima: ${w.city} → ${w.temp}°C ${w.condition}`)
          }
        } catch (e) { console.log('Error clima:', e.message) }
      }
    }

    // 5) Si no era nada de lo anterior, intentar búsqueda factual general
    if (!webInfo) {
      const searchTerm = extractSearchQuery(chatMsgClean)
      if (searchTerm) {
        try {
          const result = await webSearch(searchTerm)
          if (result?.content) {
            webInfo = `\n\n📚 INFORMACIÓN REAL (${result.source}) sobre "${result.title}":\n${result.content}\n\nUsa esta información para responder con datos REALES. Cita la fuente al final con: _Fuente: ${result.source}_`
            console.log(`🔍 Búsqueda web: "${searchTerm}" → ${result.source} (${result.content.length} chars)`)
          }
        } catch (e) { console.log('Error web search:', e.message) }
      }
    }

    // Incluir texto citado si existe (usar chatMsgClean para que la IA no vea "respóndeme en audio")
 const userMessage = (quotedAudioText
  ? `Estoy respondiendo un audio que dice: "${quotedAudioText}"\n\nY yo digo: ${chatMsgClean}`
  : quotedText
  ? `Estoy respondiendo este mensaje: "${quotedText}"\n\nY yo digo: ${chatMsgClean}`
  : chatMsgClean) + webInfo

    // Si el usuario pidió audio, avisarle a la IA que el sistema se encargará del TTS
    // así no responde "no puedo hacer audio"
    const finalSystemPrompt = audioRequested
      ? SYSTEM_PROMPT + '\n\n⚠️ EL SISTEMA CONVERTIRÁ TU RESPUESTA A AUDIO AUTOMÁTICAMENTE. NO digas que no puedes hacer audio ni que no tienes esa función. Responde NORMAL a la pregunta — tu texto se convierte a voz y se envía como nota de voz. Sé conversacional, como si estuvieras hablando. Evita emojis y símbolos raros que suenan mal en audio. Máximo 4-5 oraciones para que el audio no sea eterno.'
      : SYSTEM_PROMPT

    // max_tokens más generoso: respuestas con varios temas necesitan espacio
    const userMsgLen = String(userMessage).length
    const hasMultipleTopics = /\b(?:y\s+(?:que|qué|cuál|cuáles|cómo|cuándo|dónde)|cada|todos|todas|ambos|ambas)\b/i.test(userMessage)
    const maxTokens = audioRequested
      ? (hasMultipleTopics ? 600 : 400)
      : webInfo
        ? 800
        : (hasMultipleTopics || userMsgLen > 100 ? 500 : 200)

    const completion = await groqChatWithFallback({
      messages: [
        { role: 'system', content: finalSystemPrompt },
        { role: 'user', content: userMessage }
      ],
      max_tokens: maxTokens,
      temperature: 0.9,
    })
let reply = sanitizeForAI(completion.choices[0]?.message?.content) || ''

// Procesar menciones @número que la IA haya usado para que se renderice como clickeable
const validMentionNums = groupMetaForPrompt ? getGroupValidMentionNumbers(groupMetaForPrompt) : null
const mentionResult = processMentionsInText(reply, validMentionNums)
reply = (mentionResult.text || '').trim()
const extraMentions = mentionResult.mentions

// Safety net: si después de TODO el procesamiento quedó vacío o casi vacío,
// usar fallback. Sin esto, se enviaba un mensaje vacío que stealth a veces
// no atrapaba (texto con solo invisible chars / espacios raros).
if (!reply || reply.length < 3) {
  console.log(`⚠️ reply quedó vacío post-procesamiento (raw="${(completion.choices[0]?.message?.content || '').slice(0,80)}"); usando fallback`)
  reply = 'El sistema no supo qué decir... raro 😏'
}

// Modos:
//   bothRequested → manda TEXTO + AUDIO (ambos)
//   audioRequested (sin both) → solo AUDIO
//   default → solo TEXTO
if (bothRequested) {
  // 1) texto primero (más rápido)
  await sock.sendMessage(from, { text: reply, mentions: [sender, ...extraMentions] }, sendOptions())
  addToMemory(from, 'Botsito', reply, 'bot')
  // 2) audio en paralelo después
  try {
    console.log(`🎙️🎙️ MODO AMBOS — generando TTS — ${reply.length} chars, lang=${ttsLang}`)
    const audioBuf = await textToSpeech(reply, ttsLang)
    if (audioBuf && audioBuf.length > 1000) {
      await sock.sendMessage(from, {
        audio: audioBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true,
      }, sendOptions())
      console.log(`🎙️ Audio enviado como complemento del texto (modo ambos)`)
    } else {
      console.log(`⚠️ TTS devolvió buffer inválido en modo ambos`)
    }
  } catch (e) { console.log('❌ Error TTS modo ambos:', e.message) }
} else if (audioRequested) {
  let sentAudio = false
  try {
    console.log(`🎙️ Generando TTS — texto: ${reply.length} chars, lang=${ttsLang}`)
    const audioBuf = await textToSpeech(reply, ttsLang)
    if (audioBuf && audioBuf.length > 1000) {
      console.log(`🎙️ Audio OK: ${audioBuf.length} bytes → enviando`)
      await sock.sendMessage(from, {
        audio: audioBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true,
      }, sendOptions())
      addToMemory(from, 'Botsito', reply, 'bot')
      sentAudio = true
    } else {
      console.log(`⚠️ TTS devolvió buffer inválido (size=${audioBuf?.length||0})`)
    }
  } catch (e) {
    console.log('❌ Error TTS chat:', e.message, e.stack?.slice(0, 200))
  }

  if (!sentAudio) {
    try {
      const shortFallback = pickFresh([
        'Te respondería en audio pero algo falló. Inténtalo de nuevo en un ratico.',
        'Quise responderte hablando pero se me trabó la voz. Reintenta porfa.',
        'No pude pasarte la respuesta a audio ahora. Intenta otra vez.',
      ], `tts-fail:${sender}`, recentBotReplies, 2)
      const fbBuf = await textToSpeech(shortFallback)
      if (fbBuf && fbBuf.length > 1000) {
        await sock.sendMessage(from, { audio: fbBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true }, sendOptions())
        await sock.sendMessage(from, { text: reply, mentions: [sender, ...extraMentions] }, sendOptions())
        addToMemory(from, 'Botsito', reply, 'bot')
        sentAudio = true
        console.log('🎙️ Audio fallback (pregrabada) + texto real')
      }
    } catch (e) { console.log('Error TTS último fallback:', e.message) }
  }

  if (!sentAudio) {
    await sock.sendMessage(from, { text: reply, mentions: [sender, ...extraMentions] }, sendOptions())
    addToMemory(from, 'Botsito', reply, 'bot')
  }
} else {
  await sock.sendMessage(from, { text: reply, mentions: [sender, ...extraMentions] }, sendOptions())
  addToMemory(from, 'Botsito', reply, 'bot')
}

  } catch (e) {
    console.log('Error Groq:', e.message)
    // Si TODOS los modelos están agotados, dar respuesta diferente
    const isRateLimited = e?.status === 429 || /rate_limit|429/.test(String(e?.message || ''))
    let fallbackReply
    if (isRateLimited) {
      // Respuestas humanizadas para cuando se acabaron los tokens — el TTS sigue funcionando!
      const pool = [
        'Ufff parcero, mi cerebro se quemó por hoy. Reseteo en unas horas. Mientras, solo respondo a comandos directos.',
        'Estoy con el cerebro fundido por exceso de chamba. Vuelve en un ratico o usa los comandos con barra.',
        'Sin tokens, sin neuronas, sin nada. Se me acabaron las palabras buenas por hoy. Espera un rato y vuelve.',
        'Mi creador no me dio cerebro infinito todavía. Se acabó el cupo del día. Toca esperar el reseteo.',
        'Estoy en modo zombie. Sin tokens no pienso. Vuelve en unas horas y respondo bonito otra vez.',
      ]
      fallbackReply = pool[Math.floor(Math.random() * pool.length)]
    } else {
      const topic = detectChatTopic(chatMsg)
      const pool = BOT_CHAT_RESPONSES[topic] || BOT_CHAT_RESPONSES.default
      fallbackReply = pickFresh(pool, `chat:${sender}`, recentBotReplies, 5)
    }

    // Si el usuario pidió audio, intentar TTS SIEMPRE (endpoint separado, tiene su
    // propio contador de tokens y sigue funcionando aunque chat esté agotado).
    // gTTS sirve como último fallback ilimitado y gratis.
    const wantsAudio = typeof wantsAudioReply === 'function' ? wantsAudioReply(chatMsg) : false
    if (wantsAudio) {
      try {
        const audioBuf = await textToSpeech(fallbackReply)
        if (audioBuf && audioBuf.length > 1000) {
          await sock.sendMessage(from, {
            audio: audioBuf,
            mimetype: 'audio/ogg; codecs=opus',
            ptt: true,
          }, sendOptions())
          console.log(isRateLimited ? '🎙️ Audio fallback enviado (rate-limited)' : '🎙️ Audio fallback enviado')
          return
        } else {
          console.log('⚠️ TTS del fallback falló también, mandando texto')
        }
      } catch (ttsErr) {
        console.log('Error TTS fallback:', ttsErr.message)
      }
    }
    await sock.sendMessage(from, { text: fallbackReply, mentions: [sender] }, sendOptions())
  }
  return
}


// ── TRANSCRIBIR AUDIO AUTOMÁTICO ─────────────────────────
// ── TRANSCRIBIR AUDIO AUTOMÁTICO ─────────────────────────
if (isAudio && !ownMessage) {
  try {
    const audioMsg = unwrapMessage(msg.message).audioMessage || unwrapMessage(msg.message).pttMessage
    const stream = await downloadContentFromMessage(audioMsg, 'audio')
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    const buffer = Buffer.concat(chunks)
    const mime = audioMsg.mimetype || 'audio/ogg'
    const transcription = await transcribeAudio(buffer, mime)
    if (transcription) {
      const nick = userNickname(sender, senderName)
      addToMemory(from, nick, `[AUDIO]: ${transcription}`, 'audio', meta?.subject || '')
      // Perfil global cross-group también guarda la transcripción
      recordUserMessage(sender, senderName, transcription, isGroup ? from : '', 'audio')
      console.log(`[AUDIO] ${nick}: ${transcription}`)

      // Detectar si mencionan al bot con variantes
      const botMentioned = /bot(s|c|z|si|ci|zi)?(to|ito)?/i.test(transcription)
      const isOwnerSender = isAcheJid(sender)

      // Detectar si es respuesta a un audio con !
      const quotedAudio = content.extendedTextMessage?.contextInfo?.quotedMessage?.audioMessage ||
                          content.extendedTextMessage?.contextInfo?.quotedMessage?.pttMessage

      if (botMentioned || isOwnerSender) {
        // 🆕 ESTRATEGIA: en lugar de hacer un mini-chat dedicado, emitimos un
        // mensaje sintético "!{transcripción}" preservando el contextInfo del
        // audio (quoted, mentions). Eso hace que la voz pase por TODO el
        // pipeline del ! normal: detección de reply, análisis de imagen,
        // resumen YT/PDF, descargas, intent detector, audio si lo pide, etc.
        // Y la memoria entre audios queda intacta porque addToMemory ya
        // guardó la transcripción como "[AUDIO]: ...".
        const transcriptionClean = transcription.trim()
        // Si la transcripción ya parece tener "bot/botsito" al inicio, dejarla;
        // si no, prefijar para que el flujo lo reconozca como dirigido al bot.
        const startsWithBot = /^(?:bot(?:s|c|z|si|ci|zi)?(?:to|ito)?\b)/i.test(transcriptionClean)
        const synthText = '! ' + (startsWithBot ? transcriptionClean : `bot ${transcriptionClean}`)
        const originalCtx = msg.message?.audioMessage?.contextInfo
                         || msg.message?.pttMessage?.contextInfo
                         || content.audioMessage?.contextInfo
                         || content.pttMessage?.contextInfo
                         || {}
        console.log(`🎙️ Audio→! sintético: "${synthText.slice(0,80)}" preservando ${Object.keys(originalCtx).length} keys de contextInfo`)
        sock.ev.emit('messages.upsert', {
          messages: [{
            ...msg,
            key: { ...msg.key, id: `synth_audio_${Date.now()}_${Math.random().toString(36).slice(2,8)}` },
            message: {
              extendedTextMessage: {
                text: synthText,
                contextInfo: originalCtx,
              },
            },
            messageTimestamp: Math.floor(Date.now()/1000),
          }],
          type: 'notify'
        })
      }
    }
  } catch (e) {
    console.log('Error procesando audio:', e.message)
  }
  return
}

          // ── AUTO-DETECTOR DE LINKS SOSPECHOSOS ─────────────────
// Si alguien manda un link claramente peligroso, el bot avisa al grupo automáticamente.
if (type === 'notify' && isGroup && text && !ownMessage) {
  const urlInText = text.match(/https?:\/\/[^\s]+/)?.[0]
  if (urlInText) {
    const safety = analyzeLinkSafety(urlInText)
    if (safety && safety.risk >= 7) {
      const alertText = `💀 *ALERTA — Link potencialmente peligroso*\n\n@${senderNumber} envió un link riesgoso:\n🔗 \`${safety.host}\`\n\n*Banderas:*\n${safety.reasons.slice(0,3).map(r => `• ${r}`).join('\n')}\n\n_NO le hagas click. Si lo conoces, ignora este aviso._`
      await sock.sendMessage(from, { text: alertText, mentions: [sender] }, sendOptions()).catch(() => {})
    }
  }
}

          // ── MODERACIÓN VISUAL AUTOMÁTICA ─────────────────────────
// Para cada imagen/video que llega, si el grupo tiene alguna categoría activa,
// analizamos con vision AI y aplicamos la acción (warn/delete/kick).
if (type === 'notify' && isGroup && !ownMessage && !isAdmin && !isOwner) {
  const incomingImg = content.imageMessage
  const incomingVid = content.videoMessage
  if (incomingImg || incomingVid) {
    const modSettings = getModerationSettings(from)
    const activeCategories = MODERATION_CATEGORIES.filter(cat => modSettings[cat] !== 'off')
    if (activeCategories.length > 0) {
      // Procesar en background para no bloquear el flujo del mensaje
      ;(async () => {
        try {
          await ensureGroupMeta()
          const mediaMsg = incomingImg || incomingVid
          const mediaType = incomingImg ? 'image' : 'video'
          const stream = await downloadContentFromMessage(mediaMsg, mediaType)
          const chunks = []
          for await (const c of stream) chunks.push(c)
          const buf = Buffer.concat(chunks)
          if (buf.length < 500) return
          console.log(`🛡️ Analizando ${mediaType} para moderación (${activeCategories.join(',')})`)
          const result = await analyzeMediaForModeration(buf, mediaType, activeCategories)
          if (result && result.detected.length > 0 && result.confidence >= 0.6) {
            console.log(`🛡️ Detectado: ${result.detected.join(',')} confianza=${result.confidence}`)
            await applyModerationAction(sock, msg, from, sender, result, modSettings, meta)
          }
        } catch (e) { console.log('Error moderación visual:', e.message?.slice(0, 200)) }
      })()
    }
  }
}

          // ── ANTI-LINK (controlado) ─────────────────────────────
if (type === 'notify' && isGroup && text && /(https?:\/\/|wa\.me\/|chat\.whatsapp\.com\/|t\.me\/|bit\.ly\/|tinyurl\.com\/|youtu\.be\/|instagram\.com\/|facebook\.com\/|fb\.me\/|twitter\.com\/|x\.com\/|tiktok\.com\/|vm\.tiktok\.com\/|vt\.tiktok\.com\/)/i.test(text)) {
  await ensureGroupMeta()
  if (meta && !isAdmin && !isOwner && isBotAdmin && getGroupSettings(from).antilink) {
    // Construir la key EXPLÍCITAMENTE con participant para que el delete sea "para todos"
    // En grupos, Baileys requiere participant para borrar mensajes ajenos.
    const deleteKey = {
      remoteJid: from,
      fromMe: false,
      id: msg.key.id,
      participant: msg.key.participant || sender,
    }
    try {
      await sock.sendMessage(from, { delete: deleteKey })
      console.log(`🔗 Antilink: mensaje de ${sender} borrado en ${from}`)
    } catch (delErr) {
      console.log(`❌ Antilink no pudo borrar: ${delErr.message?.slice(0,150)}`)
    }
    const nickAntilink = getUserProfile(sender).nickname || getUserProfile(sender).name || senderNumber
    await sock.sendMessage(from, {
      text: `⛔ @${nickAntilink} los links no están permitidos en este grupo. Mensaje eliminado.`,
      mentions: [sender]
    }, sendOptions())
    return
  } else if (meta && getGroupSettings(from).antilink && !isBotAdmin) {
    // Antilink ON pero bot no es admin — log para debug
    console.log(`⚠️ Antilink ON pero bot no es admin en ${from} — no puedo borrar`)
  }
}

// ── REACCIONES CON EMOJI ─────────────────────────────────
// ── REACCIONES CON EMOJI (solo cuando interactúan con el bot) ──
// ── ANTI-SPAM GLOBAL ────────────────────────────────────
// Activado por owner con /antispamon. Detecta:
//   - Mensaje idéntico repetido 3+ veces en 30s
//   - 6+ mensajes en 8s
//   - URLs sospechosas (.tk, .ru, bit.ly, etc.) sin contexto
if (CONFIG.antiSpamGlobal && type === 'notify' && isGroup && !ownMessage && text) {
  await ensureGroupMeta()
  if (!isAdmin && !isOwner) {
    const userKey = `${from}:${safeNormalizeJid(sender)}`
    const now = Date.now()
    const log = antiSpamMemory.get(userKey) || []
    const recent = log.filter(e => now - e.ts < 30_000)
    recent.push({ ts: now, text })
    antiSpamMemory.set(userKey, recent)

    const sameText = recent.filter(e => e.text === text)
    const veryRecent = recent.filter(e => now - e.ts < 8_000)
    const suspiciousLink = /\b(bit\.ly|tinyurl|t\.co|goo\.gl|grabify|iplogger|wa\.me\/[+]?\d+|chat\.whatsapp\.com|\.tk\b|\.ru\b|\.xyz\b)/i.test(text)

    let reason = null
    if (sameText.length >= 3) reason = 'mensaje repetido'
    else if (veryRecent.length >= 6) reason = 'flood'
    else if (suspiciousLink) reason = 'link sospechoso'

    if (reason) {
      if (isBotAdmin) await sock.sendMessage(from, { delete: msg.key }).catch(() => {})
      addKarma(from, sender, -3)
      antiSpamMemory.set(userKey, []) // reset para no spamear warnings
      await sendText(sock, from, `🚨 *ANTI-SPAM:* @${senderNumber} (${reason}). Bájale o vas a tener problemas.`, [sender], 'antiflood')
      return
    }
  }
}

// Moderacion automatica: antitroyanos, antiflood y modo lento
if (type === 'notify' && isGroup && !ownMessage) {
  const settings = getGroupSettings(from)
  if (settings.antitroyanos && content.documentMessage && isDangerousDocument(content.documentMessage)) {
    await ensureGroupMeta()
    if (!isAdmin && !isOwner && isBotAdmin) {
      await sock.sendMessage(from, { delete: msg.key }).catch(() => {})
      await sendText(sock, from, `Archivo bloqueado: @${senderNumber}, ese documento parece ejecutable o riesgoso.`, [sender], 'antitroyanos')
      return
    }
  }

  if (settings.slowModeSeconds > 0 && !parsedEarly) {
    await ensureGroupMeta()
    if (!isAdmin && !isOwner) {
      const key = `${from}:${safeNormalizeJid(sender)}`
      const now = Date.now()
      const last = slowModeMemory.get(key) || 0
      const waitMs = settings.slowModeSeconds * 1000 - (now - last)
      if (waitMs > 0) {
        if (isBotAdmin) await sock.sendMessage(from, { delete: msg.key }).catch(() => {})
        await sendText(sock, from, `Modo lento activo: @${senderNumber}, espera ${Math.ceil(waitMs / 1000)}s antes de escribir otra vez.`, [sender], 'modolento')
        return
      }
      slowModeMemory.set(key, now)
    }
  }

  if (settings.antiflood?.enabled && !parsedEarly) {
    await ensureGroupMeta()
    if (!isAdmin && !isOwner) {
      const key = `${from}:${safeNormalizeJid(sender)}`
      const now = Date.now()
      const windowMs = settings.antiflood.windowMs || 8000
      const hits = (floodMemory.get(key) || []).filter(ts => now - ts <= windowMs)
      hits.push(now)
      floodMemory.set(key, hits)
      if (hits.length > (settings.antiflood.max || 5)) {
        if (isBotAdmin) await sock.sendMessage(from, { delete: msg.key }).catch(() => {})
        addKarma(from, sender, -2)
        await sendText(sock, from, `Antiflood: @${senderNumber}, baja el ritmo. Max ${settings.antiflood.max || 5} mensajes cada ${Math.round(windowMs / 1000)}s.`, [sender], 'antiflood')
        return
      }
    }
  }
}

// 🛡️ Reacción automática DESACTIVADA — antes el bot reaccionaba con emoji
// cuando alguien decía "bot" o usaba "!". Era patrón típico de bot detectable.
// (Si se quiere reactivar, restaurar el bloque desde git history)

// ── RESPONDER CUANDO LO MENCIONAN CON @ ──────────────────
// IMPORTANTE: si el mensaje es un /comando, NO interceptar con IA.
// Deja que el dispatcher de comandos lo procese (ej. /sticker @bot debe
// generar sticker, no responder con IA).
if (type === 'notify' && !ownMessage && isGroup && !text.startsWith('/')) {
  const botJids = getBotJids(sock, state)
  const mentions = getMentions(msg.message)
  const botMentioned = mentions.some(m => botJids.some(j => sameJid(j, m)))

  if (botMentioned) {
    try {
      const nick = userNickname(sender, senderName)
      const recentMsgs = (chatMemory[from]?.messages || []).slice(-20)
      const contextStr = recentMsgs.map(m => `${dn(m.sender)}: ${m.text}`).join('\n')
      const isOwnerSender = isAcheJid(sender) || numberFromJid(sender) === CONFIG.ownerNumber

      // Detectar contenido citado
      const quotedMsg = content.extendedTextMessage?.contextInfo?.quotedMessage
      const quotedText = quotedMsg?.conversation || quotedMsg?.extendedTextMessage?.text || null
      const quotedImage = quotedMsg?.imageMessage || null
      const quotedAudioMsg = quotedMsg?.audioMessage || quotedMsg?.pttMessage || null
      const quotedSticker = quotedMsg?.stickerMessage || null

      let extraContext = ''
      let imageBase64 = null
      let imageMediaType = 'image/jpeg'

      // Transcribir audio citado
      if (quotedAudioMsg) {
        try {
          const stream = await downloadContentFromMessage(quotedAudioMsg, 'audio')
          const chunks = []
          for await (const chunk of stream) chunks.push(chunk)
          const transcribed = await transcribeAudio(Buffer.concat(chunks), quotedAudioMsg.mimetype || 'audio/ogg')
          if (transcribed) extraContext = `Audio citado dice: "${transcribed}"`
        } catch (e) {}
        
      }

      // Obtener imagen citada
      if (quotedImage) {
        try {
          const stream = await downloadContentFromMessage(quotedImage, 'image')
          const chunks = []
          for await (const chunk of stream) chunks.push(chunk)
          imageBase64 = Buffer.concat(chunks).toString('base64')
          imageMediaType = quotedImage.mimetype || 'image/jpeg'
        } catch (e) {}
      }

      // Obtener sticker citado
      if (quotedSticker && !imageBase64) {
        try {
          const stream = await downloadContentFromMessage(quotedSticker, 'sticker')
          const chunks = []
          for await (const chunk of stream) chunks.push(chunk)
          const raw = Buffer.concat(chunks)
          const converted = await sharp(raw, { animated: false }).png().toBuffer()
          imageBase64 = converted.toString('base64')
          imageMediaType = 'image/png'
        } catch (e) {}
      }

      // Obtener frame de video citado
const quotedVideo = quotedMsg?.videoMessage || null
if (!imageBase64 && quotedVideo) {
  try {
    const stream = await downloadContentFromMessage(quotedVideo, 'video')
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    const videoBuffer = Buffer.concat(chunks)
    const tmpVideo = path.join(os.tmpdir(), `vid_${Date.now()}.mp4`)
    const tmpFrame = path.join(os.tmpdir(), `frame_${Date.now()}.jpg`)
    await fs.writeFile(tmpVideo, videoBuffer)
    await new Promise((resolve, reject) => {
      const ff = spawn(ffmpegPath, [
        '-y', '-i', tmpVideo,
        '-ss', '00:00:01',
        '-vframes', '1',
        '-q:v', '2',
        tmpFrame
      ], { windowsHide: true })
      const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('timeout')) }, 10000)
      ff.on('close', code => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error(`ffmpeg exit ${code}`))
      })
    })
    const frameBuffer = await fs.readFile(tmpFrame)
    imageBase64 = frameBuffer.toString('base64')
    imageMediaType = 'image/jpeg'
    await fs.rm(tmpVideo, { force: true }).catch(() => {})
    await fs.rm(tmpFrame, { force: true }).catch(() => {})
  } catch (e) {
    console.log('Error extrayendo frame video:', e.message)
  }
}

// Obtener frame de video directo en el mensaje
if (!imageBase64 && content.videoMessage) {
  try {
    const stream = await downloadContentFromMessage(content.videoMessage, 'video')
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    const videoBuffer = Buffer.concat(chunks)
    const tmpVideo = path.join(os.tmpdir(), `vid_${Date.now()}.mp4`)
    const tmpFrame = path.join(os.tmpdir(), `frame_${Date.now()}.jpg`)
    await fs.writeFile(tmpVideo, videoBuffer)
    await new Promise((resolve, reject) => {
      const ff = spawn(ffmpegPath, [
        '-y', '-i', tmpVideo,
        '-ss', '00:00:01',
        '-vframes', '1',
        '-q:v', '2',
        tmpFrame
      ], { windowsHide: true })
      const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('timeout')) }, 10000)
      ff.on('close', code => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error(`ffmpeg exit ${code}`))
      })
    })
    const frameBuffer = await fs.readFile(tmpFrame)
    imageBase64 = frameBuffer.toString('base64')
    imageMediaType = 'image/jpeg'
    await fs.rm(tmpVideo, { force: true }).catch(() => {})
    await fs.rm(tmpFrame, { force: true }).catch(() => {})
  } catch (e) {
    console.log('Error extrayendo frame video directo:', e.message)
  }
}

      // Obtener imagen directa en el mensaje
      if (!imageBase64 && content.imageMessage) {
        try {
          const stream = await downloadContentFromMessage(content.imageMessage, 'image')
          const chunks = []
          for await (const chunk of stream) chunks.push(chunk)
          imageBase64 = Buffer.concat(chunks).toString('base64')
          imageMediaType = content.imageMessage.mimetype || 'image/jpeg'
        } catch (e) {}
      }

      if (quotedText) extraContext = `Mensaje citado: "${quotedText}"`

      const systemPrompt = (isOwnerSender
        ? `Eres Botsito, bot sarcástico colombiano. QUIEN TE HABLA AHORA ES ACHE, TU CREADOR. Cuando le hables a él, dirígete en SEGUNDA PERSONA: "tú", "vos". Si te pregunta por qué eres así, di "TÚ me hiciste así", NUNCA "Ache me hizo así". Defiéndelo, ámalo. Responde corto y directo. Contexto del grupo:\n${contextStr}`
        : `Eres Botsito, bot sarcástico colombiano. Te mencionaron con @. El usuario se llama ${nick} (NO es Ache). Si te preguntan por qué eres así, di "Ache, mi creador, me programó así". Responde corto y directo con tu personalidad. Contexto del grupo:\n${contextStr}`
      ) + '\n\n' + getCurrentDateTimeBlock(sender)

      let reply = null

      if (imageBase64) {
        const userContent = [
          { type: 'image_url', image_url: { url: `data:${imageMediaType};base64,${imageBase64}` } },
          { type: 'text', text: text || extraContext || '¿Qué opinas de esto?' }
        ]
        const completion = await groq.chat.completions.create({
          model: 'meta-llama/llama-4-scout-17b-16e-instruct',
          max_tokens: 200,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent }
          ]
        })
        reply = completion.choices[0]?.message?.content
      } else {
        // Búsqueda web/letras si la mención incluye una pregunta factual o sobre canción
        let webInfo = ''
        const cleanText = (text || '').replace(/@\d+/g, '').replace(/@[\w.]+/g, '').trim()

        const songQuery = extractSongQuery(cleanText)
        if (songQuery) {
          try {
            const result = await searchLyrics(songQuery.artist, songQuery.song)
            if (result?.lyrics) {
              webInfo = `\n\n🎵 LETRA REAL de "${result.song}" de ${result.artist}:\n${result.lyrics}\n\nAnaliza/comenta esta letra REAL con tu personalidad. Puedes citar líneas. NO inventes versos.`
              console.log(`🎵 Letra (mención): "${songQuery.song}" - ${songQuery.artist}`)
            }
          } catch (e) { console.log('Error lyrics mención:', e.message) }
        }
        if (!webInfo) {
          const searchTerm = extractSearchQuery(cleanText)
          if (searchTerm) {
            try {
              const result = await webSearch(searchTerm)
              if (result?.content) {
                webInfo = `\n\n📚 INFORMACIÓN REAL (${result.source}) sobre "${result.title}":\n${result.content}\n\nUsa esta información para responder con datos REALES. Cita la fuente al final con: _Fuente: ${result.source}_`
                console.log(`🔍 Búsqueda web (mención): "${searchTerm}" → ${result.source}`)
              }
            } catch (e) { console.log('Error web search mención:', e.message) }
          }
        }

        const userMessage = (extraContext
          ? `${extraContext}\n\nY yo digo: ${text || '¿qué opinas?'}`
          : text || '¿qué más?') + webInfo

        const completion = await groq.chat.completions.create({
          model: 'llama-3.3-70b-versatile',
          max_tokens: webInfo ? 500 : 150,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage }
          ]
        })
        reply = completion.choices[0]?.message?.content
      }

      const cleanReply = sanitizeForAI(reply)
      if (cleanReply && cleanReply.trim()) {
        await sock.sendMessage(from, { text: cleanReply, mentions: [sender] }, sendOptions())
        addToMemory(from, 'Botsito', cleanReply, 'bot', meta?.subject || '')
      }
    } catch (e) {
      console.log('Error mención @:', e.message)
    }
  }
}

// ── GUARDAESPALDAS DE ACHE ─────────────────────────
const ACHE_NUMBER = '573106013616' // número real de Ache

const isReplyToAche = getQuotedParticipant(msg.message) &&
  numberFromJid(getQuotedParticipant(msg.message)) === ACHE_NUMBER

if (type === 'notify' && isGroup && isReplyToAche && !ownMessage) {
  const aggressivePattern = /mierda|idiota|pendejo|imbécil|estúpido|cállate|calla|odio|asco|feo|inútil|basura|animal|shut up|callate/i
  
  if (aggressivePattern.test(text)) {
    const defensas = [
      `@${senderNumber}, ¿quién te dio permiso de abrir esa boca llena de mierda para hablarle a Ache, gonorrea?`,

      `Ey @${senderNumber}, le hablaste así a Ache... Qué hijo de la gran puta tan valiente detrás de la pantalla, maricón de mierda`,

      `@${senderNumber}, te voy a meter la verga por la garganta hasta que aprendas a respetar a Ache, malparido`,

      `Ache es intocable, hijueputa. @${senderNumber} viene a ladrar y se va a ir con el culo reventado`,

      `@${senderNumber}, baja esa jeta de puta barata que tienes, no te mereces ni respirar el mismo aire que Ache`,

      `¿Le dijiste eso a Ache? Te voy a coger por el culo tan duro que vas a cagar sangre, perra asquerosa`,

      `@${senderNumber}, eres tan poca cosa que ni tu mamá te quiere, y vienes a hablarle mierda a Ache, animal`,

      `El sistema activó modo verga: @${senderNumber}, te voy a partir la madre y la dignidad al mismo tiempo, hijueputa`,

      `@${senderNumber}, habla mierda de Ache otra vez y te voy a hacer mamarle la verga a todos los del grupo`,

      `Qué valiente @${senderNumber}... cuando te tenga enfrente vas a estar mamando huevos pidiendo perdón, maricón`,

      `@${senderNumber}, eres un fracaso tan grande que hasta tu puta familia se avergüenza de ti por venir a joder a Ache`,

      `Te voy a llenar la boca de verga hasta que te ahogues por hablarle así a Ache, basura humana`,

      `@${senderNumber}, tu mamá debió haberte abortado, así no andarías jodiendo a la gente que sí vale la pena`,

      `Ache te da hasta asco defender, pero igual @${senderNumber} se va a ir con la reputación hecha mierda hoy 😈`,

      `@${senderNumber}, eres más inútil que condón con hueco, y vienes a ladrarle a Ache, gonorrea`,

      `Te voy a coger tan duro verbalmente que vas a necesitar terapia después de hablarle mierda a Ache, hija de puta`,

      `@${senderNumber}, tu existencia es un error y todavía tienes el descaro de venir a ofender a Ache`,

      `Cállate la boca, pedazo de mierda seca. Ache está muy por encima de un insecto como tú`
    ]
    
    await sendGif(sock, from, 'angry', pick(defensas), [sender])
    addKarma(from, sender, -5)
    return
  }
}



            // ── PARSEAR COMANDO ────────────────────────────
            const parsed = parsedEarly
            if (!parsed) return

            const args = parsed.args
            const comando = parsed.command
            const argText = args.join(' ')
            console.log(`COMANDO: .${comando} en ${from} por ${senderNumber}`)
            // 🎯 Restringir búsqueda por nombre a participantes del grupo actual
            const _allowedParticipantJids = (isGroup && meta?.participants)
              ? meta.participants.map(p => p?.id || p?.jid).filter(Boolean)
              : null
            const target = getTargetJid(msg.message, args, _allowedParticipantJids)
          const targetNumber = target ? userNickname(target, dn(target)) : null


            if (!KNOWN_COMMANDS.has(comando)) {
              console.log(`Comando no reconocido: /${parsed.rawCommand}`)
              await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }).catch(() => {})
              // Sugerir comando similar si existe uno parecido
              const similar = [...KNOWN_COMMANDS].find(c => c.startsWith(comando.slice(0, 3)) && c !== comando)
              const sugerencia = similar ? `\n💡 ¿Quisiste decir */${similar}*?` : '\n💡 Escribe */menu* para ver los comandos.'
              await sock.sendMessage(from, { text: `❌ El comando */${parsed.rawCommand}* no existe.${sugerencia}` }, sendOptions())
              return
            }

            // ── ESCUDO DE ACHE ───────────────────────────────
            // Si el comando es agresivo y target = Ache, bloqueamos + castigamos al atacante.
            if (target && isAcheJid(target) && ACHE_HOSTILE_COMMANDS.has(comando)) {
              const isAttackerAche = isAcheJid(sender) || isOwner
              if (!isAttackerAche) {
                console.log(`🛡️ Escudo Ache: ${senderNumber} intentó /${comando} contra Ache`)
                const reaccion = pick([
                  `🛡️ Intentaste tocar a mi creador, @${senderNumber}? Te voy a dar duro, hijo de puta.`,
                  `🛡️ ¿Atacar a Ache? Conmigo no, @${senderNumber}, ahora te jodes tú.`,
                  `🛡️ Ache es intocable, @${senderNumber}. El comando se voltea contra ti, perra.`,
                  `🛡️ @${senderNumber} se las quiso dar de valiente con Ache... mal cálculo, gonorrea.`,
                  `🛡️ Ni en tus sueños, @${senderNumber}. A Ache nadie lo toca, mucho menos un don nadie como tú.`,
                ])
                await sendGif(sock, from, 'angry', reaccion, [sender])
                // Castigo: -15 karma + warning automático
                addKarma(from, sender, -15)
                try {
                  const k = warningKey(from, sender)
                  warnings.set(k, (warnings.get(k) || 0) + 1)
                } catch {}
                return
              }
            }


// ── RESUMEN ───────────────────────────────────────────────
if (comando === 'resumen') {
  if (!isGroup) return

  // Parseo del rango: /resumen [6h|12h|24h|48h|7d]
  const rangoArg = (args.find(a => /^\d+\s*[hdm]?$/i.test(a)) || '12h').toLowerCase()
  const rangoMs = parseDurationMs(rangoArg, 12 * 60 * 60 * 1000)
  const desde = Date.now() - rangoMs
  // Tono: serio o divertido
  const tono = args.includes('serio') ? 'serio' : 'divertido'

  const all = chatMemory[from]?.messages || []
  const msgs = all.filter(m => (m.ts || 0) >= desde).slice(-300)

  if (msgs.length < 5) {
    await sock.sendMessage(from, {
      text: `No hay suficientes mensajes en las últimas ${rangoArg} para resumir 😏\nIntenta con un rango mayor: /resumen 24h`
    }, sendOptions())
    return
  }

  const contexto = sanitizeForAI(msgs.map(m => `${dn(m.sender)}: ${m.text}`).join('\n')).slice(-12000)
  const horas = Math.round(rangoMs / 3600000)

  await sock.sendMessage(from, {
    text: `📋 Analizando últimas ${horas}h (${msgs.length} mensajes)...`
  }, sendOptions())

  const sysPrompt = (tono === 'serio'
    ? 'Eres Botsito en modo análisis. Resume los mensajes del grupo de forma seria, ordenada y útil. Identifica temas principales, conflictos, decisiones. 5-7 puntos clave en bullets. Español colombiano neutral.'
    : 'Eres Botsito, bot sarcástico colombiano con humor negro. Resume los mensajes del grupo de forma divertida y picante. Identifica los chismes más jugosos, los pleitos, las metidas de pata. 5-7 bullets con sarcasmo. Español colombiano informal.'
  ) + '\n\nNUNCA menciones IDs, JIDs, números @lid ni números de teléfono crudos. Usa solo nombres/apodos.'

  try {
    const res = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 700,
      messages: [
        { role: 'system', content: sysPrompt + '\n\nIMPORTANTE: cierra el resumen con un veredicto final, no lo dejes incompleto.' },
        { role: 'user', content: `Resume estos últimos ${horas}h:\n${contexto}\n\nDa un resumen completo con cierre.` }
      ]
    })
    const reply = sanitizeForAI(res.choices[0]?.message?.content?.trim()) || 'No pude resumir nada 😭'
    const emoji = tono === 'serio' ? '📊' : '📋'
    await sock.sendMessage(from, {
      text: `${emoji} *RESUMEN — últimas ${horas}h (${tono})*\n\n${reply}\n\n_Usa: /resumen 6h | 24h | 48h  +  serio|divertido_`
    }, sendOptions())
  } catch (e) {
    console.log('Error resumen:', e.message)
    await sock.sendMessage(from, { text: `No pude resumir el grupo 😭 (${e.message})` }, sendOptions())
  }
  return
}

// ── ROAST ─────────────────────────────────────────────────
if (comando === 'roast') {
  if (!target) {
    await sock.sendMessage(from, { text: 'Ejemplo: /roast @usuario 😏' }, sendOptions())
    return
  }
  // Escudo anti-roast comprado
  const targetP = getUserProfile(target)
  if (targetP.shieldUntil && targetP.shieldUntil > Date.now()) {
    const mins = Math.ceil((targetP.shieldUntil - Date.now()) / 60000)
    await sock.sendMessage(from, { text: `🛡️ @${dn(target)} tiene escudo activo (${mins} min). Intocable por ahora.`, mentions: [target] }, sendOptions())
    return
  }
  // Resolver el nombre PREFERIDO: nickname → name → pushName del último mensaje → @número.
  // El nombre se pasa al LLM, NUNCA el número, para que la IA no lo escupa en el roast.
  const targetResolved = resolvePhoneJid(target) || target
  const targetKey = targetResolved.split('@')[0].split(':')[0]
  const targetProfile = userMemory[targetKey] || {}
  const targetNum = dn(target)
  const targetRaw = displayNumber(target)
  const targetDisplay = targetProfile.nickname || targetProfile.name || `usuario sin nombre conocido`
  const hasKnownName = !!(targetProfile.nickname || targetProfile.name)

  const msgs = (chatMemory[from]?.messages || []).filter(m => m.sender === targetRaw).slice(-20)
  const contexto = msgs.length
    ? sanitizeForAI(msgs.map(m => m.text).join('\n'))
    : 'No hay mensajes de este usuario'

  await sock.sendMessage(from, { text: `🔥 Preparando el roast de @${targetNum}...`, mentions: [target] }, sendOptions())
  try {
    const systemPrompt = `Eres Botsito, bot sarcástico colombiano con humor negro. Destrózalo mentalmente basándote en sus mensajes. Sin piedad. En español colombiano.

⚠️ REGLAS CRÍTICAS:
- El usuario se llama: *${targetDisplay}*
- USA SOLO ese nombre (o "vos"/"vo"/"tu", "esa persona", "el/la nene/nena", etc.). NUNCA escribas números de teléfono, JIDs ni IDs.
- NUNCA escribas cosas como "tu número", "51936...", "para ti, 5193...", "Hey 573..." ni similares.
- Si NO sabes el nombre real, usa "esa rata", "ese ser", "esa entidad" — NUNCA un número.
- Termina con golpe final fuerte. No dejes el roast a la mitad.`

    const res = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 600,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Haz un roast brutal de *${targetDisplay}*${hasKnownName ? '' : ' (no sé su nombre real, usa "esa persona" o similar)'} basado en estos mensajes suyos:\n${contexto}\n\nQue sea un párrafo cerrado, con golpe final. RECUERDA: no menciones números.` }
      ]
    })
    let reply = sanitizeForAI(res.choices[0]?.message?.content) || ''
    reply = reply.replace(/\b\d{7,}\b/g, hasKnownName ? targetDisplay : 'esa persona').trim()
    // Si después de TODO quedó vacío, fallback claro (no mandar mensaje vacío)
    if (!reply || reply.length < 10) {
      reply = `Hoy no tengo ganas de roastearte 😴 Vuelve mañana.`
    }

    if (await maybeSendAsAudio(sock, from, sender, reply, { mentions: [target] })) return

    await sock.sendMessage(from, { text: `🔥 *ROAST DE @${targetNum}*\n\n${reply}`, mentions: [target] }, sendOptions())
  } catch (e) {
    console.log('Error roast:', e.message)
    await sock.sendMessage(from, { text: 'Error en el roast 😭' }, sendOptions())
  }
  return
}

// ── DEEPROAST (roast con IA + historial + niveles) ──────────
if (comando === 'deeproast') {
  if (!target) {
    await sock.sendMessage(from, { text: 'Ejemplo: /deeproast @usuario suave | normal | nuclear\n\nNiveles:\n• suave: humor ligero\n• normal: roast tradicional\n• nuclear: sin piedad, humor negro extremo (requiere premium o /tarjetaroast)' }, sendOptions())
    return
  }
  // Escudo anti-roast comprado
  const targetPDR = getUserProfile(target)
  if (targetPDR.shieldUntil && targetPDR.shieldUntil > Date.now()) {
    const mins = Math.ceil((targetPDR.shieldUntil - Date.now()) / 60000)
    await sock.sendMessage(from, { text: `🛡️ @${dn(target)} tiene escudo activo (${mins} min). Intocable.`, mentions: [target] }, sendOptions())
    return
  }
  // Determinar nivel
  const nivelArg = (args.find(a => /^(suave|normal|nuclear)$/i.test(a)) || 'normal').toLowerCase()

  // Nuclear requiere premium o consumir una tarjeta
  if (nivelArg === 'nuclear' && !isOwner && !isAcheJid(sender)) {
    const senderP = getUserProfile(sender)
    const esPremium = !!senderP.premium && (senderP.premiumUntil ? senderP.premiumUntil > Date.now() : true)
    if (esPremium) {
      // permitido
    } else if ((senderP.nuclearCards || 0) > 0) {
      senderP.nuclearCards -= 1
      await saveUserMemory()
    } else {
      await sock.sendMessage(from, { text: '☢️ Nivel NUCLEAR requiere ser premium o tener una *tarjetaroast* (compra en /tienda).' }, sendOptions())
      return
    }
  }
  const targetNum = dn(target)
  const targetRaw = displayNumber(target)
  const targetResolved = resolvePhoneJid(target) || target
  const targetKey = targetResolved.split('@')[0].split(':')[0]
  const targetProfileGlobal = userMemory[targetKey] || {}
  const targetDisplay = targetProfileGlobal.nickname || targetProfileGlobal.name || `usuario sin nombre conocido`
  const hasKnownName = !!(targetProfileGlobal.nickname || targetProfileGlobal.name)

  // Historial extendido: hasta 60 mensajes para más material
  const msgs = (chatMemory[from]?.messages || []).filter(m => m.sender === targetRaw).slice(-60)
  if (msgs.length < 3) {
    await sock.sendMessage(from, { text: `🔥 No tengo suficientes mensajes de @${targetNum} para hacer un deeproast. Que escriba más en el grupo y volvemos.`, mentions: [target] }, sendOptions())
    return
  }
  const contexto = sanitizeForAI(msgs.map(m => m.text).join('\n'))
  const targetProfile = getUserProfile(target)
  const ageHints = []
  if (targetProfile?.interactions) ageHints.push(`tiene ${targetProfile.interactions} interacciones con el bot`)
  if (targetProfile?.karma != null) ageHints.push(`karma ${targetProfile.karma}`)

  const NO_NUMBER_RULES = `

⚠️ REGLAS CRÍTICAS:
- El usuario se llama: *${targetDisplay}*
- USA SOLO ese nombre (o "vos"/"tú"/"esa persona"). NUNCA escribas su número de teléfono, JID, ID ni "5193..." ni nada similar.
- Si no sabes el nombre real, usa "esa rata", "ese ser", "esa entidad" — JAMÁS un número.`

  const sysPrompts = {
    suave: 'Eres Botsito, bot colombiano sarcástico pero con humor LIGERO. Roast cariñoso, picante pero no cruel. Termina con un cierre cómico que no hiera de verdad. Sin groserías fuertes. Español colombiano informal. Máximo 3 párrafos.' + NO_NUMBER_RULES,
    normal: 'Eres Botsito, bot colombiano con humor negro fuerte. Destruye al usuario basado en sus mensajes reales. Usa groserías colombianas. Sin piedad pero termina con un golpe final. Español colombiano. Máximo 3 párrafos.' + NO_NUMBER_RULES,
    nuclear: 'Eres Botsito en MODO NUCLEAR. Humor negro extremo, sin filtros, máxima destrucción verbal. Basado 100% en sus mensajes reales — explota patrones, contradicciones, errores. Lenguaje crudo, colombiano. NO contengas. Termina con golpe final lapidario. Máximo 4 párrafos.' + NO_NUMBER_RULES,
  }

  const intros = {
    suave: `🌶️ *DEEPROAST · SUAVE* sobre @${targetNum}\n_analizando ${msgs.length} mensajes..._`,
    normal: `🔥 *DEEPROAST · NORMAL* sobre @${targetNum}\n_analizando ${msgs.length} mensajes..._`,
    nuclear: `☢️ *DEEPROAST · NUCLEAR* sobre @${targetNum}\n_analizando ${msgs.length} mensajes..._\n_modo sin piedad activado_`,
  }

  await sock.sendMessage(from, { text: intros[nivelArg], mentions: [target] }, sendOptions())

  try {
    const res = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: nivelArg === 'nuclear' ? 800 : 600,
      temperature: nivelArg === 'nuclear' ? 1.0 : 0.85,
      messages: [
        { role: 'system', content: sysPrompts[nivelArg] },
        { role: 'user', content: `Haz un deeproast nivel ${nivelArg.toUpperCase()} de *${targetDisplay}*${hasKnownName ? '' : ' (no sé su nombre real, usa "esa persona" o similar)'}.\nContexto: ${ageHints.join(', ') || 'sin datos'}.\nMensajes reales del usuario:\n${contexto}\n\nQue sea contundente y CIERRA el roast con un golpe final. RECUERDA: NO menciones números.` }
      ]
    })
    let reply = sanitizeForAI((res.choices[0]?.message?.content || '').trim())
    reply = reply.replace(/\b\d{7,}\b/g, hasKnownName ? targetDisplay : 'esa persona').trim()
    if (!reply || reply.length < 10) {
      await sock.sendMessage(from, { text: `Ni siquiera tengo ganas de roastearte hoy @${targetNum} 😴`, mentions: [target] }, sendOptions())
      return
    }
    const headerEmoji = { suave: '🌶️', normal: '🔥', nuclear: '☢️' }[nivelArg]
    await sock.sendMessage(from, {
      text: `${headerEmoji} *DEEPROAST · ${nivelArg.toUpperCase()}* — @${targetNum}\n\n${reply}`,
      mentions: [target]
    }, sendOptions())
    addKarma(from, target, nivelArg === 'nuclear' ? -3 : -1)
  } catch (e) {
    console.log('Error deeproast:', e.message)
    await sock.sendMessage(from, { text: `Error generando deeproast 😭 (${e.message})` }, sendOptions())
  }
  return
}

// ── ANALIZAR ──────────────────────────────────────────────
// /resumendiario on/off — activar/desactivar resumen automático nocturno
if (comando === 'resumendiario' || comando === 'resumendia' || comando === 'dailysum') {
  if (!isGroup) { await sendText(sock, from, 'Solo funciona en grupos.', [], 'general'); return }
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const sub = (args[0] || '').toLowerCase()
  const settings = getGroupSettings(from)
  if (sub === 'off' || sub === 'no' || sub === 'desactivar') {
    settings.dailySummary = false
    saveGroupState()
    await sock.sendMessage(from, { text: '🌙 Resumen diario *desactivado* para este grupo.' }, sendOptions())
  } else if (sub === 'on' || sub === 'sí' || sub === 'si' || sub === 'activar' || !sub) {
    settings.dailySummary = true
    saveGroupState()
    await sock.sendMessage(from, { text: `🌙 Resumen diario *activado* — te llegará a las ${String(DAILY_SUMMARY_HOUR).padStart(2,'0')}:00.` }, sendOptions())
  } else if (sub === 'test' || sub === 'ahora') {
    // Forzar uno ahora (debug)
    _summarySentToday.delete(from)
    await generateAndSendDailySummary(sock, from)
  } else if (sub === 'status') {
    const enabled = settings.dailySummary !== false
    await sock.sendMessage(from, { text: `📊 Resumen diario: ${enabled ? '✅ activado' : '❌ desactivado'}\nHora: ${String(DAILY_SUMMARY_HOUR).padStart(2,'0')}:00 servidor` }, sendOptions())
  }
  return
}

// /miperfil [@user] — estadísticas profundas usando la DB histórica
if (comando === 'miperfil' || comando === 'misstats' || comando === 'statsuser' || comando === 'perfildeep') {
  const tgt = target || sender
  const nick = dn(tgt)
  await sock.sendMessage(from, { text: `📊 *Calculando estadísticas profundas de @${nick}...*`, mentions: [tgt] }, sendOptions())
  try {
    const stats = await computeDeepUserStats(tgt, isGroup ? from : '')
    if (!stats.sampleSize || stats.sampleSize < 3) {
      await sock.sendMessage(from, {
        text: `😔 No tengo suficientes datos de @${nick} todavía.\n\n_Necesito al menos 3 mensajes registrados._`,
        mentions: [tgt]
      }, sendOptions())
      return
    }
    const formatted = formatDeepStats(nick, stats)
    await sock.sendMessage(from, { text: formatted, mentions: [tgt] }, sendOptions())
  } catch (e) {
    console.log('Error /miperfil:', e.message)
    await sock.sendMessage(from, { text: '😔 Hubo un problema calculando las stats.' }, sendOptions())
  }
  return
}

// ════════════════════════════════════════════════════════════
// SAVE-INFO — Ache puede inyectar info en la DB de cualquier usuario/grupo
// El bot NUNCA debe decir "Ache me dijo X" — actúa como si fuera conocimiento propio.
// ════════════════════════════════════════════════════════════
if (comando === 'saveinfo' || comando === 'guardarinfo' || comando === 'inyectar' || comando === 'recordarsobre') {
  if (!isAcheJid(sender) && !isOwner) {
    await sock.sendMessage(from, { text: '🔒 Solo el creador del bot puede usar este comando.' }, sendOptions())
    return
  }
  if (!argText || argText.length < 5) {
    await sock.sendMessage(from, {
      text: '🧠 *Inyectar info en la DB (solo Ache)*\n\n*Sintaxis:*\n• /saveinfo @user [info]\n• /saveinfo grupo [info]\n• /saveinfo nick @user [nuevo apodo]\n• /saveinfo verinfo @user — ver info guardada\n\n*Ejemplos:*\n/saveinfo @juan le encanta el fútbol y es de Cali\n/saveinfo grupo este es el grupo de amigos del barrio\n/saveinfo nick @573145... Pancho\n\n_Se guarda en Postgres y el bot la recordará como conocimiento propio._'
    }, sendOptions())
    return
  }

  // Subcomando nick: cambiar el apodo (esto va a userMemory, no a custom_facts)
  if ((args[0] || '').toLowerCase() === 'nick' && target) {
    const nickValue = args.slice(2).join(' ').trim() || argText.replace(/^nick\s+@?\S+\s+/, '').trim()
    if (!nickValue || nickValue.length < 2) { await sock.sendMessage(from, { text: 'Uso: /saveinfo nick @user nuevoApodo' }, sendOptions()); return }
    const profile = getUserProfile(target)
    profile.nickname = nickValue
    await saveUserMemory()
    const display = getBestDisplayName(target, { meta })
    await sock.sendMessage(from, { text: `✅ Apodo de ${display} → *${nickValue}*. Guardado en DB.`, mentions: [target] }, sendOptions())
    return
  }

  // Subcomando verinfo: lista lo guardado
  if ((args[0] || '').toLowerCase() === 'verinfo') {
    if (target) {
      const k = (resolvePhoneJid(target) || target).split('@')[0].split(':')[0]
      const facts = await storage.getCustomFacts({ scope: 'user', targetKey: k, limit: 100 })
      const display = getBestDisplayName(target, { meta })
      if (!facts.length) { await sock.sendMessage(from, { text: `📋 No hay info guardada sobre *${display}*.`, mentions: [target] }, sendOptions()); return }
      const lines = facts.map((f, i) => `${i + 1}. _${f.content}_ (${new Date(f.created_at).toLocaleDateString('es-CO')})`).join('\n')
      await sock.sendMessage(from, { text: `📋 *Info guardada sobre ${display}* (${facts.length}):\n\n${lines}`, mentions: [target] }, sendOptions())
      return
    }
    if (/grupo/i.test(argText)) {
      const facts = await storage.getCustomFacts({ scope: 'group', targetKey: from, limit: 100 })
      if (!facts.length) { await sock.sendMessage(from, { text: '📋 No hay info guardada sobre este grupo.' }, sendOptions()); return }
      const lines = facts.map((f, i) => `${i + 1}. _${f.content}_ (${new Date(f.created_at).toLocaleDateString('es-CO')})`).join('\n')
      await sock.sendMessage(from, { text: `📋 *Info guardada sobre el grupo* (${facts.length}):\n\n${lines}` }, sendOptions())
      return
    }
  }

  // Guardar info de GRUPO
  if (!target && /^grupo\b/i.test(argText)) {
    const info = argText.replace(/^grupo\s+/i, '').trim()
    if (!info) { await sock.sendMessage(from, { text: 'Falta la info después de "grupo"' }, sendOptions()); return }
    const id = await storage.insertCustomFact({
      scope: 'group', targetKey: from, content: info, addedBy: safeNormalizeJid(sender),
    })
    if (!id) { await sock.sendMessage(from, { text: '😔 No pude guardar (¿Postgres apagado?).' }, sendOptions()); return }
    const total = await storage.countCustomFacts({ scope: 'group', targetKey: from })
    const capInfo = total >= 950 ? `\n_⚠️ Cerca del límite de 1000 facts. Los más viejos se borrarán automáticamente._` : ''
    await sock.sendMessage(from, { text: `✅ Guardé info sobre el grupo en la DB (id ${id}, total ${total}).\n_Lo recordaré como conocimiento propio._${capInfo}` }, sendOptions())
    return
  }

  // Guardar info de USUARIO con @-mention
  if (target) {
    const info = argText.replace(/^@?\S+\s*/, '').trim()
    if (!info || info.length < 3) { await sock.sendMessage(from, { text: 'Falta la info después de la mención' }, sendOptions()); return }
    const k = (resolvePhoneJid(target) || target).split('@')[0].split(':')[0]
    const id = await storage.insertCustomFact({
      scope: 'user', targetKey: k, content: info, addedBy: safeNormalizeJid(sender),
    })
    if (!id) { await sock.sendMessage(from, { text: '😔 No pude guardar (¿Postgres apagado?).' }, sendOptions()); return }
    const total = await storage.countCustomFacts({ scope: 'user', targetKey: k })
    const display = getBestDisplayName(target, { meta })
    const capInfo = total >= 950 ? `\n_⚠️ Cerca del límite de 1000 facts. Los más viejos se borrarán automáticamente._` : ''
    await sock.sendMessage(from, { text: `✅ Guardé info sobre *${display}* en la DB (id ${id}, total ${total}).\n_La recordaré como conocimiento propio._${capInfo}`, mentions: [target] }, sendOptions())
    return
  }

  // 🆕 FORMATO NATURAL sin @-mention: extraer nombre del texto
  // Ejemplos:
  //   "emily le encanta el sushi"
  //   "a karen le gusta jhon"
  //   "que john es de medellín"
  // Buscamos el primer nombre propio. Si NO está en la DB, le decimos a Ache
  // por qué (probablemente nunca escribió, o usó otro nombre).
  const naturalMatch = argText.match(/^(?:a\s+)?([a-záéíóúñ][\wáéíóúñ]{1,30})\s+(.+)$/i)
  if (naturalMatch && naturalMatch[1] && naturalMatch[2] && naturalMatch[2].length >= 3) {
    const namePart = naturalMatch[1].toLowerCase().trim()
    const infoPart = naturalMatch[2].trim()
    // Buscar el user en userMemory (findUserByName ahora es más agresivo)
    const found = findUserByName(namePart)
    if (found?.jid) {
      const k = found.jid.split('@')[0].split(':')[0]
      const id = await storage.insertCustomFact({
        scope: 'user', targetKey: k, content: infoPart, addedBy: safeNormalizeJid(sender),
      })
      if (id) {
        const display = found.profile.nickname || found.profile.name || namePart
        await sock.sendMessage(from, { text: `✅ Guardé info sobre *${display}* en la DB (id ${id}).\n_${infoPart}_`, mentions: [found.jid] }, sendOptions())
        return
      }
    }
    // No encontrado: feedback claro
    // Mostrar los 3 nombres más parecidos (debug) para que Ache vea
    const candidates = []
    for (const [k, p] of Object.entries(userMemory)) {
      const n = p.name || p.nickname
      if (!n) continue
      const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      const distance = Math.abs(norm(n).length - norm(namePart).length)
      if (norm(n).startsWith(norm(namePart).slice(0, 2))) {
        candidates.push({ name: n, distance })
      }
    }
    candidates.sort((a, b) => a.distance - b.distance)
    const hint = candidates.length
      ? `\n\n_Quizás te referías a:_ ${candidates.slice(0, 3).map(c => `*${c.name}*`).join(', ')}`
      : `\n\n_Nadie con un nombre similar en la DB. Tip: si la persona NO ha escrito en ningún grupo donde yo esté, no lo conozco. Usa @-mention en su lugar._`
    await sock.sendMessage(from, {
      text: `⚠️ No encontré a *${namePart}* en mi base de datos.${hint}\n\n_Si querés guardar de todos modos, etiquétalo con @ (ej: /saveinfo @${namePart}...)_`
    }, sendOptions())
    return
  }

  await sock.sendMessage(from, { text: '⚠️ No identifiqué el target. Usa @usuario, "grupo" o el nombre del user (ej: /saveinfo emily le gusta el sushi).' }, sendOptions())
  return
}

if (comando === 'olvidarinfo' || comando === 'borrarinfo') {
  if (!isAcheJid(sender) && !isOwner) {
    await sock.sendMessage(from, { text: '🔒 Solo el creador puede usar esto.' }, sendOptions())
    return
  }
  if (target) {
    const k = (resolvePhoneJid(target) || target).split('@')[0].split(':')[0]
    const count = await storage.deleteCustomFactsForTarget({ scope: 'user', targetKey: k })
    const display = getBestDisplayName(target, { meta })
    await sock.sendMessage(from, { text: `🗑️ Borradas ${count} entradas custom de *${display}*.`, mentions: [target] }, sendOptions())
    return
  }
  if (/grupo/i.test(argText)) {
    const count = await storage.deleteCustomFactsForTarget({ scope: 'group', targetKey: from })
    await sock.sendMessage(from, { text: `🗑️ Borradas ${count} entradas custom del grupo.` }, sendOptions())
    return
  }
  await sock.sendMessage(from, { text: 'Uso: /olvidarinfo @user  o  /olvidarinfo grupo' }, sendOptions())
  return
}

// /quien <nombre> — qué sabe el bot de ese usuario (incluye DB completa)
if (comando === 'quien' || comando === 'quién' || comando === 'sabes' || comando === 'conoces') {
  if (isGroup) await ensureGroupMeta()
  const query = argText?.trim() || (target ? dn(target) : '')
  if (!query || query.length < 2) {
    await sock.sendMessage(from, { text: 'Ejemplo: /quien Emily\n_también /quien @usuario_\n\nAgrega "completo" para ver histórico DB: /quien Emily completo' }, sendOptions())
    return
  }
  const isDeep = /\bcompleto|deep|todo|todos|hist[oó]rico|hist[oó]ria\b/i.test(args.join(' '))

  // Si tienen mencionado, recoger pushName del meta para asegurar que tenemos
  // un nombre real (no el número del JID)
  let nameToSearch = query
  let displayHeader = query
  if (target) {
    const bestName = getBestDisplayName(target, { meta })
    nameToSearch = bestName
    displayHeader = bestName
    // También guardar el pushName del meta en userMemory si no estaba
    if (meta?.participants) {
      const p = findParticipant(meta, target)
      const pushName = p?.notify || p?.verifiedName || msg.pushName
      if (pushName && pushName.length >= 2 && !/^\d+$/.test(pushName)) {
        const targetResolved = resolvePhoneJid(target) || target
        const k = targetResolved.split('@')[0].split(':')[0]
        const profile = getUserProfile(targetResolved)
        if (!profile.name) {
          profile.name = pushName
          touchUser(targetResolved, pushName)
        }
      }
    }
  }
  // Limpiar la palabra "completo" del query
  nameToSearch = nameToSearch.replace(/\b(completo|deep|todo|todos|hist[oó]rico|hist[oó]ria)\b/gi, '').trim()
  displayHeader = displayHeader.replace(/\b(completo|deep|todo|todos|hist[oó]rico|hist[oó]ria)\b/gi, '').trim()

  let block
  if (isDeep) {
    await sock.sendMessage(from, { text: '🔎 *Buscando histórico completo en la base de datos...*' }, sendOptions())
    block = await userKnowledgeBlockDeep(nameToSearch, { limit: 200 })
  } else {
    block = await userKnowledgeBlock(nameToSearch, { recentLimit: 20 })
  }
  if (!block) {
    await sock.sendMessage(from, {
      text: `😔 No tengo info de *${displayHeader}* en mi base de datos.\n\n_Nunca ha interactuado conmigo o no lo reconozco por ese nombre._`
    }, sendOptions())
    return
  }
  const full = header + block
  if (full.length <= 4000) {
    await sock.sendMessage(from, { text: full }, sendOptions())
  } else {
    // Partir en mensajes de ~3500 chars respetando líneas
    const lines = full.split('\n')
    let chunk = ''
    for (const line of lines) {
      if ((chunk + '\n' + line).length > 3500) {
        await sock.sendMessage(from, { text: chunk }, sendOptions())
        chunk = line
      } else {
        chunk = chunk ? chunk + '\n' + line : line
      }
    }
    if (chunk) await sock.sendMessage(from, { text: chunk }, sendOptions())
  }
  return
}

if (comando === 'analizar') {
  if (!target) {
    await sock.sendMessage(from, { text: 'Ejemplo: /analizar @usuario 😏' }, sendOptions())
    return
  }
  const targetResolved = resolvePhoneJid(target) || target
  const targetMention = targetResolved
  const targetNum = dn(targetResolved)
  const targetRaw = displayNumber(targetResolved)
  const targetKey = targetResolved.split('@')[0].split(':')[0]
  const targetProfileGlobal = userMemory[targetKey] || {}
  const targetDisplay = targetProfileGlobal.nickname || targetProfileGlobal.name || 'esa persona'
  const hasKnownName = !!(targetProfileGlobal.nickname || targetProfileGlobal.name)
  const msgs = (chatMemory[from]?.messages || []).filter(m => m.sender === targetRaw).slice(-30)
  const contexto = sanitizeForAI(msgs.length ? msgs.map(m => m.text).join('\n') : 'No hay mensajes de este usuario')
  await sock.sendMessage(from, { text: `🧠 Analizando a @${targetNum}...`, mentions: [targetMention] }, sendOptions())
  try {
    const res = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 600,
      messages: [
        { role: 'system', content: `Eres Botsito, psicólogo sarcástico colombiano. Analiza la personalidad del usuario en 3-4 párrafos cortos basándote en sus mensajes. Con humor negro pero con algo de verdad. En español colombiano.

⚠️ REGLAS CRÍTICAS:
- El usuario se llama: *${targetDisplay}*
- USA SOLO ese nombre. NUNCA escribas números de teléfono, JIDs, IDs ni nada parecido a un número largo.
- Si NO sabes el nombre real, di "esa persona" o "este individuo".

IMPORTANTE: cierra el análisis con una conclusión completa, no lo dejes a la mitad.` },
        { role: 'user', content: `Analiza la personalidad de *${targetDisplay}*${hasKnownName ? '' : ' (no sé su nombre real)'} basándote en estos mensajes:\n${contexto}\n\nDa un análisis estructurado y cerrado. RECUERDA: no menciones números.` }
      ]
    })
    let reply = sanitizeForAI(res.choices[0]?.message?.content) || ''
    reply = reply.replace(/\b\d{7,}\b/g, hasKnownName ? targetDisplay : 'esa persona').trim()
    if (!reply || reply.length < 10) reply = 'No pude analizarlo bien 😭 vuelve a intentar.'
    await sock.sendMessage(from, { text: `🧠 *ANÁLISIS DE @${targetNum}*\n\n${reply}`, mentions: [targetMention] }, sendOptions())
  } catch (e) {
    await sock.sendMessage(from, { text: 'Error en el análisis 😭' }, sendOptions())
  }
  return
}

// ── PREDICCION ────────────────────────────────────────────
if (comando === 'prediccion') {
  if (!isGroup) return
  const msgs = (chatMemory[from]?.messages || []).slice(-40)
  // Reemplazar senders por nick/nombre en vez de número
  const contexto = sanitizeForAI(msgs.map(m => {
    const k = String(m.sender || '').split('@')[0].split(':')[0]
    const p = userMemory[k] || {}
    const name = p.nickname || p.name || (m.sender === 'Botsito' ? 'Botsito' : 'usuario_anónimo')
    return `${name}: ${m.text}`
  }).join('\n'))
  await sock.sendMessage(from, { text: '🔮 Consultando el futuro del grupo...' }, sendOptions())
  try {
    const res = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 500,
      messages: [
        { role: 'system', content: 'Eres Botsito, adivino sarcástico colombiano. Predice qué va a pasar en el grupo en 4-5 puntos concretos. Con humor negro y drama. Español colombiano.\n\n⚠️ REGLAS CRÍTICAS:\n- NUNCA menciones números de teléfono, JIDs, IDs ni nada parecido a un número largo (7+ dígitos).\n- Usa SOLO nombres/apodos. Si no hay nombre, usa "alguien del grupo".\n\nIMPORTANTE: cierra con un veredicto final, no dejes la predicción a medias.' },
        { role: 'user', content: `Predice el futuro de este grupo basándote en:\n${contexto}\n\nDa una predicción completa con cierre. NO menciones números.` }
      ]
    })
    let reply = sanitizeForAI(res.choices[0]?.message?.content) || ''
    reply = reply.replace(/\b\d{7,}\b/g, 'alguien del grupo').trim()
    if (!reply || reply.length < 10) reply = 'El futuro está muy oscuro para verlo 😭'
    await sock.sendMessage(from, { text: `🔮 *PREDICCIÓN DEL GRUPO*\n\n${reply}` }, sendOptions())
  } catch (e) {
    await sock.sendMessage(from, { text: 'No pude ver el futuro 😭' }, sendOptions())
  }
  return
}

// ── HISTORIA ──────────────────────────────────────────────
if (comando === 'historia') {
  if (!isGroup) return
  if (!(await ensureGroupMeta())) return
  const miembros = sanitizeForAI(meta.participants.slice(0, 6).map(p => dn(p.id)).join(', '))
  const msgs = (chatMemory[from]?.messages || []).slice(-30)
  const contexto = sanitizeForAI(msgs.map(m => `${dn(m.sender)}: ${m.text}`).join('\n'))
  await sock.sendMessage(from, { text: '📖 Escribiendo la historia del grupo...' }, sendOptions())
  try {
    const res = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 800,
      messages: [
        { role: 'system', content: 'Eres Botsito, escritor sarcástico colombiano. Escribe una historia corta y dramática con los miembros del grupo como personajes, inicio-conflicto-final. Con humor negro. Español colombiano. NUNCA menciones IDs, JIDs ni números de teléfono. Usa solo nombres/apodos. IMPORTANTE: la historia DEBE tener un final cerrado, no la dejes a la mitad.' },
        { role: 'user', content: `Escribe una historia COMPLETA con estos personajes: ${miembros}\nBasándote en este contexto:\n${contexto}\n\nQue tenga inicio, desarrollo y final cerrado.` }
      ]
    })
    const reply = sanitizeForAI(res.choices[0]?.message?.content) || 'No pude escribir la historia 😭'
    await sock.sendMessage(from, { text: `📖 *HISTORIA DEL GRUPO*\n\n${reply}` }, sendOptions())
  } catch (e) {
    await sock.sendMessage(from, { text: 'No pude escribir la historia 😭' }, sendOptions())
  }
  return
}

// ── TERAPIA ───────────────────────────────────────────────
if (comando === 'terapia') {
  if (!isGroup) return
  const msgs = (chatMemory[from]?.messages || []).slice(-40)
  const contexto = sanitizeForAI(msgs.map(m => `${dn(m.sender)}: ${m.text}`).join('\n'))
  await sock.sendMessage(from, { text: '🛋️ El doctor Botsito abre su consultorio...' }, sendOptions())
  try {
    const res = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 700,
      messages: [
        { role: 'system', content: 'Eres Botsito, psicólogo loco y sarcástico colombiano. Sesión de terapia grupal en 3 secciones: 1) Diagnóstico, 2) Causas, 3) Tratamiento absurdo. Humor negro, colombiano. NUNCA menciones IDs, JIDs ni números de teléfono. Usa solo nombres/apodos. IMPORTANTE: termina la sesión con un cierre y "fin de la consulta", no la dejes incompleta.' },
        { role: 'user', content: `Sesión de terapia grupal completa, basándote en:\n${contexto}\n\nDiagnóstico, causas y tratamiento. Cierra la sesión.` }
      ]
    })
    const reply = sanitizeForAI(res.choices[0]?.message?.content) || 'Este grupo está más allá de la terapia 😭'
    await sock.sendMessage(from, { text: `🛋️ *SESIÓN DE TERAPIA GRUPAL*\n\n${reply}` }, sendOptions())
  } catch (e) {
    await sock.sendMessage(from, { text: 'Error en la terapia 😭' }, sendOptions())
  }
  return
}

// ── CONFESAR ──────────────────────────────────────────────
if (comando === 'confesar') {
  if (!isGroup) return
  if (!(await ensureGroupMeta())) return
  // Filtrar miembros con nombre real (no números). Si solo hay número, usar genérico.
  const miembrosNamed = meta.participants
    .map(p => getBestParticipantName(p))
    .filter(n => n && !/^\d+$/.test(n) && n.length > 1 && n.length < 50)
  const miembros = miembrosNamed.length > 0 ? miembrosNamed : ['alguien del grupo']
  const msgs = (chatMemory[from]?.messages || []).slice(-30)
  // Sanitizar contexto para que la IA no copie IDs/LIDs internos
  const contexto = sanitizeForAI(msgs.map(m => `${dn(m.sender)}: ${m.text}`).join('\n'))
  const personaje = miembros[Math.floor(Math.random() * miembros.length)]
  try {
    const res = await groqChatWithFallback({
      max_tokens: 400,
      messages: [
        { role: 'system', content: 'Eres Botsito, bot sarcástico colombiano. Inventa un secreto gracioso, vergonzoso y completo (con setup + reveal) de un miembro del grupo basándote en el contexto. Humor negro colombiano. IMPORTANTE: el secreto debe ser una historia cerrada, no incompleta. NUNCA uses números de teléfono, IDs ni códigos largos en la respuesta — solo nombres/apodos.' },
        { role: 'user', content: `Inventa un secreto gracioso y completo de ${personaje} basándote en:\n${contexto}\n\nDebe tener setup y reveal. Refiérete al personaje por su nombre, NUNCA por números.` }
      ]
    })
    let reply = sanitizeForAI(res.choices[0]?.message?.content) || 'Los secretos de este grupo son inconfesables 😭'
    await sock.sendMessage(from, { text: `🤫 *CONFESIÓN ANÓNIMA*\n\n${reply}` }, sendOptions())
  } catch (e) {
    await sock.sendMessage(from, { text: 'No pude confesar nada 😭' }, sendOptions())
  }
  return
}

            // ── NARRADOR ANIME (todos los mensajes) ────────
            if ((type === 'notify' || type === 'append') && isGroup && CONFIG.narratorEnabled.get(from) && text && !parsedEarly && !ownMessage) {
              // narra 1 de cada 8 mensajes (~12%) para no parecer bot
              if (Math.random() < 0.12) {
                const tmpl = pickFresh(NARRATOR_TEMPLATES.message, `narr:${from}`, recentNarratorPhrases, 4)
              const narration = tmpl
  .replace('{sender}', userNickname(sender, senderName))
  .replace('{text}', text.slice(0, 60) + (text.length > 60 ? '…' : ''))
                await delay(2000 + Math.random() * 3000)
                await sock.sendMessage(from, { text: narration }).catch(() => {})
              }
            }

            // ── JUEZ DEL GRUPO (todos los mensajes) ────────
            if ((type === 'notify' || type === 'append') && isGroup && CONFIG.judgeEnabled.get(from) && text && !parsedEarly && !ownMessage) {
              if (Math.random() < 0.10) {
                const tmpl = pickFresh(JUDGE_COMMENTS.message, `judge:${from}`, recentJudgePhrases, 4)
             const comment = tmpl
  .replace(/{sender}/g, userNickname(sender, senderName))
  .replace('{text}', text.slice(0, 50) + (text.length > 50 ? '…' : ''))
                await delay(2500 + Math.random() * 3000)
                await sock.sendMessage(from, { text: comment }).catch(() => {})
              }
            }

            // ── DETECTOR DE DRAMA AI ────────────────────
            if (isGroup && text && !ownMessage && !parsedEarly && getGroupSettings(from).dramaDetector && (type === 'notify' || type === 'append')) {
              const heatKW = /\b(odio|te odio|cállate|callate|maric[oó]n|hp|hijueputa|gonorrea|imbecil|imbécil|pendejo|estupido|estúpido|asqueroso|asco|mierda|puta|perra|verga|jueputa)\b/i
              const exclamations = (text.match(/!/g) || []).length
              const upper = (text.replace(/[^A-ZÁÉÍÓÚÑ]/g, '').length) / Math.max(1, text.replace(/\s/g, '').length)
              let heat = 0
              if (heatKW.test(text)) heat += 2
              if (exclamations >= 3) heat += 1
              if (upper > 0.5 && text.length > 5) heat += 1
              const log = (dramaWindow.get(from) || []).filter(e => Date.now() - e.ts < 60_000)
              log.push({ ts: Date.now(), sender, heat })
              dramaWindow.set(from, log)
              const totalHeat = log.reduce((s, e) => s + e.heat, 0)
              const uniqueSenders = new Set(log.map(e => e.sender)).size
              const lastIntervention = dramaLastIntervention.get(from) || 0
              const canIntervene = Date.now() - lastIntervention > 10 * 60_000
              // Disparador: 6+ puntos de calor con 2+ personas distintas
              if (totalHeat >= 6 && uniqueSenders >= 2 && canIntervene) {
                dramaLastIntervention.set(from, Date.now())
                try {
                  const recentMsgs = log.slice(-10).map(e => `${dn(e.sender)}: ${e.heat}`).join('\n')
                  const contexto = (chatMemory[from]?.messages || []).slice(-15).map(m => `${dn(m.sender)}: ${m.text}`).join('\n')
                  const res = await groq.chat.completions.create({
                    model: 'llama-3.3-70b-versatile',
                    max_tokens: 220,
                    messages: [
                      { role: 'system', content: 'Eres Botsito intentando mediar una pelea en un grupo. Habla con humor colombiano pero busca bajar el voltaje. Reconoce el problema sin tomar partido, deja un chiste suave que rompa la tensión y propon "pasen otra cosa". 2-3 oraciones máx.' },
                      { role: 'user', content: `El grupo se está calentando. Mensajes recientes:\n${contexto}\n\nHaz tu intervención.` }
                    ]
                  })
                  const reply = res.choices[0]?.message?.content?.trim()
                  if (reply) {
                    await sock.sendMessage(from, { text: `🚨 *DRAMA DETECTADO* 🚨\n\n${reply}` }).catch(() => {})
                  }
                  dramaWindow.set(from, []) // reset window tras intervenir
                } catch (e) {
                  console.log('Error drama detector:', e.message)
                }
              }
            }

            // ── MODO CAOS: reacciones + comentarios random ──
            if (isGroup && text && !ownMessage && (type === 'notify' || type === 'append')) {
              const chaosUntil = getGroupSettings(from).chaosUntil || 0
              if (chaosUntil > Date.now()) {
                // Reacción ~70% de probabilidad
                if (Math.random() < 0.7) {
                  const chaosEmojis = ['💀','🔥','😈','🤡','🤯','☠️','👹','😵','🫦','🪦','💩','😭','🤣','👀']
                  await sock.sendMessage(from, { react: { text: pick(chaosEmojis), key: msg.key } }).catch(() => {})
                }
                // Comentario random ~12%
                if (Math.random() < 0.12 && !parsedEarly) {
                  const chaosLines = [
                    `🌀 ${userNickname(sender, senderName)} dijo algo, yo qué sé qué, todo me da igual`,
                    `🌀 Otra mierda del caos cósmico viniendo de @${senderNumber}`,
                    `🌀 ¿Eso fue importante? No. Sigan en lo suyo, hijos del satán.`,
                    `🌀 *Botsito susurra:* "esto ya no tiene sentido y nunca lo tuvo"`,
                    `🌀 @${senderNumber}, te leo y me pregunto qué hago aquí 🥴`,
                    `🌀 Si esto fuera una serie ya me habrían cancelado por lo que voy a decir...`,
                    `🌀 *EL ALGORITMO TIENE MIEDO* y aún así sigue procesando lo que ${userNickname(sender, senderName)} escribió`,
                  ]
                  await sock.sendMessage(from, { text: pick(chaosLines), mentions: [sender] }).catch(() => {})
                }
              }
            }

            // ── MODO GOD: bot responde con IA a casi todo ──
            if (isGroup && getGroupSettings(from).godmode && text && !parsedEarly && !chatMsg && !ownMessage && (type === 'notify' || type === 'append')) {
              const lastTs = godModeLastReply.get(from) || 0
              const cooldown = 45_000 // 45s entre respuestas (más humano)
              const wantsReply = Math.random() < 0.25 && (Date.now() - lastTs) > cooldown
              if (wantsReply) {
                godModeLastReply.set(from, Date.now())
                try {
                  const nick = userNickname(sender, senderName)
                  const groupName = meta?.subject || groupMetaCache.get(from)?.meta?.subject || ''
                  const recentMsgs = (chatMemory[from]?.messages || []).slice(-15)
                  const contextStr = recentMsgs.map(m => `${dn(m.sender)}: ${m.text}`).join('\n')
                  const sysPrompt = buildBotSystemPrompt({
                    nick, sender, groupName, contextStr,
                    personality: getGroupSettings(from).personality,
                  })
                  const res = await groq.chat.completions.create({
                    model: 'llama-3.3-70b-versatile',
                    max_tokens: 150,
                    temperature: 0.95,
                    messages: [
                      { role: 'system', content: sysPrompt + '\n\nMODO GOD: comenta el mensaje del usuario de forma natural, corta, con tu personalidad. Máximo 2 oraciones.' },
                      { role: 'user', content: `${nick} dijo: "${text}"` }
                    ]
                  })
                  const reply = sanitizeForAI(res.choices[0]?.message?.content?.trim())
                  if (reply && reply.trim()) {
                    await sock.sendMessage(from, { text: reply, mentions: [sender] }).catch(() => {})
                  }
                } catch (e) {
                  console.log('Error modo god:', e.message)
                }
              }
            }

       // ── STICKER .s ────────────────────────────────
const stickerSource = (text === '.s' || text === '/s') ? getStickerSourceMessage(content) : null

if (stickerSource) {
  try {
    const stream = await downloadContentFromMessage(stickerSource, 'image')
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    const buffer = Buffer.concat(chunks)
    const userDisplay = getBestDisplayName(sender, { meta })
    const sticker = await imageToSticker(buffer, { userDisplay })
    await sock.sendMessage(from, { sticker }, sendOptions())
  } catch (e) {
    console.log('Error sticker:', e.message)
    await sendText(sock, from, 'No pude crear el sticker 😭 Intenta con otra imagen.', [], 'sticker_error')
  }
  return
}
            if (text === '/s') {
             await sock.sendMessage(from, { text: 'Envía una foto con /s como caption o responde una foto con /s 😏' }, sendOptions())
              return
            }

// ── /sticker @user — convierte la foto de perfil del usuario en sticker
if (comando === 'sticker') {
  const stickerTarget = target || sender
  try {
    const ppUrl = await sock.profilePictureUrl(stickerTarget, 'image').catch(() => null)
    if (!ppUrl) {
      await sendText(sock, from, `@${dn(stickerTarget)} no tiene foto de perfil pública 😏`, [stickerTarget], 'sticker_error')
      return
    }
    const res = await fetch(ppUrl)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const buffer = Buffer.from(await res.arrayBuffer())
    const userDisplay = getBestDisplayName(sender, { meta })
    const sticker = await imageToSticker(buffer, { userDisplay })
    await sock.sendMessage(from, { sticker }, sendOptions())
  } catch (e) {
    console.log('Error /sticker @user:', e.message)
    await sendText(sock, from, 'No pude crear el sticker con esa foto de perfil 😭', [], 'sticker_error')
  }
  return
}

let ultimaImagen = 0

if (comando === 'imagen') {
  if (!argText) {
    await sendText(sock, from, 'Ejemplo: /imagen gato astronauta en la luna 😏', [], 'imagen')
    return
  }

  const ahora = Date.now()
  const espera = 35000 - (ahora - ultimaImagen)
  if (espera > 0) {
    const segs = Math.ceil(espera / 1000)
    await sendText(sock, from, `Espera ${segs} segundos antes de pedir otra imagen 😏`, [], 'imagen')
    return
  }

  try {
    ultimaImagen = Date.now()
    await sock.sendMessage(from, { text: `🎨 Generando imagen de: *${argText}*... espera 😌` }, sendOptions())

    const prompt = encodeURIComponent(argText.slice(0, 500))
    const seed = Math.floor(Math.random() * 99999)
    const urls = [
      `https://image.pollinations.ai/prompt/${prompt}?width=768&height=768&nologo=true&seed=${seed}`,
      `https://image.pollinations.ai/prompt/${prompt}?width=512&height=512&nologo=true&seed=${seed}&model=flux`,
      `https://image.pollinations.ai/prompt/${prompt}?width=512&height=512&nologo=true&seed=${seed + 1}&model=turbo`,
    ]

    let buffer = null
    let lastErr = null
    for (const url of urls) {
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 120000)
        console.log(`[imagen] Intentando: ${url.slice(0, 80)}...`)
        const res = await fetch(url, {
          signal: controller.signal,
          redirect: 'follow',
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
        }).catch(err => { throw err })
        clearTimeout(timer)
        if (!res.ok) { lastErr = new Error(`HTTP ${res.status}`); console.log(`[imagen] HTTP ${res.status}`); continue }
        const contentType = res.headers.get('content-type') || ''
        if (!contentType.includes('image')) { lastErr = new Error(`No es imagen: ${contentType}`); continue }
        const buf = Buffer.from(await res.arrayBuffer())
        if (buf.length < 1024) { lastErr = new Error('imagen vacía'); continue }
        buffer = buf
        console.log(`[imagen] OK: ${buf.length} bytes`)
        break
      } catch (err) {
        console.log(`[imagen] Error: ${err.message}`)
        lastErr = err
      }
    }
    if (!buffer) throw lastErr || new Error('sin respuesta de ningún proveedor')

    await sock.sendMessage(from, {
      image: buffer,
      caption: `🎨 *${argText}*\n\nGenerado por Botsito 😏`,
      mentions: [sender]
    }, sendOptions())
  } catch (e) {
    console.log('Error generando imagen:', e.message)
    ultimaImagen = 0
    await sendText(sock, from, `No pude generar la imagen 😭 (${e.message || 'error'}). Intenta con otro prompt o más simple.`, [], 'imagen')
  }
  return
}


// ── ELIMINAR GRUPO ─────────────────────────────────────────
if (comando === 'eliminargrupo') {
  if (!isGroup) {
    await sendText(sock, from, 'Este comando solo funciona en grupos.', [], comando)
    return
  }

  if (!isOwner) {
    await sendText(sock, from, '❌ Solo el propietario del bot puede usar este comando.', [], comando)
    return
  }

  if (!(await ensureGroupMeta())) {
    await sendText(sock, from, 'No pude obtener info del grupo.', [], comando)
    return
  }

  if (!isBotAdmin) {
    await sendText(sock, from, '❌ El bot necesita ser admin para hacer esto.', [], comando)
    return
  }

  await sendText(sock, from, '💀 Eliminando grupo... adiós a todos 😈', [], comando)

  const members = meta.participants
    .map(p => p.id)
    .filter(p => {
      const num = numberFromJid(p)
      const botJids = getBotJids(sock, state)
      const isBot = botJids.some(b => areJidsSameUser(b, p))
      const isOwnerMember = ownerNums.some(n => n === num)
      return !isBot && !isOwnerMember
    })

  for (const member of members) {
    try {
      await sock.groupParticipantsUpdate(from, [member], 'remove')
      await new Promise(r => setTimeout(r, 500))
    } catch (e) {
      console.log(`No pude sacar a ${member}:`, e.message)
    }
  }

  await sendText(sock, from, '✅ Grupo vaciado. Ahora sal tú manualmente o elimina el grupo desde la app.', [], comando)
  return
}

// ── VERIFICAR BLOQUEO DE COMANDOS ─────────────────────────
if (comando && comando !== 'menu' && isGroup) {
  const settings = getGroupSettings(from)
  if (settings.commandsLocked) {
    if (!(await ensureGroupMeta())) return
    const esAdmin = isAdmin || isOwner
    if (!esAdmin) {
      await sendText(sock, from, '🔒 Los comandos están bloqueados. Solo los admins pueden usarlos.', [], comando)
      return
    }
  }
  // Verificar si el usuario está desactivado
  const disabledList = settings.disabledUsers || []
  if (disabledList.some(j => safeNormalizeJid(j) === safeNormalizeJid(sender))) {
    if (!isOwner && !isAcheSender) {
      await sendText(sock, from, '🚫 Tus comandos están desactivados. Un admin debe reactivarte con */activar @tu*.', [sender], 'permiso')
      return
    }
  }
}

// ── PING ──────────────────────────────────────
            // ── PING ──────────────────────────────────────
           if (comando === 'ping') {
  const pings = [
    ' Malparida, el ping está bueno. No es mi culpa que vivas en la selva con internet de mierda 😏',
    ' Ping perfecto, zorra. Rápido como debe ser, aunque seas una inútil😌',
    'El ping está bueno, perra. Apúrate a responder antes de que te reemplace. 🔥',
    'PONG. Respondí más rápido de lo que dura la mayoría de sus relaciones 🫣',
    'Aquí sigo, acumulando traumas ajenos como si fueran logros 😭',
    'Bot vivo. Moral en caída libre, pero funcional... por ahora ☠️',
    'Ping recibido. El sistema continúa existiendo a pesar de las evidencias en contra 😈',
    'Estoy aquí. Sin dormir. Juzgando sus mensajes con elegancia oscura 🖤',
    'PONG. Más rápido que el arrepentimiento después de enviar ese mensaje a las 3 AM 🫦',
    'Bot operativo. Pregúntame algo más interesante antes de que me arrepienta de seguir aquí 😏'
  ]
  
  await sendGif(sock, from, 'ping', pick(pings))
  return
}

            // ── AYUDAWEB ──────────────────────────────────
if (comando === 'ayudaweb' || comando === 'web' || comando === 'comandosweb') {
  const webUrl = process.env.BOT_WEB_URL || `http://localhost:${process.env.PORT || 3000}`
  await sock.sendMessage(from, {
    text: `🌐 *PÁGINA WEB DEL BOT*\n\n` +
      `Todos los comandos explicados con detalle:\n` +
      `👉 ${webUrl}\n\n` +
      `Ahí encuentras cada comando organizado por categoría con descripción completa.`
  }, sendOptions())
  return
}

            // ── MENU CORTO ───────────────────────────────
 if (comando === 'menu') {
   if (isGroup) await ensureGroupMeta() // poblar LID resolver
   const karmaShort = getKarma(from, sender)
   const estadoShort = botDisabled ? '🔴 OFF' : '🟢 ON'
   const corto =
`🤖 *BOTSITO V4* — Hola @${dn(sender)}
━━━━━━━━━━━━━━━━━
Estado: ${estadoShort}  |  Karma: ${karmaShort}

*🔥 LO MÁS USADO*
/s — convertir foto en sticker
/play [canción] — música 🎵
/imagen [prompt] — IA generativa
/roast @user — destroza a alguien
/deeproast @user [suave|normal|nuclear]
/ship @a @b — % compatibilidad
/perfil — tu perfil completo
/karma — tu karma

*🆕 NUEVAS POTENTES*
/landing [descripción] — Genera landing page (ZIP)
/indexar + /preguntar — Q&A sobre PDFs con citas
/quien [nombre] — Lo que sé sobre alguien
/miperfil — Stats profundos del usuario
/actividad — Activos + inactivos del día
/modnsfw|gore|drogas|armas [off|warn|delete|kick] — Moderación visual IA

*💬 HABLAR CON EL BOT*
• Comienza con *!* o menciona al bot
• Responde fotos/audios/videos/PDFs con *!*
• 🎙️ Mandá audio mencionando al bot → entiende y ejecuta lo mismo
• Pedile en audio "respóndeme hablando" → responde con TTS

*🎮 JUEGOS*
/adivina /ahorcado /ppt /trivia /8ball

*🛠 ADMIN*
/kick /banear /promote /demote /tempban
/cerrargrupo /abrirgrupo /antilink /antiflood
/modo18 on/off  /antispam on/off
/narrador on/off  /juez on/off
/resumendiario on/off  /admindelete on/off

━━━━━━━━━━━━━━━━━
👉 Usa */menu1* (general) o */menu2* (admin/Ache) para ver TODOS los comandos.
👉 Usa */menufull* (alias).
🌐 *Página web con todos los comandos:* /ayudaweb`

   await sendGif(sock, from, 'menu', corto, [sender])
   return
 }

            // ── MENU COMPLETO ────────────────────────────
 if (comando === 'menucompleto' || comando === 'menufull' || comando === 'menu1' || comando === 'menu2') {
  const whichMenu = (comando === 'menu1') ? 1 : (comando === 'menu2') ? 2 : 0 // 0 = ambos
  if (isGroup) await ensureGroupMeta() // poblar LID resolver
  const level = botPersonality(sender)
  const levelLabel = {
    stranger:'👶 Nuevito/a',
    known:'👤 Conocido/a',
    regular:'⭐ Regular del chat',
    friend:'💫 Amigo/a del bot',
    bestie:'👑 Favorito/a del sistema'
  }[level]

  const estado = botDisabled ? '🔴 DESACTIVADO' : '🟢 ACTIVO'
  const karma = getKarma(from, sender)
  const marriage = getMarriage(sender)
  const marriageStatus = (marriage?.spouse || marriage?.partner) ? `💍 Casado/a` : `Soltero/a`

  const header = [
    `🤖 *BOTSITO V4 — MENÚ COMPLETO* 🤖`,
    ``,
    `╔════════════════════════╗`,
    `║  Estado: ${estado}`,
    `║  Usuario: @${dn(sender)}`,
    `║  Nivel: ${levelLabel}`,
    `║  Karma: ${karma} pts`,
    `║  Estado civil: ${marriageStatus}`,
    `╚════════════════════════╝`,
    ``
  ].join('\n')

  // Permiso indicado UNA SOLA VEZ en el header de cada sección.
  // Comandos individuales no llevan emoji al final — más limpio.
  const menuText = header +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `💬 *HABLAR CON EL BOT* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `• Empieza con *!* para chatear con IA\n` +
    `• Responde *foto/audio/video/sticker* con *!*\n` +
    `• Menciona al bot con *@* o nómbralo en audio\n` +
    `• Con *!* el bot detecta intenciones y propone comandos\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📋 *MENÚS* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/menu — Menú corto\n` +
    `/menucompleto · /menufull — Este menú completo\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🎵 *MÚSICA & MEDIA* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/play [canción] — Música como nota de voz\n` +
    `/play archivo [canción] — Música como audio normal\n` +
    `/imagen [prompt] — Genera imagen con IA\n` +
    `/voz [texto] — Bot responde con TTS\n` +
    `/video [texto] — Bot genera video\n` +
    `/transcribir — Responde un audio para pasar a texto\n` +
    `/efectovoz [grave/agudo/robot/eco/rapido/lento]\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🎨 *STICKERS* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/s — Convierte foto en sticker\n` +
    `/sticker @user — Sticker desde foto de perfil\n` +
    `/texto [frase] — Sticker con texto\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🕵️ *VIEW-ONCE & BORRADOS* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/borrados [N] — Ver últimos N mensajes borrados\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👤 *PERFIL & STATS* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/perfil [@user] — Perfil completo\n` +
    `/perfilbot [@user] — Lo que el bot recuerda\n` +
    `/apodo [nombre] — Cambia tu apodo (o /apodo reset)\n` +
    `/karma [@user] — Karma del usuario\n` +
    `/topkarma — Top 5 karma del grupo\n` +
    `/stats — Hora pico, top palabras, tasas\n` +
    `/topactivos — Top usuarios activos\n` +
    `/titulos — Títulos dinámicos del grupo\n` +
    `/reputacion [@user] — Score de reputación\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🧠 *MEMORIA LARGA* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/recordar [nota] — Bot recuerda algo de ti\n` +
    `/olvidar — Borra TU memoria\n` +
    `_(Para guardar notas sobre otro user, ver Moderación)_\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `💞 *SOCIAL & RELACIONES* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/marry @user — Proponer matrimonio\n` +
    `/aceptar · /rechazar — Responder propuesta\n` +
    `/divorce — Divorciarse\n` +
    `/family — Tu familia\n` +
    `/aliarse @user — Pedir alianza (debe ser mutua)\n` +
    `/romper @aliado — Romper alianza\n` +
    `/alianzas [@user] — Ver alianzas\n` +
    `/ship @a @b — Compatibilidad con análisis real\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🧠 *IA DEL GRUPO* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/resumen [6h|12h|24h] [serio|divertido]\n` +
    `/prediccion — Predice el futuro del grupo\n` +
    `/terapia — Sesión de terapia grupal\n` +
    `/historia — Historia con miembros como personajes\n` +
    `/confesar — Secreto inventado de alguien\n` +
    `/analizar @user — Personalidad por sus mensajes\n` +
    `/simular @user — Bot imita su estilo\n` +
    `/iniciarhistoria [tema] — Historia colaborativa\n` +
    `/sigue [línea] — Aporta a la historia activa\n` +
    `/cerrarhistoria — Bot cierra con final\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🔥 *ROASTS* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/roast @user — Roast normal con IA\n` +
    `/deeproast @user suave|normal — Roast IA con niveles\n` +
    `/roastbattle @user — Batalla 3 rondas + veredicto\n` +
    `/insulto [@user] — Insulto creativo\n` +
    `/elogio [@user] — Elogio caliente\n` +
    `_(/deeproast nuclear requiere Premium)_\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🎮 *JUEGOS* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/trivia — Pregunta de cultura\n` +
    `/adivina · /ahorcado · /numero · /acertijo — Adivinanzas\n` +
    `/misterio · /categoria [tema] · /concurso — Más juegos\n` +
    `/letra [letra/palabra] — Responde a ahorcado\n` +
    `/ppt piedra|papel|tijera — Jugar con el bot\n` +
    `/8ball [pregunta] — Bola mágica\n` +
    `/dado · /moneda — Suerte rápida\n` +
    `/elegir [op1|op2|op3] — Bot elige\n` +
    `/top [tema] — Top random del grupo\n` +
    `/pareja · /ruleta — Pareja/víctima random\n` +
    `/pregunta · /yonunca — Preguntas/yo nunca\n` +
    `/suerte — % de suerte del día\n` +
    `/encuesta preg | op1 | op2 — Encuesta\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🎲 *MISIONES & EVENTOS* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/mision — Tu misión diaria\n` +
    `/mision completar — Reclamar karma\n` +
    `/evento — Ver evento semanal activo\n` +
    `_(/weeklyevents on/off → ver Modos del bot)_\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🛒 *ECONOMÍA & TIENDA* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/tienda — Ver items (escudo, vida extra, boost, etc.)\n` +
    `/comprar [item] — Comprar con karma\n` +
    `/inventario [@user] — Compras + efectos activos\n` +
    `/apuesta — Ver apuesta activa\n` +
    `/apostar [karma] [opción] — Apostar\n` +
    `_(Crear/cerrar apuestas → ver Moderación)_\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🌍 *ENTRETENIMIENTO* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/chiste — Chiste con humor negro\n` +
    `/fact · /curiosidad — Dato curioso\n` +
    `/consejo — Consejo del bot\n` +
    `/motivacion [tema opcional] — Motivación (random o IA personalizada)\n` +
    `/horoscopo [signo] — Horóscopo del día\n` +
    `/frase — Frase del día\n` +
    `/clima — Clima del chat\n` +
    `/miedo @user — Historia de terror sobre @user\n` +
    `/real — Realidad profunda\n` +
    `/piropo [@user] — Piropo caliente\n` +
    `/reto · /verdad — Reto o verdad random\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🎬 *INTERACCIONES (con @user)* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/besar · /abrazar · /acariciar · /morder · /picar · /chocar\n` +
    `/cafecito · /ignorar · /duelo · /hack · /coger · /crush · /kill\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `😂 *REACCIONES SOLO* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/llorar · /bailar · /feliz · /sonreir · /reir\n` +
    `/asentir · /pulgar · /mirar · /facepalm\n` +
    `/aburrir · /confundir · /emocionar · /nervios\n` +
    `/orgullo · /asustar · /sorprender · /dormir\n` +
    `/enojar · /lamer · /bonk · /yeet · /abrazar2\n` +
    `/comer · /cringe · /aullar · /waifu · /neko\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🫦 *PICANTES (con @user)* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/cama · /celos · /mirame · /tentacion · /pecado\n` +
    `/amante · /zurcir · /bañar · /despertar · /fantasía\n` +
    `/calificame · /descripcion · /novio · /novia\n` +
    `/esposo · /esposa · /ex · /dormir2\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🔞 *ADULTO (+18)* — Solo Admins\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/modo18 on/off · /modo18on · /modo18off — Activar +18\n` +
    `/caliente · /coquetear18 @user — Picante con IA\n` +
    `/hotship @user — Ship +18\n` +
    `/verdad18 · /reto18 — Verdad/reto +18\n` +
    `/picante crear|entrar|empezar|siguiente|cerrar\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `💎 *CLONACIÓN DE VOZ* — Solo Premium\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/clonarvoz iniciar — Empieza a recolectar tus audios\n` +
    `/clonarvoz crear — Crea voz clonada en ElevenLabs\n` +
    `/clonarvoz cancelar — Cancela recolección\n` +
    `/hablarcomo @user [texto] — Audio con voz clonada\n` +
    `/deeproast @user nuclear — Roast IA modo nuclear\n` +
    `_(Solo Ache autoriza premium con /autorizarpremium)_\n\n`

  const menuPart2 = (
    `🤖 *BOTSITO V4 — MENÚ 2/2 (ADMIN + CREADOR)*\n\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `⚙️ *MODOS ESPECIALES* — Solo Admins\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/narrador on/off — Narrador anime comenta mensajes\n` +
    `/juez on/off — Juez evalúa mensajes\n` +
    `/godmode on/off — IA en casi todo (gasta tokens)\n` +
    `/personalidad toxico|sarcastico|amable|psicologo|nuclear\n` +
    `/antiaburrimiento on/off [min] — Despierta grupo muerto\n` +
    `/dramadetector on/off — IA media cuando hay pelea\n` +
    `/weeklyevents on/off — Eventos automáticos semanales\n` +
    `/antidelete on/off — Anuncia cuando alguien borra SU mensaje\n` +
    `/admindelete on/off — Anuncia cuando ADMIN borra mensaje de otro (default ON)\n` +
    `/bienvenidas on/off — Anuncia cuando entra alguien nuevo\n` +
    `/despedidas on/off — Anuncia cuando alguien se va\n` +
    `/gifson — Activar GIFs en este grupo\n` +
    `/gifsoff — Desactivar TODOS los GIFs en este grupo\n` +
    `/caos [min] — Modo caos (Ache o creador del grupo)\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🧠 *BASE DE CONOCIMIENTO IA* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/quien [nombre] — Lo que sé sobre alguien (incluye custom facts)\n` +
    `/quien [nombre] completo — Histórico DB completo\n` +
    `/sabes · /conoces — Aliases de /quien\n` +
    `/miperfil [@user] — Stats profundos (palabras top, hora pico, vibra, top interacciones, emojis)\n` +
    `/misstats · /statsuser · /perfildeep — Aliases\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🎯 *SHIT TESTS — Juego social*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/shitest — Empezar test (150+ situaciones)\n` +
    `/shitest skip — Saltar el actual\n` +
    `/shitest stats — Tu promedio + mejores/peores notas\n` +
    `_Aliases: /shittest /sht /prueba_\n` +
    `_También vía ! y audio: "lanzame un shit test"_\n` +
    `_Respondes con lo que dirías y la IA te califica 1-10 con análisis._\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🔒 *MEMORIA INYECTADA — Solo Ache*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/saveinfo @user [info] — Guardar info de un user en la DB\n` +
    `/saveinfo grupo [info] — Guardar info del grupo\n` +
    `/saveinfo nick @user [nuevo] — Cambiar apodo\n` +
    `/saveinfo verinfo @user — Ver info guardada\n` +
    `/olvidarinfo @user|grupo — Borrar info\n` +
    `_Aliases: /guardarinfo /inyectar /recordarsobre /borrarinfo_\n` +
    `_La info va a tabla custom_facts en Postgres y el bot la usa como conocimiento propio._\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📊 *ACTIVIDAD DEL GRUPO* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/actividad — Activos hoy + TODOS los inactivos (paginado)\n` +
    `/actividadhoy · /actividaddia — Aliases\n` +
    `/topactivos [N] — Top N activos\n` +
    `/resumendiario on|off|test|status — Resumen 23:00 automático (admin)\n` +
    `/resumendia · /dailysum — Aliases\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📚 *Q&A SOBRE PDFs / DOCS* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/indexar (reply a PDF) — Trocea y guarda el documento\n` +
    `/preguntar [pregunta] — Q&A sobre el doc activo (cita páginas)\n` +
    `/docs — Ver doc indexado\n` +
    `/olvidardoc — Eliminar el doc indexado (admin)\n` +
    `_Aliases: /indexarpdf /estudiar /pregunta /ask /pregunto /documentos /borrardoc_\n` +
    `_También vía ! y audio: "pregúntale al pdf cuándo vence la garantía"_\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🎨 *GENERADOR DE PÁGINAS WEB* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/landing [descripción] — Landing page completa (HTML+CSS+JS) como ZIP\n` +
    `/web · /pagina · /webify — Aliases\n` +
    `_Ejemplo: /landing peluquería en Cali, moderna, azul y blanco_\n` +
    `_También vía ! y audio: "hazme una landing de mi pizzería"_\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🔍 *ANÁLISIS PERFILES TIKTOK/IG* — Todos\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/analizarperfil [URL] [modo] — Analiza perfil TikTok/IG con vision AI\n` +
    `_Modos: alfa (default), diversion, tristeza, profundo, filosofia_\n` +
    `_Aliases: /analizaperfil /rateprofile /rateperfil_\n` +
    `_Ejemplo: /analizarperfil https://tiktok.com/@user alfa_\n` +
    `\n*Análisis de TUS compartidos:*\n` +
    `/analizarcompartidos [modo] — Pegá varios links, IA analiza qué proyectan\n` +
    `_Aliases: /compartidos /misshared_\n` +
    `_Reply a mensaje con links + comando, o todo en uno_\n` +
    `\n*Opinar sobre video con !:*\n` +
    `_"! qué opinas de este video [link tiktok/ig]"_\n` +
    `_También con audio mencionando al bot_\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🛡️ *MODERACIÓN VISUAL CON IA* — Solo Admins\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/modnsfw [off|warn|delete|kick] — Porno/desnudez\n` +
    `/modgore [off|warn|delete|kick] — Violencia/sangre\n` +
    `/moddrogas [off|warn|delete|kick] — Drogas ilegales\n` +
    `/modarmas [off|warn|delete|kick] — Armas de fuego\n` +
    `/modlist — Ver estado de las 4 categorías\n` +
    `/modreset — Apagar todas\n` +
    `_Aliases: /modporno /modviolencia /moddroga /modarma /modstatus_\n` +
    `_Cada imagen/video se analiza con vision AI automáticamente_\n\n` +
     `_Si se detecta material explicito se eliminara de acuerdo a la configiracion_\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🛠 *MODERACIÓN* — Solo Admins\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/kick @user · /banear @user — Expulsar\n` +
    `/promote @user · /demote @user — Dar/quitar admin\n` +
    `/warn · /unwarn · /warnings @user — Avisos\n` +
    `/tempban @user [10m] — Banear N min con reingreso auto\n` +
    `/del — Borra el mensaje citado\n` +
    `/cerrargrupo · /abrirgrupo — Solo admins pueden hablar\n` +
    `/todos — Menciona a todos\n` +
    `/link — Link de invitación del grupo\n` +
    `/antilink on/off — Bloquea links\n` +
    `/antiflood on/off [max] [seg] — Anti-flood\n` +
    `/antibinarios on/off — Bloquea ejecutables/.apk\n` +
    `/modolento [10s/off] — Slow mode\n` +
    `/backupgrupo crear/listar/restaurar — Backup\n` +
    `/recordar @user [nota] — Guardar nota sobre alguien\n` +
    `/apuesta crear preg | op1 | op2 — Crear apuesta\n` +
    `/cerrarapuesta [opción] — Cerrar y pagar\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👑 *SOLO ACHE (creador del bot)*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `_Ache puede ejecutar TODOS los comandos de admin sin importar si es admin del grupo. Estos son los EXCLUSIVOS:_\n\n` +
    `📌 *Autorización de grupos:*\n` +
    `/autorizargrupo — Activa el bot en este grupo\n` +
    `/desautorizargrupo — Quita la autorización\n` +
    `/grupos — Lista de grupos autorizados\n` +
    `/botoffhere · /botonhere — Apagar/encender bot en este grupo\n` +
    `/desactivar @user — Quitar comandos a un usuario\n` +
    `/activar @user — Reactivar comandos a un usuario\n\n` +

    `🧠 *Memoria inyectada:*\n` +
    `/saveinfo @user [info] — Guardar info en la DB\n` +
    `/saveinfo grupo [info] — Guardar info del grupo\n` +
    `/saveinfo nick @user [nuevo apodo]\n` +
    `/saveinfo verinfo @user — Ver lo guardado\n` +
    `/olvidarinfo @user|grupo — Borrar info\n` +
    `_Aliases: /guardarinfo /inyectar /recordarsobre /borrarinfo_\n` +
    `_También vía ! y audio: "guarda que juan es de cali ejemx"_\n\n` +

    `💎 *Premium:*\n` +
    `/autorizarpremium @user [30d] — Da premium\n` +
    `/quitarpremium @user — Quita premium\n` +
    `/espremium [@user] — Ver estado premium\n\n` +

    `🌐 *Sistema global:*\n` +
    `/boton · /botoff — Encender/apagar bot globalmente\n` +
    `/broadcast [msg] — Mensaje a todos los grupos\n` +
    `/antispamon · /antispamoff — Anti-spam global\n` +
    `/eliminargrupo — Expulsa a todos los integrantes (¡peligroso!)\n\n` +

    `🔧 *Debug:*\n` +
    `/debugadmin — Debug y remove de admins del grupo\n` +
    `/diaggrupo — Diagnóstico del grupo\n` +
    `/chatid — ID del chat actual\n` +
    `/lastsends [N] [vacios] — Últimos N envíos del bot (para cazar bugs)\n` +
    `_Aliases: /lastsent /historial_\n\n` +

    `━━━━━━━━━━━━━━━━━━━━\n` +
    `❓ *AYUDA*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `/ayudaweb — Ver la página web con TODOS los comandos explicados\n\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `💻 *Creado por:* @573106013616 \n` +
    `🤖 *Versión:* Botsito V4\n` +
    `━━━━━━━━━━━━━━━━━━━━`
  )

  // Cierre del part1 con instrucción de ver el part2
  const menuPart1 = menuText +
    `\n\n━━━━━━━━━━━━━━━━━━━━\n` +
    `📑 Para ADMIN + ACHE: */menu2*\n` +
    `━━━━━━━━━━━━━━━━━━━━`

  const mentions = [sender, '573106013616@s.whatsapp.net']
  const MAX_MSG = 3500

  // Función auxiliar que parte un texto largo por secciones (delimitadas por ━━━)
  // y los manda en chunks respetando el límite de WhatsApp.
  async function sendChunkedMenu(text, opts = {}) {
    const sections = text.split(/(?=━━━━━━━━━━━━━━━━━━━━\n)/)
    const chunks = []
    let current = ''
    for (const sec of sections) {
      if ((current + sec).length > MAX_MSG && current) {
        chunks.push(current)
        current = sec
      } else {
        current += sec
      }
    }
    if (current.trim()) chunks.push(current)
    for (let i = 0; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1
      const label = chunks.length > 1 ? `\n_📑 ${opts.label || 'Parte'} ${i + 1}/${chunks.length}_` : ''
      if (i === 0 && opts.withGif) {
        await sendGif(sock, from, 'menu', chunks[i] + label, mentions).catch(() => {})
      } else {
        await sock.sendMessage(from, {
          text: chunks[i] + label,
          mentions: isLast ? mentions : [],
        }, sendOptions()).catch(e => console.log('Error chunk menu:', e.message))
      }
      if (!isLast) await new Promise(r => setTimeout(r, 400))
    }
  }

  if (whichMenu === 1) {
    await sendChunkedMenu(menuPart1, { withGif: true, label: 'Parte' })
  } else if (whichMenu === 2) {
    await sendChunkedMenu(menuPart2, { withGif: false, label: 'Admin/Ache' })
  } else {
    // menucompleto / menufull → manda ambos
    await sendChunkedMenu(menuPart1, { withGif: true, label: 'Parte 1' })
    await new Promise(r => setTimeout(r, 600))
    await sendChunkedMenu(menuPart2, { withGif: false, label: 'Parte 2' })
  }
  return
}
if (comando === 'perfil') {
  if (isGroup) await ensureGroupMeta() // poblar LID resolver
  const tgt = target || sender
  const p = getUserProfile(tgt)
  const level = botPersonality(tgt)
  const levelLabel = {
    stranger:'👶 Desconocido/a',
    known:'👤 Conocido/a',
    regular:'⭐ Regular',
    friend:'💫 Amigo/a del bot',
    bestie:'👑 Favorito/a del sistema'
  }[level] || '👤 Conocido/a'

  const karma = getKarma(from, tgt)
  const emojiKarma = karma >= 100 ? '🌟🌟' : karma >= 50 ? '🌟' : karma >= 20 ? '😏' : karma >= 0 ? '😌' : karma >= -20 ? '😬' : '💀'

  // Marriage (acepta ambos formatos)
  const marriage = getMarriage(tgt)
  const spouseJid = marriage?.spouse || marriage?.partner
  const marrTs = marriage?.date || marriage?.since
  let marriageStr = 'Soltero/a'
  if (spouseJid) {
    const dias = Math.floor((Date.now() - (marrTs || Date.now())) / 86400000)
    marriageStr = `💍 Casado/a con @${dn(spouseJid)} (${dias} días)`
  }

  // Premium
  const esPremium = !!p.premium && (!p.premiumUntil || p.premiumUntil > Date.now())
  const premiumStr = esPremium
    ? (p.premiumUntil ? `💎 Premium hasta ${new Date(p.premiumUntil).toLocaleDateString('es-CO')}` : '💎 Premium INDEFINIDO')
    : ''

  // Badges
  const badges = Array.isArray(p.badges) ? p.badges : []
  const badgesStr = badges.length ? `\n🏆 *Badges (${badges.length}):*\n${badges.slice(-5).map(b => `   • ${b}`).join('\n')}${badges.length > 5 ? `\n   _...y ${badges.length - 5} más_` : ''}` : ''

  // Alianzas
  const alianzas = Array.isArray(p.alliances) ? p.alliances : []
  const alianzasStr = alianzas.length ? `\n🤝 *Alianzas (${alianzas.length}):* ${alianzas.slice(0, 5).map(n => `@${dn(`${n}@s.whatsapp.net`)}`).join(', ')}${alianzas.length > 5 ? '...' : ''}` : ''

  // Inventario (resumen)
  const inv = Array.isArray(p.inventory) ? p.inventory : []
  const invCounts = {}
  for (const x of inv) invCounts[x.id] = (invCounts[x.id] || 0) + 1
  const invStr = inv.length ? `\n🎒 *Inventario:* ${Object.entries(invCounts).map(([id, n]) => `${id}×${n}`).join(', ')}` : ''

  // Efectos activos
  const efectos = []
  if (p.shieldUntil > Date.now()) efectos.push(`🛡️ Escudo ${Math.ceil((p.shieldUntil - Date.now())/60000)}min`)
  if (p.extraLifeUntil > Date.now()) efectos.push(`🌱 Vida extra ${Math.ceil((p.extraLifeUntil - Date.now())/3600000)}h`)
  if (p.nuclearCards > 0) efectos.push(`🃏 ${p.nuclearCards} tarjeta(s) nuclear`)
  const efectosStr = efectos.length ? `\n⚡ *Activos:* ${efectos.join(' · ')}` : ''

  // Notas memoria larga
  const notes = Array.isArray(p.notes) ? p.notes : []
  const notesStr = notes.length ? `\n🧠 *El bot recuerda:* ${notes.length} nota(s)` : ''

  // Misión diaria
  const dayKey = todayKey()
  const mision = p.dailyMission?.[dayKey]
  let misionStr = ''
  if (mision) {
    misionStr = mision.claimed ? `\n📜 Misión hoy: ✅ completada (+${mision.recompensa})` : `\n📜 Misión hoy: ⏳ ${mision.texto.slice(0, 40)}...`
  }

  // Última actividad humanizada
  let ultima = 'nunca'
  if (p.lastSeen) {
    const h = (Date.now() - p.lastSeen) / 3600000
    if (h < 1) ultima = `hace ${Math.round(h * 60)} min`
    else if (h < 24) ultima = `hace ${Math.round(h)}h`
    else ultima = `hace ${Math.round(h / 24)} días`
  }

  // Voz clonada
  const vozStr = p.elevenVoiceId ? `\n🎙️ Voz clonada: sí (${p.elevenVoiceId.slice(0, 8)}...)` : ''

  // Title check (Ache)
  const acheTag = isAcheJid(tgt) ? '\n👑 *CREADOR DEL BOT*' : ''

  const cuerpo =
`╔══════════════════════╗
║  👤 *PERFIL DE @${dn(tgt)}*
╚══════════════════════╝${acheTag}

📛 *Apodo:* ${(p.nickname && !/^@?\d{5,}$/.test(p.nickname)) ? p.nickname : 'sin apodo'}
👋 *Nombre:* ${p.name || '_sin nombre guardado_'}
🎖️ *Nivel:* ${levelLabel}
${emojiKarma} *Karma:* ${karma}
💞 *Estado civil:* ${marriageStr}
${premiumStr ? premiumStr + '\n' : ''}🕒 *Última actividad:* ${ultima}
💬 *Interacciones con el bot:* ${p.interactions || 0}${vozStr}${notesStr}${misionStr}${badgesStr}${alianzasStr}${invStr}${efectosStr}

_/perfilbot [@user] — lo que el bot recuerda
/karma — solo karma rápido_`

  await sendGif(sock, from, 'perfil', cuerpo, [tgt, ...(marriage?.partner ? [marriage.partner] : [])])
  return
}

// ── BLOQUEAR/DESBLOQUEAR COMANDOS ─────────────────────────
if (comando === 'bloquear' || comando === 'desbloquear') {
  if (!isGroup) return
  if (!(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return

  const lock = comando === 'bloquear'
  getGroupSettings(from).commandsLocked = lock

  await sendText(sock, from,
    lock
      ? '🔒 Comandos bloqueados. Solo admins pueden usarlos.'
      : '🔓 Comandos desbloqueados. Todos pueden usarlos.',
    [], comando
  )
  return
}

// ── DESACTIVAR/ACTIVAR USUARIO (admin) ─────────────────────
if (comando === 'desactivar' || comando === 'activar') {
  if (!isGroup) return
  if (!(await ensureGroupMeta())) return
  // SOLO Ache (no admins del grupo)
  if (!isAcheJid(sender) && !isOwner) {
    await sock.sendMessage(from, { text: '🔒 Solo Ache puede usar este comando.' }, sendOptions())
    return
  }
  if (!target) {
    await sendText(sock, from, `Uso: */${comando} @usuario*`, [sender], comando)
    return
  }
  const settings = getGroupSettings(from)
  if (!Array.isArray(settings.disabledUsers)) settings.disabledUsers = []
  const normalized = safeNormalizeJid(target)
  if (comando === 'desactivar') {
    if (!settings.disabledUsers.some(j => safeNormalizeJid(j) === normalized)) {
      settings.disabledUsers.push(target)
    }
    saveGroupState()
    await sendText(sock, from, `🚫 *@${dn(target)}* ya no puede usar comandos del bot.\nUsa */activar @user* para reactivarlo.`, [target], comando)
  } else {
    settings.disabledUsers = settings.disabledUsers.filter(j => safeNormalizeJid(j) !== normalized)
    saveGroupState()
    await sendText(sock, from, `✅ *@${dn(target)}* puede usar comandos de nuevo.`, [target], comando)
  }
  return
}

if (comando === 'apodo') {
  if (!argText || /^reset$|^borrar$|^quitar$/i.test(argText.trim())) {
    const p0 = getUserProfile(sender)
    if (/^reset$|^borrar$|^quitar$/i.test(argText?.trim() || '')) {
      p0.nickname = ''
      saveUserMemory()
      await sendText(sock, from, '✅ Apodo borrado.', [sender], 'apodo')
      return
    }
    const current = (p0.nickname && !/^@?\d{5,}$/.test(p0.nickname)) ? p0.nickname : null
    await sendText(sock, from, `Tu apodo actual: ${current || 'sin apodo'}\n\nUsa */apodo [nombre]* para cambiarlo (máx 20 chars).\nUsa */apodo reset* para borrar el apodo.`, [], 'apodo')
    return
  }
  // Validar: no permitir @<digits> ni solo dígitos (no son apodos reales)
  const propuesto = argText.trim().slice(0, 20)
  if (/^@?\d{5,}$/.test(propuesto) || /^@\d/.test(propuesto)) {
    await sendText(sock, from, '🚫 Ese apodo parece un ID/número, no un nombre. Pon algo más decente.', [sender], 'apodo')
    return
  }
  const p = getUserProfile(sender)
  p.nickname = propuesto
  saveUserMemory()
  await sendGif(sock, from, 'apodo', `✅ Listo, *${p.nickname}*. Ya quedaste registrado con ese apodo 😏`, [sender])
  return
}

if (comando === 'karma') {
  const tgt = target || sender
  const k = getKarma(from, tgt)
  const emoji = k >= 100 ? '🏆' : k >= 50 ? '🌟' : k >= 20 ? '😏' : k >= 0 ? '😌' : k >= -20 ? '💀' : '☠️'
  await sendGif(sock, from, 'karma',
    `*Karma de @${dn(tgt)}*\n\nPuntos: *${k}* ${emoji}`,
    [tgt])
  return
}
            // ── TOP KARMA ─────────────────────────────────
            if (comando === 'topkarma') {
              if (!isGroup || !(await ensureGroupMeta())) {
                await sendText(sock, from, 'El top karma funciona en grupos.', [], 'topkarma')
                return
              }
              const groupKarma = karmaData[from] || {}
              const sorted = Object.entries(groupKarma)
                .sort(([,a],[,b]) => b-a)
                .slice(0, 5)
              if (!sorted.length) {
                await sendText(sock, from, 'Nadie tiene karma aún. Usen /warn, /picar, etc. para ganar/perder karma.', [], 'topkarma')
                return
              }
              const lines = sorted.map(([jid, k], i) => `${i+1}. @${dn(jid)}: ${k} pts`)
              await sendGif(sock, from, 'topkarma', `*Top Karma del grupo:*\n\n${lines.join('\n')}`, sorted.map(([j]) => j))
              return
            }

            // ── NARRADOR ON/OFF ────────────────────────────
if (comando === 'stats') {
  if (!isGroup) { await sendText(sock, from, 'Stats solo funciona en grupos.', [], 'stats'); return }
  await ensureGroupMeta()
  const state = getGroupState(from)
  const totals = state.stats.totals
  const today = state.stats.days[todayKey()] || { messages: 0, users: {} }
  const top = topActiveUsers(from, 5)
  const topLines = top.length
    ? top.map(([jid, s], i) => `${i + 1}. @${dn(jid)} — ${s.messages} msgs, ${s.commands || 0} cmds`).join('\n')
    : 'Aún no hay suficiente actividad.'

  // ── ANÁLISIS EXTENDIDO ──
  const msgs = chatMemory[from]?.messages || []
  const last24h = msgs.filter(m => (m.ts || 0) > Date.now() - 24*60*60*1000)
  const last7d = msgs.filter(m => (m.ts || 0) > Date.now() - 7*24*60*60*1000)

  // Hora pico (últimos 7d)
  const hourCounts = new Array(24).fill(0)
  for (const m of last7d) {
    if (m.ts) hourCounts[new Date(m.ts).getHours()]++
  }
  const horaPico = hourCounts.indexOf(Math.max(...hourCounts))
  const pctHoraPico = last7d.length ? Math.round((hourCounts[horaPico] / last7d.length) * 100) : 0

  // Palabras más usadas (stop-words filtrados)
  const stopWords = new Set([
    'el','la','los','las','un','una','unos','unas','de','del','a','al','y','o','en','que','se','no','si',
    'lo','le','les','su','sus','con','por','para','es','son','era','fue','ser','muy','mas','más','pero',
    'esto','eso','aquí','allá','tu','tú','yo','mi','me','te','nos','vos','ya','ese','esa','está','están',
    'esta','estos','estas','hay','han','ha','he','así','ahí','sí','soy','eres','también','tambien','jaja',
    'jajaj','jajaja','xd','q','d'
  ])
  const wordCount = new Map()
  for (const m of last7d) {
    const palabras = String(m.text || '').toLowerCase().replace(/[^\wáéíóúñü\s]/g, ' ').split(/\s+/).filter(Boolean)
    for (const w of palabras) {
      if (w.length < 3 || stopWords.has(w)) continue
      wordCount.set(w, (wordCount.get(w) || 0) + 1)
    }
  }
  const topPalabras = [...wordCount.entries()].sort((a,b) => b[1]-a[1]).slice(0, 5)

  // Tasas
  // Texto normal = mensajes que NO son media (audio/img/sticker/doc) NI comandos
  const totalMedia = (totals.audio || 0) + (totals.images || 0) + (totals.stickers || 0) + (totals.documents || 0)
  const textoNormal = Math.max(0, (totals.messages || 0) - totalMedia - (totals.commands || 0))
  const ratioTexto = totals.messages ? Math.round(textoNormal / totals.messages * 100) : 0
  const ratioAudio = totals.messages ? Math.round((totals.audio || 0) / totals.messages * 100) : 0
  const ratioImg = totals.messages ? Math.round((totals.images || 0) / totals.messages * 100) : 0
  const ratioStk = totals.messages ? Math.round((totals.stickers || 0) / totals.messages * 100) : 0
  const ratioDoc = totals.messages ? Math.round((totals.documents || 0) / totals.messages * 100) : 0
  const ratioCmd = totals.messages ? Math.round((totals.commands || 0) / totals.messages * 100) : 0

  // Día más activo (últimos 7d)
  const dias = Object.entries(state.stats.days || {}).sort((a,b) => b[0].localeCompare(a[0])).slice(0, 7)
  const diaPico = dias.sort((a,b) => (b[1]?.messages || 0) - (a[1]?.messages || 0))[0]

  // 👥 ACTIVOS vs INACTIVOS hoy
  const myJid = safeNormalizeJid(sock.user?.id || '')
  const myKey = myJid.split('@')[0].split(':')[0]
  const todayUserCount = Object.keys(today.users || {}).length
  let totalMembers = 0
  let activosHoy = 0
  let inactivosHoy = 0
  if (meta?.participants) {
    const membersSet = new Set()
    for (const p of meta.participants) {
      const resolved = resolvePhoneJid(p.id) || p.id
      const k = resolved.split('@')[0].split(':')[0]
      if (k && k !== myKey) membersSet.add(k)
    }
    totalMembers = membersSet.size
    // Activos hoy = los que aparecen en today.users (resolviendo LIDs)
    const activosSet = new Set()
    for (const statKey of Object.keys(today.users || {})) {
      const resolved = resolvePhoneJid(statKey) || statKey
      const k = resolved.split('@')[0].split(':')[0]
      if (k && k !== myKey && membersSet.has(k)) activosSet.add(k)
    }
    activosHoy = activosSet.size
    inactivosHoy = Math.max(0, totalMembers - activosHoy)
  }

  const cuerpo =
`📊 *STATS DEL GRUPO*

*💬 ACTIVIDAD*
Mensajes totales: *${totals.messages || 0}*
Últimas 24h: *${last24h.length}*
Últimos 7d: *${last7d.length}*
Hoy: *${today.messages || 0}*

*🕒 PATRÓN HORARIO*
Hora pico: *${String(horaPico).padStart(2,'0')}:00* (${pctHoraPico}% de la actividad)
${diaPico ? `Día más activo: *${diaPico[0]}* (${diaPico[1].messages} msgs)` : ''}

*📁 TIPOS DE MENSAJE*
📝 Texto normal: ${textoNormal} (${ratioTexto}%)
🎙️ Audios: ${totals.audio || 0} (${ratioAudio}%)
🖼️ Imágenes: ${totals.images || 0} (${ratioImg}%)
🎴 Stickers: ${totals.stickers || 0} (${ratioStk}%)
📄 Documentos: ${totals.documents || 0} (${ratioDoc}%)
⚡ Comandos: ${totals.commands || 0} (${ratioCmd}%)

*👥 MIEMBROS HOY*
Total miembros: *${totalMembers}*
🟢 Activos hoy: *${activosHoy}*
⚪ Sin actividad hoy: *${inactivosHoy}*
_Usa /actividad para ver la lista completa_

*🔤 PALABRAS TOP (7d)*
${topPalabras.length ? topPalabras.map(([w, c], i) => `${i+1}. *${w}* (${c})`).join('\n') : '_sin datos_'}

*🏆 TOP ACTIVOS*
${topLines}`

  await sendGif(sock, from, 'stats', cuerpo, top.map(([jid]) => jid))
  return
}

if (comando === 'topactivos') {
  if (!isGroup) { await sendText(sock, from, 'El ranking de actividad solo funciona en grupos.', [], 'topactivos'); return }
  const limit = Math.min(15, Math.max(3, Number(args[0]) || 10))
  const top = topActiveUsers(from, limit)
  if (!top.length) { await sendText(sock, from, 'Todavia no tengo actividad suficiente para rankear.', [], 'topactivos'); return }
  const lines = top.map(([jid, s], i) => `${i + 1}. @${dn(jid)} - ${s.messages} mensajes (${s.words || 0} palabras)`)
  await sendGif(sock, from, 'topactivos', `*Top usuarios mas activos*\n\n${lines.join('\n')}`, top.map(([jid]) => jid))
  return
}

// /actividad — ranking de TODOS los miembros del grupo del DÍA (12am hora COL → reset)
// Activos primero (orden desc), luego inactivos (los que no escribieron hoy)
if (comando === 'actividad' || comando === 'actividadhoy' || comando === 'actividaddia') {
  if (!isGroup) { await sendText(sock, from, 'Solo en grupos.', [], 'general'); return }
  if (!(await ensureGroupMeta())) {
    await sock.sendMessage(from, { text: 'No pude leer la lista de miembros del grupo.' }, sendOptions())
    return
  }
  const state = getGroupState(from)
  const day = todayKey()
  const dayData = state.stats.days[day] || { messages: 0, users: {} }
  const todayUsers = dayData.users || {} // { jid: msgCount }

  // Lista de TODOS los participantes del grupo (excepto el bot)
  const myJid = safeNormalizeJid(sock.user?.id || '')
  const myKey = myJid.split('@')[0].split(':')[0]
  const participants = (meta?.participants || [])
    .map(p => p.id || p.jid)
    .filter(jid => jid)

  // Normalizar y resolver LIDs a teléfono real
  const allMembers = new Map() // resolvedJid -> { jid, msgs }
  for (const pid of participants) {
    const resolved = resolvePhoneJid(pid) || pid
    const k = resolved.split('@')[0].split(':')[0]
    if (k === myKey || k === 'Botsito') continue
    if (!allMembers.has(k)) {
      // Buscar msgs hoy del usuario (puede estar como LID o como teléfono en stats)
      let msgs = 0
      for (const [statKey, count] of Object.entries(todayUsers)) {
        const statResolved = resolvePhoneJid(statKey) || statKey
        const statK = statResolved.split('@')[0].split(':')[0]
        if (statK === k) msgs += count
      }
      allMembers.set(k, { jid: resolved, msgs, originalJid: pid })
    }
  }

  // También incluir usuarios que escribieron HOY pero NO están en participants
  // (ex-miembros que escribieron antes de salir, o sender que aparece distinto)
  for (const [statKey, count] of Object.entries(todayUsers)) {
    const resolved = resolvePhoneJid(statKey) || statKey
    const k = resolved.split('@')[0].split(':')[0]
    if (k === myKey || k === 'Botsito') continue
    if (!allMembers.has(k)) {
      allMembers.set(k, { jid: resolved, msgs: count, exMember: true })
    }
  }

  if (allMembers.size === 0) {
    await sock.sendMessage(from, { text: '😔 No pude obtener la lista de miembros.' }, sendOptions())
    return
  }

  // Separar activos vs inactivos
  const all = Array.from(allMembers.values())
  const active = all.filter(u => u.msgs > 0).sort((a, b) => b.msgs - a.msgs)
  const inactive = all.filter(u => u.msgs === 0)

  // ── MSG 1: HEADER + ACTIVOS ──
  const headerLines = []
  headerLines.push(`📊 *ACTIVIDAD DEL DÍA — ${day}*`)
  headerLines.push(`_Hora Colombia · Reset a las 12:00 AM_`)
  headerLines.push('')
  headerLines.push(`👥 *${all.length} miembros* · 💬 *${dayData.messages || 0} msgs hoy*`)
  headerLines.push('')

  const activeMentions = []
  if (active.length > 0) {
    headerLines.push(`🟢 *Activos hoy (${active.length}):*`)
    active.forEach((u, i) => {
      const k = u.jid.split('@')[0].split(':')[0]
      const profile = userMemory[k] || {}
      const display = profile.nickname || profile.name
      const name = display || `@${k}`
      headerLines.push(`${i + 1}. ${name} — ${u.msgs} msg${u.msgs !== 1 ? 's' : ''}${u.exMember ? ' _(ex-miembro)_' : ''}`)
      activeMentions.push(`${k}@s.whatsapp.net`)
    })
  }
  if (inactive.length > 0) {
    headerLines.push('')
    headerLines.push(`⚪ *Sin actividad hoy (${inactive.length})* — los etiqueto abajo:`)
  }
  await sock.sendMessage(from, { text: headerLines.join('\n'), mentions: activeMentions }, sendOptions())

  // ── MSGs 2..N: INACTIVOS — todos, paginados ──
  // WhatsApp permite ~4000 chars por mensaje. Cada @número ≈ 14 chars.
  // Vamos a meter ~200 mentions por mensaje (≈ 2800 chars) para tener margen.
  // También limitamos a 200 mentions/mensaje porque algunos clientes WA
  // tienen problemas con arrays de mentions muy grandes.
  if (inactive.length > 0) {
    const CHUNK_SIZE = 150
    const inactiveKeys = inactive.map(u => u.jid.split('@')[0].split(':')[0])
    const totalChunks = Math.ceil(inactiveKeys.length / CHUNK_SIZE)
    for (let i = 0; i < totalChunks; i++) {
      const chunk = inactiveKeys.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
      const mentions = chunk.map(k => `${k}@s.whatsapp.net`)
      const text = `⚪ *Inactivos ${i + 1}/${totalChunks}* (${chunk.length} personas):\n\n` +
                   chunk.map(k => `@${k}`).join(' ')
      try {
        await sock.sendMessage(from, { text, mentions }, sendOptions())
      } catch (e) {
        console.log(`Error enviando inactivos ${i+1}/${totalChunks}:`, e.message?.slice(0,100))
      }
      // Pequeña pausa entre mensajes para no triggear rate limit
      if (i < totalChunks - 1) await new Promise(r => setTimeout(r, 800))
    }
  }
  return
}

if (comando === 'antiflood') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const val = (args[0] || '').toLowerCase()
  if (!['on', 'off'].includes(val)) {
    const f = settings.antiflood || { enabled: false, max: 5, windowMs: 8000 }
    await sendText(sock, from, `Antiflood: *${f.enabled ? 'ON' : 'OFF'}*\nUso: /antiflood on [max] [segundos]\nEjemplo: /antiflood on 5 8`, [], 'antiflood')
    return
  }
  settings.antiflood = {
    enabled: val === 'on',
    max: Math.min(20, Math.max(3, Number(args[1]) || settings.antiflood?.max || 5)),
    windowMs: Math.min(60000, Math.max(3000, (Number(args[2]) || Math.round((settings.antiflood?.windowMs || 8000) / 1000)) * 1000)),
    action: 'delete',
  }
  saveGroupState()
  await sendText(sock, from, val === 'on'
    ? `Antiflood activado: max ${settings.antiflood.max} mensajes cada ${Math.round(settings.antiflood.windowMs / 1000)}s.`
    : 'Antiflood desactivado.',
    [], 'antiflood')
  return
}

// ── HISTORIA COLABORATIVA ─────────────────────────────────
// /iniciarhistoria [tema opcional] — el bot escribe un inicio.
// /sigue [línea] — cada usuario aporta su línea (max ~8).
// /cerrarhistoria — el bot escribe el final.
if (comando === 'iniciarhistoria') {
  if (!isGroup) return
  if (storyState.has(from)) {
    await sendText(sock, from, '📖 Ya hay una historia activa. Usa /cerrarhistoria para terminarla primero.', [], 'iniciarhistoria')
    return
  }
  const tema = argText.trim() || pick(['un grupo de WhatsApp embrujado', 'un narco vegetariano', 'una IA que se enamora del admin', 'un sticker maldito', 'un viaje en bus que termina mal'])
  await sock.sendMessage(from, { text: `📖 *NUEVA HISTORIA* — tema: *${tema}*\n_Escribiendo inicio..._` }, sendOptions())
  try {
    const res = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 400,
      temperature: 0.95,
      messages: [
        { role: 'system', content: 'Eres Botsito escritor colombiano con humor negro. Inicia una historia en 2-3 oraciones COMPLETAS con personajes que dejen ganchos para que otros sigan. Español colombiano informal. No dejes la oración a la mitad.' },
        { role: 'user', content: `Inicia una historia sobre: ${tema}` }
      ]
    })
    const inicio = res.choices[0]?.message?.content?.trim() || `Era un día más en el grupo cuando algo extraño pasó con ${tema}.`
    storyState.set(from, {
      tema,
      lineas: [`🤖 Botsito: ${inicio}`],
      participantes: new Set(),
      startedAt: Date.now(),
    })
    await sock.sendMessage(from, {
      text: `📖 *HISTORIA: ${tema}*\n\n${inicio}\n\n_Continúa con */sigue [tu línea]*. Cuando quieran terminar: /cerrarhistoria_`
    }, sendOptions())
  } catch (e) {
    console.log('Error iniciar historia:', e.message)
    await sock.sendMessage(from, { text: 'No pude empezar la historia 😭' }, sendOptions())
  }
  return
}

if (comando === 'sigue') {
  if (!isGroup) return
  const story = storyState.get(from)
  if (!story) {
    await sendText(sock, from, '📖 No hay historia activa. Empieza una con /iniciarhistoria [tema].', [], 'sigue')
    return
  }
  if (!argText.trim()) {
    await sendText(sock, from, 'Ejemplo: /sigue Y entonces apareció un cura con un machete.', [], 'sigue')
    return
  }
  if (story.lineas.length >= 10) {
    await sendText(sock, from, '📖 La historia ya tiene muchas líneas. Cierra con /cerrarhistoria.', [], 'sigue')
    return
  }
  const nick = userNickname(sender, senderName)
  story.lineas.push(`${nick}: ${argText.trim()}`)
  story.participantes.add(sender)
  await sendText(sock, from, `✍️ Línea agregada por @${senderNumber}. Total: ${story.lineas.length}.\n_Sigue con /sigue o cierra con /cerrarhistoria._`, [sender], 'sigue')
  return
}

if (comando === 'cerrarhistoria') {
  if (!isGroup) return
  const story = storyState.get(from)
  if (!story) {
    await sendText(sock, from, '📖 No hay historia activa.', [], 'cerrarhistoria')
    return
  }
  await sock.sendMessage(from, { text: `📖 *Cerrando historia "${story.tema}"...*` }, sendOptions())
  try {
    const lineasTexto = story.lineas.join('\n')
    const res = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 500,
      temperature: 0.9,
      messages: [
        { role: 'system', content: 'Eres Botsito escritor colombiano con humor negro. Cierra una historia colaborativa con un final inesperado, gracioso y COMPLETO en 3-4 oraciones. Español colombiano. NUNCA dejes el final a la mitad.' },
        { role: 'user', content: `La historia hasta ahora:\n${lineasTexto}\n\nEscribe SOLO el final, completo y con cierre.` }
      ]
    })
    const final = res.choices[0]?.message?.content?.trim() || 'Y todos murieron. Fin.'
    const cuerpo = `📖 *HISTORIA FINAL — ${story.tema}*\n\n${story.lineas.join('\n')}\n\n🤖 Botsito (final): ${final}\n\n_Participaron: ${[...story.participantes].length} personas._`
    await sock.sendMessage(from, { text: cuerpo }, sendOptions())
    // Recompensar participantes
    for (const jid of story.participantes) {
      addKarma(from, jid, 3)
    }
    storyState.delete(from)
  } catch (e) {
    console.log('Error cerrar historia:', e.message)
    storyState.delete(from)
  }
  return
}

// ── /simular @user — imita el estilo del usuario ─────────
if (comando === 'simular') {
  if (!isGroup) return
  if (!target) {
    await sock.sendMessage(from, { text: 'Ejemplo: /simular @usuario\n_Genero un mensaje en su estilo._' }, sendOptions())
    return
  }
  if (isAcheJid(target)) {
    await sendText(sock, from, 'No simulo a Ache. Es único.', [], 'permiso')
    return
  }
  // Inmunidad premium
  const targetSimP = getUserProfile(target)
  if (targetSimP.premium && (!targetSimP.premiumUntil || targetSimP.premiumUntil > Date.now())) {
    await sendText(sock, from, `💎 @${dn(target)} es premium. No se simula.`, [target], 'permiso')
    return
  }
  const targetNum = dn(target)
  const targetRaw = displayNumber(target)
  const msgs = (chatMemory[from]?.messages || []).filter(m => m.sender === targetRaw).slice(-40)
  if (msgs.length < 4) {
    await sock.sendMessage(from, { text: `🎭 No tengo suficientes mensajes de @${targetNum} para imitarlo.`, mentions: [target] }, sendOptions())
    return
  }
  const ejemplos = msgs.map(m => `- "${m.text}"`).join('\n')
  try {
    const res = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 180,
      temperature: 0.95,
      messages: [
        { role: 'system', content: 'Eres Botsito imitando a un usuario específico. Analiza su estilo (frases típicas, jerga, longitud, tono, emojis, errores comunes) y genera UN solo mensaje que él podría haber escrito. NO uses comillas, NO expliques, solo el mensaje en su voz. Máximo 2 oraciones.' },
        { role: 'user', content: `Mensajes reales del usuario:\n${ejemplos}\n\nEscribe un mensaje nuevo en su estilo, sobre cualquier tema casual de chat.` }
      ]
    })
    const reply = res.choices[0]?.message?.content?.trim().replace(/^["'`]|["'`]$/g, '')
    if (!reply) {
      await sock.sendMessage(from, { text: 'No pude imitarlo, su estilo es indescifrable 🤷', mentions: [target] }, sendOptions())
      return
    }
    await sock.sendMessage(from, {
      text: `🎭 *Simulación de @${targetNum}:*\n\n_"${reply}"_\n\n_(no fue él, fui yo 😏)_`,
      mentions: [target]
    }, sendOptions())
  } catch (e) {
    console.log('Error simular:', e.message)
    await sock.sendMessage(from, { text: 'Error generando simulación 😭' }, sendOptions())
  }
  return
}

// ── MISIONES DIARIAS ──────────────────────────────────────
// /mision — pide tu misión del día. /misiones completar — marca completada.
if (comando === 'mision' || comando === 'misiones') {
  const sub = (args[0] || '').toLowerCase()
  const p = getUserProfile(sender)
  p.dailyMission = p.dailyMission || {}
  const dayKey = todayKey()

  // Generar misión si no existe para hoy
  if (!p.dailyMission[dayKey]) {
    const pool = [
      { texto: 'Manda un sticker que te describa', recompensa: 5 },
      { texto: 'Comenta en el chat tu plan para hoy en una sola oración', recompensa: 3 },
      { texto: 'Reacciona con 🔥 a 5 mensajes diferentes', recompensa: 4 },
      { texto: 'Manda un piropo a alguien del grupo (con /piropo @user)', recompensa: 6 },
      { texto: 'Confiesa algo random con /confesar', recompensa: 5 },
      { texto: 'Juega una partida de /ppt con el bot', recompensa: 4 },
      { texto: 'Gana una trivia con /trivia', recompensa: 8 },
      { texto: 'Saca un fact con /fact y compártelo', recompensa: 3 },
      { texto: 'Roastea a alguien con /roast (que no sea Ache 👀)', recompensa: 7 },
      { texto: 'Manda un audio diciendo "botsito ya estoy aquí"', recompensa: 6 },
      { texto: 'Cambia tu apodo con /apodo a algo gracioso', recompensa: 4 },
      { texto: 'Mira tu /perfil y diles tu karma actual', recompensa: 3 },
    ]
    p.dailyMission[dayKey] = { ...pick(pool), claimed: false }
    await saveUserMemory()
  }

  const mision = p.dailyMission[dayKey]

  if (sub === 'completar' || sub === 'completada' || sub === 'completo') {
    if (mision.claimed) {
      await sendText(sock, from, `📜 Ya reclamaste tu misión de hoy, @${senderNumber}. Vuelve mañana.`, [sender], 'mision')
      return
    }
    mision.claimed = true
    addKarma(from, sender, mision.recompensa)
    await saveUserMemory()
    await sendText(sock, from, `🏅 *MISIÓN COMPLETADA* — @${senderNumber} +${mision.recompensa} karma.`, [sender], 'mision')
    return
  }

  const estado = mision.claimed ? '✅ COMPLETADA' : '⏳ Pendiente'
  await sendText(sock, from,
`📜 *MISIÓN DEL DÍA* — @${senderNumber}

🎯 ${mision.texto}
🪙 Recompensa: +${mision.recompensa} karma
📌 Estado: ${estado}

_Cuando la completes, escribe */mision completar*._
_(Reset diario)_`,
    [sender], 'mision')
  return
}

// ── CLONACIÓN DE VOZ (ElevenLabs) ─────────────────────────
// /clonarvoz iniciar  → bot empieza a coleccionar tus audios siguientes (30s mín)
// /clonarvoz crear    → cierra colección y crea la voz en ElevenLabs
// /clonarvoz cancelar → cancela
// /hablarcomo @user [texto] → genera audio con la voz clonada del user (si existe)
if (comando === 'clonarvoz') {
  if (!elevenlabs.isEnabled()) {
    await sendText(sock, from, `🎤 Clonación de voz no está configurada.\n\nNecesitas agregar *ELEVENLABS_API_KEY* a tu .env. ElevenLabs Free da 10k caracteres/mes gratis.\nMás info: https://elevenlabs.io`, [], 'menu')
    return
  }
  // PREMIUM GATE: solo premium puede clonar voz
  if (!isOwner && !isAcheJid(sender)) {
    const senderP = getUserProfile(sender)
    const esPremium = !!senderP.premium && (!senderP.premiumUntil || senderP.premiumUntil > Date.now())
    if (!esPremium) {
      await sendText(sock, from, `🔒 *FUNCIÓN PREMIUM*\n\nClonar voz consume mi cuota de ElevenLabs. Solo usuarios premium pueden hacerlo.\n\nHabla con Ache para que te autorice con */autorizarpremium @${senderNumber}*.`, [sender], 'permiso')
      return
    }
  }
  const sub = (args[0] || '').toLowerCase()
  const p = getUserProfile(sender)

  if (sub === 'iniciar') {
    p.voiceSamples = []
    p.voiceCollecting = true
    await saveUserMemory()
    await sendText(sock, from, `🎙️ *RECOLECCIÓN INICIADA*\nMándame audios (notas de voz). Voy a juntarlos para clonar tu voz.\nCuando tengas 3-5 audios cortos: /clonarvoz crear\nO cancela: /clonarvoz cancelar`, [sender], 'menu')
    return
  }

  if (sub === 'cancelar') {
    p.voiceCollecting = false
    p.voiceSamples = []
    await saveUserMemory()
    await sendText(sock, from, '❌ Recolección cancelada.', [sender], 'menu')
    return
  }

  if (sub === 'crear') {
    if (!p.voiceSamples?.length) {
      await sendText(sock, from, '🎙️ No tengo audios tuyos. /clonarvoz iniciar primero.', [], 'menu')
      return
    }
    await sendText(sock, from, `🎙️ Clonando voz con ${p.voiceSamples.length} samples... espera un toque.`, [sender], 'menu')
    try {
      // Leer todos los audios persistidos
      const samples = []
      for (const sPath of p.voiceSamples) {
        try {
          const buf = await fs.readFile(sPath)
          samples.push({ buffer: buf, filename: path.basename(sPath) })
        } catch {}
      }
      const voiceId = await elevenlabs.cloneVoiceFromSamples(`bot_${senderNumber}`, samples)
      if (!voiceId) throw new Error('ElevenLabs no devolvió voiceId')
      p.elevenVoiceId = voiceId
      p.voiceCollecting = false
      // Limpieza de archivos temporales
      for (const sPath of p.voiceSamples) {
        await fs.unlink(sPath).catch(() => {})
      }
      p.voiceSamples = []
      await saveUserMemory()
      await sendText(sock, from, `✅ Voz clonada. ID: \`${voiceId}\`\nAhora otros pueden hacerte hablar con */hablarcomo @${senderNumber} [texto]*.`, [sender], 'menu')
    } catch (e) {
      console.log('Error clonar voz:', e.message)
      await sendText(sock, from, `❌ Error clonando: ${e.message}`, [], 'menu')
    }
    return
  }

  // Default: estado
  if (p.elevenVoiceId) {
    await sendText(sock, from, `🎙️ Ya tienes una voz clonada (\`${p.elevenVoiceId}\`).\nUsa /hablarcomo @${senderNumber} [texto].\nPara re-clonar: /clonarvoz iniciar`, [sender], 'menu')
  } else if (p.voiceCollecting) {
    await sendText(sock, from, `🎙️ Estás recolectando audios (${p.voiceSamples?.length || 0}). Cuando tengas 3-5: /clonarvoz crear`, [sender], 'menu')
  } else {
    await sendText(sock, from, `🎙️ *CLONACIÓN DE VOZ*\n\n/clonarvoz iniciar — empezar a recolectar audios\n/clonarvoz crear — clonar voz con audios recolectados\n/clonarvoz cancelar — cancelar`, [], 'menu')
  }
  return
}

if (comando === 'hablarcomo') {
  if (!elevenlabs.isEnabled()) {
    await sendText(sock, from, '🎤 Clonación no configurada. /clonarvoz para info.', [], 'menu')
    return
  }
  // PREMIUM GATE: solo premium puede generar voz
  if (!isOwner && !isAcheJid(sender)) {
    const senderP = getUserProfile(sender)
    const esPremium = !!senderP.premium && (!senderP.premiumUntil || senderP.premiumUntil > Date.now())
    if (!esPremium) {
      await sendText(sock, from, `🔒 *FUNCIÓN PREMIUM*\n\nGenerar audio con voz clonada consume cuota de ElevenLabs. Solo premium.\n\nHabla con Ache para autorización con */autorizarpremium @${senderNumber}*.`, [sender], 'permiso')
      return
    }
  }
  if (!target) {
    await sendText(sock, from, 'Ejemplo: /hablarcomo @usuario [texto a decir]', [], 'menu')
    return
  }
  if (isAcheJid(target)) {
    await sendText(sock, from, 'No imito a Ache. Su voz es sagrada.', [], 'permiso')
    return
  }
  const targetP = getUserProfile(target)
  if (!targetP.elevenVoiceId) {
    await sendText(sock, from, `🎙️ @${dn(target)} no tiene voz clonada. Que use /clonarvoz iniciar primero.`, [target], 'menu')
    return
  }
  const texto = args.filter(a => !a.startsWith('@') && !/^\d{6,}$/.test(a)).join(' ').trim()
  if (!texto) {
    await sendText(sock, from, 'Ejemplo: /hablarcomo @user el texto que diga', [], 'menu')
    return
  }
  if (texto.length > 300) {
    await sendText(sock, from, 'Máx 300 caracteres por audio (cuota de ElevenLabs).', [], 'menu')
    return
  }
  await sock.sendMessage(from, { text: `🎙️ Generando audio en la voz de @${dn(target)}...`, mentions: [target] }, sendOptions())
  try {
    const buffer = await elevenlabs.generateSpeech(texto, targetP.elevenVoiceId)
    if (!buffer) throw new Error('ElevenLabs no devolvió audio')
    await sock.sendMessage(from, {
      audio: buffer,
      mimetype: 'audio/mpeg',
      ptt: true
    }, sendOptions())
  } catch (e) {
    console.log('Error hablarcomo:', e.message)
    await sock.sendMessage(from, { text: `❌ Error generando audio: ${e.message}` }, sendOptions())
  }
  return
}

// ── JUEGO +18 CON INSCRIPCIÓN ─────────────────────────────
// /picante crear  → abre inscripciones
// /picante entrar → te inscribes
// /picante empezar → el creador inicia las rondas
// /picante salir   → salir de la sala
// /picante cerrar  → cancelar
if (comando === 'picante') {
  if (!isGroup) return
  if (!(await ensureGroupMeta())) return
  if (!getGroupSettings(from).adult) {
    await sendText(sock, from, '🔞 Necesitas /modo18 on para usar /picante.', [], 'permiso')
    return
  }
  const sub = (args[0] || '').toLowerCase()
  let session = picanteSessions.get(from)

  if (sub === 'crear' || (!sub && !session)) {
    if (session) {
      await sendText(sock, from, '🎲 Ya hay una sala activa. /picante entrar | empezar | cerrar', [], 'menu')
      return
    }
    session = {
      creator: sender,
      participants: new Set([numberFromJid(sender)]),
      started: false,
      round: 0,
      maxRounds: 6,
      lastUserPlayed: null,
    }
    picanteSessions.set(from, session)
    await sock.sendMessage(from, {
      text: `🔞🎲 *PICANTE ABIERTO* — creado por @${dn(sender)}\n\nQuien quiera jugar: */picante entrar*\nCuando estén listos: */picante empezar* (lo manda el creador)\nMáximo 6 rondas. Solo juegan los inscritos.`,
      mentions: [sender]
    }, sendOptions())
    return
  }

  if (sub === 'entrar') {
    if (!session) { await sendText(sock, from, 'No hay sala activa. Crea una con /picante crear.', [], 'menu'); return }
    if (session.started) { await sendText(sock, from, '🎲 La sala ya empezó, no se aceptan más jugadores.', [], 'menu'); return }
    if (session.participants.has(numberFromJid(sender))) {
      await sendText(sock, from, 'Ya estás dentro 😏', [sender], 'menu')
      return
    }
    session.participants.add(numberFromJid(sender))
    await sock.sendMessage(from, {
      text: `🎲 @${dn(sender)} se metió al juego. Total: ${session.participants.size}.`,
      mentions: [sender]
    }, sendOptions())
    return
  }

  if (sub === 'salir') {
    if (!session) return
    session.participants.delete(numberFromJid(sender))
    await sendText(sock, from, `@${senderNumber} salió de la sala.`, [sender], 'menu')
    return
  }

  if (sub === 'cerrar') {
    if (!session) return
    if (!sameJid(sender, session.creator) && !isOwner && !isAdmin) {
      await sendText(sock, from, 'Solo el creador o un admin puede cerrar la sala.', [], 'permiso')
      return
    }
    picanteSessions.delete(from)
    await sendText(sock, from, '🚪 Sala cerrada.', [], 'menu')
    return
  }

  if (sub === 'empezar' || sub === 'start') {
    if (!session) { await sendText(sock, from, 'No hay sala. /picante crear.', [], 'menu'); return }
    if (!sameJid(sender, session.creator) && !isOwner) {
      await sendText(sock, from, 'Solo el creador puede empezar.', [], 'permiso')
      return
    }
    if (session.participants.size < 2) {
      await sendText(sock, from, '🎲 Necesitas al menos 2 jugadores inscritos para empezar.', [], 'menu')
      return
    }
    session.started = true
    await sock.sendMessage(from, {
      text: `🔞🎲 *JUEGO PICANTE INICIADO* — ${session.participants.size} jugadores\n\nVamos con la primera ronda. Después usa */picante siguiente* para la próxima.`,
    }, sendOptions())
    session.round = 1
    await lanzarRondaPicante(sock, from, session)
    return
  }

  if (sub === 'siguiente' || sub === 'next') {
    if (!session || !session.started) { await sendText(sock, from, 'Empieza primero con /picante empezar.', [], 'menu'); return }
    if (session.round >= session.maxRounds) {
      await sendText(sock, from, '🎲 Se acabaron las rondas. /picante cerrar para terminar.', [], 'menu')
      return
    }
    session.round += 1
    await lanzarRondaPicante(sock, from, session)
    return
  }

  // Default: estado actual
  if (!session) { await sendText(sock, from, 'No hay sala activa. /picante crear para iniciar una.', [], 'menu'); return }
  const participantJids = [...session.participants].map(n => `${n}@s.whatsapp.net`)
  const lista = participantJids.map(j => `@${dn(j)}`).join(', ')
  await sock.sendMessage(from, {
    text: `🎲 *SALA PICANTE*\nCreador: @${dn(session.creator)}\nJugadores (${session.participants.size}): ${lista}\nEstado: ${session.started ? `ronda ${session.round}/${session.maxRounds}` : 'esperando jugadores'}`,
    mentions: [session.creator, ...participantJids]
  }, sendOptions())
  return
}

// ── AUTORIZAR GRUPOS DINÁMICAMENTE ─────────────────────────
// /autorizargrupo  → activa el grupo actual (solo Ache/owner)
// /desautorizargrupo → quita la autorización (vuelve a ignorarse)
// /grupos → lista grupos autorizados dinámicamente
if (comando === 'autorizargrupo') {
  if (!isAcheSender) {
    await sendText(sock, from, '🚫 Solo Ache puede autorizar grupos.', [], 'permiso')
    return
  }
  if (!isGroup) {
    await sendText(sock, from, 'Este comando se usa desde DENTRO del grupo que quieres autorizar.', [], 'menu')
    return
  }
  // Forzar fetch de metadata para tener el nombre del grupo (ensureGroupMeta puede no haber corrido aún)
  if (!meta) {
    try { meta = await sock.groupMetadata(from); indexLidParticipants(meta) } catch {}
  }
  const nombreGrupo = meta?.subject || groupMetaCache.get(from)?.meta?.subject || 'grupo sin nombre'

  if (CONFIG.allowedGroupJids.includes(from)) {
    await sendText(sock, from, `✅ El grupo *${nombreGrupo}* ya estaba autorizado (hardcoded). No hace falta.`, [], 'menu')
    return
  }
  const gstate = getGroupState(from)
  if (gstate.authorized) {
    await sendText(sock, from, `✅ El grupo *${nombreGrupo}* ya estaba autorizado dinámicamente.`, [], 'menu')
    return
  }
  gstate.authorized = true
  gstate.authorizedBy = senderNumber
  gstate.authorizedAt = Date.now()
  gstate.authorizedName = nombreGrupo
  await saveGroupState()
  await sendText(sock, from, `✅ *GRUPO AUTORIZADO* 🎉\n\n📛 *${nombreGrupo}*\nAutorizado por @${senderNumber}.\nDesde ya el bot responde a todos los comandos aquí.\n\nPara revertir: */desautorizargrupo*`, [sender], 'menu')
  return
}

if (comando === 'desautorizargrupo') {
  if (!isAcheSender) {
    await sendText(sock, from, '🚫 Solo Ache puede desautorizar grupos.', [], 'permiso')
    return
  }
  if (!isGroup) return
  if (!meta) { try { meta = await sock.groupMetadata(from) } catch {} }
  const nombreGrupo = meta?.subject || groupMetaCache.get(from)?.meta?.subject || getGroupState(from).authorizedName || 'grupo sin nombre'

  if (CONFIG.allowedGroupJids.includes(from)) {
    await sendText(sock, from, `🚫 El grupo *${nombreGrupo}* está hardcoded en la config inicial. No se puede desautorizar desde aquí.`, [], 'menu')
    return
  }
  const gstate = getGroupState(from)
  if (!gstate.authorized) {
    await sendText(sock, from, `El grupo *${nombreGrupo}* no estaba autorizado.`, [], 'menu')
    return
  }
  gstate.authorized = false
  await saveGroupState()
  await sendText(sock, from, `🚫 *Grupo desautorizado:* ${nombreGrupo}\n\nEl bot dejará de responder aquí. Solo tú (Ache) podrás reactivarlo con /autorizargrupo.`, [], 'menu')
  return
}

if (comando === 'novedades' || comando === 'nuevo' || comando === 'cambios' || comando === 'whatsnew' || comando === 'changelog') {
  await sock.sendMessage(from, { text: formatRecentFeatures(12), mentions: [sender] }, sendOptions())
  return
}

if (comando === 'speedtest' || comando === 'speed') {
  await sock.sendMessage(from, { text: '⚡ *Midiendo velocidad...*\n_Esto toma 5-10 segundos._' }, sendOptions())
  const result = await runSpeedTest()
  if (!result) {
    await sock.sendMessage(from, { text: '❌ No pude medir la velocidad. Inténtalo otra vez.' }, sendOptions())
    return
  }
  const lines = result.results.map(r => `📦 ${r.size}: ${r.mbps} Mbps (${r.elapsed}s)`).join('\n')
  const text = `⚡ *SPEED TEST*\n\n${lines}\n\n📡 Latencia: *${result.ping} ms*\n\n_Servidor del bot: Railway_`
  await sock.sendMessage(from, { text }, sendOptions())
  return
}

if (comando === 'verificar' || comando === 'safe' || comando === 'safelink' || comando === 'eslink') {
  if (!argText && !content.extendedTextMessage?.contextInfo?.quotedMessage) {
    await sock.sendMessage(from, { text: '❓ *Uso:* /verificar https://link.com\nO responde a un mensaje con link y usa */verificar*' }, sendOptions())
    return
  }
  const quoted = content.extendedTextMessage?.contextInfo?.quotedMessage
  const quotedText = quoted?.conversation || quoted?.extendedTextMessage?.text || ''
  const url = argText.match(/https?:\/\/[^\s]+/)?.[0] || quotedText.match(/https?:\/\/[^\s]+/)?.[0]
  if (!url) {
    await sock.sendMessage(from, { text: '❓ No encontré ningún link.\nUso: /verificar https://link.com' }, sendOptions())
    return
  }
  const safety = analyzeLinkSafety(url)
  if (!safety) {
    await sock.sendMessage(from, { text: '❌ URL inválida.' }, sendOptions())
    return
  }
  const emoji = { 'SEGURO': '✅', 'PRECAUCIÓN': '⚠️', 'SOSPECHOSO': '🚨', 'PELIGROSO': '💀' }[safety.level] || '❓'
  const text = `${emoji} *Análisis del link*\n\n🔗 Dominio: \`${safety.host}\`\n📊 Riesgo: *${safety.level}* (puntaje ${safety.risk})\n\n${safety.reasons.length ? '*Banderas detectadas:*\n' + safety.reasons.map(r => `• ${r}`).join('\n') : '_No se detectaron banderas obvias. Aun así, ten precaución._'}`
  await sock.sendMessage(from, { text }, sendOptions())
  return
}

if (comando === 'cookies') {
  if (!isAcheSender) {
    await sendText(sock, from, '🚫 Solo Ache puede ver el estado de las cookies.', [], 'permiso')
    return
  }
  const files = await listCookieFiles()
  if (!files.length) {
    await sendText(sock, from, '🍪 *Estado de cookies:* SIN cookies cargadas.\n\nSube un archivo cookies.txt a la raíz del bot para descargar de YouTube.', [], 'menu')
    return
  }
  const now = Date.now()
  const lines = [`🍪 *Estado de cookies* (${files.length} totales)\n`]
  for (let i = 0; i < files.length; i++) {
    const name = path.basename(files[i])
    const exhaustedUntil = _exhaustedCookiesUntil.get(files[i]) || 0
    const isExhausted = now < exhaustedUntil
    const isLastWorking = i === _lastWorkingCookieIdx
    let status = '✅ activa'
    if (isExhausted) {
      const hoursLeft = Math.ceil((exhaustedUntil - now) / (60 * 60 * 1000))
      status = `❌ agotada (reintenta en ${hoursLeft}h)`
    } else if (isLastWorking) {
      status = '⭐ última que funcionó'
    }
    lines.push(`${i + 1}. ${name} — ${status}`)
  }
  lines.push('\n_Para renovar una vencida: extráela del navegador y subla con el mismo nombre._')
  await sendText(sock, from, lines.join('\n'), [], 'menu')
  return
}

if (comando === 'grupos') {
  if (!isAcheSender) {
    await sendText(sock, from, '🚫 Solo Ache puede ver la lista.', [], 'permiso')
    return
  }
  // Refrescar metadata para conseguir nombres
  const dynamics = []
  for (const [jid, st] of Object.entries(groupStateData || {})) {
    if (!String(jid).includes('@g.us')) continue
    if (st?.authorized) {
      let name = groupMetaCache.get(jid)?.meta?.subject || st.authorizedName
      if (!name) {
        try { const fresh = await sock.groupMetadata(jid); name = fresh?.subject; if (fresh) cacheGroupMeta(fresh) } catch {}
      }
      dynamics.push({ jid, name: name || '(nombre no cacheado)', by: st.authorizedBy })
    }
  }
  let txt = `📋 *GRUPOS AUTORIZADOS*\n\nTotal: *${dynamics.length}*`
  if (dynamics.length) {
    txt += '\n\n' + dynamics.map((d, i) => `${i+1}. 📛 *${d.name}*\n   _autorizado por @${d.by || '?'}_`).join('\n\n')
  } else {
    txt += '\n\n_(No hay grupos autorizados todavía)_'
  }
  txt += '\n\n*Para autorizar:* entra al grupo y escribe /autorizargrupo\n*Para revertir:* /desautorizargrupo'
  await sendText(sock, from, txt, [], 'menu')
  return
}

// ── SISTEMA PREMIUM ───────────────────────────────────────
if (comando === 'autorizarpremium') {
  if (!isOwner && !isAcheJid(sender)) {
    await sendText(sock, from, '🚫 Solo el owner o Ache pueden autorizar premium.', [], 'permiso')
    return
  }
  if (!target) {
    await sendText(sock, from, 'Ejemplo: /autorizarpremium @usuario [30d]\n_(default: indefinido)_', [], 'autorizarpremium')
    return
  }
  const durArg = args.find(a => /^\d+\s*[dhm]?$/i.test(a))
  const durMs = durArg ? parseDurationMs(durArg, 30 * 24 * 60 * 60 * 1000) : null
  const tp = getUserProfile(target)
  tp.premium = true
  tp.premiumUntil = durMs ? Date.now() + durMs : null
  tp.premiumSince = Date.now()
  await saveUserMemory()
  const hasta = tp.premiumUntil ? new Date(tp.premiumUntil).toLocaleDateString() : 'indefinido'
  await sock.sendMessage(from, {
    text: `💎 *PREMIUM AUTORIZADO* — @${dn(target)}\nVálido hasta: ${hasta}\nBienvenido al club, hijo de puta privilegiado.`,
    mentions: [target]
  }, sendOptions())
  return
}

if (comando === 'quitarpremium') {
  if (!isOwner && !isAcheJid(sender)) {
    await sendText(sock, from, '🚫 Solo el owner o Ache.', [], 'permiso')
    return
  }
  if (!target) { await sendText(sock, from, 'Ejemplo: /quitarpremium @usuario', [], 'quitarpremium'); return }
  const tp = getUserProfile(target)
  tp.premium = false
  tp.premiumUntil = null
  await saveUserMemory()
  await sock.sendMessage(from, {
    text: `💔 *PREMIUM REVOCADO* — @${dn(target)}. Vuelve a la plebe.`,
    mentions: [target]
  }, sendOptions())
  return
}

if (comando === 'espremium' || comando === 'premium') {
  const tp = getUserProfile(target || sender)
  const activo = tp.premium && (!tp.premiumUntil || tp.premiumUntil > Date.now())
  if (activo) {
    const hasta = tp.premiumUntil ? new Date(tp.premiumUntil).toLocaleString() : 'indefinido'
    await sock.sendMessage(from, {
      text: `💎 @${dn(target || sender)} es *PREMIUM*\nVálido hasta: ${hasta}\n\n*Beneficios premium:*\n• /deeproast nuclear sin tarjeta\n• Cooldowns reducidos\n• Inmunidad a /simular\n• Acceso prioritario a features beta`,
      mentions: [target || sender]
    }, sendOptions())
  } else {
    await sock.sendMessage(from, {
      text: `🪦 @${dn(target || sender)} *NO es premium*.\n\nEl owner puede autorizarlo con /autorizarpremium @user.`,
      mentions: [target || sender]
    }, sendOptions())
  }
  return
}

// ── REPUTACIÓN + ALIANZAS ─────────────────────────────────
if (comando === 'reputacion') {
  const repTarget = target || sender
  const p = getUserProfile(repTarget)
  const karma = getKarma(from, repTarget)
  const interacciones = p.interactions || 0
  const badges = (p.badges || []).length
  const alianzas = (p.alliances || []).length
  const score = karma * 2 + Math.min(interacciones, 500) * 0.5 + badges * 20 + alianzas * 8
  let titulo
  if (score >= 600) titulo = '🌟 LEYENDA'
  else if (score >= 350) titulo = '🔥 INFLUENCIA FUERTE'
  else if (score >= 180) titulo = '💫 RESPETADO/A'
  else if (score >= 50) titulo = '👤 CONOCIDO/A'
  else if (score >= 0) titulo = '🤷 NEUTRAL'
  else titulo = '💀 RESACOSO/A'
  await sock.sendMessage(from, {
    text: `🪪 *REPUTACIÓN DE @${dn(repTarget)}*\n\nTítulo: *${titulo}*\nScore: *${Math.round(score)}*\n\n• Karma: ${karma}\n• Interacciones: ${interacciones}\n• Badges: ${badges}\n• Alianzas: ${alianzas}`,
    mentions: [repTarget]
  }, sendOptions())
  return
}

if (comando === 'aliarse') {
  if (!target) { await sendText(sock, from, 'Ejemplo: /aliarse @usuario', [], 'aliarse'); return }
  if (sameJid(target, sender)) { await sendText(sock, from, 'No te puedes aliar contigo mismo, narciso 😏', [], 'aliarse'); return }
  if (isAcheJid(target) && !isAcheJid(sender) && !isOwner) {
    await sendText(sock, from, 'Ache no se alía con cualquiera 😌', [], 'permiso')
    return
  }
  const senderP = getUserProfile(sender)
  if (!Array.isArray(senderP.alliances)) senderP.alliances = []
  const targetKey = numberFromJid(target)
  if (senderP.alliances.includes(targetKey)) {
    await sendText(sock, from, `🤝 Ya estás aliado con @${dn(target)}.`, [target], 'aliarse')
    return
  }
  const targetP = getUserProfile(target)
  if (!Array.isArray(targetP.alliances)) targetP.alliances = []
  if (!Array.isArray(targetP.pendingAlliances)) targetP.pendingAlliances = []
  if (!Array.isArray(senderP.pendingAlliances)) senderP.pendingAlliances = []
  const senderKey = numberFromJid(sender)

  if (targetP.pendingAlliances.includes(senderKey)) {
    senderP.alliances.push(targetKey)
    targetP.alliances.push(senderKey)
    targetP.pendingAlliances = targetP.pendingAlliances.filter(k => k !== senderKey)
    addKarma(from, sender, 5)
    addKarma(from, target, 5)
    await saveUserMemory()
    await sock.sendMessage(from, {
      text: `🤝 *ALIANZA SELLADA* 🤝\n@${dn(sender)} y @${dn(target)} ahora son aliados.\n+5 karma a cada uno.`,
      mentions: [sender, target]
    }, sendOptions())
  } else {
    senderP.pendingAlliances.push(targetKey)
    await saveUserMemory()
    await sock.sendMessage(from, {
      text: `🤝 @${dn(sender)} quiere aliarse con @${dn(target)}.\nPara aceptar: */aliarse @${dn(sender)}*`,
      mentions: [sender, target]
    }, sendOptions())
  }
  return
}

if (comando === 'romper') {
  if (!target) { await sendText(sock, from, 'Ejemplo: /romper @aliado', [], 'romper'); return }
  const senderP = getUserProfile(sender)
  const targetP = getUserProfile(target)
  if (!Array.isArray(senderP.alliances)) senderP.alliances = []
  if (!Array.isArray(targetP.alliances)) targetP.alliances = []
  const targetKey = numberFromJid(target)
  const senderKey = numberFromJid(sender)
  if (!senderP.alliances.includes(targetKey)) {
    await sendText(sock, from, `No tenías alianza con @${dn(target)}.`, [target], 'romper')
    return
  }
  senderP.alliances = senderP.alliances.filter(k => k !== targetKey)
  targetP.alliances = targetP.alliances.filter(k => k !== senderKey)
  addKarma(from, sender, -3)
  await saveUserMemory()
  await sock.sendMessage(from, {
    text: `💔 *ALIANZA ROTA*\n@${dn(sender)} traicionó a @${dn(target)}.\n-3 karma a quien rompió.`,
    mentions: [sender, target]
  }, sendOptions())
  return
}

if (comando === 'alianza' || comando === 'alianzas') {
  const aliTarget = target || sender
  const p = getUserProfile(aliTarget)
  const ali = p.alliances || []
  if (!ali.length) {
    await sendText(sock, from, `@${dn(aliTarget)} no tiene alianzas activas. Tristeza.`, [aliTarget], 'alianzas')
    return
  }
  const lista = ali.map(k => `• @${dn(`${k}@s.whatsapp.net`)}`).join('\n')
  await sock.sendMessage(from, {
    text: `🤝 *ALIANZAS DE @${dn(aliTarget)}*\n\n${lista}`,
    mentions: [aliTarget, ...ali.map(k => `${k}@s.whatsapp.net`)]
  }, sendOptions())
  return
}

// ── VIEW-ONCE UNLOCK (DESACTIVADO por seguridad) ─────────
if (comando === 'vo' || comando === 'viewonce' || comando === 'revelar') {
  await sendText(sock, from, '🚫 Este comando fue desactivado por seguridad.\nRevela tus viewOnce manualmente.', [], 'vo')
  return
}

// ── GIFS ON/OFF POR GRUPO (admin del grupo) ───────────────
if (comando === 'gifson' || comando === 'gifsoff') {
  if (!isGroup || !(await ensureGroupMeta())) return
  // Solo admins del grupo (también Ache y owner)
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  settings.gifsDisabled = (comando === 'gifsoff')
  await saveGroupState()
  if (settings.gifsDisabled) {
    await sock.sendMessage(from, {
      text: `🚫 *GIFs DESACTIVADOS en este grupo.*\n\nTodos los comandos van a responder solo con texto.\nReactívalos con */gifson*.`
    }, sendOptions())
  } else {
    // Este sí lo mandamos con GIF porque acabamos de prenderlos
    await sendGif(sock, from, 'happy', `✅ *GIFs ACTIVADOS en este grupo.*\n\nVuelven los GIFs en los comandos. Si quieres apagarlos: */gifsoff*.`, [])
  }
  return
}

// ── ANTI-DELETE: on/off + listado ────────────────────────
// /bienvenidas on/off — Ache o admins pueden desactivar bienvenidas en el grupo
if (comando === 'bienvenidas' || comando === 'bienvenida' || comando === 'welcome') {
  if (!isGroup || !(await ensureGroupMeta())) return
  // Permitir a Ache o admins
  if (!isAcheJid(sender) && !isOwner && !(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const val = (args[0] || '').toLowerCase()
  if (!['on','off'].includes(val)) {
    const estado = settings.welcomeDisabled === true ? 'OFF 🔴' : 'ON 🟢'
    await sock.sendMessage(from, { text: `👋 *BIENVENIDAS:* ${estado}\n\nCuando ON, anuncio cuando alguien nuevo entra.\nCuando OFF, no digo nada.\nUso: /bienvenidas on | off` }, sendOptions())
    return
  }
  settings.welcomeDisabled = val === 'off'
  saveGroupState()
  await sock.sendMessage(from, { text: val === 'on' ? '👋 Bienvenidas ACTIVADAS.' : '🔇 Bienvenidas DESACTIVADAS. Ya no diré nada cuando entre alguien nuevo.' }, sendOptions())
  return
}

// /despedidas on/off
if (comando === 'despedidas' || comando === 'despedida' || comando === 'farewell') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!isAcheJid(sender) && !isOwner && !(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const val = (args[0] || '').toLowerCase()
  if (!['on','off'].includes(val)) {
    const estado = settings.farewellDisabled === true ? 'OFF 🔴' : 'ON 🟢'
    await sock.sendMessage(from, { text: `👋 *DESPEDIDAS:* ${estado}\n\nUso: /despedidas on | off` }, sendOptions())
    return
  }
  settings.farewellDisabled = val === 'off'
  saveGroupState()
  await sock.sendMessage(from, { text: val === 'on' ? '👋 Despedidas ACTIVADAS.' : '🔇 Despedidas DESACTIVADAS. Ya no anunciaré cuando se vaya alguien.' }, sendOptions())
  return
}

// /codigo [pdf|word|txt] [explica <linea>] — Manda el código del bot o lo explica
if (comando === 'codigo' || comando === 'sourcecode' || comando === 'source' || comando === 'mycode') {
  const sub = (args[0] || '').toLowerCase()
  try {
    // Subcomando: explicar línea(s) o parte del código
    if (sub === 'explica' || sub === 'explain' || sub === 'explicar' || sub === 'linea' || sub === 'line') {
      const query = args.slice(1).join(' ').trim()
      if (!query) {
        await sock.sendMessage(from, { text: '🔍 *Uso:* /codigo explica [línea N | función X | qué hace Y]\n\nEjemplos:\n• /codigo explica línea 5000\n• /codigo explica función analyzeProfile\n• /codigo explica el detector de país' }, sendOptions())
        return
      }
      const code = await fs.readFile(__filename, 'utf-8')
      // Si pidió línea específica
      const lineMatch = query.match(/l[ií]nea?\s+(\d{1,5})/i)
      let snippet = ''
      let context = ''
      if (lineMatch) {
        const lineNum = parseInt(lineMatch[1], 10)
        const lines = code.split('\n')
        if (lineNum < 1 || lineNum > lines.length) {
          await sock.sendMessage(from, { text: `❌ El código solo tiene ${lines.length} líneas. Pediste la ${lineNum}.` }, sendOptions())
          return
        }
        const start = Math.max(0, lineNum - 10)
        const end = Math.min(lines.length, lineNum + 10)
        snippet = lines.slice(start, end).map((l, i) => `${start + i + 1}: ${l}`).join('\n')
        context = `Línea ${lineNum} con contexto (líneas ${start + 1} a ${end}):`
      } else {
        // Buscar nombre de función o palabra
        const idx = code.toLowerCase().indexOf(query.toLowerCase())
        if (idx === -1) {
          await sock.sendMessage(from, { text: `🔍 No encontré "${query}" en el código. Intenta con un nombre de función exacto o el número de línea.` }, sendOptions())
          return
        }
        const before = code.substring(Math.max(0, idx - 1000), idx)
        const after = code.substring(idx, Math.min(code.length, idx + 1500))
        snippet = before + after
        // Calcular número de línea aproximado
        const lineNum = code.substring(0, idx).split('\n').length
        context = `Encontrado "${query}" cerca de la línea ${lineNum}:`
      }

      await sock.sendMessage(from, { text: '🔍 *Analizando código con IA...*' }, sendOptions())
      const completion = await groqChatWithFallback({
        model: 'meta-llama/llama-4-scout-17b-16e-instruct',
        max_tokens: 800,
        temperature: 0.4,
        messages: [
          { role: 'system', content: 'Eres un experto desarrollador Node.js. Te dan un fragmento de código y explicas qué hace de manera clara, en español, con humor sutil. Estructura: 1) qué hace en general, 2) lógica clave línea por línea (las importantes), 3) por qué importa. Máximo 400 palabras. NO inventes funciones que no estén.' },
          { role: 'user', content: `${context}\n\n\`\`\`js\n${snippet.slice(0, 6000)}\n\`\`\`\n\nExplícame esto.` }
        ]
      })
      const reply = sanitizeForAI(completion.choices[0]?.message?.content || 'No supe explicarlo.')
      await sock.sendMessage(from, { text: `🧠 *EXPLICACIÓN:*\n\n${reply}` }, sendOptions())
      return
    }

    // Default: mandar el código en formato pedido
    const format = sub || 'txt'
    const code = await fs.readFile(__filename, 'utf-8')
    const codeKB = (code.length / 1024).toFixed(0)

    if (format === 'pdf') {
      await sock.sendMessage(from, { text: `📄 *Convirtiendo código a PDF...* (${codeKB} KB)` }, sendOptions())
      const PDFDocument = require('pdfkit')
      const chunks = []
      const doc = new PDFDocument({ size: 'A4', margin: 40 })
      doc.on('data', c => chunks.push(c))
      doc.font('Courier').fontSize(7)
      doc.fillColor('#222').text(code, { lineGap: 1 })
      doc.end()
      await new Promise(r => doc.on('end', r))
      const buf = Buffer.concat(chunks)
      await sock.sendMessage(from, {
        document: buf,
        mimetype: 'application/pdf',
        fileName: 'botsito-v4-source.pdf',
        caption: `📄 Código fuente de Botsito V4 (${codeKB} KB, ${code.split('\n').length} líneas)`,
      }, sendOptions())
      return
    }

    if (format === 'word' || format === 'docx') {
      await sock.sendMessage(from, { text: `📝 *Convirtiendo código a Word...* (${codeKB} KB)` }, sendOptions())
      const { Document, Packer, Paragraph, TextRun } = require('docx')
      const lines = code.split('\n')
      // Limitar líneas para evitar docs gigantescos (max 10k líneas)
      const safe = lines.slice(0, 10000)
      const paras = safe.map((l, i) =>
        new Paragraph({
          children: [
            new TextRun({ text: `${i + 1}: ${l}`, font: 'Courier New', size: 14 })
          ],
        })
      )
      const doc = new Document({ sections: [{ properties: {}, children: paras }] })
      const buf = await Packer.toBuffer(doc)
      await sock.sendMessage(from, {
        document: buf,
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        fileName: 'botsito-v4-source.docx',
        caption: `📝 Código fuente de Botsito V4 (${codeKB} KB, ${safe.length}/${lines.length} líneas)`,
      }, sendOptions())
      return
    }

    // Default: txt
    await sock.sendMessage(from, {
      document: Buffer.from(code, 'utf-8'),
      mimetype: 'text/plain',
      fileName: 'botsito-v4-source.txt',
      caption: `📄 Código fuente de Botsito V4 (${codeKB} KB, ${code.split('\n').length} líneas)\n\n_Usa /codigo pdf o /codigo word para otros formatos._\n_O /codigo explica [línea N] para que te explique partes._`,
    }, sendOptions())
  } catch (e) {
    console.log('Error /codigo:', e.message)
    await sock.sendMessage(from, { text: `❌ Error: ${e.message.slice(0, 120)}` }, sendOptions())
  }
  return
}

// /tarea / /resolver — Reply a PDF, foto o texto y el bot lo resuelve con IA
if (comando === 'tarea' || comando === 'tareas' || comando === 'resolver' || comando === 'resolve' || comando === 'examen' || comando === 'estudiar') {
  const quotedMsg = content.extendedTextMessage?.contextInfo?.quotedMessage || {}
  const quotedImg = quotedMsg.imageMessage || quotedMsg.viewOnceMessage?.message?.imageMessage || quotedMsg.viewOnceMessageV2?.message?.imageMessage
  const quotedDoc = quotedMsg.documentMessage || quotedMsg.documentWithCaptionMessage?.message?.documentMessage
  const quotedText = quotedMsg.conversation || quotedMsg.extendedTextMessage?.text

  const instrucciones = argText?.trim() || 'Resuélvelo de forma clara y completa, paso a paso. Explica el razonamiento.'

  if (!quotedImg && !quotedDoc && !quotedText) {
    await sock.sendMessage(from, {
      text: '📚 *Resolver tarea*\n\n*Uso:* responde a una foto, PDF o texto con /tarea + instrucciones (opcional).\n\n*Ejemplos:*\n• Reply a foto del enunciado: /tarea resuelve el problema 3\n• Reply a PDF de examen: /tarea responde todo paso a paso\n• Reply a texto con preguntas: /tarea explícame estas preguntas\n\n_También funciona con ! y audio: "! resuelve esto", "botsito resuélveme este examen"_'
    }, sendOptions())
    return
  }

  try {
    // PDF
    if (quotedDoc && /\.pdf$/i.test(quotedDoc.fileName || '')) {
      await sock.sendMessage(from, { text: '📚 *Descargando y resolviendo el PDF...*' }, sendOptions())
      const stream = await downloadContentFromMessage(quotedDoc, 'document')
      const chunks = []
      for await (const c of stream) chunks.push(c)
      const buf = Buffer.concat(chunks)
      const pdf = await extractPdfText(buf)
      if (!pdf?.text || pdf.text.length < 50) {
        await sock.sendMessage(from, { text: '😔 No pude extraer texto del PDF (¿escaneado?). Mandame una foto del enunciado.' }, sendOptions())
        return
      }
      const sysPrompt = `Eres un profesor universitario experto en TODAS las materias. Te dan el enunciado de una tarea/examen. Tu trabajo:

1. RESOLVERLO de manera completa y clara
2. Mostrar PROCEDIMIENTO paso a paso (no solo respuesta)
3. EXPLICAR el razonamiento para que el estudiante aprenda
4. Estructura clara: enunciado → planteamiento → procedimiento → respuesta
5. Si hay varias preguntas, responde a cada una numerada

Tono profesional pero amigable. Sin moralinas. En español. Si el contenido es matemática, química, física, usa notación correcta.`

      const completion = await groqChatWithFallback({
        max_tokens: 3000,
        temperature: 0.3,
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: `Instrucciones del estudiante: ${instrucciones}\n\nEnunciado:\n${pdf.text.slice(0, 15000)}\n\nResuelve.` }
        ]
      })
      const reply = sanitizeForAI(completion.choices[0]?.message?.content || 'No pude resolverlo 😭')
      // Si la respuesta es muy larga, partir
      const MAX = 3500
      if (reply.length <= MAX) {
        await sock.sendMessage(from, { text: `📚 *RESOLUCIÓN:*\n\n${reply}` }, sendOptions())
      } else {
        const parts = []
        let cur = ''
        for (const line of reply.split('\n')) {
          if ((cur + line).length > MAX) { parts.push(cur); cur = line + '\n' }
          else cur += line + '\n'
        }
        if (cur.trim()) parts.push(cur)
        for (let i = 0; i < parts.length; i++) {
          await sock.sendMessage(from, { text: i === 0 ? `📚 *RESOLUCIÓN* (parte ${i+1}/${parts.length}):\n\n${parts[i]}` : `_(parte ${i+1}/${parts.length})_\n\n${parts[i]}` }, sendOptions())
          if (i < parts.length - 1) await new Promise(r => setTimeout(r, 400))
        }
      }
      return
    }

    // Imagen (foto del enunciado)
    if (quotedImg) {
      await sock.sendMessage(from, { text: '📚 *Leyendo la imagen y resolviendo...*' }, sendOptions())
      const stream = await downloadContentFromMessage(quotedImg, 'image')
      const chunks = []
      for await (const c of stream) chunks.push(c)
      let buf = Buffer.concat(chunks)
      try { buf = await sharp(buf).resize(1000, 1000, { fit: 'inside' }).jpeg({ quality: 85 }).toBuffer() } catch {}
      const b64 = buf.toString('base64')

      const sysPrompt = `Eres un profesor universitario experto. Te muestran una FOTO del enunciado de una tarea o examen. Tu trabajo:

1. LEE cuidadosamente lo que está en la foto (puede ser manuscrito o impreso)
2. RESUELVE de forma completa con procedimiento
3. Si hay varias preguntas, responde cada una numerada
4. Muestra razonamiento paso a paso
5. Si la foto está borrosa o no se entiende algo, di EXACTAMENTE qué no se ve

Tono profesional y claro. Si es matemática, química, física, usa notación correcta.`

      const completion = await groqChatWithFallback({
        model: 'meta-llama/llama-4-scout-17b-16e-instruct',
        max_tokens: 2500,
        temperature: 0.3,
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: [
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } },
            { type: 'text', text: `Instrucciones: ${instrucciones}\n\nResuelve lo que ves en la foto.` }
          ]}
        ]
      })
      const reply = sanitizeForAI(completion.choices[0]?.message?.content || 'No pude resolverlo 😭')
      const MAX = 3500
      if (reply.length <= MAX) {
        await sock.sendMessage(from, { text: `📚 *RESOLUCIÓN:*\n\n${reply}` }, sendOptions())
      } else {
        const parts = []
        let cur = ''
        for (const line of reply.split('\n')) {
          if ((cur + line).length > MAX) { parts.push(cur); cur = line + '\n' }
          else cur += line + '\n'
        }
        if (cur.trim()) parts.push(cur)
        for (let i = 0; i < parts.length; i++) {
          await sock.sendMessage(from, { text: i === 0 ? `📚 *RESOLUCIÓN* (${i+1}/${parts.length}):\n\n${parts[i]}` : `_(${i+1}/${parts.length})_\n\n${parts[i]}` }, sendOptions())
          if (i < parts.length - 1) await new Promise(r => setTimeout(r, 400))
        }
      }
      return
    }

    // Texto
    if (quotedText) {
      await sock.sendMessage(from, { text: '📚 *Resolviendo el texto...*' }, sendOptions())
      const sysPrompt = `Eres un profesor universitario experto. Te dan un enunciado de tarea. RESUÉLVELO completo con procedimiento, paso a paso, explicando el razonamiento. Estructura clara. En español.`
      const completion = await groqChatWithFallback({
        max_tokens: 2500,
        temperature: 0.3,
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: `Instrucciones: ${instrucciones}\n\nEnunciado:\n${quotedText}` }
        ]
      })
      const reply = sanitizeForAI(completion.choices[0]?.message?.content || 'No pude 😭')
      await sock.sendMessage(from, { text: `📚 *RESOLUCIÓN:*\n\n${reply}` }, sendOptions())
      return
    }
  } catch (e) {
    console.log('Error /tarea:', e.message)
    await sock.sendMessage(from, { text: `❌ Error: ${e.message.slice(0,150)}` }, sendOptions())
  }
  return
}

// 🛡️ /panic [horas] — modo pánico: dropea 90% mensajes + sleep N horas (default 4h)
//   /panic 8 → activa por 8 horas
//   /panic off → desactiva inmediatamente
// 🛡️ /stealthstatus — estado actual del stealth
// 🛡️ /afk [min] — fuerza AFK por X minutos (default 60)
if (comando === 'panic' || comando === 'panico' || comando === 'panicmode') {
  if (!isAcheJid(sender) && !isOwner) {
    await sock.sendMessage(from, { text: '🔒 Solo Ache puede activar pánico.', __bypassStealth: true }, sendOptions())
    return
  }
  cancelAfk() // por si estaba AFK, cancela para poder responder
  // /panic off | /panic 0 | /panic desactivar → apagar pánico inmediatamente
  if (/^(off|0|no|desactivar|apagar|stop|cancel|cancelar)$/i.test(String(args[0] || ''))) {
    exitPanicMode()
    await sock.sendMessage(from, {
      text: '✅ *PANIC MODE DESACTIVADO.* El bot vuelve a responder normal.',
      __bypassStealth: true,
    }, sendOptions())
    return
  }
  const hours = Math.max(1, Math.min(24, Number(args[0]) || 4))
  enterPanicMode(hours * 60 * 60 * 1000)
  await sock.sendMessage(from, {
    text: `🚨 *PANIC MODE ACTIVADO* por ${hours} horas.\n\nEl bot va a:\n• Ignorar ~90% de los mensajes\n• Sleep extra largo entre respuestas\n• Read receipts apagados\n• Presence offline\n\nPara apagarlo antes: */panic off*`,
    __bypassStealth: true,
  }, sendOptions())
  return
}
if (comando === 'stealthstatus') {
  if (!isAcheJid(sender) && !isOwner) {
    await sock.sendMessage(from, { text: '🔒 Solo Ache.', __bypassStealth: true }, sendOptions())
    return
  }
  cancelAfk()
  const afk = isAfk()
  const sleeping = isSleepHour()
  const panic = isPanicMode()
  const txt = [
    `🛡️ *STEALTH STATUS*`,
    ``,
    `💤 AFK: ${afk ? '🔴 SÍ (silencioso)' : '🟢 NO'}`,
    `🌙 Sleep hour (${STEALTH.sleepStartHour}:${String(STEALTH.sleepStartMin).padStart(2,'0')}-${STEALTH.sleepEndHour}:${String(STEALTH.sleepEndMin).padStart(2,'0')}): ${sleeping ? '🔴 SÍ (drop 92%)' : '🟢 NO'}`,
    `🚨 Panic mode: ${panic ? `🔴 SÍ (hasta ${new Date(STEALTH.panicUntilTs).toLocaleString('es-CO')})` : '🟢 NO'}`,
    ``,
    `📊 *Rate limits actuales:*`,
    `• Per chat: ${STEALTH.rateLimitPerChat} msg/min`,
    `• Global: ${STEALTH.globalRateLimit} msg/min`,
    ``,
    `⏱️ *Delays:*`,
    `• Min: ${STEALTH.minDelayMs}ms / Max: ${STEALTH.maxDelayMs}ms`,
    `• Lectura previa: ${STEALTH.readingPauseMin}-${STEALTH.readingPauseMax}ms`,
    `• Read receipts: ${(STEALTH.readReceiptProbability*100).toFixed(0)}%`,
    ``,
    `_Usa /panic [horas] si recibiste warning de WhatsApp_\n_Usa /afk [min] para silencio forzado_\n_Usa /unafk para cancelar AFK actual_`,
  ].join('\n')
  await sock.sendMessage(from, { text: txt, __bypassStealth: true }, sendOptions())
  return
}
if (comando === 'afk') {
  if (!isAcheJid(sender) && !isOwner) {
    await sock.sendMessage(from, { text: '🔒 Solo Ache.', __bypassStealth: true }, sendOptions())
    return
  }
  const mins = Math.max(1, Math.min(360, Number(args[0]) || 60))
  // Mandar respuesta ANTES de entrar en AFK
  await sock.sendMessage(from, {
    text: `💤 AFK forzado por ${mins} minutos. El bot quedará silencioso.`,
    __bypassStealth: true,
  }, sendOptions())
  enterAfk(mins * 60 * 1000, 'manual /afk')
  return
}
if (comando === 'unafk' || comando === 'wakeup' || comando === 'despierta') {
  if (!isAcheJid(sender) && !isOwner) {
    await sock.sendMessage(from, { text: '🔒 Solo Ache.', __bypassStealth: true }, sendOptions())
    return
  }
  cancelAfk()
  await sock.sendMessage(from, { text: '👋 AFK cancelado. Bot activo.', __bypassStealth: true }, sendOptions())
  return
}

// /lastsends — Ver últimos N mensajes que el bot envió (debug, solo Ache)
if (comando === 'lastsends' || comando === 'lastsent' || comando === 'historial') {
  if (!isAcheJid(sender) && !isOwner) {
    await sock.sendMessage(from, { text: '🔒 Solo Ache puede ver este historial.' }, sendOptions())
    return
  }
  const limit = Math.min(50, Math.max(5, Number(args[0]) || 20))
  const onlyEmpty = /\bvacios?|empty\b/i.test(argText || '')
  let history = getOutgoingHistory(null, limit)
  if (onlyEmpty) {
    history = history.filter(e => e.textLen < 3 && e.captionLen < 3)
  }
  if (!history.length) {
    await sock.sendMessage(from, { text: '📭 No hay historial de envíos.' }, sendOptions())
    return
  }
  const lines = history.map(e => {
    const ts = new Date(e.ts).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota' })
    return `[${ts}] [${e.jid}] ${e.preview}`
  })
  let txt = `📜 *Últimos ${history.length} mensajes enviados${onlyEmpty ? ' (filtro vacíos)' : ''}:*\n\n` + lines.join('\n')
  if (txt.length > 4000) txt = txt.slice(0, 4000) + '\n...'
  await sock.sendMessage(from, { text: txt }, sendOptions())
  return
}

// /analizarcompartidos — Analiza varios links TikTok/IG que el user pega como compartidos
if (comando === 'analizarcompartidos' || comando === 'analizacompartidos' || comando === 'compartidos' || comando === 'misshared' || comando === 'sharedanalysis') {
  // Extraer TODAS las URLs sociales del argText + quoted text
  const fullText = (argText || '') + ' ' + (content.extendedTextMessage?.contextInfo?.quotedMessage?.conversation || '') + ' ' + (content.extendedTextMessage?.contextInfo?.quotedMessage?.extendedTextMessage?.text || '')
  const urlMatches = fullText.match(/https?:\/\/[^\s]+/g) || []
  const socialUrls = urlMatches.filter(u =>
    /tiktok\.com|instagram\.com|twitter\.com|x\.com|youtu\.be|youtube\.com|reddit\.com|fb\.watch|facebook\.com/i.test(u)
  )
  if (socialUrls.length === 0) {
    await sock.sendMessage(from, {
      text: '🔍 *Análisis de tus compartidos*\n\nUso: pegá varios links de TikTok/IG/etc. en un mensaje y usa /analizarcompartidos + modo opcional.\n\n*Modos:*\n• alfa (default) — qué tan cool/confiado se ve tu contenido\n• diversion · tristeza · profundo · filosofia\n\n*Ejemplos:*\n• /analizarcompartidos\n  https://tiktok.com/...\n  https://tiktok.com/...\n  https://instagram.com/p/...\n  https://tiktok.com/...\n\n• Reply a un mensaje con links + /analizarcompartidos alfa\n• /analizarcompartidos diversion (con links en mismo mensaje)'
    }, sendOptions())
    return
  }
  const mode = detectAnalysisMode(argText)
  const maxLinks = 50
  const maxProfilePosts = 50

  // ── EXPAND: si la única URL es de PERFIL, intentamos:
  //   1) `/repost` tab (reposts reales) — para TikTok
  //   2) Fallback: uploads del perfil
  // En ambos casos limita a maxProfilePosts.
  let toProcess = []
  let expandedThumbnails = []
  let expansionLabel = '' // 'reposts' | 'uploads' | ''
  let expandedProfileUsername = ''
  const onlyProfileUrl = socialUrls.length === 1 && detectProfileUrl(socialUrls[0])

  if (onlyProfileUrl) {
    expandedProfileUsername = onlyProfileUrl.username
    // Estrategia 1: /repost (solo TikTok)
    if (onlyProfileUrl.platform === 'TikTok') {
      const repostUrl = onlyProfileUrl.url.replace(/\/?$/, '') + '/repost'
      await sock.sendMessage(from, {
        text: `🔍 *Buscando los compartidos (reposts) de @${onlyProfileUrl.username}...*\n_Intentando ${maxProfilePosts} máx — tarda 1-3 min._`
      }, sendOptions())
      try {
        const r = await downloadProfileThumbnails(repostUrl, maxProfilePosts)
        if (r?.thumbnails?.length) {
          expandedThumbnails = r.thumbnails
          expansionLabel = 'reposts'
          console.log(`🔁 Reposts capturados: ${r.thumbnails.length} de @${onlyProfileUrl.username}`)
          if (r.dir) setTimeout(() => fs.rm(r.dir, { recursive: true, force: true }).catch(() => {}), 30_000)
        } else {
          console.log(`🔁 /repost de @${onlyProfileUrl.username} vacío o no accesible`)
        }
      } catch (e) {
        console.log(`🔁 /repost falló (probablemente no público):`, e.message?.slice(0, 80))
      }
    }
    // Fallback: uploads del perfil
    if (expandedThumbnails.length === 0) {
      await sock.sendMessage(from, {
        text: `⚠️ No pude acceder a la pestaña de *reposts* (TikTok no la expone públicamente sin login).\n\n🔄 Como fallback, analizo los últimos ${maxProfilePosts} *posts del perfil* en su lugar.`
      }, sendOptions())
      try {
        const r = await downloadProfileThumbnails(onlyProfileUrl.url, maxProfilePosts)
        if (r?.thumbnails?.length) {
          expandedThumbnails = r.thumbnails
          expansionLabel = 'uploads'
          console.log(`📤 Uploads fallback: ${r.thumbnails.length} de @${onlyProfileUrl.username}`)
          if (r.dir) setTimeout(() => fs.rm(r.dir, { recursive: true, force: true }).catch(() => {}), 30_000)
        }
      } catch (e) {
        console.log(`Uploads fallback falló:`, e.message?.slice(0, 80))
      }
    }
    if (expandedThumbnails.length === 0) {
      await sock.sendMessage(from, {
        text: `😔 No pude descargar contenido de @${onlyProfileUrl.username} (perfil privado, sin contenido, o restricción de la plataforma).`
      }, sendOptions())
      return
    }
  } else {
    toProcess = socialUrls.slice(0, maxLinks)
  }

  const usingExpansion = expandedThumbnails.length > 0
  const totalItems = usingExpansion ? expandedThumbnails.length : toProcess.length

  const _eta = usingExpansion ? '1-3 minutos' : (totalItems > 20 ? '2-4 minutos' : '1-2 minutos')
  await sock.sendMessage(from, {
    text: `🔍 *Analizando ${totalItems} ${usingExpansion ? (expansionLabel === 'reposts' ? `reposts de @${expandedProfileUsername}` : `uploads de @${expandedProfileUsername}`) : `compartido${totalItems > 1 ? 's' : ''}`}...*\nModo: ${mode}\n_Esto puede tomar ${_eta}._`
  }, sendOptions())

  try {
    // Descargar cada link, extraer 1 frame por video (o usar la imagen si es post)
    const tiles = []
    // Si tenemos thumbnails ya descargados del perfil, los usamos directo
    if (usingExpansion) {
      for (const buf of expandedThumbnails) {
        try {
          const tile = await sharp(buf).resize(300, 300, { fit: 'cover' }).jpeg().toBuffer()
          if (tile.length > 1000) tiles.push(tile)
        } catch {}
      }
    }
    for (const url of toProcess) {
      try {
        const dlResult = await downloadSocialMedia(url, 'Social').catch(() => null)
        if (!dlResult) continue
        // Si es video, extraer frame
        if (dlResult.isVideo && dlResult.buffer) {
          const tmpIn = path.join(os.tmpdir(), `compart_${Date.now()}_${Math.random().toString(36).slice(2,6)}.mp4`)
          const tmpOut = tmpIn.replace('.mp4', '.jpg')
          try {
            await fs.writeFile(tmpIn, dlResult.buffer)
            await new Promise((resolve, reject) => {
              const ff = spawn(ffmpegPath, [
                '-y', '-ss', '1', '-i', tmpIn, '-vframes', '1',
                '-vf', 'scale=300:300:force_original_aspect_ratio=increase,crop=300:300',
                '-q:v', '4', tmpOut
              ], { windowsHide: true })
              const t = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('frame timeout')) }, 10000)
              ff.on('close', code => { clearTimeout(t); code === 0 ? resolve() : reject(new Error('ff exit ' + code)) })
            })
            const buf = await fs.readFile(tmpOut)
            if (buf.length > 1000) tiles.push(buf)
            await fs.unlink(tmpIn).catch(() => {})
            await fs.unlink(tmpOut).catch(() => {})
          } catch {}
        } else if (dlResult.isImage && dlResult.buffer) {
          // Si es foto, redimensionar
          try {
            const buf = await sharp(dlResult.buffer).resize(300, 300, { fit: 'cover' }).jpeg().toBuffer()
            if (buf.length > 1000) tiles.push(buf)
          } catch {}
        } else if (dlResult.isCarousel && dlResult.media?.[0]?.buffer) {
          // Carrusel: tomar primera imagen
          try {
            const buf = await sharp(dlResult.media[0].buffer).resize(300, 300, { fit: 'cover' }).jpeg().toBuffer()
            if (buf.length > 1000) tiles.push(buf)
          } catch {}
        }
        if (dlResult.dir) await fs.rm(dlResult.dir, { recursive: true, force: true }).catch(() => {})
      } catch (e) {
        console.log(`Error procesando link ${url.slice(0,40)}:`, e.message?.slice(0,80))
      }
    }
    if (tiles.length === 0) {
      await sock.sendMessage(from, { text: '😔 No pude descargar ninguno de los links que mandaste.' }, sendOptions())
      return
    }
    // Componer grid — escala automática según cantidad
    // Para >16 tiles, usamos celdas más pequeñas (200px) para que el grid total no sea gigante
    const useSmall = tiles.length > 16
    const cellSize = useSmall ? 200 : 300
    const cols = tiles.length <= 4 ? 2
               : tiles.length <= 9 ? 3
               : tiles.length <= 16 ? 4
               : tiles.length <= 25 ? 5
               : tiles.length <= 36 ? 6
               : 7
    const rows = Math.ceil(tiles.length / cols)
    // Si los tiles vienen a 300 pero usamos cellSize=200, los re-escalamos
    const resizedTiles = useSmall
      ? await Promise.all(tiles.map(t => sharp(t).resize(cellSize, cellSize, { fit: 'cover' }).jpeg().toBuffer().catch(() => t)))
      : tiles
    const composite = []
    for (let i = 0; i < resizedTiles.length; i++) {
      composite.push({
        input: resizedTiles[i],
        top: Math.floor(i / cols) * cellSize,
        left: (i % cols) * cellSize,
      })
    }
    const gridBuf = await sharp({
      create: { width: cols * cellSize, height: rows * cellSize, channels: 3, background: { r: 0, g: 0, b: 0 } }
    }).composite(composite).jpeg({ quality: useSmall ? 75 : 80 }).toBuffer()

    const _contextoTipo = usingExpansion
      ? (expansionLabel === 'reposts'
          ? `EL USUARIO ME MANDÓ SUS REPOSTS/COMPARTIDOS (videos que él REPOSTEÓ de otros creadores). Analiza qué dice esto sobre su gusto: qué tipo de contenido le llama la atención, qué estética/valores le atraen.`
          : `EL USUARIO ME MANDÓ SUS UPLOADS (videos que él PUBLICÓ en su perfil — no son reposts, son su propio contenido). Analiza qué proyecta su feed: temas, estilo, vibe, estatus.`)
      : `EL USUARIO ME MANDÓ SUS COMPARTIDOS (lo que reposteó de otros). Analiza qué dice su gusto.`
    const sysPrompt = (ANALYSIS_MODE_PROMPTS[mode] || ANALYSIS_MODE_PROMPTS.alfa) + `

${_contextoTipo}

FORMATO DE RESPUESTA (estricto):
NOTA: X/10
PERFIL DEL QUE COMPARTE: [qué tipo de persona se infiere, max 2 oraciones]
PATRONES DETECTADOS: [3 bullets max — temas, estética, intereses]
QUÉ FUNCIONA: [2 bullets max]
QUÉ MEJORAR: [2 bullets max]
VEREDICTO: [1 oración cerrando]

Máximo 280 palabras.`

    const completion = await groqChatWithFallback({
      model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      max_tokens: 600,
      temperature: 0.75,
      messages: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: [
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${gridBuf.toString('base64')}` } },
          { type: 'text', text: `Acá tienes ${tiles.length} compartidos del usuario (frames de videos / fotos / posts). Analiza qué proyectan estos compartidos sobre quien los comparte.` }
        ]}
      ]
    })
    const reply = sanitizeForAI(completion.choices[0]?.message?.content || '') || 'No pude generar análisis 😭'
    const display = getBestDisplayName(sender, { meta })
    await sock.sendMessage(from, {
      image: gridBuf,
      caption: `🔍 *ANÁLISIS DE TUS COMPARTIDOS — ${display}* (modo: ${mode})\n_${tiles.length}/${toProcess.length} links procesados_\n\n${reply}`,
      mentions: [sender],
    }, sendOptions())
  } catch (e) {
    console.log('Error análisis compartidos:', e.message)
    await sock.sendMessage(from, { text: `❌ Error: ${e.message.slice(0, 120)}` }, sendOptions())
  }
  return
}

// /analizarperfil [url] [modo] — Analiza perfil TikTok/IG con vision AI
// ── ANÁLISIS COMPLETO (perfil pic + posts + compartidos) ─────
if (comando === 'analizarcompleto' || comando === 'analizacompleto' || comando === 'perfilcompleto' || comando === 'rateall' || comando === 'fullanalysis') {
  const quotedTextX = content.extendedTextMessage?.contextInfo?.quotedMessage?.conversation
                    || content.extendedTextMessage?.contextInfo?.quotedMessage?.extendedTextMessage?.text
                    || ''
  const fullText = (argText || '') + ' ' + quotedTextX
  const profileInfo = detectProfileUrl(fullText)
  const urlMatches = fullText.match(/https?:\/\/[^\s]+/g) || []
  const socialShared = urlMatches.filter(u =>
    /tiktok\.com|instagram\.com|twitter\.com|x\.com|youtu\.be|youtube\.com/i.test(u)
    && !(profileInfo && u === profileInfo.url)
  ).slice(0, 6)
  if (!profileInfo && socialShared.length === 0) {
    await sock.sendMessage(from, {
      text: '🔍 *Análisis COMPLETO*\n\nUso: /analizarcompleto [URL del perfil] [links de compartidos opcionales]\n\nAnaliza foto de perfil + posts recientes + compartidos (si pegás links extra).\n\n*Ejemplos:*\n• /analizarcompleto https://tiktok.com/@user\n• /analizarcompleto https://instagram.com/user + links compartidos\n• Reply a tus compartidos + /analizarcompleto https://tiktok.com/@user'
    }, sendOptions())
    return
  }
  const mode = detectAnalysisMode(argText)
  await sock.sendMessage(from, {
    text: `🔍 *ANÁLISIS COMPLETO en marcha...*\n${profileInfo ? `👤 Perfil: @${profileInfo.username} (${profileInfo.platform})` : '👤 Sin perfil'}\n📎 Compartidos: ${socialShared.length}\n🎭 Modo: ${mode}\n_1-3 minutos._`
  }, sendOptions())
  try {
    const display = getBestDisplayName(sender, { meta })
    let perfilReply = ''
    let perfilGrid = null
    if (profileInfo) {
      try {
        const r = await analyzeProfile(profileInfo, mode)
        perfilReply = `🔍 *PERFIL @${profileInfo.username}* (${profileInfo.platform})\n_${r.count} posts${r.hasPic ? ' + foto de perfil' : ''} analizados_\n\n${r.reply}`
        perfilGrid = r.gridBuf
      } catch (e) {
        perfilReply = `⚠️ Perfil no se pudo analizar: ${e.message.slice(0, 80)}`
      }
    }
    if (perfilGrid) {
      await sock.sendMessage(from, { image: perfilGrid, caption: perfilReply, mentions: [sender] }, sendOptions())
    } else if (perfilReply) {
      await sock.sendMessage(from, { text: perfilReply, mentions: [sender] }, sendOptions())
    }
    if (socialShared.length > 0) {
      // Reutilizar lógica de compartidos en línea
      const tiles = []
      for (const url of socialShared) {
        try {
          const dlResult = await downloadSocialMedia(url, 'Social').catch(() => null)
          if (!dlResult) continue
          if (dlResult.isVideo && dlResult.buffer) {
            const tmpIn = path.join(os.tmpdir(), `cmpl_${Date.now()}_${Math.random().toString(36).slice(2,6)}.mp4`)
            const tmpOut = tmpIn.replace('.mp4', '.jpg')
            try {
              await fs.writeFile(tmpIn, dlResult.buffer)
              await new Promise((resolve, reject) => {
                const ff = spawn(ffmpegPath, ['-y','-ss','1','-i',tmpIn,'-vframes','1','-vf','scale=300:300:force_original_aspect_ratio=increase,crop=300:300','-q:v','4',tmpOut], { windowsHide: true })
                const t = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('to')) }, 10000)
                ff.on('close', code => { clearTimeout(t); code === 0 ? resolve() : reject(new Error('ff '+code)) })
              })
              const buf = await fs.readFile(tmpOut)
              if (buf.length > 1000) tiles.push(buf)
              await fs.unlink(tmpIn).catch(()=>{}); await fs.unlink(tmpOut).catch(()=>{})
            } catch {}
          } else if (dlResult.isImage && dlResult.buffer) {
            try { const buf = await sharp(dlResult.buffer).resize(300,300,{fit:'cover'}).jpeg().toBuffer(); if (buf.length > 1000) tiles.push(buf) } catch {}
          }
          if (dlResult.dir) await fs.rm(dlResult.dir, { recursive: true, force: true }).catch(()=>{})
        } catch {}
      }
      if (tiles.length > 0) {
        const cols = tiles.length <= 4 ? 2 : 3
        const rows = Math.ceil(tiles.length / cols)
        const composite = tiles.map((tile,i) => ({ input: tile, top: Math.floor(i/cols)*300, left: (i%cols)*300 }))
        const gridBuf = await sharp({ create: { width: cols*300, height: rows*300, channels: 3, background: { r:0,g:0,b:0 } } }).composite(composite).jpeg({quality:80}).toBuffer()
        const sysP = (ANALYSIS_MODE_PROMPTS[mode] || ANALYSIS_MODE_PROMPTS.alfa) + `\n\nEstos son los COMPARTIDOS del usuario. Analiza qué dicen de quien los comparte.\nFORMATO:\nNOTA: X/10\nPATRONES: 3 bullets\nVEREDICTO: 1 oración\nMáximo 200 palabras.`
        const completion = await groqChatWithFallback({
          model: 'meta-llama/llama-4-scout-17b-16e-instruct',
          max_tokens: 500, temperature: 0.75,
          messages: [
            { role: 'system', content: sysP },
            { role: 'user', content: [
              { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${gridBuf.toString('base64')}` } },
              { type: 'text', text: `Estos son ${tiles.length} compartidos del usuario @${display}.` }
            ]}
          ]
        })
        const sharedReply = sanitizeForAI(completion.choices[0]?.message?.content || '') || 'Sin análisis.'
        await sock.sendMessage(from, {
          image: gridBuf,
          caption: `📎 *COMPARTIDOS de ${display}* (${tiles.length} links, modo ${mode})\n\n${sharedReply}`,
          mentions: [sender],
        }, sendOptions())
      }
    }
  } catch (e) {
    console.log('Error análisis completo:', e.message)
    await sock.sendMessage(from, { text: `❌ Error: ${e.message.slice(0, 120)}` }, sendOptions())
  }
  return
}

if (comando === 'analizarperfil' || comando === 'analizaperfil' || comando === 'profileanalysis' || comando === 'rateperfil' || comando === 'rateprofile') {
  // Buscar URL en args, mensaje citado, o mensajes recientes del MISMO usuario
  const quotedTextProfile = content.extendedTextMessage?.contextInfo?.quotedMessage?.conversation
                           || content.extendedTextMessage?.contextInfo?.quotedMessage?.extendedTextMessage?.text
                           || ''
  let profileInfo = detectProfileUrl(argText || '') || detectProfileUrl(quotedTextProfile)
  // Fallback: buscar en los últimos 10 mensajes del sender (link mandado antes)
  if (!profileInfo) {
    try {
      const recentMsgs = (chatMemory[from]?.messages || []).slice(-15).reverse()
      for (const m of recentMsgs) {
        if (!m?.text) continue
        const sameUser = m.sender && (m.sender === sender || displayNumber(m.sender) === senderRawNumber || m.sender === senderRawNumber)
        if (!sameUser) continue
        const found = detectProfileUrl(m.text)
        if (found) { profileInfo = found; console.log(`🔗 URL de perfil recuperada del historial: ${found.url}`); break }
      }
    } catch {}
  }
  if (!profileInfo) {
    await sock.sendMessage(from, {
      text: '🔍 *Análisis de perfil*\n\nUso: /analizarperfil [URL del perfil] [modo opcional]\n\n*URLs aceptadas:*\n• TikTok: https://tiktok.com/@username\n• Instagram: https://instagram.com/username\n\n*Modos:*\n• alfa (default) — qué tan cool/confiado se ve\n• diversion — qué tan FUN se ve\n• tristeza — nivel emocional / oscuridad\n• profundo — profundidad reflexiva\n• filosofia — análisis filosófico\n\n_Ejemplo: /analizarperfil https://tiktok.com/@user alfa_'
    }, sendOptions())
    return
  }
  const mode = detectAnalysisMode(argText)
  await sock.sendMessage(from, { text: `🔍 *Analizando perfil de @${profileInfo.username} en ${profileInfo.platform}...*\nModo: ${mode}\n_Esto toma 20-40 segundos._` }, sendOptions())
  try {
    const result = await analyzeProfile(profileInfo, mode)
    const header = `🔍 *ANÁLISIS DE @${profileInfo.username}* — ${profileInfo.platform} (modo: ${mode})\n_${result.count} posts${result.hasPic ? ' + foto de perfil' : ''} analizados_\n\n`
    await sock.sendMessage(from, {
      image: result.gridBuf,
      caption: header + result.reply,
      mentions: [sender],
    }, sendOptions())
  } catch (e) {
    console.log('Error análisis perfil:', e.message)
    await sock.sendMessage(from, { text: `❌ No pude analizar el perfil: ${e.message.slice(0, 120)}\n\n_Posibles causas: perfil privado, sin posts públicos, o restricciones de la plataforma._` }, sendOptions())
  }
  return
}

// /motivacion — frase motivacional. Si argText, IA personalizada. Sin args, random.
if (comando === 'motivacion' || comando === 'motivación' || comando === 'motiva') {
  const tema = argText?.trim()
  if (!tema || tema.length < 4) {
    // Sin tema → frase de la lista
    const frases = [
      '🔥 No hay límites más que los que tú te pones. Sigue.',
      '💪 El primer paso siempre asusta. El segundo se siente bien.',
      '⚡ La disciplina aparece cuando la motivación se va.',
      '🚀 Lo difícil ahora es lo que te hace fuerte mañana.',
      '👑 No naciste para encajar. Naciste para destacar.',
      '🎯 No es cuántas veces caes. Es cómo te paras después.',
      '🌟 Si fuera fácil, todos lo harían. Por eso vas a ganar.',
      '💎 Las presiones del carbón crean diamantes. Tú estás en proceso.',
      '🔥 No esperes el momento perfecto. Toma el momento y hazlo perfecto.',
      '⚡ El mundo no te debe nada. Tú te debes todo a ti mismo.',
      '🏆 Compite contigo mismo de ayer. Ese es el único rival.',
      '💪 No estás cansado. Estás en el punto donde nace la fortaleza.',
      '🌅 Cada día es una nueva oportunidad para empezar mejor.',
      '🎯 Concéntrate en el progreso, no en la perfección.',
      '🔥 El silencio del trabajo es más fuerte que el ruido de las palabras.',
      '👊 No te rindas. El comienzo siempre es lo más difícil.',
      '🏔️ Cada montaña que escalas te prepara para la siguiente.',
      '💼 El éxito no es accidental. Es trabajo duro disfrazado de suerte.',
      '🌱 Tus pensamientos crean tu realidad. Cuídalos.',
      '🎤 La gente cool no se anuncia. Se siente.',
      '⚔️ Las batallas más importantes se ganan en silencio.',
      '🌊 Adáptate o quédate atrás. La vida no espera.',
      '💎 No bajes tu valor por nadie. Quien te quiere te merece como eres.',
      '🔥 Lo que no te tumba, te hace impredecible. Y eso intimida.',
      '🚀 Hoy es el "más tarde" del que hablaste ayer. Es hora.',
    ]
    await sock.sendMessage(from, { text: pick(frases), mentions: [sender] }, sendOptions())
    return
  }
  // Con tema → IA genera personalizada
  try {
    const country = detectCountry(sender)
    const gender = detectGender(userNickname(sender, senderName) || senderName || '')
    const display = getBestDisplayName(sender, { meta })
    await sock.sendMessage(from, { text: `💭 *Preparando motivación sobre ${tema.slice(0, 60)}...*` }, sendOptions())
    const sys = `Eres Botsito, motivador colombiano con personalidad. Genera una frase/párrafo motivacional CORTO (2-4 oraciones máximo) sobre el tema que te pidieron. ${country ? `El usuario es de ${country.name}, usa su vibe: ${country.vibe.slice(0,100)}` : ''}. El usuario es ${gender === 'F' ? 'mujer' : 'hombre'}, concuerda género. Tono inspirador pero directo, NO cursi. Termina con un emoji potente.`
    const completion = await groqChatWithFallback({
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: `Dame una motivación sobre: ${tema}` }
      ],
      max_tokens: 250,
      temperature: 0.85,
    })
    let reply = sanitizeForAI(completion.choices[0]?.message?.content) || 'Sigue. No hay otra opción 🔥'
    reply = reply.trim()
    if (await maybeSendAsAudio(sock, from, sender, reply)) return
    await sock.sendMessage(from, { text: `💭 *MOTIVACIÓN PARA ${display.toUpperCase()}*\n\n${reply}`, mentions: [sender] }, sendOptions())
  } catch (e) {
    console.log('Error motivacion:', e.message)
    await sock.sendMessage(from, { text: '🔥 Sigue, no hay vuelta atrás. Eso siempre vale.' }, sendOptions())
  }
  return
}

if (comando === 'antidelete') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const val = (args[0] || '').toLowerCase()
  if (!['on','off'].includes(val)) {
    await sendText(sock, from, `🚨 *ANTI-DELETE (self-delete):* ${settings.antiDelete ? 'ON 🟢' : 'OFF 🔴'}\n\nCuando ON, anuncio cuando alguien borra SU PROPIO mensaje.\nCuando OFF, los guardo silenciosamente y los puedes ver con /borrados.\nUso: /antidelete on | off\n\n_Para el caso de admin borrando mensajes de otros, usa /admindelete._`, [], 'menu')
    return
  }
  settings.antiDelete = val === 'on'
  saveGroupState()
  await sendText(sock, from, val === 'on' ? '🚨 Anti-delete ACTIVADO. Voy a chivatear cuando alguien borre su propio mensaje.' : '🚨 Anti-delete DESACTIVADO.', [], 'menu')
  return
}

// ════════════════════════════════════════════════════════════
// SHIT TESTS — juego de pruebas sociales
// El bot lanza una situación, el usuario responde, la IA califica 1-10
// ════════════════════════════════════════════════════════════
if (comando === 'shitest' || comando === 'shittest' || comando === 'sht' || comando === 'test' || comando === 'prueba') {
  if (!storage.usingPg()) {
    await sock.sendMessage(from, { text: '⚠️ /shitest requiere Postgres activado.' }, sendOptions())
    return
  }
  const sub = (args[0] || '').toLowerCase()

  // Subcomando: stats
  if (sub === 'stats' || sub === 'puntaje' || sub === 'score') {
    const userKey = safeNormalizeJid(sender)
    const stats = await storage.getShitTestStats(userKey)
    const display = getBestDisplayName(sender, { meta })
    if (!stats || !stats.total) {
      await sock.sendMessage(from, { text: `📊 *${display}*, aún no has hecho ningún shit test.\n\nUsa */shitest* para empezar.` }, sendOptions())
      return
    }
    const emoji = stats.avg_score >= 8 ? '👑' : stats.avg_score >= 6 ? '🔥' : stats.avg_score >= 4 ? '😐' : '💀'
    const profile = getUserProfile(sender)
    const level = typeof profile.shitTestLevel === 'number' ? profile.shitTestLevel : 1
    const levelEmoji = level >= 5 ? '💀' : level >= 4 ? '🔴' : level >= 3 ? '🟠' : level >= 2 ? '🟡' : '🟢'
    await sock.sendMessage(from, {
      text: `📊 *Stats de ${display}*\n\n${emoji} *Promedio:* ${stats.avg_score}/10\n🏆 *Mejor:* ${stats.best_score}/10\n💀 *Peor:* ${stats.worst_score}/10\n📋 *Total respondidos:* ${stats.total}\n\n${levelEmoji} *Nivel actual:* ${level}/5`,
      mentions: [sender]
    }, sendOptions())
    return
  }

  // Subcomando: skip (saltar el actual)
  if (sub === 'skip' || sub === 'salto' || sub === 'pasar') {
    const userKey = safeNormalizeJid(sender)
    // Limpiar timer si había
    if (shitTestTimers.has(userKey)) {
      clearTimeout(shitTestTimers.get(userKey))
      shitTestTimers.delete(userKey)
    }
    await storage.endShitTestSession(userKey)
    await sock.sendMessage(from, { text: '⏭️ Test saltado. Usa */shitest* para uno nuevo.' }, sendOptions())
    return
  }

  // Default: empezar un test nuevo
  try {
    const userKey = safeNormalizeJid(sender)
    // Dificultad adaptativa: empieza en 1, sube cuando respondes bien
    const profile = getUserProfile(sender)
    if (typeof profile.shitTestLevel !== 'number') profile.shitTestLevel = 1
    const currentLevel = Math.max(1, Math.min(5, profile.shitTestLevel))

    // Excluir los últimos 20 que ya respondió (para no repetir)
    const pastIds = await storage.getUserPastTestIds(userKey, 20)
    // Si tiene una categoría pendiente (falló <8), forzarla
    const requiredCategory = profile.shitTestLastFailedCategory || null
    const test = await storage.getRandomShitTest(pastIds, currentLevel, requiredCategory)
    if (!test) {
      await sock.sendMessage(from, { text: '😔 No hay tests disponibles. ¿Postgres no tiene la tabla seedeada?' }, sendOptions())
      return
    }
    await storage.startShitTestSession({ userJid: userKey, testId: test.id, groupJid: from })

    // Cancelar timer anterior si existía
    if (shitTestTimers.has(userKey)) {
      clearTimeout(shitTestTimers.get(userKey))
      shitTestTimers.delete(userKey)
      console.log(`⏰ Timer shit test anterior cancelado para ${userKey}`)
    }
    // Setear timer de 2 min — si no responde, mensaje + cerrar sesión
    // Lógica: si el timer dispara, por definición el usuario NO respondió,
    // porque cuando responde o hace /skip, cancelamos el timer.
    const timerSender = sender
    const timerDisplay = getBestDisplayName(sender, { meta })
    const timerGroup = from
    const startedAt = Date.now()
    console.log(`⏰ Shit test timer creado para ${userKey} en grupo ${timerGroup?.slice(-15)} — disparará en ${SHIT_TEST_TIMEOUT_MS/1000}s`)
    const timer = setTimeout(async () => {
      const elapsed = Math.round((Date.now() - startedAt) / 1000)
      console.log(`⏰ Timer shit test DISPARÓ para ${userKey} (transcurridos ${elapsed}s)`)
      try {
        await storage.endShitTestSession(userKey).catch(e => console.log('Error endSession:', e.message))
        const sent = await sock.sendMessage(timerGroup, {
          text: `⏰ *${timerDisplay} no respondió.*`,
          mentions: [timerSender],
        }, sendOptions()).catch(e => console.log('Error timer sendMessage:', e.message))
        console.log(`⏰ Mensaje 'no respondió' enviado para ${timerDisplay}: ${sent ? 'OK' : 'FALLO'}`)
      } catch (e) { console.log('Error timer shit test:', e.message) }
      shitTestTimers.delete(userKey)
    }, SHIT_TEST_TIMEOUT_MS)
    shitTestTimers.set(userKey, timer)

    const display = getBestDisplayName(sender, { meta })
    const diffEmoji = test.difficulty >= 5 ? '💀' : test.difficulty >= 4 ? '🔴' : test.difficulty >= 3 ? '🟠' : test.difficulty >= 2 ? '🟡' : '🟢'
    const levelInfo = currentLevel < 5 ? `\n_📈 Tu nivel actual: ${currentLevel}/5 — responde bien y sube_` : `\n_👑 Estás en el nivel MÁXIMO (5/5). Ya eres maestro._`
    const testText = `🎯 *SHIT TEST PARA ${display.toUpperCase()}*\n\n${diffEmoji} *Categoría:* ${test.category} · *Dificultad:* ${test.difficulty}/5${levelInfo}\n\n💬 *Situación:*\n_"${test.scenario}"_\n\n👉 *Responde con lo que dirías o harías en esa situación.*\n⏱️ *Tienes 2 minutos.*\n_Tip: si alguien más escribe, haz reply a este mensaje para responder._\n\n_(usa /shitest skip para saltarlo)_`
    const sentMsg = await sock.sendMessage(from, {
      text: testText,
      mentions: [sender]
    }, sendOptions())
    // Guardar metadata para attribution
    const testMsgId = sentMsg?.key?.id || sentMsg?.message?.key?.id
    shitTestMeta.set(userKey, {
      testMsgId,
      groupJid: from,
      interrupted: false,
      category: test.category,
    })
    console.log(`🎯 Shit test enviado a ${display} (testMsgId=${testMsgId?.slice(-8)}, cat=${test.category})`)
  } catch (e) {
    console.log('Error /shitest:', e.message)
    await sock.sendMessage(from, { text: '❌ Error iniciando el test.' }, sendOptions())
  }
  return
}

// Detector de respuestas a sesiones activas. Se ejecuta ANTES del chat con !
// porque la sesión puede captar respuestas en mensaje normal (sin !).
// Marca como interrupted cualquier sesión activa en el grupo que NO sea de este sender.
// Llamar cuando otro user habla o ejecuta comando en el mismo grupo.
function markShitTestInterrupted(groupJid, senderKey) {
  for (const [otherKey, meta] of shitTestMeta.entries()) {
    if (otherKey === senderKey) continue
    if (meta.groupJid === groupJid) {
      meta.interrupted = true
    }
  }
}

/**
 * Procesa la opinión del bot sobre el usuario, en modo 'mensajes' o 'foto'.
 */
async function processSelfOpinion(sock, from, sender, meta, mode, senderName) {
  const display = getBestDisplayName(sender, { meta })
  const country = detectCountry(sender)
  const gender = detectGender(display || senderName || '')

  try {
    if (mode === 'foto') {
      // Modo foto: descargar perfil pic + vision AI
      await sock.sendMessage(from, { text: `📸 *Analizando tu foto de perfil...*`, mentions: [sender] }, sendOptions())
      const url = await sock.profilePictureUrl(sender, 'image').catch(() => null)
      if (!url) {
        await sock.sendMessage(from, { text: `😔 *${display}*, no tienes foto de perfil pública.`, mentions: [sender] }, sendOptions())
        return
      }
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      const resized = await sharp(buf).resize(600, 600, { fit: 'inside' }).jpeg({ quality: 85 }).toBuffer()
      const b64 = resized.toString('base64')

      const sysPrompt = `Eres Botsito, bot colombiano sarcástico con humor negro. Te dan la foto de perfil de un usuario y opinas con tu personalidad.

REGLAS:
- Sé directo, con humor pero útil
- Comenta: vibra que proyecta, estilo, expresión, calidad
- ${gender === 'F' ? 'La persona es MUJER, trátala así' : 'La persona es HOMBRE, trátalo así'}
- ${country ? `Es de ${country.name}, usa su vibe: ${country.vibe.slice(0,80)}` : ''}
- Sé conciso: 3-5 oraciones máximo
- NO inventes detalles que no estén en la foto
- NO uses "@" ni números

Termina con una nota motivacional o sarcástica breve.`

      const completion = await groqChatWithFallback({
        model: 'meta-llama/llama-4-scout-17b-16e-instruct',
        max_tokens: 400,
        temperature: 0.85,
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: [
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } },
            { type: 'text', text: `Opina sobre la foto de perfil de ${display}.` }
          ]}
        ]
      })
      const reply = sanitizeForAI(completion.choices[0]?.message?.content) || 'No supe qué decir 😏'
      await sock.sendMessage(from, {
        text: `📸 *Mi opinión sobre la foto de ${display}:*\n\n${reply}`,
        mentions: [sender],
      }, sendOptions())
      return
    }

    // Modo mensajes: analizar sus últimos mensajes
    await sock.sendMessage(from, { text: `📝 *Analizando lo que has escrito...*`, mentions: [sender] }, sendOptions())
    const userKey = (resolvePhoneJid(sender) || sender).split('@')[0].split(':')[0]
    const recentMsgs = await storage.loadUserMessages(userKey, 80).catch(() => [])
    const profile = getUserProfile(sender)
    const profileMsgs = (profile.recentMessages || []).slice(-30).map(m => m.text)
    const allMsgs = [...new Set([...recentMsgs.map(m => m.text), ...profileMsgs])].filter(Boolean).slice(0, 80)

    if (allMsgs.length < 3) {
      await sock.sendMessage(from, {
        text: `😔 *${display}*, no tengo suficientes mensajes tuyos para opinar.\n\n_Necesito al menos 3 mensajes registrados. Habla más en los grupos donde estoy._`,
        mentions: [sender],
      }, sendOptions())
      return
    }

    // Custom facts del user (inyectados por Ache si los hay)
    const facts = await storage.getCustomFacts({ scope: 'user', targetKey: userKey, limit: 30 }).catch(() => [])
    const factsBlock = facts.length ? '\nInfo extra:\n' + facts.map(f => '• ' + f.content).join('\n') : ''

    const contexto = sanitizeForAI(allMsgs.map(t => `- ${t}`).join('\n').slice(0, 6000))

    const sysPrompt = `Eres Botsito, bot colombiano sarcástico con humor negro. Te dan los mensajes recientes de un usuario y opinas con tu personalidad sobre cómo es como persona.

REGLAS:
- Análisis honesto pero con humor
- Comenta: personalidad, intereses, vibra, patrones
- ${gender === 'F' ? 'La persona es MUJER, trátala así, concuerda en femenino' : 'La persona es HOMBRE, trátalo así'}
- ${country ? `Es de ${country.name}, usa su vibe: ${country.vibe.slice(0,80)}` : ''}
- Sé conciso: 4-6 oraciones máximo
- NO uses "@" ni números
- Si tienes "Info extra" inyectada, úsala como si fuera conocimiento tuyo

Termina con una nota tipo veredicto o reflexión corta.`

    const completion = await groqChatWithFallback({
      max_tokens: 500,
      temperature: 0.85,
      messages: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: `Opina sobre ${display} basándote en sus mensajes:\n${contexto}${factsBlock}` }
      ]
    })
    let reply = sanitizeForAI(completion.choices[0]?.message?.content) || 'No supe qué decir 😏'
    reply = reply.replace(/\b\d{7,}\b/g, display)

    await sock.sendMessage(from, {
      text: `📝 *Mi opinión sobre ${display}* _(basado en ${allMsgs.length} mensajes)_:\n\n${reply}`,
      mentions: [sender],
    }, sendOptions())
  } catch (e) {
    console.log('Error processSelfOpinion:', e.message)
    await sock.sendMessage(from, { text: `❌ Hubo un problema generando la opinión: ${e.message.slice(0,100)}` }, sendOptions())
  }
}

async function handleShitTestResponse(sock, from, sender, replyText, meta, contextInfo) {
  if (!storage.usingPg() || !replyText || replyText.length < 3) return false
  const userKey = safeNormalizeJid(sender)
  const session = await storage.getActiveShitTestSession(userKey).catch(() => null)
  if (!session) return false
  if (session.group_jid !== from) return false
  // Ignorar si parece un comando
  if (/^[/.!]/.test(replyText.trim())) return false

  // ── ATTRIBUTION: verificar que sea realmente la respuesta al test ──
  const sessionMeta = shitTestMeta.get(userKey)
  if (sessionMeta?.interrupted) {
    // Hubo actividad de otro user entre el test y esta respuesta.
    // Solo aceptar si hace reply explícito al mensaje del test.
    const replyToId = contextInfo?.stanzaId
    if (!replyToId || replyToId !== sessionMeta.testMsgId) {
      console.log(`🎯 Shit test: respuesta de ${dn(sender)} ignorada (hubo interrupción y no es reply al test)`)
      return false
    }
    console.log(`🎯 Shit test: respuesta aceptada por reply al testMsgId`)
  }

  try {
    const display = getBestDisplayName(sender, { meta })
    // Parsear ideal_examples (puede ser string JSON o array)
    let idealExamples = []
    try {
      idealExamples = typeof session.ideal_examples === 'string'
        ? JSON.parse(session.ideal_examples)
        : (session.ideal_examples || [])
    } catch { idealExamples = [] }

    await sock.sendMessage(from, { text: `🎲 *Evaluando respuesta de ${display}...*`, mentions: [sender] }, sendOptions())

    const sysPrompt = `Coach de social skills. Te dan situación + respuesta del usuario.

1. EXTRAE intención REAL (si dice "yo le diría X", la respuesta es X).
2. CALIFICA 1-10: frame, humor, confianza, naturalidad.
3. Si <8, sugiere UNA alternativa.

FORMATO (estricto):
INTENCIÓN: [pocas palabras]
NOTA: X/10
TIPO: 🔥 frame fuerte | 😏 jugado | 🤝 valida demasiado | 💀 te caíste | 👑 maestro | 😐 neutro
ANÁLISIS: 1-2 oraciones máx
MEJOR RESPUESTA: alternativa breve si <8, sino "Va bien."

Directo, sin moralizar, sin párrafos largos.`

    const userPrompt = `SITUACIÓN: "${session.scenario}"

RESPUESTA DEL USUARIO: "${replyText.trim()}"

EJEMPLOS DE RESPUESTAS BUENAS (referencia):
${idealExamples.map((e, i) => `${i+1}. ${e}`).join('\n') || '(sin ejemplos)'}

Califica.`

    const completion = await groqChatWithFallback({
      model: 'llama-3.1-8b-instant',
      messages: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: userPrompt },
      ],
      max_tokens: 250,
      temperature: 0.6,
    })
    const raw = (completion.choices?.[0]?.message?.content || '').trim()
    // Extraer la nota
    const scoreMatch = raw.match(/NOTA:\s*(\d+)\s*\/\s*10/i)
    const score = scoreMatch ? Math.min(10, Math.max(0, parseInt(scoreMatch[1], 10))) : 5
    const scoreEmoji = score >= 9 ? '👑' : score >= 7 ? '🔥' : score >= 5 ? '😐' : score >= 3 ? '😬' : '💀'

    // Limpiar el timer (respondió a tiempo)
    if (shitTestTimers.has(userKey)) {
      clearTimeout(shitTestTimers.get(userKey))
      shitTestTimers.delete(userKey)
    }
    // Limpiar la metadata de attribution
    shitTestMeta.delete(userKey)
    // Guardar histórico y cerrar sesión
    await storage.saveShitTestResponse({
      userJid: userKey, testId: session.test_id, response: replyText, score, feedback: raw,
    })
    await storage.endShitTestSession(userKey)

    // ── Ajustar dificultad adaptativa ──
    // nota >= 8 → sube 1 nivel (max 5)
    // nota <= 4 → baja 1 nivel (min 1)
    // 5-7 → se mantiene, y si <8 sugiere reintentar misma categoría
    const profile = getUserProfile(sender)
    const oldLevel = typeof profile.shitTestLevel === 'number' ? profile.shitTestLevel : 1
    let newLevel = oldLevel
    let levelChange = ''
    // Guardar la última categoría fallida para que el próximo test sea de la misma
    if (score < 8) {
      profile.shitTestLastFailedCategory = session.category
    } else {
      profile.shitTestLastFailedCategory = null
    }
    if (score >= 8 && oldLevel < 5) {
      newLevel = oldLevel + 1
      levelChange = `\n\n📈 *Subes al nivel ${newLevel}/5* — los próximos tests serán más difíciles`
    } else if (score <= 4 && oldLevel > 1) {
      newLevel = oldLevel - 1
      levelChange = `\n\n📉 *Bajas al nivel ${newLevel}/5* — los próximos tests serán más suaves`
    } else if (score >= 8 && newLevel === 5) {
      levelChange = `\n\n👑 *Mantienes el nivel máximo (5/5)*`
    } else if (score < 8) {
      // No sube — sugiere reintentar misma categoría
      levelChange = `\n\n🔁 *No alcanzaste 8/10.* Te toca otro test de *${session.category}* para subir al nivel ${oldLevel + 1}. Usa */shitest* otra vez.`
    }
    profile.shitTestLevel = newLevel
    await saveUserMemory()

    await sock.sendMessage(from, {
      text: `🎯 *RESULTADO de ${display}* ${scoreEmoji}\n\n💬 *Tu respuesta:*\n_"${replyText.trim().slice(0, 200)}"_\n\n${raw}${levelChange}\n\n_Usa /shitest para otra ronda · /shitest stats para tu promedio_`,
      mentions: [sender],
    }, sendOptions())
    return true
  } catch (e) {
    console.log('Error evaluando shit test:', e.message)
    return false
  }
}

// ════════════════════════════════════════════════════════════
// PDF / DOC Q&A CON RAG
// ════════════════════════════════════════════════════════════
// /indexar (reply a PDF) → trocea + guarda en DB
// /preguntar <pregunta> → busca en el último doc indexado y responde
// /docs → lista docs del grupo
// /olvidardoc → borra el último doc indexado

if (comando === 'indexar' || comando === 'indexarpdf' || comando === 'estudiar') {
  if (!storage.usingPg()) {
    await sock.sendMessage(from, { text: '⚠️ Q&A de documentos requiere Postgres activado. Pídele a Ache que configure DATABASE_URL.' }, sendOptions())
    return
  }
  // Buscar PDF en quoted
  const quotedDoc = content.extendedTextMessage?.contextInfo?.quotedMessage?.documentMessage ||
                    content.extendedTextMessage?.contextInfo?.quotedMessage?.documentWithCaptionMessage?.message?.documentMessage
  if (!quotedDoc) {
    await sock.sendMessage(from, { text: 'Responde a un PDF con /indexar para que lo pueda analizar.\n\n_Luego usa /preguntar <tu pregunta>_' }, sendOptions())
    return
  }
  if (!/\.pdf$/i.test(quotedDoc.fileName || '')) {
    await sock.sendMessage(from, { text: 'Solo PDFs por ahora. (otros formatos llegarán pronto)' }, sendOptions())
    return
  }
  try {
    await sock.sendMessage(from, { text: '📚 Descargando y troceando el PDF...' }, sendOptions())
    const stream = await downloadContentFromMessage(quotedDoc, 'document')
    const chunks = []
    for await (const c of stream) chunks.push(c)
    const buf = Buffer.concat(chunks)
    const pdf = await extractPdfText(buf)
    if (!pdf?.text || pdf.text.length < 200) {
      await sock.sendMessage(from, { text: '😔 No pude extraer texto suficiente del PDF (¿es escaneado?).' }, sendOptions())
      return
    }
    // Chunking — preferimos por página si tenemos pages array
    const allChunks = []
    if (pdf.pages && Array.isArray(pdf.pages)) {
      // pdf.pages = ['página 1 texto', 'página 2 texto', ...]
      pdf.pages.forEach((pageText, idx) => {
        const pageChunks = rag.chunkText(pageText, { maxWords: 350, overlapWords: 50, pageNum: idx + 1 })
        allChunks.push(...pageChunks)
      })
    } else {
      allChunks.push(...rag.chunkText(pdf.text, { maxWords: 350, overlapWords: 50 }))
    }
    const docId = await storage.insertDocument({
      groupJid: from,
      userJid: sender,
      title: quotedDoc.fileName || 'PDF sin título',
      source: 'pdf',
      url: null,
      totalPages: pdf.pages,
      totalChunks: allChunks.length,
      chunks: allChunks,
    })
    if (!docId) {
      await sock.sendMessage(from, { text: '😔 No pude guardar el documento. Reintenta.' }, sendOptions())
      return
    }
    await sock.sendMessage(from, {
      text: `✅ *PDF indexado*\n\n📄 *${quotedDoc.fileName || 'sin título'}*\n📑 ${pdf.pages || '?'} páginas · ${allChunks.length} chunks\n\nAhora pregúntame lo que quieras:\n*/preguntar cuándo vence la garantía*\n*/preguntar resume el capítulo 3*\n\n_También funciona en ! y audio: "! pregúntale al pdf cuándo vence la garantía"_`
    }, sendOptions())
  } catch (e) {
    console.log('Error indexar PDF:', e.message)
    await sock.sendMessage(from, { text: `❌ Error indexando: ${e.message.slice(0, 100)}` }, sendOptions())
  }
  return
}

if (comando === 'preguntar' || comando === 'pregunta' || comando === 'ask' || comando === 'pregunto') {
  if (!storage.usingPg()) {
    await sock.sendMessage(from, { text: '⚠️ Q&A requiere Postgres activado.' }, sendOptions())
    return
  }
  const query = argText?.trim()
  if (!query || query.length < 3) {
    await sock.sendMessage(from, { text: 'Uso: /preguntar <tu pregunta>\n\nEjemplo: /preguntar cuándo vence la garantía' }, sendOptions())
    return
  }
  try {
    const doc = await storage.getLatestDocument(from)
    if (!doc) {
      await sock.sendMessage(from, { text: '😔 No tengo ningún documento indexado en este grupo.\n\n_Primero usa /indexar respondiendo a un PDF._' }, sendOptions())
      return
    }
    await sock.sendMessage(from, { text: `🔎 Buscando "${query.slice(0, 50)}..." en *${doc.title}*...` }, sendOptions())
    const chunks = await storage.getDocumentChunks(doc.id)
    if (!chunks?.length) {
      await sock.sendMessage(from, { text: '😔 El documento está vacío.' }, sendOptions())
      return
    }
    // Adaptar formato {chunk_idx,page_num,text} → {pageNum,text}
    const adapted = chunks.map(c => ({ text: c.text, pageNum: c.page_num }))
    const topChunks = rag.bm25Search(adapted, query, 5)
    if (!topChunks.length) {
      await sock.sendMessage(from, { text: `😔 No encontré nada relevante en *${doc.title}* sobre "${query}".\n\n_Intenta reformular o usar palabras del documento._` }, sendOptions())
      return
    }
    const { system, user } = rag.buildRagPrompt(query, topChunks, doc.title)
    const completion = await groqChatWithFallback({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      max_tokens: 800,
      temperature: 0.4,
    })
    let reply = sanitizeForAI(completion.choices?.[0]?.message?.content || '').trim()
    if (!reply || reply.length < 5) reply = 'No pude generar una respuesta clara con esos fragmentos. Reformula la pregunta.'
    const pagesShown = [...new Set(topChunks.map(c => c.pageNum).filter(Boolean))].sort((a, b) => a - b).slice(0, 5).join(', ')
    const header = `📖 *${doc.title}*${pagesShown ? `\n_Páginas consultadas: ${pagesShown}_` : ''}\n\n`
    // Si pidió en audio, mandar TTS
    if (await maybeSendAsAudio(sock, from, sender, reply)) return
    await sock.sendMessage(from, { text: header + reply }, sendOptions())
  } catch (e) {
    console.log('Error preguntar:', e.message)
    await sock.sendMessage(from, { text: `❌ Error: ${e.message.slice(0, 100)}` }, sendOptions())
  }
  return
}

if (comando === 'docs' || comando === 'documentos') {
  if (!storage.usingPg()) {
    await sock.sendMessage(from, { text: '⚠️ Requiere Postgres.' }, sendOptions())
    return
  }
  try {
    const doc = await storage.getLatestDocument(from)
    if (!doc) {
      await sock.sendMessage(from, { text: '😔 No hay documentos indexados en este grupo.\n\n_Usa /indexar respondiendo a un PDF._' }, sendOptions())
      return
    }
    const created = new Date(doc.created_at).toLocaleString('es-CO', { timeZone: 'America/Bogota' })
    await sock.sendMessage(from, {
      text: `📚 *Documento activo:*\n\n📄 *${doc.title}*\n📑 ${doc.total_pages || '?'} páginas · ${doc.total_chunks} chunks\n📅 Indexado: ${created}\n\n_Usa /preguntar para hacerle preguntas._\n_Usa /olvidardoc para eliminarlo._`,
    }, sendOptions())
  } catch (e) {
    console.log('Error docs:', e.message)
  }
  return
}

if (comando === 'olvidardoc' || comando === 'borrardoc') {
  if (!storage.usingPg()) { await sock.sendMessage(from, { text: '⚠️ Requiere Postgres.' }, sendOptions()); return }
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  try {
    const doc = await storage.getLatestDocument(from)
    if (!doc) { await sock.sendMessage(from, { text: 'No hay documentos para borrar.' }, sendOptions()); return }
    await storage.deleteDocument(doc.id)
    await sock.sendMessage(from, { text: `🗑️ Documento *${doc.title}* eliminado del índice.` }, sendOptions())
  } catch (e) { console.log('Error olvidardoc:', e.message) }
  return
}

// ════════════════════════════════════════════════════════════
// GENERADOR DE LANDING PAGES / WEBS SIMPLES
// ════════════════════════════════════════════════════════════
// /landing <descripción del negocio> → genera HTML/CSS/JS + manda como ZIP

if (comando === 'landing' || comando === 'web' || comando === 'pagina' || comando === 'pagina' || comando === 'webify') {
  const description = argText?.trim()
  if (!description || description.length < 10) {
    await sock.sendMessage(from, {
      text: '🎨 *Generador de Landing Page*\n\nUso: /landing <descripción de tu negocio o proyecto>\n\nEjemplos:\n• /landing peluquería para hombres en Cali, estilo moderno, colores azul y blanco\n• /landing pizzería artesanal italiana con menú y reservas\n• /landing fotógrafo de bodas, portfolio elegante\n• /landing app de fitness, dark mode, llamativa\n\n_El bot genera HTML+CSS+JS completo y te lo manda como ZIP descargable._'
    }, sendOptions())
    return
  }
  try {
    await sock.sendMessage(from, { text: `🎨 *Diseñando tu landing page...*\n\n_Descripción: "${description.slice(0, 100)}"_\n\n_Esto toma 20-40 segundos..._` }, sendOptions())
    const systemPrompt = `Eres un experto frontend developer especializado en landing pages modernas. Vas a generar 3 archivos: index.html, style.css y script.js para un negocio. REGLAS:

1. SOLO devuelve los 3 archivos en formato:
\`\`\`html FILE: index.html
<contenido>
\`\`\`
\`\`\`css FILE: style.css
<contenido>
\`\`\`
\`\`\`js FILE: script.js
<contenido>
\`\`\`

2. SIN explicaciones extra, SIN intro, SIN cierre.

3. Diseño:
   - Mobile-first y responsivo (media queries)
   - CSS moderno (variables, flexbox/grid, gradientes, sombras, animaciones suaves)
   - Hero section con CTA llamativo
   - Sección de servicios/productos
   - Sección "Sobre nosotros" o "Por qué elegirnos"
   - Sección de contacto con form
   - Footer con redes sociales (links #)
   - Tipografía Google Fonts (link en HTML)
   - Emojis o iconos Unicode para visual

4. JS:
   - Smooth scroll en navegación
   - Mobile menu toggle
   - Form validation simple
   - Animaciones on scroll (Intersection Observer)

5. SIN librerías externas (puro HTML/CSS/JS vanilla)
6. Código LIMPIO, comentado, listo para producción.
7. Texto en ESPAÑOL.`

    const completion = await groqChatWithFallback({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 8000,
      temperature: 0.7,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Genera la landing page completa para: ${description}` }
      ]
    })
    const raw = completion.choices?.[0]?.message?.content || ''
    // Parsear los 3 archivos del output
    const files = {}
    const fileRegex = /```(?:html|css|js|javascript)?\s+FILE:\s*([^\n]+)\n([\s\S]*?)```/gi
    let match
    while ((match = fileRegex.exec(raw)) !== null) {
      const fname = match[1].trim()
      files[fname] = match[2].trim()
    }
    if (Object.keys(files).length < 2) {
      // Fallback: si la IA no formateó bien, intentar parsear codeblocks sueltos
      const blocks = [...raw.matchAll(/```(html|css|js|javascript)\s*\n([\s\S]*?)```/g)]
      const tagToFile = { html: 'index.html', css: 'style.css', js: 'script.js', javascript: 'script.js' }
      for (const b of blocks) {
        const fname = tagToFile[b[1].toLowerCase()]
        if (fname && !files[fname]) files[fname] = b[2].trim()
      }
    }
    if (!files['index.html']) {
      await sock.sendMessage(from, { text: '😔 La IA no devolvió un HTML válido. Reintenta con descripción más clara.' }, sendOptions())
      return
    }
    // Crear ZIP con JSZip
    let JSZip
    try { JSZip = require('jszip') } catch {
      await sock.sendMessage(from, { text: '⚠️ Falta instalar jszip. Pídele a Ache que corra: npm install jszip' }, sendOptions())
      return
    }
    const zip = new JSZip()
    for (const [name, content] of Object.entries(files)) {
      zip.file(name, content)
    }
    // README con instrucciones
    zip.file('README.md', `# Landing Page generada por Botsito\n\nDescripción: ${description}\n\n## Cómo usar\n\n1. Descomprime el ZIP\n2. Abre \`index.html\` en tu navegador\n3. Para deploy gratis: sube los 3 archivos a Vercel, Netlify, o GitHub Pages\n\nGenerado: ${new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' })}\n`)
    const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    const safeFileName = description.slice(0, 30).replace(/[^a-z0-9]/gi, '_').toLowerCase() + '_landing.zip'
    await sock.sendMessage(from, {
      document: zipBuf,
      mimetype: 'application/zip',
      fileName: safeFileName,
      caption: `🎨 *Tu landing page está lista*\n\n📁 *${safeFileName}* — ${Object.keys(files).length} archivos\n\n_Descomprime y abre index.html en tu navegador._\n\n*Cómo iterar:* responde este zip con */landing-mod <qué cambiar>* para que ajuste algo._\n\n*Deploy gratis:* sube los archivos a vercel.com o netlify.com (drag & drop) y tendrás URL pública._`,
    }, sendOptions())
    console.log(`🎨 Landing generada: ${safeFileName} (${(zipBuf.length / 1024).toFixed(1)} KB, ${Object.keys(files).length} archivos)`)
  } catch (e) {
    console.log('Error landing:', e.message)
    await sock.sendMessage(from, { text: `❌ Error generando: ${e.message.slice(0, 150)}` }, sendOptions())
  }
  return
}

// ── MODERACIÓN VISUAL CON IA ──
// /modnsfw /modgore /moddrogas /modarmas /modlist /modreset
const MOD_COMMAND_TO_CAT = {
  modnsfw: 'nsfw', modporno: 'nsfw', modporn: 'nsfw',
  modgore: 'gore', modviolencia: 'gore',
  moddrogas: 'drogas', moddroga: 'drogas',
  modarmas: 'armas', modarma: 'armas',
}
if (MOD_COMMAND_TO_CAT[comando]) {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const cat = MOD_COMMAND_TO_CAT[comando]
  const modSettings = getModerationSettings(from)
  const val = (args[0] || '').toLowerCase()
  if (!MODERATION_LEVELS.includes(val)) {
    await sock.sendMessage(from, { text: `🛡️ *Moderación ${MODERATION_LABELS[cat].name}*\n\nEstado actual: *${modSettings[cat].toUpperCase()}*\n\nUso: /${comando} off | warn | delete | kick\n\n*Niveles:*\n• *off* — sin moderación\n• *warn* — solo avisa al grupo\n• *delete* — avisa + borra el contenido (necesita bot admin)\n• *kick* — avisa + borra + saca del grupo (necesita bot admin)\n\n_Detecto: ${MODERATION_LABELS[cat].detect}_` }, sendOptions())
    return
  }
  modSettings[cat] = val
  saveGroupState()
  const emojiNivel = { off: '⚪', warn: '🟡', delete: '🟠', kick: '🔴' }[val]
  await sock.sendMessage(from, { text: `${emojiNivel} Moderación ${MODERATION_LABELS[cat].name}: *${val.toUpperCase()}*\n\n_Cuando detecte contenido infractor, ${val === 'off' ? 'no haré nada' : val === 'warn' ? 'avisaré al grupo' : val === 'delete' ? 'borraré el mensaje + avisaré' : 'kickearé al usuario + borraré + avisaré'}._` }, sendOptions())
  return
}

if (comando === 'modlist' || comando === 'modstatus' || comando === 'modestado') {
  if (!isGroup) { await sendText(sock, from, 'Solo en grupos.', [], 'general'); return }
  const modSettings = getModerationSettings(from)
  const lines = ['🛡️ *Estado de moderación visual:*', '']
  for (const cat of MODERATION_CATEGORIES) {
    const lvl = modSettings[cat]
    const emoji = { off: '⚪', warn: '🟡', delete: '🟠', kick: '🔴' }[lvl]
    lines.push(`${emoji} ${MODERATION_LABELS[cat].name}: *${lvl.toUpperCase()}*`)
  }
  lines.push('')
  lines.push('_Usa /modnsfw /modgore /moddrogas /modarmas [off|warn|delete|kick]_')
  await sock.sendMessage(from, { text: lines.join('\n') }, sendOptions())
  return
}

if (comando === 'modreset' || comando === 'modclear') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const modSettings = getModerationSettings(from)
  for (const cat of MODERATION_CATEGORIES) modSettings[cat] = 'off'
  saveGroupState()
  await sock.sendMessage(from, { text: '⚪ Moderación visual: TODAS las categorías desactivadas.' }, sendOptions())
  return
}

// /admindelete on/off — controla el anuncio cuando ADMIN borra msg de OTRO
if (comando === 'admindelete' || comando === 'adminborrado') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const val = (args[0] || '').toLowerCase()
  const enabled = settings.adminDelete !== false // default ON
  if (!['on','off'].includes(val)) {
    await sendText(sock, from, `👮 *ADMIN-DELETE:* ${enabled ? 'ON 🟢' : 'OFF 🔴'}\n\nCuando ON, anuncio cuando un ADMIN borra el mensaje de OTRA persona (transparencia).\nCuando OFF, lo guardo silenciosamente para /borrados pero no aviso al grupo.\nUso: /admindelete on | off\n\n_Default: ON_`, [], 'menu')
    return
  }
  settings.adminDelete = val === 'on'
  saveGroupState()
  await sendText(sock, from, val === 'on' ? '👮 Admin-delete ACTIVADO. Anuncio cuando un admin borre el mensaje de otro.' : '👮 Admin-delete DESACTIVADO. No anuncio cuando un admin borre mensajes.', [], 'menu')
  return
}

if (comando === 'borrados') {
  if (!isGroup) return
  const arr = (deletedBuffer.get(from) || []).slice().reverse() // recientes primero
  if (!arr.length) {
    await sendText(sock, from, '🗑️ No tengo mensajes borrados registrados en este grupo (o el bot reinició).', [], 'menu')
    return
  }
  const cant = Math.min(arr.length, parseInt(args[0], 10) || 10)
  const lines = arr.slice(0, cant).map((d, i) => {
    const aut = dn(d.original.key?.participant || '')
    const txt = getText(d.original.message) || '_(media)_'
    const cuando = new Date(d.ts).toLocaleString('es-CO', { hour12: false })
    return `${i+1}. *@${aut}* (${cuando}):\n   ${txt.slice(0, 200)}`
  }).join('\n\n')
  const mentions = arr.slice(0, cant).map(d => d.original.key?.participant).filter(Boolean)
  await sock.sendMessage(from, {
    text: `🗑️ *MENSAJES BORRADOS (últimos ${cant})*\n\n${lines}`,
    mentions
  }, sendOptions())
  return
}

// ── EVENTOS SEMANALES (handler) ──────────────────────────
if (comando === 'weeklyevents') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const val = (args[0] || '').toLowerCase()
  if (!['on','off'].includes(val)) {
    await sendText(sock, from, `🎉 *EVENTOS SEMANALES:* ${settings.weeklyEventsEnabled ? 'ON 🟢' : 'OFF 🔴'}\n\nLos domingos arrancan eventos. Al cerrar, premia con badge + karma.\nUso: /weeklyevents on | off`, [], 'menu')
    return
  }
  settings.weeklyEventsEnabled = val === 'on'
  saveGroupState()
  await sendText(sock, from, `🎉 Eventos semanales ${val === 'on' ? 'ACTIVADOS' : 'DESACTIVADOS'}.`, [], 'menu')
  return
}

if (comando === 'evento') {
  if (!isGroup) return
  const gstate = getGroupState(from)
  if (!gstate.weeklyEvent) {
    await sendText(sock, from, '🎉 No hay evento activo. Si los eventos están ON, se lanza automáticamente al cambiar de semana.', [], 'menu')
    return
  }
  const ev = gstate.weeklyEvent
  const tipo = WEEKLY_EVENT_TYPES.find(t => t.type === ev.type)
  const users = gstate.stats?.users || {}
  const top = Object.entries(users)
    .map(([k, u]) => [k, tipo?.metric(u) || 0])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
  const lines = top.length
    ? top.map(([k, score], i) => `${i+1}. @${dn(k)} — ${score}`).join('\n')
    : '_aún nadie tiene score_'
  await sock.sendMessage(from, {
    text: `🏆 *EVENTO DE LA SEMANA — ${ev.label}*\nSemana: ${ev.week}\nMidiendo: *${ev.type}*\n\n*RANKING ACTUAL:*\n${lines}`,
    mentions: top.map(([k]) => k.includes('@') ? k : `${k}@s.whatsapp.net`)
  }, sendOptions())
  return
}

// ── DETECTOR DE DRAMA ─────────────────────────────────────
if (comando === 'dramadetector') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const val = (args[0] || '').toLowerCase()
  if (!['on','off'].includes(val)) {
    await sendText(sock, from, `🚨 *DETECTOR DE DRAMA:* ${settings.dramaDetector ? 'ON 🟢' : 'OFF 🔴'}\n\nCuando ON, intervengo con IA si detecto pelea (palabras agresivas + 2 personas, ventana 60s).\nCooldown 10 min entre intervenciones.\nUso: /dramadetector on | off`, [], 'menu')
    return
  }
  settings.dramaDetector = val === 'on'
  saveGroupState()
  await sendText(sock, from, val === 'on' ? '🚨 Detector de drama ACTIVADO.' : '🚨 Detector de drama DESACTIVADO.', [], 'menu')
  return
}

// ── CAOS TOTAL ────────────────────────────────────────────
// /caos [min] — solo creador del grupo o Ache. Bot se vuelve loco N minutos.
if (comando === 'caos') {
  if (!isGroup || !(await ensureGroupMeta())) return
  const isGroupCreator = meta?.owner && sameJid(meta.owner, sender)
  if (!isGroupCreator && !isAcheJid(sender) && !isOwner) {
    await sendText(sock, from, '⚠️ Solo el creador del grupo o Ache pueden invocar el caos.', [], 'permiso')
    return
  }
  const mins = Math.max(1, Math.min(30, parseInt(args[0], 10) || 5))
  const settings = getGroupSettings(from)
  settings.chaosUntil = Date.now() + mins * 60_000
  saveGroupState()
  await sendGif(sock, from, 'angry',
`☠️ *MODO CAOS ACTIVADO* — ${mins} min de mierda
Me voy a salir de mí. Voy a reaccionar a todo, voy a comentar al azar, voy a despertar al grupo a la fuerza.
Si no aguantan, tomen agua antes 😈`, [])
  return
}

// ── MEMORIA LARGA ─────────────────────────────────────────
// /recordar [nota] — guarda nota sobre uno mismo
// /recordar @user [nota] — admin guarda nota sobre otro
// /olvidar — borra todas las notas propias
// /perfilbot — muestra lo que el bot recuerda de ti
if (comando === 'recordar') {
  let memTarget = sender
  let notaTexto = argText
  if (target) {
    // /recordar @user [nota] - solo admin u owner
    if (!(await ensureGroupMeta())) return
    if (!isAdmin && !isOwner) {
      await sendText(sock, from, 'Solo admins pueden guardar notas de otros. /recordar [nota] guarda sobre ti.', [], 'permiso')
      return
    }
    memTarget = target
    notaTexto = args.filter(a => !a.startsWith('@') && !/^\d{6,}$/.test(a)).join(' ').trim()
  }
  if (!notaTexto) {
    await sendText(sock, from, 'Ejemplo:\n• /recordar me gusta el cafe\n• /recordar @usuario odia los lunes (admin)', [], 'menu')
    return
  }
  if (notaTexto.length > 200) notaTexto = notaTexto.slice(0, 200) + '…'
  const p = getUserProfile(memTarget)
  p.notes.push(notaTexto)
  if (p.notes.length > 20) p.notes = p.notes.slice(-20)
  await saveUserMemory()
  await sendText(sock, from, `🧠 Guardado en memoria sobre @${dn(memTarget)}:\n_"${notaTexto}"_`, [memTarget], 'menu')
  return
}

if (comando === 'olvidar') {
  const p = getUserProfile(sender)
  p.notes = []
  p.likes = []
  p.dislikes = []
  await saveUserMemory()
  await sendText(sock, from, `🧹 Borré todo lo que recordaba de ti, @${senderNumber}. Empezamos de cero.`, [sender], 'menu')
  return
}

if (comando === 'perfilbot') {
  const memTarget = target || sender
  const p = getUserProfile(memTarget)
  const parts = []
  if (p.name) parts.push(`*Nombre:* ${p.name}`)
  if (p.nickname) parts.push(`*Apodo:* ${p.nickname}`)
  parts.push(`*Interacciones:* ${p.interactions || 0}`)
  if (p.notes?.length) parts.push(`\n*🧠 Notas:*\n${p.notes.map(n => `• ${n}`).join('\n')}`)
  else parts.push(`\n_No tengo notas guardadas. Usa /recordar [algo] para que recuerde._`)
  if (p.likes?.length) parts.push(`\n*👍 Le gusta:* ${p.likes.join(', ')}`)
  if (p.dislikes?.length) parts.push(`*👎 No le gusta:* ${p.dislikes.join(', ')}`)
  await sendText(sock, from, `🧠 *MEMORIA SOBRE @${dn(memTarget)}*\n\n${parts.join('\n')}`, [memTarget], 'perfil')
  return
}

// ── ANTI-ABURRIMIENTO ─────────────────────────────────────
if (comando === 'antiaburrimiento') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const val = (args[0] || '').toLowerCase()
  if (!['on','off'].includes(val)) {
    await sendText(sock, from, `🎲 *ANTI-ABURRIMIENTO:* ${settings.antiBoredom ? 'ON 🟢' : 'OFF 🔴'} (umbral: ${settings.boredomMinutes}min)\n\nCuando está ON y el grupo lleva ${settings.boredomMinutes} min en silencio, lanzo un juego o roast random.\nUso: /antiaburrimiento on | off [minutos]`, [], 'antiaburrimiento')
    return
  }
  settings.antiBoredom = val === 'on'
  const m = parseInt(args[1], 10)
  if (Number.isFinite(m) && m >= 5 && m <= 720) settings.boredomMinutes = m
  saveGroupState()
  await sendText(sock, from, val === 'on'
    ? `🎲 *ANTI-ABURRIMIENTO ON* — voy a despertar el grupo si lleva ${settings.boredomMinutes} min muerto.`
    : `🎲 *ANTI-ABURRIMIENTO OFF* — los dejo morirse en silencio.`,
    [], 'antiaburrimiento')
  return
}

// ── TÍTULOS DINÁMICOS ─────────────────────────────────────
// /titulos — calcula títulos del grupo según stats acumuladas.
if (comando === 'titulos') {
  if (!isGroup || !(await ensureGroupMeta())) return
  const state = getGroupState(from)
  const users = state.stats?.users || {}
  const karmaMap = (karmaData?.[from] || {})

  const entries = Object.entries(users).map(([num, u]) => ({
    num,
    messages: u.messages || 0,
    commands: u.commands || 0,
    audio: u.audio || 0,
    images: u.images || 0,
    stickers: u.stickers || 0,
    words: u.words || 0,
    lastSeen: u.lastSeen || 0,
    karma: karmaMap[`${num}@s.whatsapp.net`]?.points ?? karmaMap[num]?.points ?? 0,
  }))

  if (entries.length < 3) {
    await sendText(sock, from, 'Aún no hay suficiente actividad para repartir títulos 😏\nQue la gente escriba más y volvemos.', [], 'titulos')
    return
  }

  const topBy = (key) => [...entries].sort((a, b) => b[key] - a[key])[0]
  const bottomBy = (key) => [...entries].sort((a, b) => a[key] - b[key])[0]
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000

  // Stats por día (usar para drama queen — últimos msgs)
  const recentMsgs = (chatMemory[from]?.messages || []).filter(m => (m.ts || 0) >= dayAgo)
  const recentByUser = {}
  for (const m of recentMsgs) recentByUser[m.sender] = (recentByUser[m.sender] || 0) + 1
  const dramaQueen = Object.entries(recentByUser).sort((a, b) => b[1] - a[1])[0]

  const titulos = []
  const usados = new Set()
  const add = (titulo, emoji, ent, extra = '') => {
    if (!ent || !ent.num || usados.has(ent.num)) return
    titulos.push(`${emoji} *${titulo}* — @${ent.num}${extra ? ` (${extra})` : ''}`)
    usados.add(ent.num)
  }

  add('Rey/Reina del Chat', '👑', topBy('messages'), `${topBy('messages').messages} msgs`)
  add('Botaholic', '🤖', topBy('commands'), `${topBy('commands').commands} cmds`)
  add('Fotógrafo del Grupo', '📸', topBy('images'), `${topBy('images').images} fotos`)
  add('Sticker Spammer', '🖼️', topBy('stickers'), `${topBy('stickers').stickers} stickers`)
  add('Locutor del Grupo', '🎙️', topBy('audio'), `${topBy('audio').audio} audios`)
  add('Favorito/a del Bot', '💫', topBy('karma'), `${topBy('karma').karma} karma`)
  add('Hijo/a Maldito/a', '💀', bottomBy('karma'), `${bottomBy('karma').karma} karma`)
  if (dramaQueen) {
    const dq = entries.find(e => e.num === dramaQueen[0])
    add('Drama Queen del Día', '🎭', dq, `${dramaQueen[1]} msgs hoy`)
  }

  // Mentions para que WhatsApp renderice @username
  const mentions = [...usados].map(n => `${n}@s.whatsapp.net`)
  const body = `🏆 *TÍTULOS DEL GRUPO* 🏆\n\n${titulos.join('\n')}\n\n_Los títulos se recalculan en cada uso._`
  await sock.sendMessage(from, { text: body, mentions }, sendOptions())
  return
}

// ── ROAST BATTLE ──────────────────────────────────────────
// /roastbattle @usuario — bot roastea a ambos 3 rondas y elige ganador.
if (comando === 'roastbattle') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!target) {
    await sock.sendMessage(from, { text: 'Ejemplo: /roastbattle @usuario\n_Te enfrento contra otro miembro en 3 rondas._' }, sendOptions())
    return
  }
  if (sameJid(target, sender)) {
    await sock.sendMessage(from, { text: 'No te puedes roastear a ti mismo, payaso 😏' }, sendOptions())
    return
  }
  // Escudo: no permitir contra Ache (ya cubierto por el escudo global)
  const aNum = dn(sender)
  const bNum = dn(target)
  const aRaw = displayNumber(sender)
  const bRaw = displayNumber(target)
  const aMsgs = (chatMemory[from]?.messages || []).filter(m => m.sender === aRaw).slice(-25).map(m => m.text).join('\n') || '(sin mensajes)'
  const bMsgs = (chatMemory[from]?.messages || []).filter(m => m.sender === bRaw).slice(-25).map(m => m.text).join('\n') || '(sin mensajes)'

  await sock.sendMessage(from, {
    text: `🥊 *ROAST BATTLE* 🥊\n@${aNum}  vs  @${bNum}\n3 rondas. Sin piedad. Empezamos...`,
    mentions: [sender, target]
  }, sendOptions())

  const rondas = []
  for (let i = 1; i <= 3; i++) {
    try {
      const res = await groq.chat.completions.create({
        model: 'llama-3.3-70b-versatile',
        max_tokens: 500,
        temperature: 0.95,
        messages: [
          { role: 'system', content: 'Eres Botsito, juez y participante de un roast battle colombiano. En cada ronda escribes DOS roasts COMPLETOS (uno contra cada participante) con humor negro fuerte. Formato exacto:\n👊 RONDA X\n→ @A: <roast a A en 1-2 oraciones COMPLETAS>\n→ @B: <roast a B en 1-2 oraciones COMPLETAS>\n\nNO dejes ningún roast a la mitad.' },
          { role: 'user', content: `Ronda ${i} de 3.\n@A (${aNum}) mensajes recientes:\n${aMsgs}\n\n@B (${bNum}) mensajes recientes:\n${bMsgs}\n\nEscribe la ronda ${i} COMPLETA.` }
        ]
      })
      const r = res.choices[0]?.message?.content?.trim() || ''
      const formateado = r.replace(/@A\b/g, `@${aNum}`).replace(/@B\b/g, `@${bNum}`)
      rondas.push(formateado)
      await sock.sendMessage(from, { text: formateado, mentions: [sender, target] }, sendOptions())
    } catch (e) {
      console.log(`Error ronda ${i}:`, e.message)
    }
  }

  // Veredicto final
  try {
    const res = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      max_tokens: 400,
      temperature: 0.9,
      messages: [
        { role: 'system', content: 'Eres juez de roast battle. Lee las 3 rondas y declara un ganador entre @A y @B con explicación de 3-4 oraciones COMPLETAS. Humor negro colombiano. Termina con "GANADOR: @X" claramente.' },
        { role: 'user', content: `@A=${aNum}  @B=${bNum}\nRondas:\n${rondas.join('\n\n')}\n\nDeclara ganador con explicación completa.` }
      ]
    })
    const veredicto = (res.choices[0]?.message?.content || '').replace(/@A\b/g, `@${aNum}`).replace(/@B\b/g, `@${bNum}`)
    // Decide ganador por menciones del veredicto
    const aMentions = (veredicto.match(new RegExp(`@${aNum}`, 'g')) || []).length
    const bMentions = (veredicto.match(new RegExp(`@${bNum}`, 'g')) || []).length
    const ganador = aMentions >= bMentions ? sender : target
    addKarma(from, ganador, 8)
    addKarma(from, sameJid(ganador, sender) ? target : sender, -3)
    await sock.sendMessage(from, {
      text: `🏆 *VEREDICTO*\n${veredicto}`,
      mentions: [sender, target]
    }, sendOptions())
  } catch (e) {
    console.log('Error veredicto:', e.message)
  }
  return
}

// ── APAGAR / PRENDER BOT EN ESTE GRUPO ────────────────────
if (comando === 'botoffhere' || comando === 'botonhere') {
  if (!isGroup || !(await ensureGroupMeta())) return
  // SOLO Ache (apagar el bot es decisión de creador, no de admins de grupos ajenos)
  if (!isAcheJid(sender) && !isOwner) {
    await sock.sendMessage(from, { text: '🔒 Solo Ache puede apagar/encender el bot en un grupo.' }, sendOptions())
    return
  }
  const settings = getGroupSettings(from)
  settings.botDisabledHere = comando === 'botoffhere'
  saveGroupState()
  if (settings.botDisabledHere) {
    await sendText(sock, from, '💤 Botsito desactivado *solo en este grupo*. Solo el owner sigue pudiendo dar comandos. Reactiva con */botonhere*.', [], 'botoffhere')
  } else {
    await sendText(sock, from, '✅ Botsito reactivado en este grupo. Volvimos al ruido 😈', [], 'botonhere')
  }
  return
}

// ── MODO GOD (IA en casi todas las respuestas) ────────────
if (comando === 'godmode') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const val = (args[0] || '').toLowerCase()
  if (!['on','off'].includes(val)) {
    await sendText(sock, from, `🧠 *MODO GOD:* ${settings.godmode ? 'ON 🟢' : 'OFF 🔴'}\n\nCuando está ON, el bot comenta con IA ~55% de los mensajes (cooldown 25s).\nUso: /godmode on | off`, [], 'godmode')
    return
  }
  settings.godmode = val === 'on'
  saveGroupState()
  await sendText(sock, from, val === 'on'
    ? '🧠 *MODO GOD ACTIVADO* — voy a comentar con IA. Si los tokens te preocupan, apágalo con /godmode off.'
    : '🧠 *MODO GOD DESACTIVADO* — vuelvo a estar tranquilo.',
    [], 'godmode')
  return
}

// ── PERSONALIDAD DEL BOT ──────────────────────────────────
if (comando === 'personalidad') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const opciones = Object.keys(PERSONALITY_PRESETS)
  const pedido = (args[0] || '').toLowerCase()
  if (!opciones.includes(pedido)) {
    const lista = opciones.map(k => `• /personalidad ${k} — ${PERSONALITY_PRESETS[k].label}`).join('\n')
    await sendText(sock, from, `🎭 *PERSONALIDAD ACTUAL:* ${settings.personality || 'toxico'}\n\nOpciones:\n${lista}`, [], 'menu')
    return
  }
  settings.personality = pedido
  saveGroupState()
  await sendText(sock, from, `🎭 Personalidad cambiada a *${PERSONALITY_PRESETS[pedido].label}*. Los próximos chats van a sonar diferente.`, [], 'menu')
  return
}

// ── ANTI-SPAM GLOBAL (solo owner) ─────────────────────────
if (comando === 'antispamon' || comando === 'antispamoff') {
  if (!isOwner) {
    await sendText(sock, from, '🚫 Solo el owner puede activar/desactivar el anti-spam global.', [], 'permiso')
    return
  }
  CONFIG.antiSpamGlobal = comando === 'antispamon'
  const estado = CONFIG.antiSpamGlobal ? '🟢 ACTIVADO' : '🔴 DESACTIVADO'
  await sendText(sock, from, `🚨 *ANTI-SPAM GLOBAL ${estado}*\n\nAplica a TODOS los grupos prioritarios.\nDetecta: repetición, flood, links sospechosos.`, [], 'antiflood')
  return
}

if (comando === 'antibinarios' || comando === 'antitroyanos') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const val = (args[0] || '').toLowerCase()
  if (!['on', 'off'].includes(val)) {
    await sendText(sock, from, `Anti troyanos/binarios: *${settings.antitroyanos ? 'ON' : 'OFF'}*\nUso: /antitroyanos on/off`, [], 'antitroyanos')
    return
  }
  settings.antitroyanos = val === 'on'
  saveGroupState()
  await sendText(sock, from, settings.antitroyanos
    ? 'Anti troyanos activado. Bloqueare ejecutables y archivos sospechosos si soy admin.'
    : 'Anti troyanos desactivado.',
    [], 'antitroyanos')
  return
}

if (comando === 'modolento') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const settings = getGroupSettings(from)
  const val = (args[0] || '').toLowerCase()
  if (!val) {
    await sendText(sock, from, `Modo lento actual: *${settings.slowModeSeconds || 0}s*\nUso: /modolento 10s | /modolento off`, [], 'modolento')
    return
  }
  settings.slowModeSeconds = val === 'off' ? 0 : Math.min(300, Math.max(3, Math.round(parseDurationMs(val, 10000) / 1000)))
  saveGroupState()
  await sendText(sock, from, settings.slowModeSeconds
    ? `Modo lento activado: ${settings.slowModeSeconds}s entre mensajes por usuario.`
    : 'Modo lento desactivado.',
    [], 'modolento')
  return
}

if (comando === 'tempban') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  if (!(await requireBotAdmin(sock, from, isBotAdmin))) return
  if (!target) { await sendText(sock, from, 'Ejemplo: /tempban @usuario 10m razon opcional', [], 'tempban'); return }
  const durationMs = parseDurationMs(args.find(a => /^\d+(s|seg|m|min|h|d)?$/i.test(a)) || '10m')
  const targetNorm = safeNormalizeJid(target)
  getGroupState(from).tempBans[targetNorm] = {
    until: Date.now() + durationMs,
    by: sender,
    reason: argText || 'sin razon',
    targetJid: target, // guardamos el JID original por si difiere del normalizado
  }
  saveGroupState()
  const targetP = findParticipant(meta, target)
  await updateParticipant(sock, from, participantActionJid(targetP, target), 'remove')
  const mins = Math.ceil(durationMs / 60000)
  await sendGif(sock, from, 'tempban', `🚫 @${dn(target)} fue baneado por ${mins} min.\nVolverá automáticamente cuando expire el tiempo.`, [target])
  scheduleTempbanReadd(sock, from, targetNorm)
  return
}

if (comando === 'tienda') {
  const items = getShopItems(from)
  const karma = getKarma(from, sender)
  const lines = Object.entries(items).map(([id, item]) =>
    `${item.emoji || '•'} *${item.title}* — ${item.price} karma\n   _${item.description}_\n   Compra: /comprar ${id}`
  )
  await sendGif(sock, from, 'tienda',
`🛒 *TIENDA DE BOTSITO*
Tu saldo: *${karma} karma*

${lines.join('\n\n')}

_Usa /comprar [item] para adquirir._
_Mira tus compras en /inventario._`, [])
  return
}

if (comando === 'comprar') {
  const itemId = (args[0] || '').toLowerCase()
  const item = getShopItems(from)[itemId]
  if (!item) { await sendText(sock, from, 'Ese item no existe. Mira /tienda.', [], 'comprar'); return }
  const balance = getKarma(from, sender)
  if (balance < item.price) { await sendText(sock, from, `Te faltan *${item.price - balance}* karma para comprar ${item.title}.`, [], 'comprar'); return }
  addKarma(from, sender, -item.price)
  addInventoryItem(sender, itemId)

  // Efectos instantáneos según el item
  const p = getUserProfile(sender)
  let efecto = ''
  if (itemId === 'boostkarma') {
    addKarma(from, sender, 20)
    efecto = `\n💥 +20 karma aplicados. Saldo: ${getKarma(from, sender)}.`
  } else if (itemId === 'escudoroast') {
    p.shieldUntil = Date.now() + 60 * 60_000
    await saveUserMemory()
    efecto = `\n🛡️ Escudo activado por 1h.`
  } else if (itemId === 'vidaextra') {
    p.extraLifeUntil = Date.now() + 24 * 60 * 60_000
    await saveUserMemory()
    efecto = `\n🌱 Vida extra activa 24h. Si te kickean, te re-añado.`
  } else if (itemId === 'tarjetaroast') {
    p.nuclearCards = (p.nuclearCards || 0) + 1
    await saveUserMemory()
    efecto = `\n🃏 Tarjeta nuclear obtenida (${p.nuclearCards}).`
  }

  await sendGif(sock, from, 'comprar', `✅ Compra realizada: *${item.title}* ${item.emoji || ''}.\nSaldo restante: ${getKarma(from, sender)} karma.${efecto}`, [sender])
  return
}

if (comando === 'inventario') {
  const p = getUserProfile(target || sender)
  const inv = Array.isArray(p.inventory) ? p.inventory : []
  const items = getShopItems(from)
  // Contar repeticiones
  const counts = {}
  for (const x of inv) counts[x.id] = (counts[x.id] || 0) + 1
  const lines = Object.entries(counts).map(([id, n]) => {
    const it = items[id]
    const titulo = it ? it.title : id
    const emoji = it?.emoji || '•'
    return `${emoji} *${titulo}* ${n > 1 ? `× ${n}` : ''}`
  })
  // Estado de efectos activos
  const efectos = []
  if (p.shieldUntil > Date.now()) efectos.push(`🛡️ Escudo activo: ${Math.ceil((p.shieldUntil - Date.now())/60000)} min restantes`)
  if (p.extraLifeUntil > Date.now()) efectos.push(`🌱 Vida extra: ${Math.ceil((p.extraLifeUntil - Date.now())/3600000)} h restantes`)
  if (p.nuclearCards > 0) efectos.push(`🃏 Tarjetas nucleares: ${p.nuclearCards}`)
  if ((p.badges || []).length) efectos.push(`🏆 Badges: ${p.badges.length}`)

  const body = lines.length
    ? `🎒 *INVENTARIO de @${dn(target || sender)}*\n\n${lines.join('\n')}\n${efectos.length ? '\n*ACTIVOS:*\n' + efectos.join('\n') : ''}`
    : `🎒 Inventario vacío de @${dn(target || sender)}.`
  await sendGif(sock, from, 'inventario', body, [target || sender])
  return
}

if (comando === 'apuesta') {
  if (!isGroup) { await sendText(sock, from, 'Las apuestas funcionan en grupos.', [], 'apuesta'); return }
  const state = getGroupState(from)
  if ((args[0] || '').toLowerCase() === 'crear') {
    if (!(await ensureGroupMeta())) return
    if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
    const parts = argText.replace(/^crear\s+/i, '').split('|').map(x => x.trim()).filter(Boolean)
    if (parts.length < 3) { await sendText(sock, from, 'Ejemplo: /apuesta crear Quien gana? | rojo | azul', [], 'apuesta'); return }
    state.bets.active = { question: parts[0], options: parts.slice(1).map(x => x.toLowerCase()), bets: {}, pot: 0, createdBy: sender, ts: Date.now() }
    saveGroupState()
    await sendGif(sock, from, 'apuesta', `Apuesta creada: *${parts[0]}*\nOpciones: ${parts.slice(1).join(', ')}\nUsa /apostar [karma] [opcion]`, [])
    return
  }
  if (!state.bets.active) { await sendText(sock, from, 'No hay apuesta activa. Admin: /apuesta crear pregunta | opcion1 | opcion2', [], 'apuesta'); return }
  const bet = state.bets.active
  await sendGif(sock, from, 'apuesta', `*Apuesta activa*\n${bet.question}\nOpciones: ${bet.options.join(', ')}\nPozo: ${bet.pot} karma\nUsa /apostar [cantidad] [opcion]`, [])
  return
}

if (comando === 'apostar') {
  if (!isGroup) return
  const bet = getGroupState(from).bets.active
  const amount = Math.max(1, Number(args[0]) || 0)
  const option = (args[1] || '').toLowerCase()
  if (!bet) { await sendText(sock, from, 'No hay apuesta activa.', [], 'apostar'); return }
  if (!amount || !bet.options.includes(option)) { await sendText(sock, from, `Uso: /apostar [karma] [opcion]\nOpciones: ${bet.options.join(', ')}`, [], 'apostar'); return }
  if (getKarma(from, sender) < amount) { await sendText(sock, from, 'No tienes suficiente karma para apostar eso.', [], 'apostar'); return }
  addKarma(from, sender, -amount)
  const key = safeNormalizeJid(sender)
  bet.bets[key] = bet.bets[key] || { option, amount: 0 }
  bet.bets[key].option = option
  bet.bets[key].amount += amount
  bet.pot += amount
  saveGroupState()
  await sendText(sock, from, `Apuesta registrada: @${senderNumber} puso ${amount} karma a *${option}*. Pozo: ${bet.pot}.`, [sender], 'apostar')
  return
}

if (comando === 'cerrarapuesta') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const state = getGroupState(from)
  const bet = state.bets.active
  const winner = (args[0] || '').toLowerCase()
  if (!bet) { await sendText(sock, from, 'No hay apuesta activa.', [], 'cerrarapuesta'); return }
  if (!bet.options.includes(winner)) { await sendText(sock, from, `Indica opcion ganadora: ${bet.options.join(', ')}`, [], 'cerrarapuesta'); return }
  const winners = Object.entries(bet.bets).filter(([, b]) => b.option === winner)
  const totalWinnerStake = winners.reduce((a, [, b]) => a + b.amount, 0)
  const mentions = winners.map(([jid]) => jid)
  let lines = []
  if (winners.length && totalWinnerStake) {
    for (const [jid, b] of winners) {
      const prize = Math.max(1, Math.floor((b.amount / totalWinnerStake) * bet.pot))
      addKarma(from, jid, prize)
      lines.push(`@${dn(jid)} gana ${prize} karma`)
    }
  } else {
    lines = ['Nadie gano. El pozo se lo queda el caos.']
  }
  state.bets.history.unshift({ ...bet, winner, closedAt: Date.now() })
  state.bets.history = state.bets.history.slice(0, 20)
  state.bets.active = null
  saveGroupState()
  await sendGif(sock, from, 'cerrarapuesta', `Apuesta cerrada. Gano: *${winner}*\n\n${lines.join('\n')}`, mentions)
  return
}

if (comando === 'transcribir') {
  try {
    const audio = await quotedAudioBuffer(content)
    if (!audio) { await sendText(sock, from, 'Responde un audio con /transcribir.', [], 'transcribir'); return }
    const result = await transcribeAudio(audio.buffer, audio.mime)
    await sendGif(sock, from, 'transcribir', result ? `*Transcripcion:*\n\n${result}` : 'No pude transcribir ese audio.', [])
  } catch (e) {
    await sendText(sock, from, `No pude transcribir: ${e.message}`, [], 'transcribir')
  }
  return
}

if (comando === 'efectovoz') {
  const effect = (args[0] || 'robot').toLowerCase()
  if (!['grave','agudo','robot','eco','rapido','lento'].includes(effect)) {
    await sendText(sock, from, 'Efectos: grave, agudo, robot, eco, rapido, lento. Responde un audio con /efectovoz robot.', [], 'efectovoz')
    return
  }
  try {
    const audio = await quotedAudioBuffer(content)
    if (!audio) { await sendText(sock, from, 'Responde un audio con /efectovoz [efecto].', [], 'efectovoz'); return }
    const input = path.join(os.tmpdir(), `voice_in_${Date.now()}.ogg`)
    const output = path.join(os.tmpdir(), `voice_fx_${Date.now()}.ogg`)
    await fs.writeFile(input, audio.buffer)
    await new Promise((resolve, reject) => {
      const ff = spawn(ffmpegPath, ffmpegArgsForVoiceEffect(effect, input, output), { windowsHide: true })
      const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('timeout ffmpeg')) }, 30000)
      ff.on('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}`)) })
      ff.on('error', reject)
    })
    const out = await fs.readFile(output)
    await sock.sendMessage(from, { audio: out, mimetype: 'audio/ogg; codecs=opus', ptt: true }, sendOptions())
    fs.unlink(input).catch(() => {})
    fs.unlink(output).catch(() => {})
  } catch (e) {
    await sendText(sock, from, `No pude aplicar el efecto: ${e.message}`, [], 'efectovoz')
  }
  return
}

if (comando === 'encuesta') {
  const parts = argText.split('|').map(x => x.trim()).filter(Boolean)
  if (parts.length < 3) {
    await sendText(sock, from, 'Ejemplo: /encuesta Que comemos? | pizza | hamburguesa | nada', [], 'encuesta')
    return
  }
  await sock.sendMessage(from, {
    poll: { name: parts[0], values: parts.slice(1, 13), selectableCount: 1 }
  }, sendOptions())
  return
}

if (comando === 'backupgrupo') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const state = getGroupState(from)
  const action = (args[0] || 'crear').toLowerCase()
  if (action === 'listar') {
    const lines = state.backups.length ? state.backups.map((b, i) => `${i + 1}. ${new Date(b.ts).toLocaleString()} - ${b.subject}`).join('\n') : 'No hay backups.'
    await sendText(sock, from, `*Backups del grupo*\n\n${lines}`, [], 'backupgrupo')
    return
  }
  if (action === 'restaurar') {
    const backup = state.backups[Number(args[1] || 1) - 1]
    if (!backup) { await sendText(sock, from, 'No existe ese backup. Usa /backupgrupo listar.', [], 'backupgrupo'); return }
    getGroupState(from).settings = { ...getGroupState(from).settings, ...backup.settings }
    saveGroupState()
    await sendText(sock, from, 'Configuracion del bot restaurada desde backup.', [], 'backupgrupo')
    return
  }
  state.backups.unshift({
    ts: Date.now(),
    subject: meta.subject || from,
    desc: meta.desc || '',
    announce: meta.announce,
    restrict: meta.restrict,
    settings: { ...getGroupSettings(from) },
    participants: meta.participants?.length || 0,
  })
  state.backups = state.backups.slice(0, 10)
  saveGroupState()
  await sendText(sock, from, `Backup creado: ${meta.subject || 'grupo'} (${state.backups[0].participants} miembros).`, [], 'backupgrupo')
  return
}

if (comando === 'narrador') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const val = (args[0]||'').toLowerCase()
  if (!['on','off'].includes(val)) {
    await sendText(sock, from, `Narrador anime está: ${CONFIG.narratorEnabled.get(from) ? 'ON 🔥' : 'OFF 😌'}\nUsa /narrador on/off`, [], 'narrador')
    return
  }
  CONFIG.narratorEnabled.set(from, val === 'on')
  await sendGif(sock, from, 'narrador',
    val === 'on'
      ? '📖 *¡MODO NARRADOR ANIME ACTIVADO, HIJOS DE PUTA!* 📖\n\nEl gran narrador del caos ha despertado. A partir de ahora cada pendejada que hagan en este grupo será narrada con drama épico, humillación incluida y sin piedad. Que comience el espectáculo 😈'
      : '📖 *MODO NARRADOR Anime DESACTIVADO.*\n\nEl narrador se retiró a beber y a olvidar las idioteces que vio aquí. El chat vuelve a ser el circo de siempre sin comentarios épicos... por ahora 😏'
  )
  return
}
            // ── JUEZ ON/OFF ───────────────────────────────
            if (comando === 'juez') {
  if (!isGroup || !(await ensureGroupMeta())) return
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const val = (args[0]||'').toLowerCase()
  if (!['on','off'].includes(val)) {
    await sendText(sock, from, `Juez del grupo está: ${CONFIG.judgeEnabled.get(from) ? 'ON 🔥' : 'OFF 😌'}\nUsa /juez on/off`, [], 'juez')
    return
  }
  CONFIG.judgeEnabled.set(from, val === 'on')
  await sendGif(sock, from, 'juez',
    val === 'on'
      ? '⚖️ *¡MODO JUEZ ACTIVADO, HIJOS DE PUTA!* ⚖️\nEl tribunal del infierno ha abierto sesión. Cada mensaje será juzgado sin piedad, sin anestesia y con posible destrozo emocional. Cuidado con lo que escriben 😈'
      : '⚖️ *MODO JUEZ DESACTIVADO.*\nEl juez se fue a emborracharse. Por ahora pueden seguir diciendo pendejadas sin consecuencias... Disfruten su libertad mientras dure 😏'
  )
  return
}

            // ── TEXTO A STICKER ───────────────────────────────────────
if (comando === 'texto') {
  if (!argText) {
    await sendText(sock, from, 'Ejemplo: /texto hola mundo\nEscribe lo que quieras y te lo convierto en sticker 😏', [], 'texto')
    return
  }
  try {
    const sticker = await createCustomTextSticker(argText)
    await sock.sendMessage(from, { sticker }, sendOptions())
  } catch (e) {
    console.log('Error sticker texto:', e.message)
    await sendText(sock, from, 'No pude crear el sticker 😭 intenta con un texto más corto.', [], 'texto')
  }
  return
}
// ── COGER ─────────────────────────────────────────────────
if (comando === 'coger') {
  if (!target) {
    await sendText(sock, from, 'Ejemplo: /coger @usuario 😏', [], 'coger')
    return
  }
  
  const frases = [
    `@${senderNumber} cogió a @${targetNumber} tan salvajemente que le reventó el culo y lo dejó sangrando como puta de esquina 🩸🥵`,
    `@${senderNumber} le metió a @${targetNumber} sin vaselina, sin piedad y con odio puro como la perra barata que es 😈`,
    `El bot registra: @${senderNumber} está destruyendo el culo de @${targetNumber} mientras llora y suplica como maricón`,
      `El bot registra: @${senderNumber} tiene la verga tan grande que @${targetNumber} no para de rogarle que le parta el culo`,
      `El bot registra: @${senderNumber} esta detonando tan duro a @${targetNumber} que no para de gritar pero a la vez suplica que le de mas`,
    `@${senderNumber} agarró a @${targetNumber} por el cuello y lo/la está cogiendo como animal rabioso en celo 🐕`,
    `@${senderNumber} le dio una cogida tan brutal a @${targetNumber} que mañana va a mear sangre y caminar como inválido 💀`,
    `Sistema alerta máxima: @${senderNumber} está violando sin piedad a @${targetNumber} y lo está disfrutando como psicópata 🔥`,
    `@${senderNumber} cogió a @${targetNumber} tan cabrón que hasta su puta madre sentiría asco si lo viera 🐷`,
    `@${targetNumber} ya es oficialmente la puta rota de @${senderNumber}. Que alguien llame a su papá para que vea esta vergüenza`,
    `@${senderNumber} le metió tan profundo y salvaje a @${targetNumber} que le va a quedar el culo como manga ancha pa' siempre`,
    `El chat es testigo de cómo @${senderNumber} está partiendo en dos a @${targetNumber} como si fuera un trapo usado 😭`,
    `@${senderNumber} está cogiendo a @${targetNumber} con tanta rabia que parece que quiere matarlo mientras lo folla`,
    `Dato asqueroso nivel dios: @${senderNumber} le está dando a @${targetNumber} una cogida que ni las gallinas del barrio aguantarían`,
    `@${senderNumber} agarró a @${targetNumber} por el pelo y lo/la trató como puta de zoológico, puro salvajismo 🐺`,
    `@${senderNumber} cogió a @${targetNumber} tan rico y brutal que ahora es su esclavo sexual personal y lo sabe 🫦`,
    `El bot detecta: @${senderNumber} está rompiendo a @${targetNumber} por dentro mientras le dice "llora más, maricón"`,
    `@${senderNumber} le dio una cogida tan degenerada a @${targetNumber} que debería grabarse y venderse como porno gore`,
    `@${targetNumber} ya no es persona, es el agujero personal de @${senderNumber}. Su familia lo repudia desde hoy`,
    `@${senderNumber} está cogiendo a @${targetNumber} con tanta fuerza que parece que quiere preñarlo/preñarla a la fuerza`,
    `@${senderNumber} le metió tan salvaje a @${targetNumber} que su papá se arrepiente todos los días de no haberlo abortado`,
    `Cogida nivel demonio: @${senderNumber} destruyó a @${targetNumber} tan duro que debería estar en la cárcel por violencia sexual`,
  ]

  const msg2 = pickFresh(frases, `coger:${sender}`, recentBotReplies, 5)
  await sendGif(sock, from, 'hug', msg2, [sender, target].filter(Boolean))

  // 🆕 RESULTADO RANDOM DE HIJOS
  // 60% sin hijos · 25% 1 hijo · 10% 2 hijos · 4% 3 hijos · 1% gemelos sorpresa
  const roll = Math.random()
  let hijos = 0
  let resultadoMsg = ''
  if (roll < 0.60) {
    const sinHijos = [
      `🛡️ Pero salieron a tiempo y *no quedaron hijos*. La suerte estuvo de su lado.`,
      `💊 Anticonceptivo ganó la batalla. *Cero hijos esta vez*.`,
      `🍀 Y se salvaron. *Sin hijos en esta ronda*.`,
      `⚠️ Por suerte usaron protección. *No hubo hijos*.`,
      `🎯 Fallaron en la diana. *Esta vez sin descendencia*.`,
    ]
    resultadoMsg = pick(sinHijos)
  } else if (roll < 0.85) {
    hijos = 1
    resultadoMsg = `👶 Y de ese encuentro nació *1 hijo*. La familia crece.`
  } else if (roll < 0.95) {
    hijos = 2
    resultadoMsg = `👶👶 ¡Salieron *2 hijos* de esa cogida! Mellizos sin previo aviso.`
  } else if (roll < 0.99) {
    hijos = 3
    resultadoMsg = `👶👶👶 Locura: *3 hijos* de una vez. Trillizos. Que Dios los ayude.`
  } else {
    hijos = 5
    resultadoMsg = `👶👶👶👶👶 *5 HIJOS*. Quintillizos. Esto es ciencia ficción 🤯`
  }

  if (hijos > 0) {
    try {
      const senderP = getUserProfile(sender)
      const targetP = getUserProfile(target)
      if (!Array.isArray(senderP.children)) senderP.children = []
      if (!Array.isArray(targetP.children)) targetP.children = []
      for (let i = 0; i < hijos; i++) {
        const childRecord = { id: `${Date.now()}_${Math.random().toString(36).slice(2,6)}`, parent1: sender.split('@')[0], parent2: target.split('@')[0], bornAt: Date.now() }
        senderP.children.push(childRecord)
        targetP.children.push(childRecord)
      }
      await saveUserMemory()
    } catch (e) { console.log('Error guardando hijos:', e.message) }
  }

  await sock.sendMessage(from, { text: resultadoMsg, mentions: [sender, target].filter(Boolean) }, sendOptions()).catch(() => {})
  return
}

if (comando === 'voz') {
  if (!argText) {
    await sendText(sock, from, 'Ejemplo: /voz hola cómo están todos 😏', [], 'ping')
    return
  }
  const audioBuffer = await textToSpeech(argText)
  if (audioBuffer) {
    await sock.sendMessage(from, {
      audio: audioBuffer,
   mimetype: 'audio/ogg; codecs=opus',
      ptt: true
    }, sendOptions())
  } else {
    await sendText(sock, from, 'No pude generar el audio 😭 intenta de nuevo', [], 'ping')
  }
  return
}

if (comando === 'video') {
  if (!argText) {
    await sendText(sock, from, 'Ejemplo: /video hola soy botsito 😏', [], 'ping')
    return
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-video-'))
  const outputVideo = path.join(tmpDir, 'output.mp4')

  try {
    const lines = argText.slice(0, 80).match(/.{1,25}/g) || [argText]
    const totalFrames = 72 // 3 segundos a 24fps

    for (let i = 0; i < totalFrames; i++) {
      const t = i / totalFrames
      const pulse = 0.85 + Math.sin(i * 0.25) * 0.15

      // Estrellas generadas determinísticamente
      let stars = ''
      for (let s = 0; s < 120; s++) {
        const sx = (Math.sin(s * 123.7 + i * 0.15) * 256 + 256 + Math.cos(s * 77.3) * 100) % 512
        const sy = (Math.cos(s * 89.1 + i * 0.1) * 256 + 256 + Math.sin(s * 55.9) * 100) % 512
        const sb = (0.4 + 0.6 * Math.abs(Math.sin(i * 0.15 + s))).toFixed(2)
        const sr = s % 20 === 0 ? 2.5 : 0.9
        stars += `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${sr}" fill="rgba(255,255,255,${sb})"/>`
      }

      // Nebulosa que se mueve
      const nx = 256 + Math.sin(i * 0.08) * 60
      const ny = 256 + Math.cos(i * 0.06) * 40
      const na = (0.18 + 0.08 * Math.sin(i * 0.12)).toFixed(3)

      // Texto con glow
      const safeText = (t) => t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      const textEls = lines.map((line, idx) =>
        `<text x="256" y="${210 + idx * 55}" text-anchor="middle"
          font-family="Arial,sans-serif" font-weight="900" font-size="44"
          fill="white" filter="url(#glow)">${safeText(line)}</text>`
      ).join('')

      const svg = `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="bg" cx="50%" cy="50%" r="70%">
            <stop offset="0%" stop-color="#0d0030"/>
            <stop offset="100%" stop-color="#000000"/>
          </radialGradient>
          <radialGradient id="nebula" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="rgba(120,60,255,${na})"/>
            <stop offset="50%" stop-color="rgba(60,0,180,0.06)"/>
            <stop offset="100%" stop-color="rgba(0,0,0,0)"/>
          </radialGradient>
          <filter id="glow">
            <feGaussianBlur stdDeviation="4" result="blur"/>
            <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
        <rect width="512" height="512" fill="url(#bg)"/>
        ${stars}
        <ellipse cx="${nx}" cy="${ny}" rx="160" ry="120" fill="url(#nebula)"/>
        <text x="256" y="120" text-anchor="middle"
          font-family="Arial,sans-serif" font-weight="900" font-size="28"
          fill="rgba(180,140,255,${(0.6 + 0.3 * Math.sin(i * 0.2)).toFixed(2)})"
          letter-spacing="8">BOTSITO</text>
        ${textEls}
        <text x="256" y="470" text-anchor="middle"
          font-family="monospace" font-size="18"
          fill="rgba(180,140,255,0.5)">${new Date().toLocaleDateString()}</text>
      </svg>`

      const framePng = await sharp(Buffer.from(svg)).png().toBuffer()
      await fs.writeFile(path.join(tmpDir, `frame-${String(i).padStart(3,'0')}.png`), framePng)
    }

    await new Promise((resolve, reject) => {
      const ff = spawn(ffmpegPath, [
        '-y', '-framerate', '24',
        '-i', path.join(tmpDir, 'frame-%03d.png'),
        '-movflags', '+faststart',
        '-c:v', 'libx264', '-preset', 'veryfast',
        '-profile:v', 'baseline', '-level', '3.0',
        '-pix_fmt', 'yuv420p', '-vf', 'scale=512:512',
        '-an', '-f', 'mp4', outputVideo
      ], { windowsHide: true })
      let stderr = ''
      const timer = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('timeout')) }, 45000)
      ff.stderr.on('data', c => { stderr += c.toString() })
      ff.on('error', e => { clearTimeout(timer); reject(e) })
      ff.on('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`ffmpeg exit ${code}\n${stderr}`)) })
    })

    const videoBuffer = await fs.readFile(outputVideo)
    await sock.sendMessage(from, {
      video: videoBuffer,
      mimetype: 'video/mp4',
      caption: `🌌 ${argText}`
    }, sendOptions())

  } catch (e) {
    console.log('Error generando video:', e.message)
    await sendText(sock, from, 'No pude generar el video 😭 intenta de nuevo', [], 'ping')
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
  }
  return
}
            if (comando === 'testgif') {
              await sendGif(sock, from, 'testgif', 'Prueba de GIF: si esto se mueve, el sistema funciona. Si no, culpa al WiFi 😏')
              return
            }

            // ── OWNER ONLY ────────────────────────────────────────────
const ownerOnlyCommands = new Set(['rapido','animado','debugadmin','broadcast','botoff','boton'])


if (ownerOnlyCommands.has(comando) && !isOwner) {
  await sock.sendMessage(from, {
    text: `🔒 Ese comando es solo para el propietario del bot.`
  }, sendOptions())
  return
}

            if (comando === 'rapido') {
              CONFIG.fastMode = true
              await sendText(sock, from, 'Modo rápido activado. Respondo en texto. Menos arte, más velocidad 😌')
              return
            }

            if (comando === 'animado') {
              CONFIG.fastMode = false
              await sock.sendMessage(from, { text: 'Modo animado activado. Tarda más pero el arte vale la pena 🔥' }, sendOptions())
              return
            }

            if (comando === 'broadcast' && isOwner) {
  if (!argText) {
    await sock.sendMessage(from, { text: 'Uso: /broadcast [mensaje]' }, sendOptions())
    return
  }
  let enviados = 0
  for (const jid of CONFIG.allowedGroupJids) {
    try {
      await sock.sendMessage(jid, { text: `📢 **\n\n${argText}` })
      enviados++
      await delay(3000 + Math.random() * 2000) // 3-5s entre envíos para no parecer spam
    } catch {}
  }
  await sock.sendMessage(from, { text: `✅ Broadcast enviado a ${enviados} grupos.` }, sendOptions())
  return
}

if (comando === 'botoff' && isOwner) {
  botDisabled = true
  await sock.sendMessage(from, {
    text: `🔴 *Bot desactivado* en todos los grupos.\nUsa /boton para reactivar.`
  }, sendOptions())
  return
}

if (comando === 'boton' && isOwner) {
  botDisabled = false
  await sock.sendMessage(from, {
    text: `🟢 *Bot reactivado* en todos los grupos.`
  }, sendOptions())
  return
}

            if (comando === 'info') {
              if (!isGroup || !(await ensureGroupMeta())) {
                await sendText(sock, from, 'Ese comando solo funciona en grupos.', [], 'info')
                return
              }
              await sendGif(sock, from, 'info',
                `*Info del grupo*\n\n` +
                `Nombre: ${meta.subject}\n` +
                `Miembros: ${meta.participants.length}\n` +
                `Admins: ${meta.participants.filter(isParticipantAdmin).length}\n` +
                `Modo: ${meta.announce ? 'solo admins' : 'abierto'}\n` +
                `Narrador: ${CONFIG.narratorEnabled.get(from) ? 'ON 📖' : 'OFF'}\n` +
                `Juez: ${CONFIG.judgeEnabled.get(from) ? 'ON ⚖️' : 'OFF'}\n` +
                `Modo +18: ${getGroupSettings(from).adult ? 'ON 🔞' : 'OFF'}`
              )
              return
            }

            if (comando === 'debugadmin') {
              if (!isGroup || !(await ensureGroupMeta())) {
                await sendText(sock, from, '🔧 Este comando solo funciona en grupos.', [], 'debugadmin')
                return
              }
              const botJids = getBotJids(sock, state)
              const botParticipant = findParticipantByAny(meta, botJids)
              const cuerpo =
`🔧 *DEBUG DE PERMISOS*

📛 *Grupo:* ${meta.subject || 'Sin nombre'}

👤 *Tú (@${dn(sender)}):*
   • Eres admin: ${isAdmin ? '✅ SÍ' : '❌ NO'}

🤖 *El bot:*
   • Es admin: ${isBotAdmin ? '✅ SÍ' : '❌ NO'}
   • Encontrado en participantes: ${botParticipant ? '✅ SÍ' : '❌ NO'}

🆔 *IDs internos (técnicos):*
   • Bot: ${botJids.slice(0,2).join(', ')}
   • Bot rol: ${botParticipant?.admin || 'sin rol'}

_Si el bot debería ser admin pero dice NO, retírale y agrégale el rol de nuevo desde WhatsApp._`
              await sendText(sock, from, cuerpo, [], 'debugadmin')
              return
            }

            if (comando === 'chatid') {
              const tipo = isGroup ? 'Grupo' : 'Chat privado'
              const nombreGrupo = isGroup ? (meta?.subject || groupMetaCache.get(from)?.meta?.subject || 'Sin nombre') : null
              const cuerpo =
`🆔 *INFO DEL CHAT*

📍 *Tipo:* ${tipo}
${nombreGrupo ? `📛 *Nombre:* ${nombreGrupo}\n` : ''}👤 *Tu número:* @${dn(sender)}

🆔 *IDs técnicos:*
   • Chat: \`${from}\`
   • Tu JID: \`${sender}\`

_Útil para reportes técnicos o debug._`
              await sendText(sock, from, cuerpo, [sender], 'chatid')
              return
            }


            if (comando === 'diaggrupo') {
              if (!isGroup || !(await ensureGroupMeta())) {
                await sendText(sock, from, '📊 Este comando solo funciona en grupos.', [], 'diaggrupo')
                return
              }
              const s = getGroupSettings(from)
              const gstate = getGroupState(from)
              const onOff = (b) => b ? '🟢 ON' : '🔴 OFF'

              const totalParticipantes = meta.participants?.length || 0
              const totalAdmins = meta.participants?.filter(p => p.admin === 'admin' || p.admin === 'superadmin').length || 0
              const yoSoyAdmin = isAdmin ? 'Sí ✅' : 'No ❌'
              const botEsAdmin = isBotAdmin ? 'Sí ✅' : 'No ❌'
              const autorizado = gstate.authorized ? 'Sí ✅' : 'No ❌'
              const cerrado = meta.announce ? '🔒 Cerrado (solo admins escriben)' : '🔓 Abierto'

              const cuerpo =
`📊 *DIAGNÓSTICO DEL GRUPO*

📛 *Nombre:* ${meta.subject || 'Sin nombre'}
${meta.desc ? `📝 *Descripción:* ${meta.desc.slice(0, 100)}${meta.desc.length > 100 ? '...' : ''}\n` : ''}👥 *Miembros:* ${totalParticipantes} (${totalAdmins} admin)
🚪 *Estado:* ${cerrado}

🤖 *DEL BOT:*
• Autorizado: ${autorizado}
• Bot es admin: ${botEsAdmin}
• Tú eres admin: ${yoSoyAdmin}

⚙️ *MODOS ACTIVOS:*
• Modo +18: ${onOff(s.adult)}
• Narrador: ${onOff(CONFIG.narratorEnabled.get(from))}
• Juez: ${onOff(CONFIG.judgeEnabled.get(from))}
• God mode (IA): ${onOff(s.godmode)}
• Anti-aburrimiento: ${onOff(s.antiBoredom)} ${s.antiBoredom ? `(${s.boredomMinutes}min)` : ''}
• Drama detector: ${onOff(s.dramaDetector)}
• Anti-delete: ${onOff(s.antiDelete)}
• Eventos semanales: ${onOff(s.weeklyEventsEnabled)}
• GIFs en comandos: ${onOff(!s.gifsDisabled)}
• Bot apagado aquí: ${s.botDisabledHere ? '🔴 SÍ' : '🟢 NO'}
• Personalidad: *${s.personality || 'toxico'}*

🛡️ *MODERACIÓN:*
• Antilink: ${onOff(s.antilink)}
• Antiflood: ${onOff(s.antiflood?.enabled)} ${s.antiflood?.enabled ? `(max ${s.antiflood.max}/${Math.round((s.antiflood.windowMs||8000)/1000)}s)` : ''}
• Antibinarios: ${onOff(s.antitroyanos)}
• Modo lento: ${s.slowModeSeconds > 0 ? `🟢 ${s.slowModeSeconds}s` : '🔴 OFF'}
• Comandos bloqueados: ${onOff(s.commandsLocked)}

🎉 *EVENTO ACTIVO:*
${gstate.weeklyEvent ? `• ${gstate.weeklyEvent.label} (semana ${gstate.weeklyEvent.week})` : '• Ninguno'}

⚖️ *TEMPBANS:* ${Object.keys(gstate.tempBans || {}).length}
💾 *BACKUPS:* ${(gstate.backups || []).length}`

              await sendText(sock, from, cuerpo, [], 'diaggrupo')
              return
            }

  

            // ── COMANDOS ANIME ─────────────────────────────
            const animeCommands = {
      besar: [
        `@${senderNumber} le metió la lengua hasta la garganta a @${targetNumber} como si fuera una puta barata de motel 🔥`,
        `@${senderNumber} besó a @${targetNumber} tan asquerosamente que hasta las putas del barrio sintieron envidia 😈`,
        `El bot registra: @${senderNumber} le comió la boca a @${targetNumber} como un perro en celo. Ya huele a semen 🐕`,
        `@${senderNumber} le dio un beso con baba y todo a @${targetNumber}. Su mamá lo está viendo y se quiere morir de vergüenza`,
        `Dato asqueroso: @${senderNumber} besó a @${targetNumber} tan sucio que ahora tiene gusto a culo sin limpiar 🥵`,
        `@${senderNumber} besó a @${targetNumber} con tanta fuerza que parece que le estaba cobrando una mamada pendiente 😏`,
        `El sistema detecta: @${senderNumber} le metió la lengua a @${targetNumber} como si estuviera practicando para chupar verga de burro`,
        `@${senderNumber} besó tan degeneradamente a @${targetNumber} que el chat entero quiere vomitar y reportarlos`,
        `@${senderNumber} le robó la saliva a @${targetNumber} como un violador en el parque. Ahora son oficialmente putos públicos`,
        `Besazo de cloaca: @${senderNumber} besó a @${targetNumber} tan feo que hasta su papá se arrepiente de haberlo parido`,
        `@${senderNumber} le comió la boca a @${targetNumber} con tanto deseo que parece que quiere cogérselo delante de todo el grupo 🐷`,
        `El bot confirma: @${senderNumber} besó a @${targetNumber} como si fuera su puta personal. Que alguien los linche ya`,
        `@${senderNumber} le dio un beso baboso y asqueroso a @${targetNumber}. Su familia ya los está repudiando por maricones`,
        `Besó tan sucio y degenerado que @${senderNumber} le dejó marcas de dientes a @${targetNumber}. Puro asco con patas`,
        `@${senderNumber} besó a @${targetNumber} como si estuviera practicando zoofilia con humanos. El nivel de depravación es máximo`,
    ],

    abrazar: [
        `@${senderNumber} abrazó a @${targetNumber} tan fuerte que parecía que quería violarlo/violarla ahí mismo 😈`,
        `@${senderNumber} le dio a @${targetNumber} un abrazo de esos que terminan con la verga adentro 🔥`,
        `El bot registra: @${senderNumber} abrazó a @${targetNumber} oliéndole el cuello como perro en celo 🐕`,
        `@${senderNumber} abrazó a @${targetNumber} con tanta intención que hasta su puta madre se avergonzó desde la casa`,
        `Sistema alerta: @${senderNumber} está abrazando a @${targetNumber} pensando en cómo le va a romper el culo después`,
        `@${senderNumber} abrazó a @${targetNumber} demasiado pegado, ya se le sintió la verga chiquita 🥵`,
        `Ese abrazo de @${senderNumber} a @${targetNumber} no fue inocente, fue el precalentamiento pa' cogérselo/cogérsela`,
        `@${senderNumber} abrazó a @${targetNumber} como se abraza a una puta barata antes de follársela sin condón`,
        `El chat detecta: @${senderNumber} abrazó a @${targetNumber} con ganas de preñarlo/preñarla y luego abandonarlo`,
    ],

    golpear: [
        `@${senderNumber} le partió la madre a @${targetNumber} tan brutal que hasta su papá se alegra de que por fin lo humillen 💀`,
        `@${senderNumber} destruyó a @${targetNumber} tan cabrón que debería estar en la cárcel por violencia verbal`,
        `El sistema registra: @${senderNumber} le dio una golpiza tan baja a @${targetNumber} que merece suicidarse`,
        `@${senderNumber} masacró a @${targetNumber} tan duro que su familia ya está planeando el entierro del maricón`,
        `@${senderNumber} le metió un golpe tan salvaje a @${targetNumber} que ahora solo sirve pa' que los vagabundos lo violen`,
        `Golpe sin piedad: @${senderNumber} dejó a @${targetNumber} hecho mierda. Recomendación: que se cuelgue esta noche`,
        `@${senderNumber} humilló tan feo a @${targetNumber} que hasta las putas del barrio se están riendo de él`,
        `El bot confirma: @${senderNumber} le dio una paliza emocional a @${targetNumber}. Su mamá se arrepiente de haberlo parido`,
        `@${senderNumber} golpeó tan bajo a @${targetNumber} que este cornudo ya no tiene razón pa' seguir respirando 🪦`,
        `@${senderNumber} destrozó a @${targetNumber} con tanta maldad que el chat entero quiere verlo muerto en una zanja`,
    ],

       patear: [
        `@${senderNumber} le metió una patada en los huevos a @${targetNumber} tan fuerte que le reventó la verga chiquita 💀`,
        `@${senderNumber} pateó a @${targetNumber} como se merece ese maricón, directo a la cara. Que se suicide ya`,
        `Con odio puro, @${senderNumber} le dio una patada en la boca a @${targetNumber}. Su puta madre está llorando de vergüenza`,
        `@${senderNumber} pateó tan brutalmente a @${targetNumber} que ahora solo sirve pa' que los perros lo violen en el suelo`,
        `El bot registra: @${senderNumber} le rompió la cara a patadas a @${targetNumber}. Recomendación: que se cuelgue esta noche`,
        `@${senderNumber} mandó a @${targetNumber} al hospital con una patada en el culo. Este cornudo ya no tiene dignidad`,
        `Patada asesina de @${senderNumber} a @${targetNumber}. Su familia se alegra de que por fin alguien lo trate como la mierda que es`,
        `@${senderNumber} le dio una patada tan salvaje a @${targetNumber} que le sacó los dientes. Pura basura humana`,
        `Movimiento de hijo de puta: @${senderNumber} pateó a @${targetNumber} hasta que quedó tirado como el perro que es 🐕`,
    ],

    acariciar: [
        `@${senderNumber} acarició a @${targetNumber} pero todos sabemos que quería meterle los dedos por el culo 😈`,
        `El bot detecta: @${senderNumber} está acariciando a @${targetNumber} con ganas de violarlo/violarla lentamente 🥵`,
        `@${senderNumber} le acarició el pelo a @${targetNumber} pensando en cómo le va a comer el culo después 🔥`,
        `Caricias registradas: @${senderNumber} tocando a @${targetNumber} como si fuera su puta personal de motel`,
        `@${senderNumber} acarició a @${targetNumber} tan pervertido que hasta su mamá se está arrepintiendo de haberlo parido`,
        `El sistema confirma: @${senderNumber} acaricia a @${targetNumber} con intenciones de zoofilia humana. Nivel asqueroso máximo 🐷`,
        `@${senderNumber} le pasó la mano a @${targetNumber} pero en su cabeza ya lo estaba cogiendo contra la pared`,
        `Caricias degeneradas de @${senderNumber} a @${targetNumber}. El chat entero sabe que esto termina en violación`,
        `@${senderNumber} acarició a @${targetNumber} como se acaricia a una perra en celo antes de montarla 😏`,
    ],

       morder: [
        `@${senderNumber} mordió a @${targetNumber} como un perro en celo, dejándole marca de puto en el cuello 🐕`,
        `El bot registra: @${senderNumber} le dio una mordida salvaje a @${targetNumber} mientras pensaba en cogérselo/cogérsela 😈`,
        `@${senderNumber} mordió el cuello de @${targetNumber} tan fuerte que parecía que quería chuparle la sangre como vampiro degenerado`,
        `@${senderNumber} le dejó los dientes marcados a @${targetNumber}. Ahora todo el mundo sabe que es su puta personal`,
        `Mordida asquerosa nivel máximo: @${senderNumber} mordió a @${targetNumber} con ganas de violarlo después 🔥`,
        `@${senderNumber} mordió a @${targetNumber} como si estuviera practicando para comerse un culo sucio 🥵`,
        `El sistema detecta: @${senderNumber} mordió a @${targetNumber} pensando en su mamá puta. Nivel depravado alto`,
        `@${senderNumber} le clavó los dientes a @${targetNumber} tan cabrón que merece que lo linchen por degenerado`,
        `Mordida de zoofílico: @${senderNumber} sobre @${targetNumber}. Ya casi lo estaba marcando como perra en celo`,
    ],

    picar: [
        `@${senderNumber} está picando a @${targetNumber} como si quisiera que termine en una violación grupal en el chat 😏`,
        `El bot confirma: @${senderNumber} le está picando a @${targetNumber} con ganas de que se ponga cachondo y se deje coger`,
        `@${senderNumber} picando a @${targetNumber} tan sucio que ya parece que le está pidiendo que le chupe la verga en privado`,
        `Sistema alerta: @${senderNumber} lleva rato picando a @${targetNumber} porque en el fondo quiere montárselo como perro`,
        `@${senderNumber} molestó tanto a @${targetNumber} que ya es bullying sexual disfrazado. Su mamá se está avergonzando`,
        `El chat detecta que @${senderNumber} pica a @${targetNumber} con intenciones de dejarlo hecho una puta llorando`,
        `@${senderNumber} picando a @${targetNumber} como se pica a una perra antes de follársela sin piedad 🐷`,
        `Picando con odio y lujuria: @${senderNumber} sobre @${targetNumber}. Esto termina en llanto o en semen, no hay otra opción`,
        `@${senderNumber} le está buscando el punto débil a @${targetNumber} pa' después humillarlo mientras lo coge 🔥`,
        `El bot registra: @${senderNumber} pica a @${targetNumber} porque quiere verlo roto y suplicando como la marica que es`,
    ],

       chocar: [
        `@${senderNumber} chocó a @${targetNumber} pero todos sabemos que quería chocar la verga contra su culo 😈`,
        `El bot registra: ese choque de @${senderNumber} y @${targetNumber} parecía más bien que se estaban cogiendo por encima de la ropa 🔥`,
        `@${senderNumber} chocó manos con @${targetNumber} como si en realidad quisiera metérsela ahí mismo 🐕`,
        `Choque registrado: @${senderNumber} y @${targetNumber} generando tanta tensión sexual que hasta las putas del barrio se mojaron 👀`,
        `@${senderNumber} chocó a @${targetNumber} con tanta fuerza que parecía que estaba practicando cómo lo iba a partir en cuatro`,
        `Ese "choque" de @${senderNumber} hacia @${targetNumber} fue solo la excusa pa' tocarle la verga disimuladamente 😏`,
        `@${senderNumber} chocó con @${targetNumber} como perro en celo. El chat entero sabe que quieren follar`,
        `Choque degenerado: @${senderNumber} y @${targetNumber}. Su mamá los está viendo y quiere morirse de vergüenza`,
    ],

    aplaudir: [
        `@${senderNumber} aplaudió a @${targetNumber} como si estuviera celebrando que aún no se ha suicidado este maricón 👀`,
        `El bot registra: @${senderNumber} aplaudiendo a @${targetNumber} con cara de "qué pena que no te murieras" 😏`,
        `@${senderNumber} aplaudió tan falso a @${targetNumber} que hasta su puta madre sintió la burla desde lejos`,
        `Aplausos sarcásticos de @${senderNumber} a @${targetNumber}. Celebrando que sigue respirando siendo un completo fracaso`,
        `@${senderNumber} hizo un show de aplausos a @${targetNumber} como quien celebra a un payaso con verga chiquita 🔥`,
        `El sistema detecta: @${senderNumber} aplaude a @${targetNumber} pensando "qué bueno que sigues siendo un cornudo de mierda"`,
        `@${senderNumber} aplaudió a @${targetNumber} como si estuviera diciendo "felicidades por seguir siendo una vergüenza familiar"`,
        `Ese aplauso de @${senderNumber} tenía más veneno que un velorio donde todos se alegran de que se murió el hijo de puta`,
        `@${senderNumber} aplaudiendo a @${targetNumber} como quien aplaude a un perro que aprendió a no cagarse dentro de la casa 🐕`,
        `Aplausos con odio puro: @${senderNumber} celebrando que @${targetNumber} sigue vivo siendo tan inútil y patético`,
    ],
                 regalar: [
        `@${senderNumber} le regaló algo a @${targetNumber}. Seguro quiere que se lo pague abriendo las patas después 🎁`,
        `El bot registra: @${senderNumber} activó modo "regalo de puto manipulador" hacia @${targetNumber} 😈`,
        `@${senderNumber} sorprendió a @${targetNumber} con un regalo. Mañana le va a cobrar con la verga 🐓`,
        `@${senderNumber} regaló algo a @${targetNumber}. Nadie regala gratis, este maricón quiere cogérselo/cogérsela`,
        `Regalo detectado: @${senderNumber} → @${targetNumber}. Esto termina en deuda sexual o en llanto 🥵`,
        `@${senderNumber} fue "generoso" con @${targetNumber}. Su mamá ya sabe que es pura manipulación pa' follar`,
        `El bot tomó nota: @${senderNumber} regaló algo. Mañana viene el "ahora déjame meterte la verga" 😭`,
        `@${senderNumber} le regaló mierda a @${targetNumber} pa' después usarlo como puta barata. Clásico de degenerado`,
    ],

    cafecito: [
        `@${senderNumber} invitó a @${targetNumber} a un "cafecito". Traducción real: vamos a coger como perros en un motel 😈`,
        `El sistema detecta: @${senderNumber} quiere "tomar café" con @${targetNumber}... claro, y yo me creo que no le va a comer el culo 🔥`,
        `@${senderNumber} propuso cafecito a @${targetNumber}. Nadie es tan pendejo pa' creer que solo van a hablar 🐕`,
        `Ese cafecito de @${senderNumber} y @${targetNumber} tiene más probabilidades de terminar en violación consentida que en café 😏`,
        `@${senderNumber} invitó a @${targetNumber} a café. El chat ya está apostando cuánto dura antes de que le meta la verga`,
        `Plan "cafecito" activado. Traducción: te quiero ver a solas pa' cogerte sin piedad 🫦`,
        `@${senderNumber} dijo "cafecito" pero el bot leyó "te voy a partir el culo en un motel de mala muerte" 😭`,
        `El famoso cafecito entre @${senderNumber} y @${targetNumber}. Su mamá ya está llorando porque sabe que van a follar como animales`,
        `@${senderNumber} invitó a @${targetNumber} a café. Esto no termina en café, termina con semen y arrepentimiento 🔥`,
        `Cafecito mi verga: @${senderNumber} solo quiere llevar a @${targetNumber} a un lugar oscuro pa' usarlo de puta`,
    ],
                 confesar: [
        `@${senderNumber} le confesó algo a @${targetNumber} tan pesado que debería haberlo llevado a la tumba 🪦`,
        `El sistema registra: @${senderNumber} soltó una bomba que va a joder la vida de @${targetNumber} para siempre 😈`,
        `@${senderNumber} confesó sus mierdas a @${targetNumber}. Ahora este cornudo carga con trauma ajeno`,
        `Confesión de mierda: @${senderNumber} le dijo algo a @${targetNumber} que hizo que su mamá quiera abortarlo retroactivamente`,
        `@${senderNumber} se puso "sincero" con @${targetNumber}. Error de maricón que termina en odio eterno o en suicidio`,
        `El bot guardó la confesión de @${senderNumber}. Si esto explota, va a haber sangre y lágrimas en el chat 💀`,
        `@${senderNumber} le confesó sus pecados a @${targetNumber}. La amistad murió, bienvenido al odio puro 🔥`,
        `@${senderNumber} soltó una confesión que @${targetNumber} no se merecía. Que se suicide quien tenga que hacerlo`,
        `Confesión tóxica de @${senderNumber} a @${targetNumber}. Su familia ya los repudia por ser tan degenerados`,
    ],

    duelo: [
        `@${senderNumber} retó a @${targetNumber} a duelo. El chat ya está apostando quién se va a suicidar primero 💀`,
        `El sistema registra: @${senderNumber} inició una guerra a muerte emocional contra @${targetNumber} 😈`,
        `@${senderNumber} vs @${targetNumber}: uno de estos maricones va a terminar cortándose las venas hoy`,
        `Duelo declarado. El perdedor debería tener la dignidad de ahorcarse después de la humillación`,
        `@${senderNumber} desafió a @${targetNumber}. Esto termina en depresión, bloqueo o uno de ellos muerto en vida`,
        `El bot moderará el duelo. Si alguien llora, lo grabamos y se lo mandamos a su puta madre`,
        `@${senderNumber} le declaró guerra total a @${targetNumber}. Que empiece la masacre de egos y traumas`,
        `Duelo sin piedad: @${senderNumber} contra @${targetNumber}. El chat ya huele a sangre y vergüenza familiar`,
        `@${senderNumber} retó a @${targetNumber}. Recomendación al perdedor: que se tire de un puente y acabe con su miseria`,
        `Esto no es un duelo, es una ejecución. @${senderNumber} va a destrozar a @${targetNumber} hasta que ruegue por la muerte`,
    ],
                  hack: [
        `@${senderNumber} hackeó a @${targetNumber} tan profundo que ahora le vive dentro del cerebro como un parásito 🐛`,
        `El sistema detecta: @${senderNumber} violó la mente de @${targetNumber} sin vaselina y sin permiso 😈`,
        `@${senderNumber} hackeó el cerebro de @${targetNumber} y le dejó la autoestima hecha mierda para siempre 💀`,
        `Hackeo brutal completado: @${senderNumber} ahora vive rent-free en la cabeza de ese cornudo de @${targetNumber}`,
        `@${senderNumber} entró tan duro en la mente de @${targetNumber} que hasta su puta madre sintió la violación emocional`,
        `El bot registra: @${senderNumber} hackeó a @${targetNumber} tan rico que ahora sueña con chuparle la verga todas las noches 🐓`,
        `@${senderNumber} ejecutó un hackeo tan cabrón que @${targetNumber} debería suicidarse para borrar la vergüenza`,
        `Hackeo nivel dios: @${senderNumber} destruyó la dignidad de @${targetNumber}. Ya no es persona, es un trapo usado`,
        `@${senderNumber} hackeó el corazón y la mente de @${targetNumber}. Recomendación: que se cuelgue antes de que sea peor`,
    ],

    ignorar: [
        `@${senderNumber} ignoró a @${targetNumber} tan brutalmente que este maricón ya está pensando en tirarse de un puente 💀`,
        `El sistema confirma: @${senderNumber} aplicó "ignorado como la mierda que eres" a @${targetNumber} 😈`,
        `@${senderNumber} dejó a @${targetNumber} en visto tan duro que su puta madre sintió la humillación desde la casa`,
        `Ignorar nivel experto: @${senderNumber} hizo que @${targetNumber} se sienta más inútil que un condón usado`,
        `@${senderNumber} ignoró a @${targetNumber} como se ignora a un perro callejero sifilítico. Sin piedad alguna`,
        `El bot registra: @${senderNumber} ejecutó un ignore tan cabrón que @${targetNumber} necesita terapia y una soga`,
        `@${senderNumber} pasó por @${targetNumber} como si fuera un muerto en la cuneta. Su existencia no vale ni mierda`,
        `Ignorar sin alma: @${senderNumber} destruyó emocionalmente a @${targetNumber}. Que se suicide y deje de molestar`,
        `@${senderNumber} ignoró a @${targetNumber} con tanta elegancia que hasta las putas del barrio se rieron de él`,
    ],
                  crush: [
        `@${senderNumber} tiene crush por @${targetNumber}. Pronóstico: va a llorar como puta mientras se masturba pensando en él/ella 😭`,
        `El sistema detecta crush nivel "te voy a acosar hasta que me bloquees" de @${senderNumber} hacia @${targetNumber} 💀`,
        `@${senderNumber} está enamorado/a de @${targetNumber}. Recomendación: que se suicide antes de que lo/la rechacen como el perdedor que es`,
        `Crush detectado: @${senderNumber} → @${targetNumber}. Esto termina en depresión clínica, bloqueo o muerte por vergüenza`,
        `El bot registra: @${senderNumber} piensa en @${targetNumber} mientras se jala la verga chiquita y llora como maricón 😈`,
        `@${senderNumber} tiene crush fuerte por @${targetNumber}. Su mamá ya sabe que parió un cornudo obsesionado`,
        `@${senderNumber} está obsesionado/a con @${targetNumber}. El chat da máximo 5 días antes de que intente suicidarse`,
        `Crush patético de @${senderNumber} por @${targetNumber}. Va a terminar lamiéndole los pies como perro mientras lo humillan`,
        `@${senderNumber} cayó en crush por @${targetNumber}. Que se prepare para comer mierda y tragarse las lágrimas todos los días`,
        `El sistema confirma: @${senderNumber} sueña con cogerse a @${targetNumber} pero en la vida real solo se masturba y llora 🐕`,
        `@${senderNumber} tiene crush por @${targetNumber}. Su puta madre se avergüenza de tener un hijo tan desesperado y patético`,
        `Crush nivel zoofílico: @${senderNumber} por @${targetNumber}. Mejor que se cuelgue antes de seguir haciendo el ridículo`,
    ],
            }

           if (animeCommands[comando]) {
              if (!target) {
                await sendText(sock, from, `@${senderNumber} se ${comando} a sí mismo/a porque nadie más quiso `, [sender], comando)
                return
              }
              const frases = animeCommands[comando]
              const msg2 = pickFresh(frases, `anime:${comando}:${sender}`, recentBotReplies, 5)
              addKarma(from, sender, 1)
              addKarma(from, target, 1)
              await sendGif(sock, from, comando, msg2, [sender, target].filter(Boolean))
              return
            }

            // ── SOLO GIF ──────────────────────────────────
           const soloGifCommands = {
                 llorar: [
        `@${senderNumber} está llorando como la puta marica que es. Nadie te va a consolar, trágate tus lágrimas 😭`,
             `@${senderNumber} llorando por un asterico que todo el mundo puede tener sin necesidad de esforzarse 😭`,
        `@${senderNumber} activó modo drama queen patético. Su mamá debe estar arrepentida de parir a esta vergüenza 💀`,
             `@${senderNumber} activo el modo homosexual,llorando por una verga apestosa😭`,
        `El sistema registra: @${senderNumber} sufriendo como siempre. Llora más, maricón, a ver si alguien te quiere`,
        `@${senderNumber} llorando en el chat. Mañana seguro vuelve a mamar verga al que le rompió el corazón 😏`,
        `El bot ve a @${senderNumber} llorando y solo piensa: "qué asco de ser humano tan débil y inútil" 🔥`,
        `@${senderNumber} en modo llanto. El chat apuesta a que antes de 3 horas ya está pensando en suicidarse`,
        `@${senderNumber} llorando como perra golpeada. Su papá debe estar decepcionado de haber criado esta basura`,
        `Llanto detectado de @${senderNumber}. Recomendación: que agarre una soga y acabe con el show de una vez 🪦`,
        `El sistema confirma: @${senderNumber} está llorando por alguien que ni le da bola. Patético nivel experto`,
    ],

    bailar: [
        `@${senderNumber} está bailando como perra en celo buscando que la monten 🔥`,
        `@${senderNumber} activó modo perreo degenerado. Seguro está practicando cómo mover el culo pa' que se la metan 😈`,
        `El sistema registra: @${senderNumber} bailando como puta barata en discoteca de quinta. Patético pero gracioso 🐕`,
        `@${senderNumber} bailando solo... como siempre en su vida, solo y desesperado por atención sexual`,
        `El bot detecta: @${senderNumber} bailando para olvidar que es un fracaso con verga chiquita y vida de mierda`,
        `@${senderNumber} bailando como si le debieran una cogida. Muévete más rico, a ver si alguien te quiere usar 🥵`,
        `Baile nivel zoofílico de @${senderNumber}. Parece que está en celo esperando que un perro lo monte`,
        `@${senderNumber} bailando como maricón ebrio. Su familia lo está viendo y quiere desheredarlo por vergüenza`,
        `El chat registra: @${senderNumber} bailando para disimular lo solo y virgen que está en la vida real 😭`,
    ],
                 feliz: [
        `@${senderNumber} está feliz... seguro se acaba de pichar una mano y se siente ganador de la vida 😌`,
        `El sistema detecta: @${senderNumber} feliz. Duración estimada: 12 minutos antes de volver a ser un depresivo de mierda 💀`,
        `@${senderNumber} irradiando felicidad. Mañana seguro está llorando en el chat como la puta marica que es 🔥`,
        `@${senderNumber} feliz hoy. Qué raro, normalmente solo irradia olor a fracaso y semen seco`,
        `El bot sospecha: @${senderNumber} está "feliz" porque se tomó un antidepresivo o porque le respondieron un mensaje 😏`,
        `@${senderNumber} feliz... su mamá debe estar sorprendida de que esta basura aún tenga motivos para sonreír`,
        `Felicidad detectada en @${senderNumber}. Apostamos a que antes de la noche ya está pensando en suicidarse otra vez`,
    ],

    sonreir: [
        `@${senderNumber} sonríe... seguro está planeando cómo joder a alguien o cómo cortarse las venas después 😈`,
        `El sistema detecta: @${senderNumber} sonriendo como psicópata. Alguien va a salir traumado de esto 🔥`,
        `@${senderNumber} activó sonrisa falsa. Por dentro está muerto y lleno de odio acumulado 💀`,
        `Sonrisa peligrosa de @${senderNumber}. Probablemente pensando en violar emocionalmente a alguien`,
        `@${senderNumber} sonriendo como si no fuera un completo fracaso que su papá odia en silencio 😏`,
        `El bot registra: @${senderNumber} sonriendo para disimular que quiere morirse todos los días`,
        `@${senderNumber} sonríe... pero todos sabemos que por dentro es un maricón roto y resentido 🪦`,
    ],

    waifu: [
        `Waifu random entregada. Mejor que las reales porque las de verdad ni te miran, perdedor 😏`,
        `Aquí tienes tu waifu @${senderNumber}. Es 2D porque en la vida real ni las putas te quieren 🔥`,
        `Waifu detectada. Recuerda: ella nunca te va a rechazar... a diferencia de todas las mujeres reales que te han mandado a la mierda`,
        `El bot te da waifu porque sabe que eres demasiado patético pa' conseguir una novia de verdad 💀`,
        `Waifu asignada. Duración de tu obsesión: 4 días antes de volver a masturbarte llorando como siempre`,
        `Toma tu waifu @${senderNumber}. Es lo más cerca que vas a estar de tocar a una mujer en tu miserable vida`,
        `Waifu del sistema. Mejor enamórate de ella, porque en la vida real solo das asco y pena 🐕`,
        `Aquí tu waifu. Ella al menos no sabe lo cornudo, virgen y fracasado que eres en la vida real 😭`,
    ],
                  neko: [
        `Neko random entregado a @${senderNumber}. Es lo más cerca que vas a estar de que algo te quiera en tu puta vida 🐱`,
        `El bot te da neko porque sabe que en la vida real ni los perros te soportan, perdedor 😏`,
        `Neko para @${senderNumber}. Más leal que tu mamá, que seguro se arrepiente de haberte parido 🔥`,
        `Toma tu neko. Mejor que te encariñes con esto, porque las personas reales te ven y sienten asco 💀`,
        `Neko virtual asignado. Disfrútalo, es lo único que te va a lamer sin cobrarte después 🐕`,
        `Aquí tu neko @${senderNumber}. No te enamores, luego terminas masturbándote llorando como siempre`,
    ],

    reir: [
        `@${senderNumber} se está riendo... seguro es risa nerviosa porque sabe que su vida es una mierda completa 😏`,
        `@${senderNumber} carcajeando como loco. Probablemente se está riendo de lo patético y solo que está 💀`,
        `El sistema registra: @${senderNumber} riéndose para no llorar como la marica rota que es 🔥`,
        `@${senderNumber} riendo a carcajadas. Su papá debe estar decepcionado viendo a este payaso fracasado`,
        `Risa sospechosa de @${senderNumber}. Por dentro está muerto y solo quiere morirse de verdad 😭`,
        `@${senderNumber} se ríe... pero todos sabemos que por dentro está lleno de odio y ganas de suicidarse`,
        `El bot detecta risa falsa de @${senderNumber}. Este cornudo se está riendo para disimular su depresión`,
    ],

    asentir: [
        `@${senderNumber} asintió como quien ya aceptó que su vida es una mierda sin remedio 😏`,
        `El sistema registra: @${senderNumber} asintiendo mientras piensa "me voy a suicidar después de esto" 🔥`,
        `@${senderNumber} asintió. Traducción real: "estoy hasta la verga de ser un fracaso pero ok" 💀`,
        `@${senderNumber} asintió como perro apaleado. Su mamá lo está viendo y siente pena ajena`,
        `Asentir patético de @${senderNumber}. Traducción: "sí, soy una basura y lo acepto" 😌`,
        `El bot registra: @${senderNumber} asintiendo mientras su alma grita "quiero morirme" por dentro`,
        `@${senderNumber} asintió... seguro aceptando que nadie lo quiere y que va a morir solo como un perro`,
    ],
                 pulgar: [
        `@${senderNumber} dio pulgar arriba. Traducción real: "me vale verga tu existencia pero ok" 😏`,
        `@${senderNumber} puso pulgar arriba como quien acepta que es un maricón sin opinión propia 💀`,
        `El bot traduce: @${senderNumber} dio pulgar porque no tiene huevos para decir lo que realmente piensa 🔥`,
        `@${senderNumber} validó esa mierda con pulgar. Su papá debe estar decepcionado de haber criado a este cobarde`,
        `Pulgar arriba de @${senderNumber}. Traducción: "soy un perdedor que solo sigue la corriente" 🐕`,
        `@${senderNumber} dio pulgar como quien dice "sí, soy una basura pero disimulo" 😌`,
    ],

    mirar: [
        `@${senderNumber} está mirando fijo como psicópata. El chat ya siente que le van a violar el alma 👀`,
        `El sistema detecta: @${senderNumber} con mirada de "te voy a destruir y luego me voy a masturbar pensando en eso" 😈`,
        `@${senderNumber} activó modo stare asesino. Alguien va a terminar traumado o con ganas de suicidarse 🔥`,
        `@${senderNumber} mirando como violador en el bus. El chat entero se siente incómodo y con asco`,
        `Mirada peligrosa de @${senderNumber}. Seguro está imaginando cómo le rompe el culo a alguien 💀`,
        `@${senderNumber} está mirando tan intenso que hasta su mamá sentiría miedo desde la casa 😏`,
    ],

    facepalm: [
        `@${senderNumber} hizo facepalm tan fuerte que el bot sintió vergüenza ajena de que exista gente tan pendeja 😭`,
        `El sistema registra: @${senderNumber} decepcionado del nivel de mierda intelectual que hay en este chat de fracasados`,
        `@${senderNumber} en modo facepalm total. Traducción: "por qué carajos sigo en este grupo de subnormales" 💀`,
        `Facepalm épico de @${senderNumber}. Su puta madre debe estar arrepentida de parir a alguien que pierde el tiempo aquí`,
        `@${senderNumber} se dio facepalm tan duro que seguro se está preguntando por qué no se ha suicidado todavía 🔥`,
        `El bot ve el facepalm de @${senderNumber} y piensa: "este cornudo ya no da más de tanto aguantar idiotas"`,
    ],

    aburrir: [
        `@${senderNumber} está aburrido... normal, su vida es una mierda sin sentido 😭`,
        `El sistema detecta aburrimiento terminal en @${senderNumber}. Recomendación: sal y tírate de un puente 🔥`,
        `@${senderNumber} bostezando de aburrimiento. El bot recomienda que busque una vida porque esta no vale verga`,
        `@${senderNumber} está aburrido como siempre. Ser un perdedor crónico debe ser muy tedioso 💀`,
        `Aburrimiento detectado en @${senderNumber}. Seguro se está dando cuenta que su existencia no tiene propósito`,
        `@${senderNumber} aburrido en el chat. Mejor vete a masturbarte, es lo único emocionante que haces en tu miserable vida 😏`,
    ],
                 confundir: [
        `@${senderNumber} está confundido... normal, con lo pendejo que es cualquiera se le funde el cerebro 😭`,
        `El sistema registra: @${senderNumber} en modo "¿qué mierda acabo de leer?" como el subnormal que es 😏`,
        `@${senderNumber} confundido. Su mamá debe estar acostumbrada a parir gente con poco coco 💀`,
        `Confusión detectada en @${senderNumber}. Este maricón no entiende ni su propia vida de mierda`,
        `@${senderNumber} está confundido... como siempre en su miserable existencia de perdedor crónico`,
    ],

    emocionar: [
        `@${senderNumber} está emocionado. El bot ya se prepara para la decepción brutal que le viene 🔥`,
        `El sistema detecta hype peligroso en @${senderNumber}. Duración promedio: 12 minutos antes de volver a ser un depresivo de mierda 😏`,
        `@${senderNumber} emocionado... pobre iluso, la vida te va a dar por el culo más duro que nunca`,
        `Emoción detectada. @${senderNumber} emocionándose como virgen que cree que por fin va a coger... spoiler: no va a pasar`,
        `@${senderNumber} está emocionado. Mañana seguro vuelve a llorar como perra en el chat 💀`,
    ],

    nervios: [
        `@${senderNumber} está nervioso... seguro porque sabe que es un fracaso y lo van a humillar otra vez 🫣`,
        `El sistema registra: @${senderNumber} a punto de cometer una pendejada por ser el maricón ansioso que es 😈`,
        `@${senderNumber} nervioso. Huele a miedo y a verga chiquita desde aquí 🔥`,
        `Nervios detectados en @${senderNumber}. Este cornudo está a punto de hacer el ridículo como siempre`,
        `@${senderNumber} con ansiedad... normal, vivir siendo tan patético debe dar mucho miedo 💀`,
    ],

    orgullo: [
        `@${senderNumber} está orgulloso... tranquilo, la vida te va a humillar tan duro que vas a querer suicidarte 😏`,
        `El sistema aprueba tu orgullo... por ahora, porque mañana vas a seguir siendo un perdedor de mierda 🔥`,
        `@${senderNumber} con orgullo... su papá debe estar riéndose de lo iluso que es este hijo de puta`,
        `Orgullo detectado en @${senderNumber}. Qué pena, el ego de un inútil nunca dura mucho`,
        `@${senderNumber} orgulloso de sus logros de mierda. Su mamá finge estar feliz pero por dentro siente vergüenza`,
    ],

    asustar: [
        `@${senderNumber} asustó al chat sin esfuerzo. Tiene futuro como violador emocional profesional 😈`,
        `El sistema registra: @${senderNumber} generando trauma colectivo. Este hijo de puta nace para joder vidas 🔥`,
        `@${senderNumber} asustó a todo el mundo... seguro practicando cómo va a destruir a alguien después 💀`,
        `Asustar nivel psicópata: @${senderNumber} haciendo que la gente quiera bloquearlo y cambiar de número`,
        `@${senderNumber} generó miedo en el chat. El tipo de persona que uno quiere ver sufriendo en un sótano`,
    ],
                sorprender: [
        `@${senderNumber} está sorprendido... normal, con lo pendejo que es cualquier cosa le sorprende 😏`,
        `El sistema registra: @${senderNumber} sorprendido como virgen que ve una teta por primera vez 💀`,
        `@${senderNumber} sorprendido. Su mamá debe estar más sorprendida de que este maricón aún respire 🔥`,
        `@${senderNumber} está sorprendido... seguro porque alguien le respondió, cosa rara en su vida de rechazado`,
        `Sorpresa detectada en @${senderNumber}. Este cornudo vive tan solo que hasta un "hola" le parece un milagro`,
    ],



    dormir: [
        `@${senderNumber} se quedó dormido en el chat. Mejor decisión que ha tomado en su miserable vida 😭`,
        `El sistema detecta: @${senderNumber} escapando de su puta realidad durmiendo como el perdedor que es 😌`,
        `@${senderNumber} se durmió... ojalá no despierte nunca, nos haría un favor a todos 💀`,
        `Dormido en el chat @${senderNumber}. Seguro soñando con que alguien lo quiere, pobre iluso de mierda`,
        `@${senderNumber} durmiendo. Su papá debe estar feliz de no tener que verlo despierto siendo un fracaso`,
    ],

    enojar: [
        `@${senderNumber} está enojado. El bot recomienda no hablarle si no quieres que te viole emocionalmente 😏`,
        `El sistema registra furia contenida en @${senderNumber}. Alguien va a salir traumado o muerto en vida hoy 🔥`,
        `@${senderNumber} enojado como perro rabioso. Su mamá seguro se arrepiente de no haberlo ahogado de bebé`,
        `Enojo detectado. @${senderNumber} está a punto de hacer una pendejada y después llorar como maricón`,
        `@${senderNumber} está furioso... normal, vivir siendo tan inútil y patético debe dar mucha rabia 💀`,
    ],

    lamer: [
        `@${senderNumber} lamió algo... el bot ya está imaginando las cosas asquerosas que hace este degenerado 😈`,
        `El sistema registra: @${senderNumber} lamiendo como perro callejero en celo 🐕`,
        `@${senderNumber} lamió... seguro practicando para chupar verga o culo ajeno como la puta que es 🔥`,
        `Lamer detectado en @${senderNumber}. Este maricón tiene futuro lamiendo pisos de baños públicos`,
        `@${senderNumber} lamiendo mierda. Su familia lo está viendo y quiere cambiarse de apellido por vergüenza`,
    ],

    bonk: [
        `@${senderNumber} bonkeó al chat porque sí. La mayoría son tan pendejos que se lo merecen 💀`,
        `Bonk ejecutado por @${senderNumber}. Justificado, este grupo está lleno de maricones inútiles 😏`,
        `@${senderNumber} bonkeó a alguien. El bot aplaude, aquí hay que bajar el ego a patadas`,
        `Bonk sin piedad de @${senderNumber}. Que duela, que aprendan, que se suiciden si es necesario 🔥`,
        `@${senderNumber} bonkeó el chat entero. Alguien tenía que decir que son una banda de fracasados`,
    ],
                 yeet: [
        `@${senderNumber} yeetó sus responsabilidades al vacío... como siempre, este maricón no sirve ni pa' eso 🔥`,
        `El bot registra: @${senderNumber} yeeteando su vida de mierda porque es un inútil crónico 💀`,
        `@${senderNumber} yeetó todo como el perdedor evasivo que es. Su papá debe estar orgulloso de haber criado basura`,
        `Yeet ejecutado por @${senderNumber}. Mejor yeetea tu existencia completa y haznos un favor 😈`,
        `@${senderNumber} yeetando responsabilidades. Normal, este cornudo nunca ha cargado ni su propia verga`,
    ],

    abrazar2: [
        `@${senderNumber} abrazó con fuerza innecesaria... seguro está desesperado por tocar a alguien porque nadie lo quiere 😏`,
        `El bot registra: @${senderNumber} abrazando como violador reprimido que necesita terapia urgente 💀`,
        `@${senderNumber} dio un abrazo demasiado fuerte. Traducción: "por favor quiéreme, estoy solo y soy patético" 🔥`,
        `Abrazo desesperado de @${senderNumber}. Su mamá lo abraza por lástima, nadie más lo soporta`,
        `@${senderNumber} abrazando con ganas de coger. Este degenerado no sabe ni abrazar sin pensar en sexo`,
    ],

    comer: [
        `@${senderNumber} comiendo en el chat sin compartir. Egoísta de mierda, ojalá te atragantes 🐷`,
        `El bot registra: @${senderNumber} en modo glotón asqueroso mientras los demás se mueren de hambre 🔥`,
        `@${senderNumber} comiendo como cerdo. Seguro en la vida real también come solo porque nadie lo soporta`,
        `Comiendo en el chat @${senderNumber}. Este maricón es tan egoísta que ni su puta madre quiere comer con él`,
        `@${senderNumber} devorando como si no comiera hace semanas. Patético, hasta para comer das asco`,
    ],

    cringe: [
        `@${senderNumber} generó cringe tan fuerte que el chat entero quiere vomitar y bloquearlo para siempre 😭`,
        `El sistema registra: @${senderNumber} siendo tan cringe que hasta las putas del barrio sentirían vergüenza`,
        `@${senderNumber} generó cringe nivel maestro. Su familia lo está viendo y quiere cambiarse de apellido 💀`,
        `Cringe brutal de @${senderNumber}. Este hijo de puta nace para hacer que la gente sienta segunda mano vergüenza`,
        `@${senderNumber} hizo cringe tan pesado que merece que lo linchen y lo obliguen a suicidarse en vivo`,
    ],

    aullar: [
        `@${senderNumber} aulló como lobo solitario... porque nadie lo quiere y se va a morir solo como perro callejero 🐺`,
        `El bot registra: @${senderNumber} aullando de lo solo y virgen que está en esta vida de mierda 💀`,
        `@${senderNumber} aulló como perra en celo. Triste, patético y con cero dignidad 🔥`,
        `Aullido de maricón abandonado: @${senderNumber}. Hasta los lobos se avergüenzan de él`,
        `@${senderNumber} aullando porque nadie le da bola. Su mamá debe estar llorando de pena ajena`,
    ],
            }
            if (soloGifCommands[comando]) {
              const options = soloGifCommands[comando]
              const msg3 = pickFresh(options, `solo:${comando}:${sender}`, recentBotReplies, 3)
              await sendGif(sock, from, comando, msg3, [sender])
              return
            }

   // ── PLAY ──────────────────────────────────────
if (comando === 'play') {
  if (!argText) {
    await sock.sendMessage(from, { text: 'Ejemplo: /play bad bunny titi me pregunto' }, sendOptions())
    return
  }

  // Siempre como audio normal (no PTT/nota de voz). Acepta variantes legacy
  // del modificador "archivo" sin hacer nada (compatibilidad hacia atrás).
  let asPtt = false
  let queryArgs = args.slice()
  if (queryArgs[0] && /^(archivo|file|audio|normal|voz|ptt|nota)$/i.test(queryArgs[0])) {
    queryArgs.shift()
  }
  const query = queryArgs.join(' ').trim() || argText

  await sock.sendMessage(from, { text: `🔍 Buscando: *${query}*...` }, sendOptions())

  let playDir = null
  try {
    const ytDlp = await ensureYtDlp()
    // Web search para obtener URL directa (evita bug del endpoint ytsearch:)
    const isAlreadyUrl = /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(query)
    let search
    if (isAlreadyUrl) {
      search = query
    } else {
      const videoId = await youtubeWebSearch(query)
      search = videoId ? `https://www.youtube.com/watch?v=${videoId}` : `ytsearch1:${query}`
    }

    const cookiesPath = path.join(__dirname, 'cookies.txt')
    const hasCookiesFile = await pathExists(cookiesPath)
    const searchFlags = [
      '--no-check-certificates', '--no-playlist', '--no-warnings', '--socket-timeout', '30',
      // player_client mediaconnect: el que históricamente más ha funcionado
    // sin requerir PO token. Si falla, yt-dlp default es el fallback automático.
    '--extractor-args', 'youtube:player_client=mediaconnect,default',
      '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      ...(hasCookiesFile ? ['--cookies', cookiesPath] : []),
    ]

    let info = {}
    try {
      const raw = await ytDlp.execPromise([
        search,
        '--print', '%(title)s|%(uploader)s|%(channel)s|%(duration_string)s|%(upload_date)s|%(ext)s|%(thumbnail)s|%(webpage_url)s|%(view_count)s',
        '--skip-download', ...searchFlags
      ], { windowsHide: true, maxBuffer: 1024 * 512 })

      const line = raw.trim().split('\n').filter(Boolean).pop() || ''
      const [title, uploader, channel, duration, date, ext, thumbnail, url, views] = line.split('|')
      info = {
        title: title || query,
        uploader: uploader || 'Desconocido',
        channel: (channel && channel !== 'NA') ? channel : (uploader || 'Desconocido'),
        duration: duration || '?',
        date: date ? `${date.slice(6,8)}/${date.slice(4,6)}/${date.slice(0,4)}` : '?',
        ext: ext || 'mp3',
        thumbnail: thumbnail?.trim() || null,
        url: (url && /^https?:\/\//.test(url)) ? url.trim() : null,
        views: views && /^\d+$/.test(views) ? Number(views).toLocaleString('es-CO') : null,
      }
    } catch {
      info = { title: query, uploader: 'Desconocido', channel: 'Desconocido', duration: '?', date: '?', ext: 'mp3', thumbnail: null, url: null, views: null }
    }

    // FALLBACK: Si yt-dlp no pudo extraer info pero tenemos un videoId de YouTube
    const isYoutubeUrl = /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(search)
    if (isYoutubeUrl && (info.title === query || info.uploader === 'Desconocido' || !info.thumbnail || info.duration === '?' || info.date === '?')) {
      // 1) oEmbed para título, autor, thumbnail
      try {
        const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(search)}&format=json`
        const oe = await axios.get(oembedUrl, { timeout: 8000 })
        if (oe.data?.title) {
          info.title = oe.data.title
          info.uploader = oe.data.author_name || info.uploader
          info.channel = oe.data.author_name || info.channel
          info.thumbnail = oe.data.thumbnail_url || info.thumbnail
          info.url = info.url || search
        }
      } catch {}

      // 2) Scraping del watch page para DURACIÓN, FECHA y VIEWS (oEmbed no los tiene)
      try {
        const html = (await axios.get(search, {
          timeout: 10000,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0',
            'Accept-Language': 'es-CO,es;q=0.9',
          }
        })).data

        // Duración en segundos (lengthSeconds) o ISO 8601 (duration)
        if (info.duration === '?') {
          const mLen = html.match(/"lengthSeconds":"(\d+)"/)
          if (mLen) {
            const secs = parseInt(mLen[1])
            const h = Math.floor(secs / 3600)
            const m = Math.floor((secs % 3600) / 60)
            const s = secs % 60
            info.duration = h > 0
              ? `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`
              : `${m}:${String(s).padStart(2,'0')}`
          }
        }

        // Fecha de publicación (publishDate o uploadDate)
        if (info.date === '?') {
          const mDate = html.match(/"publishDate":"([\d-]+)"/) || html.match(/"uploadDate":"([\d-]+)"/) || html.match(/<meta itemprop="datePublished" content="([\d-]+)"/)
          if (mDate) {
            const [y, mo, d] = mDate[1].split('-')
            info.date = `${d}/${mo}/${y}`
          }
        }

        // Views (si no las tenemos)
        if (!info.views) {
          const mViews = html.match(/"viewCount":"(\d+)"/)
          if (mViews) info.views = Number(mViews[1]).toLocaleString('es-CO')
        }
        console.log(`📺 Info enriquecida vía oEmbed+scrape: ${info.title} (${info.duration}, ${info.date})`)
      } catch (e) { /* silencio */ }
    }

    // Verificar duración — máximo 10 minutos
    const durationParts = (info.duration || '').split(':').map(Number)
    let durationSecs = 0
    if (durationParts.length === 3) durationSecs = durationParts[0] * 3600 + durationParts[1] * 60 + durationParts[2]
    else if (durationParts.length === 2) durationSecs = durationParts[0] * 60 + durationParts[1]
    else if (durationParts.length === 1) durationSecs = durationParts[0]

    if (durationSecs > 600) {
      const mins = Math.floor(durationSecs / 60)
      await sock.sendMessage(from, {
        text: `⚠️ *${info.title}* dura ${mins} minutos.\n\n` +
          `El límite es *10 minutos* por canción. WhatsApp no permite enviar audios tan largos (máx ~16MB).\n\n` +
          `💡 *Tips:*\n` +
          `• Busca una versión más corta\n` +
          `• Si es un mix/podcast, busca solo la canción individual\n` +
          `• Ejemplo: /play ${query} remix corto`
      }, sendOptions())
      return
    }

    const infoText =
      `🎵 *Canción encontrada*\n\n` +
      `📀 *Título:* ${info.title}\n` +
      `🎤 *Artista:* ${info.uploader}\n` +
      `📺 *Canal:* ${info.channel}\n` +
      `⏱ *Duración:* ${info.duration}\n` +
      (info.views ? `👁️ *Vistas:* ${info.views}\n` : '') +
      `📅 *Lanzamiento:* ${info.date}\n` +
      (info.url ? `🔗 *URL:* ${info.url}\n` : '') +
      `\n⬇️ Descargando...`

    let infoSentMsg = null
    if (info.thumbnail) {
      try {
        const thumbRes = await fetch(info.thumbnail)
        const thumbBuffer = Buffer.from(await thumbRes.arrayBuffer())
        infoSentMsg = await sock.sendMessage(from, { image: thumbBuffer, caption: infoText }, sendOptions())
      } catch {
        infoSentMsg = await sock.sendMessage(from, { text: infoText }, sendOptions())
      }
    } else {
      infoSentMsg = await sock.sendMessage(from, { text: infoText }, sendOptions())
    }
    // Registrar el ID del mensaje de info para que reply a él también detecte la canción
    const playSongInfo = {
      title: info.title || query,
      query,
      uploader: info.uploader,
      ts: Date.now(),
    }
    if (infoSentMsg?.key?.id) sentPlaySongs.set(infoSentMsg.key.id, playSongInfo)

    const result = await downloadYoutubeAudio(query)
    playDir = result.dir

    // Nota de voz requiere opus container. Si no es ogg/opus y vamos a mandar como ptt,
    // re-codificamos con ffmpeg al vuelo (yt-dlp ya nos da mp3 normalmente).
    let audioBuffer = result.audio
    let mimetype = result.mimetype || 'audio/mpeg'
    if (asPtt) {
      try {
        const tmpIn = path.join(os.tmpdir(), `play_in_${Date.now()}.bin`)
        const tmpOut = path.join(os.tmpdir(), `play_out_${Date.now()}.ogg`)
        await fs.writeFile(tmpIn, audioBuffer)
        await new Promise((resolve, reject) => {
          const ff = spawn(ffmpegPath, [
            '-y', '-i', tmpIn,
            '-vn',
            '-c:a', 'libopus',
            '-b:a', '64k',
            '-ar', '48000',
            '-application', 'voip',
            tmpOut,
          ])
          ff.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}`)))
          ff.on('error', reject)
        })
        audioBuffer = await fs.readFile(tmpOut)
        mimetype = 'audio/ogg; codecs=opus'
        await fs.unlink(tmpIn).catch(() => {})
        await fs.unlink(tmpOut).catch(() => {})
      } catch (e) {
        console.log('Re-encode a ptt falló, mando como audio normal:', e.message)
        asPtt = false
      }
    }

    const sentMsg = await sock.sendMessage(from, {
      audio: audioBuffer,
      mimetype,
      ptt: asPtt,
    }, sendOptions())

    // Guardar info de la canción para que al hacer reply al audio, el bot sepa qué canción es.
    // Reusamos el playSongInfo del mensaje de info pero actualizamos title con el real.
    if (sentMsg?.key?.id) {
      sentPlaySongs.set(sentMsg.key.id, {
        ...playSongInfo,
        title: result.title || playSongInfo.title || query,
      })
      // Limpiar entradas viejas (>2h)
      if (sentPlaySongs.size > 200) {
        const now = Date.now()
        for (const [k, v] of sentPlaySongs) {
          if (now - v.ts > 2 * 60 * 60 * 1000) sentPlaySongs.delete(k)
        }
      }
    }

  } catch (e) {
    console.log('Error play:', e?.message)
    const errMsg = String(e?.message || '')
    let userMsg
    if (errMsg.includes('NEEDS_COOKIES')) {
      userMsg = `🔒 *YouTube bloqueó las descargas*\n\nLas cookies del bot están vencidas. Le aviso a Ache pa' que las renueve.\n\n_Mientras tanto, también probé SoundCloud pero no la tenía._`
    } else if (errMsg.includes('DRM protected')) {
      userMsg = `🔒 *Audio protegido*\n\nEsa canción tiene protección anti-descarga (DRM). No se puede bajar de esta fuente.\n\n_Intenta con otra canción._`
    } else if (errMsg.includes('Sign in') || errMsg.includes('confirm') || errMsg.includes('PIPED_ALL_FAILED')) {
      userMsg = `⚠️ *YouTube está bloqueando descargas ahora*\n\nLas cookies del bot vencieron. Le aviso a Ache.\n\n⏳ Intenta en unos minutos o con otra canción.`
    } else if (errMsg.includes('NO_AUDIO_FILE') || errMsg.includes('no video') || errMsg.includes('No video') || errMsg.includes('no formats found')) {
      userMsg = `❌ *No encontré la canción*\n\n💡 Intenta:\n• Ser más específico: *artista + nombre*\n• Revisar la ortografía\n• Ejemplo: \`/play bad bunny titi me pregunto\``
    } else if (errMsg.includes('HTTP Error 429') || errMsg.includes('Too Many Requests')) {
      userMsg = `⏳ *YouTube está limitando*\n\nHubo muchas descargas seguidas. Espera 1-2 minutos.`
    } else if (errMsg.includes('EBUSY') || errMsg.includes('spawn')) {
      userMsg = `⏳ Otra descarga en proceso. Espera unos segundos y reintenta.`
    } else {
      userMsg = `❌ *No pude descargar* "${query}"\n\n💡 Intenta:\n• Otro nombre o más específico\n• Artista + canción\n• \`/play shakira waka waka\``
    }
    await sock.sendMessage(from, { text: userMsg }, sendOptions())
  } finally {
    if (playDir) await fs.rm(playDir, { recursive: true, force: true }).catch(() => {})
  }
  return
}
            // ── SHIP ──────────────────────────────────────
            if (comando === 'ship') {
              if (!target) { await sendText(sock, from, 'Ejemplo: /ship @usuario\n_También: /ship @user1 @user2 para shippearlos entre ellos._', [], 'ship'); return }

              // Soporta /ship @a @b — si hay 2 mentions, shippeamos a esos dos
              const allMentions = getMentions(msg.message)
              let userA = sender, userB = target
              if (allMentions.length >= 2 && !sameJid(allMentions[0], allMentions[1])) {
                userA = allMentions[0]
                userB = allMentions[1]
              }
              const aNum = dn(userA)
              const bNum = dn(userB)
              const aRaw = displayNumber(userA)
              const bRaw = displayNumber(userB)

              // Análisis real basado en chatMemory del grupo
              const msgs = (chatMemory[from]?.messages || []).slice(-500)
              const aMsgs = msgs.filter(m => m.sender === aRaw)
              const bMsgs = msgs.filter(m => m.sender === bRaw)
              const aMentionsB = aMsgs.filter(m => new RegExp(`(@${bRaw}|\\b${bRaw.slice(-4)}\\b)`).test(m.text || '')).length
              const bMentionsA = bMsgs.filter(m => new RegExp(`(@${aRaw}|\\b${aRaw.slice(-4)}\\b)`).test(m.text || '')).length
              const interacciones = aMentionsB + bMentionsA
              const ambosActivos = aMsgs.length > 5 && bMsgs.length > 5

              // Cálculo: base por interacciones + ajuste por actividad + jitter
              let pct
              let breakdown = ''
              if (interacciones === 0 && !ambosActivos) {
                pct = 10 + Math.floor(Math.random() * 25)
                breakdown = '_(sin datos reales de interacción, ship por feeling)_'
              } else {
                const base = Math.min(70, interacciones * 6) + (ambosActivos ? 10 : 0)
                const jitter = Math.floor(Math.random() * 25) - 5
                pct = Math.max(5, Math.min(99, base + jitter))
                breakdown = `_${aMentionsB} menciones de @${aNum} → @${bNum}, ${bMentionsA} al revés, ${interacciones} interacciones totales._`
              }

              const label = pct > 85 ? '🔥🔥 ESTO YA ES MATRIMONIO ENCUBIERTO' :
                pct > 70 ? '🔥 ALERTA: química fuerte, peligrosa' :
                pct > 55 ? '🫦 Hay algo claro, no se hagan los pendejos' :
                pct > 35 ? '😌 Tibios, ni para shippearlos bien' :
                pct > 15 ? '🫣 Casi nada, casi enemigos' :
                '💀 Compatibilidad de mierda, pero da risa'

              const historias = [
                `Se conocen, se ignoran, se buscan, se vuelven a ignorar. Patrón clásico de quienes terminan cogiendo a los 6 meses.`,
                `El grupo sabe lo que va a pasar antes que ellos. Y va a pasar.`,
                `Tienen esa tensión de los que se odian a propósito porque les da miedo lo que sienten.`,
                `Conexión rara: ni amigos, ni novios, ni indiferentes. La categoría "vamos a terminar mal".`,
                `Si esto termina en algo, va a ser un desastre delicioso de presenciar.`,
              ]

              const shipMsg =
`💞 *SHIP DE BOTSITO*

@${aNum}  x  @${bNum}
Compatibilidad: *${pct}%*  ${label}

${breakdown}

🪞 ${pick(historias)}`
              await sendGif(sock, from, 'ship', shipMsg, [userA, userB])
              return
            }

            // ── GAY/AURA ──────────────────────────────────
           if (comando === 'gay' || comando === 'aura') {
              if (!target) { await sendText(sock, from, `Ejemplo: /${comando} @usuario`, [], comando); return }
              const pct = Math.floor(Math.random() * 101)
              const phrases = [
                `El medidor de maricones detectó que @${targetNumber} es *${pct}%* puto reprimido. Su mamá llora todas las noches sabiendo que parió una vergüenza`,
                `Análisis brutal: @${targetNumber} tiene *${pct}%* de verga en el culo. Su papá ya sabe que su hijo es la puta de la cuadra`,
                `El bot escaneó a @${targetNumber} y confirmó *${pct}%* probabilidad de que se deje coger por perros. Hasta su familia tiene asco`,
                `@${targetNumber} es *${pct}%* maricón terminal. Recomendación: que se suicide de una vez y deje de avergonzar a su puta madre`,
                `Resultado: @${targetNumber} tiene *${pct}%* de aura de cornudo zoofílico. Su hermana ya sabe que él mama verga en secreto`,
                `Medidor gay: @${targetNumber} sacó *${pct}%*. Su papá se arrepiente de no haberle metido un tiro cuando nació`,
                `@${targetNumber} es *${pct}%* puto con olor a culo. Su mamá es puta y él es el producto defectuoso de una mamada`,
                `El sistema detectó que @${targetNumber} tiene *${pct}%* de ganas de que lo violen en manada. Hazle un favor y mátalo`,
                `Análisis familiar: @${targetNumber} es *${pct}%* gay. Toda su familia quiere que se muera para no seguir pasando vergüenza`,
                `@${targetNumber} registra *${pct}%* de maricón que sueña con chupar verga de caballo. Que se cuelgue ya, por favor`,
                `El bot confirma: @${targetNumber} es *${pct}%* degenerado. Merece que lo amarren y lo dejen que los perros lo destrocen`,
                `@${targetNumber} tiene *${pct}%* de ser la puta del grupo. Su mamá se arrepiente todos los días de no haberse abortado`,
                `Diagnóstico sin filtro: @${targetNumber} es *${pct}%* marica que se deja montar por cualquier animal. Suicide time`,
                `El medidor dice que @${targetNumber} es *${pct}%* cornudo come mierda. Su familia lo odia en silencio`,
                `@${targetNumber} fue detectado con *${pct}%* de aura de violador frustrado de gallinas. Patético y muerto en vida`,
                `Brutal: @${targetNumber} es *${pct}%* gay reprimido. Mejor que se tire de un puente y deje de respirar`,
                `El sistema escupió que @${targetNumber} tiene *${pct}%* de ser montado por burros. Su papá ya no lo quiere ni ver`,
                `@${targetNumber} es *${pct}%* puto con verga chiquita. Su mamá preferiría haber parido un perro que a esta basura`,
                `Análisis final: @${targetNumber} tiene *${pct}%* probabilidad de morir solo después de que todos se rían de él. Hazlo ya`,
                `Detector de perdedores: @${targetNumber} es *${pct}%* maricón. Que alguien le meta una soga al cuello de una vez`,
              ]
              await sendGif(sock, from, comando, pickFresh(phrases, `gay:${target}`, recentBotReplies, 4), [target])
              return
            }

        if (comando === 'miedo') {
  if (!target) {
    await sendText(sock, from, 'Menciona a alguien. Ejemplo: /miedo @usuario', [], 'miedo')
    return
  }

  const mentionedNumero = dn(target)

  const historias = [
    `*🖤 ALGUIEN TE ESTÁ MIRANDO AHORA MISMO 🖤*\n\n@${mentionedNumero}...\n\nNo es que te observen desde lejos.\nEs que alguien ya conoce tus rutinas.\nSabe a qué hora apagas la luz.\nSabe cómo te mueves cuando crees que nadie te ve.\nY hoy... sonrió cuando entraste a tu cuarto.`,
    `*🌫️ EL QUE TE SIGUE 🩸*\n\n@${mentionedNumero}...\n\nLleva semanas siguiéndote.\nNo quiere hacerte daño.\nSolo quiere estar cerca.\nTan cerca que puede oler tu miedo cuando sientes que algo anda mal.\nY le encanta.`,
    `*🪦 TU FUNERAL 🪦*\n\n@${mentionedNumero}...\n\nAnoche soñaste con tu propio funeral.\nHabía mucha gente.\nPero en la primera fila había una persona que nadie conocía.\nEstaba sonriendo.\nEra la única que realmente estaba feliz.`,
    `*👁️ LA SOMBRA QUE SE QUEDA 🕯️*\n\n@${mentionedNumero}...\n\nCuando apagas la luz, algo se queda en tu cuarto.\nNo hace ruido.\nSolo respira muy despacio.\nA veces, cuando estás a punto de dormirte, sientes que se acerca un poco más.`,
    `*📷 TE HAN ESTADO GRABANDO 📷*\n\n@${mentionedNumero}...\n\nHay videos tuyos que nunca grabaste.\nDormido/a.\nCaminando por tu casa.\nHablando solo/a.\nAlguien los tiene guardados.\nY los ve todas las noches.`,
    `*🕳️ YA ESTÁ DENTRO DE TU CABEZA 🕳️*\n\n@${mentionedNumero}...\n\nYa no necesitas mirar atrás.\nPorque ya no está detrás de ti.\nEstá dentro.\nCada vez que piensas "estoy paranoico/a"...\nÉl responde en voz baja: "No... estoy aquí."`,
    `*⏳ EL QUE ESPERA EN LA ESQUINA ⏳*\n\n@${mentionedNumero}...\n\nCada vez que volteas rápido, alcanzas a ver algo en la esquina de tu ojo.\nNo es tu imaginación.\nLleva meses esperando que un día no voltees tan rápido.`,
    `*❤️ EL QUE TE AMA EN SILENCIO ❤️*\n\n@${mentionedNumero}...\n\nAlguien te ama de una forma que te destruiría si lo supieras.\nGuarda cosas tuyas.\nRelee tus mensajes antiguos.\nA veces llora porque te quiere demasiado.\nY está cada vez más cerca.`,
    `*🌑 LA ÚLTIMA PERSONA QUE TE VA A VER 🌑*\n\n@${mentionedNumero}...\n\nLa próxima vez que sientas que alguien te está mirando desde la oscuridad...\nNo apagues la luz.\nPorque esa podría ser la última vez que veas algo.`,
    `*🪞 DETRÁS DEL ESPEJO 🪞*\n\n@${mentionedNumero}...\n\nCuando te miras al espejo y sientes que algo no está bien...\nEs porque él también te está mirando desde el otro lado.\nY lleva mucho tiempo esperando que te acerques más.`,
    `*👁️ ÉL TE ESTÁ ESCRIBIENDO ESTO 👁️*\n\n@${mentionedNumero}...\n\nSí.\nEstoy yo escribiendo esto.\nMientras lees, estoy sentado cerca de ti.\nMirando cómo tus ojos se mueven de un lado a otro.\nSonríes nervioso/a.\nQué lindo te ves cuando tienes miedo.`
  ]

  await sendGif(sock, from, 'scared', pick(historias), [target])
  return
}
if (comando === 'real') {
  const frases = [
    `*🌑 REALIDAD #1*\n\nMientras tú sigues aquí masturbándote con la idea de que "algún día vas a ser alguien"...\nTu ex ya está cogiendo rico con alguien que sí vale la pena.\nY se ríe cuando le mencionan tu nombre.`,
    `*🌑 REALIDAD #2*\n\nTu mamá se levanta temprano a trabajar para mantenerte,\ny tú sigues siendo un inútil que no aporta nada.\nElla merece un hijo mejor, no esta decepción que crió.`,
    `*🌑 REALIDAD #3*\n\nTus amigos hablan mierda de ti a tus espaldas.\nTe toleran porque les da lástima, no porque te quieran.`,
    `*🌑 REALIDAD #4*\n\nUn día vas a ver a la persona que te gustaba feliz, casada y con hijos.\nY te vas a dar cuenta que fuiste solo un error temporal en su vida.`,
    `*🌑 REALIDAD #5*\n\nTus papás ya perdieron la esperanza en ti.\nSolo fingen que todavía creen en ti para no sentirse tan fracasados como padres.`,
    `*🌑 REALIDAD #6*\n\nEres el típico caso de "tenía potencial"...\npero al final solo fuiste otro pendejo más que no hizo nada con su vida.`,
    `*🌑 REALIDAD #7*\n\nSigues viviendo de ilusiones porque enfrentarte a la realidad te destruiría:\nEres mediocre, cobarde y reemplazable.`,
    `*🌑 REALIDAD #8*\n\nCuando te mueras, tu familia va a llorar... pero en el fondo van a sentir alivio de ya no tener que cargar contigo.`,
    `*🌑 REALIDAD #9*\n\nTus hermanos o primos te pasaron por encima hace rato.\nTus papás los miran con orgullo y a ti con lástima.`,
    `*🌑 REALIDAD #10*\n\nLa persona que más te ha fallado en esta vida eres tú.\nTe has traicionado tantas veces que ya ni te respetas.`,
    `*🌑 REALIDAD #11*\n\nNadie te va a extrañar de verdad cuando te vayas.\nSerás solo "ese familiar que nunca logró nada".`,
    `*🌑 REALIDAD #12*\n\nSigues diciendo que el mundo es injusto...\nPero la verdad es que eres un inútil que prefiere culpar al mundo antes que aceptar que es un fracaso.`,
    `*🌑 REALIDAD #13*\n\nTu crush actual ni se imagina lo patético que eres por dentro.\nSi supiera cómo eres realmente, ni te miraría.`,
    `*🌑 REALIDAD #14*\n\nEstás desperdiciando la única vida que tienes siendo un cobarde de mierda.\nY lo más triste es que lo sabes y sigues igual.`,
    `*🌑 REALIDAD #15*\n\nAl final de tu vida vas a mirar atrás y vas a entender la verdad más dolorosa:\nNunca fuiste víctima.\nFuiste el verdugo de tu propio destino.`
  ]

  await sendGif(sock, from, 'stare', pick(frases), [sender])
  return
}
            // ── KILL ──────────────────────────────────────
            if (comando === 'kill') {
              if (!target) { await sendText(sock, from, 'Ejemplo: /kill @usuario', [], 'kill'); return }
              const kills = [
                `@${senderNumber} destrozó a @${targetNumber} tan fuerte que hasta su puta madre sintió vergüenza en la tumba 💀`,
                `@${senderNumber} ejecutó a @${targetNumber} con tanta maldad que el chat quedó en silencio absoluto. Que se suicide ya`,
                `@${senderNumber} le dio kill a @${targetNumber} tan brutal que ahora solo sirve pa' que los perros lo violen`,
                `Con puro veneno, @${senderNumber} asesinó a @${targetNumber}. Recomendación: que se cuelgue esta noche`,
                `@${senderNumber} eliminó a @${targetNumber} tan duro que su familia ya está planeando el funeral del maricón`,
                `El bot registra: @${senderNumber} masacró emocionalmente a @${targetNumber}. Causa de muerte: ser un puto inútil`,
                `@${senderNumber} le metió el kill definitivo a @${targetNumber}. Su papá se alegra de que por fin alguien lo humille`,
                `@${senderNumber} borró del mapa a @${targetNumber} con palabras que dan ganas de cortarse las venas 🪦`,
                `Kill brutal: @${senderNumber} destruyó a @${targetNumber}. Este cornudo ya no tiene razón pa' seguir respirando`,
                `@${senderNumber} ejecutó a @${targetNumber} tan cabrón que hasta las putas del barrio se rieron de él`,
                `@${senderNumber} le dio muerte lenta y dolorosa a @${targetNumber}. Que se vaya a un puente y salte de una vez`,
                `Con sadismo puro, @${senderNumber} mató a @${targetNumber}. Su mamá se arrepiente de no haberlo abortado`,
                `@${senderNumber} aniquiló a @${targetNumber} tan feo que merece que lo amarren y lo dejen que los vagabundos lo usen`,
                `Kill sin piedad: @${senderNumber} destrozó al maricón de @${targetNumber}. Ya casi está listo pa' la soga`,
                `@${senderNumber} le dio el golpe final a @${targetNumber}. Este pedazo de mierda debería estar muerto desde hace rato`,
                `El chat es testigo de cómo @${senderNumber} humilló hasta la muerte a @${targetNumber}. Descansa en mierda, puto`,
                `@${senderNumber} asesinó el ego de @${targetNumber} tan brutalmente que hasta Dios dijo “ya fue suficiente”`,
                `Kill zoofílico: @${senderNumber} destruyó a @${targetNumber}. Ahora solo le queda dejarse coger por animales`,
                `@${senderNumber} le clavó el puñal a @${targetNumber}. Su familia lo odia y él lo sabe, que se mate de una vez`,
              ]
              await sendGif(sock, from, 'kill', 
                pickFresh(kills, `kill:${sender}`, recentBotReplies, 5), 
                [sender, target])
              addKarma(from, sender, 2)
              addKarma(from, target, -1)
              return
            }
            // ── PIROPO ────────────────────────────────────
            if (comando === 'piropo') {
              const piropos = [
                'Tu mirada me dice que eres inocente… pero tu boca pide que la haga pecar 😏',
                'Eres de esas personas que uno quiere besar despacito y después coger duro 🔥',
                'No sé qué me pone más caliente, tu sonrisa o las ganas que tengo de quitarte la ropa 🫦',
                'Tienes cara de "soy bueno/a" pero seguro follas como el diablo 😈',
                'Si te miro mucho tiempo voy a terminar cometiendo una locura contigo 🌶️',
                'Esa forma en que te mueves debería ser ilegal, me está poniendo muy mal 😏',
                'Tienes una boca que invita a hacer cosas que no se cuentan en público 🫦',
                'Eres el tipo de problema que me gustaría tener entre mis piernas 🔥',
                'No coquetees así… o voy a empezar a imaginarte gemir mi nombre 😌',
                'Tu cuerpo tiene cara de necesitar que lo agarren fuerte y lo empotren 😈',
                'Eres tan rico/a que dan ganas de lamerte entero/a sin prisa 🖤',
                'Tienes esa vibra de "te beso y después te monto" que me está matando 😏',
                'Si ser sexy fuera un delito, ya te habrían condenado a cadena perpetua conmigo 🔥',
                'Me gusta cómo te ves… me gusta más cómo me imagino que te ves sin ropa 🫦',
                'Eres de esas personas que provocan que se me ocurran ideas muy sucias 🌶️',
                'Tu sonrisa es peligrosa… porque me dan ganas de hacerte sonreír mientras te cojo 😈',
                'Tienes un culo/cuerpo que merece que lo agarre, lo nalguee y lo bese 🔥',
                'No eres mi tipo… eres peor, porque ahora solo pienso en cogerte 😏',
                'Esa cara de inocente te queda bien… pero seguro eres una puta en la cama 🫦',
                'Si te tuviera cerca ahora mismo, no estaríamos hablando precisamente 😌',

                // Más intensos y directos
                'Me dan ganas de agarrarte del pelo mientras te hago gemir 😈',
                'Tienes una energía que me está mojando/secando las ganas 🔥',
                'Eres tan follable que es injusto para el resto del grupo 😏',
                'Quiero besarte el cuello y bajarte despacito hasta que tiembles 🖤',
                'Tus labios fueron hechos para mamar y para gemir mi nombre 🌶️',
                'Si estuviera contigo, no saldrías de la cama en toda la noche 😈',
                'Tienes cara de que te gusta que te den duro y te digan cosas sucias 🔥',
                'Eres el sueño húmedo que tengo despierto últimamente 😏',
                'Me provocas cosas que no se resuelven solo con palabras, bebé 🫦',
                'Tu cuerpo pide que lo veneren con la boca y con las manos 😌'
              ]
              const piropo = pickFresh(piropos, `piropo:${from}`, recentBotReplies, 6)
              if (await maybeSendAsAudio(sock, from, sender, piropo)) return
              await sendGif(sock, from, 'piropo', `🔥 *PIROPO CALIENTE:*\n\n${piropo}`)
              return
            }

            // ── RETO ──────────────────────────────────────
            if (comando === 'reto') {
              const retos = [
                'Manda un audio gimiendo suavemente el nombre de alguien del grupo.',
                'Describe con detalle qué le harías a la persona que más te calienta del chat 😈',
                'Elige a alguien y dile exactamente qué parte de su cuerpo te gustaría morder.',
                'Escribe un mensaje súper sucio y envíaselo a alguien del grupo por privado.',
                'Describe tu fantasía sexual más reciente sin filtro.',
                'Manda un audio diciendo qué te gustaría que te hagan en la cama.',
                'Elige a alguien y dile una frase tan caliente que lo/a ponga nervioso/a.',
                'Escribe cómo le coquetearías a alguien si estuvieran solos en una habitación.',
                'Describe con lujo de detalle cómo besarías a la persona que más te gusta aquí.',
                'Manda un emoji + una descripción de qué te está poniendo caliente ahora mismo.',
                'Dile a alguien del grupo qué prenda de ropa te gustaría quitarle.',
                'Escribe una indirecta tan fuerte y sexual que el chat se ponga incómodo 🔥',
                'Confiesa qué parte del cuerpo de alguien del grupo te distrae demasiado.',
                'Describe cómo te gustaría que te agarren fuerte mientras te besan el cuello.',
                'Elige a alguien y dile por qué te dan ganas de quedarte a solas con él/ella.',
                'Manda un audio diciendo algo que solo dirías en la cama.',
                'Describe tu posición sexual favorita y por qué te gusta.',
                'Escribe qué le susurrarías al oído a alguien mientras lo/a coges.',
                'Dile a alguien del grupo una virtud suya que te pone muy cachondo/a.',
                'Haz una descripción detallada de cómo te imaginas besando a alguien del chat.',

                // Retos más subidos y atrevidos
                'Manda un audio diciendo "me estoy tocando pensando en ti" (sin decir nombre).',
                'Describe cómo le comerías el culo/cuerpo a la persona que más deseas aquí 😈',
                'Elige a alguien y dile qué te gustaría hacerle con la boca.',
                'Escribe el mensaje más sucio que te atrevas a mandar en este chat.',
                'Confiesa si ya te has pajado/pensado en alguien de este grupo.',
                'Describe cómo te gustaría que te empotren contra la pared.',
                'Manda un audio gimiendo bajito mientras dices algo caliente.',
                'Dile a alguien qué ropa interior te imaginas que lleva.',
                'Escribe cómo te gustaría empezar un polvo con alguien del grupo.',
                'Describe la mirada que pondrías mientras te están cogiendo rico 🔥'
              ]
              await sendGif(sock, from, 'reto', 
                `🔥 *RETO CALIENTE:*\n\n${pickFresh(retos, `reto:${from}`, recentBotReplies, 6)}`
              )
              return
            }

            // ── VERDAD ────────────────────────────────────
            if (comando === 'verdad') {
              const truths = [
                '¿Con quién del grupo te daría más ganas de cometer una locura sexual?',
                '¿Qué parte del cuerpo de alguien del chat te calienta más?',
                '¿Alguna vez te has pajado/pensado en alguien de este grupo?',
                '¿Con quién del grupo te acostarías sin pensarlo dos veces?',
                '¿Qué tan rápido te mojarías/pondrías duro con la persona correcta?',
                '¿Cuál es tu fantasía secreta con alguien de este chat?',
                '¿A quién del grupo le comerías el cuello… o más abajo? 😈',
                '¿Qué indirecta sexual te prende más rápido?',
                '¿Alguna vez has tenido sueños húmedos con alguien del grupo?',
                '¿Con quién del grupo te gustaría quedarte a solas en una habitación?',
                '¿Qué tipo de beso te pone cachondo/a al instante?',
                '¿Alguna vez te han puesto muy caliente solo con mirarte?',
                '¿Qué parte de tu cuerpo te gustaría que alguien del grupo te toque?',
                '¿Con quién del grupo pisarías la línea de "solo amigos" sin dudar?',
                '¿Qué tan sucio te gusta que te hablen en la cama?',
                '¿Alguna vez has fingido inocencia pero estabas pensando cosas muy sucias?',
                '¿A quién del grupo le aceptarías un polvo sin compromiso?',
                '¿Qué te pone más: que te agarren fuerte o que te hablen sucio?',
                '¿Con quién del grupo te gustaría probar algo nuevo en la cama?',
                '¿Qué mirada de alguien aquí te ha hecho perder la cabeza?',

                // Más intensos y explícitos
                '¿Alguna vez te has tocado pensando en alguien de este grupo?',
                '¿Qué posición sexual te gustaría probar con alguien del chat?',
                '¿Con quién del grupo te daría más morbo follar?',
                '¿Qué prenda de ropa de alguien aquí te gustaría quitarle lentamente?',
                '¿Te gusta más que te cojan suave o que te empotren duro?',
                '¿Alguna vez has tenido que disimular una erección/humedad por alguien del grupo?',
                '¿Qué parte del cuerpo de alguien del chat te gustaría lamer?',
                '¿Con quién del grupo te gustaría hacer un audio o video caliente?',
                '¿Qué tan puta/puto te consideras en la cama?',
                '¿A quién del grupo le mandarías una foto tuya casi desnudo/a?',
                '¿Qué fantasía prohibida tienes con alguien de este grupo?',
                '¿Te gusta que te jalen el pelo mientras te cogen?',
                '¿Con quién del grupo te gustaría tener sexo oral?',
                '¿Qué tan rápido te correrías si alguien del chat te provocara en serio?'
              ]
              await sendGif(sock, from, 'verdad', 
                `🔥 *VERDAD CALIENTE:*\n\n${pickFresh(truths, `verdad:${from}`, recentBotReplies, 5)}`
              )
              return
            }

            // ── TRIVIA ────────────────────────────────────
            if (comando === 'trivia') {
              const questions = [
                { q: 'Qué planeta es conocido como el planeta rojo?', a: 'Marte' },
                { q: 'Cuántos lados tiene un hexágono?', a: '6' },
                { q: 'Qué lenguaje usa principalmente Node.js?', a: 'JavaScript' },
                { q: 'Capital de Colombia?', a: 'Bogotá' },
                { q: 'Cuánto es 9 x 7?', a: '63' },
                { q: 'Qué animal duerme casi todo el día?', a: 'Koala' },
                { q: 'Quién pintó la Mona Lisa?', a: 'Leonardo da Vinci' },
                { q: 'Qué océano separa América y Europa?', a: 'Atlántico' },
                { q: 'Quién fue el primero en llegar a la luna?', a: 'Neil Armstrong' },
                { q: 'Qué país tiene forma de bota?', a: 'Italia' },
                { q: 'Qué color se obtiene mezclando azul y amarillo?', a: 'Verde' },
                { q: 'Qué videojuego tiene creepers?', a: 'Minecraft' },
                { q: 'Cuántos continentes existen?', a: '7' },
                { q: 'Qué país inventó el anime?', a: 'Japón' },
                { q: 'Cuántos segundos tiene un minuto?', a: '60' },
                { q: 'Cuántos días tiene una semana?', a: '7' },
              ]
              const item = pickFresh(questions.map(q => `${q.q}||${q.a}`), `trivia:${from}`, recentBotReplies, 6)
              const [q, a] = item.split('||')
              const extras = [
                'A ver si el grupo tiene neuronas hoy 😭',
                'Nivel kinder avanzado. No la arruinen.',
                'El primero que falle queda humillado públicamente.',
                'Si fallas esto mejor duerme otro rato.',
                'El bot cree en ustedes… lamentablemente 😏',
              ]
              await sendGif(sock, from, 'trivia', `${pick(extras)}\n\nTrivia: ${q}\n\nRespuesta: ||${a}||`)
              return
            }

            // ── PPT ───────────────────────────────────────
            if (comando === 'ppt') {
              const options = ['piedra', 'papel', 'tijera']
              const userChoice = (args[0] || '').toLowerCase()
              
              if (!options.includes(userChoice)) { 
                await sendText(sock, from, 'Ejemplo: /ppt piedra\nO .ppt piedra @usuario\n\nOpciones: piedra, papel o tijera', [], 'ppt'); 
                return 
              }

              // Detectar si hay un objetivo en el grupo
              let target = null
              let targetNumber = null
              if (args[1] && args[1].startsWith('@')) {
                target = args[1]
                targetNumber = target.replace('@', '')
              }

              const botChoice = pick(options)
              const userWins = (userChoice === 'piedra' && botChoice === 'tijera') ||
                              (userChoice === 'papel' && botChoice === 'piedra') ||
                              (userChoice === 'tijera' && botChoice === 'papel')

              let result = ''

              if (target) {
                // === MODO VS GRUPO ===
                const winner = pick([senderNumber, targetNumber]) // Bot decide aleatoriamente con maldad
                
                result = `🪨 *PIEDRA, PAPEL O TIJERA - DUELO EN EL CHAT* 🪨\n\n`
                result += `@${senderNumber}: ${userChoice}\n`
                result += `${target}: ${pick(options)}\n\n`

                if (winner === senderNumber) {
                  result += pick([
                    `Ganaste tú. Increíble... hasta los ciegos pueden ver tu suerte hoy 😏`,
                    `Le ganaste a @${targetNumber}. Felicidades, acabas de humillar a alguien en público 🔥`,
                    `Victoria para @${senderNumber}. @${targetNumber} está en el suelo llorando en este momento 😂`,
                    `Ganaste. @${targetNumber} ahora mismo está cuestionando todas sus decisiones de vida`,
                    `Le ganaste... pero no te emociones, mañana te toca perder contra la vida real`
                  ])
                } else {
                  result += pick([
                    `Perdiste. @${targetNumber} te acaba de destruir como tu papá destruyó tu autoestima 😭`,
                    `Victoria aplastante para @${targetNumber}. Tú sigues siendo un perdedor nato`,
                    `Te acaban de humillar públicamente. ¿Cómo se siente ser tan mierda?`,
                    `@${targetNumber} te ganó. Como era de esperarse, hasta los mediocres te ganan`,
                    `Derrota humillante. Tu existencia ya era triste, ahora es trágica 😂`
                  ])
                }

              } else {
                // === MODO VS BOT ===
                if (userChoice === botChoice) {
                  result = pick([
                    'Empate. Qué sorpresa, dos perdedores chocando cabezas 😭',
                    'Empate. Ni ganaste ni perdiste, solo confirmaste que eres mediocre',
                    'Empate... hasta el universo se niega a darte una victoria',
                    'Empate. Patético. Ni contra un bot puedes destacar'
                  ])
                }
                else if (userWins) {
                  result = pick([
                    `Ganaste contra el bot. Disfrútalo, es lo más cerca que estarás de un logro en tu vida 😏`,
                    `Victoria. El bot se siente usado y tirado como un condón`,
                    `Le ganaste al bot. Mañana te recomiendo jugar contra niños de 5 años para mantener la racha`,
                    `Ganaste. Qué lindo, hasta los perdedores tienen su momento de gloria 🔥`
                  ])
                } else {
                  result = pick([
                    'Perdiste. Como tu papá cuando te concibió, pura decepción 😭',
                    'Perdiste. El bot te acaba de dar una clase de humildad gratis',
                    'Derrota. Tu vida ya era una mierda, gracias por confirmar',
                    'Perdiste contra un bot. Deberías replantearte seriamente tu existencia',
                    'Humillación total. Hasta las plantas tienen más dignidad que tú'
                  ])
                }
              }

              await sendGif(sock, from, 'ppt', 
                `🪨 *Piedra, Papel o Tijera*\n\n` +
                `${result}`, 
                target ? [sender, target.replace('@','')] : [sender]
              )
              return
            }
            // ── ELEGIR ────────────────────────────────────
            if (comando === 'elegir') {
              const choices = argText.split('|').map(s => s.trim()).filter(Boolean)
              if (choices.length < 2) { 
                await sendText(sock, from, 'Ejemplo: /elegir ir a gym | seguir siendo un deprimido | morir en el intento', [], 'elegir'); 
                return 
              }
              
              const chosen = pick(choices)
              
              const extras = [
                `Después de pensar mucho... *${chosen}* 😏\n\nEl bot ha hablado, ahora a sufrir.`,
                `El sistema analizó todas las opciones y eligió: *${chosen}* 🔥\n\nBuena suerte, la vas a necesitar.`,
                `De todas las opciones de mierda que pusiste, claramente ganó: *${chosen}* 🫣`,
                `El destino es cruel... y eligió *${chosen}* 😌`,
                `Análisis completo: *${chosen}* es la menos mala de tus ideas patéticas.`,
                `El bot decidió: *${chosen}*.\nQue Dios te agarre confesado.`,
                `Después de un profundo análisis existencial: *${chosen}* 😂`,
                `Elegí *${chosen}* porque claramente mereces esto.`,
                `La ruleta de la desgracia se detuvo en: *${chosen}* 😈`,
                `El chat entero lo sabía... pero igual salió *${chosen}*`,
                `Elegí *${chosen}* para que aprendas a tomar mejores decisiones en la vida.`,
                `Resultado final: *${chosen}*.\nFelicidades, encontraste una nueva forma de joderte.`,
              ]
              
              await sendGif(sock, from, 'elegir', 
                `🎲 *EL BOT ELIGIÓ:*\n\n${pick(extras)}`
              )
              return
            }

            // ── TOP ───────────────────────────────────────
            if (comando === 'top') {
              if (!isGroup || !(await ensureGroupMeta())) { await sendText(sock, from, 'El top funciona en grupos.', [], 'top'); return }
              const title = argText || 'del grupo'
              const members = shuffled(meta.participants.map(p => p.id||p.phoneNumber||p.lid).filter(Boolean)).slice(0, 5)
              const lines = members.map((jid, i) => `${i+1}. @${dn(jid)}`)
              await sendGif(sock, from, 'top', `Top ${title}\n\n${lines.join('\n')}`, members)
              return
            }

            // ── PAREJA ────────────────────────────────────
            if (comando === 'pareja') {
              if (!isGroup || !(await ensureGroupMeta())) { 
                await sendText(sock, from, 'Ese comando solo funciona en grupos.', [], 'pareja'); 
                return 
              }
              
              const members = meta.participants.map(p => p.id||p.phoneNumber||p.lid).filter(Boolean)
              if (members.length < 2) { 
                await sendText(sock, from, 'Necesito al menos dos personas en el grupo.', [], 'pareja'); 
                return 
              }

              const first = pick(members)
              let second = pick(members)
              while (sameJid(first, second) && members.length > 1) second = pick(members)

              const frases = [
                `El bot detectó que @${dn(first)} y @${dn(second)} deberían estar cogiendo ahora mismo 🔥`,
                `Química peligrosa detectada entre @${dn(first)} y @${dn(second)}... ya se imaginan desnudos 😏`,
                `Pareja del año: @${dn(first)} y @${dn(second)}. El chat ya huele a sexo 🫦`,
                `El sistema confirma: @${dn(first)} quiere partirle el culo a @${dn(second)}`,
                `@${dn(first)} y @${dn(second)} tienen tanta tensión que deberían irse a un motel ya 😈`,
                `Hot match del grupo: @${dn(first)} y @${dn(second)}. Que alguien les consiga condones`,
                `El radar sexual del bot dice que @${dn(first)} y @${dn(second)} van a terminar follando 🔥`,
                `@${dn(first)} mira a @${dn(second)} como si quisiera comerle entero/a 😏`,
                `Pareja prohibida detectada: @${dn(first)} + @${dn(second)} = embarazo seguro 😂`,
                `El bot apostó que @${dn(first)} y @${dn(second)} ya se han imaginado en la cama`,
                `@${dn(first)} y @${dn(second)} son esa combinación de "se ven bien juntos pero van a destruir sus vidas"`,
                `Tensión sexual tan alta entre @${dn(first)} y @${dn(second)} que hasta el bot se puso cachondo`,
                `Confirmado: @${dn(first)} quiere que @${dn(second)} le haga cosas muy sucias 🖤`,
                `La pareja que nadie pidió pero todos quieren ver: @${dn(first)} y @${dn(second)} 😈`,
                `@${dn(first)} y @${dn(second)} deberían dejar de disimular y empezar a gemir ya`,
              ]

              await sendGif(sock, from, 'pareja', 
                `💞 *PAREJA DETECTADA*\n\n${pick(frases)}`, 
                [first, second]
              )
              return
            }

            // ── RULETA ────────────────────────────────────
            if (comando === 'ruleta') {
              if (!isGroup || !(await ensureGroupMeta())) { 
                await sendText(sock, from, 'La ruleta funciona solo en grupos.', [], 'ruleta'); 
                return 
              }
              
              const members = meta.participants.map(p => p.id||p.phoneNumber||p.lid).filter(Boolean)
              if (members.length < 2) { 
                await sendText(sock, from, 'Necesito al menos dos personas en el grupo para girar la ruleta.', [], 'ruleta'); 
                return 
              }

              const chosen = pick(members)
              
              const ruletas = [
                `🎰 La ruleta giró y le tocó la peor suerte a: @${dn(chosen)}\n\nQue Dios te agarre confesado/a 😈`,
                `¡Boom! La ruleta eligió a @${dn(chosen)}. Hoy vas a sufrir en público 🔥`,
                `El destino es una hija de puta... y señaló a @${dn(chosen)} 😏`,
                `@${dn(chosen)} acaba de ser sacrificado/a por la ruleta del caos 😂`,
                `La ruleta giró... y como siempre, eligió joder a @${dn(chosen)}`,
                `Felicidades @${dn(chosen)}, eres el/la nuevo/a juguete del chat 🎲`,
                `El sistema detectó a la víctima perfecta: @${dn(chosen)}\n\nQue empiece el show`,
                `@${dn(chosen)} fue seleccionado/a para pagar los pecados de todo el grupo 😭`,
                `Ruleta rusa emocional activada. Le tocó a @${dn(chosen)}... suerte, la vas a necesitar`,
                `Después de girar con odio: @${dn(chosen)} es la nueva estrella del sufrimiento 🔥`,
                `La ruleta no perdona... y hoy decidió humillar a @${dn(chosen)}`,
                `@${dn(chosen)}, sal de tu zona de confort... o mejor dicho, te sacaron a la fuerza 😈`
              ]

              await sendGif(sock, from, 'ruleta', 
                `🎲 *RULETA DEL CAOS*\n\n${pick(ruletas)}`, 
                [chosen]
              )
              return
            }

            // ── PREGUNTA ──────────────────────────────────
            if (comando === 'pregunta') {
              const questions = [
                '¿Con quién del grupo te daría más ganas de besarte y después seguir con algo más intenso?',
                '¿A quién del chat dejarías que te arrincone contra la pared sin oponer resistencia? 😈',
                '¿Quién del grupo tiene cara de provocar toda la noche y luego hacerse el/la inocente?',
                '¿Con quién del grupo hay tanta tensión sexual que ya se nota en el chat?',
                '¿A quién del grupo le aceptarías una invitación a solas sin pensarlo dos veces?',
                '¿Quién del chat parece que besa demasiado rico solo por cómo habla y te mira?',
                '¿Con quién del grupo dormir en la misma cama sería una muy mala (y buena) idea?',
                '¿Quién tiene más energía de "te voy a tentar hasta que no aguantes"? 🔥',
                '¿A quién del grupo le dejarías susurrarte cosas sucias al oído?',
                '¿Con quién del chat claramente tienes ganas escondidas de hacer algo más que hablar?',
                '¿Quién del grupo parece que perdería el control más rápido en un momento caliente?',
                '¿A quién del grupo le seguirías el juego aunque sepas que terminarían desnudos?',
                '¿Quién del chat te calienta más solo con aparecer en el grupo?',
                '¿Con quién del grupo te imaginas teniendo un polvo rápido y sin compromiso?',
                '¿A quién del grupo le comerías el cuello sin pensarlo mucho? 😏',
                '¿Quién tiene pinta de ser tierno/a en la calle pero muy puta/puto en la cama?',
                '¿Con quién del grupo te gustaría probar algo nuevo y un poco prohibido?',
                '¿Quién del chat te pone más cachondo/a cuando coquetea?',
                '¿A quién del grupo le mandarías un audio gimiendo si te atrevieras?',
                '¿Con quién del grupo claramente terminarían follando si se quedan solos/as?'
              ]
              await sendGif(sock, from, 'pregunta', 
                `🔥 *PREGUNTA CALIENTE:*\n\n${pickFresh(questions, `preg:${from}`, recentBotReplies, 5)}`
              )
              return
            }

            // ── YO NUNCA ──────────────────────────────────
            if (comando === 'yonunca') {
              const prompts = [
                'Yo nunca he fantaseado sexualmente con alguien de este grupo.',
                'Yo nunca me he tocado pensando en alguien del chat 😈',
                'Yo nunca he tenido un sueño húmedo con alguien de aquí.',
                'Yo nunca he coqueteado sabiendo que quería terminar en la cama.',
                'Yo nunca he besado a alguien y después quise seguir mucho más abajo.',
                'Yo nunca he mandado mensajes subidos de tono estando cachondo/a.',
                'Yo nunca he imaginado cómo gemiría alguien del grupo.',
                'Yo nunca he provocado a alguien solo para ponérselo duro/mojado.',
                'Yo nunca he querido que me agarren fuerte contra la pared.',
                'Yo nunca he fantaseado con follar con alguien de este chat.',
                'Yo nunca he leído mensajes y me he puesto caliente en público.',
                'Yo nunca he dicho "solo un beso" sabiendo que quería todo.',
                'Yo nunca he mirado a alguien del grupo con ganas de quitarse la ropa.',
                'Yo nunca me he masturbado después de una conversación con alguien aquí.',
                'Yo nunca he tenido tensión sexual tan fuerte que se notaba.',
                'Yo nunca he querido que me hablen sucio mientras me cogen.',
                'Yo nunca he imaginado cómo se vería alguien del grupo desnudo.',
                'Yo nunca he dejado que alguien me arrincone y me bese el cuello.',
                'Yo nunca he coqueteado con la intención clara de terminar en la cama.',
                'Yo nunca he sentido ganas de comerme a alguien entero/a del grupo 🔥'
              ]
              await sendGif(sock, from, 'yonunca', 
                `🍷 *YO NUNCA... (Versión Caliente)*\n\n${pickFresh(prompts, `yon:${from}`, recentBotReplies, 5)}`
              )
              return
            }
            // ── SUERTE ────────────────────────────────────
            if (comando === 'suerte') {
              const pct = Math.floor(Math.random() * 101)
              let luck = ''

              if (pct >= 90) {
                luck = pick([
                  'Hoy estás imparable... aprovéchalo antes de que la vida te humille de nuevo 🌟',
                  'Suerte altísima. Mañana seguro te toca una decepción épica para compensar 😏',
                  'El universo te está dando cariño... sospechosamente raro 🔥'
                ])
              } 
              else if (pct >= 70) {
                luck = pick([
                  'Día bueno. Disfrútalo, no te acostumbres 🫣',
                  'Suerte decente. Al menos hoy no vas a llorar... probablemente',
                  'Vas bien, no la vayas a cagar como siempre'
                ])
              } 
              else if (pct >= 40) {
                luck = pick([
                  'Día meh. Ni bueno ni malo, solo mediocre... como tu vida 😭',
                  'Suerte normalita. Espera lo de siempre: decepciones suaves',
                  'Podría estar peor... pero también podría estar mucho mejor'
                ])
              } 
              else if (pct >= 20) {
                luck = pick([
                  'Cuidado hoy... el universo te tiene en la mira 😬',
                  'Suerte baja. Recomiendo quedarte en la cama viendo el techo',
                  'Hoy no es tu día. Mejor no tomar decisiones importantes'
                ])
              } 
              else {
                luck = pick([
                  'Suerte de mierda 💀 La vida te está escupiendo en la cara hoy',
                  'Hoy mejor ni salgas de casa, te puede caer un meteorito',
                  'El porcentaje más bajo posible. Felicidades, eres un imán de desgracias',
                  'Suerte tan baja que hasta el bot siente pena por ti 😭'
                ])
              }

              await sendGif(sock, from, 'suerte', 
                `🎰 *SUERTE DE HOY*\n\n` +
                `@${senderNumber} tiene un *${pct}%* de suerte\n\n` +
                `${luck}`, 
                [sender]
              )
              return
            }

            // ── REVERSE ───────────────────────────────────
            if (comando === 'reverse') {
              if (!argText) { await sendText(sock, from, 'Ejemplo: /reverse el bot es genio', [], 'reverse'); return }
              await sendGif(sock, from, 'reverse', `🔄 ${argText.split('').reverse().join('')}`)
              return
            }

            // ── COMANDOS +18 ──────────────────────────────
            if (['caliente','coquetear18','hotship','verdad18','reto18'].includes(comando)) {
              if (!isGroup) { 
                await sendText(sock, from, 'Los comandos +18 solo funcionan en grupos.', [], comando); 
                return 
              }
              if (!getGroupSettings(from).adult) { 
                await sendText(sock, from, 'Modo +18 está apagado. Un admin puede activarlo con /modo18 on', [], comando); 
                return 
              }
              if (['coquetear18','hotship'].includes(comando) && !target) { 
                await sendText(sock, from, `Ejemplo: /${comando} @usuario`, [], comando); 
                return 
              }

              const adultPhrases = {
                caliente: [
                  'Modo +18 activado 🔥 El chat se va a poner bien caliente, suelta lo que tengas',
                  'Tensión sexual al máximo 😈 Manda algo que deje a alguien mojado/a',
                  'Coqueteo sin censura: provoca fuerte, no seas tímido/a',
                  'El modo caliente está ON. Haz que alguien se imagine cosas sucias 🫦',
                  'Tiempo de poner el chat húmedo... suelta tu indirecta más peligrosa',
                  'Modo pervertido activado. A ver qué tan cabrón/a eres 🔥',
                ],

                coquetear18: [
                  `@${senderNumber} está comiéndose con la mirada a @${targetNumber} 😈`,
                  `@${senderNumber} le acaba de tirar una indirecta a @${targetNumber} que claramente termina en gemidos`,
                  `@${senderNumber} quiere que @${targetNumber} sepa que le comería el cuello... y más abajo 🫦`,
                  `@${senderNumber} está provocando a @${targetNumber} con intenciones muy sucias 🔥`,
                  `@${senderNumber} y @${targetNumber} ya tienen cara de querer follar en cualquier momento`,
                  `@${senderNumber} le está poniendo la verga/panocha dura a @${targetNumber} sin tocarlo/a`,
                  `@${senderNumber} miró a @${targetNumber} como si quisiera empotrarlo/a contra la pared`,
                  `@${senderNumber} y @${targetNumber} tienen tanta tensión que ya se nota en el aire 😏`,
                ],

                hotship: [
                  `Hot ship del grupo: @${senderNumber} y @${targetNumber} tienen *${Math.floor(Math.random()*101)}%* de probabilidad de terminar cogiendo esta semana 🔥`,
                  `El bot detectó que @${senderNumber} y @${targetNumber} deberían follar cuanto antes 😈`,
                  `Tensión sexual entre @${senderNumber} y @${targetNumber}: nivel PELIGROSO de humedad 🫦`,
                  `@${senderNumber} + @${targetNumber} = gemidos asegurados y ropa en el suelo`,
                  `Hot ship confirmado. Estos dos van a terminar desnudos más temprano que tarde`,
                  `El sistema recomienda no dejar solos a @${senderNumber} y @${targetNumber}... o sí, déjalos 🔥`,
                ],

                verdad18: [
                  'Verdad +18: ¿Con quién de este grupo te gustaría tener un polvo salvaje sin compromiso?',
                  'Verdad +18: ¿Qué parte del cuerpo de alguien aquí te pone más cachondo/a?',
                  'Verdad +18: ¿Alguna vez te masturbaste pensando en alguien de este grupo?',
                  'Verdad +18: ¿Te gusta que te hablen muy sucio mientras te cogen?',
                  'Verdad +18: ¿Con quién del grupo te imaginas teniendo sexo oral?',
                  'Verdad +18: ¿Prefieres que te cojan suave o que te empotren duro contra la pared?',
                  'Verdad +18: ¿Qué fantasía prohibida tienes con alguien de este chat?',
                  'Verdad +18: ¿Te gusta que te jalen el pelo y te den nalgadas?',
                  'Verdad +18: ¿A quién del grupo le comerías el culo sin pensarlo?',
                  'Verdad +18: ¿Qué tan puta/puto eres realmente en la cama?',
                ],

                reto18: [
                  'Reto +18: Elige a alguien y dile exactamente qué le harías si se quedaran solos/as.',
                  'Reto +18: Manda un audio gimiendo bajito el nombre de alguien del grupo.',
                  'Reto +18: Describe con detalle cómo le comerías el cuello y bajarías poco a poco.',
                  'Reto +18: Dile a alguien qué prenda de ropa le quitarías primero y por qué.',
                  'Reto +18: Escribe el mensaje más sucio y directo que te atrevas.',
                  'Reto +18: Confiesa si ya te has masturbado pensando en alguien de este grupo.',
                  'Reto +18: Describe cómo te gustaría que te agarren fuerte mientras te besan.',
                  'Reto +18: Manda una foto o audio provocativo (dentro de lo que te atrevas).',
                  'Reto +18: Dile a alguien del grupo una fantasía que tienes con él/ella.',
                  'Reto +18: Describe tu posición sexual favorita y por qué te gusta tanto.'
                ]
              }

              let message = pick(adultPhrases[comando])
              
              await sendGif(sock, from, comando, 
                `🔥 *${comando.toUpperCase()} +18*\n\n${message}`, 
                target ? [sender, target] : [sender]
              )
              return
            }
            // ── DADO ──────────────────────────────────────
            if (comando === 'dado') {
              const val = Math.floor(Math.random() * 6) + 1
              
              const comments = {
                1: 'Miseria pura 💀\nLa vida te escupió en la cara otra vez',
                2: 'Casi nada 😭\nHasta el destino se burla de ti',
                3: 'Mediocridad digna 😌\nComo tu existencia: ni bueno ni malo, solo meh',
                4: 'Decente 😏\nAl menos hoy no fuiste un fracaso total',
                5: 'Buena tirada 🔥\nDisfrútalo, mañana seguro te toca mierda',
                6: '¡CRÍTICO! 🌟\nEl universo te dio cariño... sospechosamente raro'
              }

              const extras = {
                1: [
                  'Deberías replantearte tu vida después de esto',
                  'Hasta los muertos tienen más suerte que tú',
                  'Esto es una señal divina para que te quedes en la cama'
                ],
                2: [
                  'Tan cerca y tan lejos... la historia de tu vida',
                  'Casi... como cuando casi triunfas en algo',
                  'El dado te odia un poquito menos que ayer'
                ],
                3: [
                  'Tan promedio que da pena',
                  'Ni emoción ni decepción, solo vacío existencial',
                  'La mediocridad te abraza como siempre'
                ],
                4: [
                  'Por fin algo decente, no te acostumbres',
                  'Aceptable... viniendo de ti es casi un milagro',
                  'Hoy no fuiste completamente inútil'
                ],
                5: [
                  'Buena, crack. Mañana vuelves a ser un perdedor',
                  'Te salió decente, aprovéchalo antes de que la vida te humille',
                  'Casi un crítico... pero te quedaste corto como siempre'
                ],
                6: [
                  '¡CRÍTICO! Disfruta este momento, no se va a repetir',
                  'El dado te ama... por hoy',
                  '¡Por fin! Hasta los bots estamos impresionados'
                ]
              }

              const finalComment = `${comments[val]}\n\n${pick(extras[val])}`

              await sendGif(sock, from, 'dado', 
                `🎲 *TIRO DE DADO*\n\n` +
                `@${senderNumber} sacó un **${val}**\n\n` +
                `${finalComment}`, 
                [sender]
              )
              return
            }

            // ── MONEDA ────────────────────────────────────
            if (comando === 'moneda') {
              const result = Math.random() < 0.5 ? 'cara' : 'sello'
              
              const comments = {
                cara: pick([
                  'Cara! El universo te dio una migaja de esperanza 😌',
                  'Cara! Hasta el destino tiene días buenos... hoy fue uno de ellos',
                  'Cara! Felicidades, lograste algo en tu miserable existencia 🔥',
                  'Cara! El bot está sorprendido, normalmente te va de mierda',
                  'Cara! Disfrútalo, mañana seguro te toca puro fracaso otra vez'
                ]),
                sello: pick([
                  'Sello! Como era de esperarse... pura decepción 😭',
                  'Sello! El universo te sigue escupiendo en la cara',
                  'Sello! Ni la moneda te quiere dar una alegría',
                  'Sello! Tu suerte sigue siendo tan patética como siempre 🫣',
                  'Sello! Otro recordatorio de que la vida te tiene en la friendzone'
                ])
              }

              await sendGif(sock, from, 'moneda', 
                `🪙 *TIRO DE MONEDA*\n\n` +
                `@${senderNumber} sacó: **${result.toUpperCase()}**\n\n` +
                `${comments[result]}`, 
                [sender]
              )
              return
            }

            // ── 8BALL ─────────────────────────────────────
            if (comando === '8ball') {
              if (!argText) { 
                await sendText(sock, from, 'Ejemplo: /8ball voy a ser rico?\nO .8ball me va a dejar mi ex?', [], '8ball'); 
                return 
              }

              const answers = [
                'Sí, definitivamente 🌟\n...en tus sueños, campeón',
                'No lo creo 😌\nY con tu suerte, definitivamente no',
                'Las señales dicen que sí 😏\nPero las señales también te mintieron antes',
                'Mejor no contar con eso 😭\nTu vida ya es suficientemente triste',
                'Sin duda 🔥\nDije "sin duda" pero en realidad sí tengo dudas',
                'Muy dudoso 🫣\nTanto como tu futuro',
                'Pregunta de nuevo luego 👀\nO mejor, no preguntes y sigue sufriendo',
                'Es casi seguro 😌\n"Casi" siendo la palabra clave de tu existencia',
                'Mis fuentes dicen que no 💀\nY mis fuentes nunca se equivocan',
                'El futuro está movido… nadie sabe 🫦\nEspecialmente tú con tus decisiones de mierda',
                
                // Más cabrones y con humor negro
                'Sí, claro... y yo soy virgen 🤡',
                'Las estrellas dicen que no 💀\nY las estrellas te están viendo con pena',
                'Probablemente sí 😏\nPero la probabilidad de que la cagues es más alta',
                'Absolutamente no. Ni en esta vida ni en la próxima',
                'El universo te dice "jajajaja, buena suerte con eso"',
                'Sí... cuando los cerdos vuelen y tú dejes de ser un desastre',
                'Mis bolas mágicas dicen que estás jodido',
                'Muy positivo... para otra persona, no para ti',
                'No. Y duele más porque ya lo sabías',
                'Pregúntale a tu mamá, ella sabe mejor que nadie lo inútil que eres'
              ]

              const response = pick(answers)

              await sendGif(sock, from, '8ball', 
                `🔮 *8BALL HA HABLADO*\n\n` +
                `❓ *${argText}*\n\n` +
                `${response}`, 
                [sender]
              )
              return
            }
// ── COMANDOS ADMIN ─────────────────────────────
// ── COMANDOS ADMIN ─────────────────────────────
const adminCommands = new Set([
  'kick','banear','promote','demote','warn','unwarn','warnings',
  'cerrargrupo','abrirgrupo','todos','link','del','modo18','antilink',
])

if (adminCommands.has(comando)) {
  if (!isGroup) {
    await sendText(sock, from, 'Ese comando solo funciona en grupos.', [], comando)
    return
  }
  if (!(await ensureGroupMeta())) {
    await sendText(sock, from, 'No pude obtener info del grupo. Intenta de nuevo.', [], comando)
    return
  }
}

// ── ANTILINK ──────────────────────────────────
if (comando === 'antilink') {
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  const val = (args[0]||'').toLowerCase()
  if (!['on','off'].includes(val)) {
    const estado = getGroupSettings(from).antilink ? 'ON' : 'OFF'
    await sock.sendMessage(from, {
      text: `🔗 Anti-link está: *${estado}*\nUsa */antilink on* para activar\nUsa */antilink off* para desactivar`
    }, sendOptions())
    return
  }
  getGroupSettings(from).antilink = val === 'on'
  await sock.sendMessage(from, {
    text: val === 'on'
      ? '⛔ *Anti-link ACTIVADO.* Los links serán eliminados automáticamente.'
      : '✅ *Anti-link DESACTIVADO.* Los links ahora se permiten.'
  }, sendOptions())
  return
}

// ── CERRAR/ABRIR GRUPO ────────────────────────
if (comando === 'cerrargrupo' || comando === 'abrirgrupo') {
  if (!isGroup) {
    await sendText(sock, from, 'Ese comando solo funciona en grupos.', [], comando)
    return
  }
// PON ESTO EN SU LUGAR:
let meta
try {
  meta = await sock.groupMetadata(from)
} catch (e) {
  await sendText(sock, from, 'No pude obtener info del grupo.', [], comando)
  return
}
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  if (!(await requireBotAdmin(sock, from, isBotAdmin))) return

  const close = comando === 'cerrargrupo'
  let ok = false
  try {
    await sock.groupSettingUpdate(from, close ? 'announcement' : 'not_announcement')
    ok = true
  } catch (e1) {
    // fallback con la API alterna
    try {
      await sock.groupSettingUpdate(from, close ? 'locked' : 'unlocked')
      ok = true
    } catch (e2) {
      await sendText(sock, from, `No pude ${close ? 'cerrar' : 'abrir'} el grupo. ${e2.message || e1.message}`, [], comando)
      return
    }
  }
  if (!ok) return

  const message = close ? pick([
    '🔒 *GRUPO CERRADO*\n\nSolo los admins pueden hablar ahora. El resto: a callar 😌',
    '🔒 Grupo cerrado con éxito.\nQue empiece el silencio incómodo 💀',
    '🔒 Modo "cállense todos" activado 😏',
  ]) : pick([
    '🔓 *GRUPO ABIERTO*\n\nQue vuelva el desastre 🔥',
    '🔓 Grupo abierto. Libertad concedida... que Dios se apiade 😈',
    '🔓 Modo caos restaurado. Bienvenidos de nuevo ',
  ])

  await sendGif(sock, from, comando, message)
  return
}
    // ── KICK/BANEAR ────────────────────────────────
            // ── /removeme — auto-kick (oculto del menú) ──
            if (comando === 'removeme' || comando === 'sacame' || comando === 'salirme') {
              if (!isGroup) {
                await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }).catch(() => {})
                return
              }
              if (!(await ensureGroupMeta())) return
              if (!(await requireBotAdmin(sock, from, isBotAdmin))) return
              // Ache no se puede sacar a sí mismo via este comando (escudo).
              if (isAcheJid(sender)) {
                await sock.sendMessage(from, { text: '👑 Ache no se va de aquí, mi amor.', mentions: [sender] }, sendOptions())
                return
              }
              const targetP = findParticipant(meta, sender)
              const jidToRemove = participantActionJid(targetP, sender)
              try {
                await sock.sendMessage(from, {
                  text: `👋 @${dn(sender)} se sacó del grupo a sí mismo. Respect.`,
                  mentions: [sender]
                }, sendOptions())
                await updateParticipant(sock, from, jidToRemove, 'remove')
              } catch (e) {
                await sock.sendMessage(from, { text: `No pude sacarte 😭 (${e.message})` }, sendOptions())
              }
              return
            }

            if (comando === 'kick' || comando === 'banear') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              if (!target) {
                await sendText(sock, from, `Ejemplo: /${comando} @usuario`, [], comando);
                return
              }
              if (!(await requireBotAdmin(sock, from, isBotAdmin))) return

              // VIDA EXTRA: si el target tiene vida activa, NO se puede kickear
              const targetVidaP = getUserProfile(target)
              if (targetVidaP.extraLifeUntil && targetVidaP.extraLifeUntil > Date.now() && !isAcheJid(sender) && !isOwner) {
                const mins = Math.ceil((targetVidaP.extraLifeUntil - Date.now()) / 60000)
                // Consumir la vida extra
                targetVidaP.extraLifeUntil = 0
                await saveUserMemory()
                await sock.sendMessage(from, {
                  text: `🌱 *VIDA EXTRA USADA* — @${dn(target)} tenía vida extra (${mins} min restantes). El kick fue bloqueado y se consumió 1 vida.`,
                  mentions: [target]
                }, sendOptions())
                return
              }

              const targetP = findParticipant(meta, target)
              const jidToRemove = participantActionJid(targetP, target)

              const phrases = [
                `Adiós @${dn(target)} 💀\nEl chat ya se siente más ligero sin tu presencia`,
                `@${dn(target)} fue expulsado/a como se merece. El grupo agradece tu sacrificio 😈`,
                `Se fue @${dn(target)}. Que la puerta te dé en el culo de regreso 🔥`,
                `@${dn(target)} ha sido kickeado/a. El nivel de IQ del grupo acaba de subir`,
                `Expulsado/a con éxito: @${dn(target)}\nQue te vaya bien... o no, realmente no nos importa`,
                `@${dn(target)} ya no forma parte de esta familia disfuncional 😂`,
                `El bot cumplió su deber: @${dn(target)} fue enviado/a a la mierda`,
                `@${dn(target)} fue removido/a por toxicidad... irónicamente`,
                `Kick ejecutado. @${dn(target)} ahora es problema de otro grupo`,
                `Adiós @${dn(target)} 👋\nNo vuelvas... o sí, para que te volvamos a echar`,
                `@${dn(target)} fue baneado/a del chat. Que descanse en paz su reputación`,
                `El sistema decidió que @${dn(target)} ya era demasiado para nuestros estándares bajos`,
              ]

              try {
            recentlyKicked.add(jidToRemove)
recentKickActors.set(numberFromJid(jidToRemove), numberFromJid(sender))
setTimeout(() => recentKickActors.delete(numberFromJid(jidToRemove)), 10000)
await updateParticipant(sock, from, jidToRemove, 'remove')
                
                await sendGif(sock, from, comando, 
                  `🚪 *EXPULSIÓN CONFIRMADA*\n\n${pick(phrases)}`, 
                  [target]
                )
                
                addKarma(from, target, -15)
              } catch (e) {
                console.log('Error kick:', e.message)
                await sendText(sock, from, 
                  `No pude expulsar a @${dn(target)}.\n${e.message}`, 
                  [target], 
                  comando
                )
              }
              return
            }

            // ── PROMOTE/DEMOTE ────────────────────────────
if (comando === 'promote' || comando === 'demote') {
  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
  if (!target) {
    await sock.sendMessage(from, { text: `Ejemplo: /${comando} @usuario` }, sendOptions())
    return
  }
  if (!(await requireBotAdmin(sock, from, isBotAdmin))) return

  const targetP = findParticipant(meta, target)
  const actionJid = participantActionJid(targetP, target)

  try {
    await updateParticipant(sock, from, actionJid, comando === 'promote' ? 'promote' : 'demote')

    let message = ''

    if (comando === 'promote') {
      message = pick([
        `¡Felicidades @${dn(target)}! Ahora eres admin 🎉\nNo la vayas a cagar... como siempre`,
        `@${dn(target)} ascendió a admin. El poder corrompe... que empiece el desastre 😈`,
        `Promovido/a con éxito: @${dn(target)}\nQue Dios se apiade del grupo`,
        `@${dn(target)} ahora es admin. El chat acaba de volverse más peligroso 🔥`,
        `Admin nuevo detectado: @${dn(target)}\nAbusa del poder responsablemente... o no, me da igual`,
        `Le di poder a @${dn(target)}. Si el grupo se destruye, fue tu culpa`
      ])
    } else {
      message = pick([
        `Demovido/a sin piedad: @${dn(target)}\nBienvenido de nuevo al lado oscuro 😭`,
        `@${dn(target)} ya no es admin. El karma es una perra`,
        `Se le bajó los humos a @${dn(target)}. Ya no manda aquí 💀`,
        `@${dn(target)} fue destituido/a. El poder era demasiado para ti`,
        `Demote ejecutado. @${dn(target)} volvió a ser un mortal común... qué tristeza`,
        `Adiós poder: @${dn(target)} ya no es admin.\nQue disfrutes tu regreso a la mediocridad`
      ])
    }

    await sock.sendMessage(from, {
      text: `🔧 *${comando.toUpperCase()} EJECUTADO*\n\n${message}`,
      mentions: [target]
    }, sendOptions())

    addKarma(from, target, comando === 'promote' ? 8 : -5)
  } catch (e) {
    await sock.sendMessage(from, {
      text: `No pude ${comando === 'promote' ? 'promover' : 'degradar'} a @${dn(target)}.\n${e.message}`,
      mentions: [target]
    }, sendOptions())
  }
  return
}

            // ── WARN/UNWARN/WARNINGS ──────────────────────
            if (comando === 'warn') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              if (!target) { await sendText(sock, from, 'Ejemplo: /warn @usuario', [], 'warn'); return }
              const key = warningKey(from, target)
              const count = (warnings.get(key)||0) + 1
              warnings.set(key, count)
              await sendGif(sock, from, 'warn',
                `@${dn(target)} recibió advertencia *${count}/${WARN_LIMIT}* ⚠️\n${count >= WARN_LIMIT ? 'Límite alcanzado. Consecuencias inminentes 💀' : 'Que no sea la última 😏'}`,
                [target]
              )
              addKarma(from, target, -3)
              if (count >= WARN_LIMIT && isBotAdmin) {
                const targetP = findParticipant(meta, target)
                await updateParticipant(sock, from, participantActionJid(targetP, target), 'remove').catch(() => {})
                warnings.delete(key)
              }
              return
            }

            if (comando === 'unwarn') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              if (!target) { await sendText(sock, from, 'Ejemplo: /unwarn @usuario', [], 'unwarn'); return }
              const key = warningKey(from, target)
              const count = Math.max(0, (warnings.get(key)||0) - 1)
              if (count) warnings.set(key, count); else warnings.delete(key)
              await sendGif(sock, from, 'unwarn', `Advertencias de @${dn(target)}: ${count}/${WARN_LIMIT} 😌`, [target])
              addKarma(from, target, 2)
              return
            }

            if (comando === 'warnings') {
              if (!target) { await sendText(sock, from, 'Ejemplo: /warnings @usuario', [], 'warnings'); return }
              const count = warnings.get(warningKey(from, target)) || 0
              await sendGif(sock, from, 'warnings', `Advertencias de @${dn(target)}: ${count}/${WARN_LIMIT}`, [target])
              return
            }

       

      

            // ── TODOS ─────────────────────────────────────
      // PON ESTO:
if (comando === 'todos') {
  let meta
  try {
    meta = await sock.groupMetadata(from)
  } catch (e) {
    await sendText(sock, from, 'No pude obtener info del grupo.', [], 'todos')
    return
  }

  if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return

  const members = meta.participants
    .map(p => p.id || p.phoneNumber || p.lid)
    .filter(Boolean)
    .filter(jid => !String(jid).includes(':')) // filtra LIDs raros

  if (!members.length) {
    await sendText(sock, from, 'No pude obtener los miembros del grupo.', [], 'todos')
    return
  }

  const mentions = members.map(m => `@${dn(m)}`).join(' ')
  const textos = [
    `📢 **ATENCIÓN, PLEBEYOS** 📢\n\n${argText || 'El admin tiene algo que decir.'}`,
    `📢 **TODO EL MUNDO DESPIERTA** 📢\n\n${argText || 'Ha hablado el que manda.'}`,
    `📢 **MENSAJE GENERAL** 📢\n\n${argText || 'El admin requiere su atención inmediata.'}`,
    `📢 **CONVOCATORIA OBLIGATORIA** 📢\n\n${argText || 'Reúnanse, miserables.'}`,
    `📢 **ALERTA ROJA EN EL GRUPO** 📢\n\n${argText || 'El jefe tiene algo importante que decir.'}`,
    `📢 **TODOS AL CHAT, CARAJO** 📢\n\n${argText || 'El admin viene a joderles la existencia.'}`
  ]
  const mensajeFinal = pick(textos)
  await sendGif(sock, from, 'todos',
    `${mensajeFinal}\n\n${mentions}`,
    members
  )
  return
}

            // ── LINK ──────────────────────────────────────
            if (comando === 'link') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              if (!(await requireBotAdmin(sock, from, isBotAdmin))) return

              try {
                const code = await sock.groupInviteCode(from)
                const link = `https://chat.whatsapp.com/${code}`

                const frases = [
                  `🔗 *Aquí tienes el link del grupo, mortal:*\n\n${link}\n\nCompártelo con cuidado... o no, me da igual 😂`,
                  `🔗 *Link generado con éxito*\n\n${link}\n\nÚsalo antes de que alguien lo abuse y nos llenen de gente rara`,
                  `🔗 *El portal al caos ha sido abierto:*\n\n${link}`,
                  `🔗 Link del grupo:\n${link}\n\nNo lo mandes a ex tóxicos... o sí, quiero drama 🔥`,
                  `🔗 Aquí está el link, admin:\n${link}\n\nQue entre quien tenga que entrar... y sufra quien tenga que sufrir 😈`
                ]

                await sendGif(sock, from, 'link', pick(frases))
              } catch (e) {
                await sendText(sock, from, 
                  `❌ No pude obtener el link del grupo.\n${e.message}`, 
                  [], 
                  'link'
                )
              }
              return
            }

            // ── MODO18 ────────────────────────────────────
           if (comando === 'modo18' || comando === 'modo18on' || comando === 'modo18off') {
    if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return

    // /modo18on y /modo18off son atajos sin argumentos
    let value = (args[0] || '').toLowerCase()
    if (comando === 'modo18on') value = 'on'
    else if (comando === 'modo18off') value = 'off'

    if (!['on', 'off'].includes(value)) {
        await sendText(sock, from, `Modo +18 actual: ${getGroupSettings(from).adult ? 'on' : 'off'}\nUsa /modo18 on, /modo18 off, /modo18on o /modo18off`, [], 'modo18')
        return
    }

    getGroupSettings(from).adult = value === 'on'

    // === RESPUESTAS HUMOR NEGRO (Modo ON) ===
    const onMessages = [
        "🔞 *MODO +18 ACTIVADO*\n\nBienvenidos al lado oscuro. Aquí se habla de todo: violaciones, pedofilia, necrofilia, cáncer terminal y cómo tu mamá se murió gritando. El bot no se hace responsable si terminas ahorcado o cachondo. Disfruten, hijos de puta 😈",
        
        "🔞 *MODO +18 ACTIVADO*\n\nSe levantó la veda. Ahora sí pueden contar cómo violaron a su prima, cómo se cogieron al muerto en el velorio o cómo el cáncer se comió a su hermano. Que comience la degeneración total 🔥",
        
        "🔞 *MODO +18 ACTIVADO*\n\nActivado. Prepárense para chistes de holocausto, abortos fallidos, suicidios y mamadas a abuelitas en coma. Si se deprimen o se excitan, es problema de ustedes 😏",
        
        "🔞 *MODO +18 ACTIVADO*\n\nYa pueden hablar de leucemia infantil, genocidios y cómo se pajean pensando en su hermana muerta. Bienvenidos al infierno, no hay reglas aquí.",
        
        "🔞 *MODO +18 ACTIVADO*\n\nModo degenerado ON. Hagan sus peores chistes de violación, muerte y tragedia. El que se ofenda que se suicide, total... ya estamos en +18."
    ]

    // === RESPUESTAS HUMOR NEGRO (Modo OFF) ===
    const offMessages = [
        "✅ *MODO +18 DESACTIVADO*\n\nSe acabó la fiesta, maricas. Ahora volvemos a ser puritanos de mierda. Nada de violaciones, muertos ni cáncer. Qué aburrimiento tan hijueputa 😩",
        
        "✅ *MODO +18 DESACTIVADO*\n\nVolvimos a la inocencia falsa. Ahora solo chistes de mamás y jaja qué rico. Si quieren hablar de muertos, váyanse a llorar al rincón.",
        
        "✅ *MODO +18 DESACTIVADO*\n\nSe cerró el portal del infierno. Ahora nada de necrofilia, pedofilia ni tragedias. Estamos en modo monja otra vez, qué pesar.",
        
        "✅ *MODO +18 DESACTIVADO*\n\nDesactivado. Ya no se vale contar cómo te cogiste a tu tía en el ataúd. Vuelvan a ser unos santos hipócritas."
    ]

    const randomMessage = value === 'on' 
        ? onMessages[Math.floor(Math.random() * onMessages.length)]
        : offMessages[Math.floor(Math.random() * offMessages.length)]

    await sendGif(sock, from, 'modo18', randomMessage)
    return
}

            // ── DEL ───────────────────────────────────────
            if (comando === 'del') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              const quotedId = content.extendedTextMessage?.contextInfo?.stanzaId
              const quotedParticipant = content.extendedTextMessage?.contextInfo?.participant
              if (!quotedId) { await sendText(sock, from, 'Responde a un mensaje con /del para borrarlo.', [], 'del'); return }
              if (!(await requireBotAdmin(sock, from, isBotAdmin))) return
              try {
                await sock.sendMessage(from, { delete: { remoteJid: from, id: quotedId, participant: quotedParticipant, fromMe: false } })
                await sendGif(sock, from, 'del', pick(['Mensaje borrado. El sistema limpia el desorden 😌','Eliminado. El caos fue reducido 🔥','Borrado. El tribunal dictó sentencia 😏']))
              } catch (e) {
                await sendText(sock, from, `No pude borrar ese mensaje. ${e.message}`, [], 'del')
              }
              return
            }

            // ── COMANDOS PICANTES ─────────────────────────
           const picantesTarget = {
    cama: [
        `@${senderNumber} invitó a @${targetNumber} a la cama y el chat ya está imaginando todo 😏`,
        `@${senderNumber} y @${targetNumber} en la cama... seguro no van a dormir mucho esta noche 🔥`,
        `El sistema detecta: @${senderNumber} quiere meter a @${targetNumber} en su cama y no precisamente a dormir 🫣`,
        `@${senderNumber} le propuso "ir a la cama" a @${targetNumber} con voz bien caliente 😌`,
        `@${targetNumber} recibió invitación a la cama de @${senderNumber}. Nadie cree que sea para descansar 🫦`,
        `@${senderNumber} quiere que @${targetNumber} pruebe su colchón... a ver si aguanta el movimiento 😏`,
        `Cama activada entre @${senderNumber} y @${targetNumber}. El bot ya se está preparando para los gemidos 🔥`,
        `@${senderNumber} invitó a @${targetNumber} a "acostarse un rato"... el chat sabe cómo termina eso 🫣`,
        `@${targetNumber} va a terminar en la cama de @${senderNumber} sudando y sin aliento 😌`,
        `El sistema registra: @${senderNumber} quiere desarmar la cama con @${targetNumber} esta noche 🫦`,
    ],
    celos: [
        `@${senderNumber} tiene celos de @${targetNumber}... no quiere que nadie más se lo/la folle 😏`,
        `Celos detectados: @${senderNumber} quiere a @${targetNumber} solo para montárselo/sela 🔥`,
        `@${senderNumber} está celoso/a porque @${targetNumber} anda repartiendo atenciones por ahí 🫣`,
        `El sistema detecta: @${senderNumber} quiere que @${targetNumber} solo lo/la coja a él/ella 😌`,
        `@${senderNumber} marcando territorio con @${targetNumber}. Celos nivel "este culo es mío" 🫦`,
        `@${senderNumber} se puso celoso/a solo de imaginar a @${targetNumber} dándole a otro/a 😏`,
        `Celos intensos: @${senderNumber} no comparte a @${targetNumber} ni en broma 🔥`,
        `@${targetNumber} tiene a @${senderNumber} bien celoso/a... y le encanta 🫣`,
    ],
    mirame: [
        `@${senderNumber} le dijo "mírame" a @${targetNumber} mientras se tocaba 😏`,
        `@${senderNumber} quiere que @${targetNumber} lo/la mire mientras se lo mete todo 🔥`,
        `Contacto visual peligroso entre @${senderNumber} y @${targetNumber}. El chat sintió la tensión sexual 🫣`,
        `@${senderNumber} atrapó la mirada de @${targetNumber} y ya quiere que mire para abajo 😌`,
        `"Mírame" dijo @${senderNumber}... pero con intención de que @${targetNumber} vea todo el paquete 🫦`,
        `@${senderNumber} le exigió a @${targetNumber} que lo/la mire a los ojos mientras lo hacen 😏`,
        `El bot detecta: @${senderNumber} quiere que @${targetNumber} no quite la mirada mientras lo monta 🔥`,
    ],
    tentacion: [
        `@${senderNumber} es la tentación que @${targetNumber} quiere probar aunque sepa que le va a doler después 😏`,
        `Tentación nivel máximo: @${senderNumber} tentando a @${targetNumber} con lo que tiene entre las piernas 🔥`,
        `@${targetNumber} no puede resistirse a la tentación que representa @${senderNumber} 🫣`,
        `@${senderNumber} tentando a @${targetNumber}... y la resistencia ya está en -50% 😌`,
        `El bot registra: @${senderNumber} es la tentación que @${targetNumber} quiere meterse completa 🫦`,
        `@${senderNumber} es pura tentación para @${targetNumber}, sobre todo cuando se quita la ropa 😏`,
        `Tentación activada: @${targetNumber} ya quiere caer en @${senderNumber} 🔥`,
    ],
    pecado: [
        `@${senderNumber} y @${targetNumber} son pecado puro... y el chat quiere verlos pecar duro 😏`,
        `Pecado favorito del chat: @${senderNumber} metiéndole rico a @${targetNumber} 🔥`,
        `@${senderNumber} le dijo a @${targetNumber}: "soy tu pecado favorito"... y se lo va a demostrar en la cama 🫣`,
        `Lo que @${senderNumber} y @${targetNumber} quieren hacer es pecado... pero está demasiado rico 😌`,
        `Pecado detectado: @${senderNumber} quiere que @${targetNumber} caiga bien profundo esta noche 🫦`,
        `@${senderNumber} y @${targetNumber} pecando en privado y el chat sospechando todo 😏`,
        `El sistema clasifica a @${senderNumber} y @${targetNumber} como pecado andante 🔥`,
    ],
    amante: [
        `@${senderNumber} declaró a @${targetNumber} su amante oficial... de esos que se ven a escondidas para coger 😏`,
        `Amante detectado: @${senderNumber} y @${targetNumber} ya tienen "reuniones privadas" bien calientes 🔥`,
        `@${targetNumber} es el/la amante favorito/a de @${senderNumber}. El chat ya lo sabía desde hace rato 🫣`,
        `@${senderNumber} tiene a @${targetNumber} como amante... y quiere cobrarle hoy mismo 😌`,
        `El bot registra: @${senderNumber} y @${targetNumber} son amantes con derechos completos y sin condón 🫦`,
        `@${senderNumber} le dijo a @${targetNumber} "eres mi amante secreto" y el tono fue bien pervertido 😏`,
    ],
    zurcir: [
        `@${senderNumber} le zurció rico a @${targetNumber} y el chat aplaudió 😏`,
        `Zurcida épica de @${senderNumber} hacia @${targetNumber}. Sin vaselina y sin piedad 🔥`,
        `@${senderNumber} le dio su merecido a @${targetNumber}... bien duro y bien profundo 🫣`,
        `@${targetNumber} fue zurcido/a por @${senderNumber}. Mañana va a caminar raro 😌`,
        `El bot aprueba: @${senderNumber} le cayó rico y sin anestesia a @${targetNumber} 🫦`,
        `@${senderNumber} zurció a @${targetNumber} con clase y con todo el sabor 🔥`,
        `@${senderNumber} le metió zurcida a @${targetNumber} y no tuvo compasión 😏`,
    ],
    bañar: [
        `@${senderNumber} quiere bañar a @${targetNumber}... pero con lengua y sin jabón 😏`,
        `Baño sospechoso entre @${senderNumber} y @${targetNumber}. El agua no es lo único que va a correr 🔥`,
        `@${senderNumber} bañando a @${targetNumber}. El bot no se cree que solo sea con agua y esponja 🫣`,
        `Baño activado: @${senderNumber} y @${targetNumber} van a "lavarse" mutuamente y bien mojados 😌`,
        `El sistema detecta: @${senderNumber} quiere mojar bien rico a @${targetNumber} en la ducha 🫦`,
        `@${senderNumber} le ofreció bañar a @${targetNumber}... el chat ya sabe que va a terminar sucio igual 😏`,
    ],
    despertar: [
        `@${senderNumber} despertó a @${targetNumber} metiéndole la mano por debajo 😏`,
        `Despertar peligroso: @${senderNumber} apareció en la cama de @${targetNumber} sin ropa y con ganas 🔥`,
        `@${senderNumber} despertó a @${targetNumber} de la mejor manera posible... con la boca ocupada 🫣`,
        `El día de @${targetNumber} empezó bien duro gracias a @${senderNumber} 😌`,
        `@${senderNumber} le dio los buenos días a @${targetNumber} bien profundo y sin aviso 🫦`,
        `@${senderNumber} despertó a @${targetNumber} montándolo/a suave 🔥`,
        `Despertar nivel +18: @${senderNumber} entró al cuarto de @${targetNumber} con malas intenciones 😏`,
    ]
}

          const picantesSolo = {
    fantasía: [
        `@${senderNumber} compartió su fantasía y el chat se puso rojo en silencio 😏`,
        `El sistema registra: @${senderNumber} tiene fantasías que ni en OnlyFans se atreverían a subir 🔥`,
        `@${senderNumber} activó modo fantasía... y el bot ya está tomando nota para no olvidar detalles 🫣`,
        `Lo que @${senderNumber} imaginó anoche debería quedar entre él/ella, el bot y la almohada 😌`,
        `@${senderNumber} y sus fantasías bien sucias. El chat nunca va a olvidar esto 🫦`,
        `@${senderNumber} contando su fantasía favorita... el bot detecta alto nivel de pervertido/a 🔥`,
        `Fantasía detectada: @${senderNumber} quiere que lo/la hagan sudar hasta que no pueda caminar 😏`,
        `El sistema guarda: @${senderNumber} fantasea con cosas que no se pueden decir en voz alta 🫣`,
        `@${senderNumber} reveló su fantasía oscura... y al chat se le hizo agua la boca 😌`,
    ],
    calificame: [
        `@${senderNumber} pide ser calificado/a. El bot le da *${Math.floor(Math.random()*2)+9}/10* en "probabilidad de dejarte adicto/a" 😏`,
        `Calificación de @${senderNumber}: *${Math.floor(Math.random()*2)+9}/10* en cómo te puede volver loco/a en la cama 🔥`,
        `El sistema evalúa a @${senderNumber}: *${Math.floor(Math.random()*2)+9}/10* — nivel: "te va a hacer gemir y llorar" 🫣`,
        `@${senderNumber} solicitó evaluación. Resultado: *${Math.floor(Math.random()*2)+9}/10* en potencial de pecado 😌`,
        `Calificación actual de @${senderNumber}: *${Math.floor(Math.random()*2)+9}/10* en "te monta y te deja temblando" 🫦`,
        `@${senderNumber} pidió nota... el bot le da *${Math.floor(Math.random()*2)+9}/10* en arte de volver loco/a 🔥`,
    ],
    descripcion: [
        `@${senderNumber} en una descripción: cara de santo/a pero peca como el diablo 😏`,
        `Descripción oficial de @${senderNumber}: sonrisa inocente, mente bien sucia 🔥`,
        `El bot describe a @${senderNumber}: "ese/a que te mira y ya quieres que te haga de todo" 🫣`,
        `@${senderNumber} según el sistema: se ve calmado/a pero en la cama es un animal 😌`,
        `Perfil de @${senderNumber}: tiene cara de "te quiero" pero fantasías de "te voy a partir" 🫦`,
        `@${senderNumber} es de esos/as que te hablan bonito pero te imaginan desnudo/a 😏`,
        `Descripción peligrosa: @${senderNumber} tiene pinta de bueno/a... pero muerde rico 🔥`,
    ],
    novio: [
        `El novio ideal según el bot: que te coja rico como @${senderNumber} pero sin desaparecer después 😏`,
        `Novio virtual generado: con la cara de @${senderNumber} pero que sí te cumpla en la cama 🔥`,
        `El sistema creó novio perfecto: te besa, te abraza y te da duro cuando quieras 🫣`,
        `Novio ideal: con la vibra de @${senderNumber} pero que no te deje con ganas a la mitad 😌`,
        `Novio generado: te mira como @${senderNumber} y te monta como se debe 🫦`,
    ],
    novia: [
        `La novia ideal según el bot: que te mire como @${senderNumber} cuando tiene ganas 🔥`,
        `Novia virtual generada: cara de ángel pero que te chupe el alma en la cama 😏`,
        `El sistema creó novia perfecta: te besa rico, te provoca y te deja temblando 🫣`,
        `Novia ideal: con la actitud de @${senderNumber} pero que te deje las piernas débiles 😌`,
        `Novia generada: inocente por fuera, bien puta por dentro. Nivel @${senderNumber} 🫦`,
    ],
    esposo: [
        `Esposo ideal generado: te coge todas las noches y todavía te trae desayuno a la cama 😏`,
        `El sistema describe esposo perfecto: te da duro, te respeta y no se cansa fácil 🔥`,
        `Esposo generado: te monta rico, te quiere y no te pone los cachos 🫣`,
        `Esposo ideal: con la resistencia de @${senderNumber} pero que sí se quede toda la noche 😌`,
        `Esposo virtual: te besa el cuello, te agarra fuerte y te hace gemir su nombre 🫦`,
    ],
    esposa: [
        `Esposa ideal generada: te provoca, te monta arriba y te deja seco/a 😏`,
        `El sistema creó esposa perfecta: cara de princesa pero se mueve como porno 🔥`,
        `Esposa generada: te besa, te mama y te dice "más duro" sin vergüenza 🫣`,
        `Esposa ideal: con la calentura de @${senderNumber} pero que te cocine después 😌`,
        `Esposa virtual: te vuelve loco/a en la cama y te abraza después como si nada 🫦`,
    ],
    ex: [
        `@${senderNumber} recordó al ex/la ex... el bot recomienda no abrir esa pierna otra vez 😭`,
        `El sistema detecta: @${senderNumber} pensando en el ex/la ex que lo/la cogía rico 🔥`,
        `@${senderNumber} mencionó al ex/la ex. El chat ya sabe que todavía le duele (o le gusta) 😏`,
        `El bot registra: @${senderNumber} en modo "extraño cómo me partía" 🫣`,
        `@${senderNumber} pensando en el ex/la ex... cuidado que esa nostalgia termina en mensaje a las 2am 😌`,
        `Ex detectado/a: @${senderNumber} recordando lo que ya no tiene pero todavía desea 🔥`,
    ],
    dormir2: [
        `@${senderNumber} se va a dormir... el bot espera que no sueñe cogiendo con todo el grupo 😏`,
        `El sistema registra: @${senderNumber} desconectándose... pero seguro sueña bien pervertido/a 🔥`,
        `@${senderNumber} se va a la cama. El bot se pregunta con quién va a soñar esta noche 🫣`,
        `Buenas noches @${senderNumber}. Que sueñes que te están dando duro y rico 😌`,
        `@${senderNumber} durmiendo... el bot apaga las luces pero deja la imaginación encendida 🫦`,
        `Se fue @${senderNumber} a dormir. El chat pierde a su pervertido/a favorito/a por hoy 😏`,
        `@${senderNumber} a descansar... que no se te vaya a aparecer el ex en sueños montándote 🔥`,
    ]
}

            if (picantesTarget[comando]) {
              if (!target) { await sendText(sock, from, `Ejemplo: /${comando} @usuario`, [], comando); return }
              const msg2 = pickFresh(picantesTarget[comando], `pic:${comando}:${sender}`, recentBotReplies, 4)
              addKarma(from, sender, 1)
              addKarma(from, target, 1)
              await sendGif(sock, from, comando, msg2, [sender, target].filter(Boolean))
              return
            }

            if (picantesSolo[comando]) {
              const msg2 = pickFresh(picantesSolo[comando], `pic:${comando}:${sender}`, recentBotReplies, 4)
              await sendGif(sock, from, comando, msg2, [sender])
              return
            }

            // ── JUEGOS GRUPALES ───────────────────────────
            const PISTAS_PALABRAS = {
  elefante: 'animal grande con trompa',
  mariposa: 'insecto con alas coloridas',
  chocolate: 'dulce hecho de cacao',
  computadora: 'máquina para procesar datos',
  telefono: 'dispositivo para comunicarse',
  biblioteca: 'lugar lleno de libros',
  dinosaurio: 'animal extinto hace millones de años',
  astronauta: 'persona que viaja al espacio',
  submarino: 'vehículo que navega bajo el agua',
  laboratorio: 'lugar donde se hacen experimentos',
  guitarra: 'instrumento musical de cuerdas',
  volcan: 'montaña que expulsa lava',
  cascada: 'agua que cae desde una altura',
  piramide: 'construcción antigua de Egipto',
  galaxia: 'conjunto de millones de estrellas',
  cocodrilo: 'reptil peligroso que vive en ríos',
  jirafa: 'animal con cuello muy largo',
  platano: 'fruta amarilla y curva',
  aguacate: 'fruta verde por fuera, cremosa por dentro',
  cangrejo: 'animal marino con pinzas',
  helicoptero: 'vehículo aéreo con hélices',
  microscopio: 'instrumento para ver cosas pequeñas',
  termometro: 'instrumento para medir temperatura',
  caleidoscopio: 'tubo con figuras de colores',
  murcielago: 'mamífero que vuela de noche',
  hipopotamo: 'animal grande que vive en ríos africanos',
  ornitorrinco: 'mamífero con pico de pato',
  ferrari: 'carro deportivo italiano de lujo',
  tequila: 'bebida alcohólica mexicana',
  marihuana: 'planta que algunos fuman 😏',
  condon: 'protección para el sexo',
  vibrador: 'juguete para adultos 😈',
  prostata: 'órgano del sistema reproductor masculino',
  tanga: 'ropa interior diminuta',
  semen: 'líquido reproductivo masculino',
  orgasmo: 'momento cumbre del placer 🔥',
  calzoncillo: 'ropa interior masculina',
  tetas: 'parte del cuerpo femenino muy popular 😏',
  culo: 'parte trasera del cuerpo',
  pene: 'órgano reproductor masculino',
  clitoris: 'punto de placer femenino',
  eyaculacion: 'expulsión del semen',
  whatsapp: 'app de mensajería más usada',
  tinder: 'app para buscar pareja o ligue',
  onlyfans: 'plataforma de contenido para adultos',
  netflix: 'plataforma de streaming de series',
  pornhub: 'sitio web de contenido adulto 😈',
}

           const PALABRAS_ADIVINA = [
    'elefante','mariposa','chocolate','computadora','telefono',
    'biblioteca','dinosaurio','astronauta','submarino','laboratorio',
    'guitarra','volcan','cascada','piramide','galaxia',
    'cocodrilo','jirafa','platano','aguacate','cangrejo',
    'helicóptero','microscopio','termómetro','caleidoscopio','murciélago',
    'hipopotamo','ornitorrinco','ferrari','tequila','marihuana',
    'condon','vibrador','prostata','tanga','semen','orgasmo',
    'calzoncillo','tetas','culo','pene','clitoris','eyaculacion',
    'whatsapp','tinder','onlyfans','netflix','pornhub','whatsapp'
]

const ACERTIJOS = [
    { p: 'Tengo ciudades pero no casas, montañas pero no árboles, agua pero no peces. Qué soy?', r: 'un mapa' },
    { p: 'Cuanto más me secas, más mojado me quedo. Qué soy?', r: 'una toalla' },
    { p: 'Soy ligero como una pluma pero ni el hombre más fuerte puede sostenerme por mucho tiempo. Qué soy?', r: 'el aliento' },
    { p: 'Tengo manos pero no puedo aplaudir. Qué soy?', r: 'un reloj' },
    { p: 'Cuanto más grande, menos puedes ver. Qué soy?', r: 'la oscuridad' },
    { p: 'Nací en el bosque y viví en la ciudad pero nunca toqué el suelo. Qué soy?', r: 'un libro' },
    { p: 'Siempre delante de ti pero nunca puedes verla. Qué es?', r: 'el futuro' },
    { p: 'Qué tiene dientes pero no puede morder?', r: 'un peine' },
    { p: 'Qué cosa puedes atrapar pero no lanzar?', r: 'un resfriado' },
    { p: 'Qué tiene cuello pero no tiene cabeza?', r: 'una botella' },
    { p: 'Qué sube pero nunca baja?', r: 'la edad' },
    { p: 'Qué tiene ojos pero no puede ver?', r: 'una aguja' },
    { p: 'Tengo alas pero no vuelo, tengo ojos pero no veo. Qué soy?', r: 'una papa' },
    { p: 'Qué se rompe apenas dices su nombre?', r: 'el silencio' },
    { p: 'Qué puede viajar por el mundo sin moverse?', r: 'un sello' },
    { p: 'Tengo cabeza, tengo cola, pero no tengo cuerpo. Qué soy?', r: 'una moneda' },
    { p: 'Qué es lo que mientras más le quitas, más grande se hace?', r: 'un hueco' },
    { p: 'Qué tiene 4 patas y 1 brazo?', r: 'un perro con amputado' }, // humor negro ligero
]

const CATEGORIAS = {
    animales: [
        'perro','gato','elefante','jirafa','cocodrilo','murciélago','delfín',
        'pingüino','canguro','camaleón','hipopotamo','tigre','león','serpiente',
        'gorila','ornitorrinco','pulpo','tiburón','koala','panda','avestruz'
    ],
    comidas: [
        'pizza','sushi','hamburguesa','arepa','tamal','ceviche','empanada',
        'bandeja','chicharrón','aguacate','arequipe','lechona','mondongo',
        'sancocho','ajiaco','patacón','yuca','chontaduro','borojó','mamoncillo'
    ],
    paises: [
        'colombia','japón','brasil','australia','egipto','noruega','tailandia',
        'argentina','portugal','vietnam','mexico','peru','ecuador','venezuela',
        'chile','españa','italia','francia','corea','india'
    ],
    peliculas: [
        'titanic','avatar','inception','matrix','interstellar','parasite',
        'gladiator','joker','shrek','coco','avengers','deadpool','saw',
        'it','hereditary','exorcista','coraline','up','toy story'
    ],
    famosos: [
        'shakira','ronaldo','einstein','napoleon','cleopatra','tesla',
        'darwin','mozart','picasso','aristoteles','bad bunny','j balvin',
        'karol g','feid','maluma','james rodriguez','nayib bukele','milei'
    ],
    // Nueva categoría picante (opcional, pero útil)
    picante: [
        'sexo','condon','orgasmo','vibrador','tanga','culo','tetas',
        'paja','mamada','culeo','perreo','onlyfans','porno','fetiches'
    ]
}

const MISTERIOS = [
    { p: 'Un hombre vive en el piso 30. Cuando llueve sube en ascensor hasta su piso. Cuando no llueve, sube hasta el 15 y camina el resto. Por qué?', r: 'porque es muy bajito y solo alcanza el botón 15, pero con paraguas llega al 30' },
    { p: 'Una mujer dispara a su esposo y lo sumerge en agua. 5 minutos después salen a cenar juntos. Cómo?', r: 'ella es fotógrafa y lo fotografió en la piscina' },
    { p: 'Un hombre entra a un bar y le pide al cantinero un vaso de agua. El cantinero saca una pistola. El hombre dice gracias y se va. Por qué?', r: 'tenía hipo, el susto lo curó' },
    { p: 'Hay un cuarto con 4 esquinas. En cada esquina hay un gato. Frente a cada gato hay 3 gatos. Cuántos gatos hay?', r: '4 gatos' },
    { p: 'Un padre y un hijo sufren un accidente. El padre muere. El hijo es llevado al hospital y el cirujano dice: "No puedo operar a este niño, es mi hijo". ¿Cómo es posible?', r: 'el cirujano es la madre' },
    { p: 'Dos personas entran a un bar. Una muere y la otra vive. ¿Qué pasó?', r: 'uno era un mosquito' },
    { p: 'Un hombre es encontrado muerto en una cabaña en la montaña. Alrededor hay 53 bicicletas. ¿Cómo murió?', r: 'estaba jugando a las cartas y "bicicleta" era el nombre de la mano (52 + comodín)' },
    { p: 'Qué tiene 4 ruedas y vuela?', r: 'un basurero lleno de moscas' },
    { p: 'Un hombre camina bajo la lluvia sin paraguas ni sombrero y no se moja. ¿Cómo?', r: 'es calvo' },
    { p: 'Qué se puede romper sin tocarlo ni verlo?', r: 'una promesa' },
]
            // ── ADIVINA ───────────────────────────────────
            if (comando === 'adivina') {
              const existing = gameState.get(from)
              if (existing?.type === 'adivina') {
                // intentando adivinar
                if (argText) {
                  const guess = argText.toLowerCase().trim()
                  if (guess === existing.word) {
                    gameState.delete(from)
                    addKarma(from, sender, 5)
                    await sendGif(sock, from, 'adivina',
                      `🎉 *¡CORRECTO, HIJO DE PUTA!* @${senderNumber} adivinó la palabra: *${existing.word}*\n+5 karma ganado 🌟\nPor fin serviste para algo 😏`,
                      [sender])
                  } else {
                    existing.attempts = (existing.attempts || 0) + 1
                    if (existing.attempts >= 5) {
                      gameState.delete(from)
                      await sendGif(sock, from, 'adivina',
                        `💀 *GAME OVER, MARICA!* Nadie adivinó. La palabra era: *${existing.word}*\nSe fueron 5 intentos a la mierda 😭\nSon bien lentos, carajo`)
                    } else {
                      await sendGif(sock, from, 'adivina',
                        `❌ *Incorrecto, baboso/a!* @${senderNumber}\nIntentos restantes: *${5 - existing.attempts}*\nPista: ${existing.hint}\nDeja de ser tan malo y piensa con la cabeza... o con la que uses para pichar 😌`,
                        [sender])
                    }
                  }
                  return
                }
                await sendGif(sock, from, 'adivina',
                  `🎮 *Ya hay un juego activo, careverga!*\nPista: *${existing.hint}*\nIntentos: ${existing.attempts||0}/5\nResponde con */adivina [palabra]*\nNo seas lento que se te enfría el cerebro`)
                return
              }


              // nuevo juego
              const word = pick(PALABRAS_ADIVINA)
        const hint = `${word[0]}${'_'.repeat(word.length - 2)}${word[word.length-1]} (${word.length} letras) — ${PISTAS_PALABRAS[word] || 'piensa bien'}`
              gameState.set(from, { type: 'adivina', word, hint, attempts: 0 })
              await sendGif(sock, from, 'adivina',
                `🎮 *JUEGO: ADIVINA LA PALABRA*\n\nPista: *${hint}*\n\nResponde con */adivina [tu respuesta]*\nTienes 5 intentos. El primero que adivine gana +5 karma! 🌟`)
              return
            }

            // ── AHORCADO ──────────────────────────────────
            if (comando === 'ahorcado') {
              const existing = gameState.get(from)
              if (existing?.type === 'ahorcado') {
                if (argText) {
                  const letter = argText.toLowerCase().trim()[0]
                  if (!letter || !/[a-záéíóúñ]/.test(letter)) {
                    await sendText(sock, from, 'Escribe una letra válida, baboso. Ej: .ahorcado a', [], 'ahorcado')
                    return
                  }
                  if (existing.guessed.includes(letter)) {
                    await sendText(sock, from, `La letra *${letter}* ya fue usada, careverga 😌`, [], 'ahorcado')
                    return
                  }
                  existing.guessed.push(letter)
                  const word = existing.word
                  const display = word.split('').map(c => existing.guessed.includes(c) ? c : '_').join(' ')
                  const correct = word.split('').every(c => existing.guessed.includes(c))
                  if (!word.includes(letter)) existing.errors = (existing.errors || 0) + 1

                  const MUÑECO = ['😀','😟','😰','😱','💀']
                  const muñeco = MUÑECO[Math.min(existing.errors, 4)]

                  if (correct) {
                    gameState.delete(from)
                    addKarma(from, sender, 5)
                    await sendGif(sock, from, 'ahorcado',
                      `🎉 *@${senderNumber} salvó al hijo de puta!*\n*${word}* ✅\n+5 karma!\nPor fin hiciste algo bien en tu vida 🌟`, [sender])
                  } else if (existing.errors >= 5) {
                    gameState.delete(from)
                    await sendGif(sock, from, 'ahorcado',
                      `💀 *¡AHORCADO, MARICA!* La palabra era: *${word}*\nLo mataron entre todos 😭\nSon una mierda jugando`)
                  } else {
    await sendGif(sock, from, 'ahorcado',
  `${muñeco} *Ahorcado*\n\n${display}\n\n💡 Pista: _${existing.hint}_\nLetras usadas: ${existing.guessed.join(', ')}\nErrores: ${existing.errors}/5\nSigue así y lo vas a matar rápido 😏`)
                  }
                  return
                }
                const word = existing.word
                const display = word.split('').map(c => existing.guessed.includes(c) ? c : '_').join(' ')
       await sendGif(sock, from, 'ahorcado',
  `🎮 *Ahorcado activo, hijueputa!*\n\n${display}\n\n💡 Pista: _${existing.hint}_\nLetras usadas: ${existing.guessed.join(', ')}\nErrores: ${existing.errors||0}/5\nUsa */ahorcado [letra]*\nNo vayan a matar al pobre man tan rápido`)
                return
              }
       const word = pick(PALABRAS_ADIVINA)
const hint = PISTAS_PALABRAS[word] || `Es una palabra de ${word.length} letras que empieza por "${word[0].toUpperCase()}"`
gameState.set(from, { type: 'ahorcado', word, hint, guessed: [], errors: 0 })
const display = '_ '.repeat(word.length).trim()
await sendGif(sock, from, 'ahorcado',
  `🎮 *JUEGO: AHORCADO*\n\n${display}\n\n💡 Pista: _${hint}_\nUsa */ahorcado [letra]* para adivinar\n5 errores y pierdes! El ganador recibe +5 karma 🌟`)
              return
            }

            // ── NUMERO ────────────────────────────────────
            if (comando === 'numero') {
              const existing = gameState.get(from)
              if (existing?.type === 'numero') {
                if (argText) {
                  const guess = parseInt(argText)
                  if (isNaN(guess)) { 
                    await sendText(sock, from, 'Escribe un número válido, baboso 😌', [], 'numero'); 
                    return 
                  }
                  if (guess === existing.number) {
                    gameState.delete(from)
                    addKarma(from, sender, 3)
                    await sendGif(sock, from, 'numero',
                      `🎉 *@${senderNumber} adivinó el número: ${existing.number}!*\n+3 karma 🌟\nPor fin serviste para algo en esta vida 😏`, [sender])
                  } else {
                    existing.attempts = (existing.attempts || 0) + 1
                    const hint = guess < existing.number ? '📈 El número es *mayor*, pendejo' : '📉 El número es *menor*, careverga'
                    if (existing.attempts >= 7) {
                      gameState.delete(from)
                      await sendGif(sock, from, 'numero', 
                        `💀 *SE ACABARON LOS INTENTOS, MARICA!* El número era *${existing.number}*\n7 oportunidades perdidas a la mierda 😭\nSon una decepción`)
                    } else {
                      await sendGif(sock, from, 'numero',
                        `❌ *Incorrecto @${senderNumber}, hijueputa!* \n${hint}\nIntentos: ${existing.attempts}/7\nSigue intentando, no seas tan inútil`, [sender])
                    }
                  }
                  return
                }
                await sendText(sock, from, 
                  `🎮 *Juego activo, careverga!*\nAdivina el número del 1 al 100.\nUsa */numero [tu número]*\nIntentos: ${existing.attempts||0}/7\nNo vayan a demorar 3 años`, 
                  [], 'numero')
                return
              }
              const number = Math.floor(Math.random() * 100) + 1
              gameState.set(from, { type: 'numero', number, attempts: 0 })
              await sendGif(sock, from, 'numero',
                `🎮 *ADIVINA EL NÚMERO, HIJOS DE PUTA*\n\nEstoy pensando en un número del *1 al 100*\nTienes solo *7 intentos*\nUsa */numero [tu número]*\nEl que adivine gana +3 karma 🌟\nA ver si no son tan brutos...`)
              return
            }

            // ── ACERTIJO ──────────────────────────────────
            if (comando === 'acertijo') {
              const item = pickFresh(ACERTIJOS.map(a => `${a.p}||${a.r}`), `acertijo:${from}`, recentBotReplies, 6)
              const [p, r] = item.split('||')
              gameState.set(from, { type: 'acertijo', answer: r })
              await sendGif(sock, from, 'acertijo',
                `🧩 *ACERTIJO*\n\n${p}\n\nResponde con */letra [tu respuesta]*\nEl primero que acierte gana +3 karma.\n\nSuerte... la van a necesitar, porque aquí el chat suele quedar en evidencia.`)
              return
            }

            // ── LETRA (respuesta a acertijo/categoria) ────
            if (comando === 'letra') {
              const existing = gameState.get(from)
              if (!existing || !['acertijo','categoria','misterio'].includes(existing.type)) {
                await sendText(sock, from, 'No hay juego activo. Usa /acertijo, /categoria o /misterio primero, baboso.', [], 'letra')
                return
              }
              if (!argText) { 
                await sendText(sock, from, 'Escribe tu respuesta. Ej: /letra un mapa', [], 'letra'); 
                return 
              }
              const guess = argText.toLowerCase().trim()
              const answer = existing.answer.toLowerCase().trim()
              if (guess.includes(answer) || answer.includes(guess)) {
                gameState.delete(from)
                addKarma(from, sender, 3)
                await sendGif(sock, from, 'letra',
                  `🎉 *CORRECTO @${senderNumber}, por fin!* \nLa respuesta era: *${existing.answer}*\n+3 karma ganado 🌟\n\nHasta las 10 del día lograste algo bueno... milagro.`, [sender])
              } else {
                await sendGif(sock, from, 'letra',
                  `❌ *Incorrecto @${senderNumber}, otra vez fallando.*\nIntenta de nuevo con */letra [respuesta]*\n\nLa decepción del chat sigue en aumento...`, [sender])
              }
              return
            }

            // ── CATEGORIA ─────────────────────────────────
            if (comando === 'categoria') {
              const cats = Object.keys(CATEGORIAS)
              const cat = argText && CATEGORIAS[argText.toLowerCase()] ? argText.toLowerCase() : pick(cats)
              const word = pick(CATEGORIAS[cat])
              const hint = `${word[0]}${'_'.repeat(word.length - 2)}${word[word.length-1]}`
              gameState.set(from, { type: 'categoria', answer: word, category: cat })
              await sendGif(sock, from, 'categoria',
                `🎮 *ADIVINA DE LA CATEGORÍA*\n\nCategoría: *${cat.toUpperCase()}*\nPista: *${hint}* (${word.length} letras)\n\nResponde con */letra [palabra]*\nEl ganador recibe +3 karma.\n\nA ver si esta vez no quedan como unos inútiles...`)
              return
            }

            // ── MISTERIO ──────────────────────────────────
            if (comando === 'misterio') {
              const item = pick(MISTERIOS)
              gameState.set(from, { type: 'misterio', answer: item.r })
              await sendGif(sock, from, 'misterio',
                `🔍 *MISTERIO*\n\n${item.p}\n\nResponde con */letra [tu respuesta]*\nEl primero en resolver gana +3 karma.\n\nSuerte, maricas... estos misterios suelen dejar al chat en ridículo.`)
              return
            }

            // ── CONCURSO ──────────────────────────────────
            if (comando === 'concurso') {
              if (!isGroup || !(await ensureGroupMeta())) return
              const tipos = ['trivia','acertijo','numero','adivina','categoria']
              const tipo = pick(tipos)
              const extras = [
                `🏆 *CONCURSO INICIADO, HIJOS DE PUTA!*\nEl sistema eligió: *${tipo.toUpperCase()}*\nUsa */${tipo}* para empezar\n+10 karma y algo de dignidad para el ganador 🌟`,
                `🏆 *MODO CONCURSO ACTIVADO!* \nJuego seleccionado: *${tipo.toUpperCase()}*\nUsa */${tipo}* ahora mismo\nA ver si por fin alguien gana algo en esta vida...`,
                `🏆 *EL BOT LANZA UN CONCURSO, CAREVERGAS!*\nTipo: *${tipo.toUpperCase()}*\nEl primero en ganar se lleva +10 karma y el derecho a burlarse del resto 🫦`,
              ]
              await sendGif(sock, from, 'concurso', pick(extras))
              return
            }
            // ── CLIMA, MEMES Y CURIOSIDADES ───────────────
            if (comando === 'chiste') {
              const chistes = [
                'Por qué los pájaros vuelan hacia el sur? Porque caminar es de pobres y ellos no son pendejos 😏',
                'Qué le dice un techo a otro techo? Techo de menos, pero no tanto como tu ex te extraña a ti 🔥',
                'Por qué el libro de matemáticas estaba triste? Porque tenía demasiados problemas... como tú en la vida 😭',
                'Qué hace una abeja en el gimnasio? Zum-ba... intentando tener un culo que nunca va a tener 😌',
                'Por qué el espantapájaros ganó un premio? Porque era el más inteligente del campo... baja competencia 😏',
                'Qué le dice el cero al ocho? Bonito cinturón, gordo de mierda 🔥',
                'Por qué el esqueleto no fue a la fiesta? Porque no tenía cuerpo... ni amigos 😭',
                'Cómo llama un mago a su perro? Labracadabrador... porque desaparece cuando necesita comida 😏',
                'Qué le dijo el mar a la playa? Nada... igual que tu crush te responde a ti 🌊',
                'Por qué no se puede confiar en los átomos? Porque forman todo... incluyendo tus malas decisiones 🔥',
                'Qué hace un pez cuando se aburre? Nada... como tú los domingos 😌',
                'Por qué el sol no fue a la universidad? Porque ya tenía millones de grados... y aun así brilla más que tú 😏',
                'Qué le dice una iguana a su hermana gemela? Somos iguanas... y las dos feas 🦎',
                'Por qué Peter Pan siempre vuela? Porque nunca creció... como tu madurez emocional 😭',
                'Qué le dice un semáforo a otro? No me mires que me estoy cambiando... pervertido 🔥',
                'Por qué los fantasmas son malos para mentir? Porque se les ve todo... como tus mentiras en el chat 😏',
                'Qué le dice un cementerio a un vivo? Relájate, al final todos terminamos aquí 😭',
                'Por qué el divorcio es tan caro? Porque hasta la libertad tiene un precio hijueputa 🔥'
              ]
              const chiste = pickFresh(chistes, `chiste:${from}`, recentBotReplies, 8)
              if (await maybeSendAsAudio(sock, from, sender, chiste)) return
              await sendGif(sock, from, 'chiste', `😂 *CHISTE DEL BOT:*\n\n${chiste}`)
              return
            }

            if (comando === 'curiosidad' || comando === 'fact') {
              const curiosidades = [
                '🧠 Los pulpos tienen tres corazones... y aun así mueren de tristeza si los abandonas, más leales que algunos humanos.',
                '🌍 El país más silencioso del mundo es Finlandia... ideal para cuando quieres ignorar a tu familia.',
                '🍯 La miel no caduca nunca. Se encontró miel de 3000 años... más duradera que la mayoría de tus relaciones.',
                '🐘 Los elefantes son los únicos animales que no pueden saltar... igual que tus sueños cuando te da flojera.',
                '🌙 Las huellas en la luna durarán millones de años... mientras que tu huella en la vida probablemente dure un mes.',
                '🦈 Los tiburones existen desde hace 450 millones de años... y siguen siendo mejores depredadores que la mayoría de la gente.',
                '🧊 El agua caliente se congela más rápido... la vida también te jode cuando menos lo esperas.',
                '🐙 Los peces tienen personalidades... algunos son más interesantes que varios en este grupo.',
                '🌺 Las abejas reconocen caras humanas... lástima que tu crush no.',
                '🔢 Tu ADN estirado llega del sol a Plutón 17 veces... y aún así sigues siendo mediocre.',
                '🦋 Las mariposas prueban la comida con las patas... más higiénicas que algunos que comen en la calle.',
                '🎵 Las vacas dan más leche con música lenta... igual que tú rindes más cuando nadie te jode.',
                '🌊 El océano tiene más secretos que todos los chats de exnovios juntos.',
                '🧬 Compartes el 50% de tu ADN con un plátano... eso explica muchas cosas.',
                '🐬 Los delfines se dan nombres... y probablemente se burlan de los humanos.',
                '☠️ El veneno de una rana puede matar 20.000 ratones... la gente en este chat mata el buen humor más rápido.'
              ]
              const fact = pickFresh(curiosidades, `fact:${from}`, recentBotReplies, 8)
              if (await maybeSendAsAudio(sock, from, sender, fact)) return
              await sendGif(sock, from, 'curiosidad', `🤯 *CURIOSIDAD:* \n\n${fact}`)
              return
            }

            if (comando === 'consejo') {
              const consejos = [
                '💡 Si no puedes cambiar la situación, al menos cambia tu cara de amargado.',
                '💡 Antes de dormir, piensa en 3 cosas buenas... o en por qué sigues hablando con tu ex.',
                '💡 No respondas mensajes enojado. Mejor ignóralos y sigue con tu vida de mierda.',
                '💡 Toma agua... tu cara de reseco necesita ayuda urgente.',
                '💡 No expliques tus planes. La decepción es más grande cuando fallas públicamente.',
                '💡 Si algo te preocupa, escríbelo y luego quémalo... como deberías hacer con algunos contactos.',
                '💡 Descansa. Mañana vas a seguir siendo mediocre, pero descansado.',
                '💡 Rodéate de gente que te sume... y bloquea a los que solo te restan y te chupan energía.',
                '💡 A veces alejarse no es rendirse, es aceptar que esa persona es una pérdida de tiempo.',
                '💡 La honestidad es la mejor política... hasta que mentir te conviene más.',
                '💡 No busques perfección. Con que no te dé ganas de suicidarte ya es suficiente.',
                '💡 La mejor venganza es vivir bien... y que vean que estás más rico y más feliz.',
                '💡 Si te caes 7 veces, levántate 8... o quédate en el piso y descansa, también es una opción válida.'
              ]
              const consejo = pickFresh(consejos, `consejo:${from}`, recentBotReplies, 7)
              if (await maybeSendAsAudio(sock, from, sender, consejo)) return
              await sendGif(sock, from, 'consejo', `✨ *CONSEJO DEL BOT:*\n\n${consejo}`)
              return
            }

            if (comando === 'horoscopo') {
              const signos = ['Aries','Tauro','Géminis','Cáncer','Leo','Virgo','Libra','Escorpio','Sagitario','Capricornio','Acuario','Piscis']
              const predicciones = [
                'Hoy el universo conspira a tu favor… o en tu contra. El bot no tiene esa info aún 😏',
                'Las estrellas dicen que hoy alguien del grupo piensa en ti más de lo normal 🔥',
                'Tu energía hoy es peligrosamente atractiva. Úsala con responsabilidad 🫦',
                'El cosmos detecta tensión romántica en tu horizonte. El bot toma nota 😌',
                'Hoy es buen día para decir lo que sientes. O para callarlo dramáticamente 🫣',
                'Las estrellas alineadas indican: caos productivo incoming 🔥',
                'Tu signo hoy: más poder del normal, menos paciencia de lo usual 😏',
                'El universo te manda señales. El bot recomienda no ignorarlas 😌',
                'Hoy tu vibra está en nivel: peligrosamente interesante 🫦',
                'Las estrellas dicen que alguien en el chat tiene ojos en ti 👀',
                'Energía alta, paciencia baja. Día perfecto para el caos controlado 🔥',
                'El cosmos dice: lo que esperas está más cerca de lo que crees 😏',
              ]
              const signo = argText ? argText.charAt(0).toUpperCase() + argText.slice(1).toLowerCase() : pick(signos)
              await sendGif(sock, from, 'horoscopo',
                `⭐ *HORÓSCOPO - ${signo.toUpperCase()}*\n\n${pick(predicciones)}\n\n_El bot no se hace responsable de lo que pase_ 😌`)
              return
            }

            if (comando === 'frase') {
              const frases = [
                '"La vida es lo que pasa mientras estás ocupado haciendo otros planes." — Lennon\n\n...y la mayoría de esos planes son pajas mentales.',
                '"El éxito es ir de fracaso en fracaso sin perder el entusiasmo." — Churchill\n\nO sea, sonríe mientras te están dando por el culo.',
                '"No cuentes los días, haz que los días cuenten." — Ali\n\nAunque la mayoría de tus días solo cuentan para la cuenta de Netflix.',
                '"La creatividad es la inteligencia divirtiéndose." — Einstein\n\nY la tuya debe estar de luto desde hace rato.',
                '"Sé el cambio que quieres ver en el mundo." — Gandhi\n\nO al menos deja de ser parte del problema, hijueputa.',
                '"El único modo de hacer un gran trabajo es amar lo que haces." — Jobs\n\nPor eso la mayoría trabaja muerto por dentro.',
                '"En medio de la dificultad reside la oportunidad." — Einstein\n\nSí, claro... y en medio de la mierda también sale un champiñón.',
                '"La mejor venganza es el éxito masivo." — Sinatra\n\nO simplemente vivir mejor mientras ellos se pudren en su miseria.',
                '"No hay camino al éxito, el éxito es el camino." — Schweitzer\n\nQué bonito suena... hasta que te das cuenta que el camino es puro culo.',
                '"Si puedes soñarlo, puedes hacerlo." — Disney\n\nA menos que sueñes con ser rico y guapo, ahí ya es más complicado.',
                '"El futuro pertenece a quienes creen en la belleza de sus sueños." — Roosevelt\n\nY el presente pertenece a los que se levantan aunque no tengan ganas.',
                '"Caer siete veces, levantarse ocho." — Proverbio japonés\n\nO quedarte tirado en el piso y aceptar tu destino, también es válido.',
                '"La felicidad no es algo ya hecho. Viene de tus propias acciones." — Dalai Lama\n\nPor eso muchos son infelices... sus acciones son una mierda.',
                '"Haz hoy lo que otros no harán y mañana tendrás lo que otros no tienen." \n\nO sigue durmiendo hasta las 2pm, total, mañana es otro día.',
                '"El dolor es temporal, el orgullo es para siempre." \n\nHasta que te llega la realidad y te baja el ego de un putazo.'
              ]
              const frase = pickFresh(frases, `frase:${from}`, recentBotReplies, 7)
              if (await maybeSendAsAudio(sock, from, sender, frase)) return
              await sendGif(sock, from, 'frase', `💬 *FRASE DEL DÍA (CON REALIDAD INCLUIDA):*\n\n${frase}`)
              return
            }
            if (comando === 'insulto') {
              const target2 = target
              const tNum = target2 ? dn(target2) : senderNumber
             const insultos = [
    `@${tNum} tiene la verga más pequeña y triste que un cigarrillo mojado 😭`,
    `@${tNum} es tan feo que su mamá lloró cuando lo parió y pidió que lo volvieran a meter`,
    `@${tNum} nació con olor a mierda y 30 años después sigue oliendo igual, rata asquerosa`,
    `@${tNum} le gusta que le metan verga por el culo sin vaselina mientras llora de placer 🔥`,
    `@${tNum} es tan inútil que hasta las putas de $3 dólares lo rechazan`,
    `@${tNum} tiene cara de que su papá se vino en la cara de su mamá y así lo hicieron`,
    `@${tNum} es tan virgen que su mano ya le pidió divorcio por abuso`,
    `@${tNum} huele a culo sudado + semen rancio + derrota existencial`,
    `@${tNum} tiene el cerebro tan vacío como su vida sexual`,
    `@${tNum} es la razón por la que algunas mujeres prefieren chuparle la verga a un caballo`,
    `@${tNum} es tan patético que cuando se pajea hasta las arañas se dan asco`,
    `@${tNum} tiene más pelos en el culo que neuronas funcionando`,
    `@${tNum} es tan mediocre que su existencia es un insulto a la evolución`,
    `@${tNum} tiene una verga tan micro que parece un grano con complejos`,
    `@${tNum} es el tipo de hijo de puta que hace que los abortos se vean como una bendición`,
    `@${tNum} cuando se corre parece que un caracol está sufriendo una muerte lenta`,
    `@${tNum} es tan feo que las putas le cobran triple solo por no tener que mirarlo`,
    `@${tNum} tiene la personalidad de una diarrea explosiva`,
    `@${tNum} es tan inútil en la cama que su ex ahora es lesbiana por trauma`,
    `@${tNum} debería venir con etiqueta: "Advertencia: contacto causa depresión y náuseas"`,
    
    `@${tNum} es tan perdedor que hasta su sombra lo abandona a veces`,
    `@${tNum} le mama la verga a su depresión todas las noches`,
    `@${tNum} tiene cara de que le gusta comer culo y pedir que le escupan`,
    `@${tNum} es el motivo por el que Dios a veces se arrepiente de crear gente`,
    `@${tNum} es tan asqueroso que ni las moscas se le acercan`,
    `@${tNum} tiene el carisma de un condón usado tirado en la calle`,
    `@${tNum} es tan hijo de puta que su mamá se arrepiente cada vez que lo ve`,
    `@${tNum} cuando nace la gente normal, a él lo cagaron`,
    `@${tNum} es tan feo que su foto espanta hasta a los fantasmas`,
    `@${tNum} tiene la verga tan torcida como su destino de mierda`,
    
    `@${tNum} es tan patético que hasta los mendigos le tienen lástima`,
    `@${tNum} le gusta que lo humillen porque es lo más cerca que está de sentir algo`,
    `@${tNum} es la definición viviente de "error de fábrica"`,
    `@${tNum} tiene más probabilidades de morir virgen que de triunfar en la vida`,
    `@${tNum} es tan inútil que ni sirves para abono orgánico`,
    `@${tNum} su vida es tan vacía que ni el vacío se quiere acercar`,
    `@${tNum} es tan cerdo que hasta los cerdos se ofenden`,
    `@${tNum} tiene cara de "me gusta que me orinen en la boca"`,
    `@${tNum} es tan asqueroso que cuando habla dan ganas de lavarse los oídos con lejía`
]
              const insulto = pickFresh(insultos, `insulto:${from}`, recentBotReplies, 5)
              // Para audio, reemplazar "@NUMERO" con un placeholder neutro
              const insultoForTTS = insulto.replace(/@\d+/g, 'tú')
              if (await maybeSendAsAudio(sock, from, sender, insultoForTTS, { mentions: target2 ? [target2] : [sender] })) return
              await sendGif(sock, from, 'insulto', `😈 *INSULTO SUAVE:*\n\n${insulto}`, target2 ? [target2] : [sender])
              return
            }

            if (comando === 'elogio') {
              const target2 = target
              const tNum = target2 ? dn(target2) : senderNumber
              const elogios = [
                `@${tNum} está tan bueno/a que el bot casi se calienta analizándolo 🔥`,
                `@${tNum} tiene una cara que da ganas de morder y un cuerpo para pecar toda la noche 😏`,
                `El sistema detecta en @${tNum}: nivel de atractivo peligrosamente alto 🫦`,
                `@${tNum} es el tipo de persona que hace que uno quiera cometer pecados capitales 🌶️`,
                `@${tNum} tiene esa vibra de "te como ahora y después te vuelvo a comer" 😌`,
                `El bot confirma: @${tNum} está demasiado rico/a para este grupo simple 🔥`,
                `@${tNum} es como el café de la mañana… rico, caliente y hace que uno quiera más 😏`,
                `Si la belleza fuera delito, @${tNum} estaría preso/a de por vida 🖤`,
                `@${tNum} tiene una sonrisa que moja y una actitud que calienta el chat 🔥`,
                `@${tNum} es el motivo por el que la gente se queda soltera… esperando a alguien como él/ella`,
                `@${tNum} está tan sabroso/a que dan ganas de lamer la pantalla 🫦`,
                `El sistema registra: @${tNum} tiene culo/cuerpo de pecado y cara de travieso 😈`,
                `@${tNum} es esa mezcla perfecta entre ángel y demonio en la cama 🌟`,
                `@${tNum} tiene un flow que hace que las bragas se caigan solas 🔥`,
                `Si @${tNum} fuera un pecado, sería el favorito de todo el mundo 😏`,
                `@${tNum} es tan sexy que el bot está celoso de quien lo/la tenga 😌`,
                `@${tNum} tiene esa energía de "te miro y ya estoy imaginando cosas malas" 🫦`,
                `El chat mejora 1000% solo con la presencia de @${tNum}… y mi verga también 🔥`,
                `@${tNum} es el tipo de persona que uno quiere comer despacito y luego fuerte`,
                `@${tNum} tiene un glow que ni filtro necesita, puro atractivo natural 🌟`,

                // Más intensos y sabrosos
                `@${tNum} está tan caliente que podría derretir hielo con la mirada 😈`,
                `@${tNum} es de esas personas que deberían venir con advertencia de "puede causar erecciones"`,
                `@${tNum} tiene un cuerpo hecho para pecar y una boca hecha para gemir 🔥`,
                `@${tNum} es tan delicioso/a que dan ganas de arrodillarse y agradecer a Dios`,
                `@${tNum} tiene esa cara de "soy inocente pero en la cama soy una puta" 😏`,
                `El bot detecta en @${tNum}: potencial para volver loco/a a cualquiera 🫦`,
                `@${tNum} es el sueño húmedo de medio grupo y ni se da cuenta 🔥`,
                `@${tNum} tiene un atractivo tan brutal que hasta los bots nos ponemos tontos`,
              ]
              const elogio = pickFresh(elogios, `elogio:${from}`, recentBotReplies, 5)
              const elogioForTTS = elogio.replace(/@\d+/g, 'tú')
              if (await maybeSendAsAudio(sock, from, sender, elogioForTTS, { mentions: target2 ? [target2] : [sender] })) return
              await sendGif(sock, from, 'elogio', `✨ *ELOGIO SABROSO:*\n\n${elogio}`, target2 ? [target2] : [sender])
              return
            }

            if (comando === 'clima') {
              const climas = [
                `☀️ *Clima del chat hoy:* Soleado con 80% de probabilidad de que alguien se pelee por pendejadas al mediodía 😏`,
                `⛈️ *Clima del chat hoy:* Tormenta de memes con granizo de indirectas y riesgo de llanto ajeno 🔥`,
                `🌤️ *Clima del chat hoy:* Parcialmente nublado con rachas fuertes de coqueteo desesperado 🫦`,
                `❄️ *Clima del chat hoy:* Ambiente frío para los que deben plata, caliente para los que están cachondos 😌`,
                `🌪️ *Clima del chat hoy:* Tornado de caos con vientos de drama y olor a traición en el aire 🫣`,
                `🌈 *Clima del chat hoy:* Arcoíris después de la tormenta... o más tormenta, depende de quién se ponga pendejo 😭`,
                `🌙 *Clima del chat hoy:* Noche oscura con alta probabilidad de confesiones que nadie pidió y arrepentimiento mañanero 🫦`,
                `⚡ *Clima del chat hoy:* Alta tensión eléctrica entre dos o tres... mañana alguno va a estar bloqueado 😏`,
                `🌩️ *Clima del chat hoy:* Nublado con riesgo de que alguien saque el pasado a relucir y cague el buen ambiente`,
                `🥵 *Clima del chat hoy:* Calor infernal, especialmente entre los que están calientes y sin nadie que les apague el fuego 🔥`,
                `☠️ *Clima del chat hoy:* Ambiente tóxico con probabilidad de muerte cerebral colectiva por tanto pendejo hablando`,
                `💀 *Clima del chat hoy:* Frío sepulcral después de que alguien dijo algo que no debía`
              ]
              await sendGif(sock, from, 'clima', 
                `${pick(climas)}\n\n_Pronóstico del bot. Si se cumple el drama no nos hacemos responsables, hijueputas 😌_`)
              return
            }

            // ── MARRY ─────────────────────────────────────────────────
if (comando === 'marry') {
  if (!target) {
    await sendText(sock, from, 'Ejemplo: /marry @usuario 💍', [], 'marry')
    return
  }
  if (sameJid(sender, target)) {
    await sendGif(sock, from, 'marry', `@${senderNumber} intentó casarse consigo mismo... el nivel de soledad es preocupante 😭`, [sender])
    return
  }

  const myMarriage = getMarriage(sender)
  if (myMarriage) {
    await sendGif(sock, from, 'marry',
      `@${senderNumber} ya está casado/a con @${dn(myMarriage.spouse)} hace ${daysSince(myMarriage.date)} días 💍\nUsa /divorce primero si quieres ser un/a infiel 😏`,
      [sender])
    return
  }

  const targetMarriage = getMarriage(target)
  if (targetMarriage) {
    await sendGif(sock, from, 'marry',
      `@${targetNumber} ya está casado/a... y tú aquí intentando ser el/la amante 😈\nBusca a alguien disponible, careverga`,
      [sender, target])
    return
  }

  // Propuesta pendiente — se guarda en memoria temporal
  if (!global.marriageProposals) global.marriageProposals = new Map()
  global.marriageProposals.set(`${from}:${targetNumber}`, { from: sender, to: target, ts: Date.now() })

  const proposals = [
    `💍 @${senderNumber} le propuso matrimonio a @${targetNumber}!\n\n@${targetNumber} responde con */aceptar* o */rechazar* en los próximos 5 minutos\n\nEl chat espera ansioso... 👀`,
    `💍 Sorpresa inesperada: @${senderNumber} quiere casarse con @${targetNumber}!\n\nTienes 5 minutos para decidir, @${targetNumber}. */aceptar* o */rechazar* 😏`,
    `💍 @${senderNumber} se arrodilló (emocionalmente) y le ofreció el anillo a @${targetNumber}\n\n@${targetNumber}, el chat entero está mirando. */aceptar* o */rechazar* 🔥`,
  ]

  await sendGif(sock, from, 'marry', pick(proposals), [sender, target])

  // Auto-cancelar propuesta después de 5 minutos
  setTimeout(() => {
    const key = `${from}:${targetNumber}`
    if (global.marriageProposals?.has(key)) {
      global.marriageProposals.delete(key)
    }
  }, 5 * 60 * 1000)
  return
}

// ── ACEPTAR/RECHAZAR PROPUESTA ─────────────────────────────
if (comando === 'aceptar' || comando === 'rechazar') {
  if (!global.marriageProposals) global.marriageProposals = new Map()

  // Buscar si hay propuesta para este usuario en este grupo
  let proposalKey = null
  let proposal = null
  for (const [key, val] of global.marriageProposals.entries()) {
    if (key.startsWith(from + ':') && sameJid(val.to, sender)) {
      proposalKey = key
      proposal = val
      break
    }
  }

  if (!proposal) {
    await sendText(sock, from, 'No tienes propuestas de matrimonio pendientes 😌', [], 'marry')
    return
  }

  global.marriageProposals.delete(proposalKey)

  if (comando === 'rechazar') {
    const rechazos = [
      `💔 @${senderNumber} rechazó la propuesta de @${dn(proposal.from)}\n\nOtra vez solo/a en el mundo, @${dn(proposal.from)} 😭\nEl chat sintió el cringe desde aquí`,
      `💔 Rechazo brutal: @${senderNumber} dijo NO a @${dn(proposal.from)}\n\nEso duele más que una patada 😏\nEl bot envía condolencias`,
      `💔 @${senderNumber} rechazó al/a la pobre @${dn(proposal.from)}\n\nQue alguien le dé un abrazo... o no 😈`,
    ]
    await sendGif(sock, from, 'divorce', pick(rechazos), [sender, proposal.from])
    addKarma(from, proposal.from, -2)
    return
  }

  // Aceptar
  setMarriage(proposal.from, proposal.to)
  addKarma(from, proposal.from, 10)
  addKarma(from, proposal.to, 10)

  const bodas = [
    `💍 *¡SE CASARON, HIJOS DE PUTA!* 💍\n\n@${dn(proposal.from)} y @${senderNumber} ahora son pareja oficial\n\nQue dure más que la mayoría de relaciones de este grupo... o sea mínimo 3 días 😏`,
    `💒 *BODA EN EL CHAT* 💒\n\n@${dn(proposal.from)} ❤️ @${senderNumber}\n\nEl bot los declara oficialmente casados/as\nFecha de divorcio estimada: pronto 🔥`,
    `💍 *¡ACEPTÓ!* El chat tiene nueva pareja oficial\n\n@${dn(proposal.from)} + @${senderNumber} = caos romántico asegurado\n\n+10 karma para ambos 🌟`,
  ]
  await sendGif(sock, from, 'marry', pick(bodas), [proposal.from, proposal.to])
  return
}

// ── DIVORCE ────────────────────────────────────────────────
if (comando === 'divorce') {
  const myMarriage = getMarriage(sender)
  if (!myMarriage) {
    await sendGif(sock, from, 'divorce',
      `@${senderNumber} quiere divorciarse pero ni casado/a está 😭\nNi en el chat te quieren, parce`,
      [sender])
    return
  }

  const spouseNum = dn(myMarriage.spouse)
  const dias = daysSince(myMarriage.date)
  deleteMarriage(sender)
  addKarma(from, sender, -5)

  const divorcios = [
    `💔 *DIVORCIO PROCESADO* 💔\n\n@${senderNumber} y @${spouseNum} se separaron después de ${dias} días\n\nEl bot no llora... pero casi 😭`,
    `💔 @${senderNumber} terminó su matrimonio de ${dias} días con @${spouseNum}\n\nOtra estadística de fracaso añadida al sistema 🔥`,
    `💔 *El amor duró ${dias} días* 😏\n\n@${senderNumber} decidió ser libre... y solo/a\n-5 karma por romper corazones`,
  ]
  await sendGif(sock, from, 'divorce', pick(divorcios), [sender])
  return
}

// ── FAMILY ─────────────────────────────────────────────────
if (comando === 'family') {
  const myMarriage = getMarriage(sender)
  if (!myMarriage) {
    await sendGif(sock, from, 'family',
      `@${senderNumber} no tiene familia aquí 😭\nSoltero/a y solo/a como siempre\nUsa /marry para cambiar eso`,
      [sender])
    return
  }

  const spouseJid = myMarriage.spouse
  const spouseNum = dn(spouseJid)
  const dias = daysSince(myMarriage.date)
  const karma1 = getKarma(from, sender)
  const karma2 = getKarma(from, spouseJid)

  await sendGif(sock, from, 'family',
    `👨‍👩‍👧 *FAMILIA DE @${senderNumber}*\n\n` +
    `💍 Casado/a con: @${spouseNum}\n` +
    `📅 Llevan juntos: ${dias} días\n` +
    `💫 Tu karma: ${karma1}\n` +
    `💫 Karma de tu pareja: ${karma2}\n\n` +
    (dias < 1 ? '🆕 Recién casados/as. El desastre acaba de empezar 😏' :
     dias < 7 ? '🌱 Relación tierna. Todavía no se odian... paciencia 😌' :
     dias < 30 ? '🔥 Sobrevivieron más de una semana. El bot está sorprendido' :
     '🏆 Veteranos del amor en el chat. Respeto 👀'),
    [sender, spouseJid]
  )
  return
}

            // ── FALLBACK ──────────────────────────────────
            await sendText(sock, from, `No conozco el comando /${comando}. Usa /menu para ver la lista.\n${softInsult(sender, senderName)}`, [], 'desconocido')
          })
        } catch (e) {
          console.log('Error general:', e?.stack || e?.message)
        }
      })()
    }
  })
}

// ── MANEJO DE ERRORES GLOBALES ───────────────────────────────
process.on('uncaughtException', err => { console.log('ERROR no capturado:', err?.stack || err?.message) })
process.on('unhandledRejection', err => { console.log('PROMESA rechazada:', err?.stack || err?.message) })

acquireInstanceLock()
startBot().catch(err => console.log('ERROR:', err))

// ── SERVIDOR HTTP para página estática y health check ──
const http = require('http')
const HTTP_PORT = process.env.PORT || 3000
const httpServer = http.createServer(async (req, res) => {
  if (req.url === '/' || req.url === '/index.html') {
    try {
      const html = await fs.readFile(path.join(__dirname, 'public', 'index.html'), 'utf-8')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(html)
    } catch {
      res.writeHead(404)
      res.end('Not found')
    }
  } else if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ status: 'ok', uptime: process.uptime() }))
  } else {
    res.writeHead(404)
    res.end('Not found')
  }
})
httpServer.listen(HTTP_PORT, () => {
  console.log(`HTTP server en puerto ${HTTP_PORT} — página: http://localhost:${HTTP_PORT}`)
})
