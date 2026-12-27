import React, { useMemo, useState } from 'react';
import { Award, CalendarCheck2, CheckCircle2, Medal, Sparkles, Stamp, Star } from 'lucide-react';
import { SOUVENIR_STAMPS } from '../data/stamps';
import { getRegionPalette } from '../services/a11y';
import { type RegionId, REGION_MAP, REGIONS, type StudentProfile } from '../types/game';

interface RegionPassportProps {
  profile: StudentProfile;
  selectedRegion: RegionId | 'all';
  onSelectRegion: (region: RegionId | 'all') => void;
  exploredByRegion: Record<RegionId, number>;
  colorblindMode?: boolean;
  onOpenCertificate?: () => void;
  onSelectProvinceFromStamp?: (plate: number) => void;
}

type PassportTab = 'regions' | 'thematic' | 'quests' | 'stamps';

export const RegionPassport: React.FC<RegionPassportProps> = React.memo(({
  profile,
  selectedRegion,
  onSelectRegion,
  exploredByRegion,
  colorblindMode = false,
  onOpenCertificate,
  onSelectProvinceFromStamp,
}) => {
  const [activeTab, setActiveTab] = useState<PassportTab>('regions');
  const badgeMap = useMemo(
    () => new Map(profile.badges.map((b) => [b.region_id, b])),
    [profile.badges]
  );
  const thematicBadges = profile.thematic_badges ?? [];
  const dailyQuests = profile.daily_quests ?? [];

  const exploredPlateSet = useMemo(
    () => new Set(profile.explored_plates ?? []),
    [profile.explored_plates]
  );

  const unlockedStamps = useMemo(
    () => SOUVENIR_STAMPS.filter((stamp) => exploredPlateSet.has(stamp.plate)).length,
    [exploredPlateSet]
  );

  const unlockedThematicCount = thematicBadges.filter((b) => b.unlocked).length;
  const completedQuestsCount = dailyQuests.filter((q) => q.completed).length;

  return (
    <section
      aria-label="Kaşif Pasaportu, Tematik Rozetler, Günlük Görevler ve Hatıra Pulları"
      className="atlas-card rounded-3xl p-4 sm:p-5 print:hidden"
    >
      {/* Header Row + Crisp 4-Tab Pill Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
            {activeTab === 'regions' ? (
              <Award className="w-5 h-5" />
            ) : activeTab === 'thematic' ? (
              <Medal className="w-5 h-5" />
            ) : activeTab === 'quests' ? (
              <CalendarCheck2 className="w-5 h-5" />
            ) : (
              <Stamp className="w-5 h-5 text-rose-600" />
            )}
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-800 leading-tight">
              {activeTab === 'regions'
                ? '7 Bölge Kaşif Pasaportu'
                : activeTab === 'thematic'
                  ? 'Tematik Rozet Albümü'
                  : activeTab === 'quests'
                    ? 'Günün Kaşif Görevleri'
                    : 'Türkiye Hatıra Pulları Koleksiyonu'}
            </h2>
            <p className="text-xs font-bold text-slate-500">
              {activeTab === 'regions'
                ? 'Bölgeleri keşfet ve soruları bilerek pasaport damgalarını aç!'
                : activeTab === 'thematic'
                  ? 'Özel il koleksiyonlarını ve rotaları tamamlayarak altın rozetler kazan!'
                  : activeTab === 'quests'
                    ? 'Günlük hedefleri tamamla, ekstra Kaşif Yıldızlarını topla!'
                    : '7 bölgeden 21 özel hatıra pulunu biriktir — bir pula tıkla ve o ili hemen keşfet!'}
            </p>
          </div>
        </div>

        {/* Right Controls: 4-Tab Pill Switcher + Certificate Button */}
        <div className="flex flex-wrap items-center gap-2">
          {onOpenCertificate && (
            <button
              type="button"
              onClick={onOpenCertificate}
              className="btn-3d-sm px-3.5 py-2 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-400 hover:from-amber-500 hover:to-orange-500 border-amber-600 text-slate-950 font-black text-xs shadow-xs cursor-pointer flex items-center gap-1.5"
            >
              <span aria-hidden="true">🏅</span>
              <span>Sertifikam</span>
            </button>
          )}

          <div
            role="tablist"
            aria-label="Pasaport Sekmeleri"
            className="flex flex-wrap items-center gap-1.5 bg-slate-100/90 p-1 rounded-2xl border border-slate-200/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'regions'}
              onClick={() => setActiveTab('regions')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'regions'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              <span>7 Bölge Pasaportu</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                  activeTab === 'regions' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {profile.unlocked_badges.length}/7
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'thematic'}
              onClick={() => setActiveTab('thematic')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'thematic'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
              }`}
            >
              <Medal className="w-3.5 h-3.5" />
              <span>Tematik Rozetler ({thematicBadges.length || 4})</span>
              {unlockedThematicCount > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    activeTab === 'thematic'
                      ? 'bg-white/25 text-white'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {unlockedThematicCount}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'quests'}
              onClick={() => setActiveTab('quests')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'quests'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
              }`}
            >
              <CalendarCheck2 className="w-3.5 h-3.5" />
              <span>Günlük Görevler ({dailyQuests.length || 3})</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                  activeTab === 'quests'
                    ? 'bg-white/25 text-white'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {completedQuestsCount}/{dailyQuests.length || 3}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'stamps'}
              onClick={() => setActiveTab('stamps')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'stamps'
                  ? 'bg-rose-500 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
              }`}
            >
              <span aria-hidden="true">📮</span>
              <span>Hatıra Pulları ({unlockedStamps}/21)</span>
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: 7 Bölge Pasaportu */}
      {activeTab === 'regions' && (
        <div className="space-y-3 animate-pop-in">
          <div className="flex flex-wrap items-center justify-end gap-2 text-xs font-extrabold">
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              Sıradaki Öneri: {profile.recommended_region_name}
            </span>
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800">
              Açılan Damga: {profile.unlocked_badges.length}/7
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {REGIONS.map((region) => {
              const palette = getRegionPalette(region.id, colorblindMode);
              const badge = badgeMap.get(region.id);
              const masteryProb = badge?.mastery ?? profile.region_mastery[region.id] ?? 0.25;
              const mastery = Math.round(masteryProb * 100);
              const explored = badge?.explored_count ?? exploredByRegion[region.id] ?? 0;
              const total = badge?.total_provinces ?? region.provinceCount;
              const isMastered =
                badge?.unlocked ||
                mastery >= 72 ||
                profile.unlocked_badges.includes(region.badgeTitle);
              const isRecommended = profile.recommended_region === region.id;
              const isSelected = selectedRegion === region.id;

              return (
                <button
                  key={region.id}
                  type="button"
                  onClick={() => onSelectRegion(isSelected ? 'all' : region.id)}
                  style={{
                    borderColor: isSelected
                      ? palette.stroke
                      : isMastered
                        ? `${palette.color}AA`
                        : '#ECE5D5',
                    backgroundColor: isSelected ? palette.badgeBg : '#FFFFFF',
                  }}
                  className={`relative text-left rounded-2xl p-3 border-2 transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 flex flex-col gap-2 ${
                    isSelected ? 'shadow-sm' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xl" aria-hidden="true">
                      {region.emoji}
                    </span>
                    {isMastered ? (
                      <span
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-black"
                        title={`${region.badgeTitle} damgası açıldı!`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Damga
                      </span>
                    ) : isRecommended ? (
                      <span
                        className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black"
                        title="Sana Özel Önerilen Bölge"
                      >
                        Sıradaki ★
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <div className="text-xs sm:text-sm font-black text-slate-800 leading-tight truncate">
                      {region.shortName}
                    </div>
                    <div className="text-[10px] font-extrabold text-slate-500 truncate">
                      {badge?.badge_name || region.badgeTitle}
                    </div>
                    <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                      Keşif: {explored}/{total}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-extrabold text-slate-600">
                      <span>Ustalık</span>
                      <span style={{ color: palette.badgeText }}>%{mastery}</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        style={{
                          width: `${Math.min(100, Math.max(8, mastery))}%`,
                          backgroundColor: palette.color,
                        }}
                        className="h-full rounded-full transition-all duration-500"
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: Tematik Rozetler (4) */}
      {activeTab === 'thematic' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 animate-pop-in">
          {thematicBadges.map((badge) => {
            const pct = Math.min(100, Math.round((badge.current / Math.max(1, badge.target)) * 100));
            return (
              <div
                key={badge.id}
                className={`rounded-2xl p-4 border-2 transition-all flex flex-col justify-between gap-3 ${
                  badge.unlocked
                    ? 'bg-gradient-to-br from-amber-50 via-yellow-50/70 to-white border-amber-400 shadow-[0_6px_20px_-6px_rgba(245,158,11,0.45)] ring-2 ring-amber-200/70'
                    : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center text-2xl border ${
                        badge.unlocked
                          ? 'bg-amber-100 border-amber-300 shadow-xs'
                          : 'bg-slate-50 border-slate-200 grayscale-[45%]'
                      }`}
                      aria-hidden="true"
                    >
                      {badge.emoji}
                    </span>

                    {badge.unlocked ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400 text-slate-900 text-[11px] font-black shadow-xs">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Kazanıldı!
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-extrabold">
                        {badge.current} / {badge.target}
                      </span>
                    )}
                  </div>

                  <div>
                    <h3 className="text-sm font-black text-slate-800 leading-snug">
                      {badge.title}
                    </h3>
                    <p className="text-xs font-semibold text-slate-600 mt-0.5 leading-snug">
                      {badge.description}
                    </p>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-extrabold">
                    <span className="text-slate-500">İlerleme</span>
                    <span className={badge.unlocked ? 'text-amber-700' : 'text-slate-700'}>
                      %{pct}
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      style={{ width: `${Math.max(badge.current > 0 ? 12 : 4, pct)}%` }}
                      className={`h-full rounded-full transition-all duration-500 ${
                        badge.unlocked
                          ? 'bg-gradient-to-r from-amber-400 to-orange-500'
                          : 'bg-gradient-to-r from-indigo-400 to-sky-500'
                      }`}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: Günlük Görevler (3) */}
      {activeTab === 'quests' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 animate-pop-in">
          {dailyQuests.map((quest) => {
            const pct = Math.min(100, Math.round((quest.current / Math.max(1, quest.target)) * 100));
            return (
              <div
                key={quest.id}
                className={`rounded-2xl p-4 border-2 transition-all flex flex-col justify-between gap-3 ${
                  quest.completed
                    ? 'bg-gradient-to-br from-emerald-50 to-white border-emerald-400 shadow-xs'
                    : 'bg-white border-[#ECE5D5]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-10 h-10 rounded-2xl flex items-center justify-center text-xl border shrink-0 ${
                        quest.completed
                          ? 'bg-emerald-100 border-emerald-300'
                          : 'bg-amber-50 border-amber-200'
                      }`}
                      aria-hidden="true"
                    >
                      {quest.emoji || '🎯'}
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-slate-800 leading-tight">
                        {quest.title}
                      </h3>
                      <p className="text-xs font-semibold text-slate-600 mt-0.5 leading-snug">
                        {quest.description}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
                    {quest.completed ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-black">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        Tamamlandı!
                      </span>
                    ) : (
                      <span className="text-slate-600">
                        {quest.current} / {quest.target} tamamlandı
                      </span>
                    )}

                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-black">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-500" />+
                      {quest.reward_stars} Yıldız
                    </span>
                  </div>

                  <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      style={{ width: `${Math.max(quest.current > 0 ? 14 : 4, pct)}%` }}
                      className={`h-full rounded-full transition-all duration-500 ${
                        quest.completed
                          ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                          : 'bg-gradient-to-r from-amber-400 to-orange-400'
                      }`}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 4: Hatıra Pulları (21 Iconic Turkish Souvenir Postage Stamps) */}
      {activeTab === 'stamps' && (
        <div className="space-y-3 animate-pop-in">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-800">
              <span aria-hidden="true">📮</span>
              <span>
                Toplanan Hatıra Pulu: <strong>{unlockedStamps}/21</strong>
              </span>
            </span>
            <span className="text-slate-500">
              Herhangi bir pula tıkla — haritada hemen o ile gidelim!
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-3">
            {SOUVENIR_STAMPS.map((stamp) => {
              const isUnlocked = exploredPlateSet.has(stamp.plate);
              const regionMeta = REGION_MAP[stamp.regionId];
              const palette = getRegionPalette(stamp.regionId, colorblindMode);
              const accentColor = colorblindMode ? palette.color : stamp.stampColor;
              const plateCode = String(stamp.plate).padStart(2, '0');

              return (
                <button
                  key={stamp.plate}
                  type="button"
                  onClick={() => onSelectProvinceFromStamp?.(stamp.plate)}
                  title={
                    isUnlocked
                      ? `${stamp.provinceName} (${plateCode}) — ${stamp.title} pulunu açtın! İncelemek için tıkla`
                      : `${stamp.provinceName} (${plateCode}) ilini keşfetmek için tıkla`
                  }
                  style={
                    isUnlocked
                      ? {
                          borderColor: accentColor,
                        }
                      : undefined
                  }
                  className={`group relative text-left rounded-2xl p-2 border-2 border-dashed transition-all duration-200 cursor-pointer flex flex-col justify-between overflow-hidden ${
                    isUnlocked
                      ? 'bg-[#FFFDF5] shadow-[0_6px_18px_-5px_rgba(245,158,11,0.42)] ring-2 ring-amber-200/80 hover:-translate-y-1 hover:shadow-[0_10px_22px_-6px_rgba(245,158,11,0.52)]'
                      : 'bg-slate-50/90 border-slate-300 hover:border-amber-400 hover:bg-amber-50/40 hover:-translate-y-0.5'
                  }`}
                >
                  {/* Perforated Postage Stamp Header Strip */}
                  <div
                    style={{
                      backgroundColor: isUnlocked ? accentColor : '#CBD5E1',
                      color: isUnlocked ? '#FFFFFF' : '#475569',
                    }}
                    className="rounded-xl px-2 py-1 flex items-center justify-between gap-1 text-[10px] font-black tracking-wide"
                  >
                    <span className="truncate">{regionMeta.shortName}</span>
                    <span className="px-1.5 py-0.2 rounded-md bg-black/20 text-[9px] tabular-nums shrink-0">
                      {plateCode}
                    </span>
                  </div>

                  {/* Central Postage Medallion & Tilted Ink Seal */}
                  <div className="relative my-2.5 flex items-center justify-center">
                    <div
                      style={
                        isUnlocked
                          ? {
                              backgroundColor: `${accentColor}1A`,
                              borderColor: `${accentColor}55`,
                            }
                          : undefined
                      }
                      className={`w-14 h-14 rounded-2xl border-2 flex items-center justify-center text-3xl transition-transform duration-200 group-hover:scale-110 ${
                        isUnlocked
                          ? 'shadow-inner'
                          : 'bg-slate-100 border-slate-200 grayscale opacity-55'
                      }`}
                    >
                      <span aria-hidden="true">{stamp.emoji}</span>
                    </div>

                    {isUnlocked && (
                      <span
                        className="pointer-events-none absolute -top-1.5 -right-1 -rotate-12 px-1.5 py-0.5 rounded-md border-2 border-emerald-600/85 bg-white/95 text-emerald-700 text-[8px] font-black tracking-wider shadow-xs"
                        aria-label="Keşfedildi"
                      >
                        ✓ KEŞFEDİLDİ
                      </span>
                    )}
                  </div>

                  {/* Province Title + Tagline / Locked CTA */}
                  <div className="space-y-0.5 text-center px-0.5">
                    <div
                      className={`text-xs font-black leading-tight truncate ${
                        isUnlocked ? 'text-slate-800' : 'text-slate-600'
                      }`}
                    >
                      {stamp.provinceName}
                    </div>
                    <div
                      className={`text-[10px] font-extrabold leading-tight truncate ${
                        isUnlocked ? 'text-amber-700' : 'text-slate-400'
                      }`}
                    >
                      {stamp.title}
                    </div>

                    {isUnlocked ? (
                      <p className="text-[10px] font-semibold text-slate-500 leading-snug line-clamp-2 pt-0.5">
                        {stamp.tagline}
                      </p>
                    ) : (
                      <div className="pt-1">
                        <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-slate-200/80 group-hover:bg-amber-200 text-slate-600 group-hover:text-amber-950 text-[9px] font-black transition-colors">
                          Keşfetmek için tıkla →
                        </span>
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
});

RegionPassport.displayName = 'RegionPassport';
