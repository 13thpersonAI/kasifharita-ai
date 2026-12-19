# ==============================================================================
# KaşifHarita AI — Production FastAPI Operational AI Backend Dockerfile (v1.0.0)
# Build context: repository root (.)
# Compatible with Google Cloud Run, Render, Railway & Docker Compose
# ==============================================================================

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8000 \
    LOG_LEVEL=INFO \
    JSON_LOGS=true \
    DATA_PATH=/app/data/provinces_tr.json \
    NEIGHBORS_DATA_PATH=/app/data/turkey_neighbors.json \
    PHYSICAL_LAYERS_PATH=/app/data/turkey_physical_layers.json \
    DATABASE_URL=sqlite:////app/data/runtime/kasifharita.db

WORKDIR /app

# Create unprivileged non-root system user
RUN groupadd --system appuser \
    && useradd --system --gid appuser --create-home appuser

# Install Python dependencies first for optimal Docker layer caching
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copy FastAPI application and curated 81-province, neighbor & physical datasets
COPY backend/app ./app
COPY data ./data

# Ensure runtime SQLite directory exists and is writable by non-root user
RUN mkdir -p /app/data/runtime \
    && chown -R appuser:appuser /app

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import os, urllib.request; port = os.environ.get('PORT', '8000'); resp = urllib.request.urlopen(f'http://127.0.0.1:{port}/api/v1/ready', timeout=3); assert resp.status == 200" || exit 1

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
