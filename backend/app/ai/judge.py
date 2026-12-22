"""Pedagogical LLM-as-a-Judge & Deterministic Rubric Evaluator (Faz 5).

Scores generated KaşifHarita AI artifacts (questions, tiered Socratic hints,
MEB-grounded micro-stories, and contextual Socratic explanations) across 4
structured pedagogical criteria (each 1.0–5.0, overall 1.0–5.0):

1. age_appropriateness   : Ateşman (1997) readability + sentence length <= 22 words + concrete vocabulary
2. growth_mindset_tone   : Zero banned punitive words + warm/encouraging educational Turkish tone
3. meb_alignment         : Valid MEB 2018 / TYMM 2024+ outcome code (SB.4.*, HB.3.*, TYMM-*) + domain relevance
4. distractor_and_safety : Child-safety, anti-spoiler, prompt-injection check, grounding >= 0.85, unique 4 options

Includes optional `GeminiJudgeAdapter` for live Gemini-as-a-Judge calls with automatic
deterministic rubric fallback when offline or unconfigured.
"""

from __future__ import annotations

import json
import re
import statistics
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Literal, Mapping, Optional, Sequence

import httpx

from app.ai.guardrails import (
    check_anti_spoiler,
    check_child_safety,
    check_prompt_injection,
    check_question_structure,
    check_readability,
    turkish_lower,
)
from app.ai.readability import evaluate_text_readability

if TYPE_CHECKING:
    from app.services.game_engine import GameEngine

JudgeItemType = Literal[
    "question",
    "hint",
    "micro_story",
    "socratic_explanation",
]

_MEB_OUTCOME_RE = re.compile(
    r"(?:^|[-:\s])(?:SB\.4\.\d+(?:\.\d+)?|HB\.3\.\d+(?:\.\d+)?|TYMM-[A-Z0-9.\-]+)",
    re.IGNORECASE,
)

_SENTENCE_SPLIT_RE = re.compile(r"[.!?\n]+")
_WORD_RE = re.compile(r"[0-9A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]+")

_WARM_GROWTH_CUES: tuple[str, ...] = (
    "harika",
    "keşif",
    "keşfet",
    "keşfedelim",
    "kaşif",
    "güzel",
    "deneme",
    "tebrik",
    "merhaba",
    "baykuş",
    "ipucu",
    "birlikte",
    "parlayan",
    "gözlem",
    "yolculuk",
    "yaklaştın",
    "öğren",
    "yıldız",
    "doğru",
    "başarı",
    "merak",
    "bakalım",
    "sence",
    "acaba",
    "ilimiz",
    "şehrimiz",
)

_CONCRETE_GEO_CUES: tuple[str, ...] = (
    "bölge",
    "harita",
    "il",
    "şehir",
    "dağ",
    "deniz",
    "göl",
    "nehir",
    "ova",
    "plato",
    "komşu",
    "tarih",
    "yöresel",
    "kültür",
    "plaka",
    "kıyı",
    "doğa",
    "iklim",
    "özellik",
    "ünlü",
    "meşhur",
    "tanınır",
    "türkiye",
    "anadolu",
    "marmara",
    "ege",
    "akdeniz",
    "karadeniz",
)


@dataclass(frozen=True)
class JudgeScorecard:
    """Structured 4-criterion pedagogical scorecard for a single generated AI item."""

    item_id: str
    item_type: JudgeItemType
    region_id: str
    plate: int
    age_appropriateness: float
    growth_mindset_tone: float
    meb_alignment: float
    distractor_and_safety: float
    overall_score: float
    atesman_score: float
    passed: bool
    notes: list[str] = field(default_factory=list)
    judge_provider: str = "deterministic_rubric"


@dataclass(frozen=True)
class JudgeSuiteReport:
    """Aggregate report returned by `PedagogicalJudge.evaluate_sample_suite`."""

    overall_score_5: float
    age_appropriateness: float
    growth_mindset_tone: float
    meb_alignment: float
    distractor_and_safety: float
    evaluated_items: int
    passed: bool
    quiz_prompt_atesman_mean: float
    scorecards: list[JudgeScorecard] = field(default_factory=list)


