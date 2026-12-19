"""Tests for Grounded MEB RAG Retriever & Anti-Hallucination Verifier (Faz 3)."""

from __future__ import annotations

import pytest

from app.ai.providers import DeterministicPedagogicalProvider
from app.ai.rag import GroundedMEBRetriever, verify_grounding
from app.config import DEFAULT_NEIGHBORS_PATH
from app.services.data_loader import ProvinceRepository


@pytest.fixture()
def rag_setup() -> tuple[ProvinceRepository, GroundedMEBRetriever]:
    repo = ProvinceRepository()
    repo.load()
    retriever = GroundedMEBRetriever(
        province_repo=repo,
        neighbors_path=DEFAULT_NEIGHBORS_PATH,
        min_score=0.65,
    )
    return repo, retriever


def test_rag_indexes_all_81_provinces_facts_and_neighbors(
    rag_setup: tuple[ProvinceRepository, GroundedMEBRetriever],
) -> None:
    repo, retriever = rag_setup
    assert retriever.indexed_provinces == 81
    assert retriever.indexed_facts >= 500

    # Ankara (06): check deterministic source IDs, Turkish labels & verified border neighbors
    ankara_ctx = retriever.retrieve_province_context(6, top_k=4)
    assert ankara_ctx.plate == 6
    assert ankara_ctx.province_name == "Ankara"
    assert len(ankara_ctx.facts) == 4
    source_ids = [f.source_id for f in ankara_ctx.facts]
    assert "prov:06:geo:0" in source_ids
    assert "prov:06:hist:0" in source_ids
    assert "prov:06:reg:0" in source_ids
    assert any("Coğrafi Özellik #1" == f.label for f in ankara_ctx.facts)
    assert any("Tarihî Miras #1" == f.label for f in ankara_ctx.facts)
    assert any("Yöresel Kültür #1" == f.label for f in ankara_ctx.facts)

    # Verified neighbors from data/turkey_neighbors.json
    assert "Eskişehir" in ankara_ctx.neighbor_names
    assert "Bolu" in ankara_ctx.neighbor_names
    assert "Konya" in ankara_ctx.neighbor_names
    assert "[MEB DOĞRULANMIŞ KAYNAK BAĞLAMI" in ankara_ctx.prompt_context_block


def test_find_fact_owner_maps_distractors_to_real_provinces(
    rag_setup: tuple[ProvinceRepository, GroundedMEBRetriever],
) -> None:
    repo, retriever = rag_setup
    gaziantep = repo.get_province(27)
    assert gaziantep is not None
    sample_fact = gaziantep.features.regional[0]

    owner = retriever.find_fact_owner(sample_fact)
    assert owner is not None
    assert owner.plate == 27
    assert owner.province_name == "Gaziantep"
    assert owner.source_id.startswith("prov:27:reg:")

    # Minor trailing whitespace / case differences still resolve cleanly
    owner_fuzzy = retriever.find_fact_owner(f"  {sample_fact.lower()}  ")
    assert owner_fuzzy is not None
    assert owner_fuzzy.plate == 27


def test_grounded_micro_stories_pass_verification_across_all_81_provinces(
    rag_setup: tuple[ProvinceRepository, GroundedMEBRetriever],
) -> None:
    repo, retriever = rag_setup
    provider = DeterministicPedagogicalProvider()

    scores: list[float] = []
    for prov in repo.provinces:
        ctx = retriever.retrieve_province_context(prov.plate, top_k=4)
        for ver in ("v1", "v2"):
            story = provider.generate_micro_story(
                province=prov, context=ctx, prompt_version=ver
            )
            assert story.guardrail_result.passed, (
                f"Micro-story failed guardrail for {prov.name} ({ver}): "
                f"{story.guardrail_result.violations}"
            )
            v_res = retriever.verify(story.story_text, ctx)
            assert v_res.passed, (
                f"Micro-story failed grounding for {prov.name} ({ver}): "
                f"score={v_res.grounding_score}, reason={v_res.reason}"
            )
            assert v_res.grounding_score >= 0.90, (
                f"Expected >= 0.90 grounding for {prov.name} ({ver}), got {v_res.grounding_score}"
            )
            assert len(v_res.matched_citations) >= 1
            scores.append(v_res.grounding_score)

    assert len(scores) == 162
    metrics = retriever.get_metrics()
    assert metrics["total_verifications"] == 162
    assert metrics["grounding_pass_rate"] == 1.0
    assert metrics["hallucinations_blocked"] == 0
    assert metrics["avg_grounding_score"] >= 0.95


def test_grounding_verifier_blocks_foreign_province_and_fabricated_hallucinations(
    rag_setup: tuple[ProvinceRepository, GroundedMEBRetriever],
) -> None:
    _, retriever = rag_setup
    ankara_ctx = retriever.retrieve_province_context(6, top_k=4)

    # Case 1: Foreign unrelated province injected ("Antalya" & "İzmir" are not neighbors of Ankara)
    hallucinated_foreign = (
        "Ankara sınırları içinde İzmir Saat Kulesi ve Antalya sahilleri yer alır."
    )
    res_foreign = retriever.verify(hallucinated_foreign, ankara_ctx)
    assert res_foreign.passed is False
    assert "İzmir" in res_foreign.foreign_provinces_detected
    assert "Antalya" in res_foreign.foreign_provinces_detected
    assert res_foreign.grounding_score < 0.65

    # Case 2: Fabricated world landmarks with zero MEB fact overlap
    hallucinated_ungrounded = (
        "Ankara'da Eyfel Kulesi, Mısır Piramitleri ve kutup penguenleri bulunur."
    )
    res_fabricated = verify_grounding(
        hallucinated_ungrounded,
        ankara_ctx,
        all_province_names=retriever.all_province_names,
        min_score=0.65,
    )
    assert res_fabricated.passed is False
    assert res_fabricated.grounding_score < 0.65
    assert res_fabricated.matched_citations == []

    metrics = retriever.get_metrics()
    assert metrics["hallucinations_blocked"] == 1
