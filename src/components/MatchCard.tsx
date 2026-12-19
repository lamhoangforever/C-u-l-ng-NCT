import { Activity, Bell, CalendarClock, Check, Edit3, Loader2, Square, Volume2 } from 'lucide-react';
import type { Match, MatchFormatRule } from '../types';
import { CATEGORY_LABELS } from '../types';
import {
  formatDateShortVi,
  getEffectiveMatchFormat,
  isSetFinished,
} from '../lib/tournamentEngine';

interface MatchCardProps {
  match: Match;
  qualifyingFormat: MatchFormatRule;
  finalFormat: MatchFormatRule;
  isAdmin: boolean;
  highlightPlayer?: string;
  speakingId?: string | null;
  loadingSpeechId?: string | null;
  onSpeakMatch?: (match: Match) => void;
  onEditScore?: (match: Match) => void;
  onEditSchedule?: (match: Match) => void;
  onCallCourt?: (match: Match) => void;
  onOpenMotionScorer?: (match: Match) => void;
  callingCourt?: boolean;
}

const STATUS_META: Record<
  Match['status'],
  { label: string; textClass: string }
> = {
  live: { label: 'Đang đấu', textClass: 'text-[#0E7C5B] font-semibold' },
  scheduled: { label: 'Sắp đấu', textClass: 'text-amber-700 font-medium' },
  completed: { label: 'Hoàn thành', textClass: 'text-slate-500 font-medium' },
};

