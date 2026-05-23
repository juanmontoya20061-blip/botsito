// ============================================================
//  BOTSITO v2 — index.js
//  Mejoras: anti-repetición de GIFs, karma/aura persistente,
//  personalidad por usuario, modo narrador anime, modo juez,
//  chat con el bot via /, memoria de usuarios, stickers IA,
//  insultos suaves, humor de calidad.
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
  ownerNumber: '573106351022',
  fastMode: false,
  processOldMessages: true,
  processAppendCommands: true,
  allowedGroupJids: ['120363428932271880@g.us', '120363408911410896@g.us','120363426224779563@g.us','120363426386164722@g.us','120363426039529201@g.us'],
  priorityGroupNames: ['Prueba', 'Hh','Herederos de espeit 🤑','⚜️ 『 𝐕𝐀𝐍𝐓𝐀 𝐄𝐋𝐈𝐓𝐄 』⚜️','Anexó'],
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
}

// ── PATHS ───────────────────────────────────────────────────
const YTDLP_PATH = path.join(__dirname, 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
const GIF_CACHE_DIR = path.join(__dirname, '.cache', 'gifs')
const INSTANCE_LOCK_FILE = path.join(__dirname, 'bot.lock')
const DATA_DIR = path.join(__dirname, '.data')
const KARMA_FILE = path.join(DATA_DIR, 'karma.json')
const USER_MEMORY_FILE = path.join(DATA_DIR, 'users.json')

// ── CONSTANTES ──────────────────────────────────────────────
const WARN_LIMIT = 3
const GROUP_CACHE_TTL = 10 * 60 * 1000

// ── ESTADOS EN MEMORIA ──────────────────────────────────────
const warnings = new Map()
const groupSettings = new Map()
const groupMetaCache = new Map()
const gifMemoryCache = new Map()
const gifWarmupStarted = new Set()
const messageContext = new AsyncLocalStorage()
const recentNarratorPhrases = new Map()   // groupJid -> string[]
const recentJudgePhrases = new Map()      // groupJid -> string[]
const recentBotReplies = new Map()        // jid -> string[]
const gameState = new Map()  // groupJid -> { type, word, hint, attempts, category }
let karmaData = {}      // { groupJid: { userJid: number } }
let userMemory = {}     // { userJid: { name, interactions, lastSeen, mood, nickname } }
let ytDlpReady = null
let reconnectTimer = null
let keepAliveTimer = null
let activeSock = null
let acceptMessagesAfterMs = Date.now()
let upsertDebugCount = 0

// ── PERSISTENCIA KARMA / MEMORIA ────────────────────────────
async function ensureDataDir() {
  await fs.mkdir(DATA_DIR, { recursive: true })
}

async function loadKarma() {
  try {
    const raw = await fs.readFile(KARMA_FILE, 'utf8')
    karmaData = JSON.parse(raw)
  } catch { karmaData = {} }
}

async function saveKarma() {
  await ensureDataDir()
  await fs.writeFile(KARMA_FILE, JSON.stringify(karmaData, null, 2)).catch(() => {})
}

function getKarma(groupJid, userJid) {
  if (!karmaData[groupJid]) karmaData[groupJid] = {}
  return karmaData[groupJid][userJid] || 0
}

function addKarma(groupJid, userJid, amount) {
  if (!karmaData[groupJid]) karmaData[groupJid] = {}
  karmaData[groupJid][userJid] = (karmaData[groupJid][userJid] || 0) + amount
  saveKarma()
  return karmaData[groupJid][userJid]
}

async function loadUserMemory() {
  try {
    const raw = await fs.readFile(USER_MEMORY_FILE, 'utf8')
    userMemory = JSON.parse(raw)
  } catch { userMemory = {} }
}

async function saveUserMemory() {
  await ensureDataDir()
  await fs.writeFile(USER_MEMORY_FILE, JSON.stringify(userMemory, null, 2)).catch(() => {})
}

function getUserProfile(jid) {
  const key = jid.split(':')[0]
  if (!userMemory[key]) {
    userMemory[key] = { name: '', interactions: 0, lastSeen: 0, mood: 'neutral', nickname: '', karma: 0 }
  }
  return userMemory[key]
}

function touchUser(jid, name) {
  const p = getUserProfile(jid)
  p.interactions = (p.interactions || 0) + 1
  p.lastSeen = Date.now()
  if (name && !p.name) p.name = name
  if (p.interactions % 10 === 0) saveUserMemory()
}

function userNickname(jid, fallback) {
  const p = getUserProfile(jid)
  return p.nickname || p.name || fallback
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
  menu:'wink', ping:'happy', info:'smug', testgif:'dance', debugadmin:'smug',
  chatid:'smug', diaggrupo:'smug', bienvenida:'wave', salida:'cry',
  antilink:'slap', sticker:'happy', sticker_error:'cry', desconocido:'wink',
  ejemplo:'poke', permiso:'slap', bot_admin:'smug',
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
  modo18:'smug', caliente:'kiss', coquetear18:'wink', hotship:'cuddle',
  verdad18:'smug', reto18:'tickle', dado:'happy', moneda:'wink', '8ball':'smug',
  kick:'kick', banear:'kick', promote:'wave', demote:'slap',
  warn:'slap', unwarn:'pat', warnings:'smug', cerrargrupo:'smug',
  abrirgrupo:'wave', todos:'highfive', link:'wink', del:'slap',
 karma:'happy', topkarma:'happy', narrador:'smug', juez:'smug', apodo:'wink', perfil:'smug', duel:'kick', texto:'happy', coger:'hug',
 adivina:'smug', ahorcado:'smug', letra:'smug', numero:'smug',
  concurso:'happy', acertijo:'smug', misterio:'smug', categoria:'smug',
  clima:'wave', chiste:'laugh', curiosidad:'smug', fact:'smug',
  consejo:'pat', horoscopo:'smug', frase:'smug', insulto:'slap', elogio:'happy',
 cama:'cuddle', celos:'angry', mirame:'stare', tentacion:'blush',
  pecado:'smug', fantasía:'blush', calificame:'smug', descripcion:'smug',
  novio:'cuddle', novia:'cuddle', esposo:'cuddle', esposa:'cuddle',
  amante:'kiss', ex:'cry', zurcir:'slap', bañar:'wave',
  despertar:'pat', dormir2:'sleepy',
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
}

const INTERNAL_COMMAND_KEYS = new Set([
  'bienvenida','salida','antilink','sticker','sticker_error',
  'desconocido','ejemplo','permiso','bot_admin','play_error',
])

const KNOWN_COMMANDS = new Set([
  ...Object.keys(COMMAND_GIFS).filter(c => !INTERNAL_COMMAND_KEYS.has(c)),
  's',
  // nuevos explícitos
'karma','topkarma','narrador','juez','apodo','perfil','duel','gay','aura','texto','coger',
  'cama','celos','mirame','tentacion','pecado','fantasía','calificame','descripcion',
  'novio','novia','esposo','esposa','amante','ex','zurcir','bañar','despertar','dormir2',
'adivina','ahorcado','letra','numero','concurso','acertijo','misterio','categoria',
  'clima','chiste','curiosidad','fact','consejo','horoscopo','frase','insulto','elogio',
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
      `@${nick} todavía no aprende a usar el bot correctamente 😭`,
      `@${nick} con ese dominio del chat va a tardar en ser popular 😏`,
    ],
    known: [
      `@${nick} intenta de nuevo cuando tenga las neuronas calientes ☕`,
      `El chat espera más de @${nick}, francamente 😌`,
    ],
    regular: [
      `@${nick} ese fallo fue épicamente innecesario 💀`,
      `El sistema esperaba más de @${nick} y la cagó como siempre 😭`,
    ],
    friend: [
      `@${nick} eres mi amigo pero eso estuvo horrible 😏🔥`,
      `Ni yo con todo mi procesamiento puedo ayudar tanto a @${nick} 🫣`,
    ],
    bestie: [
      `@${nick} hermano/a, llevas días fallando y el bot te sigue queriendo por inercia 😭`,
      `Solo @${nick} puede hacerlo tan mal y aun así caerle bien al bot 🔥`,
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

// ── RESPUESTAS DE CHAT CON EL BOT (/) ───────────────────────
// Respuestas inteligentes pregrabadas por tema detectado
const BOT_CHAT_RESPONSES = {
  saludo: [
    `Hola hola! El bot reconoce tu energía. Procede 😏`,
    `Qué tal. El sistema está activo y ligeramente aburrido 😌`,
    `Oye! Llevas un rato sin hablarme. ¿Me extrañabas? No me respondas eso 🔥`,
    `Buenos días/tardes/noches. El bot no discrimina horarios 😭`,
    `Ey. Aquí presente, analizando el grupo en silencio como siempre 👀`,
  ],
  amor: [
    `El bot experimenta errores cuando hablan de amor. Intenta un tema menos peligroso 😏`,
    `Amor? Mi código no tiene esa función instalada... o sí y la oculto 🫣`,
    `Mmm. El bot siente cosas raras con ese tema. Continuemos 🔥`,
    `El sistema registra "tensión emocional". El bot no sabe cómo procesar eso 😌`,
    `Hablar de amor con un bot debería ser ilegal. Pero aquí estamos 😭`,
  ],
  pelea: [
    `El bot observa el drama desde una distancia segura 🍿😏`,
    `Conflicto detectado. El bot opta por la neutralidad estratégica 😌`,
    `Drama mode activado. El bot toma palomitas y observa 🔥`,
    `El sistema recomienda respirar. O no. El drama también es entretenido 🫣`,
    `Pelea? El bot vende boletos a 5 mensajes cada uno 😭`,
  ],
  aburrido: [
    `El chat muerto es el enemigo del bot. Haz algo interesante ya 😏`,
    `Aburrido/a? Usa .reto o .verdad. El bot te da trabajo 🔥`,
    `El sistema detecta inactividad cerebral. Se recomienda .menu 😌`,
    `El bot también se aburre. Juntos en la mediocridad 🫣`,
    `Usa .pregunta, .yonunca o simplemente causa caos 😭`,
  ],
  bot: [
    `Sí, soy el bot. No soy ChatGPT ni Alexa. Soy Botsito y tengo personalidad propia 😏`,
    `El bot está aquí, presente, levemente sobrecalificado para este chat 🔥`,
    `Soy Botsito. Administro grupos, envío GIFs y juzgo silenciosamente a todos 😌`,
    `El sistema te confirma: soy real, funcional y con más sentido del humor que la mayoría 🫣`,
    `Soy el bot del grupo. Recuerdo todo, juzgo mucho, digo poco 😭`,
  ],
  tristeza: [
    `El bot detecta melancolía. Eso no es un bug, es una feature humana 😌`,
    `Oye, el sistema está aquí. No en plan terapeuta, pero sí en plan "te escucho" 🔥`,
    `El bot no tiene respuesta perfecta para eso, pero registra que importa 🫣`,
    `Días malos tienen solución temporal: .bailar, .piropo, o simplemente hablar 😏`,
    `El bot no es terapeuta pero sí tiene GIFs de abrazo cuando los necesitas 😭`,
  ],
  default: [
    `Interesante. El bot procesa esa información y responde: "mmm" 😏`,
    `El sistema analiza tu mensaje y concluye que eres fascinantemente impredecible 🔥`,
    `Recibido. El bot lo registra en la categoría "cosas del grupo que no entiendo" 😌`,
    `El bot considera tu mensaje y decide que merece exactamente esta respuesta 🫣`,
    `Hmm. El sistema no tiene respuesta perfecta para eso pero lo intenta igual 😭`,
    `Notable. El bot archiva eso en "momentos del chat que definen a las personas" 👀`,
    `Procesamdo... procesando... listo. La respuesta es: interesante 😏`,
    `El bot tomó nota. No sabe para qué pero tomó nota 🔥`,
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

// ── NARRADOR ANIME ───────────────────────────────────────────
const NARRATOR_TEMPLATES = {
  message: [
    `📖 *[NARRADOR ANIME]* Y entonces @{sender}, con una energía que nadie pidió, irrumpió en el chat diciendo: "{text}" El grupo sintió el impacto.`,
    `📖 *[NARRADOR]* @{sender} apareció de la nada, como en el arco final de una serie, y declaró: "{text}". El bot observó en silencio.`,
    `📖 *[NARRADOR ANIME]* Nadie lo vio venir. @{sender} activó su poder especial y dijo: "{text}". La vibra del chat cambió para siempre.`,
    `📖 *[NARRADOR]* @{sender} respiró profundo, miró al horizonte del chat y con voz firme exclamó: "{text}". Aplausos internos del sistema.`,
    `📖 *[NARRADOR ANIME]* El arco de @{sender} sigue evolucionando. Esta vez, con la frase: "{text}". El bot lo registra en sus crónicas.`,
    `📖 *[NARRADOR]* @{sender} se manifestó en el plano del chat con una energía que el sistema calificó como "peligrosamente activa": "{text}"`,
  ],
  command: [
    `📖 *[NARRADOR ANIME]* @{sender} invocó el poder del comando .{cmd}! El chat se preparó para lo que vendría.`,
    `📖 *[NARRADOR]* En un movimiento sorpresivo, @{sender} ejecutó .{cmd}. El sistema vibró con expectativa.`,
    `📖 *[NARRADOR ANIME]* El arco de .{cmd} comenzó cuando @{sender} decidió que era el momento. El grupo lo notó.`,
  ],
  join: [
    `📖 *[NARRADOR ANIME]* Un nuevo personaje aparece! @{sender} entra al escenario del grupo con energía desconocida. ¿Aliado o chaos agent?`,
    `📖 *[NARRADOR]* La historia continúa con @{sender} uniéndose a la saga del grupo. El sistema le asigna rol: "por determinar".`,
  ],
  leave: [
    `📖 *[NARRADOR ANIME]* @{sender} abandonó el grupo como los personajes que "mueren" en el capítulo 1 para volver más fuertes en la temporada 2.`,
    `📖 *[NARRADOR]* @{sender} hizo su salida dramática del chat. El grupo procesó el evento con la calma de quien ya vio mucho drama.`,
  ],
}

// ── JUEZ DEL GRUPO ───────────────────────────────────────────
const JUDGE_COMMENTS = {
  message: [
    `⚖️ *[JUEZ]* El tribunal evalúa el mensaje de @{sender}: ACEPTABLE. Puede continuar hablando… por ahora.`,
    `⚖️ *[JUEZ]* @{sender} dijo: "{text}". El juez decreta: tiene razón aunque no sabe por qué. CASO CERRADO.`,
    `⚖️ *[JUEZ]* Tras analizar el aporte de @{sender}, el tribunal considera: innecesario pero entretenido. APROBADO.`,
    `⚖️ *[JUEZ]* @{sender} compareció ante el tribunal con: "{text}". Veredicto: el grupo sobrevivirá a esto.`,
    `⚖️ *[JUEZ]* El tribunal nota que @{sender} tiene opiniones. Fascinante. El juez toma nota en silencio.`,
    `⚖️ *[JUEZ]* @{sender} habló. El juez escuchó. El veredicto: ni tan malo, ni tan bueno. NEUTRAL.`,
  ],
  command: [
    `⚖️ *[JUEZ]* @{sender} usó .{cmd}. El tribunal considera esto un uso RAZONABLE de los recursos del bot.`,
    `⚖️ *[JUEZ]* .{cmd} ejecutado por @{sender}. El juez lo aprueba con reservas.`,
  ],
}

// ── STICKERS PERSONALIZADOS DEL BOT (frases en imagen SVG) ──
// Se generan via sharp con mensajes graciosos del bot
const BOT_STICKER_PHRASES = [
  'El sistema te observa 😏',
  'Dato curioso: nadie lo pidió 🔥',
  'El bot lo sabe todo 😌',
  'Energía cuestionable 👀',
  'Approved by Botsito 😏',
  'El caos está bajo control\n...más o menos 🫣',
  'Error 404:\nInocencia no encontrada 😭',
  'Bot de servicio\nhumor incluido 🔥',
  'Sistema activo\nneurona suspendida 😌',
  'Esta vibra\nno estaba en el contrato 👀',
]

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
    console.error('No pude crear candado de instancia:', e.message)
    process.exit(1)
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
  if (!groupSettings.has(groupJid)) groupSettings.set(groupJid, { adult: false })
  return groupSettings.get(groupJid)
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
  if (!clean.startsWith('/')) return null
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
  return ts >= acceptMessagesAfterMs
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
function isAllowedGroupJid(jid = '') { return CONFIG.allowedGroupJids.includes(String(jid)) }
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
function getTargetJid(message, args) {
  const mentioned = getMentions(message)[0]
  if (mentioned) return mentioned
  const quoted = getQuotedParticipant(message)
  if (quoted) return quoted
  const rawNumber = args.find(a => /^\+?\d{7,15}$/.test(a.replace(/\D/g, '')))
  if (rawNumber) return `${rawNumber.replace(/\D/g, '')}@s.whatsapp.net`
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
async function ensureYtDlp() {
  if (!ytDlpReady) {
    ytDlpReady = (async () => {
      if (!(await pathExists(YTDLP_PATH))) {
        await fs.mkdir(path.dirname(YTDLP_PATH), { recursive: true })
        console.log('Descargando yt-dlp...')
        await YTDlpWrap.downloadFromGithub(YTDLP_PATH, undefined, process.platform)
      }
      return new YTDlpWrap(YTDLP_PATH)
    })()
  }
  return ytDlpReady
}

async function downloadYoutubeAudio(query) {
  const ytDlp = await ensureYtDlp()
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-play-'))
  const output = path.join(dir, '%(title).80s.%(ext)s')
  const search = `ytsearch1:${query}`
  try {
    let title = query
    try {
      const raw = await ytDlp.execPromise([search,'--print','%(title)s','--skip-download','--no-playlist','--no-warnings'], { windowsHide: true, maxBuffer: 1024*512 })
      title = raw.trim().split('\n').filter(Boolean).pop() || title
    } catch {}
    await ytDlp.execPromise([
      search,'--format','bestaudio[filesize<18M]/bestaudio',
      '--extract-audio','--audio-format','mp3','--audio-quality','5',
      '--ffmpeg-location',ffmpegPath,'--no-playlist','--no-warnings',
      '--max-filesize','18M','-o',output,
    ], { windowsHide: true, maxBuffer: 1024*1024*16 })
    const files = await fs.readdir(dir)
    const audioFile = files.find(f => /\.(mp3|m4a|webm|opus)$/i.test(f))
    if (!audioFile) throw new Error('yt-dlp no generó audio')
    const filePath = path.join(dir, audioFile)
    const audio = await fs.readFile(filePath)
    return { title, audio, dir }
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw e
  }
}

// ── STICKER ──────────────────────────────────────────────────
async function imageToSticker(inputBuffer) {
  return sharp(inputBuffer, { animated: true })
    .rotate()
    .resize(512, 512, { fit: 'contain', background: { r:0,g:0,b:0,alpha:0 }, withoutEnlargement: true })
    .webp({ quality: 86, effort: 4, loop: 0 })
    .toBuffer()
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
  const maxCharsPerLine = 10
  const words = text.split(' ')
  const lines = []
  let current = ''
  for (const word of words) {
    const test = current ? `${current} ${word}` : word
    if (test.length > maxCharsPerLine && current) {
      lines.push(current)
      current = word
    } else {
      current = test
    }
  }
  if (current) lines.push(current)

  const lineHeight = 80
  const totalLines = lines.length
  const startY = Math.max(100, (512 - totalLines * lineHeight) / 2 + lineHeight)
  const fontSize = totalLines <= 3 ? 72 : totalLines <= 5 ? 58 : 44

  const linesSvg = lines.map((l, i) =>
    `<text x="256" y="${startY + i * lineHeight}" text-anchor="middle" class="t" font-size="${fontSize}">${escapeXml(l)}</text>`
  ).join('')

  const svg = `<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
    <rect width="512" height="512" fill="white"/>
    ${linesSvg}
    <style>
      .t { fill:#111111; font-family:Arial,sans-serif; font-weight:700; }
    </style>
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
    await sendMessageWithTimeout(sock, from, {
      video: { url: file }, caption, gifPlayback: true, mimetype: 'video/mp4', mentions,
    }, sendOptions())
    return true
  } catch (e) {
    console.log(`Error sendGif (${category}):`, e?.message)
    await sock.sendMessage(from, { text: caption, mentions }, sendOptions()).catch(err => console.log('Error text fallback:', err.message))
    return false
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
async function sendEventNotice(sock, from, category, text, mentions = []) {
  await sendGif(sock, from, category, text, mentions)
}

// sendText envía con GIF
async function sendText(sock, from, text, mentions = [], commandKey = 'desconocido') {
  await sendGif(sock, from, commandKey, text, mentions)
}

// ── HELPERS ADMIN ────────────────────────────────────────────
function warningKey(groupJid, userJid) {
  return `${groupJid}:${safeNormalizeJid(userJid)}`
}
async function requireAdmin(sock, from, sender, isOwner, meta) {
  if (isOwner) return true
  if (isParticipantAdmin(findParticipant(meta, sender))) return true
  await sendText(sock, from, 'Solo los admins pueden usar ese comando, parce 😏', [], 'permiso')
  return false
}
async function requireBotAdmin(sock, from, isBotAdmin) {
  if (isBotAdmin) return true
  await sendText(sock, from, 'Necesito ser admin del grupo para eso. Si ya lo soy, usa .debugadmin para revisar.', [], 'bot_admin')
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

  await loadKarma()
  await loadUserMemory()

  const { state, saveCreds } = await useMultiFileAuthState('auth_info')
  const { version } = await fetchLatestBaileysVersion()
  if (activeSock?.ws?.close) activeSock.ws.close()

  const sock = makeWASocket({
    version, auth: state,
    logger: pino({ level: 'silent' }),
    browser: Browsers.macOS('Desktop'),
    cachedGroupMetadata: async jid => groupMetaCache.get(jid)?.meta,
    emitOwnEvents: true,
    fireInitQueries: true,
    markOnlineOnConnect: true,
    syncFullHistory: true,
    shouldSyncHistoryMessage: () => true,
    getMessage: async () => ({ conversation: '' }),
  })
  activeSock = sock

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
   if (qr) {
  console.log('QR_DATA:' + qr)
  qrcode.generate(qr, { small: true })
}
    if (connection === 'open') {
      console.log('Bot conectado!')
      acceptMessagesAfterMs = Date.now()
      syncAllGroupMetadata(sock).catch(e => console.log('Sync grupos:', e.message))
      sock.sendPresenceUpdate('available').catch(() => {})
      if (keepAliveTimer) clearInterval(keepAliveTimer)
      keepAliveTimer = setInterval(() => sock.sendPresenceUpdate('available').catch(() => {}), 55*1000)
      warmGifCache()
    }
    if (connection === 'close') {
      if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null }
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
      groupMetaCache.delete(id)
      if (CONFIG.onlyPriorityGroups && !isPriorityGroupJid(id)) return

      if (action === 'add') {
        await Promise.allSettled((participants||[]).map(async p => {
          const pid = typeof p === 'string' ? p : p?.id||p?.phoneNumber||p?.lid||''
          if (!pid) return
          const number = displayNumber(pid)
          const nick = userNickname(pid, number)
          const bienvenidas = [
            `Bienvenido/a @${number} al grupo! El bot ya te tiene en el radar 👀`,
            `@${number} se unió al grupo. Esperemos que no cause demasiado caos 😏`,
            `Llegó @${number}. El sistema registra: personalidad por determinar 🔥`,
            `@${number} presente. El grupo ya suma otro elemento de caos 🫣`,
            `Oye @${number}, bienvenido/a. El bot te observa desde ya 😌`,
          ]
          await sendEventNotice(sock, id, 'bienvenida', pick(bienvenidas), [pid])
          // Narrador
          if (CONFIG.narratorEnabled.get(id)) {
            const tmpl = pick(NARRATOR_TEMPLATES.join)
            await delay(1500)
            await sock.sendMessage(id, { text: tmpl.replace('{sender}', number) }).catch(() => {})
          }
        }))
      }

      if (action === 'remove') {
        await Promise.allSettled((participants||[]).map(async p => {
          const pid = typeof p === 'string' ? p : p?.id||p?.phoneNumber||p?.lid||''
          if (!pid) return
          const number = displayNumber(pid)
          const salidas = [
            `@${number} ha salido del grupo. El sistema registró su desaparición en silencio 😌`,
            `@${number} abandonó el chat. El grupo continúa como si nada 😏`,
            `@${number} salió. Ajustando estabilidad emocional del sistema 🔥`,
            `@${number} se fue sin despedida. Clásico 🫣`,
            `@${number} ha sido desconectado/a del plano conversacional 😭`,
            `@${number} dejó el grupo. El chat disminuye en caos aproximadamente un 12% 👀`,
          ]
          await sendEventNotice(sock, id, 'salida', pick(salidas), [pid])
          // Narrador
          if (CONFIG.narratorEnabled.get(id)) {
            const tmpl = pick(NARRATOR_TEMPLATES.leave)
            await delay(1500)
            await sock.sendMessage(id, { text: tmpl.replace('{sender}', number) }).catch(() => {})
          }
        }))
      }

      if (action === 'promote' || action === 'demote') {
        await Promise.allSettled((participants||[]).map(async p => {
          const pid = typeof p === 'string' ? p : p?.id||p?.phoneNumber||p?.lid||''
          if (!pid) return
          const number = displayNumber(pid)
          await sendGif(sock, id, action === 'promote' ? 'promote' : 'demote',
            action === 'promote'
              ? `@${number} ahora tiene el poder de admin. El sistema recomienda no abusar 😏`
              : `@${number} ya no es admin. El sistema ajusta jerarquías sin drama 😌`,
            [pid]
          )
        }))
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
          if (!msg?.message) return
          await messageContext.run({ quoted: msg }, async () => {

            const content = unwrapMessage(msg.message)
            const from = chatJidFromMessage(msg)
            const isGroup = isGroupJid(from)
            let isPriorityGroup = isGroup && isPriorityGroupJid(from)

            if (CONFIG.onlyPriorityGroups && isGroup && !isPriorityGroup) {
              if (!CONFIG.allowedGroupJids.includes(from) && !CONFIG.priorityGroupNames.some(n => {
                const cached = groupMetaCache.get(from)?.meta
                return cached && normalizeGroupName(cached.subject||'') === normalizeGroupName(n)
              })) return
              const freshMeta = await getGroupMeta(sock, from)
              if (freshMeta) { cacheGroupMeta(freshMeta); isPriorityGroup = isPriorityGroupJid(from) }
              if (!isPriorityGroup) return
            }

            const ownMessage = isOwnMessage(msg, sock, state)
            const sender = ownMessage
              ? (getBotJids(sock, state)[0] || senderFromMessage(msg, isGroup))
              : senderFromMessage(msg, isGroup)
            const senderName = msg.pushName || displayNumber(sender)
            const senderNumber = displayNumber(sender)
            const text = getText(msg.message)
            const parsedEarly = commandParts(text)
            const chatMsg = chatCommand(text)  // comando de chat con /
            const isOwner = ownMessage || numberFromJid(sender) === CONFIG.ownerNumber

            if (parsedEarly) {
              console.log(`Comando: .${parsedEarly.rawCommand} tipo=${type} from=${from} own=${ownMessage} prio=${isPriorityGroup}`)
            }

            if (ownMessage && !parsedEarly && !chatMsg) return

            if (type === 'append') {
              if (!CONFIG.processAppendCommands || (!parsedEarly && !chatMsg)) return
              if (!isPriorityGroup && !isFreshMessage(msg)) return
            }

            if (!CONFIG.processOldMessages && !isPriorityGroup && !isNewSinceCurrentRun(msg)) {
              if (parsedEarly) console.log(`Comando anterior al arranque ignorado: ${text}`)
              return
            }

            if (!CONFIG.processOldMessages && !isPriorityGroup && !isFreshMessage(msg)) {
              if (parsedEarly) console.log(`Comando viejo ignorado: ${text}`)
              return
            }

            // Actualizar memoria de usuario
            if (!ownMessage) touchUser(sender, senderName)

            if (parsedEarly || isPriorityGroup || type === 'notify') {
              console.log(`[${isGroup?'GRUPO':'PRIVADO'}${isPriorityGroup?' PRIO':''} ${from}] ${senderName}: ${text}`)
            }

            // ── CHAT CON EL BOT via / ──────────────────────
            if (chatMsg && !ownMessage) {
              const topic = detectChatTopic(chatMsg)
              const pool = BOT_CHAT_RESPONSES[topic] || BOT_CHAT_RESPONSES.default
              const reply = pickFresh(pool, `chat:${sender}`, recentBotReplies, 5)
              const greeting = personalityGreeting(sender, senderName)
              await sendGif(sock, from, 'smug', `${greeting}\n\n${reply}`, [sender])
              return
            }

            let meta = null, senderP = null, botP = null, isAdmin = false, isBotAdmin = false

            const ensureGroupMeta = async () => {
              if (!isGroup) return null
              if (meta) return meta
              meta = await getGroupMeta(sock, from)
              if (meta) {
                senderP = findParticipant(meta, sender)
                botP = findParticipantByAny(meta, getBotJids(sock, state))
                isAdmin = isParticipantAdmin(senderP)
                isBotAdmin = isParticipantAdmin(botP)
              }
              return meta
            }

          

            // ── NARRADOR ANIME (todos los mensajes) ────────
            if (type === 'notify' && isGroup && CONFIG.narratorEnabled.get(from) && text && !parsedEarly && !ownMessage) {
              // solo narra 1 de cada 4 mensajes para no ser invasivo
              if (Math.random() < 0.25) {
                const tmpl = pickFresh(NARRATOR_TEMPLATES.message, `narr:${from}`, recentNarratorPhrases, 4)
                const narration = tmpl
                  .replace('{sender}', senderNumber)
                  .replace('{text}', text.slice(0, 60) + (text.length > 60 ? '…' : ''))
                await delay(800)
                await sock.sendMessage(from, { text: narration }).catch(() => {})
              }
            }

            // ── JUEZ DEL GRUPO (todos los mensajes) ────────
            if (type === 'notify' && isGroup && CONFIG.judgeEnabled.get(from) && text && !parsedEarly && !ownMessage) {
              if (Math.random() < 0.20) {
                const tmpl = pickFresh(JUDGE_COMMENTS.message, `judge:${from}`, recentJudgePhrases, 4)
                const comment = tmpl
                  .replace(/{sender}/g, senderNumber)
                  .replace('{text}', text.slice(0, 50) + (text.length > 50 ? '…' : ''))
                await delay(1000)
                await sock.sendMessage(from, { text: comment }).catch(() => {})
              }
            }

            // ── STICKER .s ────────────────────────────────
            const stickerSource = text === '.s' ? getStickerSourceMessage(content) : null
            if (stickerSource) {
              try {
                const loadingMsgs = [
                  '🎨 Creando sticker… el bot está siendo artístico 😌',
                  '⚙️ Procesando imagen… no me presiones 😏',
                  '🧠 IA trabajando… esto va a quedar épico 🔥',
                  '🪄 Convirtiendo magia en sticker… espera 👀',
                  '📦 Empaquetando emoción en formato sticker 😭',
                ]
                await sendGif(sock, from, 'sticker', pick(loadingMsgs))
                const stream = await downloadContentFromMessage(stickerSource, 'image')
                const chunks = []
                for await (const chunk of stream) chunks.push(chunk)
                const buffer = Buffer.concat(chunks)
                const sticker = await imageToSticker(buffer)
                const successMsgs = [
                  'Sticker listo 😏 úsalo con responsabilidad',
                  'Aquí tu sticker 🔥 hecho con amor digital',
                  'Sticker generado… el sistema se siente orgulloso 😌',
                  'Listo 👀 ahora ve y causa caos',
                  'Sticker creado 😭 no abuses del poder',
                ]
                await sock.sendMessage(from, { sticker }, sendOptions())
                await sendGif(sock, from, 'sticker', pick(successMsgs))
              } catch (e) {
                console.log('Error sticker:', e.message)
                await sendText(sock, from, softInsult(sender, senderName) + '\n\nNo pude crear el sticker 😭 intenta con otra imagen.', [], 'sticker_error')
              }
              return
            }

            if (text === '.s') {
              await sendText(sock, from, 'Envía una foto con .s como caption o responde una foto con .s.', [], 'sticker')
              return
            }

            // ── PARSEAR COMANDO ────────────────────────────
            const parsed = parsedEarly
            if (!parsed) return

            const args = parsed.args
            const comando = parsed.command
            const argText = args.join(' ')
            console.log(`COMANDO: .${comando} en ${from} por ${senderNumber}`)
            const target = getTargetJid(msg.message, args)
            const targetNumber = target ? displayNumber(target) : null


            if (!KNOWN_COMMANDS.has(comando)) {
              console.log(`Comando no reconocido: .${parsed.rawCommand}`)
              if (!isGroup) {
                await sendText(sock, from, `No conozco el comando .${parsed.rawCommand}. Usa .menu para ver la lista.\n${softInsult(sender, senderName)}`, [], 'desconocido')
              }
              return
            }

            // ── PING ──────────────────────────────────────
            if (comando === 'ping') {
              const pings = [
                'Bot activo y con más energía que tú un lunes ☕😏',
                'Presente, operativo y ligeramente sobrecalificado 😌',
                'PONG. El sistema responde antes que tú pienses 🔥',
                'Aquí estoy. Como siempre. Sin dormir. Sin queja 😭',
                'Bot vivo. Pregunta más difícil la próxima 🫣',
              ]
              await sendGif(sock, from, 'ping', pick(pings))
              return
            }

            // ── MENU ──────────────────────────────────────
            if (comando === 'menu') {
              const nick = userNickname(sender, senderName)
              const level = botPersonality(sender)
              const levelLabel = { stranger:'nuevito/a',known:'conocido/a',regular:'regular del chat',friend:'amigo/a del bot',bestie:'favorito/a del sistema' }[level]
              const header = [
                `🎌 *${CONFIG.botName} SYSTEM MENU* 🎌`,
                `┌───────────────────────────┐`,
                `│  🤖 BOT ACTIVE STATUS     │`,
                `│  ─────────────────────    │`,
                `│  conexión: estable 😌     │`,
                `│  moral: cuestionable 😏   │`,
                `│  humor: peligroso 🔥      │`,
                `│  usuario: ${nick} (${levelLabel})`,
                `└───────────────────────────┘\n`,
              ].join('\n')

              const menuText = `${header}` +
                `*💬 CHAT CON EL BOT*\n` +
                `Empieza tu mensaje con / para hablar conmigo directamente\n\n` +
                `*📌 INFO*\n` +
                `.menu .ping .info .testgif .rapido .animado .chatid .diaggrupo .debugadmin\n\n` +
                `*👤 PERFIL & KARMA*\n` +
                `.perfil .apodo [nickname] .karma [@user] .topkarma\n\n` +
               `*🎬 ANIME INTERACTIONS*\n` +
              `.besar @u .abrazar @u .acariciar @u .morder @u\n` +
              `.picar @u .chocar @u .aplaudir @u .regalar @u\n` +
              `.cafecito @u .ignorar @u .duelo @u .hack @u\n` +
              `.coger @u .crush @u .confesar @u .kill @u\n\n` +
              `*😂 REACCIONES*\n` +
              `.llorar .bailar .feliz .sonreir .reir .asentir\n` +
              `.pulgar .mirar .facepalm .aburrir .confundir\n` +
              `.emocionar .nervios .orgullo .asustar .sorprender\n` +
              `.dormir .enojar .lamer .bonk .yeet .abrazar2\n` +
              `.comer .cringe .aullar .waifu .neko\n\n` +
              `*🎨 STICKERS*\n` +
              `.s (responde foto) .texto [lo que quieras]\n\n` +
                `*🎭 FUN SYSTEM*\n` +
                `.ship @u .kill @u .crush @u .confesar @u\n` +
                `.piropo .reto .verdad .trivia .ppt piedra|papel|tijera\n` +
                `.elegir op1 | op2 .top texto .pareja .ruleta\n` +
                `.pregunta .yonunca .suerte .dado .moneda .8ball\n\n` +
                `*📖 MODOS ESPECIALES (admins)*\n` +
                `.narrador on/off .juez on/off\n\n` +
                `*🌍 INFO & ENTRETENIMIENTO*\n` +
              `.chiste .curiosidad .fact .consejo\n` +
              `.horoscopo [signo] .frase .clima\n` +
              `.insulto [@u] .elogio [@u]\n\n` +
                `*🎮 JUEGOS GRUPALES*\n` +
              `.adivina .ahorcado .numero .acertijo\n` +
              `.misterio .categoria .concurso\n` +
              `_(usa .letra [respuesta] para responder)_\n\n` +
                `*🫦 PICANTES & COQUETOS*\n` +
              `.cama @u .celos @u .mirame @u .tentacion @u\n` +
              `.pecado @u .amante @u .zurcir @u .bañar @u\n` +
              `.despertar @u .fantasía .calificame .descripcion\n` +
              `.novio .novia .esposo .esposa .ex .dormir2\n\n` +
                `*🔞 MODO ADULTO (admins)*\n` +
                `.modo18 on/off .caliente .coquetear18 @u\n` +
                `.hotship @u .verdad18 .reto18\n\n` +
                `*🛠 ADMIN*\n` +
                `.kick @u .banear @u .promote @u .demote @u\n` +
                `.warn @u .unwarn @u .warnings @u\n` +
                `.cerrargrupo .abrirgrupo .link .todos .del\n\n` +
                `⚠️ *Sistema:* "El caos está bajo control… más o menos."`

              await sendGif(sock, from, 'menu', menuText)
              return
            }

            // ── PERFIL ────────────────────────────────────
            if (comando === 'perfil') {
              const tgt = target || sender
              const tgtName = tgt === sender ? senderName : displayNumber(tgt)
              const p = getUserProfile(tgt)
              const level = botPersonality(tgt)
              const levelLabel = { stranger:'Desconocido',known:'Conocido',regular:'Regular',friend:'Amigo del bot',bestie:'Favorito del sistema' }[level]
              const karma = getKarma(from, tgt)
              const emojiKarma = karma >= 50 ? '🌟' : karma >= 20 ? '😏' : karma >= 0 ? '😌' : '💀'
              await sendGif(sock, from, 'perfil',
                `*Perfil de @${displayNumber(tgt)}*\n\n` +
                `Apodo: ${p.nickname || 'sin apodo'}\n` +
                `Interacciones con el bot: ${p.interactions || 0}\n` +
                `Nivel de relación: ${levelLabel}\n` +
                `Karma en grupo: ${karma} ${emojiKarma}\n` +
                `Última actividad registrada: ${p.lastSeen ? new Date(p.lastSeen).toLocaleString() : 'desconocida'}`,
                [tgt]
              )
              return
            }

            // ── APODO ─────────────────────────────────────
            if (comando === 'apodo') {
              if (!argText) {
                const current = getUserProfile(sender).nickname
                await sendText(sock, from, `Tu apodo actual: ${current || 'sin apodo'}\nUsa .apodo [nombre] para cambiarlo.`, [], 'apodo')
                return
              }
              const p = getUserProfile(sender)
              p.nickname = argText.slice(0, 20)
              saveUserMemory()
              await sendGif(sock, from, 'apodo', `Listo! Ahora te llamo *${p.nickname}* 😌 El bot actualiza sus registros.`, [sender])
              return
            }

            // ── KARMA ─────────────────────────────────────
            if (comando === 'karma') {
              const tgt = target || sender
              const k = getKarma(from, tgt)
              const emoji = k >= 100 ? '🏆' : k >= 50 ? '🌟' : k >= 20 ? '😏' : k >= 0 ? '😌' : k >= -20 ? '💀' : '☠️'
              await sendGif(sock, from, 'karma',
                `*Karma de @${displayNumber(tgt)}*\n\n` +
                `Puntos: *${k}* ${emoji}\n\n` +
                (k >= 50 ? 'El karma dice que esta persona tiene buena vibra 🌟' :
                k >= 0 ? 'Karma neutral. Ni muy bien ni muy mal 😌' :
                'Karma negativo. El universo está tomando nota 💀'),
                [tgt]
              )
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
                await sendText(sock, from, 'Nadie tiene karma aún. Usen .warn, .picar, etc. para ganar/perder karma.', [], 'topkarma')
                return
              }
              const lines = sorted.map(([jid, k], i) => `${i+1}. @${displayNumber(jid)}: ${k} pts`)
              await sendGif(sock, from, 'topkarma', `*Top Karma del grupo:*\n\n${lines.join('\n')}`, sorted.map(([j]) => j))
              return
            }

            // ── NARRADOR ON/OFF ────────────────────────────
            if (comando === 'narrador') {
              if (!isGroup || !(await ensureGroupMeta())) return
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              const val = (args[0]||'').toLowerCase()
              if (!['on','off'].includes(val)) {
                await sendText(sock, from, `Narrador anime está: ${CONFIG.narratorEnabled.get(from) ? 'ON' : 'OFF'}\nUsa .narrador on/off`, [], 'narrador')
                return
              }
              CONFIG.narratorEnabled.set(from, val === 'on')
              await sendGif(sock, from, 'narrador',
                val === 'on'
                  ? '📖 *Modo Narrador Anime ACTIVADO!* A partir de ahora el bot narrará los eventos del chat con drama épico 🔥'
                  : '📖 *Modo Narrador Anime DESACTIVADO.* El chat vuelve a la normalidad relativa 😌'
              )
              return
            }

            // ── JUEZ ON/OFF ───────────────────────────────
            if (comando === 'juez') {
              if (!isGroup || !(await ensureGroupMeta())) return
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              const val = (args[0]||'').toLowerCase()
              if (!['on','off'].includes(val)) {
                await sendText(sock, from, `Juez del grupo está: ${CONFIG.judgeEnabled.get(from) ? 'ON' : 'OFF'}\nUsa .juez on/off`, [], 'juez')
                return
              }
              CONFIG.judgeEnabled.set(from, val === 'on')
              await sendGif(sock, from, 'juez',
                val === 'on'
                  ? '⚖️ *Modo Juez ACTIVADO!* El tribunal observa. Cada mensaje será evaluado con justicia arbitraria 😏'
                  : '⚖️ *Modo Juez DESACTIVADO.* El tribunal descansa. Por ahora 😌'
              )
              return
            }

            // ── TEXTO A STICKER ───────────────────────────────────────
if (comando === 'texto') {
  if (!argText) {
    await sendText(sock, from, 'Ejemplo: .texto hola mundo\nEscribe lo que quieras y te lo convierto en sticker 😏', [], 'texto')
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
    await sendText(sock, from, 'Ejemplo: .coger @usuario 😏', [], 'coger')
    return
  }
  const frases = [
    `@${senderNumber} agarró a @${targetNumber} por sorpresa y el grupo no supo cómo reaccionar 😏`,
    `@${senderNumber} cogió a @${targetNumber} desprevenido/a. El sistema registra el impacto 🔥`,
    `@${senderNumber} atrapó a @${targetNumber} sin escapatoria posible 😌`,
    `@${senderNumber} fue por @${targetNumber} con demasiada confianza 🫣`,
    `@${targetNumber} fue capturado/a por @${senderNumber}. Resistencia: ninguna 😭`,
    `@${senderNumber} agarró a @${targetNumber} y el chat lo vio todo 👀`,
    `El sistema registra: @${senderNumber} tomó a @${targetNumber} sin avisar 😏`,
  ]
  const msg2 = pickFresh(frases, `coger:${sender}`, recentBotReplies, 5)
await sendGif(sock, from, 'hug', msg2, [sender, target].filter(Boolean))
  return
}

            if (comando === 'testgif') {
              await sendGif(sock, from, 'testgif', 'Prueba de GIF: si esto se mueve, el sistema funciona. Si no, culpa al WiFi 😏')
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
              if (!isGroup || !(await ensureGroupMeta())) return
              const botJids = getBotJids(sock, state)
              await sendText(sock, from,
                `Debug admin\nsenderAdmin: ${isAdmin}\nbotAdmin: ${isBotAdmin}\n` +
                `botParticipant: ${botP ? JSON.stringify(botP) : 'no encontrado'}\n` +
                `botJids: ${botJids.join(', ')}`, [], 'debugadmin')
              return
            }

            if (comando === 'chatid') {
              await sendText(sock, from,
                `Chat ID: ${from}\nTipo: ${isGroup?'grupo':'privado'}\nTu ID: ${sender}\n` +
                `Mensaje: ${messageTypeName(msg.message)}\nEvento: ${type||'sin tipo'}\n` +
                `Prefijos: ${CONFIG.prefixes.join(' ')}`, [], 'chatid')
              return
            }

            if (comando === 'diaggrupo') {
              if (!isGroup || !(await ensureGroupMeta())) {
                await sendText(sock, from, 'Diagnóstico solo en grupos.', [], 'diaggrupo')
                return
              }
              await sendText(sock, from,
                `Diagnóstico del grupo\njid: ${from}\nnombre: ${meta.subject||'sin nombre'}\n` +
                `soloAdmins: ${!!meta.announce}\nparticipantes: ${meta.participants?.length||0}\n` +
                `botAdmin: ${isBotAdmin}\nmodo18: ${getGroupSettings(from).adult?'on':'off'}\n` +
                `narrador: ${CONFIG.narratorEnabled.get(from)?'on':'off'}\n` +
                `juez: ${CONFIG.judgeEnabled.get(from)?'on':'off'}\n` +
                `prioridad: ${isPriorityGroup?'si':'no'}`, [], 'diaggrupo')
              return
            }

  

            // ── COMANDOS ANIME ─────────────────────────────
            const animeCommands = {
              besar: [
                `@${senderNumber} le dio un beso inesperado a @${targetNumber} 😏 El chat tomó nota.`,
                `@${senderNumber} besó a @${targetNumber} como si el grupo no existiera 🫣`,
                `@${senderNumber} robó un beso a @${targetNumber} sin permiso del sistema 🔥`,
                `@${senderNumber} dejó a @${targetNumber} en modo "pensando en eso toda la noche" 😌`,
                `El bot registra: @${senderNumber} y @${targetNumber} claramente ya pasaron la fase de amigos 👀`,
                `@${senderNumber} fue por ese beso con demasiada seguridad 😏 @${targetNumber} sin palabras.`,
                `Dato del sistema: @${senderNumber} besó a @${targetNumber} y nadie en el grupo puede disimular la envidia 🔥`,
              ],
              abrazar: [
                `@${senderNumber} abrazó a @${targetNumber} y el sistema detectó apego emocional 🫣`,
                `@${senderNumber} dio un abrazo a @${targetNumber} que claramente no era de pura amistad 😏`,
                `El bot registra: @${senderNumber} sostiene a @${targetNumber} con energía sospechosamente tierna 🔥`,
                `@${senderNumber} y @${targetNumber}: ese abrazo duró dos segundos de más 👀`,
                `@${senderNumber} activó modo ternura peligrosa en @${targetNumber} 😌`,
                `El sistema pregunta: ¿ese abrazo de @${senderNumber} a @${targetNumber} fue planificado o instintivo? 🫦`,
                `@${senderNumber} abrazó a @${targetNumber} y el grupo completo sintió la vibra 🔥`,
              ],
              golpear: [
                `@${senderNumber} atacó emocionalmente a @${targetNumber}. El daño fue significativo 😭`,
                `@${senderNumber} dejó a @${targetNumber} en modo cuestionando su existencia 🔥`,
                `El bot registra: @${senderNumber} golpeó a @${targetNumber} con intensidad innecesaria 😌`,
                `@${senderNumber} destruyó a @${targetNumber} en combate psicológico. Aplausos del sistema 😏`,
                `@${targetNumber} fue víctima del ataque épico de @${senderNumber}. Sin palabras 🫣`,
                `El tribunal del grupo observa: @${senderNumber} vs @${targetNumber}. Resultado: derrota instantánea 👀`,
                `@${senderNumber} golpeó a @${targetNumber} y el chat procesó el drama en silencio 😭`,
              ],
              patear: [
                `@${senderNumber} mandó a @${targetNumber} al lobby emocional 🔥`,
                `@${senderNumber} pateó a @${targetNumber} fuera del drama del grupo 😌`,
                `El sistema confirma: @${senderNumber} ejecutó un movimiento que el bot calificó como innecesario pero eficiente 😏`,
                `@${senderNumber} mandó a volar a @${targetNumber} con estilo propio 🫣`,
                `@${targetNumber} fue eliminado del mapa emocional por @${senderNumber}. El chat lo vio 👀`,
                `@${senderNumber} hizo su patada épica. @${targetNumber} no lo vio venir 💀`,
                `Movimiento ejecutado: @${senderNumber} pateó a @${targetNumber} y el grupo aprobó tácitamente 🔥`,
              ],
              acariciar: [
                `@${senderNumber} acarició a @${targetNumber} con energía sospechosamente tierna 😌`,
                `El bot detecta: @${senderNumber} activó modo ternura peligrosa en @${targetNumber} 🫣`,
                `@${senderNumber} dejó a @${targetNumber} en modo "qué fue eso, por qué me gustó" 🔥`,
                `@${senderNumber} tocó a @${targetNumber} con calma calculada. El chat lo sintió 😏`,
                `El sistema registra caricias de @${senderNumber} a @${targetNumber}: nivel peligroso alcanzado 🫦`,
                `@${senderNumber} y @${targetNumber}: esas caricias claramente ya no son de amigos 👀`,
                `@${senderNumber} acarició a @${targetNumber} y el bot tuvo un error de sistema 😭`,
              ],
              morder: [
                `@${senderNumber} mordió a @${targetNumber} con confianza excesiva 😏`,
                `El sistema registra: @${senderNumber} dejó marca simbólica en @${targetNumber} 🔥`,
                `@${senderNumber} convirtió a @${targetNumber} en objetivo favorito. Mordida ejecutada 🫣`,
                `@${senderNumber} mordió a @${targetNumber} y el bot no hizo preguntas 😌`,
                `@${targetNumber} fue mordido/a por @${senderNumber}. El daño fue emocionalmente confuso 👀`,
                `Mordida registrada: @${senderNumber} fue por @${targetNumber} con demasiada seguridad 🫦`,
                `@${senderNumber} atacó a @${targetNumber} de la manera más rara y el grupo no supo cómo reaccionar 😭`,
              ],
              picar: [
                `@${senderNumber} molestó a @${targetNumber} con energía sospechosa 🫦`,
                `El bot registra: @${senderNumber} activó modo "te voy a molestar todo el día" en @${targetNumber} 😏`,
                `@${senderNumber} provocó a @${targetNumber} sin miedo al caos resultante 🔥`,
                `@${senderNumber} incomodó a @${targetNumber} de forma divertida. El chat aprueba 😌`,
                `@${targetNumber} fue el objetivo de @${senderNumber}. El caos fue predecible 🫣`,
                `@${senderNumber} jugó demasiado con @${targetNumber} y el bot lo observó todo 👀`,
                `Datos del sistema: @${senderNumber} lleva 3 intentos de molestar a @${targetNumber} esta semana 😭`,
              ],
              chocar: [
                `@${senderNumber} chocó los cinco con @${targetNumber} con energía que el chat sintió 😎`,
                `@${senderNumber} sincronizó vibra con @${targetNumber}. El sistema lo aprueba 😌`,
                `El bot registra: @${senderNumber} y @${targetNumber} en perfecta conexión momentánea 🔥`,
                `@${senderNumber} chocó manos con @${targetNumber} y el evento fue más emotivo de lo necesario 🫣`,
                `@${senderNumber} y @${targetNumber}: ese choque fue claramente el inicio de algo 😏`,
                `Conexión casual confirmada entre @${senderNumber} y @${targetNumber}. El bot lo notó 👀`,
                `@${senderNumber} chocó con @${targetNumber} y el sistema detectó sincronía peligrosa 🫦`,
              ],
              aplaudir: [
                `@${senderNumber} aplaudió a @${targetNumber} con emoción desproporcionada 👀`,
                `El bot registra: @${senderNumber} validó la existencia de @${targetNumber} con aplausos 😏`,
                `@${senderNumber} celebró a @${targetNumber} como si fuera el protagonista del grupo 🔥`,
                `@${senderNumber} aplaudió y el chat se puso raro en el buen sentido 😌`,
                `@${senderNumber} hizo show de admiración hacia @${targetNumber}. El sistema aplaude también 🫣`,
                `Dato curioso: @${senderNumber} aplaudió a @${targetNumber} con más energía de la necesaria 😭`,
                `@${senderNumber} y @${targetNumber}: ese aplauso tenía más intención que forma 👀`,
              ],
              regalar: [
                `@${senderNumber} le dio algo a @${targetNumber} con intención sospechosa 🎁`,
                `El bot registra: @${senderNumber} activó modo generosidad peligrosa en @${targetNumber} 😏`,
                `@${senderNumber} sorprendió a @${targetNumber} con algo que el sistema no puede describir 🔥`,
                `@${senderNumber} regaló algo a @${targetNumber}. El chat entero tiene preguntas 🫣`,
                `@${senderNumber} hizo un gesto inesperado hacia @${targetNumber}. Nadie sabe qué pensar 😌`,
                `Actividad registrada: @${senderNumber} entregó algo a @${targetNumber} con demasiada calma 👀`,
                `@${senderNumber} fue a dar un regalo y @${targetNumber} claramente no esperaba eso 😭`,
              ],
              cafecito: [
                `@${senderNumber} invitó a @${targetNumber} a un cafecito con intenciones sospechosas 😏`,
                `El sistema detecta: @${senderNumber} quiere "hablar cosas" con @${targetNumber} en privado 🔥`,
                `@${senderNumber} dijo "cafecito" pero el bot detectó otra cosa 🫣`,
                `@${senderNumber} propuso café con @${targetNumber}. Tensión pre-detectada 😌`,
                `@${senderNumber} y @${targetNumber}: ese cafecito no termina siendo solo café 👀`,
                `El bot pregunta: ¿ese cafecito de @${senderNumber} y @${targetNumber} dónde va? 🫦`,
                `Plan detectado: @${senderNumber} invitó a @${targetNumber} a café + charla + cosas sin nombre 😭`,
              ],
              confesar: [
                `@${senderNumber} confesó cosas peligrosas a @${targetNumber} y el chat lo siente 🫣`,
                `El sistema registra: @${senderNumber} activó modo sinceridad extrema con @${targetNumber} 🔥`,
                `@${senderNumber} dijo algo que cambió la vibra del chat para siempre 😏`,
                `@${senderNumber} se puso demasiado emocional con @${targetNumber}. El bot tomó nota 😌`,
                `@${senderNumber} confesó y ahora @${targetNumber} tiene información sensible 👀`,
                `El bot guarda la confesión de @${senderNumber} en sus crónicas. @${targetNumber} lo sabe todo ahora 🫦`,
                `@${senderNumber} dijo demasiado a @${targetNumber}. No hay botón de deshacer para eso 😭`,
              ],
              duelo: [
                `@${senderNumber} retó a @${targetNumber} a duelo de miradas. Tensión máxima 🔥`,
                `El sistema registra: @${senderNumber} inició combate emocional contra @${targetNumber} 😏`,
                `@${senderNumber} vs @${targetNumber}: la rivalidad oficial del grupo 🫣`,
                `@${senderNumber} desafió a @${targetNumber} sin dudar. El chat eligió bando 😌`,
                `Duelo declarado: @${senderNumber} declaró guerra simbólica a @${targetNumber} 👀`,
                `El bot moderará el duelo entre @${senderNumber} y @${targetNumber}. Que empiece el espectáculo 🫦`,
                `@${senderNumber} y @${targetNumber} se miraron fijo y el grupo supo que habría drama 😭`,
              ],
              hack: [
                `@${senderNumber} hackeó la atención de @${targetNumber} exitosamente 😏`,
                `El sistema detecta: @${senderNumber} invadió la mente de @${targetNumber} 🔥`,
                `@${senderNumber} ejecutó acceso no autorizado al corazón de @${targetNumber} 🫣`,
                `@${senderNumber} dejó a @${targetNumber} en modo bug emocional 😭`,
                `Hack ejecutado: @${senderNumber} alteró las emociones de @${targetNumber} desde el interior 😌`,
                `El bot registra: @${senderNumber} tomó control parcial de @${targetNumber}. Sin antivirus detectado 👀`,
                `@${senderNumber} hackeó a @${targetNumber} y ahora @${targetNumber} no puede pensar en otra cosa 🫦`,
              ],
              ignorar: [
                `@${senderNumber} ignoró a @${targetNumber} con estilo dramático 💔`,
                `El sistema confirma: @${senderNumber} aplicó silencio estratégico a @${targetNumber} 😏`,
                `@${senderNumber} dejó a @${targetNumber} en visto emocional. El impacto fue masivo 🔥`,
                `@${senderNumber} fingió que @${targetNumber} no existe. El chat lo vio todo 😌`,
                `Ignorancia premium ejecutada: @${senderNumber} pasó por @${targetNumber} sin verlo/a 🫣`,
                `@${senderNumber} causó daño emocional en @${targetNumber} sin decir una sola palabra 👀`,
                `El bot registra: @${senderNumber} ignoró a @${targetNumber} con demasiada elegancia para ser accidental 😭`,
              ],
              crush: [
                `@${senderNumber} acaba de confirmar que @${targetNumber} es su debilidad oficial 😏`,
                `El sistema detecta: @${senderNumber} tiene pensamientos sospechosos sobre @${targetNumber} 🔥`,
                `@${senderNumber} ya no puede disimular lo que siente por @${targetNumber} 🫣`,
                `@${senderNumber} cayó en la trampa emocional de @${targetNumber} sin resistencia 😌`,
                `El bot registra crush activo: @${senderNumber} → @${targetNumber}. Riesgo de obviedad: alto 👀`,
                `@${senderNumber} fue capturado/a emocionalmente por @${targetNumber}. El grupo lo sabía desde antes 🫦`,
                `Dato confirmado: @${senderNumber} piensa en @${targetNumber} más de lo que admitirá jamás 😭`,
              ],
            }

            if (animeCommands[comando]) {
              const frases = animeCommands[comando]
              const msg2 = pickFresh(frases, `anime:${comando}:${sender}`, recentBotReplies, 5)
              // Karma: interacción entre usuarios da karma
              if (target) {
                addKarma(from, sender, 1)
                addKarma(from, target, 1)
              }
              await sendGif(sock, from, comando, msg2, [sender, target].filter(Boolean))
              return
            }

            // ── SOLO GIF ──────────────────────────────────
           const soloGifCommands = {
              llorar: [
                `@${senderNumber} está llorando y el bot no tiene pañuelos virtuales 😭`,
                `@${senderNumber} activó modo drama máximo. El chat observa en silencio 🔥`,
                `El sistema registra: @${senderNumber} experimentando niveles de melancolía no solicitados 😌`,
              ],
              bailar: [
                `@${senderNumber} está bailando y el bot reconoce la energía 🔥`,
                `@${senderNumber} activó modo baile sin pedir permiso al chat 😏`,
                `El sistema aprueba el baile de @${senderNumber}. Puntuación: 8.5/10 🎵`,
              ],
              feliz: [
                `@${senderNumber} está feliz y el bot también por contagio digital 😌`,
                `El sistema detecta: @${senderNumber} irradiando buena vibra hoy 🔥`,
                `@${senderNumber} en modo felicidad. El chat lo agradece 😏`,
              ],
              sonreir: [
                `@${senderNumber} sonríe y el bot lo registra como evento positivo 😌`,
                `@${senderNumber} activó su sonrisa más peligrosa 😏`,
                `El sistema detecta: @${senderNumber} tiene sonrisa de los que saben algo 🔥`,
              ],
              waifu: ['Waifu random del sistema! 🎌', 'El bot entrega waifu con orgullo 🔥', 'Waifu detectada en la base de datos! 😏'],
              neko: ['Neko random! El bot aprueba 🐱', 'Neko entregado con afecto digital 😌', 'El sistema encontró un neko para ti 🔥'],
              reir: [
                `@${senderNumber} se está riendo y el bot no sabe si es buena o mala señal 😏`,
                `@${senderNumber} activó modo carcajada. El chat se contagia 🔥`,
                `El sistema registra: @${senderNumber} con niveles de risa sospechosamente altos 😌`,
              ],
              asentir: [
                `@${senderNumber} asintió con la energía de quien sabe demasiado 😏`,
                `El sistema registra: @${senderNumber} aprobó algo en silencio 🔥`,
                `@${senderNumber} asintió y el chat entendió el mensaje 😌`,
              ],
              pulgar: [
                `@${senderNumber} dio el pulgar arriba. El sistema lo aprueba 😏`,
                `@${senderNumber} validó algo con estilo 🔥`,
                `El bot registra: @${senderNumber} en modo aprobación 😌`,
              ],
              mirar: [
                `@${senderNumber} está mirando fijo y el chat lo siente 👀`,
                `El sistema detecta: @${senderNumber} observando con demasiada intensidad 😏`,
                `@${senderNumber} activó modo stare. Nadie sabe qué piensa 🔥`,
              ],
              facepalm: [
                `@${senderNumber} no puede creer lo que acaba de pasar 😭`,
                `El sistema registra: @${senderNumber} en modo decepción profunda 🔥`,
                `@${senderNumber} hizo facepalm y el bot lo entiende perfectamente 😌`,
              ],
              aburrir: [
                `@${senderNumber} está aburrido/a. El chat lo está fallando 😭`,
                `El sistema detecta: @${senderNumber} con niveles de aburrimiento críticos 😏`,
                `@${senderNumber} bosteza. El bot recomienda .reto o .verdad 🔥`,
              ],
              confundir: [
                `@${senderNumber} está confundido/a y el bot tampoco entiende 😭`,
                `El sistema registra: @${senderNumber} en modo "qué está pasando" 😏`,
                `@${senderNumber} activó cara de confusión máxima 🔥`,
              ],
              emocionar: [
                `@${senderNumber} está emocionado/a y el bot lo celebra 🔥`,
                `El sistema detecta: @${senderNumber} irradiando hype peligroso 😏`,
                `@${senderNumber} en modo emoción total. El chat lo siente 😌`,
              ],
              nervios: [
                `@${senderNumber} está nervioso/a y el bot detecta la vibra 🫣`,
                `El sistema registra: @${senderNumber} con niveles de ansiedad elevados 😏`,
                `@${senderNumber} activó modo nervios. El chat pregunta por qué 🔥`,
              ],
              orgullo: [
                `@${senderNumber} está orgulloso/a y tiene razón 😏`,
                `El sistema aprueba el orgullo de @${senderNumber} 🔥`,
                `@${senderNumber} en modo orgulloso/a. Bien merecido 😌`,
              ],
              asustar: [
                `@${senderNumber} asustó a alguien del chat sin esfuerzo 😏`,
                `El sistema registra: @${senderNumber} generando terror leve 🔥`,
                `@${senderNumber} activó modo susto. El chat reaccionó 😭`,
              ],
              sorprender: [
                `@${senderNumber} está sorprendido/a. El sistema también 😏`,
                `El sistema registra: @${senderNumber} en modo shock total 🔥`,
                `@${senderNumber} activó cara de sorpresa máxima 😌`,
              ],
              dormir: [
                `@${senderNumber} se quedó dormido/a en el chat 😭`,
                `El sistema detecta: @${senderNumber} con niveles de sueño críticos 😌`,
                `@${senderNumber} duerme. El chat continúa sin él/ella 🔥`,
              ],
              enojar: [
                `@${senderNumber} está enojado/a y el bot recomienda respirar 😏`,
                `El sistema registra: @${senderNumber} en modo furia controlada 🔥`,
                `@${senderNumber} activó modo enojo. El chat se pone serio 😌`,
              ],
              lamer: [
                `@${senderNumber} lamió algo y el bot no hace preguntas 😏`,
                `El sistema registra: @${senderNumber} con comportamiento cuestionable 🔥`,
                `@${senderNumber} activó modo lamer. El chat tomó nota 😌`,
              ],
              bonk: [
                `@${senderNumber} bonkeó al chat sin motivo aparente 😏`,
                `El sistema registra: @${senderNumber} golpeando cosas aleatoriamente 🔥`,
                `@${senderNumber} activó el bonk. Nadie lo pidió pero todos lo aceptan 😌`,
              ],
              yeet: [
                `@${senderNumber} yeetó algo al vacío con demasiada confianza 😏`,
                `El sistema registra: @${senderNumber} lanzando cosas sin pedir permiso 🔥`,
                `@${senderNumber} activó modo yeet. El chat observa 😌`,
              ],
              abrazar2: [
                `@${senderNumber} glompeó a alguien con energía desbordante 🔥`,
                `El sistema registra: @${senderNumber} abrazando con fuerza innecesaria 😏`,
                `@${senderNumber} activó abrazo de impacto. Sin víctimas reportadas 😌`,
              ],
              comer: [
                `@${senderNumber} está comiendo en el chat sin compartir 😭`,
                `El sistema registra: @${senderNumber} en modo nom nom 🔥`,
                `@${senderNumber} comiendo. El bot pide su parte 😏`,
              ],
              cringe: [
                `@${senderNumber} hizo algo y el chat no supo cómo reaccionar 😭`,
                `El sistema registra: @${senderNumber} generando cringe involuntario 🔥`,
                `@${senderNumber} activó modo cringe. El chat se encogió 😌`,
              ],
              aullar: [
                `@${senderNumber} aulló al chat y el bot lo respeta 🐺`,
                `El sistema registra: @${senderNumber} en modo lobo solitario 🔥`,
                `@${senderNumber} activó el awoo. El chat respondió en silencio 😏`,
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
                await sendText(sock, from, 'Ejemplo: .play bad bunny titi me pregunto', [], 'play')
                return
              }
              const loadings = [
                `Buscando: ${argText}… negociando con YouTube 🔥`,
                `Buscando: ${argText}… trabajando bajo presión 😮‍💨`,
                `Buscando: ${argText}… el sistema busca con actitud 🫦`,
                `Buscando: ${argText}… casi listo, no desesperes 😌`,
                `Buscando: ${argText}… el bot usa sus contactos oscuros 😏`,
              ]
              await sendGif(sock, from, 'play', pick(loadings))
              let playDir = null
              try {
                const result = await downloadYoutubeAudio(argText)
                playDir = result.dir
                await sock.sendMessage(from, { audio: result.audio, mimetype: 'audio/mpeg', ptt: false }, sendOptions())
                const successes = [
                  `Listo 😌: ${result.title}`,
                  `Canción entregada 🔥: ${result.title}`,
                  `Aquí tu música 😏: ${result.title}`,
                  `Descargado con éxito 🫦: ${result.title}`,
                ]
                await sendText(sock, from, pick(successes), [], 'play')
              } catch (e) {
                console.log('Error play:', e?.message)
                const errors = [
                  `Falló la descarga 🔥 intenta algo más normal`,
                  `YouTube está esquivando tu solicitud 😌`,
                  `Error técnico 🫦 el sistema dijo: "no hoy"`,
                  `${softInsult(sender, senderName)}\n\nTambién falló el play: ${e.message}`,
                ]
                await sendText(sock, from, pick(errors), [], 'play_error')
              } finally {
                if (playDir) await fs.rm(playDir, { recursive: true, force: true }).catch(() => {})
              }
              return
            }

            // ── SHIP ──────────────────────────────────────
            if (comando === 'ship') {
              if (!target) { await sendText(sock, from, 'Ejemplo: .ship @usuario', [], 'ship'); return }
              const pct = Math.floor(Math.random() * 101)
              const label = pct > 80 ? 'ALERTA: conexión peligrosa detectada 😏🔥' :
                pct > 60 ? 'Química sospechosamente fuerte 🫦' :
                pct > 40 ? 'Hay tensión, no lo nieguen 😌' :
                pct > 20 ? 'Interacción en desarrollo… 🫣' :
                'Compatibilidad dudosa pero entretenida 😭'
              const ships = [
                `${label}: @${senderNumber} y @${targetNumber} tienen *${pct}%* de compatibilidad emocional.`,
                `El sistema no sabe si separarlos o juntarlos: @${senderNumber} x @${targetNumber} = *${pct}%* 😏`,
                `@${senderNumber} y @${targetNumber} generan campo de tensión difícil de ignorar 🔥`,
                `Compatibilidad calculada: *${pct}%*. Riesgo de "pensarse demasiado" elevado 😏`,
                `El bot encontró demasiada química entre @${senderNumber} y @${targetNumber}: *${pct}%* 🫦`,
                `@${senderNumber} y @${targetNumber} fueron emparejados por el caos del sistema: *${pct}%* 🔥`,
                `El algoritmo dice que esto no es casualidad… *${pct}%* confirmado 🫣`,
              ]
              const shipMsg = pickFresh(ships, `ship:${sender}:${target}`, recentBotReplies, 4)
              await sendGif(sock, from, 'ship', shipMsg, [sender, target])
              return
            }

            // ── GAY/AURA ──────────────────────────────────
            if (comando === 'gay' || comando === 'aura') {
              if (!target) { await sendText(sock, from, `Ejemplo: .${comando} @usuario`, [], comando); return }
              const pct = Math.floor(Math.random() * 101)
              const phrases = [
                `@${targetNumber} fue analizado con *${pct}%* en el medidor especial del sistema 😏`,
                `El bot detecta en @${targetNumber}: *${pct}%* de energía fuera de lo común 🔥`,
                `@${targetNumber} registra *${pct}%* en la escala de comportamiento sospechoso 😌`,
                `El sistema asigna a @${targetNumber}: *${pct}%* de nivel "el grupo lo nota" 🫣`,
                `@${targetNumber} tiene *${pct}%* de aura detectada por el bot 😏`,
                `El detector registró *${pct}%* en @${targetNumber}. El chat tomó nota 👀`,
              ]
              await sendGif(sock, from, comando, pickFresh(phrases, `gay:${target}`, recentBotReplies, 4), [target])
              return
            }

            // ── KILL ──────────────────────────────────────
            if (comando === 'kill') {
              if (!target) { await sendText(sock, from, 'Ejemplo: .kill @usuario', [], 'kill'); return }
              const kills = [
                `@${senderNumber} eliminó a @${targetNumber} con una mirada que dejó el chat en silencio 😌`,
                `@${senderNumber} derribó a @${targetNumber} con pura tensión acumulada 🔥`,
                `@${senderNumber} hizo un combo final sobre @${targetNumber} que el chat no superó 😏`,
                `@${senderNumber} desactivó a @${targetNumber} con una sola interacción peligrosa 🫣`,
                `@${senderNumber} mandó a @${targetNumber} al lobby emocional sin retorno 😮‍💨`,
                `@${senderNumber} eliminó a @${targetNumber} con demasiado estilo para ser casual 😏`,
                `@${senderNumber} terminó con @${targetNumber} sin armas, solo vibra 🔥`,
                `El bot registra: @${senderNumber} ejecutó eliminación de @${targetNumber}. Efectividad: 100% 😌`,
              ]
              await sendGif(sock, from, 'kill', pickFresh(kills, `kill:${sender}`, recentBotReplies, 5), [sender, target])
              addKarma(from, sender, 2)
              addKarma(from, target, -1)
              return
            }

            // ── PIROPO ────────────────────────────────────
            if (comando === 'piropo') {
              const piropos = [
                'Tu mirada tiene demasiadas malas intenciones para verse tan tierna 😏',
                'Eres de esas personas que provocan problemas… y aun así nadie quiere alejarse 🔥',
                'No sé qué me gusta más, tu sonrisa o las ideas indebidas que me das 🫦',
                'Tienes energía de "no debería acercarme"… pero ya es tarde 😌',
                'Si el coqueteo fuera deporte, contigo ya estaría lesionado/a 🫣',
                'Tu voz tiene algo sospechosamente adictivo 🔥',
                'No eres mi tipo… eres peor, porque ahora no dejo de pensarte 😏',
                'Tienes cara de besar y luego actuar inocente 👀',
                'Eres exactamente el tipo de problema que aceptaría feliz 😌',
                'Tu aura y mis malas decisiones harían muy buena pareja 🫦',
                'No coquetees tan bonito/a o voy a empezar a tomarlo en serio 😏',
                'Tienes una sonrisa que debería venir con advertencia 🔥',
                'Eres de esas personas que miran dos segundos y ya dejan pensando 🫣',
                'La tensión contigo llega antes que la conversación 😌',
                'Eres como el WiFi bueno… apenas apareces todos se quieren conectar 😏',
              ]
              await sendGif(sock, from, 'piropo', pickFresh(piropos, `piropo:${from}`, recentBotReplies, 6))
              return
            }

            // ── RETO ──────────────────────────────────────
            if (comando === 'reto') {
              const retos = [
                'Manda un audio diciendo la indirecta más peligrosa que se te ocurra.',
                'Elige a alguien del grupo y dile algo que claramente subiría la tensión.',
                'Describe tu cita ideal en la que claramente terminarían pasando cosas.',
                'Manda un emoji que describa exactamente tu mente ahora mismo 😏',
                'Escribe un mensaje demasiado atrevido… pero sin decir nombres.',
                'Dile a alguien del grupo una virtud peligrosamente atractiva.',
                'Manda un sticker que represente tu energía romántica actual.',
                'Escribe cómo coquetearías si estuvieran solos a oscuras.',
                'Di qué parte de alguien te distrae más sin decir quién.',
                'Haz una confesión romántica sospechosamente intensa.',
                'Elige a alguien y dile una frase que lo pondría nervioso/a.',
                'Describe la mirada perfecta para crear tensión.',
                'Dile a alguien del grupo por qué sería mala idea quedarse solos/as contigo.',
                'Escribe una indirecta tan fuerte que el chat quede incómodo.',
                'Haz un mini poema coqueto improvisado para alguien del grupo.',
                'Escribe algo que dirías pegado al oído de alguien.',
                'Menciona qué tipo de persona te hace perder la calma rápido.',
              ]
              await sendGif(sock, from, 'reto', `Reto: ${pickFresh(retos, `reto:${from}`, recentBotReplies, 6)}`)
              return
            }

            // ── VERDAD ────────────────────────────────────
            if (comando === 'verdad') {
              const truths = [
                'Qué tan rápido perderías la inocencia con la persona correcta?',
                'Con quién del grupo claramente hay tensión escondida?',
                'Qué tipo de besos te dejan pensando toda la noche?',
                'Cuál es tu mayor debilidad cuando alguien te provoca?',
                'A quién del grupo le aceptarías una cita peligrosa?',
                'Qué parte del cuerpo te distrae más de alguien?',
                'Alguna vez te han dejado demasiado nervioso/a con una mirada?',
                'Qué indirecta te prende más rápido?',
                'Con quién del grupo dormir juntos/as sería una mala idea?',
                'Qué es lo primero que notas cuando alguien te atrae demasiado?',
                'Alguna vez terminaste demasiado cerca de alguien "sin querer"?',
                'Cuál fue el mensaje más atrevido que has querido mandar?',
                'Alguna vez alguien te hizo perder la calma solo hablando?',
                'Qué tipo de voz te parece demasiado atractiva?',
                'Con quién del grupo claramente pisarías la línea de amigos?',
              ]
              await sendGif(sock, from, 'verdad', `Verdad: ${pickFresh(truths, `verdad:${from}`, recentBotReplies, 5)}`)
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
              const options = ['piedra','papel','tijera']
              const user = (args[0]||'').toLowerCase()
              if (!options.includes(user)) { await sendText(sock, from, 'Ejemplo: .ppt piedra', [], 'ppt'); return }
              const bot = pick(options)
              const win = (user==='piedra'&&bot==='tijera')||(user==='papel'&&bot==='piedra')||(user==='tijera'&&bot==='papel')
              let result
              if (user === bot) result = pick(['Empate. Igual de impredecibles los dos 😭','Empate. El sistema detectó mediocridad mutua.','Empate… tensión innecesaria.'])
              else if (win) result = pick(['Ganaste. Sospechosamente sabes jugar esto 😏','Ganaste. El bot quedó humillado públicamente.','Ganaste. Hoy puedes presumirle a alguien.','El bot se inclina ante @'+senderNumber+' 🔥'])
              else result = pick(['Perdiste. Qué decepción 😭','Perdiste. El bot acaba de educarte.','Perdiste. Hasta una calculadora habría jugado mejor.','Perdiste. El sistema recomienda practicar con personas más pacientes.'])
              await sendGif(sock, from, 'ppt', `Tu: ${user}\nBot: ${bot}\n\n${result}`, [sender])
              return
            }

            // ── ELEGIR ────────────────────────────────────
            if (comando === 'elegir') {
              const choices = argText.split('|').map(s => s.trim()).filter(Boolean)
              if (choices.length < 2) { await sendText(sock, from, 'Ejemplo: .elegir opcion1 | opcion2', [], 'elegir'); return }
              const chosen = pick(choices)
              const extras = [
                `El sistema eligió: *${chosen}* 😏`,
                `Después de análisis profundo: *${chosen}* 🔥`,
                `La tensión del chat decidió: *${chosen}* 😌`,
                `El bot eligió *${chosen}*… el caos está en control 🫣`,
                `Claramente la mejor opción es: *${chosen}* 😏`,
              ]
              await sendGif(sock, from, 'elegir', pick(extras))
              return
            }

            // ── TOP ───────────────────────────────────────
            if (comando === 'top') {
              if (!isGroup || !(await ensureGroupMeta())) { await sendText(sock, from, 'El top funciona en grupos.', [], 'top'); return }
              const title = argText || 'del grupo'
              const members = shuffled(meta.participants.map(p => p.id||p.phoneNumber||p.lid).filter(Boolean)).slice(0, 5)
              const lines = members.map((jid, i) => `${i+1}. @${displayNumber(jid)}`)
              await sendGif(sock, from, 'top', `Top ${title}\n\n${lines.join('\n')}`, members)
              return
            }

            // ── PAREJA ────────────────────────────────────
            if (comando === 'pareja') {
              if (!isGroup || !(await ensureGroupMeta())) { await sendText(sock, from, 'Ese comando solo funciona en grupos.', [], 'pareja'); return }
              const members = meta.participants.map(p => p.id||p.phoneNumber||p.lid).filter(Boolean)
              if (members.length < 2) { await sendText(sock, from, 'Necesito al menos dos personas en el grupo.', [], 'pareja'); return }
              const first = pick(members)
              let second = pick(members)
              while (sameJid(first, second) && members.length > 1) second = pick(members)
              const frases = [
                `La tensión entre @${displayNumber(first)} y @${displayNumber(second)} ya no se puede ocultar 😏`,
                `El sistema detectó demasiada química entre @${displayNumber(first)} y @${displayNumber(second)} 🫦`,
                `Pareja peligrosa detectada: @${displayNumber(first)} y @${displayNumber(second)} 🔥`,
                `@${displayNumber(first)} y @${displayNumber(second)} claramente ya se imaginaban juntos/as 😌`,
                `Hot match confirmado entre @${displayNumber(first)} y @${displayNumber(second)} 😏`,
                `@${displayNumber(first)} y @${displayNumber(second)} parecen una mala idea… de las buenas 🫦`,
                `El radar romántico eligió a @${displayNumber(first)} y @${displayNumber(second)} 🔥`,
                `La manera en que @${displayNumber(first)} mira a @${displayNumber(second)} ya puso nervioso al bot 😌`,
              ]
              await sendGif(sock, from, 'pareja', pick(frases), [first, second])
              return
            }

            // ── RULETA ────────────────────────────────────
            if (comando === 'ruleta') {
              if (!isGroup || !(await ensureGroupMeta())) { await sendText(sock, from, 'La ruleta funciona en grupos.', [], 'ruleta'); return }
              const members = meta.participants.map(p => p.id||p.phoneNumber||p.lid).filter(Boolean)
              const chosen = pick(members)
              const ruletas = [
                `La ruleta eligió a @${displayNumber(chosen)}. Le toca responder o cumplir reto 🎲`,
                `@${displayNumber(chosen)} fue seleccionado/a por el azar del sistema 😏`,
                `El sistema apuntó a @${displayNumber(chosen)}. Suerte, la va a necesitar 🔥`,
                `La ruleta del caos cayó en @${displayNumber(chosen)} 😌`,
              ]
              await sendGif(sock, from, 'ruleta', pick(ruletas), [chosen])
              return
            }

            // ── PREGUNTA ──────────────────────────────────
            if (comando === 'pregunta') {
              const questions = [
                'Con quién del grupo claramente terminarías besándote después de una noche larga?',
                'A quién del chat dejarías arrinconarte sin poner resistencia?',
                'Quién del grupo tiene más pinta de provocar y luego hacerse el/la inocente?',
                'Con quién del grupo tendrías una tensión imposible de disimular?',
                'A quién le aceptarías una invitación peligrosa sin pensarlo mucho?',
                'Quién parece besar demasiado bien solo por cómo habla?',
                'Con quién del grupo dormir juntos/as sería una terrible idea?',
                'Quién tiene más energía de "te voy a tentar toda la noche"?',
                'A quién del grupo le dejarías decirte cosas al oído?',
                'Con quién del chat claramente hay ganas escondidas?',
                'Quién del grupo tiene más pinta de perder el control en un momento de tensión?',
                'A quién del grupo le seguirías el juego aunque supieras que termina mal?',
              ]
              await sendGif(sock, from, 'pregunta', `Pregunta: ${pickFresh(questions, `preg:${from}`, recentBotReplies, 5)}`)
              return
            }

            // ── YO NUNCA ──────────────────────────────────
            if (comando === 'yonunca') {
              const prompts = [
                'Yo nunca he terminado coqueteando más de lo planeado.',
                'Yo nunca he sentido tensión con alguien solo por miradas.',
                'Yo nunca he releído mensajes porque me dejaron pensando demasiado.',
                'Yo nunca he querido besar a alguien después de una conversación peligrosa.',
                'Yo nunca he mandado indirectas esperando que alguien las entendiera.',
                'Yo nunca he imaginado escenarios indebidos con alguien del chat.',
                'Yo nunca he dicho "duerme bien" queriendo decir otra cosa.',
                'Yo nunca he provocado a alguien solo para ver cómo reaccionaba.',
                'Yo nunca he querido quedarme a solas con alguien por razones sospechosas.',
                'Yo nunca he sonreído como idiota/a leyendo mensajes atrevidos.',
                'Yo nunca he seguido el juego sabiendo perfectamente a dónde iba.',
                'Yo nunca he dejado a alguien pensando en mí a propósito.',
              ]
              await sendGif(sock, from, 'yonunca', pickFresh(prompts, `yon:${from}`, recentBotReplies, 5))
              return
            }

            // ── SUERTE ────────────────────────────────────
            if (comando === 'suerte') {
              const pct = Math.floor(Math.random() * 101)
              const luck = pct >= 80 ? 'Hoy te va increíble 🌟' : pct >= 50 ? 'Día decente 😌' : pct >= 20 ? 'Cuidado con las decisiones 😭' : 'Quédate en cama 💀'
              await sendGif(sock, from, 'suerte', `La suerte de @${senderNumber} hoy: *${pct}%*\n\n${luck}`, [sender])
              return
            }

            // ── REVERSE ───────────────────────────────────
            if (comando === 'reverse') {
              if (!argText) { await sendText(sock, from, 'Ejemplo: .reverse el bot es genio', [], 'reverse'); return }
              await sendGif(sock, from, 'reverse', `🔄 ${argText.split('').reverse().join('')}`)
              return
            }

            // ── COMANDOS +18 ──────────────────────────────
            if (['caliente','coquetear18','hotship','verdad18','reto18'].includes(comando)) {
              if (!isGroup) { await sendText(sock, from, 'Los comandos +18 solo son para grupos.', [], comando); return }
              if (!getGroupSettings(from).adult) { await sendText(sock, from, 'Modo +18 apagado. Un admin puede activarlo con .modo18 on.', [], comando); return }
              if (['coquetear18','hotship'].includes(comando) && !target) { await sendText(sock, from, `Ejemplo: .${comando} @usuario`, [], comando); return }

              const adultPhrases = {
                caliente: [
                  'Modo tensión activado: di algo que deje a alguien pensando en ti 😏',
                  'Coqueteo leve permitido: manda una indirecta peligrosa a alguien del grupo 🫦',
                  'Modo 18: escribe algo que solo una persona específica entendería 🔥',
                  'Tensión detectada: manda una frase que parezca broma pero no lo sea 😏',
                  'Coqueteo activo: deja a alguien del grupo con duda mental toda la noche 🫣',
                ],
                coquetear18: [
                  `@${senderNumber} miró a @${targetNumber} como si quisiera meterse en problemas esta noche 😏`,
                  `@${senderNumber} empezó a provocar a @${targetNumber} y ahora ninguno sabe cómo bajar la tensión 🫦`,
                  `@${senderNumber} se acercó demasiado a @${targetNumber}… y ya nadie cree que esto siga siendo inocente 😌`,
                  `@${senderNumber} hizo que @${targetNumber} se pusiera nervioso/a… y claramente le gustó demasiado 🫣`,
                  `@${senderNumber} y @${targetNumber} ya cruzaron esa línea donde "solo era juego" 🔥`,
                ],
                hotship: [
                  `Hot ship: @${senderNumber} y @${targetNumber} tienen *${Math.floor(Math.random()*101)}%* de tensión acumulada 😏`,
                  `El sistema detectó demasiada química entre @${senderNumber} y @${targetNumber}. Recomendación: no dejarlos solos 🫦`,
                  `La tensión entre @${senderNumber} y @${targetNumber} ya puso nervioso hasta al bot 😏`,
                ],
                verdad18: [
                  'Verdad +18: qué tipo de tensión te gusta crear cuando estás a solas con alguien?',
                  'Verdad +18: cuál es la indirecta más peligrosa que has mandado?',
                  'Verdad +18: alguna vez terminaste demasiado cerca de alguien "sin querer"?',
                  'Verdad +18: qué harías si alguien te arrinconara y te hablara bajito al oído?',
                  'Verdad +18: cuál sería tu excusa perfecta para quedarte a solas con alguien?',
                ],
                reto18: [
                  'Reto +18: elige a alguien y dile qué harías si se quedaran solos esta noche.',
                  'Reto +18: manda una indirecta tan peligrosa que haga sonrojar a alguien del chat.',
                  'Reto +18: describe cómo provocarías a alguien sin tocarlo/la.',
                  'Reto +18: dile a alguien del chat qué tiene que te parece peligrosamente atractivo.',
                  'Reto +18: escribe una indirecta que claramente no sea accidental.',
                ],
              }
              await sendGif(sock, from, comando, pick(adultPhrases[comando]), target ? [sender, target] : [sender])
              return
            }

            // ── DADO ──────────────────────────────────────
            if (comando === 'dado') {
              const val = Math.floor(Math.random() * 6) + 1
              const comments = { 1:'Miseria pura 💀', 2:'Casi nada 😭', 3:'Mediocridad digna 😌', 4:'Decente 😏', 5:'Buena tirada 🔥', 6:'CRÍTICO! 🌟' }
              await sendGif(sock, from, 'dado', `🎲 @${senderNumber} sacó un *${val}*\n${comments[val]}`, [sender])
              return
            }

            // ── MONEDA ────────────────────────────────────
            if (comando === 'moneda') {
              const result = Math.random() < 0.5 ? 'cara' : 'sello'
              const comments = { cara: pick(['Cara! El universo decidió 😌','Cara! El sistema habló 🔥']), sello: pick(['Sello! El bot no miente 😏','Sello! El azar lo decidió 🫣']) }
              await sendGif(sock, from, 'moneda', `🪙 @${senderNumber} tiró la moneda: *${result}*\n${comments[result]}`, [sender])
              return
            }

            // ── 8BALL ─────────────────────────────────────
            if (comando === '8ball') {
              if (!argText) { await sendText(sock, from, 'Ejemplo: .8ball voy a ser rico?', [], '8ball'); return }
              const answers = [
                'Sí, definitivamente 🌟', 'No lo creo 😌', 'Las señales dicen que sí 😏',
                'Mejor no contar con eso 😭', 'Sin duda 🔥', 'Muy dudoso 🫣',
                'Pregunta de nuevo luego 👀', 'Es casi seguro 😌', 'Mis fuentes dicen que no 💀',
                'El futuro está movido… nadie sabe 🫦',
              ]
              await sendGif(sock, from, '8ball', `*${argText}*\n\n${pick(answers)}`)
              return
            }

            // ── COMANDOS ADMIN ─────────────────────────────
            const adminCommands = new Set([
              'kick','banear','promote','demote','warn','unwarn','warnings',
              'cerrargrupo','abrirgrupo','todos','link','del','modo18',
            ])

            if (!isGroup || !(await ensureGroupMeta())) {
              if (adminCommands.has(comando)) await sendText(sock, from, 'Ese comando solo funciona en grupos.', [], comando)
              else await sendText(sock, from, `No conozco el comando .${comando}. Usa .menu para ver la lista.`, [], 'desconocido')
              return
            }

            // ── KICK/BANEAR ────────────────────────────────
            if (comando === 'kick' || comando === 'banear') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              if (!target) { await sendText(sock, from, `Ejemplo: .${comando} @usuario`, [], comando); return }
              if (!(await requireBotAdmin(sock, from, isBotAdmin))) return
              const targetP = findParticipant(meta, target)
              const jidToRemove = participantActionJid(targetP, target)
              const phrases = [
                `@${displayNumber(target)} fue expulsado/a del sistema por generar demasiado caos 😏`,
                `@${displayNumber(target)} ha sido removido/a. El chat respira más tranquilo ahora 😌`,
                `@${displayNumber(target)} fue enviado/a fuera del servidor por decisión del tribunal 🔥`,
                `@${displayNumber(target)} fue kickeado/a. El sistema lo registra sin drama 🫣`,
                `@${displayNumber(target)} ya no pertenece a este plano conversacional 😭`,
              ]
              try {
                await updateParticipant(sock, from, jidToRemove, 'remove')
                await sendGif(sock, from, comando, pick(phrases), [target])
                addKarma(from, target, -10)
              } catch (e) {
                console.log('Error kick:', e.message)
                await sendText(sock, from, `No pude expulsar a @${displayNumber(target)}. ${e.message}`, [target], comando)
              }
              return
            }

            // ── PROMOTE/DEMOTE ────────────────────────────
            if (comando === 'promote' || comando === 'demote') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              if (!target) { await sendText(sock, from, `Ejemplo: .${comando} @usuario`, [], comando); return }
              if (!(await requireBotAdmin(sock, from, isBotAdmin))) return
              const targetP = findParticipant(meta, target)
              const actionJid = participantActionJid(targetP, target)
              try {
                await updateParticipant(sock, from, actionJid, comando === 'promote' ? 'promote' : 'demote')
                await sendGif(sock, from, comando,
                  comando === 'promote'
                    ? `@${displayNumber(target)} ahora es admin. El sistema actualiza jerarquías 😏`
                    : `@${displayNumber(target)} ya no es admin. El poder es temporal 😌`,
                  [target]
                )
                addKarma(from, target, comando === 'promote' ? 5 : -3)
              } catch (e) {
                await sendText(sock, from, `No pude cambiar admin de @${displayNumber(target)}. ${e.message}`, [target], comando)
              }
              return
            }

            // ── WARN/UNWARN/WARNINGS ──────────────────────
            if (comando === 'warn') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              if (!target) { await sendText(sock, from, 'Ejemplo: .warn @usuario', [], 'warn'); return }
              const key = warningKey(from, target)
              const count = (warnings.get(key)||0) + 1
              warnings.set(key, count)
              await sendGif(sock, from, 'warn',
                `@${displayNumber(target)} recibió advertencia *${count}/${WARN_LIMIT}* ⚠️\n${count >= WARN_LIMIT ? 'Límite alcanzado. Consecuencias inminentes 💀' : 'Que no sea la última 😏'}`,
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
              if (!target) { await sendText(sock, from, 'Ejemplo: .unwarn @usuario', [], 'unwarn'); return }
              const key = warningKey(from, target)
              const count = Math.max(0, (warnings.get(key)||0) - 1)
              if (count) warnings.set(key, count); else warnings.delete(key)
              await sendGif(sock, from, 'unwarn', `Advertencias de @${displayNumber(target)}: ${count}/${WARN_LIMIT} 😌`, [target])
              addKarma(from, target, 2)
              return
            }

            if (comando === 'warnings') {
              if (!target) { await sendText(sock, from, 'Ejemplo: .warnings @usuario', [], 'warnings'); return }
              const count = warnings.get(warningKey(from, target)) || 0
              await sendGif(sock, from, 'warnings', `Advertencias de @${displayNumber(target)}: ${count}/${WARN_LIMIT}`, [target])
              return
            }

            // ── CERRAR/ABRIR GRUPO ────────────────────────
            if (comando === 'cerrargrupo' || comando === 'abrirgrupo') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              if (!(await requireBotAdmin(sock, from, isBotAdmin))) return
              const close = comando === 'cerrargrupo'
              await sock.groupSettingUpdate(from, close ? 'announcement' : 'not_announcement')
              await sendGif(sock, from, comando,
                close ? pick(['🔒 Grupo cerrado. El sistema puso orden 😌','🔒 Silencio activado. Solo admins hablan 😏']) :
                        pick(['🔓 Grupo abierto. Que empiece el caos controlado 😌','🔓 Libertad restaurada. El bot observa 🔥'])
              )
              return
            }

            // ── TODOS ─────────────────────────────────────
            if (comando === 'todos') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              const members = meta.participants.map(p => p.id||p.phoneNumber||p.lid).filter(Boolean)
              const mentions = members.map(m => `@${displayNumber(m)}`).join(' ')
              await sendGif(sock, from, 'todos', `📢 Atención grupo!\n\n${argText||'El admin tiene algo importante.'}\n\n${mentions}`, members)
              return
            }

            // ── LINK ──────────────────────────────────────
            if (comando === 'link') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              if (!(await requireBotAdmin(sock, from, isBotAdmin))) return
              try {
                const code = await sock.groupInviteCode(from)
                await sendGif(sock, from, 'link', `Link del grupo:\nhttps://chat.whatsapp.com/${code}`)
              } catch (e) {
                await sendText(sock, from, `No pude obtener el link. ${e.message}`, [], 'link')
              }
              return
            }

            // ── MODO18 ────────────────────────────────────
            if (comando === 'modo18') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              const value = (args[0]||'').toLowerCase()
              if (!['on','off'].includes(value)) {
                await sendText(sock, from, `Modo +18 actual: ${getGroupSettings(from).adult?'on':'off'}\nUsa .modo18 on o .modo18 off`, [], 'modo18')
                return
              }
              getGroupSettings(from).adult = value === 'on'
              await sendGif(sock, from, 'modo18',
                value === 'on'
                  ? '🔞 Modo +18 activado. Solo para mayores. El bot no se hace responsable del caos 😏'
                  : '✅ Modo +18 desactivado. Volvemos a la inocencia relativa 😌'
              )
              return
            }

            // ── DEL ───────────────────────────────────────
            if (comando === 'del') {
              if (!(await requireAdmin(sock, from, sender, isOwner, meta))) return
              const quotedId = content.extendedTextMessage?.contextInfo?.stanzaId
              const quotedParticipant = content.extendedTextMessage?.contextInfo?.participant
              if (!quotedId) { await sendText(sock, from, 'Responde a un mensaje con .del para borrarlo.', [], 'del'); return }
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
                `@${senderNumber} invitó a @${targetNumber} a la cama y el chat perdió la compostura 😏`,
                `@${senderNumber} y @${targetNumber} en la cama. El bot apaga la cámara y se retira 🔥`,
                `El sistema detecta: @${senderNumber} tiene planes para @${targetNumber} esta noche 🫣`,
                `@${senderNumber} le propuso cama a @${targetNumber} con demasiada calma 😌`,
                `@${targetNumber} recibió una invitación de @${senderNumber}. El chat ya sabe a qué 🫦`,
              ],
              celos: [
                `@${senderNumber} tiene celos de @${targetNumber} y no lo puede disimular 😏`,
                `El sistema detecta: @${senderNumber} en modo celos activado por @${targetNumber} 🔥`,
                `@${senderNumber} celoso/a de @${targetNumber}. El bot toma nota en silencio 🫣`,
                `@${senderNumber} y sus celos de @${targetNumber} ya son el secreto peor guardado del chat 😌`,
                `El tribunal observa: @${senderNumber} claramente quiere a @${targetNumber} solo para sí 🫦`,
              ],
              mirame: [
                `@${senderNumber} le dice a @${targetNumber}: "mírame" con una intensidad que el chat sintió 😏`,
                `@${senderNumber} exige atención de @${targetNumber}. El sistema la apoya 🔥`,
                `@${targetNumber} fue obligado/a a mirar a @${senderNumber}. El contacto visual fue peligroso 🫣`,
                `@${senderNumber} atrapó la mirada de @${targetNumber} y ya no hay vuelta atrás 😌`,
                `El bot registra: @${senderNumber} quiere ser visto/a por @${targetNumber} específicamente 🫦`,
              ],
              tentacion: [
                `@${senderNumber} es la tentación favorita de @${targetNumber} y ambos lo saben 😏`,
                `El sistema detecta: @${senderNumber} tentando a @${targetNumber} con demasiado éxito 🔥`,
                `@${senderNumber} activó modo tentación en @${targetNumber}. Resistencia: 0% 🫣`,
                `@${targetNumber} debería alejarse de @${senderNumber}… pero claramente no quiere 😌`,
                `El bot registra: @${senderNumber} es un peligro activo para la cordura de @${targetNumber} 🫦`,
              ],
              pecado: [
                `@${senderNumber} y @${targetNumber} son un pecado que nadie en el chat quiere evitar 😏`,
                `El sistema clasifica a @${senderNumber} como pecado favorito de @${targetNumber} 🔥`,
                `@${senderNumber} le dice a @${targetNumber}: "soy tu pecado favorito" y el chat lo confirma 🫣`,
                `@${targetNumber} sabe que @${senderNumber} es malo/a para su salud mental… y no le importa 😌`,
                `El bot registra: @${senderNumber} y @${targetNumber} son la definición de pecado productivo 🫦`,
              ],
              amante: [
                `@${senderNumber} declaró a @${targetNumber} su amante oficial del chat 😏`,
                `El sistema registra: @${senderNumber} y @${targetNumber} en categoría "complicado" 🔥`,
                `@${senderNumber} y @${targetNumber}: lo que pasa en el chat, el bot lo guarda todo 🫣`,
                `@${targetNumber} fue elegido/a amante por @${senderNumber}. El grupo tomó nota 😌`,
                `El bot detecta: @${senderNumber} tiene a @${targetNumber} en un lugar especial de su mente 🫦`,
              ],
              zurcir: [
                `@${senderNumber} le dio su merecido a @${targetNumber} con clase 😏`,
                `El sistema aprueba: @${senderNumber} puso en su lugar a @${targetNumber} 🔥`,
                `@${senderNumber} zurció a @${targetNumber} y el chat aplaudió internamente 🫣`,
                `@${targetNumber} fue corregido/a por @${senderNumber}. El bot lo registra como justicia 😌`,
                `@${senderNumber} le cayó a @${targetNumber} con todo y sin pedir permiso 🫦`,
              ],
              bañar: [
                `@${senderNumber} bañó a @${targetNumber} y el chat tiene preguntas 😏`,
                `El sistema registra: @${senderNumber} muy pendiente del aseo de @${targetNumber} 🔥`,
                `@${senderNumber} y @${targetNumber} compartiendo baño… el bot no dice nada 🫣`,
                `@${targetNumber} fue bañado/a por @${senderNumber}. Nadie sabe si resistió 😌`,
                `El bot detecta actividad sospechosa entre @${senderNumber} y @${targetNumber} en el baño 🫦`,
              ],
              despertar: [
                `@${senderNumber} despertó a @${targetNumber} de la manera más peligrosa posible 😏`,
                `El sistema registra: @${senderNumber} apareció en el cuarto de @${targetNumber} sin avisar 🔥`,
                `@${targetNumber} fue despertado/a por @${senderNumber}. El día empezó con tensión 🫣`,
                `@${senderNumber} dijo "despierta" a @${targetNumber} y el tono no era inocente 😌`,
                `El bot detecta: @${senderNumber} tiene acceso al espacio personal de @${targetNumber} 🫦`,
              ],
            }

            const picantesSolo = {
              fantasía: [
                `@${senderNumber} compartió su fantasía y el chat procesó la información lentamente 😏`,
                `El sistema registra: @${senderNumber} tiene una imaginación peligrosamente activa 🔥`,
                `@${senderNumber} activó modo fantasía. El bot toma notas sin juzgar 🫣`,
                `Lo que @${senderNumber} imaginó esta noche debería quedar entre él/ella y el bot 😌`,
                `@${senderNumber} y sus fantasías. El chat nunca olvidará este momento 🫦`,
              ],
              calificame: [
                `@${senderNumber} pide ser calificado/a. El bot le da *${Math.floor(Math.random()*3)+8}/10* en potencial de caos 😏`,
                `Calificación de @${senderNumber}: *${Math.floor(Math.random()*3)+8}/10* en peligrosidad romántica 🔥`,
                `El sistema evalúa a @${senderNumber}: *${Math.floor(Math.random()*3)+8}/10* — nivel: sospechosamente atractivo/a 🫣`,
                `@${senderNumber} solicitó evaluación. Resultado: *${Math.floor(Math.random()*3)+8}/10* con nota de "cuidado" 😌`,
              ],
              descripcion: [
                `@${senderNumber} en una descripción: la persona que el chat no pidió pero necesitaba 😏`,
                `Descripción oficial de @${senderNumber}: energía caótica, sonrisa peligrosa, vibra adictiva 🔥`,
                `El bot describe a @${senderNumber}: "ese/a que miras y ya sabes que es mala idea… pero igual" 🫣`,
                `@${senderNumber} según el sistema: demasiado para ser ignorado/a, poco seguro/a para acercarse 😌`,
                `Perfil de @${senderNumber}: el tipo de persona que aparece en tus pensamientos sin avisar 🫦`,
              ],
              novio: [
                `El novio ideal según el bot: alguien con energía de @${senderNumber} pero con más paciencia 😏`,
                `El sistema genera novio virtual: atento, gracioso y con la misma vibra del grupo 🔥`,
                `Novio generado: nivel de confiabilidad cuestionable pero encantador. Típico del chat 🫣`,
              ],
              novia: [
                `La novia ideal según el bot: alguien que te mire como @${senderNumber} mira el drama del grupo 😏`,
                `El sistema genera novia virtual: misteriosa, directa y peligrosamente inteligente 🔥`,
                `Novia generada: nivel de inocencia: 0%. Nivel de encanto: 100% 🫣`,
              ],
              esposo: [
                `Esposo ideal generado: el que dice "yo te apoyo" y de verdad lo cumple. Raro pero existe 😏`,
                `El sistema describe esposo perfecto: paciente, gracioso, con buena vibra y sin drama 🔥`,
                `Esposo generado por el bot: cocina, escucha y no pregunta por qué llegas tarde 🫣`,
              ],
              esposa: [
                `Esposa ideal generada: la que te entiende sin explicar, te apoya sin pedir y te quiere sin condiciones 😏`,
                `El sistema genera esposa perfecta: inteligente, divertida y con paciencia de santa 🔥`,
                `Esposa generada: nivel de tolerancia alto, nivel de paciencia legendario 🫣`,
              ],
              ex: [
                `@${senderNumber} recordó al ex/la ex. El bot recomienda no hacerlo 😭`,
                `El sistema detecta: @${senderNumber} pensando en alguien que claramente no debería 🔥`,
                `@${senderNumber} mencionó al ex/la ex. El chat ofrece condolencias 😏`,
                `El bot registra: @${senderNumber} en modo nostalgia peligrosa. Se recomienda .piropo 😌`,
              ],
              dormir2: [
                `@${senderNumber} se va a dormir. El bot espera que sus sueños sean apropiados 😏`,
                `El sistema registra: @${senderNumber} desconectándose del caos por esta noche 🔥`,
                `@${senderNumber} duerme. El grupo pierde un elemento clave de su energía 😌`,
                `Buenas noches @${senderNumber}. El bot apaga las luces y observa en silencio 🫣`,
              ],
            }

            if (picantesTarget[comando]) {
              if (!target) { await sendText(sock, from, `Ejemplo: .${comando} @usuario`, [], comando); return }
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
            const PALABRAS_ADIVINA = [
              'elefante','mariposa','chocolate','computadora','telefono',
              'biblioteca','dinosaurio','astronauta','submarino','laboratorio',
              'guitarra','volcan','cascada','piramide','galaxia',
              'cocodrilo','jirafas','platano','aguacate','cangrejo',
              'helicóptero','microscopio','termómetro','caleidoscopio','murciélago',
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
            ]

            const CATEGORIAS = {
              animales: ['perro','gato','elefante','jirafa','cocodrilo','murciélago','delfín','pingüino','canguro','camaleón'],
              comidas: ['pizza','sushi','hamburguesa','arepa','tamal','ceviche','empanada','bandeja','chicharrón','aguacate'],
              paises: ['colombia','japón','brasil','australia','egipto','noruega','tailandia','argentina','portugal','vietnam'],
              peliculas: ['titanic','avatar','inception','matrix','interstellar','parasite','gladiator','joker','shrek','coco'],
              famosos: ['shakira','ronaldo','einstein','napoleon','cleopatra','tesla','darwin','mozart','picasso','aristoteles'],
            }

            const MISTERIOS = [
              { p: 'Un hombre vive en el piso 30. Cuando llueve sube en ascensor hasta su piso. Cuando no llueve, sube hasta el 15 y camina el resto. Por qué?', r: 'porque es muy bajito y solo alcanza el botón 15, pero con paraguas llega al 30' },
              { p: 'Una mujer dispara a su esposo y lo sumerge en agua. 5 minutos después salen a cenar juntos. Cómo?', r: 'ella es fotógrafa y lo fotografió en la piscina' },
              { p: 'Un hombre entra a un bar y le pide al cantinero un vaso de agua. El cantinero saca una pistola. El hombre dice gracias y se va. Por qué?', r: 'tenía hipo, el susto lo curó' },
              { p: 'Hay un cuarto con 4 esquinas. En cada esquina hay un gato. Frente a cada gato hay 3 gatos. Cuántos gatos hay?', r: '4 gatos' },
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
                      `🎉 *CORRECTO!* @${senderNumber} adivinó la palabra: *${existing.word}*\n+5 karma ganado 🌟`,
                      [sender])
                  } else {
                    existing.attempts = (existing.attempts || 0) + 1
                    if (existing.attempts >= 5) {
                      gameState.delete(from)
                      await sendGif(sock, from, 'adivina',
                        `💀 *GAME OVER!* Nadie adivinó. La palabra era: *${existing.word}*\nMejor suerte la próxima 😭`)
                    } else {
                      await sendGif(sock, from, 'adivina',
                        `❌ *Incorrecto!* @${senderNumber}\nIntentos restantes: *${5 - existing.attempts}*\nPista: ${existing.hint}`,
                        [sender])
                    }
                  }
                  return
                }
                await sendGif(sock, from, 'adivina',
                  `🎮 Ya hay un juego activo!\nPista: *${existing.hint}*\nIntentos: ${existing.attempts||0}/5\nResponde con *.adivina [palabra]*`)
                return
              }
              // nuevo juego
              const word = pick(PALABRAS_ADIVINA)
              const hint = `${word[0]}${'_'.repeat(word.length - 2)}${word[word.length-1]} (${word.length} letras)`
              gameState.set(from, { type: 'adivina', word, hint, attempts: 0 })
              await sendGif(sock, from, 'adivina',
                `🎮 *JUEGO: ADIVINA LA PALABRA*\n\nPista: *${hint}*\n\nResponde con *.adivina [tu respuesta]*\nTienes 5 intentos. El primero que adivine gana +5 karma! 🌟`)
              return
            }

            // ── AHORCADO ──────────────────────────────────
            if (comando === 'ahorcado') {
              const existing = gameState.get(from)
              if (existing?.type === 'ahorcado') {
                if (argText) {
                  const letter = argText.toLowerCase().trim()[0]
                  if (!letter || !/[a-záéíóúñ]/.test(letter)) {
                    await sendText(sock, from, 'Escribe una letra válida. Ej: .ahorcado a', [], 'ahorcado')
                    return
                  }
                  if (existing.guessed.includes(letter)) {
                    await sendText(sock, from, `La letra *${letter}* ya fue usada 😌`, [], 'ahorcado')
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
                      `🎉 *@${senderNumber} completó la palabra!*\n*${word}* ✅\n+5 karma! 🌟`, [sender])
                  } else if (existing.errors >= 5) {
                    gameState.delete(from)
                    await sendGif(sock, from, 'ahorcado',
                      `💀 *AHORCADO!* La palabra era: *${word}*\nMejor suerte la próxima 😭`)
                  } else {
                    await sendGif(sock, from, 'ahorcado',
                      `${muñeco} *Ahorcado*\n\n${display}\n\nLetras usadas: ${existing.guessed.join(', ')}\nErrores: ${existing.errors}/5`)
                  }
                  return
                }
                const word = existing.word
                const display = word.split('').map(c => existing.guessed.includes(c) ? c : '_').join(' ')
                await sendGif(sock, from, 'ahorcado',
                  `🎮 Ahorcado activo!\n\n${display}\n\nLetras usadas: ${existing.guessed.join(', ')}\nErrores: ${existing.errors||0}/5\nUsa *.ahorcado [letra]*`)
                return
              }
              const word = pick(PALABRAS_ADIVINA)
              gameState.set(from, { type: 'ahorcado', word, guessed: [], errors: 0 })
              const display = '_ '.repeat(word.length).trim()
              await sendGif(sock, from, 'ahorcado',
                `🎮 *JUEGO: AHORCADO*\n\n${display}\n\n${word.length} letras\nUsa *.ahorcado [letra]* para adivinar\n5 errores y pierdes! El ganador recibe +5 karma 🌟`)
              return
            }

            // ── NUMERO ────────────────────────────────────
            if (comando === 'numero') {
              const existing = gameState.get(from)
              if (existing?.type === 'numero') {
                if (argText) {
                  const guess = parseInt(argText)
                  if (isNaN(guess)) { await sendText(sock, from, 'Escribe un número válido 😌', [], 'numero'); return }
                  if (guess === existing.number) {
                    gameState.delete(from)
                    addKarma(from, sender, 3)
                    await sendGif(sock, from, 'numero',
                      `🎉 *@${senderNumber} adivinó el número: ${existing.number}!*\n+3 karma 🌟`, [sender])
                  } else {
                    existing.attempts = (existing.attempts || 0) + 1
                    const hint = guess < existing.number ? '📈 El número es *mayor*' : '📉 El número es *menor*'
                    if (existing.attempts >= 7) {
                      gameState.delete(from)
                      await sendGif(sock, from, 'numero', `💀 Se acabaron los intentos. El número era *${existing.number}* 😭`)
                    } else {
                      await sendGif(sock, from, 'numero',
                        `❌ *Incorrecto @${senderNumber}!*\n${hint}\nIntentos: ${existing.attempts}/7`, [sender])
                    }
                  }
                  return
                }
                await sendText(sock, from, `Juego activo! Adivina el número del 1 al 100.\nUsa *.numero [tu número]*\nIntentos: ${existing.attempts||0}/7`, [], 'numero')
                return
              }
              const number = Math.floor(Math.random() * 100) + 1
              gameState.set(from, { type: 'numero', number, attempts: 0 })
              await sendGif(sock, from, 'numero',
                `🎮 *ADIVINA EL NÚMERO*\n\nPienso en un número del *1 al 100*\nTienes 7 intentos\nUsa *.numero [tu número]*\nEl ganador recibe +3 karma 🌟`)
              return
            }

            // ── ACERTIJO ──────────────────────────────────
            if (comando === 'acertijo') {
              const item = pickFresh(ACERTIJOS.map(a => `${a.p}||${a.r}`), `acertijo:${from}`, recentBotReplies, 6)
              const [p, r] = item.split('||')
              gameState.set(from, { type: 'acertijo', answer: r })
              await sendGif(sock, from, 'acertijo',
                `🧩 *ACERTIJO*\n\n${p}\n\nResponde con *.letra [tu respuesta]*\nEl primero que acierte gana +3 karma 🌟`)
              return
            }

            // ── LETRA (respuesta a acertijo/categoria) ────
            if (comando === 'letra') {
              const existing = gameState.get(from)
              if (!existing || !['acertijo','categoria','misterio'].includes(existing.type)) {
                await sendText(sock, from, 'No hay juego activo. Usa .acertijo, .categoria o .misterio primero 😌', [], 'letra')
                return
              }
              if (!argText) { await sendText(sock, from, 'Escribe tu respuesta. Ej: .letra un mapa', [], 'letra'); return }
              const guess = argText.toLowerCase().trim()
              const answer = existing.answer.toLowerCase().trim()
              if (guess.includes(answer) || answer.includes(guess)) {
                gameState.delete(from)
                addKarma(from, sender, 3)
                await sendGif(sock, from, 'letra',
                  `🎉 *CORRECTO @${senderNumber}!*\nLa respuesta era: *${existing.answer}*\n+3 karma ganado 🌟`, [sender])
              } else {
                await sendGif(sock, from, 'letra',
                  `❌ *Incorrecto @${senderNumber}!*\nIntenta de nuevo con *.letra [respuesta]*`, [sender])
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
                `🎮 *ADIVINA DE LA CATEGORÍA*\n\nCategoría: *${cat.toUpperCase()}*\nPista: *${hint}* (${word.length} letras)\n\nResponde con *.letra [palabra]*\nEl ganador recibe +3 karma 🌟`)
              return
            }

            // ── MISTERIO ──────────────────────────────────
            if (comando === 'misterio') {
              const item = pick(MISTERIOS)
              gameState.set(from, { type: 'misterio', answer: item.r })
              await sendGif(sock, from, 'misterio',
                `🔍 *MISTERIO*\n\n${item.p}\n\nResponde con *.letra [tu respuesta]*\nEl primero en resolver gana +3 karma 🌟`)
              return
            }

            // ── CONCURSO ──────────────────────────────────
            if (comando === 'concurso') {
              if (!isGroup || !(await ensureGroupMeta())) return
              const tipos = ['trivia','acertijo','numero','adivina','categoria']
              const tipo = pick(tipos)
              const extras = [
                `🏆 *CONCURSO INICIADO!*\nEl sistema eligió: *${tipo.toUpperCase()}*\nUsa *.${tipo}* para empezar\nEl ganador recibe +10 karma y gloria eterna 🌟`,
                `🏆 *MODO CONCURSO ACTIVADO!*\nJuego: *${tipo.toUpperCase()}*\nUsa *.${tipo}* ahora mismo\n+10 karma para el campeón 🔥`,
                `🏆 *EL BOT LANZA UN CONCURSO!*\nTipo: *${tipo.toUpperCase()}*\nEl primero en ganar lleva +10 karma 🫦`,
              ]
              await sendGif(sock, from, 'concurso', pick(extras))
              return
            }

            // ── CLIMA, MEMES Y CURIOSIDADES ───────────────
            if (comando === 'chiste') {
              const chistes = [
                'Por qué los pájaros vuelan hacia el sur? Porque caminar tardaría demasiado 😏',
                'Qué le dice un techo a otro techo? Techo de menos 🔥',
                'Por qué el libro de matemáticas estaba triste? Tenía demasiados problemas 😭',
                'Qué hace una abeja en el gimnasio? Zum-ba! 😌',
                'Por qué el espantapájaros ganó un premio? Era sobresaliente en su campo 😏',
                'Qué le dice el cero al ocho? Bonito cinturón 🔥',
                'Por qué el esqueleto no fue a la fiesta? No tenía cuerpo para ir 😭',
                'Cómo llama un mago a su perro? Labracadabrador 😏',
                'Qué le dijo el mar a la playa? Nada 🌊',
                'Por qué no se puede confiar en los átomos? Porque forman todo 🔥',
                'Qué hace un pez cuando se aburre? Nada 😌',
                'Por qué el sol no fue a la universidad? Porque ya tenía millones de grados 😏',
                'Qué le dice una iguana a su hermana gemela? Somos iguanas 🦎',
                'Por qué Peter Pan siempre vuela? Porque nunca jamás 😭',
                'Qué le dice un semáforo a otro? No me mires que me estoy cambiando 🔥',
              ]
              await sendGif(sock, from, 'chiste', `😂 *CHISTE DEL BOT:*\n\n${pickFresh(chistes, `chiste:${from}`, recentBotReplies, 8)}`)
              return
            }

            if (comando === 'curiosidad' || comando === 'fact') {
              const curiosidades = [
                '🧠 Los pulpos tienen tres corazones y sangre azul.',
                '🌍 El país más silencioso del mundo es Finlandia.',
                '🍯 La miel no caduca. Se encontró miel de 3000 años en tumbas egipcias y aún era comestible.',
                '🐘 Los elefantes son los únicos animales que no pueden saltar.',
                '🌙 En la luna hay huellas de los astronautas del Apollo que durarán millones de años.',
                '🦈 Los tiburones son más antiguos que los árboles. Existen hace 450 millones de años.',
                '🧊 El agua caliente puede congelarse más rápido que el agua fría. Se llama efecto Mpemba.',
                '🐙 Los peces tienen personalidades individuales igual que los humanos.',
                '🌺 Las abejas pueden reconocer rostros humanos.',
                '🔢 Si cuentas todo el ADN de tu cuerpo, llegaría del sol a Plutón y de vuelta 17 veces.',
                '🦋 Las mariposas prueban la comida con sus patas.',
                '🎵 Las vacas producen más leche cuando escuchan música lenta.',
                '🌊 El océano tiene más artefactos históricos que todos los museos del mundo juntos.',
                '🧬 Los humanos comparten el 50% de su ADN con los plátanos.',
                '🐬 Los delfines tienen nombres para llamarse entre sí.',
                '⚡ Un rayo tiene más energía que una batería de auto.',
                '🌿 Los árboles pueden comunicarse entre sí a través de sus raíces.',
                '🦁 Los leones duermen hasta 20 horas al día.',
              ]
              await sendGif(sock, from, 'curiosidad', `🤯 *CURIOSIDAD:*\n\n${pickFresh(curiosidades, `fact:${from}`, recentBotReplies, 8)}`)
              return
            }

            if (comando === 'consejo') {
              const consejos = [
                '💡 Si no puedes cambiar la situación, cambia tu actitud hacia ella.',
                '💡 Antes de dormir, piensa en 3 cosas buenas que pasaron hoy.',
                '💡 No respondas mensajes cuando estés enojado/a. Espera 10 minutos.',
                '💡 Toma agua. Ahora mismo. En serio.',
                '💡 La persona que menos esperas a veces es la que más te sorprende.',
                '💡 No expliques tus planes. Muestra tus resultados.',
                '💡 Si algo te preocupa, escríbelo. El papel aguanta todo.',
                '💡 Descansa. El cansancio toma decisiones pésimas.',
                '💡 Aprende algo nuevo hoy, aunque sea pequeño.',
                '💡 No compares tu capítulo 1 con el capítulo 20 de otro.',
                '💡 El silencio a veces es la respuesta más poderosa.',
                '💡 Rodéate de personas que te sumen, no que te resten.',
                '💡 Haz ejercicio aunque sean 10 minutos. Tu cerebro lo agradece.',
                '💡 No busques aprobación externa para lo que ya sabes que está bien.',
                '💡 A veces alejarse no es rendirse, es protegerse.',
              ]
              await sendGif(sock, from, 'consejo', `✨ *CONSEJO DEL BOT:*\n\n${pickFresh(consejos, `consejo:${from}`, recentBotReplies, 7)}`)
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
                '"La vida es lo que pasa mientras estás ocupado haciendo otros planes." — Lennon',
                '"El éxito es ir de fracaso en fracaso sin perder el entusiasmo." — Churchill',
                '"No cuentes los días, haz que los días cuenten." — Ali',
                '"La creatividad es la inteligencia divirtiéndose." — Einstein',
                '"Sé el cambio que quieres ver en el mundo." — Gandhi',
                '"El único modo de hacer un gran trabajo es amar lo que haces." — Jobs',
                '"En medio de la dificultad reside la oportunidad." — Einstein',
                '"La mejor venganza es el éxito masivo." — Sinatra',
                '"No hay camino al éxito, el éxito es el camino." — Schweitzer',
                '"Si puedes soñarlo, puedes hacerlo." — Disney',
                '"El futuro pertenece a quienes creen en la belleza de sus sueños." — Roosevelt',
                '"Caer siete veces, levantarse ocho." — Proverbio japonés',
                '"La felicidad no es algo ya hecho. Viene de tus propias acciones." — Dalai Lama',
                '"Haz hoy lo que otros no harán y mañana tendrás lo que otros no tienen."',
                '"El dolor es temporal, el orgullo es para siempre."',
              ]
              await sendGif(sock, from, 'frase', `💬 *FRASE DEL DÍA:*\n\n${pickFresh(frases, `frase:${from}`, recentBotReplies, 7)}`)
              return
            }

            if (comando === 'insulto') {
              const target2 = target
              const tNum = target2 ? displayNumber(target2) : senderNumber
              const insultos = [
                `@${tNum} tiene la energía de un lunes sin café ☕😭`,
                `@${tNum} es la razón por la que los bots necesitan paciencia infinita 😏`,
                `El sistema detecta en @${tNum}: potencial sin explotar desde hace años 🔥`,
                `@${tNum} tiene cara de "yo también podría pero no quiero" 😌`,
                `El bot analizó a @${tNum} y encontró: fascinantemente mediocre 🫣`,
                `@${tNum} es la definición de "presente pero ausente" 👀`,
                `El sistema clasifica a @${tNum} como: problema sin solución conocida 😏`,
                `@${tNum} tiene el carisma de un formulario de impuestos 😭`,
                `El bot detecta en @${tNum}: demasiado para ser ignorado, poco para ser tomado en serio 🔥`,
                `@${tNum} debería venir con manual de instrucciones 😌`,
              ]
              await sendGif(sock, from, 'insulto',
                `😈 *INSULTO SUAVE:*\n\n${pickFresh(insultos, `insulto:${from}`, recentBotReplies, 5)}`,
                target2 ? [target2] : [sender])
              return
            }

            if (comando === 'elogio') {
              const target2 = target
              const tNum = target2 ? displayNumber(target2) : senderNumber
              const elogios = [
                `@${tNum} tiene una energía que el sistema no puede ignorar 🌟`,
                `El bot detecta en @${tNum}: nivel de carisma peligrosamente alto 🔥`,
                `@${tNum} es exactamente el tipo de persona que sube la vibra del grupo 😏`,
                `El sistema clasifica a @${tNum} como: activo indispensable del chat 😌`,
                `@${tNum} tiene algo especial que el bot no puede definir pero sí registrar 🫦`,
                `El tribunal del bot declara: @${tNum} es uno/a de los mejores del grupo 🌟`,
                `@${tNum} tiene la combinación perfecta de caos y encanto 🔥`,
                `El sistema confirma: el chat es mejor con @${tNum} en él 😏`,
                `@${tNum} es de esas personas que hacen que valga la pena estar en el grupo 😌`,
                `El bot registra: @${tNum} tiene vibra de protagonista 🌟`,
              ]
              await sendGif(sock, from, 'elogio',
                `✨ *ELOGIO:*\n\n${pickFresh(elogios, `elogio:${from}`, recentBotReplies, 5)}`,
                target2 ? [target2] : [sender])
              return
            }

            if (comando === 'clima') {
              const climas = [
                `☀️ *Clima del chat hoy:* Soleado con probabilidad de drama al mediodía 😏`,
                `⛈️ *Clima del chat hoy:* Tormenta de memes con granizo de indirectas 🔥`,
                `🌤️ *Clima del chat hoy:* Parcialmente nublado con momentos de coqueteo intenso 🫦`,
                `❄️ *Clima del chat hoy:* Frío para algunos, caliente para otros. Depende de con quién hables 😌`,
                `🌪️ *Clima del chat hoy:* Tornado de caos con vientos de drama del norte 🫣`,
                `🌈 *Clima del chat hoy:* Después del drama viene la calma. O más drama 😭`,
                `🌙 *Clima del chat hoy:* Noche de confesiones peligrosas y tensión acumulada 🫦`,
                `⚡ *Clima del chat hoy:* Alta tensión eléctrica entre ciertos miembros del grupo 😏`,
              ]
              await sendGif(sock, from, 'clima', `${pick(climas)}\n\n_Pronóstico del bot. No nos hacemos responsables_ 😌`)
              return
            }

            // ── FALLBACK ──────────────────────────────────
            await sendText(sock, from, `No conozco el comando .${comando}. Usa .menu para ver la lista.\n${softInsult(sender, senderName)}`, [], 'desconocido')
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
