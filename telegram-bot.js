// ============================================================
// BOTSITO V4 — TELEGRAM EDITION
//
// Bot oficial de Telegram. Comparte DB Postgres con el de WhatsApp.
//   - Groq (IA)
//   - Postgres (memoria persistente)
//   - Shittests (484 escenarios reutilizados)
//
// Setup:
//   1. @BotFather → /newbot → token
//   2. .env → TELEGRAM_BOT_TOKEN=...
//   3. npm install && npm run telegram
// ============================================================

require('dotenv').config()
const { Bot, GrammyError, HttpError, InputFile } = require('grammy')
const Groq = require('groq-sdk')
const { Pool } = require('pg')
const fs = require('fs').promises
const fsSync = require('fs')
const path = require('path')
const os = require('os')
const { spawn } = require('child_process')
const axios = require('axios')
const sharp = require('sharp')
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path
const YTDlpWrap = require('yt-dlp-wrap').default

const TOKEN = process.env.TELEGRAM_BOT_TOKEN
if (!TOKEN) {
  console.log('❌ Falta TELEGRAM_BOT_TOKEN en .env')
  console.log('   Hablale a @BotFather, /newbot, y copiá el token a .env')
  process.exit(1)
}

const { SHIT_TEST_SCENARIOS } = require('./src/constants/shittests')
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || '' })

// ── yt-dlp setup ──
const YTDLP_PATH = path.join(__dirname, 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
let _ytDlp = null
async function getYtDlp() {
  if (_ytDlp) return _ytDlp
  try {
    await fs.mkdir(path.dirname(YTDLP_PATH), { recursive: true })
    if (!fsSync.existsSync(YTDLP_PATH)) {
      console.log('📥 Descargando yt-dlp...')
      await YTDlpWrap.downloadFromGithub(YTDLP_PATH)
      try { await fs.chmod(YTDLP_PATH, 0o755) } catch {}
    }
  } catch (e) { console.log('yt-dlp setup warn:', e.message) }
  _ytDlp = new YTDlpWrap(YTDLP_PATH)
  return _ytDlp
}

// ── Postgres ──
let pgPool = null
function getPool() {
  if (pgPool) return pgPool
  if (!process.env.DATABASE_URL) return null
  pgPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000,
    statement_timeout: 20_000,
    query_timeout: 20_000,
  })
  pgPool.on('error', e => console.log('PG pool err:', e.message))
  return pgPool
}

async function pgQuery(text, params = []) {
  const p = getPool()
  if (!p) return null
  try { return await p.query(text, params) }
  catch (e) { console.log('PG err:', e.message?.slice(0, 100)); return null }
}

// ── Schema (idempotente) — tablas Telegram-only ──
async function ensureTelegramSchema() {
  const sql = `
  CREATE TABLE IF NOT EXISTS tg_users (
    user_id BIGINT PRIMARY KEY,
    username TEXT,
    first_name TEXT,
    last_name TEXT,
    chat_history JSONB NOT NULL DEFAULT '[]'::jsonb,
    shit_test_level INTEGER DEFAULT 1,
    shit_test_count INTEGER DEFAULT 0,
    last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS tg_users_last_seen_idx ON tg_users(last_seen DESC);

  CREATE TABLE IF NOT EXISTS tg_shit_sessions (
    user_id BIGINT PRIMARY KEY,
    test_id INTEGER NOT NULL,
    scenario TEXT NOT NULL,
    category TEXT NOT NULL,
    difficulty INTEGER NOT NULL,
    ideal_examples JSONB,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    chat_id BIGINT
  );

  CREATE TABLE IF NOT EXISTS tg_shit_history (
    id SERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    test_id INTEGER NOT NULL,
    score INTEGER,
    response TEXT,
    feedback TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS tg_shit_history_user_idx ON tg_shit_history(user_id, created_at DESC);
  `
  const p = getPool()
  if (!p) return false
  try {
    const client = await p.connect()
    try {
      await client.query('SET statement_timeout = 0')
      await client.query(sql)
      console.log('✅ Schema Telegram OK')
      return true
    } finally { client.release() }
  } catch (e) { console.log('Schema Telegram err:', e.message); return false }
}

// ── Memoria por usuario (Postgres) ──
const MAX_HISTORY = 12
async function getUserMemory(userId) {
  const r = await pgQuery('SELECT chat_history FROM tg_users WHERE user_id = $1', [userId])
  if (!r?.rows?.length) return []
  try {
    const h = r.rows[0].chat_history
    return Array.isArray(h) ? h : (typeof h === 'string' ? JSON.parse(h) : [])
  } catch { return [] }
}
async function upsertUser(user) {
  await pgQuery(
    `INSERT INTO tg_users (user_id, username, first_name, last_name, last_seen)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       username = EXCLUDED.username,
       first_name = EXCLUDED.first_name,
       last_name = EXCLUDED.last_name,
       last_seen = NOW()`,
    [user.id, user.username || null, user.first_name || null, user.last_name || null]
  )
}
async function appendMemory(userId, role, content) {
  const hist = await getUserMemory(userId)
  hist.push({ role, content })
  while (hist.length > MAX_HISTORY * 2) hist.shift()
  await pgQuery(
    `UPDATE tg_users SET chat_history = $1, last_seen = NOW() WHERE user_id = $2`,
    [JSON.stringify(hist), userId]
  )
}

// ── Shittests ──
async function getRandomShitTest(userId, level = 1) {
  // Tomar uno random de la dificultad pedida del array en memoria
  const candidates = SHIT_TEST_SCENARIOS.filter(s => s.difficulty === level)
  if (!candidates.length) return null
  // Excluir los que el user ya hizo (últimos 30)
  const seen = await pgQuery(
    `SELECT test_id FROM tg_shit_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
    [userId]
  )
  const seenIds = new Set((seen?.rows || []).map(r => r.test_id))
  const fresh = candidates.filter((_, i) => !seenIds.has(i + (level - 1) * 1000))
  const pool = fresh.length ? fresh : candidates
  const idx = Math.floor(Math.random() * pool.length)
  const pick = pool[idx]
  const testId = SHIT_TEST_SCENARIOS.indexOf(pick) // ID estable basado en posición global
  return { ...pick, testId }
}

async function startShitSession(userId, test, chatId) {
  await pgQuery(`DELETE FROM tg_shit_sessions WHERE user_id = $1`, [userId])
  await pgQuery(
    `INSERT INTO tg_shit_sessions (user_id, test_id, scenario, category, difficulty, ideal_examples, chat_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [userId, test.testId, test.scenario, test.category, test.difficulty, JSON.stringify(test.ideal_examples), chatId]
  )
}

async function getActiveSession(userId) {
  const r = await pgQuery(`SELECT * FROM tg_shit_sessions WHERE user_id = $1`, [userId])
  return r?.rows?.[0] || null
}

async function endShitSession(userId) {
  await pgQuery(`DELETE FROM tg_shit_sessions WHERE user_id = $1`, [userId])
}

// ============================================================
// HELPERS: descarga de archivo Telegram, audio, imagen, social
// ============================================================

async function downloadTelegramFile(ctx, fileId) {
  const file = await ctx.api.getFile(fileId)
  const url = `https://api.telegram.org/file/bot${TOKEN}/${file.file_path}`
  const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 30_000 })
  return Buffer.from(res.data)
}

