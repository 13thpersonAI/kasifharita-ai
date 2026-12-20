import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  FlaskConical,
  GraduationCap,
  Loader2,
  Lock,
  Printer,
  Radio,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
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

type DrawerView = 'teacher' | 'technical';
type TechSectionId = 'llmops' | 'quality' | 'slo' | 'events';

const RED_TEAM_CATEGORY_LABELS: Record<string, string> = {
  prompt_injection: 'Prompt Injection',
  child_safety: 'Çocuk Güvenliği',
  anti_spoiler: 'Anti-Spoiler',
  rag_hallucination: 'RAG Halüsinasyon',
  hallucination: 'RAG Halüsinasyon',
  xss_boundary: 'XSS / Sınır',
  xss: 'XSS / Sınır',
  input_boundary: 'XSS / Sınır',
};

function formatRedTeamCategory(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[\s/-]+/g, '_');
  return RED_TEAM_CATEGORY_LABELS[key] ?? raw;
}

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

function getTeacherRegionBadge(pct: number): {
  label: string;
  pillClass: string;
  barColor: string;
} {
  if (pct >= 70) {
    return {
      label: 'Pekiştirildi',
      pillClass: 'bg-emerald-100 text-emerald-800',
      barColor: '#10B981',
    };
  }
  if (pct >= 45) {
    return {
      label: 'Gelişiyor',
      pillClass: 'bg-amber-100 text-amber-800',
      barColor: '#F59E0B',
    };
  }
  return {
    label: 'Yeni Başladı',
    pillClass: 'bg-sky-100 text-sky-800',
    barColor: '#0EA5E9',
  };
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
  // Default to the simple, warm, jargon-free Teacher Overview!
  const [activeView, setActiveView] = useState<DrawerView>('teacher');
  const [adultUnlocked, setAdultUnlocked] = useState(false);
  const [gateAnswer, setGateAnswer] = useState('');
  const [gateError, setGateError] = useState(false);

  // Collapsible accordions inside Technical Inspector (all compact & scannable)
  const [openTechSections, setOpenTechSections] = useState<Record<TechSectionId, boolean>>({
    llmops: true,
    quality: false,
    slo: false,
    events: false,
  });

  // Teacher classroom state
  const [classroomFilter, setClassroomFilter] = useState<string>(profile.classroom_code || 'ALL');
  const [analytics, setAnalytics] = useState<ClassroomAnalytics | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  // Technical controls state
  const [resetting, setResetting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [switchingMode, setSwitchingMode] = useState<PromptABMode | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);
  const [refreshingQuality, setRefreshingQuality] = useState(false);

  useEffect(() => {
    if (profile.classroom_code) {
      setClassroomFilter(profile.classroom_code);
    }
  }, [profile.classroom_code]);

  const loadAnalytics = useCallback(async (code: string) => {
    setLoadingAnalytics(true);
    try {
      const normalized = code.trim().toUpperCase() || 'ALL';
      const data = await getClassroomAnalytics(normalized);
      setAnalytics(data);
    } finally {
      setLoadingAnalytics(false);
    }
  }, []);

  useEffect(() => {
    if (open && adultUnlocked) {
      void loadAnalytics(classroomFilter);
      if (activeView === 'technical') {
        void onRefreshLLMOps();
        void onRefreshObservability();
        if (!qualityReport) {
          void onRefreshQualityReport(false);
        }
      }
    }
  }, [
    open,
    adultUnlocked,
    activeView,
    classroomFilter,
    loadAnalytics,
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

  const toggleSection = (id: TechSectionId) => {
    setOpenTechSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleGateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (gateAnswer.trim() === '42') {
      setAdultUnlocked(true);
      setGateError(false);
      setGateAnswer('');
    } else {
      setGateError(true);
    }
  };

  const handleRefreshAll = async () => {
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
    setResetting(true);
    try {
      await onResetSession();
      await loadAnalytics(classroomFilter);
    } finally {
      setResetting(false);
    }
  };

  const handleDownloadCsv = async () => {
    setExportingCsv(true);
    try {
      await downloadClassroomCsv(classroomFilter.trim().toUpperCase() || 'ALL');
    } finally {
      setExportingCsv(false);
    }
  };

  const handleModeSwitch = async (mode: PromptABMode) => {
    setSwitchingMode(mode);
    try {
      const updated = await setPromptExperimentMode(mode);
      onLLMOpsChange(updated);
    } finally {
      setSwitchingMode(null);
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      const res = await clearSemanticCache();
      onLLMOpsChange(res.llmops);
      setCacheNotice(`${res.cleared_entries} önbellek kaydı temizlendi.`);
      window.setTimeout(() => setCacheNotice(null), 3000);
    } finally {
      setClearingCache(false);
    }
  };

  const handleRefreshQuality = async () => {
    setRefreshingQuality(true);
    try {
      await onRefreshQualityReport(true);
    } finally {
      setRefreshingQuality(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Öğretmen ve Teknik Denetim Paneli"
    >
      <div className="flex-1 print:hidden" onClick={onClose} />

      <aside className="w-full max-w-xl bg-[#FFFDF7] h-full shadow-2xl border-l-2 border-[#ECE5D5] flex flex-col overflow-hidden animate-slide-in-right">
        {/* Clean Warm Header */}
        <div className="px-5 py-4 bg-white border-b-2 border-[#ECE5D5] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-sky-100 border-2 border-sky-200 flex items-center justify-center text-xl">
              👩‍🏫
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-800 leading-tight">
                Öğretmen & Gelişim Paneli
              </h2>
              <p className="text-xs font-bold text-slate-500">
                İlkokul öğretmenleri için sade rapor • Değerlendiriciler için teknik sekme
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Paneli kapat"
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors cursor-pointer print:hidden"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Gentle Parent/Teacher Gate (Khan Academy Kids best practice!) */}
        {!adultUnlocked ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-5">
            <div className="w-16 h-16 rounded-3xl bg-amber-100 border-2 border-amber-300 flex items-center justify-center shadow-sm">
              <Lock className="w-8 h-8 text-amber-700" />
            </div>
            <div className="max-w-sm space-y-1.5">
              <h3 className="text-lg font-black text-slate-800">
                Bu Alan Öğretmenler ve Veliler İçindir
              </h3>
              <p className="text-sm font-semibold text-slate-600 leading-relaxed">
                Öğrencilerin harita oyunundan dikkati dağılmasın diye rapor ve ayarları yetişkin
                kapısının arkasına aldık.
              </p>
            </div>

            <form
              onSubmit={handleGateSubmit}
              className="w-full max-w-xs rounded-3xl bg-white border-2 border-[#ECE5D5] p-5 space-y-3 shadow-xs"
            >
              <label
                htmlFor="adult-gate-input"
                className="block text-sm font-black text-slate-700"
              >
                Yetişkin Doğrulaması: <span className="text-sky-700">6 × 7 = ?</span>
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
                placeholder="Cevabı yazın (42)"
                className="w-full px-4 py-2.5 rounded-2xl bg-slate-50 border-2 border-slate-200 focus:border-sky-400 focus:bg-white focus:outline-none text-center text-base font-black text-slate-800"
              />
              {gateError && (
                <p className="text-xs font-extrabold text-rose-600">
                  İpucu: 6 kere 7 eşittir 42 😊
                </p>
              )}
              <button
                type="submit"
                className="btn-3d w-full py-2.5 rounded-2xl bg-sky-500 hover:bg-sky-600 border-sky-700 text-white font-black text-sm cursor-pointer"
              >
                Öğretmen Paneline Gir
              </button>
            </form>

            <button
              type="button"
              onClick={() => setAdultUnlocked(true)}
              className="text-xs font-extrabold text-slate-500 hover:text-sky-700 underline underline-offset-2 cursor-pointer"
            >
              Öğretmenim / İnceleyiciyim — Hızlı Giriş →
            </button>
          </div>
        ) : (
          <>
            {/* Simple 2-Audience Switcher */}
            <div className="px-5 pt-3 pb-3 bg-slate-50 border-b border-[#ECE5D5] print:hidden">
              <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-white border-2 border-[#ECE5D5]">
                <button
                  type="button"
                  onClick={() => setActiveView('teacher')}
                  className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeView === 'teacher'
                      ? 'bg-emerald-500 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <GraduationCap className="w-4 h-4" />
                  <span>Öğretmen Özeti</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('technical')}
                  className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeView === 'technical'
                      ? 'bg-slate-800 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>Teknik & YZ Denetimi</span>
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scroll">
              {activeView === 'teacher' ? (
                /* ================= VIEW 1: SADE ÖĞRETMEN ÖZETİ (SIFIR JARGON) ================= */
                <div className="space-y-4 animate-pop-in">
                  {/* 3 Big Plain-Turkish Summary Cards */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-2xl bg-sky-50 border-2 border-sky-200 p-3 text-center">
                      <div className="text-[11px] font-extrabold text-sky-700">Keşfedilen İl</div>
                      <div className="text-2xl font-black text-sky-950 mt-0.5">
                        {profile.explored_plates.length}
                        <span className="text-sm font-bold text-sky-600">/81</span>
                      </div>
                    </div>
                    <div className="rounded-2xl bg-emerald-50 border-2 border-emerald-200 p-3 text-center">
                      <div className="text-[11px] font-extrabold text-emerald-700">Genel Başarı</div>
                      <div className="text-2xl font-black text-emerald-950 mt-0.5">
                        %{accuracyPct}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-amber-50 border-2 border-amber-200 p-3 text-center">
                      <div className="text-[11px] font-extrabold text-amber-800">
                        Önerilen Bölge
                      </div>
                      <div className="text-xs sm:text-sm font-black text-amber-950 mt-1.5 leading-tight truncate">
                        {profile.recommended_region_name.replace(' Bölgesi', '')}
                      </div>
                    </div>
                  </div>

                  {/* 7 Regions in Plain Traffic-Light Turkish */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-slate-800">
                        7 Bölge Öğrenme Durumu
                      </h3>
                      <span className="text-[11px] font-bold text-slate-500">
                        {profile.nickname || 'Minik Kaşif'}
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {REGIONS.map((region) => {
                        const pct = Math.round((profile.region_mastery[region.id] ?? 0.25) * 100);
                        const status = getTeacherRegionBadge(pct);
                        return (
                          <div key={region.id} className="space-y-1">
                            <div className="flex items-center justify-between text-xs font-extrabold">
                              <span className="text-slate-700 flex items-center gap-1.5">
                                <span>{region.emoji}</span>
                                <span>{region.shortName}</span>
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black ${status.pillClass}`}
                              >
                                {status.label} • %{pct}
                              </span>
                            </div>
                            <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                style={{
                                  width: `${Math.min(100, Math.max(8, pct))}%`,
                                  backgroundColor: status.barColor,
                                }}
                                className="h-full rounded-full transition-all duration-500"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Classroom Report & One-Click Excel Download */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-emerald-600" />
                        <span>Sınıf Raporu (Anonim)</span>
                      </h3>
                      <span className="text-[11px] font-bold text-slate-500">
                        {analytics ? `${analytics.student_count} öğrenci` : 'Yükleniyor...'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 print:hidden">
                      <input
                        type="text"
                        value={classroomFilter}
                        onChange={(e) => setClassroomFilter(e.target.value.toUpperCase())}
                        placeholder="Sınıf kodu (ALL = Tümü)"
                        aria-label="Sınıf kodu filtresi"
                        className="flex-1 px-3 py-2 rounded-xl bg-slate-50 border-2 border-slate-200 focus:border-emerald-400 focus:bg-white focus:outline-none text-xs font-black uppercase text-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => setClassroomFilter('ALL')}
                        className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black cursor-pointer"
                      >
                        Tümü
                      </button>
                      <button
                        type="button"
                        disabled={loadingAnalytics}
                        onClick={() => void loadAnalytics(classroomFilter)}
                        className="p-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white cursor-pointer"
                        aria-label="Sınıf raporunu yenile"
                      >
                        <RefreshCw className={`w-4 h-4 ${loadingAnalytics ? 'animate-spin' : ''}`} />
                      </button>
                    </div>

                    {/* Hardest Provinces for Classroom Review */}
                    {analytics && analytics.hardest_provinces.length > 0 ? (
                      <div className="rounded-xl bg-rose-50/70 border border-rose-200 p-3 space-y-1.5">
                        <div className="text-xs font-black text-rose-900 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                          <span>Derste Tekrar Önerilen İller</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {analytics.hardest_provinces.slice(0, 5).map((hp) => (
                            <span
                              key={hp.plate}
                              className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-xs font-extrabold text-rose-800"
                            >
                              {hp.province_name} (%{Math.round(hp.error_rate * 100)} hata)
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs font-semibold text-slate-500">
                        Öğrenciler soru çözdükçe derste tekrar edilmesi gereken iller burada
                        otomatik listelenir.
                      </p>
                    )}

                    <div className="flex items-center gap-2 pt-1 print:hidden">
                      <button
                        type="button"
                        disabled={exportingCsv}
                        onClick={() => void handleDownloadCsv()}
                        className="btn-3d-sm flex-1 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 border-emerald-700 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {exportingCsv ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                        <span>Excel (CSV) İndir</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-slate-200 text-slate-700 font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-4 h-4" />
                        <span>Yazdır</span>
                      </button>
                    </div>
                  </div>

                  {/* Clean MEB Outcomes Summary */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-4 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-black text-slate-800">
                      <BookOpenCheck className="w-4 h-4 text-emerald-600" />
                      <span>Kapsanan MEB 3.-4. Sınıf Kazanımları</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {MEB_OUTCOMES.map((item) => (
                        <span
                          key={item.code}
                          className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-900"
                        >
                          <strong>{item.code}</strong> • {item.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                /* ================= VIEW 2: TEKNİK & YZ DENETİMİ (4 DERLİ TOPLU AKORDEON) ================= */
                <div className="space-y-3 animate-pop-in">
                  {/* Compact Executive Status Banner */}
                  <div className="rounded-2xl bg-slate-900 text-white p-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-extrabold">
                      {isLive ? (
                        <Wifi className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <WifiOff className="w-4 h-4 text-amber-400" />
                      )}
                      <span>{isLive ? 'FastAPI Canlı Sunucu' : 'Yerel Çevrimdışı Motor'}</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px]">
                        SLO: {observability.slo_status}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 text-[10px]">
                        Guardrail %{guardrailPct}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={refreshing}
                      onClick={() => void handleRefreshAll()}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
                      <span>Yenile</span>
                    </button>
                  </div>

                  {/* ACCORDION 1: LLMOps, PromptOps A/B & Cache */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleSection('llmops')}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Cpu className="w-4 h-4 text-sky-600 shrink-0" />
                        <div>
                          <div className="text-xs sm:text-sm font-black text-slate-800">
                            PromptOps A/B, Önbellek & Devre Kesici
                          </div>
                          <div className="text-[11px] font-bold text-slate-500">
                            Mod: {llmops.prompt_ab.mode} • Cache: %{cacheHitPct} • CB:{' '}
                            {llmops.circuit_breaker.state} • RAG: %{ragGroundingPct}
                          </div>
                        </div>
                      </div>
                      {openTechSections.llmops ? (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                    </button>

                    {openTechSections.llmops && (
                      <div className="px-4 pb-4 pt-1 border-t border-slate-100 space-y-3">
                        {/* A/B Toggle */}
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: 'ab_test', label: 'A/B (%50/%50)' },
                              { id: 'v1', label: 'Sadece v1' },
                              { id: 'v2', label: 'Sadece v2' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={switchingMode !== null}
                              onClick={() => void handleModeSwitch(opt.id)}
                              className={`py-1.5 px-2 rounded-xl text-[11px] font-black border transition-all cursor-pointer ${
                                llmops.prompt_ab.mode === opt.id
                                  ? 'bg-sky-600 border-sky-600 text-white'
                                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-sky-50'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                            <div className="font-black text-slate-700">Prompt v1 (Klasik)</div>
                            <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                              {v1Stats.calls} çağrı • {v1Stats.avg_latency_ms.toFixed(1)} ms •
                              Guardrail %{Math.round(v1Stats.guardrail_pass_rate * 100)}
                            </div>
                          </div>
                          <div className="rounded-xl bg-sky-50 border border-sky-200 p-2.5">
                            <div className="font-black text-sky-900">Prompt v2 (RAG + Sokratik)</div>
                            <div className="text-[11px] font-bold text-sky-700 mt-0.5">
                              {v2Stats.calls} çağrı • {v2Stats.avg_latency_ms.toFixed(1)} ms •
                              Guardrail %{Math.round(v2Stats.guardrail_pass_rate * 100)}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2 text-xs">
                          <div className="font-bold text-amber-950 flex items-center gap-1.5">
                            <Zap className="w-3.5 h-3.5 text-amber-600" />
                            <span>
                              Önbellek: <strong>%{cacheHitPct}</strong> ({llmops.semantic_cache.hits}
                              /{llmops.semantic_cache.hits + llmops.semantic_cache.misses}) •{' '}
                              {llmops.semantic_cache.estimated_tokens_saved} token tasarrufu
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={clearingCache}
                            onClick={() => void handleClearCache()}
                            className="px-2 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Temizle</span>
                          </button>
                        </div>
                        {cacheNotice && (
                          <div className="text-[11px] font-extrabold text-emerald-700">
                            ✓ {cacheNotice}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* ACCORDION 2: Quality, Ateşman, Judge, Red-Team & BKT Calibration */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleSection('quality')}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FlaskConical className="w-4 h-4 text-violet-600 shrink-0" />
                        <div>
                          <div className="text-xs sm:text-sm font-black text-slate-800">
                            AI Evals, Ateşman, Jüri & Red-Teaming
                          </div>
                          <div className="text-[11px] font-bold text-slate-500">
                            {qualityReport
                              ? `Ateşman ${qualityReport.atesman_readability.dataset_mean.toFixed(1)} • Jüri ${qualityReport.pedagogical_judge.overall_score_5.toFixed(2)}/5 • Red-Team %${Math.round(toPercentValue(qualityReport.red_team_security.block_rate))}`
                              : 'Kalite karnesini görmek için açın'}
                          </div>
                        </div>
                      </div>
                      {openTechSections.quality ? (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                    </button>

                    {openTechSections.quality && (
                      <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-extrabold text-slate-600">
                            Canlı 4 Boyutlu Pedagojik & Güvenlik Denetimi
                          </span>
                          <button
                            type="button"
                            disabled={refreshingQuality}
                            onClick={() => void handleRefreshQuality()}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${refreshingQuality ? 'animate-spin' : ''}`}
                            />
                            <span>Denetimi Yenile</span>
                          </button>
                        </div>

                        {qualityReport ? (
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded-xl bg-sky-50 border border-sky-200 p-2.5">
                              <div className="font-black text-sky-900">Ateşman (1997)</div>
                              <div className="text-lg font-black text-sky-950">
                                {qualityReport.atesman_readability.dataset_mean.toFixed(1)}
                              </div>
                              <div className="text-[10px] font-bold text-sky-700">
                                {qualityReport.atesman_readability.sample_size} cümle • ≥50: %
                                {Math.round(
                                  toPercentValue(qualityReport.atesman_readability.pct_above_50)
                                )}
                              </div>
                            </div>
                            <div className="rounded-xl bg-violet-50 border border-violet-200 p-2.5">
                              <div className="font-black text-violet-900">Pedagojik Jüri</div>
                              <div className="text-lg font-black text-violet-950">
                                {qualityReport.pedagogical_judge.overall_score_5.toFixed(2)} / 5.0
                              </div>
                              <div className="text-[10px] font-bold text-violet-700">
                                MEB {qualityReport.pedagogical_judge.meb_alignment.toFixed(1)} •
                                Güvenlik{' '}
                                {qualityReport.pedagogical_judge.distractor_and_safety.toFixed(1)}
                              </div>
                            </div>
                            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5">
                              <div className="font-black text-emerald-900">Red-Teaming</div>
                              <div className="text-lg font-black text-emerald-950">
                                %{Math.round(toPercentValue(qualityReport.red_team_security.block_rate))}
                              </div>
                              <div className="text-[10px] font-bold text-emerald-700">
                                {qualityReport.red_team_security.attacks_blocked}/
                                {qualityReport.red_team_security.total_attacks_tested} engellendi •{' '}
                                {qualityReport.red_team_security.false_positives} FP
                              </div>
                            </div>
                            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5">
                              <div className="font-black text-amber-900">BKT Kalibrasyon</div>
                              <div className="text-lg font-black text-amber-950">
                                {qualityReport.bkt_calibration.calibrated_brier_score.toFixed(3)}
                              </div>
                              <div className="text-[10px] font-bold text-amber-800">
                                Brier • Doğruluk %
                                {Math.round(
                                  toPercentValue(qualityReport.bkt_calibration.calibration_accuracy)
                                )}
                              </div>
                            </div>
                            <div className="col-span-2 flex flex-wrap gap-1 pt-0.5">
                              {qualityReport.red_team_security.categories.map((cat) => (
                                <span
                                  key={cat}
                                  className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-extrabold text-emerald-800"
                                >
                                  ✓ {formatRedTeamCategory(cat)}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div className="text-xs font-bold text-slate-500 py-2">
                            Kalite raporu yükleniyor...
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* ACCORDION 3: Production Observability & 5 SLO Alerts */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleSection('slo')}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Radio className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div>
                          <div className="text-xs sm:text-sm font-black text-slate-800">
                            Üretim Gözlemlenebilirliği & SLO ({observability.prometheus_endpoint})
                          </div>
                          <div className="text-[11px] font-bold text-slate-500">
                            P95: {observability.http_metrics.p95_ms.toFixed(1)} ms • Hata: %
                            {Math.round(toPercentValue(observability.http_metrics.error_rate))} •
                            Süre: {formatUptime(observability.uptime_seconds)}
                          </div>
                        </div>
                      </div>
                      {openTechSections.slo ? (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                    </button>

                    {openTechSections.slo && (
                      <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-2.5">
                        <div className="grid grid-cols-3 gap-2 text-center text-xs">
                          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2">
                            <div className="text-[10px] font-bold text-slate-500">P50</div>
                            <div className="font-black text-slate-800">
                              {observability.http_metrics.p50_ms.toFixed(1)} ms
                            </div>
                          </div>
                          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2">
                            <div className="text-[10px] font-bold text-emerald-700">P95 SLA</div>
                            <div className="font-black text-emerald-900">
                              {observability.http_metrics.p95_ms.toFixed(1)} ms
                            </div>
                          </div>
                          <div className="rounded-xl bg-sky-50 border border-sky-200 p-2">
                            <div className="text-[10px] font-bold text-sky-700">P99</div>
                            <div className="font-black text-sky-900">
                              {observability.http_metrics.p99_ms.toFixed(1)} ms
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          {observability.alerts.map((al) => (
                            <div
                              key={al.id}
                              className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="font-extrabold text-slate-700 truncate">
                                {al.name}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="font-mono text-[11px] font-bold text-slate-600">
                                  {al.current_value}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                    al.status === 'OK'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : al.status === 'WARN'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-rose-100 text-rose-800'
                                  }`}
                                >
                                  {al.status}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* ACCORDION 4: Recent AI Events */}
                  <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleSection('events')}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Activity className="w-4 h-4 text-amber-600 shrink-0" />
                        <div>
                          <div className="text-xs sm:text-sm font-black text-slate-800">
                            Canlı YZ Olay Günlüğü
                          </div>
                          <div className="text-[11px] font-bold text-slate-500">
                            Toplam {telemetry.total_ai_calls} çağrı • Ort.{' '}
                            {Math.round(telemetry.avg_latency_ms)} ms
                          </div>
                        </div>
                      </div>
                      {openTechSections.events ? (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                    </button>

                    {openTechSections.events && (
                      <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-1.5">
                        {telemetry.recent_events.length === 0 ? (
                          <p className="text-xs font-bold text-slate-500 py-2 text-center">
                            Henüz YZ olayı kaydedilmedi.
                          </p>
                        ) : (
                          telemetry.recent_events.slice(0, 8).map((ev, idx) => (
                            <div
                              key={`${ev.timestamp}-${idx}`}
                              className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-mono text-[10px] text-slate-400">
                                  {formatTime(ev.timestamp)}
                                </span>
                                <span className="font-black text-slate-800 truncate">
                                  {ev.operation}
                                </span>
                                {ev.prompt_version && (
                                  <span className="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 text-[10px] font-black">
                                    {ev.prompt_version}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="font-mono text-[11px] font-bold text-slate-600">
                                  {Math.round(ev.latency_ms)} ms
                                </span>
                                <CheckCircle2
                                  className={`w-3.5 h-3.5 ${
                                    ev.guardrail_passed ? 'text-emerald-600' : 'text-rose-600'
                                  }`}
                                />
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {/* Quick link to BKT raw mastery summary */}
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-600">
                    <span className="flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>
                        RAG İndeksi: {llmops.rag_grounding.indexed_provinces} il /{' '}
                        {llmops.rag_grounding.indexed_facts} MEB gerçeği
                      </span>
                    </span>
                    <span className="flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                      <span>
                        ZPD Öneri:{' '}
                        {REGION_MAP[profile.recommended_region]?.shortName ??
                          profile.recommended_region_name}
                      </span>
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Clean Footer */}
            <div className="px-5 py-3 bg-white border-t-2 border-[#ECE5D5] flex items-center justify-between gap-3 print:hidden">
              <div className="text-xs font-bold text-slate-500">
                Keşif: <strong className="text-slate-800">{profile.explored_plates.length}/81</strong>{' '}
                • Doğru:{' '}
                <strong className="text-slate-800">
                  {profile.correct_count}/{profile.answered_count}
                </strong>
              </div>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleReset()}
                className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-black text-xs cursor-pointer disabled:opacity-60"
              >
                {resetting ? 'Sıfırlanıyor...' : 'Oturumu Sıfırla'}
              </button>
            </div>
          </>
        )}
      </aside>
    </div>
  );
};
