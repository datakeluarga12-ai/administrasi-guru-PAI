import { GenerateContentParameters, GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export type GeminiTextModel = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

export class AiServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'AiServiceError';
    this.statusCode = statusCode;
  }
}

const RETRY_DELAYS_MS = [0, 350, 1100, 2200, 3500];
const MODEL_COOLDOWN_MS = 90_000;
const MAX_CONCURRENT_AI_CALLS = 4;

const modelCooldownUntil: Record<GeminiTextModel, number> = {
  'gemini-4-hydrogen': 0,
  'gemini-3.1-flash-lite': 0,
};

let activeCalls = 0;
const waitQueue: Array<() => void> = [];

async function acquireAiSlot(): Promise<() => void> {
  if (activeCalls < MAX_CONCURRENT_AI_CALLS) {
    activeCalls++;
    return releaseAiSlot;
  }
  await new Promise<void>((resolve) => {
    waitQueue.push(resolve);
  });
  activeCalls++;
  return releaseAiSlot;
}

function releaseAiSlot() {
  activeCalls = Math.max(0, activeCalls - 1);
  const next = waitQueue.shift();
  if (next) next();
}

function markModelUnhealthy(model: GeminiTextModel) {
  modelCooldownUntil[model] = Date.now() + MODEL_COOLDOWN_MS;
}

function clearModelUnhealthy(model: GeminiTextModel) {
  modelCooldownUntil[model] = 0;
}

function isModelHealthy(model: GeminiTextModel): boolean {
  return Date.now() >= modelCooldownUntil[model];
}

function getAttemptSequence(mode: 'quality' | 'fast'): GeminiTextModel[] {
  const primary: GeminiTextModel = mode === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
  const secondary: GeminiTextModel = primary === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

  // If primary recently returned 503/429/timeout and secondary is healthy, route to secondary first
  if (!isModelHealthy(primary) && isModelHealthy(secondary)) {
    return [secondary, secondary, primary, secondary, primary];
  }

  if (mode === 'fast') {
    return ['gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
  }
  return ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
}

export function getThinkingConfigForModel(model: GeminiTextModel) {
  if (model === 'gemini-3.1-flash-lite') {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  return { thinkingLevel: ThinkingLevel.LOW };
}

function getAiClient(timeoutMs = 45_000): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new AiServiceError('GEMINI_API_KEY belum dikonfigurasi pada panel Settings > Secrets.', 503);
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      headers: {
        'User-Agent': 'pai-smkn-karangpucung',
      },
    },
  });
}

function isRetryableError(err: any): boolean {
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  if (status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = String(err?.message || '').toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('resource_exhausted') ||
    msg.includes('deadline') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('etimedout') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('socket hang up') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('tidak dapat dibaca sebagai json') ||
    msg.includes('respons ai kosong') ||
    msg.includes('respons ai belum lengkap')
  );
}

function isFatalKeyOrPermissionError(err: any): boolean {
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  const lower = String(err?.message || '').toLowerCase();
  return (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('gemini_api_key belum dikonfigurasi') ||
    status === 401 ||
    status === 403
  );
}

export function formatAiError(err: any): AiServiceError {
  if (err instanceof AiServiceError) return err;
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  const raw = String(err?.message || '');
  const lower = raw.toLowerCase();

  if ((status === 400 || lower.includes('400')) && lower.includes('api_key_invalid')) {
    return new AiServiceError('API key Gemini tidak valid. Silakan periksa konfigurasi pada Settings > Secrets.', 400);
  }
  if (status === 403 || lower.includes('permission_denied')) {
    return new AiServiceError('Izin akses Gemini API ditolak. Periksa API key pada Settings > Secrets.', 403);
  }
  if (status === 429 || lower.includes('resource_exhausted')) {
    return new AiServiceError(
      'Kuota permintaan AI sementara penuh. Sistem sudah mencoba model cadangan—tunggu beberapa detik lalu tekan Coba Lagi.',
      429
    );
  }
  if (status === 503 || lower.includes('unavailable') || lower.includes('high demand') || lower.includes('overloaded')) {
    return new AiServiceError(
      'Server AI sedang mengalami lonjakan permintaan sementara. Silakan tunggu beberapa detik lalu tekan Coba Lagi.',
      503
    );
  }
  if (status === 504 || lower.includes('timeout') || lower.includes('timed out') || lower.includes('deadline')) {
    return new AiServiceError(
      'Waktu tunggu respons AI habis karena koneksi/server padat. Silakan tekan Coba Lagi.',
      504
    );
  }
  return new AiServiceError(raw || 'Terjadi kendala saat menghubungi layanan AI.', status >= 400 && status < 600 ? status : 500);
}

