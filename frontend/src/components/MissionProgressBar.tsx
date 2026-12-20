import React from 'react';
import { Sparkles, Star, Trophy } from 'lucide-react';

interface MissionProgressBarProps {
  step: number; // 0..5
  justCompletedTour: boolean;
}

const TOTAL_STEPS = 5;

export const MissionProgressBar: React.FC<MissionProgressBarProps> = ({
  step,
  justCompletedTour,
}) => {
  const clamped = Math.max(0, Math.min(TOTAL_STEPS, step));

  return (
    <div className="space-y-2">
      <div
        className="rounded-2xl bg-gradient-to-r from-amber-50/90 via-white to-emerald-50/90 border-2 border-amber-200/80 px-3 py-2 flex items-center justify-between gap-3"
        role="progressbar"
        aria-label="5 Soruluk Kaşif Turu İlerlemesi"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={TOTAL_STEPS}
      >
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-sm" aria-hidden="true">
            🚀
          </span>
          <span className="text-xs font-black text-slate-800">
            Kaşif Turu:{' '}
            <span className="text-amber-600">
              {clamped}/{TOTAL_STEPS}
            </span>
          </span>
        </div>

        {/* 5 Segmented Tactile Progress Steps */}
        <div className="flex-1 flex items-center gap-1.5 max-w-[230px]">
          {Array.from({ length: TOTAL_STEPS }).map((_, idx) => {
            const done = idx < clamped;
            const current = idx === clamped && clamped < TOTAL_STEPS;
            return (
              <div
                key={idx}
                className={`relative flex-1 h-3 rounded-full transition-all duration-300 flex items-center justify-center ${
                  done
                    ? 'bg-gradient-to-r from-amber-400 to-emerald-500 shadow-[0_2px_0_rgba(5,150,105,0.45)]'
                    : current
                      ? 'bg-amber-100 border-2 border-amber-400 animate-pulse'
                      : 'bg-slate-200/85 border border-slate-300/60'
                }`}
              >
                {done && (
                  <Star className="w-2.5 h-2.5 fill-white text-white drop-shadow-xs" />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Celebratory 5/5 Tour Complete Banner */}
      {justCompletedTour && (
        <div className="rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-400 border-2 border-amber-500 px-3.5 py-2.5 flex items-center justify-between gap-2 text-slate-900 shadow-md animate-celebrate-bounce">
          <div className="flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-900 shrink-0" />
            <div className="leading-tight">
              <div className="text-xs sm:text-sm font-black">
                🏆 5&apos;li Kaşif Turu Tamamlandı!
              </div>
              <div className="text-[11px] font-extrabold text-slate-800/90">
                Harika tempo! Yeni 5&apos;li tura geçmeye hazırsın!
              </div>
            </div>
          </div>
          <Sparkles className="w-5 h-5 text-amber-900 shrink-0" />
        </div>
      )}
    </div>
  );
};