export function MatchCard({
  match,
  qualifyingFormat,
  finalFormat,
  isAdmin,
  highlightPlayer,
  speakingId,
  loadingSpeechId,
  onSpeakMatch,
  onEditScore,
  onEditSchedule,
  onCallCourt,
  onOpenMotionScorer,
  callingCourt,
}: MatchCardProps) {
  const statusInfo = STATUS_META[match.status];
  const format = getEffectiveMatchFormat(match, { qualifyingFormat, finalFormat });
  const speechJobId = `match_${match.id}`;
  const isSpeaking = speakingId === speechJobId;
  const isLoadingSpeech = loadingSpeechId === speechJobId;
  const isAWinner = match.status === 'completed' && match.winnerId === match.pairAId;
  const isBWinner = match.status === 'completed' && match.winnerId === match.pairBId;

  const isPlayerInA =
    highlightPlayer &&
    match.pairAName.toLowerCase().includes(highlightPlayer.toLowerCase());
  const isPlayerInB =
    highlightPlayer &&
    match.pairBName.toLowerCase().includes(highlightPlayer.toLowerCase());
  const isHighlighted = Boolean(isPlayerInA || isPlayerInB);

  const visibleSetCount =
    format.bestOf === 1
      ? Math.max(1, match.sets.length)
      : Math.min(format.bestOf, Math.max(2, match.sets.length));
  const setIndices = Array.from({ length: visibleSetCount }, (_, i) => i);

  const activeSetIdx =
    match.status === 'live'
      ? Math.max(
          0,
          match.sets.findIndex((s) => isSetFinished(s, format.pointsPerSet) === null) === -1
            ? match.sets.length - 1
            : match.sets.findIndex((s) => isSetFinished(s, format.pointsPerSet) === null)
        )
      : -1;

  return (
    <article
      className={`bg-white rounded-2xl border transition-colors ${
        isHighlighted
          ? 'border-[#0E7C5B] ring-1 ring-[#0E7C5B]/20'
          : 'border-slate-200/80'
      } p-4 md:p-5 flex flex-col justify-between gap-3`}
    >
      {/* Top unboxed metadata row */}
      <div className="flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-1.5 text-slate-500 truncate">
          {match.scheduledDate && (
            <>
              <span className="font-mono font-semibold tabular-nums text-slate-700">
                {formatDateShortVi(match.scheduledDate)}
              </span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span className="font-mono font-bold tabular-nums text-slate-900">
            {match.scheduledTime || '08:00'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-slate-700">
            {CATEGORY_LABELS[match.category]}
          </span>
          <span aria-hidden="true">·</span>
          <span>{match.stageLabel}</span>
          <span aria-hidden="true">·</span>
          <span>Sân {match.court}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-600">
            {format.bestOf} ván {format.pointsPerSet}đ
          </span>
          {isHighlighted && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#0E7C5B]">Trận của bạn</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className={`whitespace-nowrap ${statusInfo.textClass}`}>
            {statusInfo.label}
          </span>
          {onSpeakMatch && (
            <button
              type="button"
              onClick={() => onSpeakMatch(match)}
              aria-label={
                isSpeaking
                  ? 'Dừng phát loa'
                  : match.status === 'completed'
                    ? 'Đọc kết quả trận đấu qua loa'
                    : 'Đọc thông báo gọi sân qua loa'
              }
              title={
                isSpeaking
                  ? 'Dừng phát loa'
                  : match.status === 'completed'
                    ? 'Phát loa kết quả trận đấu'
                    : 'Phát loa gọi sân'
              }
              className={`min-w-[34px] min-h-[34px] -my-1 -mr-1.5 flex items-center justify-center rounded-lg transition-colors ${
                isSpeaking
                  ? 'bg-emerald-50 text-[#0E7C5B]'
                  : 'text-slate-400 hover:text-[#0E7C5B] hover:bg-emerald-50/70'
              }`}
            >
              {isLoadingSpeech ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#0E7C5B]" />
              ) : isSpeaking ? (
                <Square className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Broadcast scoreboard grid: Pair | V1 | V2 | V3 | Tổng */}
      <div className="overflow-x-auto -mx-1 px-1">
        <table className="w-full border-collapse">
          <thead>
            <tr className="text-[11px] font-medium text-slate-400 border-b border-slate-100">
              <th className="text-left pb-2 font-medium">Cặp vận động viên</th>
              {setIndices.map((idx) => (
                <th
                  key={idx}
                  className={`w-10 text-center pb-2 font-mono font-medium tabular-nums ${
                    idx === activeSetIdx ? 'text-[#0E7C5B]' : ''
                  }`}
                >
                  V{idx + 1}
                </th>
              ))}
              <th className="w-12 text-right pb-2 font-semibold text-slate-500">
                Tổng
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {/* Pair A */}
            <tr>
              <td className="py-2.5 pr-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`text-[15px] leading-snug truncate ${
                      isAWinner
                        ? 'font-bold text-slate-950'
                        : isBWinner
                          ? 'font-normal text-slate-500'
                          : 'font-semibold text-slate-900'
                    }`}
                  >
                    {match.pairAName}
                  </span>
                  {isAWinner && (
                    <Check
                      className="w-4 h-4 text-[#0E7C5B] shrink-0"
                      aria-label="Đội thắng"
                    />
                  )}
                </div>
                <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                  TB {match.pairASkill.toFixed(1)}
                </div>
              </td>
              {setIndices.map((idx) => {
                const s = match.sets[idx];
                const wonSet = s && isSetFinished(s, format.pointsPerSet) === 'A';
                const isLiveSet = idx === activeSetIdx;
                return (
                  <td
                    key={idx}
                    className={`w-10 text-center py-2.5 font-mono text-sm tabular-nums ${
                      isLiveSet
                        ? 'font-bold text-[#0E7C5B] bg-emerald-50/70 rounded-t-md'
                        : wonSet
                          ? 'font-bold text-slate-900'
                          : 'text-slate-500'
                    }`}
                  >
                    {s ? s.a : '–'}
                  </td>
                );
              })}
              <td
                className={`w-12 text-right py-2.5 font-mono text-xl tabular-nums ${
                  isAWinner || (match.status === 'live' && match.setsWonA > match.setsWonB)
                    ? 'font-bold text-[#0E7C5B]'
                    : 'font-semibold text-slate-700'
                }`}
              >
                {match.setsWonA}
              </td>
            </tr>

            {/* Pair B */}
            <tr>
              <td className="py-2.5 pr-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`text-[15px] leading-snug truncate ${
                      isBWinner
                        ? 'font-bold text-slate-950'
                        : isAWinner
                          ? 'font-normal text-slate-500'
                          : 'font-semibold text-slate-900'
                    }`}
                  >
                    {match.pairBName}
                  </span>
                  {isBWinner && (
                    <Check
                      className="w-4 h-4 text-[#0E7C5B] shrink-0"
                      aria-label="Đội thắng"
                    />
                  )}
                </div>
                <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                  TB {match.pairBSkill.toFixed(1)}
                </div>
              </td>
              {setIndices.map((idx) => {
                const s = match.sets[idx];
                const wonSet = s && isSetFinished(s, format.pointsPerSet) === 'B';
                const isLiveSet = idx === activeSetIdx;
                return (
                  <td
                    key={idx}
                    className={`w-10 text-center py-2.5 font-mono text-sm tabular-nums ${
                      isLiveSet
                        ? 'font-bold text-[#0E7C5B] bg-emerald-50/70 rounded-b-md'
                        : wonSet
                          ? 'font-bold text-slate-900'
                          : 'text-slate-500'
                    }`}
                  >
                    {s ? s.b : '–'}
                  </td>
                );
              })}
              <td
                className={`w-12 text-right py-2.5 font-mono text-xl tabular-nums ${
                  isBWinner || (match.status === 'live' && match.setsWonB > match.setsWonA)
                    ? 'font-bold text-[#0E7C5B]'
                    : 'font-semibold text-slate-700'
                }`}
              >
                {match.setsWonB}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Match actions: Motion gesture scoring (always accessible) + Admin controls */}
      {(isAdmin || onOpenMotionScorer) && (
        <div className="pt-2 border-t border-slate-100 flex items-center justify-end flex-wrap gap-2">
          {onOpenMotionScorer && (
            <button
              type="button"
              onClick={() => onOpenMotionScorer(match)}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100/80 text-xs font-semibold text-[#0E7C5B] flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Tính điểm cử chỉ</span>
            </button>
          )}
          {isAdmin && onEditSchedule && (
            <button
              type="button"
              onClick={() => onEditSchedule(match)}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <CalendarClock className="w-3.5 h-3.5 text-slate-500" />
              <span>Ngày & giờ</span>
            </button>
          )}
          {isAdmin && match.status === 'scheduled' && onCallCourt && (
            <button
              type="button"
              disabled={callingCourt}
              onClick={() => onCallCourt(match)}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Bell className="w-3.5 h-3.5 text-amber-600" />
              <span>Gọi sân</span>
            </button>
          )}
          {isAdmin && onEditScore && (
            <button
              type="button"
              onClick={() => onEditScore(match)}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>
                {match.status === 'completed'
                  ? 'Sửa tỉ số'
                  : match.status === 'live'
                    ? 'Chấm điểm trực tiếp'
                    : 'Nhập tỉ số'}
              </span>
            </button>
          )}
        </div>
      )}
    </article>
  );
}

