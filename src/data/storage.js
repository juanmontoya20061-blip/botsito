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
  usingPg,
}
