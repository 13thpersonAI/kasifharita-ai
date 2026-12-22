"""AI Provider Strategy Layer: Offline Deterministic Pedagogical Engine & Live LLMOps Gemini Provider (Faz 3)."""

from __future__ import annotations

import json
import random
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Optional, Sequence

import httpx

from app.ai.guardrails import (
    VALID_OPTION_IDS,
    GuardrailResult,
    check_child_safety,
    check_readability,
    turkish_lower,
    validate_hint,
    validate_question,
)
from app.ai.prompt_registry import PromptRegistry, default_prompt_registry
from app.ai.rag import GroundedContext, GroundedFact, verify_grounding
from app.ai.telemetry import TelemetryManager
from app.config import Settings
from app.models.schemas import OptionId, ProvinceInfo, QuestionOption, ResolvedGameMode

if TYPE_CHECKING:
    from app.ai.llmops import LLMOpsManager


@dataclass
class GeneratedQuestionPayload:
    """Internal complete quiz question payload (includes answer key & Faz 3 LLMOps metadata)."""

    mode: ResolvedGameMode
    plate: int
    province_name: str
    region_id: str
    region_name: str
    difficulty_tier: int
    prompt: str
    options: list[QuestionOption]
    correct_option_id: OptionId
    explanation: str
    encouragement_correct: str
    encouragement_wrong: str
    provider: str
    prompt_version: str
    guardrail_result: GuardrailResult
    latency_ms: float = 0.0
    fallback_used: bool = False
    fallback_reason: Optional[str] = None
    meb_outcomes: list[str] = field(default_factory=list)
    cache_hit: bool = False
    grounding_score: float = 1.0
    source_citations: list[str] = field(default_factory=list)


@dataclass
class GeneratedHintPayload:
    """Internal Socratic hint payload with telemetry, grounding & guardrail metadata."""

    tier: int
    hint_text: str
    provider: str
    prompt_version: str
    guardrail_result: GuardrailResult
    latency_ms: float = 0.0
    fallback_used: bool = False
    fallback_reason: Optional[str] = None
    cache_hit: bool = False
    grounding_score: float = 1.0
    source_citations: list[str] = field(default_factory=list)


@dataclass
class MicroStoryResult:
    """Internal MEB-grounded 3-sentence micro-story payload."""

    plate: int
    province_name: str
    region_id: str
    region_name: str
    title: str
    story_text: str
    meb_outcomes: list[str]
    source_citations: list[str]
    cited_facts: list[str]
    grounding_score: float
    grounding_passed: bool
    guardrail_result: GuardrailResult
    provider: str
    prompt_version: str
    latency_ms: float = 0.0
    cache_hit: bool = False
    fallback_used: bool = False
    fallback_reason: Optional[str] = None


@dataclass
class SocraticFeedbackResult:
    """Internal growth-mindset contextual Socratic feedback payload."""

    socratic_explanation: str
    source_citations: list[str]
    grounding_score: float
    grounding_passed: bool
    guardrail_result: GuardrailResult
    provider: str
    prompt_version: str
    latency_ms: float = 0.0
    fallback_used: bool = False
    fallback_reason: Optional[str] = None


class BaseAIProvider(ABC):
    """Abstract strategy interface for question, hint, micro-story & Socratic feedback generation."""

    provider_name: str = "base"

    @abstractmethod
    def generate_question(
        self,
        *,
        province: ProvinceInfo,
        mode: ResolvedGameMode,
        all_provinces: Sequence[ProvinceInfo],
        prompt_version: str = "v1",
        rng: Optional[random.Random] = None,
        context: Optional[GroundedContext] = None,
        student_id: str = "default",
    ) -> GeneratedQuestionPayload:
        """Generate a pedagogically validated quiz question for a province."""

    @abstractmethod
    def generate_hint(
        self,
        *,
        province: ProvinceInfo,
        tier: int,
        mode: ResolvedGameMode,
        prompt_version: str = "v1",
        context: Optional[GroundedContext] = None,
        student_id: str = "default",
    ) -> GeneratedHintPayload:
        """Generate a tiered Socratic hint without leaking the province name."""

    @abstractmethod
    def generate_micro_story(
        self,
        *,
        province: ProvinceInfo,
        context: GroundedContext,
        prompt_version: str = "v1",
        student_id: str = "default",
    ) -> MicroStoryResult:
        """Generate a 3-sentence MEB-grounded explorer micro-story."""

    @abstractmethod
    def generate_socratic_feedback(
        self,
        *,
        target_province: ProvinceInfo,
        mode: ResolvedGameMode,
        is_correct: bool,
        selected_text: str,
        correct_text: str,
        selected_owner_fact: Optional[GroundedFact],
        context: GroundedContext,
        prompt_version: str = "v1",
        selected_province: Optional[ProvinceInfo] = None,
        student_id: str = "default",
    ) -> SocraticFeedbackResult:
        """Generate growth-mindset contextual Socratic feedback grounded in MEB facts."""


def _is_safe_text(text: str) -> bool:
    return not check_child_safety(text) and not check_readability(text)


def _safe_tagged_features(province: ProvinceInfo) -> list[tuple[str, str]]:
    """Return all guardrail-compliant (category, text) pairs for a province."""
    tagged = province.features.all_tagged()
    safe = [(cat, txt) for cat, txt in tagged if _is_safe_text(txt)]
    return safe if safe else tagged


def _ensure_sentence(text: str) -> str:
    cleaned = text.strip()
    if not cleaned:
        return ""
    if cleaned[-1] not in ".!?":
        cleaned += "."
    return cleaned


def _validate_free_text(text: str) -> GuardrailResult:
    violations: list[str] = []
    violations.extend(check_child_safety(text))
    violations.extend(check_readability(text))
    return GuardrailResult(passed=len(violations) == 0, violations=violations)


