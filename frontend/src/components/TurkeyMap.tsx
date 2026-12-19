import React, { useEffect, useMemo, useRef, useState } from 'react';
import { cities } from 'turkey-map-react/data';
import {
  Compass,
  MapPin,
  Route as RouteIcon,
  Search,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { getRegionPalette } from '../services/a11y';
import {
  isCurrentlySpeaking,
  isTtsSupported,
  speakTurkish,
  stopSpeaking,
  subscribeTtsState,
} from '../services/tts';
import {
  type AccessibilitySettings,
  type ClimateZoneFeature,
  type GameMode,
  type LakeFeature,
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
  mapLayer: MapLayerMode;
  onChangeMapLayer: (layer: MapLayerMode) => void;
  physicalLayers: PhysicalLayersData;
  a11y: AccessibilitySettings;
  onProvinceClick: (plate: number) => void;
}

interface TooltipState {
  city: CityType;
  x: number;
  y: number;
}

type SelectedFeature =
  | { kind: 'mountain'; data: MountainFeature }
  | { kind: 'lake'; data: LakeFeature }
  | { kind: 'river'; data: RiverFeature }
  | { kind: 'climate'; data: ClimateZoneFeature };

const CITY_BY_PLATE = new Map<number, CityType>(cities.map((c) => [c.plateNumber, c]));
const SORTED_CITIES = [...cities].sort((a, b) => a.plateNumber - b.plateNumber);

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

const LAYER_TABS: { id: MapLayerMode; label: string; emoji: string }[] = [
  { id: 'political', label: 'Siyasi', emoji: '🗺️' },
  { id: 'physical', label: 'Fiziki (SB.4.3.5)', emoji: '🏔️' },
  { id: 'climate', label: 'İklim & Tarım', emoji: '🌾' },
];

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
  mapLayer,
  onChangeMapLayer,
  physicalLayers,
  a11y,
  onProvinceClick,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const quickSearchRef = useRef<HTMLInputElement>(null);

  const [hoveredPlate, setHoveredPlate] = useState<number | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  // Physical layer sub-toggles
  const [showMountains, setShowMountains] = useState(true);
  const [showLakes, setShowLakes] = useState(true);
  const [showRivers, setShowRivers] = useState(true);
  const [selectedFeature, setSelectedFeature] = useState<SelectedFeature | null>(null);
  const [speakingFeatureId, setSpeakingFeatureId] = useState<string | null>(null);

  // Keyboard quick province finder state
  const [quickQuery, setQuickQuery] = useState('');
  const [quickFocused, setQuickFocused] = useState(false);

  const ttsAvailable = isTtsSupported();

  useEffect(() => {
    const unsub = subscribeTtsState((isSpeaking) => {
      if (!isSpeaking) {
        setSpeakingFeatureId(null);
      }
    });
    return unsub;
  }, []);

  // Reset inline feature card when switching layers
  useEffect(() => {
    setSelectedFeature(null);
    if (speakingFeatureId) {
      stopSpeaking();
      setSpeakingFeatureId(null);
    }
  }, [mapLayer]);

  const exploredSet = useMemo(() => new Set(exploredPlates), [exploredPlates]);

  const isRouteMode = mode === 'neighbor_route' && Boolean(routeState);
  const routeVisitedSet = useMemo(
    () => new Set(routeState?.visited_plates ?? []),
    [routeState?.visited_plates]
  );

  // Hide province names on hover & hide quick search during unanswered identify_province questions to prevent spoilers!
  const isSpoilerHidden =
    !isRouteMode &&
    !questionAnswered &&
    (mode === 'identify_province' || activeQuestion?.mode === 'identify_province');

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

  const handleQuickSelectCity = (city: CityType) => {
    onProvinceClick(city.plateNumber);
    setQuickQuery('');
    setQuickFocused(false);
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
    const palette = getRegionPalette(regionId, a11y.colorblindMode);
    const plate = city.plateNumber;
    const isHovered = hoveredPlate === plate;

    if (isRouteMode && routeState) {
      if (plate === routeState.target_plate) {
        return routeState.completed ? '#009E73' : '#E69F00';
      }
      if (plate === routeState.current_plate) {
        return '#0072B2';
      }
      if (routeHintPlate === plate && !routeState.completed) {
        return '#FBBF24';
      }
      if (routeVisitedSet.has(plate)) {
        return a11y.colorblindMode ? '#56B4E9' : '#34D399';
      }
      if (isHovered) {
        return palette.hoverFill;
      }
      if (mapLayer === 'physical') {
        return physicalLayers.elevation_palette[regionId]?.fill ?? palette.softFill;
      }
      return palette.softFill;
    }

    const isTarget = targetPlate === plate;
    const isSelected = selectedPlate === plate;
    const isExplored = exploredSet.has(plate);

    if (isTarget) {
      return questionAnswered ? '#10B981' : '#F59E0B';
    }

    // Physical layer: hypsometric elevation shading from turkey_physical_layers.json
    if (mapLayer === 'physical') {
      const elevFill = physicalLayers.elevation_palette[regionId]?.fill ?? palette.softFill;
      if (isHovered || (isSelected && mode === 'explore')) {
        return palette.hoverFill;
      }
      return elevFill;
    }

    // Climate layer: gentle region fills so climate & crop pills pop cleanly
    if (mapLayer === 'climate') {
      if (isHovered || (isSelected && mode === 'explore')) {
        return palette.exploredFill;
      }
      return palette.softFill;
    }

    // Political layer (default)
    if (isSelected && mode === 'explore') {
      return palette.hoverFill;
    }
    if (isHovered) {
      return palette.hoverFill;
    }
    if (isExplored) {
      return palette.exploredFill;
    }
    return palette.softFill;
  };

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
      onEnd: () => {
        setSpeakingFeatureId((prev) => (prev === featureKey ? null : prev));
      },
    });
  };

  const mapHintBanner = (() => {
    if (mapLayer === 'physical') {
      return 'Fiziki Harita (MEB SB.4.3.5) aktif! Dağlara ▲, göllere 💧 veya akarsulara 〰️ tıklayarak yer şekillerini incele!';
    }
    if (mapLayer === 'climate') {
      return 'İklim & Tarım Katmanı aktif! Bölgelerdeki iklim etiketlerine tıklayarak ürünleri ve iklim özelliklerini keşfet!';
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
    if (mode === 'select_true_feature' || mode === 'select_false_feature') {
      return 'Haritada istediğin herhangi bir ile tıklayarak o il hakkında hemen soru oluşturabilirsin!';
    }
    return 'YZ Akıllı Karma aktif — haritadan bir ile tıklayabilir veya YZ önerisiyle ilerleyebilirsin!';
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
      className="atlas-card rounded-3xl p-4 sm:p-5 flex flex-col gap-3"
    >
      {/* Top Bar: 3-Way Map Layer Switcher + Keyboard Quick Province Finder */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-[#EFE8D8]">
        {/* 3-Way Map Layer Switcher */}
        <div
          role="tablist"
          aria-label="Harita Katmanları"
          className="flex flex-wrap items-center gap-1 bg-slate-100/90 p-1 rounded-2xl border border-slate-200/80"
        >
          {LAYER_TABS.map((tab) => {
            const active = mapLayer === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeMapLayer(tab.id)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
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

        {/* Sleek Keyboard Province Quick-Select (hidden during unanswered identify_province!) */}
        {!isSpoilerHidden && (
          <div className="relative flex-1 min-w-[200px] max-w-[280px]">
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
                onFocus={() => setQuickFocused(true)}
                onBlur={() => window.setTimeout(() => setQuickFocused(false), 160)}
                onChange={(e) => setQuickQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && quickMatches.length > 0) {
                    e.preventDefault();
                    handleQuickSelectCity(quickMatches[0]);
                  } else if (e.key === 'Escape') {
                    setQuickQuery('');
                    quickSearchRef.current?.blur();
                  }
                }}
                placeholder="İl ara: 06 Ankara (/)"
                className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-white border-2 border-slate-200 focus:border-sky-400 text-xs font-bold text-slate-800 placeholder:text-slate-400 transition-colors"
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
                    const rid = normalizeRegionId(city.region);
                    const pal = getRegionPalette(rid, a11y.colorblindMode);
                    return (
                      <button
                        key={city.plateNumber}
                        type="button"
                        role="option"
                        aria-selected={idx === 0}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleQuickSelectCity(city);
                        }}
                        className={`w-full px-3 py-2 text-left text-xs font-extrabold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          idx === 0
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
                          {idx === 0 ? 'Enter ↵' : REGION_MAP[rid].shortName}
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

      {/* Physical Layer Sub-Controls: Dağlar / Göller / Akarsular checkboxes + Hypsometric Legend */}
      {mapLayer === 'physical' && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 text-xs font-extrabold">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-800">
              <input
                type="checkbox"
                checked={showMountains}
                onChange={(e) => setShowMountains(e.target.checked)}
                className="w-4 h-4 accent-amber-700 rounded cursor-pointer"
              />
              <span>Dağlar ▲ ({physicalLayers.mountains.length})</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-800">
              <input
                type="checkbox"
                checked={showLakes}
                onChange={(e) => setShowLakes(e.target.checked)}
                className="w-4 h-4 accent-sky-600 rounded cursor-pointer"
              />
              <span>Göller 💧 ({physicalLayers.lakes.length})</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-800">
              <input
                type="checkbox"
                checked={showRivers}
                onChange={(e) => setShowRivers(e.target.checked)}
                className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
              />
              <span>Akarsular 〰️ ({physicalLayers.rivers.length})</span>
            </label>
          </div>

          <div className="flex items-center gap-2 text-[10px] font-black text-slate-600">
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm bg-[#86EFAC] border border-emerald-400 inline-block" />
              Ova
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm bg-[#FDE68A] border border-amber-400 inline-block" />
              Plato
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm bg-[#FDBA74] border border-orange-400 inline-block" />
              Yüksek Dağlık
            </span>
          </div>
        </div>
      )}

      {/* Region Filter Chips (or Route Legend in neighbor_route mode) */}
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
            const palette = getRegionPalette(region.id, a11y.colorblindMode);
            return (
              <button
                key={region.id}
                type="button"
                onClick={() => onSelectRegion(region.id)}
                style={{
                  backgroundColor: isActive ? palette.color : '#FFFFFF',
                  borderColor: isActive ? palette.stroke : `${palette.color}66`,
                  color: isActive ? palette.contrastText : palette.badgeText,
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
          <span>
            {mapLayer === 'physical'
              ? 'MEB SB.4.3.5 Fiziki'
              : mapLayer === 'climate'
                ? '7 İklim & Tarım'
                : '81 İl • 7 Bölge'}
          </span>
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

          {/* 81 Province SVG Paths */}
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
                  onFocus={() => setHoveredPlate(plate)}
                  onBlur={() => setHoveredPlate((prev) => (prev === plate ? null : prev))}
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

          {/* Explored Golden Star Dots (in Explore Mode & Political Layer) */}
          {mode === 'explore' && mapLayer === 'political' && (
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
                    MEB{' '}
                    {selectedFeature.kind === 'climate'
                      ? 'SB.4.3.5'
                      : selectedFeature.data.meb_outcome}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {ttsAvailable && (
                    <button
                      type="button"
                      onClick={() => speakFeature(selectedFeature, selectedFeatureKey)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-black border-2 transition-colors cursor-pointer ${
                        speakingFeatureId === selectedFeatureKey
                          ? 'bg-rose-500 border-rose-600 text-white'
                          : 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-900'
                      }`}
                    >
                      {speakingFeatureId === selectedFeatureKey ? (
                        <>
                          <Square className="w-3 h-3 fill-white" />
                          <span>Durdur</span>
                        </>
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
                    className="p-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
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
                const palette = getRegionPalette(regionId, a11y.colorblindMode);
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
                      style={{ backgroundColor: palette.color, color: palette.contrastText }}
                      className="inline-flex items-center justify-center w-7 h-7 rounded-xl font-black text-xs shadow-inner"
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
                        {mapLayer === 'physical'
                          ? physicalLayers.elevation_palette[regionId]?.label ?? meta.name
                          : `${meta.emoji} ${meta.name}`}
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
