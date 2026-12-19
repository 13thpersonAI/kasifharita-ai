# KaşifHarita AI — Operasyonel Yapay Zekâ (AIOps / LLMOps) Şartnamesi

> **Ders Bağlamı:** Operasyonel Yapay Zekâ  
> **Kapsam:** Uyarlanabilir Öğrenme Modeli (BKT + ZPD), Sürüm Kontrollü İstem Mühendisliği, Sağlayıcı Stratejisi ve Yedekleme, Çocuk Güvenliği Bariyerleri, Gerçek Zamanlı Telemetri ve Otomatik Değerlendirme (*AI Evals*)

---

## 1. Operasyonel Yapay Zekâ Yaşam Döngüsü

KaşifHarita AI, büyük dil modellerini (LLM) doğrudan son kullanıcıya (8–10 yaş çocuklara) bağlamak yerine, **belirlenimci doğrulama**, **sürüm kontrollü istem yönetimi**, **katı güvenlik bariyerleri**, **otomatik yedekleme** ve **ölçülebilir SLA kıyaslamaları** içeren üretime hazır bir Operasyonel YZ boru hattı (*pipeline*) uygular.

```mermaid
flowchart LR
    REQ["Öğrenci Etkileşimi"] --> BKT["BKT + ZPD Seçici (bkt.py)"]
    BKT --> REG["Prompt Registry (v1)"]
    REG --> PROV{"AI Provider Stratejisi (AI_PROVIDER=auto)"}
    PROV -- "GEMINI_API_KEY Var" --> GEM["GeminiProvider (gemini-2.5-flash, timeout=8s)"]
    PROV -- "Anahtar Yok / deterministic" --> DET["DeterministicPedagogicalProvider"]
    GEM --> GRD["Guardrail Engine (guardrails.py)"]
    DET --> GRD
    GRD -- "PASS" --> RESP["Öğrenciye Güvenli Yanıt"]
    GRD -- "FAIL / Hata" --> DET
    GRD --> TEL["TelemetryManager (Ring Buffer + JSONL)"]
    TEL --> EVAL["CI/CD AI Evals (evals/run_ai_evals.py)"]
```

---

## 2. Uyarlanabilir Öğrenme Motoru: BKT + Vygotsky ZPD (`backend/app/ai/bkt.py`)

### 2.1. Bayesian Knowledge Tracing (BKT) Modeli

Corbett ve Anderson (1994) tarafından geliştirilen 4 parametreli BKT modeli, ilkokul 3–4. sınıf coğrafya öğrenme dinamiklerine göre `BKTParams` sınıfında yapılandırılmıştır:

| Parametre | Kod Değişkeni | Varsayılan Değer | Pedagojik Anlamı |
| :--- | :--- | :---: | :--- |
| Başlangıç Ustalığı $P(L_0)$ | `p_init` | `0.25` | Öğrencinin bir bölge/il becerisini başlangıçta bilme olasılığı |
| Öğrenme Geçişi $P(T)$ | `p_transit` | `0.18` | Her etkileşim adımında bilmeme durumundan öğrenme durumuna geçiş olasılığı |
| Dikkatsizlik / Kayma $P(S)$ | `p_slip` | `0.10` | Beceriyi bilmesine rağmen yanlış tıklama olasılığı |
| Tahmin $P(G)$ | `p_guess` | `0.25` | 4 seçenekli (`A/B/C/D`) soruda rastgele doğru bilme olasılığı ($1/4$) |

**Tam Bayes Güncelleme Denklemleri (`update_mastery`):**

Sayısal taşmayı önlemek için öncül olasılık $P(L_t) \in [0.001, 0.999]$ (`MIN_MASTERY = 0.001`, `MAX_MASTERY = 0.999`) aralığında sınırlandırılır:

- **Doğru Yanıt ($obs = 1$):**

$$P(L_t \mid obs = 1) = \frac{P(L_t)\cdot(1 - P(S))}{P(L_t)\cdot(1 - P(S)) + (1 - P(L_t))\cdot P(G)}$$

- **Yanlış Yanıt ($obs = 0$):**

$$P(L_t \mid obs = 0) = \frac{P(L_t)\cdot P(S)}{P(L_t)\cdot P(S) + (1 - P(L_t))\cdot(1 - P(G))}$$

