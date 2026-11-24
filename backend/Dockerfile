# Build context: repo root
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci -w backend -w shared --omit=dev
COPY shared shared
COPY backend backend
COPY infra/tsa infra/tsa
WORKDIR /app/backend
EXPOSE 3000
CMD ["node", "--import", "tsx", "src/server.ts"]
