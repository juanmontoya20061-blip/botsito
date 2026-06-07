// ============================================================
// ELEVENLABS — Clonación de voz
// Se activa solo si existe ELEVENLABS_API_KEY en .env
// Si no, cualquier llamada devuelve null y el bot cae a TTS normal.
//
// Uso esperado (cuando esté configurado):
//   const { isEnabled, generateSpeech, cloneVoiceFromSamples } = require('./src/voice/elevenlabs')
//   if (isEnabled()) {
//     const audioBuffer = await generateSpeech(text, voiceId)
//   }
// ============================================================

const axios = require('axios')

const API_KEY = process.env.ELEVENLABS_API_KEY || ''
const BASE = 'https://api.elevenlabs.io/v1'

function isEnabled() {
  return !!API_KEY
}

/**
 * Genera audio TTS con una voz pre-existente (o clonada).
 * @param {string} text - texto a hablar
 * @param {string} voiceId - voiceId de ElevenLabs (default: Rachel)
 * @returns {Promise<Buffer|null>}
 */
async function generateSpeech(text, voiceId = '21m00Tcm4TlvDq8ikWAM') {
  if (!isEnabled()) return null
  try {
    const res = await axios.post(
      `${BASE}/text-to-speech/${voiceId}`,
      {
        text,
        model_id: 'eleven_multilingual_v2',
        voice_settings: { stability: 0.5, similarity_boost: 0.75 },
      },
      {
        headers: {
          'xi-api-key': API_KEY,
          'Content-Type': 'application/json',
          'Accept': 'audio/mpeg',
        },
        responseType: 'arraybuffer',
        timeout: 30_000,
      }
    )
    return Buffer.from(res.data)
  } catch (e) {
    console.log('ElevenLabs TTS error:', e.response?.status, e.message)
    return null
  }
}

/**
 * Clona una voz a partir de samples (buffers de audio).
 * Crea una voz nueva en tu cuenta y devuelve el voiceId.
 * @param {string} name - nombre para la voz clonada
 * @param {Array<{buffer: Buffer, filename: string}>} samples - audios del usuario
 * @returns {Promise<string|null>} voiceId si funciona, null si falla
 */
async function cloneVoiceFromSamples(name, samples = []) {
  if (!isEnabled()) return null
  if (!samples.length) return null
  try {
    const FormData = require('form-data')
    const form = new FormData()
    form.append('name', name)
    form.append('description', `Voz clonada por Botsito desde ${samples.length} audios`)
    for (const s of samples) {
      form.append('files', s.buffer, { filename: s.filename || 'sample.ogg' })
    }
    const res = await axios.post(`${BASE}/voices/add`, form, {
      headers: { ...form.getHeaders(), 'xi-api-key': API_KEY },
      timeout: 60_000,
    })
    return res.data?.voice_id || null
  } catch (e) {
    console.log('ElevenLabs clone error:', e.response?.status, e.message)
    return null
  }
}

/**
 * Lista voces disponibles (incluye las clonadas).
 */
async function listVoices() {
  if (!isEnabled()) return []
  try {
    const res = await axios.get(`${BASE}/voices`, {
      headers: { 'xi-api-key': API_KEY },
      timeout: 10_000,
    })
    return res.data?.voices || []
  } catch (e) {
    console.log('ElevenLabs list voices error:', e.message)
    return []
  }
}

/**
 * Borra una voz clonada.
 */
async function deleteVoice(voiceId) {
  if (!isEnabled()) return false
  try {
    await axios.delete(`${BASE}/voices/${voiceId}`, {
      headers: { 'xi-api-key': API_KEY },
      timeout: 10_000,
    })
    return true
  } catch (e) {
    console.log('ElevenLabs delete voice error:', e.message)
    return false
  }
}

module.exports = {
  isEnabled,
  generateSpeech,
  cloneVoiceFromSamples,
  listVoices,
  deleteVoice,
}
