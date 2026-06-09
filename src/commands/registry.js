// ============================================================
// REGISTRO DE COMANDOS
// Mapeo comando -> categoría de GIF + aliases + lista de comandos válidos.
// ============================================================

const GIF_CATEGORIES = {
  kiss:'kiss', hug:'hug', slap:'slap', kick:'kick', cry:'cry',
  dance:'dance', wave:'wave', pat:'pat', poke:'poke', cuddle:'cuddle',
  highfive:'highfive', wink:'wink', happy:'happy', bite:'bite',
  blush:'blush', smile:'smile', feed:'feed', tickle:'tickle',
  smug:'smug', handhold:'handhold', laugh:'laugh', nod:'nod',
  thumbsup:'thumbsup', stare:'stare', facepalm:'facepalm', bored:'bored',
  confused:'confused', excited:'excited', nervous:'nervous', proud:'proud',
  scared:'scared', shocked:'shocked', sleepy:'sleepy', angry:'angry',
  lick:'lick', bonk:'bonk', yeet:'yeet', glomp:'glomp', nom:'nom',
  cringe:'cringe', awoo:'awoo',
}

const COMMAND_GIFS = {
  menu:'wink', ping:'happy', info:'smug', testgif:'dance', debugadmin:'smug',
  chatid:'smug', diaggrupo:'smug', bienvenida:'wave', salida:'cry',
  antilink:'slap', sticker:'happy', sticker_error:'cry', desconocido:'wink',
  ejemplo:'poke', permiso:'slap', bot_admin:'smug',
  marry:'kiss', divorce:'cry', family:'cuddle',
  aceptar:'kiss', rechazar:'cry', imagen:'happy',
  besar:'kiss', abrazar:'hug', golpear:'slap', patear:'kick',
  acariciar:'pat', morder:'bite', picar:'poke', chocar:'highfive',
  llorar:'cry', bailar:'dance', aplaudir:'happy', regalar:'happy',
  cafecito:'feed', confesar:'blush', ruleta:'smug', duelo:'kick',
  hack:'smug', ignorar:'smug', crush:'kiss', suerte:'happy',
  reverse:'wink', pregunta:'smug', yonunca:'wink', feliz:'happy',
  sonreir:'smile', waifu:'blush', neko:'cuddle',
  play:'dance', play_error:'cry', ship:'cuddle', kill:'kick',
  piropo:'kiss', reto:'tickle', verdad:'smug', trivia:'smug',
  ppt:'highfive', elegir:'wink', top:'happy', pareja:'cuddle',
  modo18:'smug', modo18on:'smug', modo18off:'smug', caliente:'kiss', coquetear18:'wink', hotship:'cuddle',
  verdad18:'smug', reto18:'tickle', dado:'happy', moneda:'wink', '8ball':'smug',
  kick:'kick', banear:'kick', promote:'wave', demote:'slap', desactivar:'slap', activar:'wave',
  warn:'slap', unwarn:'pat', warnings:'smug', cerrargrupo:'smug',
  abrirgrupo:'wave', todos:'highfive', link:'wink', del:'slap',
  karma:'happy', topkarma:'happy', narrador:'smug', juez:'smug',
  apodo:'wink', perfil:'smug', duel:'kick', texto:'happy', coger:'hug',
  adivina:'smug', ahorcado:'smug', letra:'smug', numero:'smug',
  concurso:'happy', acertijo:'smug', misterio:'smug', categoria:'smug',
  clima:'wave', chiste:'laugh', curiosidad:'smug', fact:'smug',
  consejo:'pat', horoscopo:'smug', frase:'smug', insulto:'slap', elogio:'happy',
  stats:'smug', topactivos:'happy', antiflood:'smug', antibinarios:'slap',
  antitroyanos:'slap', tempban:'kick', tienda:'happy', comprar:'happy',
  inventario:'smug', apuesta:'smug', apostar:'smug', cerrarapuesta:'happy',
  transcribir:'smug', efectovoz:'happy', encuesta:'smug', modolento:'smug',
  backupgrupo:'smug',
  cama:'cuddle', celos:'angry', mirame:'stare', tentacion:'blush',
  pecado:'smug', fantasía:'blush', calificame:'smug', descripcion:'smug',
  novio:'cuddle', novia:'cuddle', esposo:'cuddle', esposa:'cuddle',
  amante:'kiss', ex:'cry', zurcir:'slap', bañar:'wave',
  despertar:'pat', dormir2:'sleepy', miedo:'scared', real:'stare',

  // nuevas categorías con GIFs variados
  reir:'laugh', carcajada:'laugh', asentir:'nod', pulgar:'thumbsup',
  mirar:'stare', facepalm:'facepalm', aburrir:'bored', confundir:'confused',
  emocionar:'excited', nervios:'nervous', orgullo:'proud', asustar:'scared',
  sorprender:'shocked', dormir:'sleepy', enojar:'angry', lamer:'lick',
  bonk:'bonk', yeet:'yeet', abrazar2:'glomp', comer:'nom', cringe:'cringe',
  aullar:'awoo',
}

