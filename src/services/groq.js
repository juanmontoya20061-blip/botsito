// ============================================================
// GROQ SERVICE
// Cliente Groq centralizado + helpers comunes.
// El bot importa esto en vez de instanciar Groq directamente.
// ============================================================

const Groq = require('groq-sdk')

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY })

const DEFAULT_MODEL = 'llama-3.3-70b-versatile'

/**
 * Llamada simple a chat completions con defaults razonables.
 * Devuelve el texto o '' si falla.
 */
async function complete({
  system,
  user,
  model = DEFAULT_MODEL,
  max_tokens = 500,
  temperature = 0.85,
} = {}) {
  try {
    const res = await groq.chat.completions.create({
      model,
      max_tokens,
      temperature,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    })
    return res.choices?.[0]?.message?.content?.trim() || ''
  } catch (e) {
    console.log('Groq complete error:', e.message)
    return ''
  }
}

/**
 * Transcribe audio a texto con whisper-large-v3.
 * @param {Buffer} audioBuffer
 * @param {string} mime
 * @returns {Promise<string>}
 */
async function transcribeAudio(audioBuffer, mime = 'audio/ogg') {
  try {
    const { File } = require('node:buffer')
    const file = new File([audioBuffer], 'audio.ogg', { type: mime })
    const res = await groq.audio.transcriptions.create({
      file,
      model: 'whisper-large-v3',
      language: 'es',
    })
    return res?.text || ''
  } catch (e) {
    console.log('Groq transcribe error:', e.message)
    return ''
  }
}

module.exports = {
  groq,
  DEFAULT_MODEL,
  complete,
  transcribeAudio,
}
