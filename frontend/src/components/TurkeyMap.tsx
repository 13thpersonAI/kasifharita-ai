import React, { useMemo, useRef, useState } from 'react';
import { cities } from 'turkey-map-react/data';
import { Compass, MapPin, Route as RouteIcon, Sparkles } from 'lucide-react';
import {
  type GameMode,
  type QuestionItem,
  type RegionId,
  REGION_MAP,
  REGIONS,
  type RouteState,
  normalizeRegionId,
} from '../types/game';

type CityType = (typeof cities)[number];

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
  onProvinceClick: (plate: number) => void;
}

interface TooltipState {
  city: CityType;
  x: number;
  y: number;
}

const CITY_BY_PLATE = new Map<number, CityType>(cities.map((c) => [c.plateNumber, c]));

export const TurkeyMap: React.FC<TurkeyMapProps> = ({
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
  onProvinceClick,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoveredPlate, setHoveredPlate] = useState<number | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const exploredSet = useMemo(() => new Set(exploredPlates), [exploredPlates]);

  const isRouteMode = mode === 'neighbor_route' && Boolean(routeState);
  const routeVisitedSet = useMemo(
    () => new Set(routeState?.visited_plates ?? []),
    [routeState?.visited_plates]
  );

  // Hide province names on hover during unanswered identify_province questions to prevent spoilers!
  const isSpoilerHidden =
    !isRouteMode &&
    !questionAnswered &&
    (mode === 'identify_province' || activeQuestion?.mode === 'identify_province');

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

  const handleMouseMove = (city: CityType, e: React.MouseEvent<SVGPathElement>) => {
    setHoveredPlate(city.plateNumber);
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const rawX = e.clientX - rect.left;
    const rawY = e.clientY - rect.top;
    const x = Math.min(Math.max(rawX, 90), rect.width - 90);
    const y = Math.max(rawY - 14, 52);
    setTooltip({ city, x, y });
  };

  const handleMouseLeave = () => {
    setHoveredPlate(null);
    setTooltip(null);
  };

  const getCityFill = (city: CityType, regionId: RegionId): string => {
    const meta = REGION_MAP[regionId];
    const plate = city.plateNumber;
    const isHovered = hoveredPlate === plate;

    if (isRouteMode && routeState) {
      if (plate === routeState.target_plate) {
        return routeState.completed ? '#10B981' : '#F59E0B';
      }
      if (plate === routeState.current_plate) {
        return '#0EA5E9';
      }
      if (routeHintPlate === plate && !routeState.completed) {
        return '#FBBF24';
      }
      if (routeVisitedSet.has(plate)) {
        return '#34D399';
      }
      if (isHovered) {
        return meta.hoverFill;
      }
      return meta.softFill;
    }

    const isTarget = targetPlate === plate;
    const isSelected = selectedPlate === plate;
    const isExplored = exploredSet.has(plate);

    if (isTarget) {
      return questionAnswered ? '#10B981' : '#F59E0B';
    }
    if (isSelected && mode === 'explore') {
      return meta.hoverFill;
    }
    if (isHovered) {
      return meta.hoverFill;
    }
    if (isExplored) {
      return meta.exploredFill;
    }
    return meta.softFill;
  };

  const formatPlate = (n: number) => String(n).padStart(2, '0');

  const mapHintBanner = (() => {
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
    if (mode === 'select_true_feature' || mode === 'select_false_feature') {
      return 'Haritada istediğin herhangi bir ile tıklayarak o il hakkında hemen soru oluşturabilirsin!';
    }
    return 'YZ Akıllı Karma aktif — haritadan bir ile tıklayabilir veya YZ önerisiyle ilerleyebilirsin!';
  })();

  const polylinePointsAttr = routeTrailPoints.map((pt) => `${pt.x},${pt.y}`).join(' ');

  return (
    <section
      aria-label="Türkiye 81 İl Etkileşimli Haritası"
      className="atlas-card rounded-3xl p-4 sm:p-5 flex flex-col gap-3.5"
    >
      {/* Region Filter Chips (hidden or subdued hint in neighbor_route mode? Keep available in non-route modes; show route legend in route mode!) */}
      {isRouteMode && routeState ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-100 text-sky-800 border border-sky-200">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-500 inline-block" />
              Buradasın: {routeState.current_name}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              İzlenen Rota ({routeState.visited_plates.length})
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
              Hedef: {routeState.target_name}
            </span>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => onSelectRegion('all')}
            className={`px-3 py-1.5 rounded-full text-xs sm:text-sm font-extrabold transition-all cursor-pointer border-2 ${
              selectedRegion === 'all'
                ? 'bg-slate-800 text-white border-slate-800 shadow-sm scale-[1.02]'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            🗺️ Tüm Türkiye
          </button>

          {REGIONS.map((region) => {
            const isActive = selectedRegion === region.id;
            return (
              <button
                key={region.id}
                type="button"
                onClick={() => onSelectRegion(region.id)}
                style={{
                  backgroundColor: isActive ? region.color : '#FFFFFF',
                  borderColor: isActive ? region.color : `${region.color}55`,
                  color: isActive ? '#FFFFFF' : region.badgeText,
                }}
                className={`px-2.5 sm:px-3 py-1.5 rounded-full text-xs sm:text-sm font-extrabold transition-all cursor-pointer border-2 flex items-center gap-1 ${
                  isActive ? 'shadow-sm scale-[1.03]' : 'hover:scale-[1.02]'
                }`}
              >
                <span aria-hidden="true">{region.emoji}</span>
                <span>{region.shortName}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Interactive SVG Map Stage */}
      <div
        ref={containerRef}
        onMouseLeave={handleMouseLeave}
        className="relative w-full rounded-2xl overflow-hidden border-2 border-sky-100 bg-gradient-to-b from-[#EAF6FF] via-[#F2FAFF] to-[#E6F4FE] select-none"
      >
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
          <span>81 İl • 7 Bölge</span>
        </div>

        {/* SVG Turkey Map */}
        <svg
          viewBox="0 80 1050 585"
          className="w-full h-auto block drop-shadow-[0_6px_14px_rgba(14,116,144,0.12)]"
          role="group"
          aria-label="Türkiye 81 İl Haritası"
        >
          <defs>
            <filter id="target-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow
                dx="0"
                dy="0"
                stdDeviation="4.5"
                floodColor="#F59E0B"
                floodOpacity="0.85"
              />
            </filter>
            <filter id="route-emerald-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow
                dx="0"
                dy="0"
                stdDeviation="4"
                floodColor="#10B981"
                floodOpacity="0.7"
              />
            </filter>
            <filter id="route-sky-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow
                dx="0"
                dy="0"
                stdDeviation="4.5"
                floodColor="#0EA5E9"
                floodOpacity="0.85"
              />
            </filter>
          </defs>

          <g>
            {cities.map((city) => {
              const regionId = normalizeRegionId(city.region);
              const meta = REGION_MAP[regionId];
              const plate = city.plateNumber;
              const isDimmed = !isRouteMode && selectedRegion !== 'all' && selectedRegion !== regionId;
              const isQuizTarget = !isRouteMode && targetPlate === plate;
              const isRouteTarget = isRouteMode && routeState?.target_plate === plate;
              const isRouteCurrent = isRouteMode && routeState?.current_plate === plate;
              const isRouteVisited = isRouteMode && routeVisitedSet.has(plate);
              const isRouteHint =
                isRouteMode && !routeState?.completed && routeHintPlate === plate;
              const isHovered = hoveredPlate === plate;
              const isSelected = !isRouteMode && selectedPlate === plate;

              const fill = getCityFill(city, regionId);

              let pathFilter: string | undefined;
              if (isQuizTarget || isRouteTarget || isRouteHint) {
                pathFilter = 'url(#target-glow)';
              } else if (isRouteCurrent) {
                pathFilter = 'url(#route-sky-glow)';
              } else if (isRouteVisited) {
                pathFilter = 'url(#route-emerald-glow)';
              }

              const strokeWidth =
                isQuizTarget || isRouteTarget || isRouteCurrent || isRouteHint
                  ? 2.5
                  : isHovered || isSelected || isRouteVisited
                    ? 2
                    : 1.15;

              return (
                <path
                  key={plate}
                  d={city.path}
                  fill={fill}
                  stroke="#FFFFFF"
                  strokeWidth={strokeWidth}
                  strokeLinejoin="round"
                  opacity={isDimmed && !isQuizTarget ? 0.28 : 1}
                  filter={pathFilter}
                  className={`transition-all duration-200 cursor-pointer ${
                    isRouteHint ? 'animate-route-hint-pulse' : ''
                  }`}
                  tabIndex={0}
                  role="button"
                  aria-label={
                    isSpoilerHidden
                      ? 'Haritada bir il seç'
                      : `${city.name}, plaka ${formatPlate(plate)}, ${meta.name}`
                  }
                  onMouseMove={(e) => handleMouseMove(city, e)}
                  onMouseEnter={(e) => handleMouseMove(city, e)}
                  onClick={() => onProvinceClick(plate)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onProvinceClick(plate);
                    }
                  }}
                />
              );
            })}
          </g>

          {/* Explored Golden Star Dots (in Explore Mode) */}
          {mode === 'explore' && (
            <g className="pointer-events-none">
              {cities.map((city) => {
                if (!exploredSet.has(city.plateNumber) || !city.centroid) return null;
                const regionId = normalizeRegionId(city.region);
                if (selectedRegion !== 'all' && selectedRegion !== regionId) return null;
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
              {/* Dashed Polyline Connecting Visited Province Centroids */}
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

              {/* Numbered Step Badges along Visited Trail */}
              {routeTrailPoints.map((pt) => {
                const isCurrent = pt.plate === routeState.current_plate;
                const isTarget = pt.plate === routeState.target_plate;
                if (isCurrent || isTarget) return null;
                return (
                  <g key={`step-${pt.plate}-${pt.stepNumber}`} transform={`translate(${pt.x}, ${pt.y})`}>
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

              {/* Hinted Neighbor Soft Pulsing Amber Beacon */}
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

              {/* Current Province Pulse Ring ("Buradasın!") */}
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

              {/* Target Province Animated Golden Beacon ("Hedef!") */}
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
        </svg>

        {/* Floating Hover Tooltip */}
        {tooltip && (
          <div
            style={{
              left: `${tooltip.x}px`,
              top: `${tooltip.y}px`,
            }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-full z-20 transition-all duration-75"
          >
            <div className="bg-slate-900/95 text-white rounded-2xl px-3.5 py-2 shadow-xl border border-white/15 backdrop-blur-sm whitespace-nowrap">
              {(() => {
                const regionId = normalizeRegionId(tooltip.city.region);
                const meta = REGION_MAP[regionId];
                const isExplored = exploredSet.has(tooltip.city.plateNumber);

                if (isSpoilerHidden) {
                  return (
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
                  );
                }

                return (
                  <div className="flex items-center gap-2.5">
                    <span
                      style={{ backgroundColor: meta.color }}
                      className="inline-flex items-center justify-center w-7 h-7 rounded-xl text-white font-black text-xs shadow-inner"
                    >
                      {formatPlate(tooltip.city.plateNumber)}
                    </span>
                    <div>
                      <div className="text-sm font-extrabold leading-tight flex items-center gap-1.5">
                        <span>{tooltip.city.name}</span>
                        {isExplored && (
                          <span className="text-amber-300 text-xs" title="Keşfedildi">
                            ★
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-300 font-semibold">
                        {meta.emoji} {meta.name}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Map Helper Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs sm:text-sm text-slate-600 font-bold">
        <div className="flex items-center gap-2">
          {mode === 'neighbor_route' ? (
            <RouteIcon className="w-4 h-4 text-indigo-500 shrink-0" />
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
};
