import 'dotenv/config';
import express, { Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json';
import {
  AiServiceError,
  fillEmptyFieldsAI,
  generateAsistenAI,
  generateFieldRecommendationsAI,
  generateModulAjarAI,
  generateSoalAI,
  streamAsistenAI,
} from './server/ai';
import { registerLocalDataRoutes } from './server/dataRoutes';
import { AuthedRequest, createAuthMiddlewares, registerAuthAndAccountRoutes } from './server/localAuth';

const PORT = 3000;

const firebaseProjectId =
  firebaseConfig?.projectId && firebaseConfig.projectId !== 'remixed-project-id'
    ? firebaseConfig.projectId
    : undefined;

const adminApp = firebaseProjectId
  ? getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseProjectId })
  : null;

const adminAuth = adminApp ? getAdminAuth(adminApp) : null;
const authMiddlewares = createAuthMiddlewares(adminAuth);
const requireAnyAuth = authMiddlewares.requireAnyAuth;

function getHttpStatus(err: unknown, fallback = 500): number {
  if (err instanceof AiServiceError) return err.statusCode;
  const code = Number((err as any)?.statusCode || (err as any)?.status || 0);
  if (code >= 400 && code < 600) return code;
  return fallback;
}

function initSseStream(res: Response): {
  sendEvent: (event: string, data: unknown) => void;
  close: () => void;
  controller: AbortController;
} {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const controller = new AbortController();
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': ping\n\n');
    }
  }, 3000);

  res.on('close', () => {
    clearInterval(heartbeat);
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  return {
    controller,
    sendEvent(event: string, data: unknown) {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    },
    close() {
      clearInterval(heartbeat);
      if (!res.writableEnded) {
        res.end();
      }
    },
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      firebaseProjectConfigured: Boolean(firebaseProjectId),
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  registerAuthAndAccountRoutes(app, authMiddlewares);
  registerLocalDataRoutes(app, authMiddlewares);

  // --- SERVER-SIDE AI ENDPOINTS (Protected by Firebase ID Token or Local Session) ---
  app.post('/api/ai/modul-ajar', requireAnyAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const judul_modul = String(req.body?.judul_modul || '').trim();
      const kelas = String(req.body?.kelas || 'X TKJ 1').trim();
      const fase = String(req.body?.fase || 'Fase E (Kelas X)').trim();
      const alokasi_waktu = String(req.body?.alokasi_waktu || '3 x 45 Menit').trim();
      const semester = String(req.body?.semester || 'Ganjil').trim();

      if (!judul_modul) {
        return res.status(400).json({ error: 'Judul materi modul ajar wajib diisi.' });
      }
      const data = await generateModulAjarAI({ judul_modul, kelas, fase, alokasi_waktu, semester });
      res.json({ data });
    } catch (err: any) {
      res.status(getHttpStatus(err)).json({ error: err?.message || 'Gagal membuat draf Modul Ajar melalui AI.' });
    }
  });

  app.post('/api/ai/soal', requireAnyAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const judul_materi = String(req.body?.judul_materi || '').trim();
      const kelas = String(req.body?.kelas || 'X').trim();
      const jumlah_soal = Number(req.body?.jumlah_soal) || 5;
      const bentuk_soal = String(req.body?.bentuk_soal || 'Pilihan Ganda').trim();
      const tingkat_kesulitan = String(req.body?.tingkat_kesulitan || 'Proporsional (Mudah, Sedang, Sulit)').trim();

      if (!judul_materi) {
        return res.status(400).json({ error: 'Judul materi wajib diisi.' });
      }
      const data = await generateSoalAI({ judul_materi, kelas, jumlah_soal, bentuk_soal, tingkat_kesulitan });
      res.json({ data });
    } catch (err: any) {
      res.status(getHttpStatus(err)).json({ error: err?.message || 'Gagal menyusun soal melalui AI.' });
    }
  });

  app.post('/api/ai/soal/stream', requireAnyAuth, async (req: AuthedRequest, res: Response) => {
    const judul_materi = String(req.body?.judul_materi || '').trim();
    const kelas = String(req.body?.kelas || 'X').trim();
    const jumlah_soal = Math.max(1, Math.min(50, Number(req.body?.jumlah_soal) || 5));
    const bentuk_soal = String(req.body?.bentuk_soal || 'Pilihan Ganda').trim();
    const tingkat_kesulitan = String(req.body?.tingkat_kesulitan || 'Proporsional (Mudah, Sedang, Sulit)').trim();

    if (!judul_materi) {
      return res.status(400).json({ error: 'Judul materi wajib diisi.' });
    }

    const sse = initSseStream(res);
    sse.sendEvent('start', { total: jumlah_soal });

    try {
      const data = await generateSoalAI({
        judul_materi,
        kelas,
        jumlah_soal,
        bentuk_soal,
        tingkat_kesulitan,
        signal: sse.controller.signal,
        onBatch: ({ batch, completed, total }) => {
          sse.sendEvent('progress', { completed, total, batch });
        },
      });
      sse.sendEvent('done', { data });
    } catch (err: any) {
      if (!sse.controller.signal.aborted) {
        sse.sendEvent('error', {
          error: err?.message || 'Gagal menyusun soal melalui AI.',
          statusCode: getHttpStatus(err),
        });
      }
    } finally {
      sse.close();
    }
  });

  app.post('/api/ai/asisten', requireAnyAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const jenis_tugas = String(req.body?.jenis_tugas || '').trim();
      const kelas = String(req.body?.kelas || 'X').trim();
      const fase = String(req.body?.fase || 'Fase E (Kelas X)').trim();
      const semester = String(req.body?.semester || 'Ganjil').trim();
      const topik_atau_konteks = String(req.body?.topik_atau_konteks || '').trim();
      const instruksi_tambahan = String(req.body?.instruksi_tambahan || '').trim();

      if (!jenis_tugas || !topik_atau_konteks) {
        return res.status(400).json({ error: 'Jenis dokumen dan topik/konteks materi wajib diisi.' });
      }
      const text = await generateAsistenAI({
        jenis_tugas,
        kelas,
        fase,
        semester,
        topik_atau_konteks,
        instruksi_tambahan,
      });
      res.json({ text });
    } catch (err: any) {
      res.status(getHttpStatus(err)).json({ error: err?.message || 'Gagal memproses permintaan Asisten AI.' });
    }
  });

  app.post('/api/ai/asisten/stream', requireAnyAuth, async (req: AuthedRequest, res: Response) => {
    const jenis_tugas = String(req.body?.jenis_tugas || '').trim();
    const kelas = String(req.body?.kelas || 'X').trim();
    const fase = String(req.body?.fase || 'Fase E (Kelas X)').trim();
    const semester = String(req.body?.semester || 'Ganjil').trim();
    const topik_atau_konteks = String(req.body?.topik_atau_konteks || '').trim();
    const instruksi_tambahan = String(req.body?.instruksi_tambahan || '').trim();

    if (!jenis_tugas || !topik_atau_konteks) {
      return res.status(400).json({ error: 'Jenis dokumen dan topik/konteks materi wajib diisi.' });
    }

    const sse = initSseStream(res);
    sse.sendEvent('start', { jenis_tugas });

    try {
      const fullText = await streamAsistenAI(
        {
          jenis_tugas,
          kelas,
          fase,
          semester,
          topik_atau_konteks,
          instruksi_tambahan,
        },
        (chunkText) => {
          sse.sendEvent('chunk', { text: chunkText });
        },
        sse.controller.signal
      );
      sse.sendEvent('done', { text: fullText });
    } catch (err: any) {
      if (!sse.controller.signal.aborted) {
        sse.sendEvent('error', {
          error: err?.message || 'Gagal memproses permintaan Asisten AI.',
          statusCode: getHttpStatus(err),
        });
      }
    } finally {
      sse.close();
    }
  });

  app.post('/api/ai/rekomendasi-kolom', requireAnyAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const moduleTitle = String(req.body?.moduleTitle || '').trim().slice(0, 120);
      const fieldKey = String(req.body?.fieldKey || '').trim().slice(0, 80);
      const fieldLabel = String(req.body?.fieldLabel || '').trim().slice(0, 120);
      const fieldType = String(req.body?.fieldType || 'text').trim().slice(0, 30);
      const fieldPlaceholder = String(req.body?.fieldPlaceholder || '').trim().slice(0, 200);
      const rawValues =
        req.body?.currentValues && typeof req.body.currentValues === 'object' ? req.body.currentValues : {};

      if (!moduleTitle || !fieldKey || !fieldLabel) {
        return res.status(400).json({ error: 'Informasi kolom yang akan direkomendasikan tidak lengkap.' });
      }

      const currentValues: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawValues)) {
        if (k === 'passwordHash' || k === 'foto_data_url' || typeof v === 'object') continue;
        const str = String(v ?? '').trim();
        if (str) currentValues[k] = str.slice(0, 300);
      }

      const recommendations = await generateFieldRecommendationsAI({
        moduleTitle,
        fieldKey,
        fieldLabel,
        fieldType,
        fieldPlaceholder,
        currentValues,
      });

      res.json({ recommendations });
    } catch (err: any) {
      res.status(getHttpStatus(err)).json({ error: err?.message || 'Gagal mengambil rekomendasi AI untuk kolom ini.' });
    }
  });

  app.post('/api/ai/lengkapi-kolom', requireAnyAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const moduleTitle = String(req.body?.moduleTitle || '').trim().slice(0, 120);
      const rawFields = Array.isArray(req.body?.emptyFields) ? req.body.emptyFields : [];
      const rawValues =
        req.body?.currentValues && typeof req.body.currentValues === 'object' ? req.body.currentValues : {};

      if (!moduleTitle || rawFields.length === 0) {
        return res.status(400).json({ error: 'Tidak ada kolom kosong yang perlu dilengkapi.' });
      }

      const emptyFields = rawFields
        .slice(0, 25)
        .map((f: any) => ({
          key: String(f?.key || '').trim().slice(0, 80),
          label: String(f?.label || '').trim().slice(0, 120),
          type: String(f?.type || 'text').trim().slice(0, 30),
          placeholder: String(f?.placeholder || '').trim().slice(0, 200),
        }))
        .filter((f: any) => f.key && f.label);

      if (emptyFields.length === 0) {
        return res.status(400).json({ error: 'Daftar kolom kosong tidak valid.' });
      }

      const currentValues: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawValues)) {
        if (k === 'passwordHash' || k === 'foto_data_url' || typeof v === 'object') continue;
        const str = String(v ?? '').trim();
        if (str) currentValues[k] = str.slice(0, 300);
      }

      const values = await fillEmptyFieldsAI({
        moduleTitle,
        emptyFields,
        currentValues,
      });

      res.json({ values });
    } catch (err: any) {
      res.status(getHttpStatus(err)).json({ error: err?.message || 'Gagal melengkapi kolom kosong dengan AI.' });
    }
  });

  // --- VITE / STATIC SERVING ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server Sistem Administrasi Guru PAI berjalan di http://0.0.0.0:${PORT}`);
  });
  httpServer.requestTimeout = 240_000;
  httpServer.headersTimeout = 65_000;
  httpServer.keepAliveTimeout = 65_000;
}

startServer().catch((err) => {
  console.error('Gagal memulai server:', err);
  process.exit(1);
});
