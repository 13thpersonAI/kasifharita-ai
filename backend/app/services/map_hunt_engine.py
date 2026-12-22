"""Haritada Bul! (Pin-Drop Hot/Cold Radar) Engine inspired by Seterra & GeoGuessr (v1.1.0)."""

from __future__ import annotations

import json
import math
import random
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

from app.ai.bkt import select_zpd_province
from app.ai.telemetry import TelemetryManager
from app.config import DEFAULT_NEIGHBORS_PATH
from app.models.schemas import (
    MapHuntGuessItem,
    MapHuntGuessResponse,
    MapHuntStateResponse,
    MapHuntWarmth,
    ProvinceInfo,
)
from app.services.data_loader import ProvinceRepository
from app.services.game_engine import GameEngine, normalize_region_id
from app.services.route_engine import RouteEngine

MAX_HUNT_ATTEMPTS = 4

# SVG coordinate system: +x = East (Doğu), +y = South (Güney), -x = West (Batı), -y = North (Kuzey)
COMPASS_DIRECTIONS_TR: tuple[str, ...] = (
    "Doğu",
    "Güneydoğu",
    "Güney",
    "Güneybatı",
    "Batı",
    "Kuzeybatı",
    "Kuzey",
    "Kuzeydoğu",
)


@dataclass
class ActiveHuntRecord:
    """In-memory active Haritada Bul! radar hunt tracked until found or attempts exhausted."""

    hunt_id: str
    student_id: str
    target_plate: int
    target_name: str
    region_id: str
    region_name: str
    clue_text: str
    meb_outcome: str
    max_attempts: int = MAX_HUNT_ATTEMPTS
    attempts: int = 0
    completed: bool = False
    found: bool = False
    points_earned: int = 0
    guesses: list[MapHuntGuessItem] = field(default_factory=list)


