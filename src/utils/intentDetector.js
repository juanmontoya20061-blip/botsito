// ============================================================
// DETECTOR DE INTENCIÓN — para mensajes con `!`
// Heurística por palabras clave. Si reconoce un patrón claro,
// devuelve { command, args }. Si no, devuelve null.
// ============================================================

function detectCommandIntent(text) {
  const t = String(text).toLowerCase().trim()
  // Imagen
  let m = t.match(/(genera|hazme|hace|crea|dame|quiero)\s+una?\s+(imagen|foto|dibujo|render)\s+(de\s+)?(.+)/i)
  if (m) return { command: 'imagen', args: m[4].trim().slice(0, 200) }
  // Sticker desde foto de perfil
  m = t.match(/(haz|genera|crea|conviérteme|conviérteme|quiero)\s+(un\s+)?sticker\s+(de\s+)?(la\s+)?(foto|perfil|pp|imagen)\s+de\s+(.+)/i)
  if (m) return { command: 'sticker', args: '' }
  // Roast
  m = t.match(/(roastea|destruy[ée]|tira|burla|destrúye|insulta)\s+a\s+(.+)/i)
  if (m) return { command: 'roast', args: '' }
  // Deeproast
  m = t.match(/(deeproast|roast\s+nuclear|destruy[ée]\s+a)\s+(.+)/i)
  if (m && /nuclear/.test(t)) return { command: 'deeproast', args: 'nuclear' }
  // Música
  m = t.match(/(pon|toca|reproduce|busca|p[uo]nme)\s+(la\s+canci[oó]n\s+|música\s+|el\s+tema\s+)?(de\s+)?(.+)/i)
  if (m && /(canci[oó]n|música|musica|tema|reggaeton|bachata|pop|rock|trap|salsa)/.test(t)) {
    return { command: 'play', args: m[4].replace(/\b(canci[oó]n|música|musica|tema)\b/g,'').trim().slice(0, 100) }
  }
  // Roast battle
  m = t.match(/(pelea|batalla|roast\s*battle)\s+entre/i)
  if (m) return { command: 'roastbattle', args: '' }
  // Ship
  m = t.match(/(ship[ea]?|empareja|junta)\s+a/i)
  if (m) return { command: 'ship', args: '' }
  // Resumen
  m = t.match(/(resume|res[uú]meme|qu[eé]\s+pas[oó])\s+(el\s+grupo|esto|la\s+conversaci[oó]n|el\s+chat)?(\s+de\s+las\s+[uú]ltimas\s+(\d+)\s*h)?/i)
  if (m) return { command: 'resumen', args: m[4] ? `${m[4]}h` : '' }
  // Stats
  m = t.match(/(stats|estad[ií]sticas|datos)\s+(del\s+)?(grupo|chat)/i)
  if (m) return { command: 'stats', args: '' }
  // Trivia / juegos
  if (/jugar\s+trivia|haz\s+trivia|trivia/i.test(t)) return { command: 'trivia', args: '' }
  if (/jugar\s+ahorcado|ahorcado/i.test(t)) return { command: 'ahorcado', args: '' }
  if (/jugar\s+ppt|piedra\s+papel\s+tijera/i.test(t)) return { command: 'ppt', args: '' }
  // Misión
  if (/dame\s+(una\s+)?misi[oó]n|misi[oó]n\s+del\s+d[ií]a/i.test(t)) return { command: 'mision', args: '' }
  return null
}

module.exports = { detectCommandIntent }
