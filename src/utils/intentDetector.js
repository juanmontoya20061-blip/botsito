// ============================================================
// DETECTOR DE INTENCIÓN — para mensajes con `!`
// Heurística por palabras clave. SOLO devuelve comandos que existen
// en KNOWN_COMMANDS (importado en index.js, validado antes de mostrar).
// ============================================================

function detectCommandIntent(text, knownCommands) {
  const t = String(text).toLowerCase().trim()

  // SKIP heurísticas si el mensaje parece una pregunta directa a la IA
  // (preguntas, conversación, no intent de comando)
  if (/^(qu[eé]|qui[eé]n|d[oó]nde|cu[aá]ndo|c[oó]mo|por\s*qu[eé]|cu[aá]l|cu[aá]nto|sab[eé]s|conoces|opinas|piensas|crees|recuerdas|hola|hey|oye|ey|buenos|buenas|gracias|saludos|chao|adi[oó]s|si|no|tal\s*vez|quiz[aá]s|claro|obvio|ok|listo|dale|exacto|en\s*serio|jajaja?|jeje|xd|lol)\b/i.test(t)) {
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
  // descargar, bajar, poner, tocar canción/música
  let m = t.match(/(descarga|descargame|baja|bajame|pon|ponme|toca|reproduce|busca|quiero)\s+(la\s+)?(canci[oó]n\s+|m[uú]sica\s+|el\s+tema\s+|el\s+audio\s+)?(de\s+)?(.+)/i)
  if (m && /(canci[oó]n|m[uú]sica|tema|reggaeton|bachata|pop|rock|trap|salsa|cumbia|merengue|vallenato|audio)/.test(t)) {
    const arg = m[5].replace(/\b(canci[oó]n|m[uú]sica|tema|audio)\b/g, '').trim()
    return { command: 'play', args: arg.slice(0, 100) }
  }
  if (/^(descargar|descargame|baja|bajame)\s+/.test(t) && t.length > 12) {
    // "descargar bad bunny" sin la palabra "música" explícita
    const arg = t.replace(/^(descargar|descargame|baja|bajame)\s+/, '').trim()
    return { command: 'play', args: arg.slice(0, 100) }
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
