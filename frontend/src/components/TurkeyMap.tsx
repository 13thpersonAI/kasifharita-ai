import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { cities } from 'turkey-map-react/data';
import {
  Compass,
  Loader2,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Route as RouteIcon,
  Search,
  Sparkles,
  Square,
  Target,
  Volume2,
  X,
} from 'lucide-react';
import { getRegionPalette } from '../services/a11y';
import {
  getTtsPhase,
  isCurrentlySpeaking,
  isTtsSupported,
  prefetchTurkish,
  speakTurkish,
  stopSpeaking,
  subscribeTtsPhase,
  type TtsPhase,
} from '../services/tts';
import {
  type AccessibilitySettings,
  type ClimateZoneFeature,
  type GameMode,
  type LakeFeature,
  type MapHuntState,
  type MapLayerMode,
  type MountainFeature,
  type PhysicalLayersData,
  type QuestionItem,
  type RegionId,
  REGION_MAP,
  REGIONS,
  type RiverFeature,
  type RouteState,
  normalizeRegionId,
} from '../types/game';

type CityType = (typeof cities)[number];
type EnrichedCity = CityType & { regionId: RegionId };

const ENRICHED_CITIES: EnrichedCity[] = cities.map((c) => ({
  ...c,
  regionId: normalizeRegionId(c.region),
}));

interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const BASE_VIEWBOX: ViewBoxRect = { x: 0, y: 80, w: 1050, h: 585 };
const VIEWBOX_ASPECT = BASE_VIEWBOX.w / BASE_VIEWBOX.h;
const MAX_ZOOM = 3.2;
const MIN_ZOOM = 1.0;

function clampViewBox(box: ViewBoxRect): ViewBoxRect {
  const w = Math.min(BASE_VIEWBOX.w, Math.max(BASE_VIEWBOX.w / MAX_ZOOM, box.w));
  const h = w / VIEWBOX_ASPECT;
  const maxX = BASE_VIEWBOX.x + BASE_VIEWBOX.w - w;
  const maxY = BASE_VIEWBOX.y + BASE_VIEWBOX.h - h;
  const x = Math.min(Math.max(box.x, BASE_VIEWBOX.x), maxX);
  const y = Math.min(Math.max(box.y, BASE_VIEWBOX.y), maxY);
  return { x, y, w, h };
}

function computeRegionViewBox(regionId: RegionId): ViewBoxRect {
  const regionCities = ENRICHED_CITIES.filter(
    (c) => c.regionId === regionId && Boolean(c.centroid)
  );
  if (regionCities.length === 0) return BASE_VIEWBOX;

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const c of regionCities) {
    if (!c.centroid) continue;
    minX = Math.min(minX, c.centroid.x);
    maxX = Math.max(maxX, c.centroid.x);
    minY = Math.min(minY, c.centroid.y);
    maxY = Math.max(maxY, c.centroid.y);
  }

  // Generous padding so tiny provinces (Yalova, Kilis, Bartın, Düzce, Osmaniye) are super tappable!
  const padX = 115;
  const padY = 85;
  const rawW = Math.max(350, maxX - minX + padX * 2);
  const rawH = Math.max(350 / VIEWBOX_ASPECT, maxY - minY + padY * 2);

  let targetW = rawW;
  let targetH = rawH;
  if (targetW / targetH > VIEWBOX_ASPECT) {
    targetH = targetW / VIEWBOX_ASPECT;
  } else {
    targetW = targetH * VIEWBOX_ASPECT;
  }

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  return clampViewBox({
    x: centerX - targetW / 2,
    y: centerY - targetH / 2,
    w: targetW,
    h: targetH,
  });
}

const REGION_VIEWBOXES: Record<RegionId, ViewBoxRect> = REGIONS.reduce(
  (acc, r) => {
    acc[r.id] = computeRegionViewBox(r.id);
    return acc;
  },
  {} as Record<RegionId, ViewBoxRect>
);

interface TurkeyMapProps {
  mode: GameMode;
  selectedRegion: RegionId | 'all';
  onSelectRegion: (region: RegionId | 'all') => void;
  selectedPlate: number | null;
  targetPlate: number | null;
  activeQuestion: QuestionItem | null;
  questionAnswered: boolean;
  exploredPlates: number[];
  routeState?: RouteState | null;
  routeHintPlate?: number | null;
  mapHuntState?: MapHuntState | null;
  mapLayer: MapLayerMode;
  onChangeMapLayer: (layer: MapLayerMode) => void;
  physicalLayers: PhysicalLayersData;
  a11y: AccessibilitySettings;
  onProvinceClick: (plate: number) => void;
}

type SelectedFeature =
  | { kind: 'mountain'; data: MountainFeature }
  | { kind: 'lake'; data: LakeFeature }
  | { kind: 'river'; data: RiverFeature }
  | { kind: 'climate'; data: ClimateZoneFeature };

const CITY_BY_PLATE = new Map<number, EnrichedCity>(
  ENRICHED_CITIES.map((c) => [c.plateNumber, c])
);
const SORTED_CITIES = [...ENRICHED_CITIES].sort((a, b) => a.plateNumber - b.plateNumber);

function formatPlate(n: number): string {
  return String(n).padStart(2, '0');
}

function normalizeSearch(s: string): string {
  return s
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

function buildSmoothRiverPath(points: [number, number][]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0][0]} ${points[0][1]}`;
  if (points.length === 2) {
    return `M ${points[0][0]} ${points[0][1]} L ${points[1][0]} ${points[1][1]}`;
  }
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [cx, cy] = points[i];
    const [nx, ny] = points[i + 1];
    const mx = (cx + nx) / 2;
    const my = (cy + ny) / 2;
    d += ` Q ${cx} ${cy} ${mx} ${my}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}

function formatNumberTr(value: number): string {
  return new Intl.NumberFormat('tr-TR').format(value);
}

const LAYER_TABS: { id: MapLayerMode; label: string; emoji: string; title: string }[] = [
  { id: 'political', label: 'Siyasi', emoji: '🗺️', title: '81 İl Siyasi Harita' },
  { id: 'physical', label: 'Fiziki', emoji: '🏔️', title: 'Fiziki Harita — Dağlar, Göller ve Akarsular' },
  { id: 'climate', label: 'İklim', emoji: '🌾', title: 'İklim & Tarım Katmanı' },
];

const COMPACT_REGION_LABELS: Record<RegionId, string> = {
  marmara: 'Marmara',
  ege: 'Ege',
  akdeniz: 'Akdeniz',
  'ic-anadolu': 'İç Anadolu',
  karadeniz: 'Karadeniz',
  'dogu-anadolu': 'Doğu',
  'guneydogu-anadolu': 'Güneydoğu',
};

interface MapHoverTooltipHandle {
  show: (city: EnrichedCity, x: number, y: number) => void;
  clear: () => void;
}

interface MapHoverTooltipProps {
  isSpoilerHidden: boolean;
  isMapHuntActive: boolean;
  mapHuntGuessByPlate: Map<number, NonNullable<MapHuntState['guesses']>[number]>;
  colorblindMode: boolean;
  exploredSet: Set<number>;
  mapLayer: MapLayerMode;
  elevationPalette: PhysicalLayersData['elevation_palette'];
}

