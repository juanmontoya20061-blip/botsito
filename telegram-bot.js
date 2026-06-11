// ============================================================
// BOTSITO V4 — TELEGRAM EDITION (proof of concept)
//
// Bot mínimo en Telegram, separado del de WhatsApp. Reusa:
//   - Groq (IA)
//   - dotenv (TELEGRAM_BOT_TOKEN)
//
// NO toca:
//   - Baileys / WhatsApp
//   - auth_info de WhatsApp
//   - Stealth (no se necesita — Telegram permite bots oficialmente)
//
// Setup:
//   1. Crear bot en Telegram con @BotFather (/newbot)
//   2. Copiar el token que te da
//   3. Agregarlo a .env como TELEGRAM_BOT_TOKEN=...
//   4. Ejecutar: npm run telegram
// ============================================================

require('dotenv').config()
const { Bot, GrammyError, HttpError } = require('grammy')
const Groq = require('groq-sdk')

const TOKEN = process.env.TELEGRAM_BOT_TOKEN
if (!TOKEN) {
  console.log('❌ Falta TELEGRAM_BOT_TOKEN en .env')
  console.log('   1. Abrí Telegram → busca @BotFather')
  console.log('   2. Mandale /newbot, seguí los pasos')
  console.log('   3. Copia el token y agrégalo a .env como TELEGRAM_BOT_TOKEN=...')
  process.exit(1)
}

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || '' })

const bot = new Bot(TOKEN)

// ── Memoria simple en RAM (luego puede migrarse a Postgres) ──
const userMemory = new Map() // userId -> [{ role, content }, ...]
const MAX_HISTORY = 12

function pushMemory(userId, role, content) {
  if (!userMemory.has(userId)) userMemory.set(userId, [])
  const hist = userMemory.get(userId)
  hist.push({ role, content })
  while (hist.length > MAX_HISTORY * 2) hist.shift()
}

// ── Comandos básicos ──

bot.command('start', async (ctx) => {
  const name = ctx.from?.first_name || 'amigo'
  await ctx.reply(
    `👋 *Hola ${name}*\n\n` +
    `Soy *Botsito V4 — Edición Telegram*. Estoy en desarrollo, pero ya puedo:\n\n` +
    `🤖 /chat [mensaje] — Hablá conmigo (IA con Groq)\n` +
    `🎯 /chiste — Chiste random\n` +
    `📊 /ping — Test si estoy vivo\n` +
    `❓ /menu — Ver todos los comandos\n\n` +
    `_Próximamente: shittests, análisis de perfiles, generación de imágenes, descarga de TikTok/IG..._`,
    { parse_mode: 'Markdown' }
  )
})

bot.command('menu', async (ctx) => {
  await ctx.reply(
    `🤖 *BOTSITO V4 — MENÚ TELEGRAM*\n\n` +
    `*Conversación:*\n` +
    `/chat [mensaje] — Chat con IA\n` +
    `/chiste — Chiste con humor negro\n` +
    `/fact — Dato curioso\n` +
    `/reset — Limpia tu historial conmigo\n\n` +
    `*Sistema:*\n` +
    `/ping — Test\n` +
    `/menu — Este menú\n` +
    `/start — Mensaje de bienvenida\n\n` +
    `_Versión:_ Telegram POC\n` +
    `_Creador:_ Ache`,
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
    return ctx.reply('💬 Usá: /chat tu pregunta o mensaje\n\nEjemplo: /chat contame un chiste sobre programadores')
  }
  await ctx.replyWithChatAction('typing')
  try {
    const userId = ctx.from.id
    pushMemory(userId, 'user', text)
    const history = userMemory.get(userId) || []
    const completion = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      temperature: 0.85,
      max_tokens: 400,
      messages: [
        {
          role: 'system',
          content: `Eres Botsito V4, un bot colombiano sarcástico con humor negro pero amigable. Hablás directo, sin formalidades. Si la pregunta es técnica, respondés bien; si es casual, le ponés gracia. Máximo 4 oraciones por respuesta. Nunca digas que eres IA.`,
        },
        ...history,
      ],
    })
    const reply = completion.choices[0]?.message?.content?.trim() || 'No supe qué decir 😅'
    pushMemory(userId, 'assistant', reply)
    await ctx.reply(reply)
  } catch (e) {
    console.log('Error /chat:', e.message)
    await ctx.reply('❌ Algo falló con la IA. Intentá de nuevo en un rato.')
  }
})

