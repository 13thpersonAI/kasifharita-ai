import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpenText,
  Compass,
  Eye,
  EyeOff,
  Landmark,
  Lightbulb,
  Loader2,
  MapPin,
  Mountain,
  RefreshCw,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Square,
  Star,
  Utensils,
  Volume2,
} from 'lucide-react';
import rawNeighbors from '../../../data/turkey_neighbors.json';
import rawPhysicalLayers from '../../../data/turkey_physical_layers.json';
import { getRegionPalette } from '../services/a11y';
import { askOwl, fetchMicroStory } from '../services/api';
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
  type AskOwlResponse,
  type AskOwlTopic,
  type MicroStoryResponse,
  type ProvinceRecord,
  REGION_MAP,
  type RegionId,
} from '../types/game';
import { MascotOwl } from './MascotOwl';

interface RawNeighborEntry {
  plate: number;
  name: string;
  neighbors: number[];
}

interface RawClimateEntry {
  region_id: string;
  region_name: string;
  climate_summary: string;
  crops: string[];
  emoji: string;
  fact: string;
}

const NEIGHBOR_ENTRIES = (
  rawNeighbors as { provinces: Record<string, RawNeighborEntry> }
).provinces;

const CLIMATE_BY_REGION = new Map<RegionId, RawClimateEntry>(
  ((rawPhysicalLayers as { climate_zones: RawClimateEntry[] }).climate_zones ?? []).map(
    (z) => [z.region_id as RegionId, z]
  )
);

function getNeighborProvinces(plate: number): { plate: number; name: string }[] {
  const entry = NEIGHBOR_ENTRIES[String(plate)];
  if (!entry || !Array.isArray(entry.neighbors)) return [];
  return entry.neighbors
    .map((nPlate) => {
      const nEntry = NEIGHBOR_ENTRIES[String(nPlate)];
      return nEntry ? { plate: nEntry.plate, name: nEntry.name } : null;
    })
    .filter((item): item is { plate: number; name: string } => item !== null)
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}

