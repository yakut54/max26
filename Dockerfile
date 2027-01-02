FROM node:24.13.0-bookworm AS app
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package.json package-lock.json ./
RUN npm ci && npx --no-install playwright install --with-deps chromium
COPY tsconfig.json vite.config.ts ./
COPY scripts ./scripts
COPY web ./web
RUN npm run typecheck && npm run build:web
RUN install -d -o node -g node -m 0700 /app/monitor-state
RUN install -d -o node -g node -m 0700 /data/uploads
ENV UPLOAD_DIR=/data/uploads
USER node
CMD ["npm", "run", "smoke"]

FROM app AS browser
USER root
RUN apt-get update && apt-get install -y --no-install-recommends xvfb x11vnc novnc websockify && rm -rf /var/lib/apt/lists/*
RUN install -d -o node -g node -m 0700 /profile
ENV DISPLAY=:99
USER node
CMD ["bash", "/app/scripts/browser-entrypoint.sh"]
