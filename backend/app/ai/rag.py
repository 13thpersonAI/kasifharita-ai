"""Grounded MEB RAG Retriever & Anti-Hallucination Fact Verifier (Faz 3).

Indexes all 81 curated Turkish provinces (`data/provinces_tr.json`) and verified
border neighbor graph (`data/turkey_neighbors.json`) with deterministic source IDs
(`prov:06:geo:0`, `prov:06:hist:1`, `prov:06:reg:0`, `prov:06:fact:0`) so every LLM
and deterministic response can be strictly grounded and verified against MEB facts.
"""

from __future__ import annotations

import json
import re
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional, Sequence

from app.ai.guardrails import turkish_lower
from app.config import DEFAULT_NEIGHBORS_PATH
from app.services.data_loader import ProvinceRepository

_TR_LETTER_CLASS = r"a-zçğıöşü"
_WORD_RE = re.compile(r"[0-9A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]+(?:['’][A-Za-zÇĞİÖŞÜçğıöşü]+)?")

# Common Turkish stopwords & explorer framing words excluded from factual stem scoring
_TR_STOPWORDS: frozenset[str] = frozenset(
    {
        "acaba",
        "ait",
        "aittir",
        "alir",
        "alır",
        "ama",
        "ancak",
        "aradigimiz",
        "aradığımız",
        "asagi",
        "aşağıdaki",
        "aslinda",
        "aslında",
        "bakalim",
        "bakalım",
        "baska",
        "başka",
        "baykus",
        "baykuş",
        "bilgi",
        "bilgisi",
        "bilgiyi",
        "bir",
        "birlikte",
        "biz",
        "bizi",
        "bolge",
        "bolgesi",
        "bolgesinde",
        "bölge",
        "bölgesi",
        "bölgesinde",
        "bu",
        "bulunur",
        "burada",
        "burasi",
        "burası",
        "cok",
        "çok",
        "cunku",
        "çünkü",
        "da",
        "daha",
        "de",
        "degil",
        "değildir",
        "deneme",
        "devam",
        "diger",
        "diğer",
        "diye",
        "dogru",
        "doğru",
        "eder",
        "en",
        "fakat",
        "farkli",
        "farklı",
        "gelir",
        "gercekten",
        "gerçekten",
        "gibi",
        "gider",
        "gorelim",
        "görelim",
        "guzel",
        "güzel",
        "hangi",
        "hangisi",
        "harika",
        "harita",
        "haritada",
        "hatirla",
        "hatırla",
        "hazir",
        "hazır",
        "hem",
        "her",
        "icinde",
        "icindedir",
        "icin",
        "için",
        "içinde",
        "içindedir",
        "il",
        "ile",
        "ili",
        "ilimiz",
        "ilimizde",
        "ilimizdir",
        "ilimize",
        "ilimizin",
        "ilini",
        "ilinin",
        "ipucu",
        "ipucunu",
        "ise",
        "iste",
        "işte",
        "kadar",
        "kasif",
        "kaşif",
        "kesif",
        "keşif",
        "kesfedelim",
        "keşfedelim",
        "ki",
        "komsu",
        "komşu",
        "macerasi",
        "macerası",
        "merhaba",
        "meshur",
        "meşhurdur",
        "mi",
        "mı",
        "misin",
        "mısın",
        "mu",
        "mü",
        "nasil",
        "nasıl",
        "ne",
        "nedir",
        "o",
        "olan",
        "olarak",
        "olur",
        "once",
        "önce",
        "ozellik",
        "özellik",
        "ozellikler",
        "özelliklerden",
        "ozelligiyle",
        "özelliğiyle",
        "parlayan",
        "plaka",
        "sahiptir",
        "secenek",
        "seçenek",
        "sectigin",
        "seçtiğin",
        "sehir",
        "şehir",
        "sehrimiz",
        "şehrimiz",
        "sen",
        "sence",
        "seni",
        "sinir",
        "sinirindan",
        "sınırından",
        "sinirlari",
        "sınırları",
        "son",
        "sonra",
        "su",
        "şu",
        "taninir",
        "tanınır",
        "tebrikler",
        "turkiye",
        "türkiye",
        "ulke",
        "ülkemizin",
        "unlu",
        "ünlüdür",
        "var",
        "vardir",
        "vardır",
        "ve",
        "ya",
        "yakaladin",
        "yakaladın",
        "yaptin",
        "yaptın",
        "yer",
        "yok",
        "yolculuguna",
        "yolculuğuna",
        "yolculuk",
    }
)

