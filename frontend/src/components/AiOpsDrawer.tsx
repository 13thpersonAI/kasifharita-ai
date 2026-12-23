import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Loader2,
  Lock,
  Printer,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearSemanticCache,
  downloadClassroomCsv,
  getClassroomAnalytics,
  setPromptExperimentMode,
} from '../services/api';
import {
  type ClassroomAnalytics,
  type ConnectionStatus,
  type LLMOpsStatus,
  MEB_OUTCOMES,
  type ObservabilityStatus,
  type PromptABMode,
  type PromptVariantStats,
  type QualityReport,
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
  llmops: LLMOpsStatus;
  observability: ObservabilityStatus;
  qualityReport: QualityReport | null;
  onLLMOpsChange: (next: LLMOpsStatus) => void;
  onResetSession: () => Promise<void>;
  onRefreshTelemetry: () => Promise<void>;
  onRefreshLLMOps: () => Promise<void>;
  onRefreshObservability: () => Promise<void>;
  onRefreshQualityReport: (refresh?: boolean) => Promise<void>;
}

type DrawerView = 'teacher' | 'technical';
type TechTab = 'overview' | 'quality' | 'system';

function toPercentValue(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value <= 1 ? value * 100 : value;
}

function formatUptime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) return `${hours} sa ${minutes} dk`;
  if (minutes > 0) return `${minutes} dk ${seconds} sn`;
  return `${seconds} sn`;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('tr-TR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--';
  }
}

function getRegionLevel(pct: number): { label: string; dot: string; bar: string } {
  if (pct >= 70) return { label: 'Pekiştirildi', dot: 'bg-emerald-500', bar: '#10B981' };
  if (pct >= 45) return { label: 'Gelişiyor', dot: 'bg-amber-500', bar: '#F59E0B' };
  return { label: 'Başlangıç', dot: 'bg-slate-400', bar: '#94A3B8' };
}

