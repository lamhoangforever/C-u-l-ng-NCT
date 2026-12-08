import { useEffect, useState, type FormEvent } from 'react';
import { CalendarClock, X } from 'lucide-react';
import type { Match } from '../types';
import { CATEGORY_LABELS } from '../types';
import {
  addDaysToDate,
  formatDateWithWeekdayVi,
  formatMinutesToTime,
  getDefaultStartDate,
  parseTimeToMinutes,
} from '../lib/tournamentEngine';

interface ScheduleDrawerProps {
  match: Match | null;
  courtsCount: number;
  onClose: () => void;
  onSave: (
    matchId: string,
    payload: { scheduledDate: string; scheduledTime: string; court: number }
  ) => Promise<void>;
}

export function ScheduleDrawer({
  match,
  courtsCount,
  onClose,
  onSave,
}: ScheduleDrawerProps) {
  const [scheduledDate, setScheduledDate] = useState(getDefaultStartDate());
  const [scheduledTime, setScheduledTime] = useState('08:00');
  const [court, setCourt] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!match) return;
    setScheduledDate(match.scheduledDate || getDefaultStartDate());
    setScheduledTime(match.scheduledTime || '08:00');
    setCourt(match.court);
    setError(null);
  }, [match]);

  if (!match) return null;

  function nudgeDays(delta: number) {
    setScheduledDate((prev) => addDaysToDate(prev, delta));
  }

  function nudgeMinutes(delta: number) {
    const nextMin = parseTimeToMinutes(scheduledTime) + delta;
    setScheduledTime(formatMinutesToTime(nextMin));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!match) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(match.id, { scheduledDate, scheduledTime, court });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật ngày giờ thi đấu.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="schedule-drawer-title"
    >
      <div className="w-full md:max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-t-3xl md:rounded-2xl p-6 pb-8 md:pb-6 shadow-2xl">
        <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-4 md:hidden" />

        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <p className="text-xs text-slate-500">
              {CATEGORY_LABELS[match.category]} · {match.stageLabel}
            </p>
            <h2 id="schedule-drawer-title" className="text-lg font-bold text-slate-900 mt-0.5">
              Điều chỉnh ngày giờ & sân đấu
            </h2>
            <p className="text-xs font-medium text-slate-700 mt-1">
              {match.pairAName} vs {match.pairBName}
            </p>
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

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="match-scheduled-date"
                className="text-sm font-medium text-slate-700"
              >
                Ngày thi đấu
              </label>
              {scheduledDate && (
                <span className="text-xs font-semibold text-[#0E7C5B]">
                  {formatDateWithWeekdayVi(scheduledDate)}
                </span>
              )}
            </div>
            <input
              id="match-scheduled-date"
              type="date"
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
              required
              className="w-full h-12 px-4 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0E7C5B] focus:outline-none font-mono text-base font-bold tabular-nums text-slate-900"
            />
            <div className="grid grid-cols-3 gap-2 mt-2">
              <button
                type="button"
                onClick={() => nudgeDays(-1)}
                className="min-h-[40px] rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                -1 ngày
              </button>
              <button
                type="button"
                onClick={() => setScheduledDate(getDefaultStartDate())}
                className="min-h-[40px] rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                Hôm nay
              </button>
              <button
                type="button"
                onClick={() => nudgeDays(1)}
                className="min-h-[40px] rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                +1 ngày
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="match-scheduled-time"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Giờ thi đấu
            </label>
            <input
              id="match-scheduled-time"
              type="time"
              value={scheduledTime}
              onChange={(e) => setScheduledTime(e.target.value)}
              required
              className="w-full h-12 px-4 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0E7C5B] focus:outline-none font-mono text-lg font-bold tabular-nums text-slate-900"
            />

            <div className="grid grid-cols-4 gap-2 mt-2">
              {[
                [-15, '-15p'],
                [-5, '-5p'],
                [5, '+5p'],
                [15, '+15p'],
              ].map(([delta, label]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => nudgeMinutes(delta as number)}
                  className="min-h-[40px] rounded-xl border border-slate-200 hover:bg-slate-50 font-mono text-xs font-semibold text-slate-700"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Sân thi đấu
            </label>
            <div className="grid grid-cols-3 gap-2">
              {Array.from({ length: Math.max(courtsCount, 3) }, (_, i) => i + 1).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCourt(c)}
                  className={`min-h-[42px] rounded-xl border text-sm font-semibold transition-colors ${
                    court === c
                      ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Sân {c}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p className="text-sm font-medium text-red-700 bg-red-50 px-3.5 py-2.5 rounded-xl">
              {error}
            </p>
          )}

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-12 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 h-12 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <CalendarClock className="w-4 h-4" />
              <span>{saving ? 'Đang lưu...' : 'Lưu lịch đấu'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
