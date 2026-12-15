import React from 'react';
import {
  BookOpen,
  Compass,
  Landmark,
  Lightbulb,
  Mountain,
  Shuffle,
  Sparkles,
  Star,
  Utensils,
} from 'lucide-react';
import { type ProvinceRecord, REGION_MAP } from '../types/game';
import { MascotOwl } from './MascotOwl';

interface ExploreCardProps {
  province: ProvinceRecord | null;
  lastExploreBonus: number;
  exploredCount: number;
  onStartQuizForProvince: (plate: number) => void;
  onRandomExplore: () => void;
}

export const ExploreCard: React.FC<ExploreCardProps> = ({
  province,
  lastExploreBonus,
  exploredCount,
  onStartQuizForProvince,
  onRandomExplore,
}) => {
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
          className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-sky-500 to-teal-500 hover:from-sky-600 hover:to-teal-600 text-white font-black text-base shadow-md transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-[0.98]"
        >
          <Shuffle className="w-5 h-5" />
          <span>Sürpriz Bir İl Keşfet!</span>
        </button>
      </aside>
    );
  }

  const region = REGION_MAP[province.region_id];
  const plateStr = province.plate_code || String(province.plate).padStart(2, '0');

  return (
    <aside
      key={province.plate}
      className="atlas-card rounded-3xl p-5 flex flex-col gap-3.5 h-full animate-pop-in"
    >
      {/* Province Header Banner */}
      <div
        style={{
          background: `linear-gradient(135deg, ${region.badgeBg} 0%, #FFFFFF 100%)`,
          borderColor: `${region.color}40`,
        }}
        className="rounded-2xl p-4 border-2 flex flex-col gap-2"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              style={{ backgroundColor: region.color }}
              className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-black text-lg shadow-sm shrink-0"
            >
              {plateStr}
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-800 leading-tight">
                {province.name}
              </h2>
              <span
                style={{ backgroundColor: `${region.color}20`, color: region.badgeText }}
                className="inline-flex items-center gap-1 mt-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold"
              >
                <span>{region.emoji}</span>
                <span>{region.name}</span>
              </span>
            </div>
          </div>

          {lastExploreBonus > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-400 text-slate-900 text-xs font-black shadow-xs animate-bounce shrink-0">
              <Star className="w-3.5 h-3.5 fill-white text-white" />
              +{lastExploreBonus} Yıldız!
            </span>
          )}
        </div>

        {province.short_intro && (
          <p className="text-xs sm:text-sm font-bold text-slate-700 leading-snug">
            {province.short_intro}
          </p>
        )}
      </div>

      {/* Info Blocks (Mayer's Segmenting Principle: short, scannable blocks) */}
      <div className="flex-1 flex flex-col gap-2.5 overflow-y-auto custom-scroll pr-0.5">
        {/* Regional Foods & Culture */}
        {province.regional.length > 0 && (
          <div className="rounded-2xl bg-orange-50/75 border border-orange-200/80 p-3">
            <div className="flex items-center gap-1.5 text-xs font-black text-orange-700 uppercase tracking-wide mb-1.5">
              <Utensils className="w-3.5 h-3.5" />
              <span>Yöresel Lezzetler & Kültür</span>
            </div>
            <ul className="space-y-1 text-xs sm:text-sm font-bold text-slate-700 leading-snug">
              {province.regional.slice(0, 2).map((item) => (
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
              {province.historical.slice(0, 2).map((item) => (
                <li key={item} className="flex items-start gap-1.5">
                  <span className="text-violet-500 mt-0.5 shrink-0">🏛️</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Geographical Features */}
        {province.geographical.length > 0 && (
          <div className="rounded-2xl bg-emerald-50/75 border border-emerald-200/80 p-3">
            <div className="flex items-center gap-1.5 text-xs font-black text-emerald-700 uppercase tracking-wide mb-1.5">
              <Mountain className="w-3.5 h-3.5" />
              <span>Coğrafi Özellikler</span>
            </div>
            <ul className="space-y-1 text-xs sm:text-sm font-bold text-slate-700 leading-snug">
              {province.geographical.slice(0, 2).map((fact) => (
                <li key={fact} className="flex items-start gap-1.5">
                  <span className="text-emerald-500 mt-0.5 shrink-0">⛰️</span>
                  <span>{fact}</span>
                </li>
              ))}
            </ul>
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

        {/* MEB Outcomes */}
        {province.meb_outcomes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-slate-500">
              <BookOpen className="w-3.5 h-3.5" />
              MEB Kazanım:
            </span>
            {province.meb_outcomes.map((code) => (
              <span
                key={code}
                className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-extrabold text-slate-600"
              >
                {code.replace('MEB-2018-', '').replace('TYMM-2024-', 'TYMM ')}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Action Buttons */}
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => onStartQuizForProvince(province.plate)}
          className="flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-black text-sm shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.98]"
        >
          <Sparkles className="w-4 h-4" />
          <span>Bu İl Hakkında Soru Çöz!</span>
        </button>
        <button
          type="button"
          onClick={onRandomExplore}
          title="Rastgele başka bir il keşfet"
          className="py-3 px-3.5 rounded-2xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-black text-sm transition-colors cursor-pointer"
        >
          <Shuffle className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
};
