# KaşifHarita AI — Sistem Mimarisi (System Architecture)

> **Sürüm:** `1.0.0`  
> **Mimari Yaklaşım:** Çevrimdışı Dayanıklı (*Offline-First*), Katmanlı Operasyonel Yapay Zekâ Mimarisi  
> **Teknoloji Yığını:** React 19 + TypeScript + Vite 6 + Tailwind CSS 4 | FastAPI + Pydantic v2 + Python 3.12 | Google Gemini 2.5 Flash + Deterministik Pedagojik Motor

---

## 1. Üst Düzey Sistem Mimarisi

KaşifHarita AI, ilkokul 3–4. sınıf öğrencilerine kesintisiz ve çocuk güvenli bir Türkiye coğrafya öğrenme deneyimi sunmak üzere **çift katmanlı dayanıklı mimari** ile tasarlanmıştır:

- **Canlı Operasyonel YZ Modu (`live`):** React 19 istemcisi, FastAPI Operasyonel YZ Geçidi üzerinden BKT (Bayesian Knowledge Tracing), Vygotsky ZPD il seçicisi, sürüm kontrollü istem kayıt defteri (`v1`), Google Gemini / Deterministik Sağlayıcı strateji katmanı, çocuk güvenliği bariyerleri ve gerçek zamanlı telemetri deposuyla haberleşir.
- **Çevrimdışı Dayanıklı Mod (`offline`):** Arka uç erişilemezse veya ağ zaman aşımı yaşanırsa, ön yüz (`frontend/src/services/api.ts`) otomatik olarak tarayıcı içi yerel motora (`frontend/src/services/localEngine.ts`) geçerek aynı 81 illi doğrulanmış veri seti (`data/provinces_tr.json`) ve aynı BKT parametreleriyle oyunu kesintisiz sürdürür.

```mermaid
flowchart LR
    subgraph CLIENT["İstemci Katmanı (Frontend — Port 5173)"]
        UI["React 19 + TypeScript + Tailwind CSS 4"]
        MAP["81 İlli Etkileşimli Türkiye SVG Haritası (turkey-map-react)"]
        API_SVC["API İstemcisi ve Çift Modlu Yönlendirici (api.ts)"]
        LOCAL["Tarayıcı İçi Yerel Yedek Motor (localEngine.ts)"]
        UI --- MAP
        UI --> API_SVC
        API_SVC -. "Ağ Yoksa / Zaman Aşımı" .-> LOCAL
    end

    subgraph GATEWAY["FastAPI Operasyonel YZ Geçidi (Backend — Port 8000)"]
        ROUTER["REST API Katmanı (/api/v1/* — 10 Uç Nokta)"]
        ENGINE["Uyarlanabilir Oyun Motoru (game_engine.py)"]
        ROUTER --> ENGINE
    end

    subgraph AIOPS["Operasyonel Yapay Zekâ Katmanı (backend/app/ai/)"]
        BKT["BKT + Vygotsky ZPD Seçici (bkt.py)"]
        PROMPTS["Sürüm Kontrollü İstem Kayıt Defteri (prompt_registry.py — v1)"]
        STRATEGY["Sağlayıcı Stratejisi: GeminiProvider / DeterministicPedagogicalProvider"]
        GUARD["Çocuk Güvenliği, Okunabilirlik ve Anti-Spoiler Bariyerleri (guardrails.py)"]
        TELEM["AIOps Telemetri Deposu (telemetry.py)"]

        ENGINE --> BKT
        ENGINE --> STRATEGY
        PROMPTS --> STRATEGY
        STRATEGY --> GUARD
        GUARD -. "İhlal / Hata Durumunda Otomatik Yedek" .-> STRATEGY
        GUARD --> TELEM
    end

    subgraph DATA["Doğrulanmış Bilgi Tabanı"]
        JSON["data/provinces_tr.json (81 İl, 7 Bölge, 486 Benzersiz Özellik)"]
    end

    API_SVC -- "HTTP/JSON REST" --> ROUTER
    ENGINE --> JSON
    LOCAL --> JSON
```

---

## 2. REST API Sözleşmesi (`backend/app/main.py`)

FastAPI uygulaması (`app = create_app()`), tüm servisleri `/api/v1` ön eki altında sunar ve `/docs` (Swagger UI) ile `/redoc` (ReDoc) üzerinde otomatik OpenAPI 3.1 dokümantasyonu üretir.

### 2.1. Uç Nokta Envanteri (10 REST Endpoint)

