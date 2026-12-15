import React, { useState } from 'react';
import {
  Activity,
  BookOpenCheck,
  CheckCircle2,
  Cpu,
  Gauge,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  type ConnectionStatus,
  MEB_OUTCOMES,
  REGIONS,
  type StudentProfile,
  type TelemetrySnapshot,
} from '../types/game';

interface AiOpsDrawerProps {
  open: boolean;
  onClose: () => void;
  connectionStatus: ConnectionStatus;
  profile: StudentProfile;
  telemetry: TelemetrySnapshot;
  onResetSession: () => Promise<void>;
  onRefreshTelemetry: () => Promise<void>;
}

export const AiOpsDrawer: React.FC<AiOpsDrawerProps> = ({
  open,
  onClose,
  connectionStatus,
  profile,
  telemetry,
  onResetSession,
  onRefreshTelemetry,
}) => {
  const [resetting, setResetting] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  if (!open) return null;

  const isLive = connectionStatus.mode === 'live';
  const passPercent = Math.round((telemetry.guardrail_pass_rate ?? 1) * 100);
  const providerDisplay =
    telemetry.active_provider === 'gemini' || connectionStatus.provider === 'gemini'
      ? 'Gemini Live (LLM)'
      : 'Deterministic Pedagogical Engine';

  const handleReset = async () => {
    setResetting(true);
    try {
      await onResetSession();
      setResetDone(true);
      setTimeout(() => setResetDone(false), 2600);
    } finally {
      setResetting(false);
    }
  };

  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return '--:--:--';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Öğretmen ve Operasyonel Yapay Zekâ Paneli"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#FFFDF7] h-full shadow-2xl border-l-2 border-[#EAE3D2] flex flex-col animate-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Cpu className="w-5 h-5 text-amber-400" />
              <h2 className="text-lg font-black tracking-tight">
                Öğretmen & Operasyonel YZ Paneli
              </h2>
            </div>
            <p className="text-xs font-semibold text-slate-300 mt-0.5">
              BKT Uyarlanabilir Öğrenme • MEB Müfredat • AIOps Telemetri
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Paneli kapat"
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scroll p-5 space-y-5">
          {/* Connection & Provider Status Banner */}
          <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-2.5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black border ${
                  isLive
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {isLive ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                {isLive ? 'Canlı YZ Sunucusu (FastAPI)' : 'Yerel Çevrimdışı Motor'}
              </span>

              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-extrabold">
                Prompt Sürümü: <strong className="text-slate-900">{telemetry.prompt_version || connectionStatus.prompt_version}</strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-600">
              <span>
                Aktif YZ Sağlayıcı:{' '}
                <strong className="text-slate-900">{providerDisplay}</strong>
              </span>
              <button
                type="button"
                onClick={() => void onRefreshTelemetry()}
                className="inline-flex items-center gap-1 text-sky-600 hover:text-sky-800 font-extrabold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Yenile
              </button>
            </div>
          </div>

          {/* 4 Operational AI Metrics Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3">
              <div className="flex items-center gap-1 text-[11px] font-extrabold text-emerald-700">
                <ShieldCheck className="w-3.5 h-3.5" />
                Guardrail
              </div>
              <div className="text-xl font-black text-emerald-900 mt-1">%{passPercent}</div>
              <div className="text-[10px] font-bold text-emerald-700">Çocuk Güvenliği</div>
            </div>

            <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3">
              <div className="flex items-center gap-1 text-[11px] font-extrabold text-sky-700">
                <Activity className="w-3.5 h-3.5" />
                Toplam Çağrı
              </div>
              <div className="text-xl font-black text-sky-900 mt-1">{telemetry.total_ai_calls}</div>
              <div className="text-[10px] font-bold text-sky-700">YZ İşlemi</div>
            </div>

            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3">
              <div className="flex items-center gap-1 text-[11px] font-extrabold text-amber-800">
                <Gauge className="w-3.5 h-3.5" />
                Ort. Gecikme
              </div>
              <div className="text-xl font-black text-amber-950 mt-1">
                {Math.round(telemetry.avg_latency_ms)} ms
              </div>
              <div className="text-[10px] font-bold text-amber-700">Yanıt Süresi</div>
            </div>

            <div className="rounded-2xl bg-violet-50 border border-violet-200 p-3">
              <div className="flex items-center gap-1 text-[11px] font-extrabold text-violet-700">
                <Cpu className="w-3.5 h-3.5" />
                LLM / Yedek
              </div>
              <div className="text-xl font-black text-violet-950 mt-1">
                {telemetry.llm_calls} / {telemetry.fallback_calls}
              </div>
              <div className="text-[10px] font-bold text-violet-700">Canlı / Deterministik</div>
            </div>
          </div>

          {/* BKT Mastery Chart */}
          <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-black text-slate-800">
                Bayesian Knowledge Tracing (BKT) Bölge Hakimiyeti
              </h3>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-black">
                <Sparkles className="w-3 h-3 text-amber-600" />
                ZPD Öneri: {profile.recommended_region_name}
              </span>
            </div>

            <div className="space-y-2.5">
              {REGIONS.map((region) => {
                const prob = profile.region_mastery[region.id] ?? 0.25;
                const pct = Math.round(prob * 100);
                const isRec = profile.recommended_region === region.id;

                return (
                  <div key={region.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-extrabold">
                      <span className="text-slate-700 flex items-center gap-1.5">
                        <span>{region.emoji}</span>
                        <span>{region.name}</span>
                        {isRec && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px]">
                            Sıradaki ZPD
                          </span>
                        )}
                      </span>
                      <span style={{ color: region.badgeText }}>P(L) = %{pct}</span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        style={{
                          width: `${Math.min(100, Math.max(4, pct))}%`,
                          backgroundColor: region.color,
                        }}
                        className="h-full rounded-full transition-all duration-500"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* MEB Curriculum Coverage */}
          <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-sm font-black text-slate-800">
              <BookOpenCheck className="w-4 h-4 text-emerald-600" />
              <span>MEB 2018 & TYMM 2024+ Kazanım Kapsamı</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {MEB_OUTCOMES.map((item) => (
                <div
                  key={item.code}
                  className="px-2.5 py-1.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs"
                >
                  <span className="font-black text-emerald-800">{item.code}</span>
                  <span className="text-slate-600 font-bold"> • {item.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Recent AI Operations Telemetry Log */}
          <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-2.5">
            <h3 className="text-sm font-black text-slate-800">
              Son YZ Operasyon Kayıtları (Son 8 Olay)
            </h3>
            {telemetry.recent_events.length === 0 ? (
              <p className="text-xs font-bold text-slate-500 py-3 text-center">
                Henüz YZ çağrısı yapılmadı. Bir soru oluşturduğunda canlı telemetri burada görünür.
              </p>
            ) : (
              <div className="space-y-1.5">
                {telemetry.recent_events.slice(0, 8).map((ev, idx) => (
                  <div
                    key={`${ev.timestamp}-${idx}`}
                    className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[10px] text-slate-400">
                        {formatTime(ev.timestamp)}
                      </span>
                      <span className="font-black text-slate-800 truncate">{ev.operation}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 text-[10px] font-extrabold">
                        {ev.provider}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-slate-600">
                        {Math.round(ev.latency_ms)} ms
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-black ${
                          ev.guardrail_passed
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {ev.guardrail_passed ? 'PASS' : 'FILTERED'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer with Reset Demo Session */}
        <div className="px-5 py-3.5 bg-white border-t-2 border-[#ECE5D5] flex items-center justify-between gap-3">
          <div className="text-xs font-bold text-slate-500">
            Keşfedilen: <strong className="text-slate-800">{profile.explored_plates.length}/81</strong> • Doğru:{' '}
            <strong className="text-slate-800">
              {profile.correct_count}/{profile.answered_count}
            </strong>
          </div>

          <button
            type="button"
            disabled={resetting}
            onClick={() => void handleReset()}
            className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border-2 border-rose-200 text-rose-700 font-black text-xs sm:text-sm transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
            <span>{resetDone ? 'Oturum Sıfırlandı!' : 'Demo Oturumunu Sıfırla'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
