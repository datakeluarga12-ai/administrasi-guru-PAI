import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { BaseRecord, CbtExamAnalysisSummary, FieldDef } from '../types/administrasi';

export interface OfficialDocMeta {
  namaSekolah: string;
  npsn: string;
  alamatSekolah: string;
  tahunPelajaran: string;
  semester: string;
  namaGuru: string;
  nipGuru: string;
  kepalaSekolah: string;
  nipKepalaSekolah: string;
}

export function extractDocMeta(identitas?: BaseRecord | null, pengaturan?: BaseRecord | null): OfficialDocMeta {
  return {
    namaSekolah: identitas?.nama_sekolah || pengaturan?.nama_sekolah || 'SMK Negeri Karangpucung',
    npsn: identitas?.npsn || pengaturan?.npsn || '20300690',
    alamatSekolah:
      identitas?.alamat_sekolah ||
      pengaturan?.alamat_sekolah ||
      'Jl. Raya Karangpucung, Kec. Karangpucung, Kab. Cilacap, Jawa Tengah',
    tahunPelajaran: identitas?.tahun_pelajaran || pengaturan?.tahun_pelajaran_aktif || '2026/2027',
    semester: identitas?.semester || pengaturan?.semester_aktif || 'Ganjil',
    namaGuru: identitas?.nama_guru || 'Guru PAI dan Budi Pekerti',
    nipGuru: identitas?.nip_nuptk || '-',
    kepalaSekolah: identitas?.kepala_sekolah || pengaturan?.kepala_sekolah || 'Drs. H. Sulistyo Hadi, M.Pd.',
    nipKepalaSekolah: identitas?.nip_kepala_sekolah || pengaturan?.nip_kepala_sekolah || '-',
  };
}

export function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function triggerBlobDownload(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function saveWorkbookAsXlsx(wb: ExcelJS.Workbook, filename: string) {
  const buffer = await wb.xlsx.writeBuffer();
  triggerBlobDownload(
    filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`,
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  );
}

let cachedLogoDataUrl: string | null = null;
let cachedLogoBytes: Uint8Array | null = null;

export async function ensureSchoolLogoPreloaded(): Promise<string> {
  if (cachedLogoDataUrl && cachedLogoBytes) return cachedLogoDataUrl;
  if (typeof window === 'undefined') return '/assets/school/logo_smk.jpg';
  try {
    const res = await fetch('/assets/school/logo_smk.jpg');
    if (!res.ok) throw new Error('Logo fetch failed');
    const buffer = await res.arrayBuffer();
    cachedLogoBytes = new Uint8Array(buffer);

    const blob = new Blob([buffer], { type: res.headers.get('content-type') || 'image/jpeg' });
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    if (dataUrl) {
      cachedLogoDataUrl = dataUrl;
      return dataUrl;
    }
  } catch {
    // Fallback to origin URL
  }
  return `${window.location.origin}/assets/school/logo_smk.jpg`;
}

async function getSchoolLogoBytes(): Promise<Uint8Array | null> {
  if (cachedLogoBytes) return cachedLogoBytes;
  await ensureSchoolLogoPreloaded();
  return cachedLogoBytes;
}

function applyExcelKopAndMeta(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  totalCols: number,
  title: string,
  subtitleLine: string,
  meta: OfficialDocMeta,
  logoBytes: Uint8Array | null
) {
  const safeTotalCols = Math.max(3, totalCols);
  for (let c = totalCols + 1; c <= safeTotalCols; c++) {
    ws.getColumn(c).width = 22;
  }
  const lastColLetter = ws.getColumn(safeTotalCols).letter;
  const textStartCol = 'B';

  const r1 = ws.addRow(['', 'PEMERINTAH PROVINSI JAWA TENGAH']);
  const r2 = ws.addRow(['', 'DINAS PENDIDIKAN DAN KEBUDAYAAN']);
  const r3 = ws.addRow(['', meta.namaSekolah.toUpperCase()]);
  const r4 = ws.addRow(['', `${meta.alamatSekolah} · NPSN: ${meta.npsn}`]);

  ws.mergeCells(`${textStartCol}1:${lastColLetter}1`);
  ws.mergeCells(`${textStartCol}2:${lastColLetter}2`);
  ws.mergeCells(`${textStartCol}3:${lastColLetter}3`);
  ws.mergeCells(`${textStartCol}4:${lastColLetter}4`);

  r1.height = 18;
  r2.height = 18;
  r3.height = 22;
  r4.height = 18;

  const centerStyle = { horizontal: 'center' as const, vertical: 'middle' as const };
  ws.getCell('B1').font = { name: 'Times New Roman', bold: true, size: 11, color: { argb: 'FF0F172A' } };
  ws.getCell('B1').alignment = centerStyle;

  ws.getCell('B2').font = { name: 'Times New Roman', bold: true, size: 11, color: { argb: 'FF0F172A' } };
  ws.getCell('B2').alignment = centerStyle;

  ws.getCell('B3').font = { name: 'Times New Roman', bold: true, size: 14, color: { argb: 'FF0F294A' } };
  ws.getCell('B3').alignment = centerStyle;

  ws.getCell('B4').font = { name: 'Times New Roman', size: 9.5, color: { argb: 'FF334155' } };
  ws.getCell('B4').alignment = { ...centerStyle, wrapText: true };

  for (let c = 1; c <= safeTotalCols; c++) {
    const cell = r4.getCell(c);
    cell.border = {
      bottom: { style: 'double', color: { argb: 'FF0F294A' } },
    };
  }

  if (logoBytes) {
    try {
      const imageId = wb.addImage({
        buffer: logoBytes.buffer.slice(logoBytes.byteOffset, logoBytes.byteOffset + logoBytes.byteLength) as ArrayBuffer,
        extension: 'jpeg',
      });
      ws.addImage(imageId, {
        tl: { col: 0.15, row: 0.18 },
        ext: { width: 64, height: 62 },
      });
    } catch {
      // Ignore image error if workbook attachment fails
    }
  }

  const rSpacer = ws.addRow([]);
  rSpacer.height = 8;

  const rTitle = ws.addRow([title.toUpperCase()]);
  ws.mergeCells(`A${rTitle.number}:${lastColLetter}${rTitle.number}`);
  rTitle.height = 22;
  ws.getCell(`A${rTitle.number}`).font = { name: 'Times New Roman', bold: true, size: 12, color: { argb: 'FF0F294A' } };
  ws.getCell(`A${rTitle.number}`).alignment = centerStyle;

  const rSub = ws.addRow([subtitleLine]);
  ws.mergeCells(`A${rSub.number}:${lastColLetter}${rSub.number}`);
  rSub.height = 18;
  ws.getCell(`A${rSub.number}`).font = { name: 'Times New Roman', size: 10, color: { argb: 'FF334155' } };
  ws.getCell(`A${rSub.number}`).alignment = centerStyle;

  const rSpacer2 = ws.addRow([]);
  rSpacer2.height = 8;
}

function appendExcelSignatureBlock(ws: ExcelJS.Worksheet, totalCols: number, meta: OfficialDocMeta) {
  const safeTotalCols = Math.max(3, totalCols);
  const todayFormatted = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const leftEndCol = Math.max(2, Math.floor(safeTotalCols / 2));
  const rightStartCol = leftEndCol + 1;
  const leftEndLetter = ws.getColumn(leftEndCol).letter;
  const rightStartLetter = ws.getColumn(rightStartCol).letter;
  const lastLetter = ws.getColumn(safeTotalCols).letter;

  ws.addRow([]);
  ws.addRow([]);

  const putSignRow = (leftText: string, rightText: string, bold = false, underline = false) => {
    const rowValues: string[] = new Array(safeTotalCols).fill('');
    rowValues[0] = leftText;
    rowValues[rightStartCol - 1] = rightText;
    const row = ws.addRow(rowValues);
    ws.mergeCells(`A${row.number}:${leftEndLetter}${row.number}`);
    ws.mergeCells(`${rightStartLetter}${row.number}:${lastLetter}${row.number}`);
    const font = { name: 'Times New Roman', size: 10, bold, underline, color: { argb: 'FF0F172A' } };
    ws.getCell(`A${row.number}`).font = font;
    ws.getCell(`${rightStartLetter}${row.number}`).font = font;
    return row;
  };

  putSignRow('Mengetahui,', `Karangpucung, ${todayFormatted}`);
  putSignRow(`Kepala ${meta.namaSekolah}`, 'Guru PAI dan Budi Pekerti');
  ws.addRow([]).height = 20;
  ws.addRow([]).height = 20;
  putSignRow(meta.kepalaSekolah || '........................................', meta.namaGuru || '........................................', true, true);
  putSignRow(
    `NIP. ${meta.nipKepalaSekolah && meta.nipKepalaSekolah !== '-' ? meta.nipKepalaSekolah : '..............................'}`,
    `NIP/NUPTK. ${meta.nipGuru && meta.nipGuru !== '-' ? meta.nipGuru : '..............................'}`
  );
}

export async function exportRowsToExcel(
  filename: string,
  title: string,
  fields: FieldDef[],
  rows: Record<string, any>[],
  meta: OfficialDocMeta
) {
  const logoBytes = await getSchoolLogoBytes();
  const exportFields = fields.filter((f) => f.type !== 'image');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  const totalCols = 1 + exportFields.length;

  ws.columns = [
    { width: 12 },
    ...exportFields.map((f) => ({ width: f.type === 'textarea' ? 42 : 24 })),
  ];

  applyExcelKopAndMeta(
    wb,
    ws,
    totalCols,
    title,
    `Tahun Pelajaran: ${meta.tahunPelajaran} · Semester: ${meta.semester} · Guru PAI: ${meta.namaGuru} (NIP/NUPTK: ${meta.nipGuru})`,
    meta,
    logoBytes
  );

  const headerRow = ws.addRow(['No', ...exportFields.map((f) => f.label)]);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F294A' } },
      bottom: { style: 'thin', color: { argb: 'FF0F294A' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });

  rows.forEach((r, idx) => {
    const dataRow = ws.addRow([
      idx + 1,
      ...exportFields.map((f) => (r[f.key] !== undefined && r[f.key] !== null ? String(r[f.key]) : '')),
    ]);
    dataRow.eachCell((cell, colNumber) => {
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      cell.alignment = {
        vertical: 'top',
        horizontal: colNumber === 1 ? 'center' : 'left',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });
  });

  appendExcelSignatureBlock(ws, totalCols, meta);
  await saveWorkbookAsXlsx(wb, filename);
}

function escapeCsvCell(value: unknown): string {
  if (value === undefined || value === null) return '';
  let str = String(value);
  if (/^[=+\t\r]/.test(str) || /^-[A-Za-z(@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportRowsToCsv(
  filename: string,
  fields: FieldDef[],
  rows: Record<string, any>[]
) {
  const exportFields = fields.filter((f) => f.type !== 'image');
  const headerLine = ['No', ...exportFields.map((f) => f.label)].map(escapeCsvCell).join(',');
  const dataLines = rows.map((r, idx) =>
    [idx + 1, ...exportFields.map((f) => r[f.key] ?? '')].map(escapeCsvCell).join(',')
  );
  const csvContent = [headerLine, ...dataLines].join('\r\n');
  const targetName = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  triggerBlobDownload(targetName, new Blob(['\uFEFF', csvContent], { type: 'text/csv;charset=utf-8;' }));
}

export async function exportAllSheetsToExcel(sheets: Record<string, any[]>) {
  const wb = new ExcelJS.Workbook();
  for (const [sheetName, rows] of Object.entries(sheets)) {
    const ws = wb.addWorksheet(sheetName.slice(0, 31));
    const cleanRows = (rows || []).map((row) => {
      const copy: Record<string, any> = {};
      for (const [k, v] of Object.entries(row)) {
        if (k === 'passwordHash' || k === 'foto_data_url') continue;
        copy[k] = typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
      }
      return copy;
    });
    if (cleanRows.length === 0) {
      ws.addRow(['Belum ada data']);
      continue;
    }
    const headers = Object.keys(cleanRows[0]);
    const head = ws.addRow(headers);
    head.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
    });
    for (const r of cleanRows) {
      ws.addRow(headers.map((h) => r[h] ?? ''));
    }
    ws.columns = headers.map(() => ({ width: 22 }));
  }
  await saveWorkbookAsXlsx(
    wb,
    `Backup_Database_PAI_SMKN_Karangpucung_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export async function exportSoalToExcel(
  filename: string,
  title: string,
  subtitle: string,
  headers: string[],
  dataRows: Array<Array<string | number>>,
  meta?: OfficialDocMeta
) {
  const logoBytes = await getSchoolLogoBytes();
  const effectiveMeta = meta || extractDocMeta();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Soal_AI');

  ws.columns = [
    { width: 12 },
    { width: 46 },
    { width: 24 },
    { width: 24 },
    { width: 24 },
    { width: 24 },
    { width: 24 },
    { width: 14 },
    { width: 14 },
    { width: 30 },
    { width: 40 },
    { width: 8 },
  ];

  applyExcelKopAndMeta(wb, ws, headers.length, title, subtitle, effectiveMeta, logoBytes);

  const headerRow = ws.addRow(headers);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F294A' } },
      bottom: { style: 'thin', color: { argb: 'FF0F294A' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });

  for (const row of dataRows) {
    const r = ws.addRow(row);
    r.eachCell((cell, colNumber) => {
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      cell.alignment = { vertical: 'top', horizontal: colNumber === 1 ? 'center' : 'left', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });
  }

  appendExcelSignatureBlock(ws, headers.length, effectiveMeta);
  await saveWorkbookAsXlsx(wb, filename);
}

export async function downloadStudentImportTemplate() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Template_Siswa');
  const head = ws.addRow(['NIS / NISN', 'Nama Siswa', 'Kelas', 'Jenis Kelamin', 'Tahun Pelajaran', 'Catatan Perkembangan']);
  head.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
  });
  ws.addRow(['20261010', 'Fajar Ramadhan', 'X TKJ 1', 'Laki-laki', '2026/2027', 'Disiplin dan aktif berdiskusi']);
  ws.addRow(['20261011', 'Nabila Zahra', 'X TKJ 1', 'Perempuan', '2026/2027', 'Bacaan Al-Qur’an sangat baik']);
  ws.columns = [{ width: 16 }, { width: 28 }, { width: 14 }, { width: 16 }, { width: 16 }, { width: 36 }];
  await saveWorkbookAsXlsx(wb, 'Template_Impor_Siswa_PAI.xlsx');
}

function parseCsvLines(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => line.split(/[,;]/).map((c) => c.replace(/^"|"$/g, '').trim()));
}

export async function parseStudentExcel(file: File): Promise<Record<string, any>[]> {
  let matrix: string[][] = [];

  if (file.name.toLowerCase().endsWith('.csv')) {
    const text = await file.text();
    matrix = parseCsvLines(text);
  } else {
    const buffer = await file.arrayBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    if (!ws) return [];
    ws.eachRow((row) => {
      const vals = (row.values as any[]).slice(1).map((v) => (v !== undefined && v !== null ? String(v).trim() : ''));
      matrix.push(vals);
    });
  }

  if (matrix.length < 2) return [];
  const headers = matrix[0].map((h) => h.toLowerCase());
  const findIdx = (...keys: string[]) => headers.findIndex((h) => keys.some((k) => h.includes(k)));

  const nisIdx = findIdx('nis', 'nisn');
  const namaIdx = findIdx('nama');
  const kelasIdx = findIdx('kelas');
  const jkIdx = findIdx('kelamin', 'gender', 'jk');
  const tahunIdx = findIdx('tahun');
  const catIdx = findIdx('catatan', 'keterangan');

  if (namaIdx === -1) return [];

  return matrix
    .slice(1)
    .map((row) => ({
      nis_nisn: nisIdx >= 0 ? row[nisIdx] || '' : '',
      nama_siswa: row[namaIdx] || '',
      kelas: kelasIdx >= 0 ? row[kelasIdx] || '' : '',
      jenis_kelamin: jkIdx >= 0 && row[jkIdx] ? row[jkIdx] : 'Laki-laki',
      tahun_pelajaran: tahunIdx >= 0 && row[tahunIdx] ? row[tahunIdx] : '2026/2027',
      catatan_perkembangan: catIdx >= 0 ? row[catIdx] || '' : '',
    }))
    .filter((r) => r.nama_siswa.length > 0);
}