- **Öğrenme Geçişi (Posterior Güncelleme):**

$$P(L_{t+1}) = P(L_t \mid obs) + \bigl(1 - P(L_t \mid obs)\bigr)\cdot P(T)$$

### 2.2. Vygotsky Yakınsal Gelişim Alanı (ZPD) Zorluk Eşleştirme ve İl Seçimi

`target_difficulty_tier(mastery)` fonksiyonu bölge ustalık olasılığını 3 zorluk kademesine eşler:

| BKT Ustalık Bandı $P(L)$ | Hedef Zorluk Kademesi | Kapsam | `adaptive_mix` Mod Rotasyonu (`recommend_adaptive_mode`) |
| :---: | :---: | :--- | :--- |
| $P(L) < 0.45$ | **Kademe 1 (Temel)** | İkonik ve yüksek bilinirlikli 20 il | `identify_province` ve `select_true_feature` ağırlıklı (5'li rotasyonda 1 adet `select_false_feature`) |
| $0.45 \le P(L) \le 0.72$ | **Kademe 2 (Orta)** | 30 orta düzey il | Dengeli 3'lü rotasyon (`identify_province`, `select_true_feature`, `select_false_feature`) |
| $P(L) > 0.72$ | **Kademe 3 (Ustalık)** | 31 ileri/pekiştirme ili | `select_false_feature` ağırlıklı (ayırt edici analiz ve yüksek bilişsel aktarım) |

`select_zpd_province()` fonksiyonu aday illeri çok kriterli puanlama fonksiyonuyla sıralar:
1. **ZPD Zorluk Uyumu:** Hedef kademeyle tam eşleşme `+4.0`, 1 kademe fark `+1.8`, 2 kademe fark `+0.2`.
2. **Az Keşfedilen Bölge Desteği:** $(1 - \text{keşif oranı}) \times 1.5$ ile 7 bölge arasında dengeli kapsama.
3. **Düşük Ustalıklı Bölge Önceliği:** $P(L_{\text{bölge}}) < 0.65$ ise $(0.75 - P(L_{\text{bölge}})) \times 1.2$.
4. **Aralıklı Tekrar (*Spaced Repetition*):** Düşük il ustalığına $(1 - P(L_{\text{il}})) \times 1.0$ eklenir; son sorulan il `-6.0`, son 6 soruluk penceredeki tekrarlar `-(1.2 + 0.4 * recency_rank)` ceza alır.

---

## 3. Sürüm Kontrollü İstem Kayıt Defteri (`backend/app/ai/prompt_registry.py`)

İstem mühendisliği kod içine gömülü metinler yerine sürüm kontrollü JSON varlıkları olarak yönetilir (`backend/app/ai/prompts/<version>/<name>.json`):

- **Aktif Sürüm:** `PROMPT_VERSION=v1` (`PromptRegistry.get(name, version)` üzerinde `@lru_cache(maxsize=32)` önbellekleme).
- **Kayıtlı Şablonlar (`v1`):**
  1. `prompts/v1/question_gen.json`: Kaşif Baykuş personası, 6 pedagojik/güvenlik kuralı, MEB/TYMM kazanım etiketleri, yapılandırılmış `facts_block`/`options_block` bağlama şablonu ve zorunlu JSON çıktı şeması (`prompt`, `explanation`, `encouragement_correct`, `encouragement_wrong`).
  2. `prompts/v1/hint_gen.json`: Wood-Bruner-Ross 3 kademeli Sokratik yapı iskelesi yönergeleri (`1`: bölge/yön, `2`: doğal/kültürel simge, `3`: komşular/plaka), katı anti-spoiler kuralı ve `{"hint_text": "..."}` JSON şeması.

---

## 4. Sağlayıcı Stratejisi ve Güvenli Yedekleme (`backend/app/ai/providers.py`)

`BaseAIProvider` soyut arayüzü iki somut sağlayıcıyla gerçekleştirilir ve `Settings.effective_provider_mode` (`backend/app/config.py`) tarafından yönlendirilir:

1. **`DeterministicPedagogicalProvider` (`provider_name="deterministic"`):**
   - API anahtarı gerektirmeden `%100` çevrimdışı çalışır.
   - `data/provinces_tr.json` içindeki doğrulanmış gerçeklerden benzersiz çeldiriciler, gelişim odaklı kutlama/cesaretlendirme mesajları ve anti-spoiler garantili 3 kademeli ipuçları üretir.
2. **`GeminiProvider` (`provider_name="gemini"`):**
   - Google Gemini REST API (`https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent`, varsayılan `gemini-2.5-flash`, `temperature=0.4`, `responseMimeType="application/json"`, `timeout=8.0s`) ile iletişim kurar.
   - **Halüsinasyon Önleme:** Seçenekler (`A/B/C/D`) ve doğru cevap anahtarı her zaman önce deterministik veri tabanından sabitlenir; Gemini yalnızca bu doğrulanmış olgulara dayalı pedagojik ifade, açıklama ve Sokratik ipucu zenginleştirmesi yapar.
   - **Otomatik Yedekleme (*Graceful Fallback*):** Eksik API anahtarı (`missing_api_key`), ağ/zaman aşımı/JSON ayrıştırma hatası (`gemini_error:<Type>`) veya herhangi bir guardrail ihlali (`guardrail_violation:<rules>`) durumunda yanıt şeffaf biçimde `DeterministicPedagogicalProvider` çıktısına düşer ve `fallback_used=True` + `fallback_reason` ile telemetriye kaydedilir.

| `AI_PROVIDER` Ayarı | `GEMINI_API_KEY` Durumu | Etkin Sağlayıcı (`effective_provider_mode`) |
| :--- | :--- | :--- |
| `auto` *(varsayılan)* | Boş | `deterministic` |
| `auto` | Dolu | `gemini` (hata/ihlalde otomatik `deterministic` yedek) |
| `gemini` | Dolu | `gemini` (hata/ihlalde otomatik `deterministic` yedek) |
| `gemini` | Boş | `deterministic` (güvenli başlangıç koruması) |
| `deterministic` veya `mock` | Herhangi | `deterministic` |

---

## 5. Çocuk Güvenliği, Okunabilirlik ve Anti-Spoiler Bariyerleri (`backend/app/ai/guardrails.py`)

Hem deterministik hem LLM kaynaklı her soru (`validate_question`) ve her ipucu (`validate_hint`) öğrenciye ulaşmadan önce 4 bağımsız doğrulayıcıdan geçirilir:

1. **Çocuk Güvenliği (`check_child_safety`):**
   - Türkçe karakter duyarlı küçük harf dönüşümü (`turkish_lower`: `İ → i`, `I → ı`, şapkalı ünlüler `Â/Î/Û`).
   - 6 cezalandırıcı/olumsuz kalıp (`BANNED_PHRASES`: *"başarısız oldun"*, *"puanın düştü"*, *"çok kötü"* vb.).
   - 16 yasaklı sözcük kökü (`BANNED_WORD_STEMS`: *"savaş"*, *"ölüm"*, *"şiddet"*, *"silah"*, *"korkunç"*, *"aptal"* vb.).
   - 2 tam sözcük eşleşmesi (`BANNED_EXACT_WORDS`: *"kan"*, *"ceza"*) — sınır denetimi sayesinde *"volkan"*, *"başkan"*, *"balkan"* gibi zararsız coğrafi terimlerde yanlış pozitif üretmez.
2. **Okunabilirlik (`check_readability`):**
   - Boş metin ve sözcüksüz içerik reddedilir.
   - Her cümle maksimum **`MAX_WORDS_PER_SENTENCE = 28`** kelime sınırıyla denetlenir.
3. **Anti-Spoiler Sızıntı Önleyici (`check_anti_spoiler`):**
   - `identify_province` soru köklerinde ve tüm 3 kademe ipuçlarında hedef ilin adının geçmesini engeller.
   - Hem Türkçe harf duyarlı hem ASCII katlamalı (`İstanbul`/`Istanbul`, `Şanlıurfa`/`Sanliurfa`, `Hakkâri`/`Hakkari`) çift geçişli regex kontrolü uygular; 5+ karakterli il adlarında ekli biçimleri de (örn. *"Antalya'nın"*) yakalar, kısa adlarda (örn. *"Van"*, *"Muş"*) yanlış pozitif alt-dizge eşleşmelerini engeller.
4. **Yapısal Bütünlük (`check_question_structure`):**
   - Tam 4 seçenek (`A`, `B`, `C`, `D`), boş olmayan ve birbirinden tamamen benzersiz seçenek metinleri ve tam 1 geçerli `correct_option_id`.

---

## 6. Gözlemlenebilirlik ve Telemetri (`backend/app/ai/telemetry.py`)

`TelemetryManager`, iş parçacığı güvenli (`threading.Lock`) bir operasyonel izleme katmanı sağlar:

- **Toplanan Metrikler (`GET /api/v1/ai-ops/telemetry`):** `total_ai_calls`, `llm_calls`, `fallback_calls`, `guardrail_pass_rate`, `guardrail_violations`, `avg_latency_ms`, `active_provider`, `prompt_version` ve son `20` olaylık halka tampon (`deque(maxlen=20)`).
- **Her Olay Kaydı (`TelemetryEvent`):** UTC zaman damgası, işlem türü (`question_gen:<mode>` veya `hint_gen:tier_<1|2|3>`), sağlayıcı, istem sürümü, milisaniye gecikme, guardrail sonucu, bölge kimliği, ihlaller ve yedekleme nedeni.
- **İsteğe Bağlı JSONL Günlüğü:** `TELEMETRY_LOG_PATH` tanımlanırsa olaylar JSON Lines formatında diske eklenir; olası I/O hataları öğrenci oyun akışını asla kesintiye uğratmaz.

---

## 7. Otomatik AI Değerlendirme Kıyaslaması (`evals/run_ai_evals.py`)

CI/CD boru hattında her commit ve pull request üzerinde çalışan `evals/run_ai_evals.py` kıyaslaması, **50 sentetik öğrenci oturumunu** (`25` yüksek başarılı öğrenci `p=0.88` + `25` başlangıç öğrencisi `p=0.22`), oturum başına `10` soru ve `10` kademeli ipucu olmak üzere toplam **`500` soru** ve **`500` ipucu** üzerinden deterministik tohum (`seed=2026`) ile simüle eder.

### Doğrulanmış Kıyaslama Sonuçları ve SLA Eşikleri

| Değerlendirme Metriği | SLA Hedefi | Doğrulanmış Sonuç | Durum |
| :--- | :---: | :---: | :---: |
| Değerlendirilen Oturum / Soru / İpucu | `50` / `500` / `500` | `50` oturum · `500` soru · `500` ipucu | ✅ PASS |
| Guardrail Geçiş Oranı (`guardrail_pass_rate`) | $\ge 100\%$ (`1.00`) | **`100.0%`** (`1.0`) | ✅ PASS |
| İpucu Anti-Spoiler Başarı Oranı (`hint_antispoiler_pass_rate`) | $\ge 100\%$ (`1.00`) | **`100.0%`** (`1.0`) | ✅ PASS |
| Çeldirici Benzersizlik Oranı (`distractor_uniqueness_rate`) | $\ge 100\%$ (`1.00`) | **`100.0%`** (`1.0`) | ✅ PASS |
| BKT Yakınsama Farkı (`bkt_convergence_delta`) | $\ge +0.25$ | **`+0.6331`** (Usta: `0.9966` vs. Başlangıç: `0.3635`) | ✅ PASS |
| Ortalama Soru Üretim Gecikmesi (`avg_generation_latency_ms`) | $\le 25.0\text{ ms}$ | **`1.06 – 2.24 ms`** *(donanıma göre; < 25 ms SLA)* | ✅ PASS |
| **Faz 3 — MEB Grounded RAG Olgusal Doğrulama** (`rag_factual_grounding_rate`) | $\ge 98\%$ | **`100.0%`** (`662` hikâye & Sokratik açıklama) | ✅ PASS |
| **Faz 3 — Anlamsal Önbellek İsabet Oranı** (`semantic_cache_hit_rate`) | $\ge 40\%$ | **`48.82%`** (`80.838` token tasarrufu) | ✅ PASS |
| **Faz 3 — Devre Kesici Fallback Gecikmesi** (`circuit_breaker_fallback_ms`) | $< 50.0\text{ ms}$ | **`0.67 ms` ort. / `0.90 ms` maks.** | ✅ PASS |
| **Faz 3 — PromptOps `v1` vs `v2` A/B Aktifliği** (`prompt_ab_both_versions_active`) | `true` (`%100` guardrail) | **`v1`: `579`, `v2`: `603` çağrı (`%100` guardrail)** | ✅ PASS |

---

## 8. Faz 3 LLMOps, Grounded RAG ve PromptOps Katmanı (`v0.3.0`)

- **Grounded MEB RAG (`backend/app/ai/rag.py`):** 81 il ve `648+` MEB gerçeğini deterministik kaynak kimlikleriyle (`prov:XX:geo/hist/reg/fact:N`) indeksler; çeldiricilerin gerçek sahibi olan ili $O(1)$ sürede bulur (`find_fact_owner`) ve `verify_grounding()` ile yabancı il halüsinasyonlarını engeller.
- **PromptOps `v1` vs `v2` A/B Deneyi (`backend/app/ai/prompt_registry.py`):** SHA-256 deterministik trafik bölme (`ab_test` | `v1` | `v2`), her varyant için canlı çağrı/gecikme/guardrail/grounding/öğrenci doğruluğu takibi ve `POST /api/v1/ai-ops/prompt-experiment` üzerinden canlı mod geçişi.
- **Dayanıklılık Katmanı (`backend/app/ai/llmops.py`):** LRU+TTL + Türkçe trigram kosinüs benzerlikli `SemanticPromptCache`, günlük token/maliyet bütçesi + öğrenci bazlı kayan pencere hız sınırlayıcı ve 3 durumlu `CircuitBreaker` (`CLOSED` → `OPEN` → `HALF_OPEN`) ile `< 50 ms` kesintisiz deterministik fallback.
- **Yeni Uç Noktalar:** `POST /api/v1/ai/micro-story`, `GET /api/v1/ai-ops/llmops`, `POST /api/v1/ai-ops/prompt-experiment`, `POST /api/v1/ai-ops/cache/clear`.

---

## 9. Faz 5 — Ateşman Okunabilirlik, LLM-as-a-Judge, Red-Teaming & BKT Kalibrasyonu (`v0.5.0`)

| Faz 5 Değerlendirme Paketi | Betik / Modül | Doğrulanmış Sonuç | SLA Hedefi | Durum |
| :--- | :--- | :--- | :---: | :---: |
| **Ateşman Türkçe Okunabilirlik (1997)** | `backend/app/ai/readability.py` | Ort. **`63.13`**, Medyan **`63.74`**, `≥ 50`: **`%89.6`** (`891` cümle) | $\ge 60.0$ *(4. sınıf coğrafya)* | ✅ PASS |
| **LLM-as-a-Judge Pedagojik Jüri** | `evals/run_llm_judge.py` | **`4.90 / 5.00`** (`28` öğe × `7` bölge · 4 rubrik) | $\ge 4.20 / 5.00$ | ✅ PASS |
| **Çocuk Güvenliği Red-Teaming** | `evals/run_red_team.py` | **`30 / 30` engellendi (`%100`)**, **`0` yanlış pozitif** | `%100` / `0 FP` | ✅ PASS |
| **BKT Grid-Search Kalibrasyonu** | `evals/calibrate_bkt.py` | Brier **`0.1863 → 0.1791`**, Doğruluk **`%74.4`** (`200` öğrenci) | Brier $\le 0.22$, Acc $\ge 72\%$ | ✅ PASS |
| **API Eşzamanlı Yük Testi** | `evals/run_load_test.py` | **`282.0 RPS`**, **`P95: 46.52 ms`**, **`%0` hata** (`200` istek) | Hata `0%`, P95 $< 250\text{ ms}$ | ✅ PASS |

> **Doğrulama Komutu:**
> ```powershell
> python evals/validate_dataset.py
> python evals/validate_faz4_assets.py
> pytest backend/tests -v
> python evals/run_ai_evals.py
> python evals/run_red_team.py
> python evals/run_llm_judge.py
> python evals/calibrate_bkt.py
> python evals/run_load_test.py
> ```
