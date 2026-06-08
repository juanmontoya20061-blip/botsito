// ============================================================
// CONSTANTES DE ACHE (escudo del creador)
// ============================================================

const ACHE_NUMBER = '573106013616'  // teléfono real de Ache

// Ache puede aparecer como LID o como teléfono real.
// Los LIDs cambian con el tiempo, pero el teléfono real es constante.
const ACHE_NUMBERS = new Set([
  '573106013616',    // teléfono real (principal)
  '62543783579866',  // LID antiguo conocido
])

// LIDs nuevos de Ache se descubren dinámicamente vía resolvePhoneJid.
// Se cargan aquí lazy para evitar ciclo de imports.
let _resolver = null
function _getResolver() {
  if (_resolver === null) {
    try { _resolver = require('../utils/lidResolver').resolvePhoneJid } catch { _resolver = false }
  }
  return _resolver || null
}

function digitsOf(jid) {
  return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '')
}

function isAcheJid(jid) {
  if (!jid) return false
  // 1) Comparación directa contra LIDs/teléfonos conocidos
  const n = digitsOf(jid)
  if (ACHE_NUMBERS.has(n)) return true

  // 2) Resolver LID a teléfono real y comparar contra ACHE_NUMBER
  const resolve = _getResolver()
  if (resolve) {
    try {
      const resolved = resolve(jid)
      if (resolved) {
        const rd = digitsOf(resolved)
        if (rd === ACHE_NUMBER || ACHE_NUMBERS.has(rd)) {
          // Memorizar el LID descubierto para futuros checks rápidos
          if (n && !ACHE_NUMBERS.has(n)) ACHE_NUMBERS.add(n)
          return true
        }
      }
    } catch {}
  }
  return false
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
