FROM node:24.13.0-bookworm
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package.json package-lock.json ./
RUN npm ci && npx --no-install playwright install --with-deps chromium
COPY tsconfig.json ./
COPY scripts ./scripts
RUN npm run typecheck
USER node
CMD ["npm", "run", "smoke"]
