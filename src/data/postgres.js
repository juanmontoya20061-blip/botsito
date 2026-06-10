// ============================================================
// POSTGRES — pool de conexión + helpers
//
// Se activa si existe DATABASE_URL en .env.
// Si no está, isEnabled() devuelve false y la app sigue con JSON local.
// ============================================================

const { Pool } = require('pg')

const DATABASE_URL = process.env.DATABASE_URL || ''

let pool = null

function isEnabled() {
  return !!DATABASE_URL
}

function getPool() {
  if (!isEnabled()) return null
  if (pool) return pool
  pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    // Más conexiones para soportar concurrencia + lifetime corto para evitar
    // que Railway corte conexiones idle largas
    max: 20,
    min: 2,                         // mantener 2 conexiones siempre vivas
    idleTimeoutMillis: 10_000,      // bajar idle: cierra y reabre rápido
    connectionTimeoutMillis: 15_000, // 15s para CONECTAR
    statement_timeout: 20_000,      // 20s máx por query individual (no cuelga indefinido)
    query_timeout: 20_000,          // doble seguridad
    keepAlive: true,
    keepAliveInitialDelayMillis: 5_000,
    allowExitOnIdle: false,
  })
  console.log(`[pg] pool creado (host: ${(DATABASE_URL.match(/@([^:/]+)/) || [])[1] || '?'})`)
  pool.on('error', (err) => {
    console.log('Postgres pool error:', err.message)
    // Si el pool se daña, lo invalidamos para que el siguiente getPool() lo recree
    if (/connection terminated|timeout|ECONNRESET|EPIPE/i.test(err.message || '')) {
      try { pool.end().catch(() => {}) } catch {}
      pool = null
      console.log('🔄 Pool Postgres invalidado — se recreará en el próximo query')
    }
  })
  return pool
}

async function query(text, params = [], _retries = 1) {
  const p = getPool()
  if (!p) return null
  try {
    const res = await p.query(text, params)
    return res
  } catch (e) {
    const msg = String(e?.message || '')
    // Retry una vez si fue timeout/conexión rota — pool se recrea automáticamente
    const retryable = /timeout|connection terminated|ECONNRESET|EPIPE|server closed/i.test(msg)
    if (retryable && _retries > 0) {
      console.log(`🔄 Postgres reintento (${msg.slice(0,60)})`)
      // Invalidar pool y esperar 500ms antes de reintentar
      try { await p.end().catch(() => {}) } catch {}
      pool = null
      await new Promise(r => setTimeout(r, 500))
      return query(text, params, _retries - 1)
    }
    console.log('Postgres query error:', msg, '\nSQL:', text.slice(0, 120))
    throw e
  }
}

async function close() {
  if (pool) {
    await pool.end().catch(() => {})
    pool = null
  }
}

// ── SCHEMA: crea las tablas si no existen ──
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS karma (
  group_jid TEXT NOT NULL,
  user_jid  TEXT NOT NULL,
  points    INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_jid, user_jid)
);
CREATE INDEX IF NOT EXISTS karma_user_idx ON karma(user_jid);

CREATE TABLE IF NOT EXISTS marriages (
  jid1 TEXT NOT NULL,
  jid2 TEXT NOT NULL,
  since TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (jid1, jid2)
);
CREATE INDEX IF NOT EXISTS marriages_j1_idx ON marriages(jid1);
CREATE INDEX IF NOT EXISTS marriages_j2_idx ON marriages(jid2);