function sleep(ms: number, signal?: AbortSignal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiServiceError('Permintaan dibatalkan.', 499));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AiServiceError('Permintaan dibatalkan.', 499));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, externalSignal?: AbortSignal): Promise<T> {
  if (externalSignal?.aborted) {
    throw new AiServiceError('Permintaan dibatalkan.', 499);
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new AiServiceError(`Batas waktu AI (${Math.round(timeoutMs / 1000)} detik) tercapai.`, 504));
        }, timeoutMs);
        externalSignal?.addEventListener(
          'abort',
          () => {
            if (timer) clearTimeout(timer);
            reject(new AiServiceError('Permintaan dibatalkan.', 499));
          },
          { once: true }
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateWithFallback(
  buildParams: (model: GeminiTextModel) => GenerateContentParameters,
  mode: 'quality' | 'fast' = 'quality',
  timeoutMs = 35_000,
  externalSignal?: AbortSignal
): Promise<string> {
  const ai = getAiClient(timeoutMs);
  const sequence = getAttemptSequence(mode);
  let lastError: any = null;

  const release = await acquireAiSlot();
  try {
    for (let i = 0; i < sequence.length; i++) {
      if (externalSignal?.aborted) {
        throw new AiServiceError('Permintaan dibatalkan.', 499);
      }
      const model = sequence[i];
      const baseDelay = RETRY_DELAYS_MS[i] ?? 2000;
      if (baseDelay > 0) {
        const jitter = Math.floor(Math.random() * 300);
        await sleep(baseDelay + jitter, externalSignal);
      }

      const attemptController = new AbortController();
      const onExternalAbort = () => attemptController.abort();
      externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

      try {
        const params = buildParams(model);
        const response = await withTimeout(
          ai.models.generateContent({
            ...params,
            config: {
              ...params.config,
              abortSignal: attemptController.signal,
            },
          }),
          timeoutMs,
          externalSignal
        );
        const text = (response.text ?? '').trim();
        if (text) {
          clearModelUnhealthy(model);
          return text;
        }
        lastError = new AiServiceError('Respons AI kosong.', 503);
      } catch (err: any) {
        attemptController.abort();
        lastError = err;
        if (externalSignal?.aborted) {
          throw new AiServiceError('Permintaan dibatalkan.', 499);
        }
        const status = Number(err?.status || err?.statusCode || err?.code || 0);
        console.warn(
          `[AI retry ${i + 1}/${sequence.length}] model=${model} status=${status || 'err'}`,
          String(err?.message || '').slice(0, 180)
        );
        if (status === 429 || status === 503 || status === 504 || String(err?.message || '').toLowerCase().includes('timeout')) {
          markModelUnhealthy(model);
        }
        if (isFatalKeyOrPermissionError(err)) {
          throw formatAiError(err);
        }
      } finally {
        externalSignal?.removeEventListener('abort', onExternalAbort);
      }
    }
  } finally {
    release();
  }

  throw formatAiError(lastError);
}

function parseJsonResponse<T>(raw: string): T {
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) {
    throw new Error('Format respons AI kosong.');
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstObj = cleaned.indexOf('{');
    const firstArr = cleaned.indexOf('[');
    const startIdx =
      firstObj === -1 ? firstArr : firstArr === -1 ? firstObj : Math.min(firstObj, firstArr);
    const lastObj = cleaned.lastIndexOf('}');
    const lastArr = cleaned.lastIndexOf(']');
    const endIdx = Math.max(lastObj, lastArr);
    if (startIdx >= 0 && endIdx > startIdx) {
      const sliced = cleaned.slice(startIdx, endIdx + 1).replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(sliced) as T;
    }
    throw new Error('Format respons AI tidak dapat dibaca sebagai JSON.');
  }
}

