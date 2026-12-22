import React, { useEffect, useState } from 'react';
import {
  type AccessibilitySettings,
  type ConnectionStatus,
  type GameMode,
  type StudentProfile,
} from '../types/game';
import { MascotOwl } from './MascotOwl';
import { UniversalAccessibilityIcon } from './UniversalAccessibilityIcon';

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
  avatarEmoji?: string;
  onOpenOnboarding?: () => void;
}

interface GamePillConfig {
  id: GameMode;
  emoji: string;
  label: string;
  activeStyle: React.CSSProperties;
  inactiveClass: string;
}

const TEAM_ARENA_MODE = 'team_arena' as unknown as GameMode;

const PLAY_MODE_PILLS: GamePillConfig[] = [
  {
    id: 'map_hunt',
    emoji: '🎯',
    label: 'Haritada Bul',
    activeStyle: {
      background: 'linear-gradient(135deg, #EC4899 0%, #F97316 100%)',
      borderColor: '#DB2777',
    },
    inactiveClass:
      'bg-pink-50/85 text-pink-900 border-pink-200 hover:border-pink-400 hover:bg-pink-100/70',
  },
  {
    id: 'identify_province',
    emoji: '❓',
    label: 'Bu İlin Adı Ne?',
    activeStyle: {
      backgroundColor: '#F59E0B',
      borderColor: '#D97706',
    },
    inactiveClass:
      'bg-amber-50/85 text-amber-900 border-amber-200 hover:border-amber-400 hover:bg-amber-100/70',
  },
  {
    id: 'select_true_feature',
    emoji: '✅',
    label: 'Özelliği Bul',
    activeStyle: {
      backgroundColor: '#10B981',
      borderColor: '#059669',
    },
    inactiveClass:
      'bg-emerald-50/85 text-emerald-900 border-emerald-200 hover:border-emerald-400 hover:bg-emerald-100/70',
  },
  {
    id: 'select_false_feature',
    emoji: '🔍',
    label: 'Farklı Olanı Bul',
    activeStyle: {
      backgroundColor: '#8B5CF6',
      borderColor: '#7C3AED',
    },
    inactiveClass:
      'bg-violet-50/85 text-violet-900 border-violet-200 hover:border-violet-400 hover:bg-violet-100/70',
  },
  {
    id: 'neighbor_route',
    emoji: '🧭',
    label: 'Komşu Rotası',
    activeStyle: {
      background: 'linear-gradient(135deg, #6366F1 0%, #10B981 100%)',
      borderColor: '#4F46E5',
    },
    inactiveClass:
      'bg-indigo-50/85 text-indigo-900 border-indigo-200 hover:border-indigo-400 hover:bg-indigo-100/70',
  },
  {
    id: 'adaptive_mix',
    emoji: '🦉',
    label: 'Akıllı Karma',
    activeStyle: {
      backgroundColor: '#F97316',
      borderColor: '#EA580C',
    },
    inactiveClass:
      'bg-orange-50/85 text-orange-900 border-orange-200 hover:border-orange-400 hover:bg-orange-100/70',
  },
  {
    id: TEAM_ARENA_MODE,
    emoji: '👥',
    label: '2 Takım',
    activeStyle: {
      background: 'linear-gradient(135deg, #0284C7 0%, #F97316 100%)',
      borderColor: '#0369A1',
    },
    inactiveClass:
      'bg-sky-50/85 text-sky-900 border-sky-200 hover:border-sky-400 hover:bg-sky-100/70',
  },
];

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
  avatarEmoji = '🦊',
  onOpenOnboarding,
}) => {
  const [lastGameMode, setLastGameMode] = useState<GameMode>('map_hunt');

  useEffect(() => {
    if (mode !== 'explore') {
      setLastGameMode(mode);
    }
  }, [mode]);

  const isExploreMode = mode === 'explore';
  const activeA11yCount =
    Number(a11y.dyslexiaMode) + Number(a11y.colorblindMode) + Number(a11y.ttsAutoRead);
  const hasActiveA11y = activeA11yCount > 0;

  const handleOpenPlayDoor = () => {
    if (isExploreMode) {
      onModeChange(lastGameMode);
    }
  };

  return (
    <header className="sticky top-0 z-30 backdrop-blur-md bg-[#FFFDF7]/92 border-b-2 border-[#EFE8D8] print:hidden">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-2 flex flex-col gap-2">
        {/* Row 1: Clean, Joyful, Low-Clutter Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          {/* Left: Brand Logo */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="shrink-0">
              <MascotOwl mood="happy" size={38} />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="text-base sm:text-lg font-black tracking-tight text-slate-800 leading-none">
                  KaşifHarita <span className="text-amber-500">AI</span>
                </h1>
                <span className="hidden xl:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-700 border border-emerald-200">
                  3-4. Sınıf MEB
                </span>
              </div>
              <span className="xl:hidden inline-block text-[10px] font-extrabold text-emerald-700 leading-none mt-0.5">
                3-4. Sınıf MEB
              </span>
            </div>
          </div>

          {/* Center: 2 HUGE Joyful Primary Doors (Hick's Law) */}
          <div
            role="tablist"
            aria-label="Ana Modlar"
            className="order-3 lg:order-2 w-full lg:w-auto flex items-center justify-center bg-[#F4EFE2] p-1 rounded-2xl border-2 border-[#E7DEC8] shadow-inner gap-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={isExploreMode}
              onClick={() => onModeChange('explore')}
              className={`flex-1 lg:flex-initial btn-3d-sm flex items-center justify-center gap-2 px-4 sm:px-5 py-2 rounded-xl text-sm sm:text-[15px] font-black transition-all cursor-pointer ${
                isExploreMode
                  ? 'bg-gradient-to-r from-sky-500 to-teal-500 border-sky-700 text-white shadow-md scale-[1.01]'
                  : 'bg-white/80 border-slate-200 text-slate-700 hover:bg-white hover:text-sky-700'
              }`}
            >
              <span className="text-base sm:text-lg leading-none" aria-hidden="true">
                🧭
              </span>
              <span>Haritayı Keşfet</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={!isExploreMode}
              onClick={handleOpenPlayDoor}
              className={`flex-1 lg:flex-initial btn-3d-sm flex items-center justify-center gap-2 px-4 sm:px-5 py-2 rounded-xl text-sm sm:text-[15px] font-black transition-all cursor-pointer ${
                !isExploreMode
                  ? 'bg-gradient-to-r from-amber-500 via-orange-500 to-pink-500 border-orange-700 text-white shadow-md scale-[1.01]'
                  : 'bg-white/80 border-slate-200 text-slate-700 hover:bg-white hover:text-orange-700'
              }`}
            >
              <span className="text-base sm:text-lg leading-none" aria-hidden="true">
                🎮
              </span>
              <span>Oyun Oyna</span>
            </button>
          </div>

          {/* Right: Explorer Pill + Compact Stats + Sleek Icon-Only Utilities */}
          <div className="order-2 lg:order-3 flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">
            {/* Explorer Avatar & Nickname Pill */}
            <button
              type="button"
              onClick={onOpenBadgeModal}
              title="Kaşif takma adını ve sınıf kodunu düzenle"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border-2 border-indigo-200 text-indigo-900 font-black text-xs sm:text-sm shadow-xs transition-all cursor-pointer active:scale-95"
            >
              <span className="text-base leading-none" aria-hidden="true">
                {avatarEmoji}
              </span>
              <span className="max-w-[92px] sm:max-w-[125px] truncate">
                {profile.nickname || 'Minik Kaşif'}
              </span>
              {profile.classroom_code && (
                <span className="px-1.5 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-black tracking-wide">
                  {profile.classroom_code}
                </span>
              )}
            </button>

            {/* Compact Stats Group: Stars + Streak + Shield */}
            <div
              className="flex items-center divide-x divide-amber-200/80 rounded-xl bg-amber-50/90 border-2 border-amber-200 shadow-xs text-xs sm:text-sm font-black tabular-nums"
              aria-label="Kaşif İstatistikleri"
            >
              <span
                className="flex items-center gap-1 px-2 py-1 text-amber-800"
                title="Toplam Kaşif Yıldızın"
              >
                <span aria-hidden="true">⭐</span>
                <span>{profile.stars}</span>
              </span>
              <span
                className={`flex items-center gap-1 px-2 py-1 ${
                  profile.streak > 0 ? 'text-orange-700' : 'text-slate-400'
                }`}
                title="Doğru Cevap Serisi"
              >
                <span aria-hidden="true">🔥</span>
                <span>{profile.streak}</span>
              </span>
              <span
                className={`flex items-center gap-1 px-2 py-1 ${
                  (profile.streak_shields ?? 0) > 0 ? 'text-violet-700' : 'text-slate-400'
                }`}
                title="Seri Kalkanı: 1 yanlışta serini korur!"
              >
                <span aria-hidden="true">🛡️</span>
                <span>{profile.streak_shields ?? 0}</span>
              </span>
            </div>

            {/* Sleek Compact Icon-Only Utility Buttons */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onOpenCertificate}
                title="Başarı Sertifikam"
                aria-label="Başarı Sertifikam"
                className="p-2 rounded-xl bg-amber-100/90 hover:bg-amber-200 border-2 border-amber-300 text-base leading-none transition-all cursor-pointer active:scale-95"
              >
                <span aria-hidden="true">🏅</span>
              </button>

              <button
                type="button"
                onClick={onOpenA11yMenu}
                title="Görünüm ve Erişilebilirlik"
                aria-label="Görünüm ve Erişilebilirlik"
                className={`relative p-2 rounded-xl border-2 leading-none flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
                  hasActiveA11y
                    ? 'bg-sky-100 border-sky-400 text-sky-700 ring-2 ring-sky-200/80 hover:bg-sky-200/80'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700'
                }`}
              >
                <UniversalAccessibilityIcon className="w-4 h-4" />
                {hasActiveA11y && (
                  <span
                    aria-label={`${activeA11yCount} erişilebilirlik özelliği aktif`}
                    className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-sky-600 text-white text-[9px] font-black flex items-center justify-center shadow-xs"
                  >
                    {activeA11yCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleSound}
                title="Sesler"
                aria-label={soundEnabled ? 'Sesleri kapat' : 'Sesleri aç'}
                className={`p-2 rounded-xl border-2 text-base leading-none transition-all cursor-pointer active:scale-95 ${
                  soundEnabled
                    ? 'bg-white border-slate-200 hover:border-amber-300 hover:bg-amber-50'
                    : 'bg-slate-100 border-slate-200 opacity-75 hover:opacity-100'
                }`}
              >
                <span aria-hidden="true">{soundEnabled ? '🔊' : '🔇'}</span>
              </button>

              {onOpenOnboarding && (
                <button
                  type="button"
                  onClick={onOpenOnboarding}
                  title="Hoş Geldin Turu"
                  aria-label="Hoş Geldin Turu"
                  className="p-2 rounded-xl bg-white hover:bg-violet-50 border-2 border-slate-200 hover:border-violet-300 text-base leading-none transition-all cursor-pointer active:scale-95"
                >
                  <span aria-hidden="true">❓</span>
                </button>
              )}

              {/* Subtle Teacher Panel Button */}
              <button
                type="button"
                onClick={onOpenAiOps}
                title="Öğretmen Özeti ve Teknik YZ Denetimi"
                aria-label="Öğretmen Paneli"
                className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-slate-200 text-slate-700 font-extrabold text-xs leading-none transition-all cursor-pointer active:scale-95"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    connectionStatus.mode === 'live' ? 'bg-emerald-500' : 'bg-amber-400'
                  }`}
                />
                <span className="text-sm leading-none" aria-hidden="true">
                  👩‍🏫
                </span>
                <span className="hidden sm:inline">Öğretmen</span>
              </button>
            </div>
          </div>
        </div>

        {/* Row 2: Progressive Disclosure — ONLY rendered when mode !== 'explore' */}
        {!isExploreMode && (
          <nav
            aria-label="Oyun Modları"
            className="animate-pop-in flex flex-wrap items-center justify-center sm:justify-start gap-1.5 pt-1.5 border-t border-[#EFE8D8]"
          >
            {PLAY_MODE_PILLS.map((pill) => {
              const isActive = mode === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => onModeChange(pill.id)}
                  style={isActive ? pill.activeStyle : undefined}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-extrabold border-2 transition-all cursor-pointer ${
                    isActive
                      ? 'text-white shadow-md scale-[1.03]'
                      : `${pill.inactiveClass} hover:scale-[1.01]`
                  }`}
                >
                  <span aria-hidden="true">{pill.emoji}</span>
                  <span>{pill.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </header>
  );
};