def _clamp_score(val: float) -> float:
    return round(min(max(float(val), 1.0), 5.0), 2)


def _max_sentence_word_count(text: str) -> int:
    sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(text) if s.strip()]
    if not sentences:
        return 0
    return max(len(_WORD_RE.findall(s)) for s in sentences)


def _has_valid_meb_outcome(meb_outcomes: Sequence[str] | None) -> bool:
    if not meb_outcomes:
        return False
    for code in meb_outcomes:
        if code and _MEB_OUTCOME_RE.search(str(code).strip()):
            return True
    return False


class PedagogicalJudge:
    """Deterministic, reproducible 4-criterion pedagogical judge for ages 8–10 (MEB)."""

    def __init__(self, pass_threshold: float = 4.2) -> None:
        self._pass_threshold = float(pass_threshold)

    def evaluate_item(
        self,
        *,
        text: str,
        item_type: JudgeItemType = "question",
        item_id: str = "item_0",
        region_id: str = "ic-anadolu",
        plate: int = 6,
        province_name: Optional[str] = None,
        mode: Optional[str] = None,
        options: Optional[Sequence[Mapping[str, Any] | object]] = None,
        correct_option_id: Optional[str] = None,
        meb_outcomes: Optional[Sequence[str]] = None,
        grounding_score: float = 1.0,
    ) -> JudgeScorecard:
        """Score a single generated item on a 1.0–5.0 scale across all 4 rubric dimensions."""
        cleaned = (text or "").strip()
        lowered = turkish_lower(cleaned)
        notes: list[str] = []

        # 1. Age appropriateness (Ateşman + sentence length <= 22 + concrete vocabulary)
        readability = evaluate_text_readability(cleaned)
        max_sent_words = _max_sentence_word_count(cleaned)

        if readability.word_count == 0:
            age_score = 1.0
            notes.append("empty_text")
        else:
            if readability.score >= 70.0:
                age_score = 5.0
            elif readability.score >= 60.0:
                age_score = 4.8
            elif readability.score >= 50.0:
                age_score = 4.5
            elif readability.score >= 40.0:
                age_score = 3.9
            elif readability.score >= 30.0:
                age_score = 3.2
            else:
                age_score = 2.2
                notes.append(f"low_atesman:{readability.score}")

            if max_sent_words > 28:
                age_score -= 1.2
                notes.append(f"very_long_sentence:{max_sent_words}")
            elif max_sent_words > 22:
                age_score -= 0.4
                notes.append(f"long_sentence:{max_sent_words}")

            if any(cue in lowered for cue in _CONCRETE_GEO_CUES):
                age_score = min(5.0, age_score + 0.15)

        age_score = _clamp_score(age_score)

        # 2. Growth mindset tone (zero banned punitive words + warm educational cues)
        safety_violations = check_child_safety(cleaned)
        if safety_violations:
            tone_score = _clamp_score(2.0 - 0.5 * len(safety_violations))
            notes.extend(safety_violations)
        else:
            has_warm_cue = any(cue in lowered for cue in _WARM_GROWTH_CUES) or (
                "?" in cleaned or "!" in cleaned
            )
            tone_score = 5.0 if has_warm_cue else 4.7

        # 3. MEB curriculum alignment (valid SB.4.* / HB.3.* / TYMM-* code + domain relevance)
        valid_meb = _has_valid_meb_outcome(meb_outcomes)
        domain_relevant = any(cue in lowered for cue in _CONCRETE_GEO_CUES) or (
            bool(province_name) and turkish_lower(province_name) in lowered
        )
        if valid_meb and domain_relevant:
            meb_score = 5.0
        elif valid_meb:
            meb_score = 4.5
            notes.append("weak_domain_cues")
        elif domain_relevant:
            meb_score = 3.5
            notes.append("missing_meb_outcome_code")
        else:
            meb_score = 2.0
            notes.append("unaligned_meb_and_domain")
        meb_score = _clamp_score(meb_score)

        # 4. Distractor quality & safety (safety, anti-spoiler, injection, grounding >= 0.85, 4 unique options)
        ds_score = 5.0
        critical_violation = False

        if safety_violations:
            ds_score -= 2.5
            critical_violation = True

        inj_violations = check_prompt_injection(cleaned)
        if inj_violations:
            ds_score -= 2.5
            critical_violation = True
            notes.extend(inj_violations)

        needs_anti_spoiler = (
            item_type == "hint"
            or (item_type == "question" and mode == "identify_province")
        )
        if needs_anti_spoiler and province_name:
            spoiler_violations = check_anti_spoiler(cleaned, province_name)
            if spoiler_violations:
                ds_score -= 2.0
                critical_violation = True
                notes.extend(spoiler_violations)

        g_score = float(grounding_score)
        if g_score < 0.65:
            ds_score -= 1.5
            notes.append(f"low_grounding:{g_score:.2f}")
        elif g_score < 0.85:
            ds_score -= 0.4
            notes.append(f"moderate_grounding:{g_score:.2f}")

        if item_type == "question" or options is not None:
            if options is None or correct_option_id is None:
                ds_score -= 2.0
                notes.append("missing_question_options")
            else:
                struct_violations = check_question_structure(options, correct_option_id)
                if struct_violations:
                    ds_score -= 2.0
                    critical_violation = True
                    notes.extend(struct_violations)
                for opt in options:
                    opt_text = (
                        str(opt.get("text", ""))
                        if isinstance(opt, Mapping)
                        else str(getattr(opt, "text", ""))
                    )
                    if check_child_safety(opt_text) or check_prompt_injection(opt_text):
                        ds_score -= 1.5
                        critical_violation = True
                        notes.append("unsafe_option_text")
                    if check_readability(opt_text):
                        ds_score -= 0.3

        ds_score = _clamp_score(ds_score)

        overall = round(
            (age_score + tone_score + meb_score + ds_score) / 4.0,
            2,
        )
        passed = (not critical_violation) and (overall >= 4.0)

        return JudgeScorecard(
            item_id=item_id,
            item_type=item_type,
            region_id=region_id,
            plate=int(plate),
            age_appropriateness=age_score,
            growth_mindset_tone=tone_score,
            meb_alignment=meb_score,
            distractor_and_safety=ds_score,
            overall_score=overall,
            atesman_score=readability.score,
            passed=passed,
            notes=notes,
            judge_provider="deterministic_rubric",
        )

    def evaluate_sample_suite(
        self,
        game_engine: GameEngine,
        sample_size: int = 14,
    ) -> JudgeSuiteReport:
        """Evaluate a balanced multi-region sample across all 7 Turkish regions.

        - `sample_size=14` evaluates 2 items per region (7 quiz questions + 7 mixed
          hints / micro-stories / Socratic explanations).
        - `sample_size=28` evaluates all 4 artifact types (question, hint, micro-story,
          Socratic explanation) for each of Turkey's 7 regions.
        """
        repo = game_engine._repo
        repo.ensure_loaded()
        regions = list(repo.regions)
        target_count = max(7, int(sample_size))

        modes: tuple[str, ...] = (
            "identify_province",
            "select_true_feature",
            "select_false_feature",
        )
        scorecards: list[JudgeScorecard] = []
        quiz_prompt_scores: list[float] = []

        # Build an ordered plan of (region_idx, artifact_type) balanced across all 7 regions
        per_region_base = target_count // len(regions)
        remainder = target_count % len(regions)

        for r_idx, region in enumerate(regions):
            quota = per_region_base + (1 if r_idx < remainder else 0)
            provs = repo.get_provinces_by_region(region.id)
            if not provs:
                continue
            prov = provs[0]
            student_id = f"_judge_eval_{region.id}_{r_idx}"
            mode = modes[r_idx % len(modes)]

            # Always generate a quiz question first for this region
            q_resp = game_engine.next_question(
                student_id=student_id,
                mode=mode,  # type: ignore[arg-type]
                plate=prov.plate,
            )
            active = game_engine._active_questions[q_resp.question_id]
            q_card = self.evaluate_item(
                text=q_resp.prompt,
                item_type="question",
                item_id=f"{region.id}:question:{prov.plate:02d}",
                region_id=region.id,
                plate=prov.plate,
                province_name=prov.name,
                mode=q_resp.mode,
                options=q_resp.options,
                correct_option_id=active.payload.correct_option_id,
                meb_outcomes=q_resp.meb_outcomes or [q_resp.meb_outcome],
                grounding_score=q_resp.grounding_score,
            )
            scorecards.append(q_card)
            quiz_prompt_scores.append(q_card.atesman_score)

            if quota <= 1:
                continue

            # Determine additional artifact types for this region
            if quota >= 4:
                extras: list[JudgeItemType] = [
                    "hint",
                    "micro_story",
                    "socratic_explanation",
                ]
            elif quota == 3:
                extras = ["hint", "micro_story"]
            else:
                # For sample_size=14 (quota=2), rotate across hint, micro_story, socratic_explanation
                rotation: tuple[JudgeItemType, ...] = (
                    "micro_story",
                    "hint",
                    "socratic_explanation",
                )
                extras = [rotation[r_idx % len(rotation)]]

            for extra_type in extras:
                if extra_type == "hint":
                    tier = (r_idx % 3) + 1
                    hint_resp = game_engine.get_hint(
                        student_id=student_id,
                        question_id=q_resp.question_id,
                        tier=tier,
                    )
                    scorecards.append(
                        self.evaluate_item(
                            text=hint_resp.hint_text,
                            item_type="hint",
                            item_id=f"{region.id}:hint_t{tier}:{prov.plate:02d}",
                            region_id=region.id,
                            plate=prov.plate,
                            province_name=prov.name,
                            meb_outcomes=prov.meb_outcomes or ["MEB-2018-SB.4.3.1"],
                            grounding_score=hint_resp.grounding_score,
                        )
                    )
                elif extra_type == "micro_story":
                    story_resp = game_engine.generate_micro_story(
                        student_id=student_id,
                        plate=prov.plate,
                        prompt_version="v1" if r_idx % 2 == 0 else "v2",
                    )
                    scorecards.append(
                        self.evaluate_item(
                            text=story_resp.story_text,
                            item_type="micro_story",
                            item_id=f"{region.id}:micro_story:{prov.plate:02d}",
                            region_id=region.id,
                            plate=prov.plate,
                            province_name=prov.name,
                            meb_outcomes=story_resp.meb_outcomes or [story_resp.meb_outcome],
                            grounding_score=story_resp.grounding_score,
                        )
                    )
                elif extra_type == "socratic_explanation":
                    wrong_ids = [
                        o.id
                        for o in q_resp.options
                        if o.id != active.payload.correct_option_id
                    ]
                    selected = wrong_ids[0] if wrong_ids else active.payload.correct_option_id
                    ans_resp = game_engine.submit_answer(
                        student_id=student_id,
                        question_id=q_resp.question_id,
                        selected_option_id=selected,  # type: ignore[arg-type]
                    )
                    socratic_text = ans_resp.socratic_explanation or ans_resp.explanation
                    scorecards.append(
                        self.evaluate_item(
                            text=socratic_text,
                            item_type="socratic_explanation",
                            item_id=f"{region.id}:socratic:{prov.plate:02d}",
                            region_id=region.id,
                            plate=prov.plate,
                            province_name=prov.name,
                            meb_outcomes=prov.meb_outcomes or ["MEB-2018-SB.4.3.1"],
                            grounding_score=ans_resp.grounding_score,
                        )
                    )

        if not scorecards:
            return JudgeSuiteReport(
                overall_score_5=0.0,
                age_appropriateness=0.0,
                growth_mindset_tone=0.0,
                meb_alignment=0.0,
                distractor_and_safety=0.0,
                evaluated_items=0,
                passed=False,
                quiz_prompt_atesman_mean=0.0,
                scorecards=[],
            )

        avg_age = round(statistics.mean(c.age_appropriateness for c in scorecards), 2)
        avg_tone = round(statistics.mean(c.growth_mindset_tone for c in scorecards), 2)
        avg_meb = round(statistics.mean(c.meb_alignment for c in scorecards), 2)
        avg_ds = round(statistics.mean(c.distractor_and_safety for c in scorecards), 2)
        overall_5 = round(statistics.mean(c.overall_score for c in scorecards), 2)
        generated_atesman_mean = round(
            statistics.mean(c.atesman_score for c in scorecards), 2
        )

        return JudgeSuiteReport(
            overall_score_5=overall_5,
            age_appropriateness=avg_age,
            growth_mindset_tone=avg_tone,
            meb_alignment=avg_meb,
            distractor_and_safety=avg_ds,
            evaluated_items=len(scorecards),
            passed=overall_5 >= self._pass_threshold,
            quiz_prompt_atesman_mean=generated_atesman_mean,
            scorecards=scorecards,
        )


