"""FastAPI entrypoint for KaşifHarita AI — Operasyonel Yapay Zekâ API."""

from __future__ import annotations

from fastapi import FastAPI, HTTPException, Path as FastAPIPath
from fastapi.middleware.cors import CORSMiddleware

from app.ai.prompt_registry import default_prompt_registry
from app.ai.providers import build_ai_provider
from app.ai.telemetry import TelemetryManager
from app.config import Settings, get_settings
from app.models.schemas import (
    AnswerRequest,
    AnswerResponse,
    ExploreResponse,
    HealthResponse,
    HintRequest,
    HintResponse,
    NextQuestionRequest,
    ProvinceInfo,
    ProvincesResponse,
    QuestionResponse,
    StudentProfileResponse,
    TelemetryResponse,
)
from app.services.data_loader import ProvinceRepository
from app.services.game_engine import GameEngine


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create and wire a configured FastAPI application instance."""
    cfg = settings or get_settings()

    repo = ProvinceRepository(data_path=cfg.resolved_data_path)
    repo.load()

    telemetry = TelemetryManager(max_recent=20, log_path=cfg.TELEMETRY_LOG_PATH)
    ai_provider = build_ai_provider(cfg, prompt_registry=default_prompt_registry)
    engine = GameEngine(
        repository=repo,
        ai_provider=ai_provider,
        telemetry=telemetry,
        prompt_version=cfg.PROMPT_VERSION,
    )

    app = FastAPI(
        title="KaşifHarita AI — Operasyonel Yapay Zekâ API",
        description=(
            "İlkokul 3–4. sınıf öğrencileri için MEB uyumlu, BKT + Vygotsky ZPD "
            "uyarlanabilir yapay zekâ destekli Türkiye coğrafya öğrenme platformu API'si."
        ),
        version=cfg.APP_VERSION,
        docs_url="/docs",
        redoc_url="/redoc",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Expose components on app.state for testing and operational inspection
    app.state.settings = cfg
    app.state.repository = repo
    app.state.telemetry = telemetry
    app.state.ai_provider = ai_provider
    app.state.game_engine = engine

    @app.get("/api/v1/health", response_model=HealthResponse, tags=["System"])
    def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            service=cfg.APP_NAME,
            version=cfg.APP_VERSION,
            ai_provider=ai_provider.provider_name,
            prompt_version=cfg.PROMPT_VERSION,
            provinces_loaded=len(repo.provinces),
            regions_loaded=len(repo.regions),
        )

    @app.get("/api/v1/provinces", response_model=ProvincesResponse, tags=["Geography"])
    def list_provinces() -> ProvincesResponse:
        return ProvincesResponse(regions=repo.regions, provinces=repo.provinces)

    @app.get("/api/v1/provinces/{plate}", response_model=ProvinceInfo, tags=["Geography"])
    def get_province(
        plate: int = FastAPIPath(..., ge=1, le=81, description="Türkiye il plaka kodu (1-81)")
    ) -> ProvinceInfo:
        province = repo.get_province(plate)
        if province is None:
            raise HTTPException(status_code=404, detail=f"Plaka kodu {plate} bulunamadı.")
        return province

    @app.post(
        "/api/v1/student/{student_id}/explore/{plate}",
        response_model=ExploreResponse,
        tags=["Student"],
    )
    def explore_province(
        student_id: str,
        plate: int = FastAPIPath(..., ge=1, le=81),
    ) -> ExploreResponse:
        try:
            return engine.mark_explored(student_id=student_id, plate=plate)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post(
        "/api/v1/game/next-question",
        response_model=QuestionResponse,
        tags=["Gameplay"],
    )
    def next_question(req: NextQuestionRequest) -> QuestionResponse:
        try:
            return engine.next_question(
                student_id=req.student_id,
                mode=req.mode,
                plate=req.plate,
                region_id=req.region_id,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post(
        "/api/v1/game/answer",
        response_model=AnswerResponse,
        tags=["Gameplay"],
    )
    def submit_answer(req: AnswerRequest) -> AnswerResponse:
        try:
            return engine.submit_answer(
                student_id=req.student_id,
                question_id=req.question_id,
                selected_option_id=req.selected_option_id,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post(
        "/api/v1/game/hint",
        response_model=HintResponse,
        tags=["Gameplay"],
    )
    def request_hint(req: HintRequest) -> HintResponse:
        try:
            return engine.get_hint(
                student_id=req.student_id,
                question_id=req.question_id,
                tier=req.tier,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get(
        "/api/v1/student/{student_id}/profile",
        response_model=StudentProfileResponse,
        tags=["Student"],
    )
    def student_profile(student_id: str) -> StudentProfileResponse:
        return engine.get_profile(student_id=student_id)

    @app.post(
        "/api/v1/student/{student_id}/reset",
        response_model=StudentProfileResponse,
        tags=["Student"],
    )
    def reset_student(student_id: str) -> StudentProfileResponse:
        return engine.reset_student(student_id=student_id)

    @app.get(
        "/api/v1/ai-ops/telemetry",
        response_model=TelemetryResponse,
        tags=["AIOps"],
    )
    def ai_ops_telemetry() -> TelemetryResponse:
        snap = telemetry.snapshot()
        return TelemetryResponse(
            **snap,
            active_provider=ai_provider.provider_name,
            prompt_version=cfg.PROMPT_VERSION,
        )

    return app


app = create_app()
