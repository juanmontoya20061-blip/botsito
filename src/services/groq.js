// ============================================================
// GROQ SERVICE
// Cliente Groq centralizado + helpers comunes.
// El bot importa esto en vez de instanciar Groq directamente.
// ============================================================

const Groq = require('groq-sdk')

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY })

// Modelo principal — Llama 4 Maverick (más avanzado disponible en Groq free tier)
const DEFAULT_MODEL = 'meta-llama/llama-4-maverick-17b-128e-instruct'

// Modelos de fallback cuando el principal se agota (rate limit 429).
// Cada modelo tiene contador de tokens INDEPENDIENTE en Groq, así que si uno
// se agota, los otros siguen funcionando.
//
// Ordenados de más capaz a más liviano:
//   - llama-4-maverick: el más nuevo y capaz (17B con 128 expertos)
//   - llama-4-scout: nuevo y rápido (multimodal, 16 expertos)
//   - llama-3.3-70b: balance velocidad/calidad
//   - deepseek-r1-distill-70b: reasoning destilado
//   - llama-3.1-8b-instant: súper rápido para fallback masivo
//   - gemma2-9b: Google fallback
const FALLBACK_MODELS = [
  'meta-llama/llama-4-maverick-17b-128e-instruct',  // principal (más capaz)
  'meta-llama/llama-4-scout-17b-16e-instruct',      // segundo (rápido y bueno)
  'llama-3.3-70b-versatile',                         // sólido
  'deepseek-r1-distill-llama-70b',                   // reasoning
  'llama-3.1-8b-instant',                            // rápido, ligero
  'gemma2-9b-it',                                    // Google fallback
]

/**
 * Intenta una completion en orden con varios modelos. Si un modelo da 429
 * (rate limit), prueba el siguiente. Si TODOS fallan, lanza el último error.
 *
 * Acepta cualquier opción de chat.completions.create (messages, max_tokens, etc).
 * Si no se pasa `model`, se usa la cascada FALLBACK_MODELS.
 */
async function chatWithFallback(opts = {}) {
  const { model, models: customModels, ...rest } = opts
  // Si pasaron un modelo específico, ese va primero
  const tryList = customModels?.length
    ? customModels
    : (model ? [model, ...FALLBACK_MODELS.filter(m => m !== model)] : FALLBACK_MODELS)

  let lastErr = null
  for (const m of tryList) {
    try {
      const res = await groq.chat.completions.create({ ...rest, model: m })
      if (m !== tryList[0]) {
        console.log(`✅ Groq fallback exitoso con modelo: ${m}`)
      }
      return res
    } catch (e) {
      lastErr = e
      const msg = String(e?.message || '')
      // Solo intentar el siguiente modelo si es rate limit o capacidad
      const isRetryable = e?.status === 429 || msg.includes('rate_limit') || msg.includes('429') || msg.includes('over capacity') || msg.includes('overloaded')
      if (!isRetryable) {
        // Error no retryable (validación, etc), no probar otros modelos
        throw e
      }
      console.log(`⚠️ Modelo ${m} agotado/limitado, probando siguiente...`)
    }
  }
  throw lastErr || new Error('Todos los modelos Groq fallaron')
}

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
  FALLBACK_MODELS,
  complete,
  chatWithFallback,
  transcribeAudio,
}