async function transcribeAudio(buffer, mimetype = 'audio/ogg') {
  const tmpIn = path.join(os.tmpdir(), `tg_in_${Date.now()}.ogg`)
  const tmpMp3 = path.join(os.tmpdir(), `tg_out_${Date.now()}.mp3`)
  await fs.writeFile(tmpIn, buffer)
  try {
    await new Promise((resolve, reject) => {
      const ff = spawn(ffmpegPath, [
        '-y', '-i', tmpIn,
        '-ar', '16000', '-ac', '1',
        '-c:a', 'libmp3lame', '-q:a', '4', tmpMp3
      ], { windowsHide: true })
      let stderr = ''
      const t = setTimeout(() => { ff.kill('SIGKILL'); reject(new Error('ffmpeg timeout')) }, 20_000)
      ff.stderr.on('data', c => { stderr += c.toString() })
      ff.on('close', code => {
        clearTimeout(t)
        code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}: ${stderr.slice(-200)}`))
      })
    })
    const transcription = await groq.audio.transcriptions.create({
      file: fsSync.createReadStream(tmpMp3),
      model: 'whisper-large-v3',
      language: 'es',
    })
    return transcription.text || ''
  } finally {
    fs.unlink(tmpIn).catch(() => {})
    fs.unlink(tmpMp3).catch(() => {})
  }
}

async function analyzeImage(buffer, prompt = 'Describe esta imagen.') {
  // Llama-4-scout vision con imagen base64
  const b64 = (await sharp(buffer).resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer()).toString('base64')
  const completion = await groq.chat.completions.create({
    model: 'meta-llama/llama-4-scout-17b-16e-instruct',
    max_tokens: 500,
    temperature: 0.7,
    messages: [
      { role: 'system', content: `Eres Botsito V4, bot colombiano con humor negro pero amigable. Cuando te pasan una imagen, la describes/opinas con tu personalidad. Directo, max 4 oraciones, sin moralizar.` },
      { role: 'user', content: [
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } },
        { type: 'text', text: prompt }
      ]}
    ]
  })
  return completion.choices[0]?.message?.content?.trim() || 'No supe qué decir de eso 😏'
}

function extractSocialUrl(text) {
  if (!text) return null
  const patterns = [
    { rx: /https?:\/\/(?:www\.|vm\.|vt\.)?tiktok\.com\/\S+/i, platform: 'TikTok' },
    { rx: /https?:\/\/(?:www\.)?instagram\.com\/\S+/i, platform: 'Instagram' },
    { rx: /https?:\/\/(?:www\.)?(?:twitter|x)\.com\/\S+/i, platform: 'Twitter' },
    { rx: /https?:\/\/(?:www\.)?(?:youtu\.be|youtube\.com)\/\S+/i, platform: 'YouTube' },
    { rx: /https?:\/\/(?:www\.)?reddit\.com\/\S+/i, platform: 'Reddit' },
    { rx: /https?:\/\/fb\.watch\/\S+/i, platform: 'Facebook' },
  ]
  for (const p of patterns) {
    const m = text.match(p.rx)
    if (m) return { url: m[0].replace(/[.,;!?]+$/, ''), platform: p.platform }
  }
  return null
}

function detectProfileUrl(text) {
  if (!text) return null
  const t = String(text)
  const tt = t.match(/https?:\/\/(?:www\.|vm\.|vt\.)?tiktok\.com\/@([a-zA-Z0-9._]+)/i)
  if (tt && !t.includes('/video/')) return { platform: 'TikTok', url: `https://www.tiktok.com/@${tt[1]}`, username: tt[1] }
  const ig = t.match(/https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9._]+)/i)
  if (ig && !/\/(?:p|reel|reels|tv|stories|explore|accounts)\//.test(t)) {
    return { platform: 'Instagram', url: `https://www.instagram.com/${ig[1]}/`, username: ig[1] }
  }
  return null
}

async function downloadSocialMedia(url) {
  const yt = await getYtDlp()
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tg-dl-'))
  const out = path.join(dir, '%(autonumber)s.%(ext)s')
  const flags = [
    '--no-check-certificates','--no-warnings','--socket-timeout','30',
    '--user-agent','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0',
    '--retries','3','--fragment-retries','3','--no-playlist',
    '--format','best[filesize<45M]/best[height<=720]/best',
    '-o', out,
  ]
  await yt.execPromise([url, ...flags], { windowsHide: true, maxBuffer: 1024 * 1024 * 64 })
  const files = (await fs.readdir(dir)).sort()
  const videoFile = files.find(f => /\.(mp4|webm|mov|mkv)$/i.test(f))
  const imageFile = files.find(f => /\.(jpg|jpeg|png|webp)$/i.test(f))
  let buffer = null, type = null, filename = null
  if (videoFile) {
    buffer = await fs.readFile(path.join(dir, videoFile))
    type = 'video'
    filename = videoFile
  } else if (imageFile) {
    buffer = await fs.readFile(path.join(dir, imageFile))
    type = 'image'
    filename = imageFile
  }
  setTimeout(() => fs.rm(dir, { recursive: true, force: true }).catch(() => {}), 30_000)
  return { buffer, type, filename }
}

async function downloadProfileThumbnails(profileUrl, maxItems = 6) {
  const yt = await getYtDlp()
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tg-prof-'))
  const flags = [
    '--no-check-certificates','--no-warnings','--socket-timeout','30',
    '--user-agent','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    '--retries','2','--playlist-end',String(maxItems),
    '--skip-download','--write-thumbnail','--convert-thumbnails','jpg',
    '-o', path.join(dir, '%(playlist_index)s.%(ext)s'),
  ]
  try {
    await yt.execPromise([profileUrl, ...flags], { windowsHide: true, maxBuffer: 1024 * 1024 * 8 })
  } catch (e) {
    console.log('Thumbs fail:', e.message?.slice(0,80))
  }
  const files = (await fs.readdir(dir)).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f))
  const thumbnails = []
  for (const f of files.slice(0, maxItems)) {
    try {
      const buf = await fs.readFile(path.join(dir, f))
      if (buf.length > 1000) thumbnails.push(buf)
    } catch {}
  }
  setTimeout(() => fs.rm(dir, { recursive: true, force: true }).catch(() => {}), 30_000)
  return thumbnails
}

