import React from 'react';
import {
  Award,
  Brain,
  Compass,
  Flame,
  HelpCircle,
  Map as MapIcon,
  Route as RouteIcon,
  SearchCheck,
  Shield,
  Shuffle,
  Star,
  Target,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  type AccessibilitySettings,
  type ConnectionStatus,
  type GameMode,
  MODE_CONFIG,
  type StudentProfile,
} from '../types/game';
import { MascotOwl } from './MascotOwl';

interface TopHudProps {
  mode: GameMode;
  onModeChange: (mode: GameMode) => void;
  profile: StudentProfile;
  soundEnabled: boolean;
  onToggleSound: () => void;
  a11y: AccessibilitySettings;
  onOpenA11yMenu: () => void;
  onOpenAiOps: () => void;
  onOpenBadgeModal: () => void;
  onOpenCertificate: () => void;
  connectionStatus: ConnectionStatus;
}

const MODE_ICONS: Record<GameMode, React.ReactNode> = {
  explore: <Compass className="w-4 h-4" />,
  identify_province: <MapIcon className="w-4 h-4" />,
  map_hunt: <Target className="w-4 h-4" />,
  select_true_feature: <SearchCheck className="w-4 h-4" />,
  select_false_feature: <HelpCircle className="w-4 h-4" />,
  adaptive_mix: <Brain className="w-4 h-4" />,
  neighbor_route: <RouteIcon className="w-4 h-4" />,
};