async function generateJsonWithFallback<T>(
  buildParams: (model: GeminiTextModel) => GenerateContentParameters,
  validate: (parsed: T) => boolean,
  mode: 'quality' | 'fast' = 'quality',
  timeoutMs = 35_000,
  externalSignal?: AbortSignal
): Promise<T> {
  const ai = getAiClient(timeoutMs);
  const sequence = getAttemptSequence(mode);
  let lastError: any = null;

  const release = await acquireAiSlot();
  try {
    for (let i = 0; i < sequence.length; i++) {
      if (externalSignal?.aborted) {
        throw new AiServiceError('Permintaan dibatalkan.', 499);
      }
      const model = sequence[i];
      const baseDelay = RETRY_DELAYS_MS[i] ?? 2000;
      if (baseDelay > 0) {
        const jitter = Math.floor(Math.random() * 300);
        await sleep(baseDelay + jitter, externalSignal);
      }

      const attemptController = new AbortController();
      const onExternalAbort = () => attemptController.abort();
      externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

      try {
        const params = buildParams(model);
        const response = await withTimeout(
          ai.models.generateContent({
            ...params,
            config: {
              ...params.config,
              abortSignal: attemptController.signal,
            },
          }),
          timeoutMs,
          externalSignal
        );
        const text = (response.text ?? '').trim();
        if (!text) {
          throw new AiServiceError('Respons AI kosong.', 503);
        }
        const parsed = parseJsonResponse<T>(text);
        if (!validate(parsed)) {
          throw new AiServiceError('Respons AI belum lengkap. Mencoba ulang...', 503);
        }
        clearModelUnhealthy(model);
        return parsed;
      } catch (err: any) {
        attemptController.abort();
        lastError = err;
        if (externalSignal?.aborted) {
          throw new AiServiceError('Permintaan dibatalkan.', 499);
        }
        const status = Number(err?.status || err?.statusCode || err?.code || 0);
        console.warn(
          `[AI JSON retry ${i + 1}/${sequence.length}] model=${model} status=${status || 'err'}`,
          String(err?.message || '').slice(0, 180)
        );
        if (status === 429 || status === 503 || status === 504 || String(err?.message || '').toLowerCase().includes('timeout')) {
          markModelUnhealthy(model);
        }
        if (isFatalKeyOrPermissionError(err)) {
          throw formatAiError(err);
        }
        if (!isRetryableError(err) && i >= sequence.length - 1) {
          throw formatAiError(err);
        }
      } finally {
        externalSignal?.removeEventListener('abort', onExternalAbort);
      }
    }
  } finally {
    release();
  }

  throw formatAiError(lastError);
}

