import React, { useRef } from 'react';
import { Award, Download, Printer, ShieldCheck, X } from 'lucide-react';
import { REGIONS, type StudentProfile } from '../types/game';

interface CertificateModalProps {
  open: boolean;
  onClose: () => void;
  profile: StudentProfile;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function slugifyNickname(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/ı/g, 'i')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'kasif'
  );
}

export const CertificateModal: React.FC<CertificateModalProps> = ({
  open,
  onClose,
  profile,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);

  if (!open) return null;

  const nickname = profile.nickname?.trim() || 'Minik Kaşif';
  const exploredCount = profile.explored_plates.length;
  const accuracyPct =
    profile.answered_count > 0
      ? Math.round((profile.correct_count / profile.answered_count) * 100)
      : 100;

  const unlockedRegions = REGIONS.filter(
    (r) =>
      profile.unlocked_badges.includes(r.badgeTitle) ||
      profile.badges.some((b) => b.region_id === r.id && b.unlocked)
  );
  const unlockedThematic = (profile.thematic_badges ?? []).filter((t) => t.unlocked);

  const allUnlockedLabels: string[] = [
    ...unlockedRegions.map((r) => `${r.emoji} ${r.badgeTitle}`),
    ...unlockedThematic.map((t) => `${t.emoji} ${t.title}`),
  ];

  const todayFormatted = new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    let source = serializer.serializeToString(svgRef.current);
    if (!source.includes('xmlns="http://www.w3.org/2000/svg"')) {
      source = source.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${source}`], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kasifharita-basari-sertifikasi-${slugifyNickname(nickname)}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrint = () => {
    window.print();
  };

  // Safe XML-ready values for SVG text
  const safeNick = escapeXml(nickname);
  const safeRank = escapeXml(profile.explorer_rank);
  const safeDate = escapeXml(todayFormatted);
  const safeClass = profile.classroom_code ? escapeXml(profile.classroom_code) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/55 backdrop-blur-xs overflow-y-auto certificate-print-root"
      role="dialog"
      aria-modal="true"
      aria-label="Türkiye Kaşifi Başarı Sertifikası"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl rounded-3xl bg-[#FFFDF7] border-2 border-amber-300 shadow-2xl overflow-hidden animate-pop-in my-auto print:border-0 print:shadow-none print:rounded-none print:max-w-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header (hidden on print) */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-amber-400 via-yellow-400 to-teal-400 text-slate-950 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-white/90 flex items-center justify-center shadow-xs">
              <Award className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black leading-tight">
                🏅 Türkiye Kaşifi Başarı Sertifikası
              </h2>
              <p className="text-xs font-extrabold text-slate-800/85">
                SVG olarak indir veya PDF / yazıcıdan çıkart!
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Sertifikayı kapat"
            className="p-2 rounded-xl bg-white/60 hover:bg-white text-slate-900 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Certificate SVG Stage */}
        <div className="p-4 sm:p-6 bg-gradient-to-b from-amber-50/60 to-sky-50/40 print:p-0 print:bg-white">
          <div className="rounded-2xl overflow-hidden shadow-xl border-2 border-amber-200 bg-white print:shadow-none print:border-0 print:rounded-none">
            <svg
              ref={svgRef}
              viewBox="0 0 960 660"
              xmlns="http://www.w3.org/2000/svg"
              className="w-full h-auto block"
              role="img"
              aria-label={`${nickname} için Türkiye Kaşifi Başarı Sertifikası`}
            >
              <defs>
                <linearGradient id="cert-bg" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#FFFDF5" />
                  <stop offset="50%" stopColor="#FFFBEB" />
                  <stop offset="100%" stopColor="#F0FDFA" />
                </linearGradient>
                <linearGradient id="cert-gold" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#D97706" />
                  <stop offset="50%" stopColor="#F59E0B" />
                  <stop offset="100%" stopColor="#0D9488" />
                </linearGradient>
                <linearGradient id="cert-ribbon" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#0EA5E9" />
                  <stop offset="50%" stopColor="#14B8A6" />
                  <stop offset="100%" stopColor="#10B981" />
                </linearGradient>
                <linearGradient id="cert-seal" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#FDE047" />
                  <stop offset="100%" stopColor="#F59E0B" />
                </linearGradient>
              </defs>

              {/* Warm Parchment Background */}
              <rect x="0" y="0" width="960" height="660" fill="url(#cert-bg)" />

              {/* Subtle Decorative Sunburst Circles */}
              <circle cx="90" cy="90" r="140" fill="#FEF3C7" opacity="0.45" />
              <circle cx="870" cy="570" r="160" fill="#CCFBF1" opacity="0.5" />

              {/* Outer Ornate Gold-Turquoise Border */}
              <rect
                x="20"
                y="20"
                width="920"
                height="620"
                rx="26"
                fill="none"
                stroke="url(#cert-gold)"
                strokeWidth="7"
              />
              {/* Inner Dashed Accent Frame */}
              <rect
                x="36"
                y="36"
                width="888"
                height="588"
                rx="18"
                fill="none"
                stroke="#0D9488"
                strokeWidth="2"
                strokeDasharray="10 6"
                opacity="0.65"
              />

              {/* Corner Golden Medallions */}
              {[
                [56, 56],
                [904, 56],
                [56, 604],
                [904, 604],
              ].map(([cx, cy], idx) => (
                <g key={idx} transform={`translate(${cx}, ${cy})`}>
                  <circle r="13" fill="#FEF3C7" stroke="#D97706" strokeWidth="2.5" />
                  <circle r="5" fill="#0D9488" />
                </g>
              ))}

              {/* Top Crest: Illustrated Kaşif Baykuş Emblem */}
              <g transform="translate(480, 96)">
                <circle r="44" fill="url(#cert-seal)" stroke="#FFFFFF" strokeWidth="4" />
                <circle r="38" fill="#FEF3C7" stroke="#D97706" strokeWidth="2" />
                {/* Mini Owl SVG Crest */}
                <ellipse cx="0" cy="8" rx="22" ry="20" fill="#D97706" />
                <ellipse cx="0" cy="12" rx="14" ry="13" fill="#FEF3C7" />
                <polygon points="-16,-8 -22,-22 -6,-13" fill="#B45309" />
                <polygon points="16,-8 22,-22 6,-13" fill="#B45309" />
                <circle cx="-9" cy="-2" r="7.5" fill="#FFFFFF" stroke="#92400E" strokeWidth="1.5" />
                <circle cx="9" cy="-2" r="7.5" fill="#FFFFFF" stroke="#92400E" strokeWidth="1.5" />
                <circle cx="-8.5" cy="-2" r="3.5" fill="#0F172A" />
                <circle cx="9.5" cy="-2" r="3.5" fill="#0F172A" />
                <circle cx="-7.2" cy="-3.5" r="1.2" fill="#FFFFFF" />
                <circle cx="10.8" cy="-3.5" r="1.2" fill="#FFFFFF" />
                <polygon points="0,3 -4.5,9 4.5,9" fill="#F59E0B" />
                {/* Explorer Hat Brim */}
                <ellipse cx="0" cy="-16" rx="18" ry="4" fill="#0D9488" />
                <path d="M-11,-16 Q0,-28 11,-16 Z" fill="#14B8A6" />
              </g>

              {/* Header Ribbon & Title */}
              <text
                x="480"
                y="165"
                textAnchor="middle"
                fill="#0F766E"
                fontFamily="Nunito, Arial, sans-serif"
                fontSize="14"
                fontWeight="900"
                letterSpacing="4"
              >
                KAŞİFHARİTA AI • MEB 3-4. SINIF COĞRAFYA ATLASI
              </text>

              <text
                x="480"
                y="206"
                textAnchor="middle"
                fill="#0F172A"
                fontFamily="Nunito, Arial, sans-serif"
                fontSize="36"
                fontWeight="900"
              >
                TÜRKİYE KAŞİFİ BAŞARI SERTİFİKASI
              </text>

              {/* Subtitle */}
              <text
                x="480"
                y="238"
                textAnchor="middle"
                fill="#475569"
                fontFamily="Nunito, Arial, sans-serif"
                fontSize="16"
                fontWeight="700"
              >
                Bu belge, Türkiye&apos;nin 7 bölgesi ve 81 ilini merakla keşfeden değerli kaşifimize sunulmuştur:
              </text>

              {/* Anonymous Explorer Nickname Banner */}
              <rect
                x="230"
                y="256"
                width="500"
                height="62"
                rx="31"
                fill="#FFFFFF"
                stroke="#F59E0B"
                strokeWidth="3"
              />
              <text
                x="480"
                y="296"
                textAnchor="middle"
                fill="#0F172A"
                fontFamily="Nunito, Arial, sans-serif"
                fontSize="30"
                fontWeight="900"
              >
                {safeNick}
              </text>

              {/* Rank Ribbon Pill */}
              <rect x="330" y="330" width="300" height="32" rx="16" fill="url(#cert-ribbon)" />
              <text
                x="480"
                y="351"
                textAnchor="middle"
                fill="#FFFFFF"
                fontFamily="Nunito, Arial, sans-serif"
                fontSize="15"
                fontWeight="900"
              >
                ★ {safeRank} {safeClass ? `• ${safeClass}` : ''} ★
              </text>

              {/* 4 Key Stat Cards */}
              {[
                {
                  x: 82,
                  label: 'KAŞİF YILDIZI',
                  value: `${profile.stars} ★`,
                  bg: '#FEF3C7',
                  border: '#F59E0B',
                  color: '#92400E',
                },
                {
                  x: 286,
                  label: 'KEŞFEDİLEN İL',
                  value: `${exploredCount} / 81`,
                  bg: '#E0F2FE',
                  border: '#0EA5E9',
                  color: '#075985',
                },
                {
                  x: 490,
                  label: 'KOMŞU ROTASI',
                  value: `${profile.routes_completed} Rota`,
                  bg: '#EDE9FE',
                  border: '#8B5CF6',
                  color: '#5B21B6',
                },
                {
                  x: 694,
                  label: 'BAŞARI ORANI',
                  value: `%${accuracyPct}`,
                  bg: '#D1FAE5',
                  border: '#10B981',
                  color: '#065F46',
                },
              ].map((stat) => (
                <g key={stat.label} transform={`translate(${stat.x}, 382)`}>
                  <rect
                    width="184"
                    height="76"
                    rx="18"
                    fill={stat.bg}
                    stroke={stat.border}
                    strokeWidth="2.2"
                  />
                  <text
                    x="92"
                    y="27"
                    textAnchor="middle"
                    fill={stat.color}
                    fontFamily="Nunito, Arial, sans-serif"
                    fontSize="11"
                    fontWeight="900"
                    letterSpacing="1"
                  >
                    {stat.label}
                  </text>
                  <text
                    x="92"
                    y="58"
                    textAnchor="middle"
                    fill="#0F172A"
                    fontFamily="Nunito, Arial, sans-serif"
                    fontSize="24"
                    fontWeight="900"
                  >
                    {stat.value}
                  </text>
                </g>
              ))}

              {/* Unlocked Region & Thematic Badges Showcase */}
              <rect
                x="82"
                y="476"
                width="796"
                height="86"
                rx="18"
                fill="#FFFFFF"
                stroke="#E2E8F0"
                strokeWidth="2"
              />
              <text
                x="480"
                y="500"
                textAnchor="middle"
                fill="#64748B"
                fontFamily="Nunito, Arial, sans-serif"
                fontSize="12"
                fontWeight="900"
                letterSpacing="1.2"
              >
                KAZANILAN BÖLGE DAMGALARI &amp; TEMATİK ROZETLER ({allUnlockedLabels.length})
              </text>

              {allUnlockedLabels.length > 0 ? (
                <text
                  x="480"
                  y="534"
                  textAnchor="middle"
                  fill="#0F172A"
                  fontFamily="Nunito, Arial, sans-serif"
                  fontSize="14.5"
                  fontWeight="800"
                >
                  {escapeXml(allUnlockedLabels.slice(0, 5).join('  •  '))}
                  {allUnlockedLabels.length > 5
                    ? `  +${allUnlockedLabels.length - 5} rozet daha!`
                    : ''}
                </text>
              ) : (
                <text
                  x="480"
                  y="534"
                  textAnchor="middle"
                  fill="#0F766E"
                  fontFamily="Nunito, Arial, sans-serif"
                  fontSize="14.5"
                  fontWeight="800"
                >
                  🌟 Kaşif yolculuğu başladı! Bölgeleri keşfettikçe yeni damgalar burada parlayacak!
                </text>
              )}

              {/* Footer Row: Date + Zero-PII Assurance + Official Owl Stamp */}
              <text
                x="84"
                y="598"
                fill="#475569"
                fontFamily="Nunito, Arial, sans-serif"
                fontSize="13"
                fontWeight="800"
              >
                Tarih: {safeDate}
              </text>

              <text
                x="480"
                y="598"
                textAnchor="middle"
                fill="#059669"
                fontFamily="Nunito, Arial, sans-serif"
                fontSize="12.5"
                fontWeight="800"
              >
                🛡️ Anonim Kaşif Sertifikası — kişisel bilgi içermez
              </text>

              <text
                x="876"
                y="598"
                textAnchor="end"
                fill="#B45309"
                fontFamily="Nunito, Arial, sans-serif"
                fontSize="13"
                fontWeight="900"
              >
                🦉 Kaşif Baykuş Onaylı
              </text>
            </svg>
          </div>
        </div>

        {/* Bottom Actions Bar (hidden on print) */}
        <div className="px-5 py-4 bg-white border-t-2 border-[#EFE8D8] flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="inline-flex items-center gap-2 text-xs font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Anonim Kaşif Sertifikası — kişisel bilgi içermez</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="btn-3d px-4 py-2.5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 border-amber-700 text-white font-black text-xs sm:text-sm cursor-pointer flex items-center gap-2 shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>🖼️ Sertifikayı İndir (SVG)</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="btn-3d px-4 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-900 border-slate-950 text-white font-black text-xs sm:text-sm cursor-pointer flex items-center gap-2 shadow-sm"
            >
              <Printer className="w-4 h-4" />
              <span>🖨️ Yazdır / PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
