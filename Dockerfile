FROM node:18-slim AS builder

WORKDIR /app

# Install frontend deps
COPY frontend/package*.json ./frontend/
RUN cd frontend && npm install

# Copy frontend source
COPY frontend ./frontend

# Build Angular app
RUN cd frontend && chmod +x ./node_modules/.bin/ng && ./node_modules/.bin/ng build --configuration=production

# ---------- Production image ----------
FROM node:18-slim

# Install Chromium + fonts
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

# Install backend deps
COPY backend/package*.json ./backend/
RUN cd backend && npm install --omit=dev

# Copy backend source
COPY backend ./backend

# Copy built frontend from builder
COPY --from=builder /app/frontend/dist ./frontend/dist

EXPOSE 10000

CMD ["node", "backend/server.js"]  