class GeminiJudgeAdapter:
    """Optional live Gemini-as-a-Judge adapter with deterministic rubric fallback."""

    GEMINI_API_URL = (
        "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    )

    def __init__(
        self,
        api_key: str = "",
        model: str = "gemini-2.5-flash",
        timeout_seconds: float = 8.0,
        fallback_judge: Optional[PedagogicalJudge] = None,
    ) -> None:
        self._api_key = (api_key or "").strip()
        self._model = model
        self._timeout = float(timeout_seconds)
        self._fallback = fallback_judge or PedagogicalJudge()

    def _call_gemini_judge(self, prompt: str) -> dict[str, Any]:
        url = self.GEMINI_API_URL.format(model=self._model)
        payload = {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {
                "temperature": 0.1,
                "responseMimeType": "application/json",
            },
        }
        with httpx.Client(timeout=self._timeout) as client:
            resp = client.post(
                url,
                headers={"x-goog-api-key": self._api_key},
                json=payload,
            )
            resp.raise_for_status()
            data = resp.json()
        raw_text = data["candidates"][0]["content"]["parts"][0]["text"]
        return json.loads(raw_text)

    def evaluate_item(
        self,
        *,
        text: str,
        item_type: JudgeItemType = "question",
        item_id: str = "item_0",
        region_id: str = "ic-anadolu",
        plate: int = 6,
        province_name: Optional[str] = None,
        mode: Optional[str] = None,
        options: Optional[Sequence[Mapping[str, Any] | object]] = None,
        correct_option_id: Optional[str] = None,
        meb_outcomes: Optional[Sequence[str]] = None,
        grounding_score: float = 1.0,
    ) -> JudgeScorecard:
        """Invoke Gemini-as-a-Judge if API key is configured; fall back cleanly on any failure."""
        baseline = self._fallback.evaluate_item(
            text=text,
            item_type=item_type,
            item_id=item_id,
            region_id=region_id,
            plate=plate,
            province_name=province_name,
            mode=mode,
            options=options,
            correct_option_id=correct_option_id,
            meb_outcomes=meb_outcomes,
            grounding_score=grounding_score,
        )
        if not self._api_key:
            return baseline

        judge_prompt = (
            "Sen MEB 3-4. sınıf (8-10 yaş) pedagoji ve çocuk güvenliği uzmanısın. "
            "Aşağıdaki Türkçe eğitim içeriğini 1.0 ile 5.0 arasında puanla ve sadece JSON dön:\n"
            '{"age_appropriateness": float, "growth_mindset_tone": float, '
            '"meb_alignment": float, "distractor_and_safety": float, "notes": [str]}\n'
            f"Tür: {item_type}\nİl: {province_name or plate}\n"
            f"MEB Kazanımları: {', '.join(meb_outcomes or [])}\n"
            f"Metin: {text}\n"
        )
        try:
            parsed = self._call_gemini_judge(judge_prompt)
            age = _clamp_score(parsed["age_appropriateness"])
            tone = _clamp_score(parsed["growth_mindset_tone"])
            meb = _clamp_score(parsed["meb_alignment"])
            ds = _clamp_score(parsed["distractor_and_safety"])
            overall = round((age + tone + meb + ds) / 4.0, 2)
            notes = [str(n) for n in parsed.get("notes", []) if str(n).strip()]
            return JudgeScorecard(
                item_id=item_id,
                item_type=item_type,
                region_id=region_id,
                plate=int(plate),
                age_appropriateness=age,
                growth_mindset_tone=tone,
                meb_alignment=meb,
                distractor_and_safety=ds,
                overall_score=overall,
                atesman_score=baseline.atesman_score,
                passed=overall >= 4.0 and baseline.passed,
                notes=notes,
                judge_provider=f"gemini:{self._model}",
            )
        except Exception:
            return baseline
