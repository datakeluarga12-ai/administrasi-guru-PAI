import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  BookOpen,
  Calendar,
  ClipboardCheck,
  Clock3,
  FileCheck2,
  GraduationCap,
  Layers,
  Users,
  X,
} from 'lucide-react';
import { AuthUser, DashboardSummary } from '../types/administrasi';
import { extractDisplayError, getDashboardSummary } from '../lib/firestoreRepo';
import {
  getCachedSupabaseDashboardSummary,
  subscribeSupabaseWorkspaceChanges,
} from '../lib/supabaseRepo';
import { AdministrasiChecklistCard } from './AdministrasiChecklistCard';
import { AdministrasiCompletionCharts } from './AdministrasiCompletionCharts';
import { AutoBackupWidget } from './AutoBackupWidget';
import { CbtBroadcastCard } from './CbtBroadcastCard';
import { CbtExamCalendarCard } from './CbtExamCalendarCard';
import { DigitalClockWidget } from './DigitalClockWidget';
import { TodayCbtSummaryWidget } from './TodayCbtSummaryWidget';

interface DashboardViewProps {
  user: AuthUser;
  onNavigate: (menuId: string) => void;
  onOpenCbtExam?: (examId?: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ user, onNavigate, onOpenCbtExam }) => {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [staleToastDismissed, setStaleToastDismissed] = useState(false);
  const [activityModuleFilter, setActivityModuleFilter] = useState<string>('ALL');

  useEffect(() => {
    let active = true;
    const cached =
      user.authSource === 'supabase' ? getCachedSupabaseDashboardSummary(user.id) : null;
    if (cached) {
      setSummary(cached);
      setLoading(false);
      setError('');
    } else {
      setLoading(true);
    }
    setStaleToastDismissed(false);

    const refresh = (showErrorOnFail: boolean) => {
      getDashboardSummary(user)
        .then((res) => {
          if (active) {
            setSummary(res);
            setError('');
          }
        })
        .catch((err) => {
          if (active && showErrorOnFail) {
            setError(extractDisplayError(err, 'Gagal memuat ringkasan dashboard.'));
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };

    refresh(!cached);

    const unsubRealtime =
      user.authSource === 'supabase'
        ? subscribeSupabaseWorkspaceChanges(
            user.id,
            ['administrasi_items', 'school_settings'],
            () => refresh(false)
          )
        : () => {};

    return () => {
      active = false;
      unsubRealtime();
    };
  }, [user.id, user.authSource]);

  const staleDocs = summary?.staleDocuments ?? [];
  const showStaleToast = !loading && !error && !staleToastDismissed && staleDocs.length > 0;

  useEffect(() => {
    if (!showStaleToast) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setStaleToastDismissed(true);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showStaleToast]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-32 animate-pulse rounded-xl border border-[#CBE3D0] bg-white" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-[#CBE3D0] bg-white" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error || 'Data dashboard tidak tersedia.'}
      </div>
    );
  }

  const namaSekolah = summary.identitasGuru?.nama_sekolah || summary.pengaturan?.nama_sekolah || 'SMK Negeri Karangpucung';
  const tahunPelajaran = summary.identitasGuru?.tahun_pelajaran || summary.pengaturan?.tahun_pelajaran_aktif || '2026/2027';
  const semesterAktif = summary.identitasGuru?.semester || summary.pengaturan?.semester_aktif || 'Ganjil';
  const namaGuru = summary.identitasGuru?.nama_guru || user.nama_lengkap;
  const nipGuru = summary.identitasGuru?.nip_nuptk || user.nip || '-';
  const kepalaSekolah =
    summary.identitasGuru?.kepala_sekolah || summary.pengaturan?.kepala_sekolah || '-';

  const jadwalList: Array<{ hari: string; jam: string; kelas: string; materi: string; ruang: string }> =
    Array.isArray(summary.pengaturan?.jadwal_mengajar)
      ? summary.pengaturan.jadwal_mengajar
      : [];
  const agendaList: Array<{ tanggal: string; kegiatan: string; kategori: string }> =
    Array.isArray(summary.pengaturan?.agenda)
      ? summary.pengaturan.agenda
      : [];

  const kpiCards = [
    {
      label: 'Kelas yang Diampu',
      value: summary.kelasDiampuCount,
      sub: summary.kelasList.slice(0, 4).join(', ') || 'Belum diatur',
      icon: Layers,
      target: 'IDENTITAS_GURU',
    },
    {
      label: 'Jumlah Peserta Didik',
      value: summary.pesertaDidikCount,
      sub: 'Tercatat pada database siswa',
      icon: Users,
      target: 'DATA_SISWA',
    },
    {
      label: 'Administrasi Dibuat',
      value: summary.administrasiCount,
      sub: 'Total dokumen lintas perangkat',
      icon: FileCheck2,
      target: 'PROTA',
    },
    {
      label: 'Modul Ajar Tersimpan',
      value: summary.modulAjarCount,
      sub: 'Kurikulum Merdeka Fase E & F',
      icon: BookOpen,
      target: 'MODUL_AJAR',
    },
    {
      label: 'Instrumen Asesmen',
      value: summary.asesmenCount,
      sub: 'Kisi-kisi, kartu soal & analisis',
      icon: ClipboardCheck,
      target: 'KISI_KISI',
    },
    {
      label: 'Program Khusus PAI',
      value: summary.programPaiCount,
      sub: 'Tadarus, salat, tahfiz & PHBI',
      icon: GraduationCap,
      target: 'PROGRAM_KEAGAMAAN',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Identity & Academic Context Hero Strip */}
      <div className="rounded-xl border border-[#14532D] bg-[#166534] p-6 text-white">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-green-200">
              <span>{namaSekolah}</span>
              <span aria-hidden="true">·</span>
              <span>Tahun Pelajaran {tahunPelajaran}</span>
              <span aria-hidden="true">·</span>
              <span>Semester {semesterAktif}</span>
              <span aria-hidden="true">·</span>
              <span>Kurikulum Merdeka</span>
            </div>
            <h2 className="text-xl md:text-2xl font-bold tracking-tight text-white">
              {namaGuru}
            </h2>
            <p className="text-xs text-green-100 font-mono-num">
              NIP/NUPTK: {nipGuru} · Mata Pelajaran: Pendidikan Agama Islam dan Budi Pekerti · Kepala Sekolah: {kepalaSekolah}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('WALI_KELAS')}
              className="rounded-lg border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap"
            >
              Administrasi Wali Kelas
            </button>
            <button
              type="button"
              onClick={() => onNavigate('AI_ASISTEN')}
              className="rounded-lg bg-[#4ADE80] px-4 py-2 text-xs font-bold text-[#052E16] hover:bg-[#86EFAC] transition-colors whitespace-nowrap"
            >
              Buka AI Asisten Guru PAI
            </button>
            <button
              type="button"
              onClick={() => onNavigate('PEMBUAT_SOAL_AI')}
              className="rounded-lg border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap"
            >
              Buat Soal AI
            </button>
          </div>
        </div>
      </div>

      {/* Jam Digital Unik, Kalender Masehi/Hijriah & Pelacak Jadwal Mengajar */}
      <DigitalClockWidget namaSekolah={namaSekolah} jadwalList={jadwalList} />

      {/* Pengingat Otomatis Jadwal Piket Hari Ini */}
      {summary.piketHariIni && summary.piketHariIni.length > 0 && (
        <div
          role="region"
          aria-label="Pengingat Jadwal Piket Hari Ini"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-amber-200/80 p-2 text-amber-900 shrink-0">
              <BellRing className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-amber-950">
                Pengingat Jadwal Piket Hari Ini ({summary.piketHariIni[0].hari})
              </h3>
              <div className="space-y-1">
                {summary.piketHariIni.map((p) => (
                  <p key={p.id} className="text-xs text-amber-900">
                    <span className="font-semibold">{p.nama_guru}</span>
                    {p.waktu_piket ? ` · ${p.waktu_piket}` : ''}
                    {p.lokasi_pos ? ` · Pos: ${p.lokasi_pos}` : ''}
                    {p.tugas_piket ? ` — ${p.tugas_piket}` : ''}
                  </p>
                ))}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('JADWAL_PIKET')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Lihat Jadwal Piket
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 6 KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onNavigate(card.target)}
              className="group text-left rounded-xl border border-[#CBE3D0] bg-white p-5 transition-colors hover:border-[#16A34A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D]"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-[#4A6B56]">{card.label}</p>
                  <p className="mt-2 text-3xl font-bold text-[#0F2417] font-mono-num">{card.value}</p>
                </div>
                <div className="rounded-lg bg-[#EAF5EC] p-2.5 text-[#15803D] group-hover:bg-[#15803D] group-hover:text-white transition-colors">
                  <Icon className="h-5 w-5" />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-[#4A6B56]">
                <span className="truncate">{card.sub}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#6F8F79] group-hover:text-[#15803D]" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Ringkasan Ujian Hari Ini & Progres Siswa */}
      <TodayCbtSummaryWidget
        user={user}
        totalStudentsCount={summary.pesertaDidikCount}
        onOpenCbtExam={(examId) => {
          if (onOpenCbtExam) {
            onOpenCbtExam(examId);
          } else {
            onNavigate('CBT_GURU');
          }
        }}
      />

      {/* Checklist Berkas Administrasi Belum Diisi */}
      <AdministrasiChecklistCard summary={summary} onNavigate={onNavigate} />

      {/* Backup Data Otomatis ke JSON Lokal */}
      <AutoBackupWidget user={user} summary={summary} />

      {/* Recharts Administrasi Completion Visualizations */}
      <AdministrasiCompletionCharts
        summary={summary}
        semesterAktif={semesterAktif}
        onNavigate={onNavigate}
      />

      {/* Kalender Ujian CBT Tersinkronisasi */}
      <CbtExamCalendarCard
        user={user}
        onNavigateCbt={(examId) => {
          if (onOpenCbtExam) {
            onOpenCbtExam(examId);
          } else {
            onNavigate('CBT_GURU');
          }
        }}
      />

      {/* Pesan Siaran ke Dasbor Siswa */}
      <CbtBroadcastCard user={user} kelasList={summary.kelasList} />

      {/* Teaching Schedule & Upcoming Agenda */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="rounded-xl border border-[#CBE3D0] bg-white p-6">
          <div className="flex items-center justify-between border-b border-[#E2F0E5] pb-3.5">
            <h3 className="text-base font-bold text-[#0F2417]">Jadwal Mengajar Mingguan</h3>
            <button
              type="button"
              onClick={() => onNavigate('JURNAL')}
              className="text-xs font-semibold text-[#15803D] hover:underline whitespace-nowrap"
            >
              Isi Jurnal Mengajar
            </button>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#CBE3D0] text-[#4A6B56]">
                  <th className="py-2 pr-3 font-semibold">Hari</th>
                  <th className="py-2 pr-3 font-semibold">Waktu</th>
                  <th className="py-2 pr-3 font-semibold">Kelas</th>
                  <th className="py-2 font-semibold">Materi / Ruang</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2F0E5]">
                {jadwalList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-[#4A6B56]">
                      Jadwal mengajar belum diatur pada Pengaturan Sekolah.
                    </td>
                  </tr>
                ) : (
                  jadwalList.map((row, idx) => (
                    <tr key={idx} className="hover:bg-[#F3FAF4]">
                      <td className="py-2.5 pr-3 font-semibold text-[#0F2417] whitespace-nowrap">{row.hari}</td>
                      <td className="py-2.5 pr-3 font-mono-num text-[#365441] whitespace-nowrap">{row.jam}</td>
                      <td className="py-2.5 pr-3 font-semibold text-[#15803D] whitespace-nowrap">{row.kelas}</td>
                      <td className="py-2.5 text-[#365441]">
                        {row.materi} <span className="text-[#6F8F79]">· {row.ruang}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-[#CBE3D0] bg-white p-6">
          <div className="flex items-center justify-between border-b border-[#E2F0E5] pb-3.5">
            <h3 className="text-base font-bold text-[#0F2417]">Agenda Kegiatan Terdekat</h3>
            <button
              type="button"
              onClick={() => onNavigate('KALENDER')}
              className="text-xs font-semibold text-[#15803D] hover:underline whitespace-nowrap"
            >
              Kelola Kalender
            </button>
          </div>
          <div className="mt-3 divide-y divide-[#E2F0E5]">
            {agendaList.length === 0 ? (
              <p className="py-4 text-xs text-[#4A6B56]">Belum ada agenda kegiatan terdaftar.</p>
            ) : (
              agendaList.map((ag, idx) => (
                <div key={idx} className="py-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Calendar className="h-4 w-4 text-[#15803D] mt-0.5 shrink-0" />
                    <div>
                      <p className="text-sm font-medium text-[#0F2417]">{ag.kegiatan}</p>
                      <p className="text-xs text-[#4A6B56] mt-0.5">
                        <span className="font-mono-num">{ag.tanggal}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{ag.kategori}</span>
                      </p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Panel Log Aktivitas Pembaruan Data Administrasi */}
      <section
        aria-label="Log Aktivitas Administrasi"
        className="rounded-xl border border-[#CBE3D0] bg-white p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2F0E5] pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-[#EAF5EC] p-2 text-[#15803D]">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0F2417]">Log Aktivitas Administrasi</h3>
              <p className="text-xs text-[#4A6B56]">
                Pantau riwayat kapan data administrasi guru terakhir kali dibuat atau diperbarui secara realtime.
              </p>
            </div>
          </div>

          <select
            value={activityModuleFilter}
            onChange={(e) => setActivityModuleFilter(e.target.value)}
            className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-1.5 text-xs font-medium text-[#14532D] focus:border-[#15803D] focus:outline-none"
          >
            <option value="ALL">Semua Modul ({summary.recentActivities?.length ?? 0})</option>
            {Array.from(new Set((summary.recentActivities || []).map((a) => a.sheet))).map((sh) => {
              const label = summary.recentActivities.find((a) => a.sheet === sh)?.sheetLabel || sh;
              return (
                <option key={sh} value={sh}>
                  {label}
                </option>
              );
            })}
          </select>
        </div>

        {(() => {
          const filteredLogs = (summary.recentActivities || []).filter(
            (a) => activityModuleFilter === 'ALL' || a.sheet === activityModuleFilter
          );
          if (filteredLogs.length === 0) {
            return (
              <p className="py-4 text-center text-xs text-[#4A6B56]">
                Belum ada catatan aktivitas perubahan data administrasi.
              </p>
            );
          }
          return (
            <div className="divide-y divide-[#E2F0E5] max-h-80 overflow-y-auto pr-1">
              {filteredLogs.map((log) => {
                const updatedDate = new Date(log.updatedAt);
                const diffMin = Math.max(0, Math.floor((Date.now() - updatedDate.getTime()) / 60000));
                const relativeText =
                  diffMin < 1
                    ? 'Baru saja'
                    : diffMin < 60
                    ? `${diffMin} menit lalu`
                    : diffMin < 1440
                    ? `${Math.floor(diffMin / 60)} jam lalu`
                    : `${Math.floor(diffMin / 1440)} hari lalu`;
                const exactTime = updatedDate.toLocaleString('id-ID', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                });

                return (
                  <div
                    key={log.id}
                    className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#F8FCF9] rounded-lg px-2 transition-colors"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            log.action === 'diperbarui'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-[#DCFCE7] text-[#14532D]'
                          }`}
                        >
                          {log.action === 'diperbarui' ? 'Diperbarui' : 'Dibuat'}
                        </span>
                        <span className="rounded bg-[#EAF5EC] px-1.5 py-0.5 text-[10px] font-semibold text-[#14532D]">
                          {log.sheetLabel}
                        </span>
                        <span className="text-[11px] text-[#4A6B56]">oleh {log.ownerName}</span>
                      </div>
                      <p className="text-xs font-semibold text-[#0F2417] truncate">{log.title}</p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-left sm:text-right">
                        <p className="text-[11px] font-semibold text-[#15803D]">{relativeText}</p>
                        <p className="text-[10px] text-[#4A6B56] font-mono-num">{exactTime}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate(log.sheet)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
                      >
                        Buka
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </section>

      {/* Floating Warning Toast for Administrative Data Not Updated in 30+ Days */}
      {showStaleToast && (
        <div
          role="alert"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-40 w-[calc(100vw-2rem)] max-w-md overflow-hidden rounded-xl border border-amber-300 bg-white shadow-xl"
        >
          <div className="flex items-start justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 rounded-lg bg-amber-100 p-1.5 text-amber-700 shrink-0">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-amber-950">
                  Peringatan Pembaruan Data Administrasi
                </h4>
                <p className="mt-0.5 text-[11px] leading-relaxed text-amber-900">
                  {staleDocs.length === 1
                    ? `${staleDocs[0].nama} belum diperbarui dalam 30 hari terakhir.`
                    : `Terdapat ${staleDocs.length} data administrasi penting yang belum diperbarui dalam 30 hari terakhir.`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStaleToastDismissed(true)}
              aria-label="Tutup notifikasi peringatan"
              className="rounded-lg p-1 text-amber-700 hover:bg-amber-200/60 hover:text-amber-950 transition-colors shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-3.5 space-y-2">
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
              {staleDocs.slice(0, 3).map((item) => {
                const formattedDate = new Date(item.lastUpdatedAt).toLocaleDateString('id-ID', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                });
                return (
                  <button
                    key={item.sheet}
                    type="button"
                    onClick={() => {
                      setStaleToastDismissed(true);
                      onNavigate(item.sheet);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-left hover:border-amber-400 hover:bg-amber-100/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0F2417] truncate">{item.nama}</p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-amber-800">
                        <Clock3 className="h-3 w-3 shrink-0" />
                        <span>
                          Terakhir diperbarui {formattedDate} ({item.daysSinceUpdate} hari lalu)
                        </span>
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D] shrink-0 whitespace-nowrap">
                      Perbarui
                      <ArrowUpRight className="h-3 w-3" />
                    </span>
                  </button>
                );
              })}
            </div>

            {staleDocs.length > 3 && (
              <p className="text-[11px] text-[#4A6B56] px-0.5">
                +{staleDocs.length - 3} berkas administrasi lainnya juga melewati batas 30 hari.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setStaleToastDismissed(true)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Ingatkan Nanti
              </button>
              <button
                type="button"
                onClick={() => {
                  setStaleToastDismissed(true);
                  onNavigate(staleDocs[0].sheet);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap"
              >
                Perbarui {staleDocs[0].nama}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
