import { useMemo, useState } from 'react';
import { Archive, FolderPlus, Lock, Printer, Search, UserCheck, Volume2, VolumeX } from 'lucide-react';
import type { Category, Match, MatchStatus, TournamentState } from '../types';
import { CATEGORY_SHORT } from '../types';
import type { PosterScope } from '../lib/posterRenderer';
import {
  compareMatchDateTime,
  DEFAULT_FINAL_FORMAT,
  DEFAULT_QUALIFYING_FORMAT,
  formatDateFullVi,
  formatDateShortVi,
  formatDateWithWeekdayVi,
} from '../lib/tournamentEngine';
import { MatchCard } from './MatchCard';

interface MatchesViewProps {
  state: TournamentState;
  isAdmin: boolean;
  isViewingArchive?: boolean;
  tournamentsCount: number;
  audioEnabled: boolean;
  speakingId: string | null;
  loadingSpeechId: string | null;
  spotlightPlayer: string;
  onToggleAudio: () => void;
  onSpeakMatch: (match: Match) => void;
  onChangeSpotlight: (name: string) => void;
  onEditScore: (match: Match) => void;
  onEditSchedule: (match: Match) => void;
  onCallCourt: (match: Match) => Promise<void>;
  onOpenPoster: (scope: PosterScope) => void;
  onOpenTournamentManager: (view: 'list' | 'create') => void;
  onOpenAdminLogin: () => void;
  onOpenMotionScorer: (match: Match) => void;
}

type CategoryFilter = 'ALL' | Category;
type StatusFilter = 'ALL' | MatchStatus;

