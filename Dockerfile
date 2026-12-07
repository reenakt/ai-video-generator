FROM node:24-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium ffmpeg fonts-liberation fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /app && chown node:node /app
WORKDIR /app
COPY --chown=node:node package*.json ./
USER node
RUN npm ci
COPY --chown=node:node . .
ENV STUDIO_CHROME=/usr/bin/chromium STUDIO_FFPROBE=/usr/bin/ffprobe
CMD ["node", "studio/server.mjs"]
