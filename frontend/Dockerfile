# ==============================================================================
# KaşifHarita AI — React 19 + Vite Frontend Multi-Stage Dockerfile
# Build context: repository root (.) so Vite can bundle shared data/provinces_tr.json
# ==============================================================================

# --- Stage 1: Build ---
FROM node:22-alpine AS builder

WORKDIR /workspace

# Install frontend dependencies with clean lockfile caching
COPY frontend/package.json frontend/package-lock.json ./frontend/
WORKDIR /workspace/frontend
RUN npm ci

# Copy shared 81-province dataset and frontend source
COPY data /workspace/data
COPY frontend /workspace/frontend

ARG VITE_API_BASE_URL=http://localhost:8000/api/v1
ARG VITE_BASE_PATH=./
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_BASE_PATH=$VITE_BASE_PATH

RUN npm run build

# --- Stage 2: Serve static bundle via Nginx ---
FROM nginx:1.27-alpine AS runner

# Production Nginx config (gzip, SPA history fallback, PWA & immutable asset caching)
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

COPY --from=builder /workspace/frontend/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
