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
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

RUN npm run build

# --- Stage 2: Serve static bundle via Nginx ---
FROM nginx:1.27-alpine AS runner

# Configure SPA history fallback and sensible caching headers
RUN printf 'server {\n\
    listen 80;\n\
    server_name _;\n\
    root /usr/share/nginx/html;\n\
    index index.html;\n\
    location / {\n\
        try_files $uri $uri/ /index.html;\n\
    }\n\
}\n' > /etc/nginx/conf.d/default.conf

COPY --from=builder /workspace/frontend/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