const MapHoverTooltip = React.memo(
  forwardRef<MapHoverTooltipHandle, MapHoverTooltipProps>(
    (
      {
        isSpoilerHidden,
        isMapHuntActive,
        mapHuntGuessByPlate,
        colorblindMode,
        exploredSet,
        mapLayer,
        elevationPalette,
      },
      ref
    ) => {
      const divRef = useRef<HTMLDivElement>(null);
      const posRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
      const [tooltipCity, setTooltipCity] = useState<EnrichedCity | null>(null);

      useImperativeHandle(
        ref,
        () => ({
          show: (nextCity, x, y) => {
            posRef.current = { x, y };
            if (divRef.current) {
              divRef.current.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
            }
            setTooltipCity((prev) =>
              prev?.plateNumber === nextCity.plateNumber ? prev : nextCity
            );
          },
          clear: () => {
            setTooltipCity((prev) => (prev === null ? prev : null));
          },
        }),
        []
      );

      if (!tooltipCity) return null;

      const regionId = tooltipCity.regionId;
      const meta = REGION_MAP[regionId];
      const palette = getRegionPalette(regionId, colorblindMode);
      const isExplored = exploredSet.has(tooltipCity.plateNumber);

      return (
        <div
          ref={divRef}
          style={{
            left: 0,
            top: 0,
            transform: `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0) translate(-50%, -100%)`,
          }}
          className="pointer-events-none absolute z-20 will-change-transform"
        >
          <div className="bg-slate-900/95 text-white rounded-2xl px-3.5 py-2 shadow-xl border border-white/15 backdrop-blur-sm whitespace-nowrap">
            {isSpoilerHidden ? (
              isMapHuntActive ? (
                (() => {
                  const prevGuess = mapHuntGuessByPlate.get(tooltipCity.plateNumber);
                  if (prevGuess) {
                    const wEmoji =
                      prevGuess.warmth === 'very_hot'
                        ? '🔥'
                        : prevGuess.warmth === 'warm'
                          ? '🌤️'
                          : '❄️';
                    return (
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-xl bg-amber-400 text-slate-900 font-black text-sm">
                          {wEmoji}
                        </span>
                        <div>
                          <div className="text-sm font-extrabold leading-tight">
                            {prevGuess.province_name}
                          </div>
                          <div className="text-[11px] text-amber-200 font-semibold">
                            🧭 {prevGuess.direction} yönüne bak!
                          </div>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-lg bg-pink-500 text-white font-black text-xs">
                        🎯 Av
                      </span>
                      <div>
                        <div className="text-sm font-extrabold leading-tight">
                          Tıkla ve tahmin et!
                        </div>
                        <div className="text-[11px] text-pink-200 font-semibold">
                          {meta.emoji} {meta.shortName}
                        </div>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-lg bg-amber-400 text-slate-900 font-black text-xs">
                    Plaka ??
                  </span>
                  <div>
                    <div className="text-sm font-extrabold leading-tight">Hangi il?</div>
                    <div className="text-[11px] text-amber-200 font-semibold">
                      {meta.emoji} {meta.shortName}
                    </div>
                  </div>
                </div>
              )
            ) : (
              <div className="flex items-center gap-2.5">
                <span
                  style={{ backgroundColor: palette.color, color: palette.contrastText }}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-xl font-black text-xs shadow-inner"
                >
                  {formatPlate(tooltipCity.plateNumber)}
                </span>
                <div>
                  <div className="text-sm font-extrabold leading-tight flex items-center gap-1.5">
                    <span>{tooltipCity.name}</span>
                    {isExplored && (
                      <span className="text-amber-300 text-xs" title="Keşfedildi">
                        ★
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-300 font-semibold">
                    {mapLayer === 'physical'
                      ? elevationPalette[regionId]?.label ?? meta.name
                      : `${meta.emoji} ${meta.name}`}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }
  )
);

MapHoverTooltip.displayName = 'MapHoverTooltip';

interface ProvincePathsLayerProps {
  mode: GameMode;
  selectedRegion: RegionId | 'all';
  selectedPlate: number | null;
  targetPlate: number | null;
  questionAnswered: boolean;
  exploredSet: Set<number>;
  isRouteMode: boolean;
  routeState: RouteState | null;
  routeVisitedSet: Set<number>;
  routeHintPlate: number | null;
  isMapHuntMode: boolean;
  mapHuntState: MapHuntState | null;
  mapHuntGuessByPlate: Map<number, NonNullable<MapHuntState['guesses']>[number]>;
  mapLayer: MapLayerMode;
  elevationPalette: PhysicalLayersData['elevation_palette'];
  colorblindMode: boolean;
  isSpoilerHidden: boolean;
  onProvinceTap: (plate: number) => void;
  onProvinceActivate: (plate: number) => void;
  onHoverProvince: (city: EnrichedCity, clientX: number, clientY: number) => void;
  onFocusProvince: (city: EnrichedCity, el: SVGPathElement) => void;
  onHoverClear: () => void;
}

const ProvincePathsLayer: React.FC<ProvincePathsLayerProps> = React.memo(
  ({
    mode,
    selectedRegion,
    selectedPlate,
    targetPlate,
    questionAnswered,
    exploredSet,
    isRouteMode,
    routeState,
    routeVisitedSet,
    routeHintPlate,
    isMapHuntMode,
    mapHuntState,
    mapHuntGuessByPlate,
    mapLayer,
    elevationPalette,
    colorblindMode,
    isSpoilerHidden,
    onProvinceTap,
    onProvinceActivate,
    onHoverProvince,
    onFocusProvince,
    onHoverClear,
  }) => {
    const handleGroupClick = useCallback(
      (e: React.MouseEvent<SVGGElement>) => {
        const target = (e.target as Element | null)?.closest('[data-plate]');
        const plateAttr = target?.getAttribute('data-plate');
        if (!plateAttr) return;
        const plate = Number(plateAttr);
        if (Number.isFinite(plate)) {
          onProvinceTap(plate);
        }
      },
      [onProvinceTap]
    );

    const handleGroupKeyDown = useCallback(
      (e: React.KeyboardEvent<SVGGElement>) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const target = (e.target as Element | null)?.closest('[data-plate]');
        const plateAttr = target?.getAttribute('data-plate');
        if (!plateAttr) return;
        e.preventDefault();
        const plate = Number(plateAttr);
        if (Number.isFinite(plate)) {
          onProvinceActivate(plate);
        }
      },
      [onProvinceActivate]
    );

    const handleGroupMouseMove = useCallback(
      (e: React.MouseEvent<SVGGElement>) => {
        const target = (e.target as Element | null)?.closest('[data-plate]');
        const plateAttr = target?.getAttribute('data-plate');
        if (!plateAttr) return;
        const plate = Number(plateAttr);
        const city = CITY_BY_PLATE.get(plate);
        if (city) {
          onHoverProvince(city, e.clientX, e.clientY);
        }
      },
      [onHoverProvince]
    );

    const handleGroupFocus = useCallback(
      (e: React.FocusEvent<SVGGElement>) => {
        const target = (e.target as Element | null)?.closest(
          '[data-plate]'
        ) as SVGPathElement | null;
        const plateAttr = target?.getAttribute('data-plate');
        if (!plateAttr || !target) return;
        const plate = Number(plateAttr);
        const city = CITY_BY_PLATE.get(plate);
        if (city) {
          onFocusProvince(city, target);
        }
      },
      [onFocusProvince]
    );

    const handleGroupBlur = useCallback(
      (e: React.FocusEvent<SVGGElement>) => {
        const nextTarget = e.relatedTarget as Element | null;
        if (
          nextTarget &&
          e.currentTarget.contains(nextTarget) &&
          nextTarget.closest('[data-plate]')
        ) {
          return;
        }
        onHoverClear();
      },
      [onHoverClear]
    );

    const halos: { plate: number; d: string; color: string }[] = [];

    return (
      <>
        <g
          onClick={handleGroupClick}
          onKeyDown={handleGroupKeyDown}
          onMouseMove={handleGroupMouseMove}
          onMouseLeave={onHoverClear}
          onFocus={handleGroupFocus}
          onBlur={handleGroupBlur}
        >
          {ENRICHED_CITIES.map((city) => {
            const regionId = city.regionId;
            const meta = REGION_MAP[regionId];
            const palette = getRegionPalette(regionId, colorblindMode);
            const plate = city.plateNumber;
            const isDimmed =
              !isRouteMode &&
              !isMapHuntMode &&
              selectedRegion !== 'all' &&
              selectedRegion !== regionId;
            const isQuizTarget = !isRouteMode && !isMapHuntMode && targetPlate === plate;
            const isHuntRevealedTarget =
              isMapHuntMode &&
              Boolean(mapHuntState?.completed) &&
              mapHuntState?.target_plate === plate;
            const isRouteTarget = isRouteMode && routeState?.target_plate === plate;
            const isRouteCurrent = isRouteMode && routeState?.current_plate === plate;
            const isRouteVisited = isRouteMode && routeVisitedSet.has(plate);
            const isRouteHint =
              isRouteMode && !routeState?.completed && routeHintPlate === plate;
            const isSelected = !isRouteMode && !isMapHuntMode && selectedPlate === plate;

            let baseFill = palette.softFill;
            let hoverFill = palette.hoverFill;

            if (isMapHuntMode && mapHuntState) {
              const guess = mapHuntGuessByPlate.get(plate);
              if (mapHuntState.completed && plate === mapHuntState.target_plate) {
                baseFill = mapHuntState.found ? '#10B981' : '#F59E0B';
                hoverFill = baseFill;
              } else if (guess) {
                baseFill =
                  guess.warmth === 'exact'
                    ? '#10B981'
                    : guess.warmth === 'very_hot'
                      ? '#F97316'
                      : guess.warmth === 'warm'
                        ? '#FBBF24'
                        : '#38BDF8';
                hoverFill = baseFill;
              } else if (mapLayer === 'physical') {
                baseFill = elevationPalette[regionId]?.fill ?? palette.softFill;
              }
            } else if (isRouteMode && routeState) {
              if (plate === routeState.target_plate) {
                baseFill = routeState.completed ? '#009E73' : '#E69F00';
                hoverFill = baseFill;
              } else if (plate === routeState.current_plate) {
                baseFill = '#0072B2';
                hoverFill = baseFill;
              } else if (routeHintPlate === plate && !routeState.completed) {
                baseFill = '#FBBF24';
                hoverFill = baseFill;
              } else if (routeVisitedSet.has(plate)) {
                baseFill = colorblindMode ? '#56B4E9' : '#34D399';
                hoverFill = baseFill;
              } else if (mapLayer === 'physical') {
                baseFill = elevationPalette[regionId]?.fill ?? palette.softFill;
              }
            } else if (isQuizTarget) {
              baseFill = questionAnswered ? '#10B981' : '#F59E0B';
              hoverFill = baseFill;
            } else if (mapLayer === 'physical') {
              const elevFill = elevationPalette[regionId]?.fill ?? palette.softFill;
              baseFill = isSelected && mode === 'explore' ? palette.hoverFill : elevFill;
            } else if (mapLayer === 'climate') {
              baseFill = isSelected && mode === 'explore' ? palette.exploredFill : palette.softFill;
              hoverFill = palette.exploredFill;
            } else {
              if (isSelected && mode === 'explore') {
                baseFill = palette.hoverFill;
              } else if (exploredSet.has(plate)) {
                baseFill = palette.exploredFill;
              }
            }

            if (isQuizTarget || isRouteTarget || isRouteHint) {
              halos.push({ plate, d: city.path, color: '#F59E0B' });
            } else if (isHuntRevealedTarget) {
              halos.push({
                plate,
                d: city.path,
                color: mapHuntState?.found ? '#10B981' : '#F59E0B',
              });
            } else if (isRouteCurrent) {
              halos.push({ plate, d: city.path, color: '#0EA5E9' });
            } else if (isRouteVisited) {
              halos.push({ plate, d: city.path, color: '#10B981' });
            }

            const baseStrokeWidth =
              isQuizTarget ||
              isRouteTarget ||
              isRouteCurrent ||
              isRouteHint ||
              isHuntRevealedTarget
                ? 2.5
                : isSelected || isRouteVisited || mapHuntGuessByPlate.has(plate)
                  ? 2
                  : 1.15;

            const hoverStrokeWidth = Math.max(baseStrokeWidth, 2);

            return (
              <path
                key={plate}
                data-plate={plate}
                d={city.path}
                stroke="#FFFFFF"
                strokeLinejoin="round"
                opacity={isDimmed && !isQuizTarget ? 0.28 : 1}
                style={
                  {
                    '--kh-fill': baseFill,
                    '--kh-hover-fill': hoverFill,
                    '--kh-sw': String(baseStrokeWidth),
                    '--kh-hover-sw': String(hoverStrokeWidth),
                  } as React.CSSProperties
                }
                className={`kh-province-path cursor-pointer ${
                  isRouteHint ? 'animate-route-hint-pulse' : ''
                }`}
                tabIndex={0}
                role="button"
                aria-label={
                  isSpoilerHidden
                    ? 'Haritada bir il seç ve tahmin et'
                    : `${city.name}, plaka ${formatPlate(plate)}, ${meta.name}`
                }
              />
            );
          })}
        </g>

        {halos.length > 0 && (
          <g className="pointer-events-none" aria-hidden="true">
            {halos.map((h) => (
              <path
                key={`halo-${h.plate}`}
                d={h.d}
                fill="none"
                stroke={h.color}
                strokeWidth={4.2}
                strokeOpacity={0.55}
                strokeLinejoin="round"
              />
            ))}
          </g>
        )}
      </>
    );
  }
);

ProvincePathsLayer.displayName = 'ProvincePathsLayer';

export const TurkeyMap: React.FC<TurkeyMapProps> = React.memo(({
  mode,
  selectedRegion,
  onSelectRegion,
  selectedPlate,
  targetPlate,
  activeQuestion,
  questionAnswered,
  exploredPlates,
  routeState = null,
  routeHintPlate = null,
  mapHuntState = null,
  mapLayer,
  onChangeMapLayer,
  physicalLayers,
  a11y,
  onProvinceClick,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const quickSearchRef = useRef<HTMLInputElement>(null);
  const tooltipHandleRef = useRef<MapHoverTooltipHandle>(null);
  const hoverPrefetchTimerRef = useRef<number | null>(null);
  const hoveredPlateRef = useRef<number | null>(null);
  const quickBlurTimerRef = useRef<number | null>(null);

  // Dynamic ViewBox Zoom & Pan state (ref-mutated at 60fps; React state synced only on settle)
  const [settledViewBox, setSettledViewBox] = useState<ViewBoxRect>(BASE_VIEWBOX);
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const currentBoxRef = useRef<ViewBoxRect>(BASE_VIEWBOX);
  const targetBoxRef = useRef<ViewBoxRect>(BASE_VIEWBOX);
  const rafIdRef = useRef<number | null>(null);

  // Mouse & touch pointer-drag panning refs (distinguish drag > 6px vs tap/click)
  const [isDragging, setIsDragging] = useState(false);
  const isDraggingRef = useRef(false);
  const dragOriginRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    startBox: ViewBoxRect;
  } | null>(null);
  const didDragRef = useRef(false);
  const suppressClickUntilRef = useRef(0);

  const applyViewBoxToSvg = useCallback((box: ViewBoxRect) => {
    if (svgRef.current) {
      svgRef.current.setAttribute(
        'viewBox',
        `${box.x.toFixed(2)} ${box.y.toFixed(2)} ${box.w.toFixed(2)} ${box.h.toFixed(2)}`
      );
    }
  }, []);

  const stopAnimation = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const animateToViewBox = useCallback(
    (nextTarget: ViewBoxRect) => {
      const clamped = clampViewBox(nextTarget);
      targetBoxRef.current = clamped;
      setZoomPercent(Math.round((BASE_VIEWBOX.w / clamped.w) * 100));
      if (rafIdRef.current !== null) return;

      const step = () => {
        const cur = currentBoxRef.current;
        const tgt = targetBoxRef.current;
        const dx = tgt.x - cur.x;
        const dy = tgt.y - cur.y;
        const dw = tgt.w - cur.w;
        const dh = tgt.h - cur.h;

        if (
          Math.abs(dx) < 0.35 &&
          Math.abs(dy) < 0.35 &&
          Math.abs(dw) < 0.35 &&
          Math.abs(dh) < 0.35
        ) {
          currentBoxRef.current = tgt;
          applyViewBoxToSvg(tgt);
          setSettledViewBox(tgt);
          setZoomPercent(Math.round((BASE_VIEWBOX.w / tgt.w) * 100));
          rafIdRef.current = null;
          return;
        }

        const factor = 0.22;
        const updated: ViewBoxRect = {
          x: cur.x + dx * factor,
          y: cur.y + dy * factor,
          w: cur.w + dw * factor,
          h: cur.h + dh * factor,
        };
        currentBoxRef.current = updated;
        applyViewBoxToSvg(updated);
        rafIdRef.current = window.requestAnimationFrame(step);
      };

      rafIdRef.current = window.requestAnimationFrame(step);
    },
    [applyViewBoxToSvg]
  );

  useEffect(() => {
    applyViewBoxToSvg(currentBoxRef.current);
    return () => stopAnimation();
  }, [applyViewBoxToSvg, stopAnimation]);

  const zoomFactor = zoomPercent / 100;
  const isZoomed = zoomFactor > 1.04;

  const handleZoomBy = useCallback(
    (multiplier: number) => {
      const base = targetBoxRef.current;
      const curZoom = BASE_VIEWBOX.w / base.w;
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, curZoom * multiplier));
      if (nextZoom <= 1.02) {
        animateToViewBox(BASE_VIEWBOX);
        return;
      }
      const nextW = BASE_VIEWBOX.w / nextZoom;
      const nextH = nextW / VIEWBOX_ASPECT;
      const centerX = base.x + base.w / 2;
      const centerY = base.y + base.h / 2;
      animateToViewBox({
        x: centerX - nextW / 2,
        y: centerY - nextH / 2,
        w: nextW,
        h: nextH,
      });
    },
    [animateToViewBox]
  );

  const handleResetZoom = useCallback(() => {
    didDragRef.current = false;
    suppressClickUntilRef.current = 0;
    dragOriginRef.current = null;
    isDraggingRef.current = false;
    setIsDragging(false);
    animateToViewBox(BASE_VIEWBOX);
  }, [animateToViewBox]);

  // Smart Region Auto-Focus: smoothly zoom into selected region so tiny provinces are effortless to tap!
  useEffect(() => {
    if (mode === 'neighbor_route' || selectedRegion === 'all') {
      animateToViewBox(BASE_VIEWBOX);
    } else {
      animateToViewBox(REGION_VIEWBOXES[selectedRegion] ?? BASE_VIEWBOX);
    }
  }, [selectedRegion, mode, animateToViewBox]);

  const clearHoverPrefetch = useCallback(() => {
    hoveredPlateRef.current = null;
    if (hoverPrefetchTimerRef.current !== null) {
      window.clearTimeout(hoverPrefetchTimerRef.current);
      hoverPrefetchTimerRef.current = null;
    }
  }, []);

  const scheduleHoverPrefetch = useCallback(
    (city: EnrichedCity) => {
      if (mode !== 'explore') return;
      if (hoveredPlateRef.current === city.plateNumber) return;
      hoveredPlateRef.current = city.plateNumber;
      if (hoverPrefetchTimerRef.current !== null) {
        window.clearTimeout(hoverPrefetchTimerRef.current);
      }
      const regionName = REGION_MAP[city.regionId].name;
      const plateStr = formatPlate(city.plateNumber);
      const opening = `Burası ${regionName} illerinden, plaka kodu ${plateStr} olan ${city.name}!`;
      const voice = a11y.ttsVoice;
      const rate = a11y.ttsRate;
      hoverPrefetchTimerRef.current = window.setTimeout(() => {
        hoverPrefetchTimerRef.current = null;
        prefetchTurkish([opening], voice, rate);
      }, 320);
    },
    [mode, a11y.ttsVoice, a11y.ttsRate]
  );

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const curZoom = BASE_VIEWBOX.w / currentBoxRef.current.w;
    if ((e.pointerType === 'mouse' && e.button !== 0) || curZoom <= 1.05) return;
    // Don't start map drag when clicking floating UI buttons inside the stage
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button')) return;
    stopAnimation();
    didDragRef.current = false;
    dragOriginRef.current = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      startBox: { ...currentBoxRef.current },
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    const dxPx = e.clientX - origin.clientX;
    const dyPx = e.clientY - origin.clientY;

    if (!didDragRef.current && Math.hypot(dxPx, dyPx) > 6) {
      didDragRef.current = true;
      isDraggingRef.current = true;
      setIsDragging(true);
      tooltipHandleRef.current?.clear();
      clearHoverPrefetch();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
    }

    if (didDragRef.current && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const scaleX = origin.startBox.w / rect.width;
        const scaleY = origin.startBox.h / rect.height;
        const panned = clampViewBox({
          x: origin.startBox.x - dxPx * scaleX,
          y: origin.startBox.y - dyPx * scaleY,
          w: origin.startBox.w,
          h: origin.startBox.h,
        });
        currentBoxRef.current = panned;
        targetBoxRef.current = panned;
        applyViewBoxToSvg(panned);
      }
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (origin && origin.pointerId === e.pointerId) {
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }
    }
    if (didDragRef.current) {
      suppressClickUntilRef.current = performance.now() + 80;
      setSettledViewBox(currentBoxRef.current);
    }
    didDragRef.current = false;
    dragOriginRef.current = null;
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      setIsDragging(false);
    }
  };

  const handleStagePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    if (didDragRef.current) {
      setSettledViewBox(currentBoxRef.current);
    }
    didDragRef.current = false;
    suppressClickUntilRef.current = 0;
    dragOriginRef.current = null;
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      setIsDragging(false);
    }
  };

  const handleProvinceTap = useCallback(
    (plate: number) => {
      if (didDragRef.current || performance.now() < suppressClickUntilRef.current) {
        didDragRef.current = false;
        return;
      }
      onProvinceClick(plate);
    },
    [onProvinceClick]
  );

  // Physical layer sub-toggles
  const [showMountains, setShowMountains] = useState(true);
  const [showLakes, setShowLakes] = useState(true);
  const [showRivers, setShowRivers] = useState(true);
  const [selectedFeature, setSelectedFeature] = useState<SelectedFeature | null>(null);
  const [speakingFeatureId, setSpeakingFeatureId] = useState<string | null>(null);
  const [ttsPhase, setTtsPhase] = useState<TtsPhase>(() => getTtsPhase());

  // Keyboard quick province finder state
  const [quickQuery, setQuickQuery] = useState('');
  const [quickFocused, setQuickFocused] = useState(false);
  const [quickActiveIdx, setQuickActiveIdx] = useState(0);

  const ttsAvailable = isTtsSupported();

  useEffect(() => {
    const unsub = subscribeTtsPhase((phase) => {
      setTtsPhase(phase);
      if (phase === 'idle') {
        setSpeakingFeatureId(null);
      }
    });
    return () => {
      unsub();
      clearHoverPrefetch();
      if (quickBlurTimerRef.current !== null) {
        window.clearTimeout(quickBlurTimerRef.current);
        quickBlurTimerRef.current = null;
      }
    };
  }, [clearHoverPrefetch]);

  // Clear tooltip & selected feature on mode change
  useEffect(() => {
    clearHoverPrefetch();
    tooltipHandleRef.current?.clear();
    setSelectedFeature(null);
  }, [mode, clearHoverPrefetch]);

  // Allow Escape key to dismiss selected physical/climate feature card
  useEffect(() => {
    if (!selectedFeature) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (speakingFeatureId) {
          stopSpeaking();
          setSpeakingFeatureId(null);
        }
        setSelectedFeature(null);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [selectedFeature, speakingFeatureId]);

  // Reset inline feature card when switching layers
  useEffect(() => {
    setSelectedFeature(null);
    if (speakingFeatureId) {
      stopSpeaking();
      setSpeakingFeatureId(null);
    }
  }, [mapLayer]);

  useEffect(() => {
    setQuickActiveIdx(0);
  }, [quickQuery]);

  const exploredSet = useMemo(() => new Set(exploredPlates), [exploredPlates]);

  const isRouteMode = mode === 'neighbor_route' && Boolean(routeState);
  const isMapHuntMode = mode === 'map_hunt' && Boolean(mapHuntState);
  const isMapHuntActive = isMapHuntMode && Boolean(mapHuntState && !mapHuntState.completed);

  const mapHuntGuessByPlate = useMemo(() => {
    const map = new Map<number, NonNullable<MapHuntState['guesses']>[number]>();
    if (mapHuntState?.guesses) {
      for (const g of mapHuntState.guesses) {
        map.set(g.plate, g);
      }
    }
    return map;
  }, [mapHuntState?.guesses]);

  const routeVisitedSet = useMemo(
    () => new Set(routeState?.visited_plates ?? []),
    [routeState?.visited_plates]
  );

  // CRITICAL ANTI-SPOILER: Hide province names on hover & hide quick search during unanswered identify_province OR active map_hunt!
  const isSpoilerHidden =
    isMapHuntActive ||
    (!isRouteMode &&
      !questionAnswered &&
      (mode === 'identify_province' || activeQuestion?.mode === 'identify_province'));

  // Global "/" shortcut focuses the Keyboard Province Quick-Select input
  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (isSpoilerHidden) return;
      e.preventDefault();
      quickSearchRef.current?.focus();
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, [isSpoilerHidden]);

  const quickMatches = useMemo(() => {
    const q = normalizeSearch(quickQuery);
    if (!q) return [];
    const digitsOnly = q.replace(/\D/g, '');
    return SORTED_CITIES.filter((c) => {
      const normName = normalizeSearch(c.name);
      const plateStr = formatPlate(c.plateNumber);
      const combined = `${plateStr} ${normName}`;
      return (
        normName.includes(q) ||
        plateStr.startsWith(q) ||
        String(c.plateNumber) === q ||
        combined.includes(q) ||
        (digitsOnly.length > 0 && (plateStr === digitsOnly.padStart(2, '0') || String(c.plateNumber) === digitsOnly))
      );
    }).slice(0, 6);
  }, [quickQuery]);

  const handleQuickSelectCity = (city: EnrichedCity) => {
    onProvinceClick(city.plateNumber);
    setQuickQuery('');
    setQuickFocused(false);
    setQuickActiveIdx(0);
    quickSearchRef.current?.blur();
  };

  const targetCity = useMemo(() => {
    if (!targetPlate || isRouteMode) return null;
    return CITY_BY_PLATE.get(targetPlate) ?? null;
  }, [targetPlate, isRouteMode]);

  // Route overlay cities & polyline coordinates
  const routeTrailPoints = useMemo(() => {
    if (!isRouteMode || !routeState) return [];
    return routeState.visited_plates
      .map((plate, index) => {
        const city = CITY_BY_PLATE.get(plate);
        if (!city?.centroid) return null;
        return {
          plate,
          stepNumber: index + 1,
          x: city.centroid.x,
          y: city.centroid.y,
          name: city.name,
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);
  }, [isRouteMode, routeState]);

  const routeCurrentCity = useMemo(() => {
    if (!isRouteMode || !routeState) return null;
    return CITY_BY_PLATE.get(routeState.current_plate) ?? null;
  }, [isRouteMode, routeState]);

  const routeTargetCity = useMemo(() => {
    if (!isRouteMode || !routeState) return null;
    return CITY_BY_PLATE.get(routeState.target_plate) ?? null;
  }, [isRouteMode, routeState]);

  const routeHintCity = useMemo(() => {
    if (!isRouteMode || !routeHintPlate || routeState?.completed) return null;
    return CITY_BY_PLATE.get(routeHintPlate) ?? null;
  }, [isRouteMode, routeHintPlate, routeState?.completed]);

  const handleHoverProvince = useCallback(
    (city: EnrichedCity, clientX: number, clientY: number) => {
      if (isDraggingRef.current) return;
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const rawX = clientX - rect.left;
      const rawY = clientY - rect.top;
      const x = Math.min(Math.max(rawX, 90), rect.width - 90);
      const y = Math.max(rawY - 14, 52);
      tooltipHandleRef.current?.show(city, x, y);
      scheduleHoverPrefetch(city);
    },
    [scheduleHoverPrefetch]
  );

  const handleFocusProvince = useCallback(
    (city: EnrichedCity, el: SVGPathElement) => {
      const stageRect = containerRef.current?.getBoundingClientRect();
      const pathRect = el.getBoundingClientRect();
      if (stageRect && pathRect.width > 0) {
        const rawX = pathRect.left + pathRect.width / 2 - stageRect.left;
        const rawY = pathRect.top - stageRect.top;
        const x = Math.min(Math.max(rawX, 90), stageRect.width - 90);
        const y = Math.max(rawY - 8, 52);
        tooltipHandleRef.current?.show(city, x, y);
      }
      scheduleHoverPrefetch(city);
    },
    [scheduleHoverPrefetch]
  );

  const handleHoverClear = useCallback(() => {
    clearHoverPrefetch();
    tooltipHandleRef.current?.clear();
  }, [clearHoverPrefetch]);

  const handleMouseLeave = useCallback(() => {
    clearHoverPrefetch();
    tooltipHandleRef.current?.clear();
    didDragRef.current = false;
    suppressClickUntilRef.current = 0;
    dragOriginRef.current = null;
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      setIsDragging(false);
    }
  }, [clearHoverPrefetch]);

  const handleSelectFeature = (feature: SelectedFeature) => {
    setSelectedFeature(feature);
    if (a11y.ttsAutoRead && ttsAvailable) {
      const featureKey =
        feature.kind === 'climate'
          ? `climate-${feature.data.region_id}`
          : `${feature.kind}-${feature.data.id}`;
      speakFeature(feature, featureKey);
    }
  };

  const getFeatureSpeechText = (feature: SelectedFeature): string => {
    if (feature.kind === 'mountain') {
      return `${feature.data.name}. Yükseklik ${formatNumberTr(feature.data.elevation_m)} metre. ${feature.data.fact}`;
    }
    if (feature.kind === 'lake') {
      return `${feature.data.name}. Yüzölçümü ${formatNumberTr(feature.data.area_km2)} kilometrekare. ${feature.data.fact}`;
    }
    if (feature.kind === 'river') {
      return `${feature.data.name}. Uzunluk ${formatNumberTr(feature.data.length_km)} kilometre. ${feature.data.fact}`;
    }
    return `${feature.data.region_name}. ${feature.data.climate_summary}. Başlıca ürünler: ${feature.data.crops.join(', ')}. ${feature.data.fact}`;
  };

  const speakFeature = (feature: SelectedFeature, featureKey: string) => {
    if (speakingFeatureId === featureKey && isCurrentlySpeaking()) {
      stopSpeaking();
      setSpeakingFeatureId(null);
      return;
    }
    setSpeakingFeatureId(featureKey);
    speakTurkish(getFeatureSpeechText(feature), {
      rate: a11y.ttsRate,
      voice: a11y.ttsVoice,
      onEnd: () => {
        setSpeakingFeatureId((prev) => (prev === featureKey ? null : prev));
      },
    });
  };

  const mapHintBanner = (() => {
    if (mapLayer === 'physical') {
      return 'Fiziki Harita aktif! Dağlara ▲, göllere 💧 veya akarsulara 〰️ tıklayarak yer şekillerini incele!';
    }
    if (mapLayer === 'climate') {
      return 'İklim & Tarım Katmanı aktif! Bölgelerdeki iklim etiketlerine tıklayarak ürünleri ve iklim özelliklerini keşfet!';
    }
    if (mode === 'map_hunt') {
      if (mapHuntState?.found) {
        return `🎯 Tam isabet! ${mapHuntState.target_name} ilini haritada başarıyla buldun!`;
      }
      if (mapHuntState?.completed) {
        return `Haritada parlayan il: ${mapHuntState.target_name}! Yeni bir il avı başlatabilirsin.`;
      }
      return mapHuntState
        ? `🎯 ${mapHuntState.target_name} ilini bul ve tıkla! Küçük iller için bölge seçip veya (+) ile yakınlaşabilirsin!`
        : 'Haritada aranan ili tıkla, sıcak-soğuk radar ile hedefe ulaş!';
    }
    if (mode === 'neighbor_route') {
      if (routeState?.completed) {
        return `Tebrikler! ${routeState.start_name} → ${routeState.target_name} rotasını tamamladın!`;
      }
      return routeState
        ? `${routeState.current_name} iline sınırdaş (komşu) bir ile tıklayarak ${routeState.target_name} hedefine ilerle!`
        : 'Başlangıç ilinden komşu illere tıklayarak hedef ile ulaş!';
    }
    if (mode === 'explore') {
      return 'Haritada istediğin ile tıkla — yöresel yemeklerini, tarihini ve sürpriz bilgisini keşfet!';
    }
    if (isSpoilerHidden) {
      return 'Haritada altın ışıkla parlayan ili bul! İpucu: İsmi gizli, dikkatlice incele!';
    }
    if (mode === 'team_arena') {
      return '👥 2 Takım Dostça Yarışma aktif — haritada parlayan ili dikkatle inceleyin!';
    }
    if (mode === 'select_true_feature' || mode === 'select_false_feature') {
      return 'Haritada istediğin herhangi bir ile tıklayarak o il hakkında hemen soru oluşturabilirsin!';
    }
    return 'Karışık Oyun aktif — haritadan bir ile tıklayabilir veya sıradaki öneriyle ilerleyebilirsin!';
  })();

  const polylinePointsAttr = routeTrailPoints.map((pt) => `${pt.x},${pt.y}`).join(' ');

  const selectedFeatureKey = selectedFeature
    ? selectedFeature.kind === 'climate'
      ? `climate-${selectedFeature.data.region_id}`
      : `${selectedFeature.kind}-${selectedFeature.data.id}`
    : null;

  return (
    <section
      aria-label="Türkiye 81 İl Etkileşimli Haritası"
      className="atlas-card rounded-3xl p-3 sm:p-4 flex flex-col gap-2"
    >
      {/* Strip 1: Compact 3-Way Map Layer Toggle + Inline Keyboard Province Finder */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#EFE8D8]">
        {/* 3-Way Map Layer Switcher */}
        <div
          role="tablist"
          aria-label="Harita Katmanları"
          className="flex items-center gap-1 bg-slate-100/90 p-0.5 rounded-xl border border-slate-200/80"
        >
          {LAYER_TABS.map((tab) => {
            const active = mapLayer === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={tab.title}
                onClick={() => onChangeMapLayer(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  active
                    ? tab.id === 'physical'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : tab.id === 'climate'
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'bg-slate-800 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                <span aria-hidden="true">{tab.emoji}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Compact Inline Keyboard Province Finder (hidden during unanswered identify_province / map_hunt) */}
        {!isSpoilerHidden && (
          <div className="relative flex-1 min-w-[165px] max-w-[230px]">
            <label htmlFor="quick-province-search" className="sr-only">
              Klavye ile hızlı il seç (Plaka veya il adı yazıp Enter tuşuna bas)
            </label>
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <input
                ref={quickSearchRef}
                id="quick-province-search"
                type="text"
                value={quickQuery}
                onFocus={() => {
                  if (quickBlurTimerRef.current !== null) {
                    window.clearTimeout(quickBlurTimerRef.current);
                    quickBlurTimerRef.current = null;
                  }
                  setQuickFocused(true);
                }}
                onBlur={() => {
                  if (quickBlurTimerRef.current !== null) {
                    window.clearTimeout(quickBlurTimerRef.current);
                  }
                  quickBlurTimerRef.current = window.setTimeout(() => {
                    quickBlurTimerRef.current = null;
                    setQuickFocused(false);
                  }, 160);
                }}
                onChange={(e) => setQuickQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && quickMatches.length > 0) {
                    e.preventDefault();
                    setQuickActiveIdx((prev) => (prev + 1) % quickMatches.length);
                  } else if (e.key === 'ArrowUp' && quickMatches.length > 0) {
                    e.preventDefault();
                    setQuickActiveIdx(
                      (prev) => (prev - 1 + quickMatches.length) % quickMatches.length
                    );
                  } else if (e.key === 'Enter' && quickMatches.length > 0) {
                    e.preventDefault();
                    handleQuickSelectCity(quickMatches[quickActiveIdx] ?? quickMatches[0]);
                  } else if (e.key === 'Escape') {
                    setQuickQuery('');
                    quickSearchRef.current?.blur();
                  }
                }}
                placeholder="İl ara (/)"
                className="w-full pl-8 pr-7 py-1 rounded-xl bg-white border-2 border-slate-200 focus:border-sky-400 text-xs font-bold text-slate-800 placeholder:text-slate-400 transition-colors"
              />
              {quickQuery && (
                <button
                  type="button"
                  aria-label="Aramayı temizle"
                  onClick={() => setQuickQuery('')}
                  className="absolute right-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {quickFocused && quickQuery.trim().length > 0 && (
              <div
                role="listbox"
                aria-label="Eşleşen iller"
                className="absolute right-0 left-0 mt-1 z-30 rounded-2xl bg-white border-2 border-sky-200 shadow-xl overflow-hidden animate-pop-in"
              >
                {quickMatches.length > 0 ? (
                  quickMatches.map((city, idx) => {
                    const rid = city.regionId;
                    const pal = getRegionPalette(rid, a11y.colorblindMode);
                    const isActiveItem = idx === quickActiveIdx;
                    return (
                      <button
                        key={city.plateNumber}
                        type="button"
                        role="option"
                        aria-selected={isActiveItem}
                        onMouseEnter={() => setQuickActiveIdx(idx)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleQuickSelectCity(city);
                        }}
                        className={`w-full px-3 py-2 text-left text-xs font-extrabold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          isActiveItem
                            ? 'bg-sky-50 text-slate-900'
                            : 'bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            style={{ backgroundColor: pal.color, color: pal.contrastText }}
                            className="px-1.5 py-0.5 rounded-md text-[10px] font-black shrink-0"
                          >
                            {formatPlate(city.plateNumber)}
                          </span>
                          <span className="truncate">{city.name}</span>
                        </span>
                        <span className="text-[10px] font-bold text-slate-400 shrink-0">
                          {isActiveItem ? 'Enter ↵' : REGION_MAP[rid].shortName}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className="px-3 py-2 text-xs font-bold text-slate-500">
                    Eşleşen il bulunamadı.
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Physical Layer Sub-Controls: Compact 1-line Dağlar / Göller / Akarsular toggles */}
      {mapLayer === 'physical' && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-emerald-50/75 border border-emerald-200/80 text-[11px] font-extrabold">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-800">
              <input
                type="checkbox"
                checked={showMountains}
                onChange={(e) => setShowMountains(e.target.checked)}
                className="w-3.5 h-3.5 accent-amber-700 rounded cursor-pointer"
              />
              <span>Dağlar ▲ ({physicalLayers.mountains.length})</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-800">
              <input
                type="checkbox"
                checked={showLakes}
                onChange={(e) => setShowLakes(e.target.checked)}
                className="w-3.5 h-3.5 accent-sky-600 rounded cursor-pointer"
              />
              <span>Göller 💧 ({physicalLayers.lakes.length})</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-800">
              <input
                type="checkbox"
                checked={showRivers}
                onChange={(e) => setShowRivers(e.target.checked)}
                className="w-3.5 h-3.5 accent-blue-600 rounded cursor-pointer"
              />
              <span>Akarsular 〰️ ({physicalLayers.rivers.length})</span>
            </label>
          </div>

          <div className="flex items-center gap-2 text-[10px] font-black text-slate-600">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#86EFAC] border border-emerald-400 inline-block" />
              Ova
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#FDE68A] border border-amber-400 inline-block" />
              Plato
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#FDBA74] border border-orange-400 inline-block" />
              Dağlık
            </span>
          </div>
        </div>
      )}

      {/* Strip 2: Compact Single-Row Scrollable Region Pills (or Route Legend in neighbor_route mode) */}
      {isRouteMode && routeState ? (
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-0.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200">
              <span className="w-2 h-2 rounded-full bg-sky-500 inline-block" />
              Buradasın: {routeState.current_name}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
              <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
              İzlenen Rota ({routeState.visited_plates.length})
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
              <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
              Hedef: {routeState.target_name}
            </span>
          </div>
        </div>
      ) : (
        <div
          role="group"
          aria-label="Bölge Filtresi"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5 custom-scroll"
        >
          <button
            type="button"
            onClick={() => onSelectRegion('all')}
            title="Tüm Türkiye (81 İl)"
            className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-extrabold transition-all cursor-pointer border-2 whitespace-nowrap ${
              selectedRegion === 'all'
                ? 'bg-slate-800 text-white border-slate-800 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            🗺️ Tümü
          </button>

          {REGIONS.map((region) => {
            const isActive = selectedRegion === region.id;
            const palette = getRegionPalette(region.id, a11y.colorblindMode);
            return (
              <button
                key={region.id}
                type="button"
                onClick={() => onSelectRegion(region.id)}
                title={region.name}
                style={{
                  backgroundColor: isActive ? palette.color : '#FFFFFF',
                  borderColor: isActive ? palette.stroke : `${palette.color}66`,
                  color: isActive ? palette.contrastText : palette.badgeText,
                }}
                className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-extrabold transition-all cursor-pointer border-2 flex items-center gap-1 whitespace-nowrap ${
                  isActive ? 'shadow-xs scale-[1.02]' : 'hover:scale-[1.02]'
                }`}
              >
                <span aria-hidden="true">{region.emoji}</span>
                <span>{COMPACT_REGION_LABELS[region.id]}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Interactive SVG Map Stage */}
      <div
        ref={containerRef}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerCancel}
        onMouseLeave={handleMouseLeave}
        className={`relative w-full rounded-2xl overflow-hidden border-2 border-sky-100 bg-gradient-to-b from-[#EAF6FF] via-[#F2FAFF] to-[#E6F4FE] select-none ${
          isZoomed ? (isDragging ? 'cursor-grabbing touch-none' : 'cursor-grab touch-none') : ''
        }`}
      >
        {/* Floating Zoom & Reset Controls (Top-Right Corner) */}
        <div
          className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1 rounded-2xl bg-white/92 backdrop-blur-sm border-2 border-sky-200/90 px-1.5 py-1 shadow-md"
          role="group"
          aria-label="Harita Yakınlaştırma Kontrolleri"
        >
          <span
            className="px-2 py-0.5 rounded-xl bg-sky-50 border border-sky-200 text-[11px] font-black text-sky-900 tabular-nums"
            title="Mevcut harita yakınlaştırma oranı"
          >
            {zoomPercent}%
          </span>
          <button
            type="button"
            onClick={() => handleZoomBy(1.35)}
            disabled={zoomFactor >= MAX_ZOOM - 0.05}
            aria-label="Haritayı yakınlaştır"
            title="Yakınlaştır (+)"
            className="btn-3d-sm w-10 h-10 min-w-[40px] min-h-[40px] rounded-xl bg-white hover:bg-sky-50 border border-slate-300 text-slate-800 flex items-center justify-center cursor-pointer disabled:opacity-40"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleZoomBy(1 / 1.35)}
            disabled={!isZoomed}
            aria-label="Haritayı uzaklaştır"
            title="Uzaklaştır (−)"
            className="btn-3d-sm w-10 h-10 min-w-[40px] min-h-[40px] rounded-xl bg-white hover:bg-sky-50 border border-slate-300 text-slate-800 flex items-center justify-center cursor-pointer disabled:opacity-40"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              handleResetZoom();
              if (selectedRegion !== 'all') onSelectRegion('all');
            }}
            disabled={!isZoomed && selectedRegion === 'all'}
            aria-label="Harita görünümünü sıfırla"
            title="Tüm Türkiye'ye Sıfırla (↺)"
            className={`btn-3d-sm min-h-[40px] min-w-[40px] px-3 rounded-xl border text-xs font-black flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
              isZoomed || selectedRegion !== 'all'
                ? 'bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-950'
                : 'bg-slate-50 border-slate-200 text-slate-500'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sıfırla</span>
          </button>
        </div>

        {/* Panning Hint Badge when Zoomed In */}
        {isZoomed && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-2.5 left-2.5 z-10 hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/75 text-white text-[10px] font-extrabold backdrop-blur-xs"
          >
            ✋ Sürükleyerek gezinebilirsin
          </div>
        )}

        {/* Subtle Sea Labels */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 text-[10px] sm:text-xs font-extrabold tracking-[0.25em] text-sky-600/45 uppercase"
        >
          Karadeniz
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2.5 left-[42%] text-[10px] sm:text-xs font-extrabold tracking-[0.25em] text-sky-600/45 uppercase"
        >
          Akdeniz
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none hidden sm:block absolute top-[54%] left-2.5 -rotate-90 text-[10px] font-extrabold tracking-[0.22em] text-sky-600/45 uppercase"
        >
          Ege Denizi
        </span>

        {/* Decorative Compass Rose */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-white/75 backdrop-blur-xs px-2.5 py-1 border border-sky-200/70 text-[11px] font-bold text-sky-800/75"
        >
          <Compass className="w-3.5 h-3.5 text-amber-500" />
          <span>
            {mapLayer === 'physical'
              ? 'Fiziki Harita'
              : mapLayer === 'climate'
                ? '7 İklim & Tarım'
                : '81 İl • 7 Bölge'}
          </span>
        </div>

        {/* SVG Turkey Map (Dynamic ViewBox Zoom & Pan) */}
        <svg
          ref={svgRef}
          viewBox={`${settledViewBox.x.toFixed(2)} ${settledViewBox.y.toFixed(2)} ${settledViewBox.w.toFixed(2)} ${settledViewBox.h.toFixed(2)}`}
          className="w-full h-auto block drop-shadow-[0_6px_14px_rgba(14,116,144,0.12)]"
          role="group"
          aria-label="Türkiye 81 İl Haritası"
        >
          <style>{`
            .kh-province-path {
              fill: var(--kh-fill);
              stroke-width: var(--kh-sw);
              transition: fill 150ms ease, opacity 150ms ease;
            }
            .kh-province-path:hover,
            .kh-province-path:focus-visible {
              fill: var(--kh-hover-fill);
              stroke-width: var(--kh-hover-sw);
            }
          `}</style>

          {/* 81 Province SVG Paths (Memoized + Delegated Events) */}
          <ProvincePathsLayer
            mode={mode}
            selectedRegion={selectedRegion}
            selectedPlate={selectedPlate}
            targetPlate={targetPlate}
            questionAnswered={questionAnswered}
            exploredSet={exploredSet}
            isRouteMode={isRouteMode}
            routeState={routeState}
            routeVisitedSet={routeVisitedSet}
            routeHintPlate={routeHintPlate}
            isMapHuntMode={isMapHuntMode}
            mapHuntState={mapHuntState}
            mapHuntGuessByPlate={mapHuntGuessByPlate}
            mapLayer={mapLayer}
            elevationPalette={physicalLayers.elevation_palette}
            colorblindMode={a11y.colorblindMode}
            isSpoilerHidden={isSpoilerHidden}
            onProvinceTap={handleProvinceTap}
            onProvinceActivate={onProvinceClick}
            onHoverProvince={handleHoverProvince}
            onFocusProvince={handleFocusProvince}
            onHoverClear={handleHoverClear}
          />

          {/* Explored Golden Star Dots (in Explore Mode & Political Layer) */}
          {mode === 'explore' && mapLayer === 'political' && (
            <g className="pointer-events-none">
              {ENRICHED_CITIES.map((city) => {
                if (!exploredSet.has(city.plateNumber) || !city.centroid) return null;
                if (selectedRegion !== 'all' && selectedRegion !== city.regionId) return null;
                return (
                  <g
                    key={`star-${city.plateNumber}`}
                    transform={`translate(${city.centroid.x}, ${city.centroid.y})`}
                  >
                    <circle r="4.8" fill="#FEF08A" stroke="#D97706" strokeWidth="1.4" />
                    <circle r="2" fill="#F59E0B" />
                  </g>
                );
              })}
            </g>
          )}

          {/* ==================== FAZ 4: PHYSICAL LAYER OVERLAYS (SB.4.3.5) ==================== */}
          {mapLayer === 'physical' && (
            <g aria-label="Fiziki Harita Yer Şekilleri">
              {/* Rivers 〰️ */}
              {showRivers &&
                physicalLayers.rivers.map((river) => {
                  const pathD = buildSmoothRiverPath(river.points);
                  const isActive =
                    selectedFeature?.kind === 'river' && selectedFeature.data.id === river.id;
                  return (
                    <g
                      key={river.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Akarsu: ${river.name}, ${formatNumberTr(river.length_km)} kilometre`}
                      className="cursor-pointer group"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectFeature({ kind: 'river', data: river });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectFeature({ kind: 'river', data: river });
                        }
                      }}
                    >
                      {/* Wide invisible click hitbox */}
                      <path d={pathD} fill="none" stroke="transparent" strokeWidth="16" />
                      {/* White halo */}
                      <path
                        d={pathD}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth={isActive ? '8' : '6'}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.85"
                      />
                      {/* River blue curve */}
                      <path
                        d={pathD}
                        fill="none"
                        stroke={isActive ? '#0369A1' : '#0284C7'}
                        strokeWidth={isActive ? '4.5' : '3.2'}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={isActive ? undefined : '10 4'}
                      />
                      {/* River label pill */}
                      <g transform={`translate(${river.label_x}, ${river.label_y})`}>
                        <rect
                          x="-44"
                          y="-10"
                          width="88"
                          height="19"
                          rx="9.5"
                          fill={isActive ? '#0369A1' : '#E0F2FE'}
                          stroke={isActive ? '#FFFFFF' : '#0284C7'}
                          strokeWidth="1.5"
                        />
                        <text
                          textAnchor="middle"
                          y="3"
                          fill={isActive ? '#FFFFFF' : '#0C4A6E'}
                          fontSize="9.5"
                          fontWeight="900"
                        >
                          〰️ {river.name}
                        </text>
                      </g>
                    </g>
                  );
                })}

              {/* Lakes 💧 */}
              {showLakes &&
                physicalLayers.lakes.map((lake) => {
                  const isActive =
                    selectedFeature?.kind === 'lake' && selectedFeature.data.id === lake.id;
                  return (
                    <g
                      key={lake.id}
                      transform={`translate(${lake.x}, ${lake.y})`}
                      role="button"
                      tabIndex={0}
                      aria-label={`Göl: ${lake.name}, ${formatNumberTr(lake.area_km2)} kilometrekare`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectFeature({ kind: 'lake', data: lake });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectFeature({ kind: 'lake', data: lake });
                        }
                      }}
                    >
                      <circle
                        r={isActive ? 14 : 11}
                        fill={isActive ? '#0284C7' : '#38BDF8'}
                        stroke="#FFFFFF"
                        strokeWidth="2.5"
                      />
                      {/* Water Droplet Icon */}
                      <path
                        d="M0 -6.5 C3.5 -1.5, 5.5 1.5, 5.5 3.5 A5.5 5.5 0 0 1 -5.5 3.5 C-5.5 1.5, -3.5 -1.5, 0 -6.5 Z"
                        fill="#FFFFFF"
                      />
                      <g transform="translate(0, 19)">
                        <rect
                          x="-38"
                          y="-8"
                          width="76"
                          height="16"
                          rx="8"
                          fill={isActive ? '#0C4A6E' : 'rgba(255,255,255,0.92)'}
                          stroke="#0284C7"
                          strokeWidth="1.2"
                        />
                        <text
                          textAnchor="middle"
                          y="3"
                          fill={isActive ? '#FFFFFF' : '#0369A1'}
                          fontSize="9"
                          fontWeight="900"
                        >
                          {lake.name}
                        </text>
                      </g>
                    </g>
                  );
                })}

              {/* Mountains ▲ */}
              {showMountains &&
                physicalLayers.mountains.map((mtn) => {
                  const isActive =
                    selectedFeature?.kind === 'mountain' && selectedFeature.data.id === mtn.id;
                  return (
                    <g
                      key={mtn.id}
                      transform={`translate(${mtn.x}, ${mtn.y})`}
                      role="button"
                      tabIndex={0}
                      aria-label={`Dağ: ${mtn.name}, ${formatNumberTr(mtn.elevation_m)} metre`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectFeature({ kind: 'mountain', data: mtn });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectFeature({ kind: 'mountain', data: mtn });
                        }
                      }}
                    >
                      {/* Snow-capped Mountain Peak Triangle */}
                      <polygon
                        points={isActive ? '0,-16 16,12 -16,12' : '0,-13 13,10 -13,10'}
                        fill={isActive ? '#9A3412' : '#78350F'}
                        stroke="#FFFFFF"
                        strokeWidth="2.2"
                        strokeLinejoin="round"
                      />
                      {/* Snow cap */}
                      <polygon
                        points={isActive ? '0,-14 6,-3 2,-5 0,-2 -2,-5 -6,-3' : '0,-11.5 5,-2.5 1.5,-4 0,-2 -1.5,-4 -5,-2.5'}
                        fill="#FFFFFF"
                      />
                      {/* Mountain Name Pill */}
                      <g transform="translate(0, -22)">
                        <rect
                          x="-44"
                          y="-9"
                          width="88"
                          height="17"
                          rx="8.5"
                          fill={isActive ? '#7C2D12' : 'rgba(255,251,235,0.95)'}
                          stroke={isActive ? '#FFFFFF' : '#B45309'}
                          strokeWidth="1.3"
                        />
                        <text
                          textAnchor="middle"
                          y="2.8"
                          fill={isActive ? '#FFFFFF' : '#78350F'}
                          fontSize="9.2"
                          fontWeight="900"
                        >
                          ▲ {mtn.name}
                        </text>
                      </g>
                    </g>
                  );
                })}
            </g>
          )}

          {/* ==================== FAZ 4: CLIMATE & CROPS LAYER OVERLAY ==================== */}
          {mapLayer === 'climate' && (
            <g aria-label="Türkiye 7 Bölge İklim ve Tarım Etiketleri">
              {physicalLayers.climate_zones.map((zone) => {
                const isActive =
                  selectedFeature?.kind === 'climate' &&
                  selectedFeature.data.region_id === zone.region_id;
                const pal = getRegionPalette(zone.region_id, a11y.colorblindMode);
                const shortTitle = zone.region_name.replace(' İklimi', '');
                const topCrops = zone.crops.slice(0, 2).join(' • ');

                return (
                  <g
                    key={zone.region_id}
                    transform={`translate(${zone.x}, ${zone.y})`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${zone.region_name}: ${zone.crops.join(', ')}`}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectFeature({ kind: 'climate', data: zone });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectFeature({ kind: 'climate', data: zone });
                      }
                    }}
                  >
                    <rect
                      x="-74"
                      y="-22"
                      width="148"
                      height="42"
                      rx="14"
                      fill={isActive ? pal.color : 'rgba(255,255,255,0.96)'}
                      stroke={isActive ? '#0F172A' : pal.stroke}
                      strokeWidth={isActive ? '2.6' : '2'}
                    />
                    <text
                      textAnchor="middle"
                      y="-5"
                      fill={isActive ? pal.contrastText : '#0F172A'}
                      fontSize="10.5"
                      fontWeight="900"
                    >
                      {zone.emoji} {shortTitle}
                    </text>
                    <text
                      textAnchor="middle"
                      y="11"
                      fill={isActive ? pal.contrastText : pal.badgeText}
                      fontSize="9.2"
                      fontWeight="800"
                    >
                      {topCrops}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Quiz Target Animated Golden Beacon */}
          {targetCity?.centroid && (
            <g
              className="pointer-events-none"
              transform={`translate(${targetCity.centroid.x}, ${targetCity.centroid.y})`}
            >
              <circle
                r="14"
                fill="none"
                stroke={questionAnswered ? '#10B981' : '#F59E0B'}
                strokeWidth="3.5"
                className="animate-beacon-ring"
              />
              <circle r="10" fill="none" stroke="#FFFFFF" strokeWidth="2.5" opacity="0.9" />
              <circle
                r="7.5"
                fill={questionAnswered ? '#10B981' : '#F59E0B'}
                stroke="#FFFFFF"
                strokeWidth="2.4"
              />
              <circle r="2.6" fill="#FFFFFF" />
            </g>
          )}

          {/* ==================== FAZ 2: KOMŞU İL ROTASI SVG OVERLAY ==================== */}
          {isRouteMode && routeState && (
            <g className="pointer-events-none">
              {routeTrailPoints.length > 1 && (
                <>
                  <polyline
                    points={polylinePointsAttr}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.85"
                  />
                  <polyline
                    points={polylinePointsAttr}
                    fill="none"
                    stroke="#059669"
                    strokeWidth="3.8"
                    strokeDasharray="8 6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              )}

              {routeTrailPoints.map((pt) => {
                const isCurrent = pt.plate === routeState.current_plate;
                const isTarget = pt.plate === routeState.target_plate;
                if (isCurrent || isTarget) return null;
                return (
                  <g
                    key={`step-${pt.plate}-${pt.stepNumber}`}
                    transform={`translate(${pt.x}, ${pt.y})`}
                  >
                    <circle r="10.5" fill="#059669" stroke="#FFFFFF" strokeWidth="2.2" />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#FFFFFF"
                      fontSize="11"
                      fontWeight="900"
                    >
                      {pt.stepNumber}
                    </text>
                  </g>
                );
              })}

              {routeHintCity?.centroid && (
                <g transform={`translate(${routeHintCity.centroid.x}, ${routeHintCity.centroid.y})`}>
                  <circle
                    r="16"
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth="3.5"
                    className="animate-beacon-ring"
                  />
                  <circle r="9" fill="#FEF08A" stroke="#D97706" strokeWidth="2.2" />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#92400E"
                    fontSize="11"
                    fontWeight="900"
                  >
                    ?
                  </text>
                </g>
              )}

              {routeCurrentCity?.centroid && !routeState.completed && (
                <g
                  transform={`translate(${routeCurrentCity.centroid.x}, ${routeCurrentCity.centroid.y})`}
                >
                  <circle
                    r="16"
                    fill="none"
                    stroke="#0EA5E9"
                    strokeWidth="3.5"
                    className="animate-beacon-ring"
                  />
                  <circle r="11" fill="#0284C7" stroke="#FFFFFF" strokeWidth="2.6" />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#FFFFFF"
                    fontSize="11"
                    fontWeight="900"
                  >
                    {routeState.visited_plates.length}
                  </text>
                  <g transform="translate(0, -24)">
                    <rect
                      x="-36"
                      y="-11"
                      width="72"
                      height="20"
                      rx="10"
                      fill="#0369A1"
                      stroke="#FFFFFF"
                      strokeWidth="1.8"
                    />
                    <text
                      textAnchor="middle"
                      y="3"
                      fill="#FFFFFF"
                      fontSize="10.5"
                      fontWeight="900"
                    >
                      Buradasın!
                    </text>
                  </g>
                </g>
              )}

              {routeTargetCity?.centroid && (
                <g
                  transform={`translate(${routeTargetCity.centroid.x}, ${routeTargetCity.centroid.y})`}
                >
                  <circle
                    r="17"
                    fill="none"
                    stroke={routeState.completed ? '#10B981' : '#F59E0B'}
                    strokeWidth="3.8"
                    className="animate-beacon-ring"
                  />
                  <circle
                    r="11.5"
                    fill={routeState.completed ? '#10B981' : '#F59E0B'}
                    stroke="#FFFFFF"
                    strokeWidth="2.6"
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#FFFFFF"
                    fontSize="12"
                    fontWeight="900"
                  >
                    ★
                  </text>
                  <g transform="translate(0, -25)">
                    <rect
                      x="-31"
                      y="-11"
                      width="62"
                      height="20"
                      rx="10"
                      fill={routeState.completed ? '#059669' : '#B45309'}
                      stroke="#FFFFFF"
                      strokeWidth="1.8"
                    />
                    <text
                      textAnchor="middle"
                      y="3"
                      fill="#FFFFFF"
                      fontSize="10.5"
                      fontWeight="900"
                    >
                      {routeState.completed ? 'Ulaştın!' : 'Hedef!'}
                    </text>
                  </g>
                </g>
              )}
            </g>
          )}
          {/* ==================== v1.1.0: HARİTADA BUL (MAP HUNT) RADAR OVERLAY ==================== */}
          {isMapHuntMode && mapHuntState && (() => {
            const targetHuntCity = CITY_BY_PLATE.get(mapHuntState.target_plate);
            const latestWrongGuess =
              !mapHuntState.completed && mapHuntState.guesses.length > 0
                ? mapHuntState.guesses[mapHuntState.guesses.length - 1]
                : null;
            const latestGuessCity = latestWrongGuess
              ? CITY_BY_PLATE.get(latestWrongGuess.plate)
              : null;

            // Compute directional radar vector (~68 SVG units) from latest guess toward target
            let radarEnd: { x: number; y: number; angleDeg: number } | null = null;
            if (
              latestWrongGuess &&
              latestWrongGuess.warmth !== 'exact' &&
              latestGuessCity?.centroid &&
              targetHuntCity?.centroid
            ) {
              const rawDx = targetHuntCity.centroid.x - latestGuessCity.centroid.x;
              const rawDy = targetHuntCity.centroid.y - latestGuessCity.centroid.y;
              const dist = Math.hypot(rawDx, rawDy) || 1;
              const arrowLen = Math.min(72, Math.max(42, dist * 0.42));
              radarEnd = {
                x: latestGuessCity.centroid.x + (rawDx / dist) * arrowLen,
                y: latestGuessCity.centroid.y + (rawDy / dist) * arrowLen,
                angleDeg: (Math.atan2(rawDy, rawDx) * 180) / Math.PI,
              };
            }

            return (
              <g className="pointer-events-none" aria-label="İl Avı Radar Katmanı">
                {/* Warmth pins on guessed provinces */}
                {mapHuntState.guesses.map((g, idx) => {
                  if (g.warmth === 'exact') return null;
                  const gCity = CITY_BY_PLATE.get(g.plate);
                  if (!gCity?.centroid) return null;
                  const pinFill =
                    g.warmth === 'very_hot'
                      ? '#EA580C'
                      : g.warmth === 'warm'
                        ? '#D97706'
                        : '#0284C7';
                  const emoji =
                    g.warmth === 'very_hot' ? '🔥' : g.warmth === 'warm' ? '🌤' : '❄';
                  return (
                    <g
                      key={`mh-guess-${g.plate}-${idx}`}
                      transform={`translate(${gCity.centroid.x}, ${gCity.centroid.y})`}
                    >
                      <circle r="10" fill={pinFill} stroke="#FFFFFF" strokeWidth="2.2" />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize="10"
                        fill="#FFFFFF"
                      >
                        {emoji}
                      </text>
                    </g>
                  );
                })}

                {/* Crisp Animated Dashed Radar Arrow from Latest Guess */}
                {latestWrongGuess && latestGuessCity?.centroid && radarEnd && (
                  <g>
                    <line
                      x1={latestGuessCity.centroid.x}
                      y1={latestGuessCity.centroid.y}
                      x2={radarEnd.x}
                      y2={radarEnd.y}
                      stroke="#FFFFFF"
                      strokeWidth="6.5"
                      strokeLinecap="round"
                      opacity="0.9"
                    />
                    <line
                      x1={latestGuessCity.centroid.x}
                      y1={latestGuessCity.centroid.y}
                      x2={radarEnd.x}
                      y2={radarEnd.y}
                      stroke={
                        latestWrongGuess.warmth === 'very_hot'
                          ? '#EA580C'
                          : latestWrongGuess.warmth === 'warm'
                            ? '#D97706'
                            : '#0284C7'
                      }
                      strokeWidth="3.5"
                      strokeDasharray="7 5"
                      strokeLinecap="round"
                      className="animate-radar-dash"
                    />
                    {/* Directional Arrowhead */}
                    <g
                      transform={`translate(${radarEnd.x}, ${radarEnd.y}) rotate(${radarEnd.angleDeg})`}
                    >
                      <polygon
                        points="8,0 -6,-6.5 -3.5,0 -6,6.5"
                        fill={
                          latestWrongGuess.warmth === 'very_hot'
                            ? '#EA580C'
                            : latestWrongGuess.warmth === 'warm'
                              ? '#D97706'
                              : '#0284C7'
                        }
                        stroke="#FFFFFF"
                        strokeWidth="1.6"
                        strokeLinejoin="round"
                      />
                    </g>
                    {/* Floating Compass Pill near arrowhead */}
                    <g transform={`translate(${radarEnd.x}, ${radarEnd.y - 18})`}>
                      <rect
                        x="-42"
                        y="-10"
                        width="84"
                        height="19"
                        rx="9.5"
                        fill="#0F172A"
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                      <text
                        textAnchor="middle"
                        y="3"
                        fill="#FDE047"
                        fontSize="9.5"
                        fontWeight="900"
                      >
                        🧭 {latestWrongGuess.direction}
                      </text>
                    </g>
                  </g>
                )}

                {/* Celebratory Target Beacon when Found or Completed */}
                {mapHuntState.completed && targetHuntCity?.centroid && (
                  <g
                    transform={`translate(${targetHuntCity.centroid.x}, ${targetHuntCity.centroid.y})`}
                  >
                    <circle
                      r="18"
                      fill="none"
                      stroke={mapHuntState.found ? '#10B981' : '#F59E0B'}
                      strokeWidth="4"
                      className="animate-beacon-ring"
                    />
                    <circle
                      r="12"
                      fill={mapHuntState.found ? '#10B981' : '#F59E0B'}
                      stroke="#FFFFFF"
                      strokeWidth="2.6"
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#FFFFFF"
                      fontSize="12"
                      fontWeight="900"
                    >
                      ★
                    </text>
                    <g transform="translate(0, -26)">
                      <rect
                        x="-48"
                        y="-11"
                        width="96"
                        height="21"
                        rx="10.5"
                        fill={mapHuntState.found ? '#059669' : '#B45309'}
                        stroke="#FFFFFF"
                        strokeWidth="1.8"
                      />
                      <text
                        textAnchor="middle"
                        y="3.2"
                        fill="#FFFFFF"
                        fontSize="10.5"
                        fontWeight="900"
                      >
                        🎯 {mapHuntState.target_name}
                      </text>
                    </g>
                  </g>
                )}
              </g>
            );
          })()}
        </svg>

        {/* Inline Floating MEB SB.4.3.5 Physical / Climate Feature Card */}
        {selectedFeature && selectedFeatureKey && (
          <div
            role="region"
            aria-live="polite"
            aria-label="Seçilen harita özelliği bilgisi"
            className="absolute bottom-2.5 left-2.5 right-2.5 z-20 animate-pop-in"
          >
            <div className="rounded-2xl bg-white/95 backdrop-blur-md border-2 border-sky-300 shadow-2xl p-3 sm:p-3.5 flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="text-base" aria-hidden="true">
                    {selectedFeature.kind === 'mountain'
                      ? '🏔️'
                      : selectedFeature.kind === 'lake'
                        ? '💧'
                        : selectedFeature.kind === 'river'
                          ? '〰️'
                          : selectedFeature.data.emoji}
                  </span>
                  <h3 className="text-sm sm:text-base font-black text-slate-800 leading-tight">
                    {selectedFeature.kind === 'climate'
                      ? selectedFeature.data.region_name
                      : selectedFeature.data.name}
                  </h3>

                  {selectedFeature.kind === 'mountain' && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-black">
                      ▲ {formatNumberTr(selectedFeature.data.elevation_m)} m
                    </span>
                  )}
                  {selectedFeature.kind === 'lake' && (
                    <span className="px-2 py-0.5 rounded-full bg-sky-100 border border-sky-300 text-sky-900 text-[11px] font-black">
                      💧 {formatNumberTr(selectedFeature.data.area_km2)} km²
                    </span>
                  )}
                  {selectedFeature.kind === 'river' && (
                    <span className="px-2 py-0.5 rounded-full bg-blue-100 border border-blue-300 text-blue-900 text-[11px] font-black">
                      〰️ {formatNumberTr(selectedFeature.data.length_km)} km
                    </span>
                  )}

                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-black">
                    {selectedFeature.kind === 'climate' ? 'İklim & Tarım' : 'Yer Şekilleri'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {ttsAvailable && (
                    <button
                      type="button"
                      onClick={() => speakFeature(selectedFeature, selectedFeatureKey)}
                      className={`inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-black border-2 transition-colors cursor-pointer ${
                        speakingFeatureId === selectedFeatureKey
                          ? ttsPhase === 'loading'
                            ? 'bg-amber-100 border-amber-400 text-amber-950'
                            : 'bg-rose-500 border-rose-600 text-white'
                          : 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-900'
                      }`}
                    >
                      {speakingFeatureId === selectedFeatureKey ? (
                        ttsPhase === 'loading' ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Hazırlanıyor...</span>
                          </>
                        ) : (
                          <>
                            <Square className="w-3 h-3 fill-white" />
                            <span>Durdur</span>
                          </>
                        )
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>🔊 Dinle</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label="Özellik kartını kapat"
                    onClick={() => {
                      if (speakingFeatureId === selectedFeatureKey) stopSpeaking();
                      setSelectedFeature(null);
                    }}
                    className="w-10 h-10 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {selectedFeature.kind === 'climate' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-extrabold text-slate-700 mr-1">
                    {selectedFeature.data.climate_summary}
                  </span>
                  {selectedFeature.data.crops.map((crop) => (
                    <span
                      key={crop}
                      className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-black"
                    >
                      🌾 {crop}
                    </span>
                  ))}
                </div>
              )}

              <p className="text-xs sm:text-sm font-bold text-slate-700 leading-snug">
                {selectedFeature.data.fact}
              </p>
            </div>
          </div>
        )}

        {/* Floating Hover Tooltip (isolated & DOM-ref positioned for 60fps zero-re-render hover) */}
        <MapHoverTooltip
          ref={tooltipHandleRef}
          isSpoilerHidden={isSpoilerHidden}
          isMapHuntActive={isMapHuntActive}
          mapHuntGuessByPlate={mapHuntGuessByPlate}
          colorblindMode={a11y.colorblindMode}
          exploredSet={exploredSet}
          mapLayer={mapLayer}
          elevationPalette={physicalLayers.elevation_palette}
        />
      </div>

      {/* Bottom Map Helper Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs sm:text-sm text-slate-600 font-bold">
        <div className="flex items-center gap-2">
          {mode === 'neighbor_route' ? (
            <RouteIcon className="w-4 h-4 text-indigo-500 shrink-0" />
          ) : mode === 'map_hunt' ? (
            <Target className="w-4 h-4 text-pink-500 shrink-0" />
          ) : mode === 'explore' ? (
            <MapPin className="w-4 h-4 text-sky-500 shrink-0" />
          ) : (
            <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
          )}
          <span>{mapHintBanner}</span>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-amber-600 inline-block" />
            Keşfedilen: <strong className="text-slate-700">{exploredPlates.length}/81</strong>
          </span>
        </div>
      </div>
    </section>
  );
});

TurkeyMap.displayName = 'TurkeyMap';
