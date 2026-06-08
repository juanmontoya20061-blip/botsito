// ============================================================
// DETECTOR DE INTENCIÓN — para mensajes con `!`
// Heurística por palabras clave. SOLO devuelve comandos que existen
// en KNOWN_COMMANDS (importado en index.js, validado antes de mostrar).
// ============================================================

function detectCommandIntent(text, knownCommands) {
  const t = String(text).toLowerCase().trim()

  // SKIP heurísticas si el mensaje parece una pregunta directa a la IA
  // (preguntas, conversación, no intent de comando)
  // EXCEPCIÓN: si después de "que/cómo" viene un verbo de play, NO skipear
  //   (ej: "que me descargues la canción de X" → SÍ es pedido de play)
  const isPlayConversational = /\b(?:desc[aá]rgu?(?:es|ame|enme)|baj(?:es|ame)|pong(?:as|ame)|toque|reproduzca|busque|consigu?(?:es|ame|en)|m[aá]nd(?:es|ame)|env[ií]e(?:s|me)?)\s+/i.test(t)
  if (/^(qu[eé]|qui[eé]n|d[oó]nde|cu[aá]ndo|c[oó]mo|por\s*qu[eé]|cu[aá]l|cu[aá]nto|sab[eé]s|conoces|opinas|piensas|crees|recuerdas|hola|hey|oye|ey|buenos|buenas|gracias|saludos|chao|adi[oó]s|si|no|tal\s*vez|quiz[aá]s|claro|obvio|ok|listo|dale|exacto|en\s*serio|jajaja?|jeje|xd|lol)\b/i.test(t) && !isPlayConversational) {
    return null
  }
  // SKIP si parece chat casual (interjecciones, saludos, expresiones)
  if (/^(ah|eh|oh|uy|ay|mmm|jum|ja|wow|guau|que\s*bien|que\s*mal|wtf|omg|nada|no\s*s[eé]|ni\s*idea)/i.test(t)) {
    return null
  }

  // Si el usuario escribe directamente "play bad bunny" o "imagen un gato",
  // detectarlo como intención de comando directo
  const firstWord = t.split(/\s+/)[0]
  if (knownCommands && knownCommands instanceof Set && knownCommands.has(firstWord)) {
    const rest = t.slice(firstWord.length).trim()
    return { command: firstWord, args: rest.slice(0, 200) }
  }

  // ── MÚSICA / PLAY ──
  // Limpieza de "ruido conversacional" para extraer solo el nombre real de la canción.
  // Quita insultos cariñosos al inicio, frases parásitas, modificadores extra.
  function cleanSongQuery(raw) {
    let s = String(raw).trim()
    // Quitar prefijos conversacionales/frases parásitas
    s = s.replace(/^(?:que\s+me\s+(?:descargues|bajes|pongas|consigas|busques|reproduzcas|toques|mandes|env[ií]es)\s+)/i, '')
    s = s.replace(/^(?:la\s+canci[oó]n|el\s+tema|el\s+audio|la\s+m[uú]sica)\s+/i, '')
    s = s.replace(/^(?:que\s+se\s+llama|llamada|titulada|del?\s+nombre)\s+/i, '')
    s = s.replace(/^(?:de\s+nombre|que\s+dice|donde\s+dice)\s+/i, '')
    s = s.replace(/^(?:una|un)\s+(?:canci[oó]n|tema|audio)\s+/i, '')
    // Quitar coletillas al final
    s = s.replace(/\s+(?:por\s+favor|porfa|please|ya|ahora|ahorita|ahorrita|ahora\s+mismo|de\s+una|por\s+fa)\.?$/i, '')
    s = s.replace(/\s+(?:gracias|bro|parcero|parce|chamo|wey|guey)\.?$/i, '')
    // Limpiar puntuación y espacios
    s = s.replace(/\s{2,}/g, ' ').replace(/^[,;.\s]+|[,;.\s!?¡¿]+$/g, '').trim()
    return s
  }

  // Verbos triggers de play (con y sin tilde)
  const PLAY_VERBS = '(?:desc[aá]rgame|desc[aá]rgales|desc[aá]rganos|desc[aá]rga|descargues|baj[aá]me|baja|bajes|p[oó]nme|p[oó]n|pongas|toca|toque|reproduce|reproduzcas|reproduzca|busca|busques|quiero|necesito|d[eé]jame|d[ií]me|consigues|conseguir|cons[ií]gueme|m[aá]ndame|env[ií]ame)'

  // Lista expandida de palabras que indican intención musical
  const HAS_MUSIC_WORD = /(canci[oó]n|m[uú]sica|tema|reggaeton|bachata|pop|rock|trap|salsa|cumbia|merengue|vallenato|audio|reggae|bolero|cumbia|ranchera|rancher[aá]|cl[aá]sico|cl[aá]sica)/i.test(t)

  // Caso 1: "X de Y" en frases conversacionales — "que me descargues la canción que se llama X de Y"
  let m = t.match(new RegExp(`${PLAY_VERBS}(?:[^.]*?(?:llama|llamada|titulada|nombre|titulado))?\\s+(.+?)\\s+de\\s+([\\wáéíóúñü\\s.&'"-]+?)[?¿!¡.]?$`, 'i'))
  if (m && HAS_MUSIC_WORD) {
    const song = cleanSongQuery(m[1])
    const artist = cleanSongQuery(m[2])
    if (song && artist && song.length > 1 && artist.length > 1) {
      return { command: 'play', args: `${song} ${artist}`.slice(0, 100) }
    }
  }

  // Caso 1b: "verbo X de Y" SIN necesidad de palabra de música (más relajado)
  // — "reproduce despacito de luis fonsi", "pon shape of you de ed sheeran"
  m = t.match(new RegExp(`^!?\\s*${PLAY_VERBS}\\s+(?:la\\s+canci[oó]n\\s+|el\\s+tema\\s+|el\\s+audio\\s+|la\\s+m[uú]sica\\s+)?(?:que\\s+se\\s+llama\\s+|llamada\\s+|titulada\\s+)?(.+?)\\s+de\\s+([\\wáéíóúñü\\s.&'"-]+?)[?¿!¡.]?$`, 'i'))
  if (m) {
    const song = cleanSongQuery(m[1])
    const artist = cleanSongQuery(m[2])
    if (song && artist && song.length >= 2 && artist.length >= 2) {
      return { command: 'play', args: `${song} ${artist}`.slice(0, 100) }
    }
  }

  // Caso 2: forma original "(verbo) (la canción)? de? X"
  m = t.match(new RegExp(`${PLAY_VERBS}\\s+(la\\s+)?(canci[oó]n\\s+|m[uú]sica\\s+|el\\s+tema\\s+|el\\s+audio\\s+)?(de\\s+)?(.+)`, 'i'))
  if (m && HAS_MUSIC_WORD) {
    const arg = cleanSongQuery(m[4].replace(/\b(canci[oó]n|m[uú]sica|tema|audio)\b/g, '').trim())
    if (arg && arg.length > 1) return { command: 'play', args: arg.slice(0, 100) }
  }

  // Caso 3: "descargar X" sin palabra de música explícita
  if (/^(descargar|desc[aá]rgame|baj[aá]me|baja)\s+/.test(t) && t.length > 12) {
    const arg = cleanSongQuery(t.replace(/^(descargar|desc[aá]rgame|baj[aá]me|baja)\s+/, '').trim())
    if (arg && arg.length > 1) return { command: 'play', args: arg.slice(0, 100) }
  }

  // ── IMAGEN ──
  m = t.match(/(genera|hazme|hace|crea|dame|quiero|dibuja|p[uo]ntame)\s+una?\s+(imagen|foto|dibujo|render|ilustraci[oó]n)\s+(de\s+)?(.+)/i)
  if (m) return { command: 'imagen', args: m[4].trim().slice(0, 200) }

  // ── STICKER PROFILE ──
  m = t.match(/(haz|genera|crea|convi[ée]rteme|quiero)\s+(un\s+)?sticker\s+(de\s+)?(la\s+)?(foto|perfil|pp|imagen)\s+de\s+(.+)/i)
  if (m) return { command: 'sticker', args: '' }

  // ── ROAST ──
  m = t.match(/(roastea|destruy[ée]|tira|burla|destr[uú]ye|insulta)\s+a\s+(.+)/i)
  if (m) return { command: 'roast', args: '' }

  // ── DEEPROAST nuclear ──
  if (/deeproast|roast\s+nuclear|destruy[ée]\s+a/i.test(t) && /nuclear/.test(t)) {
    return { command: 'deeproast', args: 'nuclear' }
  }

  // ── ROAST BATTLE ──
  if (/(pelea|batalla|roast\s*battle)\s+entre/i.test(t)) return { command: 'roastbattle', args: '' }

  // ── SHIP ──
  if (/(ship[ea]?|empareja|junta)\s+a/i.test(t)) return { command: 'ship', args: '' }

  // ── RESUMEN ──
  m = t.match(/(resume|res[uú]meme|qu[eé]\s+pas[oó])\s+(el\s+grupo|esto|la\s+conversaci[oó]n|el\s+chat)?(\s+de\s+las\s+[uú]ltimas\s+(\d+)\s*h)?/i)
  if (m) return { command: 'resumen', args: m[4] ? `${m[4]}h` : '' }

  // ── STATS ──
  if (/(stats|estad[ií]sticas|datos)\s+(del\s+)?(grupo|chat)/i.test(t)) return { command: 'stats', args: '' }

  // ── JUEGOS ──
  if (/(jugar|hacer|hagamos|haz|hazme|empieza|comencemos)\s+(una?\s+)?trivia/i.test(t)) return { command: 'trivia', args: '' }
  if (/(jugar|hacer|hagamos|haz|hazme|empieza)\s+(al\s+)?ahorcado/i.test(t)) return { command: 'ahorcado', args: '' }
  if (/(jugar|haz|hagamos)\s+(al\s+)?ppt|piedra\s+papel\s+tijera/i.test(t)) return { command: 'ppt', args: '' }
  if (/(jugar|haz|hagamos)\s+(al\s+)?adivina/i.test(t) && t.length < 40) return { command: 'adivina', args: '' }

  // ── MISIÓN ──
  if (/dame\s+(una\s+)?misi[oó]n|misi[oó]n\s+del\s+d[ií]a/i.test(t)) return { command: 'mision', args: '' }

  // ── FACT / CHISTE / CONSEJO ──
  if (/dame\s+un\s+(dato|fact|curiosidad)/i.test(t)) return { command: 'fact', args: '' }
  if (/cu[eé]ntame\s+un\s+chiste|dame\s+un\s+chiste/i.test(t)) return { command: 'chiste', args: '' }
  if (/dame\s+un\s+consejo/i.test(t)) return { command: 'consejo', args: '' }

  // ── PERFIL / KARMA ──
  if (/(mu[eé]strame|ver|d[ií]me)\s+(mi\s+)?(perfil|karma)/i.test(t)) {
    return { command: /karma/.test(t) ? 'karma' : 'perfil', args: '' }
  }

  // ── HORÓSCOPO ──
  m = t.match(/hor[oó]scopo\s+(de\s+)?(aries|tauro|g[eé]minis|c[aá]ncer|leo|virgo|libra|escorpio|sagitario|capricornio|acuario|piscis)/i)
  if (m) return { command: 'horoscopo', args: m[2] }

  // ── MENU ──
  if (/qu[eé]\s+(comandos|puedes|haces)|ay[uú]dame|c[oó]mo\s+(funcionas|usas)/i.test(t)) {
    return { command: 'menu', args: '' }
  }

  return null
}

/**
 * Filtra una intent contra el set de comandos conocidos.
 * Si el comando no existe, devuelve null para que el bot no lo sugiera.
 */
function validateIntent(intent, knownCommandsSet) {
  if (!intent || !intent.command) return null
  if (!knownCommandsSet || !(knownCommandsSet instanceof Set)) return intent
  if (!knownCommandsSet.has(intent.command)) return null
  return intent
}

module.exports = { detectCommandIntent, validateIntent }
