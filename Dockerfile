# ── Botsito V4 — Dockerfile (single-stage, liviano y rápido de buildear) ──
FROM node:20-slim

# Dependencias del sistema: python3 (yt-dlp), ffmpeg (audio/video), curl
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 ffmpeg curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Instalar deps primero (aprovecha cache de capas)
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund

# Copiar el resto del código
COPY . .

# Carpetas escribibles que el bot usa en runtime
RUN mkdir -p /app/.data /app/auth_info /app/.cache /app/bin

EXPOSE 8080

# Corre como root (el bot escribe en su propia carpeta).
# Cada servicio de Railway sobreescribe el CMD con su Start Command:
#   WhatsApp → node index.js   ·   Telegram/web → node telegram-bot.js
CMD ["node", "telegram-bot.js"]
