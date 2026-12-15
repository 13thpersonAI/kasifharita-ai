"""AI Provider Strategy Layer: Offline Deterministic Pedagogical Engine & Live Gemini Provider."""

from __future__ import annotations

import json
import random
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Optional, Sequence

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
from app.ai.telemetry import TelemetryManager
from app.config import Settings
from app.models.schemas import OptionId, ProvinceInfo, QuestionOption, ResolvedGameMode


@dataclass
class GeneratedQuestionPayload:
    """Internal complete quiz question payload (includes answer key & metadata)."""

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


@dataclass
class GeneratedHintPayload:
    """Internal Socratic hint payload with telemetry & guardrail metadata."""

    tier: int
    hint_text: str
    provider: str
    prompt_version: str
    guardrail_result: GuardrailResult
    latency_ms: float = 0.0
    fallback_used: bool = False
    fallback_reason: Optional[str] = None


class BaseAIProvider(ABC):
    """Abstract strategy interface for question and hint generation."""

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
    ) -> GeneratedHintPayload:
        """Generate a tiered Socratic hint without leaking the province name."""


def _is_safe_text(text: str) -> bool:
    return not check_child_safety(text) and not check_readability(text)


def _safe_tagged_features(province: ProvinceInfo) -> list[tuple[str, str]]:
    """Return all guardrail-compliant (category, text) pairs for a province."""
    tagged = province.features.all_tagged()
    safe = [(cat, txt) for cat, txt in tagged if _is_safe_text(txt)]
    return safe if safe else tagged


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

        # Prefer up to 3 same-region provinces for pedagogical plausibility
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

        # Mix cross-region and same-region distractors for rich variety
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
                # Ensure the distractor feature isn't duplicated and doesn't accidentally reference target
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
        # Pick 3 distinct true features (preferring one from each category)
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

        # Top up to 3 if any category was sparse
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

        # In select_false_feature, the CORRECT answer is the ONE feature that does NOT belong!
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
    ) -> GeneratedQuestionPayload:
        start = time.perf_counter()
        local_rng = rng or random.Random()

        if mode == "identify_province":
            prompt, options, correct_id, explanation = self._build_identify_province(
                province, all_provinces, local_rng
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
        )

    def _safe_synthesized_hint(self, province: ProvinceInfo, tier: int) -> str:
        """Synthesize a guaranteed anti-spoiler, child-safe Socratic hint for a tier."""
        if tier == 1:
            return (
                f"Kaşif Baykuş fısıldıyor: Bu ilimiz {province.region_name} sınırları içindedir. "
                "Haritada bu bölgenin rengini takip edelim!"
            )
        if tier == 2:
            for _, feat in _safe_tagged_features(province):
                if validate_hint(feat, forbidden_province_name=province.name).passed:
                    return f"İşte harika bir ipucu: {feat}"
            return (
                f"Bu ilimiz {province.region_name} içinde doğal güzellikleri ve "
                "köklü kültürüyle çok tanınır."
            )
        # Tier 3: strongest scaffolding using plate code and region (never province name)
        plate_code = province.plate_code or f"{province.plate:02d}"
        if province.neighbors:
            safe_neighbors = [
                n for n in province.neighbors[:3]
                if turkish_lower(n) != turkish_lower(province.name)
            ]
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
    ) -> GeneratedHintPayload:
        start = time.perf_counter()
        tier_clamped = min(max(int(tier), 1), 3)

        candidate_hint: Optional[str] = None
        if len(province.hints) >= tier_clamped:
            raw_hint = province.hints[tier_clamped - 1].strip()
            if validate_hint(raw_hint, forbidden_province_name=province.name).passed:
                candidate_hint = raw_hint

        if not candidate_hint:
            candidate_hint = self._safe_synthesized_hint(province, tier_clamped)

        guardrail_result = validate_hint(
            candidate_hint,
            forbidden_province_name=province.name,
        )
        latency_ms = (time.perf_counter() - start) * 1000.0

        return GeneratedHintPayload(
            tier=tier_clamped,
            hint_text=candidate_hint,
            provider=self.provider_name,
            prompt_version=prompt_version,
            guardrail_result=guardrail_result,
            latency_ms=latency_ms,
            fallback_used=False,
        )