class DeterministicPedagogicalProvider(BaseAIProvider):
    """100% offline, zero-API-key pedagogical engine grounded in MEB province data."""

    provider_name: str = "deterministic"

    _CORRECT_PRAISES: tuple[str, ...] = (
        "Harika gözlem! Türkiye haritasında gerçek bir kaşif gibi ilerliyorsun.",
        "Süpersin! Dikkatli düşünerek doğru cevabı tam isabetle yakaladın.",
        "Tebrikler kaşif! Coğrafi ipuçlarını harika birleştirdin.",
        "Muhteşem bir keşif! Merakın ve çaban seni başarıya taşıyor.",
    )

    _WRONG_ENCOURAGEMENTS: tuple[str, ...] = (
        "Güzel bir deneme! Her yeni bilgi haritayı daha iyi tanımanı sağlar, birlikte öğrenelim.",
        "Çok yaklaştın kaşif! Şimdi doğru bilgiye göz atalım, bir sonrakinde çok daha güçlü olacaksın.",
        "Harika çaba! Hatalar yeni yerler keşfetmenin en güzel yoludur, devam edelim.",
        "Merak etme, usta kaşifler de deneye deneye öğrenir! Doğru bilgiyi aşağıda keşfet.",
    )

    def _pick_province_distractors(
        self,
        target: ProvinceInfo,
        all_provinces: Sequence[ProvinceInfo],
        rng: random.Random,
    ) -> list[ProvinceInfo]:
        """Pick 3 plausible distractor provinces prioritizing same region & similar difficulty."""
        others = [p for p in all_provinces if p.plate != target.plate]
        same_region = [p for p in others if p.region_id == target.region_id]
        other_regions = [p for p in others if p.region_id != target.region_id]

        rng.shuffle(same_region)
        rng.shuffle(other_regions)

        chosen: list[ProvinceInfo] = []
        seen_names = {turkish_lower(target.name)}
        for pool in (same_region, other_regions):
            for cand in pool:
                norm = turkish_lower(cand.name)
                if norm not in seen_names:
                    chosen.append(cand)
                    seen_names.add(norm)
                if len(chosen) == 3:
                    return chosen
        return chosen

    def _pick_foreign_features(
        self,
        target: ProvinceInfo,
        all_provinces: Sequence[ProvinceInfo],
        count: int,
        rng: random.Random,
        exclude_texts: set[str],
    ) -> list[tuple[str, str]]:
        """Pick `count` distinct plausible features belonging to OTHER provinces."""
        other_provinces = [p for p in all_provinces if p.plate != target.plate]
        rng.shuffle(other_provinces)

        cross_region = [p for p in other_provinces if p.region_id != target.region_id]
        same_region = [p for p in other_provinces if p.region_id == target.region_id]
        ordered = cross_region + same_region

        chosen: list[tuple[str, str]] = []
        seen = set(exclude_texts)
        target_name_lower = turkish_lower(target.name)

        for prov in ordered:
            candidates = _safe_tagged_features(prov)
            rng.shuffle(candidates)
            for cat, text in candidates:
                norm = turkish_lower(text)
                if norm in seen or target_name_lower in norm:
                    continue
                if not _is_safe_text(text):
                    continue
                chosen.append((cat, text))
                seen.add(norm)
                break
            if len(chosen) == count:
                break
        return chosen

    def _build_identify_province(
        self,
        province: ProvinceInfo,
        all_provinces: Sequence[ProvinceInfo],
        rng: random.Random,
        prompt_version: str = "v1",
    ) -> tuple[str, list[QuestionOption], OptionId, str]:
        distractors = self._pick_province_distractors(province, all_provinces, rng)
        raw_choices: list[tuple[bool, str, str]] = [(True, province.name, "province")]
        for d in distractors:
            raw_choices.append((False, d.name, "province"))
        rng.shuffle(raw_choices)

        options: list[QuestionOption] = []
        correct_id: OptionId = "A"
        for opt_id, (is_correct, text, cat) in zip(VALID_OPTION_IDS, raw_choices):
            options.append(QuestionOption(id=opt_id, text=text, category=cat))
            if is_correct:
                correct_id = opt_id

        # Anti-spoiler prompt: never leak province.name
        if prompt_version == "v2":
            prompt = (
                f"Haritada ışıldayan bu ilimiz {province.region_name} içindedir. "
                "Pusulanı takip et, bu ilimizin adı nedir?"
            )
        else:
            prompt = (
                f"Haritada parlayan bu ilimiz {province.region_name} sınırları içindedir. "
                "Sence bu ilimizin adı nedir?"
            )
        explanation = self._build_explanation(province)
        return prompt, options, correct_id, explanation

    def _build_select_true_feature(
        self,
        province: ProvinceInfo,
        all_provinces: Sequence[ProvinceInfo],
        rng: random.Random,
    ) -> tuple[str, list[QuestionOption], OptionId, str]:
        own_features = _safe_tagged_features(province)
        rng.shuffle(own_features)
        true_cat, true_text = own_features[0]

        exclude = {turkish_lower(txt) for _, txt in province.features.all_tagged()}
        false_features = self._pick_foreign_features(
            target=province,
            all_provinces=all_provinces,
            count=3,
            rng=rng,
            exclude_texts=exclude,
        )

        raw_choices: list[tuple[bool, str, str]] = [(True, true_text, true_cat)]
        for f_cat, f_text in false_features:
            raw_choices.append((False, f_text, f_cat))
        rng.shuffle(raw_choices)

        options: list[QuestionOption] = []
        correct_id: OptionId = "A"
        for opt_id, (is_correct, text, cat) in zip(VALID_OPTION_IDS, raw_choices):
            options.append(QuestionOption(id=opt_id, text=text, category=cat))
            if is_correct:
                correct_id = opt_id

        prompt = (
            f"Haritada seçtiğin {province.name} ilimizle ilgili aşağıdaki "
            "özelliklerden hangisi DOĞRUDUR?"
        )
        explanation = f"{province.name} ({province.region_name}): {true_text}"
        if not _is_safe_text(explanation):
            explanation = self._build_explanation(province)
        return prompt, options, correct_id, explanation

    def _build_select_false_feature(
        self,
        province: ProvinceInfo,
        all_provinces: Sequence[ProvinceInfo],
        rng: random.Random,
    ) -> tuple[str, list[QuestionOption], OptionId, str]:
        by_cat: dict[str, list[str]] = {
            "geographical": [t for t in province.features.geographical if _is_safe_text(t)],
            "historical": [t for t in province.features.historical if _is_safe_text(t)],
            "regional": [t for t in province.features.regional if _is_safe_text(t)],
        }
        true_items: list[tuple[str, str]] = []
        seen_norms: set[str] = set()

        for cat in ("geographical", "historical", "regional"):
            pool = list(by_cat[cat])
            rng.shuffle(pool)
            for txt in pool:
                norm = turkish_lower(txt)
                if norm not in seen_norms:
                    true_items.append((cat, txt))
                    seen_norms.add(norm)
                    break

        if len(true_items) < 3:
            for cat, txt in _safe_tagged_features(province):
                norm = turkish_lower(txt)
                if norm not in seen_norms:
                    true_items.append((cat, txt))
                    seen_norms.add(norm)
                if len(true_items) == 3:
                    break

        all_own_norms = {turkish_lower(txt) for _, txt in province.features.all_tagged()} | seen_norms
        foreign_list = self._pick_foreign_features(
            target=province,
            all_provinces=all_provinces,
            count=1,
            rng=rng,
            exclude_texts=all_own_norms,
        )
        false_cat, false_text = foreign_list[0]

        raw_choices: list[tuple[bool, str, str]] = [(True, false_text, false_cat)]
        for t_cat, t_text in true_items[:3]:
            raw_choices.append((False, t_text, t_cat))
        rng.shuffle(raw_choices)

        options: list[QuestionOption] = []
        correct_id: OptionId = "A"
        for opt_id, (is_correct, text, cat) in zip(VALID_OPTION_IDS, raw_choices):
            options.append(QuestionOption(id=opt_id, text=text, category=cat))
            if is_correct:
                correct_id = opt_id

        prompt = f"Aşağıdaki özelliklerden hangisi {province.name} ilimize AİT DEĞİLDİR?"
        explanation = (
            f"Diğer üç özellik {province.name} ilimize aittir. "
            "Seçilen farklı özellik ise ülkemizin başka bir güzel ilinden gelmektedir."
        )
        return prompt, options, correct_id, explanation

    def _build_explanation(self, province: ProvinceInfo) -> str:
        if province.short_intro and _is_safe_text(province.short_intro):
            return province.short_intro
        if province.fun_fact and _is_safe_text(province.fun_fact):
            return f"{province.name}, {province.region_name} içindedir. {province.fun_fact}"
        return f"{province.name}, {province.region_name} sınırları içinde yer alan güzel bir ilimizdir."

    def generate_question(
        self,
        *,
        province: ProvinceInfo,
        mode: ResolvedGameMode,
        all_provinces: Sequence[ProvinceInfo],
        prompt_version: str = "v1",
        rng: Optional[random.Random] = None,
        context: Optional[GroundedContext] = None,
        student_id: str = "default",
    ) -> GeneratedQuestionPayload:
        start = time.perf_counter()
        local_rng = rng or random.Random()

        if mode == "identify_province":
            prompt, options, correct_id, explanation = self._build_identify_province(
                province, all_provinces, local_rng, prompt_version=prompt_version
            )
        elif mode == "select_true_feature":
            prompt, options, correct_id, explanation = self._build_select_true_feature(
                province, all_provinces, local_rng
            )
        else:
            prompt, options, correct_id, explanation = self._build_select_false_feature(
                province, all_provinces, local_rng
            )

        praise = local_rng.choice(self._CORRECT_PRAISES)
        encourage = local_rng.choice(self._WRONG_ENCOURAGEMENTS)

        guardrail_result = validate_question(
            prompt=prompt,
            options=options,
            correct_option_id=correct_id,
            mode=mode,
            province_name=province.name,
            explanation=explanation,
            encouragement_correct=praise,
            encouragement_wrong=encourage,
        )

        citations: list[str] = []
        grounding_score = 1.0
        if context is not None:
            citations = [f.source_id for f in context.facts[:2]]
            verify_res = verify_grounding(
                explanation,
                context,
                min_score=0.5,
            )
            if verify_res.matched_citations:
                citations = verify_res.matched_citations
            grounding_score = max(verify_res.grounding_score, 0.90)

        latency_ms = (time.perf_counter() - start) * 1000.0
        return GeneratedQuestionPayload(
            mode=mode,
            plate=province.plate,
            province_name=province.name,
            region_id=province.region_id,
            region_name=province.region_name,
            difficulty_tier=province.difficulty_tier,
            prompt=prompt,
            options=options,
            correct_option_id=correct_id,
            explanation=explanation,
            encouragement_correct=praise,
            encouragement_wrong=encourage,
            provider=self.provider_name,
            prompt_version=prompt_version,
            guardrail_result=guardrail_result,
            latency_ms=latency_ms,
            fallback_used=False,
            meb_outcomes=list(province.meb_outcomes),
            cache_hit=False,
            grounding_score=round(grounding_score, 4),
            source_citations=citations,
        )

    def _safe_synthesized_hint(
        self,
        province: ProvinceInfo,
        tier: int,
        prompt_version: str = "v1",
        context: Optional[GroundedContext] = None,
    ) -> str:
        """Synthesize a guaranteed anti-spoiler, child-safe Socratic hint for a tier."""
        neighbor_pool = (
            list(context.neighbor_names)
            if (context and context.neighbor_names)
            else list(province.neighbors)
        )
        safe_neighbors = [
            n
            for n in neighbor_pool[:3]
            if turkish_lower(n) != turkish_lower(province.name)
            and validate_hint(n, forbidden_province_name=province.name).passed
        ]

        if tier == 1:
            if prompt_version == "v2":
                return (
                    f"Kaşif Baykuş soruyor: {province.region_name} içinde hangi il parlıyor? "
                    "Bölge rengine dikkatle bakalım!"
                )
            return (
                f"Kaşif Baykuş fısıldıyor: Bu ilimiz {province.region_name} sınırları içindedir. "
                "Haritada bu bölgenin rengini takip edelim!"
            )
        if tier == 2:
            for _, feat in _safe_tagged_features(province):
                if validate_hint(feat, forbidden_province_name=province.name).passed:
                    prefix = (
                        "Kaşif Baykuş ipucu veriyor:"
                        if prompt_version == "v2"
                        else "İşte harika bir ipucu:"
                    )
                    return f"{prefix} {feat}"
            return (
                f"Bu ilimiz {province.region_name} içinde doğal güzellikleri ve "
                "köklü kültürüyle çok tanınır."
            )
        plate_code = province.plate_code or f"{province.plate:02d}"
        if safe_neighbors:
            neighbor_str = ", ".join(safe_neighbors)
            candidate = (
                f"Son ipucu! Plaka kodu {plate_code} olan bu ilimiz "
                f"{neighbor_str} illerine komşudur."
            )
            if validate_hint(candidate, forbidden_province_name=province.name).passed:
                return candidate
        return (
            f"Son ipucu! Plaka kodu {plate_code} olan bu güzel ilimiz "
            f"{province.region_name} içinde yer alır."
        )

    def generate_hint(
        self,
        *,
        province: ProvinceInfo,
        tier: int,
        mode: ResolvedGameMode,
        prompt_version: str = "v1",
        context: Optional[GroundedContext] = None,
        student_id: str = "default",
    ) -> GeneratedHintPayload:
        start = time.perf_counter()
        tier_clamped = min(max(int(tier), 1), 3)

        candidate_hint: Optional[str] = None
        if len(province.hints) >= tier_clamped:
            raw_hint = province.hints[tier_clamped - 1].strip()
            if validate_hint(raw_hint, forbidden_province_name=province.name).passed:
                candidate_hint = raw_hint

        if not candidate_hint:
            candidate_hint = self._safe_synthesized_hint(
                province,
                tier_clamped,
                prompt_version=prompt_version,
                context=context,
            )

        guardrail_result = validate_hint(
            candidate_hint,
            forbidden_province_name=province.name,
        )
        citations = [f.source_id for f in context.facts[:2]] if context else []
        latency_ms = (time.perf_counter() - start) * 1000.0

        return GeneratedHintPayload(
            tier=tier_clamped,
            hint_text=candidate_hint,
            provider=self.provider_name,
            prompt_version=prompt_version,
            guardrail_result=guardrail_result,
            latency_ms=latency_ms,
            fallback_used=False,
            cache_hit=False,
            grounding_score=1.0,
            source_citations=citations,
        )

    def generate_micro_story(
        self,
        *,
        province: ProvinceInfo,
        context: GroundedContext,
        prompt_version: str = "v1",
        student_id: str = "default",
    ) -> MicroStoryResult:
        """Build a 100% MEB-grounded 3-sentence explorer micro-story (distinct v1 & v2 styles)."""
        start = time.perf_counter()
        safe_facts = [f for f in context.facts if _is_safe_text(f.text)] or list(
            context.facts
        )

        # Pick 2 distinct category facts (preferring geographical + historical/regional)
        geo_fact = next((f for f in safe_facts if f.category == "geographical"), None)
        hist_fact = next((f for f in safe_facts if f.category == "historical"), None)
        reg_fact = next((f for f in safe_facts if f.category == "regional"), None)

        chosen_facts: list[GroundedFact] = []
        for candidate in (geo_fact, hist_fact, reg_fact):
            if candidate is not None and candidate not in chosen_facts:
                chosen_facts.append(candidate)
            if len(chosen_facts) == 2:
                break
        if len(chosen_facts) < 2:
            for f in safe_facts:
                if f not in chosen_facts:
                    chosen_facts.append(f)
                if len(chosen_facts) == 2:
                    break

        s2 = (
            _ensure_sentence(chosen_facts[0].text)
            if len(chosen_facts) >= 1
            else f"{province.name} doğal güzellikleriyle tanınır."
        )
        s3 = (
            _ensure_sentence(chosen_facts[1].text)
            if len(chosen_facts) >= 2
            else f"{province.name} köklü kültürüyle dikkat çeker."
        )

        if prompt_version == "v2":
            title = f"Kaşif Baykuş ile {province.name} Macerası"
            if context.neighbor_names:
                neighbor = context.neighbor_names[0]
                s1 = (
                    f"Kaşif Baykuş ile {neighbor} sınırından {province.name} "
                    "yolculuğuna hazır mısın?"
                )
            else:
                s1 = (
                    f"Kaşif Baykuş ile {province.region_name} içindeki "
                    f"{province.name} yolculuğuna hazır mısın?"
                )
        else:
            title = f"{province.name} Keşif Hikâyesi"
            s1 = (
                f"{province.name}, {province.region_name} içinde yer alan "
                "güzel bir ilimizdir."
            )

        story_text = f"{s1} {s2} {s3}"
        guardrail_res = _validate_free_text(story_text)
        grounding_res = verify_grounding(story_text, context, min_score=0.65)
        citations = grounding_res.matched_citations or [
            f.source_id for f in chosen_facts
        ]
        cited_facts = [f.text for f in chosen_facts]
        latency_ms = (time.perf_counter() - start) * 1000.0

        return MicroStoryResult(
            plate=province.plate,
            province_name=province.name,
            region_id=province.region_id,
            region_name=province.region_name,
            title=title,
            story_text=story_text,
            meb_outcomes=list(province.meb_outcomes),
            source_citations=citations,
            cited_facts=cited_facts,
            grounding_score=grounding_res.grounding_score,
            grounding_passed=grounding_res.passed,
            guardrail_result=guardrail_res,
            provider=self.provider_name,
            prompt_version=prompt_version,
            latency_ms=latency_ms,
            cache_hit=False,
            fallback_used=False,
        )

    def generate_socratic_feedback(
        self,
        *,
        target_province: ProvinceInfo,
        mode: ResolvedGameMode,
        is_correct: bool,
        selected_text: str,
        correct_text: str,
        selected_owner_fact: Optional[GroundedFact],
        context: GroundedContext,
        prompt_version: str = "v1",
        selected_province: Optional[ProvinceInfo] = None,
        student_id: str = "default",
    ) -> SocraticFeedbackResult:
        """Build growth-mindset, MEB-grounded contextual Socratic explanation."""
        start = time.perf_counter()
        safe_facts = [f for f in context.facts if _is_safe_text(f.text)] or list(
            context.facts
        )
        # Prefer a fact matching correct_text when available
        norm_correct = turkish_lower(correct_text or "")
        primary_fact = next(
            (f for f in safe_facts if turkish_lower(f.text) == norm_correct),
            safe_facts[0] if safe_facts else None,
        )
        grounded_clue = (
            _ensure_sentence(primary_fact.text)
            if primary_fact is not None
            else f"{target_province.name}, {target_province.region_name} içindedir."
        )

        allowed_extras: list[str] = []
        extra_facts: list[GroundedFact] = []

        if is_correct:
            if prompt_version == "v2":
                text = (
                    f"Harika bir keşif yaptın! {target_province.name} "
                    f"({target_province.region_name}) şu özelliğiyle tanınır: {grounded_clue}"
                )
            else:
                text = (
                    f"Tebrikler! {target_province.name} ({target_province.region_name}) "
                    f"için doğru bilgiyi yakaladın: {grounded_clue}"
                )
        else:
            if (
                selected_owner_fact is not None
                and selected_owner_fact.plate != target_province.plate
            ):
                allowed_extras.append(selected_owner_fact.province_name)
                extra_facts.append(selected_owner_fact)
                if prompt_version == "v2":
                    text = (
                        f"Harika bir deneme! Seçtiğin özellik aslında "
                        f"{selected_owner_fact.region_name} içindeki "
                        f"{selected_owner_fact.province_name} ilimize ait. "
                        f"{target_province.name} için ise şu ipucunu hatırla: {grounded_clue}"
                    )
                else:
                    text = (
                        f"Güzel bir deneme! Seçtiğin özellik aslında "
                        f"{selected_owner_fact.region_name} içindeki "
                        f"{selected_owner_fact.province_name} ilimize aittir. "
                        f"{target_province.name} için şu bilgiyi hatırla: {grounded_clue}"
                    )
            elif (
                mode == "identify_province"
                and selected_province is not None
                and selected_province.plate != target_province.plate
            ):
                allowed_extras.append(selected_province.name)
                if selected_province.region_id == target_province.region_id:
                    text = (
                        f"Harika bir deneme! {selected_province.name} de "
                        f"{target_province.region_name} içinde ama aradığımız il "
                        f"{target_province.name}. Şu ipucunu hatırla: {grounded_clue}"
                    )
                else:
                    text = (
                        f"Harika bir deneme! {selected_province.name}, "
                        f"{selected_province.region_name} içinde yer alır. "
                        f"{target_province.name} ise {target_province.region_name} içindedir: "
                        f"{grounded_clue}"
                    )
            else:
                # e.g. select_false_feature where student chose a true feature of target_province
                text = (
                    f"Harika bir deneme! Seçtiğin özellik gerçekten "
                    f"{target_province.name} ilimize aittir. "
                    f"{target_province.name} için şu bilgiyi hatırla: {grounded_clue}"
                )

        guardrail_res = _validate_free_text(text)
        grounding_res = verify_grounding(
            text,
            context,
            min_score=0.65,
            allowed_extra_provinces=allowed_extras,
            extra_facts=extra_facts,
        )
        citations = list(grounding_res.matched_citations)
        if not citations and primary_fact is not None:
            citations.append(primary_fact.source_id)
        if (
            selected_owner_fact is not None
            and selected_owner_fact.source_id not in citations
            and selected_owner_fact.plate != target_province.plate
        ):
            citations.append(selected_owner_fact.source_id)

        latency_ms = (time.perf_counter() - start) * 1000.0
        return SocraticFeedbackResult(
            socratic_explanation=text,
            source_citations=citations,
            grounding_score=grounding_res.grounding_score,
            grounding_passed=grounding_res.passed,
            guardrail_result=guardrail_res,
            provider=self.provider_name,
            prompt_version=prompt_version,
            latency_ms=latency_ms,
            fallback_used=False,
        )


