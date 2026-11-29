import React, { useEffect, useMemo, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';

export interface ClockJadwalItem {
  hari: string;
  jam: string;
  kelas: string;
  materi: string;
  ruang: string;
}

interface DigitalClockWidgetProps {
  namaSekolah: string;
  jadwalList: ClockJadwalItem[];
}

type ClockFaceStyle = 'orbital' | 'flip' | 'klasik';
type IndonesiaTz = 'WIB' | 'WITA' | 'WIT' | 'LOKAL';

const TZ_MAP: Record<IndonesiaTz, { iana?: string; label: string }> = {
  WIB: { iana: 'Asia/Jakarta', label: 'WIB · Asia/Jakarta' },
  WITA: { iana: 'Asia/Makassar', label: 'WITA · Asia/Makassar' },
  WIT: { iana: 'Asia/Jayapura', label: 'WIT · Asia/Jayapura' },
  LOKAL: { iana: undefined, label: 'Waktu Perangkat' },
};

const STORAGE_STYLE_KEY = 'pai_dashboard_clock_style';
const STORAGE_12H_KEY = 'pai_dashboard_clock_12h';
const STORAGE_TZ_KEY = 'pai_dashboard_clock_tz';

function readStoredStyle(): ClockFaceStyle {
  try {
    const val = localStorage.getItem(STORAGE_STYLE_KEY);
    if (val === 'orbital' || val === 'flip' || val === 'klasik') return val;
  } catch {
    // ignore storage read error
  }
  return 'orbital';
}

function readStored12h(): boolean {
  try {
    return localStorage.getItem(STORAGE_12H_KEY) === '1';
  } catch {
    return false;
  }
}

function readStoredTz(): IndonesiaTz {
  try {
    const val = localStorage.getItem(STORAGE_TZ_KEY);
    if (val === 'WIB' || val === 'WITA' || val === 'WIT' || val === 'LOKAL') return val;
  } catch {
    // ignore
  }
  return 'WIB';
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatHijriDate(date: Date, timeZone?: string): string {
  const locales = ['id-ID-u-ca-islamic-umalqura', 'id-ID-u-ca-islamic'];
  for (const loc of locales) {
    try {
      const formatted = new Intl.DateTimeFormat(loc, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone,
      }).format(date);
      if (formatted && !formatted.includes('Invalid')) {
        return /\bH\b/i.test(formatted) ? formatted : `${formatted} H`;
      }
    } catch {
      // try next locale
    }
  }
  return '';
}

function parseTimeRangeMinutes(jamStr: string): { start: number; end: number } | null {
  const matches = jamStr.match(/(\d{1,2})[.:](\d{2})/g);
  if (!matches || matches.length === 0) return null;
  const toMin = (token: string) => {
    const [h, m] = token.split(/[.:]/).map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  };
  const start = toMin(matches[0]);
  if (start === null) return null;
  const end = matches[1] ? toMin(matches[1]) : start + 45;
  if (end === null) return null;
  return { start, end: end > start ? end : start + 45 };
}

function getGreeting(hour24: number): string {
  if (hour24 >= 4 && hour24 < 11) return 'Selamat Pagi';
  if (hour24 >= 11 && hour24 < 15) return 'Selamat Siang';
  if (hour24 >= 15 && hour24 < 18) return 'Selamat Sore';
  return 'Selamat Malam';
}

function getPeriodLabel(hour24: number): string {
  if (hour24 >= 4 && hour24 < 11) return 'Pagi';
  if (hour24 >= 11 && hour24 < 15) return 'Siang';
  if (hour24 >= 15 && hour24 < 18) return 'Sore';
  return 'Malam';
}

export const DigitalClockWidget: React.FC<DigitalClockWidgetProps> = ({
  namaSekolah,
  jadwalList,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  const [faceStyle, setFaceStyle] = useState<ClockFaceStyle>(readStoredStyle);
  const [use12Hour, setUse12Hour] = useState<boolean>(readStored12h);
  const [tz, setTz] = useState<IndonesiaTz>(readStoredTz);
  const [projectorOpen, setProjectorOpen] = useState(false);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_STYLE_KEY, faceStyle);
    } catch {
      // ignore
    }
  }, [faceStyle]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_12H_KEY, use12Hour ? '1' : '0');
    } catch {
      // ignore
    }
  }, [use12Hour]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TZ_KEY, tz);
    } catch {
      // ignore
    }
  }, [tz]);

  useEffect(() => {
    if (!projectorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProjectorOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [projectorOpen]);

  const timeZone = TZ_MAP[tz].iana;

  const timeParts = useMemo(() => {
    try {
      const formatter = new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
        timeZone,
      });
      const parts = formatter.formatToParts(now);
      const getNum = (type: string) =>
        Number(parts.find((p) => p.type === type)?.value ?? '0');
      const hour24 = getNum('hour') % 24;
      const minute = getNum('minute');
      const second = getNum('second');

      const weekday = new Intl.DateTimeFormat('id-ID', {
        weekday: 'long',
        timeZone,
      }).format(now);

      const masehiDate = new Intl.DateTimeFormat('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone,
      }).format(now);

      const hijriDate = formatHijriDate(now, timeZone);

      return { hour24, minute, second, weekday, masehiDate, hijriDate };
    } catch {
      return {
        hour24: now.getHours(),
        minute: now.getMinutes(),
        second: now.getSeconds(),
        weekday: 'Hari Ini',
        masehiDate: now.toLocaleDateString('id-ID'),
        hijriDate: '',
      };
    }
  }, [now, timeZone]);

  const displayHour = use12Hour
    ? pad2(timeParts.hour24 % 12 === 0 ? 12 : timeParts.hour24 % 12)
    : pad2(timeParts.hour24);
  const displayMinute = pad2(timeParts.minute);
  const displaySecond = pad2(timeParts.second);
  const amPm = timeParts.hour24 >= 12 ? 'PM' : 'AM';
  const currentTotalMin = timeParts.hour24 * 60 + timeParts.minute;

  const scheduleInsight = useMemo(() => {
    const todayKey = timeParts.weekday.toLowerCase();
    const todayItems = jadwalList
      .filter((item) => (item.hari || '').trim().toLowerCase() === todayKey)
      .map((item) => ({
        item,
        range: parseTimeRangeMinutes(item.jam || ''),
      }))
      .filter((entry): entry is { item: ClockJadwalItem; range: { start: number; end: number } } =>
        Boolean(entry.range)
      )
      .sort((a, b) => a.range.start - b.range.start);

    const active = todayItems.find(
      (entry) => currentTotalMin >= entry.range.start && currentTotalMin < entry.range.end
    );
    if (active) {
      const duration = Math.max(1, active.range.end - active.range.start);
      const elapsed = currentTotalMin - active.range.start;
      const pct = Math.min(100, Math.max(0, Math.round((elapsed / duration) * 100)));
      const remaining = active.range.end - currentTotalMin;
      return {
        mode: 'active' as const,
        heading: `Sedang Mengajar · ${active.item.kelas}`,
        detail: `${active.item.materi || 'Pembelajaran PAI'}${active.item.ruang ? ` · ${active.item.ruang}` : ''}`,
        statusText: `Sisa ${remaining} menit (${active.item.jam})`,
        progressPct: pct,
      };
    }

    const upcoming = todayItems.find((entry) => entry.range.start > currentTotalMin);
    if (upcoming) {
      const diff = upcoming.range.start - currentTotalMin;
      const jamDiff = Math.floor(diff / 60);
      const mntDiff = diff % 60;
      const countdownText =
        jamDiff > 0 ? `${jamDiff} jam ${mntDiff} mnt lagi` : `${mntDiff} menit lagi`;
      return {
        mode: 'upcoming' as const,
        heading: `Jadwal Berikutnya · ${upcoming.item.kelas}`,
        detail: `${upcoming.item.jam}${upcoming.item.ruang ? ` · ${upcoming.item.ruang}` : ''}`,
        statusText: `Dimulai dalam ${countdownText}`,
        progressPct: Math.round(((timeParts.minute * 60 + timeParts.second) / 3600) * 100),
      };
    }

    const dayPct = Math.round(((currentTotalMin * 60 + timeParts.second) / 86400) * 100);
    return {
      mode: 'idle' as const,
      heading:
        todayItems.length > 0
          ? `Jadwal ${timeParts.weekday} Selesai`
          : `Waktu ${getPeriodLabel(timeParts.hour24)} · Hari ${timeParts.weekday}`,
      detail: `${namaSekolah} · Progres hari berjalan ${dayPct}%`,
      statusText:
        todayItems.length > 0
          ? `${todayItems.length} sesi mengajar telah terlaksana hari ini`
          : 'Tidak ada jadwal tatap muka terdaftar hari ini',
      progressPct: dayPct,
    };
  }, [jadwalList, currentTotalMin, timeParts, namaSekolah]);

  const secondProgress = timeParts.second / 60;
  const minuteProgress = (timeParts.minute + timeParts.second / 60) / 60;

  // Orbital SVG ticks (60 crisp precision ticks)
  const orbitalTicks = useMemo(() => {
    return Array.from({ length: 60 }, (_, idx) => {
      const angleRad = ((idx * 6 - 90) * Math.PI) / 180;
      const isMajor = idx % 5 === 0;
      const rOuter = 38;
      const rInner = isMajor ? 31.5 : 34.5;
      return {
        idx,
        x1: 42 + rInner * Math.cos(angleRad),
        y1: 42 + rInner * Math.sin(angleRad),
        x2: 42 + rOuter * Math.cos(angleRad),
        y2: 42 + rOuter * Math.sin(angleRad),
        isMajor,
      };
    });
  }, []);

  const arcRadius = 25;
  const arcCircumference = 2 * Math.PI * arcRadius;
  const arcOffset = arcCircumference * (1 - secondProgress);

  return (
    <>
      <section
        aria-label="Jam Digital dan Kalender Akademik"
        className="rounded-xl border border-[#14532D] bg-[#0B2616] px-5 py-4 text-white"
      >
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          {/* Left Zone: Unique Interactive Timepiece */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0">
            {faceStyle === 'orbital' && (
              <div className="flex items-center gap-4 shrink-0" aria-live="off">
                <svg
                  viewBox="0 0 84 84"
                  className="h-[74px] w-[74px] shrink-0"
                  aria-hidden="true"
                >
                  {orbitalTicks.map((t) => {
                    const isPassed = t.idx <= timeParts.second;
                    const isCurrent = t.idx === timeParts.second;
                    return (
                      <line
                        key={t.idx}
                        x1={t.x1}
                        y1={t.y1}
                        x2={t.x2}
                        y2={t.y2}
                        stroke={
                          isCurrent
                            ? '#86EFAC'
                            : isPassed
                            ? '#4ADE80'
                            : t.isMajor
                            ? 'rgba(255,255,255,0.28)'
                            : 'rgba(255,255,255,0.12)'
                        }
                        strokeWidth={isCurrent ? 2.2 : t.isMajor ? 1.6 : 1}
                        strokeLinecap="round"
                      />
                    );
                  })}
                  <circle
                    cx="42"
                    cy="42"
                    r={arcRadius}
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="2.5"
                  />
                  <circle
                    cx="42"
                    cy="42"
                    r={arcRadius}
                    fill="none"
                    stroke="#4ADE80"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeDasharray={arcCircumference}
                    strokeDashoffset={arcOffset}
                    transform="rotate(-90 42 42)"
                    className="transition-[stroke-dashoffset] duration-300 ease-out"
                  />
                  <text
                    x="42"
                    y="46"
                    textAnchor="middle"
                    fill="#DCFCE7"
                    fontSize="13"
                    fontWeight="700"
                    className="font-mono-num"
                  >
                    {displaySecond}
                  </text>
                </svg>

                <div className="flex items-baseline gap-1.5">
                  <span className="text-4xl sm:text-[42px] font-bold tracking-tight text-white font-mono-num leading-none">
                    {displayHour}
                    <span className="text-[#4ADE80] mx-0.5">:</span>
                    {displayMinute}
                  </span>
                  <span className="text-xs font-semibold text-[#86EFAC] font-mono-num ml-1">
                    {use12Hour ? amPm : tz === 'LOKAL' ? '' : tz}
                  </span>
                </div>
              </div>
            )}

            {faceStyle === 'flip' && (
              <div className="flex items-center gap-1.5 shrink-0" aria-live="off">
                {[
                  { val: displayHour, label: 'Jam' },
                  { val: displayMinute, label: 'Mnt' },
                  { val: displaySecond, label: 'Dtk' },
                ].map((unit, idx) => (
                  <React.Fragment key={unit.label}>
                    <div className="relative flex h-[60px] w-[58px] items-center justify-center overflow-hidden rounded-lg border border-white/15 bg-[#06180E]">
                      <span className="text-3xl font-bold tracking-tight text-white font-mono-num leading-none">
                        {unit.val}
                      </span>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-black/70"
                      />
                    </div>
                    {idx < 2 && (
                      <span className="text-xl font-bold text-[#4ADE80] font-mono-num px-0.5">
                        :
                      </span>
                    )}
                  </React.Fragment>
                ))}
                <span className="ml-1.5 self-end pb-1 text-xs font-semibold text-[#86EFAC] font-mono-num">
                  {use12Hour ? amPm : tz === 'LOKAL' ? '' : tz}
                </span>
              </div>
            )}

            {faceStyle === 'klasik' && (
              <div className="shrink-0 space-y-2 min-w-[215px]" aria-live="off">
                <div className="flex items-baseline gap-2">
                  <span className="text-4xl font-bold tracking-tight text-white font-mono-num leading-none">
                    {displayHour}:{displayMinute}:{displaySecond}
                  </span>
                  <span className="text-xs font-semibold text-[#86EFAC] font-mono-num">
                    {use12Hour ? amPm : tz === 'LOKAL' ? '' : tz}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <svg className="h-1.5 w-full overflow-hidden rounded-full" aria-hidden="true">
                      <rect width="100%" height="100%" fill="rgba(255,255,255,0.12)" />
                      <rect
                        width={`${Math.round(secondProgress * 100)}%`}
                        height="100%"
                        fill="#4ADE80"
                        className="transition-all duration-300"
                      />
                    </svg>
                    <p className="mt-1 text-[10px] text-green-200/80 font-mono-num">
                      Detik {displaySecond}/60
                    </p>
                  </div>
                  <div>
                    <svg className="h-1.5 w-full overflow-hidden rounded-full" aria-hidden="true">
                      <rect width="100%" height="100%" fill="rgba(255,255,255,0.12)" />
                      <rect
                        width={`${Math.round(minuteProgress * 100)}%`}
                        height="100%"
                        fill="#86EFAC"
                        className="transition-all duration-300"
                      />
                    </svg>
                    <p className="mt-1 text-[10px] text-green-200/80 font-mono-num">
                      Menit {displayMinute}/60
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Date, Hijriah & Greeting Metadata (Unboxed Typography) */}
            <div className="min-w-0 space-y-1 border-t border-white/10 pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
              <p className="text-sm font-semibold text-white">
                {getGreeting(timeParts.hour24)}
                <span className="text-white/40 mx-2" aria-hidden="true">
                  ·
                </span>
                <span className="text-[#86EFAC]">{timeParts.masehiDate}</span>
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-green-100/85">
                {timeParts.hijriDate && (
                  <>
                    <span className="font-medium text-white/95">{timeParts.hijriDate}</span>
                    <span className="text-white/35" aria-hidden="true">
                      ·
                    </span>
                  </>
                )}
                <span>{TZ_MAP[tz].label}</span>
              </div>
              <p className="text-xs text-green-200/80 truncate">
                <span className="font-semibold text-white">{scheduleInsight.heading}</span>
                <span className="text-white/35 mx-1.5" aria-hidden="true">
                  ·
                </span>
                <span>{scheduleInsight.statusText}</span>
              </p>
            </div>
          </div>

          {/* Right Zone: Real Interactive Clock Controls */}
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3 xl:border-t-0 xl:border-l xl:pt-0 xl:pl-5 shrink-0">
            {/* Face Style Selector */}
            <div
              role="group"
              aria-label="Pilih gaya tampilan jam"
              className="flex items-center gap-0.5 rounded-lg bg-[#06180E] p-1 border border-white/10"
            >
              {(
                [
                  { id: 'orbital', label: 'Orbital' },
                  { id: 'flip', label: 'Flip' },
                  { id: 'klasik', label: 'Klasik' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFaceStyle(opt.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ADE80] ${
                    faceStyle === opt.id
                      ? 'bg-[#166534] text-white'
                      : 'text-green-200/80 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* 12H / 24H Format Switch */}
            <button
              type="button"
              onClick={() => setUse12Hour((prev) => !prev)}
              aria-label={`Ubah format jam ke ${use12Hour ? '24 jam' : '12 jam'}`}
              className="rounded-lg border border-white/15 bg-[#06180E] px-2.5 py-1.5 text-[11px] font-semibold text-green-100 hover:bg-[#14532D] transition-colors font-mono-num whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ADE80]"
            >
              {use12Hour ? '12J' : '24J'}
            </button>

            {/* Timezone Selector */}
            <select
              aria-label="Pilih zona waktu Indonesia"
              value={tz}
              onChange={(e) => setTz(e.target.value as IndonesiaTz)}
              className="rounded-lg border border-white/15 bg-[#06180E] px-2.5 py-1.5 text-[11px] font-semibold text-green-100 focus:border-[#4ADE80] focus:outline-none shrink-0"
            >
              <option value="WIB">WIB</option>
              <option value="WITA">WITA</option>
              <option value="WIT">WIT</option>
              <option value="LOKAL">Lokal</option>
            </select>

            {/* Classroom / Exam Projector Fullscreen Button */}
            <button
              type="button"
              onClick={() => setProjectorOpen(true)}
              aria-label="Buka mode jam layar penuh untuk kelas atau ujian"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#4ADE80] px-3 py-1.5 text-[11px] font-bold text-[#052E16] hover:bg-[#86EFAC] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Proyektor
            </button>
          </div>
        </div>
      </section>

      {/* Fullscreen Classroom / Exam Projector Clock Overlay */}
      {projectorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mode Jam Proyektor Kelas"
          className="fixed inset-0 z-50 flex flex-col justify-between bg-[#06180E] p-6 sm:p-10 text-white"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-white">{namaSekolah}</p>
              <p className="text-xs text-[#86EFAC]">
                {timeParts.masehiDate}
                {timeParts.hijriDate ? ` · ${timeParts.hijriDate}` : ''}
                {` · ${TZ_MAP[tz].label}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setProjectorOpen(false)}
              className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0"
            >
              <Minimize2 className="h-4 w-4" />
              Tutup Proyektor
            </button>
          </div>

          <div className="my-auto flex flex-col items-center justify-center text-center space-y-6 py-8">
            <div
              aria-live="off"
              className="font-mono-num text-[clamp(3.75rem,14vw,9.5rem)] font-bold tracking-tight text-white leading-none select-none"
            >
              {displayHour}
              <span className="text-[#4ADE80]">:</span>
              {displayMinute}
              <span className="text-[#4ADE80]">:</span>
              <span className="text-[#86EFAC]">{displaySecond}</span>
              {use12Hour && (
                <span className="ml-3 text-2xl sm:text-4xl font-semibold text-[#86EFAC] align-top">
                  {amPm}
                </span>
              )}
            </div>

            <div className="max-w-xl w-full space-y-2 border-t border-white/10 pt-5">
              <p className="text-base sm:text-lg font-semibold text-[#86EFAC]">
                {scheduleInsight.heading}
              </p>
              <p className="text-sm text-green-100/80">
                {scheduleInsight.detail} · {scheduleInsight.statusText}
              </p>
              <svg className="mx-auto mt-3 h-1.5 w-full max-w-md overflow-hidden rounded-full" aria-hidden="true">
                <rect width="100%" height="100%" fill="rgba(255,255,255,0.12)" />
                <rect
                  width={`${scheduleInsight.progressPct}%`}
                  height="100%"
                  fill="#4ADE80"
                  className="transition-all duration-500"
                />
              </svg>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-white/10 pt-4 text-xs text-green-200/70">
            <span>Mode Jam Proyektor Kelas &amp; Ruang Ujian</span>
            <span>Tekan Esc untuk kembali ke Dashboard</span>
          </div>
        </div>
      )}
    </>
  );
};
