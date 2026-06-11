# 🤖 Botsito V4 — Telegram Edition (POC)

Versión proof-of-concept del bot en Telegram. **Corre en paralelo al de WhatsApp**, no lo afecta.

## 🚀 Setup (5 minutos)

### 1. Crear el bot en Telegram

1. Abrí Telegram en tu celular.
2. Buscá **@BotFather** y arrancá chat.
3. Mandale `/newbot`.
4. Te pide nombre (display name, ej: `Botsito V4`).
5. Te pide username (debe terminar en `bot`, ej: `Botsito_V4_bot` o `BotsitoAche_bot`).
6. Te devuelve un **token** tipo:
   ```
   7234567890:AAHk-LExampleToken...
   ```
7. **Guardá ese token** — no lo compartas con nadie.

### 2. Configurar tu .env

Abrí tu archivo `.env` (en la raíz del proyecto) y agregá:

```env
TELEGRAM_BOT_TOKEN=7234567890:AAHk-LExampleToken...
```

(El `GROQ_API_KEY` ya lo tenés del bot de WhatsApp — se reusa.)

### 3. Instalar dependencias

```bash
npm install
```

(Esto instala `grammy`, la librería de Telegram.)

### 4. Arrancar el bot

```bash
npm run telegram
```

Vas a ver:
```
🚀 Iniciando Botsito V4 — Telegram Edition...
✅ Bot @Botsito_V4_bot conectado a Telegram
📱 Mandale /start desde Telegram para empezar
```

### 5. Probarlo

Abrí Telegram, buscá tu bot por el username (`@Botsito_V4_bot`), mandale `/start`.

## 📋 Comandos disponibles (POC)

| Comando | Qué hace |
|---|---|
| `/start` | Bienvenida |
| `/menu` | Ver todos los comandos |
| `/ping` | Test de latencia |
| `/chat [mensaje]` | Habla con IA (con memoria por usuario) |
| `/chiste` | Chiste random con humor negro |
| `/fact` | Dato curioso |
| `/reset` | Limpia tu historial |

Además, **en chats privados** el bot responde a cualquier mensaje (sin comando).
**En grupos** solo responde si mencionás "botsito" o "bot", o si haces reply a un mensaje suyo.

## 🛠️ Para agregarlo a un grupo

1. Abrí el grupo.
2. Tocá el nombre del grupo → "Agregar miembros".
3. Buscá tu bot por username y agregalo.
4. Por default, **el bot solo ve mensajes que lo mencionan o son comandos**. Si querés que vea TODOS los mensajes, mandale a @BotFather:
   - `/mybots` → seleccioná tu bot → "Bot Settings" → "Group Privacy" → "Turn off"

## 🔄 Diferencias clave vs WhatsApp

| Cosa | WhatsApp (Baileys) | Telegram (grammy) |
|---|---|---|
| Bot oficial | ❌ no soportado | ✅ sí |
| Riesgo de ban | 🔴 alto | 🟢 cero |
| Stealth necesario | ✅ | ❌ |
| Mensajes/seg | 0.5 (con stealth) | 30+ |
| Nombre de usuario | número de teléfono | @username |
| Tu cuenta personal | mezclada | separada del bot |

## 🚧 Próximos pasos (cuando confirmes que funciona)

Si te late el POC, podemos migrar progresivamente del bot de WhatsApp:

1. **Shittests** — los 484 escenarios ya tienen su lógica, fácil de portar.
2. **Análisis de perfiles** — `analyzeProfile` se reusa tal cual.
3. **Memoria persistente** — pasar de `Map` en RAM a Postgres (reusa tu DB actual).
4. **Generación de imágenes/PDF/Word** — reusa pdfkit/docx.
5. **Stickers** — Telegram tiene su propia API de stickers (`sendSticker` con un `.webp`).
6. **Descarga de TikTok/IG** — `yt-dlp` funciona igual, solo cambia cómo se envía el video.

## 🆘 Si algo no funciona

- **"Falta TELEGRAM_BOT_TOKEN"** → revisá tu `.env`.
- **Bot no responde** → ¿lo agregaste a un grupo? ¿está corriendo? ¿el token es válido?
- **"Bot no encontrado"** → el username que pusiste en BotFather era distinto. Hablale de nuevo a BotFather → `/mybots` → ver tus bots.
- **Errores de Groq** → revisá tu `GROQ_API_KEY`.

## 📦 Deploy en Railway

Si querés ponerlo en producción 24/7:

1. Crear un proyecto nuevo en Railway (separado del de WhatsApp).
2. Conectar el mismo repo.
3. En "Settings" → "Deploy" → "Start Command": `npm run telegram`.
4. Agregar las env vars: `TELEGRAM_BOT_TOKEN`, `GROQ_API_KEY`, `DATABASE_URL` (opcional, si vas a usar DB).
5. Deploy.

Listo. El bot queda 24/7 sin riesgo de ban.
