// ============================================================
// EVENTOS SEMANALES
//   - isoWeekKey: clave YYYY-Www
//   - WEEKLY_EVENT_TYPES: tipos de competición y cómo se mide
// ============================================================

function isoWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2,'0')}`
}

const WEEKLY_EVENT_TYPES = [
  { type: 'messages', label: 'Rey/Reina del Chat', metric: u => u.messages || 0, badge: '👑 Rey del Chat' },
  { type: 'stickers', label: 'Sticker Maestro/a', metric: u => u.stickers || 0, badge: '🖼️ Sticker Maestro' },
  { type: 'audios',   label: 'Locutor/a Oficial',  metric: u => u.audio || 0,    badge: '🎙️ Locutor Oficial' },
  { type: 'commands', label: 'Bot-aholic',         metric: u => u.commands || 0, badge: '🤖 Bot-aholic' },
  { type: 'images',   label: 'Fotógrafo/a',        metric: u => u.images || 0,   badge: '📸 Fotógrafo' },
  { type: 'words',    label: 'Charlatán/a',        metric: u => u.words || 0,    badge: '💬 Charlatán' },
]

module.exports = { isoWeekKey, WEEKLY_EVENT_TYPES }
