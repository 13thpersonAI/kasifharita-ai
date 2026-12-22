import React, { useEffect } from 'react';
import { Sparkles, X } from 'lucide-react';
import type { RegionId } from '../types/game';

export interface StampToastItem {
  plate: number;
  provinceName: string;
  regionId: RegionId;
  title: string;
  emoji: string;
  tagline: string;
  stampColor: string;
}

interface StampToastProps {
  stamp: StampToastItem | null;
  onDismiss: () => void;
}

export const StampToast: React.FC<StampToastProps> = ({ stamp, onDismiss }) => {
  useEffect(() => {
    if (!stamp) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [stamp, onDismiss]);

  if (!stamp) return null;

  const formattedPlate = String(stamp.plate).padStart(2, '0');

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 right-4 sm:right-6 z-50 max-w-sm w-[calc(100vw-2rem)] animate-pop-in print:hidden"
    >
      <div
        style={{
          borderColor: stamp.stampColor,
          boxShadow: `0 14px 32px -10px ${stamp.stampColor}66, 0 4px 12px -4px rgba(15, 23, 42, 0.16)`,
        }}
        className="relative rounded-3xl bg-[#FFFDF7] border-2 p-3.5 overflow-hidden"
      >
        {/* Perforated vintage postal stamp inner border */}
        <div
          style={{ borderColor: `${stamp.stampColor}55` }}
          className="rounded-2xl border-2 border-dashed p-3 bg-gradient-to-br from-white via-[#FFFDF7] to-amber-50/50 flex items-center gap-3"
        >
          {/* Stamp Emoji Medallion */}
          <div
            style={{
              backgroundColor: `${stamp.stampColor}18`,
              borderColor: `${stamp.stampColor}80`,
            }}
            className="w-14 h-14 rounded-2xl border-2 flex items-center justify-center text-3xl shrink-0 -rotate-3 shadow-xs animate-celebrate-bounce"
            aria-hidden="true"
          >
            {stamp.emoji}
          </div>

          {/* Stamp Text */}
          <div className="flex-1 min-w-0 pr-5">
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-black uppercase tracking-wide mb-1">
              <Sparkles className="w-3 h-3 text-amber-600" />
              <span>📮 Yeni Hatıra Pulu!</span>
            </div>
            <div className="text-sm font-black text-slate-800 leading-snug">
              <span aria-hidden="true">{stamp.emoji} </span>
              {stamp.title} — {stamp.provinceName} ({formattedPlate})
            </div>
            <p className="text-[11px] font-bold text-slate-600 mt-0.5 leading-snug line-clamp-2">
              {stamp.tagline}
            </p>
          </div>

          {/* Dismiss Button */}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Hatıra pulu bildirimini kapat"
            className="absolute top-3 right-3 p-1.5 rounded-xl bg-slate-100/90 hover:bg-slate-200 text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
