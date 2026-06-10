// ============================================================
// CAPA DE PERSISTENCIA
//   - Si DATABASE_URL está set → usa Postgres (src/data/postgres.js)
//   - Si no → usa archivos JSON locales en .data/
// La API es idéntica para ambos backends.
// ============================================================
const fs = require('fs/promises')
const path = require('path')
const pg = require('./postgres')

const DATA_DIR = path.join(process.cwd(), '.data')
const FILES = {
  karma:       path.join(DATA_DIR, 'karma.json'),
  marriages:   path.join(DATA_DIR, 'marriages.json'),
  users:       path.join(DATA_DIR, 'users.json'),
  groupState:  path.join(DATA_DIR, 'group_state.json'),
  chatMemory:  path.join(DATA_DIR, 'chat_memory.json'),
  userMessages: path.join(DATA_DIR, 'user_messages.json'), // fallback JSON
}

const usingPg = () => pg.isEnabled()

async function ensureDataDir() {
  await fs.mkdir(DATA_DIR, { recursive: true })
}

async function loadJson(file, fallback = {}) {
  try {
    const raw = await fs.readFile(file, 'utf-8')
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

async function saveJson(file, data) {
  try {
    await ensureDataDir()
    await fs.writeFile(file, JSON.stringify(data, null, 2))
    return true
  } catch (e) {
    console.log(`Error guardando ${path.basename(file)}:`, e.message)
    return false
  }
}

// ── Inicialización: crea schema en PG la primera vez ──
async function initStorage() {
  if (usingPg()) {
    console.log('Storage: PostgreSQL activado')
    await pg.ensureSchema()
  } else {
    console.log('Storage: JSON local (.data/)')
    await ensureDataDir()
  }
}

// ── KARMA ──
async function loadKarma() {
  if (usingPg()) {
    const r = await pg.pgLoadKarma()
    if (r) return r
  }
  return loadJson(FILES.karma)
}
async function saveKarma(d) {
  // Siempre guardamos en JSON local como respaldo, y si PG existe también ahí.
  await saveJson(FILES.karma, d)
  if (usingPg()) await pg.pgSaveKarma(d)
  return true
}

// ── MARRIAGES ──
async function loadMarriages() {
  if (usingPg()) {
    const r = await pg.pgLoadMarriages()
    if (r) return r
  }
  return loadJson(FILES.marriages)
}
async function saveMarriages(d) {
  await saveJson(FILES.marriages, d)
  if (usingPg()) await pg.pgSaveMarriages(d)
  return true
}

// ── USERS ──
async function loadUsers() {
  if (usingPg()) {
    const r = await pg.pgLoadUsers()
    if (r && Object.keys(r).length > 0) return r
  }
  return loadJson(FILES.users)
}
async function saveUsers(d) {
  await saveJson(FILES.users, d)
  if (usingPg()) await pg.pgSaveUsers(d)
  return true
}

// ── GROUP STATE ──
async function loadGroupState() {
  if (usingPg()) {
    const r = await pg.pgLoadGroupState()
    if (r && Object.keys(r).length > 0) return r
  }
  return loadJson(FILES.groupState)
}
async function saveGroupState(d) {
  await saveJson(FILES.groupState, d)
  if (usingPg()) await pg.pgSaveGroupState(d)
  return true
}

// ── CHAT MEMORY ──
async function loadChatMemory() {
  if (usingPg()) {
    const r = await pg.pgLoadChatMemory()
    if (r && Object.keys(r).length > 0) return r
  }
  return loadJson(FILES.chatMemory)
}
async function saveChatMemory(d) {
  await saveJson(FILES.chatMemory, d)
  if (usingPg()) await pg.pgSaveChatMemory(d)
  return true
}

// ── USER MESSAGES (histórico append-only cross-group) ──
// Fallback JSON: { "userJid": [ {text, ts, groupJid, type}, ... ] }
async function appendUserMessage({ userJid, text, ts, groupJid, mtype = 'text' }) {
  if (!userJid || !text) return false
  if (usingPg()) {
    await pg.pgAppendUserMessage({ userJid, text, ts, groupJid, mtype })
    return true
  }
  // Fallback JSON local — más limitado pero funciona
  try {
    const all = await loadJson(FILES.userMessages, {})
    if (!all[userJid]) all[userJid] = []
    all[userJid].push({ text: String(text).slice(0, 2000), ts: ts || Date.now(), groupJid: groupJid || '', type: mtype })
    // Cap fallback JSON a 200 por usuario (no es eterno como PG)
    if (all[userJid].length > 200) all[userJid] = all[userJid].slice(-200)
    await saveJson(FILES.userMessages, all)
    return true
  } catch (e) {
    console.log('appendUserMessage JSON falló:', e.message)
    return false
  }
}

async function loadUserMessages(userJid, limit = 50) {
  if (!userJid) return []
  if (usingPg()) return pg.pgLoadUserMessages(userJid, limit)
  try {
    const all = await loadJson(FILES.userMessages, {})
    const arr = all[userJid] || []
    return arr.slice(-limit)
  } catch {
    return []
  }
}

async function searchUserMessages(queryText, limit = 5) {
  if (!queryText) return []
  if (usingPg()) return pg.pgSearchUserMessages(queryText, limit)
  // Fallback JSON: scan en memoria
  try {
    const all = await loadJson(FILES.userMessages, {})
    const q = queryText.toLowerCase()
    const matches = []
    for (const [userJid, msgs] of Object.entries(all)) {
      const count = msgs.filter(m => m.text && m.text.toLowerCase().includes(q)).length
      if (count > 0) {
        matches.push({ userJid, matches: count, lastTs: msgs[msgs.length - 1]?.ts || 0 })
      }
    }
    matches.sort((a, b) => b.matches - a.matches || b.lastTs - a.lastTs)
    return matches.slice(0, limit)
  } catch {
    return []
  }
}

async function countUserMessages(userJid) {
  if (!userJid) return 0
  if (usingPg()) return pg.pgCountUserMessages(userJid)
  try {
    const all = await loadJson(FILES.userMessages, {})
    return (all[userJid] || []).length
  } catch {
    return 0
  }
}

// ── DOCUMENTS (RAG Q&A) ──
// Sin Postgres no funciona — requiere persistencia robusta
async function insertDocument(doc) {
  if (!usingPg()) {
    console.log('insertDocument: requiere Postgres')
    return null
  }
  return pg.pgInsertDocument(doc)
}

async function getLatestDocument(groupJid) {
  if (!usingPg()) return null
  return pg.pgGetLatestDocument(groupJid)
}

async function getDocumentChunks(docId) {
  if (!usingPg()) return []
  return pg.pgGetDocumentChunks(docId)
}

async function deleteDocument(docId) {
  if (!usingPg()) return false
  return pg.pgDeleteDocument(docId)
}

// ── CUSTOM FACTS (saveinfo) ──
// Fallback JSON: { "user:JID": [{content, ts}, ...], "group:JID": [...] }
async function insertCustomFact(fact) {
  if (usingPg()) return pg.pgInsertCustomFact(fact)
  try {
    const all = await loadJson(FILES.userMessages.replace('user_messages', 'custom_facts'), {})
    const key = `${fact.scope}:${fact.targetKey}`
    if (!all[key]) all[key] = []
    all[key].push({ content: String(fact.content).slice(0, 2000), addedBy: fact.addedBy, ts: Date.now() })
    if (all[key].length > 100) all[key] = all[key].slice(-100)
    await saveJson(FILES.userMessages.replace('user_messages', 'custom_facts'), all)
    return Date.now()
  } catch { return null }
}

async function getCustomFacts({ scope, targetKey, limit = 50 }) {
  if (usingPg()) return pg.pgGetCustomFacts({ scope, targetKey, limit })
  try {
    const all = await loadJson(FILES.userMessages.replace('user_messages', 'custom_facts'), {})
    const arr = all[`${scope}:${targetKey}`] || []
    return arr.slice(-limit).map(x => ({ content: x.content, added_by: x.addedBy, created_at: new Date(x.ts).toISOString() }))
  } catch { return [] }
}

async function countCustomFacts({ scope, targetKey }) {
  if (usingPg()) return pg.pgCountCustomFacts({ scope, targetKey })
  try {
    const all = await loadJson(FILES.userMessages.replace('user_messages', 'custom_facts'), {})
    return (all[`${scope}:${targetKey}`] || []).length
  } catch { return 0 }
}

async function deleteCustomFactsForTarget({ scope, targetKey }) {
  if (usingPg()) return pg.pgDeleteCustomFactsForTarget({ scope, targetKey })
  try {
    const fp = FILES.userMessages.replace('user_messages', 'custom_facts')
    const all = await loadJson(fp, {})
    const key = `${scope}:${targetKey}`
    const count = (all[key] || []).length
    delete all[key]
    await saveJson(fp, all)
    return count
  } catch { return 0 }
}

module.exports = {
  DATA_DIR,
  FILES,
  ensureDataDir,
  initStorage,
  loadJson, saveJson,
  loadKarma, saveKarma,
  loadMarriages, saveMarriages,
  loadUsers, saveUsers,
  loadGroupState, saveGroupState,
  loadChatMemory, saveChatMemory,
  appendUserMessage, loadUserMessages, searchUserMessages, countUserMessages,
  insertDocument, getLatestDocument, getDocumentChunks, deleteDocument,
  insertCustomFact, getCustomFacts, deleteCustomFactsForTarget, countCustomFacts,
  // shit tests
  seedShitTests: pg.pgSeedShitTests,
  getRandomShitTest: pg.pgGetRandomShitTest,
  startShitTestSession: pg.pgStartShitTestSession,
  getActiveShitTestSession: pg.pgGetActiveShitTestSession,
  endShitTestSession: pg.pgEndShitTestSession,
  saveShitTestResponse: pg.pgSaveShitTestResponse,
  getShitTestStats: pg.pgGetShitTestStats,
  getUserPastTestIds: pg.pgGetUserPastTestIds,
  usingPg,
}
