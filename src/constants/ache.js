// ============================================================
// CONSTANTES DE ACHE (escudo del creador)
// ============================================================

const ACHE_NUMBER = '62543783579866'

// Ache puede aparecer como LID o como teléfono real.
const ACHE_NUMBERS = new Set([
  '62543783579866',  // LID
  '573106013616',    // teléfono real
])

function isAcheJid(jid) {
  if (!jid) return false
  const n = String(jid).split('@')[0].split(':')[0].replace(/\D/g, '')
  return ACHE_NUMBERS.has(n)
}

// Comandos hostiles que NO pueden apuntar a Ache.
const ACHE_HOSTILE_COMMANDS = new Set([
  'roast','deeproast','analizar','prediccion',
  'kick','banear','tempban','warn','demote','del','bloquear',
  'insulto','kill','zurcir','bañar','golpear','patear','morder','bonk','yeet','slap',
  'ship','hotship','coquetear18','reto18','verdad18','caliente',
  'coger','besar','abrazar2','crush','amante','cama','tentacion','pecado','fantasía','mirame',
  'roastbattle','simular','quitarpremium','recordar','olvidar',
])

module.exports = {
  ACHE_NUMBER,
  ACHE_NUMBERS,
  isAcheJid,
  ACHE_HOSTILE_COMMANDS,
}