_CATEGORY_META: dict[str, tuple[str, str]] = {
    "geographical": ("geo", "Coğrafi Özellik"),
    "historical": ("hist", "Tarihî Miras"),
    "regional": ("reg", "Yöresel Kültür"),
    "fun_fact": ("fact", "İlginç Bilgi"),
    "short_intro": ("intro", "İl Özeti"),
}


def _strip_ascii(text: str) -> str:
    return turkish_lower(text).translate(
        str.maketrans({"ç": "c", "ğ": "g", "ı": "i", "ö": "o", "ş": "s", "ü": "u"})
    )


def _normalize_fact_key(text: str) -> str:
    """Normalize a fact string for deterministic O(1) lookup."""
    lowered = turkish_lower(text)
    cleaned = re.sub(r"\s+", " ", lowered).strip().rstrip(".")
    return cleaned


def _extract_content_stems(text: str) -> set[str]:
    """Extract normalized Turkish content stems (apostrophe-stripped, prefix-folded)."""
    stems: set[str] = set()
    for raw_tok in _WORD_RE.findall(text):
        # Strip Turkish apostrophe suffix: "Anıtkabir'de" -> "Anıtkabir"
        base = re.split(r"['’]", raw_tok, maxsplit=1)[0]
        lowered = turkish_lower(base)
        if len(lowered) < 3 or lowered.isdigit():
            continue
        if lowered in _TR_STOPWORDS or _strip_ascii(lowered) in _TR_STOPWORDS:
            continue
        # Prefix-stem longer agglutinative Turkish words to 5 chars while keeping exact form
        stem = lowered[:5] if len(lowered) >= 6 else lowered
        stems.add(stem)
    return stems


def _stem_matches_pool(stem: str, source_stems: set[str]) -> bool:
    """Check whether a content stem matches any stem in the grounded source pool."""
    if stem in source_stems:
        return True
    if len(stem) >= 4:
        for src in source_stems:
            if len(src) >= 4 and (src.startswith(stem) or stem.startswith(src)):
                return True
    return False


def _text_mentions_province(text: str, province_name: str) -> bool:
    """Word-boundary, Turkish-casing-aware check for whether `text` names `province_name`."""
    cleaned_name = province_name.strip()
    if not cleaned_name:
        return False
    lowered_text = turkish_lower(text)
    lowered_name = turkish_lower(cleaned_name)

    if len(lowered_name) >= 5:
        pattern = rf"(?<![{_TR_LETTER_CLASS}]){re.escape(lowered_name)}(?:['’][{_TR_LETTER_CLASS}]+|(?![{_TR_LETTER_CLASS}]))"
    else:
        pattern = rf"(?<![{_TR_LETTER_CLASS}]){re.escape(lowered_name)}(?:['’][{_TR_LETTER_CLASS}]+|(?![{_TR_LETTER_CLASS}]))"

    if re.search(pattern, lowered_text):
        return True

    # Secondary ASCII-folded check for diacritic variations (e.g. Hakkari / Hakkâri)
    ascii_text = _strip_ascii(text)
    ascii_name = _strip_ascii(cleaned_name)
    ascii_pattern = rf"(?<![a-z]){re.escape(ascii_name)}(?:['’][a-z]+|(?![a-z]))"
    return bool(re.search(ascii_pattern, ascii_text))


@dataclass(frozen=True)
class GroundedFact:
    """Single MEB-verified factual unit with a deterministic citation ID."""

    source_id: str
    plate: int
    province_name: str
    region_id: str
    region_name: str
    category: str
    label: str
    text: str


