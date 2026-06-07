// ============================================================
// LID RESOLVER
// Convierte LIDs (números internos de WhatsApp) a teléfonos reales
// usando metadata de grupos. Resuelve el problema histórico de que
// el bot mencione @62543783579866 (LID) en vez de @573106013616 (tel).
// ============================================================

function numberFromJidLocal(jid = '') {
  return String(jid).split('@')[0].split(':')[0].replace(/\D/g, '')
}

// Cache global runtime: LID o digits internos -> teléfono real
const lidToPhone = new Map()

/**
 * Recorre meta.participants y registra todos los mapeos LID -> phone que encuentre.
 * Llamar después de cada sock.groupMetadata() o sock.groupFetchAllParticipating().
 */
function indexParticipants(meta) {
  if (!meta?.participants?.length) return
  for (const p of meta.participants) {
    const candidates = [p.id, p.jid, p.lid, p.phoneNumber, p.phoneNumberJid].filter(Boolean)
    let phone = null
    // Buscar primero el JID con @s.whatsapp.net (teléfono real)
    for (const c of candidates) {
      const s = String(c)
      if (s.includes('@s.whatsapp.net')) {
        phone = numberFromJidLocal(s)
        break
      }
    }
    if (!phone) continue
    // Guardar TODOS los mapeos cruzados al teléfono
    for (const c of candidates) {
      const s = String(c)
      const digits = numberFromJidLocal(s)
      if (digits && digits !== phone) {
        lidToPhone.set(digits, phone)
        lidToPhone.set(s, phone)
      }
      // También mapear LID literal
      if (s.includes('@lid')) {
        lidToPhone.set(s, phone)
        lidToPhone.set(digits, phone)
      }
    }
  }
}

/**
 * Dado un JID (LID o phone o sin @), devuelve el teléfono real si está en cache,
 * o los dígitos del JID original como fallback.
 */
function resolveDigits(jid) {
  if (!jid) return ''
  const s = String(jid)
  // Si ya es phone JID, devolver tal cual
  if (s.includes('@s.whatsapp.net')) return numberFromJidLocal(s)
  // Buscar en cache por JID completo o por dígitos
  const digits = numberFromJidLocal(s)
  return lidToPhone.get(s) || lidToPhone.get(digits) || digits
}

/**
 * Convierte un JID a su versión phone @s.whatsapp.net cuando es posible.
 */
function resolvePhoneJid(jid) {
  if (!jid) return jid
  const phone = resolveDigits(jid)
  if (!phone) return jid
  return `${phone}@s.whatsapp.net`
}

/**
 * Rewrite de mentions + text/caption para que coincidan.
 * Toma un objeto content (de sendMessage) y devuelve uno nuevo con:
 *   - mentions: cada JID resuelto a phone JID cuando posible
 *   - text/caption: reemplaza @<digits> por @<phone> cuando hay mapeo
 *
 * Si no hay mentions o no se puede resolver nada, devuelve content sin cambios.
 */
function rewriteContentForMentions(content) {
  if (!content || typeof content !== 'object') return content
  const mentions = Array.isArray(content.mentions) ? content.mentions : null
  if (!mentions || mentions.length === 0) return content

  const remapPairs = []
  const newMentions = []
  for (const m of mentions) {
    if (!m) { newMentions.push(m); continue }
    const oldDigits = numberFromJidLocal(m)
    const resolved = resolvePhoneJid(m)
    const newDigits = numberFromJidLocal(resolved)
    newMentions.push(resolved)
    if (oldDigits && newDigits && oldDigits !== newDigits) {
      remapPairs.push([oldDigits, newDigits])
    }
  }

  if (remapPairs.length === 0 && newMentions.every((v, i) => v === mentions[i])) {
    return content // nada que cambiar
  }

  const next = { ...content, mentions: newMentions }
  const rewriteText = (s) => {
    if (typeof s !== 'string') return s
    let out = s
    for (const [from, to] of remapPairs) {
      // Solo reemplazar @<digits> exactos (delimitados)
      const re = new RegExp(`@${from}(?=\\D|$)`, 'g')
      out = out.replace(re, `@${to}`)
    }
    return out
  }
  if ('text' in next) next.text = rewriteText(next.text)
  if ('caption' in next) next.caption = rewriteText(next.caption)
  return next
}

/**
 * Registra manualmente un mapeo LID → phone. Útil para registrar al bot mismo
 * cuando no aparece en meta.participants pero conocemos sus JIDs.
 */
function addMapping(lidOrAny, phoneJidOrDigits) {
  if (!lidOrAny || !phoneJidOrDigits) return
  const phoneDigits = numberFromJidLocal(phoneJidOrDigits)
  if (!phoneDigits) return
  const lidStr = String(lidOrAny)
  const lidDigits = numberFromJidLocal(lidStr)
  if (lidDigits && lidDigits !== phoneDigits) {
    lidToPhone.set(lidDigits, phoneDigits)
  }
  lidToPhone.set(lidStr, phoneDigits)
}

module.exports = {
  lidToPhone,
  indexParticipants,
  resolveDigits,
  resolvePhoneJid,
  rewriteContentForMentions,
  addMapping,
}
