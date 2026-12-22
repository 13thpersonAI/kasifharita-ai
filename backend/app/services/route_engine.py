"""Komşu İl Rotası (Neighbor Route Mode) Engine with BFS shortest path & Kaşif Baykuş hints."""

from __future__ import annotations

import json
import random
import threading
import time
import uuid
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

from app.ai.telemetry import TelemetryManager
from app.models.schemas import ProvinceInfo, RouteHintResponse, RouteStateResponse
from app.services.data_loader import ProvinceRepository
from app.services.game_engine import GameEngine

ROUTE_BASE_STARS = 30
ROUTE_EFFICIENCY_BONUS_STARS = 15

DIFFICULTY_HOP_RANGES: dict[int, tuple[int, int]] = {
    1: (2, 3),
    2: (3, 4),
    3: (4, 5),
}


@dataclass
class ActiveRouteRecord:
    """In-memory active route mission tracked while a student hops across neighbor provinces."""

    route_id: str
    student_id: str
    start_plate: int
    target_plate: int
    current_plate: int
    optimal_hops: int
    visited_plates: list[int] = field(default_factory=list)
    steps_taken: int = 0
    completed: bool = False


class RouteEngine:
    """Graph-based Turkey neighbor route puzzle engine (MEB SB.4.3.1)."""

    def __init__(
        self,
        *,
        repository: ProvinceRepository,
        game_engine: GameEngine,
        telemetry: TelemetryManager,
        neighbors_path: str | Path,
        prompt_version: str = "v1",
        seed: Optional[int] = None,
    ) -> None:
        self._repo = repository
        self._game_engine = game_engine
        self._telemetry = telemetry
        self._neighbors_path = Path(neighbors_path)
        self._prompt_version = prompt_version
        self._rng = random.Random(seed) if seed is not None else random.Random()
        self._lock = threading.Lock()
        self._adjacency: dict[int, set[int]] = {}
        self._active_routes: dict[str, ActiveRouteRecord] = {}
        self._load_neighbors()

    def _load_neighbors(self) -> None:
        """Load verified 81-province border adjacency list from turkey_neighbors.json."""
        raw = json.loads(self._neighbors_path.read_text(encoding="utf-8"))
        provinces_map = raw.get("provinces", {})
        adj: dict[int, set[int]] = {}
        for key, entry in provinces_map.items():
            plate = int(entry.get("plate", key))
            neighbors = {int(n) for n in entry.get("neighbors", []) if int(n) != plate}
            adj.setdefault(plate, set()).update(neighbors)
            for nb in neighbors:
                adj.setdefault(nb, set()).add(plate)
        self._adjacency = adj

    @property
    def province_count(self) -> int:
        return len(self._adjacency)

    def get_neighbors(self, plate: int) -> list[int]:
        """Return sorted list of border-adjacent plate codes for a province."""
        return sorted(self._adjacency.get(plate, set()))

    def are_neighbors(self, plate_a: int, plate_b: int) -> bool:
        """Return True if two provinces share a land border."""
        return plate_b in self._adjacency.get(plate_a, set())

    def shortest_path(self, start_plate: int, target_plate: int) -> list[int]:
        """Compute deterministic BFS shortest path of plate codes from start to target."""
        if start_plate not in self._adjacency:
            raise ValueError(f"Unknown start plate: {start_plate}")
        if target_plate not in self._adjacency:
            raise ValueError(f"Unknown target plate: {target_plate}")
        if start_plate == target_plate:
            return [start_plate]

        queue: deque[int] = deque([start_plate])
        parent: dict[int, Optional[int]] = {start_plate: None}

        while queue:
            current = queue.popleft()
            for nxt in sorted(self._adjacency[current]):
                if nxt in parent:
                    continue
                parent[nxt] = current
                if nxt == target_plate:
                    path: list[int] = [target_plate]
                    cur: Optional[int] = target_plate
                    while parent[cur] is not None:  # type: ignore[index]
                        cur = parent[cur]  # type: ignore[index]
                        path.append(cur)  # type: ignore[arg-type]
                    path.reverse()
                    return path
                queue.append(nxt)

        raise ValueError(f"No land route found between {start_plate} and {target_plate}")

    def _distances_from(self, start_plate: int) -> dict[int, int]:
        """BFS distances from start_plate to all reachable provinces."""
        dist: dict[int, int] = {start_plate: 0}
        queue: deque[int] = deque([start_plate])
        while queue:
            cur = queue.popleft()
            d = dist[cur]
            for nxt in sorted(self._adjacency[cur]):
                if nxt not in dist:
                    dist[nxt] = d + 1
                    queue.append(nxt)
        return dist

    def _infer_difficulty(self, student_id: str) -> int:
        profile = self._game_engine.get_profile(student_id)
        if not profile.region_mastery:
            return 1
        avg_m = sum(profile.region_mastery.values()) / len(profile.region_mastery)
        if avg_m < 0.45:
            return 1
        if avg_m < 0.70:
            return 2
        return 3

    def _pick_route_pair(self, difficulty: int) -> tuple[int, int, int]:
        """Pick a fun (start_plate, target_plate, optimal_hops) matching difficulty hop band."""
        min_hops, max_hops = DIFFICULTY_HOP_RANGES[difficulty]
        all_plates = sorted(self._adjacency.keys())
        self._rng.shuffle(all_plates)

        for start in all_plates:
            dists = self._distances_from(start)
            candidates = [
                (plate, hops)
                for plate, hops in dists.items()
                if min_hops <= hops <= max_hops
            ]
            if candidates:
                target, hops = self._rng.choice(candidates)
                return start, target, hops

        # Guaranteed fallback (Ankara -> İzmir = 4 hops)
        path = self.shortest_path(6, 35)
        return 6, 35, len(path) - 1

    def _province_name(self, plate: int) -> str:
        prov = self._repo.get_province(plate)
        return prov.name if prov else f"İl {plate}"

    def _pick_province_fact(self, prov: Optional[ProvinceInfo]) -> str:
        if prov is None:
            return "Türkiye'nin eşsiz güzelliklerinden birini daha keşfettin!"
        if prov.features.regional:
            return prov.features.regional[0]
        if prov.features.geographical:
            return prov.features.geographical[0]
        if prov.short_intro:
            return prov.short_intro
        return f"{prov.name}, {prov.region_name} sınırları içinde yer alır."

    def start_route(
        self,
        *,
        student_id: str = "default",
        difficulty: Optional[int] = None,
    ) -> RouteStateResponse:
        """Start a new Komşu İl Rotası mission calibrated to difficulty 1..3."""
        resolved_diff = (
            min(max(int(difficulty), 1), 3)
            if difficulty is not None
            else self._infer_difficulty(student_id)
        )

        with self._lock:
            start_plate, target_plate, optimal_hops = self._pick_route_pair(resolved_diff)
            route_id = f"rt_{uuid.uuid4().hex[:10]}"
            record = ActiveRouteRecord(
                route_id=route_id,
                student_id=student_id,
                start_plate=start_plate,
                target_plate=target_plate,
                current_plate=start_plate,
                optimal_hops=optimal_hops,
                visited_plates=[start_plate],
                steps_taken=0,
                completed=False,
            )
            self._active_routes[route_id] = record
            while len(self._active_routes) > 2000:
                self._active_routes.pop(next(iter(self._active_routes)), None)

        start_name = self._province_name(start_plate)
        target_name = self._province_name(target_plate)
        profile = self._game_engine.get_profile(student_id)

        return RouteStateResponse(
            route_id=route_id,
            start_plate=start_plate,
            start_name=start_name,
            target_plate=target_plate,
            target_name=target_name,
            current_plate=start_plate,
            current_name=start_name,
            visited_plates=[start_plate],
            optimal_hops=optimal_hops,
            steps_taken=0,
            completed=False,
            is_valid_step=None,
            meb_outcome="SB.4.3.1",
            feedback_title="Komşu İl Rotası Başladı!",
            feedback_message=(
                f"{start_name} ilinden yola çıkıp sınır komşusu illerden geçerek "
                f"{target_name} iline ulaş! En kısa rota {optimal_hops} adım."
            ),
            points_earned=0,
            profile=profile,
        )

    def step_route(
        self,
        *,
        student_id: str = "default",
        route_id: str,
        clicked_plate: int,
    ) -> RouteStateResponse:
        """Validate a province click against border adjacency and advance the route."""
        t0 = time.perf_counter()
        with self._lock:
            record = self._active_routes.get(route_id)
            if record is None or record.student_id != student_id:
                raise KeyError(
                    f"Active route '{route_id}' not found for student '{student_id}'."
                )

            start_name = self._province_name(record.start_plate)
            target_name = self._province_name(record.target_plate)
            current_name = self._province_name(record.current_plate)

            if record.completed:
                profile = self._game_engine.get_profile(student_id)
                return RouteStateResponse(
                    route_id=record.route_id,
                    start_plate=record.start_plate,
                    start_name=start_name,
                    target_plate=record.target_plate,
                    target_name=target_name,
                    current_plate=record.current_plate,
                    current_name=current_name,
                    visited_plates=list(record.visited_plates),
                    optimal_hops=record.optimal_hops,
                    steps_taken=record.steps_taken,
                    completed=True,
                    is_valid_step=True,
                    meb_outcome="SB.4.3.1",
                    feedback_title="Rota Zaten Tamamlandı!",
                    feedback_message=(
                        f"{target_name} iline zaten ulaştın! Yeni bir Komşu İl Rotası "
                        "başlatarak keşfe devam edebilirsin."
                    ),
                    points_earned=0,
                    profile=profile,
                )

            if clicked_plate not in self._adjacency:
                raise ValueError(f"Unknown plate: {clicked_plate}")

            # Reject non-adjacent clicks with warm growth-mindset guidance
            if not self.are_neighbors(record.current_plate, clicked_plate):
                profile = self._game_engine.get_profile(student_id)
                return RouteStateResponse(
                    route_id=record.route_id,
                    start_plate=record.start_plate,
                    start_name=start_name,
                    target_plate=record.target_plate,
                    target_name=target_name,
                    current_plate=record.current_plate,
                    current_name=current_name,
                    visited_plates=list(record.visited_plates),
                    optimal_hops=record.optimal_hops,
                    steps_taken=record.steps_taken,
                    completed=False,
                    is_valid_step=False,
                    meb_outcome="SB.4.3.1",
                    feedback_title="Komşu İl Dene!",
                    feedback_message=(
                        f"Çok yaklaştın! Şu an {current_name} ilindesin; ona sınır "
                        "komşusu olan bir ile tıklamayı dene!"
                    ),
                    points_earned=0,
                    profile=profile,
                )

            # Cap steps to avoid unbounded route bouncing
            if record.steps_taken >= 40:
                profile = self._game_engine.get_profile(student_id)
                return RouteStateResponse(
                    route_id=record.route_id,
                    start_plate=record.start_plate,
                    start_name=start_name,
                    target_plate=record.target_plate,
                    target_name=target_name,
                    current_plate=record.current_plate,
                    current_name=current_name,
                    visited_plates=list(record.visited_plates),
                    optimal_hops=record.optimal_hops,
                    steps_taken=record.steps_taken,
                    completed=False,
                    is_valid_step=False,
                    meb_outcome="SB.4.3.1",
                    feedback_title="Yeni Rota Başlat!",
                    feedback_message=(
                        f"Bu rotada 40 adım sınırına ulaştın! Yeni bir Komşu İl Rotası başlatarak "
                        f"{target_name} hedefine daha kısa yoldan ulaşabilirsin."
                    ),
                    points_earned=0,
                    profile=profile,
                )

            # Valid neighbor transition!
            record.current_plate = clicked_plate
            record.visited_plates.append(clicked_plate)
            record.steps_taken += 1

            clicked_prov = self._repo.get_province(clicked_plate)
            clicked_name = clicked_prov.name if clicked_prov else f"İl {clicked_plate}"
            fact = self._pick_province_fact(clicked_prov)

            if clicked_plate == record.target_plate:
                record.completed = True
                efficiency_bonus = (
                    ROUTE_EFFICIENCY_BONUS_STARS
                    if record.steps_taken <= record.optimal_hops + 1
                    else 0
                )
                points = ROUTE_BASE_STARS + efficiency_bonus

                visited_regions: set[str] = set()
                for vp in record.visited_plates:
                    p_info = self._repo.get_province(vp)
                    if p_info is not None:
                        visited_regions.add(p_info.region_id)

                profile, _ = self._game_engine.complete_route(
                    student_id=student_id,
                    points_earned=points,
                    visited_plates=list(record.visited_plates),
                    region_ids=visited_regions,
                )
                latency_ms = (time.perf_counter() - t0) * 1000.0
                self._telemetry.record(
                    operation="route_completed",
                    provider="deterministic",
                    prompt_version=self._prompt_version,
                    latency_ms=latency_ms,
                    guardrail_passed=True,
                    region_id=clicked_prov.region_id if clicked_prov else None,
                )

                bonus_note = (
                    f" Süper verimli rota bonusu (+{efficiency_bonus} yıldız) kazandın!"
                    if efficiency_bonus > 0
                    else ""
                )
                return RouteStateResponse(
                    route_id=record.route_id,
                    start_plate=record.start_plate,
                    start_name=start_name,
                    target_plate=record.target_plate,
                    target_name=target_name,
                    current_plate=record.current_plate,
                    current_name=clicked_name,
                    visited_plates=list(record.visited_plates),
                    optimal_hops=record.optimal_hops,
                    steps_taken=record.steps_taken,
                    completed=True,
                    is_valid_step=True,
                    meb_outcome="SB.4.3.1",
                    feedback_title="Tebrikler! Rotayı Tamamladın!",
                    feedback_message=(
                        f"Harika yolculuk! {start_name} ilinden {target_name} iline "
                        f"{record.steps_taken} adımda ulaştın ve +{points} yıldız kazandın!{bonus_note} "
                        f"Bilgi: {fact}"
                    ),
                    points_earned=points,
                    profile=profile,
                )

            # Intermediate valid step
            profile = self._game_engine.record_route_visit(student_id, clicked_plate)
            return RouteStateResponse(
                route_id=record.route_id,
                start_plate=record.start_plate,
                start_name=start_name,
                target_plate=record.target_plate,
                target_name=target_name,
                current_plate=record.current_plate,
                current_name=clicked_name,
                visited_plates=list(record.visited_plates),
                optimal_hops=record.optimal_hops,
                steps_taken=record.steps_taken,
                completed=False,
                is_valid_step=True,
                meb_outcome="SB.4.3.1",
                feedback_title=f"{clicked_name} Keşfedildi!",
                feedback_message=(
                    f"Harika adım! {clicked_name} "
                    f"({clicked_prov.region_name if clicked_prov else 'Türkiye'}) "
                    f"iline geçtin. {fact}"
                ),
                points_earned=0,
                profile=profile,
            )

    def get_hint(
        self,
        *,
        student_id: str = "default",
        route_id: str,
    ) -> RouteHintResponse:
        """Compute the next optimal BFS neighbor step with a warm Kaşif Baykuş hint."""
        t0 = time.perf_counter()
        with self._lock:
            record = self._active_routes.get(route_id)
            if record is None or record.student_id != student_id:
                raise KeyError(
                    f"Active route '{route_id}' not found for student '{student_id}'."
                )

            path = self.shortest_path(record.current_plate, record.target_plate)
            if len(path) >= 2:
                hint_plate = path[1]
                remaining_hops = len(path) - 1
            else:
                hint_plate = record.target_plate
                remaining_hops = 0

            current_name = self._province_name(record.current_plate)
            hint_prov = self._repo.get_province(hint_plate)
            hint_name = hint_prov.name if hint_prov else f"İl {hint_plate}"
            region_name = hint_prov.region_name if hint_prov else "Türkiye"

            hint_text = (
                f"Kaşif Baykuş İpucu: {current_name} ilinden {region_name} yönündeki "
                f"komşun {hint_name} iline geçebilirsin!"
            )

            latency_ms = (time.perf_counter() - t0) * 1000.0
            self._telemetry.record(
                operation="route_hint",
                provider="deterministic",
                prompt_version=self._prompt_version,
                latency_ms=latency_ms,
                guardrail_passed=True,
                region_id=hint_prov.region_id if hint_prov else None,
            )

            return RouteHintResponse(
                hint_plate=hint_plate,
                hint_name=hint_name,
                region_name=region_name,
                hint_text=hint_text,
                remaining_hops=remaining_hops,
            )

    def clear_student(self, student_id: str) -> int:
        """Purge all active routes for a student (called on student session reset)."""
        with self._lock:
            to_remove = [
                rid for rid, rec in self._active_routes.items() if rec.student_id == student_id
            ]
            for rid in to_remove:
                self._active_routes.pop(rid, None)
            return len(to_remove)