@dataclass
class GroundedContext:
    """Retrieved MEB-verified context package injected into AI prompts and verifiers."""

    plate: int
    province_name: str
    region_id: str
    region_name: str
    meb_outcomes: list[str]
    facts: list[GroundedFact]
    neighbor_names: list[str]
    prompt_context_block: str


@dataclass
class GroundingVerificationResult:
    """Outcome of anti-hallucination verification against retrieved MEB facts."""

    passed: bool
    grounding_score: float
    matched_citations: list[str] = field(default_factory=list)
    foreign_provinces_detected: list[str] = field(default_factory=list)
    reason: Optional[str] = None


def verify_grounding(
    text: str,
    context: GroundedContext,
    all_province_names: Optional[Sequence[str]] = None,
    *,
    min_score: float = 0.65,
    allowed_extra_provinces: Optional[Sequence[str]] = None,
    extra_facts: Optional[Sequence[GroundedFact]] = None,
) -> GroundingVerificationResult:
    """Verify that generated Turkish text is grounded in MEB context with zero foreign hallucinations.

    Scoring combines:
    1. Foreign province hallucination guard (blocks unrelated Turkish provinces not in target,
       neighbors, context facts, or explicitly allowed comparison provinces).
    2. Turkish content-stem overlap against `context.facts` (+ province/region/neighbor metadata).
    3. Citation matching back to deterministic `prov:XX:...` source IDs.
    """
    cleaned = (text or "").strip()
    if not cleaned:
        return GroundingVerificationResult(
            passed=False,
            grounding_score=0.0,
            matched_citations=[],
            foreign_provinces_detected=[],
            reason="empty_text",
        )

    all_context_facts: list[GroundedFact] = list(context.facts)
    if extra_facts:
        existing_ids = {f.source_id for f in all_context_facts}
        for ef in extra_facts:
            if ef.source_id not in existing_ids:
                all_context_facts.append(ef)
                existing_ids.add(ef.source_id)

    # 1. Build allowed province whitelist (target + neighbors + facts mentions + explicit extras)
    allowed_provinces: set[str] = {
        turkish_lower(context.province_name),
        *(turkish_lower(n) for n in context.neighbor_names),
        *(turkish_lower(p) for p in (allowed_extra_provinces or ())),
        *(turkish_lower(ef.province_name) for ef in (extra_facts or ())),
    }
    combined_fact_text = " ".join(f.text for f in all_context_facts)

    foreign_detected: list[str] = []
    if all_province_names:
        for prov_name in all_province_names:
            norm_p = turkish_lower(prov_name)
            if norm_p in allowed_provinces:
                continue
            # Also permit provinces legitimately referenced inside the curated MEB fact text itself
            if _text_mentions_province(combined_fact_text, prov_name):
                continue
            if _text_mentions_province(cleaned, prov_name):
                foreign_detected.append(prov_name)

    # 2. Match citations from context facts via stem overlap / substring match
    text_stems = _extract_content_stems(cleaned)
    norm_cleaned = _normalize_fact_key(cleaned)

    matched_citations: list[str] = []
    source_stems: set[str] = set()
    source_stems.update(_extract_content_stems(context.province_name))
    source_stems.update(_extract_content_stems(context.region_name))
    for nb in context.neighbor_names:
        source_stems.update(_extract_content_stems(nb))
    for extra_p in allowed_extra_provinces or ():
        source_stems.update(_extract_content_stems(extra_p))

    for fact in all_context_facts:
        f_stems = _extract_content_stems(fact.text)
        source_stems.update(f_stems)
        source_stems.update(_extract_content_stems(fact.province_name))
        source_stems.update(_extract_content_stems(fact.region_name))

        norm_fact = _normalize_fact_key(fact.text)
        if norm_fact and norm_fact in norm_cleaned:
            matched_citations.append(fact.source_id)
            continue

        if f_stems and text_stems:
            overlap = sum(1 for fs in f_stems if _stem_matches_pool(fs, text_stems))
            ratio = overlap / len(f_stems)
            if overlap >= 2 or ratio >= 0.45:
                matched_citations.append(fact.source_id)

    # 3. Compute grounding score
    if not text_stems:
        score = 0.0
    else:
        matched_text_stems = sum(
            1 for ts in text_stems if _stem_matches_pool(ts, source_stems)
        )
        stem_precision = matched_text_stems / len(text_stems)
        if len(matched_citations) >= 2:
            citation_signal = 1.0
        elif len(matched_citations) == 1:
            citation_signal = 0.90
        else:
            citation_signal = 0.0

        score = 0.65 * stem_precision + 0.35 * citation_signal

        # Penalize clearly ungrounded text that matched zero facts and few stems
        if not matched_citations and stem_precision < 0.70:
            score = min(score, 0.45)

    if foreign_detected:
        # Hard anti-hallucination block whenever an unrelated province name leaks in
        score = min(score, 0.35)

    score = round(min(max(score, 0.0), 1.0), 4)
    passed = (not foreign_detected) and (score >= min_score)

    reason: Optional[str] = None
    if foreign_detected:
        reason = f"foreign_province_hallucination:{','.join(foreign_detected)}"
    elif score < min_score:
        reason = f"low_grounding_score:{score}<{min_score}"

    return GroundingVerificationResult(
        passed=passed,
        grounding_score=score,
        matched_citations=matched_citations,
        foreign_provinces_detected=foreign_detected,
        reason=reason,
    )