export function MatchesView({
  state,
  isAdmin,
  isViewingArchive = false,
  tournamentsCount,
  audioEnabled,
  speakingId,
  loadingSpeechId,
  spotlightPlayer,
  onToggleAudio,
  onSpeakMatch,
  onChangeSpotlight,
  onEditScore,
  onEditSchedule,
  onCallCourt,
  onOpenPoster,
  onOpenTournamentManager,
  onOpenAdminLogin,
  onOpenMotionScorer,
}: MatchesViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [dateFilter, setDateFilter] = useState<'ALL' | string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [callingId, setCallingId] = useState<string | null>(null);

  const availableDates = useMemo(() => {
    const countsByDate = new Map<string, number>();
    for (const m of state.matches) {
      if (!m.scheduledDate) continue;
      countsByDate.set(m.scheduledDate, (countsByDate.get(m.scheduledDate) ?? 0) + 1);
    }
    return Array.from(countsByDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, count]) => ({ date, count }));
  }, [state.matches]);

  const counts = useMemo(() => {
    let live = 0;
    let scheduled = 0;
    let completed = 0;
    for (const m of state.matches) {
      if (m.status === 'live') live++;
      else if (m.status === 'scheduled') scheduled++;
      else completed++;
    }
    return { live, scheduled, completed, total: state.matches.length };
  }, [state.matches]);

  const filteredMatches = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = state.matches.filter((m) => {
      if (categoryFilter !== 'ALL' && m.category !== categoryFilter) return false;
      if (dateFilter !== 'ALL' && m.scheduledDate !== dateFilter) return false;
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (q) {
        const hay = `${m.pairAName} ${m.pairBName} ${m.stageLabel} sân ${m.court} ${m.scheduledDate} ${formatDateShortVi(m.scheduledDate)} ${m.scheduledTime}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const rank: Record<MatchStatus, number> = { live: 0, scheduled: 1, completed: 2 };
    return [...list].sort((a, b) => {
      if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
      const dt = compareMatchDateTime(a, b);
      if (dt !== 0) return dt;
      if (a.court !== b.court) return a.court - b.court;
      return a.order - b.order;
    });
  }, [state.matches, categoryFilter, dateFilter, statusFilter, searchTerm]);

  async function handleCall(match: Match) {
    setCallingId(match.id);
    try {
      await onCallCourt(match);
    } finally {
      setCallingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Tournament intro & KPI summary strip */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p
              className={`text-xs font-medium ${
                state.status === 'completed' ? 'text-amber-700' : 'text-[#0E7C5B]'
              }`}
            >
              {state.status === 'completed' ? 'Giải đấu đã kết thúc · ' : ''}
              Khai mạc {formatDateFullVi(state.startDate)} · {state.startTime} · {state.courtsCount}{' '}
              sân · Vòng loại {(state.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT).bestOf} ván{' '}
              {(state.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT).pointsPerSet}đ · Chung kết{' '}
              {(state.finalFormat ?? DEFAULT_FINAL_FORMAT).bestOf} ván{' '}
              {(state.finalFormat ?? DEFAULT_FINAL_FORMAT).pointsPerSet}đ
            </p>
            <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-slate-900 mt-1 text-balance">
              {state.tournamentName}
            </h1>
          </div>

          <div className="grid grid-cols-3 gap-4 md:gap-8 pt-3 md:pt-0 border-t md:border-t-0 border-slate-100">
            <div>
              <p className="text-xs text-slate-500">Đang đấu</p>
              <p className="font-mono text-xl font-bold tabular-nums text-[#0E7C5B]">
                {counts.live}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Sắp đấu</p>
              <p className="font-mono text-xl font-bold tabular-nums text-amber-700">
                {counts.scheduled}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Hoàn thành</p>
              <p className="font-mono text-xl font-bold tabular-nums text-slate-800">
                {counts.completed}/{counts.total}
              </p>
            </div>
          </div>
        </div>

        {/* PA Audio quick toggle + Poster export + Saved tournaments */}
        <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleAudio}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl border font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                audioEnabled
                  ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {audioEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
              <span>{audioEnabled ? 'Loa thông báo sân: Đang bật' : 'Bật loa đọc thông báo sân'}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenPoster(categoryFilter)}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:border-[#0E7C5B] hover:text-[#0E7C5B] text-slate-700 font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4 text-[#0E7C5B]" />
              <span>Xuất Poster dán sân</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenTournamentManager('list')}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:border-[#0E7C5B] hover:text-[#0E7C5B] text-slate-700 font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Archive className="w-4 h-4 text-[#0E7C5B]" />
              <span>Các giải đấu ({tournamentsCount})</span>
            </button>

            {state.status === 'completed' && isAdmin && !isViewingArchive && (
              <button
                type="button"
                onClick={() => onOpenTournamentManager('create')}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664B] text-white font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Tạo giải mới từ DS VĐV này</span>
              </button>
            )}
          </div>

          {!isAdmin && !isViewingArchive && (
            <div className="flex flex-wrap items-center gap-2 text-slate-500">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Xem trực tiếp tỉ số & lịch đấu · Quản trị viên bốc thăm, chỉnh giờ và chấm điểm.</span>
              </span>
              <button
                type="button"
                onClick={onOpenAdminLogin}
                className="font-semibold text-[#0E7C5B] hover:underline whitespace-nowrap"
              >
                Đăng nhập Quản trị
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Filter toolbar */}
      <section className="space-y-3">
        <div className="grid grid-cols-4 gap-1 p-1 bg-slate-200/70 rounded-xl">
          {(
            [
              ['ALL', 'Tất cả'],
              ['MD', CATEGORY_SHORT.MD],
              ['WD', CATEGORY_SHORT.WD],
              ['XD', CATEGORY_SHORT.XD],
            ] as Array<[CategoryFilter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCategoryFilter(id)}
              className={`min-h-[40px] rounded-lg text-xs md:text-sm font-semibold transition-colors whitespace-nowrap px-1 ${
                categoryFilter === id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Multi-day tournament date filter */}
        {availableDates.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setDateFilter('ALL')}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                dateFilter === 'ALL'
                  ? 'bg-[#0E7C5B] text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              Tất cả ngày ({state.matches.length})
            </button>
            {availableDates.map(({ date, count }) => (
              <button
                key={date}
                type="button"
                onClick={() => setDateFilter(date)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors font-mono tabular-nums ${
                  dateFilter === date
                    ? 'bg-[#0E7C5B] text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:text-slate-900'
                }`}
              >
                {formatDateWithWeekdayVi(date)} ({count})
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-[auto_1fr_220px] gap-2.5 items-center">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                ['ALL', 'Mọi trạng thái'],
                ['live', 'Đang đấu'],
                ['scheduled', 'Sắp đấu'],
                ['completed', 'Hoàn thành'],
              ] as Array<[StatusFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setStatusFilter(id)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  statusFilter === id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm tên VĐV, bảng, sân hoặc ngày giờ..."
              className="w-full h-10 pl-9 pr-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#0E7C5B] focus:outline-none"
            />
          </div>

          <div className="relative">
            <UserCheck className="w-4 h-4 text-[#0E7C5B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              aria-label="Theo dõi lịch thi đấu của VĐV"
              value={spotlightPlayer}
              onChange={(e) => onChangeSpotlight(e.target.value)}
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:border-[#0E7C5B] focus:outline-none"
            >
              <option value="">Theo dõi VĐV (tất cả)</option>
              {[...state.athletes]
                .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
                .map((ath) => (
                  <option key={ath.id} value={ath.name}>
                    Tôi là: {ath.name}
                  </option>
                ))}
            </select>
          </div>
        </div>
      </section>

      {/* Matches grid */}
      {filteredMatches.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center">
          <p className="text-base font-semibold text-slate-800">
            Chưa có trận đấu nào phù hợp bộ lọc
          </p>
          <p className="text-sm text-slate-500 mt-1">
            Chọn vào tên vận động viên để bốc thăm ngẫu nhiên hoặc bốc thăm toàn bộ trong mục Bảng đấu để tự động tạo lịch.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filteredMatches.map((match) => (
            <MatchCard
              key={match.id}
              match={match}
              qualifyingFormat={state.qualifyingFormat}
              finalFormat={state.finalFormat}
              isAdmin={isAdmin}
              highlightPlayer={spotlightPlayer}
              speakingId={speakingId}
              loadingSpeechId={loadingSpeechId}
              onSpeakMatch={onSpeakMatch}
              onEditScore={onEditScore}
              onEditSchedule={onEditSchedule}
              onCallCourt={handleCall}
              onOpenMotionScorer={onOpenMotionScorer}
              callingCourt={callingId === match.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}
