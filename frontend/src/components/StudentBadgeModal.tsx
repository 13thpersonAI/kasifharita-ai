import React, { useEffect, useState } from 'react';
import { Check, Loader2, ShieldCheck, Sparkles, Users, X } from 'lucide-react';
import { MascotOwl } from './MascotOwl';

interface StudentBadgeModalProps {
  open: boolean;
  onClose: () => void;
  currentNickname: string;
  currentClassroomCode: string | null;
  onSave: (nickname: string, classroomCode: string | null) => Promise<void>;
}

const NICKNAME_SUGGESTIONS = [
  { label: 'Gezgin Tilki', emoji: '🦊' },
  { label: 'Mavi Baykuş', emoji: '🦉' },
  { label: 'Anadolu Kartalı', emoji: '🦅' },
  { label: 'Yıldız Kaşif', emoji: '🌟' },
];

export const StudentBadgeModal: React.FC<StudentBadgeModalProps> = ({
  open,
  onClose,
  currentNickname,
  currentClassroomCode,
  onSave,
}) => {
  const [nickname, setNickname] = useState(currentNickname);
  const [classroomCode, setClassroomCode] = useState(currentClassroomCode ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setNickname(currentNickname || 'Minik Kaşif');
      setClassroomCode(currentClassroomCode ?? '');
    }
  }, [open, currentNickname, currentClassroomCode]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const trimmedNick = nickname.trim() || 'Minik Kaşif';
      const trimmedCode = classroomCode.trim().toUpperCase() || null;
      await onSave(trimmedNick, trimmedCode);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Kaşif Kimliği ve Sınıf Kodu Ayarları"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-[#FFFDF7] border-2 border-[#EAE3D2] shadow-2xl overflow-hidden animate-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Playful Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-amber-400 via-amber-400 to-orange-400 text-slate-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="bg-white/85 rounded-2xl p-1 shadow-xs shrink-0">
              <MascotOwl mood="happy" size={42} />
            </div>
            <div>
              <h2 className="text-lg font-black leading-tight">Kaşif Rozetini Seç!</h2>
              <p className="text-xs font-extrabold text-amber-950/80">
                Takma adını belirle, istersen sınıfına katıl
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center p-2 rounded-xl bg-white/40 hover:bg-white/70 text-slate-900 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          {/* Nickname Input */}
          <div className="space-y-2">
            <label
              htmlFor="explorer-nickname"
              className="block text-xs font-black text-slate-700 uppercase tracking-wide"
            >
              Kaşif Takma Adın
            </label>
            <input
              id="explorer-nickname"
              type="text"
              maxLength={32}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Örn: Gezgin Tilki"
              className="w-full px-4 py-2.5 rounded-2xl bg-white border-2 border-[#E5DEC9] focus:border-amber-400 focus:outline-none text-sm font-extrabold text-slate-800"
            />

            {/* 4 One-Click Fun Suggestions */}
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {NICKNAME_SUGGESTIONS.map((item) => {
                const selected = nickname.trim().toLowerCase() === item.label.toLowerCase();
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => setNickname(item.label)}
                    className={`px-2.5 py-1 rounded-full text-xs font-extrabold border transition-all cursor-pointer flex items-center gap-1 ${
                      selected
                        ? 'bg-amber-100 border-amber-400 text-amber-900 shadow-xs'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-amber-300 hover:bg-amber-50/50'
                    }`}
                  >
                    <span aria-hidden="true">{item.emoji}</span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Classroom Code */}
          <div className="space-y-1.5">
            <label
              htmlFor="classroom-code"
              className="flex items-center justify-between text-xs font-black text-slate-700 uppercase tracking-wide"
            >
              <span className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-500" />
                Sınıf Kodu (İsteğe Bağlı)
              </span>
              <span className="text-[11px] font-bold normal-case text-slate-400">
                Örn: 4A-KESIF
              </span>
            </label>
            <input
              id="classroom-code"
              type="text"
              maxLength={20}
              value={classroomCode}
              onChange={(e) => setClassroomCode(e.target.value.toUpperCase())}
              placeholder="Öğretmeninin verdiği sınıf kodu (boş bırakabilirsin)"
              className="w-full px-4 py-2.5 rounded-2xl bg-white border-2 border-[#E5DEC9] focus:border-indigo-400 focus:outline-none text-sm font-black tracking-wider text-slate-800 uppercase placeholder:normal-case placeholder:tracking-normal placeholder:font-semibold"
            />
          </div>

          {/* Zero-PII Privacy Assurance */}
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-start gap-2.5">
            <ShieldCheck className="w-4.5 h-4.5 text-emerald-600 shrink-0 mt-0.5" />
            <p className="text-xs font-bold text-emerald-900 leading-snug">
              <strong>Gerçek ad, e-posta veya şifre gerekmez — tamamen anonim!</strong> İlerlemen bu
              cihazda güvenle saklanır.
            </p>
          </div>

          {/* Submit Row */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-extrabold text-sm transition-colors cursor-pointer"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-black text-sm shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Kaşif Rozetini Kaydet</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
