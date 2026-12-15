# ==============================================================================
# KaşifHarita AI — FastAPI Operational AI Backend Dockerfile
# Build context: repository root (.)
# ==============================================================================

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DATA_PATH=/app/data/provinces_tr.json

WORKDIR /app

# Install Python dependencies first for optimal Docker layer caching
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copy FastAPI application and curated 81-province dataset
COPY backend/app ./app
COPY data ./data

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