function ensureSentenceEnd(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function lowercaseFirstTr(text: string): string {
  if (!text) return '';
  return text.charAt(0).toLocaleLowerCase('tr-TR') + text.slice(1);
}

function formatTurkishList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} ve ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} ve ${items[items.length - 1]}`;
}

function buildFullProvinceNarration(province: ProvinceRecord): string {
  const regionMeta = REGION_MAP[province.region_id];
  const regionName = province.region_name || regionMeta.name;
  const plateStr = province.plate_code || String(province.plate).padStart(2, '0');
  const neighbors = getNeighborProvinces(province.plate);
  const climate = CLIMATE_BY_REGION.get(province.region_id);

  const sections: string[] = [];

  // 1. Warm conversational opening with region, plate, and short intro
  const openingIntro = province.short_intro ? ` ${ensureSentenceEnd(province.short_intro)}` : '';
  sections.push(
    `Burası ${regionName} illerinden, plaka kodu ${plateStr} olan ${province.name}!${openingIntro}`
  );

  // 2. Geographical features & regional climate
  if (province.geographical.length > 0) {
    const geoText = province.geographical.map((g) => ensureSentenceEnd(g)).join(' ');
    sections.push(`Coğrafyasına baktığımızda, ${lowercaseFirstTr(geoText)}`);
  }
  if (climate?.climate_summary) {
    const cropsText =
      climate.crops.length > 0
        ? ` Bu bölgede başlıca ${formatTurkishList(climate.crops.slice(0, 4))} yetiştirilir.`
        : '';
    sections.push(
      `Bölgenin iklim özelliklerine bakarsak, ${ensureSentenceEnd(lowercaseFirstTr(climate.climate_summary))}${cropsText}`
    );
  }

  // 3. Historical heritage
  if (province.historical.length > 0) {
    const histText = province.historical.map((h) => ensureSentenceEnd(h)).join(' ');
    sections.push(`Tarih yolculuğuna çıkarsak, ${lowercaseFirstTr(histText)}`);
  }

  // 4. Regional foods & culture
  if (province.regional.length > 0) {
    const regText = province.regional.map((r) => ensureSentenceEnd(r)).join(' ');
    sections.push(`Yöresel lezzetleri ve kültürüyle de çok özeldir. ${regText}`);
  }

  // 5. Neighboring provinces
  if (neighbors.length > 0) {
    sections.push(
      `Haritada ${formatTurkishList(neighbors.map((n) => n.name))} ile komşudur.`
    );
  }

  // 6. Fun fact finale
  if (province.fun_fact) {
    sections.push(`Ve bir de sürpriz bilgi, biliyor musun? ${ensureSentenceEnd(province.fun_fact)}`);
  }

  return sections.join(' ');
}

const OWL_CURIOSITY_CHIPS: {
  topic: AskOwlTopic;
  emoji: string;
  label: string;
  chipClass: string;
}[] = [
  {
    topic: 'food',
    emoji: '🍽️',
    label: 'Ne yenir?',
    chipClass: 'bg-orange-50 hover:bg-orange-100 border-orange-300 text-orange-950',
  },
  {
    topic: 'neighbors',
    emoji: '🧭',
    label: 'Komşuları kimler?',
    chipClass: 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-950',
  },
  {
    topic: 'climate',
    emoji: '🌦️',
    label: 'İklimi nasıl?',
    chipClass: 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-950',
  },
  {
    topic: 'riddle',
    emoji: '🧩',
    label: 'Bilmece sor!',
    chipClass: 'bg-violet-50 hover:bg-violet-100 border-violet-300 text-violet-950',
  },
];

interface ExploreCardProps {
  province: ProvinceRecord | null;
  lastExploreBonus: number;
  exploredCount: number;
  a11y: AccessibilitySettings;
  onSelectProvince?: (plate: number) => void;
  onStartQuizForProvince: (plate: number) => void;
  onRandomExplore: () => void;
  onStoryGenerated?: () => void;
}

export const ExploreCard: React.FC<ExploreCardProps> = ({
  province,
  lastExploreBonus,
  exploredCount,
  a11y,
  onSelectProvince,
  onStartQuizForProvince,
  onRandomExplore,
  onStoryGenerated,
}) => {
  const [activeTab, setActiveTab] = useState<'info' | 'owl'>('info');
  const [story, setStory] = useState<MicroStoryResponse | null>(null);
  const [loadingStory, setLoadingStory] = useState(false);
  const [owlReply, setOwlReply] = useState<AskOwlResponse | null>(null);
  const [loadingOwlTopic, setLoadingOwlTopic] = useState<AskOwlTopic | null>(null);
  const [riddleRevealed, setRiddleRevealed] = useState(false);
  const [activeTtsTarget, setActiveTtsTarget] = useState<'province' | 'story' | 'owl' | null>(null);
  const [ttsPhase, setTtsPhase] = useState<TtsPhase>(() => getTtsPhase());
  const ttsAvailable = isTtsSupported();
  const activePlateRef = useRef<number | null>(province?.plate ?? null);
  const storyReqIdRef = useRef(0);
  const owlReqIdRef = useRef(0);

  useEffect(() => {
    const unsub = subscribeTtsPhase((phase) => {
      setTtsPhase(phase);
      if (phase === 'idle') {
        setActiveTtsTarget(null);
      }
    });
    return () => {
      activePlateRef.current = null;
      unsub();
      stopSpeaking();
    };
  }, []);

  // Cleanly reset tab, micro-story & owl Q&A whenever the selected province changes & auto-read FULL info if enabled
  useEffect(() => {
    activePlateRef.current = province?.plate ?? null;
    storyReqIdRef.current += 1;
    owlReqIdRef.current += 1;
    setActiveTab('info');
    setStory(null);
    setLoadingStory(false);
    setOwlReply(null);
    setLoadingOwlTopic(null);
    setRiddleRevealed(false);
    setActiveTtsTarget(null);
    stopSpeaking();

    if (province && ttsAvailable) {
      const regionMeta = REGION_MAP[province.region_id];
      const regionName = province.region_name || regionMeta.name;
      const plateStr = province.plate_code || String(province.plate).padStart(2, '0');
      const openingSentence = `Burası ${regionName} illerinden, plaka kodu ${plateStr} olan ${province.name}!`;

      if (a11y.ttsAutoRead) {
        const fullNarration = buildFullProvinceNarration(province);
        setActiveTtsTarget('province');
        speakTurkish(fullNarration, {
          rate: a11y.ttsRate,
          voice: a11y.ttsVoice,
          onEnd: () => setActiveTtsTarget((prev) => (prev === 'province' ? null : prev)),
        });
      } else {
        // Speculatively pre-warm Chunk 1 while the child reads so clicking "İli Dinle" is instant!
        prefetchTurkish([openingSentence], a11y.ttsVoice);
      }
    }
  }, [province?.plate]);

  const handleToggleSpeakProvince = () => {
    if (!province || !ttsAvailable) return;
    if (activeTtsTarget === 'province' && isCurrentlySpeaking()) {
      stopSpeaking();
      setActiveTtsTarget(null);
      return;
    }

    const fullNarration = buildFullProvinceNarration(province);
    setActiveTtsTarget('province');
    speakTurkish(fullNarration, {
      rate: a11y.ttsRate,
      voice: a11y.ttsVoice,
      onEnd: () => setActiveTtsTarget((prev) => (prev === 'province' ? null : prev)),
    });
  };

  const handleToggleSpeakStory = () => {
    if (!story || !ttsAvailable) return;
    if (activeTtsTarget === 'story' && isCurrentlySpeaking()) {
      stopSpeaking();
      setActiveTtsTarget(null);
      return;
    }
    setActiveTtsTarget('story');
    speakTurkish(`${story.title}. ${story.story_text}`, {
      rate: a11y.ttsRate,
      voice: a11y.ttsVoice,
      onEnd: () => setActiveTtsTarget((prev) => (prev === 'story' ? null : prev)),
    });
  };

  const handleReadMicroStory = async (promptVersionOverride?: string) => {
    if (!province || loadingStory) return;
    const requestedPlate = province.plate;
    const reqId = ++storyReqIdRef.current;
    setLoadingStory(true);
    try {
      const result = await fetchMicroStory(requestedPlate, promptVersionOverride);
      if (activePlateRef.current !== requestedPlate || storyReqIdRef.current !== reqId) return;
      setStory(result);
      onStoryGenerated?.();
    } catch {
      // Gracefully recover without unhandled rejection
    } finally {
      if (activePlateRef.current === requestedPlate && storyReqIdRef.current === reqId) {
        setLoadingStory(false);
      }
    }
  };

  const handleAskOwl = async (topic: AskOwlTopic) => {
    if (!province || loadingOwlTopic) return;
    const requestedPlate = province.plate;
    const reqId = ++owlReqIdRef.current;
    setLoadingOwlTopic(topic);
    setRiddleRevealed(false);
    try {
      const result = await askOwl(requestedPlate, topic);
      if (activePlateRef.current !== requestedPlate || owlReqIdRef.current !== reqId) return;
      setOwlReply(result);
      onStoryGenerated?.();
    } catch {
      // Gracefully recover without unhandled rejection
    } finally {
      if (activePlateRef.current === requestedPlate && owlReqIdRef.current === reqId) {
        setLoadingOwlTopic(null);
      }
    }
  };

  const handleToggleSpeakOwl = () => {
    if (!owlReply || !ttsAvailable) return;
    if (activeTtsTarget === 'owl' && isCurrentlySpeaking()) {
      stopSpeaking();
      setActiveTtsTarget(null);
      return;
    }
    const text =
      owlReply.topic === 'riddle' && riddleRevealed && owlReply.follow_up_hint
        ? `${owlReply.answer_text} ${owlReply.follow_up_hint}`
        : owlReply.answer_text;
    setActiveTtsTarget('owl');
    speakTurkish(text, {
      rate: a11y.ttsRate,
      voice: a11y.ttsVoice,
      onEnd: () => setActiveTtsTarget((prev) => (prev === 'owl' ? null : prev)),
    });
  };
  if (!province) {
    return (
      <aside className="atlas-card rounded-3xl p-6 flex flex-col justify-between gap-5 h-full animate-pop-in">
        <div className="flex flex-col items-center text-center gap-3 pt-4">
          <MascotOwl mood="happy" size={88} />
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-100 text-sky-800 text-xs font-extrabold">
            <Compass className="w-3.5 h-3.5" />
            Keşif Modu Açık
          </span>
          <h2 className="text-2xl font-black text-slate-800">
            Merhaba Minik Kaşif!
          </h2>
          <p className="text-sm sm:text-base font-semibold text-slate-600 max-w-sm leading-relaxed">
            Türkiye haritasından merak ettiğin herhangi bir ile tıkla. O ilin meşhur lezzetlerini,
            tarihî güzelliklerini ve sürpriz bilgisini birlikte keşfedelim!
          </p>
        </div>

        <div className="bg-amber-50/90 border-2 border-amber-200 rounded-2xl p-4 text-left space-y-2">
          <div className="text-xs font-black text-amber-800 uppercase tracking-wide flex items-center gap-1.5">
            <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
            Keşif Hedefin
          </div>
          <p className="text-sm font-bold text-slate-700">
            Her yeni il keşfettiğinde <span className="text-amber-600">+5 Kaşif Yıldızı</span> kazanırsın.
            Şu ana kadar <span className="text-sky-700 font-black">{exploredCount} / 81</span> ili gezdin!
          </p>
        </div>

        <button
          type="button"
          onClick={onRandomExplore}
          className="btn-3d min-h-[44px] w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-sky-500 to-teal-500 hover:from-sky-600 hover:to-teal-600 border-sky-700 text-white font-black text-base shadow-md cursor-pointer flex items-center justify-center gap-2"
        >
          <Shuffle className="w-5 h-5" />
          <span>Sürpriz Bir İl Keşfet!</span>
        </button>
      </aside>
    );
  }

  const region = REGION_MAP[province.region_id];
  const palette = getRegionPalette(province.region_id, a11y.colorblindMode);
  const plateStr = province.plate_code || String(province.plate).padStart(2, '0');
  const neighbors = getNeighborProvinces(province.plate);
  const climateInfo = CLIMATE_BY_REGION.get(province.region_id);

  return (
    <aside
      key={province.plate}
      className="atlas-card rounded-3xl p-5 flex flex-col gap-3.5 h-full animate-pop-in"
    >
      {/* Province Header Banner */}
      <div
        style={{
          background: `linear-gradient(135deg, ${palette.badgeBg} 0%, #FFFFFF 100%)`,
          borderColor: `${palette.color}55`,
        }}
        className="rounded-2xl p-4 border-2 flex flex-col gap-2"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <div
              style={{ backgroundColor: palette.color, color: palette.contrastText }}
              className="w-12 h-12 rounded-2xl flex items-center justify-center font-black text-lg shadow-sm shrink-0"
            >
              {plateStr}
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-black text-slate-800 leading-tight truncate">
                {province.name}
              </h2>
              <span
                style={{ backgroundColor: `${palette.color}24`, color: palette.badgeText }}
                className="inline-flex items-center gap-1 mt-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold"
              >
                <span>{region.emoji}</span>
                <span>{region.name}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5 shrink-0">
            {ttsAvailable && (
              <button
                type="button"
                onClick={handleToggleSpeakProvince}
                aria-label={activeTtsTarget === 'province' ? 'Sesli anlatımı durdur' : `${province.name} ilini sesli dinle`}
                className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black border-2 transition-all cursor-pointer active:scale-95 ${
                  activeTtsTarget === 'province'
                    ? 'bg-rose-500 border-rose-600 text-white shadow-xs'
                    : 'bg-white/95 hover:bg-sky-50 border-sky-300 text-sky-900'
                }`}
              >
                {activeTtsTarget === 'province' ? (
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
                    <Volume2 className="w-3.5 h-3.5 text-sky-600" />
                    <span>İli Dinle</span>
                  </>
                )}
              </button>
            )}

            {lastExploreBonus > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-400 text-slate-900 text-xs font-black shadow-xs animate-bounce shrink-0">
                <Star className="w-3.5 h-3.5 fill-white text-white" />
                +{lastExploreBonus} Yıldız!
              </span>
            )}
          </div>
        </div>

        {province.short_intro && (
          <p className="text-xs sm:text-sm font-bold text-slate-700 leading-snug">
            {province.short_intro}
          </p>
        )}
      </div>

      {/* 2 Clean Child-Friendly Tabs */}
      <div
        role="tablist"
        aria-label="İl Keşif Sekmeleri"
        className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#F4EFE2] border-2 border-[#E7DEC8]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'info'}
          onClick={() => setActiveTab('info')}
          className={`min-h-[44px] rounded-xl px-3 py-2 text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            activeTab === 'info'
              ? 'bg-white text-slate-900 shadow-sm border border-amber-200'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
          }`}
        >
          <span>📋 İl Bilgileri</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'owl'}
          onClick={() => setActiveTab('owl')}
          className={`min-h-[44px] rounded-xl px-3 py-2 text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            activeTab === 'owl'
              ? 'bg-white text-slate-900 shadow-sm border border-sky-200'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
          }`}
        >
          <span>🦉 Baykuş &amp; Hikâye</span>
        </button>
      </div>

      {/* Tab Content */}
      <div className="flex-1 flex flex-col gap-2.5 overflow-y-auto custom-scroll pr-0.5">
        {activeTab === 'info' ? (
          <div className="flex flex-col gap-2.5 animate-pop-in">
            {/* Regional Foods & Culture */}
            {province.regional.length > 0 && (
              <div className="rounded-2xl bg-orange-50/75 border border-orange-200/80 p-3">
                <div className="flex items-center gap-1.5 text-xs font-black text-orange-700 uppercase tracking-wide mb-1.5">
                  <Utensils className="w-3.5 h-3.5" />
                  <span>Yöresel Lezzetler & Kültür</span>
                </div>
                <ul className="space-y-1 text-xs sm:text-sm font-bold text-slate-700 leading-snug">
                  {province.regional.map((item) => (
                    <li key={item} className="flex items-start gap-1.5">
                      <span className="text-orange-500 mt-0.5 shrink-0">🍲</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Historical & Cultural Sites */}
            {province.historical.length > 0 && (
              <div className="rounded-2xl bg-violet-50/75 border border-violet-200/80 p-3">
                <div className="flex items-center gap-1.5 text-xs font-black text-violet-700 uppercase tracking-wide mb-1.5">
                  <Landmark className="w-3.5 h-3.5" />
                  <span>Tarihî Eserler & Miras</span>
                </div>
                <ul className="space-y-1 text-xs sm:text-sm font-bold text-slate-700 leading-snug">
                  {province.historical.map((item) => (
                    <li key={item} className="flex items-start gap-1.5">
                      <span className="text-violet-500 mt-0.5 shrink-0">🏛️</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Geographical Features & Climate */}
            {(province.geographical.length > 0 || climateInfo) && (
              <div className="rounded-2xl bg-emerald-50/75 border border-emerald-200/80 p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-black text-emerald-700 uppercase tracking-wide">
                  <Mountain className="w-3.5 h-3.5" />
                  <span>Coğrafya &amp; İklim</span>
                </div>
                {province.geographical.length > 0 && (
                  <ul className="space-y-1 text-xs sm:text-sm font-bold text-slate-700 leading-snug">
                    {province.geographical.map((fact) => (
                      <li key={fact} className="flex items-start gap-1.5">
                        <span className="text-emerald-500 mt-0.5 shrink-0">⛰️</span>
                        <span>{fact}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {climateInfo && (
                  <p className="text-xs font-bold text-emerald-900 bg-white/75 rounded-xl px-2.5 py-1.5 border border-emerald-200/70 leading-snug">
                    <span aria-hidden="true">{climateInfo.emoji}</span>{' '}
                    {climateInfo.climate_summary}
                    {climateInfo.crops.length > 0 && (
                      <span className="text-slate-600">
                        {' '}
                        • Başlıca ürünler: {climateInfo.crops.slice(0, 4).join(', ')}.
                      </span>
                    )}
                  </p>
                )}
              </div>
            )}

            {/* Kaşif Baykuş Fun Fact */}
            {province.fun_fact && (
              <div className="rounded-2xl bg-amber-50 border-2 border-amber-200 p-3 flex items-start gap-2.5">
                <div className="shrink-0">
                  <MascotOwl mood="celebrating" size={42} />
                </div>
                <div>
                  <div className="flex items-center gap-1 text-xs font-black text-amber-800 mb-0.5">
                    <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                    <span>İlginç Bilgi — Biliyor muydun?</span>
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-slate-700 leading-snug">
                    {province.fun_fact}
                  </p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3 animate-pop-in">
            {/* Safe Bounded "Kaşif Baykuş'a Sor" Curiosity Chips */}
            <div className="rounded-2xl bg-gradient-to-br from-sky-50/75 via-white to-violet-50/65 border-2 border-sky-200/80 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <span aria-hidden="true">🦉</span>
                  <span>Kaşif Baykuş&apos;a Sor</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-black">
                  <ShieldCheck className="w-3 h-3 text-emerald-600" />
                  Güvenli Rehber
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {OWL_CURIOSITY_CHIPS.map((chip) => {
                  const isLoading = loadingOwlTopic === chip.topic;
                  const isActive = owlReply?.topic === chip.topic && !loadingOwlTopic;
                  return (
                    <button
                      key={chip.topic}
                      type="button"
                      disabled={Boolean(loadingOwlTopic)}
                      onClick={() => void handleAskOwl(chip.topic)}
                      className={`btn-3d-sm min-h-[44px] px-2.5 py-2 rounded-xl border-2 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                        isActive
                          ? 'bg-slate-800 border-slate-950 text-white shadow-xs'
                          : chip.chipClass
                      }`}
                    >
                      {isLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <span aria-hidden="true">{chip.emoji}</span>
                      )}
                      <span className="truncate">{chip.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Animated Kaşif Baykuş Speech-Bubble Response Card */}
              {owlReply && !loadingOwlTopic && (
                <div
                  key={`${owlReply.plate}-${owlReply.topic}`}
                  className="rounded-2xl bg-white border-2 border-sky-300/90 p-3 shadow-sm space-y-2 animate-pop-in"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="shrink-0 rounded-xl bg-sky-50 p-1 border border-sky-200">
                      <MascotOwl
                        mood={owlReply.topic === 'riddle' ? 'thinking' : 'happy'}
                        size={36}
                      />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-black">
                          <ShieldCheck className="w-3 h-3 text-emerald-600" />
                          Doğrulanmış Bilgi
                        </span>

                        {ttsAvailable && (
                          <button
                            type="button"
                            onClick={handleToggleSpeakOwl}
                            className={`min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-colors ${
                              activeTtsTarget === 'owl'
                                ? ttsPhase === 'loading'
                                  ? 'bg-amber-100 border-amber-400 text-amber-950'
                                  : 'bg-rose-500 border-rose-600 text-white'
                                : 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-900'
                            }`}
                          >
                            {activeTtsTarget === 'owl' ? (
                              ttsPhase === 'loading' ? (
                                <>
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  <span>Hazırlanıyor...</span>
                                </>
                              ) : (
                                '⏹️ Durdur'
                              )
                            ) : (
                              '🔊 Dinle'
                            )}
                          </button>
                        )}
                      </div>

                      <p className="text-xs sm:text-sm font-bold text-slate-800 leading-snug">
                        {owlReply.answer_text}
                      </p>

                      {/* Playful Riddle Reveal Toggle */}
                      {owlReply.topic === 'riddle' && owlReply.follow_up_hint && (
                        <div className="pt-1 space-y-1.5">
                          <button
                            type="button"
                            onClick={() => setRiddleRevealed((prev) => !prev)}
                            className="btn-3d-sm min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-100 hover:bg-violet-200 border border-violet-300 text-violet-950 text-xs font-black cursor-pointer"
                          >
                            {riddleRevealed ? (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>Cevabı Gizle</span>
                              </>
                            ) : (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                <span>👀 Cevabı Gör</span>
                              </>
                            )}
                          </button>
                          {riddleRevealed && (
                            <div className="rounded-xl bg-violet-50 border border-violet-200 px-3 py-2 text-xs font-black text-violet-950 animate-pop-in">
                              {owlReply.follow_up_hint}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Extra Climate Fun Note */}
                      {owlReply.topic === 'climate' && owlReply.follow_up_hint && (
                        <p className="text-[11px] font-bold text-emerald-800 bg-emerald-50/80 border border-emerald-200 rounded-xl px-2.5 py-1.5">
                          🌱 {owlReply.follow_up_hint}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Kaşif Baykuş Mini Hikâye */}
            <div className="space-y-2">
              {!story && !loadingStory && (
                <button
                  type="button"
                  onClick={() => void handleReadMicroStory()}
                  className="btn-3d min-h-[44px] w-full py-2.5 px-3.5 rounded-2xl bg-gradient-to-r from-amber-100 via-orange-50 to-amber-100 hover:from-amber-200 hover:via-orange-100 hover:to-amber-200 border-2 border-amber-400 text-amber-950 font-black text-xs sm:text-sm shadow-xs cursor-pointer flex items-center justify-center gap-2"
                >
                  <BookOpenText className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>🦉 Kaşif Baykuş&apos;tan Mini Hikâye Oku</span>
                </button>
              )}

              {loadingStory && (
                <div className="rounded-2xl bg-[#FFFBEB] border-2 border-amber-200 p-3.5 space-y-2.5 animate-pulse">
                  <div className="flex items-center gap-2.5">
                    <MascotOwl mood="thinking" size={38} />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3.5 w-44 rounded-full bg-amber-200/90" />
                      <div className="h-2.5 w-32 rounded-full bg-amber-100" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="h-3 w-full rounded-full bg-amber-100/90" />
                    <div className="h-3 w-11/12 rounded-full bg-amber-100/80" />
                    <div className="h-3 w-4/5 rounded-full bg-amber-100/70" />
                  </div>
                </div>
              )}

              {story && !loadingStory && (
                <div className="rounded-2xl bg-gradient-to-br from-[#FFFDF2] via-[#FEF9E7] to-[#FFF7ED] border-2 border-amber-300/90 p-3.5 shadow-sm space-y-2.5 animate-pop-in">
                  {/* Storybook Header */}
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="shrink-0 rounded-2xl bg-amber-100/90 p-1 border border-amber-200">
                      <MascotOwl mood="happy" size={38} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-black uppercase tracking-wider text-amber-700">
                        Kaşif Baykuş Hikâye Defteri
                      </div>
                      <h3 className="text-sm font-black text-slate-800 leading-tight truncate">
                        {story.title}
                      </h3>
                    </div>
                  </div>

                  {/* 3-Sentence Storybook Body */}
                  <p className="text-xs sm:text-sm font-bold text-slate-700 leading-relaxed bg-white/80 rounded-xl p-2.5 border border-amber-200/70">
                    {story.story_text}
                  </p>

                  {/* Child-Friendly Trust Strip */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-black">
                      <ShieldCheck className="w-3 h-3 text-emerald-600" />
                      Doğrulanmış Bilgi
                    </span>

                    {story.source_labels.map((label) => (
                      <span
                        key={label}
                        className="px-2 py-0.5 rounded-full bg-white border border-amber-200 text-amber-900 text-[10px] font-extrabold"
                      >
                        {label}
                      </span>
                    ))}
                  </div>

                  {/* TTS Listen & Re-Read Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    {ttsAvailable ? (
                      <button
                        type="button"
                        onClick={handleToggleSpeakStory}
                        className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-black transition-colors cursor-pointer ${
                          activeTtsTarget === 'story'
                            ? ttsPhase === 'loading'
                              ? 'bg-amber-100 border-amber-400 text-amber-950'
                              : 'bg-rose-500 border-rose-600 text-white'
                            : 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-900'
                        }`}
                      >
                        {activeTtsTarget === 'story' ? (
                          ttsPhase === 'loading' ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Hazırlanıyor...</span>
                            </>
                          ) : (
                            <>
                              <Square className="w-3 h-3 fill-white" />
                              <span>⏹️ Durdur</span>
                            </>
                          )
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5 text-sky-600" />
                            <span>🔊 Hikâyeyi Dinle</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <span />
                    )}

                    <button
                      type="button"
                      onClick={() => void handleReadMicroStory(story.prompt_version)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100/90 hover:bg-amber-200 border border-amber-300 text-amber-950 text-xs font-black transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Tekrar Oku</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Compact Neighbors Strip */}
      {neighbors.length > 0 && (
        <div className="rounded-2xl bg-sky-50/75 border border-sky-200/80 px-3 py-2 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-black text-sky-800 mr-1">
            <MapPin className="w-3.5 h-3.5" />
            Komşular:
          </span>
          {neighbors.map((n) => (
            <button
              key={n.plate}
              type="button"
              onClick={() => onSelectProvince?.(n.plate)}
              className="min-h-[36px] px-2.5 py-1 rounded-full bg-white hover:bg-sky-100 border border-sky-200 text-[11px] font-extrabold text-sky-900 transition-colors cursor-pointer"
            >
              {n.name}
            </button>
          ))}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => onStartQuizForProvince(province.plate)}
          className="btn-3d min-h-[44px] flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 border-emerald-700 text-white font-black text-sm shadow-sm cursor-pointer flex items-center justify-center gap-1.5"
        >
          <Sparkles className="w-4 h-4" />
          <span>Bu İl Hakkında Soru Çöz!</span>
        </button>
        <button
          type="button"
          onClick={onRandomExplore}
          title="Rastgele başka bir il keşfet"
          aria-label="Rastgele başka bir il keşfet"
          className="btn-3d min-w-[44px] min-h-[44px] py-3 px-3.5 rounded-2xl bg-amber-100 hover:bg-amber-200 border-amber-300 text-amber-900 font-black text-sm cursor-pointer flex items-center justify-center"
        >
          <Shuffle className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
};
