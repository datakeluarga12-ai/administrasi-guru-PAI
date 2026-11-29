import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Eye,
  FileDown,
  FileSpreadsheet,
  FolderKanban,
  Grid3X3,
  Network,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { KELAS_OPTIONS, SEMESTER_OPTIONS, TAHUN_PELAJARAN_OPTIONS } from '../data/moduleSchemas';
import { WALI_KELAS_TABS, WaliKelasTabDef } from '../data/waliKelasSchemas';
import {
  createSheetRecord,
  deleteSheetRecord,
  extractDisplayError,
  getSchoolSettings,
  listSheetRows,
  updateSheetRecord,
} from '../lib/firestoreRepo';
import {
  bulkCreateWaliKelasItems,
  createWaliKelasItem,
  deleteWaliKelasItem,
  listWaliKelasItems,
  updateWaliKelasItem,
  upsertWaliKelasSingleton,
} from '../lib/waliKelasRepo';
import {
  getCachedSupabaseSheetRows,
  getCachedSupabaseWaliKelasItems,
  subscribeSupabaseWorkspaceChanges,
} from '../lib/supabaseRepo';
import {
  AuthUser,
  BaseRecord,
  FieldDef,
  WaliKelasModulId,
  WaliKelasRecord,
  WaliKelasStoredModulId,
} from '../types/administrasi';
import {
  buildDetailHtmlForRecord,
  buildTableHtmlForRecords,
  exportRowsToCsv,
  exportRowsToExcel,
  OfficialDocMeta,
} from '../utils/exportUtils';
import { PrintPreviewModal } from './PrintPreviewModal';
import { AbsensiBerkalaPanel } from './wali-kelas/AbsensiBerkalaPanel';
import { DenahTempatDudukPanel } from './wali-kelas/DenahTempatDudukPanel';
import { EksporDataKelasModal } from './wali-kelas/EksporDataKelasModal';
import { JadwalPelajaranPanel, JadwalPiketKelasPanel } from './wali-kelas/JadwalKelasPanels';
import { PrestasiChartPanel } from './wali-kelas/PrestasiChartPanel';
import { RekapNilaiKelasPanel, RekapPresensiKelasPanel } from './wali-kelas/RekapKelasPanels';
import { StrukturOrganisasiPanel } from './wali-kelas/StrukturOrganisasiPanel';

interface WaliKelasViewProps {
  user: AuthUser;
  docMeta: OfficialDocMeta;
  onDocMetaChanged?: () => void;
}

const GROUP_ORDER: Array<WaliKelasTabDef['group']> = [
  'Profil & Siswa',
  'Tata Kelas & Jadwal',
  'Pembinaan & Catatan',
  'Rekap & Rapor',
];

function normalizeClassKey(val: unknown): string {
  return String(val || '').trim().toLowerCase();
}

function getTabIcon(id: WaliKelasModulId) {
  switch (id) {
    case 'DATA_KELAS':
      return FolderKanban;
    case 'BUKU_INDUK':
      return BookOpen;
    case 'DAFTAR_SISWA':
      return Users;
    case 'DENAH_DUDUK':
      return Grid3X3;
    case 'STRUKTUR_ORGANISASI':
      return Network;
    case 'JADWAL_PIKET_KELAS':
      return CalendarClock;
    case 'JADWAL_PELAJARAN':
      return ClipboardList;
    case 'BUKU_MUTASI':
      return UserPlus;
    case 'BUKU_KASUS':
      return AlertTriangle;
    case 'CATATAN_PERKEMBANGAN':
      return TrendingUp;
    case 'DATA_PRESTASI':
      return Award;
    case 'DATA_PELANGGARAN':
      return AlertTriangle;
    case 'ABSENSI_BERKALA':
      return CalendarCheck2;
    case 'REKAP_PRESENSI_KELAS':
      return UserCheck;
    case 'REKAP_NILAI_KELAS':
      return Sparkles;
    case 'CATATAN_WALI_KELAS':
      return CheckCircle2;
    default:
      return FolderKanban;
  }
}

