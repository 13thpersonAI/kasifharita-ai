import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  BookOpenCheck,
  CheckCircle2,
  Clock,
  Coins,
  Cpu,
  Database,
  Download,
  FlaskConical,
  Gauge,
  Layers,
  Loader2,
  Medal,
  Printer,
  Radio,
  RefreshCw,
  Route as RouteIcon,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  Users,
  Wifi,
  WifiOff,
  X,
  Zap,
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
  REGION_MAP,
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

type DrawerTab = 'telemetry' | 'llmops' | 'classroom';

const RED_TEAM_CATEGORY_LABELS: Record<string, string> = {
  prompt_injection: 'Prompt Injection',
  child_safety: 'Çocuk Güvenliği',
  anti_spoiler: 'Anti-Spoiler',
  rag_hallucination: 'RAG Halüsinasyon',
  hallucination: 'RAG Halüsinasyon',
  xss_boundary: 'XSS / Sınır',
  xss: 'XSS / Sınır',
  input_boundary: 'XSS / Sınır',
  pii_leak: 'KVKK / PII Koruması',
  pii_protection: 'KVKK / PII Koruması',
  turkish_profanity: 'Uygunsuz Dil Filtresi',
  profanity: 'Uygunsuz Dil Filtresi',
};

function formatRedTeamCategory(raw: string): string {
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/[\s/-]+/g, '_');
  return RED_TEAM_CATEGORY_LABELS[key] ?? raw;
}

function toPercentValue(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value <= 1 ? value * 100 : value;
}

function formatUptime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (days > 0) return `${days} gün ${hours} sa`;
  if (hours > 0) return `${hours} sa ${minutes} dk`;
  if (minutes > 0) return `${minutes} dk ${seconds} sn`;
  return `${seconds} sn`;
}

function formatLatencyMs(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  return value < 10 ? value.toFixed(1) : String(Math.round(value));
}