export const TopHud: React.FC<TopHudProps> = ({
  mode,
  onModeChange,
  profile,
  soundEnabled,
  onToggleSound,
  a11y,
  onOpenA11yMenu,
  onOpenAiOps,
  onOpenBadgeModal,
  onOpenCertificate,
  connectionStatus,
}) => {
  const activeA11yCount =
    Number(a11y.dyslexiaMode) + Number(a11y.colorblindMode) + Number(a11y.ttsAutoRead);
  const hasActiveA11y = activeA11yCount > 0;
  return (
    <header className="sticky top-0 z-30 backdrop-blur-md bg-[#FFFDF7]/90 border-b-2 border-[#EFE8D8] print:hidden">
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
            {/* Clickable Anonymous Explorer Nickname & Classroom Pill */}
            <button
              type="button"
              onClick={onOpenBadgeModal}
              title="Kaşif takma adını ve sınıf kodunu düzenle"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-indigo-50 hover:bg-indigo-100 border-2 border-indigo-200 text-indigo-900 font-black text-xs sm:text-sm shadow-xs transition-all cursor-pointer active:scale-95"
            >
              <span aria-hidden="true">🦊</span>
              <span className="max-w-[115px] sm:max-w-[140px] truncate">
                {profile.nickname || 'Minik Kaşif'}
              </span>
              {profile.classroom_code && (
                <span className="px-1.5 py-0.5 rounded-lg bg-indigo-600 text-white text-[10px] font-black tracking-wide">
                  {profile.classroom_code}
                </span>
              )}
            </button>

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

            {/* Streak Shield Pill (Non-Anxiety Gamification) */}
            <div
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-2xl border-2 font-black text-sm shadow-xs transition-colors ${
                (profile.streak_shields ?? 0) > 0
                  ? 'bg-violet-50 border-violet-200 text-violet-800'
                  : 'bg-slate-50 border-slate-200 text-slate-400'
              }`}
              title="Seri Kalkanı: 1 yanlışta serini korur!"
            >
              <Shield
                className={`w-4 h-4 ${
                  (profile.streak_shields ?? 0) > 0
                    ? 'fill-violet-200 text-violet-600'
                    : 'text-slate-400'
                }`}
              />
              <span>{profile.streak_shields ?? 0}</span>
            </div>

            {/* Quick Certificate Button */}
            <button
              type="button"
              onClick={onOpenCertificate}
              aria-label="Türkiye Kaşifi Başarı Sertifikamı aç"
              title="Başarı Sertifikam (İndir / Yazdır)"
              className="btn-3d-sm flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-2xl bg-amber-100 hover:bg-amber-200 border-2 border-amber-300 text-amber-950 font-black text-xs sm:text-sm cursor-pointer"
            >
              <Award className="w-4 h-4 text-amber-600" />
              <span className="hidden lg:inline">Sertifikam</span>
            </button>

            {/* Explorer Rank Badge */}
            <div
              className="hidden xl:flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-sky-50 border-2 border-sky-200 text-sky-800 font-extrabold text-xs sm:text-sm"
              title="Kaşif Rütben"
            >
              <Shuffle className="w-3.5 h-3.5 text-sky-500" />
              <span>{profile.explorer_rank}</span>
            </div>

            {/* Accessibility Quick-Menu Trigger (WCAG 2.1 AA+) */}
            <button
              type="button"
              onClick={onOpenA11yMenu}
              aria-label="Erişilebilirlik ayarlarını aç"
              title="Disleksi dostu mod, renk körlüğü paleti ve Türkçe sesli okuma"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border-2 font-black text-xs sm:text-sm shadow-xs transition-all cursor-pointer active:scale-95 ${
                hasActiveA11y
                  ? 'bg-sky-100 border-sky-400 text-sky-950 ring-2 ring-sky-200/80 hover:bg-sky-200/80'
                  : 'bg-white border-slate-200 text-slate-700 hover:border-sky-300 hover:bg-sky-50/70'
              }`}
            >
              <span aria-hidden="true">♿</span>
              <span>Erişilebilirlik</span>
              {hasActiveA11y && (
                <span className="px-1.5 py-0.2 rounded-full bg-sky-600 text-white text-[10px] font-black">
                  {activeA11yCount}
                </span>
              )}
            </button>

            {/* Sound Toggle */}
            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? 'Sesi kapat' : 'Sesi aç'}
              title={soundEnabled ? 'Sesler Açık' : 'Sesler Kapalı'}
              className="p-2 rounded-2xl bg-white border-2 border-slate-200 text-slate-600 hover:border-amber-300 hover:text-amber-600 transition-colors cursor-pointer"
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {/* Teacher & Technical Panel Trigger (Subtle, non-distracting for kids) */}
            <button
              type="button"
              onClick={onOpenAiOps}
              title="Öğretmen Özeti ve Teknik YZ Denetimi"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-slate-100 hover:bg-slate-200 border-2 border-slate-200 text-slate-700 font-extrabold text-xs sm:text-sm transition-all cursor-pointer active:scale-95"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  connectionStatus.mode === 'live' ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
              />
              <span aria-hidden="true">👩‍🏫</span>
              <span>Öğretmen</span>
            </button>
          </div>
        </div>

        {/* Mode Selector Pills (7 Modes) */}
        <nav
          aria-label="Oyun Modları"
          className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-0.5 custom-scroll"
        >
          {MODE_CONFIG.map((item) => {
            const isActive = mode === item.id;
            const isRouteMode = item.id === 'neighbor_route';
            const isMapHunt = item.id === 'map_hunt';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onModeChange(item.id)}
                style={
                  isActive
                    ? isRouteMode
                      ? {
                          background: 'linear-gradient(135deg, #6366F1 0%, #10B981 100%)',
                          borderColor: '#4F46E5',
                        }
                      : isMapHunt
                        ? {
                            background: 'linear-gradient(135deg, #EC4899 0%, #F97316 100%)',
                            borderColor: '#DB2777',
                          }
                        : {
                            backgroundColor: item.accent,
                            borderColor: item.accent,
                          }
                    : undefined
                }
                className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-extrabold border-2 transition-all cursor-pointer ${
                  isActive
                    ? 'text-white shadow-md scale-[1.02]'
                    : isMapHunt
                      ? 'bg-pink-50/80 text-pink-800 border-pink-200 hover:border-pink-400 hover:bg-pink-50'
                      : isRouteMode
                        ? 'bg-indigo-50/70 text-indigo-800 border-indigo-200 hover:border-indigo-400 hover:bg-indigo-50'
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