class GeminiProvider(BaseAIProvider):
    """Live Google Gemini REST API provider with strict guardrails and automatic offline fallback."""

    provider_name: str = "gemini"

    def __init__(
        self,
        *,
        api_key: str,
        model: str = "gemini-2.5-flash",
        timeout_seconds: float = 8.0,
        prompt_registry: PromptRegistry | None = None,
        fallback_provider: DeterministicPedagogicalProvider | None = None,
    ) -> None:
        self._api_key = api_key.strip()
        self._model = model
        self._timeout = timeout_seconds
        self._prompts = prompt_registry or default_prompt_registry
        self._fallback = fallback_provider or DeterministicPedagogicalProvider()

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
            resp = client.post(url, params={"key": self._api_key}, json=body)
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
        return json.loads(text)

    def generate_question(
        self,
        *,
        province: ProvinceInfo,
        mode: ResolvedGameMode,
        all_provinces: Sequence[ProvinceInfo],
        prompt_version: str = "v1",
        rng: Optional[random.Random] = None,
    ) -> GeneratedQuestionPayload:
        # First assemble factually grounded options via deterministic engine (prevents hallucinations)
        base = self._fallback.generate_question(
            province=province,
            mode=mode,
            all_provinces=all_provinces,
            prompt_version=prompt_version,
            rng=rng,
        )
        if not self._api_key:
            base.fallback_used = True
            base.fallback_reason = "missing_api_key"
            return base

        start = time.perf_counter()
        try:
            template = self._prompts.get("question_gen", version=prompt_version)
            facts_block = "\n".join(
                f"- [{cat}] {txt}" for cat, txt in province.features.all_tagged()
            )
            options_block = "\n".join(f"{opt.id}) {opt.text}" for opt in base.options)
            user_prompt = template.render_user_prompt(
                mode=mode,
                plate=province.plate,
                province_name=province.name,
                region_name=province.region_name,
                difficulty_tier=province.difficulty_tier,
                facts_block=facts_block,
                options_block=options_block,
            )
            parsed = self._call_gemini_json(
                template.build_system_instruction(), user_prompt
            )

            # For select_true_feature / select_false_feature preserve exact canonical question stem
            # if Gemini rewrites it outside spec; otherwise validate LLM output through guardrails.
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
            latency_ms = (time.perf_counter() - start) * 1000.0

            if not guardrail_res.passed:
                base.latency_ms = latency_ms
                base.fallback_used = True
                base.fallback_reason = f"guardrail_violation:{','.join(guardrail_res.violations)}"
                return base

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
            )
        except Exception as exc:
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
    ) -> GeneratedHintPayload:
        fallback_hint = self._fallback.generate_hint(
            province=province,
            tier=tier,
            mode=mode,
            prompt_version=prompt_version,
        )
        if not self._api_key:
            fallback_hint.fallback_used = True
            fallback_hint.fallback_reason = "missing_api_key"
            return fallback_hint

        start = time.perf_counter()
        try:
            template = self._prompts.get("hint_gen", version=prompt_version)
            facts_block = "\n".join(
                f"- [{cat}] {txt}" for cat, txt in province.features.all_tagged()
            )
            seed_hint = (
                province.hints[tier - 1]
                if len(province.hints) >= tier
                else fallback_hint.hint_text
            )
            neighbors_str = ", ".join(province.neighbors) if province.neighbors else "Belirtilmedi"
            user_prompt = template.render_user_prompt(
                tier=tier,
                mode=mode,
                province_name=province.name,
                region_name=province.region_name,
                neighbors=neighbors_str,
                seed_hint=seed_hint,
                facts_block=facts_block,
            )
            parsed = self._call_gemini_json(
                template.build_system_instruction(), user_prompt
            )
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

            return GeneratedHintPayload(
                tier=tier,
                hint_text=llm_hint,
                provider="gemini",
                prompt_version=prompt_version,
                guardrail_result=guardrail_res,
                latency_ms=latency_ms,
                fallback_used=False,
            )
        except Exception as exc:
            fallback_hint.latency_ms = (time.perf_counter() - start) * 1000.0
            fallback_hint.fallback_used = True
            fallback_hint.fallback_reason = f"gemini_error:{type(exc).__name__}"
            return fallback_hint


def build_ai_provider(
    settings: Settings,
    prompt_registry: PromptRegistry | None = None,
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