export const AiOpsDrawer: React.FC<AiOpsDrawerProps> = ({
  open,
  onClose,
  connectionStatus,
  profile,
  telemetry,
  llmops,
  observability,
  qualityReport,
  onLLMOpsChange,
  onResetSession,
  onRefreshTelemetry,
  onRefreshLLMOps,
  onRefreshObservability,
  onRefreshQualityReport,
}) => {
  const [activeView, setActiveView] = useState<DrawerView>('teacher');
  const [techTab, setTechTab] = useState<TechTab>('overview');
  const [accessLevel, setAccessLevel] = useState<'locked' | 'viewer' | 'admin'>('locked');
  const [gateAnswer, setGateAnswer] = useState('');
  const [gateError, setGateError] = useState(false);

  const isUnlocked = accessLevel !== 'locked';
  const isAdmin = accessLevel === 'admin';
  const isReadOnly = accessLevel === 'viewer';

  const [classroomFilter, setClassroomFilter] = useState<string>(profile.classroom_code || 'ALL');
  const [analytics, setAnalytics] = useState<ClassroomAnalytics | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [switchingMode, setSwitchingMode] = useState<PromptABMode | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);
  const [refreshingQuality, setRefreshingQuality] = useState(false);

  const analyticsReqIdRef = useRef(0);
  const cacheNoticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (cacheNoticeTimerRef.current !== null) {
        window.clearTimeout(cacheNoticeTimerRef.current);
        cacheNoticeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setConfirmReset(false);
      setAccessLevel('locked');
      setGateAnswer('');
      setGateError(false);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (profile.classroom_code) {
      setClassroomFilter(profile.classroom_code);
    }
  }, [profile.classroom_code]);

  const loadAnalytics = useCallback(async (code: string) => {
    const reqId = ++analyticsReqIdRef.current;
    setLoadingAnalytics(true);
    try {
      const normalized = code.trim().toUpperCase() || 'ALL';
      const data = await getClassroomAnalytics(normalized);
      if (reqId !== analyticsReqIdRef.current) return;
      setAnalytics(data);
    } catch {
      // Gracefully ignore transient analytics errors
    } finally {
      if (reqId === analyticsReqIdRef.current) {
        setLoadingAnalytics(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open || !isUnlocked) return;
    const timerId = window.setTimeout(() => {
      void loadAnalytics(classroomFilter);
    }, 300);
    return () => window.clearTimeout(timerId);
  }, [open, isUnlocked, classroomFilter, loadAnalytics]);

  useEffect(() => {
    if (open && isUnlocked && activeView === 'technical') {
      void onRefreshLLMOps();
      void onRefreshObservability();
      if (!qualityReport) {
        void onRefreshQualityReport(false);
      }
    }
  }, [
    open,
    isUnlocked,
    activeView,
    onRefreshLLMOps,
    onRefreshObservability,
    onRefreshQualityReport,
    qualityReport,
  ]);

  if (!open) return null;

  const isLive = connectionStatus.mode === 'live';
  const guardrailPct = Math.round((telemetry.guardrail_pass_rate ?? 1) * 100);
  const accuracyPct =
    profile.answered_count > 0
      ? Math.round((profile.correct_count / profile.answered_count) * 100)
      : 0;
  const cacheHitPct = Math.round((llmops.semantic_cache.hit_rate ?? 0) * 100);
  const ragGroundingPct = Math.round((llmops.rag_grounding.avg_grounding_score ?? 1) * 100);
  const isHealthy = observability.slo_status === 'HEALTHY';

  const v1Stats: PromptVariantStats = llmops.prompt_ab.variants.v1 ?? {
    calls: 0,
    avg_latency_ms: 0,
    guardrail_pass_rate: 1,
    avg_grounding_score: 1,
    answers_recorded: 0,
    student_accuracy: 0,
  };
  const v2Stats: PromptVariantStats = llmops.prompt_ab.variants.v2 ?? {
    calls: 0,
    avg_latency_ms: 0,
    guardrail_pass_rate: 1,
    avg_grounding_score: 1,
    answers_recorded: 0,
    student_accuracy: 0,
  };

  const handleGateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (gateAnswer.trim() === '42') {
      setAccessLevel('admin');
      setGateError(false);
      setGateAnswer('');
    } else {
      setGateError(true);
    }
  };

  const handleRefreshAll = async () => {
    if (!isAdmin) return;
    setRefreshing(true);
    try {
      await Promise.all([
        onRefreshTelemetry(),
        onRefreshLLMOps(),
        onRefreshObservability(),
        loadAnalytics(classroomFilter),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleReset = async () => {
    if (!isAdmin) return;
    setResetting(true);
    try {
      await onResetSession();
      await loadAnalytics(classroomFilter);
      setConfirmReset(false);
    } finally {
      setResetting(false);
    }
  };

  const handleDownloadCsv = async () => {
    if (!isAdmin) return;
    setExportingCsv(true);
    try {
      await downloadClassroomCsv(classroomFilter.trim().toUpperCase() || 'ALL');
    } finally {
      setExportingCsv(false);
    }
  };

  const handleModeSwitch = async (mode: PromptABMode) => {
    if (!isAdmin) return;
    setSwitchingMode(mode);
    try {
      const updated = await setPromptExperimentMode(mode);
      onLLMOpsChange(updated);
    } finally {
      setSwitchingMode(null);
    }
  };

  const handleClearCache = async () => {
    if (!isAdmin) return;
    setClearingCache(true);
    try {
      const res = await clearSemanticCache();
      onLLMOpsChange(res.llmops);
      setCacheNotice(`${res.cleared_entries} kayıt temizlendi`);
      if (cacheNoticeTimerRef.current !== null) {
        window.clearTimeout(cacheNoticeTimerRef.current);
      }
      cacheNoticeTimerRef.current = window.setTimeout(() => {
        cacheNoticeTimerRef.current = null;
        setCacheNotice(null);
      }, 2800);
    } finally {
      setClearingCache(false);
    }
  };

  const handleRefreshQuality = async () => {
    if (!isAdmin) return;
    setRefreshingQuality(true);
    try {
      await onRefreshQualityReport(true);
    } finally {
      setRefreshingQuality(false);
    }
  };

  return (
    <div
      className="teacher-print-root fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Öğretmen ve Sistem Paneli"
    >
      <div className="flex-1 print:hidden" onClick={onClose} />

      {/* Neutral, calm Linear/Stripe-grade surface with normalized readable typography */}
      <aside
        style={{ letterSpacing: 'normal', wordSpacing: 'normal', lineHeight: 1.5 }}
        className="w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden animate-slide-in-right"
      >
        {/* Minimal Header */}
        <header className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Öğretmen Paneli
            </h2>
            <p className="text-xs text-slate-500">
              Sınıf gelişim özeti ve sistem denetimi
            </p>
          </div>
          <div className="flex items-center gap-1.5 print:hidden">
            {isAdmin && (
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void handleRefreshAll()}
                title="Verileri yenile"
                aria-label="Verileri yenile"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Paneli kapat"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Adult / Teacher Gate */}
        {!isUnlocked ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center">
              <Lock className="w-5 h-5 text-slate-700" />
            </div>
            <div className="max-w-xs space-y-1.5">
              <h3 className="text-base font-bold text-slate-900">Yetişkin Doğrulaması</h3>
              <p className="text-sm text-slate-500">
                Yönetici işlemleri için işlemi çözün. Hızlı giriş yalnızca salt okunur izleme içindir.
              </p>
            </div>

            <form
              onSubmit={handleGateSubmit}
              className="w-full max-w-xs rounded-2xl bg-slate-50 border border-slate-200 p-5 space-y-3"
            >
              <label
                htmlFor="adult-gate-input"
                className="block text-sm font-semibold text-slate-700"
              >
                6 × 7 = ?
              </label>
              <input
                id="adult-gate-input"
                type="text"
                inputMode="numeric"
                value={gateAnswer}
                onChange={(e) => {
                  setGateAnswer(e.target.value);
                  setGateError(false);
                }}
                placeholder="Cevap"
                className="w-full px-3.5 py-2 rounded-xl bg-white border border-slate-300 focus:border-slate-900 focus:outline-none text-center text-base font-bold text-slate-900"
              />
              {gateError && (
                <p className="text-xs font-medium text-rose-600">
                  Yanlış cevap, lütfen 6 × 7 işlemini tekrar kontrol edin.
                </p>
              )}
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                Yönetici Girişi
              </button>
            </form>

            <button
              type="button"
              onClick={() => setAccessLevel('viewer')}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 underline underline-offset-4 cursor-pointer"
            >
              Hızlı Giriş (Sadece İzleme)
            </button>
          </div>
        ) : (
          <>
            {/* Read-Only Notice Strip when entered via Hızlı Giriş */}
            {isReadOnly && (
              <div className="px-6 py-2 bg-amber-50 border-b border-amber-200/80 flex items-center justify-between gap-2 text-xs print:hidden">
                <span className="font-medium text-amber-900">
                  👁️ Salt okunur mod — işlem yapamazsınız
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAccessLevel('locked');
                    setGateAnswer('');
                    setGateError(false);
                  }}
                  className="font-semibold text-amber-950 underline underline-offset-2 hover:text-slate-900 shrink-0 cursor-pointer"
                >
                  Yönetici Girişi
                </button>
              </div>
            )}
            {/* Clean Segmented Primary Switcher (Apple / Linear Style) */}
            <div className="px-6 py-3 bg-slate-50/70 border-b border-slate-200 print:hidden">
              <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-200/60">
                <button
                  type="button"
                  onClick={() => setActiveView('teacher')}
                  className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeView === 'teacher'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Öğretmen Özeti
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('technical')}
                  className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeView === 'technical'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Teknik Denetim
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 custom-scroll">
              {activeView === 'teacher' ? (
                /* ================= VIEW 1: SADE ÖĞRETMEN ÖZETİ ================= */
                <div className="space-y-6">
                  {/* 3 Minimal KPI Tiles */}
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">Keşfedilen</div>
                      <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                        {profile.explored_plates.length}
                        <span className="text-xs font-medium text-slate-400"> / 81</span>
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">Başarı</div>
                      <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                        %{accuracyPct}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">Öneri Bölge</div>
                      <div className="text-sm font-bold text-slate-900 mt-1.5 truncate">
                        {profile.recommended_region_name.replace(' Bölgesi', '')}
                      </div>
                    </div>
                  </div>

                  {/* 7 Regions Clean List */}
                  <section className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Bölge Gelişimi
                      </h3>
                      <span className="text-xs text-slate-500">
                        {profile.nickname || 'Minik Kaşif'}
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                      {REGIONS.map((region) => {
                        const pct = Math.round((profile.region_mastery[region.id] ?? 0.25) * 100);
                        const lvl = getRegionLevel(pct);
                        return (
                          <div key={region.id} className="px-4 py-2.5 space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-800">
                                {region.shortName}
                              </span>
                              <span className="flex items-center gap-1.5 text-slate-600 tabular-nums">
                                <span className={`w-1.5 h-1.5 rounded-full ${lvl.dot}`} />
                                <span>{lvl.label}</span>
                                <span className="text-slate-400">%{pct}</span>
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                style={{
                                  width: `${Math.min(100, Math.max(6, pct))}%`,
                                  backgroundColor: lvl.bar,
                                }}
                                className="h-full rounded-full transition-all duration-500"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {/* Classroom Report & Export */}
                  <section className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Sınıf Raporu (Anonim)
                      </h3>
                      <span className="text-xs text-slate-500">
                        {analytics ? `${analytics.student_count} öğrenci` : '—'}
                      </span>
                    </div>

                    <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                      {isAdmin && (
                        <div className="flex items-center gap-2 print:hidden">
                          <input
                            type="text"
                            value={classroomFilter}
                            onChange={(e) => setClassroomFilter(e.target.value.toUpperCase())}
                            placeholder="Sınıf kodu (ALL = Tümü)"
                            aria-label="Sınıf kodu"
                            className="flex-1 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 focus:border-slate-900 focus:bg-white focus:outline-none text-xs font-semibold uppercase text-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() => setClassroomFilter('ALL')}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            Tümü
                          </button>
                          <button
                            type="button"
                            disabled={loadingAnalytics}
                            onClick={() => void loadAnalytics(classroomFilter)}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                            aria-label="Raporu yenile"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${loadingAnalytics ? 'animate-spin' : ''}`}
                            />
                          </button>
                        </div>
                      )}

                      {analytics && analytics.hardest_provinces.length > 0 ? (
                        <div className="space-y-1.5 pt-1">
                          <div className="text-xs font-semibold text-slate-700">
                            Tekrar Önerilen İller
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {analytics.hardest_provinces.slice(0, 5).map((hp) => (
                              <span
                                key={hp.plate}
                                className="px-2.5 py-1 rounded-md bg-rose-50 text-rose-700 text-xs font-medium"
                              >
                                {hp.province_name} · %{Math.round(hp.error_rate * 100)} hata
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500">
                          Soru çözüldükçe tekrar edilmesi gereken iller burada listelenir.
                        </p>
                      )}

                      {isAdmin && (
                        <div className="flex items-center gap-2 pt-1 print:hidden">
                          <button
                            type="button"
                            disabled={exportingCsv}
                            onClick={() => void handleDownloadCsv()}
                            className="flex-1 py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                          >
                            {exportingCsv ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            <span>Excel (CSV) İndir</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="py-2 px-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Yazdır</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </section>

                  {/* MEB Outcomes — Quiet Chips */}
                  <section className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      MEB Kazanımları
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {MEB_OUTCOMES.map((item) => (
                        <span
                          key={item.code}
                          className="px-2 py-1 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium"
                        >
                          <strong className="text-slate-900">{item.code}</strong> · {item.label}
                        </span>
                      ))}
                    </div>
                  </section>
                </div>
              ) : (
                /* ================= VIEW 2: GLOBAL STANDARD TEKNİK DENETİM (STRIPE / VERCEL) ================= */
                <div className="space-y-5">
                  {/* Single Calm Status Strip */}
                  <div className="flex items-center justify-between text-xs pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isHealthy ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                      />
                      <span className="font-semibold text-slate-900">
                        {isLive ? 'Canlı Sunucu' : 'Yerel Motor'}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-600">
                        {isHealthy ? 'Tüm sistemler sağlıklı' : observability.slo_status}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">
                      v{observability.version || '1.1.0'}
                    </span>
                  </div>

                  {/* Clean Underline Sub-Tabs (No Nested Accordions!) */}
                  <div className="flex items-center gap-5 border-b border-slate-200 text-xs font-semibold">
                    {(
                      [
                        { id: 'overview', label: 'Genel Bakış' },
                        { id: 'quality', label: 'Kalite & Güvenlik' },
                        { id: 'system', label: 'Sistem & Kayıtlar' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTechTab(t.id)}
                        className={`pb-2.5 -mb-px border-b-2 transition-colors cursor-pointer ${
                          techTab === t.id
                            ? 'border-slate-900 text-slate-900'
                            : 'border-transparent text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {/* SUB-TAB 1: GENEL BAKIŞ */}
                  {techTab === 'overview' && (
                    <div className="space-y-5">
                      {/* 4 Calm Monochrome Metrics */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-xl border border-slate-200 p-3.5">
                          <div className="text-[11px] font-medium text-slate-500">
                            Çocuk Güvenliği
                          </div>
                          <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                            %{guardrailPct}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {telemetry.guardrail_violations} ihlal
                          </div>
                        </div>
                        <div className="rounded-xl border border-slate-200 p-3.5">
                          <div className="text-[11px] font-medium text-slate-500">
                            Yanıt Hızı (P95)
                          </div>
                          <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                            {observability.http_metrics.p95_ms.toFixed(1)} ms
                          </div>
                          <div className="text-[11px] text-slate-400">Hedef &lt; 2000 ms</div>
                        </div>
                        <div className="rounded-xl border border-slate-200 p-3.5">
                          <div className="text-[11px] font-medium text-slate-500">
                            MEB Kaynak Uyumu
                          </div>
                          <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                            %{ragGroundingPct}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {llmops.rag_grounding.indexed_facts} kayıtlı bilgi
                          </div>
                        </div>
                        <div className="rounded-xl border border-slate-200 p-3.5">
                          <div className="text-[11px] font-medium text-slate-500">
                            Önbellek İsabeti
                          </div>
                          <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                            %{cacheHitPct}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {llmops.semantic_cache.estimated_tokens_saved} token tasarrufu
                          </div>
                        </div>
                      </div>

                      {/* Clean Prompt Version Selector */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-700">
                            İstem (Prompt) Deney Modu
                          </span>
                          <span className="text-[11px] text-slate-400">
                            v1: {v1Stats.calls} · v2: {v2Stats.calls} çağrı
                          </span>
                        </div>
                        <div className="grid grid-cols-3 p-1 rounded-xl bg-slate-100 text-xs font-semibold">
                          {(
                            [
                              { id: 'ab_test', label: 'A/B Testi' },
                              { id: 'v1', label: 'Sadece v1' },
                              { id: 'v2', label: 'Sadece v2' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={!isAdmin || switchingMode !== null}
                              onClick={() => void handleModeSwitch(opt.id)}
                              className={`py-1.5 rounded-lg transition-all ${
                                isAdmin ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'
                              } ${
                                llmops.prompt_ab.mode === opt.id
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-500 hover:text-slate-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Quiet Cache & Circuit Row */}
                      <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
                        <div className="px-4 py-3 flex items-center justify-between">
                          <span className="text-slate-600">Devre Kesici (Fallback)</span>
                          <span className="font-semibold text-slate-900">
                            {llmops.circuit_breaker.state === 'CLOSED'
                              ? 'Normal (Kapalı)'
                              : llmops.circuit_breaker.state}
                          </span>
                        </div>
                        <div className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <span className="text-slate-600">Anlamsal Önbellek</span>
                            {cacheNotice && (
                              <span className="ml-2 text-emerald-600 font-medium">
                                · {cacheNotice}
                              </span>
                            )}
                          </div>
                          {isAdmin ? (
                            <button
                              type="button"
                              disabled={clearingCache}
                              onClick={() => void handleClearCache()}
                              className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-600 font-medium cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Temizle</span>
                            </button>
                          ) : (
                            <span className="text-[11px] font-medium text-slate-400">
                              Salt okunur
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* SUB-TAB 2: KALİTE & GÜVENLİK */}
                  {techTab === 'quality' && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-500">
                          Otomatik pedagoji ve güvenlik ölçümü
                        </span>
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={refreshingQuality}
                            onClick={() => void handleRefreshQuality()}
                            className="text-xs font-semibold text-slate-700 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${refreshingQuality ? 'animate-spin' : ''}`}
                            />
                            <span>Yeniden Ölç</span>
                          </button>
                        )}
                      </div>

                      {qualityReport ? (
                        <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
                          <div className="px-4 py-3 flex items-center justify-between">
                            <div>
                              <div className="font-semibold text-slate-900">
                                Ateşman Okunabilirlik
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {qualityReport.atesman_readability.sample_size} cümle · İlkokul 3–4.
                                sınıf
                              </div>
                            </div>
                            <span className="text-sm font-bold text-slate-900 tabular-nums">
                              {qualityReport.atesman_readability.dataset_mean.toFixed(1)}
                            </span>
                          </div>

                          <div className="px-4 py-3 flex items-center justify-between">
                            <div>
                              <div className="font-semibold text-slate-900">Pedagojik Jüri</div>
                              <div className="text-[11px] text-slate-500">
                                MEB {qualityReport.pedagogical_judge.meb_alignment.toFixed(1)} ·
                                Güvenlik{' '}
                                {qualityReport.pedagogical_judge.distractor_and_safety.toFixed(1)}
                              </div>
                            </div>
                            <span className="text-sm font-bold text-emerald-700 tabular-nums">
                              {qualityReport.pedagogical_judge.overall_score_5.toFixed(2)} / 5
                            </span>
                          </div>

                          <div className="px-4 py-3 flex items-center justify-between">
                            <div>
                              <div className="font-semibold text-slate-900">
                                Güvenlik Red-Teaming
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {qualityReport.red_team_security.attacks_blocked}/
                                {qualityReport.red_team_security.total_attacks_tested} engellendi ·{' '}
                                {qualityReport.red_team_security.false_positives} yanlış pozitif
                              </div>
                            </div>
                            <span className="text-sm font-bold text-emerald-700 tabular-nums">
                              %{Math.round(toPercentValue(qualityReport.red_team_security.block_rate))}
                            </span>
                          </div>

                          <div className="px-4 py-3 flex items-center justify-between">
                            <div>
                              <div className="font-semibold text-slate-900">BKT Kalibrasyonu</div>
                              <div className="text-[11px] text-slate-500">
                                {qualityReport.bkt_calibration.simulated_students} simüle öğrenci ·
                                Brier {qualityReport.bkt_calibration.calibrated_brier_score.toFixed(3)}
                              </div>
                            </div>
                            <span className="text-sm font-bold text-slate-900 tabular-nums">
                              %
                              {Math.round(
                                toPercentValue(qualityReport.bkt_calibration.calibration_accuracy)
                              )}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="py-8 text-center text-xs text-slate-400">
                          Kalite raporu yükleniyor...
                        </div>
                      )}
                    </div>
                  )}

                  {/* SUB-TAB 3: SİSTEM & KAYITLAR */}
                  {techTab === 'system' && (
                    <div className="space-y-5">
                      {/* SLO Table */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-700">SLO Kuralları</span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {observability.prometheus_endpoint} · {formatUptime(observability.uptime_seconds)}
                          </span>
                        </div>
                        <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
                          {observability.alerts.map((al) => (
                            <div
                              key={al.id}
                              className="px-4 py-2.5 flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    al.status === 'OK'
                                      ? 'bg-emerald-500'
                                      : al.status === 'WARN'
                                        ? 'bg-amber-500'
                                        : 'bg-rose-500'
                                  }`}
                                />
                                <span className="text-slate-700 truncate">{al.name}</span>
                              </div>
                              <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                                {al.current_value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Recent Events */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-700">Son İşlemler</span>
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            {telemetry.total_ai_calls} çağrı
                          </span>
                        </div>
                        {telemetry.recent_events.length === 0 ? (
                          <div className="rounded-xl border border-slate-200 py-5 text-center text-xs text-slate-400">
                            Henüz kayıt yok.
                          </div>
                        ) : (
                          <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
                            {telemetry.recent_events.slice(0, 6).map((ev, idx) => (
                              <div
                                key={`${ev.timestamp}-${idx}`}
                                className="px-4 py-2 flex items-center justify-between gap-2"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-mono text-[11px] text-slate-400">
                                    {formatTime(ev.timestamp)}
                                  </span>
                                  <span className="text-slate-700 truncate">{ev.operation}</span>
                                </div>
                                <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                                  {Math.round(ev.latency_ms)} ms
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Minimal Footer */}
            <footer className="px-6 py-3.5 border-t border-slate-200 flex items-center justify-between text-xs print:hidden">
              <span className="text-slate-500 tabular-nums">
                Keşif: <strong className="text-slate-800">{profile.explored_plates.length}/81</strong>
                {' · '}
                Doğru:{' '}
                <strong className="text-slate-800">
                  {profile.correct_count}/{profile.answered_count}
                </strong>
              </span>
              {!isAdmin ? (
                <span className="text-[11px] font-medium text-slate-400">
                  Salt okunur izleme
                </span>
              ) : confirmReset ? (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-rose-700">Emin misin?</span>
                  <button
                    type="button"
                    disabled={resetting}
                    onClick={() => void handleReset()}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {resetting ? 'Sıfırlanıyor...' : 'Evet, Sıfırla'}
                  </button>
                  <button
                    type="button"
                    disabled={resetting}
                    onClick={() => setConfirmReset(false)}
                    className="px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Vazgeç
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => setConfirmReset(true)}
                  className="text-rose-600 hover:text-rose-700 font-semibold cursor-pointer disabled:opacity-50"
                >
                  Oturumu Sıfırla
                </button>
              )}
            </footer>
          </>
        )}
      </aside>
    </div>
  );
};