bot.command('chiste', async (ctx) => {
  await ctx.replyWithChatAction('typing')
  try {
    const completion = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      temperature: 1.0,
      max_tokens: 200,
      messages: [
        { role: 'system', content: 'Sos un comediante colombiano con humor negro pero NO ofensivo (sin temas como minorías, religión, política). Generá UN chiste corto, ingenioso, sorprendente. Sin introducción, sin "aquí te va", solo el chiste directo.' },
        { role: 'user', content: 'Dame un chiste.' }
      ]
    })
    await ctx.reply(completion.choices[0]?.message?.content?.trim() || 'Se me olvidó el chiste 💀')
  } catch (e) {
    await ctx.reply('❌ Sin chiste hoy. Groq me dijo que no.')
  }
})

bot.command('fact', async (ctx) => {
  await ctx.replyWithChatAction('typing')
  try {
    const completion = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      temperature: 0.9,
      max_tokens: 200,
      messages: [
        { role: 'system', content: 'Generás UN dato curioso poco conocido, verdadero, interesante. Sin intro. Máximo 3 oraciones. En español.' },
        { role: 'user', content: 'Dame un dato curioso.' }
      ]
    })
    await ctx.reply(`💡 ${completion.choices[0]?.message?.content?.trim()}`)
  } catch {
    await ctx.reply('❌ No pude pensar en un dato curioso 💀')
  }
})

bot.command('reset', async (ctx) => {
  userMemory.delete(ctx.from.id)
  await ctx.reply('🧹 Tu historial conmigo fue borrado. Empezamos de cero.')
})

// ── Responder a mensajes "naturales" en privado (sin comando) ──
// En grupos solo responde si hace ping al bot o reply a sus mensajes.
bot.on('message:text', async (ctx) => {
  const text = ctx.message.text
  // Ignorar si arranca con / (es comando no reconocido)
  if (text.startsWith('/')) return

  const isPrivate = ctx.chat.type === 'private'
  const isReplyToBot = ctx.message.reply_to_message?.from?.is_bot
  const mentionsBot = text.toLowerCase().includes('botsito') || text.toLowerCase().includes('bot')

  if (!isPrivate && !isReplyToBot && !mentionsBot) return

  await ctx.replyWithChatAction('typing')
  try {
    const userId = ctx.from.id
    pushMemory(userId, 'user', text)
    const history = userMemory.get(userId) || []
    const completion = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      temperature: 0.85,
      max_tokens: 350,
      messages: [
        {
          role: 'system',
          content: `Eres Botsito V4, bot colombiano sarcástico, con humor negro pero amigable. Directo, conciso, sin formalidades. Máximo 3 oraciones. Si te preguntan algo técnico, contestás bien. Si es chistoso, seguís el juego.`,
        },
        ...history,
      ],
    })
    const reply = completion.choices[0]?.message?.content?.trim() || '🤔'
    pushMemory(userId, 'assistant', reply)
    await ctx.reply(reply, { reply_parameters: { message_id: ctx.message.message_id } })
  } catch (e) {
    console.log('Error mensaje natural:', e.message)
  }
})

// ── Manejo de errores ──
bot.catch((err) => {
  const ctx = err.ctx
  console.log(`Error en update ${ctx.update.update_id}:`)
  const e = err.error
  if (e instanceof GrammyError) {
    console.log('Error de Telegram:', e.description)
  } else if (e instanceof HttpError) {
    console.log('Error de red:', e)
  } else {
    console.log('Otro error:', e)
  }
})

// ── Arrancar ──
console.log('🚀 Iniciando Botsito V4 — Telegram Edition...')
bot.start({
  onStart: (info) => {
    console.log(`✅ Bot @${info.username} conectado a Telegram`)
    console.log(`📱 Mandale /start desde Telegram para empezar`)
  },
})

// Graceful shutdown
process.once('SIGINT', () => bot.stop())
process.once('SIGTERM', () => bot.stop())
