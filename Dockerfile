# ── Botsito V4 — Dockerfile multi-stage ──
# Stage 1: Builder — instala deps y compila
FROM node:20-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip ffmpeg curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copiar package.json primero para aprovechar el cache
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund || npm install --omit=dev --no-audit --no-fund

# Copiar el resto del código
COPY . .

# ── Stage 2: Runtime — imagen final más liviana ──
FROM node:20-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 ffmpeg ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copiar node_modules y código desde el builder
COPY --from=builder /app /app

# Crear directorios para datos locales/cache
RUN mkdir -p /app/.data /app/auth_info /app/.cache /app/bin

# Exponer el puerto del web server
EXPOSE 8080

# Health check — el endpoint /health debería responder 200
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD curl -fsS http://localhost:8080/health || exit 1

# Corre como root (el bot escribe en su propia carpeta: .cache, .data, bin, etc.)
# Entrypoint (cada servicio Railway sobreescribe con su propio Start Command)
CMD ["node", "telegram-bot.js"]
