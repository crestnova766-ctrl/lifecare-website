# LifeCare API image. Node 22 LTS (the test script's `node --test "tests/**/*.test.js"` glob needs Node >= 21;
# development uses Node 23). Production dependencies only.
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY . .

USER node
EXPOSE 5001
CMD ["node", "server.js"]