CREATE TABLE IF NOT EXISTS users (
  user_key TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS group_state (
  group_jid TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_memory (
  group_jid TEXT NOT NULL,
  msg_idx INTEGER NOT NULL,
  sender TEXT,
  text TEXT,
  mtype TEXT,
  ts BIGINT,
  PRIMARY KEY (group_jid, msg_idx)
);
CREATE INDEX IF NOT EXISTS chat_memory_group_ts_idx ON chat_memory(group_jid, ts);

CREATE TABLE IF NOT EXISTS chat_memory_meta (
  group_jid TEXT PRIMARY KEY,
  name TEXT,
  next_msg_idx INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Histórico GLOBAL de mensajes por usuario (cross-group).
-- Append-only: cada vez que un usuario escribe (texto o audio transcrito), aquí queda.
-- Sirve para que el bot tenga memoria larga de QUÉ HABLA cada usuario.
CREATE TABLE IF NOT EXISTS user_messages (
  id BIGSERIAL PRIMARY KEY,
  user_jid TEXT NOT NULL,
  ts BIGINT NOT NULL,
  text TEXT NOT NULL,
  group_jid TEXT,
  mtype TEXT DEFAULT 'text'
);
CREATE INDEX IF NOT EXISTS user_messages_jid_ts_idx ON user_messages(user_jid, ts DESC);

-- Documentos (PDFs / páginas web largas) indexados por grupo.
-- Cada documento se trocea en chunks para Q&A.
CREATE TABLE IF NOT EXISTS documents (
  id BIGSERIAL PRIMARY KEY,
  group_jid TEXT NOT NULL,
  user_jid TEXT,
  title TEXT,
  source TEXT,        -- 'pdf' | 'web' | 'youtube'
  url TEXT,           -- url original si aplica
  total_pages INTEGER,
  total_chunks INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS documents_group_idx ON documents(group_jid, created_at DESC);

CREATE TABLE IF NOT EXISTS document_chunks (
  id BIGSERIAL PRIMARY KEY,
  doc_id BIGINT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  chunk_idx INTEGER NOT NULL,
  page_num INTEGER,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS document_chunks_doc_idx ON document_chunks(doc_id, chunk_idx);

-- Conocimiento personalizado inyectado por el creador (Ache).
-- El bot lo lee como si fuera memoria propia. No se borra al actualizar el perfil.
CREATE TABLE IF NOT EXISTS custom_facts (
  id BIGSERIAL PRIMARY KEY,
  scope TEXT NOT NULL,         -- 'user' | 'group'
  target_key TEXT NOT NULL,    -- jid del user O group_jid
  content TEXT NOT NULL,
  added_by TEXT,               -- jid de quien lo agregó (siempre Ache)
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS custom_facts_scope_target_idx ON custom_facts(scope, target_key);

-- "Shit tests" — situaciones sociales/pruebas que el bot lanza al usuario.
-- El usuario responde y el bot califica del 1 al 10.
CREATE TABLE IF NOT EXISTS shit_tests (
  id BIGSERIAL PRIMARY KEY,
  scenario TEXT NOT NULL,
  category TEXT,
  ideal_examples TEXT,
  difficulty INTEGER DEFAULT 2,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS shit_tests_cat_idx ON shit_tests(category);

-- Sesiones activas: un test por usuario a la vez
CREATE TABLE IF NOT EXISTS shit_test_sessions (
  user_jid TEXT PRIMARY KEY,
  test_id BIGINT NOT NULL REFERENCES shit_tests(id) ON DELETE CASCADE,
  group_jid TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Histórico de respuestas (para stats)
CREATE TABLE IF NOT EXISTS shit_test_history (
  id BIGSERIAL PRIMARY KEY,
  user_jid TEXT NOT NULL,
  test_id BIGINT,
  response TEXT,
  score INTEGER,
  feedback TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS shit_test_history_user_idx ON shit_test_history(user_jid, created_at DESC);
`

async function ensureSchema() {
  if (!isEnabled()) return false
  console.log('[pg] ensureSchema: enviando CREATE TABLE IF NOT EXISTS...')
  const p = getPool()
  if (!p) return false
  // Usar un client dedicado SIN statement_timeout para que el DDL nunca se corte.
  // (El statement_timeout del pool aplica a queries normales, pero DDL puede ser lento
  //  en Railway si hay locks o latencia y NO debe matarse a la mitad.)
  let client = null
  try {
    client = await Promise.race([
      p.connect(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('connect timeout 15s')), 15000))
    ])
    await client.query('SET statement_timeout = 0')
    await Promise.race([
      client.query(SCHEMA_SQL),
      new Promise((_, rej) => setTimeout(() => rej(new Error('schema timeout 60s')), 60000))
    ])
    console.log('Postgres schema OK')
    return true
  } catch (e) {
    console.log('Postgres ensureSchema error:', e.message)
    return false
  } finally {
    try { if (client) client.release() } catch {}
  }
}

// ── KARMA ──
async function pgLoadKarma() {
  const res = await query('SELECT group_jid, user_jid, points FROM karma')
  if (!res) return null
  const out = {}
  for (const r of res.rows) {
    if (!out[r.group_jid]) out[r.group_jid] = {}
    // El bot espera un número raw (no { points: N }). El JSON original así lo guarda.
    out[r.group_jid][r.user_jid] = Number(r.points) || 0
  }
  return out
}

async function pgSaveKarma(karmaData) {
  if (!isEnabled()) return false
  const entries = []
  for (const [groupJid, users] of Object.entries(karmaData || {})) {
    for (const [userJid, val] of Object.entries(users || {})) {
      const points = typeof val === 'number' ? val : (val?.points ?? 0)
      entries.push({ groupJid, userJid, points })
    }
  }
  if (!entries.length) return true
  const p = getPool()
  const client = await p.connect()
  try {
    await client.query('BEGIN')
    // Upsert batch
    for (const e of entries) {
      await client.query(
        `INSERT INTO karma(group_jid, user_jid, points) VALUES($1,$2,$3)
         ON CONFLICT (group_jid, user_jid) DO UPDATE SET points = EXCLUDED.points, updated_at = NOW()`,
        [e.groupJid, e.userJid, e.points]
      )
    }
    await client.query('COMMIT')
    return true
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    console.log('pgSaveKarma error:', e.message)
    return false
  } finally {
    client.release()
  }
}

// ── MARRIAGES ──
async function pgLoadMarriages() {
  const res = await query('SELECT jid1, jid2, EXTRACT(EPOCH FROM since)*1000 AS since_ms FROM marriages')
  if (!res) return null
  const out = {}
  for (const r of res.rows) {
    // Formato JSON original: { spouse, date } — mantener compatibilidad
    out[r.jid1] = { spouse: r.jid2, date: Number(r.since_ms) }
    out[r.jid2] = { spouse: r.jid1, date: Number(r.since_ms) }
  }
  return out
}

async function pgSaveMarriages(data) {
  if (!isEnabled()) return false
  // Convert structure to unique (jid1, jid2) pairs (lex order to avoid dup)
  const pairs = new Set()
  for (const [jid, info] of Object.entries(data || {})) {
    // Acepta tanto el formato nuevo {spouse,date} como el legado {partner,since}
    const sp = info?.spouse || info?.partner
    const dt = info?.date || info?.since
    if (!sp) continue
    const [a, b] = [jid, sp].sort()
    pairs.add(`${a}||${b}||${dt || Date.now()}`)
  }
  const p = getPool()
  const client = await p.connect()
  try {
    await client.query('BEGIN')
    await client.query('DELETE FROM marriages')
    for (const pair of pairs) {
      const [a, b, since] = pair.split('||')
      await client.query(
        `INSERT INTO marriages(jid1, jid2, since) VALUES($1,$2, to_timestamp($3/1000.0))`,
        [a, b, since]
      )
    }
    await client.query('COMMIT')
    return true
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    console.log('pgSaveMarriages error:', e.message)
    return false
  } finally {
    client.release()
  }
}

// ── USERS (perfil completo en JSONB) ──
async function pgLoadUsers() {
  const res = await query('SELECT user_key, data FROM users')
  if (!res) return null
  const out = {}
  for (const r of res.rows) out[r.user_key] = r.data
  return out
}

async function pgSaveUsers(data) {
  if (!isEnabled()) return false
  const p = getPool()
  const client = await p.connect()
  try {
    await client.query('BEGIN')
    for (const [key, profile] of Object.entries(data || {})) {
      await client.query(
        `INSERT INTO users(user_key, data) VALUES($1, $2)
         ON CONFLICT (user_key) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
        [key, profile]
      )
    }
    await client.query('COMMIT')
    return true
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    console.log('pgSaveUsers error:', e.message)
    return false
  } finally {
    client.release()
  }
}

// ── GROUP STATE ──
async function pgLoadGroupState() {
  const res = await query('SELECT group_jid, data FROM group_state')
  if (!res) return null
  const out = {}
  for (const r of res.rows) out[r.group_jid] = r.data
  return out
}

async function pgSaveGroupState(data) {
  if (!isEnabled()) return false
  const p = getPool()
  const client = await p.connect()
  try {
    await client.query('BEGIN')
    for (const [jid, state] of Object.entries(data || {})) {
      await client.query(
        `INSERT INTO group_state(group_jid, data) VALUES($1, $2)
         ON CONFLICT (group_jid) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
        [jid, state]
      )
    }
    await client.query('COMMIT')
    return true
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    console.log('pgSaveGroupState error:', e.message)
    return false
  } finally {
    client.release()
  }
}

// ── CHAT MEMORY ──
async function pgLoadChatMemory() {
  const res = await query(`
    SELECT cm.group_jid, cmm.name, cm.msg_idx, cm.sender, cm.text, cm.mtype, cm.ts
    FROM chat_memory cm
    LEFT JOIN chat_memory_meta cmm ON cmm.group_jid = cm.group_jid
    ORDER BY cm.group_jid, cm.msg_idx
  `)
  if (!res) return null
  const out = {}
  for (const r of res.rows) {
    if (!out[r.group_jid]) out[r.group_jid] = { name: r.name || '', messages: [] }
    out[r.group_jid].messages.push({
      sender: r.sender,
      text: r.text,
      type: r.mtype,
      ts: Number(r.ts),
    })
  }
  return out
}

// Lock global para serializar saves concurrentes y evitar PK conflicts
let _saveChatMemoryLock = Promise.resolve()
async function pgSaveChatMemory(data) {
  // Encadenar para serializar
  const myTurn = _saveChatMemoryLock.then(() => _doSaveChatMemory(data))
  _saveChatMemoryLock = myTurn.catch(() => {}) // no propagar fallos
  return myTurn
}

async function _doSaveChatMemory(data) {
  if (!isEnabled()) return false
  const p = getPool()
  const client = await p.connect()
  try {
    await client.query('BEGIN')
    for (const [groupJid, info] of Object.entries(data || {})) {
      const msgs = info?.messages || []
      await client.query('DELETE FROM chat_memory WHERE group_jid = $1', [groupJid])
      await client.query(
        `INSERT INTO chat_memory_meta(group_jid, name, next_msg_idx) VALUES($1, $2, $3)
         ON CONFLICT (group_jid) DO UPDATE SET name = EXCLUDED.name, next_msg_idx = EXCLUDED.next_msg_idx, updated_at = NOW()`,
        [groupJid, info?.name || '', msgs.length]
      )
      let idx = 0
      for (const m of msgs) {
        // ON CONFLICT como defensa contra race conditions
        await client.query(
          `INSERT INTO chat_memory(group_jid, msg_idx, sender, text, mtype, ts)
           VALUES($1, $2, $3, $4, $5, $6)
           ON CONFLICT (group_jid, msg_idx) DO UPDATE SET
             sender = EXCLUDED.sender, text = EXCLUDED.text, mtype = EXCLUDED.mtype, ts = EXCLUDED.ts`,
          [groupJid, idx++, m.sender || '', m.text || '', m.type || 'text', m.ts || 0]
        )
      }
    }
    await client.query('COMMIT')
    return true
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    // Silenciar errores de PK duplicate (race esperada)
    if (!/duplicate key|chat_memory_pkey/i.test(e.message || '')) {
      console.log('pgSaveChatMemory error:', e.message)
    }
    return false
  } finally {
    client.release()
  }
}

// ── USER MESSAGES (histórico cross-group append-only) ──

/**
 * Inserta un mensaje en el histórico global del usuario.
 * Append-only: nunca actualiza, solo agrega.
 */
async function pgAppendUserMessage({ userJid, text, ts, groupJid, mtype = 'text' }) {
  if (!isEnabled() || !userJid || !text) return false
  try {
    await query(
      `INSERT INTO user_messages (user_jid, ts, text, group_jid, mtype)
       VALUES ($1, $2, $3, $4, $5)`,
      [userJid, ts || Date.now(), String(text).slice(0, 2000), groupJid || null, mtype]
    )
    return true
  } catch (e) {
    console.log('pgAppendUserMessage error:', e.message)
    return false
  }
}

/**
 * Carga los últimos N mensajes de un usuario.
 */
async function pgLoadUserMessages(userJid, limit = 50) {
  if (!isEnabled() || !userJid) return []
  try {
    const res = await query(
      `SELECT text, ts, group_jid, mtype
       FROM user_messages
       WHERE user_jid = $1
       ORDER BY ts DESC
       LIMIT $2`,
      [userJid, Math.min(limit, 500)]
    )
    if (!res?.rows) return []
    return res.rows.map(r => ({
      text: r.text,
      ts: Number(r.ts),
      groupJid: r.group_jid || '',
      type: r.mtype || 'text',
    })).reverse() // del más viejo al más nuevo
  } catch (e) {
    console.log('pgLoadUserMessages error:', e.message)
    return []
  }
}

/**
 * Busca usuarios cuyo histórico contenga el query (case-insensitive).
 * Devuelve hasta `limit` userJids con conteo de matches y último mensaje.
 */
async function pgSearchUserMessages(queryText, limit = 5) {
  if (!isEnabled() || !queryText || queryText.length < 2) return []
  try {
    const res = await query(
      `SELECT user_jid, COUNT(*)::int AS matches, MAX(ts) AS last_ts
       FROM user_messages
       WHERE text ILIKE $1
       GROUP BY user_jid
       ORDER BY matches DESC, last_ts DESC
       LIMIT $2`,
      [`%${queryText}%`, Math.min(limit, 20)]
    )
    if (!res?.rows) return []
    return res.rows.map(r => ({
      userJid: r.user_jid,
      matches: r.matches,
      lastTs: Number(r.last_ts),
    }))
  } catch (e) {
    console.log('pgSearchUserMessages error:', e.message)
    return []
  }
}

/**
 * Cuenta mensajes totales de un usuario.
 */
async function pgCountUserMessages(userJid) {
  if (!isEnabled() || !userJid) return 0
  try {
    const res = await query(
      `SELECT COUNT(*)::int AS c FROM user_messages WHERE user_jid = $1`,
      [userJid]
    )
    return Number(res?.rows?.[0]?.c || 0)
  } catch (e) {
    return 0
  }
}

// ── DOCUMENTS Q&A ──

async function pgInsertDocument({ groupJid, userJid, title, source, url, totalPages, totalChunks, chunks }) {
  if (!isEnabled()) return null
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    const docRes = await client.query(
      `INSERT INTO documents (group_jid, user_jid, title, source, url, total_pages, total_chunks)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [groupJid, userJid || null, title || null, source, url || null, totalPages || null, totalChunks || chunks.length]
    )
    const docId = docRes.rows[0].id
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i]
      await client.query(
        `INSERT INTO document_chunks (doc_id, chunk_idx, page_num, text) VALUES ($1, $2, $3, $4)`,
        [docId, i, c.pageNum || null, c.text]
      )
    }
    await client.query('COMMIT')
    return docId
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    console.log('pgInsertDocument error:', e.message)
    return null
  } finally {
    client.release()
  }
}

async function pgGetLatestDocument(groupJid) {
  if (!isEnabled() || !groupJid) return null
  try {
    const res = await query(
      `SELECT id, title, source, url, total_pages, total_chunks, created_at
       FROM documents WHERE group_jid = $1 ORDER BY created_at DESC LIMIT 1`,
      [groupJid]
    )
    return res?.rows?.[0] || null
  } catch { return null }
}

async function pgGetDocumentChunks(docId) {
  if (!isEnabled() || !docId) return []
  try {
    const res = await query(
      `SELECT chunk_idx, page_num, text FROM document_chunks WHERE doc_id = $1 ORDER BY chunk_idx`,
      [docId]
    )
    return res?.rows || []
  } catch { return [] }
}

async function pgDeleteDocument(docId) {
  if (!isEnabled() || !docId) return false
  try {
    await query(`DELETE FROM documents WHERE id = $1`, [docId])
    return true
  } catch { return false }
}

// ── CUSTOM FACTS (saveinfo) ──

// Límite suave por target: cuando llega a 2000, se borran los más viejos
// para mantener calidad. Postgres aguanta más, pero los facts antiguos
// pierden relevancia y el AI prompt no debería procesar miles.
const CUSTOM_FACTS_CAP_PER_TARGET = 2000

async function pgInsertCustomFact({ scope, targetKey, content, addedBy }) {
  if (!isEnabled() || !targetKey || !content) return null
  try {
    const res = await query(
      `INSERT INTO custom_facts (scope, target_key, content, added_by) VALUES ($1,$2,$3,$4) RETURNING id`,
      [scope, targetKey, String(content).slice(0, 2000), addedBy || null]
    )
    // Auto-cleanup: si pasa del cap, borrar los más viejos para mantener calidad
    try {
      await query(
        `DELETE FROM custom_facts
         WHERE id IN (
           SELECT id FROM custom_facts
           WHERE scope = $1 AND target_key = $2
           ORDER BY created_at DESC
           OFFSET $3
         )`,
        [scope, targetKey, CUSTOM_FACTS_CAP_PER_TARGET]
      )
    } catch {}
    return res?.rows?.[0]?.id || null
  } catch (e) { console.log('pgInsertCustomFact error:', e.message); return null }
}

async function pgCountCustomFacts({ scope, targetKey }) {
  if (!isEnabled() || !targetKey) return 0
  try {
    const res = await query(
      `SELECT COUNT(*)::int AS c FROM custom_facts WHERE scope = $1 AND target_key = $2`,
      [scope, targetKey]
    )
    return Number(res?.rows?.[0]?.c || 0)
  } catch { return 0 }
}

async function pgGetCustomFacts({ scope, targetKey, limit = 50 }) {
  if (!isEnabled() || !targetKey) return []
  try {
    const res = await query(
      `SELECT id, content, added_by, created_at FROM custom_facts
       WHERE scope = $1 AND target_key = $2
       ORDER BY created_at DESC LIMIT $3`,
      [scope, targetKey, Math.min(limit, 500)]
    )
    return res?.rows || []
  } catch { return [] }
}

async function pgDeleteCustomFactsForTarget({ scope, targetKey }) {
  if (!isEnabled() || !targetKey) return 0
  try {
    const res = await query(`DELETE FROM custom_facts WHERE scope = $1 AND target_key = $2`, [scope, targetKey])
    return res?.rowCount || 0
  } catch (e) { console.log('pgDeleteCustomFactsForTarget:', e.message); return 0 }
}

async function pgDeleteCustomFactById(id) {
  if (!isEnabled() || !id) return false
  try {
    await query(`DELETE FROM custom_facts WHERE id = $1`, [id])
    return true
  } catch { return false }
}

// ── SHIT TESTS ──

async function pgSeedShitTests(scenarios) {
  if (!isEnabled() || !scenarios?.length) return 0
  try {
    const count = await query(`SELECT COUNT(*)::int AS c FROM shit_tests`)
    const existing = count?.rows?.[0]?.c || 0
    if (existing >= scenarios.length) return 0
    let inserted = 0
    for (const s of scenarios) {
      const exists = await query(`SELECT id FROM shit_tests WHERE scenario = $1 LIMIT 1`, [s.scenario])
      if (exists?.rows?.length) continue
      await query(
        `INSERT INTO shit_tests (scenario, category, ideal_examples, difficulty) VALUES ($1,$2,$3,$4)`,
        [s.scenario, s.category || 'general', JSON.stringify(s.ideal_examples || []), s.difficulty || 2]
      )
      inserted++
    }
    return inserted
  } catch (e) { console.log('pgSeedShitTests error:', e.message); return 0 }
}

async function pgGetRandomShitTest(excludeIds = [], targetDifficulty = null, requiredCategory = null) {
  if (!isEnabled()) return null
  try {
    const params = [...(excludeIds || [])]
    let where = '1=1'
    if (excludeIds?.length) {
      where += ` AND id NOT IN (${excludeIds.map((_,i) => '$'+(i+1)).join(',')})`
    }
    if (targetDifficulty != null && targetDifficulty >= 1 && targetDifficulty <= 5) {
      const minDiff = Math.max(1, targetDifficulty - 1)
      const maxDiff = Math.min(5, targetDifficulty + 1)
      params.push(minDiff, maxDiff)
      where += ` AND difficulty BETWEEN $${params.length - 1} AND $${params.length}`
    }
    if (requiredCategory) {
      params.push(requiredCategory)
      where += ` AND category = $${params.length}`
    }
    const res = await query(
      `SELECT id, scenario, category, ideal_examples, difficulty FROM shit_tests
       WHERE ${where}
       ORDER BY RANDOM() LIMIT 1`,
      params
    )
    // Fallbacks: si la combinación es demasiado restrictiva
    if (!res?.rows?.[0]) {
      if (requiredCategory) return pgGetRandomShitTest(excludeIds, targetDifficulty, null)
      if (targetDifficulty) return pgGetRandomShitTest(excludeIds, null, null)
    }
    return res?.rows?.[0] || null
  } catch (e) { console.log('pgGetRandomShitTest:', e.message); return null }
}

async function pgStartShitTestSession({ userJid, testId, groupJid }) {
  if (!isEnabled()) return false
  try {
    await query(
      `INSERT INTO shit_test_sessions (user_jid, test_id, group_jid) VALUES ($1,$2,$3)
       ON CONFLICT (user_jid) DO UPDATE SET test_id = EXCLUDED.test_id, group_jid = EXCLUDED.group_jid, started_at = NOW()`,
      [userJid, testId, groupJid]
    )
    return true
  } catch (e) { console.log('pgStartShitTestSession:', e.message); return false }
}

async function pgGetActiveShitTestSession(userJid) {
  if (!isEnabled() || !userJid) return null
  try {
    const res = await query(
      `SELECT s.user_jid, s.test_id, s.group_jid, s.started_at,
              t.scenario, t.category, t.ideal_examples
       FROM shit_test_sessions s
       JOIN shit_tests t ON t.id = s.test_id
       WHERE s.user_jid = $1
       AND s.started_at > NOW() - INTERVAL '2 minutes'`,
      [userJid]
    )
    return res?.rows?.[0] || null
  } catch { return null }
}

async function pgEndShitTestSession(userJid) {
  if (!isEnabled() || !userJid) return false
  try { await query(`DELETE FROM shit_test_sessions WHERE user_jid = $1`, [userJid]); return true }
  catch { return false }
}

async function pgSaveShitTestResponse({ userJid, testId, response, score, feedback }) {
  if (!isEnabled()) return null
  try {
    const res = await query(
      `INSERT INTO shit_test_history (user_jid, test_id, response, score, feedback) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [userJid, testId, String(response).slice(0, 1500), Number(score) || 0, String(feedback || '').slice(0, 2000)]
    )
    return res?.rows?.[0]?.id || null
  } catch (e) { console.log('pgSaveShitTestResponse:', e.message); return null }
}

async function pgGetShitTestStats(userJid) {
  if (!isEnabled() || !userJid) return null
  try {
    const res = await query(
      `SELECT COUNT(*)::int AS total,
              ROUND(AVG(score)::numeric, 2)::float AS avg_score,
              MAX(score) AS best_score,
              MIN(score) AS worst_score
       FROM shit_test_history WHERE user_jid = $1`,
      [userJid]
    )
    return res?.rows?.[0] || null
  } catch { return null }
}

async function pgGetUserPastTestIds(userJid, limit = 20) {
  if (!isEnabled() || !userJid) return []
  try {
    const res = await query(
      `SELECT DISTINCT test_id FROM shit_test_history WHERE user_jid = $1 ORDER BY test_id LIMIT $2`,
      [userJid, limit]
    )
    return res?.rows?.map(r => Number(r.test_id)) || []
  } catch { return [] }
}

module.exports = {
  isEnabled,
  getPool,
  query,
  close,
  ensureSchema,
  pgLoadKarma, pgSaveKarma,
  pgLoadMarriages, pgSaveMarriages,
  pgLoadUsers, pgSaveUsers,
  pgLoadGroupState, pgSaveGroupState,
  pgLoadChatMemory, pgSaveChatMemory,
  pgAppendUserMessage, pgLoadUserMessages, pgSearchUserMessages, pgCountUserMessages,
  pgInsertDocument, pgGetLatestDocument, pgGetDocumentChunks, pgDeleteDocument,
  pgInsertCustomFact, pgGetCustomFacts, pgDeleteCustomFactsForTarget, pgDeleteCustomFactById, pgCountCustomFacts,
  pgSeedShitTests, pgGetRandomShitTest, pgStartShitTestSession, pgGetActiveShitTestSession,
  pgEndShitTestSession, pgSaveShitTestResponse, pgGetShitTestStats, pgGetUserPastTestIds,
  CUSTOM_FACTS_CAP_PER_TARGET,
}