class MapHuntEngine:
    """Pin-drop hot/cold map radar engine combining BFS border hops & SVG compass bearings."""

    def __init__(
        self,
        repo: ProvinceRepository,
        route_engine: RouteEngine,
        game_engine: GameEngine,
        telemetry: TelemetryManager,
        *,
        neighbors_path: Optional[str | Path] = None,
        prompt_version: str = "v1",
        seed: Optional[int] = None,
    ) -> None:
        self._repo = repo
        self._route_engine = route_engine
        self._game_engine = game_engine
        self._telemetry = telemetry
        self._neighbors_path = Path(
            neighbors_path
            or getattr(route_engine, "_neighbors_path", None)
            or DEFAULT_NEIGHBORS_PATH
        )
        self._prompt_version = prompt_version
        self._rng = random.Random(seed) if seed is not None else random.Random()
        self._lock = threading.Lock()
        self._centroids: dict[int, tuple[float, float]] = {}
        self._active_hunts: dict[str, ActiveHuntRecord] = {}
        self._load_centroids()

    def _load_centroids(self) -> None:
        """Load exact SVG (x, y) centroids for all 81 provinces from turkey_neighbors.json."""
        raw = json.loads(self._neighbors_path.read_text(encoding="utf-8"))
        provinces_map = raw.get("provinces", {})
        centroids: dict[int, tuple[float, float]] = {}
        for key, entry in provinces_map.items():
            plate = int(entry.get("plate", key))
            if "x" in entry and "y" in entry:
                centroids[plate] = (float(entry["x"]), float(entry["y"]))
        self._centroids = centroids

    @property
    def centroid_count(self) -> int:
        return len(self._centroids)

    def get_centroid(self, plate: int) -> tuple[float, float]:
        """Return the (x, y) SVG centroid coordinates for a province plate."""
        if plate not in self._centroids:
            raise ValueError(f"Centroid coordinates not found for plate: {plate}")
        return self._centroids[plate]

    def compute_compass_direction(self, clicked_plate: int, target_plate: int) -> str:
        """Compute exact 8-point Turkish compass direction from clicked_plate toward target_plate."""
        if clicked_plate == target_plate:
            return "Tam İsabet!"
        cx, cy = self.get_centroid(clicked_plate)
        tx, ty = self.get_centroid(target_plate)
        dx = tx - cx
        dy = ty - cy
        angle_deg = math.degrees(math.atan2(dy, dx))
        sector = int(((angle_deg + 360.0 + 22.5) % 360.0) // 45.0) % 8
        return COMPASS_DIRECTIONS_TR[sector]

    def _build_clue(self, province: ProvinceInfo) -> str:
        """Build a warm, concise MEB-grounded clue combining region + 1 iconic feature."""
        candidates: list[str] = []
        if province.features.geographical:
            candidates.append(province.features.geographical[0])
        if province.features.historical:
            candidates.append(province.features.historical[0])
        if province.features.regional:
            candidates.append(province.features.regional[0])

        if candidates:
            iconic_feature = self._rng.choice(candidates).strip()
            return f"{province.region_name} incisi: {iconic_feature}"
        if province.short_intro:
            return province.short_intro.strip()
        return f"{province.region_name} sınırları içinde yer alan bu güzel ili haritada bul!"

    @staticmethod
    def _points_for_attempt(attempt_number: int) -> int:
        if attempt_number <= 1:
            return 35
        if attempt_number == 2:
            return 25
        return 15

    def start_hunt(
        self,
        *,
        student_id: str = "default",
        region_id: Optional[str] = None,
        plate: Optional[int] = None,
    ) -> MapHuntStateResponse:
        """Start a new Haritada Bul! radar hunt using BKT ZPD or optional region filter."""
        norm_region = normalize_region_id(region_id)
        if norm_region and self._repo.get_region(norm_region) is None:
            raise ValueError(f"Unknown region_id: {region_id}")

        if plate is not None:
            province = self._repo.get_province(plate)
            if province is None:
                raise KeyError(f"Province with plate {plate} not found.")
        else:
            (
                region_mastery,
                province_mastery,
                recent_plates,
                explored_plates,
            ) = self._game_engine.get_student_zpd_snapshot(student_id)
            with self._lock:
                local_rng = random.Random(self._rng.getrandbits(64))
            province = select_zpd_province(
                provinces=self._repo.provinces,
                region_mastery=region_mastery,
                province_mastery=province_mastery,
                recent_plates=recent_plates,
                explored_plates=explored_plates,
                region_id=norm_region,
                rng=local_rng,
            )

        with self._lock:
            clue_text = self._build_clue(province)
        meb_outcome = (
            province.meb_outcomes[0]
            if province.meb_outcomes
            else "MEB-2018-SB.4.3.1"
        )
        hunt_id = f"mh_{uuid.uuid4().hex[:10]}"

        record = ActiveHuntRecord(
            hunt_id=hunt_id,
            student_id=student_id,
            target_plate=province.plate,
            target_name=province.name,
            region_id=province.region_id,
            region_name=province.region_name,
            clue_text=clue_text,
            meb_outcome=meb_outcome,
            max_attempts=MAX_HUNT_ATTEMPTS,
        )
        with self._lock:
            self._active_hunts[hunt_id] = record
            while len(self._active_hunts) > 2000:
                self._active_hunts.pop(next(iter(self._active_hunts)), None)

        return MapHuntStateResponse(
            hunt_id=record.hunt_id,
            target_plate=record.target_plate,
            target_name=record.target_name,
            region_id=record.region_id,
            region_name=record.region_name,
            clue_text=record.clue_text,
            meb_outcome=record.meb_outcome,
            attempts=0,
            max_attempts=record.max_attempts,
            completed=False,
            found=False,
            guesses=[],
            points_earned=0,
        )

    def submit_guess(
        self,
        *,
        student_id: str = "default",
        hunt_id: str,
        clicked_plate: int,
    ) -> MapHuntGuessResponse:
        """Evaluate a map pin-drop guess with exact BFS hop distance & SVG compass bearing."""
        t0 = time.perf_counter()
        clicked_prov = self._repo.get_province(clicked_plate)
        if clicked_prov is None:
            raise ValueError(f"Unknown plate: {clicked_plate}")

        with self._lock:
            record = self._active_hunts.get(hunt_id)
            if record is None or record.student_id != student_id:
                raise KeyError(
                    f"Active hunt '{hunt_id}' not found for student '{student_id}'."
                )

            if record.completed:
                profile = self._game_engine.get_profile(student_id)
                last_guess = record.guesses[-1] if record.guesses else None
                warmth: MapHuntWarmth = (
                    "bullseye"
                    if record.found
                    else (last_guess.warmth if last_guess else "cool")
                )
                hops = 0 if record.found else (last_guess.hops if last_guess else 0)
                direction = (
                    "Tam İsabet!"
                    if record.found
                    else (last_guess.direction_tr if last_guess else "Tam İsabet!")
                )
                return MapHuntGuessResponse(
                    hunt_id=record.hunt_id,
                    target_plate=record.target_plate,
                    target_name=record.target_name,
                    region_id=record.region_id,
                    region_name=record.region_name,
                    clue_text=record.clue_text,
                    meb_outcome=record.meb_outcome,
                    attempts=record.attempts,
                    max_attempts=record.max_attempts,
                    completed=True,
                    found=record.found,
                    guesses=list(record.guesses),
                    points_earned=0,
                    clicked_plate=clicked_plate,
                    clicked_name=clicked_prov.name,
                    warmth=warmth,
                    hops=hops,
                    direction_tr=direction,
                    feedback_message=(
                        f"Bu görev tamamlandı! Aradığımız il {record.target_name} "
                        f"({record.region_name}) idi. Yeni bir av başlatabilirsin!"
                    ),
                    profile=profile,
                )

            record.attempts += 1
            clicked_name = clicked_prov.name

            if clicked_plate == record.target_plate:
                record.found = True
                record.completed = True
                points = self._points_for_attempt(record.attempts)
                record.points_earned = points
                guess_item = MapHuntGuessItem(
                    clicked_plate=clicked_plate,
                    clicked_name=clicked_name,
                    hops=0,
                    warmth="bullseye",
                    direction_tr="Tam İsabet!",
                )
                record.guesses.append(guess_item)

                profile = self._game_engine.record_map_hunt_success(
                    student_id=student_id,
                    plate=record.target_plate,
                    region_id=record.region_id,
                    points_earned=points,
                )
                latency_ms = (time.perf_counter() - t0) * 1000.0
                self._telemetry.record(
                    operation="map_hunt_found",
                    provider="deterministic",
                    prompt_version=self._prompt_version,
                    latency_ms=latency_ms,
                    guardrail_passed=True,
                    region_id=record.region_id,
                )
                return MapHuntGuessResponse(
                    hunt_id=record.hunt_id,
                    target_plate=record.target_plate,
                    target_name=record.target_name,
                    region_id=record.region_id,
                    region_name=record.region_name,
                    clue_text=record.clue_text,
                    meb_outcome=record.meb_outcome,
                    attempts=record.attempts,
                    max_attempts=record.max_attempts,
                    completed=True,
                    found=True,
                    guesses=list(record.guesses),
                    points_earned=points,
                    clicked_plate=clicked_plate,
                    clicked_name=clicked_name,
                    warmth="bullseye",
                    hops=0,
                    direction_tr="Tam İsabet!",
                    feedback_message=(
                        f"🎯 TAM İSABET! {record.target_name} ilini {record.attempts}. "
                        f"denemede haritada yakaladın ve +{points} yıldız kazandın!"
                    ),
                    profile=profile,
                )

            # Miss -> compute exact BFS hops & geometric SVG compass bearing
            path = self._route_engine.shortest_path(clicked_plate, record.target_plate)
            hops = max(1, len(path) - 1)
            direction_tr = self.compute_compass_direction(
                clicked_plate, record.target_plate
            )

            if hops == 1:
                warmth = "very_hot"
                feedback_message = (
                    f"🔥 ÇOK SICAK! {clicked_name} tam komşusu — hemen "
                    f"{direction_tr} yönüne bak!"
                )
            elif hops in (2, 3):
                warmth = "warm"
                feedback_message = (
                    f"🌤️ ILIK! Yaklaştın — {clicked_name} ilinden {hops} il kadar "
                    f"{direction_tr} yönüne ilerle!"
                )
            else:
                warmth = "cool"
                feedback_message = (
                    f"❄️ SOĞUK! {clicked_name} biraz uzakta — {direction_tr} "
                    f"yönüne doğru haritayı tara!"
                )

            guess_item = MapHuntGuessItem(
                clicked_plate=clicked_plate,
                clicked_name=clicked_name,
                hops=hops,
                warmth=warmth,
                direction_tr=direction_tr,
            )
            record.guesses.append(guess_item)

            if record.attempts >= record.max_attempts:
                record.completed = True
                record.found = False
                feedback_message = (
                    f"{feedback_message} Harika denemeydi! Aradığımız il "
                    f"{record.target_name} ({record.region_name}) idi — "
                    "artık haritada yerini biliyorsun!"
                )
                latency_ms = (time.perf_counter() - t0) * 1000.0
                self._telemetry.record(
                    operation="map_hunt_revealed",
                    provider="deterministic",
                    prompt_version=self._prompt_version,
                    latency_ms=latency_ms,
                    guardrail_passed=True,
                    region_id=record.region_id,
                )

            profile = self._game_engine.get_profile(student_id)
            return MapHuntGuessResponse(
                hunt_id=record.hunt_id,
                target_plate=record.target_plate,
                target_name=record.target_name,
                region_id=record.region_id,
                region_name=record.region_name,
                clue_text=record.clue_text,
                meb_outcome=record.meb_outcome,
                attempts=record.attempts,
                max_attempts=record.max_attempts,
                completed=record.completed,
                found=record.found,
                guesses=list(record.guesses),
                points_earned=record.points_earned,
                clicked_plate=clicked_plate,
                clicked_name=clicked_name,
                warmth=warmth,
                hops=hops,
                direction_tr=direction_tr,
                feedback_message=feedback_message,
                profile=profile,
            )

    def clear_student(self, student_id: str) -> int:
        """Purge all active map hunts for a student (called on student session reset)."""
        with self._lock:
            to_remove = [
                hid for hid, rec in self._active_hunts.items() if rec.student_id == student_id
            ]
            for hid in to_remove:
                self._active_hunts.pop(hid, None)
            return len(to_remove)