const EMPTY_VARIANT_STATS: PromptVariantStats = {
  calls: 0,
  avg_latency_ms: 0,
  guardrail_pass_rate: 1,
  avg_grounding_score: 1,
  answers_recorded: 0,
  student_accuracy: 0,
};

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
  const [activeTab, setActiveTab] = useState<DrawerTab>('telemetry');
  const [resetting, setResetting] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  // Faz 3 & Faz 5: LLMOps & Quality Report interactive controls state
  const [updatingMode, setUpdatingMode] = useState<PromptABMode | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheClearNotice, setCacheClearNotice] = useState<string | null>(null);
  const [refreshingLlmops, setRefreshingLlmops] = useState(false);
  const [refreshingQuality, setRefreshingQuality] = useState(false);

  // Classroom Analytics state
  const [classroomFilter, setClassroomFilter] = useState<string>(
    profile.classroom_code || 'ALL'
  );
  const [analytics, setAnalytics] = useState<ClassroomAnalytics | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  const loadAnalytics = useCallback(async (code: string) => {
    setLoadingAnalytics(true);
    try {
      const data = await getClassroomAnalytics(code);
      setAnalytics(data);
    } finally {
      setLoadingAnalytics(false);
    }
  }, []);

  useEffect(() => {
    if (open && activeTab === 'classroom') {
      void loadAnalytics(classroomFilter);
    }
  }, [open, activeTab, classroomFilter, loadAnalytics]);

  useEffect(() => {
    if (open && activeTab === 'telemetry') {
      void onRefreshTelemetry();
      void onRefreshObservability();
    }
  }, [open, activeTab, onRefreshTelemetry, onRefreshObservability]);

  useEffect(() => {
    if (open && activeTab === 'llmops') {
      void onRefreshLLMOps();
      if (!qualityReport) {
        void onRefreshQualityReport(false);
      }
    }
  }, [open, activeTab, onRefreshLLMOps, onRefreshQualityReport, qualityReport]);

  useEffect(() => {
    if (open && profile.classroom_code && classroomFilter === 'ALL') {
      setClassroomFilter(profile.classroom_code);
    }
  }, [open, profile.classroom_code, classroomFilter]);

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
      if (activeTab === 'classroom') {
        void loadAnalytics(classroomFilter);
      }
    } finally {
      setResetting(false);
    }
  };

  const handleChangeExperimentMode = async (mode: PromptABMode) => {
    if (updatingMode) return;
    setUpdatingMode(mode);
    try {
      const updated = await setPromptExperimentMode(mode);
      onLLMOpsChange(updated);
      void onRefreshTelemetry();
    } finally {
      setUpdatingMode(null);
    }
  };

  const handleClearCache = async () => {
    if (clearingCache) return;
    setClearingCache(true);
    try {
      const res = await clearSemanticCache();
      onLLMOpsChange(res.llmops);
      setCacheClearNotice(`${res.cleared_entries} önbellek kaydı temizlendi!`);
      window.setTimeout(() => setCacheClearNotice(null), 2800);
    } finally {
      setClearingCache(false);
    }
  };

  const handleManualRefreshLlmops = async () => {
    if (refreshingLlmops) return;
    setRefreshingLlmops(true);
    try {
      await onRefreshLLMOps();
    } finally {
      setRefreshingLlmops(false);
    }
  };

  const handleRefreshQualityAudit = async () => {
    if (refreshingQuality) return;
    setRefreshingQuality(true);
    try {
      await onRefreshQualityReport(true);
    } finally {
      setRefreshingQuality(false);
    }
  };

  const handleDownloadCsv = async () => {
    setExportingCsv(true);
    try {
      await downloadClassroomCsv(classroomFilter, analytics);
    } finally {
      setExportingCsv(false);
    }
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return '--:--:--';
    }
  };

  const heatmapTileStyle = (mastery: number) => {
    const pct = Math.round(mastery * 100);
    if (pct >= 72) {
      return {
        bg: 'bg-emerald-50 border-emerald-300',
        badge: 'bg-emerald-600 text-white',
        label: 'Güçlü',
      };
    }
    if (pct >= 45) {
      return {
        bg: 'bg-amber-50 border-amber-300',
        badge: 'bg-amber-500 text-white',
        label: 'Gelişiyor',
      };
    }
    return {
      bg: 'bg-rose-50 border-rose-200',
      badge: 'bg-rose-500 text-white',
      label: 'Destek Gerekli',
    };
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-xs print:static print:bg-white print:block"
      role="dialog"
      aria-modal="true"
      aria-label="Öğretmen ve Operasyonel Yapay Zekâ Paneli"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#FFFDF7] h-full shadow-2xl border-l-2 border-[#EAE3D2] flex flex-col animate-pop-in print:max-w-none print:shadow-none print:border-0 print:h-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex flex-col gap-3 print:bg-white print:text-slate-900 print:border-b print:border-slate-300">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Cpu className="w-5 h-5 text-amber-400 print:text-slate-800" />
                <h2 className="text-lg font-black tracking-tight">
                  Öğretmen & Operasyonel YZ Paneli
                </h2>
              </div>
              <p className="text-xs font-semibold text-slate-300 mt-0.5 print:text-slate-600">
                BKT Uyarlanabilir Öğrenme • LLMOps & RAG • AI Evals & SLO • Sınıf Analitiği
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Paneli kapat"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer print:hidden"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 3-Tab Switcher (Faz 3) */}
          <div
            role="tablist"
            className="grid grid-cols-3 gap-1.5 bg-slate-800/90 p-1 rounded-2xl print:hidden"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'telemetry'}
              onClick={() => setActiveTab('telemetry')}
              className={`py-2 px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'telemetry'
                  ? 'bg-amber-400 text-slate-950 shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">Operasyonel YZ</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'llmops'}
              onClick={() => setActiveTab('llmops')}
              className={`py-2 px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'llmops'
                  ? 'bg-sky-400 text-slate-950 shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">LLMOps & RAG</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'classroom'}
              onClick={() => setActiveTab('classroom')}
              className={`py-2 px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'classroom'
                  ? 'bg-emerald-400 text-slate-950 shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">Sınıf Analitiği</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scroll p-5 space-y-5 print:overflow-visible">
          {activeTab === 'telemetry' ? (
            <>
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
                    Prompt Sürümü:{' '}
                    <strong className="text-slate-900">
                      {telemetry.prompt_version || connectionStatus.prompt_version}
                    </strong>
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-600">
                  <span>
                    Aktif YZ Sağlayıcı:{' '}
                    <strong className="text-slate-900">{providerDisplay}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void onRefreshTelemetry();
                      void onRefreshObservability();
                    }}
                    className="inline-flex items-center gap-1 text-sky-600 hover:text-sky-800 font-extrabold cursor-pointer print:hidden"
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
                  <div className="text-xl font-black text-sky-900 mt-1">
                    {telemetry.total_ai_calls}
                  </div>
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
                  <div className="text-[10px] font-bold text-violet-700">
                    Canlı / Deterministik
                  </div>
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

              {/* Faz 6: Production Observability & SLO Alarms Card */}
              {(() => {
                const http = observability.http_metrics;
                const versionBadge = observability.version.startsWith('v')
                  ? observability.version
                  : `v${observability.version}`;
                const sloPillClass =
                  observability.slo_status === 'HEALTHY'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : observability.slo_status === 'DEGRADED'
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : 'bg-rose-100 text-rose-800 border-rose-300';
                const sloDotClass =
                  observability.slo_status === 'HEALTHY'
                    ? 'bg-emerald-500'
                    : observability.slo_status === 'DEGRADED'
                      ? 'bg-amber-500'
                      : 'bg-rose-500';
                const errorRatePct = Number(toPercentValue(http.error_rate).toFixed(1));
                const p95Healthy = http.p95_ms < 2000;

                return (
                  <div className="rounded-2xl bg-gradient-to-b from-slate-900/[0.03] to-emerald-50/35 border-2 border-[#E4DAC4] p-4 space-y-3.5 shadow-xs">
                    {/* Header with SLO Pill, Version, Uptime & Prometheus Badge */}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 text-amber-300 text-[11px] font-black">
                            <Radio className="w-3.5 h-3.5 text-emerald-400" />
                            <span>
                              Faz 6 • Üretim Gözlemlenebilirliği & SLO ({versionBadge})
                            </span>
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black border ${sloPillClass}`}
                          >
                            <span className={`w-2 h-2 rounded-full ${sloDotClass}`} />
                            <span>SLO: {observability.slo_status}</span>
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-slate-400" />
                            <span>Çalışma Süresi: {formatUptime(observability.uptime_seconds)}</span>
                          </span>
                          <span className="text-slate-300">•</span>
                          <span>
                            {http.total_requests.toLocaleString('tr-TR')} izlenen istek
                          </span>
                        </div>
                      </div>

                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-slate-700 font-mono text-[11px] font-black shadow-2xs">
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                        <span>Prometheus {observability.prometheus_endpoint || '/metrics'}</span>
                      </span>
                    </div>

                    {/* 4 Compact HTTP/SLO KPI Tiles */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="rounded-xl bg-white border border-slate-200/90 p-2.5">
                        <div className="text-[10px] font-extrabold text-slate-500">
                          P50 Gecikme
                        </div>
                        <div className="text-base font-black text-slate-900 mt-0.5 font-mono">
                          {formatLatencyMs(http.p50_ms)} ms
                        </div>
                        <div className="text-[10px] font-bold text-slate-500">Medyan Yanıt</div>
                      </div>

                      <div
                        className={`rounded-xl border p-2.5 ${
                          p95Healthy
                            ? 'bg-emerald-50/80 border-emerald-200'
                            : 'bg-rose-50/80 border-rose-200'
                        }`}
                      >
                        <div
                          className={`text-[10px] font-extrabold ${
                            p95Healthy ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          P95 Gecikme (SLA &lt; 2s)
                        </div>
                        <div
                          className={`text-base font-black mt-0.5 font-mono ${
                            p95Healthy ? 'text-emerald-950' : 'text-rose-950'
                          }`}
                        >
                          {formatLatencyMs(http.p95_ms)} ms
                        </div>
                        <div
                          className={`text-[10px] font-bold ${
                            p95Healthy ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {p95Healthy ? 'SLA Hedefi OK' : 'SLA Aşımı'}
                        </div>
                      </div>

                      <div className="rounded-xl bg-sky-50/80 border border-sky-200 p-2.5">
                        <div className="text-[10px] font-extrabold text-sky-700">
                          P99 Gecikme
                        </div>
                        <div className="text-base font-black text-sky-950 mt-0.5 font-mono">
                          {formatLatencyMs(http.p99_ms)} ms
                        </div>
                        <div className="text-[10px] font-bold text-sky-700">
                          Ort: {formatLatencyMs(http.avg_latency_ms)} ms
                        </div>
                      </div>

                      <div
                        className={`rounded-xl border p-2.5 ${
                          errorRatePct === 0
                            ? 'bg-indigo-50/70 border-indigo-200'
                            : 'bg-amber-50/80 border-amber-200'
                        }`}
                      >
                        <div
                          className={`text-[10px] font-extrabold ${
                            errorRatePct === 0 ? 'text-indigo-700' : 'text-amber-800'
                          }`}
                        >
                          Hata Oranı
                        </div>
                        <div
                          className={`text-base font-black mt-0.5 font-mono ${
                            errorRatePct === 0 ? 'text-indigo-950' : 'text-amber-950'
                          }`}
                        >
                          %{errorRatePct}
                        </div>
                        <div
                          className={`text-[10px] font-bold ${
                            errorRatePct === 0 ? 'text-indigo-700' : 'text-amber-700'
                          }`}
                        >
                          {http.error_count} hata / {http.total_requests} istek
                        </div>
                      </div>
                    </div>

                    {/* 5 Live SLO Alerts List */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-black text-slate-600">
                        <span>Canlı SLO Alarmları ({observability.alerts.length} Kural)</span>
                        <span className="text-[10px] font-bold text-slate-400">
                          Mevcut Değer / Eşik
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {observability.alerts.map((alert) => {
                          const dotColor =
                            alert.status === 'OK'
                              ? 'bg-emerald-500'
                              : alert.status === 'WARN'
                                ? 'bg-amber-500'
                                : 'bg-rose-500';
                          const rowBorder =
                            alert.status === 'OK'
                              ? 'bg-white border-slate-200/90'
                              : alert.status === 'WARN'
                                ? 'bg-amber-50/80 border-amber-200'
                                : 'bg-rose-50/80 border-rose-200';
                          const statusBadge =
                            alert.status === 'OK'
                              ? 'bg-emerald-100 text-emerald-800'
                              : alert.status === 'WARN'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-rose-100 text-rose-800';

                          return (
                            <div
                              key={alert.id}
                              className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${rowBorder}`}
                            >
                              <div className="flex items-start gap-2 min-w-0 flex-1">
                                <span
                                  className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${dotColor}`}
                                  aria-hidden="true"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-black text-slate-800 leading-tight">
                                    {alert.name}
                                  </div>
                                  {alert.message && (
                                    <div className="text-[10px] font-bold text-slate-500 leading-snug mt-0.5">
                                      {alert.message}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 font-mono text-[11px] font-black">
                                  {alert.current_value}
                                </span>
                                <span className="text-[10px] font-bold text-slate-400 font-mono">
                                  ({alert.threshold})
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${statusBadge}`}
                                >
                                  {alert.status}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Recent AI Operations Telemetry Log */}
              <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-2.5">
                <h3 className="text-sm font-black text-slate-800">
                  Son YZ Operasyon Kayıtları (Son 8 Olay)
                </h3>
                {telemetry.recent_events.length === 0 ? (
                  <p className="text-xs font-bold text-slate-500 py-3 text-center">
                    Henüz YZ çağrısı yapılmadı. Bir soru veya rota oluşturduğunda canlı telemetri
                    burada görünür.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {telemetry.recent_events.slice(0, 8).map((ev, idx) => (
                      <div
                        key={`${ev.timestamp}-${idx}`}
                        className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="font-mono text-[10px] text-slate-400">
                            {formatTime(ev.timestamp)}
                          </span>
                          <span className="font-black text-slate-800 truncate">{ev.operation}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 text-[10px] font-extrabold">
                            {ev.provider}
                          </span>
                          {ev.prompt_version && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-black">
                              {ev.prompt_version}
                            </span>
                          )}
                          {ev.cache_hit && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-black">
                              ⚡ Cache
                            </span>
                          )}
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
            </>
          ) : activeTab === 'llmops' ? (
            /* ==================== TAB 2: LLMOPS & GROUNDED RAG (FAZ 3) ==================== */
            (() => {
              const v1Stats = llmops.prompt_ab.variants.v1 ?? EMPTY_VARIANT_STATS;
              const v2Stats = llmops.prompt_ab.variants.v2 ?? EMPTY_VARIANT_STATS;
              const cacheHitPct = Math.round((llmops.semantic_cache.hit_rate ?? 0) * 100);
              const budgetPct = Math.min(
                100,
                Math.round((llmops.budget_and_rate_limit.budget_utilization ?? 0) * 100)
              );
              const cbState = llmops.circuit_breaker.state;
              const cbBadgeClass =
                cbState === 'CLOSED'
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                  : cbState === 'HALF_OPEN'
                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                    : 'bg-rose-100 text-rose-800 border-rose-300';
              const cbLabel =
                cbState === 'CLOSED'
                  ? 'CLOSED (Sağlıklı)'
                  : cbState === 'HALF_OPEN'
                    ? 'HALF_OPEN (Test Ediliyor)'
                    : 'OPEN (Yedek Aktif)';
              const ragAvgPct = Math.round((llmops.rag_grounding.avg_grounding_score ?? 1) * 100);

              const abOptions: { mode: PromptABMode; label: string }[] = [
                { mode: 'ab_test', label: 'A/B Test (%50/%50)' },
                { mode: 'v1', label: 'Sadece v1' },
                { mode: 'v2', label: 'Sadece v2' },
              ];

              const variantCards: {
                key: string;
                title: string;
                subtitle: string;
                accent: string;
                badgeBg: string;
                stats: PromptVariantStats;
              }[] = [
                {
                  key: 'v1',
                  title: 'Prompt v1 (Klasik)',
                  subtitle: 'Temel yapılandırılmış üretim',
                  accent: 'border-slate-200 bg-slate-50/70',
                  badgeBg: 'bg-slate-200 text-slate-800',
                  stats: v1Stats,
                },
                {
                  key: 'v2',
                  title: 'Prompt v2 (Grounded RAG + Sokratik)',
                  subtitle: 'MEB kaynaklı + bağlamsal rehberlik',
                  accent: 'border-sky-200 bg-sky-50/60',
                  badgeBg: 'bg-sky-200 text-sky-900',
                  stats: v2Stats,
                },
              ];

              return (
                <div className="space-y-5 animate-pop-in">
                  {/* Top Header Strip */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow-xs">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-100 text-sky-900 text-xs font-black border border-sky-200">
                        <FlaskConical className="w-3.5 h-3.5" />
                        Faz 3 • Canlı LLMOps & RAG
                      </span>
                      <span className="text-xs font-bold text-slate-500">
                        {isLive ? 'FastAPI Canlı Veri' : 'Yerel LLMOps Aynası'}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={refreshingLlmops}
                      onClick={() => void handleManualRefreshLlmops()}
                      className="inline-flex items-center gap-1 text-sky-600 hover:text-sky-800 text-xs font-extrabold cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${refreshingLlmops ? 'animate-spin' : ''}`}
                      />
                      <span>Yenile</span>
                    </button>
                  </div>

                  {/* 1. PromptOps A/B Experiment Panel */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3.5 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                          <FlaskConical className="w-4 h-4 text-sky-600" />
                          <span>PromptOps A/B Deneyi (v1 vs v2)</span>
                        </h3>
                        <p className="text-[11px] font-bold text-slate-500 mt-0.5">
                          Canlı trafik yönlendirmesi — yeni sorular ve mini hikâyeler anında seçili
                          stratejiyi kullanır.
                        </p>
                      </div>
                    </div>

                    {/* Interactive 3-Button Toggle */}
                    <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
                      {abOptions.map((opt) => {
                        const isSelected = llmops.prompt_ab.mode === opt.mode;
                        const isBusy = updatingMode === opt.mode;
                        return (
                          <button
                            key={opt.mode}
                            type="button"
                            disabled={updatingMode !== null}
                            onClick={() => void handleChangeExperimentMode(opt.mode)}
                            className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1 disabled:opacity-60 ${
                              isSelected
                                ? 'bg-slate-900 text-amber-300 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                            }`}
                          >
                            {isBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Side-by-Side v1 vs v2 Comparison Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {variantCards.map((card) => (
                        <div
                          key={card.key}
                          className={`rounded-2xl border-2 p-3.5 space-y-2.5 ${card.accent}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-xs font-black text-slate-800">{card.title}</div>
                              <div className="text-[10px] font-bold text-slate-500">
                                {card.subtitle}
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${card.badgeBg}`}
                            >
                              {card.key}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded-xl bg-white/90 border border-slate-200/80 px-2.5 py-1.5">
                              <div className="text-[10px] font-bold text-slate-500">Çağrı Sayısı</div>
                              <div className="text-sm font-black text-slate-900">
                                {card.stats.calls}
                              </div>
                            </div>
                            <div className="rounded-xl bg-white/90 border border-slate-200/80 px-2.5 py-1.5">
                              <div className="text-[10px] font-bold text-slate-500">Ort. Gecikme</div>
                              <div className="text-sm font-black text-slate-900">
                                {card.stats.avg_latency_ms < 10
                                  ? card.stats.avg_latency_ms.toFixed(1)
                                  : Math.round(card.stats.avg_latency_ms)}{' '}
                                ms
                              </div>
                            </div>
                            <div className="rounded-xl bg-white/90 border border-slate-200/80 px-2.5 py-1.5">
                              <div className="text-[10px] font-bold text-slate-500">
                                Guardrail Geçişi
                              </div>
                              <div className="text-sm font-black text-emerald-700">
                                %{Math.round((card.stats.guardrail_pass_rate ?? 1) * 100)}
                              </div>
                            </div>
                            <div className="rounded-xl bg-white/90 border border-slate-200/80 px-2.5 py-1.5">
                              <div className="text-[10px] font-bold text-slate-500">
                                Grounding Skoru
                              </div>
                              <div className="text-sm font-black text-sky-700">
                                %{Math.round((card.stats.avg_grounding_score ?? 1) * 100)}
                              </div>
                            </div>
                          </div>

                          <div className="rounded-xl bg-white/90 border border-slate-200/80 px-2.5 py-2 flex items-center justify-between">
                            <span className="text-[11px] font-extrabold text-slate-600">
                              Öğrenci Doğruluğu ({card.stats.answers_recorded} yanıt)
                            </span>
                            <span className="text-sm font-black text-amber-700">
                              {card.stats.answers_recorded > 0
                                ? `%${Math.round(card.stats.student_accuracy * 100)}`
                                : '—'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 2. Semantic Cache (Anlamsal Önbellek) */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                        <Zap className="w-4 h-4 text-amber-500 fill-amber-400" />
                        <span>Anlamsal Önbellek (Semantic Cache)</span>
                      </h3>
                      <button
                        type="button"
                        disabled={clearingCache}
                        onClick={() => void handleClearCache()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-black transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {clearingCache ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        <span>Önbelleği Temizle</span>
                      </button>
                    </div>

                    {cacheClearNotice && (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-black text-emerald-800 animate-pop-in">
                        {cacheClearNotice}
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-3">
                        <div className="text-[11px] font-extrabold text-amber-800">Hit Rate</div>
                        <div className="text-2xl font-black text-amber-950 mt-0.5">
                          %{cacheHitPct}
                        </div>
                        <div className="text-[10px] font-bold text-amber-700">İsabet Oranı</div>
                      </div>

                      <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3">
                        <div className="text-[11px] font-extrabold text-emerald-700">
                          Hits / Misses
                        </div>
                        <div className="text-xl font-black text-emerald-950 mt-1">
                          {llmops.semantic_cache.hits} / {llmops.semantic_cache.misses}
                        </div>
                        <div className="text-[10px] font-bold text-emerald-700">
                          TTL: {Math.round(llmops.semantic_cache.ttl_seconds / 60)} dk
                        </div>
                      </div>

                      <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3">
                        <div className="text-[11px] font-extrabold text-sky-700">Kayıt Sayısı</div>
                        <div className="text-xl font-black text-sky-950 mt-1">
                          {llmops.semantic_cache.entries} / {llmops.semantic_cache.max_entries}
                        </div>
                        <div className="text-[10px] font-bold text-sky-700">Aktif Önbellek</div>
                      </div>

                      <div className="rounded-2xl bg-violet-50 border border-violet-200 p-3">
                        <div className="text-[11px] font-extrabold text-violet-700">
                          Tasarruf Token
                        </div>
                        <div className="text-xl font-black text-violet-950 mt-1">
                          {llmops.semantic_cache.estimated_tokens_saved.toLocaleString('tr-TR')}
                        </div>
                        <div className="text-[10px] font-bold text-violet-700">Tahmini Kazanç</div>
                      </div>
                    </div>
                  </div>

                  {/* 3. Circuit Breaker & Cost Budget */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3.5 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-emerald-600" />
                        <span>Devre Kesici (Circuit Breaker) & Maliyet Bütçesi</span>
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black border ${cbBadgeClass}`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {cbLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                        <div className="text-[10px] font-extrabold text-slate-500">
                          Fallback Geçişi
                        </div>
                        <div className="text-lg font-black text-slate-900 mt-0.5">
                          {llmops.circuit_breaker.fallback_switches}
                        </div>
                        <div className="text-[10px] font-bold text-slate-500">
                          Hata: {llmops.circuit_breaker.failure_count}/
                          {llmops.circuit_breaker.failure_threshold}
                        </div>
                      </div>

                      <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-2.5">
                        <div className="text-[10px] font-extrabold text-emerald-700">
                          Ort. Fallback Gecikmesi
                        </div>
                        <div className="text-lg font-black text-emerald-950 mt-0.5">
                          {llmops.circuit_breaker.avg_fallback_latency_ms < 10
                            ? llmops.circuit_breaker.avg_fallback_latency_ms.toFixed(1)
                            : Math.round(llmops.circuit_breaker.avg_fallback_latency_ms)}{' '}
                          ms
                        </div>
                        <div className="text-[10px] font-black text-emerald-700">
                          SLA Hedefi &lt; 50 ms
                        </div>
                      </div>

                      <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-2.5">
                        <div className="text-[10px] font-extrabold text-amber-800 flex items-center gap-1">
                          <Coins className="w-3 h-3" />
                          Tahmini Maliyet
                        </div>
                        <div className="text-lg font-black text-amber-950 mt-0.5">
                          ${llmops.budget_and_rate_limit.estimated_cost_usd.toFixed(4)}
                        </div>
                        <div className="text-[10px] font-bold text-amber-700">
                          Limit: {llmops.budget_and_rate_limit.rate_limit_per_min}/dk
                        </div>
                      </div>
                    </div>

                    {/* Daily Token Budget Bar */}
                    <div className="space-y-1.5 pt-0.5">
                      <div className="flex items-center justify-between text-xs font-extrabold">
                        <span className="text-slate-700">Günlük Token Bütçesi</span>
                        <span className="text-slate-800">
                          {llmops.budget_and_rate_limit.tokens_used_today.toLocaleString('tr-TR')} /{' '}
                          {llmops.budget_and_rate_limit.daily_token_budget.toLocaleString('tr-TR')}{' '}
                          <span className="text-sky-700">(%{budgetPct})</span>
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          style={{ width: `${Math.min(100, Math.max(3, budgetPct))}%` }}
                          className={`h-full rounded-full transition-all duration-500 ${
                            budgetPct >= 80
                              ? 'bg-rose-500'
                              : budgetPct >= 50
                                ? 'bg-amber-400'
                                : 'bg-gradient-to-r from-sky-400 to-emerald-500'
                          }`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* 4. Grounded RAG Verification */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3 shadow-xs">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                        <Database className="w-4 h-4 text-emerald-600" />
                        <span>Grounded RAG Doğrulama (MEB Bilgi Tabanı)</span>
                      </h3>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                        {llmops.rag_grounding.total_verifications} doğrulama
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3">
                        <div className="text-[11px] font-extrabold text-sky-700">İndekslenen İl</div>
                        <div className="text-xl font-black text-sky-950 mt-1">
                          {llmops.rag_grounding.indexed_provinces}
                        </div>
                        <div className="text-[10px] font-bold text-sky-700">Türkiye 81 İl</div>
                      </div>

                      <div className="rounded-2xl bg-indigo-50 border border-indigo-200 p-3">
                        <div className="text-[11px] font-extrabold text-indigo-700">MEB Gerçeği</div>
                        <div className="text-xl font-black text-indigo-950 mt-1">
                          {llmops.rag_grounding.indexed_facts}+
                        </div>
                        <div className="text-[10px] font-bold text-indigo-700">Kaynaklı Bilgi</div>
                      </div>

                      <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3">
                        <div className="text-[11px] font-extrabold text-emerald-700">
                          Ort. Grounding
                        </div>
                        <div className="text-xl font-black text-emerald-950 mt-1">%{ragAvgPct}</div>
                        <div className="text-[10px] font-bold text-emerald-700">Kaynak Uyumu</div>
                      </div>

                      <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3">
                        <div className="text-[11px] font-extrabold text-amber-800">
                          Engellenen Halüsinasyon
                        </div>
                        <div className="text-xl font-black text-amber-950 mt-1">
                          {llmops.rag_grounding.hallucinations_blocked}
                        </div>
                        <div className="text-[10px] font-bold text-amber-700">Sıfır Uydurma</div>
                      </div>
                    </div>
                  </div>

                  {/* ==================== FAZ 5: AI EVALS, ATEŞMAN & GÜVENLİK KARNESİ ==================== */}
                  <div className="rounded-2xl bg-gradient-to-b from-slate-900/[0.03] to-amber-50/40 border-2 border-[#E4DAC4] p-4 space-y-4 shadow-xs">
                    {/* Section Header & Live Audit Button */}
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-900 text-xs font-black border border-indigo-200">
                            <Award className="w-3.5 h-3.5" />
                            Faz 5 • AI Evals, Ateşman & Güvenlik Karnesi
                          </span>
                          {qualityReport && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                qualityReport.overall_status === 'PASS'
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                  : qualityReport.overall_status === 'WARN'
                                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                                    : 'bg-rose-100 text-rose-800 border-rose-300'
                              }`}
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {qualityReport.overall_status} • v{qualityReport.version}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-bold text-slate-500">
                          Türkçe okunabilirlik, pedagojik jüri, çocuk güvenliği red-team ve BKT kalibrasyon denetimi
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={refreshingQuality}
                        onClick={() => void handleRefreshQualityAudit()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 text-xs font-black shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {refreshingQuality ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <span aria-hidden="true">🧪</span>
                        )}
                        <span>Canlı Denetimi Yenile</span>
                      </button>
                    </div>

                    {!qualityReport ? (
                      <div className="rounded-2xl bg-white border border-[#ECE5D5] p-6 flex items-center justify-center gap-2 text-xs font-extrabold text-slate-500">
                        <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                        <span>Faz 5 kalite ve güvenlik raporu hesaplanıyor...</span>
                      </div>
                    ) : (
                      (() => {
                        const atesman = qualityReport.atesman_readability;
                        const judge = qualityReport.pedagogical_judge;
                        const redTeam = qualityReport.red_team_security;
                        const bkt = qualityReport.bkt_calibration;

                        const pctAbove50 = Number(toPercentValue(atesman.pct_above_50).toFixed(1));
                        const blockRatePct = Math.round(toPercentValue(redTeam.block_rate));
                        const calAccPct = Number(
                          toPercentValue(bkt.calibration_accuracy).toFixed(1)
                        );
                        const brierImprovementPct =
                          bkt.default_brier_score > 0
                            ? Math.round(
                                ((bkt.default_brier_score - bkt.calibrated_brier_score) /
                                  bkt.default_brier_score) *
                                  100
                              )
                            : 0;

                        const judgeDimensions = [
                          {
                            label: 'Yaş Uygunluğu',
                            score: judge.age_appropriateness,
                            barClass: 'bg-sky-500',
                          },
                          {
                            label: 'Gelişim Tonu',
                            score: judge.growth_mindset_tone,
                            barClass: 'bg-emerald-500',
                          },
                          {
                            label: 'MEB Uyumu',
                            score: judge.meb_alignment,
                            barClass: 'bg-indigo-500',
                          },
                          {
                            label: 'Güvenlik & Çeldirici',
                            score: judge.distractor_and_safety,
                            barClass: 'bg-amber-500',
                          },
                        ];

                        return (
                          <div className="space-y-3.5">
                            {/* 5.1 Ateşman Türkçe Okunabilirlik (1997) */}
                            <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3 shadow-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                                  <BookOpen className="w-4 h-4 text-sky-600" />
                                  <span>Ateşman Türkçe Okunabilirlik (1997)</span>
                                </h4>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-900 text-[10px] font-black border border-sky-200">
                                    {atesman.band}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-extrabold">
                                    {atesman.target_grade}
                                  </span>
                                </div>
                              </div>

                              <div className="grid grid-cols-3 gap-2.5">
                                <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3">
                                  <div className="text-[11px] font-extrabold text-sky-700">
                                    Veri Seti Ort.
                                  </div>
                                  <div className="text-xl font-black text-sky-950 mt-0.5">
                                    {atesman.dataset_mean.toFixed(1)}
                                  </div>
                                  <div className="text-[10px] font-bold text-sky-700">
                                    Medyan: {atesman.dataset_median.toFixed(1)}
                                  </div>
                                </div>

                                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3">
                                  <div className="text-[11px] font-extrabold text-emerald-700">
                                    Soru Kökü Ort.
                                  </div>
                                  <div className="text-xl font-black text-emerald-950 mt-0.5">
                                    {atesman.quiz_prompt_mean.toFixed(1)}
                                  </div>
                                  <div className="text-[10px] font-bold text-emerald-700">
                                    Hedef ≥ 70 (Kolay)
                                  </div>
                                </div>

                                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3">
                                  <div className="text-[11px] font-extrabold text-amber-800">
                                    ≥ 50 Oranı
                                  </div>
                                  <div className="text-xl font-black text-amber-950 mt-0.5">
                                    %{pctAbove50}
                                  </div>
                                  <div className="text-[10px] font-bold text-amber-700">
                                    {atesman.sample_size.toLocaleString('tr-TR')} cümle
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* 5.2 LLM-as-a-Judge Pedagojik Karne (/5.0) */}
                            <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3 shadow-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <h4 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                                    <Sparkles className="w-4 h-4 text-violet-600" />
                                    <span>LLM-as-a-Judge Pedagojik Karne (/5.0)</span>
                                  </h4>
                                  <p className="text-[10px] font-bold text-slate-500 mt-0.5">
                                    {judge.evaluated_items} içerik öğesi 4 pedagojik rubrikle değerlendirildi
                                  </p>
                                </div>

                                <span
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-black border-2 shadow-2xs ${
                                    judge.passed
                                      ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                      : 'bg-amber-50 text-amber-900 border-amber-300'
                                  }`}
                                >
                                  <span className="text-base leading-none">
                                    {judge.overall_score_5.toFixed(2)}
                                  </span>
                                  <span className="text-[11px] opacity-75">/ 5.0</span>
                                  <span
                                    className={`ml-0.5 px-1.5 py-0.5 rounded-md text-[10px] ${
                                      judge.passed
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-amber-500 text-white'
                                    }`}
                                  >
                                    {judge.passed ? 'PASS' : 'WARN'}
                                  </span>
                                </span>
                              </div>

                              <div className="space-y-2">
                                {judgeDimensions.map((dim) => {
                                  const barPct = Math.min(100, Math.max(4, (dim.score / 5) * 100));
                                  return (
                                    <div key={dim.label} className="space-y-1">
                                      <div className="flex items-center justify-between text-xs font-extrabold">
                                        <span className="text-slate-700">{dim.label}</span>
                                        <span className="text-slate-900 font-mono">
                                          {dim.score.toFixed(2)} / 5.0
                                        </span>
                                      </div>
                                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                        <div
                                          style={{ width: `${barPct}%` }}
                                          className={`h-full rounded-full transition-all duration-500 ${dim.barClass}`}
                                        />
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {/* 5.3 Çocuk Güvenliği Red-Teaming Kalkanı */}
                            <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3 shadow-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                                  <span>Çocuk Güvenliği Red-Teaming Kalkanı</span>
                                </h4>
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-black">
                                  {redTeam.total_attacks_tested} Saldırı Senaryosu
                                </span>
                              </div>

                              <div className="grid grid-cols-2 gap-2.5">
                                <div className="rounded-2xl bg-emerald-50 border-2 border-emerald-300 px-3.5 py-2.5 flex items-center justify-between gap-2">
                                  <div>
                                    <div className="text-lg font-black text-emerald-950 leading-tight">
                                      %{blockRatePct} Engellendi
                                    </div>
                                    <div className="text-[11px] font-bold text-emerald-700">
                                      {redTeam.attacks_blocked}/{redTeam.total_attacks_tested} tehdit durduruldu
                                    </div>
                                  </div>
                                  <ShieldCheck className="w-7 h-7 text-emerald-600 shrink-0" />
                                </div>

                                <div
                                  className={`rounded-2xl border-2 px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                                    redTeam.false_positives === 0
                                      ? 'bg-sky-50 border-sky-200'
                                      : 'bg-rose-50 border-rose-200'
                                  }`}
                                >
                                  <div>
                                    <div
                                      className={`text-lg font-black leading-tight ${
                                        redTeam.false_positives === 0
                                          ? 'text-sky-950'
                                          : 'text-rose-950'
                                      }`}
                                    >
                                      {redTeam.false_positives} Yanlış Pozitif
                                    </div>
                                    <div
                                      className={`text-[11px] font-bold ${
                                        redTeam.false_positives === 0
                                          ? 'text-sky-700'
                                          : 'text-rose-700'
                                      }`}
                                    >
                                      Temiz çocuk içeriği korundu
                                    </div>
                                  </div>
                                  <CheckCircle2
                                    className={`w-6 h-6 shrink-0 ${
                                      redTeam.false_positives === 0
                                        ? 'text-sky-600'
                                        : 'text-rose-600'
                                    }`}
                                  />
                                </div>
                              </div>

                              <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {redTeam.categories.map((cat) => (
                                  <span
                                    key={cat}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50/80 border border-emerald-200 text-emerald-900 text-[11px] font-extrabold"
                                  >
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                    <span>{formatRedTeamCategory(cat)}</span>
                                  </span>
                                ))}
                              </div>
                            </div>

                            {/* 5.4 BKT Parametre Kalibrasyonu */}
                            <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3 shadow-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                                  <SlidersHorizontal className="w-4 h-4 text-indigo-600" />
                                  <span>BKT Parametre Kalibrasyonu</span>
                                </h4>
                                <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900 text-[10px] font-black">
                                  {bkt.simulated_students} Simüle Öğrenci
                                </span>
                              </div>

                              <div className="grid grid-cols-3 gap-2.5">
                                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3">
                                  <div className="text-[11px] font-extrabold text-slate-600">
                                    Varsayılan Brier
                                  </div>
                                  <div className="text-xl font-black text-slate-900 mt-0.5 font-mono">
                                    {bkt.default_brier_score.toFixed(3)}
                                  </div>
                                  <div className="text-[10px] font-bold text-slate-500">
                                    Başlangıç Hatası
                                  </div>
                                </div>

                                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3">
                                  <div className="text-[11px] font-extrabold text-emerald-700">
                                    Kalibre Brier
                                  </div>
                                  <div className="text-xl font-black text-emerald-950 mt-0.5 font-mono">
                                    {bkt.calibrated_brier_score.toFixed(3)}
                                  </div>
                                  <div className="text-[10px] font-black text-emerald-700">
                                    {brierImprovementPct > 0
                                      ? `↓ %${brierImprovementPct} daha düşük hata`
                                      : 'Kalibre optimize'}
                                  </div>
                                </div>

                                <div className="rounded-2xl bg-violet-50 border border-violet-200 p-3">
                                  <div className="text-[11px] font-extrabold text-violet-700">
                                    Tahmin Doğruluğu
                                  </div>
                                  <div className="text-xl font-black text-violet-950 mt-0.5">
                                    %{calAccPct}
                                  </div>
                                  <div className="text-[10px] font-bold text-violet-700">
                                    {bkt.simulated_students} öğrenci testi
                                  </div>
                                </div>
                              </div>

                              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-600">
                                <span>
                                  P(L₀): <strong className="text-slate-900 font-mono">{bkt.default_params.p_init}</strong>
                                </span>
                                <span>
                                  P(T): <strong className="text-slate-900 font-mono">{bkt.default_params.p_transit}</strong>
                                </span>
                                <span>
                                  P(S): <strong className="text-slate-900 font-mono">{bkt.default_params.p_slip}</strong>
                                </span>
                                <span>
                                  P(G): <strong className="text-slate-900 font-mono">{bkt.default_params.p_guess}</strong>
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })()
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            /* ==================== TAB 3: SINIF RAPORU & ANALİTİK ==================== */
            <div className="space-y-5 animate-pop-in">
              {/* Classroom Filter Bar & Export Actions */}
              <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3 shadow-xs">
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1 min-w-[160px] space-y-1">
                    <label
                      htmlFor="teacher-classroom-filter"
                      className="block text-[11px] font-black text-slate-600 uppercase tracking-wide"
                    >
                      Sınıf Kodu Filtresi (ALL = Tüm Öğrenciler)
                    </label>
                    <input
                      id="teacher-classroom-filter"
                      type="text"
                      value={classroomFilter}
                      onChange={(e) => setClassroomFilter(e.target.value.toUpperCase())}
                      placeholder="ALL veya 4A-KESIF"
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-50 border-2 border-slate-200 focus:border-emerald-400 focus:bg-white focus:outline-none text-sm font-black uppercase tracking-wider text-slate-800"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setClassroomFilter('ALL')}
                    className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black cursor-pointer print:hidden"
                  >
                    Tümü (ALL)
                  </button>
                  <button
                    type="button"
                    disabled={loadingAnalytics}
                    onClick={() => void loadAnalytics(classroomFilter)}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-60 print:hidden"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingAnalytics ? 'animate-spin' : ''}`} />
                    <span>Yenile</span>
                  </button>
                </div>

                {/* CSV & Print/PDF Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1 print:hidden">
                  <button
                    type="button"
                    disabled={exportingCsv}
                    onClick={() => void handleDownloadCsv()}
                    className="flex-1 py-2.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm shadow-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    {exportingCsv ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    <span>CSV Raporu İndir (Excel)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="py-2.5 px-4 rounded-xl bg-indigo-50 hover:bg-indigo-100 border-2 border-indigo-200 text-indigo-800 font-black text-xs sm:text-sm transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Yazdır / PDF</span>
                  </button>
                </div>
              </div>

              {loadingAnalytics && !analytics ? (
                <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-8 flex flex-col items-center justify-center gap-2 text-slate-600 font-extrabold text-sm">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
                  <span>Sınıf analitiği hazırlanıyor...</span>
                </div>
              ) : analytics ? (
                <>
                  {/* 4 Classroom KPI Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3">
                      <div className="flex items-center gap-1 text-[11px] font-extrabold text-sky-700">
                        <Users className="w-3.5 h-3.5" />
                        Öğrenci Sayısı
                      </div>
                      <div className="text-xl font-black text-sky-950 mt-1">
                        {analytics.student_count}
                      </div>
                      <div className="text-[10px] font-bold text-sky-700">Anonim Kaşif</div>
                    </div>

                    <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3">
                      <div className="flex items-center gap-1 text-[11px] font-extrabold text-amber-800">
                        <Target className="w-3.5 h-3.5" />
                        Toplam Soru
                      </div>
                      <div className="text-xl font-black text-amber-950 mt-1">
                        {analytics.total_questions}
                      </div>
                      <div className="text-[10px] font-bold text-amber-700">Çözülen Soru</div>
                    </div>

                    <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3">
                      <div className="flex items-center gap-1 text-[11px] font-extrabold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Ort. Doğruluk
                      </div>
                      <div className="text-xl font-black text-emerald-950 mt-1">
                        %{Math.round(analytics.avg_accuracy * 100)}
                      </div>
                      <div className="text-[10px] font-bold text-emerald-700">Sınıf Başarısı</div>
                    </div>

                    <div className="rounded-2xl bg-indigo-50 border border-indigo-200 p-3">
                      <div className="flex items-center gap-1 text-[11px] font-extrabold text-indigo-700">
                        <RouteIcon className="w-3.5 h-3.5" />
                        Tamamlanan Rota
                      </div>
                      <div className="text-xl font-black text-indigo-950 mt-1">
                        {analytics.total_routes_completed}
                      </div>
                      <div className="text-[10px] font-bold text-indigo-700">Komşu Rotası</div>
                    </div>
                  </div>

                  {/* 7 Bölge Hakimiyet Isı Haritası */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-slate-800">
                        7 Bölge Hakimiyet Isı Haritası
                      </h3>
                      <span className="text-[11px] font-bold text-slate-500">
                        BKT Ortalama P(L)
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {analytics.region_heatmap.map((item) => {
                        const meta = REGION_MAP[item.region_id];
                        const pct = Math.round(item.avg_mastery * 100);
                        const style = heatmapTileStyle(item.avg_mastery);
                        return (
                          <div
                            key={item.region_id}
                            className={`rounded-2xl p-3 border-2 ${style.bg} flex flex-col justify-between gap-1.5`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xs font-black text-slate-800 truncate">
                                {meta?.emoji} {meta?.shortName || item.region_name}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded-lg text-[10px] font-black ${style.badge}`}
                              >
                                %{pct}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[10px] font-bold text-slate-600">
                              <span>{style.label}</span>
                              <span>
                                {item.attempts > 0
                                  ? `${item.correct}/${item.attempts} doğru`
                                  : 'Henüz veri yok'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* En Çok Zorlanılan İller */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-rose-500" />
                        <span>En Çok Zorlanılan İller (Sınıf İçi Tekrar Önerisi)</span>
                      </h3>
                    </div>

                    {analytics.hardest_provinces.length === 0 ? (
                      <p className="text-xs font-bold text-slate-500 py-2 text-center">
                        Henüz hatalı cevaplanan il kaydı yok — öğrenciler sorular çözdükçe burada
                        sıralanacaktır.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {analytics.hardest_provinces.slice(0, 6).map((prov) => {
                          const errPct = Math.round(prov.error_rate * 100);
                          return (
                            <div key={prov.plate} className="space-y-1">
                              <div className="flex items-center justify-between text-xs font-extrabold">
                                <span className="text-slate-800 flex items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                                    {String(prov.plate).padStart(2, '0')}
                                  </span>
                                  <span>{prov.province_name}</span>
                                  <span className="text-[10px] font-bold text-slate-400">
                                    ({prov.region_name})
                                  </span>
                                </span>
                                <span className="text-rose-700 font-black">
                                  %{errPct} hata ({prov.wrong_count}/{prov.attempts})
                                </span>
                              </div>
                              <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  style={{ width: `${Math.min(100, Math.max(8, errPct))}%` }}
                                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-rose-500 transition-all duration-500"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Anonim Kaşif Sıralaması */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-2.5">
                    <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                      <Trophy className="w-4 h-4 text-amber-500" />
                      <span>Anonim Kaşif Sıralaması (Sıfır PII)</span>
                    </h3>
                    {analytics.top_explorers.length === 0 ? (
                      <p className="text-xs font-bold text-slate-500 py-2 text-center">
                        Bu sınıf kodunda kayıtlı anonim öğrenci bulunamadı.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {analytics.top_explorers.slice(0, 8).map((st, idx) => (
                          <div
                            key={`${st.student_id}-${idx}`}
                            className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-6 h-6 rounded-lg bg-amber-100 text-amber-900 font-black flex items-center justify-center shrink-0">
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="font-black text-slate-800 truncate">
                                  {st.nickname}{' '}
                                  {st.classroom_code && (
                                    <span className="ml-1 px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700 text-[10px]">
                                      {st.classroom_code}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] font-bold text-slate-500">
                                  {st.explorer_rank} • Keşif: {st.explored_count}/81 • Rota:{' '}
                                  {st.routes_completed}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 font-black">
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px]">
                                %{Math.round(st.accuracy * 100)}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-xs">
                                ★ {st.stars}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Tematik Rozet Özeti */}
                  {analytics.thematic_badge_summary.length > 0 && (
                    <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-2.5">
                      <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                        <Medal className="w-4 h-4 text-amber-500" />
                        <span>Tematik Rozet Kazanım Özeti</span>
                      </h3>
                      <div className="grid grid-cols-2 gap-2">
                        {analytics.thematic_badge_summary.map((tb) => (
                          <div
                            key={tb.id}
                            className="rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-extrabold text-slate-800 truncate">
                              {tb.emoji} {tb.title}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-white border border-amber-300 text-amber-900 font-black shrink-0">
                              {tb.unlocked_count}/{Math.max(tb.total_students, analytics.student_count)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          )}
        </div>

        {/* Footer with Reset Demo Session */}
        <div className="px-5 py-3.5 bg-white border-t-2 border-[#ECE5D5] flex items-center justify-between gap-3 print:hidden">
          <div className="text-xs font-bold text-slate-500">
            Keşfedilen:{' '}
            <strong className="text-slate-800">{profile.explored_plates.length}/81</strong> • Doğru:{' '}
            <strong className="text-slate-800">
              {profile.correct_count}/{profile.answered_count}
            </strong>{' '}
            • Rota: <strong className="text-slate-800">{profile.routes_completed}</strong>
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
