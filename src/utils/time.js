// ============================================================
// Helpers de tiempo: parsing, formateo, claves de día
// ============================================================

const sleep = ms => new Promise(r => setTimeout(r, ms))
const delay = sleep

function todayKey() {
  return new Date().toISOString().slice(0, 10)
}

function daysSince(timestamp) {
  if (!timestamp) return 0
  return Math.floor((Date.now() - timestamp) / (1000 * 60 * 60 * 24))
}

/**
 * "10m" -> 600000, "1h" -> 3600000, "30s" -> 30000
 */
function parseDurationMs(input = '', fallbackMs = 10 * 60 * 1000) {
  const m = String(input).trim().toLowerCase().match(/^(\d+)\s*(s|seg|segundo|segundos|m|min|minuto|minutos|h|hora|horas|d|dia|dias|día|días)?$/)
  if (!m) return fallbackMs
  const n = parseInt(m[1], 10)
  const unit = (m[2] || 'm')[0]
  switch (unit) {
    case 's': return n * 1000
    case 'm': return n * 60 * 1000
    case 'h': return n * 60 * 60 * 1000
    case 'd': return n * 24 * 60 * 60 * 1000
    default: return n * 60 * 1000
  }
}

function messageTimestampMs(msg = {}) {
  const ts = msg.messageTimestamp
  const raw = typeof ts === 'number' ? ts :
    typeof ts === 'string' ? Number(ts) :
    typeof ts?.toNumber === 'function' ? ts.toNumber() :
    typeof ts?.low === 'number' ? ts.low : 0
  if (!raw || !Number.isFinite(raw)) return 0
  return raw < 1e12 ? raw * 1000 : raw
}

module.exports = { sleep, delay, todayKey, daysSince, parseDurationMs, messageTimestampMs }
