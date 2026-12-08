import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import type { Athlete } from '../types';
import { CATEGORY_SHORT } from '../types';
import {
  downloadAthleteTemplateFile,
  parseAthletesInput,
} from '../lib/athleteCsv';

interface AthleteImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (payload: {
    athletes: Array<Omit<Athlete, 'id'>>;
    mode: 'append' | 'replace';
  }) => Promise<{ addedCount: number; updatedCount: number; totalCount: number }>;
}

const SAMPLE_PLACEHOLDER = `Họ tên,Giới tính,Trình độ,Điểm,Nội dung,Đánh chéo giới,Ghi chú
Nguyễn Minh Quân,Nam,A,9.0,MD;XD,,Đập cầu tốt
Trần Gia Bảo,Nam,E,4.3,MD;WD;XD,Có,Nam đánh vị trí Nữ
Lê Thảo Nhi,Nữ,B,8.0,WD;MD;XD,Có,Nữ đánh nội dung Nam`;

export function AthleteImportModal({
  open,
  onClose,
  onImport,
}: AthleteImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsed = useMemo(() => parseAthletesInput(rawText), [rawText]);

  if (!open) return null;

  async function readFileAsText(file: File): Promise<string> {
    if (typeof file.text === 'function') {
      return file.text();
    }
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('read_failed'));
      reader.readAsText(file, 'utf-8');
    });
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const lowerName = (file.name || '').toLowerCase();
      if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
        setError(
          'Tệp Excel (.xlsx/.xls) chưa hỗ trợ đọc trực tiếp. Vui lòng lưu thành tệp .csv hoặc sao chép bảng và dán trực tiếp vào ô bên dưới.'
        );
        return;
      }
      const hasKnownExtension = /\.[a-z0-9]+$/i.test(lowerName);
      const isAllowedExtension = /\.(csv|txt|tsv|json)$/i.test(lowerName);
      if (hasKnownExtension && !isAllowedExtension) {
        setError('Định dạng tệp không được hỗ trợ. Vui lòng chọn tệp .csv, .txt, .tsv hoặc .json.');
        return;
      }
      if (file.size > 512 * 1024) {
        setError('Tệp quá lớn (tối đa 512 KB).');
        return;
      }
      const text = await readFileAsText(file);
      if (text.includes('\u0000')) {
        setError('Tệp đã chọn không phải tệp văn bản/CSV hợp lệ.');
        return;
      }
      setRawText(text);
      setFileName(file.name);
    } catch {
      setError('Không thể đọc tệp đã chọn. Vui lòng thử lại hoặc dán nội dung trực tiếp.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleConfirmImport() {
    if (parsed.valid.length === 0) {
      setError('Chưa có vận động viên hợp lệ nào để nhập.');
      return;
    }
    setError(null);
    setImporting(true);
    try {
      await onImport({ athletes: parsed.valid, mode });
      setRawText('');
      setFileName(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể nhập danh sách vận động viên.');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="athlete-import-title"
    >
      <div className="w-full md:max-w-xl max-h-[92vh] bg-white rounded-t-3xl md:rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 pt-4 pb-3 border-b border-slate-100 shrink-0">
          <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-3 md:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#0E7C5B]">
                Nhập hàng loạt từ Excel / Google Sheets / CSV
              </p>
              <h2 id="athlete-import-title" className="text-lg font-bold text-slate-900 mt-0.5">
                Nhập danh sách vận động viên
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

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {/* Upload & Template actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[42px] px-4 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              <span>Chọn tệp CSV / JSON</span>
            </button>
            <button
              type="button"
              onClick={downloadAthleteTemplateFile}
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-[#0E7C5B]" />
              <span>Tải file mẫu Excel (CSV)</span>
            </button>
            {fileName && (
              <span className="text-xs text-slate-500 flex items-center gap-1 truncate max-w-full">
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#0E7C5B] shrink-0" />
                <span className="truncate">{fileName}</span>
              </span>
            )}
          </div>

          {/* Paste area */}
          <div>
            <label
              htmlFor="athlete-import-textarea"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Hoặc dán trực tiếp từ Excel / Google Sheets (Họ tên, Giới tính, Trình A–H, Điểm, Nội dung, Đánh chéo giới, Ghi chú)
            </label>
            <textarea
              id="athlete-import-textarea"
              rows={6}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={SAMPLE_PLACEHOLDER}
              className="w-full p-3.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0E7C5B] focus:outline-none font-mono text-xs text-slate-800 leading-relaxed"
            />
          </div>

          {/* Import Mode */}
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-700">Chế độ nhập</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('append')}
                className={`min-h-[48px] px-3.5 py-2 rounded-xl border text-left transition-colors ${
                  mode === 'append'
                    ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-bold">Bổ sung & cập nhật trùng tên</div>
                <div className="text-[11px] opacity-80">Giữ nguyên các VĐV và lịch đấu hiện có</div>
              </button>
              <button
                type="button"
                onClick={() => setMode('replace')}
                className={`min-h-[48px] px-3.5 py-2 rounded-xl border text-left transition-colors ${
                  mode === 'replace'
                    ? 'border-amber-600 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-bold">Thay thế toàn bộ danh sách</div>
                <div className="text-[11px] opacity-80">Xóa danh sách cũ & đặt lại cặp/lịch đấu</div>
              </button>
            </div>
          </div>

          {/* Live parse preview */}
          {(parsed.valid.length > 0 || parsed.errors.length > 0) && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0E7C5B] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Hợp lệ: {parsed.valid.length} vận động viên</span>
                </span>
                {parsed.errors.length > 0 && (
                  <span className="font-semibold text-amber-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>{parsed.errors.length} dòng bị bỏ qua</span>
                  </span>
                )}
              </div>

              {parsed.valid.length > 0 && (
                <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
                  {parsed.valid.map((a, idx) => (
                    <div
                      key={`${a.name}_${idx}`}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-slate-400 mr-1.5 tabular-nums">
                          {idx + 1}.
                        </span>
                        <span className="font-semibold text-slate-900">{a.name}</span>
                        <span className="text-slate-500 ml-1.5">
                          · {a.gender === 'M' ? 'Nam' : 'Nữ'} ·{' '}
                          {a.categories.map((c) => CATEGORY_SHORT[c]).join(', ')}
                          {a.crossGenderEligible
                            ? ` · ${a.gender === 'M' ? 'Đánh vị trí Nữ' : 'Đánh vị trí Nam'}`
                            : ''}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-[#0E7C5B] tabular-nums whitespace-nowrap shrink-0">
                        Trình {a.tier} ({a.skill.toFixed(1)})
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {parsed.errors.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
                  {parsed.errors.slice(0, 5).map((err, i) => (
                    <p key={i}>
                      Dòng {err.line}: {err.reason}
                    </p>
                  ))}
                  {parsed.errors.length > 5 && (
                    <p className="text-amber-700">
                      ...và {parsed.errors.length - 5} dòng lỗi khác.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {error && (
            <p className="text-sm font-medium text-red-700 bg-red-50 px-3.5 py-2.5 rounded-xl">
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-white flex gap-2.5 shrink-0 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-12 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={importing || parsed.valid.length === 0}
            onClick={handleConfirmImport}
            className="flex-[1.5] h-12 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-1.5"
          >
            <Upload className="w-4 h-4" />
            <span>
              {importing
                ? 'Đang nhập...'
                : `Nhập ${parsed.valid.length} VĐV`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
