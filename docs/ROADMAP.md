# 🗺️ KaşifHarita AI — 6 Fazlı Operasyonel Yapay Zekâ Geliştirme Yol Haritası

Bu belge, **Operasyonel Yapay Zekâ Dersi** kapsamında geliştirilen **KaşifHarita AI** projesinin `v0.1.0` (MVP) sürümünden `v1.0.0` (üretim canlı yayını) sürümüne kadar uzanan **6 fazlı SDLC + MLOps / LLMOps yaşam döngüsünü**, ölçülebilir çıkış kriterlerini (*Definition of Done / SLA*) ve sürümleme stratejisini tanımlar.

---

## Faz Akış Diyagramı

```mermaid
flowchart LR
    F1["Faz 1 (v0.1.0)<br/>Temel Mimari & 81 İl MVP<br/>✅ Tamamlandı"] --> F2["Faz 2 (v0.2.0)<br/>Veri Kalıcılığı & Analitik<br/>✅ Tamamlandı"]
    F2 --> F3["Faz 3 (v0.3.0)<br/>Canlı LLMOps & RAG<br/>✅ Tamamlandı"]
    F3 --> F4["Faz 4 (v0.4.0)<br/>Çok Modlu & Erişilebilirlik<br/>✅ Tamamlandı"]
    F4 --> F5["Faz 5 (v0.5.0)<br/>AI Evals & Red-Teaming<br/>🔜 Sıradaki"]
    F5 --> F6["Faz 6 (v1.0.0)<br/>CI/CD, Gözlemlenebilirlik & Canlı Yayın<br/>🚀 Final"]
```

---

## Faz Özeti ve Ölçülebilir Çıkış Kriterleri (KPI / SLA)

| Faz | Sürüm | Odak Alanı | Ölçülebilir Çıkış Kriteri (Definition of Done) | Durum |
| :--- | :--- | :--- | :--- | :--- |
| **Faz 1** | `v0.1.0` | Temel Mimari, 81 İl Veri Seti & Deterministik MVP | 81/81 il veri doğrulama `%100`, `pytest` `23/23 PASS`, AI eval guardrail & anti-spoiler `%100`, çalışan FastAPI + React SVG harita. | ✅ Tamamlandı |
| **Faz 2** | `v0.2.0` | Veri Kalıcılığı, Sınıf Analitiği & Komşuluk Oyunu | SQLite/PostgreSQL ORM kalıcılığı (`31/31 pytest`), yeniden başlatmada oturum kaybı `%0`, 81 illi BFS Komşu İl Rotası modu ve UTF-8-BOM CSV/PDF öğretmen raporu. | ✅ Tamamlandı |
| **Faz 3** | `v0.3.0` | Canlı LLMOps, Grounded RAG & PromptOps | `v1` vs `v2` prompt A/B yönlendirici (`42/42 pytest`), MEB Grounded RAG doğrulama `%100`, anlamsal önbellek isabeti `%48.8`, devre kesici fallback `0.67 ms` (`< 50 ms`). | ✅ Tamamlandı |
| **Faz 4** | `v0.4.0` | Çok Modlu (Multimodal) Öğrenme & Erişilebilirlik | Türkçe Web Speech TTS, 3 katmanlı harita (`Siyasi` / `Fiziki SB.4.3.5` / `İklim & Tarım`), Okabe-Ito renk körlüğü paleti, Lexend disleksi modu, tam klavye navigasyonu ve PWA (`46/46 pytest`). | ✅ Tamamlandı |
| **Faz 5** | `v0.5.0` | AI Evals, Ateşman Okunabilirlik & Red-Teaming | Ateşman Türkçe Okunabilirlik skoru `≥ 70` (ilkokul 3.-4. sınıf düzeyi), red-team güvenlik testleri `%100 PASS`, BKT parametre kalibrasyonu ve Playwright E2E `%100`. | 🔜 Sıradaki |
| **Faz 6** | `v1.0.0` | CI/CD, Üretim Gözlemlenebilirliği & Bulut Canlı Yayını | GitHub Actions yeşil CI kapısı, `/metrics` (P50/P95 gecikme `< 2 sn`, guardrail ihlal `< %1`), HTTPS canlı yayın URL'si ve final teknik raporu. | 🗺️ Planlandı |

---

## Ayrıntılı Faz Planı

### Faz 1 — Temel Mimari, 81 İl Veri Seti & Deterministik MVP (`v0.1.0`) ✅