export async function generateModulAjarAI(params: {
  judul_modul: string;
  kelas: string;
  fase: string;
  alokasi_waktu: string;
  semester?: string;
}) {
  const prompt = `Susun draf lengkap Modul Ajar Pendidikan Agama Islam dan Budi Pekerti (Kurikulum Merdeka) untuk jenjang SMK (SMK Negeri Karangpucung).
Parameter:
- Judul Materi/Modul: ${params.judul_modul}
- Kelas: ${params.kelas}
- Fase: ${params.fase}
- Alokasi Waktu: ${params.alokasi_waktu}
- Semester: ${params.semester || 'Ganjil'}
- Tahun Pelajaran: 2026/2027

Ketentuan:
1. Kontekstual dengan kehidupan siswa SMK (vokasi, etos kerja, praktik kerja industri, karakter Islami).
2. Sertakan ayat Al-Qur'an atau hadis relevan beserta artinya pada materi pembelajaran bila sesuai.
3. Bahasa Indonesia baku, sistematis, padat (2–4 kalimat atau poin inti per bagian), dan siap pakai untuk administrasi guru SMK.`;

  return generateJsonWithFallback<Record<string, string>>(
    (model) => ({
      model,
      contents: prompt,
      config: {
        thinkingConfig: getThinkingConfigForModel(model),
        systemInstruction:
          'Anda adalah pakar kurikulum Pendidikan Agama Islam dan Budi Pekerti SMK Kurikulum Merdeka Indonesia. Jawab selalu dalam format JSON sesuai skema, ringkas namun substantif (2-4 kalimat atau poin jelas per kolom).',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            kompetensi_awal: { type: Type.STRING },
            karakteristik_siswa: { type: Type.STRING },
            capaian_pembelajaran: { type: Type.STRING },
            tujuan_pembelajaran: { type: Type.STRING },
            pemahaman_bermakna: { type: Type.STRING },
            pertanyaan_pemantik: { type: Type.STRING },
            materi_pembelajaran: { type: Type.STRING },
            metode_pembelajaran: { type: Type.STRING },
            media_sumber: { type: Type.STRING },
            pendahuluan: { type: Type.STRING },
            kegiatan_inti: { type: Type.STRING },
            penutup: { type: Type.STRING },
            asesmen_diagnostik: { type: Type.STRING },
            asesmen_formatif: { type: Type.STRING },
            asesmen_sumatif: { type: Type.STRING },
            diferensiasi: { type: Type.STRING },
            remedial: { type: Type.STRING },
            pengayaan: { type: Type.STRING },
            refleksi_guru_siswa: { type: Type.STRING },
          },
          required: [
            'kompetensi_awal',
            'karakteristik_siswa',
            'capaian_pembelajaran',
            'tujuan_pembelajaran',
            'pemahaman_bermakna',
            'pertanyaan_pemantik',
            'materi_pembelajaran',
            'metode_pembelajaran',
            'media_sumber',
            'pendahuluan',
            'kegiatan_inti',
            'penutup',
            'asesmen_diagnostik',
            'asesmen_formatif',
            'asesmen_sumatif',
            'diferensiasi',
            'remedial',
            'pengayaan',
            'refleksi_guru_siswa',
          ],
        },
      },
    }),
    (obj) => Boolean(obj && typeof obj === 'object' && Object.keys(obj).length >= 8),
    'quality',
    45_000
  );
}

