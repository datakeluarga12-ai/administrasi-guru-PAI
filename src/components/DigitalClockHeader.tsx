import React, { useEffect, useMemo, useState } from 'react';
import { Clock } from 'lucide-react';

function getIndonesianZoneLabel(date: Date): string {
  // Offset in minutes is negative for UTC+ zones
  const offsetHours = -date.getTimezoneOffset() / 60;
  if (offsetHours === 7) return 'WIB';
  if (offsetHours === 8) return 'WITA';
  if (offsetHours === 9) return 'WIT';
  try {
    const parts = new Intl.DateTimeFormat('id-ID', { timeZoneName: 'short' }).formatToParts(date);
    return parts.find((p) => p.type === 'timeZoneName')?.value || 'Lokal';
  } catch {
    return 'Lokal';
  }
}

function formatHijriDate(date: Date): string | null {
  try {
    const formatted = new Intl.DateTimeFormat('id-ID-u-ca-islamic-umalqura', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(date);
    return formatted;
  } catch {
    try {
      return new Intl.DateTimeFormat('id-ID-u-ca-islamic', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(date);
    } catch {
      return null;
    }
  }
}

export const DigitalClockHeader: React.FC = () => {
  const [now, setNow] = useState<Date>(() => new Date());
  const [use24Hour, setUse24Hour] = useState(true);

  useEffect(() => {
    // Align updates closely with real second ticks to avoid drift
    let intervalId: number | undefined;
    const msUntilNextSecond = 1000 - new Date().getMilliseconds();
    const timeoutId = window.setTimeout(() => {
      setNow(new Date());
      intervalId = window.setInterval(() => {
        setNow(new Date());
      }, 1000);
    }, msUntilNextSecond);

    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
    };
  }, []);

  const timeParts = useMemo(() => {
    const rawHours = now.getHours();
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');

    if (use24Hour) {
      return {
        hours: String(rawHours).padStart(2, '0'),
        minutes,
        seconds,
        period: '',
      };
    }

    const period = rawHours >= 12 ? 'PM' : 'AM';
    const hour12 = rawHours % 12 || 12;
    return {
      hours: String(hour12).padStart(2, '0'),
      minutes,
      seconds,
      period,
    };
  }, [now, use24Hour]);

  const dateInfo = useMemo(() => {
    const masehi = new Intl.DateTimeFormat('id-ID', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(now);
    const hijri = formatHijriDate(now);
    const zone = getIndonesianZoneLabel(now);
    return { masehi, hijri, zone };
  }, [now.getFullYear(), now.getMonth(), now.getDate(), now.getTimezoneOffset()]);

  return (
    <button
      type="button"
      onClick={() => setUse24Hour((prev) => !prev)}
      title={`Klik untuk beralih ke format ${use24Hour ? '12 jam (AM/PM)' : '24 jam'}`}
      aria-label={`Jam digital saat ini ${timeParts.hours}:${timeParts.minutes}:${timeParts.seconds} ${dateInfo.zone}, ${dateInfo.masehi}. Klik untuk ganti format waktu.`}
      className="group inline-flex items-center gap-3 rounded-xl border border-[#1E462B] bg-gradient-to-b from-[#112A1B] to-[#0B1D12] px-3.5 py-1.5 text-left shadow-xs transition-colors hover:border-[#22C55E]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#15803D]"
    >
      <Clock className="h-4 w-4 text-[#4ADE80] shrink-0 transition-transform group-hover:scale-105" />

      <div className="flex flex-col items-center sm:items-start leading-none">
        <div className="flex items-baseline gap-1.5">
          <span className="font-mono-num tabular-nums text-base md:text-lg font-bold tracking-wider text-[#F0FDF4]">
            {timeParts.hours}
            <span className="text-[#4ADE80] mx-[1px]">:</span>
            {timeParts.minutes}
            <span className="text-[#4ADE80] mx-[1px]">:</span>
            <span className="text-[#86EFAC]">{timeParts.seconds}</span>
          </span>
          {timeParts.period && (
            <span className="font-mono-num text-[10px] font-semibold text-[#86EFAC]">
              {timeParts.period}
            </span>
          )}
          <span className="text-[10px] font-semibold tracking-wide text-emerald-200/80">
            {dateInfo.zone}
          </span>
        </div>

        <div className="mt-1 flex items-center gap-1.5 text-[10px] text-emerald-100/80 whitespace-nowrap">
          <span>{dateInfo.masehi}</span>
          {dateInfo.hijri && (
            <>
              <span aria-hidden="true" className="text-emerald-400/60">·</span>
              <span className="hidden xl:inline text-emerald-200/90">{dateInfo.hijri}</span>
            </>
          )}
        </div>
      </div>
    </button>
  );
};
