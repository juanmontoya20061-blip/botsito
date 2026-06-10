// ============================================================
// RAG SIMPLE (sin vectores, sin API extra)
// ============================================================
// Implementación de Q&A sobre documentos largos usando:
//   - Chunking inteligente (preserva oraciones y párrafos)
//   - Búsqueda BM25 (best-match-25) para encontrar chunks relevantes
//   - Top K chunks → LLM con la pregunta
//
// No requiere embeddings ni APIs adicionales. Suficiente para la mayoría
// de PDFs (contratos, manuales, libros, papers). Para semántica profunda
// se podría agregar Gemini embeddings + pgvector en el futuro.
// ============================================================

const SPANISH_STOPWORDS = new Set([
  'el','la','los','las','un','una','unos','unas','de','del','al','a','en','y','o','u',
  'que','es','son','soy','eres','fue','ser','con','por','para','se','si','no','sí',
  'me','te','le','les','lo','su','sus','mi','mis','tu','tus','este','esta','estos',
  'estas','ese','esa','esos','esas','muy','mas','más','menos','solo','sólo','también',
  'tambien','siempre','nunca','ya','aun','aún','pero','aunque','porque','como','cuando',
  'donde','quien','cual','cuanto','del','al','va','vas','van','voy','vamos','han','has',
  'he','hemos','hay','está','están','estoy','estamos','tiene','tienes','tienen','tengo',
  'desde','hasta','sobre','entre','contra','bajo','tras','según','durante','mediante',
  'esto','eso','aquello','algo','nada','alguien','nadie','todo','todos','toda','todas',
  'the','of','to','and','a','in','is','it','you','that','he','was','for','on','are',
  'with','as','i','his','they','be','at','one','have','this','from','or','had','by',
  'not','but','what','some','we','can','out','other','were','all','there','when','up',
])

function tokenize(text) {
  if (!text) return []
  return String(text)
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')  // quitar acentos
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 3 && !SPANISH_STOPWORDS.has(t))
}

/**
 * Divide un texto largo en chunks preservando oraciones.
 * Cada chunk tiene ~maxWords palabras con overlap de overlapWords.
 *
 * @param {string} text         Texto completo
 * @param {object} opts
 * @param {number} [opts.maxWords=350]    palabras máx por chunk
 * @param {number} [opts.overlapWords=50]  overlap entre chunks
 * @param {number} [opts.pageNum]          número de página (si viene de PDF)
 * @returns {Array<{text: string, pageNum: number|null}>}
 */
function chunkText(text, opts = {}) {
  const maxWords = opts.maxWords || 350
  const overlapWords = opts.overlapWords || 50
  const pageNum = opts.pageNum ?? null
  if (!text) return []

  // Partir en oraciones (.!?¡¿ + saltos de línea dobles)
  const sentences = String(text)
    .replace(/\r\n/g, '\n')
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map(s => s.trim())
    .filter(Boolean)

  const chunks = []
  let current = []
  let currentWords = 0

  for (const sent of sentences) {
    const wordCount = sent.split(/\s+/).length
    if (currentWords + wordCount > maxWords && current.length > 0) {
      // cerrar chunk
      chunks.push({ text: current.join(' '), pageNum })
      // overlap: dejar las últimas N palabras como inicio del siguiente
      const carryWords = []
      let carry = 0
      for (let i = current.length - 1; i >= 0 && carry < overlapWords; i--) {
        const w = current[i].split(/\s+/).length
        carryWords.unshift(current[i])
        carry += w
      }
      current = carryWords
      currentWords = carry
    }
    current.push(sent)
    currentWords += wordCount
  }
  if (current.length > 0) chunks.push({ text: current.join(' '), pageNum })
  return chunks
}

/**
 * Implementación simple de BM25 sobre chunks.
 * Devuelve top-K chunks ordenados por score.
 */
function bm25Search(chunks, query, k = 5) {
  if (!chunks?.length || !query) return []
  const queryTerms = tokenize(query)
  if (!queryTerms.length) return chunks.slice(0, k).map((c, i) => ({ ...c, score: 0, rank: i }))

  // Pre-tokenizar chunks
  const docs = chunks.map(c => tokenize(c.text || ''))
  const N = docs.length
  const avgLen = docs.reduce((s, d) => s + d.length, 0) / Math.max(N, 1)
  const k1 = 1.5
  const b = 0.75

  // doc frequency
  const df = new Map()
  for (const doc of docs) {
    const uniq = new Set(doc)
    for (const t of uniq) df.set(t, (df.get(t) || 0) + 1)
  }

  const scores = docs.map((doc, idx) => {
    const tfMap = new Map()
    for (const t of doc) tfMap.set(t, (tfMap.get(t) || 0) + 1)
    const docLen = doc.length || 1
    let score = 0
    for (const qt of queryTerms) {
      const dfQ = df.get(qt) || 0
      if (dfQ === 0) continue
      const idf = Math.log(1 + (N - dfQ + 0.5) / (dfQ + 0.5))
      const tf = tfMap.get(qt) || 0
      if (tf === 0) continue
      const norm = tf * (k1 + 1) / (tf + k1 * (1 - b + b * docLen / avgLen))
      score += idf * norm
    }
    return { idx, score }
  })

  scores.sort((a, b) => b.score - a.score)
  return scores.slice(0, k)
    .filter(s => s.score > 0)
    .map(s => ({ ...chunks[s.idx], score: s.score }))
}

/**
 * Arma el prompt RAG con chunks recuperados y la pregunta.
 */
function buildRagPrompt(query, retrievedChunks, docTitle) {
  const ctx = retrievedChunks.map((c, i) => {
    const pageInfo = c.pageNum != null ? ` (pág ${c.pageNum})` : ''
    return `[FRAGMENTO ${i + 1}${pageInfo}]\n${c.text}`
  }).join('\n\n')

  const systemMsg = `Eres un asistente experto en analizar documentos. Te dieron fragmentos de un documento titulado "${docTitle || 'sin título'}" y una pregunta. Tu trabajo:

1. Lee los fragmentos
2. Responde la pregunta SOLO con info que esté en los fragmentos
3. CITA el número de fragmento o página cuando uses info (ej: "según el fragmento 2 (pág 5)...")
4. Si la información NO está en los fragmentos, di explícitamente: "No encontré esa información en el documento."
5. NUNCA inventes datos
6. Sé conciso pero completo. Máximo 6 párrafos.
7. Responde en español natural y claro.`

  const userMsg = `Fragmentos del documento:

${ctx}

Pregunta: ${query}

Responde citando los fragmentos donde corresponda.`

  return { system: systemMsg, user: userMsg }
}

module.exports = {
  tokenize,
  chunkText,
  bm25Search,
  buildRagPrompt,
}