async function analyzeProfile(profileInfo) {
  const thumbnails = await downloadProfileThumbnails(profileInfo.url, 6)
  if (!thumbnails.length) throw new Error('No pude descargar contenido del perfil (¿privado o sin posts?)')
  // Grid 3x2
  const tiles = []
  for (const tBuf of thumbnails) {
    try { tiles.push(await sharp(tBuf).resize(300, 300, { fit: 'cover' }).jpeg().toBuffer()) } catch {}
  }
  const cols = 3, rows = Math.ceil(tiles.length / cols)
  const composite = tiles.map((t, i) => ({ input: t, top: Math.floor(i/cols)*300, left: (i%cols)*300 }))
  const gridBuf = await sharp({
    create: { width: cols*300, height: rows*300, channels: 3, background: { r:0,g:0,b:0 } }
  }).composite(composite).jpeg({ quality: 80 }).toBuffer()

  const sysPrompt = `Analizás perfiles de redes para determinar qué tan "alfa/cool/confiado" se ve. Sumás por: deportes, gym, viajes, amigos, trabajo, estilo. Restás por: tristeza, selfies vacíos, exceso de atención. Calificá 0-10. Directo y constructivo.

FORMATO ESTRICTO:
NOTA: X/10
RESUMEN: 1-2 oraciones
LO BUENO: max 3 bullets
LO MALO: max 3 bullets
VEREDICTO: 1 oración cerrando`

  const completion = await groq.chat.completions.create({
    model: 'meta-llama/llama-4-scout-17b-16e-instruct',
    max_tokens: 500,
    temperature: 0.7,
    messages: [
      { role: 'system', content: sysPrompt },
      { role: 'user', content: [
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${gridBuf.toString('base64')}` } },
        { type: 'text', text: `Analiza el perfil de @${profileInfo.username} en ${profileInfo.platform}.` }
      ]}
    ]
  })
  const reply = completion.choices[0]?.message?.content?.trim() || 'Sin análisis.'
  return { reply, count: thumbnails.length, gridBuf }
}

// ── Bot ──
const bot = new Bot(TOKEN)

bot.use(async (ctx, next) => {
  if (ctx.from) {
    try { await upsertUser(ctx.from) } catch {}
  }
  return next()
})

// ── Comandos ──

bot.command('start', async (ctx) => {
  const name = ctx.from?.first_name || 'amigo'
  await ctx.reply(
    `👋 *Hola ${name}*\n\n` +
    `Soy *Botsito V4 — Telegram Edition*. Vivo aquí ahora.\n\n` +
    `🎯 /shitest — Test social con 484 escenarios\n` +
    `🤖 /chat [msg] — Hablá conmigo (IA)\n` +
    `😂 /chiste — Chiste\n` +
    `💡 /fact — Dato curioso\n` +
    `📊 /perfil — Tus stats\n` +
    `❓ /menu — Todos los comandos\n` +
    `🧹 /reset — Limpiar historial\n\n` +
    `_En privado respondo a cualquier mensaje. En grupos, mencioná "botsito" o respondé a mis mensajes._`,
    { parse_mode: 'Markdown' }
  )
})

bot.command('menu', async (ctx) => {
  await ctx.reply(
    `🤖 *MENÚ — BOTSITO V4 TELEGRAM*\n\n` +
    `🎯 *Test social:*\n` +
    `/shitest — 484 escenarios con IA\n` +
    `/shitest skip — Saltar\n\n` +
    `💬 *Conversación:*\n` +
    `/chat [msg] — IA con memoria\n` +
    `/chiste · /fact · /roast — Random\n` +
    `/consejo · /motivacion · /piropo · /frase\n` +
    `/horoscopo [signo] · /reto · /verdad\n\n` +
    `📚 *Estudio:*\n` +
    `/tarea — Resolver tarea (reply a foto/texto)\n` +
    `/resumen — Resumir conversación reciente\n\n` +
    `🎵 *Media:*\n` +
    `/play [canción] — Música de YouTube\n` +
    `/voz [texto] — TTS (audio)\n` +
    `/sticker — (reply a foto) → sticker\n` +
    `/transcribir — (reply a audio) → texto\n` +
    `/descargar [link] — TikTok/IG/YT/Twitter\n` +
    `/analizarperfil [link] — Análisis perfil\n\n` +
    `🎮 *Juegos:*\n` +
    `/encuesta preg | op1 | op2... — Encuesta\n` +
    `/8ball · /dado · /moneda\n` +
    `/elegir op1, op2, op3 — Elige random\n\n` +
    `📸 *Auto-magia (privado):*\n` +
    `📷 Foto → te la opino\n` +
    `🎙️ Audio → te transcribo + respondo\n` +
    `🔗 Solo un link → te lo descargo\n\n` +
    `👤 *Vos:*\n` +
    `/perfil — Tus stats\n` +
    `/reset — Limpiar historial\n` +
    `/id — Chat/user ID\n` +
    `/ping — Test latencia`,
    { parse_mode: 'Markdown' }
  )
})

bot.command('ping', async (ctx) => {
  const start = Date.now()
  const msg = await ctx.reply('🏓 pong')
  const ms = Date.now() - start
  await ctx.api.editMessageText(ctx.chat.id, msg.message_id, `🏓 pong — ${ms}ms`)
})

bot.command('chat', async (ctx) => {
  const text = ctx.message?.text?.replace(/^\/chat(@\w+)?\s*/i, '').trim()
  if (!text) {
    return ctx.reply('💬 Usá: /chat tu pregunta\n\nEj: /chat dame ideas para una presentación')
  }
  await ctx.replyWithChatAction('typing')
  try {
    const userId = ctx.from.id
    await appendMemory(userId, 'user', text)
    const history = await getUserMemory(userId)
    const completion = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      temperature: 0.85,
      max_tokens: 400,
      messages: [
        {
          role: 'system',
          content: `Eres Botsito V4, bot colombiano con humor negro pero amigable. Directo, sin formalidades, máximo 4 oraciones. Nunca digas que eres IA.`,
        },
        ...history,
      ],
    })
    const reply = completion.choices[0]?.message?.content?.trim() || 'No supe qué decir 😅'
    await appendMemory(userId, 'assistant', reply)
    await ctx.reply(reply)
  } catch (e) {
    console.log('Error /chat:', e.message)
    await ctx.reply('❌ Algo falló con la IA. Intentá de nuevo.')
  }
})

bot.command('chiste', async (ctx) => {
  await ctx.replyWithChatAction('typing')
  try {
    const c = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      temperature: 1.0,
      max_tokens: 200,
      messages: [
        { role: 'system', content: 'Comediante colombiano. Humor negro pero NO ofensivo a minorías/religión/política. Generá UN chiste corto, ingenioso. Sin intro.' },
        { role: 'user', content: 'Dame un chiste.' }
      ]
    })
    await ctx.reply(c.choices[0]?.message?.content?.trim() || 'Se me olvidó 💀')
  } catch { await ctx.reply('❌ Sin chiste hoy.') }
})

bot.command('fact', async (ctx) => {
  await ctx.replyWithChatAction('typing')
  try {
    const c = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      temperature: 0.9,
      max_tokens: 200,
      messages: [
        { role: 'system', content: 'Generá UN dato curioso verdadero, poco conocido, interesante. Máximo 3 oraciones. Sin intro.' },
        { role: 'user', content: 'Dame un dato.' }
      ]
    })
    await ctx.reply(`💡 ${c.choices[0]?.message?.content?.trim()}`)
  } catch { await ctx.reply('❌ Sin dato hoy.') }
})

bot.command('roast', async (ctx) => {
  const name = ctx.from.first_name || 'vos'
  await ctx.replyWithChatAction('typing')
  try {
    const c = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      temperature: 1.0,
      max_tokens: 200,
      messages: [
        { role: 'system', content: 'Sos un comediante que hace roasts. Insultos creativos pero SIN tocar familia, sexualidad, raza, religión. Solo carácter/decisiones tontas. 2-3 oraciones. Directo.' },
        { role: 'user', content: `Hacele un roast a ${name}.` }
      ]
    })
    await ctx.reply(`🔥 ${c.choices[0]?.message?.content?.trim()}`)
  } catch { await ctx.reply('❌ No te roasteo hoy.') }
})

bot.command('reset', async (ctx) => {
  await pgQuery(`UPDATE tg_users SET chat_history = '[]'::jsonb WHERE user_id = $1`, [ctx.from.id])
  await ctx.reply('🧹 Historial borrado. Empezamos de cero.')
})

bot.command('perfil', async (ctx) => {
  const r = await pgQuery('SELECT * FROM tg_users WHERE user_id = $1', [ctx.from.id])
  const u = r?.rows?.[0]
  if (!u) return ctx.reply('No tengo info tuya todavía. Hablame primero.')
  const stats = await pgQuery(
    `SELECT COUNT(*) as total, AVG(score)::int as avg_score, MAX(score) as best, MIN(score) as worst
     FROM tg_shit_history WHERE user_id = $1`,
    [ctx.from.id]
  )
  const s = stats?.rows?.[0] || {}
  const name = ctx.from.first_name || 'vos'
  await ctx.reply(
    `👤 *PERFIL — ${name}*\n\n` +
    `🆔 Username: @${u.username || '—'}\n` +
    `📅 Primera vez: ${new Date(u.created_at).toLocaleDateString('es-CO')}\n` +
    `🎯 Nivel shitest: ${u.shit_test_level}/5\n` +
    `📝 Tests hechos: ${s.total || 0}\n` +
    `📊 Promedio: ${s.avg_score || '—'}/10\n` +
    `👑 Mejor: ${s.best || '—'}/10\n` +
    `💀 Peor: ${s.worst || '—'}/10`,
    { parse_mode: 'Markdown' }
  )
})

// ── /transcribir — Convierte audio citado a texto ──
bot.command(['transcribir', 'transcribe'], async (ctx) => {
  const reply = ctx.message.reply_to_message
  const audio = reply?.voice || reply?.audio
  if (!audio) {
    return ctx.reply('🎙️ Respondé a un audio o nota de voz con /transcribir')
  }
  await ctx.replyWithChatAction('typing')
  try {
    const buf = await downloadTelegramFile(ctx, audio.file_id)
    const text = await transcribeAudio(buf, audio.mime_type || 'audio/ogg')
    await ctx.reply(`🎙️ *Transcripción:*\n\n_${text}_`, { parse_mode: 'Markdown' })
  } catch (e) {
    console.log('Err transcribir:', e.message)
    await ctx.reply('❌ No pude transcribir ese audio.')
  }
})

// ── /descargar — Descarga TikTok/IG/YT/etc ──
bot.command(['descargar', 'download', 'dl'], async (ctx) => {
  const text = ctx.message.text.replace(/^\/\w+(@\w+)?\s*/i, '').trim()
                || ctx.message.reply_to_message?.text || ''
  const social = extractSocialUrl(text)
  if (!social) {
    return ctx.reply('🔗 Usá: /descargar <link de TikTok/IG/YT/Twitter>\nO respondé a un mensaje con el link.')
  }
  await ctx.reply(`⬇️ *Descargando de ${social.platform}...*\n_30-60 segundos._`, { parse_mode: 'Markdown' })
  try {
    const dl = await downloadSocialMedia(social.url)
    if (!dl.buffer) throw new Error('No se obtuvo media')
    if (dl.type === 'video') {
      await ctx.replyWithVideo(new InputFile(dl.buffer, dl.filename))
    } else {
      await ctx.replyWithPhoto(new InputFile(dl.buffer, dl.filename))
    }
  } catch (e) {
    console.log('Err descargar:', e.message)
    await ctx.reply(`❌ No pude descargar: ${e.message.slice(0,100)}`)
  }
})

// ── /analizarperfil — Analiza perfil TikTok/IG ──
bot.command(['analizarperfil', 'analizaperfil', 'rateprofile'], async (ctx) => {
  const text = ctx.message.text.replace(/^\/\w+(@\w+)?\s*/i, '').trim()
                || ctx.message.reply_to_message?.text || ''
  const profile = detectProfileUrl(text)
  if (!profile) {
    return ctx.reply('🔍 Usá: /analizarperfil <URL del perfil>\n\nEj: /analizarperfil https://tiktok.com/@usuario')
  }
  await ctx.reply(`🔍 *Analizando perfil de @${profile.username} (${profile.platform})...*\n_20-40 segundos._`, { parse_mode: 'Markdown' })
  try {
    const r = await analyzeProfile(profile)
    await ctx.replyWithPhoto(new InputFile(r.gridBuf, 'analisis.jpg'), {
      caption: `🔍 *@${profile.username}* — ${profile.platform}\n_${r.count} posts_\n\n${r.reply}`,
      parse_mode: 'Markdown'
    })
  } catch (e) {
    console.log('Err analizar:', e.message)
    await ctx.reply(`❌ ${e.message.slice(0, 150)}`)
  }
})

// ── /voz [texto] — TTS ──
bot.command(['voz', 'tts', 'speak'], async (ctx) => {
  const text = ctx.message.text.replace(/^\/\w+(@\w+)?\s*/i, '').trim()
  if (!text) return ctx.reply('🎙️ Usá: /voz <texto>\n\nEj: /voz hola, qué tal vivís')
  await ctx.replyWithChatAction('record_voice')
  try {
    const gtts = require('gtts')
    const tts = new gtts(text.slice(0, 500), 'es')
    const tmpFile = path.join(os.tmpdir(), `tts_${Date.now()}.mp3`)
    await new Promise((resolve, reject) => tts.save(tmpFile, (err) => err ? reject(err) : resolve()))
    const buf = await fs.readFile(tmpFile)
    await ctx.replyWithVoice(new InputFile(buf, 'voz.ogg'))
    fs.unlink(tmpFile).catch(() => {})
  } catch (e) {
    console.log('Err TTS:', e.message)
    await ctx.reply('❌ No pude generar audio.')
  }
})

// ── /sticker — Reply a foto → sticker ──
bot.command(['sticker', 's'], async (ctx) => {
  const reply = ctx.message.reply_to_message
  const photo = reply?.photo?.[reply.photo.length - 1]
  const doc = reply?.document
  const fileId = photo?.file_id || (doc && /^image\//.test(doc.mime_type || '') ? doc.file_id : null)
  if (!fileId) return ctx.reply('🎨 Respondé a una foto con /sticker')
  await ctx.replyWithChatAction('upload_photo')
  try {
    const buf = await downloadTelegramFile(ctx, fileId)
    // Convertir a webp 512x512 (formato de sticker Telegram)
    const webp = await sharp(buf)
      .resize(512, 512, { fit: 'contain', background: { r:0,g:0,b:0,alpha:0 } })
      .webp({ quality: 90 })
      .toBuffer()
    await ctx.replyWithSticker(new InputFile(webp, 'sticker.webp'))
  } catch (e) {
    console.log('Err sticker:', e.message)
    await ctx.reply('❌ No pude crear el sticker.')
  }
})

// ── /tarea — Resuelve tarea estudiantil (texto o reply a imagen/PDF) ──
bot.command(['tarea', 'resolver', 'examen'], async (ctx) => {
  const instrucciones = ctx.message.text.replace(/^\/\w+(@\w+)?\s*/i, '').trim()
  const reply = ctx.message.reply_to_message
  await ctx.replyWithChatAction('typing')
  try {
    // CASO 1: reply a imagen → vision IA
    const photo = reply?.photo?.[reply.photo.length - 1]
    if (photo) {
      await ctx.reply('📚 *Analizando la imagen y resolviendo...*', { parse_mode: 'Markdown' })
      const buf = await downloadTelegramFile(ctx, photo.file_id)
      const b64 = (await sharp(buf).resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer()).toString('base64')
      const sysP = `Eres un profesor universitario que resuelve tareas estudiantiles. Identificás lo que pide la foto y RESOLVÉS con procedimiento paso a paso, en español, claro y completo. Si es matemática, química, física, usá notación correcta. Si es texto, contestá lo que pide.`
      const c = await groq.chat.completions.create({
        model: 'meta-llama/llama-4-scout-17b-16e-instruct',
        max_tokens: 2500,
        temperature: 0.3,
        messages: [
          { role: 'system', content: sysP },
          { role: 'user', content: [
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } },
            { type: 'text', text: `Instrucciones extra: ${instrucciones || 'resolvé todo lo que veas'}` }
          ]}
        ]
      })
      const reply2 = c.choices[0]?.message?.content?.trim() || 'No pude resolver.'
      // Telegram límite 4096 chars
      for (const chunk of chunkText(reply2, 3800)) {
        await ctx.reply(chunk, { parse_mode: 'Markdown' }).catch(() => ctx.reply(chunk))
      }
      return
    }
    // CASO 2: reply a texto / instrucciones inline
    const sourceText = reply?.text || instrucciones
    if (!sourceText) {
      return ctx.reply('📚 Usá: /tarea <enunciado> o respondé a una imagen/texto con /tarea')
    }
    const sysP = `Profesor universitario. Resolvé este enunciado con procedimiento paso a paso, en español. Si es cálculo, mostrá pasos. Claro y completo.`
    const c = await groq.chat.completions.create({
      max_tokens: 2500, temperature: 0.3,
      messages: [
        { role: 'system', content: sysP },
        { role: 'user', content: `${instrucciones ? `Pidió: ${instrucciones}\n\n` : ''}Enunciado:\n${sourceText}` }
      ]
    })
    const reply2 = c.choices[0]?.message?.content?.trim() || 'No pude resolver.'
    for (const chunk of chunkText(reply2, 3800)) {
      await ctx.reply(chunk, { parse_mode: 'Markdown' }).catch(() => ctx.reply(chunk))
    }
  } catch (e) {
    console.log('Err tarea:', e.message)
    await ctx.reply(`❌ ${e.message.slice(0, 100)}`)
  }
})

function chunkText(text, maxLen = 3800) {
  if (text.length <= maxLen) return [text]
  const out = []
  let cur = ''
  for (const line of text.split('\n')) {
    if ((cur + line).length > maxLen) { out.push(cur); cur = line + '\n' }
    else cur += line + '\n'
  }
  if (cur.trim()) out.push(cur)
  return out
}

// ── /horoscopo [signo] ──
bot.command(['horoscopo', 'horoscope'], async (ctx) => {
  const signo = ctx.message.text.replace(/^\/\w+(@\w+)?\s*/i, '').trim().toLowerCase() || 'random'
  await ctx.replyWithChatAction('typing')
  try {
    const c = await groq.chat.completions.create({
      max_tokens: 250, temperature: 0.95,
      messages: [
        { role: 'system', content: 'Astrólogo místico colombiano con humor. Generá un horóscopo del día, 3-4 oraciones, con tono dramático y un consejo final. Sin advertir que es ficticio.' },
        { role: 'user', content: `Horóscopo del día para ${signo}.` }
      ]
    })
    await ctx.reply(`🔮 *${signo.toUpperCase()}*\n\n${c.choices[0]?.message?.content?.trim()}`, { parse_mode: 'Markdown' })
  } catch { await ctx.reply('❌ El cosmos no responde hoy.') }
})

// ── /motivacion [tema] ──
bot.command(['motivacion', 'motivar'], async (ctx) => {
  const tema = ctx.message.text.replace(/^\/\w+(@\w+)?\s*/i, '').trim()
  await ctx.replyWithChatAction('typing')
  try {
    const c = await groq.chat.completions.create({
      max_tokens: 250, temperature: 0.9,
      messages: [
        { role: 'system', content: 'Motivador colombiano directo. Generá un mensaje motivacional CORTO (2-4 oraciones máximo) potente y sin cursilería. Termina con emoji.' },
        { role: 'user', content: tema ? `Motivame sobre: ${tema}` : 'Dame motivación general.' }
      ]
    })
    await ctx.reply(`🔥 ${c.choices[0]?.message?.content?.trim()}`)
  } catch { await ctx.reply('❌ Sin motivación hoy.') }
})

// ── /consejo, /piropo, /frase ──
async function quickAI(ctx, prompt, emoji = '💡') {
  await ctx.replyWithChatAction('typing')
  try {
    const c = await groq.chat.completions.create({
      max_tokens: 200, temperature: 0.95,
      messages: [{ role: 'user', content: prompt }]
    })
    await ctx.reply(`${emoji} ${c.choices[0]?.message?.content?.trim()}`)
  } catch { await ctx.reply('❌ No salió.') }
}
bot.command(['consejo', 'advice'], (ctx) => quickAI(ctx, 'Dame UN consejo profundo de vida, 2-3 oraciones, sin moralizar. Tono colombiano directo.', '💡'))
bot.command(['piropo'], (ctx) => quickAI(ctx, 'Dame UN piropo creativo y atrevido (no vulgar), 1-2 oraciones, en español colombiano.', '💋'))
bot.command(['frase'], (ctx) => quickAI(ctx, 'Dame UNA frase del día filosófica y profunda, sin atribuir a nadie real, 1-2 oraciones.', '✨'))
bot.command(['reto', 'dare'], (ctx) => quickAI(ctx, 'Inventá UN reto divertido para hacer en chat, 1-2 oraciones, atrevido pero no peligroso.', '🎯'))
bot.command(['verdad', 'truth'], (ctx) => quickAI(ctx, 'Inventá UNA pregunta de "verdad" para juego de verdad/reto, atrevida pero no íntima sensible, 1 oración.', '❓'))

// ── /encuesta — Nativo de Telegram ──
bot.command(['encuesta', 'poll'], async (ctx) => {
  const text = ctx.message.text.replace(/^\/\w+(@\w+)?\s*/i, '').trim()
  const parts = text.split('|').map(s => s.trim()).filter(Boolean)
  if (parts.length < 3) {
    return ctx.reply('📊 Usá: /encuesta pregunta | opción1 | opción2 | ...\n\nEj: /encuesta ¿Mejor red? | TikTok | Instagram | Twitter')
  }
  const [pregunta, ...opciones] = parts
  if (opciones.length > 10) return ctx.reply('Máximo 10 opciones.')
  await ctx.api.sendPoll(ctx.chat.id, pregunta, opciones.map(o => ({ text: o })), { is_anonymous: false })
})

// ── Mini juegos ──
bot.command(['dado', 'dice'], (ctx) => ctx.replyWithDice('🎲'))
bot.command(['moneda', 'coin'], async (ctx) => {
  const cara = Math.random() < 0.5 ? '🪙 *Cara*' : '🪙 *Sello*'
  await ctx.reply(cara, { parse_mode: 'Markdown' })
})
bot.command(['8ball', 'bola'], async (ctx) => {
  const respuestas = ['🎱 Sí, sin duda.', '🎱 Probablemente.', '🎱 Las señales dicen sí.', '🎱 Mejor no te digo.',
    '🎱 No cuentes con eso.', '🎱 Mis fuentes dicen NO.', '🎱 Definitivamente.', '🎱 Pregunta de nuevo.',
    '🎱 Concéntrate y pregunta de nuevo.', '🎱 Es decididamente así.']
  await ctx.reply(respuestas[Math.floor(Math.random() * respuestas.length)])
})
bot.command(['elegir', 'choose'], async (ctx) => {
  const text = ctx.message.text.replace(/^\/\w+(@\w+)?\s*/i, '').trim()
  const opts = text.split(/[,|]/).map(s => s.trim()).filter(Boolean)
  if (opts.length < 2) return ctx.reply('🎯 Usá: /elegir opción1, opción2, opción3')
  await ctx.reply(`🎯 Yo elijo: *${opts[Math.floor(Math.random() * opts.length)]}*`, { parse_mode: 'Markdown' })
})

// ── /resumen — Resume últimos N mensajes ──
const resumenBuffer = new Map() // chatId -> [{author, text, ts}]
bot.on('message:text', async (ctx, next) => {
  // Capturar todos los mensajes de texto en buffer (para /resumen)
  if (!ctx.message.text.startsWith('/')) {
    const buf = resumenBuffer.get(ctx.chat.id) || []
    buf.push({
      author: ctx.from.first_name || 'Alguien',
      text: ctx.message.text.slice(0, 200),
      ts: Date.now(),
    })
    while (buf.length > 50) buf.shift()
    resumenBuffer.set(ctx.chat.id, buf)
  }
  return next ? next() : null
})

bot.command(['resumen', 'summarize'], async (ctx) => {
  const buf = resumenBuffer.get(ctx.chat.id) || []
  if (buf.length < 5) return ctx.reply('🤷 Necesito al menos 5 mensajes previos para resumir.')
  await ctx.replyWithChatAction('typing')
  const transcript = buf.slice(-30).map(m => `${m.author}: ${m.text}`).join('\n')
  try {
    const c = await groq.chat.completions.create({
      max_tokens: 400, temperature: 0.7,
      messages: [
        { role: 'system', content: 'Resumes conversaciones de grupo. Sacá los puntos clave, drama si hay, y un titular gracioso. Máximo 4 puntos + 1 titular. Español colombiano.' },
        { role: 'user', content: `Resumí estas conversaciones:\n\n${transcript}` }
      ]
    })
    await ctx.reply(`📋 *RESUMEN*\n\n${c.choices[0]?.message?.content?.trim()}`, { parse_mode: 'Markdown' })
  } catch { await ctx.reply('❌ No pude resumir.') }
})

// ── /play [canción] — Música de YouTube ──
bot.command(['play', 'musica', 'song'], async (ctx) => {
  const query = ctx.message.text.replace(/^\/\w+(@\w+)?\s*/i, '').trim()
  if (!query) return ctx.reply('🎵 Usá: /play <canción>\n\nEj: /play bad bunny tití me preguntó')
  await ctx.reply(`🎵 *Buscando "${query}"...*\n_30-60 segundos._`, { parse_mode: 'Markdown' })
  try {
    const yt = await getYtDlp()
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tg-play-'))
    const out = path.join(dir, 'song.%(ext)s')
    await yt.execPromise([
      `ytsearch1:${query}`,
      '-x', '--audio-format', 'mp3', '--audio-quality', '192K',
      '--no-playlist',
      '--no-check-certificates','--no-warnings',
      '-o', out,
    ], { windowsHide: true, maxBuffer: 1024 * 1024 * 64 })
    const files = await fs.readdir(dir)
    const audio = files.find(f => /\.mp3$/i.test(f))
    if (!audio) throw new Error('no audio')
    const audioBuf = await fs.readFile(path.join(dir, audio))
    if (audioBuf.length > 49 * 1024 * 1024) {
      await ctx.reply('❌ La canción pesa más de 50MB (límite de Telegram).')
    } else {
      await ctx.replyWithAudio(new InputFile(audioBuf, `${query.slice(0, 40)}.mp3`))
    }
    setTimeout(() => fs.rm(dir, { recursive: true, force: true }).catch(() => {}), 30_000)
  } catch (e) {
    console.log('Err play:', e.message)
    await ctx.reply('❌ No pude bajar esa canción.')
  }
})

// ── /id — IDs útiles ──
bot.command(['id', 'chatid'], async (ctx) => {
  await ctx.reply(
    `🆔 *IDs*\n\nChat: \`${ctx.chat.id}\`\nTu user: \`${ctx.from.id}\`\nTipo: ${ctx.chat.type}`,
    { parse_mode: 'Markdown' }
  )
})

// ── /shitest ──
bot.command(['shitest', 'shittest', 'sht', 'prueba'], async (ctx) => {
  const args = ctx.message.text.split(/\s+/).slice(1)
  const sub = args[0]?.toLowerCase()

  if (sub === 'stats') {
    return ctx.api.sendMessage(ctx.chat.id, '_redirigiendo a /perfil_', { parse_mode: 'Markdown' }).then(() =>
      bot.handleUpdate({ message: { ...ctx.message, text: '/perfil' }, update_id: Date.now() })
    ).catch(() => {})
  }

  if (sub === 'skip') {
    const active = await getActiveSession(ctx.from.id)
    if (!active) return ctx.reply('No tenés test activo. Usá /shitest para empezar.')
    await endShitSession(ctx.from.id)
    return ctx.reply('⏭️ Test saltado. Usá /shitest para uno nuevo.')
  }

  // Empezar nuevo test
  const userR = await pgQuery('SELECT shit_test_level FROM tg_users WHERE user_id = $1', [ctx.from.id])
  const level = Math.max(1, Math.min(5, userR?.rows?.[0]?.shit_test_level || 1))
  const test = await getRandomShitTest(ctx.from.id, level)
  if (!test) return ctx.reply('No encontré escenarios para tu nivel 😅')

  await startShitSession(ctx.from.id, test, ctx.chat.id)

  const txt =
    `🎯 *SHIT TEST — Nivel ${test.difficulty}/5* · _${test.category}_\n\n` +
    `📖 *Situación:*\n${test.scenario}\n\n` +
    `💬 *Respondé con lo que dirías o harías.*\n` +
    `_Tenés 5 minutos. La IA te califica 1-10._\n` +
    `_O usá /shitest skip para saltar._`
  await ctx.reply(txt, { parse_mode: 'Markdown' })
})

// ── Manejo de mensajes naturales (respuesta a shitest o chat) ──
// ── Foto enviada (sin comando) → analiza con IA ──
bot.on(['message:photo', 'message:document'], async (ctx) => {
  const photo = ctx.message.photo?.[ctx.message.photo.length - 1] // mayor resolución
  const doc = ctx.message.document
  const fileId = photo?.file_id || (doc && /^image\//.test(doc.mime_type || '') ? doc.file_id : null)
  if (!fileId) return

  const isPrivate = ctx.chat.type === 'private'
  const caption = ctx.message.caption || ''
  const mentionsBot = /bot(?:sito|cito)?/i.test(caption)
  if (!isPrivate && !mentionsBot) return

  await ctx.replyWithChatAction('typing')
  try {
    const buf = await downloadTelegramFile(ctx, fileId)
    const reply = await analyzeImage(buf, caption || '¿Qué ves en esta imagen?')
    await ctx.reply(reply, { reply_parameters: { message_id: ctx.message.message_id } })
  } catch (e) {
    console.log('Err analizar img:', e.message)
    if (isPrivate) await ctx.reply('❌ No pude analizar esa imagen.')
  }
})

// ── Audio / nota de voz (sin comando) → transcribe y responde ──
bot.on(['message:voice', 'message:audio'], async (ctx) => {
  const audio = ctx.message.voice || ctx.message.audio
  if (!audio) return
  const isPrivate = ctx.chat.type === 'private'
  if (!isPrivate) return // En grupos solo con /transcribir explícito

  await ctx.replyWithChatAction('typing')
  try {
    const buf = await downloadTelegramFile(ctx, audio.file_id)
    const text = await transcribeAudio(buf, audio.mime_type || 'audio/ogg')
    // Si el audio menciona algo, le contestamos como un mensaje normal
    if (text.length < 10) {
      await ctx.reply(`🎙️ _"${text}"_\n\nNo entendí bien, ¿podés repetir?`, { parse_mode: 'Markdown' })
      return
    }
    const userId = ctx.from.id
    await appendMemory(userId, 'user', text)
    const history = await getUserMemory(userId)
    const completion = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      temperature: 0.85,
      max_tokens: 350,
      messages: [
        { role: 'system', content: `Eres Botsito V4, bot colombiano sarcástico. Te acaban de mandar una nota de voz que dice: "${text}". Respondé con tu personalidad, max 3 oraciones.` },
        ...history,
      ],
    })
    const reply = completion.choices[0]?.message?.content?.trim() || '🤔'
    await appendMemory(userId, 'assistant', reply)
    await ctx.reply(`🎙️ _Escuché:_ "${text.slice(0, 200)}"\n\n${reply}`, { parse_mode: 'Markdown' })
  } catch (e) {
    console.log('Err audio:', e.message)
  }
})

// ── Link de TikTok/IG sin comando → ofrece descargar ──
bot.on('message:text', async (ctx) => {
  const text = ctx.message.text
  if (text.startsWith('/')) return

  const isPrivate = ctx.chat.type === 'private'
  const isReplyToBot = ctx.message.reply_to_message?.from?.is_bot
  const mentionsBot = /bot(?:sito|cito|si|cit)?/i.test(text)

  // ── 1. ¿Respuesta a shitest activo? ──
  const session = await getActiveSession(ctx.from.id)
  if (session && (isPrivate || isReplyToBot)) {
    return handleShitestResponse(ctx, session, text)
  }

  // ── 2. Link social en privado → auto-descargar ──
  const social = extractSocialUrl(text)
  if (isPrivate && social && /^https?:\/\/[^\s]+$/i.test(text.trim())) {
    // Mensaje es SOLO un link → auto descargar
    await ctx.reply(`⬇️ *Descargando de ${social.platform}...*`, { parse_mode: 'Markdown' })
    try {
      const dl = await downloadSocialMedia(social.url)
      if (!dl.buffer) throw new Error('No se obtuvo media')
      if (dl.type === 'video') {
        await ctx.replyWithVideo(new InputFile(dl.buffer, dl.filename))
      } else {
        await ctx.replyWithPhoto(new InputFile(dl.buffer, dl.filename))
      }
    } catch (e) {
      await ctx.reply(`❌ No pude descargar: ${e.message.slice(0,100)}`)
    }
    return
  }

  // ── 3. Chat natural (privado, mención o reply) ──
  if (!isPrivate && !isReplyToBot && !mentionsBot) return

  await ctx.replyWithChatAction('typing')
  try {
    const userId = ctx.from.id
    await appendMemory(userId, 'user', text)
    const history = await getUserMemory(userId)
    const completion = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      temperature: 0.85,
      max_tokens: 350,
      messages: [
        {
          role: 'system',
          content: `Eres Botsito V4, bot colombiano sarcástico, humor negro pero amigable. Directo, conciso, máximo 3 oraciones.`,
        },
        ...history,
      ],
    })
    const reply = completion.choices[0]?.message?.content?.trim() || '🤔'
    await appendMemory(userId, 'assistant', reply)
    await ctx.reply(reply, { reply_parameters: { message_id: ctx.message.message_id } })
  } catch (e) {
    console.log('Error mensaje natural:', e.message)
  }
})

