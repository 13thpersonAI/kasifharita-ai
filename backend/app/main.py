"""FastAPI entrypoint for KaşifHarita AI — Operasyonel Yapay Zekâ API (v1.1.0)."""

from __future__ import annotations

import asyncio
import threading
import time
import uuid
from pathlib import Path
from collections import OrderedDict

from fastapi import FastAPI, HTTPException, Path as FastAPIPath, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.ai.guardrails import check_child_safety
from app.ai.local_gpu_tts import (
    LocalGpuTtsEngine,
    TtsCancelledError,
    normalize_turkish_tts_text,
)
from app.ai.llmops import (
    CircuitBreaker,
    LLMOpsManager,
    SemanticPromptCache,
    TokenBudgetAndRateLimiter,
    build_quality_report,
)
from app.ai.prompt_registry import PromptABRouter, default_prompt_registry
from app.ai.providers import build_ai_provider
from app.ai.rag import GroundedMEBRetriever
from app.ai.telemetry import TelemetryManager
from app.config import Settings, get_settings
from app.db.database import DatabaseManager
from app.models.schemas import (
    AnswerRequest,
    AnswerResponse,
    AskOwlRequest,
    AskOwlResponse,
    CacheClearResponse,
    ClassroomAnalyticsResponse,
    ExploreResponse,
    HealthResponse,
    HintRequest,
    HintResponse,
    LLMOpsStatusResponse,
    MapHuntGuessRequest,
    MapHuntGuessResponse,
    MapHuntStartRequest,
    MapHuntStateResponse,
    MicroStoryRequest,
    MicroStoryResponse,
    NextQuestionRequest,
    ObservabilityStatusResponse,
    PhysicalLayersResponse,
    PromptExperimentRequest,
    PromptExperimentResponse,
    PromptVariantStats,
    ProvinceInfo,
    ProvincesResponse,
    QualityReportResponse,
    QuestionResponse,
    ReadinessResponse,
    RouteHintRequest,
    RouteHintResponse,
    RouteStartRequest,
    RouteStateResponse,
    RouteStepRequest,
    StudentProfileResponse,
    StudentSessionRequest,
    TelemetryResponse,
    TtsPrefetchRequest,
    TtsRequest,
)
from app.observability import ObservabilityRegistry, configure_logging
from app.services.data_loader import ProvinceRepository, load_physical_layers
from app.services.game_engine import GameEngine
from app.services.map_hunt_engine import MapHuntEngine
from app.services.route_engine import RouteEngine


