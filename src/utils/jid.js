// ============================================================
// JID HELPERS - manipulación de identificadores WhatsApp
// ============================================================
const { areJidsSameUser, jidNormalizedUser } = require('@whiskeysockets/baileys')

function numberFromJid(jid = '') {
  return String(jid).split('@')[0].split(':')[0].replace(/\D/g, '')
}

function displayNumber(jid = '') {
  return numberFromJid(jid) || String(jid).split('@')[0]
}

function isGroupJid(jid = '') {
  return String(jid).endsWith('@g.us')
}

function chatJidFromMessage(msg = {}) {
  const key = msg.key || {}
  return key.remoteJid || key.remoteJidAlt || msg.chat || msg.remoteJid || ''
}

function safeNormalizeJid(jid) {
  if (!jid) return ''
  try { return jidNormalizedUser(jid) } catch { return jid }
}

function sameJid(a, b) {
  if (!a || !b) return false
  try { if (areJidsSameUser(a, b)) return true } catch {}
  const an = numberFromJid(a), bn = numberFromJid(b)
  return !!an && an === bn && (String(a).includes('@s.whatsapp.net') || String(b).includes('@s.whatsapp.net'))
}

function participantJids(p = {}) {
  return [p.id, p.jid, p.lid, p.phoneNumber, p.phoneNumberJid].filter(Boolean)
}

function findParticipant(meta, jid) {
  if (!meta?.participants?.length || !jid) return null
  return meta.participants.find(p => participantJids(p).some(c => sameJid(c, jid))) || null
}

function findParticipantByAny(meta, jids = []) {
  for (const jid of jids) {
    const p = findParticipant(meta, jid)
    if (p) return p
  }
  return null
}

function isParticipantAdmin(p) {
  if (!p) return false
  return p.admin === 'admin' || p.admin === 'superadmin'
}

module.exports = {
  numberFromJid,
  displayNumber,
  isGroupJid,
  chatJidFromMessage,
  safeNormalizeJid,
  sameJid,
  participantJids,
  findParticipant,
  findParticipantByAny,
  isParticipantAdmin,
}
