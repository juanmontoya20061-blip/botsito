# 🚂 Setup Railway + Postgres

Guía paso a paso para migrar el bot a Postgres (Railway) y opcionalmente desplegarlo allá.

---

## Parte 1 — Crear Postgres en Railway

1. Entra a https://railway.app y crea cuenta (gratis con GitHub).
2. **New Project** → **Provision PostgreSQL**.
3. Espera a que se cree el servicio Postgres (verás un cuadrito con un elefante).
4. Click el servicio Postgres → tab **Variables**.

Verás varias variables. Las dos importantes son:

- `DATABASE_URL` → URL interna (solo funciona si subes el bot a Railway).
- `DATABASE_PUBLIC_URL` → URL externa (funciona desde tu PC).

> **Para correr la migración desde tu PC, necesitas la pública.**
> Si no la ves, click "Connect" arriba a la derecha y copia "Public Networking" URL.

Ejemplo de cómo se ve:
```
postgresql://postgres:CONTRASEÑA@viaduct.proxy.rlwy.net:12345/railway
```

---

## Parte 2 — Configurar `.env` local

Abre tu `.env` y agrega:

```
GROQ_API_KEY=gsk_xxxxxxxxxxxxxxxxxxxxx
DATABASE_URL=postgresql://postgres:CONTRASEÑA@viaduct.proxy.rlwy.net:12345/railway
```

> ⚠️ Asegúrate de pegar la URL **completa**, sin espacios. La contraseña es parte de la URL.

---

## Parte 3 — Correr la migración

Con `DATABASE_URL` configurado:

```bash
node scripts/migrate-json-to-pg.js
```

Output esperado:
```
Storage: PostgreSQL activado
📦 Inicializando schema...
Postgres schema OK
📥 Leyendo .data/*.json...
  karma:        3 grupos
  marriages:    0 entradas
  users:        12 usuarios
  group_state:  5 grupos
  chat_memory:  3 grupos

🚚 Migrando a Postgres...
  karma... ✅
  users... ✅
  ...

🔎 Verificando datos en Postgres...
  karma          → 47 filas
  marriages      → 0 filas
  ...

✅ Migración terminada.
```

Si falla:
- "ECONNREFUSED" → URL incorrecta o el servicio Postgres no está activo.
- "password authentication failed" → contraseña en URL mal copiada.
- "SSL required" → ya lo manejamos (`ssl: { rejectUnauthorized: false }` en `src/data/postgres.js`).

---

## Parte 4 — Arrancar el bot

```bash
npm start
```

Verás al arrancar:
```
Storage: PostgreSQL activado
Postgres schema OK
Bot conectado!
```

A partir de ahora, **el bot escribe en JSON local Y en Postgres simultáneamente** (doble redundancia). Si Postgres se cae temporalmente, el JSON local sigue funcionando.

---

## Parte 5 (opcional) — Desplegar el bot en Railway

1. En Railway, click **New** → **Empty Service**.
2. Tab **Settings** → **Source** → conecta tu repo de GitHub (necesitas hacer push del bot primero).
3. Tab **Variables** → agrega:
   - `GROQ_API_KEY` (copia de tu .env local)
   - `ELEVENLABS_API_KEY` (si vas a usar clonación de voz)
   - `DATABASE_URL` → click "Reference Variable" y elige `Postgres.DATABASE_URL` (la **interna**, en deploy sí funciona).
4. Railway detecta tu `Dockerfile` y construye.

> 🔑 **Importante:** WhatsApp/Baileys necesita la carpeta `auth_info/` para mantener la sesión. Si despliegas en Railway, esa carpeta se pierde al reiniciar. Necesitas:
> - **A)** Usar un **Volume** de Railway (Settings → Volumes → mount `/app/auth_info`).
> - **B)** Migrar las credenciales de auth a Postgres también (más trabajo).
>
> Sin esto, cada redeploy te pide escanear QR de nuevo.

---

## Troubleshooting

**El bot dice "Storage: JSON local" aunque puse DATABASE_URL**
→ El `.env` no se está leyendo. Verifica que `require('dotenv').config()` esté al inicio de `index.js` (ya está).

**Quiero volver a JSON puro temporalmente**
→ Comenta o borra la línea `DATABASE_URL=...` en tu `.env`. El bot reanuda con JSON.

**Postgres está caído**
→ El bot sigue escribiendo en JSON local. Cuando vuelva, las lecturas siguientes traen lo que tenga la DB. Las escrituras intermedias (mientras estuvo caída) están solo en JSON — corre la migración de nuevo para sincronizar.

**Cómo veo los datos en Postgres?**
→ En Railway, abre el servicio Postgres → tab **Data**. Te muestra las tablas y puedes hacer queries.
→ También puedes conectar **DBeaver** o **pgAdmin** con la URL externa.
