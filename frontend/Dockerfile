# Build context: repo root. One-shot: copies the build into the volume Caddy serves
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci -w frontend -w shared
COPY shared shared
COPY frontend frontend
ARG VITE_API_ORIGIN VITE_VERIFY_ORIGIN VITE_NOTARY_ORIGIN VITE_QUICK_EXIT_URL VITE_SHOW_SAMPLES VITE_SAFE_ORIGIN
RUN npm run build -w frontend

FROM busybox:1.37
COPY --from=build /app/frontend/dist /dist
CMD ["sh", "-c", "rm -rf /out/* && cp -r /dist/. /out/"]
