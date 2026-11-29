import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Download,
  Printer,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { extractDisplayError, listSheetRows } from '../lib/firestoreRepo';
import { AuthUser, BaseRecord } from '../types/administrasi';
import {
  buildCertificatesPrintHtml,
  CertificateData,
  exportCertificatesToPdf,
  OfficialDocMeta,
  printOfficialDocument,
} from '../utils/exportUtils';

interface GeneratorSertifikatViewProps {
  user: AuthUser;
  docMeta: OfficialDocMeta;
}

const PROGRAM_PRESETS = [
  {
    nama: 'Tahfidz Al-Qur’an Juz 30 (Juz Amma)',
    kategori: 'Program Tahfiz',
    detail: 'Telah menyelesaikan setoran hafalan surat-surat Juz 30 dengan bacaan tartil dan makhraj yang baik.',
  },
  {
    nama: 'Pesantren Ramadan & Bina Karakter Islami',
    kategori: 'Pesantren Ramadan',
    detail: 'Berpartisipasi aktif dalam seluruh rangkaian kajian keislaman, tadarus, dan pembinaan akhlakul karimah.',
  },
  {
    nama: 'Ujian Praktik Ibadah & Salat Berjamaah',
    kategori: 'Praktik Ibadah',
    detail: 'Menunjukkan penguasaan tata cara wudhu, salat fardu, dzikir, dan doa harian dengan sangat baik.',
  },
  {
    nama: 'Musabaqah Tilawatil Qur’an (MTQ) Tingkat Sekolah',
    kategori: 'PHBI & Lomba PAI',
    detail: 'Meraih prestasi membanggakan dalam bidang seni baca Al-Qur’an dan penguatan syiar Islam sekolah.',
  },
];

const PREDIKAT_OPTIONS = [
  'Mumtaz (Sangat Baik)',
  'Jayyid Jiddan (Baik Sekali)',
  'Jayyid (Baik)',
  'Lulus & Berprestasi',
];