async function generateSoalBatch(
  params: {
    judul_materi: string;
    kelas: string;
    startNum: number;
    count: number;
    bentuk_soal: string;
    tingkat_kesulitan: string;
  },
  signal?: AbortSignal
) {
  const isUraian = params.bentuk_soal === 'Uraian';
  const prompt = `Buat tepat ${params.count} butir soal ${params.bentuk_soal} Pendidikan Agama Islam dan Budi Pekerti SMK (SMK Negeri Karangpucung) dengan penomoran mulai dari ${params.startNum}.
Materi: ${params.judul_materi}
Kelas: ${params.kelas}
Tingkat Kesulitan: ${params.tingkat_kesulitan}

Aturan Wajib:
1. Kontekstual dengan kehidupan siswa SMK (bengkel, laboratorium, PKL/magang, etika digital, pergaulan remaja SMK).
2. ${
    isUraian
      ? 'Untuk bentuk Uraian, kosongkan string opsi_a sampai opsi_e (""), isi kunci_jawaban dengan pokok-pokok jawaban benar yang jelas.'
      : 'Untuk Pilihan Ganda, WAJIB memiliki 5 opsi A, B, C, D, E yang logis dan homogen. Kunci jawaban harus satu huruf tepat (A, B, C, D, atau E), akurat secara keilmuan PAI, dan sebarannya harus bervariasi serta proporsional antara A, B, C, D, dan E.'
  }
3. Sertakan dalil_relevan (nama surat/ayat atau hadis yang relevan beserta inti artinya jika sesuai materi; jika tidak memerlukan dalil khusus tuliskan konteks prinsip syariahnya).
4. Sertakan pembahasan yang ringkas, jelas, dan mendidik (1-2 kalimat).
5. Skor per soal: ${isUraian ? 10 : 2}.`;

  return generateJsonWithFallback<any[]>(
    (model) => ({
      model,
      contents: prompt,
      config: {
        thinkingConfig: getThinkingConfigForModel(model),
        systemInstruction:
          'Anda adalah penyusun soal asesmen PAI dan Budi Pekerti SMK profesional berstandar Kurikulum Merdeka dan HOTS. Keluarkan JSON array valid sesuai jumlah soal diminta.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              nomor_soal: { type: Type.INTEGER },
              pertanyaan: { type: Type.STRING },
              opsi_a: { type: Type.STRING },
              opsi_b: { type: Type.STRING },
              opsi_c: { type: Type.STRING },
              opsi_d: { type: Type.STRING },
              opsi_e: { type: Type.STRING },
              kunci_jawaban: { type: Type.STRING },
              tingkat_kesulitan: { type: Type.STRING },
              dalil_relevan: { type: Type.STRING },
              pembahasan: { type: Type.STRING },
              skor: { type: Type.NUMBER },
            },
            required: [
              'nomor_soal',
              'pertanyaan',
              'opsi_a',
              'opsi_b',
              'opsi_c',
              'opsi_d',
              'opsi_e',
              'kunci_jawaban',
              'tingkat_kesulitan',
              'dalil_relevan',
              'pembahasan',
              'skor',
            ],
          },
        },
      },
    }),
    (arr) => Array.isArray(arr) && arr.length > 0 && Boolean(arr[0]?.pertanyaan),
    'quality',
    40_000,
    signal
  );
}

export async function generateSoalAI(params: {
  judul_materi: string;
  kelas: string;
  jumlah_soal: number;
  bentuk_soal: string;
  tingkat_kesulitan: string;
  onBatch?: (info: { batch: any[]; completed: number; total: number }) => void;
  signal?: AbortSignal;
}) {
  const total = Math.max(1, Math.min(50, Math.floor(params.jumlah_soal)));
  const batchSize = 10;
  const specs: Array<{ startNum: number; count: number; index: number }> = [];
  for (let offset = 0; offset < total; offset += batchSize) {
    specs.push({
      startNum: offset + 1,
      count: Math.min(batchSize, total - offset),
      index: specs.length,
    });
  }

  const batchResults: any[][] = new Array(specs.length).fill(null).map(() => []);
  let completedCount = 0;
  const workerConcurrency = Math.min(2, specs.length);
  let cursor = 0;

  async function worker() {
    while (cursor < specs.length) {
      if (params.signal?.aborted) {
        throw new AiServiceError('Pembuatan soal dibatalkan.', 499);
      }
      const spec = specs[cursor++];
      const batch = await generateSoalBatch(
        {
          judul_materi: params.judul_materi,
          kelas: params.kelas,
          startNum: spec.startNum,
          count: spec.count,
          bentuk_soal: params.bentuk_soal,
          tingkat_kesulitan: params.tingkat_kesulitan,
        },
        params.signal
      );
      batchResults[spec.index] = Array.isArray(batch) ? batch : [];
      completedCount += batchResults[spec.index].length;
      params.onBatch?.({
        batch: batchResults[spec.index],
        completed: Math.min(total, completedCount),
        total,
      });
    }
  }

  await Promise.all(Array.from({ length: workerConcurrency }, () => worker()));

  const merged = batchResults.flat();
  return merged.map((item, idx) => ({
    ...item,
    nomor_soal: idx + 1,
  }));
}

