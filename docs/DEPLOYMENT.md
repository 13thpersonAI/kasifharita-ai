# 🚀 KaşifHarita AI (`v1.0.0`) — Üretim Dağıtım ve Operasyon Rehberi

> **Proje:** KaşifHarita AI — İlkokul 3–4. Sınıf MEB Uyumlu, Operasyonel Yapay Zekâ Destekli Türkiye Coğrafya Öğrenme Platformu  
> **Sürüm:** `v1.0.0`  
> **Canlı Demo (HTTPS):** [`https://13thpersonai.github.io/kasifharita-ai/`](https://13thpersonai.github.io/kasifharita-ai/)  
> **Kaynak Kod:** [`https://github.com/13thpersonAI/kasifharita-ai`](https://github.com/13thpersonAI/kasifharita-ai)

Bu rehber, **KaşifHarita AI** platformunun tarayıcıda sıfır kurulumla çalıştırılmasından, yerel **Docker Compose + Prometheus** gözlemlenebilirlik yığınına, **Render Blueprint (`render.yaml`)** ve **Google Cloud Run** bulut yayınlarına, **GitHub Actions CI/CD SLA kapılarına** ve üretim **SLO izleme** kurallarına kadar tüm operasyonel adımları kapsar.

---

## İçindekiler

1. [Canlı Demo (GitHub Pages — Sıfır Kurulum HTTPS)](#1-canlı-demo-github-pages--sıfır-kurulum-https)
2. [Docker Compose + Prometheus Gözlemlenebilirlik Yığını](#2-docker-compose--prometheus-gözlemlenebilirlik-yığını)
3. [Bulut Yayını (Render Blueprint `render.yaml` & Google Cloud Run)](#3-bulut-yayını-render-blueprint-renderyaml--google-cloud-run)
4. [GitHub Actions CI/CD SLA Kapısı Aktivasyonu](#4-github-actions-cicd-sla-kapısı-aktivasyonu)
5. [Üretim Sağlık Kontrolleri, Prometheus Metrikleri & 5 SLO Alarm Kuralı](#5-üretim-sağlık-kontrolleri-prometheus-metrikleri--5-slo-alarm-kuralı)

---

## 1. Canlı Demo (GitHub Pages — Sıfır Kurulum HTTPS)

KaşifHarita AI'ın ön yüzü **çevrimdışı dayanıklı (*Offline-First*)** mimariyle tasarlanmıştır. Herhangi bir sunucu kurmadan veya API anahtarı yapılandırmadan aşağıdaki HTTPS adresinden doğrudan tarayıcıda deneyimlenebilir:

- **Canlı Demo URL:** [`https://13thpersonai.github.io/kasifharita-ai/`](https://13thpersonai.github.io/kasifharita-ai/)

### Tarayıcı İçi Yerel Motor (`localEngine.ts`) ile Çalışan Özellikler
- **81 İl & 486 Doğrulanmış MEB Özelliği:** Derleme zamanında paketlenmiş `data/provinces_tr.json` ve `data/turkey_neighbors.json` + `data/turkey_physical_layers.json`.
- **Tam BKT + Vygotsky ZPD Motoru:** Sunucuyla bire bir özdeş 4 parametreli Bayes güncellemesi (`p_init=0.25`, `p_transit=0.18`, `p_slip=0.10`, `p_guess=0.25`).
- **Grounded MEB RAG & 3 Kademeli Sokratik Kaşif Baykuş:** Anti-spoiler garantili ipuçları, MEB kaynaklı mikro-hikâyeler ve BFS Komşu İl Rotası modu.
- **Çok Modlu Öğrenme & Erişilebilirlik:** Türkçe Web Speech TTS (`tr-TR`, `0.85x` / `1.0x`), 3 katmanlı harita (`Siyasi` / `Fiziki SB.4.3.5` / `İklim & Tarım`), Okabe-Ito renk körlüğü paleti, Lexend disleksi modu ve PWA (`manifest.webmanifest` + `sw.js`).
- **Otomatik Canlı Geçiş:** Ön yüz açılışta `GET /api/v1/health` kontrolü yapar (`2200 ms` zaman aşımı); canlı backend erişilebilir olduğunda şeffaf biçimde `live` moda, ulaşılamadığında `offline` yerel motora geçer.

---

## 2. Docker Compose + Prometheus Gözlemlenebilirlik Yığını

Yerel makinede veya tek sunuculu kurulumda **Backend + Frontend + Prometheus** yığınını tek komutla ayağa kaldırabilirsiniz.

### 2.1. Ön Hazırlık

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

```bash
# Linux / macOS
cp .env.example .env
```

> **Not:** Canlı Google Gemini 2.5 Flash modu için `.env` dosyasında `GEMINI_API_KEY` değerini doldurun. Boş bırakılırsa `AI_PROVIDER=auto` otomatik olarak `%100` güvenli `DeterministicPedagogicalProvider` modunda başlar.

### 2.2. Başlatma Komutları

- **Standart Yığın (Backend + Frontend):**
  ```powershell
  docker compose up --build
  ```
- **Gözlemlenebilirlik Profiliyle Tam Yığın (Backend + Frontend + Prometheus):**
  ```powershell
  docker compose --profile monitoring up --build
  ```
- **Durdurma ve Temizleme:**
  ```powershell
  docker compose --profile monitoring down
  ```

### 2.3. Servis Erişim Adresleri

| Servis | Port / URL | Amaç |
| :--- | :--- | :--- |
| **React 19 + Nginx Frontend** | [`http://localhost:5173`](http://localhost:5173) | Etkileşimli 81 illi harita, oyun modları, öğretmen ve AIOps paneli |
| **FastAPI Swagger / OpenAPI** | [`http://localhost:8000/docs`](http://localhost:8000/docs) | Etkileşimli REST API dokümantasyonu ve canlı uç nokta denemesi |
| **Hazırlık Kontrolü (Readiness)** | [`http://localhost:8000/api/v1/ready`](http://localhost:8000/api/v1/ready) | Veritabanı, 81 il veri deposu ve YZ motoru hazırlık durumu (Docker healthcheck) |
| **Prometheus Metrik Uç Noktası** | [`http://localhost:8000/metrics`](http://localhost:8000/metrics) | OpenMetrics / Prometheus text exposition formatında ham üretim metrikleri |
| **Prometheus Web Arayüzü** | [`http://localhost:9090`](http://localhost:9090) | `monitoring/prometheus.yml` (`15s` scrape, `kasifharita-ai-backend`, `env="production"`) |

---

## 3. Bulut Yayını (Render Blueprint `render.yaml` & Google Cloud Run)

### 3.1. Seçenek A — Render.com Tek Tıkla Blueprint (`render.yaml`)

Depo kökündeki [`render.yaml`](../render.yaml) dosyası **Infrastructure-as-Code (IaC)** biçiminde iki servisi otomatik kurar ve birbirine bağlar:

1. **`kasifharita-ai-backend` (Docker Web Service):**
   - `backend/Dockerfile` kullanarak `frankfurt` (AB) bölgesinde ayağa kalkar.
   - Sağlık kontrolü: `healthCheckPath: /api/v1/ready`.
   - Varsayılan çevre değişkenleri: `APP_VERSION=1.0.0`, `AI_PROVIDER=auto`, `PROMPT_AB_MODE=ab_test`, `ALLOWED_ORIGINS=*`.
   - Gizli değişkenler (`sync: false`): `GEMINI_API_KEY` ve isteğe bağlı yönetilen PostgreSQL için `DATABASE_URL`.
2. **`kasifharita-ai-frontend` (Static Site):**
   - `frontend/` dizininden `npm ci && npm run build` ile derlenir ve `frontend/dist` yayınlanır.
   - `fromService` üzerinden `kasifharita-ai-backend` sunucusunun `host` bilgisini otomatik alarak `VITE_API_BASE_URL="https://${BACKEND_HOST}/api/v1"` ile derlenir.
   - SPA yönlendirmesi (`/* -> /index.html`) ve güvenlik başlıkları (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) tanımlıdır.

**Dağıtım Adımları:**
1. Render hesabınızda **New → Blueprint** seçeneğine tıklayın.
2. `https://github.com/13thpersonAI/kasifharita-ai` deposunu bağlayın (`render.yaml` otomatik algılanır).
3. İsteğe bağlı olarak `GEMINI_API_KEY` ve PostgreSQL `DATABASE_URL` gizli değerlerini girip **Apply** butonuna basın.
4. Dağıtım tamamlandığında `https://<backend-host>/api/v1/ready` ve `https://<frontend-host>` adreslerini doğrulayın.

### 3.2. Seçenek B — Google Cloud Run (Sunucusuz Konteyner)

```bash
# 1. Değişkenleri tanımlayın
export PROJECT_ID="your-gcp-project-id"
export REGION="europe-west1"
export IMAGE="gcr.io/${PROJECT_ID}/kasifharita-ai-backend:1.0.0"

# 2. Backend Docker imajını depo kök bağlamından derleyip gönderin
docker build -f backend/Dockerfile -t "${IMAGE}" .
docker push "${IMAGE}"

# 3. Cloud Run servisini HTTPS ile canlıya alın
gcloud run deploy kasifharita-ai-backend \
  --image "${IMAGE}" \
  --region "${REGION}" \
  --platform managed \
  --allow-unauthenticated \
  --port 8000 \
  --memory 512Mi \
  --cpu 1 \
  --min-instances 0 \
  --max-instances 5 \
  --set-env-vars "APP_VERSION=1.0.0,AI_PROVIDER=auto,PROMPT_AB_MODE=ab_test,ALLOWED_ORIGINS=https://13thpersonai.github.io" \
  --set-secrets "GEMINI_API_KEY=kasifharita-gemini-key:latest"
```

### 3.3. Üretim Ortam Değişkenleri Matrisi

| Değişken | Servis | Varsayılan | Üretim Önerisi & Açıklama |
| :--- | :---: | :--- | :--- |
| `APP_VERSION` | Backend | `1.0.0` | Sağlık, gözlemlenebilirlik ve Prometheus metadata sürüm etiketi. |
| `AI_PROVIDER` | Backend | `auto` | `auto` (anahtar varsa Gemini, yoksa deterministik), `gemini` veya `deterministic`. |
| `GEMINI_API_KEY` | Backend | *(boş)* | Gizli anahtar (Secret Manager / Render Env). Boşsa deterministik yedek kesintisiz çalışır. |
| `GEMINI_MODEL` | Backend | `gemini-2.5-flash` | Kullanılacak Google Gemini model kimliği. |
| `PROMPT_AB_MODE` | Backend | `ab_test` | PromptOps yönlendirme modu: `ab_test` (`v1`/`v2` SHA-256), `v1` veya `v2`. |
| `DATABASE_URL` | Backend | `sqlite:///.../kasifharita.db` | Kalıcı üretim veritabanı (ör. `postgresql+psycopg://user:pass@host:5432/kasifharita`). |
| `ALLOWED_ORIGINS` | Backend | `*` | Üretimde virgülle ayrılmış izinli ön yüz alan adları (ör. `https://13thpersonai.github.io`). |
| `DAILY_TOKEN_BUDGET` | Backend | `100000` | Günlük LLM token maliyet tavanı; aşılınca deterministik yedek devreye girer. |
| `RATE_LIMIT_PER_MIN` | Backend | `60` | Öğrenci/oturum başına dakikalık kayan pencere hız limiti. |
| `VITE_API_BASE_URL` | Frontend | `http://localhost:8000/api/v1` | Canlı FastAPI taban URL'si (derleme zamanında gömülür). |

---

## 4. GitHub Actions CI/CD SLA Kapısı Aktivasyonu

Depo içindeki [`docs/ci.workflow.example.yml`](ci.workflow.example.yml) şablonu, `v1.0.0` sürümünün tüm veri, güvenlik, pedagoji, kalibrasyon, yük ve ön yüz doğrulama kapılarını içerir.

### 4.1. Aktivasyon Komutları

```powershell
# Windows PowerShell
New-Item -ItemType Directory -Force -Path .github\workflows | Out-Null
Copy-Item docs\ci.workflow.example.yml .github\workflows\ci.yml
git add .github/workflows/ci.yml
git commit -m "ci: activate v1.0.0 Operational AI SLA Gate workflow"
git push origin main
```

```bash
# Linux / macOS
mkdir -p .github/workflows
cp docs/ci.workflow.example.yml .github/workflows/ci.yml
git add .github/workflows/ci.yml
git commit -m "ci: activate v1.0.0 Operational AI SLA Gate workflow"
git push origin main
```

### 4.2. CI/CD Otomatik Doğrulama Kapıları (9 Aşama)

| # | İş / Adım | Komut | Geçiş Kriteri (SLA Gate) |
| :-: | :--- | :--- | :--- |
| 1 | 81 İl Veri Seti Bütünlüğü | `python evals/validate_dataset.py` | `81/81` il, `486` benzersiz özellik, `0` hata |
| 2 | Fiziki Katman & PWA Doğrulaması | `python evals/validate_faz4_assets.py` | `8` dağ, `6` göl, `6` akarsu, `7` iklim, `0` hata |
| 3 | Backend Test Paketi | `pytest backend/tests -v` | Tüm birim, kalıcılık, rota, RAG, LLMOps, red-team, E2E & gözlemlenebilirlik testleri `%100` |
| 4 | Operasyonel YZ Kıyaslaması | `python evals/run_ai_evals.py` | `9/9` SLA (`%100` guardrail/anti-spoiler/RAG, cache $\ge \%40$, fallback $< 50\text{ ms}$) |
| 5 | Çocuk Güvenliği Red-Teaming | `python evals/run_red_team.py` | `30/30` saldırı engelleme (`%100`), `0` yanlış pozitif |
| 6 | Ateşman & Pedagogical Judge | `python evals/run_llm_judge.py` | Ateşman ort. $\ge 60.0$ (`63.13`), Judge $\ge 4.20/5.00$ (`4.90`) |
| 7 | BKT Parametre Kalibrasyonu | `python evals/calibrate_bkt.py` | `200` öğrenci / `2.000` gözlem, Brier $\le 0.22$ (`0.1791`), doğruluk $\ge \%72$ (`%74.4`) |
| 8 | Eşzamanlı Yük & P95 Gecikme | `python evals/run_load_test.py` | `200` istek, `%0` hata, P95 $< 250\text{ ms}$ (`46.52 ms`) |
| 9 | Frontend Tip & Üretim Derlemesi | `npm ci && npm run typecheck && npm run build` | `0` TypeScript hatası, temiz Vite üretim paketi |

---

## 5. Üretim Sağlık Kontrolleri, Prometheus Metrikleri & 5 SLO Alarm Kuralı

### 5.1. Üretim İzleme Uç Noktaları

| Uç Nokta | Format | Kullanım Amacı |
| :--- | :---: | :--- |
| `GET /api/v1/health` | JSON | Canlılık (*Liveness*) kontrolü: sürüm, veritabanı lehçesi, aktif YZ sağlayıcı, 81 il/7 bölge sayısı. |
| `GET /api/v1/ready` | JSON | Hazırlık (*Readiness*) probu: veritabanı bağlantısı, 81 il deposu, fiziki katmanlar ve oyun motorunun trafik kabulüne hazır olduğunu doğrular (`200 OK` / `503`). |
| `GET /metrics` | OpenMetrics / Text | Prometheus kazıyıcısı (`monitoring/prometheus.yml`) tarafından her `15s` okunan sayaç (*counter*), gösterge (*gauge*) ve histogram/yüzdelik metrikler. |
| `GET /api/v1/ai-ops/observability` | JSON | Canlı SRE/AIOps özeti: P50/P95/P99 HTTP gecikmeleri, hata oranı, guardrail/fallback istatistikleri, aktif SLO alarm durumları ve yapılandırılmış çalışma özeti. |

### 5.2. 5 Üretim SLO Alarm Kuralı

KaşifHarita AI üretim ortamı, çocuk güvenliğini ve sınıf içi kesintisiz etkileşimi garanti altına almak üzere aşağıdaki **5 Hizmet Düzeyi Hedefi (SLO)** alarm kuralıyla izlenir:

| # | SLO Alarm Kuralı | İzlenen Boyut | Alarm Eşiği | Önem | Önerilen Müdahale (Runbook) |
| :-: | :--- | :--- | :---: | :---: | :--- |
| **1** | **API P95 Gecikme İhlali** | HTTP uçtan uca P95 yanıt süresi | `P95 > 2000 ms` *(uyarı: `> 250 ms` deterministik)* | `WARNING` / `CRITICAL` | Gemini zaman aşımını (`GEMINI_TIMEOUT_SECONDS=8.0`), DB bağlantı havuzunu ve `cache_hit_rate` düşüşünü inceleyin. |
| **2** | **HTTP 5xx Hata Oranı İhlali** | Sunucu hata oranı (`5xx / toplam istek`) | `error_rate > %1.0` | `CRITICAL` | Yapılandırılmış JSON loglarını ve `/api/v1/ready` çıktısını kontrol edin; son dağıtımı geri alın (*rollback*). |
| **3** | **Çocuk Güvenliği Guardrail İhlal Artışı** | Guardrail başarısızlık oranı | `violation_rate > %1.0` | `CRITICAL` | Aktif LLM istem sürümünü (`POST /api/v1/ai-ops/prompt-experiment`) kararlı `v1` şablonuna veya `AI_PROVIDER=deterministic` moduna alın. |
| **4** | **Circuit Breaker Açık / Yüksek Fallback** | Devre kesici durumu & LLM fallback oranı | `state == OPEN` veya `fallback_rate > %20` | `WARNING` | Google Gemini API kotasını/erişilebilirliğini kontrol edin; deterministik yedek öğrenci akışını kesintisiz sürdürür. |
| **5** | **Günlük Token Bütçesi Tüketimi** | `daily_tokens_used / DAILY_TOKEN_BUDGET` | `utilization >= %85` | `WARNING` | `POST /api/v1/ai-ops/cache/clear` yerine önbellek TTL değerini (`CACHE_TTL_SECONDS`) uzatın veya bütçe tavanını güncelleyin. |

### 5.3. Hızlı Doğrulama Komutları (Canlıya Alma Sonrası Smoke Test)

```powershell
# Sağlık, Hazırlık, Prometheus ve Gözlemlenebilirlik kontrolü
Invoke-RestMethod http://localhost:8000/api/v1/health
Invoke-RestMethod http://localhost:8000/api/v1/ready
Invoke-RestMethod http://localhost:8000/api/v1/ai-ops/observability
(Invoke-WebRequest http://localhost:8000/metrics).Content | Select-Object -First 25
```