- [x] MEB 2018 (`SB.4.2`, `SB.4.3`, `HB.3.5`) ve 2024+ Türkiye Yüzyılı Maarif Modeli (`SB.4.2.1` / `SBAB10.1`, `SB.4.3.3`, `HB.3.4.1`) kazanım matrisi (`docs/PEDAGOGY_MEB.md`).
- [x] Piaget, Vygotsky (ZPD & Scaffolding), Mayer (CTML) ve Dweck/SDT ilkelerinin oyun mekaniklerine işlenmesi.
- [x] 81 il, 7 coğrafi bölge, 486 benzersiz coğrafi/tarihî/yöresel özellik ve 243 adet 3 kademeli Sokratik ipucu içeren veri seti (`data/provinces_tr.json`).
- [x] Veri bütünlüğü ve spoiler sızıntı doğrulayıcısı (`evals/validate_dataset.py` — 0 hata, 0 uyarı, maks. 19 kelime/cümle).
- [x] FastAPI backend: 4 parametreli BKT motoru (`bkt.py`), Vygotsky ZPD seçici, `v1` prompt kayıt defteri, 4 katmanlı guardrail motoru, `GeminiProvider` + `DeterministicPedagogicalProvider` ve canlı telemetri.
- [x] React 19 + TypeScript + 81 illi SVG Türkiye haritası, 5 etkileşim modu, Kaşif Baykuş asistanı, 7 Bölge Pasaportu ve Öğretmen/YZ Paneli.
- [x] 23 birim/entegrasyon testi (`pytest`) ve 50 oturum / 500 soruluk sentetik AI eval kıyaslaması (`evals/run_ai_evals.py`).

---

### Faz 2 — Veri Kalıcılığı, Sınıf Analitiği & Komşuluk Oyunu (`v0.2.0`) ✅

- [x] **Kalıcı Veritabanı Katmanı:** Bellek içi öğrenci ve telemetri deposunun SQLAlchemy 2.x ORM (`backend/app/db/`) ile SQLite (ve PostgreSQL uyumlu `DATABASE_URL`) kalıcı veritabanına taşınması; sunucu yeniden başlatmalarında sıfır veri kaybı (`test_persistence.py`).
- [x] **Anonim Sınıf & Öğretmen Rapor Ekranı:** Öğrenci mahremiyetini (KVKK / sıfır PII) koruyan takma ad + sınıf kodu oturumu (`POST /api/v1/student/session`); öğretmen için bölge bazlı hakimiyet ısı haritası, en çok zorlanılan iller tablosu, anonim sıralama ve UTF-8-BOM CSV / Yazdır-PDF dışa aktarımı (`GET /api/v1/teacher/classroom/{code}/analytics` & `export.csv`).
- [x] **Yeni Oyun Modu — "Komşu İl Rotası":** 81 ilin doğrulanmış sınır komşuluk grafı (`data/turkey_neighbors.json`) ve BFS en kısa yol algoritmasıyla haritada komşu iller üzerinden rota kurma oyunu + Kaşif Baykuş BFS rota ipucu (`SB.4.3.1`).
- [x] **Günlük Görevler & Tematik Rozet Albümü:** 7 bölge pasaportuna ek olarak 4 tematik rozet (*Millî Mücadele Yolcusu*, *Lezzet Kaşifi*, *Doğal Miras Koruyucusu*, *Rota Ustası*) ve otomatik yenilenen 3 günlük keşif görevi.

---

### Faz 3 — Canlı LLMOps, Grounded RAG & PromptOps (`v0.3.0`) ✅

- [x] **PromptOps (`v1` vs `v2` A/B Deneyleri):** `backend/app/ai/prompts/v2/` şablonları (`question_gen`, `hint_gen`, `story_gen`, `socratic_feedback`), SHA-256 deterministik `PromptABRouter`, canlı A/B mod değiştirme (`POST /api/v1/ai-ops/prompt-experiment`), MEB kaynaklı mikro-hikâye (`POST /api/v1/ai/micro-story`) ve çeldirici-ilişkili bağlamsal Sokratik geri bildirim.
- [x] **Grounded RAG (Halüsinasyon Önleme):** 81 il ve 648+ MEB gerçeğini indeksleyen `GroundedMEBRetriever` (`backend/app/ai/rag.py`), O(1) çeldirici kaynak eşleştirme (`find_fact_owner`) ve yabancı il halüsinasyonlarını engelleyen üretim sonrası doğrulayıcı (`verify_grounding` — `%100` MEB kaynak uyumu).
- [x] **Anlamsal Önbellekleme, Maliyet Kontrolü & Devre Kesici:** LRU+TTL ve Türkçe trigram kosinüs benzerlikli `SemanticPromptCache` (`%48.8` isabet), günlük token/maliyet bütçesi + öğrenci bazlı kayan pencere hız sınırlayıcı ve 3 durumlu `CircuitBreaker` (`CLOSED`/`OPEN`/`HALF_OPEN`, `0.67 ms` fallback geçişi) + canlı **`LLMOps & RAG`** kontrol sekmesi.