| # | HTTP Metodu | Uç Nokta (Route) | Etiket | İstek Gövdesi / Parametre | Yanıt Şeması (`app/models/schemas.py`) | Açıklama |
| :-: | :---: | :--- | :---: | :--- | :--- | :--- |
| 1 | `GET` | `/api/v1/health` | System | — | `HealthResponse` | Servis sağlığı, aktif YZ sağlayıcısı (`gemini` / `deterministic`), istem sürümü (`v1`), yüklenen il (`81`) ve bölge (`7`) sayısı. |
| 2 | `GET` | `/api/v1/provinces` | Geography | — | `ProvincesResponse` | 7 coğrafi bölge meta verisi ve 81 ilin tamamı. |
| 3 | `GET` | `/api/v1/provinces/{plate}` | Geography | `plate: int` (`1..81`) | `ProvinceInfo` | Belirtilen plaka koduna ait ilin coğrafi, tarihî, yöresel özellikleri, ipuçları ve MEB kazanımları. |
| 4 | `POST` | `/api/v1/student/{student_id}/explore/{plate}` | Student | `student_id: str`, `plate: int` (`1..81`) | `ExploreResponse` | Keşif Modu: İli keşfedilmiş işaretler, ilk keşifte `+5` yıldız verir, bölge pasaportunu ve kaşif rütbesini günceller. |
| 5 | `POST` | `/api/v1/game/next-question` | Gameplay | `NextQuestionRequest` (`student_id`, `mode`, opsiyonel `plate`, `region_id`) | `QuestionResponse` | BKT + ZPD seçicisiyle uyarlanabilir soru üretir; `identify_province` modunda il adını maskeler (`province_name: null`). |
| 6 | `POST` | `/api/v1/game/answer` | Gameplay | `AnswerRequest` (`student_id`, `question_id`, `selected_option_id: A\|B\|C\|D`) | `AnswerResponse` | Cevabı değerlendirir, BKT ustalık olasılığını günceller, gelişim odaklı geri bildirim ve yıldız/seri/rozet ödülü döndürür. |
| 7 | `POST` | `/api/v1/game/hint` | Gameplay | `HintRequest` (`student_id`, `question_id`, `tier: 1\|2\|3`) | `HintResponse` | Kaşif Baykuş'tan hedef ilin adını sızdırmayan (`anti-spoiler`) 3 kademeli Sokratik ipucu döndürür. |
| 8 | `GET` | `/api/v1/student/{student_id}/profile` | Student | `student_id: str` | `StudentProfileResponse` | Öğrencinin yıldızları, serisi, rütbesi, 7 bölge BKT ustalık vektörü, keşfedilen illeri, rozetleri ve önerilen bölgesi. |
| 9 | `POST` | `/api/v1/student/{student_id}/reset` | Student | `student_id: str` | `StudentProfileResponse` | Anonim öğrenci oturumunu başlangıç durumuna (`p_init = 0.25`, `0` yıldız) sıfırlar. |
| 10 | `GET` | `/api/v1/ai-ops/telemetry` | AIOps | — | `TelemetryResponse` | Toplam YZ çağrısı, LLM/yedek dağılımı, guardrail başarı oranı, ortalama gecikme (ms) ve son 20 işlem olayı. |

### 2.2. Oyun Modları ve Rütbe İlerleme Sistemi (`game_engine.py`)

Platform, `NextQuestionRequest.mode` üzerinden 4 sınav modu ve ayrı bir **Keşif Modu** sunar:

- **`explore` (Keşif Modu):** Öğrenci haritada istediği ile tıklar, coğrafi/tarihî/yöresel kartı inceler ve ilk keşifte `+5` yıldız kazanır.
- **`identify_province` (Haritada İli Tanı):** Haritada vurgulanan ilin adı gizlenir; öğrenci 4 il seçeneği arasından hedef ili bulur.
- **`select_true_feature` (Doğru Özelliği Bul):** Seçilen ile ait 1 doğru özellik ile başka illerden seçilmiş 3 çeldirici sunulur.
- **`select_false_feature` (Ait Olmayanı Bul):** Seçilen ile ait 3 doğru özellik ve başka bir ilden 1 yabancı özellik sunulur.
- **`adaptive_mix` (YZ Uyarlanabilir Karışım):** BKT ustalık düzeyine göre yukarıdaki 3 modu ve il zorluk kademesini (`1..3`) dinamik döndürür.

**Ödüllendirme ve Kaşif Rütbeleri:**
- Doğru cevap: `+15` yıldız (ardışık serilerde `+5` seri bonusu), keşif: `+5` yıldız.
- Bölge Pasaport Rozeti kilidi: İlgili bölgede BKT ustalığı $\ge 0.65$ **ve** en az `3` doğru cevap (veya bölge illerinin tamamının keşfedilmesi).
- **Rütbeler:** `Minik Gezgin` (`0+`), `Meraklı Kaşif` (`40+`), `Bölge Kaşifi` (`100+`), `Anadolu Bilgini` (`200+`), `Türkiye Ustası` (`350+`).

