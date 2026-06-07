// ============================================================
// MIGRATE — lee los .data/*.json y los inserta en Postgres.
// Uso:
//   node scripts/migrate-json-to-pg.js
// Requiere DATABASE_URL configurado en .env.
// Es idempotente: puedes correrlo varias veces, sobreescribe.
// ============================================================

require('dotenv').config()

const storage = require('../src/data/storage')
const pg = require('../src/data/postgres')
const fs = require('fs/promises')

async function main() {
  if (!pg.isEnabled()) {
    console.error('❌ DATABASE_URL no configurado. Agrega DATABASE_URL=... a tu .env')
    process.exit(1)
  }

  console.log('📦 Inicializando schema...')
  const ok = await pg.ensureSchema()
  if (!ok) {
    console.error('❌ No pude crear el schema. Revisa la conexión.')
    process.exit(1)
  }

  // ── Cargar JSON ──
  console.log('📥 Leyendo .data/*.json...')
  const readSafe = async (file) => {
    try {
      const raw = await fs.readFile(file, 'utf-8')
      return JSON.parse(raw)
    } catch {
      return null
    }
  }

  const karma = await readSafe(storage.FILES.karma)
  const marriages = await readSafe(storage.FILES.marriages)
  const users = await readSafe(storage.FILES.users)
  const groupState = await readSafe(storage.FILES.groupState)
  const chatMemory = await readSafe(storage.FILES.chatMemory)

  console.log(`  karma:        ${karma ? Object.keys(karma).length + ' grupos' : 'no encontrado'}`)
  console.log(`  marriages:    ${marriages ? Object.keys(marriages).length + ' entradas' : 'no encontrado'}`)
  console.log(`  users:        ${users ? Object.keys(users).length + ' usuarios' : 'no encontrado'}`)
  console.log(`  group_state:  ${groupState ? Object.keys(groupState).length + ' grupos' : 'no encontrado'}`)
  console.log(`  chat_memory:  ${chatMemory ? Object.keys(chatMemory).length + ' grupos' : 'no encontrado'}`)

  // ── Migrar ──
  console.log('\n🚚 Migrando a Postgres...')

  if (karma) {
    process.stdout.write('  karma...')
    await pg.pgSaveKarma(karma)
    console.log(' ✅')
  }
  if (marriages) {
    process.stdout.write('  marriages...')
    await pg.pgSaveMarriages(marriages)
    console.log(' ✅')
  }
  if (users) {
    process.stdout.write('  users...')
    await pg.pgSaveUsers(users)
    console.log(' ✅')
  }
  if (groupState) {
    process.stdout.write('  group_state...')
    await pg.pgSaveGroupState(groupState)
    console.log(' ✅')
  }
  if (chatMemory) {
    process.stdout.write('  chat_memory...')
    await pg.pgSaveChatMemory(chatMemory)
    console.log(' ✅')
  }

  // ── Verificación ──
  console.log('\n🔎 Verificando datos en Postgres...')
  const checks = [
    ['karma',       'SELECT COUNT(*) AS n FROM karma'],
    ['marriages',   'SELECT COUNT(*) AS n FROM marriages'],
    ['users',       'SELECT COUNT(*) AS n FROM users'],
    ['group_state', 'SELECT COUNT(*) AS n FROM group_state'],
    ['chat_memory', 'SELECT COUNT(*) AS n FROM chat_memory'],
  ]
  for (const [name, sql] of checks) {
    try {
      const res = await pg.query(sql)
      console.log(`  ${name.padEnd(14)} → ${res.rows[0].n} filas`)
    } catch (e) {
      console.log(`  ${name.padEnd(14)} → ERROR: ${e.message}`)
    }
  }

  await pg.close()
  console.log('\n✅ Migración terminada.')
  console.log('Tip: ahora puedes arrancar el bot normal y leerá/escribirá en Postgres.')
}

main().catch(err => {
  console.error('❌ Error fatal:', err.message)
  process.exit(1)
})
