import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="min-h-[36px] md:min-h-[40px] px-2.5 md:px-3.5 py-1.5 text-xs md:text-sm font-semibold text-[#0E7C5B] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 rounded-xl transition-colors duration-150 flex items-center gap-1.5 whitespace-nowrap shrink-0"
        title="Cài đặt ứng dụng về màn hình chính"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">Cài ứng dụng</span>
        <span className="sm:hidden">Cài app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="min-h-[36px] md:min-h-[40px] px-2.5 md:px-3.5 py-1.5 text-xs md:text-sm font-semibold text-[#0E7C5B] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 rounded-xl transition-colors duration-150 flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Cài ứng dụng</span>
          <span className="sm:hidden">Cài app</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-pwa-guide-title"
          >
            <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white p-6 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#0E7C5B]">Cài đặt ứng dụng PWA</p>
                  <h3 id="ios-pwa-guide-title" className="text-base font-bold text-slate-900 mt-0.5">
                    Cài trên iPhone / iPad
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Đóng"
                  className="min-w-[40px] min-h-[40px] -mt-1 -mr-1 flex items-center justify-center text-slate-400 hover:text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-slate-700 list-decimal list-inside">
                <li>
                  Nhấn biểu tượng <strong className="inline-flex items-center gap-1 text-slate-900"><Share className="w-3.5 h-3.5 text-[#0E7C5B]" /> Chia sẻ</strong> ở thanh công cụ Safari.
                </li>
                <li>
                  Cuộn xuống và chọn <strong className="text-slate-900">Thêm vào MH chính</strong> (Add to Home Screen).
                </li>
                <li>
                  Nhấn <strong className="text-slate-900">Thêm</strong> để mở ứng dụng toàn màn hình như app.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] text-white text-sm font-semibold transition-colors"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