---

## 3. Veri Şeması (`data/provinces_tr.json`)

Tüm YZ üretimi, halüsinasyonu önlemek amacıyla MEB müfredatına göre doğrulanmış `data/provinces_tr.json` (şema sürümü `1.0.0`) veri setine bağlıdır (*grounded generation*).

```json
{
  "schema_version": "1.0.0",
  "curriculum_alignment": ["MEB-2018-SB.4.2.2", "MEB-2018-SB.4.3.1", "TYMM-2024-SB.4.2.1"],
  "regions": [
    { "id": "marmara", "name": "Marmara Bölgesi", "color": "#0EA5E9", "badge_name": "Marmara Kaptanı" }
  ],
  "provinces": [
    {
      "plate": 1,
      "plate_code": "01",
      "name": "Adana",
      "region_id": "akdeniz",
      "region_name": "Akdeniz Bölgesi",
      "difficulty_tier": 1,
      "meb_outcomes": ["MEB-2018-SB.4.3.3", "MEB-2018-SB.4.2.2", "TYMM-2024-SB.4.2.1"],
      "short_intro": "Adana, güneşli ovaları...",
      "geographical": ["...", "..."],
      "historical": ["...", "..."],
      "regional": ["...", "..."],
      "fun_fact": "...",
      "hints": ["Kademe 1 ipucu", "Kademe 2 ipucu", "Kademe 3 ipucu (01 plaka dahil)"]
    }
  ]
}
```

### Veri Seti Kalite Doğrulama Özeti (`evals/validate_dataset.py`)

| Metrik | Doğrulanan Değer | Kural / Limit |
| :--- | :---: | :--- |
| İl Sayısı | `81 / 81` | Plaka `01`–`81` tam süreklilik ve resmî ad-bölge eşleşmesi |
| Bölge Sayısı | `7 / 7` | Marmara (`11`), Ege (`8`), Akdeniz (`8`), İç Anadolu (`13`), Karadeniz (`18`), Doğu Anadolu (`14`), Güneydoğu Anadolu (`9`) |
| Zorluk Dağılımı | Seviye 1: `20` · Seviye 2: `30` · Seviye 3: `31` | Vygotsky ZPD 3 kademe dengeli kapsama |
| Benzersiz Özellik Cümlesi | `486 / 486` | Her il için tam `2` coğrafi + `2` tarihî + `2` yöresel özellik (`0` tekrar) |
| Toplam Doğrulanmış Cümle | `891` | En uzun cümle `19` kelime (maksimum limit: `26`) |
| Çocuk Güvenliği & İpucu Sızıntısı | `0` hata, `0` uyarı | İpuçlarında ve özelliklerde sıfır il adı sızıntısı, sıfır yasaklı sözcük |

---

## 4. İstemci Çift Modlu Çevrimdışı Dayanıklılık (*Dual-Mode Offline Resilience*)

Sınıf içi etkileşimli tahta veya internet bağlantısının kararsız olduğu okul ortamlarında öğrenmenin kesintiye uğramaması için ön yüz iki katmanlı esneklik mekanizması uygular:

1. **Başlangıç Sağlık Kontrolü:** Uygulama açıldığında `initializeBackend()` (`frontend/src/services/api.ts`), `2200 ms` zaman aşımıyla `GET /api/v1/health` isteği gönderir. Yanıt `status: "ok"` ise `connectionState.mode = 'live'` olarak işaretlenir.
2. **Otomatik Devre Kesici (*Automatic Fallback*):** Herhangi bir API çağrısı (`4500 ms` zaman aşımı veya HTTP/ağ hatası) başarısız olduğunda `api.ts` anlık olarak `mode = 'offline'` durumuna geçer ve çağrıyı `localEngine.ts` üzerine yönlendirir.
3. **Bire Bir BKT Eşdeğerliği:** `localEngine.ts`, `data/provinces_tr.json` dosyasını derleme zamanında (`import rawDataset from '../../../data/provinces_tr.json'`) paketler ve sunucuyla özdeş BKT parametrelerini (`pInit: 0.25`, `pTransit: 0.18`, `pSlip: 0.10`, `pGuess: 0.25`) kullanarak tarayıcı içinde soru, 3 kademeli ipucu, pasaport rozeti ve AIOps telemetri özetini üretir.
4. **Gözlemlenebilirlik Çekmecesi (`AiOpsDrawer.tsx`):** Öğretmen ve değerlendiriciler üst menüden AIOps panelini açarak bağlantı modunu (`live` / `offline`), aktif sağlayıcıyı, istem sürümünü, guardrail başarı oranını ve son çağrı gecikmelerini canlı izleyebilir.
