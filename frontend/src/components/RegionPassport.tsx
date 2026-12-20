import React, { useState } from 'react';
import { Award, CalendarCheck2, CheckCircle2, Medal, Sparkles, Star } from 'lucide-react';
import { getRegionPalette } from '../services/a11y';
import { type RegionId, REGIONS, type StudentProfile } from '../types/game';

interface RegionPassportProps {
  profile: StudentProfile;
  selectedRegion: RegionId | 'all';
  onSelectRegion: (region: RegionId | 'all') => void;
  exploredByRegion: Record<RegionId, number>;
  colorblindMode?: boolean;
  onOpenCertificate?: () => void;
}

type PassportTab = 'regions' | 'thematic' | 'quests';

export const RegionPassport: React.FC<RegionPassportProps> = ({
  profile,
  selectedRegion,
  onSelectRegion,
  exploredByRegion,
  colorblindMode = false,
  onOpenCertificate,
}) => {
  const [activeTab, setActiveTab] = useState<PassportTab>('regions');
  const badgeMap = new Map(profile.badges.map((b) => [b.region_id, b]));
  const thematicBadges = profile.thematic_badges ?? [];
  const dailyQuests = profile.daily_quests ?? [];

  const unlockedThematicCount = thematicBadges.filter((b) => b.unlocked).length;
  const completedQuestsCount = dailyQuests.filter((q) => q.completed).length;

  return (
    <section
      aria-label="Kaşif Pasaportu, Tematik Rozetler ve Günlük Görevler"
      className="atlas-card rounded-3xl p-4 sm:p-5 print:hidden"
    >
      {/* Header Row + Crisp 3-Tab Pill Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
            {activeTab === 'regions' ? (
              <Award className="w-5 h-5" />
            ) : activeTab === 'thematic' ? (
              <Medal className="w-5 h-5" />
            ) : (
              <CalendarCheck2 className="w-5 h-5" />
            )}
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-800 leading-tight">
              {activeTab === 'regions'
                ? '7 Bölge Kaşif Pasaportu'
                : activeTab === 'thematic'
                  ? 'Tematik Rozet Albümü'
                  : 'Günün Kaşif Görevleri'}
            </h2>
            <p className="text-xs font-bold text-slate-500">
              {activeTab === 'regions'
                ? 'Bölgeleri keşfet ve soruları bilerek pasaport damgalarını aç!'
                : activeTab === 'thematic'
                  ? 'Özel il koleksiyonlarını ve rotaları tamamlayarak altın rozetler kazan!'
                  : 'Günlük hedefleri tamamla, ekstra Kaşif Yıldızlarını topla!'}
            </p>
          </div>
        </div>

        {/* Right Controls: 3-Tab Pill Switcher + Certificate Button */}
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
                  activeTab === 'thematic' ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'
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
          </div>
        </div>
      </div>

      {/* TAB 1: 7 Bölge Pasaportu */}
      {activeTab === 'regions' && (
        <div className="space-y-3 animate-pop-in">
          <div className="flex flex-wrap items-center justify-end gap-2 text-xs font-extrabold">
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              YZ Önerisi: {profile.recommended_region_name}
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
                        title="Vygotsky ZPD Önerilen Bölge"
                      >
                        ZPD ★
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
                      <span>BKT P(L)</span>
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
    </section>
  );
};