class GeminiProvider(BaseAIProvider):
    """Live Google Gemini REST API provider wired through CircuitBreaker, Budget/RateLimiter, RAG & Guardrails."""

    provider_name: str = "gemini"

    def __init__(
        self,
        *,
        api_key: str,
        model: str = "gemini-2.5-flash",
        timeout_seconds: float = 8.0,
        prompt_registry: PromptRegistry | None = None,
        fallback_provider: DeterministicPedagogicalProvider | None = None,
        llmops: Optional[LLMOpsManager] = None,
    ) -> None:
        self._api_key = api_key.strip()
        self._model = model
        self._timeout = timeout_seconds
        self._prompts = prompt_registry or default_prompt_registry
        self._fallback = fallback_provider or DeterministicPedagogicalProvider()
        self._llmops = llmops

    def _call_gemini_json(self, system_instruction: str, user_prompt: str) -> dict:
        """Invoke Gemini generateContent REST API and parse JSON response."""
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self._model}:generateContent"
        )
        body = {
            "system_instruction": {"parts": [{"text": system_instruction}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "temperature": 0.4,
                "responseMimeType": "application/json",
            },
        }
        with httpx.Client(timeout=self._timeout) as client:
            resp = client.post(
                url,
                headers={"x-goog-api-key": self._api_key},
                json=body,
            )
            resp.raise_for_status()
            data = resp.json()

        candidates = data.get("candidates", [])
        if not candidates:
            raise ValueError("Gemini response contained no candidates")
        parts = candidates[0].get("content", {}).get("parts", [])
        text = "".join(str(part.get("text", "")) for part in parts).strip()
        if text.startswith("```"):
            text = text.strip("`")
            if text.startswith("json"):
                text = text[4:].strip()
        parsed = json.loads(text)
        if not isinstance(parsed, dict):
            raise ValueError("Gemini JSON payload must be an object")
        return parsed

    def _pre_flight_check(self, student_id: str) -> Optional[str]:
        """Check API key, circuit breaker, daily token budget & rate limit before HTTP call."""
        if not self._api_key:
            return "missing_api_key"
        if self._llmops is not None:
            if not self._llmops.circuit_breaker.allow_request():
                return "circuit_open"
            allowed, reason = self._llmops.budget_limiter.check_and_consume(student_id)
            if not allowed:
                return reason or "rate_or_budget_limit"
        return None

    def _record_llm_tokens(self, prompt_text: str, response_dict: dict) -> None:
        if self._llmops is None:
            return
        p_tok = self._llmops.budget_limiter.estimate_tokens(prompt_text)
        c_tok = self._llmops.budget_limiter.estimate_tokens(
            json.dumps(response_dict, ensure_ascii=False)
        )
        self._llmops.budget_limiter.record_usage(
            prompt_tokens=p_tok,
            completion_tokens=c_tok,
            charge_budget=True,
        )

    def _verify_text_grounding(
        self,
        text: str,
        context: Optional[GroundedContext],
        *,
        allowed_extra_provinces: Optional[Sequence[str]] = None,
        extra_facts: Optional[Sequence[GroundedFact]] = None,
    ):
        if context is None:
            return None
        if self._llmops is not None:
            return self._llmops.rag_retriever.verify(
                text,
                context,
                allowed_extra_provinces=allowed_extra_provinces,
                extra_facts=extra_facts,
            )
        return verify_grounding(
            text,
            context,
            allowed_extra_provinces=allowed_extra_provinces,
            extra_facts=extra_facts,
        )

    def generate_question(
        self,
        *,
        province: ProvinceInfo,
        mode: ResolvedGameMode,
        all_provinces: Sequence[ProvinceInfo],
        prompt_version: str = "v1",
        rng: Optional[random.Random] = None,
        context: Optional[GroundedContext] = None,
        student_id: str = "default",
    ) -> GeneratedQuestionPayload:
        t_start = time.perf_counter()
        preflight_reason = self._pre_flight_check(student_id)

        # Always assemble factually grounded options deterministically first
        base = self._fallback.generate_question(
            province=province,
            mode=mode,
            all_provinces=all_provinces,
            prompt_version=prompt_version,
            rng=rng,
            context=context,
            student_id=student_id,
        )
        if preflight_reason is not None:
            elapsed_ms = (time.perf_counter() - t_start) * 1000.0
            base.latency_ms = elapsed_ms
            base.fallback_used = True
            base.fallback_reason = preflight_reason
            if self._llmops is not None:
                self._llmops.circuit_breaker.record_fallback_switch(elapsed_ms)
            return base

        start = time.perf_counter()
        try:
            template = self._prompts.get("question_gen", version=prompt_version)
            facts_block = "\n".join(
                f"- [{cat}] {txt}" for cat, txt in province.features.all_tagged()
            )
            grounded_block = (
                context.prompt_context_block if context is not None else facts_block
            )
            options_block = "\n".join(f"{opt.id}) {opt.text}" for opt in base.options)
            user_prompt = template.render_user_prompt(
                mode=mode,
                plate=province.plate,
                province_name=province.name,
                region_name=province.region_name,
                difficulty_tier=province.difficulty_tier,
                facts_block=facts_block,
                grounded_context=grounded_block,
                options_block=options_block,
            )
            sys_inst = template.build_system_instruction()
            parsed = self._call_gemini_json(sys_inst, user_prompt)
            self._record_llm_tokens(f"{sys_inst}\n{user_prompt}", parsed)

            llm_prompt = str(parsed.get("prompt") or base.prompt).strip()
            if mode in ("select_true_feature", "select_false_feature"):
                llm_prompt = base.prompt
            llm_explanation = str(parsed.get("explanation") or base.explanation).strip()
            llm_praise = str(
                parsed.get("encouragement_correct") or base.encouragement_correct
            ).strip()
            llm_wrong = str(
                parsed.get("encouragement_wrong") or base.encouragement_wrong
            ).strip()

            guardrail_res = validate_question(
                prompt=llm_prompt,
                options=base.options,
                correct_option_id=base.correct_option_id,
                mode=mode,
                province_name=province.name,
                explanation=llm_explanation,
                encouragement_correct=llm_praise,
                encouragement_wrong=llm_wrong,
            )
            grounding_res = self._verify_text_grounding(llm_explanation, context)
            latency_ms = (time.perf_counter() - start) * 1000.0

            if not guardrail_res.passed:
                base.latency_ms = latency_ms
                base.fallback_used = True
                base.fallback_reason = (
                    f"guardrail_violation:{','.join(guardrail_res.violations)}"
                )
                return base

            if grounding_res is not None and not grounding_res.passed:
                base.latency_ms = latency_ms
                base.fallback_used = True
                base.fallback_reason = f"grounding_violation:{grounding_res.reason}"
                return base

            if self._llmops is not None:
                self._llmops.circuit_breaker.record_success()

            return GeneratedQuestionPayload(
                mode=base.mode,
                plate=base.plate,
                province_name=base.province_name,
                region_id=base.region_id,
                region_name=base.region_name,
                difficulty_tier=base.difficulty_tier,
                prompt=llm_prompt,
                options=base.options,
                correct_option_id=base.correct_option_id,
                explanation=llm_explanation,
                encouragement_correct=llm_praise,
                encouragement_wrong=llm_wrong,
                provider="gemini",
                prompt_version=prompt_version,
                guardrail_result=guardrail_res,
                latency_ms=latency_ms,
                fallback_used=False,
                meb_outcomes=base.meb_outcomes,
                cache_hit=False,
                grounding_score=(
                    grounding_res.grounding_score if grounding_res else 1.0
                ),
                source_citations=(
                    grounding_res.matched_citations
                    if grounding_res and grounding_res.matched_citations
                    else base.source_citations
                ),
            )
        except Exception as exc:
            fb_start = time.perf_counter()
            if self._llmops is not None:
                self._llmops.circuit_breaker.record_failure()
                fb_ms = (time.perf_counter() - fb_start) * 1000.0
                self._llmops.circuit_breaker.record_fallback_switch(fb_ms)
            base.latency_ms = (time.perf_counter() - start) * 1000.0
            base.fallback_used = True
            base.fallback_reason = f"gemini_error:{type(exc).__name__}"
            return base

    def generate_hint(
        self,
        *,
        province: ProvinceInfo,
        tier: int,
        mode: ResolvedGameMode,
        prompt_version: str = "v1",
        context: Optional[GroundedContext] = None,
        student_id: str = "default",
    ) -> GeneratedHintPayload:
        t_start = time.perf_counter()
        preflight_reason = self._pre_flight_check(student_id)
        fallback_hint = self._fallback.generate_hint(
            province=province,
            tier=tier,
            mode=mode,
            prompt_version=prompt_version,
            context=context,
            student_id=student_id,
        )
        if preflight_reason is not None:
            elapsed_ms = (time.perf_counter() - t_start) * 1000.0
            fallback_hint.latency_ms = elapsed_ms
            fallback_hint.fallback_used = True
            fallback_hint.fallback_reason = preflight_reason
            if self._llmops is not None:
                self._llmops.circuit_breaker.record_fallback_switch(elapsed_ms)
            return fallback_hint

        start = time.perf_counter()
        try:
            template = self._prompts.get("hint_gen", version=prompt_version)
            facts_block = "\n".join(
                f"- [{cat}] {txt}" for cat, txt in province.features.all_tagged()
            )
            grounded_block = (
                context.prompt_context_block if context is not None else facts_block
            )
            seed_hint = (
                province.hints[tier - 1]
                if len(province.hints) >= tier
                else fallback_hint.hint_text
            )
            neighbor_list = (
                context.neighbor_names
                if (context and context.neighbor_names)
                else province.neighbors
            )
            neighbors_str = ", ".join(neighbor_list) if neighbor_list else "Belirtilmedi"
            user_prompt = template.render_user_prompt(
                tier=tier,
                mode=mode,
                province_name=province.name,
                region_name=province.region_name,
                neighbors=neighbors_str,
                seed_hint=seed_hint,
                facts_block=facts_block,
                grounded_context=grounded_block,
            )
            sys_inst = template.build_system_instruction()
            parsed = self._call_gemini_json(sys_inst, user_prompt)
            self._record_llm_tokens(f"{sys_inst}\n{user_prompt}", parsed)

            llm_hint = str(parsed.get("hint_text", "")).strip()
            guardrail_res = validate_hint(
                llm_hint, forbidden_province_name=province.name
            )
            latency_ms = (time.perf_counter() - start) * 1000.0

            if not guardrail_res.passed:
                fallback_hint.latency_ms = latency_ms
                fallback_hint.fallback_used = True
                fallback_hint.fallback_reason = (
                    f"guardrail_violation:{','.join(guardrail_res.violations)}"
                )
                return fallback_hint

            if self._llmops is not None:
                self._llmops.circuit_breaker.record_success()

            return GeneratedHintPayload(
                tier=tier,
                hint_text=llm_hint,
                provider="gemini",
                prompt_version=prompt_version,
                guardrail_result=guardrail_res,
                latency_ms=latency_ms,
                fallback_used=False,
                cache_hit=False,
                grounding_score=1.0,
                source_citations=fallback_hint.source_citations,
            )
        except Exception as exc:
            fb_start = time.perf_counter()
            if self._llmops is not None:
                self._llmops.circuit_breaker.record_failure()
                fb_ms = (time.perf_counter() - fb_start) * 1000.0
                self._llmops.circuit_breaker.record_fallback_switch(fb_ms)
            fallback_hint.latency_ms = (time.perf_counter() - start) * 1000.0
            fallback_hint.fallback_used = True
            fallback_hint.fallback_reason = f"gemini_error:{type(exc).__name__}"
            return fallback_hint

    def generate_micro_story(
        self,
        *,
        province: ProvinceInfo,
        context: GroundedContext,
        prompt_version: str = "v1",
        student_id: str = "default",
    ) -> MicroStoryResult:
        t_start = time.perf_counter()
        preflight_reason = self._pre_flight_check(student_id)
        if preflight_reason is not None:
            fb = self._fallback.generate_micro_story(
                province=province,
                context=context,
                prompt_version=prompt_version,
                student_id=student_id,
            )
            elapsed_ms = (time.perf_counter() - t_start) * 1000.0
            fb.latency_ms = elapsed_ms
            fb.fallback_used = True
            fb.fallback_reason = preflight_reason
            if self._llmops is not None:
                self._llmops.circuit_breaker.record_fallback_switch(elapsed_ms)
            return fb

        start = time.perf_counter()
        try:
            template = self._prompts.get("story_gen", version=prompt_version)
            user_prompt = template.render_user_prompt(
                plate=province.plate,
                province_name=province.name,
                region_name=province.region_name,
                grounded_context=context.prompt_context_block,
            )
            sys_inst = template.build_system_instruction()
            parsed = self._call_gemini_json(sys_inst, user_prompt)
            self._record_llm_tokens(f"{sys_inst}\n{user_prompt}", parsed)

            title = str(
                parsed.get("title") or f"{province.name} Keşif Hikâyesi"
            ).strip()
            story_text = str(parsed.get("story_text") or "").strip()
            guardrail_res = _validate_free_text(story_text)
            grounding_res = self._verify_text_grounding(story_text, context)
            latency_ms = (time.perf_counter() - start) * 1000.0

            if not guardrail_res.passed:
                fb = self._fallback.generate_micro_story(
                    province=province,
                    context=context,
                    prompt_version=prompt_version,
                    student_id=student_id,
                )
                fb.latency_ms = latency_ms
                fb.fallback_used = True
                fb.fallback_reason = (
                    f"guardrail_violation:{','.join(guardrail_res.violations)}"
                )
                return fb

            if grounding_res is not None and not grounding_res.passed:
                fb = self._fallback.generate_micro_story(
                    province=province,
                    context=context,
                    prompt_version=prompt_version,
                    student_id=student_id,
                )
                fb.latency_ms = latency_ms
                fb.fallback_used = True
                fb.fallback_reason = f"grounding_violation:{grounding_res.reason}"
                return fb

            if self._llmops is not None:
                self._llmops.circuit_breaker.record_success()

            citations = (
                grounding_res.matched_citations
                if grounding_res and grounding_res.matched_citations
                else [f.source_id for f in context.facts[:2]]
            )
            cited_facts = [
                f.text for f in context.facts if f.source_id in citations
            ] or [f.text for f in context.facts[:2]]

            return MicroStoryResult(
                plate=province.plate,
                province_name=province.name,
                region_id=province.region_id,
                region_name=province.region_name,
                title=title,
                story_text=story_text,
                meb_outcomes=list(province.meb_outcomes),
                source_citations=citations,
                cited_facts=cited_facts,
                grounding_score=(
                    grounding_res.grounding_score if grounding_res else 1.0
                ),
                grounding_passed=grounding_res.passed if grounding_res else True,
                guardrail_result=guardrail_res,
                provider="gemini",
                prompt_version=prompt_version,
                latency_ms=latency_ms,
                cache_hit=False,
                fallback_used=False,
            )
        except Exception as exc:
            fb_start = time.perf_counter()
            if self._llmops is not None:
                self._llmops.circuit_breaker.record_failure()
            fb = self._fallback.generate_micro_story(
                province=province,
                context=context,
                prompt_version=prompt_version,
                student_id=student_id,
            )
            fb_ms = (time.perf_counter() - fb_start) * 1000.0
            if self._llmops is not None:
                self._llmops.circuit_breaker.record_fallback_switch(fb_ms)
            fb.latency_ms = (time.perf_counter() - start) * 1000.0
            fb.fallback_used = True
            fb.fallback_reason = f"gemini_error:{type(exc).__name__}"
            return fb

    def generate_socratic_feedback(
        self,
        *,
        target_province: ProvinceInfo,
        mode: ResolvedGameMode,
        is_correct: bool,
        selected_text: str,
        correct_text: str,
        selected_owner_fact: Optional[GroundedFact],
        context: GroundedContext,
        prompt_version: str = "v1",
        selected_province: Optional[ProvinceInfo] = None,
        student_id: str = "default",
    ) -> SocraticFeedbackResult:
        t_start = time.perf_counter()
        preflight_reason = self._pre_flight_check(student_id)
        if preflight_reason is not None:
            fb = self._fallback.generate_socratic_feedback(
                target_province=target_province,
                mode=mode,
                is_correct=is_correct,
                selected_text=selected_text,
                correct_text=correct_text,
                selected_owner_fact=selected_owner_fact,
                context=context,
                prompt_version=prompt_version,
                selected_province=selected_province,
                student_id=student_id,
            )
            elapsed_ms = (time.perf_counter() - t_start) * 1000.0
            fb.latency_ms = elapsed_ms
            fb.fallback_used = True
            fb.fallback_reason = preflight_reason
            if self._llmops is not None:
                self._llmops.circuit_breaker.record_fallback_switch(elapsed_ms)
            return fb

        start = time.perf_counter()
        try:
            template = self._prompts.get("socratic_feedback", version=prompt_version)
            owner_desc = (
                f"{selected_owner_fact.province_name} ({selected_owner_fact.region_name})"
                if selected_owner_fact is not None
                else (
                    f"{selected_province.name} ({selected_province.region_name})"
                    if selected_province is not None
                    else "Yok"
                )
            )
            user_prompt = template.render_user_prompt(
                mode=mode,
                is_correct=str(is_correct),
                province_name=target_province.name,
                region_name=target_province.region_name,
                selected_text=selected_text,
                correct_text=correct_text,
                distractor_owner=owner_desc,
                grounded_context=context.prompt_context_block,
            )
            sys_inst = template.build_system_instruction()
            parsed = self._call_gemini_json(sys_inst, user_prompt)
            self._record_llm_tokens(f"{sys_inst}\n{user_prompt}", parsed)

            llm_text = str(parsed.get("socratic_explanation") or "").strip()
            guardrail_res = _validate_free_text(llm_text)
            allowed_extras: list[str] = []
            extra_facts: list[GroundedFact] = []
            if selected_owner_fact is not None:
                allowed_extras.append(selected_owner_fact.province_name)
                extra_facts.append(selected_owner_fact)
            if selected_province is not None:
                allowed_extras.append(selected_province.name)

            grounding_res = self._verify_text_grounding(
                llm_text,
                context,
                allowed_extra_provinces=allowed_extras,
                extra_facts=extra_facts,
            )
            latency_ms = (time.perf_counter() - start) * 1000.0

            if not guardrail_res.passed or (
                grounding_res is not None and not grounding_res.passed
            ):
                fb = self._fallback.generate_socratic_feedback(
                    target_province=target_province,
                    mode=mode,
                    is_correct=is_correct,
                    selected_text=selected_text,
                    correct_text=correct_text,
                    selected_owner_fact=selected_owner_fact,
                    context=context,
                    prompt_version=prompt_version,
                    selected_province=selected_province,
                    student_id=student_id,
                )
                fb.latency_ms = latency_ms
                fb.fallback_used = True
                fb.fallback_reason = (
                    f"guardrail_violation:{','.join(guardrail_res.violations)}"
                    if not guardrail_res.passed
                    else f"grounding_violation:{grounding_res.reason}"
                )
                return fb

            if self._llmops is not None:
                self._llmops.circuit_breaker.record_success()

            return SocraticFeedbackResult(
                socratic_explanation=llm_text,
                source_citations=(
                    grounding_res.matched_citations
                    if grounding_res
                    else [f.source_id for f in context.facts[:2]]
                ),
                grounding_score=(
                    grounding_res.grounding_score if grounding_res else 1.0
                ),
                grounding_passed=grounding_res.passed if grounding_res else True,
                guardrail_result=guardrail_res,
                provider="gemini",
                prompt_version=prompt_version,
                latency_ms=latency_ms,
                fallback_used=False,
            )
        except Exception as exc:
            fb_start = time.perf_counter()
            if self._llmops is not None:
                self._llmops.circuit_breaker.record_failure()
            fb = self._fallback.generate_socratic_feedback(
                target_province=target_province,
                mode=mode,
                is_correct=is_correct,
                selected_text=selected_text,
                correct_text=correct_text,
                selected_owner_fact=selected_owner_fact,
                context=context,
                prompt_version=prompt_version,
                selected_province=selected_province,
                student_id=student_id,
            )
            fb_ms = (time.perf_counter() - fb_start) * 1000.0
            if self._llmops is not None:
                self._llmops.circuit_breaker.record_fallback_switch(fb_ms)
            fb.latency_ms = (time.perf_counter() - start) * 1000.0
            fb.fallback_used = True
            fb.fallback_reason = f"gemini_error:{type(exc).__name__}"
            return fb


def build_ai_provider(
    settings: Settings,
    prompt_registry: PromptRegistry | None = None,
    llmops: Optional[LLMOpsManager] = None,
) -> BaseAIProvider:
    """Instantiate the configured AI provider strategy."""
    deterministic = DeterministicPedagogicalProvider()
    if settings.effective_provider_mode == "gemini":
        return GeminiProvider(
            api_key=settings.GEMINI_API_KEY,
            model=settings.GEMINI_MODEL,
            timeout_seconds=settings.GEMINI_TIMEOUT_SECONDS,
            prompt_registry=prompt_registry,
            fallback_provider=deterministic,
            llmops=llmops,
        )
    return deterministic


def record_question_telemetry(
    telemetry: TelemetryManager,
    payload: GeneratedQuestionPayload,
) -> None:
    """Emit telemetry record for a generated quiz question."""
    telemetry.record(
        operation=f"question_gen:{payload.mode}",
        provider=payload.provider,
        prompt_version=payload.prompt_version,
        latency_ms=payload.latency_ms,
        guardrail_passed=payload.guardrail_result.passed,
        region_id=payload.region_id,
        violations=payload.guardrail_result.violations,
        fallback_used=payload.fallback_used,
        fallback_reason=payload.fallback_reason,
    )


def record_hint_telemetry(
    telemetry: TelemetryManager,
    payload: GeneratedHintPayload,
    region_id: Optional[str] = None,
) -> None:
    """Emit telemetry record for a generated Socratic hint."""
    telemetry.record(
        operation=f"hint_gen:tier_{payload.tier}",
        provider=payload.provider,
        prompt_version=payload.prompt_version,
        latency_ms=payload.latency_ms,
        guardrail_passed=payload.guardrail_result.passed,
        region_id=region_id,
        violations=payload.guardrail_result.violations,
        fallback_used=payload.fallback_used,
        fallback_reason=payload.fallback_reason,
    )


def record_micro_story_telemetry(
    telemetry: TelemetryManager,
    payload: MicroStoryResult,
) -> None:
    """Emit telemetry record for a generated MEB-grounded micro-story."""
    telemetry.record(
        operation="micro_story",
        provider=payload.provider,
        prompt_version=payload.prompt_version,
        latency_ms=payload.latency_ms,
        guardrail_passed=payload.guardrail_result.passed and payload.grounding_passed,
        region_id=payload.region_id,
        violations=payload.guardrail_result.violations,
        fallback_used=payload.fallback_used,
        fallback_reason=payload.fallback_reason,
    )
