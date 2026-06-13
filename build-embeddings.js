#!/usr/bin/env node
/**
 * Genera embeddings para los 6 libros usando Mistral.
 * Output: _embeddings.json con { chunks: [{ book, idx, text, embedding }] }
 *
 * Uso: node build-embeddings.js
 */
require('dotenv').config()
const fs = require('fs')
const axios = require('axios')

const MISTRAL_KEY = process.env.MISTRAL_API_KEY
if (!MISTRAL_KEY) { console.error('Falta MISTRAL_API_KEY en .env'); process.exit(1) }

// Configuración de chunks
const CHUNK_WORDS = 350      // palabras por chunk
const CHUNK_OVERLAP = 60     // palabras de solape
const BATCH_SIZE = 32        // chunks por request

const BOOK_TITLES = {
  libro_sigma: 'SIGMA',
  lecciones_120: '120 Lecciones',
  biblia_seduccion: 'La Biblia de la Seducción',
  shittests_110: '110 Shit Tests',
  psicologia_social: 'Psicología Social',
  manipulacion_oscura: 'Manipulación Oscura',
}

function chunkText(text, words = CHUNK_WORDS, overlap = CHUNK_OVERLAP) {
  // Normalizar espacios y limpiar caracteres raros
  const clean = text.replace(/­/g, '').replace(/\s+/g, ' ').trim()
  const tokens = clean.split(' ')
  const chunks = []
  let i = 0
  while (i < tokens.length) {
    const slice = tokens.slice(i, i + words).join(' ').trim()
    if (slice.length > 50) chunks.push(slice)
    i += (words - overlap)
  }
  return chunks
}

async function embedBatch(inputs) {
  const r = await axios.post(
    'https://api.mistral.ai/v1/embeddings',
    { model: 'mistral-embed', input: inputs },
    { headers: { Authorization: `Bearer ${MISTRAL_KEY}`, 'Content-Type': 'application/json' }, timeout: 60000 }
  )
  return r.data.data.map(d => d.embedding)
}

async function main() {
  const data = JSON.parse(fs.readFileSync('_extracted_pdfs.json', 'utf8'))
  const allChunks = []

  for (const [bookKey, text] of Object.entries(data)) {
    const title = BOOK_TITLES[bookKey] || bookKey
    console.log(`📖 Procesando ${title} (${text.length} chars)...`)
    const chunks = chunkText(text)
    console.log(`   → ${chunks.length} chunks`)
    chunks.forEach((c, idx) => allChunks.push({ book: bookKey, title, idx, text: c, embedding: null }))
  }

  console.log(`\n🚀 Total chunks: ${allChunks.length}`)
  console.log(`💰 Tokens estimados: ${allChunks.length * 450} (cada chunk ~450 tokens)`)
  console.log(`\nGenerando embeddings...`)

  let processed = 0
  let totalTokens = 0
  for (let i = 0; i < allChunks.length; i += BATCH_SIZE) {
    const batch = allChunks.slice(i, i + BATCH_SIZE)
    const inputs = batch.map(c => c.text)
    let retries = 0
    while (retries < 5) {
      try {
        const embeddings = await embedBatch(inputs)
        batch.forEach((c, j) => c.embedding = embeddings[j])
        processed += batch.length
        process.stdout.write(`\r   ${processed}/${allChunks.length}  (${Math.round(processed/allChunks.length*100)}%)`)
        await new Promise(r => setTimeout(r, 200))  // throttle
        break
      } catch (e) {
        retries++
        const status = e.response?.status
        if (status === 429) {
          console.log(`\n   429 rate-limit, esperando 10s... (intento ${retries})`)
          await new Promise(r => setTimeout(r, 10000))
        } else {
          console.error(`\n   Error batch ${i}: ${status} ${e.response?.data?.message || e.message}`)
          if (retries === 4) throw e
          await new Promise(r => setTimeout(r, 3000))
        }
      }
    }
  }

  console.log('\n\n💾 Guardando _embeddings.json...')
  // Guardamos con embeddings como Float32Array codificado base64 para reducir tamaño
  const out = {
    model: 'mistral-embed',
    dim: 1024,
    created: new Date().toISOString(),
    chunks: allChunks.map(c => ({
      book: c.book,
      title: c.title,
      idx: c.idx,
      text: c.text,
      // Embedding codificado: usamos Float32 → Buffer → base64 para ahorrar ~50% vs JSON array
      e: Buffer.from(new Float32Array(c.embedding).buffer).toString('base64'),
    })),
  }
  fs.writeFileSync('_embeddings.json', JSON.stringify(out))
  const size = (fs.statSync('_embeddings.json').size / 1024 / 1024).toFixed(2)
  console.log(`✅ Listo. ${allChunks.length} chunks. Archivo: ${size} MB`)
}

main().catch(e => { console.error('FATAL:', e.message); process.exit(1) })
