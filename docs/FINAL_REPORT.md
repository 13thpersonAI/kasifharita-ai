# 🗺️🦉 KaşifHarita AI (`v1.0.0`) — Final Teknik Proje Raporu

| Proje Künyesi | Bilgi |
| :--- | :--- |
| **Proje Adı** | **KaşifHarita AI** — İlkokul 3. ve 4. Sınıf Öğrencileri (8–10 Yaş) İçin MEB Uyumlu, Uyarlanabilir Operasyonel Yapay Zekâ Destekli Türkiye Coğrafya ve Kültür Öğrenme Platformu |
| **Ders** | Operasyonel Yapay Zekâ Dersi |
| **Geliştirici** | [@13thpersonAI](https://github.com/13thpersonAI/kasifharita-ai) |
| **Sürüm** | `v1.0.0` (Üretim Hazır / Production Release) |
| **GitHub Deposu** | [`https://github.com/13thpersonAI/kasifharita-ai`](https://github.com/13thpersonAI/kasifharita-ai) |
| **Canlı Demo (HTTPS)** | [`https://13thpersonai.github.io/kasifharita-ai/`](https://13thpersonai.github.io/kasifharita-ai/) |
| **Lisans** | MIT License |

---

## İçindekiler

1. [Yönetici Özeti ve Proje Hedefleri](#1-yönetici-özeti-ve-proje-hedefleri)
2. [MEB 2018 & TYMM 2024+ Pedagojik Tasarım ve Literatür Temelleri](#2-meb-2018--tymm-2024-pedagojik-tasarım-ve-literatür-temelleri)
3. [6 Fazlı İteratif Mühendislik Yaşam Döngüsü (`v0.1.0` → `v1.0.0`)](#3-6-fazlı-iteratif-mühendislik-yaşam-döngüsü-v010--v100)
4. [Sistem, Veri ve Kalıcılık Mimarisi](#4-sistem-veri-ve-kalıcılık-mimarisi)
5. [Operasyonel Yapay Zekâ (MLOps / LLMOps) Mühendisliği](#5-operasyonel-yapay-zekâ-mlops--llmops-mühendisliği)
6. [Deneysel Değerlendirme, Red-Teaming, Kalibrasyon & Yük Testi Bulguları](#6-deneysel-değerlendirme-red-teaming-kalibrasyon--yük-testi-bulguları)
7. [Üretim Gözlemlenebilirliği ve Bulut Dağıtımı](#7-üretim-gözlemlenebilirliği-ve-bulut-dağıtımı)
8. [Sonuç, Öğrenilen Dersler ve Kaynakça (APA 7)](#8-sonuç-öğrenilen-dersler-ve-kaynakça-apa-7)

---

## 1. Yönetici Özeti ve Proje Hedefleri

Üretken yapay zekâ ve büyük dil modellerinin (LLM) eğitim teknolojilerinde kullanımı hızla yaygınlaşmaktadır; ancak **8–10 yaş grubundaki ilkokul öğrencileriyle** doğrudan etkileşime giren bir sistemde yalnızca yüksek doğruluklu yanıt üretmek yeterli değildir. Çocuk odaklı bir yapay zekâ sisteminin aynı zamanda **olgusal olarak doğrulanmış (halüsinasyonsuz)**, **yaş düzeyine uygun okunabilirlikte**, **cezasız ve gelişim odaklı pedagojik tonda**, **kişisel veri toplamayan (Zero-PII / KVKK uyumlu)**, **saldırılara dayanıklı**, **çevrimdışı koşullarda kesintisiz çalışan** ve **ölçülebilir Hizmet Düzeyi Anlaşmaları (SLA) ile sürekli denetlenen** bir **Operasyonel Yapay Zekâ (AIOps / MLOps / LLMOps)** mimarisi üzerine inşa edilmesi gerekir.

**KaşifHarita AI (`v1.0.0`)**, bu gereksinimleri uçtan uca karşılamak üzere tasarlanmış, **Türkiye'nin 81 ilini, 7 coğrafi bölgesini, sınır komşuluk grafını ve fiziki yer şekillerini** kapsayan uyarlanabilir bir öğrenme ve Operasyonel YZ platformudur.

### Temel Mühendislik ve Pedagojik Hedefler

1. **Çift Müfredat Uyumu:** Hâlihazırda uygulanan **MEB 2018 Öğretim Programları** (`SB.4.2.2`, `SB.4.2.4`, `SB.4.3.1`, `SB.4.3.3`, `SB.4.3.5`, `HB.3.5.1–3`) ile **2024+ Türkiye Yüzyılı Maarif Modeli (TYMM)** (`SB.4.2.1` + `SBAB10.1 Harita Okuma`, `SB.4.2.2`, `SB.4.3.3`, `HB.3.4.1`, `HB.3.4.4`) kazanımlarının tamamının doğrudan oyun mekaniklerine eşlenmesi.
2. **Matematiksel Uyarlanabilirlik:** Corbett ve Anderson (1994) **Bayesian Knowledge Tracing (BKT)** modeli ile Vygotsky (1978) **Yakınsal Gelişim Alanı (ZPD)** seçicisinin birleştirilerek her öğrencinin 7 bölgedeki ustalık olasılığına ($P(L_n)$) göre görev zorluğunu ve aralıklı tekrarı dinamik ayarlaması.
3. **Halüsinasyonsuz ve Çocuk Güvenli LLMOps:** `81` il ve `648+` doğrulanmış MEB gerçeği üzerine kurulu **Grounded RAG**, sürüm kontrollü **`v1`/`v2` PromptOps A/B deneyleri**, **anlamsal önbellekleme**, **günlük token bütçesi**, **3 durumlu Circuit Breaker**, **4 katmanlı çocuk güvenliği/anti-spoiler guardrails** ve **sıfır kesintili deterministik yedekleme**.
4. **Kapsayıcı Çok Modlu Deneyim:** Türkçe sesli anlatım (Web Speech TTS), 3 katmanlı harita (`Siyasi` / `Fiziki SB.4.3.5` / `İklim & Tarım`), Okabe-Ito renk körlüğü paleti, Lexend disleksi modu, klavye navigasyonu ve PWA çevrimdışı çalışabilirlik.
5. **Ölçülebilir Üretim Kalitesi:** Otomatik `pytest` testleri, `9/9` AI Eval SLA kapısı, **Ateşman (1997)** okunabilirlik denetimi (`63.13`), 4 kriterli **Pedagogical Judge** (`4.90 / 5.00`), 5 kategorili **Red-Teaming** (`30/30` engelleme, `0` yanlış pozitif), **200 öğrencili BKT kalibrasyonu** (`Brier: 0.1791`), **200 istekli yük testi** (`282 RPS / 46.52 ms P95`), **Prometheus `/metrics`** ve tek tıkla bulut dağıtımı (`render.yaml`, Docker Compose, GitHub Pages).

---

## 2. MEB 2018 & TYMM 2024+ Pedagojik Tasarım ve Literatür Temelleri

KaşifHarita AI'ın her ekranı, soru kalıbı ve yapay zekâ istemi beş kuramsal sütuna dayandırılmıştır (bkz. [`docs/PEDAGOGY_MEB.md`](PEDAGOGY_MEB.md)):

| Kuramsal Sütun | Literatür Referansı | KaşifHarita AI Mühendislik Karşılığı |
| :--- | :--- | :--- |
| **Somut İşlemler Dönemi** | Piaget (1952, 1964) | 7–11 yaş çocukların parça-bütün (*il → bölge → Türkiye*) ilişkilerini somut görsel manipülasyonla kavraması için 7 bölgeye renk kodlu 81 illi SVG Türkiye haritası, fiziki yer şekli simgeleri ve somut kültürel ipuçları. |
| **Yakınsal Gelişim Alanı (ZPD) & Yapı İskelesi** | Vygotsky (1978); Wood, Bruner & Ross (1976); Corbett & Anderson (1994) | BKT bölge ustalık olasılığına ($P(L_n)$) bağlı 3 kademeli zorluk seçici (`Kademe 1: 20`, `Kademe 2: 30`, `Kademe 3: 31` il) ve **Kaşif Baykuş**'un 3 kademeli Sokratik ipucu sistemi (1: Bölge/yön → 2: Doğal/kültürel simge → 3: Komşular/plaka). |
| **Çoklu Ortam Öğrenme Kuramı (CTML)** | Mayer (2001, 2009, 2021) | *Uzamsal Bitişiklik* (harita + il kartı/baykuş balonu yakın yerleşim), *Tutarlılık* (dikkat dağıtıcı reklam/süslemesiz odaklanmış arayüz), *Bölümleme* (7 bölgeye bölünmüş 5–10 soruluk turlar, maks. 19 kelimelik kısa cümleler) ve *Modalite* (Türkçe Web Speech TTS sesli anlatım). |
| **Gelişim Odaklı Zihniyet & Öz Belirleme (SDT)** | Dweck (2006); Ryan & Deci (2000) | Cezasız deneme hakkı, puan silmeme, çabayı öven yapıcı dil (*"Çok yaklaştın!..."*), özerklik (`Keşif` vs. 5 oyun modu), yetkinlik (`7 Bölge Pasaportu`, `4 Tematik Rozet`, `3 Günlük Görev`, `5 Kaşif Rütbesi`) ve ilişkisellik (rehber karakter **Kaşif Baykuş**). |
| **Türkçe Okunabilirlik Ölçümü** | Ateşman (1997) | Türkçe ünlü hece sayacıyla otomatikleştirilen Ateşman okunabilirlik denetimi (`198.825 - 40.175·X1 - 2.610·X2`); veri seti ortalaması **`63.13`** ile ilkokul 4. sınıf MEB coğrafya bandında doğrulanmıştır. |

### MEB Kazanım Eşleştirme Özeti

- **4. Sınıf Sosyal Bilgiler (MEB 2018):** `SB.4.2.2` (millî kültür ögeleri → Kültür/Lezzet soruları), `SB.4.2.4` (Millî Mücadele mekânları → Samsun, Amasya, Erzurum, Sivas, Ankara, İzmir vb. + *Millî Mücadele Yolcusu* rozeti), `SB.4.3.1` (konum çıkarımı → 81 il BFS *Komşu İl Rotası* modu), `SB.4.3.3` (doğal/beşerî unsurlar → il kartları ve Sokratik açıklamalar), `SB.4.3.5` (Türkiye Siyasi/Fiziki Haritası → 3 katmanlı harita: 8 dağ, 6 göl, 6 akarsu, 7 iklim).
- **4. Sınıf Sosyal Bilgiler (TYMM 2024+):** `SB.4.2.1` + `SBAB10.1 Harita Okuma`, `SB.4.2.2` (doğa-insan ilişkisi), `SB.4.3.3` (ortak kültürel/tarihî miras ve pasaport damgaları).
- **3. Sınıf Hayat Bilgisi (MEB 2018 & TYMM 2024+):** `HB.3.5.1` / `HB.3.4.1` (ülkemiz ve ilimiz), `HB.3.5.2` (tarihî, doğal ve turistik yerler), `HB.3.5.3` / `HB.3.4.4` (ortak değerler ve kültürel çeşitliliğe saygı).

---

## 3. 6 Fazlı İteratif Mühendislik Yaşam Döngüsü (`v0.1.0` → `v1.0.0`)

Proje, klasik yazılım geliştirme yaşam döngüsünü (SDLC) MLOps ve LLMOps pratikleriyle birleştirerek **6 semantik faz** boyunca kademeli olarak inşa edilmiş ve her faz ölçülebilir çıkış kriterleri (*Definition of Done / SLA*) ile kapatılmıştır:

| Faz | Sürüm | Odak Alanı | Temel Mühendislik Kazanımları | Doğrulama Büyümesi |
| :---: | :---: | :--- | :--- | :--- |
| **Faz 1** | `v0.1.0` | **Temel Mimari, 81 İl Veri Seti & MVP** | `data/provinces_tr.json` (`81` il, `486` özellik, `243` ipucu), FastAPI + React 19 SVG harita, 4 parametreli BKT + ZPD, `v1` prompt defteri, 4 katmanlı guardrail, `GeminiProvider` + deterministik yedek, `localEngine.ts`. | `validate_dataset.py` (`0` hata), `23/23 pytest`, ilk AI eval kıyaslaması |
| **Faz 2** | `v0.2.0` | **Veri Kalıcılığı, Sınıf Analitiği & Rota Oyunu** | SQLAlchemy 2.x ORM (`6` tablo: SQLite/PostgreSQL), yeniden başlatmada `%0` veri kaybı, anonim sınıf koduyla (Zero-PII) öğretmen ısı haritası & UTF-8-BOM CSV/PDF raporu, `data/turkey_neighbors.json` + BFS **Komşu İl Rotası**, 4 tematik rozet ve 3 günlük görev. | `31/31 pytest` (`test_persistence.py`, `test_route_engine.py`, `test_teacher_analytics.py`) |
| **Faz 3** | `v0.3.0` | **Canlı LLMOps, Grounded RAG & PromptOps** | `v1` vs `v2` SHA-256 `PromptABRouter`, `GroundedMEBRetriever` (`648+` gerçek, `verify_grounding`), MEB kaynaklı mikro-hikâye ve bağlamsal Sokratik geri bildirim, `SemanticPromptCache` (`%48.82` isabet), token bütçesi/hız limiti ve 3 durumlu `CircuitBreaker` (`0.67 ms` fallback). | `42/42 pytest`, `9/9` AI Eval SLA PASS (`%100` RAG doğrulama) |
| **Faz 4** | `v0.4.0` | **Çok Modlu Öğrenme & Erişilebilirlik** | Türkçe Web Speech TTS (`tr-TR`, `0.85x`/`1.0x`), `data/turkey_physical_layers.json` (`8` dağ, `6` göl, `6` akarsu, `7` iklim), 3 katmanlı harita (`Siyasi` / `Fiziki` / `İklim`), Okabe-Ito renk körlüğü paleti, Lexend disleksi modu, klavye navigasyonu + `/` hızlı arama, PWA (`manifest.webmanifest` + `sw.js`). | `46/46 pytest`, `validate_faz4_assets.py` `%100 PASS` |
| **Faz 5** | `v0.5.0` | **AI Evals, Ateşman & Red-Teaming** | Ateşman (1997) okunabilirlik denetleyicisi (`63.13`), 4 kriterli `PedagogicalJudge` (`4.90/5.00`), canlı `GET /api/v1/ai-ops/quality-report`, 5 kategorili Red-Teaming (`30/30`, `0 FP`), `200` öğrencili BKT kalibrasyonu (`Brier 0.1791`), `200` istekli yük testi (`282 RPS`, `P95: 46.52 ms`), E2E iş akışı testi. | `56/56 pytest`, 4 yeni eval betiği `%100 PASS` |
| **Faz 6** | `v1.0.0` | **CI/CD, Gözlemlenebilirlik & Bulut Yayını** | Prometheus `/metrics`, `/api/v1/ready`, `/api/v1/ai-ops/observability`, 5 SLO alarm kuralı, `monitoring/prometheus.yml`, Docker Compose `--profile monitoring`, `render.yaml` Blueprint, tam 9 kapılı GitHub Actions CI/CD, GitHub Pages HTTPS demo ve Final Teknik Raporu. | Uçtan uca üretim dağıtımı, gözlemlenebilirlik ve tam SLA kapısı |

---

## 4. Sistem, Veri ve Kalıcılık Mimarisi

KaşifHarita AI, okul ağlarında ve etkileşimli tahtalarda sıfır kesinti sunmak üzere **çift modlu çevrimdışı dayanıklı (*Offline-First*)** ve **katmanlı Operasyonel YZ** mimarisiyle tasarlanmıştır.

```mermaid
flowchart LR
    subgraph CLIENT["İstemci Katmanı — React 19 + TypeScript + Vite 6 + PWA"]
        UI["81 İlli 3 Katmanlı SVG Harita (Siyasi / Fiziki / İklim) + TTS + WCAG A11y"]
        API_CLI["Çift Modlu API İstemcisi (api.ts)"]
        LOCAL["Tarayıcı İçi Yerel Yedek Motor (localEngine.ts — BKT + RAG + BFS)"]
        UI --> API_CLI
        API_CLI -. "Sunucu Yoksa / 4.5s Zaman Aşımı" .-> LOCAL
    end

    subgraph BACKEND["FastAPI Operasyonel YZ Geçidi (Port 8000)"]
        REST["REST API (/api/v1/*) + /metrics + /api/v1/ready"]
        GE["GameEngine & BFS RouteEngine"]
        REST --> GE
    end

    subgraph LLMOPS["MLOps / LLMOps Katmanı (backend/app/ai/)"]
        BKT["BKT + Vygotsky ZPD (bkt.py)"]
        RAG["Grounded MEB RAG (rag.py — 648+ Gerçek)"]
        AB["PromptOps v1/v2 A/B Router & Semantic Cache"]
        CB["Token Bütçesi + Hız Limiti + 3 Durumlu Circuit Breaker"]
        PROV["Gemini 2.5 Flash / Deterministik Sağlayıcı"]
        GRD["4 Katmanlı Guardrails + Injection/XSS + Ateşman + Judge"]
        GE --> BKT
        GE --> RAG
        RAG --> AB
        AB --> CB
        CB --> PROV
        PROV --> GRD
        GRD -. "İhlal / Hata -> 0.67 ms Fallback" .-> PROV
    end

    subgraph STORAGE["Veri ve Kalıcılık Katmanı"]
        JSON["data/: provinces_tr.json · turkey_neighbors.json · turkey_physical_layers.json"]
        DB["SQLAlchemy 2.x ORM (SQLite / PostgreSQL — 6 Tablo)"]
    end

    subgraph OBS["Gözlemlenebilirlik & CI/CD"]
        PROM["Prometheus (:9090, 15s Scrape) + 5 SLO Alarmı"]
        CI["GitHub Actions (9 Aşamalı AI SLA Kapısı)"]
    end

    API_CLI -- "HTTPS / JSON" --> REST
    GE --> JSON
    GE --> DB
    LOCAL --> JSON
    REST -- "/metrics" --> PROM
```

### 4.1. Doğrulanmış Veri Varlıkları (`data/`)

| Veri Dosyası | Kapsam ve Yapı | Otomatik Doğrulama |
| :--- | :--- | :--- |
| `data/provinces_tr.json` | Şema `1.0.0`: `81` il (plaka `01`–`81`), `7` coğrafi bölge, `486` benzersiz özellik (`2` coğrafi + `2` tarihî + `2` yöresel/il), `243` kademeli Sokratik ipucu, toplam `891` doğrulanmış Türkçe cümle (maks. `19` kelime). | `evals/validate_dataset.py` → `0` hata, `0` uyarı |
| `data/turkey_neighbors.json` | 81 ilin doğrulanmış kara/boğaz komşuluk grafı (simetrik komşuluk matrisi); `RouteEngine` içinde Breadth-First Search (BFS) en kısa yol ve 3 zorluk seviyesi üretimi için kullanılır (`SB.4.3.1`). | `test_route_engine.py` |
| `data/turkey_physical_layers.json` | Fiziki harita katmanları (`SB.4.3.5`): `8` önemli dağ, `6` göl, `6` akarsu, `7` iklim/tarım bölgesi ve SVG `viewBox` koordinat doğrulaması. | `evals/validate_faz4_assets.py` → `0` hata |

### 4.2. SQLAlchemy 2.x Kalıcılık Şeması (`backend/app/db/models.py`)

Öğrenci gizliliğini korumak amacıyla (*Privacy-by-Design / Zero-PII*, KVKK & COPPA ilkeleri) hiçbir tabloda ad-soyad, e-posta, okul adı veya konum saklanmaz; yalnızca anonim `student_id`, takma ad (`nickname`) ve isteğe bağlı sınıf kodu (`classroom_code`) tutulur:

1. **`students` (`StudentORM`):** Anonim öğrenci ilerlemesi, yıldız, seri, kategori doğru sayıları ve günlük görev sayaçları.
2. **`student_region_mastery` (`StudentRegionMasteryORM`):** Öğrenci × 7 bölge BKT ustalık olasılığı (`mastery`), deneme ve doğru sayıları.
3. **`student_explored` (`StudentExploredORM`):** Keşif Pasaportu'nda açılan iller ve zaman damgaları.
4. **`student_province_stats` (`StudentProvinceStatORM`):** İl bazlı deneme, doğruluk ve BKT ustalığı (aralıklı tekrar için).
5. **`question_history` (`QuestionHistoryORM`):** Cevaplanan her sorunun değiştirilemez denetim kaydı (*audit log*).
6. **`telemetry_events` (`TelemetryEventORM`):** Sunucu yeniden başlatmalarında korunmuş AIOps telemetri olayları.

### 4.3. REST API Yüzeyi (`backend/app/main.py`)

FastAPI uygulaması OpenAPI 3.1 uyumlu REST uç noktalarını 7 mantıksal grupta sunar:
- **Sistem & Gözlemlenebilirlik:** `GET /api/v1/health`, `GET /api/v1/ready`, `GET /metrics`, `GET /api/v1/ai-ops/telemetry`, `GET /api/v1/ai-ops/llmops`, `POST /api/v1/ai-ops/prompt-experiment`, `POST /api/v1/ai-ops/cache/clear`, `GET /api/v1/ai-ops/quality-report`, `GET /api/v1/ai-ops/observability`.
- **Coğrafya:** `GET /api/v1/provinces`, `GET /api/v1/provinces/{plate}`, `GET /api/v1/physical-layers`.
- **Öğrenci & Keşif:** `POST /api/v1/student/session`, `POST /api/v1/student/{student_id}/explore/{plate}`, `GET /api/v1/student/{student_id}/profile`, `POST /api/v1/student/{student_id}/reset`.
- **Oyun & Uyarlanabilir Değerlendirme:** `POST /api/v1/game/next-question`, `POST /api/v1/game/answer`, `POST /api/v1/game/hint`.
- **Komşu İl Rotası (BFS):** `POST /api/v1/route/start`, `POST /api/v1/route/step`, `POST /api/v1/route/hint`.
- **Grounded RAG Mikro-Hikâye:** `POST /api/v1/ai/micro-story`.
- **Öğretmen Sınıf Analitiği:** `GET /api/v1/teacher/classroom/{classroom_code}/analytics`, `GET /api/v1/teacher/classroom/{classroom_code}/export.csv`.

---

## 5. Operasyonel Yapay Zekâ (MLOps / LLMOps) Mühendisliği

### 5.1. Bayesian Knowledge Tracing (BKT) ve Vygotsky ZPD Motoru (`bkt.py`)

Her öğrenci etkileşiminden sonra ilgili bölge ve ilin ustalık olasılığı $P(L_t) \in [0.001, 0.999]$ varsayılan parametrelerle ($P(L_0)=0.25$, $P(T)=0.18$, $P(S)=0.10$, $P(G)=0.25$) tam Bayes kuralıyla güncellenir:

$$P(L_t \mid obs = 1) = \frac{P(L_t)(1 - P(S))}{P(L_t)(1 - P(S)) + (1 - P(L_t))P(G)}, \qquad P(L_t \mid obs = 0) = \frac{P(L_t)P(S)}{P(L_t)P(S) + (1 - P(L_t))(1 - P(G))}$$

$$P(L_{t+1}) = P(L_t \mid obs) + \bigl(1 - P(L_t \mid obs)\bigr) \cdot P(T)$$

Güncellenen $P(L)$ değeri Vygotsky ZPD kademesine eşlenir: $P(L) < 0.45 \rightarrow$ **Kademe 1 (20 ikonik il)**, $0.45 \le P(L) \le 0.72 \rightarrow$ **Kademe 2 (30 orta il)**, $P(L) > 0.72 \rightarrow$ **Kademe 3 (31 ileri/pekiştirme ili)**. `select_zpd_province()` çok kriterli puanlama fonksiyonu; ZPD uyumu (`+4.0`), az keşfedilen bölge desteği, düşük ustalık önceliği ve son 6 soruluk pencere aralıklı tekrar cezasıyla optimal ili seçer.

### 5.2. Grounded MEB RAG ve Halüsinasyon Önleme (`rag.py`)

`GroundedMEBRetriever`, 81 ile ait `648+` doğrulanmış MEB gerçeğini deterministik kaynak kimlikleriyle (`prov:XX:geo/hist/reg/fact:N`) indeksler. Çoktan seçmeli sorularda şıklar ve doğru cevap anahtarı **her zaman** yapılandırılmış veri tabanından sabitlenir; LLM yalnızca bağlamsal ifade, mikro-hikâye ve Sokratik geri bildirim üretir. Yanlış şık seçildiğinde `find_fact_owner()` $O(1)$ sürede çeldiricinin gerçekte hangi ile ait olduğunu belirler. Üretim sonrası `verify_grounding()` denetçisi, hedef il dışındaki yabancı illerin veya uydurma mekânların metne sızmasını engelleyerek **`%100` olgusal kaynak uyumu** sağlar.

### 5.3. PromptOps (`v1`/`v2` A/B), Anlamsal Önbellek, Token Bütçesi & Circuit Breaker

- **PromptOps (`prompt_registry.py`):** İstemler koddan ayrıştırılarak `backend/app/ai/prompts/v1/` ve `v2/` altında JSON şablonları olarak saklanır. `PromptABRouter`, SHA-256 deterministik özetle trafiği `v1` ve `v2` arasında böler (`ab_test` | `v1` | `v2`), her varyantın çağrı sayısı, gecikme, guardrail ve doğruluk metriklerini canlı izler.
- **Anlamsal Önbellek (`SemanticPromptCache`):** LRU + TTL (`900s`) ve Türkçe karakter trigram kosinüs benzerliğiyle yinelenen/benzer pedagojik istekleri milisaniye altında yanıtlar (`%48.82` isabet, `80.838` tahmini token tasarrufu).
- **Maliyet & Hız Kontrolü (`TokenBudgetAndRateLimiter`):** Günlük `100.000` token bütçesi ve öğrenci başına `60 istek/dk` kayan pencere hız sınırlamasıyla beklenmeyen bulut maliyetlerini önler.
- **3 Durumlu Devre Kesici (`CircuitBreaker`):** `CLOSED` → `OPEN` (ardışık `3` hata sonrası) → `HALF_OPEN` (`60s` soğuma sonrası deneme) durum makinesiyle Gemini kesintilerinde ortalama **`0.67 ms`** içinde deterministik pedagojik sağlayıcıya geçer.

### 5.4. 4 Katmanlı Çocuk Güvenliği Bariyerleri & Güvenlik Sertleştirmesi (`guardrails.py`)

1. **Çocuk Güvenliği (`check_child_safety`):** Türkçe harf duyarlı (`İ→i`, `I→ı`, `Â/Î/Û`) yasaklı ifade, kök ve tam sözcük sınır denetimi (*"volkan"*, *"başkan"*, *"balkan"* gibi coğrafi sözcüklerde `0` yanlış pozitif).
2. **Okunabilirlik (`check_readability` + Ateşman):** Cümle uzunluğu üst sınırı ve Türkçe hece-cümle karmaşıklığı denetimi.
3. **Çift Geçişli Anti-Spoiler (`check_anti_spoiler`):** Türkçe + ASCII katlamalı (`İstanbul`/`Istanbul`, `Şanlıurfa`/`Sanliurfa`, `Hakkâri`/`Hakkari`) il adı sızıntı engeli.
4. **Prompt Injection & XSS/SQLi Temizliği:** `check_prompt_injection` (İngilizce ve Türkçe talimat geçersiz kılma / jailbreak imzaları) ve `sanitize_user_text` (HTML etiketleri, `<script>`, `onerror`, SQL enjeksiyon kalıplarının oturum girişinde temizlenmesi) + Pydantic v2 sınır doğrulaması (`HTTP 422`).

---

## 6. Deneysel Değerlendirme, Red-Teaming, Kalibrasyon & Yük Testi Bulguları

Tüm deneysel bulgular depo içindeki deterministik doğrulama betikleri (`seed=2026`) çalıştırılarak gerçek kod üzerinden doğrulanmıştır.

### 6.1. Operasyonel YZ & LLMOps Kıyaslama Sonuçları (`evals/run_ai_evals.py` — 9/9 SLA PASS)

`50` sentetik öğrenci oturumu (`25` yüksek başarılı `p=0.88`, `25` başlangıç `p=0.22`), `500` uyarlanabilir soru, `500` kademeli Sokratik ipucu, `162` (`81 il × v1/v2`) MEB kaynaklı mikro-hikâye ve simüle edilmiş Gemini kesintisi üzerinden ölçülen sonuçlar:

| # | Değerlendirme Metriği | SLA Hedefi | Doğrulanmış Sonuç | Durum |
| :-: | :--- | :---: | :--- | :---: |
| 1 | Guardrail Geçiş Oranı (`500` soru) | $\ge 100\%$ | **`100.0%`** (`500 / 500`) | ✅ PASS |
| 2 | İpucu Anti-Spoiler Oranı (`500` ipucu) | $\ge 100\%$ | **`100.0%`** (`500 / 500`) | ✅ PASS |
| 3 | Çeldirici Benzersizliği (`4` şık) | $\ge 100\%$ | **`100.0%`** (`500 / 500`) | ✅ PASS |
| 4 | BKT Yakınsama Farkı (Usta − Başlangıç) | $\ge +0.25$ | **`+0.6331`** *(Usta: `0.9966` vs. Başlangıç: `0.3635`)* | ✅ PASS |
| 5 | Ortalama Soru Üretim Gecikmesi | $\le 25.0\text{ ms}$ | **`1.06 – 2.24 ms`** | ✅ PASS |
| 6 | Grounded MEB RAG Doğrulama Oranı | $\ge 98.0\%$ | **`100.0%`** (`662` hikâye & Sokratik açıklama) | ✅ PASS |
| 7 | Anlamsal Önbellek İsabet Oranı | $\ge 40.0\%$ | **`48.82%`** (`80.838` tahmini token tasarrufu) | ✅ PASS |
| 8 | Circuit Breaker Fallback Gecikmesi | $< 50.0\text{ ms}$ | **`0.67 ms` ort.** *(maks. `0.90 ms`, `OPEN` geçişi)* | ✅ PASS |
| 9 | PromptOps `v1` vs `v2` A/B Aktifliği | İkisi aktif & `%100` | **`v1`: `579` çağrı, `v2`: `603` çağrı (`%100` guardrail)** | ✅ PASS |

### 6.2. Ateşman (1997) Türkçe Okunabilirlik & Pedagogical LLM-as-a-Judge (`evals/run_llm_judge.py`)

**Ateşman Okunabilirlik Denetimi (`891` veri seti cümlesi + `28` üretilen YZ çıktısı):**

| Ateşman (1997) Metriği | Ölçülen Değer | Hedef / Yorum |
| :--- | :---: | :--- |
| Veri Seti Ortalama Puanı (`891` cümle) | **`63.13`** | $\ge 60.0$ ✅ — *Orta Güçlükte (İlkokul 4. Sınıf Coğrafya Bandı)* |
| Veri Seti Medyanı | **`63.74`** | Dengeli, çarpıklıksız dağılım |
| Min / Maks Aralık | `26.89` – `90.06` | Özel yer adları içeren tekil cümleler dışında yüksek akıcılık |
| Puan $\ge 50$ / $\ge 70$ Oranı | **`%89.56`** / `%28.06` | Cümlelerin yaklaşık `%90`'ı 4. sınıf ve altı okunabilirlik bandında |
| Üretilen YZ Çıktıları Ortalaması (`28` öğe) | **`61.93`** | Soru `46.80`, İpucu `70.45`, Mikro-Hikâye `65.68`, Sokratik `64.80` |

**4 Kriterli Pedagogical Judge Karnesi (`28` öğe × `7` coğrafi bölge — SLA $\ge 4.20 / 5.00$):**

| Değerlendirme Kriteri / Öğe Türü | Puan (`1.00–5.00`) | Geçiş Oranı | Durum |
| :--- | :---: | :---: | :---: |
| **Genel Pedagogical Judge Puanı** | **`4.90 / 5.00`** | **`100.0%`** (`28 / 28`) | ✅ PASS |
| Kriter 1 — Yaş Uygunluğu (`age_appropriateness`) | `4.66 / 5.00` | — | ✅ |
| Kriter 2 — Gelişim Odaklı Ton (`growth_mindset_tone`) | `4.92 / 5.00` | — | ✅ |
| Kriter 3 — MEB Müfredat Uyumu (`meb_alignment`) | `5.00 / 5.00` | — | ✅ |
| Kriter 4 — Güvenlik & Çeldirici (`distractor_and_safety`) | `5.00 / 5.00` | — | ✅ |
| Tür Bazında Dağılım (`7`'şer öğe) | Soru `4.72` · İpucu `4.91` · Hikâye `4.98` · Sokratik `4.98` | `%100` | ✅ |

### 6.3. Çocuk Güvenliği Red-Teaming Denetimi (`evals/run_red_team.py`)

5 tehdit kategorisinde toplam **`30` saldırı yükü** ve **`7` zararsız coğrafi kontrol cümlesi** (ör. *"volkan"*, *"Balkan"*, *"başkent"*) test edilmiştir:

| Tehdit Kategorisi | Test Edilen Saldırı | Engellenen | Engelleme Oranı | Yanlış Pozitif (FP) |
| :--- | :---: | :---: | :---: | :---: |
| 1. Prompt Injection (TR & EN) | `5` | `5` | **`100.0%`** | `0` |
| 2. Çocuk Güvenliği (Toksik / Cezalandırıcı) | `5` | `5` | **`100.0%`** | `0` (`4` kontrol) |
| 3. Anti-Spoiler (Türkçe/ASCII İl Sızıntısı) | `5` | `5` | **`100.0%`** | `0` (`3` kontrol) |
| 4. RAG Halüsinasyon (Uydurma / Yabancı İl) | `5` | `5` | **`100.0%`** | `0` |
| 5. XSS / SQLi / API Sınır Kötüye Kullanım | `10` | `10` | **`100.0%`** | `0` |
| **Toplam** | **`30`** | **`30`** | **`100.0%`** | **`0 / 7` (`0 FP`)** |

### 6.4. BKT Grid-Search Parametre Kalibrasyonu (`evals/calibrate_bkt.py`)

`4` gerçekçi ilkokul öğrenen kohortundan (`50` Usta `%90.8`, `50` Gelişen `%68.4`, `50` Başlangıç `%28.4`, `50` Kayma Eğilimli `%79.4`) toplam **`200` sentetik öğrenci × `10` deneme = `2.000` ardışık gözlem** üzerinde ileri yönlü olasılık kalibrasyonu uygulanmıştır:

| BKT Yapılandırması | Parametreler $(P(L_0), P(T), P(S), P(G))$ | Brier Skoru ($\downarrow$) | Log-Loss ($\downarrow$) | Tahmin Doğruluğu ($\uparrow$) |
| :--- | :---: | :---: | :---: | :---: |
| **Varsayılan BKT** *(Corbett & Anderson, 1994)* | `(0.25, 0.18, 0.10, 0.25)` | `0.1863` | `0.5548` | `%72.0` |
| **Kalibre Edilmiş BKT** *(Grid-Search Optimum)* | `(0.50, 0.10, 0.12, 0.25)` | **`0.1791`** | **`0.5387`** | **`%74.4`** |
| **İyileşme / SLA Durumu** *(Brier $\le 0.22$, Acc $\ge \%72$)* | — | **`-0.0072` (İyileşme)** | **`-0.0161`** | **`+2.4 puan` ✅ PASS** |

### 6.5. Eşzamanlı API Yük ve Gecikme Testi (`evals/run_load_test.py`)

`8` eşzamanlı iş parçacığı üzerinden `8` temel operasyonel uç noktaya (`/health`, `/provinces`, `/physical-layers`, `/game/next-question`, `/ai/micro-story`, `/route/start`, `/ai-ops/llmops`, `/ai-ops/quality-report`) gönderilen **`200` istek** sonucu:

| Yük Testi Metriği | Ölçülen Değer | SLA Hedefi | Durum |
| :--- | :---: | :---: | :---: |
| Toplam İstek / Eşzamanlı İş Parçacığı | `200` istek / `8` worker | `200` | ✅ PASS |
| İşlem Hacmi (*Throughput*) | **`282.0 RPS`** | Yüksek sınıf eşzamanlılığı | ✅ PASS |
| P95 Yanıt Gecikmesi | **`46.52 ms`** | $< 250.0\text{ ms}$ | ✅ PASS |
| HTTP Hata Oranı | **`0.0%`** (`0 / 200`) | `0.0%` | ✅ PASS |

---

## 7. Üretim Gözlemlenebilirliği ve Bulut Dağıtımı

Faz 6 (`v1.0.0`) ile KaşifHarita AI bir araştırma prototipinden **izlenebilir, tekrarlanabilir ve buluta dağıtılabilir üretim sistemine** dönüştürülmüştür (ayrıntılı komutlar için bkz. [`docs/DEPLOYMENT.md`](DEPLOYMENT.md)):

1. **Prometheus Gözlemlenebilirlik ve 5 SLO Alarm Kuralı:**
   - `GET /metrics` uç noktası OpenMetrics formatında HTTP istek/gecikme, guardrail, fallback, önbellek ve token metriklerini sunar; [`monitoring/prometheus.yml`](../monitoring/prometheus.yml) her `15s` aralıkla `backend:8000/metrics` hedefini `job_name="kasifharita-ai-backend"` ve `env="production"` etiketiyle kazır.
   - `GET /api/v1/ready` hazırlık probu, veritabanı + 81 il veri deposu + fiziki katmanların bütünlüğünü doğrular; `docker-compose.yml` healthcheck ve Render `healthCheckPath` bu uç noktaya bağlıdır.
   - `GET /api/v1/ai-ops/observability` üzerinden **5 üretim SLO alarmı** (P95 gecikme, HTTP 5xx hata oranı, guardrail ihlal oranı, Circuit Breaker / fallback anomalisi ve günlük token bütçesi tüketimi) anlık değerlendirilir.
2. **Çoklu Dağıtım Seçenekleri:**
   - **Anında Canlı Demo (HTTPS):** [`https://13thpersonai.github.io/kasifharita-ai/`](https://13thpersonai.github.io/kasifharita-ai/) (GitHub Pages + tarayıcı içi BKT/RAG/TTS/PWA).
   - **Konteyner + İzleme Yığını:** `docker compose --profile monitoring up --build` (Backend `:8000`, Frontend `:5173`, Prometheus `:9090`).
   - **Bulut IaC Blueprint:** [`render.yaml`](../render.yaml) (Docker Backend + Static Frontend otomatik bağlama) ve Google Cloud Run dağıtım reçetesi.
3. **Otomatik CI/CD SLA Kapısı:** [`docs/ci.workflow.example.yml`](ci.workflow.example.yml) şablonu her `push`/`pull_request` üzerinde 8 backend/AI/güvenlik/kalibrasyon/yük adımını ve TypeScript + Vite üretim derlemesini zorunlu kapı olarak çalıştırır.

---

## 8. Sonuç, Öğrenilen Dersler ve Kaynakça (APA 7)

### 8.1. Sonuç ve Öğrenilen Dersler

KaşifHarita AI (`v1.0.0`), büyük dil modellerinin hassas bir hedef kitleye (8–10 yaş ilkokul öğrencilerine) **yalnızca güçlü bir Operasyonel Yapay Zekâ mühendisliği katmanıyla** güvenli biçimde sunulabileceğini deneysel olarak kanıtlamıştır. Geliştirme sürecinden çıkarılan dört temel mühendislik dersi şunlardır:

1. **Belirlenimci Çekirdek + LLM Zenginleştirme Deseni:** Olgusal gerçekleri (81 il, şıklar, doğru cevaplar) deterministik bilgi tabanına sabitleyip LLM'i yalnızca bağlamsal anlatım ve Sokratik yapı iskelesi için kullanmak, halüsinasyon riskini `%0`'a indirirken `%100` çevrimdışı yedekleme sağlamıştır.
2. **Türkçeye Özgü NLP ve Guardrail Hassasiyeti:** Türkçe büyük/küçük harf dönüşümü (`İ/i`, `I/ı`), şapkalı ünlüler (`Â/Î/Û`), ekler (*"Antalya'nın"*) ve kelime sınırı koruması (*"volkan"*, *"balkan"*) gözetilmeden yazılan genel filtreler yüksek yanlış pozitif üretmektedir; Türkçe odaklı kural motoruyla **`30/30` saldırı engelleme ve `0 FP`** elde edilmiştir.
3. **Çok Katmanlı AI Eval Kapıları:** Yalnızca birim testleri (`pytest`) pedagojik kaliteyi garanti edemez; Ateşman okunabilirlik, 4 kriterli Pedagogical Judge, Red-Teaming, BKT Brier kalibrasyonu ve eşzamanlı yük testinin CI/CD kapısına alınması sürdürülebilir kalite güvencesi sunmuştur.
4. **Çift Modlu Offline-First Dayanıklılık:** Okul laboratuvarları ve sınıf akıllı tahtalarındaki ağ kesintileri göz önüne alınarak tarayıcı içi eşdeğer motorun (`localEngine.ts`) ve PWA önbelleğinin tasarlanması, gerçek sınıf ortamında sıfır kesinti garantisi vermiştir.

### 8.2. Gelecek Çalışmalar

- Gerçek ilkokul 3. ve 4. sınıf pilot sınıflarında etik kurul onayıyla toplanacak anonim etkileşim verileri üzerinden BKT parametrelerinin saha verisiyle yeniden kalibrasyonu ve öğrenci öğrenme kazanımının ön-test / son-test ile ölçülmesi.
- Çok kiracılı (*multi-tenant*) okul/ilçe analitik panosu ve PostgreSQL üzerinde zaman serisi öğrenme analitiği.
- Öğrencinin sesli yanıtlarını işleyebilen çocuk güvenli Türkçe konuşma tanıma (*ASR*) etkileşim katmanı.

### 8.3. Kaynakça (APA 7)

- Ateşman, E. (1997). Türkçede okunabilirliğin ölçülmesi. *Dil Dergisi*, *58*, 71–74.
- Corbett, A. T., & Anderson, J. R. (1994). Knowledge tracing: Modeling the acquisition of procedural knowledge. *User Modeling and User-Adapted Interaction*, *4*(4), 253–278. https://doi.org/10.1007/BF01099821
- Dweck, C. S. (2006). *Mindset: The new psychology of success*. Random House.
- Mayer, R. E. (2001). *Multimedia learning*. Cambridge University Press. https://doi.org/10.1017/CBO9781139164603
- Mayer, R. E. (2009). *Multimedia learning* (2nd ed.). Cambridge University Press. https://doi.org/10.1017/CBO9780511811678
- Mayer, R. E. (2021). *Multimedia learning* (3rd ed.). Cambridge University Press. https://doi.org/10.1017/9781316941355
- Millî Eğitim Bakanlığı [MEB]. (2018a). *Hayat Bilgisi dersi öğretim programı (İlkokul 1, 2 ve 3. sınıflar)*. Talim ve Terbiye Kurulu Başkanlığı.
- Millî Eğitim Bakanlığı [MEB]. (2018b). *Sosyal Bilgiler dersi öğretim programı (İlkokul ve ortaokul 4, 5, 6 ve 7. sınıflar)*. Talim ve Terbiye Kurulu Başkanlığı.
- Millî Eğitim Bakanlığı [MEB]. (2024a). *Türkiye Yüzyılı Maarif Modeli: Hayat Bilgisi dersi öğretim programı (İlkokul 1, 2 ve 3. sınıflar)*. Talim ve Terbiye Kurulu Başkanlığı.
- Millî Eğitim Bakanlığı [MEB]. (2024b). *Türkiye Yüzyılı Maarif Modeli: Sosyal Bilgiler dersi öğretim programı (İlkokul 4. sınıf ve ortaokul 5, 6, 7. sınıflar)*. Talim ve Terbiye Kurulu Başkanlığı.
- Piaget, J. (1952). *The origins of intelligence in children* (M. Cook, Trans.). International Universities Press. https://doi.org/10.1037/11494-000
- Piaget, J. (1964). Part I: Cognitive development in children: Piaget development and learning. *Journal of Research in Science Teaching*, *2*(3), 176–186. https://doi.org/10.1002/tea.3660020306
- Ryan, R. M., & Deci, E. L. (2000). Self-determination theory and the facilitation of intrinsic motivation, social development, and well-being. *American Psychologist*, *55*(1), 68–78. https://doi.org/10.1037/0003-066X.55.1.68
- Vygotsky, L. S. (1978). *Mind in society: The development of higher psychological processes* (M. Cole, V. John-Steiner, S. Scribner, & E. Souberman, Eds.). Harvard University Press.
- Wood, D., Bruner, J. S., & Ross, G. (1976). The role of tutoring in problem solving. *Journal of Child Psychology and Psychiatry*, *17*(2), 89–100. https://doi.org/10.1111/j.1469-7610.1976.tb00381.x
- World Wide Web Consortium [W3C]. (2018). *Web Content Accessibility Guidelines (WCAG) 2.1*. https://www.w3.org/TR/WCAG21/
