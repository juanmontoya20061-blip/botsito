// ============================================================
// Helpers de aleatoriedad: pick, pickFresh (anti-repetición)
// ============================================================

function pick(list) {
  return list[Math.floor(Math.random() * list.length)]
}

/**
 * Elige un item evitando repetir los últimos `maxHistory` para una key dada.
 * historyMap: Map<key, string[]> donde guarda items recientes.
 */
function pickFresh(list, key, historyMap, maxHistory = 5) {
  if (!Array.isArray(list) || list.length === 0) return ''
  const recent = historyMap.get(key) || []
  const candidates = list.filter(item => !recent.includes(item))
  const chosen = candidates.length ? pick(candidates) : pick(list)
  const next = [...recent, chosen].slice(-maxHistory)
  historyMap.set(key, next)
  return chosen
}

function pickFreshFile(files, key) {
  // mismo concepto pero para nombres de archivo
  return pickFresh(files, key, pickFreshFile._history || (pickFreshFile._history = new Map()), 6)
}

function jitter(baseMs, spread) {
  return baseMs + Math.floor((Math.random() * 2 - 1) * spread)
}

module.exports = { pick, pickFresh, pickFreshFile, jitter }