export const WaliKelasView: React.FC<WaliKelasViewProps> = ({ user, docMeta, onDocMetaChanged }) => {
  const [activeTab, setActiveTab] = useState<WaliKelasModulId>('DATA_KELAS');
  const [selectedKelas, setSelectedKelas] = useState<string>('X TKJ 1');
  const [customKelasMode, setCustomKelasMode] = useState(false);
  const [selectedSemester, setSelectedSemester] = useState<string>(docMeta.semester || 'Ganjil');
  const [selectedTahun, setSelectedTahun] = useState<string>(docMeta.tahunPelajaran || '2026/2027');

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const [waliItems, setWaliItems] = useState<WaliKelasRecord[]>([]);
  const [allSiswa, setAllSiswa] = useState<BaseRecord[]>([]);
  const [allPresensi, setAllPresensi] = useState<BaseRecord[]>([]);
  const [allNilai, setAllNilai] = useState<BaseRecord[]>([]);
  const [allSikap, setAllSikap] = useState<BaseRecord[]>([]);
  const [identitasGuru, setIdentitasGuru] = useState<BaseRecord | null>(null);
  const [kkmDefault, setKkmDefault] = useState<number>(75);

  // DATA_KELAS form state
  const [kelasForm, setKelasForm] = useState<Record<string, any>>({});
  const [savingKelasForm, setSavingKelasForm] = useState(false);

  // Generic CRUD modal state for logbook tabs & DAFTAR_SISWA
  const [searchTerm, setSearchTerm] = useState('');
  const [subFilter, setSubFilter] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGeneric, setEditingGeneric] = useState<Record<string, any> | null>(null);
  const [genericForm, setGenericForm] = useState<Record<string, any>>({});
  const [savingGeneric, setSavingGeneric] = useState(false);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<Record<string, any> | null>(null);
  const [importingInduk, setImportingInduk] = useState(false);
  const [exportPdfOpen, setExportPdfOpen] = useState(false);

  // Print modal state
  const [printState, setPrintState] = useState<{
    open: boolean;
    title: string;
    filename: string;
    bodyHtml: string;
  }>({ open: false, title: '', filename: '', bodyHtml: '' });

  async function loadAllData(initialClassPick = false, silent = false) {
    let hydratedFromCache = false;
    if (!silent && user.authSource === 'supabase') {
      const cachedWali = getCachedSupabaseWaliKelasItems(user.id, 'all');
      const cachedSiswa = getCachedSupabaseSheetRows('DATA_SISWA', user.id, 'all');
      const cachedPresensi = getCachedSupabaseSheetRows('PRESENSI', user.id, 'all');
      const cachedNilai = getCachedSupabaseSheetRows('NILAI', user.id, 'all');
      const cachedSikap = getCachedSupabaseSheetRows('PENILAIAN_SIKAP', user.id, 'all');
      const cachedIdentitas = getCachedSupabaseSheetRows('IDENTITAS_GURU', user.id, 'mine');
      if (cachedWali && cachedSiswa) {
        hydratedFromCache = true;
        setWaliItems(cachedWali);
        setAllSiswa(cachedSiswa);
        if (cachedPresensi) setAllPresensi(cachedPresensi);
        if (cachedNilai) setAllNilai(cachedNilai);
        if (cachedSikap) setAllSikap(cachedSikap);
        const idRec = cachedIdentitas?.[0] || null;
        if (idRec) setIdentitasGuru(idRec);
        if (initialClassPick) {
          let savedKelas = '';
          try {
            savedKelas = window.localStorage.getItem(`wk_last_kelas_${user.id}`) || '';
          } catch {
            // Ignore
          }
          const fromWali = cachedWali.map((r) => r.kelas).filter(Boolean);
          const fromId = String(idRec?.kelas_diampu || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          const fromSiswa = cachedSiswa.map((s) => String(s.kelas || '').trim()).filter(Boolean);
          setSelectedKelas(savedKelas || fromWali[0] || fromId[0] || fromSiswa[0] || 'X TKJ 1');
        }
        setLoading(false);
      }
    }

    if (!silent && !hydratedFromCache) {
      setLoading(true);
    }
    if (!silent) setErrorMsg('');
    try {
      const [waliRows, siswaRows, presensiRows, nilaiRows, sikapRows, identitasRows, settings] =
        await Promise.all([
          listWaliKelasItems(user),
          listSheetRows('DATA_SISWA', user),
          listSheetRows('PRESENSI', user),
          listSheetRows('NILAI', user),
          listSheetRows('PENILAIAN_SIKAP', user),
          listSheetRows('IDENTITAS_GURU', user, { scope: 'mine' }),
          getSchoolSettings(),
        ]);

      setWaliItems(waliRows);
      setAllSiswa(siswaRows);
      setAllPresensi(presensiRows);
      setAllNilai(nilaiRows);
      setAllSikap(sikapRows);
      const idRec = identitasRows[0] || null;
      setIdentitasGuru(idRec);
      setKkmDefault(Number(settings.kkm_default ?? 75));

      if (initialClassPick && !hydratedFromCache) {
        let savedKelas = '';
        try {
          savedKelas = window.localStorage.getItem(`wk_last_kelas_${user.id}`) || '';
        } catch {
          // Ignore
        }
        const fromWali = waliRows.map((r) => r.kelas).filter(Boolean);
        const fromId = String(idRec?.kelas_diampu || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const fromSiswa = siswaRows.map((s) => String(s.kelas || '').trim()).filter(Boolean);
        const firstPick = savedKelas || fromWali[0] || fromId[0] || fromSiswa[0] || 'X TKJ 1';
        setSelectedKelas(firstPick);
        if (settings.semester_aktif) setSelectedSemester(String(settings.semester_aktif));
        if (settings.tahun_pelajaran_aktif) setSelectedTahun(String(settings.tahun_pelajaran_aktif));
      }
    } catch (err) {
      if (!silent && !hydratedFromCache) {
        setErrorMsg(extractDisplayError(err, 'Gagal memuat data Administrasi Wali Kelas.'));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    void loadAllData(true);
    if (user.authSource === 'supabase') {
      return subscribeSupabaseWorkspaceChanges(
        user.id,
        ['wali_kelas_items', 'administrasi_items', 'school_settings'],
        () => {
          void loadAllData(false, true);
        }
      );
    }
    return undefined;
  }, [user.id, user.authSource]);

  useEffect(() => {
    if (!selectedKelas) return;
    try {
      window.localStorage.setItem(`wk_last_kelas_${user.id}`, selectedKelas);
    } catch {
      // Ignore
    }
  }, [selectedKelas, user.id]);

  function showToast(text: string) {
    setToastMsg(text);
    window.setTimeout(() => setToastMsg((prev) => (prev === text ? '' : prev)), 3500);
  }

  const classOptions = useMemo(() => {
    const set = new Set<string>(KELAS_OPTIONS);
    const idClasses = String(identitasGuru?.kelas_diampu || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    idClasses.forEach((c) => set.add(c));
    allSiswa.forEach((s) => {
      const k = String(s.kelas || '').trim();
      if (k) set.add(k);
    });
    waliItems.forEach((w) => {
      if (w.kelas) set.add(w.kelas);
    });
    if (selectedKelas) set.add(selectedKelas);
    return Array.from(set);
  }, [identitasGuru, allSiswa, waliItems, selectedKelas]);

  const classKey = normalizeClassKey(selectedKelas);

  const classStudents = useMemo(
    () =>
      allSiswa
        .filter((s) => normalizeClassKey(s.kelas) === classKey)
        .sort((a, b) => String(a.nama_siswa || '').localeCompare(String(b.nama_siswa || ''), 'id-ID')),
    [allSiswa, classKey]
  );

  const classPresensi = useMemo(
    () => allPresensi.filter((p) => normalizeClassKey(p.kelas) === classKey),
    [allPresensi, classKey]
  );

  const classNilai = useMemo(
    () => allNilai.filter((n) => normalizeClassKey(n.kelas) === classKey),
    [allNilai, classKey]
  );

  const classSikap = useMemo(
    () => allSikap.filter((s) => normalizeClassKey(s.kelas) === classKey),
    [allSikap, classKey]
  );

  const classWaliItems = useMemo(
    () => waliItems.filter((w) => normalizeClassKey(w.kelas) === classKey),
    [waliItems, classKey]
  );

  function getWaliRecordsFor(modul: WaliKelasStoredModulId, filterTermYear = false): WaliKelasRecord[] {
    return classWaliItems.filter((w) => {
      if (w.modul !== modul) return false;
      if (filterTermYear) {
        if (w.tahun_pelajaran && w.tahun_pelajaran !== selectedTahun) return false;
        if (w.semester && w.semester !== selectedSemester) return false;
      }
      return true;
    });
  }

  const dataKelasRecord = useMemo(() => {
    const exact = getWaliRecordsFor('DATA_KELAS', true);
    if (exact.length > 0) return exact[0];
    const byClass = getWaliRecordsFor('DATA_KELAS', false);
    return byClass[0] || null;
  }, [classWaliItems, selectedTahun, selectedSemester]);

  const denahRecord = useMemo(() => {
    const exact = getWaliRecordsFor('DENAH_DUDUK', true);
    if (exact.length > 0) return exact[0];
    const byClass = getWaliRecordsFor('DENAH_DUDUK', false);
    return byClass[0] || null;
  }, [classWaliItems, selectedTahun, selectedSemester]);

  // Sync DATA_KELAS form whenever selected class or loaded record changes
  useEffect(() => {
    const d = dataKelasRecord?.data || {};
    const maleCount = classStudents.filter((s) => String(s.jenis_kelamin || '').toLowerCase().startsWith('l')).length;
    const femaleCount = classStudents.filter((s) => String(s.jenis_kelamin || '').toLowerCase().startsWith('p')).length;
    setKelasForm({
      nama_wali_kelas: d.nama_wali_kelas || user.nama_lengkap || '',
      nip_wali_kelas: d.nip_wali_kelas || user.nip || identitasGuru?.nip_nuptk || '',
      kompetensi_keahlian: d.kompetensi_keahlian || '',
      ruang_kelas: d.ruang_kelas || '',
      ketua_kelas: d.ketua_kelas || '',
      kontak_grup_kelas: d.kontak_grup_kelas || '',
      jumlah_laki: d.jumlah_laki !== undefined && d.jumlah_laki !== '' ? d.jumlah_laki : maleCount,
      jumlah_perempuan: d.jumlah_perempuan !== undefined && d.jumlah_perempuan !== '' ? d.jumlah_perempuan : femaleCount,
      kapasitas_ideal: d.kapasitas_ideal ?? 36,
      target_kehadiran: d.target_kehadiran ?? 95,
      motto_kelas: d.motto_kelas || '',
      catatan_umum_kelas: d.catatan_umum_kelas || '',
    });
  }, [dataKelasRecord, selectedKelas, user.nama_lengkap, user.nip, identitasGuru, classStudents.length]);

  // Reset search & sub-filter when switching tabs
  useEffect(() => {
    setSearchTerm('');
    setSubFilter('ALL');
  }, [activeTab]);

  // Live KPI strip metrics
  const kpiStats = useMemo(() => {
    const totalSiswa = classStudents.length;
    const semPresensi = classPresensi.filter(
      (p) => !p.semester || String(p.semester).toLowerCase() === selectedSemester.toLowerCase()
    );
    const hadirCount = semPresensi.filter((p) => p.status === 'Hadir').length;
    const avgPresensi = semPresensi.length > 0 ? Math.round((hadirCount / semPresensi.length) * 100) : null;

    const semNilai = classNilai.filter(
      (n) => !n.semester || String(n.semester).toLowerCase() === selectedSemester.toLowerCase()
    );
    const nilaiNums = semNilai.map((n) => Number(n.nilai_akhir)).filter((v) => Number.isFinite(v));
    const avgNilai =
      nilaiNums.length > 0
        ? Math.round((nilaiNums.reduce((a, b) => a + b, 0) / nilaiNums.length) * 10) / 10
        : null;

    const prestasiCount = getWaliRecordsFor('DATA_PRESTASI').length;
    const pelanggaranList = getWaliRecordsFor('DATA_PELANGGARAN');
    const totalPoinPelanggaran = pelanggaranList.reduce((acc, r) => acc + (Number(r.poin) || 0), 0);

    return {
      totalSiswa,
      avgPresensi,
      avgNilai,
      prestasiCount,
      pelanggaranCount: pelanggaranList.length,
      totalPoinPelanggaran,
    };
  }, [classStudents, classPresensi, classNilai, classWaliItems, selectedSemester]);

  // Cumulative violation points per student
  const violationSummaryByStudent = useMemo(() => {
    const map = new Map<string, { nama: string; nis: string; totalPoin: number; count: number }>();
    for (const r of getWaliRecordsFor('DATA_PELANGGARAN')) {
      const nama = String(r.nama_siswa || '').trim();
      const nis = String(r.nis_nisn || '-').trim();
      const key = `${nis.toLowerCase()}__${nama.toLowerCase()}`;
      if (!nama) continue;
      const cur = map.get(key) || { nama, nis, totalPoin: 0, count: 0 };
      cur.totalPoin += Number(r.poin) || 0;
      cur.count += 1;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalPoin - a.totalPoin);
  }, [classWaliItems]);

  const activeTabDef = useMemo(
    () => WALI_KELAS_TABS.find((t) => t.id === activeTab) || WALI_KELAS_TABS[0],
    [activeTab]
  );

  // Save DATA_KELAS singleton
  async function handleSaveDataKelas(e: React.FormEvent) {
    e.preventDefault();
    setSavingKelasForm(true);
    setErrorMsg('');
    try {
      const saved = await upsertWaliKelasSingleton(user, dataKelasRecord, {
        kelas: selectedKelas,
        tahun_pelajaran: selectedTahun,
        semester: selectedSemester,
        modul: 'DATA_KELAS',
        data: {
          nama_wali_kelas: String(kelasForm.nama_wali_kelas || user.nama_lengkap).trim(),
          nip_wali_kelas: String(kelasForm.nip_wali_kelas || '').trim(),
          kompetensi_keahlian: String(kelasForm.kompetensi_keahlian || '').trim(),
          ruang_kelas: String(kelasForm.ruang_kelas || '').trim(),
          ketua_kelas: String(kelasForm.ketua_kelas || '').trim(),
          kontak_grup_kelas: String(kelasForm.kontak_grup_kelas || '').trim(),
          jumlah_laki: Number(kelasForm.jumlah_laki) || 0,
          jumlah_perempuan: Number(kelasForm.jumlah_perempuan) || 0,
          kapasitas_ideal: Number(kelasForm.kapasitas_ideal) || 36,
          target_kehadiran: Number(kelasForm.target_kehadiran) || 95,
          motto_kelas: String(kelasForm.motto_kelas || '').trim(),
          catatan_umum_kelas: String(kelasForm.catatan_umum_kelas || '').trim(),
        },
      });
      setWaliItems((prev) => {
        const exists = prev.some((p) => p.id === saved.id);
        return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev];
      });
      showToast(`Data lengkap kelas ${selectedKelas} berhasil disimpan.`);
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal menyimpan data lengkap kelas.'));
    } finally {
      setSavingKelasForm(false);
    }
  }

  function handleSyncDataKelasCounts() {
    const male = classStudents.filter((s) => String(s.jenis_kelamin || '').toLowerCase().startsWith('l')).length;
    const female = classStudents.filter((s) => String(s.jenis_kelamin || '').toLowerCase().startsWith('p')).length;
    const orgKetua = getWaliRecordsFor('STRUKTUR_ORGANISASI').find((o) =>
      String(o.jabatan || '').toLowerCase() === 'ketua kelas'
    );
    setKelasForm((prev) => ({
      ...prev,
      jumlah_laki: male,
      jumlah_perempuan: female,
      ketua_kelas: orgKetua?.nama_siswa || prev.ketua_kelas,
    }));
    showToast(`Jumlah siswa L (${male}) & P (${female}) disinkronkan dari Daftar Siswa.`);
  }

  // Import DAFTAR_SISWA into BUKU_INDUK
  async function handleImportDaftarSiswaToBukuInduk() {
    if (classStudents.length === 0) {
      setErrorMsg(`Belum ada data siswa di Daftar Siswa kelas ${selectedKelas}.`);
      return;
    }
    setImportingInduk(true);
    setErrorMsg('');
    try {
      const existingInduk = getWaliRecordsFor('BUKU_INDUK');
      const existingKeys = new Set(
        existingInduk.map(
          (r) => `${String(r.nis_nisn || '').trim().toLowerCase()}__${String(r.nama_siswa || '').trim().toLowerCase()}`
        )
      );
      const missing = classStudents.filter((s) => {
        const key = `${String(s.nis_nisn || '').trim().toLowerCase()}__${String(s.nama_siswa || '').trim().toLowerCase()}`;
        return !existingKeys.has(key);
      });
      if (missing.length === 0) {
        showToast('Seluruh siswa di Daftar Siswa sudah tercatat di Buku Induk kelas ini.');
        setImportingInduk(false);
        return;
      }
      const startNo = existingInduk.length + 1;
      const created = await bulkCreateWaliKelasItems(
        user,
        missing.map((s, idx) => ({
          kelas: selectedKelas,
          tahun_pelajaran: selectedTahun,
          semester: selectedSemester,
          modul: 'BUKU_INDUK' as const,
          data: {
            no_urut: startNo + idx,
            nis_nisn: String(s.nis_nisn || '-'),
            nama_siswa: String(s.nama_siswa || ''),
            jenis_kelamin: String(s.jenis_kelamin || 'Laki-laki'),
            tempat_lahir: '',
            tanggal_lahir: '',
            agama: 'Islam',
            nama_orang_tua: '-',
            pekerjaan_ortu: '',
            no_hp_ortu: '',
            asal_sekolah: '',
            tanggal_masuk: new Date().toISOString().slice(0, 10),
            status_siswa: 'Aktif',
            alamat_lengkap: '',
          },
        }))
      );
      setWaliItems((prev) => [...created, ...prev]);
      showToast(`${created.length} siswa berhasil diimpor ke Buku Induk Kelas ${selectedKelas}.`);
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal mengimpor siswa ke Buku Induk.'));
    } finally {
      setImportingInduk(false);
    }
  }

  // Auto-draft Catatan Wali Kelas based on student's attendance, grades, achievements & violations
  function handleAutoDraftCatatanWali() {
    const nis = String(genericForm.nis_nisn || '').trim().toLowerCase();
    const nama = String(genericForm.nama_siswa || '').trim();
    if (!nama) {
      setErrorMsg('Pilih atau isi nama siswa terlebih dahulu untuk membuat draf catatan otomatis.');
      return;
    }
    const matchesStudent = (r: Record<string, any>) => {
      const rNis = String(r.nis_nisn || '').trim().toLowerCase();
      const rNama = String(r.nama_siswa || '').trim().toLowerCase();
      if (nis && nis !== '-' && rNis === nis) return true;
      return rNama === nama.toLowerCase();
    };

    const stPresensi = classPresensi.filter(matchesStudent);
    const hadir = stPresensi.filter((p) => p.status === 'Hadir').length;
    const alpa = stPresensi.filter((p) => p.status === 'Alpa').length;
    const pctHadir = stPresensi.length > 0 ? Math.round((hadir / stPresensi.length) * 100) : null;

    const stNilai = classNilai.filter(matchesStudent).map((n) => Number(n.nilai_akhir)).filter((v) => Number.isFinite(v));
    const avgNilai =
      stNilai.length > 0 ? Math.round((stNilai.reduce((a, b) => a + b, 0) / stNilai.length) * 10) / 10 : null;

    const stPrestasi = getWaliRecordsFor('DATA_PRESTASI').filter(matchesStudent);
    const stPelanggaran = getWaliRecordsFor('DATA_PELANGGARAN').filter(matchesStudent);
    const totalPoin = stPelanggaran.reduce((acc, r) => acc + (Number(r.poin) || 0), 0);

    const parts: string[] = [];
    if (avgNilai !== null) {
      if (avgNilai >= 85) {
        parts.push(
          `Ananda ${nama} menunjukkan capaian akademik yang sangat baik selama Semester ${selectedSemester} dengan rata-rata nilai ${avgNilai}.`
        );
      } else if (avgNilai >= kkmDefault) {
        parts.push(
          `Ananda ${nama} telah mencapai ketuntasan belajar dengan rata-rata nilai ${avgNilai} dan mampu mengikuti pembelajaran dengan baik.`
        );
      } else {
        parts.push(
          `Ananda ${nama} perlu meningkatkan ketekunan belajar dan pendampingan agar rata-rata capaian (${avgNilai}) dapat melampaui batas ketuntasan.`
        );
      }
    } else {
      parts.push(
        `Ananda ${nama} aktif mengikuti kegiatan belajar mengajar di kelas ${selectedKelas} selama Semester ${selectedSemester}.`
      );
    }

    if (pctHadir !== null) {
      if (pctHadir >= 95 && alpa === 0) {
        parts.push(`Tingkat kedisiplinan dan kehadiran sangat baik (${pctHadir}%).`);
      } else if (pctHadir >= 80) {
        parts.push(`Kehadiran tergolong baik (${pctHadir}%), pertahankan konsistensi masuk tepat waktu.`);
      } else {
        parts.push(`Perlu perhatian khusus terkait kedisiplinan kehadiran (${pctHadir}%, tercatat ${alpa} alpa).`);
      }
    }

    if (stPrestasi.length > 0) {
      const top = stPrestasi[0];
      parts.push(
        `Membanggakan kelas melalui prestasi ${top.peringkat || ''} pada ${top.nama_prestasi || 'kegiatan sekolah'}.`
      );
    }

    if (totalPoin > 0) {
      parts.push(
        `Tercatat ${totalPoin} poin pelanggaran tata tertib; diharapkan lebih menjaga kedisiplinan dan komitmen perbaikan diri pada semester berikutnya.`
      );
    } else {
      parts.push(`Pertahankan akhlak mulia, semangat beribadah, dan sikap kooperatif bersama teman-teman.`);
    }

    setGenericForm((prev) => ({
      ...prev,
      peringkat_kelas:
        prev.peringkat_kelas ||
        (avgNilai !== null ? `Rata-rata Nilai ${avgNilai}` : 'Aktif Mengikuti KBM'),
      status_kenaikan:
        prev.status_kenaikan ||
        (selectedSemester === 'Genap'
          ? avgNilai !== null && avgNilai < 60
            ? 'Perlu Perhatian Khusus'
            : 'Naik Kelas'
          : 'Melanjutkan Semester Genap'),
      catatan_wali: parts.join(' '),
    }));
  }

  // Generic records for list-based tabs
  const currentRows = useMemo(() => {
    if (activeTab === 'DAFTAR_SISWA') {
      return classStudents;
    }
    if (
      activeTab === 'DATA_KELAS' ||
      activeTab === 'DENAH_DUDUK' ||
      activeTab === 'STRUKTUR_ORGANISASI' ||
      activeTab === 'JADWAL_PIKET_KELAS' ||
      activeTab === 'JADWAL_PELAJARAN' ||
      activeTab === 'ABSENSI_BERKALA' ||
      activeTab === 'REKAP_PRESENSI_KELAS' ||
      activeTab === 'REKAP_NILAI_KELAS'
    ) {
      return [];
    }
    return getWaliRecordsFor(activeTab as WaliKelasStoredModulId);
  }, [activeTab, classStudents, classWaliItems]);

  const filteredGenericRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return currentRows.filter((row) => {
      if (subFilter !== 'ALL') {
        const candidate =
          row.status_penanganan ||
          row.jenis_mutasi ||
          row.tingkat ||
          row.kategori ||
          row.status_siswa ||
          row.status_kenaikan ||
          '';
        if (String(candidate) !== subFilter) return false;
      }
      if (!q) return true;
      return Object.values(row).some((v) => String(v ?? '').toLowerCase().includes(q));
    });
  }, [currentRows, searchTerm, subFilter]);

  function openGenericCreate() {
    const fields = activeTabDef.fields || [];
    const defaults: Record<string, any> = {};
    const todayIso = new Date().toISOString().slice(0, 10);
    for (const f of fields) {
      if (f.type === 'date') defaults[f.key] = todayIso;
      else if (f.type === 'select' && f.options?.length) defaults[f.key] = f.options[0];
      else if (f.key === 'tahun_pelajaran') defaults[f.key] = selectedTahun;
      else if (f.key === 'no_urut') defaults[f.key] = currentRows.length + 1;
      else if (f.key === 'poin') defaults[f.key] = 5;
      else defaults[f.key] = '';
    }
    setEditingGeneric(null);
    setGenericForm(defaults);
    setErrorMsg('');
    setModalOpen(true);
  }

  function openGenericEdit(rec: Record<string, any>) {
    const fields = activeTabDef.fields || [];
    const next: Record<string, any> = {};
    for (const f of fields) {
      next[f.key] = rec[f.key] ?? '';
    }
    setEditingGeneric(rec);
    setGenericForm(next);
    setErrorMsg('');
    setModalOpen(true);
  }

  async function handleGenericSubmit(e: React.FormEvent) {
    e.preventDefault();
    const fields = activeTabDef.fields || [];
    for (const f of fields) {
      if (f.required && !String(genericForm[f.key] ?? '').trim()) {
        setErrorMsg(`Kolom "${f.label}" wajib diisi.`);
        return;
      }
    }
    setSavingGeneric(true);
    setErrorMsg('');
    try {
      if (activeTab === 'DAFTAR_SISWA') {
        const payload = {
          ...genericForm,
          kelas: selectedKelas,
          tahun_pelajaran: String(genericForm.tahun_pelajaran || selectedTahun),
        };
        if (editingGeneric?.id) {
          const updated = await updateSheetRecord('DATA_SISWA', editingGeneric.id, user, {
            ...editingGeneric,
            ...payload,
          });
          setAllSiswa((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
          showToast(`Data siswa ${updated.nama_siswa} berhasil diperbarui.`);
        } else {
          const created = await createSheetRecord('DATA_SISWA', user, payload);
          setAllSiswa((prev) => [created, ...prev]);
          showToast(`Siswa ${created.nama_siswa} ditambahkan ke kelas ${selectedKelas}.`);
        }
      } else {
        const modul = activeTab as WaliKelasStoredModulId;
        if (editingGeneric?.id) {
          const updated = await updateWaliKelasItem(
            editingGeneric.id,
            user,
            {
              kelas: selectedKelas,
              tahun_pelajaran: selectedTahun,
              semester: selectedSemester,
              modul,
              data: genericForm,
            },
            editingGeneric.owner_id,
            editingGeneric.created_at
          );
          setWaliItems((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
          showToast(`${activeTabDef.shortLabel} berhasil diperbarui.`);
        } else {
          const created = await createWaliKelasItem(user, {
            kelas: selectedKelas,
            tahun_pelajaran: selectedTahun,
            semester: selectedSemester,
            modul,
            data: genericForm,
          });
          setWaliItems((prev) => [created, ...prev]);
          showToast(`Data ${activeTabDef.shortLabel} berhasil disimpan.`);
        }
      }
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(extractDisplayError(err, `Gagal menyimpan ${activeTabDef.shortLabel}.`));
    } finally {
      setSavingGeneric(false);
    }
  }

  async function handleGenericDelete(rec: Record<string, any>) {
    setSavingGeneric(true);
    try {
      if (activeTab === 'DAFTAR_SISWA') {
        await deleteSheetRecord(rec.id);
        setAllSiswa((prev) => prev.filter((r) => r.id !== rec.id));
      } else {
        await deleteWaliKelasItem(rec.id);
        setWaliItems((prev) => prev.filter((r) => r.id !== rec.id));
      }
      setConfirmDeleteItem(null);
      showToast('Data berhasil dihapus.');
    } catch (err) {
      setErrorMsg(extractDisplayError(err, 'Gagal menghapus data.'));
    } finally {
      setSavingGeneric(false);
    }
  }

  const subFilterConfig = useMemo(() => {
    if (activeTab === 'BUKU_KASUS') {
      return {
        label: 'Status Penanganan',
        options: ['Dalam Pembinaan', 'Koordinasi BK', 'Pemanggilan Orang Tua', 'Selesai / Kondusif'],
      };
    }
    if (activeTab === 'BUKU_MUTASI') {
      return {
        label: 'Jenis Mutasi',
        options: ['Mutasi Masuk', 'Mutasi Keluar', 'Pindah Jurusan / Kelas'],
      };
    }
    if (activeTab === 'DATA_PRESTASI') {
      return {
        label: 'Tingkat',
        options: ['Sekolah', 'Kecamatan', 'Kabupaten / Kota', 'Provinsi', 'Nasional', 'Internasional'],
      };
    }
    if (activeTab === 'DATA_PELANGGARAN') {
      return { label: 'Kategori', options: ['Ringan', 'Sedang', 'Berat'] };
    }
    if (activeTab === 'BUKU_INDUK') {
      return { label: 'Status', options: ['Aktif', 'Mutasi Masuk', 'Mutasi Keluar', 'Lulus'] };
    }
    return null;
  }, [activeTab]);

  const hasStudentFields = useMemo(
    () => Boolean(activeTabDef.fields?.some((f) => f.key === 'nama_siswa')),
    [activeTabDef]
  );

  const visibleTableFields: FieldDef[] = useMemo(() => {
    const fields = activeTabDef.fields || [];
    const picked = fields.filter((f) => f.tableVisible);
    return picked.length > 0 ? picked : fields.slice(0, 6);
  }, [activeTabDef]);

  const waliMeta: OfficialDocMeta = useMemo(
    () => ({
      ...docMeta,
      tahunPelajaran: selectedTahun,
      semester: selectedSemester,
    }),
    [docMeta, selectedTahun, selectedSemester]
  );

  return (
    <div className="space-y-5">
      {/* Header & Class Context Selector */}
      <section className="rounded-xl border border-[#CBE3D0] bg-white p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DCEEE0] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FolderKanban className="h-5 w-5 text-[#16A34A]" />
              <h2 className="text-base md:text-lg font-bold text-[#14532D]">
                Administrasi Wali Kelas
              </h2>
            </div>
            <p className="text-xs text-[#4A6B56]">
              Ruang kerja terpadu khusus guru dengan tugas tambahan sebagai Wali Kelas — mengelola profil kelas, buku induk, denah bangku, jadwal, mutasi, kasus, pembinaan, hingga rekap rapor.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setExportPdfOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap shrink-0"
            >
              <FileDown className="h-3.5 w-3.5" />
              Ekspor Data Kelas (PDF)
            </button>
            <button
              type="button"
              onClick={() => loadAllData(false)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Segarkan Data
            </button>
          </div>
        </div>

        {/* Active Class Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-semibold text-[#4A6B56]">Kelas Binaan Aktif</label>
              <button
                type="button"
                onClick={() => setCustomKelasMode((v) => !v)}
                className="text-[11px] font-semibold text-[#16A34A] hover:underline"
              >
                {customKelasMode ? 'Pilih Daftar' : 'Ketik Nama Kelas'}
              </button>
            </div>
            {customKelasMode ? (
              <input
                type="text"
                value={selectedKelas}
                onChange={(e) => setSelectedKelas(e.target.value)}
                placeholder="Mis. XI RPL 2"
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#0F2417]"
              />
            ) : (
              <select
                value={selectedKelas}
                onChange={(e) => setSelectedKelas(e.target.value)}
                className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#0F2417]"
              >
                {classOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">Semester</label>
            <select
              value={selectedSemester}
              onChange={(e) => setSelectedSemester(e.target.value)}
              className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#0F2417]"
            >
              {SEMESTER_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">Tahun Pelajaran</label>
            <select
              value={selectedTahun}
              onChange={(e) => setSelectedTahun(e.target.value)}
              className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs font-semibold text-[#0F2417]"
            >
              {TAHUN_PELAJARAN_OPTIONS.map((tp) => (
                <option key={tp} value={tp}>
                  {tp}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#4A6B56] mb-1">Wali Kelas</label>
            <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] px-3 py-2 text-xs font-semibold text-[#14532D] truncate">
              {kelasForm.nama_wali_kelas || user.nama_lengkap}
            </div>
          </div>
        </div>

        {/* 4 KPI Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl border border-[#DCEEE0] bg-[#F7FBF8] p-3.5">
            <div className="text-[11px] font-medium text-[#4A6B56]">Siswa Terdaftar ({selectedKelas})</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono-num text-[#14532D]">{kpiStats.totalSiswa}</span>
              <span className="text-[11px] text-[#4A6B56]">peserta didik</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#DCEEE0] bg-[#F7FBF8] p-3.5">
            <div className="text-[11px] font-medium text-[#4A6B56]">Rata-Rata Kehadiran</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono-num text-[#16A34A]">
                {kpiStats.avgPresensi !== null ? `${kpiStats.avgPresensi}%` : '-'}
              </span>
              <span className="text-[11px] text-[#4A6B56]">Semester {selectedSemester}</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#DCEEE0] bg-[#F7FBF8] p-3.5">
            <div className="text-[11px] font-medium text-[#4A6B56]">Rata-Rata Nilai Kelas</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono-num text-[#14532D]">
                {kpiStats.avgNilai !== null ? kpiStats.avgNilai : '-'}
              </span>
              <span className="text-[11px] text-[#4A6B56]">KKM {kkmDefault}</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#DCEEE0] bg-[#F7FBF8] p-3.5">
            <div className="text-[11px] font-medium text-[#4A6B56]">Prestasi &amp; Pelanggaran</div>
            <div className="mt-1 flex items-baseline gap-3 text-xs font-semibold">
              <span className="font-mono-num text-emerald-700">{kpiStats.prestasiCount} Prestasi</span>
              <span className="text-[#CBE3D0]">|</span>
              <span className="font-mono-num text-amber-700">
                {kpiStats.pelanggaranCount} Kasus ({kpiStats.totalPoinPelanggaran} poin)
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 16-Module Grouped Navigation */}
      <section className="rounded-xl border border-[#CBE3D0] bg-white p-3.5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {GROUP_ORDER.map((groupName) => {
            const tabs = WALI_KELAS_TABS.filter((t) => t.group === groupName);
            return (
              <div key={groupName} className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-2.5 space-y-1.5">
                <p className="px-1 text-[11px] font-bold text-[#14532D]">{groupName}</p>
                <div className="flex flex-wrap gap-1">
                  {tabs.map((tab) => {
                    const Icon = getTabIcon(tab.id);
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#14532D] text-white font-semibold'
                            : 'bg-white border border-[#DCEEE0] text-[#0F2417] hover:bg-[#EAF5EC]'
                        }`}
                      >
                        <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-green-300' : 'text-[#16A34A]'}`} />
                        <span>{tab.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Feedback & Errors */}
      {toastMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          {toastMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Active Sub-Module Content */}
      {activeTab === 'DATA_KELAS' && (
        <form onSubmit={handleSaveDataKelas} className="rounded-xl border border-[#CBE3D0] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEEE0] pb-3.5">
            <div>
              <h3 className="text-sm font-bold text-[#14532D]">Data Lengkap Kelas — {selectedKelas}</h3>
              <p className="text-xs text-[#4A6B56] mt-0.5">{activeTabDef.description}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSyncDataKelasCounts}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sinkronkan L/P dari Daftar Siswa
              </button>
              <button
                type="button"
                onClick={() =>
                  setPrintState({
                    open: true,
                    title: `Profil & Data Lengkap Kelas ${selectedKelas}`,
                    filename: `Data_Lengkap_Kelas_${selectedKelas.replace(/\s+/g, '_')}.docx`,
                    bodyHtml: buildDetailHtmlForRecord(
                      `Kelas ${selectedKelas}`,
                      activeTabDef.fields || [],
                      kelasForm
                    ),
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak Profil Kelas
              </button>
              <button
                type="submit"
                disabled={savingKelasForm}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                {savingKelasForm ? 'Menyimpan...' : 'Simpan Data Kelas'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {(activeTabDef.fields || []).map((f) => (
              <div key={f.key} className={f.colSpan === 2 ? 'md:col-span-2' : ''}>
                <label className="block text-xs font-semibold text-[#14532D] mb-1">
                  {f.label}
                  {f.required && <span className="text-red-500 ml-0.5">*</span>}
                </label>
                {f.type === 'textarea' ? (
                  <textarea
                    rows={3}
                    value={kelasForm[f.key] ?? ''}
                    onChange={(e) => setKelasForm({ ...kelasForm, [f.key]: e.target.value })}
                    placeholder={f.placeholder}
                    className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417]"
                  />
                ) : (
                  <input
                    type={f.type === 'number' ? 'number' : 'text'}
                    value={kelasForm[f.key] ?? ''}
                    onChange={(e) => setKelasForm({ ...kelasForm, [f.key]: e.target.value })}
                    placeholder={f.placeholder}
                    required={f.required}
                    className={`w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] ${
                      f.numeric ? 'font-mono-num' : ''
                    }`}
                  />
                )}
              </div>
            ))}
          </div>
        </form>
      )}

      {activeTab === 'DENAH_DUDUK' && (
        <DenahTempatDudukPanel
          user={user}
          kelas={selectedKelas}
          tahunPelajaran={selectedTahun}
          semester={selectedSemester}
          docMeta={waliMeta}
          students={classStudents}
          existingRecord={denahRecord}
          onSaved={(saved) =>
            setWaliItems((prev) => {
              const exists = prev.some((p) => p.id === saved.id);
              return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev];
            })
          }
          onDocMetaChanged={onDocMetaChanged}
        />
      )}

      {activeTab === 'STRUKTUR_ORGANISASI' && (
        <StrukturOrganisasiPanel
          user={user}
          kelas={selectedKelas}
          tahunPelajaran={selectedTahun}
          semester={selectedSemester}
          waliKelasName={String(kelasForm.nama_wali_kelas || user.nama_lengkap)}
          docMeta={waliMeta}
          records={getWaliRecordsFor('STRUKTUR_ORGANISASI')}
          students={classStudents}
          onRecordsChanged={() => loadAllData(false)}
          onDocMetaChanged={onDocMetaChanged}
        />
      )}

      {activeTab === 'JADWAL_PIKET_KELAS' && (
        <JadwalPiketKelasPanel
          user={user}
          kelas={selectedKelas}
          tahunPelajaran={selectedTahun}
          semester={selectedSemester}
          docMeta={waliMeta}
          records={getWaliRecordsFor('JADWAL_PIKET_KELAS')}
          students={classStudents}
          onRecordsChanged={() => loadAllData(false)}
          onDocMetaChanged={onDocMetaChanged}
        />
      )}

      {activeTab === 'JADWAL_PELAJARAN' && (
        <JadwalPelajaranPanel
          user={user}
          kelas={selectedKelas}
          tahunPelajaran={selectedTahun}
          semester={selectedSemester}
          docMeta={waliMeta}
          records={getWaliRecordsFor('JADWAL_PELAJARAN')}
          onRecordsChanged={() => loadAllData(false)}
          onDocMetaChanged={onDocMetaChanged}
        />
      )}

      {activeTab === 'ABSENSI_BERKALA' && (
        <AbsensiBerkalaPanel
          user={user}
          kelas={selectedKelas}
          semester={selectedSemester}
          tahunPelajaran={selectedTahun}
          docMeta={waliMeta}
          students={classStudents}
          presensiRows={classPresensi}
          onPresensiChanged={() => loadAllData(false)}
          onDocMetaChanged={onDocMetaChanged}
        />
      )}

      {activeTab === 'REKAP_PRESENSI_KELAS' && (
        <RekapPresensiKelasPanel
          user={user}
          kelas={selectedKelas}
          semester={selectedSemester}
          tahunPelajaran={selectedTahun}
          docMeta={waliMeta}
          students={classStudents}
          presensiRows={classPresensi}
          onDocMetaChanged={onDocMetaChanged}
        />
      )}

      {activeTab === 'REKAP_NILAI_KELAS' && (
        <RekapNilaiKelasPanel
          user={user}
          kelas={selectedKelas}
          semester={selectedSemester}
          tahunPelajaran={selectedTahun}
          kkmDefault={kkmDefault}
          docMeta={waliMeta}
          students={classStudents}
          nilaiRows={classNilai}
          sikapRows={classSikap}
          onDocMetaChanged={onDocMetaChanged}
        />
      )}

      {/* Generic CRUD Table Workspace (Buku Induk, Daftar Siswa, Buku Mutasi, Buku Kasus, Catatan Perkembangan, Data Prestasi, Data Pelanggaran, Catatan Wali Kelas) */}
      {activeTabDef.fields && activeTab !== 'DATA_KELAS' && activeTab !== 'STRUKTUR_ORGANISASI' && activeTab !== 'JADWAL_PIKET_KELAS' && activeTab !== 'JADWAL_PELAJARAN' && (
        <div className="space-y-4">
          {/* Bar Chart Visualization for DATA_PRESTASI */}
          {activeTab === 'DATA_PRESTASI' && (
            <PrestasiChartPanel
              kelas={selectedKelas}
              records={currentRows as WaliKelasRecord[]}
              onAddFirst={openGenericCreate}
            />
          )}

          {/* Extra Context Strip for DATA_PELANGGARAN (cumulative points) */}
          {activeTab === 'DATA_PELANGGARAN' && violationSummaryByStudent.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Akumulasi Poin Pelanggaran Siswa — {selectedKelas}
                </h4>
                <span className="text-[11px] text-amber-800">
                  Diurutkan dari total poin tertinggi
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {violationSummaryByStudent.slice(0, 8).map((item) => (
                  <div
                    key={`${item.nis}_${item.nama}`}
                    className="rounded-lg border border-amber-200 bg-white px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#0F2417] truncate">{item.nama}</div>
                      <div className="text-[11px] text-[#4A6B56]">
                        {item.count} catatan · NIS {item.nis}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-bold font-mono-num shrink-0 ${
                        item.totalPoin >= 50
                          ? 'text-red-700'
                          : item.totalPoin >= 25
                          ? 'text-amber-700'
                          : 'text-[#14532D]'
                      }`}
                    >
                      {item.totalPoin} pts
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-[#CBE3D0] bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCEEE0] pb-3.5">
              <div>
                <h3 className="text-sm font-bold text-[#14532D]">
                  {activeTabDef.label} — {selectedKelas}
                </h3>
                <p className="text-xs text-[#4A6B56] mt-0.5">{activeTabDef.description}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeTab === 'BUKU_INDUK' && (
                  <button
                    type="button"
                    disabled={importingInduk}
                    onClick={handleImportDaftarSiswaToBukuInduk}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] disabled:opacity-60 whitespace-nowrap"
                  >
                    <Users className="h-3.5 w-3.5 text-[#16A34A]" />
                    {importingInduk ? 'Mengimpor...' : 'Impor dari Daftar Siswa'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToExcel(
                      `${activeTabDef.id}_${selectedKelas.replace(/\s+/g, '_')}.xlsx`,
                      `${activeTabDef.label} Kelas ${selectedKelas}`,
                      activeTabDef.fields || [],
                      filteredGenericRows,
                      waliMeta
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                  Excel
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToCsv(
                      `${activeTabDef.id}_${selectedKelas.replace(/\s+/g, '_')}.csv`,
                      activeTabDef.fields || [],
                      filteredGenericRows
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
                >
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPrintState({
                      open: true,
                      title: `${activeTabDef.label} — Kelas ${selectedKelas}`,
                      filename: `${activeTabDef.id}_${selectedKelas.replace(/\s+/g, '_')}.docx`,
                      bodyHtml: buildTableHtmlForRecords(activeTabDef.fields || [], filteredGenericRows),
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Cetak
                </button>
                <button
                  type="button"
                  onClick={openGenericCreate}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Data
                </button>
              </div>
            </div>

            {/* Search & Optional Sub-Filter */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
                <div className="relative flex-1 max-w-xs">
                  <Search className="h-3.5 w-3.5 text-[#4A6B56] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={`Cari di ${activeTabDef.shortLabel}...`}
                    className="w-full rounded-lg border border-[#CBE3D0] pl-8 pr-3 py-1.5 text-xs text-[#0F2417]"
                  />
                </div>
                {subFilterConfig && (
                  <select
                    value={subFilter}
                    onChange={(e) => setSubFilter(e.target.value)}
                    className="rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs text-[#0F2417]"
                  >
                    <option value="ALL">Semua {subFilterConfig.label}</option>
                    {subFilterConfig.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="text-xs text-[#4A6B56] font-mono-num">
                Menampilkan {filteredGenericRows.length} dari {currentRows.length} data
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto rounded-lg border border-[#DCEEE0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#EAF5EC] text-[#14532D]">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold w-10 text-center">No</th>
                    {visibleTableFields.map((f) => (
                      <th key={f.key} className="px-3 py-2.5 font-semibold whitespace-nowrap">
                        {f.label}
                      </th>
                    ))}
                    <th className="px-3 py-2.5 font-semibold text-right w-28">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCEEE0] bg-white">
                  {filteredGenericRows.length === 0 ? (
                    <tr>
                      <td colSpan={visibleTableFields.length + 2} className="px-3 py-8 text-center text-[#4A6B56]">
                        Belum ada data {activeTabDef.shortLabel} untuk kelas {selectedKelas}. Klik &ldquo;Tambah Data&rdquo; untuk memulai.
                      </td>
                    </tr>
                  ) : (
                    filteredGenericRows.map((row, idx) => (
                      <tr key={row.id} className="hover:bg-[#F7FBF8]">
                        <td className="px-3 py-2.5 text-center font-mono-num text-[#4A6B56]">{idx + 1}</td>
                        {visibleTableFields.map((f) => (
                          <td
                            key={f.key}
                            className={`px-3 py-2.5 max-w-[260px] ${
                              f.numeric ? 'font-mono-num' : ''
                            } text-[#0F2417]`}
                          >
                            <div className="line-clamp-2 whitespace-pre-line">
                              {row[f.key] !== undefined && row[f.key] !== '' ? String(row[f.key]) : '-'}
                            </div>
                          </td>
                        ))}
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setPrintState({
                                  open: true,
                                  title: `${activeTabDef.label} — ${row.nama_siswa || selectedKelas}`,
                                  filename: `${activeTabDef.id}_${String(row.nama_siswa || selectedKelas).replace(
                                    /\s+/g,
                                    '_'
                                  )}.docx`,
                                  bodyHtml: buildDetailHtmlForRecord(
                                    activeTabDef.shortLabel,
                                    activeTabDef.fields || [],
                                    row
                                  ),
                                })
                              }
                              className="rounded p-1.5 text-[#4A6B56] hover:bg-[#EAF5EC] hover:text-[#14532D]"
                              title="Pratinjau / Cetak Detail"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openGenericEdit(row)}
                              className="rounded p-1.5 text-[#14532D] hover:bg-[#EAF5EC]"
                              title="Edit"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteItem(row)}
                              className="rounded p-1.5 text-red-600 hover:bg-red-50"
                              title="Hapus"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Generic Add/Edit Modal */}
      {modalOpen && activeTabDef.fields && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleGenericSubmit}
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#CBE3D0] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#DCEEE0] bg-[#F7FBF8] px-5 py-3.5">
              <div>
                <h4 className="text-sm font-bold text-[#14532D]">
                  {editingGeneric ? `Edit ${activeTabDef.shortLabel}` : `Tambah ${activeTabDef.shortLabel}`}
                </h4>
                <p className="text-[11px] text-[#4A6B56]">
                  Kelas {selectedKelas} · Semester {selectedSemester} · TP {selectedTahun}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-[#4A6B56] hover:bg-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              {/* Quick Student Selector */}
              {hasStudentFields && activeTab !== 'DAFTAR_SISWA' && classStudents.length > 0 && (
                <div className="rounded-lg border border-[#DCEEE0] bg-[#F7FBF8] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#14532D]">
                      Pilih Cepat Siswa Kelas {selectedKelas}
                    </label>
                    {activeTab === 'CATATAN_WALI_KELAS' && (
                      <button
                        type="button"
                        onClick={handleAutoDraftCatatanWali}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#14532D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#166534]"
                      >
                        <Sparkles className="h-3 w-3 text-green-300" />
                        Buat Draf Catatan Otomatis
                      </button>
                    )}
                  </div>
                  <select
                    value=""
                    onChange={(e) => {
                      const picked = classStudents.find((s) => s.id === e.target.value);
                      if (picked) {
                        setGenericForm((prev) => ({
                          ...prev,
                          nis_nisn: String(picked.nis_nisn || ''),
                          nama_siswa: String(picked.nama_siswa || ''),
                          ...(prev.jenis_kelamin !== undefined
                            ? { jenis_kelamin: String(picked.jenis_kelamin || 'Laki-laki') }
                            : {}),
                        }));
                      }
                    }}
                    className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs text-[#0F2417]"
                  >
                    <option value="">-- Pilih siswa untuk mengisi NIS &amp; Nama otomatis --</option>
                    {classStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nama_siswa} (NIS: {s.nis_nisn || '-'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {activeTab === 'CATATAN_WALI_KELAS' && classStudents.length === 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleAutoDraftCatatanWali}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534]"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-green-300" />
                    Buat Draf Catatan Otomatis
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {activeTabDef.fields.map((f) => (
                  <div key={f.key} className={f.colSpan === 2 ? 'sm:col-span-2' : ''}>
                    <label className="block text-xs font-semibold text-[#14532D] mb-1">
                      {f.label}
                      {f.required && <span className="text-red-500 ml-0.5">*</span>}
                    </label>
                    {f.type === 'textarea' ? (
                      <textarea
                        rows={3}
                        value={genericForm[f.key] ?? ''}
                        onChange={(e) => setGenericForm({ ...genericForm, [f.key]: e.target.value })}
                        placeholder={f.placeholder}
                        required={f.required}
                        className="w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417]"
                      />
                    ) : f.type === 'select' ? (
                      <select
                        value={genericForm[f.key] ?? ''}
                        onChange={(e) => setGenericForm({ ...genericForm, [f.key]: e.target.value })}
                        required={f.required}
                        className="w-full rounded-lg border border-[#CBE3D0] bg-white px-3 py-2 text-xs text-[#0F2417]"
                      >
                        {(f.options || []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                        value={genericForm[f.key] ?? ''}
                        onChange={(e) => setGenericForm({ ...genericForm, [f.key]: e.target.value })}
                        placeholder={f.placeholder}
                        required={f.required}
                        className={`w-full rounded-lg border border-[#CBE3D0] px-3 py-2 text-xs text-[#0F2417] ${
                          f.numeric ? 'font-mono-num' : ''
                        }`}
                      />
                    )}
                  </div>
                ))}
              </div>

              {errorMsg && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-[#DCEEE0] bg-[#F7FBF8] px-5 py-3">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-[#CBE3D0] bg-white px-3.5 py-2 text-xs font-semibold text-[#14532D]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingGeneric}
                className="rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-60"
              >
                {savingGeneric ? 'Menyimpan...' : 'Simpan Data'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDeleteItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#CBE3D0] bg-white p-5 shadow-xl space-y-4">
            <h4 className="text-sm font-bold text-[#14532D]">Konfirmasi Hapus Data</h4>
            <p className="text-xs text-[#4A6B56]">
              Apakah Anda yakin ingin menghapus data{' '}
              <strong>{confirmDeleteItem.nama_siswa || confirmDeleteItem.judul || activeTabDef.shortLabel}</strong>? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteItem(null)}
                className="rounded-lg border border-[#CBE3D0] px-3 py-1.5 text-xs font-semibold text-[#14532D]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingGeneric}
                onClick={() => handleGenericDelete(confirmDeleteItem)}
                className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {savingGeneric ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}

      <PrintPreviewModal
        open={printState.open}
        title={printState.title}
        filename={printState.filename}
        bodyHtml={printState.bodyHtml}
        meta={waliMeta}
        user={user}
        onClose={() => setPrintState((prev) => ({ ...prev, open: false }))}
        onMetaSaved={onDocMetaChanged}
      />

      <EksporDataKelasModal
        open={exportPdfOpen}
        onClose={() => setExportPdfOpen(false)}
        kelas={selectedKelas}
        semester={selectedSemester}
        tahunPelajaran={selectedTahun}
        kkmDefault={kkmDefault}
        docMeta={waliMeta}
        dataKelasForm={kelasForm}
        students={classStudents}
        presensiRows={classPresensi}
        nilaiRows={classNilai}
        sikapRows={classSikap}
        waliItems={classWaliItems}
        onExportSuccess={(msg) => showToast(msg)}
      />
    </div>
  );
};
