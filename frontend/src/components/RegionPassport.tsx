import React from 'react';
import { Award, CheckCircle2, Sparkles } from 'lucide-react';
import { type RegionId, REGIONS, type StudentProfile } from '../types/game';

interface RegionPassportProps {
  profile: StudentProfile;
  selectedRegion: RegionId | 'all';
  onSelectRegion: (region: RegionId | 'all') => void;
  exploredByRegion: Record<RegionId, number>;
}

export const RegionPassport: React.FC<RegionPassportProps> = ({
  profile,
  selectedRegion,
  onSelectRegion,
  exploredByRegion,
}) => {
  const badgeMap = new Map(profile.badges.map((b) => [b.region_id, b]));

  return (
    <section
      aria-label="7 Bölge Kaşif Pasaportu"
      className="atlas-card rounded-3xl p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-600">
            <Award className="w-4.5 h-4.5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-800 leading-tight">
              7 Bölge Kaşif Pasaportu
            </h2>
            <p className="text-xs font-bold text-slate-500">
              Bölgeleri keşfet ve soruları bilerek pasaport damgalarını aç!
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            YZ Önerisi: {profile.recommended_region_name}
          </span>
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800">
            Açılan Damga: {profile.unlocked_badges.length}/7
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {REGIONS.map((region) => {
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
                borderColor: isSelected ? region.color : isMastered ? `${region.color}88` : '#ECE5D5',
                backgroundColor: isSelected ? region.badgeBg : '#FFFFFF',
              }}
              className={`relative text-left rounded-2xl p-3 border-2 transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 flex flex-col gap-2 ${
                isSelected ? 'shadow-sm' : ''
              }`}
            >
              {/* Top row: emoji + stamp */}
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

              {/* Region Name & Badge */}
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

              {/* BKT Mastery Progress Bar */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-extrabold text-slate-600">
                  <span>BKT P(L)</span>
                  <span style={{ color: region.badgeText }}>%{mastery}</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(8, mastery))}%`,
                      backgroundColor: region.color,
                    }}
                    className="h-full rounded-full transition-all duration-500"
                  />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