function buildAsistenPrompt(params: {
  jenis_tugas: string;
  kelas: string;
  fase: string;
  semester: string;
  topik_atau_konteks: string;
  instruksi_tambahan?: string;
}) {
  return `Susun isi dokumen resmi administrasi Pendidikan Agama Islam dan Budi Pekerti SMK Negeri Karangpucung (Tahun Pelajaran 2026/2027, Kurikulum Merdeka):
- Jenis Dokumen: ${params.jenis_tugas}
- Fase / Kelas: ${params.fase} / ${params.kelas}
- Semester: ${params.semester}
- Materi / Topik / Data Konteks: ${params.topik_atau_konteks}
- Instruksi Tambahan: ${params.instruksi_tambahan || 'Sesuaikan dengan standar Kurikulum Merdeka SMK dan dunia kerja/vokasi.'}

Aturan Pemformatan Wajib:
1. JANGAN tulis kalimat pembuka atau penutup percakapan (seperti "Berikut adalah draf...", "Semoga membantu", atau catatan kaki AI).
2. JANGAN tulis ulang Kop Surat sekolah atau blok tanda tangan di akhir (karena Kop Surat berlogo resmi dan tanda tangan sudah dicetak otomatis oleh sistem).
3. Mulai langsung dengan bagian utama dokumen menggunakan subjudul bertingkat (## dan ###) yang rapi.
4. Untuk data terstruktur (Prota, Promes, ATP, Kisi-kisi, Rubrik Penilaian, Analisis Nilai, Jadwal Remedial/Pengayaan), WAJIB gunakan tabel Markdown yang rapi dengan pemisah | --- | dan isi sel yang ringkas serta jelas.
5. Gunakan bahasa Indonesia baku, sistematis, dan siap cetak.`;
}

export async function generateAsistenAI(params: {
  jenis_tugas: string;
  kelas: string;
  fase: string;
  semester: string;
  topik_atau_konteks: string;
  instruksi_tambahan?: string;
}) {
  const prompt = buildAsistenPrompt(params);

  return generateWithFallback(
    (model) => ({
      model,
      contents: prompt,
      config: {
        thinkingConfig: getThinkingConfigForModel(model),
        systemInstruction:
          'Anda adalah Asisten Ahli Administrasi Guru PAI dan Budi Pekerti SMK Kurikulum Merdeka. Keluarkan langsung isi dokumen resmi yang rapi dalam Markdown terstruktur (subjudul ##/###, tabel | ... |, daftar bernomor) tanpa basa-basi pembuka maupun penutup.',
      },
    }),
    'quality',
    50_000
  );
}

