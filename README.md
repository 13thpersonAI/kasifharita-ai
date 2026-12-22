# 🗺️🦉 KaşifHarita AI

**İlkokul 3. ve 4. Sınıf Öğrencileri (8–10 Yaş) İçin MEB Uyumlu, Uyarlanabilir Operasyonel Yapay Zekâ Destekli Türkiye Coğrafya ve Kültür Öğrenme Platformu**

[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](backend/requirements.txt)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)](backend/app/main.py)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](frontend/package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](frontend/tsconfig.json)
[![MEB & TYMM](https://img.shields.io/badge/M%C3%BCfredat-MEB%202018%20%26%20TYMM%202024+-E11D48)](docs/PEDAGOGY_MEB.md)
[![AI Evals](https://img.shields.io/badge/AI%20Evals-100%25%20PASS-16A34A)](docs/AI_OPERATIONS.md)
[![Version](https://img.shields.io/badge/Release-v1.2.0-7C3AED)](https://github.com/13thpersonAI/kasifharita-ai/releases/tag/v1.2.0)
[![Live Demo](https://img.shields.io/badge/Canl%C4%B1%20Demo-GitHub%20Pages-0EA5E9)](https://13thpersonai.github.io/kasifharita-ai/)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B)](LICENSE)

> 🚀 **Canlı HTTPS Demo (Tarayıcıda Hemen Dene):** https://13thpersonai.github.io/kasifharita-ai/  
> 📄 **Final Akademik Teknik Raporu (`v1.0.0`):** [`docs/FINAL_REPORT.md`](docs/FINAL_REPORT.md) | ☁️ **Dağıtım Rehberi:** [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)

---

## İçindekiler

1. [Proje Özeti](#1-proje-özeti)
2. [Sistem Mimarisi](#2-sistem-mimarisi)
3. [MEB 2018 & TYMM 2024+ Pedagojik Uyum](#3-meb-2018--tymm-2024-pedagojik-uyum)
4. [Operasyonel Yapay Zekâ (AIOps) Özellikleri](#4-operasyonel-yapay-zekâ-aiops-özellikleri)
5. [Doğrulanmış Test ve Değerlendirme Metrikleri](#5-doğrulanmış-test-ve-değerlendirme-metrikleri)
6. [Oyun Modları ve Oyunlaştırma](#6-oyun-modları-ve-oyunlaştırma)
7. [Hızlı Başlangıç (Windows PowerShell & Docker)](#7-hızlı-başlangıç-windows-powershell--docker)
8. [Proje Dizin Yapısı](#8-proje-dizin-yapısı)
9. [6 Fazlı Operasyonel YZ Geliştirme Yol Haritası](#9-6-fazlı-operasyonel-yz-geliştirme-yol-haritası)
10. [Dokümantasyon ve Lisans](#10-dokümantasyon-ve-lisans)

---

## 1. Proje Özeti

**KaşifHarita AI**, ilkokul 3. ve 4. sınıf (8–10 yaş) öğrencilerinin Türkiye'nin **81 ilini**, **7 coğrafi bölgesini**, doğal-beşerî unsurlarını ve tarihî-kültürel mirasını **etkileşimli Türkiye haritası** üzerinde keşfetmesini sağlayan **Operasyonel Yapay Zekâ** tabanlı bir eğitim platformudur.

Platform yalnızca bir bilgi yarışması değil; **Bayesian Knowledge Tracing (BKT)**, **Vygotsky Yakınsal Gelişim Alanı (ZPD)**, **3 kademeli Sokratik "Kaşif Baykuş" yapı iskelesi**, **çocuk güvenliği ve anti-spoiler bariyerleri**, **sürüm kontrollü istem yönetimi (`v1`)**, **çevrimdışı dayanıklı yedekleme** ve **otomatik AI değerlendirme kıyaslaması (`evals/`)** ile uçtan uca bir Operasyonel YZ mühendisliği uygulamasıdır.

---

## 2. Sistem Mimarisi

```mermaid
flowchart LR
    FE["React 19 + 81 İlli SVG Harita (Port 5173)"] --> API["FastAPI Operasyonel YZ Geçidi (/api/v1/* — Port 8000)"]
    FE -. "Çevrimdışı Yedek (localEngine.ts)" .-> DATA["data/provinces_tr.json (81 İl, 486 Özellik)"]
    API --> BKT["BKT + Vygotsky ZPD Motoru (bkt.py)"]
    API --> PR["Prompt Registry (v1) + Gemini / Deterministik Sağlayıcı"]
    PR --> GRD["Çocuk Güvenliği, Okunabilirlik ve Anti-Spoiler Guardrails"]
    GRD --> TEL["AIOps Telemetri Deposu (/api/v1/ai-ops/telemetry)"]
    BKT --> DATA
    PR --> DATA
```

> Detaylı REST API sözleşmesi (10 uç nokta), veri şeması ve çevrimdışı dayanıklılık akışı için bkz. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## 3. MEB 2018 & TYMM 2024+ Pedagojik Uyum

KaşifHarita AI, hem hâlihazırda uygulanan **MEB 2018 Öğretim Programları** hem de **2024+ Türkiye Yüzyılı Maarif Modeli (TYMM)** kazanımlarıyla doğrudan eşleştirilmiştir:

- **4. Sınıf Sosyal Bilgiler (MEB 2018):** `SB.4.2.2` (millî kültür ögeleri), `SB.4.2.4` (Millî Mücadele mekânları), `SB.4.3.1` (konum çıkarımı), `SB.4.3.3` (doğal ve beşerî unsurlar), `SB.4.3.5` (Türkiye Siyasi/Fiziki Haritası ve yer şekilleri).
- **4. Sınıf Sosyal Bilgiler (TYMM 2024+):** `SB.4.2.1` + `SBAB10.1 Harita Okuma`, `SB.4.2.2` (doğa-insan ilişkisi), `SB.4.3.3` (ortak miras ögeleri).
- **3. Sınıf Hayat Bilgisi (MEB 2018 & TYMM 2024+):** `HB.3.5.1`, `HB.3.5.2`, `HB.3.5.3` (yakın çevredeki tarihî, doğal, turistik yerler) ve `HB.3.4.1`, `HB.3.4.4`.
- **Kuramsal Dayanaklar:** Piaget Somut İşlemler Dönemi (1952, 1964), Vygotsky ZPD & Wood-Bruner-Ross Yapı İskelesi (1976, 1978), Mayer Çoklu Ortam Öğrenme Kuramı (2001–2021), Dweck Gelişim Odaklı Zihniyet (2006) ve Deci & Ryan Öz Belirleme Kuramı (2000).

> Tam müfredat uyum matrisi, çocuk okunabilirlik ilkeleri ve APA 7 kaynakça için bkz. [`docs/PEDAGOGY_MEB.md`](docs/PEDAGOGY_MEB.md).

---

## 4. Operasyonel Yapay Zekâ (AIOps) Özellikleri

| Bileşen | Uygulama Dosyası | Öne Çıkan Mühendislik Özelliği |
| :--- | :--- | :--- |
| **BKT + ZPD Uyarlanabilir Motor** | `backend/app/ai/bkt.py` | 4 parametreli tam Bayes güncellemesi (`p_init=0.25`, `p_transit=0.18`, `p_slip=0.10`, `p_guess=0.25`) + 3 kademeli ZPD il seçici ve aralıklı tekrar. |
| **Sürüm Kontrollü İstem Defteri** | `backend/app/ai/prompt_registry.py` | `prompts/v1/question_gen.json` ve `hint_gen.json` ile koddan ayrıştırılmış, tekrarlanabilir ve A/B testine hazır istem yönetimi. |
| **Çift Sağlayıcı & Otomatik Yedek** | `backend/app/ai/providers.py` | `AI_PROVIDER=auto`: `GEMINI_API_KEY` varsa `GeminiProvider` (`gemini-2.5-flash`), yoksa veya hata/ihlal durumunda kesintisiz `DeterministicPedagogicalProvider`. |
| **Çocuk Güvenliği & Anti-Spoiler** | `backend/app/ai/guardrails.py` | Türkçe karakter duyarlı yasaklı sözcük/ifade filtresi, cümle başına `<= 28` kelime okunabilirlik kontrolü, çift geçişli anti-spoiler il adı sızıntı engeli. |
| **Canlı AIOps Telemetri** | `backend/app/ai/telemetry.py` | İş parçacığı güvenli metrik toplayıcı (`GET /api/v1/ai-ops/telemetry`), son 20 olaylık halka tampon, JSONL günlükleme ve ön yüz `AiOpsDrawer`. |
| **Otomatik AI Evals & CI** | `evals/run_ai_evals.py` | GitHub Actions üzerinde her push/PR'da 50 sentetik öğrenci oturumu, 500 soru ve 500 ipucu ile SLA doğrulaması. |

> Matematiksel formüller, sağlayıcı stratejisi ve SLA eşikleri için bkz. [`docs/AI_OPERATIONS.md`](docs/AI_OPERATIONS.md).

---

## 5. Doğrulanmış Test ve Değerlendirme Metrikleri

Tüm metrikler depo içindeki doğrulama betikleri çalıştırılarak gerçek kod üzerinden doğrulanmıştır:

| Doğrulama Katmanı | Komut | Ölçülen Sonuç | SLA / Hedef | Durum |
| :--- | :--- | :--- | :---: | :---: |
| **81 İl Veri Seti Doğrulaması** | `python evals/validate_dataset.py` | `81/81` il · `7` bölge · `486/486` benzersiz özellik · `891` cümle (maks. `19` kelime) · `0` hata / `0` uyarı | `0` hata | ✅ PASS |
| **Backend Birim, Güvenlik, E2E & SRE Testleri** | `pytest backend/tests -v` | **`71 / 71`** test geçti *(kalıcılık, rota, Haritada Bul, Ask-Owl, Seri Kalkanı, RAG, red-team, E2E, SLO)* | `%100` | ✅ PASS |
| **Faz 4 Fiziki Katman & PWA Doğrulaması** | `python evals/validate_faz4_assets.py` | `8` dağ · `6` göl · `6` akarsu · `7` iklim · `manifest.webmanifest` + `sw.js` | `0` hata | ✅ PASS |
| **Faz 5 — Ateşman & Pedagogical Judge** | `python evals/run_llm_judge.py` | Ateşman Ort. **`63.13`** (`891` cümle) · Judge **`4.90 / 5.00`** (`28` öğe) | $\ge 60$ / $\ge 4.2$ | ✅ PASS |
| **Faz 5 — Çocuk Güvenliği Red-Teaming** | `python evals/run_red_team.py` | **`30 / 30`** saldırı engellendi (**`%100`**) · **`0`** yanlış pozitif | `%100` / `0 FP` | ✅ PASS |
| **Faz 5 — BKT Kalibrasyonu & Yük Testi** | `calibrate_bkt.py` & `run_load_test.py` | Brier **`0.1791`** (`%74.4` doğruluk) · **`282 RPS`**, **`P95: 46.5 ms`**, **`%0` hata** | P95 $< 250\text{ ms}$ | ✅ PASS |
| **AI Evals — Guardrail & Anti-Spoiler** | `python evals/run_ai_evals.py` | **`100.0%`** (`500 / 500` soru & `500 / 500` kademeli ipucu) | $\ge 100\%$ | ✅ PASS |
| **AI Evals — Çeldirici Benzersizliği** | `python evals/run_ai_evals.py` | **`100.0%`** (`500 / 500` soru) | $\ge 100\%$ | ✅ PASS |
| **AI Evals — BKT Yakınsama Farkı** | `python evals/run_ai_evals.py` | **`+0.6331`** (Usta: `0.9966` vs. Başlangıç: `0.3635`) | $\ge +0.25$ | ✅ PASS |
| **AI Evals — Grounded RAG Doğrulama** | `python evals/run_ai_evals.py` | **`100.0%`** (`662` MEB kaynaklı hikâye & Sokratik açıklama) | $\ge 98\%$ | ✅ PASS |
| **AI Evals — Anlamsal Önbellek İsabeti** | `python evals/run_ai_evals.py` | **`48.82%`** (`80.838` token tasarrufu) | $\ge 40\%$ | ✅ PASS |
| **AI Evals — Circuit Breaker Fallback** | `python evals/run_ai_evals.py` | **`0.67 ms` ort.** *(maks. `0.90 ms`, `v1`/`v2` A/B `%100` guardrail)* | $< 50.0\text{ ms}$ | ✅ PASS |

---

## 6. Oyun Modları ve Oyunlaştırma

KaşifHarita AI, **Keşif Modu**na ek olarak 5 etkileşimli oyun ve sınav modu sunar:

1. **🧭 Keşif Modu (`explore`):** Öğrenci haritada istediği ile tıklar; coğrafi, tarihî ve yöresel bilgi kartını okuyarak ilk keşifte `+5` yıldız kazanır.
2. **📍 Haritada İli Tanı (`identify_province`):** Haritada parlayan ilin adı maskelenir; öğrenci bölge ve **Kaşif Baykuş**'un 3 kademeli Sokratik ipuçlarıyla doğru ili bulur.
3. **✅ Doğru Özelliği Bul (`select_true_feature`):** Seçili ile ait 1 doğru özellik ile başka illerden üretilmiş 3 çeldirici arasından doğruyu seçer.
4. **🔍 Ait Olmayanı Bul (`select_false_feature`):** Seçili ile ait 3 doğru özellik arasına gizlenmiş 1 farklı il özelliğini tespit eder.
5. **🦉 YZ Uyarlanabilir Karışım (`adaptive_mix`):** BKT ustalık olasılığına göre test modlarını ve il zorluk kademesini (`1`, `2`, `3`) otomatik dengeler.
6. **🗺️ Komşu İl Rotası (`neighbor_route` — `SB.4.3.1`):** 81 ilin gerçek sınır komşuluk grafı ve BFS en kısa yol algoritmasıyla başlangıç ilinden hedef ile yalnızca komşu illere tıklayarak ulaşma görevi + Kaşif Baykuş BFS rota ipucu.
7. **🎯 Haritada Bul — Sıcak/Soğuk Radar Avı (`map_hunt` — Seterra + GeoGuessr ilhamlı):** Hedef ili doğrudan haritada tıklayarak bulma; yanlış tıklamada gerçek BFS sınır mesafesi + 8 yönlü pusula radarı (`🔥 ÇOK SICAK`, `🌤️ ILIK`, `❄️ SOĞUK`) + akıcı bölge yakınlaştırma (`+`/`−`/`↺`).

**Dünya Standardı Oyunlaştırma, Yalın Çocuk UX & Güvenli Merak (`v1.1.0` – `v1.2.0`):**
- **🧭 2 Büyük Ana Kapı & İlk 5 Saniye Karşılaması (BBC Bitesize & Khan Kids):** Çocuklar için karar yorgunluğunu azaltan `Haritayı Keşfet` / `Oyun Oyna` ayrımı, hayvan kaşif avatarlı 2 adımlı karşılama turu ve yetişkin/öğretmen kapılı sade Öğretmen Özeti.
- **📮 21 Türkiye Hatıra Pulu Koleksiyonu (Nat Geo Kids):** 7 bölgeden 21 ikonik il için damga animasyonlu resimli hatıra pulları.
- **👥 Akıllı Tahta — 2 Takım Dostça Yarışma:** İlkokul sınıfları ve aileler için tek ekranda sırayla oynanan 2 takımlı (6/10 soruluk) harita yarışması.
- **🦉 Kaşif Baykuş'a Sor (Khanmigo tarzı sınırlı RAG):** İl kartında sıfır prompt-injection riskli 4 tek-tık merak çipi (`Ne yenir?`, `Komşuları kimler?`, `İklimi nasıl?`, `Bilmece sor!`).
- **🛡️ Seri Kalkanı & 5'li Kaşif Turu (Duolingo & Khan Kids):** Kaygısız oyunlaştırma için yanlışta seriyi koruyan kalkan, 5 soruluk ödüllü turlar ve **🔄 Hatalarımı Tekrar Et** aralıklı tekrar kuyruğu.
- **🏅 Anonim Türkiye Kaşifi Başarı Sertifikası (Sıfır-PII):** Tek tıkla SVG indirilebilir / yazdırılabilir resimli başarı belgesi.

**7 Bölge Pasaportu, 4 Tematik Rozet, Günlük Görevler & Kaşif Rütbeleri:**
- Her bölge için ayrı pasaport rozeti (*Marmara Kaptanı*, *Ege Zeytin Kaşifi*, *Akdeniz Güneş Kaşifi*, *Bozkır Bilgini*, *Yeşil Yayla Gezgini*, *Zirve Kaşifi*, *Tarih Yolcusu*).
- **4 Tematik Rozet:** *Millî Mücadele Yolcusu*, *Lezzet Kaşifi*, *Doğal Miras Koruyucusu*, *Rota Ustası* ve **3 Günlük Keşif Görevi**.
- **Öğretmen Sınıf Analitiği (KVKK / Sıfır PII):** Anonim takma ad + sınıf kodu (`4A-KESIF`) ile 7 bölge hakimiyet ısı haritası, en çok zorlanılan iller tablosu ve tek tıkla Excel uyumlu UTF-8-BOM CSV / Yazdır-PDF raporu.
- İlerleyici kaşif rütbeleri: **Minik Gezgin** (`0+`) → **Meraklı Kaşif** (`40+`) → **Bölge Kaşifi** (`100+`) → **Anadolu Bilgini** (`200+`) → **Türkiye Ustası** (`350+`).

---

## 7. Hızlı Başlangıç (Windows PowerShell & Docker)

### Ön Koşullar

- **Yerel Kurulum:** Python `3.12+` ve Node.js `22+` (veya `20+`)
- **Konteyner Kurulumu:** Docker Desktop (Docker Compose v2)
- *(Opsiyonel)* Canlı Gemini modu için `.env.example` dosyasını `.env` olarak kopyalayıp `GEMINI_API_KEY` girin. API anahtarı olmadan da sistem deterministik çevrimdışı YZ motoruyla `%100` işlevsel çalışır.

### Seçenek A — Tek Komutla Başlatma (Windows PowerShell)

1. Bağımlılıkları bir kez kurun:

```powershell
# 1. Backend sanal ortamı ve bağımlılıklar
python -m venv backend\.venv
.\backend\.venv\Scripts\pip.exe install -r backend\requirements.txt

# 2. Frontend bağımlılıkları
cd frontend
npm install
cd ..
```

2. Tek komutla backend (`:8000`) ve frontend (`:5173`) servislerini başlatın:

```powershell
.\scripts\dev.ps1
```

### Seçenek B — Docker Compose ile Başlatma

```powershell
Copy-Item .env.example .env
docker compose up --build
```

Başlatma sonrasında erişim adresleri:
- **Uygulama Arayüzü:** `http://localhost:5173`
- **FastAPI Swagger Dokümantasyonu:** `http://localhost:8000/docs`
- **Sağlık Kontrolü:** `http://localhost:8000/api/v1/health`
- **Canlı AIOps Telemetri:** `http://localhost:8000/api/v1/ai-ops/telemetry`

### Testleri ve AI Değerlendirmelerini Çalıştırma

```powershell
.\backend\.venv\Scripts\python.exe evals\validate_dataset.py
.\backend\.venv\Scripts\pytest.exe backend\tests -v
.\backend\.venv\Scripts\python.exe evals\run_ai_evals.py
```

---

## 8. Proje Dizin Yapısı

```text
kasifharita-ai/
├── backend/
│   ├── app/
│   │   ├── ai/
│   │   │   ├── prompts/v1/ & v2/        # v1 & v2 A/B soru, ipucu, mikro-hikâye ve Sokratik şablonları
│   │   │   ├── bkt.py                   # Bayesian Knowledge Tracing + Vygotsky ZPD seçici
│   │   │   ├── guardrails.py            # Çocuk güvenliği, okunabilirlik, anti-spoiler denetimi
│   │   │   ├── llmops.py                # Anlamsal önbellek, token bütçesi, hız limiti & circuit breaker
│   │   │   ├── prompt_registry.py       # Sürüm kontrollü istem kayıt defteri ve A/B yönlendirici
│   │   │   ├── providers.py             # GeminiProvider + DeterministicPedagogicalProvider
│   │   │   ├── rag.py                   # 81 il MEB Grounded RAG retriever & halüsinasyon doğrulayıcı
│   │   │   └── telemetry.py             # AIOps metrik toplayıcı ve SQLite/JSONL kaydedici
│   │   ├── models/
│   │   │   └── schemas.py               # Pydantic v2 istek/yanıt şemaları
│   │   ├── services/
│   │   │   ├── data_loader.py           # 81 il veri deposu yükleyici
│   │   │   └── game_engine.py           # Uyarlanabilir oyun motoru, pasaport ve rütbe yönetimi
│   │   ├── config.py                    # pydantic-settings yapılandırması
│   │   └── main.py                      # FastAPI uygulaması (10 REST uç noktası)
│   ├── tests/                           # 23 birim ve entegrasyon testi
│   ├── Dockerfile                       # Python 3.12-slim backend imajı
│   ├── pyproject.toml
│   └── requirements.txt
├── data/
│   ├── provinces_tr.json                # 81 il, 7 bölge, 486 benzersiz MEB özelliği (v1.0.0)
│   ├── turkey_neighbors.json            # 81 il doğrulanmış sınır komşuluk grafı (BFS rota motoru)
│   └── turkey_physical_layers.json      # Fiziki harita katmanı: 8 dağ, 6 göl, 6 akarsu, 7 iklim (SB.4.3.5)
├── docs/
│   ├── AI_OPERATIONS.md                 # Operasyonel YZ / LLMOps şartnamesi ve eval raporu
│   ├── ARCHITECTURE.md                  # Sistem mimarisi, API sözleşmesi ve veri şeması
│   ├── PEDAGOGY_MEB.md                  # MEB 2018 & TYMM 2024+ pedagojik tasarım standardı
│   ├── ROADMAP.md                       # 6 fazlı Operasyonel YZ geliştirme yol haritası (v0.1 -> v1.0)
│   └── ci.workflow.example.yml          # GitHub Actions CI iş akışı şablonu (.github/workflows/ci.yml)
├── evals/
│   ├── calibrate_bkt.py                 # 200 sentetik öğrenciyle BKT grid-search parametre kalibrasyonu
│   ├── run_ai_evals.py                  # 50 oturum / 500 soru sentetik AIOps & LLMOps kıyaslaması
│   ├── run_llm_judge.py                 # Ateşman okunabilirlik + 4 kriterli LLM-as-a-Judge değerlendirmesi
│   ├── run_load_test.py                 # 200 eşzamanlı istekli API throughput ve P95 gecikme testi
│   ├── run_red_team.py                  # 30 saldırı senaryolu çocuk güvenliği & prompt injection red-teaming
│   ├── validate_dataset.py              # 81 il veri seti bütünlük ve güvenlik doğrulayıcısı
│   └── validate_faz4_assets.py          # Fiziki harita katmanı, çocuk güvenliği ve PWA doğrulayıcısı
├── frontend/
│   ├── src/
│   │   ├── components/                  # TurkeyMap, QuizPanel, ExploreCard, MascotOwl, RegionPassport, TopHud, AiOpsDrawer
│   │   ├── services/                    # api.ts (çift modlu istemci), localEngine.ts (çevrimdışı yedek), sound.ts
│   │   └── types/game.ts                # TypeScript alan modelleri
│   ├── Dockerfile                       # Node 22-alpine -> Nginx çok aşamalı imaj
│   ├── package.json
│   └── vite.config.ts
├── scripts/
│   └── dev.ps1                          # Windows tek komutlu geliştirme başlatıcısı
├── .env.example
├── .gitignore
├── docker-compose.yml
├── LICENSE
└── README.md
```

---

## 9. 6 Fazlı Operasyonel YZ Geliştirme Yol Haritası

Proje, Operasyonel Yapay Zekâ yaşam döngüsüne (SDLC + MLOps / LLMOps) uygun olarak **6 iteratif faz** ve semantik sürüm etiketi (`v0.1.0` → `v1.0.0`) hâlinde planlanmıştır:

| Faz | Sürüm | Odak Alanı | Temel Teslimatlar ve Ölçülebilir Hedefler | Durum |
| :--- | :--- | :--- | :--- | :--- |
| **Faz 1** | `v0.1.0` | **Temel Mimari, 81 İl Veri Seti & Deterministik MVP** | MEB 2018 & TYMM 2024+ uyumu, 81 il/486 özellik (`validate_dataset.py` `%100`), FastAPI + React 19 SVG harita, BKT + ZPD, `v1` prompt, guardrails ve `23/23 pytest`. | ✅ Tamamlandı |
| **Faz 2** | `v0.2.0` | **Veri Kalıcılığı, Sınıf Analitiği & Komşuluk Oyunu** | SQLite/PostgreSQL kalıcı oturum & telemetri (`31/31 pytest`), anonim sınıf koduyla öğretmen ısı haritası & CSV/PDF rapor, `neighbors[]` tabanlı *"Komşu İl Rotası"* oyun modu, 4 tematik rozet ve günlük görevler. | ✅ Tamamlandı |
| **Faz 3** | `v0.3.0` | **Canlı LLMOps, Grounded RAG & PromptOps** | `v1` vs `v2` prompt A/B deneyleri (`42/42 pytest`), 81 il MEB Grounded RAG (`%100` kaynak uyumu), mikro-hikâye & bağlamsal Sokratik geri bildirim, anlamsal önbellekleme (`%48.8` isabet) ve `0.67 ms` *circuit breaker* fallback. | ✅ Tamamlandı |
| **Faz 4** | `v0.4.0` | **Çok Modlu (Multimodal) Öğrenme & Erişilebilirlik** | Türkçe Web Speech TTS sesli anlatım, 3 katmanlı harita (`Siyasi` / `Fiziki SB.4.3.5` / `İklim & Tarım`), Okabe-Ito renk körlüğü paleti, Lexend disleksi modu, klavye navigasyonu ve PWA (`46/46 pytest`). | ✅ Tamamlandı |
| **Faz 5** | `v0.5.0` | **AI Evals, Ateşman Okunabilirlik & Red-Teaming** | Ateşman Türkçe Okunabilirlik (`63.13`), 4 kriterli `LLM-as-a-Judge` (`4.90/5.0`), 5 kategorili Red-Teaming (`30/30` engelleme, `0` FP), BKT kalibrasyonu (`0.179` Brier), yük testi (`282 RPS / 46.5 ms P95`) ve `56/56 pytest`. | ✅ Tamamlandı |
| **Faz 6** | `v1.0.0` | **CI/CD, Üretim Gözlemlenebilirliği & Bulut Canlı Yayını** | Prometheus `/metrics` & 5 SLO/drift alarmı (`64/64 pytest`), yapılandırılmış JSON loglama, `render.yaml`, Docker+Prometheus, **canlı HTTPS demo**, `docs/DEPLOYMENT.md` ve `docs/FINAL_REPORT.md`. | ✅ Tamamlandı |

> Her fazın ayrıntılı görev listesi, çıkış kriterleri (KPI/SLA) ve sürümleme politikası için bkz. [`docs/ROADMAP.md`](docs/ROADMAP.md).

---

## 10. Dokümantasyon ve Lisans

- 📘 **Pedagojik Tasarım ve MEB Uyum Standardı:** [`docs/PEDAGOGY_MEB.md`](docs/PEDAGOGY_MEB.md)
- 🏗️ **Sistem Mimarisi ve REST API Sözleşmesi:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- 🤖 **Operasyonel Yapay Zekâ (AIOps / LLMOps) Şartnamesi:** [`docs/AI_OPERATIONS.md`](docs/AI_OPERATIONS.md)
- 🗺️ **6 Fazlı Geliştirme Yol Haritası (`v0.1` → `v1.0`):** [`docs/ROADMAP.md`](docs/ROADMAP.md)
- 🎓 **Final Akademik Teknik Raporu (`v1.0.0`):** [`docs/FINAL_REPORT.md`](docs/FINAL_REPORT.md)
- ☁️ **Üretim Dağıtım & Prometheus Rehberi:** [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)
- 📄 **Lisans:** Bu proje [MIT Lisansı](LICENSE) altında lisanslanmıştır.

---

## Geliştirici ve Ders Bilgileri

| Bilgi | Değer |
| :--- | :--- |
| **Ders** | Operasyonel Yapay Zekâ Dersi |
| **GitHub** | [@13thpersonAI](https://github.com/13thpersonAI/kasifharita-ai) |