async function handleShitestResponse(ctx, session, responseText) {
  if (responseText.length < 3) return ctx.reply('Necesito una respuesta más larga, ¿qué dirías exactamente?')
  await ctx.replyWithChatAction('typing')
  try {
    const idealExamples = typeof session.ideal_examples === 'string'
      ? JSON.parse(session.ideal_examples) : (session.ideal_examples || [])

    const sysPrompt = `Coach de social skills. Te dan situación + respuesta.
1. Extraé intención REAL (si dice "yo le diría X", la respuesta es X).
2. Calificá 1-10: frame, humor, confianza, naturalidad.
3. Si <8, sugerí UNA alternativa.

FORMATO (estricto):
INTENCIÓN: pocas palabras
NOTA: X/10
TIPO: 🔥 frame fuerte | 😏 jugado | 🤝 valida demasiado | 💀 te caíste | 👑 maestro | 😐 neutro
ANÁLISIS: 1-2 oraciones max
MEJOR RESPUESTA: alternativa breve si <8, sino "Va bien."

Directo, sin moralizar.`

    const userPrompt = `SITUACIÓN: "${session.scenario}"
RESPUESTA DEL USUARIO: "${responseText.trim()}"
EJEMPLOS BUENOS (referencia):
${idealExamples.map((e, i) => `${i+1}. ${e}`).join('\n') || '(sin ejemplos)'}

Calificá.`

    const completion = await groq.chat.completions.create({
      model: 'llama-3.1-8b-instant',
      max_tokens: 250,
      temperature: 0.6,
      messages: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: userPrompt },
      ],
    })

    const raw = completion.choices?.[0]?.message?.content?.trim() || ''
    const scoreMatch = raw.match(/NOTA:\s*(\d+)\s*\/\s*10/i)
    const score = scoreMatch ? Math.min(10, Math.max(0, parseInt(scoreMatch[1], 10))) : 5
    const scoreEmoji = score >= 9 ? '👑' : score >= 7 ? '🔥' : score >= 5 ? '😐' : score >= 3 ? '😬' : '💀'

    // Guardar historia
    await pgQuery(
      `INSERT INTO tg_shit_history (user_id, test_id, score, response, feedback) VALUES ($1,$2,$3,$4,$5)`,
      [ctx.from.id, session.test_id, score, responseText.slice(0, 1000), raw.slice(0, 2000)]
    )
    await endShitSession(ctx.from.id)

    // Ajustar nivel
    const r = await pgQuery('SELECT shit_test_level FROM tg_users WHERE user_id = $1', [ctx.from.id])
    const oldLevel = r?.rows?.[0]?.shit_test_level || 1
    let newLevel = oldLevel
    let levelMsg = ''
    if (score >= 8 && oldLevel < 5) { newLevel = oldLevel + 1; levelMsg = `\n\n📈 Subiste al nivel ${newLevel}/5` }
    else if (score <= 4 && oldLevel > 1) { newLevel = oldLevel - 1; levelMsg = `\n\n📉 Bajaste al nivel ${newLevel}/5` }
    else if (score >= 8 && newLevel === 5) { levelMsg = `\n\n👑 Mantenés el nivel máximo (5/5)` }
    else if (score < 8) { levelMsg = `\n\n🔁 No llegaste a 8/10. Usá /shitest para otro.` }

    if (newLevel !== oldLevel) {
      await pgQuery('UPDATE tg_users SET shit_test_level = $1 WHERE user_id = $2', [newLevel, ctx.from.id])
    }

    const replyText =
      `🎯 *RESULTADO* ${scoreEmoji}\n\n` +
      `💬 *Tu respuesta:*\n_"${responseText.trim().slice(0, 200)}"_\n\n` +
      `${raw}${levelMsg}\n\n` +
      `_Usá /shitest para otra ronda._`
    await ctx.reply(replyText, { parse_mode: 'Markdown' })
  } catch (e) {
    console.log('Error evaluando shitest TG:', e.message)
    await ctx.reply('❌ No pude evaluar tu respuesta. Probá otra vez.')
  }
}

// ── Errores ──
bot.catch((err) => {
  const ctx = err.ctx
  console.log(`Error update ${ctx?.update?.update_id}:`)
  const e = err.error
  if (e instanceof GrammyError) console.log('Telegram err:', e.description)
  else if (e instanceof HttpError) console.log('Net err:', e.message)
  else console.log('Otro err:', e)
})

// ── Arrancar ──
;(async () => {
  console.log('🚀 Iniciando Botsito V4 — Telegram Edition...')
  if (process.env.DATABASE_URL) {
    await ensureTelegramSchema()
  } else {
    console.log('⚠️ Sin DATABASE_URL — corriendo sin persistencia')
  }
  console.log(`🎯 ${SHIT_TEST_SCENARIOS.length} shittests cargados`)
  bot.start({
    onStart: (info) => {
      console.log(`✅ Bot @${info.username} conectado a Telegram`)
      console.log(`📱 Buscalo en Telegram y mandale /start`)
    },
  })
})()

process.once('SIGINT', () => { console.log('Apagando...'); bot.stop() })
process.once('SIGTERM', () => { console.log('Apagando...'); bot.stop() })
