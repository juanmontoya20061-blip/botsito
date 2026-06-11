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
const { Bot, GrammyError, HttpError, InlineKeyboard } = require('grammy')
const Groq = require('groq-sdk')
const { Pool } = require('pg')

const TOKEN = process.env.TELEGRAM_BOT_TOKEN
if (!TOKEN) {
  console.log('❌ Falta TELEGRAM_BOT_TOKEN en .env')
  console.log('   Hablale a @BotFather, /newbot, y copiá el token a .env')
  process.exit(1)
}

const { SHIT_TEST_SCENARIOS } = require('./src/constants/shittests')
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || '' })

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
    `/shitest — Empezar test\n` +
    `/shitest skip — Saltar el actual\n` +
    `/shitest stats — Tu promedio y nivel\n\n` +
    `💬 *Conversación:*\n` +
    `/chat [msg] — IA con memoria\n` +
    `/chiste — Humor negro\n` +
    `/fact — Dato curioso\n` +
    `/roast — Roast random\n\n` +
    `👤 *Vos:*\n` +
    `/perfil — Tus stats\n` +
    `/reset — Limpiar historial\n\n` +
    `🛠 *Sistema:*\n` +
    `/ping — Test latencia\n` +
    `/menu — Este menú`,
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

  // ── 2. Chat natural (privado, mención o reply) ──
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