export async function streamAsistenAI(
  params: {
    jenis_tugas: string;
    kelas: string;
    fase: string;
    semester: string;
    topik_atau_konteks: string;
    instruksi_tambahan?: string;
  },
  onChunk: (chunkText: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const prompt = buildAsistenPrompt(params);
  const timeoutMs = 60_000;
  const ai = getAiClient(timeoutMs);
  const sequence = getAttemptSequence('quality');
  let lastError: any = null;

  const release = await acquireAiSlot();
  try {
    for (let i = 0; i < sequence.length; i++) {
      if (signal?.aborted) {
        throw new AiServiceError('Permintaan dibatalkan.', 499);
      }
      const model = sequence[i];
      const baseDelay = RETRY_DELAYS_MS[i] ?? 2000;
      if (baseDelay > 0) {
        await sleep(baseDelay + Math.floor(Math.random() * 250), signal);
      }

      const attemptController = new AbortController();
      const onExternalAbort = () => attemptController.abort();
      signal?.addEventListener('abort', onExternalAbort, { once: true });

      let emittedChars = 0;
      let fullText = '';

      try {
        const stream = await withTimeout(
          ai.models.generateContentStream({
            model,
            contents: prompt,
            config: {
              abortSignal: attemptController.signal,
              thinkingConfig: getThinkingConfigForModel(model),
              systemInstruction:
                'Anda adalah Asisten Ahli Administrasi Guru PAI dan Budi Pekerti SMK Kurikulum Merdeka. Keluarkan langsung isi dokumen resmi yang rapi dalam Markdown terstruktur (subjudul ##/###, tabel | ... |, daftar bernomor) tanpa basa-basi pembuka maupun penutup.',
            },
          }),
          25_000,
          signal
        );

        for await (const chunk of stream) {
          if (signal?.aborted) {
            attemptController.abort();
            throw new AiServiceError('Permintaan dibatalkan.', 499);
          }
          const delta = chunk.text ?? '';
          if (delta) {
            emittedChars += delta.length;
            fullText += delta;
            onChunk(delta);
          }
        }

        if (fullText.trim()) {
          clearModelUnhealthy(model);
          return fullText.trim();
        }
        lastError = new AiServiceError('Respons streaming AI kosong.', 503);
      } catch (err: any) {
        attemptController.abort();
        if (signal?.aborted) {
          throw new AiServiceError('Permintaan dibatalkan.', 499);
        }
        lastError = err;
        const status = Number(err?.status || err?.statusCode || err?.code || 0);
        console.warn(
          `[AI stream retry ${i + 1}/${sequence.length}] model=${model} emitted=${emittedChars} status=${status || 'err'}`,
          String(err?.message || '').slice(0, 180)
        );
        if (status === 429 || status === 503 || status === 504) {
          markModelUnhealthy(model);
        }
        if (isFatalKeyOrPermissionError(err)) {
          throw formatAiError(err);
        }
        // If partial text was already streamed mid-response, don't duplicate from scratch; return partial or fail cleanly
        if (emittedChars > 180) {
          return fullText.trim();
        }
      } finally {
        signal?.removeEventListener('abort', onExternalAbort);
      }
    }
  } finally {
    release();
  }

  throw formatAiError(lastError);
}

export async function generateFieldRecommendationsAI(params: {
  moduleTitle: string;
  fieldKey: string;
  fieldLabel: string;
  fieldType: string;
  fieldPlaceholder?: string;
  currentValues: Record<string, string>;
}): Promise<string[]> {
  const contextEntries = Object.entries(params.currentValues)
    .filter(([, v]) => String(v || '').trim() !== '')
    .slice(0, 12)
    .map(([k, v]) => `- ${k}: ${String(v).slice(0, 220)}`)
    .join('\n');

  const typeGuidance =
    params.fieldType === 'number'
      ? 'WAJIB berupa angka bulat positif yang realistis (contoh string angka seperti "3", "6", "9").'
      : params.fieldType === 'date'
      ? 'WAJIB berupa tanggal format YYYY-MM-DD pada tahun pelajaran 2026/2027.'
      : 'Berupa teks bahasa Indonesia baku, ringkas namun substantif, siap pakai untuk dokumen administrasi guru PAI SMK.';

  const prompt = `Berikan tepat 3 pilihan rekomendasi berbeda untuk kolom formulir yang belum diisi berikut pada aplikasi Administrasi Guru PAI SMK Negeri Karangpucung (Kurikulum Merdeka, Tahun Pelajaran 2026/2027).

Modul / Dokumen: ${params.moduleTitle}
Nama Kolom: ${params.fieldLabel} (key: ${params.fieldKey})
Tipe Input: ${params.fieldType}
${params.fieldPlaceholder ? `Contoh Referensi: ${params.fieldPlaceholder}` : ''}

Data Kolom Lain yang Sudah Diisi:
${contextEntries || '(Belum ada kolom lain yang diisi)'}

Aturan Wajib:
1. Hasilkan TEPAT 3 alternatif pilihan rekomendasi yang berbeda, relevan, dan kontekstual dengan PAI & Budi Pekerti jenjang SMK.
2. ${typeGuidance}
3. Jangan sertakan nomor urut di awal teks opsi (langsung isi rekomendasinya).`;

  const parsed = await generateJsonWithFallback<{ recommendations?: unknown[] }>(
    (model) => ({
      model,
      contents: prompt,
      config: {
        thinkingConfig: getThinkingConfigForModel(model),
        systemInstruction:
          'Anda adalah asisten kurator administrasi Guru PAI SMK Kurikulum Merdeka. Keluarkan JSON valid berisi array tepat 3 string rekomendasi siap klik.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommendations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Tepat 3 pilihan rekomendasi siap pakai untuk kolom yang kosong.',
            },
          },
          required: ['recommendations'],
        },
      },
    }),
    (obj) => Array.isArray(obj?.recommendations) && obj.recommendations.length > 0,
    'fast',
    25_000
  );

  const list = Array.isArray(parsed.recommendations)
    ? parsed.recommendations.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  return list.slice(0, 3);
}