---

### Faz 4 — Çok Modlu (Multimodal) Öğrenme & Erişilebilirlik (`v0.4.0`) ✅

- [x] **Türkçe Sesli Anlatım (TTS):** `frontend/src/services/tts.ts` Web Speech API (`tr-TR`) sarmalayıcısı; il kartları, Kaşif Baykuş mikro-hikâyeleri, sorular, Sokratik ipuçları, rota görevleri ve fiziki harita bilgi kartları için sesli dinleme (`0.85x` yavaş çocuk hızı / `1.0x` normal + otomatik okuma seçeneği).
- [x] **Fiziki Harita & Katman Geçişi (`SB.4.3.5`):** `data/turkey_physical_layers.json` + `GET /api/v1/physical-layers` (8 dağ, 6 göl, 6 akarsu, 7 iklim/tarım bölgesi); Siyasi, Fiziki (yükselti renklendirmesi + etkileşimli dağ/göl/akarsu katmanları) ve İklim & Tarım harita görünümleri.
- [x] **Kapsayıcı Erişilebilirlik (WCAG 2.1 AA+) & PWA:** `AccessibilityMenu.tsx` üzerinden Okabe-Ito renk körlüğü dostu 7 bölge paleti, Lexend yazı tipli Disleksi Dostu Mod (`data-dyslexia="true"`), 81 ilde tam klavye navigasyonu + `/` hızlı il arama çubuğu, `manifest.webmanifest`, `sw.js` Service Worker ve SVG uygulama ikonları (`evals/validate_faz4_assets.py` `%100 PASS`).

---

### Faz 5 — Otomatik AI Evals, Ateşman Okunabilirlik & Red-Teaming (`v0.5.0`) 🧪🛡️

- [ ] **Ateşman Türkçe Okunabilirlik Denetimi:** Üretilen tüm soru, ipucu ve geri bildirimlerin Ateşman formülü ile otomatik skorlanması (hedef: ilkokul 3.-4. sınıf için kolay/çok kolay bandı, `≥ 70`).
- [ ] **LLM-as-a-Judge Değerlendirme Hattı:** Pedagojik uygunluk, olumlu pekiştirme tonu, MEB kazanım uyumu ve çeldirici kalitesi için çok kriterli otomatik değerlendirme raporu.
- [ ] **Çocuk Güvenliği Red-Teaming Paketi:** *Prompt injection*, uygunsuz içerik tetikleme, spoiler sızıntısı ve halüsinasyon zorlama senaryolarını kapsayan otomatik güvenlik regresyon testleri.
- [ ] **BKT Parametre Kalibrasyonu & Yük Testleri:** Simüle edilmiş öğrenci profilleriyle BKT parametrelerinin (`p_init`, `p_transit`, `p_slip`, `p_guess`) kalibrasyonu, Playwright uçtan uca (E2E) testleri ve API yük testi.

---

### Faz 6 — CI/CD Otomasyonu, Gözlemlenebilirlik & Bulut Canlı Yayını (`v1.0.0`) 🚀

- [ ] **GitHub Actions CI/CD Aktivasyonu:** `docs/ci.workflow.example.yml` şablonunun `.github/workflows/ci.yml` olarak etkinleştirilmesi; her PR'da veri doğrulama, `pytest`, AI eval SLA kapısı ve frontend derleme kontrolü.
- [ ] **Üretim Gözlemlenebilirliği (Observability):** Yapılandırılmış JSON loglama, Prometheus uyumlu `/metrics` uç noktası (P50/P95 gecikme, guardrail ihlal oranı, LLM/fallback dağılımı, token kullanımı) ve anomali uyarı eşikleri.
- [ ] **Bulut Canlı Yayını (Production Deployment):** Docker imajlarının bulut platformunda (Cloud Run / Render / Railway) HTTPS ile canlıya alınması, ortam sağlık kontrolleri ve canlı demo bağlantısı.
- [ ] **Final Akademik Teslim Paketi:** Final mimari raporu, deneysel AI eval kıyaslama grafikleri ve ders sunumu.

---

## GitHub Sürümleme ve Dal Stratejisi

- **`main` dalı:** Her zaman çalışan, testleri ve AI eval kapıları geçmiş kararlı sürümü barındırır.
- **Özellik dalları:** Her faz için `feat/faz-2-persistence`, `feat/faz-3-llmops`, `feat/faz-4-multimodal`, `feat/faz-5-evals`, `feat/faz-6-deploy` dalları üzerinden geliştirme ve birleştirme yapılır.
- **Semantik Etiketler (Tags):** Her faz tamamlandığında ilgili sürüm etiketi (`v0.1.0` → `v1.0.0`) oluşturulur.