const COMMAND_ALIASES = {
  mneu:'menu', men:'menu', help:'menu', ayuda:'menu',
  beso:'besar', besarle:'besar', abrazo:'abrazar', abrazarle:'abrazar',
  golpe:'golpear', patada:'patear', baile:'bailar',
  musica:'play', cancion:'play',
  ranking:'topactivos', activos:'topactivos',
  // NO incluir 'actividad' aquí — es un comando propio (no alias de stats)
  actividadhoy:'actividad', actividaddia:'actividad',
  antitroyano:'antitroyanos', antibinario:'antibinarios',
  antifloods:'antiflood', slowmode:'modolento', slow:'modolento',
  backup:'backupgrupo', backups:'backupgrupo', poll:'encuesta',
  vozfx:'efectovoz',
}

// 'sticker' removido — ahora SÍ es comando real (/sticker @user)
const INTERNAL_COMMAND_KEYS = new Set([
  'bienvenida','salida','sticker_error',
  'desconocido','ejemplo','permiso','bot_admin','play_error',
])

const KNOWN_COMMANDS = new Set([
  ...Object.keys(COMMAND_GIFS).filter(c => !INTERNAL_COMMAND_KEYS.has(c)),
  's',
  'karma','topkarma','narrador','juez','apodo','perfil','duel','gay','aura','texto','coger','voz','video',
  'cama','celos','mirame','tentacion','pecado','fantasía','calificame','descripcion','broadcast','botoff','boton',
  'stats','topactivos','antiflood','antibinarios','antitroyanos','tempban','tienda','comprar','inventario',
  'apuesta','apostar','cerrarapuesta','transcribir','efectovoz','encuesta','modolento','backupgrupo',
  'novio','novia','esposo','esposa','amante','ex','zurcir','bañar','despertar','dormir2','real','imagen','resumen','roast','analizar','prediccion','historia','terapia','confesar',
  'adivina','ahorcado','letra','numero','concurso','acertijo','misterio','categoria','miedo','bloquear','desbloquear',
  'clima','chiste','curiosidad','fact','consejo','horoscopo','frase','insulto','elogio','marry','divorce','family','aceptar','rechazar',
  'modo18on','modo18off',
  'quien','quién','sabes','conoces',
  'miperfil','misstats','statsuser','perfildeep',
  'resumendiario','resumendia','dailysum',
  'actividad','actividadhoy','actividaddia',
])

const FALLBACK_GIF_CATEGORIES = [
  'happy','smile','wave','dance','pat','wink','blush','laugh',
  'hug','kiss','poke','highfive','cuddle','smug','nod','thumbsup'
]

/**
 * Parsea texto a un comando estructurado o null.
 * Acepta cualquier prefijo de los listados.
 */
function parseCommand(text = '', prefixes = ['/']) {
  const clean = String(text).trim().replace(/^[​-‍﻿]+/, '')
  const prefix = prefixes.find(p => clean.startsWith(p))
  if (!prefix) return null
  const parts = clean.slice(prefix.length).trim().split(/\s+/).filter(Boolean)
  const rawCommand = (parts.shift() || '').toLowerCase()
  if (!rawCommand || !/^[a-z0-9]+$/i.test(rawCommand)) return null
  return { prefix, command: COMMAND_ALIASES[rawCommand] || rawCommand, rawCommand, args: parts }
}

module.exports = {
  GIF_CATEGORIES,
  COMMAND_GIFS,
  COMMAND_ALIASES,
  INTERNAL_COMMAND_KEYS,
  KNOWN_COMMANDS,
  FALLBACK_GIF_CATEGORIES,
  parseCommand,
}
