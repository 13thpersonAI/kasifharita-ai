import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpenCheck,
  CheckCircle2,
  Cpu,
  Download,
  Gauge,
  Loader2,
  Medal,
  Printer,
  RefreshCw,
  Route as RouteIcon,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { downloadClassroomCsv, getClassroomAnalytics } from '../services/api';
import {
  type ClassroomAnalytics,
  type ConnectionStatus,
  MEB_OUTCOMES,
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
  onResetSession: () => Promise<void>;
  onRefreshTelemetry: () => Promise<void>;
}

type DrawerTab = 'telemetry' | 'classroom';

export const AiOpsDrawer: React.FC<AiOpsDrawerProps> = ({
  open,
  onClose,
  connectionStatus,
  profile,
  telemetry,
  onResetSession,
  onRefreshTelemetry,
}) => {
  const [activeTab, setActiveTab] = useState<DrawerTab>('telemetry');
  const [resetting, setResetting] = useState(false);
  const [resetDone, setResetDone] = useState(false);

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
                BKT Uyarlanabilir Öğrenme • Sınıf Analitiği • MEB Müfredat • AIOps Telemetri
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

          {/* 2-Tab Switcher */}
          <div
            role="tablist"
            className="grid grid-cols-2 gap-1.5 bg-slate-800/90 p-1 rounded-2xl print:hidden"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'telemetry'}
              onClick={() => setActiveTab('telemetry')}
              className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'telemetry'
                  ? 'bg-amber-400 text-slate-950 shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Activity className="w-4 h-4" />
              <span>Operasyonel YZ & Telemetri</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'classroom'}
              onClick={() => setActiveTab('classroom')}
              className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'classroom'
                  ? 'bg-emerald-400 text-slate-950 shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Sınıf Raporu & Analitik</span>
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
                    onClick={() => void onRefreshTelemetry()}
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
            </>
          ) : (
            /* ==================== TAB 2: SINIF RAPORU & ANALİTİK ==================== */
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