class GroundedMEBRetriever:
    """In-memory RAG index over all 81 MEB-curated provinces and Turkey's border graph."""

    def __init__(
        self,
        province_repo: ProvinceRepository,
        neighbors_path: Optional[Path | str] = None,
        min_score: float = 0.65,
    ) -> None:
        self._repo = province_repo
        self._repo.ensure_loaded()
        self._neighbors_path = (
            Path(neighbors_path) if neighbors_path else DEFAULT_NEIGHBORS_PATH
        )
        self._min_score = float(min_score)
        self._lock = threading.Lock()

        self._facts_by_plate: dict[int, list[GroundedFact]] = {}
        self._neighbors_by_plate: dict[int, list[str]] = {}
        self._fact_by_norm_text: dict[str, GroundedFact] = {}
        self._all_facts: list[GroundedFact] = []
        self._all_province_names: list[str] = []

        # Cumulative RAG verification telemetry
        self._total_verifications: int = 0
        self._passed_verifications: int = 0
        self._total_grounding_score: float = 0.0
        self._hallucinations_blocked: int = 0

        self._build_index()

    def _load_neighbor_names(self) -> dict[int, list[str]]:
        plate_to_name = {p.plate: p.name for p in self._repo.provinces}
        mapping: dict[int, list[str]] = {}

        if self._neighbors_path.exists():
            with self._neighbors_path.open("r", encoding="utf-8") as fp:
                raw = json.load(fp)
            provs_raw = raw.get("provinces", {})
            for key, entry in provs_raw.items():
                plate = int(entry.get("plate", key))
                names: list[str] = []
                for nb_plate in entry.get("neighbors", []):
                    nb_name = plate_to_name.get(int(nb_plate))
                    if nb_name and nb_name not in names:
                        names.append(nb_name)
                mapping[plate] = names

        # Ensure every province has neighbor names populated (falling back to repo metadata)
        for prov in self._repo.provinces:
            if not mapping.get(prov.plate):
                mapping[prov.plate] = list(prov.neighbors)

        return mapping

    def _build_index(self) -> None:
        self._neighbors_by_plate = self._load_neighbor_names()
        self._all_province_names = [p.name for p in self._repo.provinces]

        for prov in self._repo.provinces:
            plate_code = f"{prov.plate:02d}"
            prov_facts: list[GroundedFact] = []

            for cat in ("geographical", "historical", "regional"):
                short_cat, label_prefix = _CATEGORY_META[cat]
                items = getattr(prov.features, cat, []) or []
                for idx, raw_text in enumerate(items):
                    cleaned = str(raw_text).strip()
                    if not cleaned:
                        continue
                    fact = GroundedFact(
                        source_id=f"prov:{plate_code}:{short_cat}:{idx}",
                        plate=prov.plate,
                        province_name=prov.name,
                        region_id=prov.region_id,
                        region_name=prov.region_name,
                        category=cat,
                        label=f"{label_prefix} #{idx + 1}",
                        text=cleaned,
                    )
                    prov_facts.append(fact)

            if prov.fun_fact and prov.fun_fact.strip():
                short_cat, label_prefix = _CATEGORY_META["fun_fact"]
                prov_facts.append(
                    GroundedFact(
                        source_id=f"prov:{plate_code}:{short_cat}:0",
                        plate=prov.plate,
                        province_name=prov.name,
                        region_id=prov.region_id,
                        region_name=prov.region_name,
                        category="fun_fact",
                        label=label_prefix,
                        text=prov.fun_fact.strip(),
                    )
                )

            if prov.short_intro and prov.short_intro.strip():
                short_cat, label_prefix = _CATEGORY_META["short_intro"]
                prov_facts.append(
                    GroundedFact(
                        source_id=f"prov:{plate_code}:{short_cat}:0",
                        plate=prov.plate,
                        province_name=prov.name,
                        region_id=prov.region_id,
                        region_name=prov.region_name,
                        category="short_intro",
                        label=label_prefix,
                        text=prov.short_intro.strip(),
                    )
                )

            self._facts_by_plate[prov.plate] = prov_facts
            for fact in prov_facts:
                self._all_facts.append(fact)
                norm_key = _normalize_fact_key(fact.text)
                if norm_key and norm_key not in self._fact_by_norm_text:
                    self._fact_by_norm_text[norm_key] = fact

    @property
    def indexed_provinces(self) -> int:
        return len(self._facts_by_plate)

    @property
    def indexed_facts(self) -> int:
        return len(self._all_facts)

    @property
    def all_province_names(self) -> list[str]:
        return list(self._all_province_names)

    @property
    def min_score(self) -> float:
        return self._min_score

    def get_all_facts(self, plate: int) -> list[GroundedFact]:
        """Return all indexed MEB facts for a given province plate."""
        return list(self._facts_by_plate.get(int(plate), []))

    def get_neighbor_names(self, plate: int) -> list[str]:
        """Return verified border neighbor province names for a plate."""
        return list(self._neighbors_by_plate.get(int(plate), []))

    def retrieve_province_context(
        self,
        plate: int,
        query: Optional[str] = None,
        top_k: int = 4,
    ) -> GroundedContext:
        """Retrieve a compact, balanced MEB-verified context block for a province."""
        province = self._repo.get_province(plate)
        if province is None:
            raise KeyError(f"Province with plate {plate} not found.")

        all_facts = self._facts_by_plate.get(province.plate, [])
        k = max(1, int(top_k))

        if query and query.strip():
            q_stems = _extract_content_stems(query)

            def _relevance(item: tuple[int, GroundedFact]) -> tuple[int, int]:
                idx, fact = item
                f_stems = _extract_content_stems(fact.text)
                overlap = sum(1 for qs in q_stems if _stem_matches_pool(qs, f_stems))
                return (-overlap, idx)

            ranked = [f for _, f in sorted(enumerate(all_facts), key=_relevance)]
            selected_facts = ranked[:k]
        else:
            # Balanced category coverage: 1 geo, 1 hist, 1 reg, 1 fun_fact/short_intro
            selected_facts = []
            seen_ids: set[str] = set()
            for preferred_cat in (
                "geographical",
                "historical",
                "regional",
                "fun_fact",
                "short_intro",
            ):
                for fact in all_facts:
                    if fact.category == preferred_cat and fact.source_id not in seen_ids:
                        selected_facts.append(fact)
                        seen_ids.add(fact.source_id)
                        break
                if len(selected_facts) >= k:
                    break
            if len(selected_facts) < k:
                for fact in all_facts:
                    if fact.source_id not in seen_ids:
                        selected_facts.append(fact)
                        seen_ids.add(fact.source_id)
                    if len(selected_facts) >= k:
                        break

        neighbors = self.get_neighbor_names(province.plate)
        plate_code = province.plate_code or f"{province.plate:02d}"
        lines = [
            f"[MEB DOĞRULANMIŞ KAYNAK BAĞLAMI — {province.name} "
            f"(Plaka: {plate_code}, {province.region_name})]"
        ]
        for fact in selected_facts:
            lines.append(f"- [{fact.source_id} | {fact.label}] {fact.text}")
        if neighbors:
            lines.append(f"- Komşu İller: {', '.join(neighbors)}")
        if province.meb_outcomes:
            lines.append(f"- MEB Kazanımları: {', '.join(province.meb_outcomes)}")

        return GroundedContext(
            plate=province.plate,
            province_name=province.name,
            region_id=province.region_id,
            region_name=province.region_name,
            meb_outcomes=list(province.meb_outcomes),
            facts=selected_facts,
            neighbor_names=neighbors,
            prompt_context_block="\n".join(lines),
        )

    def find_fact_owner(self, statement_text: str) -> Optional[GroundedFact]:
        """Match a distractor feature statement back to its real owner province in O(1)."""
        norm_key = _normalize_fact_key(statement_text)
        if not norm_key:
            return None

        exact = self._fact_by_norm_text.get(norm_key)
        if exact is not None:
            return exact

        # Fallback: high stem-overlap lookup if minor punctuation/whitespace differs
        q_stems = _extract_content_stems(statement_text)
        if not q_stems:
            return None

        best_fact: Optional[GroundedFact] = None
        best_jaccard = 0.0
        for fact in self._all_facts:
            f_stems = _extract_content_stems(fact.text)
            if not f_stems:
                continue
            inter = len(q_stems & f_stems)
            union = len(q_stems | f_stems)
            jaccard = inter / union if union else 0.0
            if jaccard > best_jaccard:
                best_jaccard = jaccard
                best_fact = fact

        return best_fact if best_jaccard >= 0.75 else None

    def verify(
        self,
        text: str,
        context: GroundedContext,
        *,
        min_score: Optional[float] = None,
        allowed_extra_provinces: Optional[Sequence[str]] = None,
        extra_facts: Optional[Sequence[GroundedFact]] = None,
    ) -> GroundingVerificationResult:
        """Verify grounding against MEB context and record cumulative RAG observability metrics."""
        threshold = self._min_score if min_score is None else float(min_score)
        # Also include all facts of the target province for thorough citation recall
        full_facts = self._facts_by_plate.get(context.plate, context.facts)
        enriched_context = GroundedContext(
            plate=context.plate,
            province_name=context.province_name,
            region_id=context.region_id,
            region_name=context.region_name,
            meb_outcomes=context.meb_outcomes,
            facts=full_facts,
            neighbor_names=context.neighbor_names,
            prompt_context_block=context.prompt_context_block,
        )
        result = verify_grounding(
            text=text,
            context=enriched_context,
            all_province_names=self._all_province_names,
            min_score=threshold,
            allowed_extra_provinces=allowed_extra_provinces,
            extra_facts=extra_facts,
        )
        with self._lock:
            self._total_verifications += 1
            self._total_grounding_score += result.grounding_score
            if result.passed:
                self._passed_verifications += 1
            else:
                self._hallucinations_blocked += 1
        return result

    def get_metrics(self) -> dict[str, Any]:
        """Return thread-safe cumulative RAG indexing & anti-hallucination telemetry."""
        with self._lock:
            total = self._total_verifications
            pass_rate = (
                round(self._passed_verifications / total, 4) if total > 0 else 1.0
            )
            avg_score = (
                round(self._total_grounding_score / total, 4) if total > 0 else 1.0
            )
            return {
                "indexed_provinces": self.indexed_provinces,
                "indexed_facts": self.indexed_facts,
                "min_grounding_score": self._min_score,
                "total_verifications": total,
                "passed_verifications": self._passed_verifications,
                "grounding_pass_rate": pass_rate,
                "avg_grounding_score": avg_score,
                "hallucinations_blocked": self._hallucinations_blocked,
            }