export async function fillEmptyFieldsAI(params: {
  moduleTitle: string;
  emptyFields: Array<{ key: string; label: string; type: string; placeholder?: string }>;
  currentValues: Record<string, string>;
}): Promise<Record<string, string>> {
  const filledContext = Object.entries(params.currentValues)
    .filter(([, v]) => String(v || '').trim() !== '')
    .slice(0, 14)
    .map(([k, v]) => `- ${k}: ${String(v).slice(0, 220)}`)
    .join('\n');

  const targetList = params.emptyFields
    .map(
      (f) =>
        `- key: "${f.key}" | label: "${f.label}" | tipe: ${f.type}${f.placeholder ? ` | contoh: "${f.placeholder}"` : ''}`
    )
    .join('\n');

  const prompt = `Lengkapi seluruh kolom yang masih kosong pada formulir administrasi Guru PAI SMK Negeri Karangpucung (Kurikulum Merdeka, Tahun Pelajaran 2026/2027) berikut secara konsisten dan saling nyambung.

Modul / Dokumen: ${params.moduleTitle}

Kolom yang Sudah Diisi Guru (jadikan acuan konteks utama):
${filledContext || '(Belum ada data acuan, buat topik PAI SMK Kurikulum Merdeka yang representatif)'}

Daftar Kolom Kosong yang Wajib Diisi:
${targetList}

Aturan Wajib:
1. Kembalikan JSON array berisi objek { "key": "...", "value": "..." } untuk SETIAP key di daftar kolom kosong di atas.
2. Jika tipe kolom adalah "number", isi "value" HANYA dengan angka (contoh "6").
3. Jika tipe kolom adalah "date", isi "value" dengan format YYYY-MM-DD pada tahun pelajaran 2026/2027.
4. Untuk kolom teks/uraian, gunakan bahasa Indonesia baku, padat, aplikatif untuk siswa SMK, dan selaras satu sama lain.`;

  const rows = await generateJsonWithFallback<Array<{ key?: string; value?: string }>>(
    (model) => ({
      model,
      contents: prompt,
      config: {
        thinkingConfig: getThinkingConfigForModel(model),
        systemInstruction:
          'Anda adalah pakar administrasi pembelajaran Guru PAI SMK Kurikulum Merdeka. Keluarkan JSON array { key, value } yang akurat, ringkas, dan siap simpan.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              key: { type: Type.STRING },
              value: { type: Type.STRING },
            },
            required: ['key', 'value'],
          },
        },
      },
    }),
    (arr) => Array.isArray(arr) && arr.length > 0,
    'fast',
    35_000
  );

  const allowedKeys = new Set(params.emptyFields.map((f) => f.key));
  const result: Record<string, string> = {};
  for (const item of rows) {
    const k = String(item?.key || '').trim();
    const v = String(item?.value ?? '').trim();
    if (k && allowedKeys.has(k) && v) {
      result[k] = v;
    }
  }
  return result;
}
