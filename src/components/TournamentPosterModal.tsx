import { useEffect, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import type { Category, TournamentState } from '../types';
import { CATEGORY_LABELS } from '../types';
import {
  renderTournamentPosterCanvas,
  type PosterOptions,
  type PosterOrientation,
  type PosterScope,
} from '../lib/posterRenderer';

interface TournamentPosterModalProps {
  open: boolean;
  initialScope?: PosterScope;
  state: TournamentState;
  onClose: () => void;
}

export function TournamentPosterModal({
  open,
  initialScope = 'MD',
  state,
  onClose,
}: TournamentPosterModalProps) {
  const [scope, setScope] = useState<PosterScope>(initialScope);
  const [orientation, setOrientation] = useState<PosterOrientation>('portrait');
  const [showGroups, setShowGroups] = useState(true);
  const [showBracket, setShowBracket] = useState(true);
  const [showSchedule, setShowSchedule] = useState(true);
  const [blankScoresForWall, setBlankScoresForWall] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    if (open) {
      setScope(initialScope);
    }
  }, [open, initialScope]);

  useEffect(() => {
    if (!open) return;
    let active = true;

    async function render() {
      try {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
      } catch {
        // Proceed with system fallback fonts
      }
      if (!active) return;

      const options: PosterOptions = {
        scope,
        orientation,
        showGroups,
        showBracket,
        showSchedule,
        blankScoresForWall,
      };
      const canvas = renderTournamentPosterCanvas(state, options);
      if (!active) return;
      setDimensions({ w: canvas.width, h: canvas.height });
      setPreviewUrl(canvas.toDataURL('image/png'));
    }

    void render();
    return () => {
      active = false;
    };
  }, [
    open,
    state,
    scope,
    orientation,
    showGroups,
    showBracket,
    showSchedule,
    blankScoresForWall,
  ]);

  if (!open) return null;

  function handleDownloadPng() {
    if (!previewUrl) return;
    const slug =
      scope === 'ALL'
        ? 'tat-ca-noi-dung'
        : scope === 'MD'
          ? 'doi-nam'
          : scope === 'WD'
            ? 'doi-nu'
            : 'doi-nam-nu';
    const a = document.createElement('a');
    a.href = previewUrl;
    a.download = `poster-giai-cau-long-${slug}-${state.startDate}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function handlePrint() {
    window.print();
  }

  const scopeOptions: Array<[PosterScope, string]> = [
    ['MD', CATEGORY_LABELS.MD],
    ['WD', CATEGORY_LABELS.WD],
    ['XD', CATEGORY_LABELS.XD],
    ['ALL', 'Tất cả 3 nội dung'],
  ];

  return (
    <>
      {/* Printable-only full-page poster image */}
      {previewUrl && (
        <div className="poster-print-only" aria-hidden="true">
          <img src={previewUrl} alt="Poster bảng thi đấu và sơ đồ giải cầu lông" />
        </div>
      )}

      <div
        className="poster-modal-backdrop fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="poster-modal-title"
      >
        <div className="w-full md:max-w-5xl max-h-[94vh] bg-white rounded-t-3xl md:rounded-2xl flex flex-col overflow-hidden shadow-2xl">
          {/* Header */}
          <div className="px-5 md:px-6 pt-4 pb-3 border-b border-slate-100 shrink-0">
            <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-3 md:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#0E7C5B]">
                  Xuất ảnh độ phân giải cao (A3 / A4) hoặc in trực tiếp dán tại sân
                </p>
                <h2 id="poster-modal-title" className="text-lg font-bold text-slate-900 mt-0.5">
                  Poster Bảng thi đấu & Sơ đồ giải
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng"
                className="min-w-[44px] min-h-[44px] -mt-2 -mr-2 flex items-center justify-center text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Controls + Preview */}
          <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-[290px_1fr] divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
            {/* Sidebar controls */}
            <div className="p-5 space-y-4 bg-[#F6F8F7]/60">
              <div>
                <p className="text-xs font-bold text-slate-800 mb-2">Nội dung xuất</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {scopeOptions.map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setScope(id)}
                      className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                        scope === id
                          ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-bold text-slate-800 mb-2">Khổ giấy dán sân</p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOrientation('portrait')}
                    className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                      orientation === 'portrait'
                        ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Dọc (A3 / A4)
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrientation('landscape')}
                    className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                      orientation === 'landscape'
                        ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Ngang (A3 rộng)
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-800">Thành phần hiển thị</p>
                {(
                  [
                    [showGroups, setShowGroups, 'Bảng chia cặp & BXH'],
                    [showBracket, setShowBracket, 'Vòng Chung kết (Nhánh / Vòng tròn 3 bảng)'],
                    [showSchedule, setShowSchedule, 'Lịch thi đấu trên sân'],
                    [
                      blankScoresForWall,
                      setBlankScoresForWall,
                      'Để trống điểm & tỉ số (tự điền tay trên sân)',
                    ],
                  ] as Array<[boolean, (v: boolean) => void, string]>
                ).map(([checked, setter, label]) => (
                  <label
                    key={label}
                    className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer select-none min-h-[32px]"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => setter(e.target.checked)}
                      className="w-4 h-4 mt-0.5 rounded accent-[#0E7C5B] shrink-0"
                    />
                    <span className="leading-snug">{label}</span>
                  </label>
                ))}
              </div>

              {dimensions && (
                <p className="text-[11px] font-mono text-slate-500 tabular-nums pt-1">
                  Độ phân giải ảnh: {dimensions.w} × {dimensions.h} px (sắc nét in A3/A4)
                </p>
              )}
            </div>

            {/* Live Poster Preview */}
            <div className="p-4 md:p-6 bg-slate-100/80 overflow-auto flex flex-col items-center">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Xem trước poster giải cầu lông"
                  className="w-full max-w-2xl rounded-xl shadow-lg border border-slate-200 bg-white"
                />
              ) : (
                <div className="w-full max-w-md h-80 rounded-xl bg-white border border-slate-200 animate-pulse flex items-center justify-center text-xs text-slate-400">
                  Đang dựng poster...
                </div>
              )}
            </div>
          </div>

          {/* Footer CTA */}
          <div className="p-4 border-t border-slate-100 bg-white flex flex-wrap gap-2.5 shrink-0 pb-safe">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-semibold text-slate-700"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={!previewUrl}
              onClick={handlePrint}
              className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#0E7C5B] bg-emerald-50/70 hover:bg-emerald-50 disabled:opacity-50 text-[#0E7C5B] text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>In / Lưu PDF</span>
            </button>
            <button
              type="button"
              disabled={!previewUrl}
              onClick={handleDownloadPng}
              className="flex-[1.3] min-h-[44px] px-4 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Tải ảnh Poster (PNG)</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
