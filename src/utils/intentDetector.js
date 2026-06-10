// ============================================================
// DETECTOR DE INTENCIÓN — para mensajes con `!`
// Heurística por palabras clave. SOLO devuelve comandos que existen
// en KNOWN_COMMANDS (importado en index.js, validado antes de mostrar).
// ============================================================

function detectCommandIntent(text, knownCommands) {
  const t = String(text).toLowerCase().trim()

  // SKIP COMPLETO si el mensaje pidió respuesta en audio
  // (es conversación con TTS, no comando)
  if (/\b(?:responde|resp[oó]ndeme|cont[eé]sta(?:me)?|d[ií]me(?:lo)?|cu[eé]ntame|m[aá]ndame(?:lo)?|env[ií]a(?:me)?)\s+(?:en|con|usando)\s+(?:audio|voz|nota\s+de\s+voz|hablado|hablando)\b/i.test(t)) {
    return null
  }
  if (/\bh[aá]blame\b/i.test(t)) return null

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
    let rest = t.slice(firstWord.length).trim()
    // Si es un comando de interacción (abrazar/besar/etc), limpiar prefijos
    // tipo "a juan", "al juan", "con juan" → "juan"
    const isInteractionCmd = /^(abrazar|besar|acariciar|morder|picar|chocar|cafecito|ignorar|duel|hack|crush|kill|bonk|yeet|patear|golpear|bailar|coger|roast|deeproast|analizar|insulto|elogio|tempban|kick)$/i.test(firstWord)
    if (isInteractionCmd) {
      // Quitar prefijos preposicionales y artículos al inicio
      rest = rest.replace(/^(?:a\s+(?:la\s+|el\s+|los\s+|las\s+)?(?:maric[oó]n\s+de\s+|pendej[ao]\s+de\s+|hijueputa\s+de\s+|hp\s+de\s+|imb[eé]cil\s+de\s+|tonta?\s+de\s+|tarad[ao]\s+de\s+|idiota\s+de\s+|pendej[ao]\s+|huevon\s+(?:de\s+)?|wey\s+)?|al\s+(?:maric[oó]n\s+de\s+|pendej[ao]\s+de\s+|hijueputa\s+de\s+)?|con\s+(?:el\s+|la\s+|los\s+|las\s+)?|para\s+|de\s+|el\s+|la\s+)/i, '').trim()
    }
    return { command: firstWord, args: rest.slice(0, 200) }
  }

  // ── COMANDOS DE INTERACCIÓN con nombre ──
  // Reconoce: "quiero abrazar a juan", "abraza a juan", "besar a maria", etc.
  // El nombre se pasa como args; getTargetJid en index.js lo busca en userMemory.
  const INTERACTION_VERBS = {
    'abrazar': 'abrazar', 'abraza': 'abrazar', 'abrazo': 'abrazar',
    'besar': 'besar', 'besa': 'besar', 'beso': 'besar',
    'acariciar': 'acariciar', 'acaricia': 'acariciar', 'mimos': 'acariciar',
    'morder': 'morder', 'muerde': 'morder', 'mordisco': 'morder',
    'cosquillas': 'picar', 'picar': 'picar', 'pica': 'picar', 'picarme': 'picar',
    'chocar': 'chocar', 'choca': 'chocar', 'choque': 'chocar',
    'cafecito': 'cafecito', 'cafe': 'cafecito',
    'ignorar': 'ignorar', 'ignora': 'ignorar',
    'duelo': 'duel', 'duel': 'duel', 'reto': 'duel',
    'hackear': 'hack', 'hack': 'hack',
    'crush': 'crush', 'enamorarse': 'crush',
    'matar': 'kill', 'kill': 'kill',
    'bonk': 'bonk', 'yeet': 'yeet',
    'patear': 'patear', 'patea': 'patear', 'patada': 'patear',
    'golpear': 'golpear', 'golpea': 'golpear', 'golpe': 'golpear',
    'bailar': 'bailar', 'baila': 'bailar',
    'follar': 'coger', 'coger': 'coger',
  }
  // Patrón: "(quiero/me da ganas de/) VERBO (a/al) NOMBRE"
  const interactRe = /\b(?:quiero|necesito|me\s+dan?\s+ganas\s+de|deseo|me\s+provoca)?\s*([a-zñáéíóú]{3,15})(?:\s+(?:a|al))?\s+([a-zñáéíóú][\w]{1,30})\b/i
  const interactM = t.match(interactRe)
  if (interactM && interactM[1]) {
    const verbo = interactM[1].toLowerCase()
    const mappedCmd = INTERACTION_VERBS[verbo]
    if (mappedCmd && knownCommands?.has?.(mappedCmd)) {
      // Re-extraer el nombre usando regex específica que salta prepositions
      const nameMatch = t.match(new RegExp(`\\b${verbo}\\b\\s+(?:a\\s+|al\\s+|con\\s+|para\\s+|de\\s+|el\\s+|la\\s+|al?\\s+(?:maric[oó]n\\s+de|pendej[ao]\\s+de|hijueputa\\s+de)\\s+)?([a-zñáéíóúA-ZÑÁÉÍÓÚ][\\w]{1,30})`, 'i'))
      if (nameMatch && nameMatch[1]) {
        const nombre = nameMatch[1].toLowerCase()
        const stopWords = new Set(['te','le','me','se','el','la','los','las','un','una','este','esa','esto','eso','aqui','ahi','ya','algo','nada','que','del','dela','dele','para','con','a','al','de'])
        if (!stopWords.has(nombre) && nombre.length >= 2) {
          return { command: mappedCmd, args: nombre }
        }
      }
    }
  }

  // ── MÚSICA / PLAY ──
  // Limpieza iterativa de "ruido conversacional" para extraer solo el nombre real de la canción.
  function cleanSongQuery(raw) {
    let s = String(raw).trim()
    let prev = null
    let iters = 0
    while (s !== prev && iters++ < 8) {
      prev = s
      // PREFIJOS — quitar uno por uno hasta que ya no haya más
      // Insultos cariñosos
      s = s.replace(/^(?:perr[ao]|hijueputa|hpta|wey|guey|chingad[ao]|cabr[oó]n|maric[oó]n|parce|parcero|chamo|bro|loc[ao]|amig[ao]|t[ií]o|t[ií]a|bot|botsito|por\s+favor|porfa|please|oye|ey|hey|che)[,.!\s]+/i, '')
      // "quiero que me descargues / por favor descárgame / etc"
      s = s.replace(/^(?:quiero|necesito|d[eé]jame|m[aá]ndame|env[ií]ame|consigues|consigueme|conseg[uú]irme)\s+(?:que\s+me\s+)?/i, '')
      s = s.replace(/^(?:que\s+me\s+(?:descargues|bajes|pongas|consigas|busques|reproduzcas|toques|mandes|env[ií]es|pongas)\s+)/i, '')
      s = s.replace(/^(?:desc[aá]rgame|desc[aá]rgales|desc[aá]rga|baj[aá]me|baja|p[oó]nme|p[oó]n|pongas|toca|reproduce|busca)\s+/i, '')
      // "la/el (canción|tema|audio|música)" — con o sin espacio al final, quita TODO
      s = s.replace(/^(?:la\s+canci[oó]n|el\s+tema|el\s+audio|la\s+m[uú]sica|el\s+song)(?:\s+|$)/i, '')
      s = s.replace(/^(?:canci[oó]n|tema|audio|m[uú]sica|song)(?:\s+|$)/i, '')  // sin artículo
      // "la/el" antes de "tema/canción/etc" (sin que sea parte de un nombre real)
      s = s.replace(/^(?:la|el|los|las|una|un)\s+(?:canci[oó]n|tema|audio|m[uú]sica|song)(?:\s+|$)/i, '')
      // "que se llama X" / "llamada X" / "titulada X" / "de nombre X"
      s = s.replace(/^(?:que\s+se\s+llama|llamada|titulada|titulado|del?\s+nombre|de\s+nombre|que\s+se\s+conoce\s+como)\s+/i, '')
      // "que dice X" / "donde dice X" / "esa que dice X"
      s = s.replace(/^(?:esa\s+que\s+dice|esa\s+donde\s+dice|que\s+dice|donde\s+dice)\s+/i, '')
      // "una canción de X"
      s = s.replace(/^(?:una|un)\s+(?:canci[oó]n|tema|audio)\s+(?:de\s+)?/i, '')
      // "esa canción" / "este tema"
      s = s.replace(/^(?:esa|esta|ese|este|aquella|aquel)\s+(?:canci[oó]n|tema|audio|m[uú]sica)\s+(?:de\s+)?/i, '')
      // "esa que se llama X" / "esa que dice X"
      s = s.replace(/^(?:esa|esta|ese|este|aquella|aquel|la)\s+que\s+(?:se\s+llama|se\s+dice|dice|llamada|titulada)\s+/i, '')
      // "de X" al inicio (sobra de un match más amplio)
      s = s.replace(/^de\s+/i, '')

      // SUFIJOS / coletillas al final
      s = s.replace(/\s+(?:por\s+favor|porfa|por\s+fa|please|ya|ahora|ahorita|ahorrita|ahora\s+mismo|de\s+una|vale|ok|okay)\s*[.!?¡¿]?$/i, '')
      s = s.replace(/\s+(?:gracias|grax|bro|parcero|parce|chamo|wey|guey|loco|amigo|tio|tia)\s*[.!?¡¿]?$/i, '')
      // Limpiar puntuación residual
      s = s.replace(/\s{2,}/g, ' ').replace(/^[,;.\s]+|[,;.\s!?¡¿]+$/g, '').trim()
    }
    return s
  }

  // Verbos triggers de play (con y sin tilde)
  const PLAY_VERBS = '(?:desc[aá]rgame|desc[aá]rgales|desc[aá]rganos|desc[aá]rga|descargues|baj[aá]me|baja|bajes|p[oó]nme|p[oó]n|pongas|toca|toque|reproduce|reproduzcas|reproduzca|busca|busques|quiero|necesito|d[eé]jame|d[ií]me|consigues|conseguir|cons[ií]gueme|m[aá]ndame|env[ií]ame)'

  // Lista de palabras que indican intención musical CLARA
  // Quité "audio" porque es muy genérico (se usa también para "respóndeme en audio")
  const HAS_MUSIC_WORD = /\b(canci[oó]n|m[uú]sica|tema\s+musical|reggaeton|bachata|trap|salsa|cumbia|merengue|vallenato|reggae|bolero|ranchera|rancher[aá])\b/i.test(t)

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
  // SOLO con verbos FUERTES de descarga/reproducción (NO con verbos genéricos como
  // "dime", "cuéntame", que son conversación → "dime la fórmula de X" no es /play)
  const PLAY_VERBS_STRICT = '(?:desc[aá]rgame|desc[aá]rga|desc[aá]rgales|descargues|baj[aá]me|bajes|p[oó]nme|p[oó]n|pongas|toca|toque|reproduce|reproduzca|reproduzcas|busca|busques)'
  m = t.match(new RegExp(`\\b${PLAY_VERBS_STRICT}\\s+(?:la\\s+canci[oó]n\\s+|el\\s+tema\\s+|el\\s+audio\\s+|la\\s+m[uú]sica\\s+)?(?:que\\s+se\\s+llama\\s+|llamada\\s+|titulada\\s+)?(.+?)\\s+de\\s+([\\wáéíóúñü\\s.&'"-]+?)[?¿!¡.]?$`, 'i'))
  if (m) {
    const song = cleanSongQuery(m[1])
    const artist = cleanSongQuery(m[2])
    if (song && artist && song.length >= 2 && artist.length >= 2) {
      return { command: 'play', args: `${song} ${artist}`.slice(0, 100) }
    }
  }

  // Caso 1c: "verbo X" simple sin "de Y" — solo si tiene palabra musical o el verbo es claro
  // — "reproduce despacito", "bot porfa descárgame waka waka"
  // Verbos restrictivos para evitar falsos positivos
  const STRONG_PLAY_VERBS = '(?:desc[aá]rgame|desc[aá]rga|baj[aá]me|baja|p[oó]nme|p[oó]n|reproduce|toca|busca)'
  m = t.match(new RegExp(`\\b${STRONG_PLAY_VERBS}\\s+(?:la\\s+canci[oó]n\\s+|el\\s+tema\\s+|el\\s+audio\\s+|la\\s+m[uú]sica\\s+)?(?:que\\s+se\\s+llama\\s+|llamada\\s+|titulada\\s+)?(.+?)[?¿!¡.]?$`, 'i'))
  if (m) {
    const arg = cleanSongQuery(m[1])
    // Solo si es algo razonable (no muy corto, no parece pregunta)
    if (arg && arg.length >= 3 && arg.length <= 80 && !/\?$/.test(arg) && !/^(qu[eé]|qui[eé]n|c[oó]mo|d[oó]nde|cu[aá]ndo)\b/i.test(arg)) {
      return { command: 'play', args: arg.slice(0, 100) }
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

  // ── BIENVENIDAS / DESPEDIDAS ──
  // "desactiva/quita/apaga las bienvenidas", "activa las despedidas"
  if (/\b(?:desactiv[ao]|apag[ao]|quit[ao]|saca|deshabilit[ao]|ya\s+no\s+des|no\s+quiero\s+(?:m[aá]s\s+)?)\s+(?:las?\s+)?(?:bienvenida(?:s)?|welcome)\b/i.test(t)) {
    return { command: 'bienvenidas', args: 'off' }
  }
  if (/\b(?:activ[ao]|enciend[ao]|pon|habilit[ao]|prend[ao])\s+(?:las?\s+)?(?:bienvenida(?:s)?|welcome)\b/i.test(t)) {
    return { command: 'bienvenidas', args: 'on' }
  }
  if (/\b(?:desactiv[ao]|apag[ao]|quit[ao]|saca|deshabilit[ao])\s+(?:las?\s+)?(?:despedida(?:s)?|farewell|salida(?:s)?)\b/i.test(t)) {
    return { command: 'despedidas', args: 'off' }
  }
  if (/\b(?:activ[ao]|enciend[ao]|pon|habilit[ao]|prend[ao])\s+(?:las?\s+)?(?:despedida(?:s)?|farewell|salida(?:s)?)\b/i.test(t)) {
    return { command: 'despedidas', args: 'on' }
  }

  // ── MOTIVACIÓN ──
  // "dame motivación", "motívame", "necesito una frase motivacional"
  m = t.match(/\b(?:motiv[áa]me|d[aá]me\s+(?:una?\s+)?(?:motivaci[oó]n|frase\s+motivacional|inspiraci[oó]n|aliento)|necesito\s+(?:una?\s+)?motivaci[oó]n|tira(?:me)?\s+(?:una?\s+)?motivaci[oó]n|inspir[ao]me|motiva(?:ci[oó]n)?\s+(?:sobre|para|de)\s+(.+)|frase\s+motivacional\s+(?:sobre|de)\s+(.+))/i)
  if (m) {
    const tema = m[1] || m[2] || ''
    return { command: 'motivacion', args: tema.trim().slice(0, 200) }
  }

  // ── ANÁLISIS DE PERFIL / COMPARTIDOS / COMPLETO ──
  // El orden importa: COMPARTIDOS antes de PERFIL (porque "analiza mis compartidos"
  // no debe matchear "analiza perfil")
  if (/\b(?:analiza(?:me)?|opina|eval[uú]a|rateame|rate)\s+(?:mi(?:s)?\s+)?(?:compartido|compartidos|shared|shares|reposteos?|reposts?|lo\s+que\s+(?:comparto|repost))\b/i.test(t)) {
    return { command: 'analizarcompartidos', args: t.slice(0, 200) }
  }
  // "análisis completo de mi perfil + compartidos"
  if (/\b(?:analiza(?:me)?|opina|eval[uú]a)\s+(?:todo|completo|mi\s+(?:perfil\s+)?completo|perfil\s+(?:y|m[aá]s)\s+compartidos|tanto\s+perfil)\b/i.test(t)) {
    return { command: 'analizarcompleto', args: t.slice(0, 200) }
  }
  // "analiza mi perfil de tiktok/ig"
  if (/\b(?:analiza(?:me)?|opina|eval[uú]a|rateame|rate|qu[eé]\s+opinas\s+de)\s+(?:mi(?:s)?\s+|el\s+|este\s+)?(?:perfil|cuenta|c[uú]enta)\b/i.test(t)) {
    return { command: 'analizarperfil', args: t.slice(0, 200) }
  }

  // ── CÓDIGO DEL BOT ──
  // "mándame tu código", "pásame el código", "envíame tu source"
  if (/\b(?:m[aá]nd[ae](?:me)?|p[aá]s[ae](?:me)?|env[ií][ae](?:me)?|comp[aá]rte(?:me)?|d[ea]me|tir[ae](?:me)?|mu[eé]str[ae](?:me)?|reg[aá]l[ae](?:me)?|reg[aá]lame|qu[ií]ero|dame)\s+(?:tu\s+|el\s+|los\s+)?(?:c[oó]digo|source|sourcecode|cod\s+fuente|c[oó]digo\s+fuente)\b/i.test(t)) {
    // Detectar formato
    if (/\bpdf\b/i.test(t)) return { command: 'codigo', args: 'pdf' }
    if (/\b(?:word|docx)\b/i.test(t)) return { command: 'codigo', args: 'word' }
    return { command: 'codigo', args: '' }
  }
  // "explícame la línea X" / "qué hace la función X" / "explica el código de X"
  m = t.match(/\b(?:expl[ií]ca(?:me)?|qu[eé]\s+hace)\s+(?:tu\s+|la\s+|el\s+|de\s+tu\s+)?(?:l[ií]nea\s+\d+|funci[oó]n\s+\w+|c[oó]digo\s+(?:de|del)\s+(\w+))\b/i)
  if (m) {
    // Extraer la parte después de "explícame"
    const queryMatch = t.match(/\b(?:expl[ií]ca(?:me)?|qu[eé]\s+hace)\s+(.+)$/i)
    if (queryMatch && queryMatch[1]) {
      return { command: 'codigo', args: 'explica ' + queryMatch[1].trim().slice(0, 150) }
    }
  }

  // ── TAREAS / EXAMEN ──
  // "resuélveme esto", "ayúdame con este examen", "responde estas preguntas"
  if (/\b(?:res[uú]elv[ae](?:me)?|res[uú]elve(?:lo|me)?|ay[uú]da(?:me)?\s+con|responde(?:me)?\s+(?:est(?:a|e|as|os)?\s+)?(?:examen|pregunta|tarea|enunciado|problema|ejercicio)|res[uú]elve\s+(?:este|esta|el|la)\s+(?:examen|tarea|problema|ejercicio)|h[aá]z(?:me)?\s+(?:la\s+)?tarea|examen|hazme\s+esto|ayudame\s+a\s+resolver)\b/i.test(t)) {
    return { command: 'tarea', args: t.slice(0, 200) }
  }

  // ── SHIT TEST ──
  // "hazme un shit test", "lanzame una prueba", "dame un test", "ponme una situacion"
  if (/\b(?:hazme|lanza(?:me)?|dame|ponme|tira(?:me)?|env[ií]a(?:me)?)\s+(?:un|una|el|la)?\s*(?:shit\s*test|shittest|sht|test\s+social|prueba\s+social|situaci[oó]n)\b/i.test(t)) {
    return { command: 'shitest', args: '' }
  }
  if (/^(?:quiero|necesito)\s+(?:un|una)\s+(?:shit\s*test|shittest|test\s+social|prueba\s+social)\b/i.test(t)) {
    return { command: 'shitest', args: '' }
  }
  if (/\b(?:mis|tus|mi|nuestro)\s+(?:stats|puntaje|score)\s+(?:de|del|del?\s+)?(?:shit\s*test|test|prueba)/i.test(t)) {
    return { command: 'shitest', args: 'stats' }
  }

  // ── SAVEINFO — guardar info de un user/grupo en la DB (solo Ache lo ejecuta) ──
  // "guarda que emily X", "recuerda que john Y", "guarda info de que a X le gusta Y"
  // "guarda que a Z no le gusta W", "recuerda sobre X que Y"
  // Si menciona @user, target sale por mention. Si solo dice "guarda que [nombre] X",
  // pasamos toda la frase como args y el handler la procesará.

  // Patrón A: "guarda/recuerda que [resto]"
  m = t.match(/^(?:guarda|guardar|guarde|recuerda|memoriza|anota|registra|apunta|salvar|salva|inyecta|agrega|añade|anade)\s+(?:eso\s+)?(?:que\s+|de\s+que\s+|la\s+info(?:rmaci[oó]n)?\s+(?:de\s+)?que\s+|sobre\s+(?:que\s+)?)?(.+)$/i)
  if (m && m[1] && m[1].length >= 5) {
    const rest = m[1].trim()
    // Si menciona "grupo" o "este grupo" → /saveinfo grupo X
    if (/^(?:este\s+)?grupo\b/i.test(rest)) {
      return { command: 'saveinfo', args: 'grupo ' + rest.replace(/^(?:este\s+)?grupo\b\s*/i, '').trim().slice(0, 400) }
    }
    return { command: 'saveinfo', args: rest.slice(0, 400) }
  }

  // Patrón B: "quiero que recuerdes/guardes que X"
  m = t.match(/^(?:quiero|necesito|me\s+gustar[ií]a)\s+(?:que\s+)?(?:recuerdes|guardes|memorices|anotes|sepas|tengas\s+en\s+cuenta)\s+(?:que\s+|de\s+que\s+|la\s+info(?:rmaci[oó]n)?\s+(?:de\s+)?que\s+|sobre\s+(?:que\s+)?)?(.+)$/i)
  if (m && m[1] && m[1].length >= 5) {
    const rest = m[1].trim()
    if (/^(?:este\s+)?grupo\b/i.test(rest)) {
      return { command: 'saveinfo', args: 'grupo ' + rest.replace(/^(?:este\s+)?grupo\b\s*/i, '').trim().slice(0, 400) }
    }
    return { command: 'saveinfo', args: rest.slice(0, 400) }
  }

  // ── PREGUNTAR AL PDF / DOCUMENTO ──
  // "pregúntale al pdf cuándo vence", "preguntale al documento qué dice del artículo 5"
  m = t.match(/\b(?:preg[uú]ntale|preg[uú]nta|consulta|cons[uú]ltale|qu[eé]\s+dice|d[ií]me)\s+(?:al?\s+(?:pdf|documento|doc|texto|archivo|libro|paper|articulo|artículo|web|pagina|página))?\s+(.+)$/i)
  if (m && m[1] && m[1].trim().length >= 3 && /\b(?:pdf|documento|doc|archivo|libro|paper|web|pagina|página)\b/i.test(t)) {
    return { command: 'preguntar', args: m[1].trim().slice(0, 300) }
  }
  // Más permisivo: "pdf, cuándo vence" o "del pdf cuándo vence" o "qué dice el pdf sobre X"
  m = t.match(/\b(?:del?\s+|el\s+)?(?:pdf|documento|doc|archivo|libro|paper)\b[,:]?\s*(.+)$/i)
  if (m && m[1] && m[1].trim().length >= 5 && /\?$|qu[eé]|c[oó]mo|cu[aá]ndo|cu[aá]l|d[oó]nde|qui[eé]n|por\s*qu[eé]/i.test(m[1])) {
    return { command: 'preguntar', args: m[1].trim().slice(0, 300) }
  }

  // ── GENERAR LANDING / WEB ──
  // Acepta MUY permisivamente:
  //   "hazme una landing/pagina/web para X"
  //   "quiero que me generes una pagina web para mi peluquería"
  //   "quiero una pagina sobre X" / "quiero la pagina de X"
  //   "necesito una landing de fitness"
  //   "haz una web para mi gym"
  //   "pagina web para X" (sin verbo claro pero con "pagina web")

  // Patrón 1: con verbo explícito
  m = t.match(/\b(?:hazme|h[aá]zme|haz|genera(?:me)?|cr[ée]a(?:me)?|cr[ée]ame|dise[ñn]a(?:me)?|quiero|necesito|qu(?:e|é)\s+me\s+(?:hagas|generes|crees|dise[ñn]es)|me\s+(?:haces|generas|creas|dise[ñn]as)|p[oó]drias?\s+(?:hacerme|generarme|crearme))\s+(?:que\s+me\s+\w+\s+)?(?:una?\s+|la\s+|el\s+)?(?:landing(?:\s+page)?|p[aá]gina(?:\s+web)?|web(?:site)?|sitio(?:\s+web)?)\s*(?:para|de|sobre|acerca\s+de|a|m[ií]a?|que\s+(?:sea|hable))?\s*(.+?)[\.\?!]?$/i)
  if (m && m[1] && m[1].trim().length >= 3) {
    const desc = m[1].trim()
    const cleaned = desc.replace(/^(?:mi|el|la|los|las|un|una|unos|unas)\s+/i, '').trim()
    if (cleaned.length >= 3) return { command: 'landing', args: cleaned.slice(0, 300) }
  }

  // Patrón 2: empieza con "pagina web/landing/sitio + para/de/sobre X" (sin verbo)
  m = t.match(/^(?:landing(?:\s+page)?|p[aá]gina(?:\s+web)?|web(?:site)?|sitio(?:\s+web)?)\s+(?:para|de|sobre|acerca\s+de)\s+(.+?)[\.\?!]?$/i)
  if (m && m[1] && m[1].trim().length >= 3) {
    return { command: 'landing', args: m[1].trim().slice(0, 300) }
  }

  // ── TEMPBAN / KICK ── conjugaciones de sacar/expulsar/kickear/etc.
  //
  // ⚠️ IMPORTANTE: las raíces como 'sac', 'saqu', 'pate', 'ech', 'bot' NO deben
  // matchear solas (sin sufijo conjugado). "bot" es el bot mismo. "sac" no es
  // nada. Por eso TODAS las raíces requieren AL MENOS un sufijo conjugado.
  // Solo "kick", "fuera", "tempban" pueden ir solos.
  const KICK_VERB_RE = /\b(?:sac(?:a|ar|as|o|en|es|ame|alo|arme|arlo|arla|arles|alos|aselo)|saqu(?:e|es|en|emos|émelo|alo|emos|éme|énlo)|exp[uú]ls(?:[aeáé](?:r|s|n|do|me|rl[ao]|rles|mos)?)|kicke(?:[aoeá](?:r|s|n|me|do|rlo|rla)?|me|lo|la|rlo|rla)?|kick(?:ear|eas|ean|ee|ees|een)?|pate(?:[aeoáé](?:r|s|n|me|do|rlo|rla)?)|ech(?:[aeoáé](?:r|s|n|me|do|rlo|rla)?)|bot(?:[aeoáé](?:r|s|n|me|do|rlo|rla)?)|fuera\s+(?:de|del)|tempban[ea]?)\b/i

  // Lista negra: palabras que NO son targets válidos aunque queden capturadas
  // (pronombres, artículos, conectores)
  const TARGET_BLACKLIST = new Set([
    'que', 'qué', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas',
    'al', 'a', 'de', 'del', 'con', 'sin', 'por', 'para', 'en', 'sobre',
    'este', 'esta', 'estos', 'estas', 'ese', 'esa', 'esos', 'esas',
    'aquel', 'aquella', 'aquellos', 'aquellas', 'eso', 'esto', 'aquello',
    'mi', 'tu', 'su', 'mis', 'tus', 'sus', 'nuestro', 'nuestra',
    'yo', 'tú', 'vos', 'él', 'ella', 'nosotros', 'ustedes', 'ellos', 'ellas',
    'me', 'te', 'se', 'nos', 'os', 'le', 'les', 'lo',
    'algo', 'nada', 'alguien', 'nadie', 'algun', 'algún', 'alguna',
    'todo', 'todos', 'toda', 'todas', 'mucho', 'mucha', 'poco', 'poca',
    'cualquier', 'cualquiera', 'otro', 'otra', 'otros', 'otras',
    'aquí', 'allí', 'ahí', 'allá', 'acá', 'hoy', 'ahora', 'luego', 'después',
    'opina', 'opinas', 'piensa', 'piensas', 'sabes', 'conoces', 'crees',
    'es', 'son', 'está', 'estoy', 'estamos', 'tiene', 'tienen', 'tengo',
    'va', 'vas', 'vamos', 'voy', 'hace', 'haces', 'hacen', 'hago',
    'meta', 'ia', 'ai',
  ])

  if (KICK_VERB_RE.test(t)) {
    // Extraer el target después del verbo (puede tener "a" o "al" antes)
    const targetMatch = t.match(/(?:sac(?:a|ar|as|o|en|es|ame|alo|arme|arlo|arla|arles|alos|aselo)|saqu(?:e|es|en|emos|émelo|alo|éme|énlo)|exp[uú]ls\w+|kicke\w*|kick\w*|pate\w+|ech\w+|bot\w+|fuera\s+(?:de|del)|tempban\w*)\s+(?:a(?:l\s+|\s+)?|al\s+)?(@?\S+?)(?:[\s,.!?]|$)/i)
    // Y la duracion (opcional)
    const durMatch = t.match(/\b(?:por|durante|de)\s+(\d{1,3})\s*(s|seg|segundos?|m|min|minutos?|h|hr|horas?|d|d[ií]as?)\b/i)
    // Y si menciona "vuelvas/luego/despues/lo metas/incluye" → reintegrar
    const reintegrarRe = /(?:y\s+(?:luego|despu[eé]s|despues|al\s+rato)?\s*(?:lo|la)?\s*(?:metas?|met[eé]|incluye|incluy[aá]s|agrega(?:s|lo|la)?|reincorpor|vuelv[aoe]s?|reintegra)|(?:vuelv[aoe]s?|vuelve)\s+(?:a\s+meter)?|y\s+(?:lo|la)\s+vuelv\w+|al\s+rato\s+lo\s+(?:metas?|vuelv\w+))/i
    const wantsReintegrar = reintegrarRe.test(t)

    if (targetMatch && targetMatch[1]) {
      // Preservamos el @ del texto original para distinguir menciones reales
      const rawTarget = targetMatch[1].replace(/[^\d@a-záéíóúñ]/gi, '').toLowerCase()
      const targetCleanForCheck = rawTarget.replace(/^@/, '')
      if (TARGET_BLACKLIST.has(targetCleanForCheck)) {
        // pronombre/artículo/palabra vacía — NO disparar
      } else if (targetCleanForCheck.length >= 2) {
        const looksLikeMention = rawTarget.startsWith('@')
        const looksLikeNumber = /^\d{7,}$/.test(targetCleanForCheck)
        // Exigir: @-mención real, o número largo, o que haya duración explícita.
        // Sin esto, "saca esto" → /kick @esto, lo que es ridículo.
        if (!looksLikeMention && !looksLikeNumber && !durMatch) {
          // Sin señal clara — NO es un kick legítimo
        } else {
          const fullTarget = looksLikeMention ? rawTarget : '@' + targetCleanForCheck
          if (durMatch) {
            const unit = (durMatch[2] || 'm').toLowerCase()
            const unitShort = unit[0] === 'h' ? 'h' : unit[0] === 'd' ? 'd' : unit[0] === 's' ? 's' : 'm'
            return { command: 'tempban', args: `${fullTarget} ${durMatch[1]}${unitShort}`.slice(0, 80) }
          }
          if (wantsReintegrar) {
            return { command: 'tempban', args: `${fullTarget} 10m`.slice(0, 80) }
          }
          return { command: 'kick', args: fullTarget }
        }
      }
    }
  }

  // ── ROAST ── (acepta más variantes y extrae el target)
  m = t.match(/(?:roastea(?:lo|me)?|destruy[ée](?:lo|me)?|destr[uú]ye(?:lo|me)?|insult[aá](?:lo|le|me)?|tira(?:le)?|burla(?:te)?|joda(?:lo|le)?|jode(?:lo|le)?)\s+(?:a\s+)?(.+)$/i)
  if (m && m[1]) {
    // Extraer el primer @mention si lo hay
    const mentionMatch = m[1].match(/@(\d{7,20}|\S+)/)
    if (mentionMatch) return { command: 'roast', args: mentionMatch[0].slice(0, 50) }
    // O la primera palabra (excluyendo "este", "ese", "pobre", "diablo", etc.)
    const cleaned = m[1].replace(/\b(?:este|ese|esta|esa|pobre|diablo|imbecil|imb[eé]cil|man|chico|chica|tipo|tipa|wey|loco|loca|pendejo|hp|hijueputa|pendej[ao])\b/gi, '').trim()
    const firstWord = cleaned.split(/\s+/)[0]?.replace(/[^\wáéíóúñÑ@]/g, '')
    if (firstWord && firstWord.length > 1) return { command: 'roast', args: firstWord.slice(0, 30) }
    return { command: 'roast', args: m[1].trim().slice(0, 50) }
  }

  // ── DEEPROAST nuclear ──
  if (/deeproast|roast\s+nuclear|destruy[ée]\s+a/i.test(t) && /nuclear/.test(t)) {
    return { command: 'deeproast', args: 'nuclear' }
  }

  // ── ROAST BATTLE ──
  if (/(pelea|batalla|roast\s*battle)\s+entre/i.test(t)) return { command: 'roastbattle', args: '' }

  // ── SHIP ──
  if (/(ship[ea]?|empareja|junta)\s+a/i.test(t)) return { command: 'ship', args: '' }

  // ── RESUMEN — solo si menciona EXPLÍCITAMENTE el grupo/chat/conversación ──
  // (porque "resumen de este PDF" no es /resumen del grupo, es resumir el PDF citado)
  // Si menciona "pdf", "documento", "video", "link", "youtube" → NO es /resumen
  const isAboutMedia = /\b(pdf|documento|archivo|video|v[ií]deo|link|enlace|youtube|youtu\.be|imagen|foto|m[uú]sica|canci[oó]n|audio)\b/i.test(t)
  if (!isAboutMedia) {
    m = t.match(/(resume|res[uú]meme|qu[eé]\s+pas[oó])\s+(el\s+grupo|esto|la\s+conversaci[oó]n|el\s+chat)(\s+de\s+las\s+[uú]ltimas\s+(\d+)\s*h)?/i)
    if (m) return { command: 'resumen', args: m[4] ? `${m[4]}h` : '' }
  }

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