export function buildOfficialHtmlDocument(title: string, bodyHtml: string, meta: OfficialDocMeta): string {
  const todayFormatted = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const logoSrc =
    cachedLogoDataUrl ||
    (typeof window !== 'undefined'
      ? `${window.location.origin}/assets/school/logo_smk.jpg`
      : '/assets/school/logo_smk.jpg');

  return `
  <div style="font-family: 'Times New Roman', Georgia, serif; color: #0f172a; line-height: 1.5;">
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px;">
      <tr>
        <td style="width: 84px; vertical-align: middle; text-align: center; padding: 2px 6px 10px 0;">
          <img src="${escapeHtml(logoSrc)}" width="74" height="72" alt="Logo SMK Negeri Karangpucung" style="width: 74px; height: 72px; object-fit: contain; display: block; margin: 0 auto;" />
        </td>
        <td style="vertical-align: middle; text-align: center; padding: 2px 6px 10px 6px;">
          <div style="font-size: 11pt; font-weight: 700; letter-spacing: 0.4px; color: #0f172a;">PEMERINTAH PROVINSI JAWA TENGAH</div>
          <div style="font-size: 11.5pt; font-weight: 700; letter-spacing: 0.4px; color: #0f172a;">DINAS PENDIDIKAN DAN KEBUDAYAAN</div>
          <div style="font-size: 14.5pt; font-weight: 700; color: #0f294a; margin: 2px 0;">${escapeHtml(meta.namaSekolah.toUpperCase())}</div>
          <div style="font-size: 9.5pt; color: #334155;">${escapeHtml(meta.alamatSekolah)} · NPSN: ${escapeHtml(meta.npsn)}</div>
        </td>
        <td style="width: 84px; padding: 2px 0 10px 6px;">&nbsp;</td>
      </tr>
      <tr>
        <td colspan="3" style="padding: 0; border-top: 3px solid #0f294a; height: 2px; font-size: 0; line-height: 0;">&nbsp;</td>
      </tr>
      <tr>
        <td colspan="3" style="padding: 0; border-top: 1px solid #0f294a; height: 2px; font-size: 0; line-height: 0;">&nbsp;</td>
      </tr>
    </table>

    <div style="text-align: center; margin-bottom: 14px;">
      <div style="font-size: 13pt; font-weight: 700; text-transform: uppercase; color: #0f294a;">${escapeHtml(title)}</div>
      <div style="font-size: 10.5pt; color: #334155;">Mata Pelajaran: Pendidikan Agama Islam dan Budi Pekerti · Kurikulum Merdeka</div>
    </div>

    <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 10.5pt;">
      <tr>
        <td style="width: 22%; padding: 3px 6px;">Satuan Pendidikan</td>
        <td style="width: 28%; padding: 3px 6px;">: ${escapeHtml(meta.namaSekolah)}</td>
        <td style="width: 22%; padding: 3px 6px;">Tahun Pelajaran</td>
        <td style="width: 28%; padding: 3px 6px;">: ${escapeHtml(meta.tahunPelajaran)}</td>
      </tr>
      <tr>
        <td style="padding: 3px 6px;">Guru Mata Pelajaran</td>
        <td style="padding: 3px 6px;">: ${escapeHtml(meta.namaGuru)}</td>
        <td style="padding: 3px 6px;">Semester</td>
        <td style="padding: 3px 6px;">: ${escapeHtml(meta.semester)}</td>
      </tr>
      <tr>
        <td style="padding: 3px 6px;">NIP / NUPTK</td>
        <td style="padding: 3px 6px;">: ${escapeHtml(meta.nipGuru)}</td>
        <td style="padding: 3px 6px;">Tanggal Cetak</td>
        <td style="padding: 3px 6px;">: ${escapeHtml(todayFormatted)}</td>
      </tr>
    </table>

    ${bodyHtml}

    <table style="width: 100%; margin-top: 32px; font-size: 10.5pt; border-collapse: collapse;">
      <tr>
        <td style="width: 50%; vertical-align: top; padding: 8px;">
          <div>Mengetahui,</div>
          <div>Kepala ${escapeHtml(meta.namaSekolah)}</div>
          <div style="height: 64px;"></div>
          <div style="font-weight: 700; text-decoration: underline;">${escapeHtml(meta.kepalaSekolah || '........................................')}</div>
          <div>NIP. ${escapeHtml(meta.nipKepalaSekolah && meta.nipKepalaSekolah !== '-' ? meta.nipKepalaSekolah : '..............................')}</div>
        </td>
        <td style="width: 50%; vertical-align: top; padding: 8px; padding-left: 48px;">
          <div>Karangpucung, ${escapeHtml(todayFormatted)}</div>
          <div>Guru PAI dan Budi Pekerti</div>
          <div style="height: 64px;"></div>
          <div style="font-weight: 700; text-decoration: underline;">${escapeHtml(meta.namaGuru || '........................................')}</div>
          <div>NIP/NUPTK. ${escapeHtml(meta.nipGuru && meta.nipGuru !== '-' ? meta.nipGuru : '..............................')}</div>
        </td>
      </tr>
    </table>
  </div>`;
}

export function buildTableHtmlForRecords(fields: FieldDef[], rows: Record<string, any>[]): string {
  const cols = fields.filter((f) => f.type !== 'image').slice(0, 7);
  const head = cols
    .map((c) => `<th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; text-align: left; font-size: 9.5pt;">${escapeHtml(c.label)}</th>`)
    .join('');
  const body = rows
    .map(
      (r, i) => `<tr>
        <td style="border: 1px solid #475569; padding: 6px 8px; text-align: center; font-size: 9.5pt;">${i + 1}</td>
        ${cols
          .map((c) => `<td style="border: 1px solid #475569; padding: 6px 8px; vertical-align: top; font-size: 9.5pt;">${escapeHtml(r[c.key] ?? '-')}</td>`)
          .join('')}
      </tr>`
    )
    .join('');

  return `<table style="width: 100%; border-collapse: collapse; margin-top: 8px;">
    <thead>
      <tr>
        <th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; width: 34px; text-align: center; font-size: 9.5pt;">No</th>
        ${head}
      </tr>
    </thead>
    <tbody>${body || `<tr><td colspan="${cols.length + 1}" style="border:1px solid #475569; padding:12px; text-align:center;">Belum ada data</td></tr>`}</tbody>
  </table>`;
}

export function buildDetailHtmlForRecord(title: string, fields: FieldDef[], record: Record<string, any>): string {
  const rows = fields
    .filter((f) => f.type !== 'image')
    .map(
      (f) => `<tr>
        <td style="border: 1px solid #cbd5e1; padding: 7px 10px; width: 32%; background: #f8fafc; font-weight: 600; vertical-align: top; font-size: 10pt;">${escapeHtml(f.label)}</td>
        <td style="border: 1px solid #cbd5e1; padding: 7px 10px; vertical-align: top; font-size: 10pt; white-space: pre-wrap;">${escapeHtml(record[f.key] ?? '-')}</td>
      </tr>`
    )
    .join('');

  const photoHtml =
    record?.foto_data_url && String(record.foto_data_url).startsWith('data:image/')
      ? `<div style="margin-top: 14px; text-align: center; page-break-inside: avoid;">
          <div style="font-weight: 600; font-size: 10pt; margin-bottom: 6px;">Lampiran Foto Dokumentasi</div>
          <img src="${escapeHtml(record.foto_data_url)}" alt="Foto Dokumentasi" style="max-width: 100%; max-height: 260px; border: 1px solid #cbd5e1; border-radius: 4px; object-fit: contain;" />
        </div>`
      : '';

  return `<div style="margin-top: 8px;">
    <div style="font-weight: 700; margin-bottom: 6px; font-size: 11pt;">Rincian ${escapeHtml(title)}</div>
    <table style="width: 100%; border-collapse: collapse;">${rows}</table>
    ${photoHtml}
  </div>`;
}

export async function printOfficialDocument(title: string, bodyHtml: string, meta: OfficialDocMeta): Promise<void> {
  await ensureSchoolLogoPreloaded();
  const fullHtml = buildOfficialHtmlDocument(title, bodyHtml, meta);
  const printDocumentHtml = `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <style>
      @page { size: A4; margin: 14mm 15mm; }
      body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        color: #0f172a;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      table { page-break-inside: auto; }
      tr { page-break-inside: avoid; page-break-after: auto; }
      thead { display: table-header-group; }
    </style>
  </head>
  <body>${fullHtml}</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  doc.open();
  doc.write(printDocumentHtml);
  doc.close();

  await new Promise<void>((resolve) => {
    const images = Array.from(doc.images || []);
    if (images.length === 0 || images.every((img) => img.complete)) {
      window.setTimeout(resolve, 120);
      return;
    }
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        window.setTimeout(resolve, 80);
      }
    };
    images.forEach((img) => {
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
    window.setTimeout(done, 1500);
  });

  iframe.contentWindow.focus();
  iframe.contentWindow.print();

  window.setTimeout(() => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }, 60000);
}

// --- Native DOCX Export Engine (Word, Google Docs, LibreOffice compatible) ---

const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const NO_CELL_BORDERS = {
  top: NO_BORDER,
  bottom: NO_BORDER,
  left: NO_BORDER,
  right: NO_BORDER,
};

function dataUrlToUint8Array(dataUrl: string): { bytes: Uint8Array; type: 'jpg' | 'png' } | null {
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|gif);base64,(.+)$/i);
  if (!match) return null;
  const rawType = match[1].toLowerCase();
  const type: 'jpg' | 'png' = rawType === 'png' ? 'png' : 'jpg';
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, type };
}

interface InlineRunStyle {
  bold?: boolean;
  italics?: boolean;
  underline?: boolean;
  code?: boolean;
  sizeHalfPt?: number;
  color?: string;
}

function collectInlineRuns(node: Node, inherited: InlineRunStyle = {}): TextRun[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const rawText = node.textContent || '';
    if (!rawText.trim() && !rawText.includes(' ')) return [];
    const lines = rawText.split(/\r?\n/);
    const runs: TextRun[] = [];
    lines.forEach((line, idx) => {
      const normalized = line.replace(/[ \t]+/g, ' ');
      if (normalized) {
        runs.push(
          new TextRun({
            text: normalized,
            bold: inherited.bold,
            italics: inherited.italics,
            underline: inherited.underline ? {} : undefined,
            font: inherited.code ? 'Courier New' : 'Times New Roman',
            size: inherited.sizeHalfPt ?? 21,
            color: inherited.color || '0F172A',
          })
        );
      }
      if (idx < lines.length - 1) {
        runs.push(new TextRun({ break: 1 }));
      }
    });
    return runs;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') {
    return [new TextRun({ break: 1 })];
  }

  const nextStyle: InlineRunStyle = { ...inherited };
  if (tag === 'strong' || tag === 'b') nextStyle.bold = true;
  if (tag === 'em' || tag === 'i') nextStyle.italics = true;
  if (tag === 'u') nextStyle.underline = true;
  if (tag === 'code') nextStyle.code = true;

  const styleAttr = el.getAttribute('style') || '';
  if (/font-weight\s*:\s*(700|bold|600)/i.test(styleAttr)) nextStyle.bold = true;
  if (/font-style\s*:\s*italic/i.test(styleAttr)) nextStyle.italics = true;

  const runs: TextRun[] = [];
  for (const child of Array.from(el.childNodes)) {
    runs.push(...collectInlineRuns(child, nextStyle));
  }
  return runs;
}

function parseTableElementToDocx(tableEl: HTMLTableElement): Table {
  const rows: TableRow[] = [];
  const trList = Array.from(tableEl.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tr'));

  for (const tr of trList) {
    const cellEls = Array.from(tr.children).filter((c) => {
      const t = c.tagName.toLowerCase();
      return t === 'th' || t === 'td';
    }) as HTMLElement[];

    if (cellEls.length === 0) continue;

    const docxCells = cellEls.map((cellEl) => {
      const isHeader = cellEl.tagName.toLowerCase() === 'th';
      const styleAttr = cellEl.getAttribute('style') || '';
      const isCentered = /text-align\s*:\s*center/i.test(styleAttr);
      const isGrayBg = isHeader || /background\s*:\s*#(e2e8f0|f8fafc)/i.test(styleAttr);
      const colSpan = Number(cellEl.getAttribute('colspan') || '1') || 1;
      const runs = collectInlineRuns(cellEl, {
        bold: isHeader || /font-weight\s*:\s*(700|bold|600)/i.test(styleAttr),
        sizeHalfPt: 19,
      });

      return new TableCell({
        columnSpan: colSpan > 1 ? colSpan : undefined,
        verticalAlign: isHeader ? VerticalAlign.CENTER : VerticalAlign.TOP,
        shading: isGrayBg
          ? {
              type: ShadingType.CLEAR,
              color: 'auto',
              fill: isHeader ? 'E2E8F0' : 'F8FAFC',
            }
          : undefined,
        margins: { top: 80, bottom: 80, left: 110, right: 110 },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: '475569' },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: '475569' },
          left: { style: BorderStyle.SINGLE, size: 4, color: '475569' },
          right: { style: BorderStyle.SINGLE, size: 4, color: '475569' },
        },
        children: [
          new Paragraph({
            alignment: isCentered ? AlignmentType.CENTER : AlignmentType.LEFT,
            spacing: { before: 0, after: 0, line: 260 },
            children: runs.length > 0 ? runs : [new TextRun({ text: ' ', size: 19, font: 'Times New Roman' })],
          }),
        ],
      });
    });

    rows.push(
      new TableRow({
        cantSplit: true,
        tableHeader: cellEls.every((c) => c.tagName.toLowerCase() === 'th'),
        children: docxCells,
      })
    );
  }

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.AUTOFIT,
    rows,
  });
}

function htmlToDocxBlocks(bodyHtml: string): Array<Paragraph | Table> {
  if (typeof DOMParser === 'undefined') {
    const plain = bodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return plain ? [new Paragraph({ children: [new TextRun({ text: plain, font: 'Times New Roman', size: 21 })] })] : [];
  }

  const doc = new DOMParser().parseFromString(`<div>${bodyHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild || doc.body;
  const blocks: Array<Paragraph | Table> = [];

  function processElement(el: HTMLElement, indentLeft = 0) {
    const tag = el.tagName.toLowerCase();
    const styleAttr = el.getAttribute('style') || '';
    const extraIndent = /margin-left\s*:\s*\d+px/i.test(styleAttr) ? 320 : 0;
    const effectiveIndent = indentLeft + extraIndent;

    if (tag === 'table') {
      blocks.push(parseTableElementToDocx(el as HTMLTableElement));
      blocks.push(new Paragraph({ spacing: { before: 0, after: 100 }, children: [] }));
      return;
    }

    if (tag === 'hr') {
      blocks.push(
        new Paragraph({
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' } },
          spacing: { before: 80, after: 120 },
          children: [],
        })
      );
      return;
    }

    if (tag === 'img') {
      const src = el.getAttribute('src') || '';
      const payload = dataUrlToUint8Array(src);
      if (payload) {
        blocks.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 100, after: 120 },
            children: [
              new ImageRun({
                data: payload.bytes,
                type: payload.type,
                transformation: { width: 320, height: 220 },
              }),
            ],
          })
        );
      }
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li') as HTMLElement[];
      items.forEach((li, idx) => {
        const prefix = tag === 'ol' ? `${idx + 1}. ` : '• ';
        const runs = collectInlineRuns(li, { sizeHalfPt: 21 });
        blocks.push(
          new Paragraph({
            indent: { left: 360 + effectiveIndent, hanging: 200 },
            spacing: { before: 20, after: 60, line: 280 },
            children: [
              new TextRun({ text: prefix, bold: tag === 'ol', font: 'Times New Roman', size: 21 }),
              ...runs,
            ],
          })
        );
      });
      return;
    }

    if (tag === 'div') {
      const hasBlockChildren = Array.from(el.children).some((c) =>
        ['div', 'p', 'table', 'ul', 'ol', 'hr', 'img'].includes(c.tagName.toLowerCase())
      );
      if (hasBlockChildren) {
        for (const child of Array.from(el.children)) {
          processElement(child as HTMLElement, effectiveIndent);
        }
        return;
      }
    }

    const isHeading =
      /^h[1-4]$/.test(tag) ||
      /font-size\s*:\s*(11|11\.5|12|13|14)\s*pt/i.test(styleAttr) ||
      /border-bottom/i.test(styleAttr);
    const isCenter = /text-align\s*:\s*center/i.test(styleAttr);
    const isJustify = /text-align\s*:\s*justify/i.test(styleAttr);
    const isQuote = /background\s*:\s*#f8fafc/i.test(styleAttr);
    const sizeMatch = styleAttr.match(/font-size\s*:\s*(\d+(?:\.\d+)?)pt/i);
    const sizeHalfPt = sizeMatch ? Math.round(Number(sizeMatch[1]) * 2) : isHeading ? 24 : 21;

    const runs = collectInlineRuns(el, {
      bold: isHeading || /font-weight\s*:\s*(700|bold|600)/i.test(styleAttr),
      italics: isQuote || /font-style\s*:\s*italic/i.test(styleAttr),
      sizeHalfPt,
      color: /color\s*:\s*#0f294a/i.test(styleAttr) ? '0F294A' : '0F172A',
    });

    if (runs.length > 0) {
      blocks.push(
        new Paragraph({
          alignment: isCenter
            ? AlignmentType.CENTER
            : isJustify
            ? AlignmentType.JUSTIFIED
            : AlignmentType.LEFT,
          indent: effectiveIndent > 0 ? { left: effectiveIndent } : undefined,
          shading: isQuote ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' } : undefined,
          border: isHeading && /border-bottom/i.test(styleAttr)
            ? { bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' } }
            : undefined,
          spacing: { before: isHeading ? 160 : 40, after: isHeading ? 80 : 100, line: 280 },
          children: runs,
        })
      );
    }
  }

  for (const child of Array.from(root.children)) {
    processElement(child as HTMLElement);
  }
  return blocks;
}

