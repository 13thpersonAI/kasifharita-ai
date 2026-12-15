import React from 'react';
import {
  Brain,
  Compass,
  Flame,
  HelpCircle,
  Map as MapIcon,
  SearchCheck,
  Shuffle,
  SlidersHorizontal,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { type ConnectionStatus, type GameMode, MODE_CONFIG, type StudentProfile } from '../types/game';
import { MascotOwl } from './MascotOwl';

interface TopHudProps {
  mode: GameMode;
  onModeChange: (mode: GameMode) => void;
  profile: StudentProfile;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenAiOps: () => void;
  connectionStatus: ConnectionStatus;
}

const MODE_ICONS: Record<GameMode, React.ReactNode> = {
  explore: <Compass className="w-4 h-4" />,
  identify_province: <MapIcon className="w-4 h-4" />,
  select_true_feature: <SearchCheck className="w-4 h-4" />,
  select_false_feature: <HelpCircle className="w-4 h-4" />,
  adaptive_mix: <Brain className="w-4 h-4" />,
};

export const TopHud: React.FC<TopHudProps> = ({
  mode,
  onModeChange,
  profile,
  soundEnabled,
  onToggleSound,
  onOpenAiOps,
  connectionStatus,
}) => {
  return (
    <header className="sticky top-0 z-30 backdrop-blur-md bg-[#FFFDF7]/90 border-b-2 border-[#EFE8D8]">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-2.5 flex flex-col gap-2.5">
        {/* Top Row: Brand + Gamification Stats + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Brand Logo */}
          <div className="flex items-center gap-2.5">
            <div className="shrink-0">
              <MascotOwl mood="happy" size={44} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-black tracking-tight text-slate-800 leading-none">
                  KaşifHarita <span className="text-amber-500">AI</span>
                </h1>
                <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-700 border border-emerald-200">
                  3-4. Sınıf MEB
                </span>
              </div>
              <p className="text-[11px] sm:text-xs font-bold text-slate-500 mt-0.5">
                Türkiye 81 İl Etkileşimli Coğrafya Atlası
              </p>
            </div>
          </div>

          {/* Right HUD Stats & Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Stars Pill */}
            <div
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-amber-50 border-2 border-amber-200 text-amber-800 font-black text-sm shadow-xs"
              title="Toplam Kaşif Yıldızın"
            >
              <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
              <span>{profile.stars}</span>
            </div>

            {/* Streak Pill */}
            <div
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border-2 font-black text-sm shadow-xs transition-colors ${
                profile.streak > 0
                  ? 'bg-orange-50 border-orange-200 text-orange-700'
                  : 'bg-slate-50 border-slate-200 text-slate-500'
              }`}
              title="Doğru Cevap Serisi"
            >
              <Flame
                className={`w-4 h-4 ${
                  profile.streak > 0 ? 'fill-orange-400 text-orange-500' : 'text-slate-400'
                }`}
              />
              <span>{profile.streak}</span>
            </div>

            {/* Explorer Rank Badge */}
            <div
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-sky-50 border-2 border-sky-200 text-sky-800 font-extrabold text-xs sm:text-sm"
              title="Kaşif Rütben"
            >
              <Shuffle className="w-3.5 h-3.5 text-sky-500" />
              <span>{profile.explorer_rank}</span>
            </div>

            {/* Sound Toggle */}
            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? 'Sesi kapat' : 'Sesi aç'}
              title={soundEnabled ? 'Sesler Açık' : 'Sesler Kapalı'}
              className="p-2 rounded-2xl bg-white border-2 border-slate-200 text-slate-600 hover:border-amber-300 hover:text-amber-600 transition-colors cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
            </button>

            {/* Teacher & AI Ops Drawer Trigger */}
            <button
              type="button"
              onClick={onOpenAiOps}
              className="flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs sm:text-sm shadow-sm transition-all cursor-pointer active:scale-95"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  connectionStatus.mode === 'live' ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Öğretmen & YZ Paneli</span>
            </button>
          </div>
        </div>

        {/* Mode Selector Pills */}
        <nav aria-label="Oyun Modları" className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-0.5 custom-scroll">
          {MODE_CONFIG.map((item) => {
            const isActive = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onModeChange(item.id)}
                style={
                  isActive
                    ? {
                        backgroundColor: item.accent,
                        borderColor: item.accent,
                      }
                    : undefined
                }
                className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-extrabold border-2 transition-all cursor-pointer ${
                  isActive
                    ? 'text-white shadow-md scale-[1.02]'
                    : 'bg-white text-slate-700 border-[#EAE3D2] hover:border-slate-300 hover:bg-amber-50/50'
                }`}
              >
                {MODE_ICONS[item.id]}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
