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

# Copy backend package.json
COPY backend/package*.json ./backend/

# Install backend dependencies
RUN cd backend && npm install --omit=dev

# Copy full project
COPY . .

# Expose port
EXPOSE 10000

# Start backend
CMD ["node", "backend/server.js"]