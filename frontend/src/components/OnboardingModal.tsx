import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Loader2, ShieldCheck, Sparkles } from 'lucide-react';
import { EXPLORER_AVATARS } from '../data/stamps';
import { sound } from '../services/sound';
import { MascotOwl } from './MascotOwl';

export type OnboardingLaunchAction = 'ankara' | 'map_hunt';

interface OnboardingModalProps {
  open: boolean;
  initialAvatar: string;
  initialNickname: string;
  onComplete: (params: {
    avatarEmoji: string;
    nickname: string;
    action: OnboardingLaunchAction;
  }) => Promise<void> | void;
  onSkip: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  initialAvatar,
  initialNickname,
  onComplete,
  onSkip,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedAvatar, setSelectedAvatar] = useState<string>(
    initialAvatar || EXPLORER_AVATARS[0]?.emoji || '🦊'
  );
  const [nickname, setNickname] = useState<string>(initialNickname || '');
  const [launching, setLaunching] = useState<OnboardingLaunchAction | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setLaunching(null);
    const matching =
      EXPLORER_AVATARS.find((a) => a.emoji === initialAvatar) ?? EXPLORER_AVATARS[0];
    setSelectedAvatar(matching?.emoji ?? '🦊');
    setNickname(
      initialNickname && initialNickname !== 'Minik Kaşif'
        ? initialNickname
        : matching?.defaultNickname ?? 'Gezgin Tilki'
    );
  }, [open, initialAvatar, initialNickname]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !launching) {
        onSkip();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, launching, onSkip]);

  if (!open) return null;

  const defaultNicknames = new Set([
    '',
    'Minik Kaşif',
    ...EXPLORER_AVATARS.map((a) => a.defaultNickname),
  ]);

  const handleSelectAvatar = (emoji: string, defaultNick: string) => {
    sound.playPop();
    setSelectedAvatar(emoji);
    if (defaultNicknames.has(nickname.trim())) {
      setNickname(defaultNick);
    }
  };

  const activeAvatarObj =
    EXPLORER_AVATARS.find((a) => a.emoji === selectedAvatar) ?? EXPLORER_AVATARS[0];
  const resolvedNickname =
    nickname.trim().slice(0, 24) || activeAvatarObj?.defaultNickname || 'Gezgin Tilki';

  const handleLaunch = async (action: OnboardingLaunchAction) => {
    if (launching) return;
    setLaunching(action);
    sound.playCorrect();
    try {
      await onComplete({
        avatarEmoji: selectedAvatar,
        nickname: resolvedNickname,
        action,
      });
    } finally {
      setLaunching(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-sm print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="KaşifHarita AI Hoş Geldin Rehberi"
    >
      <div className="w-full max-w-lg rounded-3xl bg-[#FFFDF7] border-2 border-[#EAE3D2] shadow-2xl overflow-hidden animate-pop-in">
        {/* Joyful Top Welcome Header */}
        <div className="relative px-5 py-4 bg-gradient-to-r from-amber-400 via-amber-400 to-orange-400 text-slate-950">
          {/* Discreet Top-Right Skip Button */}
          <button
            type="button"
            disabled={Boolean(launching)}
            onClick={() => {
              sound.playPop();
              onSkip();
            }}
            className="absolute top-3.5 right-3.5 px-3 py-1 rounded-full bg-white/55 hover:bg-white/85 text-slate-900 text-xs font-black transition-colors cursor-pointer disabled:opacity-50"
          >
            Atla →
          </button>

          <div className="flex items-center gap-3.5 pr-16">
            <div className="bg-white/90 rounded-2xl p-1 shadow-sm shrink-0">
              <MascotOwl mood="celebrating" size={56} />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/75 text-amber-950 text-[11px] font-black mb-1">
                <Sparkles className="w-3 h-3 text-amber-600" />
                <span>Adım {step} / 2</span>
              </div>
              <h2 className="text-lg sm:text-xl font-black leading-tight text-slate-900">
                {step === 1 ? 'Hayvan Dostunu Seç!' : 'İlk Görevin Hazır!'}
              </h2>
              <p className="text-xs sm:text-sm font-extrabold text-amber-950/85 mt-0.5">
                {step === 1
                  ? 'Türkiye macerana eşlik edecek dostunu seç!'
                  : `Hoş geldin ${selectedAvatar} ${resolvedNickname}!`}
              </p>
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6">
          {step === 1 ? (
            <div className="space-y-4 animate-pop-in">
              {/* 4 Chunky 3D Animal Avatar Cards */}
              <div className="grid grid-cols-2 gap-3">
                {EXPLORER_AVATARS.map((avatar) => {
                  const isSelected = selectedAvatar === avatar.emoji;
                  return (
                    <button
                      key={avatar.id}
                      type="button"
                      onClick={() => handleSelectAvatar(avatar.emoji, avatar.defaultNickname)}
                      aria-pressed={isSelected}
                      className={`btn-3d relative rounded-2xl p-3.5 border-2 text-left flex items-center gap-3 cursor-pointer ${
                        isSelected
                          ? 'bg-gradient-to-br from-amber-50 to-orange-50 border-amber-500 ring-2 ring-amber-200 shadow-md'
                          : 'bg-white border-[#E5DEC9] hover:border-amber-300 hover:bg-amber-50/40'
                      }`}
                    >
                      <span
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center text-3xl shrink-0 border-2 ${
                          isSelected
                            ? 'bg-white border-amber-300 shadow-xs'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                        aria-hidden="true"
                      >
                        {avatar.emoji}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-black text-slate-800 leading-tight">
                          {avatar.label}
                        </div>
                        <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                          Kaşif Dostun
                        </div>
                      </div>
                      {isSelected && (
                        <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-xs">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Optional Short Nickname Input (Zero PII) */}
              <div className="space-y-1.5">
                <label
                  htmlFor="onboarding-nickname"
                  className="flex items-center justify-between text-xs font-black text-slate-700"
                >
                  <span>Kaşif Takma Adın (İsteğe Bağlı)</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-700">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Sadece oyun takma adın!
                  </span>
                </label>
                <div className="relative">
                  <span
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xl pointer-events-none"
                    aria-hidden="true"
                  >
                    {selectedAvatar}
                  </span>
                  <input
                    id="onboarding-nickname"
                    type="text"
                    maxLength={24}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Örn: Gezgin Tilki"
                    className="w-full pl-11 pr-4 py-2.5 rounded-2xl bg-white border-2 border-[#E5DEC9] focus:border-amber-400 focus:outline-none text-sm font-black text-slate-800"
                  />
                </div>
              </div>

              {/* Next Step Button */}
              <button
                type="button"
                onClick={() => {
                  sound.playPop();
                  setStep(2);
                }}
                className="btn-3d w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 border-emerald-700 text-white font-black text-base shadow-md cursor-pointer flex items-center justify-center gap-2"
              >
                <span>Maceraya Hazırım!</span>
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>
          ) : (
            <div className="space-y-4 animate-pop-in">
              <p className="text-center text-sm sm:text-base font-extrabold text-slate-700">
                Hangi harita macerasıyla başlamak istersin?
              </p>

              {/* 2 Giant Tactile 3D Launch Buttons */}
              <div className="grid grid-cols-1 gap-3">
                <button
                  type="button"
                  disabled={Boolean(launching)}
                  onClick={() => void handleLaunch('ankara')}
                  className="btn-3d w-full p-4 rounded-2xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-600 hover:to-indigo-600 border-indigo-700 text-white text-left shadow-md cursor-pointer flex items-center gap-3.5 disabled:opacity-70"
                >
                  <span
                    className="w-13 h-13 rounded-2xl bg-white/20 flex items-center justify-center text-3xl shrink-0"
                    aria-hidden="true"
                  >
                    🏛️
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-base sm:text-lg font-black leading-tight">
                      🏛️ Başkent Ankara&apos;yı Keşfet!
                    </div>
                    <div className="text-xs font-bold text-sky-100 mt-0.5">
                      İlk hatıra pulunu 5 saniyede kazan!
                    </div>
                  </div>
                  {launching === 'ankara' ? (
                    <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                  ) : (
                    <ArrowRight className="w-5 h-5 shrink-0" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={Boolean(launching)}
                  onClick={() => void handleLaunch('map_hunt')}
                  className="btn-3d w-full p-4 rounded-2xl bg-gradient-to-r from-pink-500 to-orange-500 hover:from-pink-600 hover:to-orange-600 border-rose-700 text-white text-left shadow-md cursor-pointer flex items-center gap-3.5 disabled:opacity-70"
                >
                  <span
                    className="w-13 h-13 rounded-2xl bg-white/20 flex items-center justify-center text-3xl shrink-0"
                    aria-hidden="true"
                  >
                    🎯
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-base sm:text-lg font-black leading-tight">
                      🎯 Hemen İlk Oyuna Başla!
                    </div>
                    <div className="text-xs font-bold text-orange-100 mt-0.5">
                      Sıcak-soğuk radar ile haritada il bul!
                    </div>
                  </div>
                  {launching === 'map_hunt' ? (
                    <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                  ) : (
                    <ArrowRight className="w-5 h-5 shrink-0" />
                  )}
                </button>
              </div>

              {/* Back to Step 1 */}
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  disabled={Boolean(launching)}
                  onClick={() => {
                    sound.playPop();
                    setStep(1);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-extrabold text-xs cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Dostunu Değiştir</span>
                </button>
                <span className="text-[11px] font-bold text-slate-400">
                  İstediğin zaman ? ile açabilirsin
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