def create_app(
    settings: Settings | None = None,
    database_url: str | None = None,
) -> FastAPI:
    """Create and wire a configured FastAPI application instance."""
    cfg = settings or get_settings()
    logger = configure_logging(level=cfg.LOG_LEVEL, json_logs=cfg.JSON_LOGS)
    observability = ObservabilityRegistry(app_version=cfg.APP_VERSION)

    repo = ProvinceRepository(data_path=cfg.resolved_data_path)
    repo.load()
    physical_layers = load_physical_layers(cfg.resolved_physical_layers_path)

    effective_db_url = database_url or cfg.resolved_database_url
    db = DatabaseManager(effective_db_url)
    db.init_db()

    telemetry = TelemetryManager(
        max_recent=20,
        log_path=cfg.TELEMETRY_LOG_PATH,
        db=db,
    )
    available_versions = default_prompt_registry.list_versions() or ["v1", "v2"]
    llmops = LLMOpsManager(
        prompt_router=PromptABRouter(
            mode=cfg.PROMPT_AB_MODE,
            available_versions=available_versions,
        ),
        cache=SemanticPromptCache(
            max_entries=cfg.CACHE_MAX_ENTRIES,
            ttl_seconds=cfg.CACHE_TTL_SECONDS,
        ),
        circuit_breaker=CircuitBreaker(
            failure_threshold=cfg.CIRCUIT_FAILURE_THRESHOLD,
            reset_timeout_seconds=cfg.CIRCUIT_RESET_TIMEOUT_SECONDS,
        ),
        budget_limiter=TokenBudgetAndRateLimiter(
            daily_token_budget=cfg.DAILY_TOKEN_BUDGET,
            rate_limit_per_min=cfg.RATE_LIMIT_PER_MIN,
        ),
        rag_retriever=GroundedMEBRetriever(
            province_repo=repo,
            neighbors_path=cfg.resolved_neighbors_path,
            min_score=cfg.GROUNDING_MIN_SCORE,
        ),
    )
    ai_provider = build_ai_provider(
        cfg,
        prompt_registry=default_prompt_registry,
        llmops=llmops,
    )
    engine = GameEngine(
        repository=repo,
        ai_provider=ai_provider,
        telemetry=telemetry,
        prompt_version=cfg.PROMPT_VERSION,
        db=db,
        llmops=llmops,
        physical_layers=physical_layers,
    )
    route_engine = RouteEngine(
        repository=repo,
        game_engine=engine,
        telemetry=telemetry,
        neighbors_path=cfg.resolved_neighbors_path,
        prompt_version=cfg.PROMPT_VERSION,
    )
    map_hunt_engine = MapHuntEngine(
        repo=repo,
        route_engine=route_engine,
        game_engine=engine,
        telemetry=telemetry,
        neighbors_path=cfg.resolved_neighbors_path,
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
        allow_origins=cfg.cors_origins,
        allow_credentials=(cfg.cors_origins != ["*"]),
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-TTS-Engine", "X-TTS-Voice", "X-TTS-Cache"],
    )

    @app.middleware("http")
    async def observability_request_middleware(request: Request, call_next):
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:16]
        start = time.perf_counter()
        status_code = 500
        try:
            response = await call_next(request)
            status_code = response.status_code
        except Exception:
            latency_ms = round((time.perf_counter() - start) * 1000.0, 3)
            route = request.scope.get("route")
            route_path = getattr(route, "path", "<unmatched>")
            observability.record_request(
                method=request.method,
                path=route_path,
                status_code=500,
                latency_ms=latency_ms,
            )
            logger.exception(
                "http_request_error",
                extra={
                    "request_id": request_id,
                    "method": request.method,
                    "path": route_path,
                    "status_code": 500,
                    "latency_ms": latency_ms,
                },
            )
            raise

        latency_ms = round((time.perf_counter() - start) * 1000.0, 3)
        route = request.scope.get("route")
        route_path = getattr(route, "path", "<unmatched>")
        if route_path == "/{full_path:path}" and status_code == 404:
            route_path = "<unmatched>"
        observability.record_request(
            method=request.method,
            path=route_path,
            status_code=status_code,
            latency_ms=latency_ms,
        )
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Process-Time-Ms"] = f"{latency_ms:.3f}"
        logger.info(
            "http_request",
            extra={
                "request_id": request_id,
                "method": request.method,
                "path": route_path,
                "status_code": status_code,
                "latency_ms": latency_ms,
            },
        )
        return response

    # Expose components on app.state for testing and operational inspection
    app.state.settings = cfg
    app.state.observability = observability
    app.state.db = db
    app.state.repository = repo
    app.state.physical_layers = physical_layers
    app.state.telemetry = telemetry
    app.state.llmops = llmops
    app.state.ai_provider = ai_provider
    app.state.game_engine = engine
    app.state.route_engine = route_engine
    app.state.map_hunt_engine = map_hunt_engine
    app.state.quality_report_cache = None
    quality_report_lock = threading.Lock()

    @app.get("/api/v1/health", response_model=HealthResponse, tags=["System"])
    def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            service=cfg.APP_NAME,
            version=cfg.APP_VERSION,
            database=db.dialect_name,
            ai_provider=ai_provider.provider_name,
            prompt_version=cfg.PROMPT_VERSION,
            provinces_loaded=len(repo.provinces),
            regions_loaded=len(repo.regions),
        )

    @app.get("/api/v1/ready", response_model=ReadinessResponse, tags=["System"])
    def readiness_probe() -> ReadinessResponse | JSONResponse:
        db_ok = False
        try:
            with db.session() as session:
                session.execute(text("SELECT 1"))
            db_ok = True
        except Exception:
            db_ok = False

        checks = {
            "database": db_ok,
            "provinces_loaded": len(repo.provinces) == 81,
            "neighbors_loaded": len(getattr(route_engine, "_adjacency", {})) == 81,
            "physical_layers_loaded": bool(
                physical_layers is not None
                and len(physical_layers.mountains) > 0
                and len(physical_layers.lakes) > 0
                and len(physical_layers.rivers) > 0
                and len(physical_layers.climate_zones) == 7
            ),
        }
        payload = ReadinessResponse(
            ready=all(checks.values()),
            version=cfg.APP_VERSION,
            checks=checks,
        )
        if not payload.ready:
            return JSONResponse(status_code=503, content=payload.model_dump())
        return payload

    @app.get("/metrics", tags=["Observability"])
    def prometheus_metrics() -> PlainTextResponse:
        return PlainTextResponse(
            content=observability.render_prometheus_metrics(telemetry, llmops),
            media_type="text/plain; version=0.0.4; charset=utf-8",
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

    @app.get(
        "/api/v1/physical-layers",
        response_model=PhysicalLayersResponse,
        tags=["Geography"],
    )
    def get_physical_layers() -> PhysicalLayersResponse:
        return physical_layers

    @app.post(
        "/api/v1/student/session",
        response_model=StudentProfileResponse,
        tags=["Student"],
    )
    def upsert_student_session(req: StudentSessionRequest) -> StudentProfileResponse:
        return engine.upsert_session(
            student_id=req.student_id,
            nickname=req.nickname,
            classroom_code=req.classroom_code,
        )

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

    @app.post(
        "/api/v1/route/start",
        response_model=RouteStateResponse,
        tags=["Route"],
    )
    def start_route(req: RouteStartRequest) -> RouteStateResponse:
        return route_engine.start_route(
            student_id=req.student_id,
            difficulty=req.difficulty,
        )

    @app.post(
        "/api/v1/route/step",
        response_model=RouteStateResponse,
        tags=["Route"],
    )
    def step_route(req: RouteStepRequest) -> RouteStateResponse:
        try:
            return route_engine.step_route(
                student_id=req.student_id,
                route_id=req.route_id,
                clicked_plate=req.clicked_plate,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post(
        "/api/v1/route/hint",
        response_model=RouteHintResponse,
        tags=["Route"],
    )
    def route_hint(req: RouteHintRequest) -> RouteHintResponse:
        try:
            return route_engine.get_hint(
                student_id=req.student_id,
                route_id=req.route_id,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post(
        "/api/v1/map-hunt/start",
        response_model=MapHuntStateResponse,
        tags=["MapHunt"],
    )
    def start_map_hunt(req: MapHuntStartRequest) -> MapHuntStateResponse:
        try:
            return map_hunt_engine.start_hunt(
                student_id=req.student_id,
                region_id=req.region_id,
                plate=req.plate,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post(
        "/api/v1/map-hunt/guess",
        response_model=MapHuntGuessResponse,
        tags=["MapHunt"],
    )
    def submit_map_hunt_guess(req: MapHuntGuessRequest) -> MapHuntGuessResponse:
        try:
            return map_hunt_engine.submit_guess(
                student_id=req.student_id,
                hunt_id=req.hunt_id,
                clicked_plate=req.clicked_plate,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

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
        route_engine.clear_student(student_id)
        map_hunt_engine.clear_student(student_id)
        return engine.reset_student(student_id=student_id)

    @app.get(
        "/api/v1/teacher/classroom/{classroom_code}/analytics",
        response_model=ClassroomAnalyticsResponse,
        tags=["Teacher"],
    )
    def teacher_classroom_analytics(classroom_code: str) -> ClassroomAnalyticsResponse:
        return engine.get_classroom_analytics(classroom_code=classroom_code)

    @app.get(
        "/api/v1/teacher/classroom/{classroom_code}/export.csv",
        tags=["Teacher"],
    )
    def teacher_classroom_export_csv(classroom_code: str) -> Response:
        norm_code = classroom_code.strip().upper() or "ALL"
        safe_filename = "".join(
            ch if (ch.isalnum() or ch in ("-", "_")) else "_" for ch in norm_code
        )
        csv_content = engine.export_classroom_csv(classroom_code=classroom_code)
        return Response(
            content=csv_content.encode("utf-8"),
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": (
                    f'attachment; filename="kasifharita_{safe_filename}.csv"'
                )
            },
        )

    @app.post(
        "/api/v1/ai/micro-story",
        response_model=MicroStoryResponse,
        tags=["AI"],
    )
    def generate_micro_story(req: MicroStoryRequest) -> MicroStoryResponse:
        try:
            return engine.generate_micro_story(
                student_id=req.student_id,
                plate=req.plate,
                prompt_version=req.prompt_version,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post(
        "/api/v1/ai/ask-owl",
        response_model=AskOwlResponse,
        tags=["AI"],
    )
    def ask_owl(req: AskOwlRequest) -> AskOwlResponse:
        try:
            return engine.ask_owl(
                student_id=req.student_id,
                plate=req.plate,
                topic=req.topic,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    tts_cache: OrderedDict[tuple[str, str, str, str], bytes] = OrderedDict()
    tts_cache_bytes = 0
    tts_max_cache_bytes = 24 * 1024 * 1024  # 24 MB RAM ceiling
    tts_in_flight: dict[tuple[tuple[str, str, str, str], int | None], asyncio.Future[tuple[bytes, str, str]]] = {}
    tts_async_lock = asyncio.Lock()

    local_gpu_tts = LocalGpuTtsEngine(
        mode=cfg.TTS_ENGINE,
        cache_dir=cfg.resolved_tts_cache_dir,
    )
    app.state.local_gpu_tts = local_gpu_tts
    if local_gpu_tts.is_available():
        local_gpu_tts.start_background_prewarmer(repo.provinces)

    tts_voice_profiles: dict[str, tuple[str, int, str]] = {
        "ahmet": ("tr-TR-AhmetNeural", -3, "+0Hz"),
        "emel": ("tr-TR-EmelNeural", -3, "+1Hz"),
        # Legacy alias mapped cleanly to Emel (native Turkish female voice)
        "defne": ("tr-TR-EmelNeural", -3, "+1Hz"),
    }

    @app.post(
        "/api/v1/ai/tts",
        tags=["AI"],
    )
    async def synthesize_turkish_tts(req: TtsRequest, request: Request) -> Response:
        nonlocal tts_cache_bytes
        cleaned = normalize_turkish_tts_text(req.text)
        if not cleaned or not any(ch.isalnum() for ch in cleaned):
            raise HTTPException(status_code=400, detail="Seslendirilecek metin boş olamaz.")

        safety_violations = check_child_safety(cleaned)
        if safety_violations:
            raise HTTPException(status_code=400, detail="Metin çocuk güvenliği filtresinden geçemedi.")

        raw_utt_hdr = request.headers.get("X-TTS-Utterance-Id")
        utterance_id: int | None = None
        if raw_utt_hdr and raw_utt_hdr.isdigit():
            utterance_id = int(raw_utt_hdr)

        norm_voice_key = "emel" if req.voice in ("emel", "defne") else "ahmet"
        use_local_gpu = local_gpu_tts.is_available()

        if use_local_gpu:
            # Register live utterance immediately so any stale voice/click preempts within ~15ms!
            local_gpu_tts.register_live_utterance(utterance_id)
            voice_name = f"yazgi-{norm_voice_key}"
            rate_str = "+0%"
            pitch_str = "+0Hz"
            media_type = local_gpu_tts.media_type
            engine_label = local_gpu_tts.engine_id
        else:
            voice_name, rate_offset, pitch_str = tts_voice_profiles.get(
                norm_voice_key, tts_voice_profiles["ahmet"]
            )
            rate_pct = max(-45, min(45, int(round((req.rate - 1.0) * 100)) + rate_offset))
            rate_str = f"{rate_pct:+d}%"
            media_type = "audio/mpeg"
            engine_label = "edge-tts"

        cache_key = (cleaned, voice_name, rate_str, pitch_str)
        flight_key = (cache_key, utterance_id)

        is_owner = False
        future: asyncio.Future[tuple[bytes, str, str]] | None = None
        async with tts_async_lock:
            cached_audio = tts_cache.get(cache_key)
            if cached_audio is not None:
                tts_cache.move_to_end(cache_key)
                return Response(
                    content=cached_audio,
                    media_type=media_type,
                    headers={
                        "X-TTS-Voice": voice_name,
                        "X-TTS-Engine": engine_label,
                        "X-TTS-Cache": "hit",
                    },
                )
            existing_future = tts_in_flight.get(flight_key)
            if existing_future is not None:
                future = existing_future
            else:
                loop = asyncio.get_running_loop()
                future = loop.create_future()
                tts_in_flight[flight_key] = future
                is_owner = True

        if not is_owner and future is not None:
            try:
                audio_bytes, resolved_media, resolved_engine = await asyncio.wait_for(
                    asyncio.shield(future), timeout=20.0
                )
            except Exception as exc:
                logger.warning("tts_coalesced_wait_failed: %r", exc)
                raise HTTPException(status_code=503, detail="TTS servisi şu an yanıt veremedi.") from exc
            return Response(
                content=audio_bytes,
                media_type=resolved_media,
                headers={
                    "X-TTS-Voice": voice_name,
                    "X-TTS-Engine": resolved_engine,
                    "X-TTS-Cache": "hit",
                },
            )

        async def _stream_edge_tts(v_name: str, r_str: str, p_str: str) -> bytes:
            import edge_tts

            communicator = edge_tts.Communicate(
                cleaned,
                voice=v_name,
                rate=r_str,
                pitch=p_str,
            )
            audio_buf = bytearray()
            async for chunk in communicator.stream():
                if chunk.get("type") == "audio" and chunk.get("data"):
                    audio_buf.extend(chunk["data"])
            return bytes(audio_buf)

        resolved_media = media_type
        resolved_engine = engine_label
        resolved_cache_hdr = "miss"

        cancel_event = threading.Event()
        disconnect_task: asyncio.Task[None] | None = None

        if use_local_gpu:
            async def _watch_disconnect() -> None:
                try:
                    while not cancel_event.is_set():
                        if await request.is_disconnected():
                            cancel_event.set()
                            return
                        await asyncio.sleep(0.04)
                except asyncio.CancelledError:
                    return
                except Exception:
                    return

            disconnect_task = asyncio.create_task(_watch_disconnect())

        try:
            if use_local_gpu:
                try:
                    audio_bytes, disk_hit = await asyncio.wait_for(
                        asyncio.to_thread(
                            local_gpu_tts.synthesize_audio,
                            cleaned,
                            norm_voice_key,
                            utterance_id=utterance_id,
                            cancel_event=cancel_event,
                        ),
                        timeout=20.0,
                    )
                    resolved_cache_hdr = "disk-hit" if disk_hit else "miss"
                except TtsCancelledError:
                    async with tts_async_lock:
                        tts_in_flight.pop(flight_key, None)
                    if future is not None and not future.done():
                        future.set_exception(RuntimeError("TTS request superseded"))
                    return Response(status_code=204)
                except Exception as gpu_exc:
                    logger.warning("local_gpu_tts_fallback_to_edge error=%r", gpu_exc)
                    fb_voice, fb_off, fb_pitch = tts_voice_profiles[norm_voice_key]
                    fb_pct = max(-45, min(45, int(round((req.rate - 1.0) * 100)) + fb_off))
                    audio_bytes = await asyncio.wait_for(
                        _stream_edge_tts(fb_voice, f"{fb_pct:+d}%", fb_pitch),
                        timeout=12.0,
                    )
                    resolved_media = "audio/mpeg"
                    resolved_engine = "edge-tts"
            else:
                audio_bytes = await asyncio.wait_for(
                    _stream_edge_tts(voice_name, rate_str, pitch_str),
                    timeout=12.0,
                )
            if not audio_bytes:
                raise RuntimeError("Empty TTS audio stream")
        except Exception as exc:
            logger.warning("tts_synthesis_failed voice=%s error=%r", voice_name, exc)
            async with tts_async_lock:
                tts_in_flight.pop(flight_key, None)
            if future is not None and not future.done():
                future.set_exception(exc)
            raise HTTPException(status_code=503, detail="TTS servisi şu an yanıt veremedi.") from exc
        finally:
            cancel_event.set()
            if disconnect_task is not None:
                disconnect_task.cancel()

        async with tts_async_lock:
            tts_in_flight.pop(flight_key, None)
            if resolved_engine == engine_label:
                prev = tts_cache.pop(cache_key, None)
                if prev is not None:
                    tts_cache_bytes -= len(prev)
                tts_cache[cache_key] = audio_bytes
                tts_cache_bytes += len(audio_bytes)
                while len(tts_cache) > 256 or tts_cache_bytes > tts_max_cache_bytes:
                    if len(tts_cache) <= 1:
                        break
                    _, evicted = tts_cache.popitem(last=False)
                    tts_cache_bytes -= len(evicted)

        if future is not None and not future.done():
            future.set_result((audio_bytes, resolved_media, resolved_engine))

        return Response(
            content=audio_bytes,
            media_type=resolved_media,
            headers={
                "X-TTS-Voice": voice_name,
                "X-TTS-Engine": resolved_engine,
                "X-TTS-Cache": resolved_cache_hdr,
            },
        )

    @app.get(
        "/api/v1/ai/tts/status",
        tags=["AI"],
    )
    def get_tts_engine_status() -> dict:
        return local_gpu_tts.get_status()

    @app.post(
        "/api/v1/ai/tts/prefetch",
        tags=["AI"],
    )
    def prefetch_turkish_tts(req: TtsPrefetchRequest) -> dict:
        if not local_gpu_tts.is_available():
            return {"queued": 0, "engine": "edge-tts"}
        queued = 0
        for raw_text in req.texts[:4]:
            cleaned = normalize_turkish_tts_text(raw_text)
            if not cleaned or not any(ch.isalnum() for ch in cleaned):
                continue
            if check_child_safety(cleaned):
                continue
            # Hover-intent / next-chunk prefetch gets priority 5 (below instant voice switch clips)
            if local_gpu_tts.enqueue_prefetch(cleaned, req.voice, priority=5):
                queued += 1
        return {"queued": queued, "engine": local_gpu_tts.engine_id}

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

    @app.get(
        "/api/v1/ai-ops/llmops",
        response_model=LLMOpsStatusResponse,
        tags=["AIOps"],
    )
    def ai_ops_llmops() -> LLMOpsStatusResponse:
        return llmops.get_status(
            active_provider=ai_provider.provider_name,
            version=cfg.APP_VERSION,
        )

    @app.post(
        "/api/v1/ai-ops/prompt-experiment",
        response_model=PromptExperimentResponse,
        tags=["AIOps"],
    )
    def set_prompt_experiment(
        req: PromptExperimentRequest,
    ) -> PromptExperimentResponse:
        try:
            llmops.prompt_router.set_mode(req.mode)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        raw = llmops.prompt_router.get_status()
        full_status = llmops.get_status(
            active_provider=ai_provider.provider_name,
            version=cfg.APP_VERSION,
        )
        return PromptExperimentResponse(
            mode=raw["mode"],
            available_versions=raw["available_versions"],
            variants={
                ver: PromptVariantStats(**stats)
                for ver, stats in raw["variants"].items()
            },
            llmops=full_status,
        )

    @app.post(
        "/api/v1/ai-ops/cache/clear",
        response_model=CacheClearResponse,
        tags=["AIOps"],
    )
    def clear_semantic_cache() -> CacheClearResponse:
        cleared = llmops.cache.clear()
        full_status = llmops.get_status(
            active_provider=ai_provider.provider_name,
            version=cfg.APP_VERSION,
        )
        return CacheClearResponse(
            cleared_entries=cleared,
            status="ok",
            llmops=full_status,
        )

    @app.get(
        "/api/v1/ai-ops/quality-report",
        response_model=QualityReportResponse,
        tags=["AIOps"],
    )
    def ai_ops_quality_report(
        refresh: bool = Query(
            default=False,
            description="True verilirse Ateşman, Pedagojik Yargıç, Red-Team ve BKT kalibrasyonu canlı yenilenir.",
        )
    ) -> QualityReportResponse:
        with quality_report_lock:
            if refresh or app.state.quality_report_cache is None:
                app.state.quality_report_cache = build_quality_report(
                    repo=repo,
                    game_engine=engine,
                    version=cfg.APP_VERSION,
                )
            return app.state.quality_report_cache

    @app.get(
        "/api/v1/ai-ops/observability",
        response_model=ObservabilityStatusResponse,
        tags=["AIOps"],
    )
    def ai_ops_observability() -> ObservabilityStatusResponse:
        return observability.get_observability_status(
            telemetry=telemetry,
            llmops=llmops,
        )

    # Standalone Desktop / Single-Process Mode: serve production frontend/dist directly when built
    dist_dir = (Path(__file__).resolve().parents[2] / "frontend" / "dist").resolve()
    dist_index = dist_dir / "index.html"
    if dist_index.is_file():
        assets_dir = dist_dir / "assets"
        icons_dir = dist_dir / "icons"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")
        if icons_dir.is_dir():
            app.mount("/icons", StaticFiles(directory=str(icons_dir)), name="frontend-icons")

        reserved_prefixes = ("api", "docs", "redoc", "openapi.json", "metrics")

        @app.get("/", include_in_schema=False)
        def serve_spa_root() -> FileResponse:
            return FileResponse(dist_index)

        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa_or_static(full_path: str) -> FileResponse:
            first_seg = full_path.split("/", 1)[0]
            if first_seg in reserved_prefixes:
                raise HTTPException(status_code=404, detail="Not Found")
            candidate = (dist_dir / full_path).resolve()
            try:
                candidate.relative_to(dist_dir)
            except ValueError as exc:
                raise HTTPException(status_code=404, detail="Not Found") from exc
            if candidate.is_file():
                return FileResponse(candidate)
            return FileResponse(dist_index)

    return app


app = create_app()
