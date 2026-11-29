import React, { useState } from 'react';
import { Download, ExternalLink, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'auth';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, isEmbeddedFrame, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const standaloneUrl = typeof window !== 'undefined' ? window.location.href : '/';

  const buttonClass =
    variant === 'auth'
      ? 'inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] transition-colors whitespace-nowrap shrink-0'
      : 'inline-flex items-center gap-1.5 rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] px-3 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] transition-colors whitespace-nowrap shrink-0';

  if (isInstallable) {
    return (
      <button type="button" onClick={() => void install()} className={buttonClass}>
        <Download className="h-3.5 w-3.5" />
        Instal Aplikasi
      </button>
    );
  }

  if (isEmbeddedFrame || isIOS) {
    return (
      <>
        <button type="button" onClick={() => setShowGuide(true)} className={buttonClass}>
          {isEmbeddedFrame ? <ExternalLink className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
          {isEmbeddedFrame ? 'Buka Mandiri' : 'Instal Aplikasi'}
        </button>

        {showGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Panduan Buka Aplikasi Mandiri"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          >
            <div className="w-full max-w-md rounded-xl border border-[#CBE3D0] bg-white p-6 shadow-xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-bold text-[#0F2417]">
                  {isIOS ? 'Pasang Aplikasi di iPhone / iPad' : 'Buka Tanpa Tampilan Editor'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Tutup panduan"
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {isIOS ? (
                <ol className="list-decimal list-inside space-y-1.5 text-xs text-[#365441] leading-relaxed">
                  <li>
                    Ketuk ikon <strong>Bagikan (Share)</strong> pada bilah browser Safari.
                  </li>
                  <li>
                    Pilih menu <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
                  </li>
                  <li>
                    Buka ikon <strong>Guru PAI</strong> dari layar utama agar tampil penuh tanpa bilah browser.
                  </li>
                </ol>
              ) : (
                <div className="space-y-3 text-xs text-[#365441] leading-relaxed">
                  <p>
                    Aplikasi saat ini sedang dibuka di dalam bingkai pratinjau. Untuk membukanya secara mandiri sebagai aplikasi sekolah:
                  </p>
                  <div className="rounded-lg border border-[#CBE3D0] bg-[#F3FAF4] p-2.5 font-mono-num text-[11px] text-[#14532D] break-all">
                    {standaloneUrl}
                  </div>
                  <p>
                    Salin URL di atas ke tab browser baru (atau gunakan tombol instal di bilah alamat Chrome/Edge) agar terbuka sebagai aplikasi mandiri.
                  </p>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2F0E5]">
                {!isIOS && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(standaloneUrl);
                      setShowGuide(false);
                    }}
                    className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap"
                  >
                    Salin Tautan Aplikasi
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="rounded-lg border border-[#CBE3D0] bg-white px-4 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC] whitespace-nowrap"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