export const GeneratorSertifikatView: React.FC<GeneratorSertifikatViewProps> = ({ user, docMeta }) => {
  const [students, setStudents] = useState<BaseRecord[]>([]);
  const [programs, setPrograms] = useState<BaseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [mode, setMode] = useState<'BATCH' | 'MANUAL'>('BATCH');
  const [selectedKelas, setSelectedKelas] = useState<string>('ALL');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  const [manualNama, setManualNama] = useState('');
  const [manualNis, setManualNis] = useState('');
  const [manualKelas, setManualKelas] = useState('X TKJ 1');

  const [namaProgram, setNamaProgram] = useState(PROGRAM_PRESETS[0].nama);
  const [kategoriProgram, setKategoriProgram] = useState(PROGRAM_PRESETS[0].kategori);
  const [predikat, setPredikat] = useState(PREDIKAT_OPTIONS[0]);
  const [capaianDetail, setCapaianDetail] = useState(PROGRAM_PRESETS[0].detail);
  const [nomorPrefix, setNomorPrefix] = useState('421.5/PAI-SMKNK');
  const [nomorAwal, setNomorAwal] = useState(1);
  const [tanggalTerbit, setTanggalTerbit] = useState(new Date().toISOString().slice(0, 10));

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      listSheetRows('DATA_SISWA', user).catch(() => []),
      listSheetRows('PROGRAM_KEAGAMAAN', user).catch(() => []),
    ])
      .then(([siswaRows, progRows]) => {
        if (!active) return;
        setStudents(siswaRows);
        setPrograms(progRows);
        if (siswaRows.length > 0) {
          setSelectedStudentIds([siswaRows[0].id]);
        } else {
          setMode('MANUAL');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user.id]);

  function notify(type: 'success' | 'error', text: string) {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4500);
  }

  const kelasList = useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.kelas) set.add(String(s.kelas).trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [students]);

  const visibleStudents = useMemo(() => {
    return students.filter((s) => selectedKelas === 'ALL' || String(s.kelas || '').trim() === selectedKelas);
  }, [students, selectedKelas]);

  function toggleStudent(id: string) {
    setSelectedStudentIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function selectAllVisible() {
    setSelectedStudentIds(visibleStudents.map((s) => s.id));
  }

  const certificatesToGenerate = useMemo<CertificateData[]>(() => {
    const year = new Date(tanggalTerbit || Date.now()).getFullYear();
    if (mode === 'MANUAL') {
      if (!manualNama.trim()) return [];
      const seq = String(Math.max(1, nomorAwal)).padStart(3, '0');
      return [
        {
          nomorSertifikat: `${seq}/${nomorPrefix}/${year}`,
          namaSiswa: manualNama.trim(),
          nisNisn: manualNis.trim() || '-',
          kelas: manualKelas.trim(),
          namaProgram: namaProgram.trim() || 'Program Khusus PAI',
          kategoriProgram: kategoriProgram.trim() || 'Program Keagamaan',
          predikat,
          capaianDetail: capaianDetail.trim(),
          tanggalTerbit,
        },
      ];
    }

    const picked = students.filter((s) => selectedStudentIds.includes(s.id));
    return picked.map((s, idx) => {
      const seq = String(Math.max(1, nomorAwal + idx)).padStart(3, '0');
      return {
        nomorSertifikat: `${seq}/${nomorPrefix}/${year}`,
        namaSiswa: String(s.nama_siswa || 'Peserta Didik'),
        nisNisn: String(s.nis_nisn || '-'),
        kelas: String(s.kelas || ''),
        namaProgram: namaProgram.trim() || 'Program Khusus PAI',
        kategoriProgram: kategoriProgram.trim() || 'Program Keagamaan',
        predikat,
        capaianDetail: capaianDetail.trim(),
        tanggalTerbit,
      };
    });
  }, [
    mode,
    manualNama,
    manualNis,
    manualKelas,
    students,
    selectedStudentIds,
    namaProgram,
    kategoriProgram,
    predikat,
    capaianDetail,
    nomorPrefix,
    nomorAwal,
    tanggalTerbit,
  ]);

  const previewCert = certificatesToGenerate[0] || {
    nomorSertifikat: `001/${nomorPrefix}/${new Date().getFullYear()}`,
    namaSiswa: 'Ahmad Rifai',
    nisNisn: '20261001',
    kelas: 'X TKJ 1',
    namaProgram,
    kategoriProgram,
    predikat,
    capaianDetail,
    tanggalTerbit,
  };

  async function handleDownloadPdf() {
    if (certificatesToGenerate.length === 0) {
      notify('error', 'Pilih minimal satu siswa atau isi nama penerima terlebih dahulu.');
      return;
    }
    setExporting(true);
    try {
      await exportCertificatesToPdf(certificatesToGenerate, docMeta);
      notify('success', `${certificatesToGenerate.length} sertifikat digital berhasil diunduh sebagai PDF.`);
    } catch (err) {
      notify('error', extractDisplayError(err, 'Gagal mengekspor sertifikat PDF.'));
    } finally {
      setExporting(false);
    }
  }

  function handlePrint() {
    if (certificatesToGenerate.length === 0) {
      notify('error', 'Pilih minimal satu siswa atau isi nama penerima terlebih dahulu.');
      return;
    }
    const html = buildCertificatesPrintHtml(certificatesToGenerate, docMeta);
    printOfficialDocument('Sertifikat Program Khusus PAI', html, docMeta);
  }

  return (
    <div className="space-y-6">
      {toast && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{toast.text}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="p-0.5 hover:opacity-75">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="rounded-xl border border-[#CBE3D0] bg-white p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5 text-[#15803D]" />
              <h2 className="text-lg font-bold text-[#0F2417]">
                Generator Sertifikat Digital Program PAI
              </h2>
            </div>
            <p className="text-xs text-[#4A6B56]">
              Terbitkan dan cetak sertifikat digital secara otomatis untuk peserta didik yang lulus program Tahfidz, Pesantren Ramadan, atau kegiatan keagamaan PAI.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrint}
              disabled={certificatesToGenerate.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3.5 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak ({certificatesToGenerate.length})
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={exporting || certificatesToGenerate.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? 'Menyiapkan PDF...' : `Unduh PDF (${certificatesToGenerate.length})`}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Config Column */}
        <div className="xl:col-span-5 space-y-5">
          {/* Program Presets & Details */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-3.5">
            <h3 className="text-sm font-bold text-[#0F2417] border-b border-[#E2F0E5] pb-2">
              1. Detail Program &amp; Penghargaan
            </h3>

            <div>
              <p className="text-[11px] font-semibold text-[#4A6B56] mb-1.5 flex items-center gap-1">
                <Sparkles className="h-3 w-3 text-[#15803D]" />
                Pilih Template Cepat / Dari Program Keagamaan:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PROGRAM_PRESETS.map((p) => (
                  <button
                    key={p.nama}
                    type="button"
                    onClick={() => {
                      setNamaProgram(p.nama);
                      setKategoriProgram(p.kategori);
                      setCapaianDetail(p.detail);
                    }}
                    className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-2.5 py-1 text-[11px] font-medium text-[#14532D] hover:bg-[#EAF5EC]"
                  >
                    {p.kategori}
                  </button>
                ))}
                {programs.slice(0, 4).map((prog) => (
                  <button
                    key={prog.id}
                    type="button"
                    onClick={() => {
                      setNamaProgram(String(prog.nama_kegiatan || prog.jenis_program || 'Program PAI'));
                      setKategoriProgram(String(prog.jenis_program || 'Program Keagamaan'));
                    }}
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-[#14532D] hover:bg-emerald-100"
                  >
                    {prog.nama_kegiatan}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Nama Program / Kegiatan</label>
              <input
                type="text"
                value={namaProgram}
                onChange={(e) => setNamaProgram(e.target.value)}
                className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Kategori</label>
                <input
                  type="text"
                  value={kategoriProgram}
                  onChange={(e) => setKategoriProgram(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Predikat Kelulusan</label>
                <select
                  value={predikat}
                  onChange={(e) => setPredikat(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                >
                  {PREDIKAT_OPTIONS.map((pr) => (
                    <option key={pr} value={pr}>
                      {pr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E462B] mb-1">Keterangan Capaian</label>
              <textarea
                rows={2}
                value={capaianDetail}
                onChange={(e) => setCapaianDetail(e.target.value)}
                className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">No. Awal</label>
                <input
                  type="number"
                  min={1}
                  value={nomorAwal}
                  onChange={(e) => setNomorAwal(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Kode Surat</label>
                <input
                  type="text"
                  value={nomorPrefix}
                  onChange={(e) => setNomorPrefix(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1E462B] mb-1">Tanggal Terbit</label>
                <input
                  type="date"
                  value={tanggalTerbit}
                  onChange={(e) => setTanggalTerbit(e.target.value)}
                  className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Recipient Selection */}
          <div className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-[#E2F0E5] pb-2">
              <h3 className="text-sm font-bold text-[#0F2417] flex items-center gap-1.5">
                <Users className="h-4 w-4 text-[#15803D]" />
                2. Pilih Peserta Didik Penerima
              </h3>
              <div className="inline-flex rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMode('BATCH')}
                  className={`rounded-md px-2.5 py-1 font-semibold ${
                    mode === 'BATCH' ? 'bg-[#15803D] text-white' : 'text-[#14532D]'
                  }`}
                >
                  Dari Data Siswa
                </button>
                <button
                  type="button"
                  onClick={() => setMode('MANUAL')}
                  className={`rounded-md px-2.5 py-1 font-semibold ${
                    mode === 'MANUAL' ? 'bg-[#15803D] text-white' : 'text-[#14532D]'
                  }`}
                >
                  Input Manual
                </button>
              </div>
            </div>

            {mode === 'MANUAL' ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1E462B] mb-1">Nama Lengkap Siswa</label>
                  <input
                    type="text"
                    value={manualNama}
                    onChange={(e) => setManualNama(e.target.value)}
                    placeholder="Contoh: Siti Nurhaliza"
                    className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#1E462B] mb-1">NIS / NISN</label>
                    <input
                      type="text"
                      value={manualNis}
                      onChange={(e) => setManualNis(e.target.value)}
                      placeholder="20261002"
                      className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs font-mono-num text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1E462B] mb-1">Kelas</label>
                    <input
                      type="text"
                      value={manualKelas}
                      onChange={(e) => setManualKelas(e.target.value)}
                      placeholder="X TKJ 1"
                      className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            ) : loading ? (
              <div className="h-28 animate-pulse rounded-lg bg-[#F3FAF4]" />
            ) : students.length === 0 ? (
              <p className="text-xs text-[#4A6B56]">
                Belum ada data pada modul Data Siswa. Gunakan mode <strong>Input Manual</strong> atau tambahkan siswa terlebih dahulu.
              </p>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    value={selectedKelas}
                    onChange={(e) => setSelectedKelas(e.target.value)}
                    className="rounded-lg border border-[#CBE3D0] bg-white px-2.5 py-1.5 text-xs text-[#0F2417] focus:border-[#15803D] focus:outline-none"
                  >
                    <option value="ALL">Semua Kelas ({students.length})</option>
                    {kelasList.map((k) => (
                      <option key={k} value={k}>
                        Kelas {k}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={selectAllVisible}
                      className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-2.5 py-1 text-[11px] font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
                    >
                      Pilih Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedStudentIds([])}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>

                <div className="max-h-56 overflow-y-auto divide-y divide-[#E2F0E5] rounded-lg border border-[#CBE3D0]">
                  {visibleStudents.map((s) => {
                    const checked = selectedStudentIds.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-[#F8FCF9] ${
                          checked ? 'bg-[#F3FAF4]' : 'bg-white'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleStudent(s.id)}
                            className="h-3.5 w-3.5 accent-[#15803D]"
                          />
                          <span className="font-semibold text-[#0F2417] truncate">{s.nama_siswa}</span>
                        </span>
                        <span className="text-[11px] text-[#4A6B56] shrink-0">
                          {s.kelas} · <span className="font-mono-num">{s.nis_nisn}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live Certificate Preview */}
        <div className="xl:col-span-7 rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-[#E2F0E5] pb-2.5">
            <div>
              <h3 className="text-sm font-bold text-[#0F2417]">Pratinjau Sertifikat Digital</h3>
              <p className="text-[11px] text-[#4A6B56]">
                {certificatesToGenerate.length > 1
                  ? `Menampilkan sertifikat ke-1 dari ${certificatesToGenerate.length} sertifikat siap cetak.`
                  : 'Tampilan lanskap A4 resmi lengkap dengan stempel institusi & blok tanda tangan.'}
              </p>
            </div>
          </div>

          <div className="rounded-xl border-4 border-double border-[#14532D] bg-[#FCFEFC] p-6 sm:p-8 text-center relative shadow-inner">
            <div className="border border-[#B4862A] p-5 sm:p-7 space-y-3">
              <img
                src="/assets/school/logo_smk.jpg"
                alt="Logo Sekolah"
                className="h-12 w-12 mx-auto rounded-lg object-contain"
              />
              <div>
                <p className="text-xs font-bold tracking-wider text-[#14532D] uppercase">
                  {docMeta.namaSekolah}
                </p>
                <p className="text-[10px] text-[#4A6B56]">
                  PROGRAM PENDIDIKAN AGAMA ISLAM DAN BUDI PEKERTI
                </p>
              </div>

              <div className="pt-1">
                <h4 className="text-2xl sm:text-3xl font-serif font-bold tracking-wide text-[#14532D]">
                  SERTIFIKAT PENGHARGAAN
                </h4>
                <p className="text-[11px] font-mono-num text-[#785A18] mt-0.5">
                  Nomor: {previewCert.nomorSertifikat}
                </p>
              </div>

              <div className="mx-auto w-36 border-t border-[#B4862A]" />

              <p className="text-xs text-slate-700 pt-1">Diberikan dengan hormat kepada:</p>

              <div>
                <p className="inline-block border-b-2 border-[#14532D] px-6 pb-1 text-xl sm:text-2xl font-serif font-bold text-[#0F2417]">
                  {previewCert.namaSiswa}
                </p>
                <p className="mt-1.5 text-[11px] text-[#365441]">
                  {previewCert.nisNisn && previewCert.nisNisn !== '-' ? `NIS/NISN: ${previewCert.nisNisn} · ` : ''}
                  Kelas: {previewCert.kelas || '-'}
                </p>
              </div>

              <p className="text-xs text-slate-700">
                Telah menyelesaikan dan dinyatakan <strong>LULUS</strong> dalam kegiatan:
              </p>

              <p className="text-base sm:text-lg font-serif font-bold text-[#14532D]">
                {previewCert.namaProgram}
              </p>

              <div className="mx-auto max-w-lg rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-4 py-2.5 space-y-1">
                <p className="text-xs font-bold text-[#15803D]">
                  Kategori: {previewCert.kategoriProgram} · Predikat: {previewCert.predikat}
                </p>
                <p className="text-[11px] italic text-slate-700">{previewCert.capaianDetail}</p>
              </div>

              <div className="grid grid-cols-2 gap-6 pt-4 text-left text-[11px] text-slate-800 max-w-lg mx-auto">
                <div>
                  <p>Mengetahui,</p>
                  <p>Kepala {docMeta.namaSekolah}</p>
                  <div className="h-10" />
                  <p className="font-bold">{docMeta.kepalaSekolah}</p>
                  <p className="text-[10px] text-slate-500">NIP. {docMeta.nipKepalaSekolah}</p>
                </div>
                <div>
                  <p>
                    Karangpucung,{' '}
                    {new Date(previewCert.tanggalTerbit || Date.now()).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </p>
                  <p>Guru PAI dan Budi Pekerti</p>
                  <div className="h-10" />
                  <p className="font-bold">{docMeta.namaGuru}</p>
                  <p className="text-[10px] text-slate-500">NIP/NUPTK. {docMeta.nipGuru}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