export async function downloadWordFile(filename: string, title: string, bodyHtml: string, meta: OfficialDocMeta) {
  const logoBytes = await getSchoolLogoBytes();
  const todayFormatted = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  // 3-column Kop Sekolah table with thick-thin official bottom border
  const kopTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    columnWidths: [1400, 7400, 1400],
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 1400, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            borders: NO_CELL_BORDERS,
            margins: { top: 20, bottom: 120, left: 40, right: 80 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0 },
                children: logoBytes
                  ? [
                      new ImageRun({
                        data: logoBytes,
                        type: 'jpg',
                        transformation: { width: 68, height: 66 },
                      }),
                    ]
                  : [],
              }),
            ],
          }),
          new TableCell({
            width: { size: 7400, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            borders: NO_CELL_BORDERS,
            margins: { top: 20, bottom: 120, left: 60, right: 60 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
                children: [
                  new TextRun({
                    text: 'PEMERINTAH PROVINSI JAWA TENGAH',
                    bold: true,
                    font: 'Times New Roman',
                    size: 22,
                    color: '0F172A',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
                children: [
                  new TextRun({
                    text: 'DINAS PENDIDIKAN DAN KEBUDAYAAN',
                    bold: true,
                    font: 'Times New Roman',
                    size: 22,
                    color: '0F172A',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 30 },
                children: [
                  new TextRun({
                    text: meta.namaSekolah.toUpperCase(),
                    bold: true,
                    font: 'Times New Roman',
                    size: 29,
                    color: '0F294A',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: `${meta.alamatSekolah} · NPSN: ${meta.npsn}`,
                    font: 'Times New Roman',
                    size: 19,
                    color: '334155',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: 1400, type: WidthType.DXA },
            borders: NO_CELL_BORDERS,
            children: [new Paragraph({ children: [] })],
          }),
        ],
      }),
      // Double line separator under Kop Sekolah
      new TableRow({
        children: [
          new TableCell({
            columnSpan: 3,
            borders: {
              top: { style: BorderStyle.THICK_THIN_SMALL_GAP, size: 18, color: '0F294A' },
              bottom: NO_BORDER,
              left: NO_BORDER,
              right: NO_BORDER,
            },
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            children: [new Paragraph({ spacing: { before: 0, after: 60 }, children: [] })],
          }),
        ],
      }),
    ],
  });

  const makeMetaCell = (text: string, widthDxa: number) =>
    new TableCell({
      width: { size: widthDxa, type: WidthType.DXA },
      borders: NO_CELL_BORDERS,
      margins: { top: 30, bottom: 30, left: 60, right: 60 },
      children: [
        new Paragraph({
          spacing: { before: 0, after: 0 },
          children: [new TextRun({ text, font: 'Times New Roman', size: 21, color: '0F172A' })],
        }),
      ],
    });

  const metaTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    columnWidths: [2200, 2900, 2200, 2900],
    rows: [
      new TableRow({
        children: [
          makeMetaCell('Satuan Pendidikan', 2200),
          makeMetaCell(`: ${meta.namaSekolah}`, 2900),
          makeMetaCell('Tahun Pelajaran', 2200),
          makeMetaCell(`: ${meta.tahunPelajaran}`, 2900),
        ],
      }),
      new TableRow({
        children: [
          makeMetaCell('Guru Mata Pelajaran', 2200),
          makeMetaCell(`: ${meta.namaGuru}`, 2900),
          makeMetaCell('Semester', 2200),
          makeMetaCell(`: ${meta.semester}`, 2900),
        ],
      }),
      new TableRow({
        children: [
          makeMetaCell('NIP / NUPTK', 2200),
          makeMetaCell(`: ${meta.nipGuru}`, 2900),
          makeMetaCell('Tanggal Cetak', 2200),
          makeMetaCell(`: ${todayFormatted}`, 2900),
        ],
      }),
    ],
  });

  const signatureTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    columnWidths: [5100, 5100],
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 5100, type: WidthType.DXA },
            borders: NO_CELL_BORDERS,
            margins: { top: 200, bottom: 40, left: 80, right: 80 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 20 },
                children: [new TextRun({ text: 'Mengetahui,', font: 'Times New Roman', size: 21 })],
              }),
              new Paragraph({
                spacing: { before: 0, after: 720 },
                children: [new TextRun({ text: `Kepala ${meta.namaSekolah}`, font: 'Times New Roman', size: 21 })],
              }),
              new Paragraph({
                spacing: { before: 0, after: 20 },
                children: [
                  new TextRun({
                    text: meta.kepalaSekolah || '........................................',
                    bold: true,
                    underline: {},
                    font: 'Times New Roman',
                    size: 21,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: `NIP. ${meta.nipKepalaSekolah && meta.nipKepalaSekolah !== '-' ? meta.nipKepalaSekolah : '..............................'}`,
                    font: 'Times New Roman',
                    size: 21,
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: 5100, type: WidthType.DXA },
            borders: NO_CELL_BORDERS,
            margins: { top: 200, bottom: 40, left: 400, right: 40 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 20 },
                children: [new TextRun({ text: `Karangpucung, ${todayFormatted}`, font: 'Times New Roman', size: 21 })],
              }),
              new Paragraph({
                spacing: { before: 0, after: 720 },
                children: [new TextRun({ text: 'Guru PAI dan Budi Pekerti', font: 'Times New Roman', size: 21 })],
              }),
              new Paragraph({
                spacing: { before: 0, after: 20 },
                children: [
                  new TextRun({
                    text: meta.namaGuru || '........................................',
                    bold: true,
                    underline: {},
                    font: 'Times New Roman',
                    size: 21,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: `NIP/NUPTK. ${meta.nipGuru && meta.nipGuru !== '-' ? meta.nipGuru : '..............................'}`,
                    font: 'Times New Roman',
                    size: 21,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const bodyBlocks = htmlToDocxBlocks(bodyHtml);

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              width: 11906,
              height: 16838,
            },
            margin: {
              top: 794,
              right: 850,
              bottom: 794,
              left: 850,
            },
          },
        },
        children: [
          kopTable,
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 40 },
            children: [
              new TextRun({
                text: title.toUpperCase(),
                bold: true,
                font: 'Times New Roman',
                size: 26,
                color: '0F294A',
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 180 },
            children: [
              new TextRun({
                text: 'Mata Pelajaran: Pendidikan Agama Islam dan Budi Pekerti · Kurikulum Merdeka',
                font: 'Times New Roman',
                size: 21,
                color: '334155',
              }),
            ],
          }),
          metaTable,
          new Paragraph({ spacing: { before: 0, after: 140 }, children: [] }),
          ...bodyBlocks,
          new Paragraph({ spacing: { before: 160, after: 0 }, children: [] }),
          signatureTable,
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const cleanName = filename.replace(/\.docx?$/i, '');
  triggerBlobDownload(`${cleanName}.docx`, blob);
}

export function downloadTextOrCodeFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  triggerBlobDownload(filename, new Blob([content], { type: mime }));
}

const INTERNAL_BACKUP_META_KEYS = new Set([
  'id',
  'sheet',
  'owner_id',
  'ownerId',
  'owner_name',
  'ownerName',
  'created_at',
  'createdAt',
  'updated_at',
  'updatedAt',
]);

function formatBackupCellValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function sanitizeBackupSheetsMap(sheets: Record<string, any[]>): Record<string, any[]> {
  const sanitized: Record<string, any[]> = {};
  for (const [sheetName, rows] of Object.entries(sheets || {})) {
    sanitized[sheetName] = (Array.isArray(rows) ? rows : []).map((row) => {
      if (!row || typeof row !== 'object') return row;
      const clean: Record<string, any> = {};
      for (const [key, val] of Object.entries(row)) {
        if (key === 'passwordHash') continue;
        clean[key] = val;
      }
      return clean;
    });
  }
  return sanitized;
}

export function exportBackupJsonFile(
  payload: {
    exportedAt: string;
    app: string;
    backupScope?: string;
    totalRecords?: number;
    owner?: {
      id: string;
      nama: string;
      email?: string;
      role: string;
    };
    waliKelas?: any[];
    sheets: Record<string, any[]>;
  },
  filename?: string
) {
  const targetName =
    filename || `Backup_Data_PAI_SMKN_Karangpucung_${new Date().toISOString().slice(0, 10)}.json`;
  const cleanPayload = {
    ...payload,
    sheets: sanitizeBackupSheetsMap(payload.sheets),
  };
  downloadTextOrCodeFile(targetName, JSON.stringify(cleanPayload, null, 2), 'application/json;charset=utf-8');
}

export function exportSingleBackupSheetToCsv(sheetName: string, rows: any[], filename?: string) {
  const cleanRows = (Array.isArray(rows) ? rows : []).map((row) => {
    const clean: Record<string, string> = {};
    if (row && typeof row === 'object') {
      for (const [k, v] of Object.entries(row)) {
        if (k === 'passwordHash' || k === 'foto_data_url') continue;
        clean[k] = formatBackupCellValue(v);
      }
    }
    return clean;
  });

  const dynamicKeys: string[] = [];
  const seen = new Set<string>();
  for (const r of cleanRows) {
    for (const k of Object.keys(r)) {
      if (!seen.has(k)) {
        seen.add(k);
        dynamicKeys.push(k);
      }
    }
  }

  const headers = dynamicKeys.length > 0 ? ['No', ...dynamicKeys] : ['No', 'Modul', 'Keterangan'];
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines =
    cleanRows.length > 0
      ? cleanRows.map((r, idx) => [idx + 1, ...dynamicKeys.map((k) => r[k] ?? '')].map(escapeCsvCell).join(','))
      : [[1, sheetName, 'Belum ada data'].map(escapeCsvCell).join(',')];

  const csvContent = [headerLine, ...dataLines].join('\r\n');
  const targetName =
    filename || `Backup_${sheetName}_PAI_${new Date().toISOString().slice(0, 10)}.csv`;
  triggerBlobDownload(
    targetName.endsWith('.csv') ? targetName : `${targetName}.csv`,
    new Blob(['\uFEFF', csvContent], { type: 'text/csv;charset=utf-8;' })
  );
}

export function exportBackupSheetsToCsv(sheets: Record<string, any[]>, filename?: string) {
  const entries = Object.entries(sheets || {});
  const dynamicKeys: string[] = [];
  const seenKeys = new Set<string>();

  const flatRows: Array<{
    modul: string;
    id: string;
    pemilik: string;
    createdAt: string;
    updatedAt: string;
    fields: Record<string, string>;
  }> = [];

  for (const [sheetName, rows] of entries) {
    for (const raw of Array.isArray(rows) ? rows : []) {
      if (!raw || typeof raw !== 'object') continue;
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (k === 'passwordHash' || k === 'foto_data_url' || INTERNAL_BACKUP_META_KEYS.has(k)) continue;
        fields[k] = formatBackupCellValue(v);
        if (!seenKeys.has(k)) {
          seenKeys.add(k);
          dynamicKeys.push(k);
        }
      }
      flatRows.push({
        modul: sheetName,
        id: String(raw.id || ''),
        pemilik: String(raw.owner_name || raw.ownerName || raw.nama_lengkap || ''),
        createdAt: String(raw.created_at || raw.createdAt || ''),
        updatedAt: String(raw.updated_at || raw.updatedAt || ''),
        fields,
      });
    }
  }

  const baseHeaders = ['No', 'Modul', 'ID', 'Pemilik', 'Tanggal_Dibuat', 'Tanggal_Diubah'];
  const headers = [...baseHeaders, ...dynamicKeys];
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines =
    flatRows.length > 0
      ? flatRows.map((row, idx) =>
          [
            idx + 1,
            row.modul,
            row.id,
            row.pemilik,
            row.createdAt,
            row.updatedAt,
            ...dynamicKeys.map((k) => row.fields[k] ?? ''),
          ]
            .map(escapeCsvCell)
            .join(',')
        )
      : [
          [1, entries.map(([s]) => s).join(', ') || '-', '-', '-', '-', '-', ...dynamicKeys.map(() => '')]
            .map(escapeCsvCell)
            .join(','),
        ];

  const csvContent = [headerLine, ...dataLines].join('\r\n');
  const targetName =
    filename || `Backup_Data_Krusial_PAI_SMKN_Karangpucung_${new Date().toISOString().slice(0, 10)}.csv`;
  triggerBlobDownload(
    targetName.endsWith('.csv') ? targetName : `${targetName}.csv`,
    new Blob(['\uFEFF', csvContent], { type: 'text/csv;charset=utf-8;' })
  );
}

export interface CbtRekapExportRow {
  nama_siswa: string;
  kelas: string;
  nama_ujian?: string;
  benar_total: string;
  nilai_skor: number | string;
  predikat?: string;
  ketuntasan?: string;
  pelanggaran_count: number;
  status_label: string;
  selesai_label: string;
}

export interface CbtRekapExportOptions {
  filename: string;
  examTitle: string;
  scheduleLabel: string;
  kelasLabel: string;
  totalPeserta: number;
  selesaiCount: number;
  rataRata: number;
  nilaiTertinggi: number;
  nilaiTerendah: number;
  kkm?: number;
  tuntasCount?: number;
  showExamColumn?: boolean;
  rows: CbtRekapExportRow[];
  meta: OfficialDocMeta;
}

export function buildCbtRekapHtml(options: CbtRekapExportOptions): string {
  const {
    examTitle,
    scheduleLabel,
    kelasLabel,
    totalPeserta,
    selesaiCount,
    rataRata,
    nilaiTertinggi,
    nilaiTerendah,
    kkm,
    tuntasCount,
    showExamColumn,
    rows,
  } = options;

  const includeExamCol = Boolean(showExamColumn);
  const includeGradeCols = typeof kkm === 'number';
  const totalCols = 8 + (includeExamCol ? 1 : 0) + (includeGradeCols ? 2 : 0);

  const summaryTable = `
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 9.5pt;">
      <tbody>
        <tr>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px; background: #f8fafc; font-weight: 600; width: 20%;">Nama Ujian</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px; width: 30%;">${escapeHtml(examTitle)}</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px; background: #f8fafc; font-weight: 600; width: 20%;">Filter Kelas</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px; width: 30%;">${escapeHtml(kelasLabel)}</td>
        </tr>
        <tr>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px; background: #f8fafc; font-weight: 600;">Jadwal Ujian</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px;">${escapeHtml(scheduleLabel)}</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px; background: #f8fafc; font-weight: 600;">Jumlah Peserta</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px;">${totalPeserta} siswa (${selesaiCount} selesai)</td>
        </tr>
        <tr>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px; background: #f8fafc; font-weight: 600;">Rata-Rata Nilai</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px;"><strong>${rataRata}</strong>${
            includeGradeCols
              ? ` · KKM: <strong>${kkm}</strong> (Tuntas: <strong>${tuntasCount ?? 0}</strong>/${selesaiCount})`
              : ''
          }</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px; background: #f8fafc; font-weight: 600;">Rentang Nilai</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px 10px;">Tertinggi: <strong>${nilaiTertinggi}</strong> · Terendah: <strong>${nilaiTerendah}</strong></td>
        </tr>
      </tbody>
    </table>
  `;

  const bodyRows = rows
    .map(
      (r, idx) => `<tr>
        <td style="border: 1px solid #475569; padding: 6px 8px; text-align: center; font-size: 9pt;">${idx + 1}</td>
        <td style="border: 1px solid #475569; padding: 6px 8px; font-weight: 600; font-size: 9pt;">${escapeHtml(r.nama_siswa)}</td>
        <td style="border: 1px solid #475569; padding: 6px 8px; text-align: center; font-size: 9pt;">${escapeHtml(r.kelas)}</td>
        ${includeExamCol ? `<td style="border: 1px solid #475569; padding: 6px 8px; font-size: 9pt;">${escapeHtml(r.nama_ujian || '-')}</td>` : ''}
        <td style="border: 1px solid #475569; padding: 6px 8px; text-align: center; font-size: 9pt;">${escapeHtml(r.benar_total)}</td>
        <td style="border: 1px solid #475569; padding: 6px 8px; text-align: center; font-weight: 700; font-size: 9pt;">${escapeHtml(r.nilai_skor)}</td>
        ${includeGradeCols ? `<td style="border: 1px solid #475569; padding: 6px 8px; text-align: center; font-size: 9pt;">${escapeHtml(r.predikat || '-')}</td>` : ''}
        ${includeGradeCols ? `<td style="border: 1px solid #475569; padding: 6px 8px; text-align: center; font-size: 9pt;">${escapeHtml(r.ketuntasan || '-')}</td>` : ''}
        <td style="border: 1px solid #475569; padding: 6px 8px; text-align: center; font-size: 9pt;">${escapeHtml(r.pelanggaran_count)}</td>
        <td style="border: 1px solid #475569; padding: 6px 8px; text-align: center; font-size: 9pt;">${escapeHtml(r.status_label)}</td>
        <td style="border: 1px solid #475569; padding: 6px 8px; font-size: 8.5pt;">${escapeHtml(r.selesai_label)}</td>
      </tr>`
    )
    .join('');

  return `${summaryTable}
    <table style="width: 100%; border-collapse: collapse; margin-top: 6px;">
      <thead>
        <tr>
          <th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; width: 32px; text-align: center; font-size: 9pt;">No</th>
          <th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; text-align: left; font-size: 9pt;">Nama Siswa</th>
          <th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; text-align: center; font-size: 9pt;">Kelas</th>
          ${includeExamCol ? '<th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; text-align: left; font-size: 9pt;">Ujian CBT</th>' : ''}
          <th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; text-align: center; font-size: 9pt;">Benar / PG</th>
          <th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; text-align: center; font-size: 9pt;">Nilai</th>
          ${includeGradeCols ? '<th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; text-align: center; font-size: 9pt;">Predikat</th>' : ''}
          ${includeGradeCols ? '<th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; text-align: center; font-size: 9pt;">Ketuntasan</th>' : ''}
          <th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; text-align: center; font-size: 9pt;">Pelanggaran</th>
          <th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; text-align: center; font-size: 9pt;">Status</th>
          <th style="border: 1px solid #334155; padding: 6px 8px; background: #e2e8f0; text-align: left; font-size: 9pt;">Waktu Selesai</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || `<tr><td colspan="${totalCols}" style="border:1px solid #475569; padding:12px; text-align:center;">Belum ada data nilai peserta ujian</td></tr>`}
      </tbody>
    </table>`;
}

export async function exportCbtRekapToExcel(options: CbtRekapExportOptions): Promise<void> {
  const {
    filename,
    examTitle,
    scheduleLabel,
    kelasLabel,
    totalPeserta,
    selesaiCount,
    rataRata,
    nilaiTertinggi,
    nilaiTerendah,
    kkm,
    tuntasCount,
    showExamColumn,
    rows,
    meta,
  } = options;

  const includeExamCol = Boolean(showExamColumn);
  const includeGradeCols = typeof kkm === 'number';
  const logoBytes = await getSchoolLogoBytes();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Rekap Nilai CBT');

  const columnWidths: Array<{ width: number }> = [
    { width: 6 },
    { width: 28 },
    { width: 14 },
  ];
  if (includeExamCol) columnWidths.push({ width: 28 });
  columnWidths.push({ width: 15 }, { width: 11 });
  if (includeGradeCols) columnWidths.push({ width: 18 }, { width: 16 });
  columnWidths.push({ width: 13 }, { width: 21 }, { width: 22 });

  const totalCols = columnWidths.length;
  ws.columns = columnWidths;

  applyExcelKopAndMeta(
    wb,
    ws,
    totalCols,
    `REKAP NILAI UJIAN CBT - ${examTitle.toUpperCase()}`,
    `Tahun Pelajaran: ${meta.tahunPelajaran} · Semester: ${meta.semester} · Guru PAI: ${meta.namaGuru} (NIP/NUPTK: ${meta.nipGuru})`,
    meta,
    logoBytes
  );

  const infoRow1 = ws.addRow([
    'Jadwal',
    scheduleLabel,
    'Kelas',
    kelasLabel,
    'Peserta',
    `${selesaiCount}/${totalPeserta} Selesai`,
    'Rata-Rata',
    rataRata,
  ]);
  const infoRow2 = ws.addRow([
    'Nilai Tertinggi',
    nilaiTertinggi,
    'Nilai Terendah',
    nilaiTerendah,
    includeGradeCols ? 'KKM' : '',
    includeGradeCols ? kkm : '',
    includeGradeCols ? 'Tuntas KKM' : '',
    includeGradeCols ? `${tuntasCount ?? 0} dari ${selesaiCount}` : '',
  ]);
  [infoRow1, infoRow2].forEach((row) => {
    row.height = 20;
    row.eachCell((cell, colIdx) => {
      const isLabel = colIdx % 2 === 1;
      cell.font = { name: 'Calibri', size: 10, bold: isLabel, color: { argb: 'FF0F172A' } };
      cell.fill = isLabel
        ? { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }
        : { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    });
  });

  ws.addRow([]);

  const headers: string[] = ['No', 'Nama Siswa', 'Kelas'];
  if (includeExamCol) headers.push('Ujian CBT');
  headers.push('Benar / Total PG', 'Nilai');
  if (includeGradeCols) headers.push('Predikat', 'Ketuntasan');
  headers.push('Pelanggaran', 'Status', 'Waktu Selesai');

  const nilaiColNum = headers.indexOf('Nilai') + 1;
  const namaUjianColNum = includeExamCol ? headers.indexOf('Ujian CBT') + 1 : -1;
  const selesaiColNum = headers.indexOf('Waktu Selesai') + 1;

  const headerRow = ws.addRow(headers);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14532D' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF14532D' } },
      bottom: { style: 'thin', color: { argb: 'FF14532D' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });

  rows.forEach((r, idx) => {
    const rowVals: Array<string | number> = [idx + 1, r.nama_siswa, r.kelas];
    if (includeExamCol) rowVals.push(r.nama_ujian || '-');
    rowVals.push(r.benar_total, r.nilai_skor);
    if (includeGradeCols) rowVals.push(r.predikat || '-', r.ketuntasan || '-');
    rowVals.push(r.pelanggaran_count, r.status_label, r.selesai_label);

    const dataRow = ws.addRow(rowVals);
    dataRow.eachCell((cell, colNumber) => {
      cell.font = {
        name: 'Calibri',
        size: 10,
        bold: colNumber === nilaiColNum,
        color: { argb: colNumber === nilaiColNum ? 'FF14532D' : 'FF0F172A' },
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal:
          colNumber === 2 || colNumber === namaUjianColNum || colNumber === selesaiColNum ? 'left' : 'center',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });
  });

  appendExcelSignatureBlock(ws, totalCols, meta);
  await saveWorkbookAsXlsx(wb, filename);
}

export async function exportCbtRekapToPdf(options: CbtRekapExportOptions): Promise<void> {
  const {
    filename,
    examTitle,
    scheduleLabel,
    kelasLabel,
    totalPeserta,
    selesaiCount,
    rataRata,
    nilaiTertinggi,
    nilaiTerendah,
    kkm,
    tuntasCount,
    showExamColumn,
    rows,
    meta,
  } = options;

  const includeExamCol = Boolean(showExamColumn);
  const includeGradeCols = typeof kkm === 'number';
  const useLandscape = includeExamCol || includeGradeCols;

  const logoDataUrl = await ensureSchoolLogoPreloaded();
  const pdf = new jsPDF({ orientation: useLandscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const marginX = 14;

  // Kop Sekolah Header
  if (logoDataUrl && logoDataUrl.startsWith('data:image/')) {
    try {
      const fmt = logoDataUrl.includes('image/png') ? 'PNG' : 'JPEG';
      pdf.addImage(logoDataUrl, fmt, marginX, 11, 20, 20);
    } catch {
      // Skip logo if unsupported format
    }
  }

  pdf.setTextColor(15, 23, 42);
  pdf.setFont('times', 'bold');
  pdf.setFontSize(10.5);
  pdf.text('PEMERINTAH PROVINSI JAWA TENGAH', pageWidth / 2, 15, { align: 'center' });
  pdf.text('DINAS PENDIDIKAN DAN KEBUDAYAAN', pageWidth / 2, 20, { align: 'center' });
  pdf.setFontSize(13.5);
  pdf.setTextColor(20, 83, 45);
  pdf.text(meta.namaSekolah.toUpperCase(), pageWidth / 2, 26, { align: 'center' });
  pdf.setFont('times', 'normal');
  pdf.setFontSize(8.8);
  pdf.setTextColor(51, 65, 85);
  pdf.text(`${meta.alamatSekolah} · NPSN: ${meta.npsn}`, pageWidth / 2, 31, { align: 'center' });

  // Double divider under Kop Sekolah
  pdf.setDrawColor(20, 83, 45);
  pdf.setLineWidth(0.9);
  pdf.line(marginX, 34.5, pageWidth - marginX, 34.5);
  pdf.setLineWidth(0.3);
  pdf.line(marginX, 35.8, pageWidth - marginX, 35.8);

  // Document Title
  pdf.setFont('times', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(20, 83, 45);
  pdf.text('REKAPITULASI NILAI UJIAN ONLINE (CBT) SISWA', pageWidth / 2, 43, { align: 'center' });
  pdf.setFont('times', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(30, 41, 59);
  pdf.text(examTitle, pageWidth / 2, 48.5, { align: 'center' });

  const infoContentW = pageWidth - marginX * 2;
  const labelW = useLandscape ? 42 : 35;
  const valW = (infoContentW - labelW * 2) / 2;

  // Exam Info Summary Box
  autoTable(pdf, {
    startY: 53,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 8.8,
      cellPadding: 2.2,
      lineColor: [203, 227, 208],
      lineWidth: 0.2,
      textColor: [15, 23, 42],
    },
    body: [
      ['Tahun Pelajaran / Sem.', `${meta.tahunPelajaran} (${meta.semester})`, 'Filter Kelas', kelasLabel],
      ['Jadwal Pelaksanaan', scheduleLabel, 'Peserta Selesai', `${selesaiCount} dari ${totalPeserta} siswa`],
      [
        'Guru Mapel PAI',
        meta.namaGuru,
        'Statistik & Ketuntasan',
        includeGradeCols
          ? `Rata-rata: ${rataRata} · Max: ${nilaiTertinggi} · Min: ${nilaiTerendah} · KKM ${kkm} (Tuntas: ${tuntasCount ?? 0})`
          : `Rata-rata: ${rataRata} · Max: ${nilaiTertinggi} · Min: ${nilaiTerendah}`,
      ],
    ],
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [243, 250, 244], cellWidth: labelW },
      1: { cellWidth: valW },
      2: { fontStyle: 'bold', fillColor: [243, 250, 244], cellWidth: labelW },
      3: { cellWidth: valW },
    },
  });

  const infoEndY = (pdf as any).lastAutoTable?.finalY ? (pdf as any).lastAutoTable.finalY + 5 : 78;

  const headCols: string[] = ['No', 'Nama Siswa', 'Kelas'];
  if (includeExamCol) headCols.push('Ujian CBT');
  headCols.push('Benar/PG', 'Nilai');
  if (includeGradeCols) headCols.push('Predikat', 'Ketuntasan');
  headCols.push('Pelanggaran', 'Status', 'Waktu Selesai');

  const bodyMatrix =
    rows.length > 0
      ? rows.map((r, idx) => {
          const line: string[] = [String(idx + 1), r.nama_siswa, r.kelas];
          if (includeExamCol) line.push(r.nama_ujian || '-');
          line.push(r.benar_total, String(r.nilai_skor));
          if (includeGradeCols) line.push(r.predikat || '-', r.ketuntasan || '-');
          line.push(String(r.pelanggaran_count), r.status_label, r.selesai_label);
          return line;
        })
      : [new Array(headCols.length).fill('-').map((v, i) => (i === 1 ? 'Belum ada peserta ujian' : v))];

  const colStyles: Record<number, any> = {};
  let ci = 0;
  colStyles[ci++] = { halign: 'center', cellWidth: 9 };
  colStyles[ci++] = { halign: 'left', fontStyle: 'bold', cellWidth: useLandscape ? 42 : 38 };
  colStyles[ci++] = { halign: 'center', cellWidth: 20 };
  if (includeExamCol) {
    colStyles[ci++] = { halign: 'left', cellWidth: 42 };
  }
  colStyles[ci++] = { halign: 'center', cellWidth: 18 };
  colStyles[ci++] = { halign: 'center', cellWidth: 13, fontStyle: 'bold' };
  if (includeGradeCols) {
    colStyles[ci++] = { halign: 'center', cellWidth: 26 };
    colStyles[ci++] = { halign: 'center', cellWidth: 24 };
  }
  colStyles[ci++] = { halign: 'center', cellWidth: 19 };
  colStyles[ci++] = { halign: 'center', cellWidth: 28 };
  colStyles[ci++] = { halign: 'left' };

  // Student Scores Table
  autoTable(pdf, {
    startY: infoEndY,
    margin: { left: marginX, right: marginX },
    head: [headCols],
    body: bodyMatrix,
    styles: {
      font: 'helvetica',
      fontSize: 8.3,
      cellPadding: 2.3,
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      textColor: [15, 23, 42],
      valign: 'middle',
    },
    headStyles: {
      fillColor: [20, 83, 45],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    alternateRowStyles: {
      fillColor: [247, 252, 248],
    },
    columnStyles: colStyles,
  });

  // Signature Block (add new page if near bottom)
  let signY = ((pdf as any).lastAutoTable?.finalY || infoEndY + 20) + 12;
  if (signY + 38 > pageHeight - 14) {
    pdf.addPage();
    signY = 24;
  }

  const todayFormatted = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const leftColX = marginX + 6;
  const rightColX = pageWidth / 2 + 16;

  pdf.setFont('times', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Mengetahui,', leftColX, signY);
  pdf.text(`Karangpucung, ${todayFormatted}`, rightColX, signY);
  pdf.text(`Kepala ${meta.namaSekolah}`, leftColX, signY + 5);
  pdf.text('Guru PAI dan Budi Pekerti', rightColX, signY + 5);

  const nameY = signY + 24;
  pdf.setFont('times', 'bold');
  const kepalaName = meta.kepalaSekolah || '........................................';
  const guruName = meta.namaGuru || '........................................';
  pdf.text(kepalaName, leftColX, nameY);
  pdf.text(guruName, rightColX, nameY);

  pdf.setFont('times', 'normal');
  pdf.text(
    `NIP. ${meta.nipKepalaSekolah && meta.nipKepalaSekolah !== '-' ? meta.nipKepalaSekolah : '..............................'}`,
    leftColX,
    nameY + 5
  );
  pdf.text(
    `NIP/NUPTK. ${meta.nipGuru && meta.nipGuru !== '-' ? meta.nipGuru : '..............................'}`,
    rightColX,
    nameY + 5
  );

  const cleanName = filename.replace(/\.pdf$/i, '');
  pdf.save(`${cleanName}.pdf`);
}

export async function exportAnalisisButirToExcel(
  analysis: CbtExamAnalysisSummary,
  meta: OfficialDocMeta
): Promise<void> {
  const logoBytes = await getSchoolLogoBytes();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Analisis Butir Soal');
  const totalCols = 8;

  ws.columns = [
    { width: 7 },
    { width: 40 },
    { width: 9 },
    { width: 12 },
    { width: 18 },
    { width: 18 },
    { width: 24 },
    { width: 26 },
  ];

  applyExcelKopAndMeta(
    wb,
    ws,
    totalCols,
    `ANALISIS BUTIR SOAL CBT - ${analysis.namaUjian.toUpperCase()}`,
    `Tahun Pelajaran: ${meta.tahunPelajaran} · Semester: ${meta.semester} · Guru PAI: ${meta.namaGuru}`,
    meta,
    logoBytes
  );

  const infoRow = ws.addRow([
    'Peserta Selesai',
    `${analysis.totalPesertaSelesai} siswa`,
    'Rata-Rata Nilai',
    analysis.rataRataNilai,
    'Rata-Rata P',
    analysis.rataRataKesulitan.toFixed(2),
    'Rata-Rata D',
    analysis.rataRataDayaPembeda.toFixed(2),
  ]);
  infoRow.height = 20;
  infoRow.eachCell((cell, colIdx) => {
    const isLabel = colIdx % 2 === 1;
    cell.font = { name: 'Calibri', size: 10, bold: isLabel, color: { argb: 'FF0F172A' } };
    cell.fill = isLabel
      ? { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }
      : { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });

  ws.addRow([]);

  const headerRow = ws.addRow([
    'No',
    'Pertanyaan',
    'Kunci',
    'Benar / N',
    'Tingkat Kesulitan (P)',
    'Daya Pembeda (D)',
    'Sebaran Pilihan A–E',
    'Rekomendasi',
  ]);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F294A' } },
      bottom: { style: 'thin', color: { argb: 'FF0F294A' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });

  analysis.items.forEach((item) => {
    const dist =
      item.bentukSoal === 'Pilihan Ganda'
        ? `A:${item.optionCounts.A} B:${item.optionCounts.B} C:${item.optionCounts.C} D:${item.optionCounts.D} E:${item.optionCounts.E}`
        : 'Uraian';
    const dataRow = ws.addRow([
      item.nomorSoal,
      item.pertanyaan,
      item.kunciJawaban,
      `${item.jumlahBenar}/${item.totalPeserta}`,
      `${item.tingkatKesulitan.toFixed(2)} (${item.kategoriKesulitan})`,
      `${item.dayaPembeda.toFixed(2)} (${item.kategoriDayaPembeda})`,
      dist,
      item.rekomendasi,
    ]);
    dataRow.eachCell((cell, colNumber) => {
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      cell.alignment = {
        vertical: 'top',
        horizontal: colNumber === 2 || colNumber === 8 ? 'left' : 'center',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });
  });

  appendExcelSignatureBlock(ws, totalCols, meta);
  const cleanName = `Analisis_Butir_Soal_${analysis.namaUjian.replace(/[^a-zA-Z0-9]+/g, '_')}`;
  await saveWorkbookAsXlsx(wb, cleanName);
}

export async function exportAnalisisButirToPdf(
  analysis: CbtExamAnalysisSummary,
  meta: OfficialDocMeta
): Promise<void> {
  const logoDataUrl = await ensureSchoolLogoPreloaded();
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  if (logoDataUrl && logoDataUrl.startsWith('data:image/')) {
    try {
      const fmt = logoDataUrl.includes('image/png') ? 'PNG' : 'JPEG';
      pdf.addImage(logoDataUrl, fmt, marginX, 9, 19, 19);
    } catch {
      // Skip logo if unsupported
    }
  }

  pdf.setTextColor(15, 36, 23);
  pdf.setFont('times', 'bold');
  pdf.setFontSize(10.5);
  pdf.text('PEMERINTAH PROVINSI JAWA TENGAH', pageWidth / 2, 13, { align: 'center' });
  pdf.text('DINAS PENDIDIKAN DAN KEBUDAYAAN', pageWidth / 2, 18, { align: 'center' });
  pdf.setFontSize(13.5);
  pdf.setTextColor(20, 83, 45);
  pdf.text(meta.namaSekolah.toUpperCase(), pageWidth / 2, 23.5, { align: 'center' });
  pdf.setFont('times', 'normal');
  pdf.setFontSize(8.8);
  pdf.setTextColor(51, 65, 85);
  pdf.text(`${meta.alamatSekolah} · NPSN: ${meta.npsn}`, pageWidth / 2, 28, { align: 'center' });

  pdf.setDrawColor(20, 83, 45);
  pdf.setLineWidth(0.9);
  pdf.line(marginX, 31, pageWidth - marginX, 31);
  pdf.setLineWidth(0.3);
  pdf.line(marginX, 32.2, pageWidth - marginX, 32.2);

  pdf.setFont('times', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(20, 83, 45);
  pdf.text('LAPORAN ANALISIS BUTIR SOAL & EVALUASI ASESMEN (DOKUMEN SUPERVISI)', pageWidth / 2, 38.5, {
    align: 'center',
  });

  // Structured Supervision Metadata & Executive Summary Table
  const avgKesulitanLabel =
    analysis.totalPesertaSelesai === 0
      ? 'Belum Ada Data'
      : analysis.rataRataKesulitan > 0.7
      ? 'Mudah'
      : analysis.rataRataKesulitan >= 0.3
      ? 'Sedang (Ideal)'
      : 'Sukar';

  autoTable(pdf, {
    startY: 42,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    body: [
      [
        'Nama Ujian / Asesmen',
        analysis.namaUjian,
        'Tahun Pelajaran / Semester',
        `${meta.tahunPelajaran} · Semester ${meta.semester}`,
      ],
      [
        'Mata Pelajaran',
        'Pendidikan Agama Islam dan Budi Pekerti',
        'Guru Pengampu',
        `${meta.namaGuru} (NIP/NUPTK: ${meta.nipGuru})`,
      ],
      [
        'Peserta Selesai / Kelompok',
        `${analysis.totalPesertaSelesai} Siswa (Atas/Bawah: ${analysis.groupSize}/${analysis.groupSize})`,
        'Rata-Rata Nilai CBT',
        `${analysis.rataRataNilai}`,
      ],
      [
        'Rata-Rata Kesulitan (P)',
        `${analysis.rataRataKesulitan.toFixed(2)} (${avgKesulitanLabel})`,
        'Rata-Rata Daya Pembeda (D)',
        `${analysis.rataRataDayaPembeda.toFixed(2)} · ${analysis.jumlahBaik} Baik / ${analysis.jumlahPerluRevisi} Revisi`,
      ],
    ],
    styles: {
      font: 'helvetica',
      fontSize: 8.3,
      cellPadding: 2.1,
      lineColor: [203, 227, 208],
      lineWidth: 0.25,
      textColor: [15, 36, 23],
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 46, fontStyle: 'bold', fillColor: [243, 250, 244] },
      1: { cellWidth: (contentWidth - 94) / 2 },
      2: { cellWidth: 48, fontStyle: 'bold', fillColor: [243, 250, 244] },
      3: { cellWidth: (contentWidth - 94) / 2 },
    },
  });

  const summaryEndY = ((pdf as any).lastAutoTable?.finalY || 68) + 4;

  autoTable(pdf, {
    startY: summaryEndY,
    margin: { left: marginX, right: marginX },
    head: [
      [
        'No',
        'Butir Pertanyaan',
        'Kunci',
        'Benar/N',
        'Kesulitan (P)',
        'Daya Pembeda (D)',
        'Sebaran Pilihan A–E',
        'Rekomendasi Tindak Lanjut',
      ],
    ],
    body: analysis.items.map((item) => [
      String(item.nomorSoal),
      item.pertanyaan.length > 110 ? `${item.pertanyaan.slice(0, 110)}...` : item.pertanyaan,
      item.kunciJawaban,
      `${item.jumlahBenar}/${item.totalPeserta}`,
      `${item.tingkatKesulitan.toFixed(2)} (${item.kategoriKesulitan})`,
      `${item.dayaPembeda.toFixed(2)} (${item.kategoriDayaPembeda})`,
      item.bentukSoal === 'Pilihan Ganda'
        ? `A:${item.optionCounts.A} B:${item.optionCounts.B} C:${item.optionCounts.C} D:${item.optionCounts.D} E:${item.optionCounts.E}`
        : 'Uraian',
      item.rekomendasi,
    ]),
    styles: {
      font: 'helvetica',
      fontSize: 8.1,
      cellPadding: 2.1,
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      textColor: [15, 23, 42],
      valign: 'middle',
    },
    headStyles: {
      fillColor: [20, 83, 45],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    alternateRowStyles: {
      fillColor: [247, 252, 248],
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { halign: 'left', cellWidth: 82 },
      2: { halign: 'center', cellWidth: 13, fontStyle: 'bold' },
      3: { halign: 'center', cellWidth: 18 },
      4: { halign: 'center', cellWidth: 32 },
      5: { halign: 'center', cellWidth: 36 },
      6: { halign: 'center', cellWidth: 36 },
      7: { halign: 'left', cellWidth: 42 },
    },
  });

  // Follow-up & Supervision Notes Block
  const goodNums = analysis.items
    .filter((it) => it.rekomendasi === 'Soal Baik (Pertahankan)')
    .map((it) => `#${it.nomorSoal}`);
  const reviseNums = analysis.items
    .filter((it) => it.rekomendasi === 'Revisi Butir / Opsi Pengecoh')
    .map((it) => `#${it.nomorSoal}`);
  const keyCheckNums = analysis.items
    .filter((it) => it.rekomendasi === 'Ganti / Periksa Kunci Jawaban')
    .map((it) => `#${it.nomorSoal}`);

  const noteLines = [
    `1. Soal Kualitas Baik / Dipertahankan (${goodNums.length} butir): ${goodNums.length > 0 ? goodNums.join(', ') : '-'}`,
    `2. Soal Perlu Revisi Redaksi / Pengecoh (${reviseNums.length} butir): ${reviseNums.length > 0 ? reviseNums.join(', ') : '-'}`,
    `3. Soal Perlu Pemeriksaan Kunci / Diganti (${keyCheckNums.length} butir): ${keyCheckNums.length > 0 ? keyCheckNums.join(', ') : '-'}`,
  ];

  let noteY = ((pdf as any).lastAutoTable?.finalY || 110) + 6;
  if (noteY + 56 > pageHeight - 10) {
    pdf.addPage();
    noteY = 18;
  }

  pdf.setFillColor(243, 250, 244);
  pdf.setDrawColor(203, 227, 208);
  pdf.roundedRect(marginX, noteY, contentWidth, 21, 1.5, 1.5, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(20, 83, 45);
  pdf.text('Ringkasan Rekomendasi Tindak Lanjut Supervisi Akademik:', marginX + 3, noteY + 5.2);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(15, 36, 23);
  noteLines.forEach((line, idx) => {
    const trimmed = line.length > 165 ? `${line.slice(0, 162)}...` : line;
    pdf.text(trimmed, marginX + 3, noteY + 10 + idx * 4.3);
  });

  let signY = noteY + 27;
  if (signY + 34 > pageHeight - 10) {
    pdf.addPage();
    signY = 20;
  }

  const todayFormatted = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const leftColX = marginX + 10;
  const rightColX = pageWidth / 2 + 28;

  pdf.setFont('times', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Mengetahui / Supervisor,', leftColX, signY);
  pdf.text(`Karangpucung, ${todayFormatted}`, rightColX, signY);
  pdf.text(`Kepala ${meta.namaSekolah}`, leftColX, signY + 5);
  pdf.text('Guru PAI dan Budi Pekerti', rightColX, signY + 5);

  const nameY = signY + 21;
  pdf.setFont('times', 'bold');
  pdf.text(meta.kepalaSekolah || '........................................', leftColX, nameY);
  pdf.text(meta.namaGuru || '........................................', rightColX, nameY);

  pdf.setFont('times', 'normal');
  pdf.text(
    `NIP. ${meta.nipKepalaSekolah && meta.nipKepalaSekolah !== '-' ? meta.nipKepalaSekolah : '..............................'}`,
    leftColX,
    nameY + 5
  );
  pdf.text(
    `NIP/NUPTK. ${meta.nipGuru && meta.nipGuru !== '-' ? meta.nipGuru : '..............................'}`,
    rightColX,
    nameY + 5
  );

  const cleanName = `Laporan_Analisis_Butir_Soal_${analysis.namaUjian.replace(/[^a-zA-Z0-9]+/g, '_')}`;
  pdf.save(`${cleanName}.pdf`);
}

export interface CertificateData {
  nomorSertifikat: string;
  namaSiswa: string;
  nisNisn: string;
  kelas: string;
  namaProgram: string;
  kategoriProgram: string;
  predikat: string;
  capaianDetail: string;
  tanggalTerbit: string;
}

export async function exportCertificatesToPdf(
  certificates: CertificateData[],
  meta: OfficialDocMeta
): Promise<void> {
  if (certificates.length === 0) return;
  const logoDataUrl = await ensureSchoolLogoPreloaded();
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();

  certificates.forEach((cert, index) => {
    if (index > 0) pdf.addPage();

    pdf.setFillColor(252, 254, 252);
    pdf.rect(0, 0, pageWidth, pageHeight, 'F');

    pdf.setDrawColor(20, 83, 45);
    pdf.setLineWidth(2.4);
    pdf.rect(10, 10, pageWidth - 20, pageHeight - 20);

    pdf.setDrawColor(180, 134, 42);
    pdf.setLineWidth(0.7);
    pdf.rect(13.5, 13.5, pageWidth - 27, pageHeight - 27);

    pdf.setDrawColor(20, 83, 45);
    pdf.setLineWidth(0.3);
    pdf.rect(15.5, 15.5, pageWidth - 31, pageHeight - 31);

    const cornerOffsets = [
      [13.5, 13.5],
      [pageWidth - 13.5, 13.5],
      [13.5, pageHeight - 13.5],
      [pageWidth - 13.5, pageHeight - 13.5],
    ];
    pdf.setFillColor(180, 134, 42);
    cornerOffsets.forEach(([cx, cy]) => {
      pdf.circle(cx, cy, 1.8, 'F');
    });

    if (logoDataUrl && logoDataUrl.startsWith('data:image/')) {
      try {
        const fmt = logoDataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        pdf.addImage(logoDataUrl, fmt, pageWidth / 2 - 9.5, 20, 19, 19);
      } catch {
        // Ignore unsupported image
      }
    }

    pdf.setTextColor(20, 83, 45);
    pdf.setFont('times', 'bold');
    pdf.setFontSize(11);
    pdf.text(meta.namaSekolah.toUpperCase(), pageWidth / 2, 44.5, { align: 'center' });

    pdf.setFont('times', 'normal');
    pdf.setFontSize(8.8);
    pdf.setTextColor(74, 107, 86);
    pdf.text('PROGRAM PENDIDIKAN AGAMA ISLAM DAN BUDI PEKERTI', pageWidth / 2, 49.5, { align: 'center' });

    pdf.setFont('times', 'bold');
    pdf.setFontSize(26);
    pdf.setTextColor(20, 83, 45);
    pdf.text('SERTIFIKAT PENGHARGAAN', pageWidth / 2, 62.5, { align: 'center' });

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    pdf.setTextColor(120, 90, 24);
    pdf.text(`Nomor: ${cert.nomorSertifikat}`, pageWidth / 2, 68.5, { align: 'center' });

    pdf.setDrawColor(180, 134, 42);
    pdf.setLineWidth(0.6);
    pdf.line(pageWidth / 2 - 48, 72, pageWidth / 2 + 48, 72);

    pdf.setFont('times', 'normal');
    pdf.setFontSize(11.5);
    pdf.setTextColor(30, 41, 59);
    pdf.text('Diberikan dengan hormat kepada:', pageWidth / 2, 81, { align: 'center' });

    pdf.setFont('times', 'bold');
    pdf.setFontSize(23);
    pdf.setTextColor(15, 36, 23);
    pdf.text(cert.namaSiswa, pageWidth / 2, 93, { align: 'center' });

    const nameWidth = Math.min(160, Math.max(84, pdf.getTextWidth(cert.namaSiswa) + 20));
    pdf.setDrawColor(20, 83, 45);
    pdf.setLineWidth(0.45);
    pdf.line(pageWidth / 2 - nameWidth / 2, 95.8, pageWidth / 2 + nameWidth / 2, 95.8);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10.5);
    pdf.setTextColor(54, 84, 65);
    const identityLine = [
      cert.nisNisn && cert.nisNisn !== '-' ? `NIS/NISN: ${cert.nisNisn}` : '',
      cert.kelas ? `Kelas: ${cert.kelas}` : '',
    ]
      .filter(Boolean)
      .join('   ·   ');
    if (identityLine) {
      pdf.text(identityLine, pageWidth / 2, 102.5, { align: 'center' });
    }

    pdf.setFont('times', 'normal');
    pdf.setFontSize(11.5);
    pdf.setTextColor(30, 41, 59);
    pdf.text('Telah menyelesaikan dan dinyatakan LULUS dalam kegiatan:', pageWidth / 2, 112.5, {
      align: 'center',
    });

    pdf.setFont('times', 'bold');
    pdf.setFontSize(15.5);
    pdf.setTextColor(20, 83, 45);
    pdf.text(cert.namaProgram, pageWidth / 2, 121.5, { align: 'center' });

    pdf.setFillColor(243, 250, 244);
    pdf.setDrawColor(203, 227, 208);
    pdf.roundedRect(44, 127, pageWidth - 88, 21, 2, 2, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(21, 128, 61);
    pdf.text(
      `Kategori: ${cert.kategoriProgram}   ·   Predikat: ${cert.predikat}`,
      pageWidth / 2,
      134.5,
      { align: 'center' }
    );

    pdf.setFont('times', 'italic');
    pdf.setFontSize(10);
    pdf.setTextColor(51, 65, 85);
    const wrappedDetail = pdf.splitTextToSize(
      cert.capaianDetail || 'Semoga ilmu, hafalan, dan akhlakul karimah yang diperoleh membawa keberkahan.',
      pageWidth - 102
    );
    pdf.text(wrappedDetail.slice(0, 2), pageWidth / 2, 141, { align: 'center' });

    const formattedDate = new Date(cert.tanggalTerbit || Date.now()).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const leftX = 52;
    const rightX = pageWidth - 104;
    const signTopY = 158;

    pdf.setFont('times', 'normal');
    pdf.setFontSize(10);
    pdf.setTextColor(15, 23, 42);
    pdf.text('Mengetahui,', leftX, signTopY);
    pdf.text(`Karangpucung, ${formattedDate}`, rightX, signTopY);
    pdf.text(`Kepala ${meta.namaSekolah}`, leftX, signTopY + 5.2);
    pdf.text('Guru PAI dan Budi Pekerti', rightX, signTopY + 5.2);

    const signNameY = signTopY + 23;
    pdf.setFont('times', 'bold');
    pdf.text(meta.kepalaSekolah || '........................................', leftX, signNameY);
    pdf.text(meta.namaGuru || '........................................', rightX, signNameY);

    pdf.setFont('times', 'normal');
    pdf.setFontSize(9.2);
    pdf.text(
      `NIP. ${meta.nipKepalaSekolah && meta.nipKepalaSekolah !== '-' ? meta.nipKepalaSekolah : '..............................'}`,
      leftX,
      signNameY + 4.8
    );
    pdf.text(
      `NIP/NUPTK. ${meta.nipGuru && meta.nipGuru !== '-' ? meta.nipGuru : '..............................'}`,
      rightX,
      signNameY + 4.8
    );
  });

  const baseName =
    certificates.length === 1
      ? `Sertifikat_${certificates[0].namaSiswa.replace(/[^a-zA-Z0-9]+/g, '_')}`
      : `Sertifikat_Massal_${certificates.length}_Siswa`;
  pdf.save(`${baseName}.pdf`);
}

export function buildCertificatesPrintHtml(
  certificates: CertificateData[],
  meta: OfficialDocMeta
): string {
  return certificates
    .map((cert, idx) => {
      const formattedDate = new Date(cert.tanggalTerbit || Date.now()).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
      const identityLine = [
        cert.nisNisn && cert.nisNisn !== '-' ? `NIS/NISN: ${escapeHtml(cert.nisNisn)}` : '',
        cert.kelas ? `Kelas: ${escapeHtml(cert.kelas)}` : '',
      ]
        .filter(Boolean)
        .join(' &middot; ');

      return `
      <div style="${idx > 0 ? 'page-break-before: always; margin-top: 24px;' : ''} border: 6px double #14532D; outline: 2px solid #B4862A; outline-offset: -10px; padding: 28px 34px; background: #FCFEFC; text-align: center; font-family: 'Times New Roman', serif;">
        <p style="margin:0; font-size:13px; font-weight:700; color:#14532D; letter-spacing:1px;">${escapeHtml(meta.namaSekolah.toUpperCase())}</p>
        <p style="margin:3px 0 10px; font-size:11px; color:#4A6B56;">PROGRAM PENDIDIKAN AGAMA ISLAM DAN BUDI PEKERTI</p>
        <h2 style="margin:4px 0; font-size:28px; font-weight:700; color:#14532D; letter-spacing:1.5px;">SERTIFIKAT PENGHARGAAN</h2>
        <p style="margin:0 0 14px; font-size:12px; color:#785A18;">Nomor: ${escapeHtml(cert.nomorSertifikat)}</p>
        <p style="margin:10px 0 6px; font-size:13px; color:#1E293B;">Diberikan dengan hormat kepada:</p>
        <div style="display:inline-block; font-size:26px; font-weight:700; color:#0F2417; border-bottom:1.5px solid #14532D; padding:0 18px 4px; margin-bottom:6px;">${escapeHtml(cert.namaSiswa)}</div>
        ${identityLine ? `<p style="margin:4px 0 12px; font-size:12px; color:#365441;">${identityLine}</p>` : ''}
        <p style="margin:10px 0 4px; font-size:13px; color:#1E293B;">Telah menyelesaikan dan dinyatakan <strong>LULUS</strong> dalam kegiatan:</p>
        <p style="margin:4px 0 12px; font-size:18px; font-weight:700; color:#14532D;">${escapeHtml(cert.namaProgram)}</p>
        <div style="margin:0 auto 18px; max-width:560px; background:#F3FAF4; border:1px solid #CBE3D0; border-radius:6px; padding:10px 14px;">
          <p style="margin:0 0 4px; font-size:12px; font-weight:700; color:#15803D;">Kategori: ${escapeHtml(cert.kategoriProgram)} &middot; Predikat: ${escapeHtml(cert.predikat)}</p>
          <p style="margin:0; font-size:12px; font-style:italic; color:#334155;">${escapeHtml(cert.capaianDetail)}</p>
        </div>
        <table style="width:100%; margin-top:18px; border-collapse:collapse; font-size:12px; text-align:left;">
          <tr>
            <td style="width:50%; padding-left:24px; vertical-align:top;">
              Mengetahui,<br/>Kepala ${escapeHtml(meta.namaSekolah)}<br/><br/><br/><br/>
              <strong>${escapeHtml(meta.kepalaSekolah)}</strong><br/>
              NIP. ${escapeHtml(meta.nipKepalaSekolah || '-')}
            </td>
            <td style="width:50%; padding-left:48px; vertical-align:top;">
              Karangpucung, ${escapeHtml(formattedDate)}<br/>Guru PAI dan Budi Pekerti<br/><br/><br/><br/>
              <strong>${escapeHtml(meta.namaGuru)}</strong><br/>
              NIP/NUPTK. ${escapeHtml(meta.nipGuru || '-')}
            </td>
          </tr>
        </table>
      </div>`;
    })
    .join('');
}

export interface ExamCardData {
  nomorPeserta: string;
  namaSiswa: string;
  nisNisn: string;
  kelas: string;
  ruangUjian: string;
  namaUjian: string;
  jadwalUjian: string;
  tahunPelajaran: string;
  semester: string;
  qrDataUrl?: string;
  cbtToken?: string;
  includePhotoBox?: boolean;
  catatanTataTertib?: string;
  tanggalTerbit: string;
  penandatanganJabatan?: string;
  penandatanganNama?: string;
  penandatanganNip?: string;
}

function formatTanggalIndonesia(dateStr?: string): string {
  const parsed = dateStr ? new Date(dateStr) : new Date();
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return safeDate.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export async function exportExamCardsToPdf(
  cards: ExamCardData[],
  meta: OfficialDocMeta,
  cardsPerPage: 4 | 6 = 4
): Promise<void> {
  if (cards.length === 0) return;
  const logoDataUrl = await ensureSchoolLogoPreloaded();
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();

  const marginX = 10;
  const marginY = 10;
  const gapX = 6;
  const rows = cardsPerPage === 6 ? 3 : 2;
  const gapY = cardsPerPage === 6 ? 5 : 6;
  const cardW = (pageWidth - marginX * 2 - gapX) / 2;
  const cardH = (pageHeight - marginY * 2 - gapY * (rows - 1)) / rows;
  const isCompact = cardsPerPage === 6;

  cards.forEach((card, index) => {
    const slotInPage = index % cardsPerPage;
    if (index > 0 && slotInPage === 0) {
      pdf.addPage();
    }

    const col = slotInPage % 2;
    const row = Math.floor(slotInPage / 2);
    const x = marginX + col * (cardW + gapX);
    const y = marginY + row * (cardH + gapY);

    // Outer dashed cut guide
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.25);
    pdf.setLineDashPattern([1.8, 1.5], 0);
    pdf.rect(x, y, cardW, cardH);
    pdf.setLineDashPattern([], 0);

    // Inner official green border
    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(20, 83, 45);
    pdf.setLineWidth(0.55);
    pdf.rect(x + 1.2, y + 1.2, cardW - 2.4, cardH - 2.4, 'FD');

    // Header Kop
    const logoSize = isCompact ? 8 : 10;
    const logoX = x + 3.5;
    const logoY = y + (isCompact ? 2.6 : 3.2);
    if (logoDataUrl && logoDataUrl.startsWith('data:image/')) {
      try {
        const fmt = logoDataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        pdf.addImage(logoDataUrl, fmt, logoX, logoY, logoSize, logoSize);
      } catch {
        // Ignore logo draw fallback
      }
    }

    const headerTextCenterX = x + 13 + (cardW - 15.5) / 2;
    pdf.setTextColor(20, 83, 45);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(isCompact ? 6.8 : 7.6);
    const schoolLines = pdf.splitTextToSize(meta.namaSekolah.toUpperCase(), cardW - 18);
    pdf.text(schoolLines[0] || meta.namaSekolah.toUpperCase(), headerTextCenterX, y + (isCompact ? 5.3 : 6.2), {
      align: 'center',
    });

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(isCompact ? 8.2 : 9.4);
    pdf.setTextColor(15, 36, 23);
    pdf.text('KARTU PESERTA UJIAN', headerTextCenterX, y + (isCompact ? 9.1 : 10.6), { align: 'center' });

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(isCompact ? 6 : 6.8);
    pdf.setTextColor(74, 107, 86);
    const examSubtitle = `${card.namaUjian} · TP ${card.tahunPelajaran} (${card.semester})`;
    const examSubLines = pdf.splitTextToSize(examSubtitle, cardW - 18);
    pdf.text(examSubLines[0] || examSubtitle, headerTextCenterX, y + (isCompact ? 12.6 : 14.5), {
      align: 'center',
    });

    const kopLineY = y + (isCompact ? 14.6 : 17.5);
    pdf.setDrawColor(20, 83, 45);
    pdf.setLineWidth(0.6);
    pdf.line(x + 3, kopLineY, x + cardW - 3, kopLineY);
    pdf.setLineWidth(0.2);
    pdf.line(x + 3, kopLineY + 0.9, x + cardW - 3, kopLineY + 0.9);

    // Highlight Nomor Peserta & Ruang bar
    const barY = kopLineY + (isCompact ? 2.2 : 3);
    const barH = isCompact ? 8.2 : 10.2;
    pdf.setFillColor(243, 250, 244);
    pdf.setDrawColor(203, 227, 208);
    pdf.setLineWidth(0.3);
    pdf.roundedRect(x + 3.2, barY, cardW - 6.4, barH, 1.2, 1.2, 'FD');

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(isCompact ? 5.2 : 5.8);
    pdf.setTextColor(74, 107, 86);
    pdf.text('NOMOR PESERTA', x + 5.2, barY + (isCompact ? 3 : 3.5));
    pdf.text('RUANG UJIAN', x + cardW - 5.2, barY + (isCompact ? 3 : 3.5), { align: 'right' });

    pdf.setFont('courier', 'bold');
    pdf.setFontSize(isCompact ? 8.5 : 9.8);
    pdf.setTextColor(20, 83, 45);
    pdf.text(card.nomorPeserta, x + 5.2, barY + (isCompact ? 6.6 : 8));

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(isCompact ? 7.5 : 8.5);
    pdf.setTextColor(15, 36, 23);
    pdf.text(card.ruangUjian || 'Ruang 01', x + cardW - 5.2, barY + (isCompact ? 6.6 : 8), {
      align: 'right',
    });

    // Right Visual Slot (Photo 3x4 & QR Code)
    const hasPhoto = card.includePhotoBox !== false;
    const hasQr = Boolean(card.qrDataUrl);
    const rightReserveW = hasPhoto || hasQr ? (isCompact ? 20 : 23) : 0;
    const infoLeftX = x + 3.8;
    const labelW = isCompact ? 16 : 18.5;
    const valX = infoLeftX + labelW;
    const valMaxW = cardW - 7.6 - labelW - rightReserveW;

    let cursorY = barY + barH + (isCompact ? 4.4 : 5.6);
    const lineStep = isCompact ? 3.8 : 4.6;

    const drawInfoRow = (label: string, value: string, bold = false, mono = false, maxLines = 1) => {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(isCompact ? 6.4 : 7.3);
      pdf.setTextColor(71, 85, 105);
      pdf.text(label, infoLeftX, cursorY);
      pdf.text(':', infoLeftX + labelW - 2.2, cursorY);

      pdf.setFont(mono ? 'courier' : 'helvetica', bold ? 'bold' : 'normal');
      pdf.setFontSize(isCompact ? 6.6 : 7.5);
      pdf.setTextColor(15, 23, 42);
      const lines = pdf.splitTextToSize(value || '-', Math.max(22, valMaxW)).slice(0, maxLines);
      pdf.text(lines, valX, cursorY);
      cursorY += Math.max(1, lines.length) * lineStep;
    };

    drawInfoRow('Nama', card.namaSiswa, true, false, 2);
    drawInfoRow('NIS / NISN', card.nisNisn || '-', false, true, 1);
    drawInfoRow('Kelas', card.kelas || '-', true, false, 1);
    if (card.jadwalUjian) {
      drawInfoRow('Jadwal', card.jadwalUjian, false, false, isCompact ? 1 : 2);
    }
    if (card.cbtToken) {
      drawInfoRow('Token CBT', card.cbtToken, true, true, 1);
    }

    // Draw Photo Box and/or QR Code
    const mediaStartY = barY + barH + (isCompact ? 2.5 : 3.5);
    if (hasPhoto) {
      const photoW = isCompact ? 15 : 18;
      const photoH = isCompact ? 20 : 24;
      const photoX = x + cardW - 3.6 - photoW;
      pdf.setDrawColor(148, 163, 184);
      pdf.setLineWidth(0.3);
      pdf.setFillColor(248, 250, 252);
      pdf.rect(photoX, mediaStartY, photoW, photoH, 'FD');
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(isCompact ? 5.2 : 5.8);
      pdf.setTextColor(100, 116, 139);
      pdf.text('Pas Foto', photoX + photoW / 2, mediaStartY + photoH / 2 - 1, { align: 'center' });
      pdf.text('3 x 4', photoX + photoW / 2, mediaStartY + photoH / 2 + 2.5, { align: 'center' });
    }

    if (hasQr && card.qrDataUrl) {
      try {
        const qrSize = isCompact ? 15.5 : 19;
        const qrX = isCompact && hasPhoto ? x + 4 : x + cardW - 3.6 - qrSize;
        const qrY = isCompact && hasPhoto ? y + cardH - qrSize - 5.5 : hasPhoto ? mediaStartY + 26.5 : mediaStartY;
        pdf.addImage(card.qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(5);
        pdf.setTextColor(20, 83, 45);
        pdf.text('SCAN CBT', qrX + qrSize / 2, qrY + qrSize + 2.3, { align: 'center' });
      } catch {
        // Ignore invalid QR image
      }
    }

    // Tata tertib (roomy on 4-up, compact line on 6-up if no bottom-left QR)
    if (card.catatanTataTertib && !isCompact) {
      const ruleBoxY = y + cardH - 42;
      pdf.setFillColor(248, 252, 249);
      pdf.setDrawColor(226, 240, 229);
      pdf.setLineWidth(0.25);
      pdf.roundedRect(x + 3.4, ruleBoxY, cardW - 6.8 - (hasQr && hasPhoto ? 22 : 0), 14, 1, 1, 'FD');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(5.5);
      pdf.setTextColor(20, 83, 45);
      pdf.text('Tata Tertib:', x + 4.8, ruleBoxY + 3.4);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(5.4);
      pdf.setTextColor(51, 65, 85);
      const ruleLines = pdf.splitTextToSize(
        card.catatanTataTertib,
        cardW - 10 - (hasQr && hasPhoto ? 22 : 0)
      ).slice(0, 2);
      pdf.text(ruleLines, x + 4.8, ruleBoxY + 6.8);
    }

    // Signatory Block (bottom right)
    const signX = x + (isCompact ? 42 : 44);
    const signTopY = y + cardH - (isCompact ? 22 : 24);
    const dateLabel = formatTanggalIndonesia(card.tanggalTerbit);
    const jabatan = card.penandatanganJabatan || 'Guru PAI dan Budi Pekerti';
    const namaPenandatangan = card.penandatanganNama || meta.namaGuru || '..................................';
    const nipPenandatangan = card.penandatanganNip || meta.nipGuru || '-';

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(isCompact ? 5.6 : 6.2);
    pdf.setTextColor(30, 41, 59);
    pdf.text(`Karangpucung, ${dateLabel}`, signX, signTopY);
    pdf.text(jabatan, signX, signTopY + (isCompact ? 3 : 3.4));

    const signNameY = signTopY + (isCompact ? 13.5 : 15);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(isCompact ? 6 : 6.6);
    const signNameLines = pdf.splitTextToSize(namaPenandatangan, cardW - (signX - x) - 3.5);
    pdf.text(signNameLines[0] || namaPenandatangan, signX, signNameY);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(isCompact ? 5.3 : 5.8);
    pdf.setTextColor(71, 85, 105);
    pdf.text(`NIP/NUPTK. ${nipPenandatangan}`, signX, signNameY + (isCompact ? 3 : 3.4));
  });

  const baseName =
    cards.length === 1
      ? `Kartu_Ujian_${cards[0].namaSiswa.replace(/[^a-zA-Z0-9]+/g, '_')}`
      : `Kartu_Peserta_Ujian_${cards.length}_Siswa`;
  pdf.save(`${baseName}.pdf`);
}

export async function printExamCards(
  cards: ExamCardData[],
  meta: OfficialDocMeta,
  cardsPerPage: 4 | 6 = 4
): Promise<void> {
  if (cards.length === 0) return;
  const logoDataUrl = await ensureSchoolLogoPreloaded();
  const isCompact = cardsPerPage === 6;

  const pages: ExamCardData[][] = [];
  for (let i = 0; i < cards.length; i += cardsPerPage) {
    pages.push(cards.slice(i, i + cardsPerPage));
  }

  const pagesHtml = pages
    .map((pageCards, pageIdx) => {
      const cardsHtml = pageCards
        .map((card) => {
          const dateLabel = formatTanggalIndonesia(card.tanggalTerbit);
          const jabatan = card.penandatanganJabatan || 'Guru PAI dan Budi Pekerti';
          const namaPenandatangan = card.penandatanganNama || meta.namaGuru || '-';
          const nipPenandatangan = card.penandatanganNip || meta.nipGuru || '-';
          const hasPhoto = card.includePhotoBox !== false;
          const hasQr = Boolean(card.qrDataUrl);

          return `
            <div class="exam-card ${isCompact ? 'compact' : 'standard'}">
              <div class="card-kop">
                <img src="${escapeHtml(logoDataUrl)}" alt="Logo" class="card-logo" />
                <div class="card-kop-text">
                  <div class="school-name">${escapeHtml(meta.namaSekolah.toUpperCase())}</div>
                  <div class="card-title">KARTU PESERTA UJIAN</div>
                  <div class="card-sub">${escapeHtml(card.namaUjian)} &middot; TP ${escapeHtml(card.tahunPelajaran)} (${escapeHtml(card.semester)})</div>
                </div>
              </div>

              <div class="number-bar">
                <div>
                  <div class="bar-label">NOMOR PESERTA</div>
                  <div class="bar-num">${escapeHtml(card.nomorPeserta)}</div>
                </div>
                <div style="text-align:right;">
                  <div class="bar-label">RUANG UJIAN</div>
                  <div class="bar-room">${escapeHtml(card.ruangUjian || 'Ruang 01')}</div>
                </div>
              </div>

              <div class="card-body">
                <table class="info-table">
                  <tr><td class="lbl">Nama</td><td class="sep">:</td><td class="val bold">${escapeHtml(card.namaSiswa)}</td></tr>
                  <tr><td class="lbl">NIS / NISN</td><td class="sep">:</td><td class="val mono">${escapeHtml(card.nisNisn || '-')}</td></tr>
                  <tr><td class="lbl">Kelas</td><td class="sep">:</td><td class="val bold">${escapeHtml(card.kelas || '-')}</td></tr>
                  ${card.jadwalUjian ? `<tr><td class="lbl">Jadwal</td><td class="sep">:</td><td class="val">${escapeHtml(card.jadwalUjian)}</td></tr>` : ''}
                  ${card.cbtToken ? `<tr><td class="lbl">Token CBT</td><td class="sep">:</td><td class="val mono bold">${escapeHtml(card.cbtToken)}</td></tr>` : ''}
                </table>
                ${
                  hasPhoto || hasQr
                    ? `<div class="media-col">
                        ${hasPhoto ? `<div class="photo-box">Pas Foto<br/>3 &times; 4</div>` : ''}
                        ${
                          hasQr && card.qrDataUrl && !isCompact
                            ? `<div class="qr-wrap"><img src="${escapeHtml(card.qrDataUrl)}" alt="QR CBT" class="qr-img" /><span>SCAN CBT</span></div>`
                            : ''
                        }
                      </div>`
                    : ''
                }
              </div>

              ${
                card.catatanTataTertib && !isCompact
                  ? `<div class="rules-box"><strong>Tata Tertib:</strong> ${escapeHtml(card.catatanTataTertib)}</div>`
                  : ''
              }

              <div class="card-footer">
                ${
                  hasQr && card.qrDataUrl && isCompact
                    ? `<div class="qr-wrap compact-qr"><img src="${escapeHtml(card.qrDataUrl)}" alt="QR CBT" class="qr-img" /><span>SCAN CBT</span></div>`
                    : '<div></div>'
                }
                <div class="sign-box">
                  <div>Karangpucung, ${escapeHtml(dateLabel)}</div>
                  <div>${escapeHtml(jabatan)}</div>
                  <div class="sign-space"></div>
                  <div class="sign-name">${escapeHtml(namaPenandatangan)}</div>
                  <div class="sign-nip">NIP/NUPTK. ${escapeHtml(nipPenandatangan)}</div>
                </div>
              </div>
            </div>`;
        })
        .join('');

      return `<div class="page-grid ${isCompact ? 'grid-6' : 'grid-4'}" ${
        pageIdx > 0 ? 'style="page-break-before: always;"' : ''
      }>${cardsHtml}</div>`;
    })
    .join('');

  const printHtml = `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <title>Kartu Peserta Ujian - ${escapeHtml(meta.namaSekolah)}</title>
    <style>
      @page { size: A4 portrait; margin: 10mm; }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        font-family: 'Segoe UI', Arial, sans-serif;
        color: #0F2417;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .page-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: ${isCompact ? '5mm 6mm' : '6mm'};
        width: 100%;
      }
      .exam-card {
        border: 1px dashed #94A3B8;
        padding: 3px;
        break-inside: avoid;
        page-break-inside: avoid;
        display: flex;
        flex-direction: column;
        background: #ffffff;
      }
      .exam-card.standard { height: 134mm; }
      .exam-card.compact { height: 88mm; }
      .exam-card > * { position: relative; }
      .exam-card {
        box-shadow: inset 0 0 0 1.5px #14532D;
        padding: ${isCompact ? '7px 9px' : '10px 12px'};
      }
      .card-kop {
        display: flex;
        align-items: center;
        gap: 8px;
        border-bottom: 2px solid #14532D;
        padding-bottom: ${isCompact ? '4px' : '6px'};
        margin-bottom: ${isCompact ? '5px' : '7px'};
      }
      .card-logo {
        width: ${isCompact ? '26px' : '34px'};
        height: ${isCompact ? '26px' : '34px'};
        object-fit: contain;
        flex-shrink: 0;
      }
      .card-kop-text { flex: 1; text-align: center; min-width: 0; }
      .school-name { font-size: ${isCompact ? '8.5px' : '9.5px'}; font-weight: 700; color: #14532D; }
      .card-title { font-size: ${isCompact ? '10.5px' : '12px'}; font-weight: 800; letter-spacing: 0.4px; color: #0F2417; }
      .card-sub { font-size: ${isCompact ? '7.5px' : '8.5px'}; color: #4A6B56; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .number-bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        background: #F3FAF4;
        border: 1px solid #CBE3D0;
        border-radius: 4px;
        padding: ${isCompact ? '3px 7px' : '5px 8px'};
        margin-bottom: ${isCompact ? '5px' : '8px'};
      }
      .bar-label { font-size: ${isCompact ? '6.5px' : '7px'}; color: #4A6B56; font-weight: 600; }
      .bar-num { font-family: 'Courier New', monospace; font-size: ${isCompact ? '10.5px' : '12px'}; font-weight: 700; color: #14532D; }
      .bar-room { font-size: ${isCompact ? '9.5px' : '10.5px'}; font-weight: 700; color: #0F2417; }
      .card-body {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        flex: 1;
        min-height: 0;
      }
      .info-table { width: 100%; border-collapse: collapse; font-size: ${isCompact ? '8.5px' : '9.5px'}; }
      .info-table td { vertical-align: top; padding: ${isCompact ? '1.2px 0' : '2px 0'}; }
      .info-table .lbl { width: ${isCompact ? '52px' : '60px'}; color: #475569; white-space: nowrap; }
      .info-table .sep { width: 8px; color: #475569; }
      .info-table .val { color: #0F172A; word-break: break-word; }
      .info-table .bold { font-weight: 700; }
      .info-table .mono { font-family: 'Courier New', monospace; }
      .media-col {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
      .photo-box {
        width: ${isCompact ? '44px' : '54px'};
        height: ${isCompact ? '58px' : '72px'};
        border: 1px solid #94A3B8;
        background: #F8FAFC;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        font-size: ${isCompact ? '7.5px' : '8.5px'};
        color: #64748B;
      }
      .qr-wrap {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 1px;
      }
      .qr-img { width: ${isCompact ? '44px' : '56px'}; height: ${isCompact ? '44px' : '56px'}; }
      .qr-wrap span { font-size: 6.5px; font-weight: 700; color: #14532D; }
      .rules-box {
        background: #F8FCF9;
        border: 1px solid #E2F0E5;
        border-radius: 4px;
        padding: 4px 6px;
        font-size: 7.5px;
        color: #334155;
        margin: 4px 0 6px;
        line-height: 1.3;
      }
      .card-footer {
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        margin-top: auto;
        padding-top: 4px;
      }
      .sign-box {
        font-size: ${isCompact ? '7.5px' : '8.2px'};
        color: #1E293B;
        min-width: 145px;
      }
      .sign-space { height: ${isCompact ? '22px' : '26px'}; }
      .sign-name { font-weight: 700; color: #0F2417; }
      .sign-nip { font-size: ${isCompact ? '6.8px' : '7.5px'}; color: #475569; }
    </style>
  </head>
  <body>${pagesHtml}</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  doc.open();
  doc.write(printHtml);
  doc.close();

  await new Promise<void>((resolve) => {
    const images = Array.from(doc.images || []);
    if (images.length === 0 || images.every((img) => img.complete)) {
      window.setTimeout(resolve, 120);
      return;
    }
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        window.setTimeout(resolve, 80);
      }
    };
    images.forEach((img) => {
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
    window.setTimeout(done, 1500);
  });

  iframe.contentWindow.focus();
  iframe.contentWindow.print();

  window.setTimeout(() => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }, 60000);
}

export interface WaliKelasMonthlyPresensiRow {
  nis_nisn: string;
  nama_siswa: string;
  hadir: number;
  sakit: number;
  izin: number;
  alpa: number;
  total: number;
  persentase_teks: string;
  status_kehadiran: string;
}

export interface WaliKelasMonthlyNilaiRow {
  peringkat: number | string;
  nis_nisn: string;
  nama_siswa: string;
  avg_formatif: number | string;
  avg_sumatif: number | string;
  avg_praktik: number | string;
  avg_proyek: number | string;
  avg_sikap: number | string;
  rata_nilai_akhir: number | string;
  predikat: string;
  status_kkm: string;
}

export interface WaliKelasMonthlyExportPayload {
  kelas: string;
  bulanLabel: string;
  bulanSlug: string;
  tahunPelajaran: string;
  semester: string;
  kkmDefault: number;
  tanggalLaporan: string;
  waliKelasNama: string;
  waliKelasNip: string;
  orientation: 'portrait' | 'landscape';
  sections: {
    identitasKelas: boolean;
    rekapPresensi: boolean;
    rekapNilai: boolean;
    pembinaanBulanan: boolean;
    catatanWali: boolean;
  };
  dataKelasInfo: {
    kompetensiKeahlian: string;
    ruangKelas: string;
    ketuaKelas: string;
    jumlahLaki: number;
    jumlahPerempuan: number;
    totalSiswa: number;
    targetKehadiran: number;
    mottoKelas: string;
  };
  presensiRows: WaliKelasMonthlyPresensiRow[];
  presensiTotals: {
    hadir: number;
    sakit: number;
    izin: number;
    alpa: number;
    total: number;
    avgPct: number;
  };
  nilaiRows: WaliKelasMonthlyNilaiRow[];
  nilaiSummary: {
    classAvg: number;
    tuntasCount: number;
    scoredCount: number;
  };
  prestasiRows: Array<{
    tanggal: string;
    nama_siswa: string;
    nama_prestasi: string;
    tingkat: string;
    peringkat: string;
  }>;
  pelanggaranRows: Array<{
    tanggal: string;
    nama_siswa: string;
    jenis_pelanggaran: string;
    kategori: string;
    poin: number;
    status_tindak_lanjut: string;
  }>;
  kasusRows: Array<{
    tanggal: string;
    nama_siswa: string;
    kategori_kasus: string;
    status_penanganan: string;
    uraian_kasus: string;
  }>;
  mutasiRows: Array<{
    tanggal: string;
    jenis_mutasi: string;
    nama_siswa: string;
    sekolah_asal_tujuan: string;
    alasan: string;
  }>;
  catatanWaliRows: Array<{
    nis_nisn: string;
    nama_siswa: string;
    status_kenaikan: string;
    catatan_wali: string;
  }>;
}

export async function exportWaliKelasMonthlyPdf(
  payload: WaliKelasMonthlyExportPayload,
  meta: OfficialDocMeta
): Promise<void> {
  const logoDataUrl = await ensureSchoolLogoPreloaded();
  const isLandscape = payload.orientation === 'landscape';
  const pdf = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const marginX = 14;
  const contentW = pageWidth - marginX * 2;

  // --- Kop Sekolah Header on Page 1 ---
  if (logoDataUrl && logoDataUrl.startsWith('data:image/')) {
    try {
      const fmt = logoDataUrl.includes('image/png') ? 'PNG' : 'JPEG';
      pdf.addImage(logoDataUrl, fmt, marginX, 11, 20, 20);
    } catch {
      // Ignore invalid logo asset
    }
  }

  pdf.setTextColor(15, 23, 42);
  pdf.setFont('times', 'bold');
  pdf.setFontSize(10.5);
  pdf.text('PEMERINTAH PROVINSI JAWA TENGAH', pageWidth / 2, 15, { align: 'center' });
  pdf.text('DINAS PENDIDIKAN DAN KEBUDAYAAN', pageWidth / 2, 20, { align: 'center' });
  pdf.setFontSize(13.5);
  pdf.setTextColor(20, 83, 45);
  pdf.text(meta.namaSekolah.toUpperCase(), pageWidth / 2, 26, { align: 'center' });
  pdf.setFont('times', 'normal');
  pdf.setFontSize(8.8);
  pdf.setTextColor(51, 65, 85);
  pdf.text(`${meta.alamatSekolah} · NPSN: ${meta.npsn}`, pageWidth / 2, 31, { align: 'center' });

  pdf.setDrawColor(20, 83, 45);
  pdf.setLineWidth(0.9);
  pdf.line(marginX, 34.5, pageWidth - marginX, 34.5);
  pdf.setLineWidth(0.3);
  pdf.line(marginX, 35.8, pageWidth - marginX, 35.8);

  // --- Title & Subtitle ---
  pdf.setFont('times', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(20, 83, 45);
  pdf.text('LAPORAN BULANAN ADMINISTRASI WALI KELAS', pageWidth / 2, 43, { align: 'center' });

  pdf.setFont('times', 'normal');
  pdf.setFontSize(9.8);
  pdf.setTextColor(30, 41, 59);
  pdf.text(
    `Kelas ${payload.kelas} · Periode: ${payload.bulanLabel} · Semester ${payload.semester} · TP ${payload.tahunPelajaran}`,
    pageWidth / 2,
    48.5,
    { align: 'center' }
  );

  let cursorY = 53;

  const ensureSpace = (neededMm: number) => {
    if (cursorY + neededMm > pageHeight - 18) {
      pdf.addPage();
      cursorY = 16;
    }
  };

  const drawSectionHeading = (numLabel: string, title: string) => {
    ensureSpace(22);
    pdf.setFillColor(234, 245, 236);
    pdf.setDrawColor(203, 227, 208);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(marginX, cursorY, contentW, 7.2, 1, 1, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.2);
    pdf.setTextColor(20, 83, 45);
    pdf.text(`${numLabel}. ${title}`, marginX + 3, cursorY + 4.9);
    cursorY += 9.5;
  };

  let sectionCounter = 1;

  // --- 1. Identitas & Ringkasan Kelas ---
  if (payload.sections.identitasKelas) {
    drawSectionHeading(String(sectionCounter++), `Identitas & Ringkasan Kelas (${payload.kelas})`);
    const labelW = isLandscape ? 42 : 34;
    const valW = (contentW - labelW * 2) / 2;

    autoTable(pdf, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8.3,
        cellPadding: 2.2,
        lineColor: [203, 227, 208],
        lineWidth: 0.2,
        textColor: [15, 23, 42],
      },
      body: [
        [
          'Kelas Binaan',
          payload.kelas,
          'Wali Kelas',
          `${payload.waliKelasNama || '-'} (NIP: ${payload.waliKelasNip || '-'})`,
        ],
        [
          'Kompetensi Keahlian',
          payload.dataKelasInfo.kompetensiKeahlian || '-',
          'Ruang / Ketua Kelas',
          `${payload.dataKelasInfo.ruangKelas || '-'} / ${payload.dataKelasInfo.ketuaKelas || '-'}`,
        ],
        [
          'Komposisi Siswa',
          `${payload.dataKelasInfo.totalSiswa} siswa (L: ${payload.dataKelasInfo.jumlahLaki}, P: ${payload.dataKelasInfo.jumlahPerempuan})`,
          'Ringkasan Akademik',
          `Rata-Rata Nilai: ${payload.nilaiSummary.scoredCount > 0 ? payload.nilaiSummary.classAvg : '-'} · Tuntas KKM (${payload.kkmDefault}): ${payload.nilaiSummary.tuntasCount}/${payload.nilaiSummary.scoredCount}`,
        ],
        [
          'Kehadiran Periode',
          payload.presensiTotals.total > 0
            ? `${payload.presensiTotals.avgPct}% (Target min. ${payload.dataKelasInfo.targetKehadiran}%)`
            : 'Belum ada log presensi pada periode ini',
          'Motto / Budaya Kelas',
          payload.dataKelasInfo.mottoKelas || '-',
        ],
      ],
      columnStyles: {
        0: { fontStyle: 'bold', fillColor: [247, 252, 248], cellWidth: labelW },
        1: { cellWidth: valW },
        2: { fontStyle: 'bold', fillColor: [247, 252, 248], cellWidth: labelW },
        3: { cellWidth: valW },
      },
    });
    cursorY = ((pdf as any).lastAutoTable?.finalY || cursorY + 28) + 6;
  }

  // --- 2. Rekapitulasi Presensi Kelas ---
  if (payload.sections.rekapPresensi) {
    drawSectionHeading(
      String(sectionCounter++),
      `Rekapitulasi Presensi Siswa (${payload.bulanLabel})`
    );

    const bodyRows =
      payload.presensiRows.length > 0
        ? payload.presensiRows.map((r, idx) => [
            String(idx + 1),
            r.nis_nisn || '-',
            r.nama_siswa,
            String(r.hadir),
            String(r.sakit),
            String(r.izin),
            String(r.alpa),
            String(r.total),
            r.persentase_teks,
            r.status_kehadiran,
          ])
        : [['-', '-', 'Belum ada data siswa atau presensi pada periode ini.', '0', '0', '0', '0', '0', '-', '-']];

    autoTable(pdf, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [['No', 'NIS / NISN', 'Nama Siswa', 'Hadir', 'Sakit', 'Izin', 'Alpa', 'Total', '% Hadir', 'Status']],
      body: bodyRows,
      foot:
        payload.presensiRows.length > 0
          ? [
              [
                '',
                '',
                'TOTAL / RATA-RATA KELAS',
                String(payload.presensiTotals.hadir),
                String(payload.presensiTotals.sakit),
                String(payload.presensiTotals.izin),
                String(payload.presensiTotals.alpa),
                String(payload.presensiTotals.total),
                payload.presensiTotals.total > 0 ? `${payload.presensiTotals.avgPct}%` : '-',
                '',
              ],
            ]
          : undefined,
      styles: {
        font: 'helvetica',
        fontSize: 8.1,
        cellPadding: 2,
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
        textColor: [15, 23, 42],
        valign: 'middle',
      },
      headStyles: {
        fillColor: [20, 83, 45],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center',
      },
      footStyles: {
        fillColor: [234, 245, 236],
        textColor: [20, 83, 45],
        fontStyle: 'bold',
        halign: 'center',
      },
      alternateRowStyles: { fillColor: [247, 252, 248] },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        1: { halign: 'center', cellWidth: isLandscape ? 26 : 22 },
        2: { halign: 'left', fontStyle: 'bold' },
        3: { halign: 'center', cellWidth: 12 },
        4: { halign: 'center', cellWidth: 12 },
        5: { halign: 'center', cellWidth: 11 },
        6: { halign: 'center', cellWidth: 11 },
        7: { halign: 'center', cellWidth: 12 },
        8: { halign: 'center', cellWidth: 15, fontStyle: 'bold' },
        9: { halign: 'left', cellWidth: isLandscape ? 32 : 26 },
      },
    });
    cursorY = ((pdf as any).lastAutoTable?.finalY || cursorY + 25) + 6;
  }

  // --- 3. Rekapitulasi Nilai & Peringkat Kelas ---
  if (payload.sections.rekapNilai) {
    drawSectionHeading(
      String(sectionCounter++),
      `Rekapitulasi Nilai & Ketuntasan Kelas (Semester ${payload.semester} · KKM ${payload.kkmDefault})`
    );

    const nilaiBody =
      payload.nilaiRows.length > 0
        ? payload.nilaiRows.map((r) => [
            String(r.peringkat),
            r.nis_nisn || '-',
            r.nama_siswa,
            String(r.avg_formatif),
            String(r.avg_sumatif),
            String(r.avg_praktik),
            String(r.avg_proyek),
            String(r.avg_sikap),
            String(r.rata_nilai_akhir),
            r.predikat,
            r.status_kkm,
          ])
        : [['-', '-', 'Belum ada data nilai untuk kelas ini.', '-', '-', '-', '-', '-', '-', '-', '-']];

    autoTable(pdf, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [
        [
          'Rank',
          'NIS',
          'Nama Siswa',
          'Formatif',
          'Sumatif',
          'Praktik',
          'Proyek',
          'Sikap',
          'Akhir',
          'Predikat',
          'Ketuntasan',
        ],
      ],
      body: nilaiBody,
      styles: {
        font: 'helvetica',
        fontSize: isLandscape ? 8.1 : 7.4,
        cellPadding: isLandscape ? 2 : 1.7,
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
        textColor: [15, 23, 42],
        valign: 'middle',
      },
      headStyles: {
        fillColor: [20, 83, 45],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center',
      },
      alternateRowStyles: { fillColor: [247, 252, 248] },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10, fontStyle: 'bold' },
        1: { halign: 'center', cellWidth: isLandscape ? 24 : 18 },
        2: { halign: 'left', fontStyle: 'bold' },
        3: { halign: 'center', cellWidth: isLandscape ? 16 : 13 },
        4: { halign: 'center', cellWidth: isLandscape ? 16 : 13 },
        5: { halign: 'center', cellWidth: isLandscape ? 16 : 13 },
        6: { halign: 'center', cellWidth: isLandscape ? 16 : 13 },
        7: { halign: 'center', cellWidth: isLandscape ? 14 : 11 },
        8: { halign: 'center', cellWidth: isLandscape ? 15 : 12, fontStyle: 'bold' },
        9: { halign: 'left', cellWidth: isLandscape ? 32 : 24 },
        10: { halign: 'center', cellWidth: isLandscape ? 24 : 20 },
      },
    });
    cursorY = ((pdf as any).lastAutoTable?.finalY || cursorY + 25) + 6;
  }

  // --- 4. Pembinaan, Prestasi, Pelanggaran, Kasus & Mutasi ---
  if (payload.sections.pembinaanBulanan) {
    drawSectionHeading(
      String(sectionCounter++),
      `Laporan Pembinaan, Prestasi, Pelanggaran, Kasus & Mutasi (${payload.bulanLabel})`
    );

    // 4a. Prestasi
    ensureSpace(18);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(20, 83, 45);
    pdf.text(`A. Data Prestasi Siswa (${payload.prestasiRows.length} catatan)`, marginX, cursorY);
    cursorY += 2.5;
    autoTable(pdf, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [['No', 'Tanggal', 'Nama Siswa', 'Prestasi / Kejuaraan', 'Tingkat', 'Peringkat']],
      body:
        payload.prestasiRows.length > 0
          ? payload.prestasiRows.map((r, i) => [
              String(i + 1),
              r.tanggal || '-',
              r.nama_siswa,
              r.nama_prestasi,
              r.tingkat || '-',
              r.peringkat || '-',
            ])
          : [['-', '-', 'Tidak ada catatan prestasi pada periode ini.', '-', '-', '-']],
      styles: { font: 'helvetica', fontSize: 7.9, cellPadding: 1.8, lineColor: [203, 213, 225], lineWidth: 0.2 },
      headStyles: { fillColor: [22, 101, 52], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [247, 252, 248] },
      columnStyles: { 0: { halign: 'center', cellWidth: 9 }, 1: { halign: 'center', cellWidth: 22 } },
    });
    cursorY = ((pdf as any).lastAutoTable?.finalY || cursorY + 15) + 4;

    // 4b. Pelanggaran
    ensureSpace(18);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(20, 83, 45);
    pdf.text(`B. Data Pelanggaran & Poin Siswa (${payload.pelanggaranRows.length} catatan)`, marginX, cursorY);
    cursorY += 2.5;
    autoTable(pdf, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [['No', 'Tanggal', 'Nama Siswa', 'Jenis Pelanggaran', 'Kategori', 'Poin', 'Status']],
      body:
        payload.pelanggaranRows.length > 0
          ? payload.pelanggaranRows.map((r, i) => [
              String(i + 1),
              r.tanggal || '-',
              r.nama_siswa,
              r.jenis_pelanggaran,
              r.kategori || '-',
              String(r.poin ?? 0),
              r.status_tindak_lanjut || '-',
            ])
          : [['-', '-', 'Tidak ada catatan pelanggaran pada periode ini.', '-', '-', '0', '-']],
      styles: { font: 'helvetica', fontSize: 7.9, cellPadding: 1.8, lineColor: [203, 213, 225], lineWidth: 0.2 },
      headStyles: { fillColor: [22, 101, 52], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [247, 252, 248] },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        1: { halign: 'center', cellWidth: 22 },
        5: { halign: 'center', cellWidth: 12, fontStyle: 'bold' },
      },
    });
    cursorY = ((pdf as any).lastAutoTable?.finalY || cursorY + 15) + 4;

    // 4c. Buku Kasus
    ensureSpace(18);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(20, 83, 45);
    pdf.text(`C. Buku Kasus & Konseling Siswa (${payload.kasusRows.length} catatan)`, marginX, cursorY);
    cursorY += 2.5;
    autoTable(pdf, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [['No', 'Tanggal', 'Nama Siswa', 'Kategori Kasus', 'Uraian Singkat', 'Status']],
      body:
        payload.kasusRows.length > 0
          ? payload.kasusRows.map((r, i) => [
              String(i + 1),
              r.tanggal || '-',
              r.nama_siswa,
              r.kategori_kasus || '-',
              r.uraian_kasus || '-',
              r.status_penanganan || '-',
            ])
          : [['-', '-', 'Tidak ada catatan kasus siswa pada periode ini.', '-', '-', '-']],
      styles: { font: 'helvetica', fontSize: 7.9, cellPadding: 1.8, lineColor: [203, 213, 225], lineWidth: 0.2 },
      headStyles: { fillColor: [22, 101, 52], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [247, 252, 248] },
      columnStyles: { 0: { halign: 'center', cellWidth: 9 }, 1: { halign: 'center', cellWidth: 22 } },
    });
    cursorY = ((pdf as any).lastAutoTable?.finalY || cursorY + 15) + 4;

    // 4d. Buku Mutasi
    ensureSpace(18);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(20, 83, 45);
    pdf.text(`D. Buku Mutasi Siswa (${payload.mutasiRows.length} catatan)`, marginX, cursorY);
    cursorY += 2.5;
    autoTable(pdf, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [['No', 'Tanggal', 'Jenis Mutasi', 'Nama Siswa', 'Asal / Tujuan', 'Alasan']],
      body:
        payload.mutasiRows.length > 0
          ? payload.mutasiRows.map((r, i) => [
              String(i + 1),
              r.tanggal || '-',
              r.jenis_mutasi || '-',
              r.nama_siswa,
              r.sekolah_asal_tujuan || '-',
              r.alasan || '-',
            ])
          : [['-', '-', '-', 'Tidak ada mutasi siswa pada periode ini.', '-', '-']],
      styles: { font: 'helvetica', fontSize: 7.9, cellPadding: 1.8, lineColor: [203, 213, 225], lineWidth: 0.2 },
      headStyles: { fillColor: [22, 101, 52], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [247, 252, 248] },
      columnStyles: { 0: { halign: 'center', cellWidth: 9 }, 1: { halign: 'center', cellWidth: 22 } },
    });
    cursorY = ((pdf as any).lastAutoTable?.finalY || cursorY + 15) + 6;
  }

  // --- 5. Catatan Wali Kelas ---
  if (payload.sections.catatanWali) {
    drawSectionHeading(
      String(sectionCounter++),
      `Catatan Wali Kelas (${payload.catatanWaliRows.length} siswa)`
    );
    autoTable(pdf, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [['No', 'NIS / NISN', 'Nama Siswa', 'Keputusan', 'Catatan Wali Kelas']],
      body:
        payload.catatanWaliRows.length > 0
          ? payload.catatanWaliRows.map((r, i) => [
              String(i + 1),
              r.nis_nisn || '-',
              r.nama_siswa,
              r.status_kenaikan || '-',
              r.catatan_wali || '-',
            ])
          : [['-', '-', 'Belum ada catatan wali kelas yang tersimpan.', '-', '-']],
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 2, lineColor: [203, 213, 225], lineWidth: 0.2 },
      headStyles: { fillColor: [20, 83, 45], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [247, 252, 248] },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        1: { halign: 'center', cellWidth: 22 },
        2: { fontStyle: 'bold', cellWidth: isLandscape ? 46 : 36 },
        3: { cellWidth: isLandscape ? 38 : 30 },
      },
    });
    cursorY = ((pdf as any).lastAutoTable?.finalY || cursorY + 20) + 6;
  }

  // --- Official Signature Block ---
  let signY = cursorY + 4;
  if (signY + 42 > pageHeight - 14) {
    pdf.addPage();
    signY = 22;
  }

  const formattedDate = formatTanggalIndonesia(payload.tanggalLaporan);
  const leftX = marginX + 6;
  const rightX = pageWidth / 2 + 16;

  pdf.setFont('times', 'normal');
  pdf.setFontSize(9.8);
  pdf.setTextColor(15, 23, 42);

  pdf.text('Mengetahui,', leftX, signY);
  pdf.text(`Kepala ${meta.namaSekolah}`, leftX, signY + 4.8);
  pdf.setFont('times', 'bold');
  pdf.text(meta.kepalaSekolah || '........................................', leftX, signY + 24);
  pdf.setFont('times', 'normal');
  pdf.text(
    `NIP. ${meta.nipKepalaSekolah && meta.nipKepalaSekolah !== '-' ? meta.nipKepalaSekolah : '..............................'}`,
    leftX,
    signY + 28.8
  );

  pdf.text(`Karangpucung, ${formattedDate}`, rightX, signY);
  pdf.text(`Wali Kelas ${payload.kelas}`, rightX, signY + 4.8);
  pdf.setFont('times', 'bold');
  pdf.text(payload.waliKelasNama || meta.namaGuru || '........................................', rightX, signY + 24);
  pdf.setFont('times', 'normal');
  pdf.text(
    `NIP/NUPTK. ${payload.waliKelasNip && payload.waliKelasNip !== '-' ? payload.waliKelasNip : '..............................'}`,
    rightX,
    signY + 28.8
  );

  // --- Page Footers ---
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `Laporan Administrasi Wali Kelas ${payload.kelas} · ${payload.bulanLabel} · ${meta.namaSekolah}`,
      marginX,
      pageHeight - 8
    );
    pdf.text(`Halaman ${p} dari ${totalPages}`, pageWidth - marginX, pageHeight - 8, {
      align: 'right',
    });
  }

  const safeClass = payload.kelas.replace(/[^a-zA-Z0-9]+/g, '_');
  const safePeriod = payload.bulanSlug.replace(/[^a-zA-Z0-9_-]+/g, '_');
  pdf.save(`Laporan_Wali_Kelas_${safeClass}_${safePeriod}.pdf`);
}




