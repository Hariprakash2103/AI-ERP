# ---------- Build Angular ----------
FROM node:22-slim AS builder

WORKDIR /app/frontend

# Copy package files
COPY frontend/package*.json ./

# Install dependencies
RUN npm install --legacy-peer-deps

# Copy source
COPY frontend .

# Build Angular (defaults to same-origin /api for combined Docker deploys)
ARG API_URL=/api
ENV API_URL=$API_URL
RUN chmod -R 755 node_modules/.bin && \
    node scripts/set-env.js --prod && \
    ./node_modules/.bin/ng build --configuration=production

# ---------- Production ----------
FROM node:22-slim

# Install Chromium and fonts
RUN apt-get update && apt-get install -y \
    chromium \
    chromium-sandbox \
    fonts-noto \
    fonts-noto-cjk \
    fonts-noto-color-emoji \
    fonts-freefont-ttf \
 && rm -rf /var/lib/apt/lists/*

ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

WORKDIR /app

# Backend dependencies
COPY backend/package*.json ./backend/
WORKDIR /app/backend
RUN npm install --omit=dev

# Backend source
COPY backend .

# Frontend build
WORKDIR /app
COPY --from=builder /app/frontend/dist ./frontend/dist

EXPOSE 10000

CMD ["node", "backend/server.js"]
