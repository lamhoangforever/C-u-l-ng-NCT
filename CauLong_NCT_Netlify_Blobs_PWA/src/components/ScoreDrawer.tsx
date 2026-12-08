import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Minus, Plus, X } from 'lucide-react';
import type { BestOfSets, Match, MatchFormatRule, MatchStatus, SetScore } from '../types';
import { CATEGORY_LABELS } from '../types';
import {
  DEFAULT_FINAL_FORMAT,
  DEFAULT_QUALIFYING_FORMAT,
  evaluateMatchSets,
  findNextMatchForCourt,
  getEffectiveMatchFormat,
  getSetCapPoints,
  isSetFinished,
} from '../lib/tournamentEngine';

interface ScoreDrawerProps {
  match: Match | null;
  allMatches: Match[];
  courtsCount: number;
  qualifyingFormat: MatchFormatRule;
  finalFormat: MatchFormatRule;
  onClose: () => void;
  onSave: (
    matchId: string,
    payload: {
      sets: SetScore[];
      court: number;
      status: MatchStatus;
      bestOf?: BestOfSets | null;
      pointsPerSet?: number | null;
    }
  ) => Promise<void>;
}

const POINT_TARGET_OPTIONS = [11, 15, 21, 31];
const SET_COUNT_OPTIONS: BestOfSets[] = [1, 3, 5];

export function ScoreDrawer({
  match,
  allMatches,
  courtsCount,
  qualifyingFormat,
  finalFormat,
  onClose,
  onSave,
}: ScoreDrawerProps) {
  const [mode, setMode] = useState<'live' | 'quick'>('live');
  const [sets, setSets] = useState<SetScore[]>([{ a: 0, b: 0 }]);
  const [activeSetIdx, setActiveSetIdx] = useState(0);
  const [court, setCourt] = useState(1);
  const [status, setStatus] = useState<MatchStatus>('live');
  const [matchBestOf, setMatchBestOf] = useState<BestOfSets>(1);
  const [matchPointsPerSet, setMatchPointsPerSet] = useState<number>(21);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!match) return;
    const effective = getEffectiveMatchFormat(match, { qualifyingFormat, finalFormat });
    setMatchBestOf(effective.bestOf);
    setMatchPointsPerSet(effective.pointsPerSet);

    const initialSets =
      match.sets.length > 0
        ? match.sets.slice(0, effective.bestOf).map((s) => ({ a: s.a, b: s.b }))
        : [{ a: 0, b: 0 }];
    setSets(initialSets);
    const unfinishedIdx = initialSets.findIndex(
      (s) => isSetFinished(s, effective.pointsPerSet) === null
    );
    setActiveSetIdx(unfinishedIdx >= 0 ? unfinishedIdx : initialSets.length - 1);
    setCourt(match.court);
    setStatus(match.status === 'scheduled' ? 'live' : match.status);
    setError(null);
  }, [match, qualifyingFormat, finalFormat]);

  if (!match) return null;

  const safeQualFormat = qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
  const safeFinalFormat = finalFormat ?? DEFAULT_FINAL_FORMAT;
  const stageDefault = match.stage === 'final' ? safeFinalFormat : safeQualFormat;
  const maxSets = matchBestOf;
  const capPoints = getSetCapPoints(matchPointsPerSet);
  const evalInfo = evaluateMatchSets(
    sets,
    matchBestOf,
    match.pairAId,
    match.pairBId,
    matchPointsPerSet
  );
  const nextScheduledMatch = findNextMatchForCourt(allMatches, {
    ...match,
    court,
  });

  function handleChangeBestOf(nextBestOf: BestOfSets) {
    setMatchBestOf(nextBestOf);
    setSets((prev) => {
      const sliced = prev.slice(0, nextBestOf);
      const next = sliced.length > 0 ? sliced : [{ a: 0, b: 0 }];
      const updatedEval = evaluateMatchSets(
        next,
        nextBestOf,
        match!.pairAId,
        match!.pairBId,
        matchPointsPerSet
      );
      if (updatedEval.autoCompleted) {
        setStatus('completed');
      } else if (next.some((s) => s.a > 0 || s.b > 0)) {
        setStatus('live');
      }
      return next;
    });
    setActiveSetIdx((prevIdx) => Math.min(prevIdx, nextBestOf - 1));
  }

  function handleChangePointsPerSet(nextPts: number) {
    setMatchPointsPerSet(nextPts);
    const nextCap = getSetCapPoints(nextPts);
    setSets((prev) => {
      const next = prev.map((s) => ({
        a: Math.min(nextCap, s.a),
        b: Math.min(nextCap, s.b),
      }));
      const updatedEval = evaluateMatchSets(
        next,
        matchBestOf,
        match!.pairAId,
        match!.pairBId,
        nextPts
      );
      if (updatedEval.autoCompleted) {
        setStatus('completed');
      } else if (next.some((s) => s.a > 0 || s.b > 0)) {
        setStatus('live');
      }
      return next;
    });
  }

  function updateSetPoint(setIdx: number, side: 'a' | 'b', delta: number) {
    setSets((prev) => {
      const next = prev.map((s) => ({ ...s }));
      while (next.length <= setIdx) {
        next.push({ a: 0, b: 0 });
      }
      const nextVal = Math.min(capPoints, Math.max(0, next[setIdx][side] + delta));
      next[setIdx][side] = nextVal;

      const updatedEval = evaluateMatchSets(
        next,
        matchBestOf,
        match!.pairAId,
        match!.pairBId,
        matchPointsPerSet
      );
      if (updatedEval.autoCompleted) {
        setStatus('completed');
      } else if (next.some((s) => s.a > 0 || s.b > 0)) {
        setStatus('live');
      }
      return next;
    });
  }

  function setExactScore(setIdx: number, side: 'a' | 'b', raw: string) {
    const num = raw === '' ? 0 : Math.min(capPoints, Math.max(0, parseInt(raw, 10) || 0));
    setSets((prev) => {
      const next = prev.map((s) => ({ ...s }));
      while (next.length <= setIdx) {
        next.push({ a: 0, b: 0 });
      }
      next[setIdx][side] = num;
      const updatedEval = evaluateMatchSets(
        next,
        matchBestOf,
        match!.pairAId,
        match!.pairBId,
        matchPointsPerSet
      );
      if (updatedEval.autoCompleted) {
        setStatus('completed');
      } else if (next.some((s) => s.a > 0 || s.b > 0)) {
        setStatus('live');
      }
      return next;
    });
  }

  function addNextSet() {
    if (sets.length >= maxSets) return;
    setSets((prev) => [...prev, { a: 0, b: 0 }]);
    setActiveSetIdx(sets.length);
  }

  async function handleSave(forceStatus?: MatchStatus) {
    if (!match) return;
    setError(null);
    setSaving(true);
    try {
      const trimmedSets = sets
        .slice(0, maxSets)
        .filter((s, idx) => idx === 0 || s.a > 0 || s.b > 0 || idx === activeSetIdx);
      const finalStatus = forceStatus ?? status;
      const isDefaultFormat =
        matchBestOf === stageDefault.bestOf &&
        matchPointsPerSet === stageDefault.pointsPerSet;
      await onSave(match.id, {
        sets: trimmedSets.length > 0 ? trimmedSets : [{ a: 0, b: 0 }],
        court,
        status: finalStatus,
        bestOf: isDefaultFormat ? null : matchBestOf,
        pointsPerSet: isDefaultFormat ? null : matchPointsPerSet,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu tỉ số.');
    } finally {
      setSaving(false);
    }
  }

  const currentSet = sets[activeSetIdx] ?? { a: 0, b: 0 };
  const currentSetWinner = isSetFinished(currentSet, matchPointsPerSet);
  const canAddSet =
    sets.length < maxSets && !evalInfo.autoCompleted && currentSetWinner !== null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="score-drawer-title"
    >
      <div className="w-full md:max-w-lg max-h-[92vh] bg-white rounded-t-3xl md:rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        {/* Top bar */}
        <div className="px-5 pt-3 pb-4 border-b border-slate-100 shrink-0">
          <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-3 md:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-slate-500">
                {CATEGORY_LABELS[match.category]} · {match.stageLabel} · Sân {court}
              </p>
              <h2
                id="score-drawer-title"
                className="text-base md:text-lg font-bold text-slate-900 mt-0.5"
              >
                Cập nhật tỉ số trận đấu
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="min-w-[44px] min-h-[44px] -mt-1 -mr-2 flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-xl"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Mode switch */}
          <div className="mt-3 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setMode('live')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                mode === 'live'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Chấm từng điểm (+1)
            </button>
            <button
              type="button"
              onClick={() => setMode('quick')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                mode === 'quick'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Nhập nhanh tỉ số
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {/* Live summary strip */}
          <div className="flex items-center justify-between bg-[#F6F8F7] rounded-2xl px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-slate-500">
                Thể thức: {matchBestOf} ván · {matchPointsPerSet} điểm (tối đa {capPoints})
              </p>
              <p className="text-sm font-semibold text-slate-800 truncate mt-0.5">
                {match.pairAName} vs {match.pairBName}
              </p>
            </div>
            <div className="font-mono text-2xl font-bold tabular-nums text-[#0E7C5B] shrink-0 pl-3">
              {evalInfo.setsWonA} – {evalInfo.setsWonB}
            </div>
          </div>

          {mode === 'live' ? (
            <div className="space-y-4">
              {/* Set selector tabs */}
              <div className="flex items-center gap-2 flex-wrap">
                {sets.map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveSetIdx(idx)}
                    className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold font-mono tabular-nums transition-colors ${
                      activeSetIdx === idx
                        ? 'bg-[#0E7C5B] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Ván {idx + 1} ({s.a}–{s.b})
                  </button>
                ))}
                {sets.length < maxSets && !evalInfo.autoCompleted && (
                  <button
                    type="button"
                    onClick={addNextSet}
                    className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold border transition-colors ${
                      canAddSet
                        ? 'border-[#0E7C5B] text-[#0E7C5B] bg-emerald-50'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    + Ván {sets.length + 1}
                  </button>
                )}
              </div>

              {/* Big thumb scoring controls for current set */}
              <div className="space-y-3">
                {/* Pair A */}
                <div className="border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-slate-500">Cặp A · Ván {activeSetIdx + 1}</p>
                    <p className="text-base font-bold text-slate-900 truncate mt-0.5">
                      {match.pairAName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateSetPoint(activeSetIdx, 'a', -1)}
                      aria-label="Giảm 1 điểm cặp A"
                      className="w-12 h-12 rounded-xl border border-slate-200 bg-slate-50 active:bg-slate-200 flex items-center justify-center text-slate-700"
                    >
                      <Minus className="w-5 h-5" />
                    </button>
                    <span className="w-12 text-center font-mono text-3xl font-bold tabular-nums text-slate-900">
                      {currentSet.a}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateSetPoint(activeSetIdx, 'a', 1)}
                      aria-label="Cộng 1 điểm cặp A"
                      className="w-14 h-14 rounded-xl bg-[#0E7C5B] active:scale-[0.97] text-white flex items-center justify-center transition-transform"
                    >
                      <Plus className="w-6 h-6" />
                    </button>
                  </div>
                </div>

                {/* Pair B */}
                <div className="border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-slate-500">Cặp B · Ván {activeSetIdx + 1}</p>
                    <p className="text-base font-bold text-slate-900 truncate mt-0.5">
                      {match.pairBName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateSetPoint(activeSetIdx, 'b', -1)}
                      aria-label="Giảm 1 điểm cặp B"
                      className="w-12 h-12 rounded-xl border border-slate-200 bg-slate-50 active:bg-slate-200 flex items-center justify-center text-slate-700"
                    >
                      <Minus className="w-5 h-5" />
                    </button>
                    <span className="w-12 text-center font-mono text-3xl font-bold tabular-nums text-slate-900">
                      {currentSet.b}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateSetPoint(activeSetIdx, 'b', 1)}
                      aria-label="Cộng 1 điểm cặp B"
                      className="w-14 h-14 rounded-xl bg-[#0E7C5B] active:scale-[0.97] text-white flex items-center justify-center transition-transform"
                    >
                      <Plus className="w-6 h-6" />
                    </button>
                  </div>
                </div>
              </div>

              {currentSetWinner && (
                <p className="text-xs font-medium text-[#0E7C5B] bg-emerald-50 px-3.5 py-2.5 rounded-xl">
                  Ván {activeSetIdx + 1} đã đủ {matchPointsPerSet} điểm thắng cho{' '}
                  {currentSetWinner === 'A' ? match.pairAName : match.pairBName}.
                  {canAddSet ? ' Nhấn "+ Ván tiếp theo" để chấm ván mới.' : ''}
                </p>
              )}
            </div>
          ) : (
            /* Quick direct set entry */
            <div className="space-y-3">
              <div className="grid grid-cols-[1fr_76px_76px] gap-2 text-xs font-medium text-slate-500 px-1">
                <span>Ván đấu</span>
                <span className="text-center truncate">{match.pairAName.split('/')[0]}</span>
                <span className="text-center truncate">{match.pairBName.split('/')[0]}</span>
              </div>
              {Array.from({ length: maxSets }, (_, idx) => {
                const s = sets[idx] ?? { a: 0, b: 0 };
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-[1fr_76px_76px] gap-2 items-center border border-slate-200 rounded-xl px-3.5 py-2.5"
                  >
                    <span className="text-sm font-semibold text-slate-800">
                      Ván {idx + 1}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={capPoints}
                      inputMode="numeric"
                      value={s.a}
                      onChange={(e) => setExactScore(idx, 'a', e.target.value)}
                      className="h-11 w-full text-center font-mono text-base font-bold tabular-nums rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0E7C5B] focus:outline-none"
                    />
                    <input
                      type="number"
                      min={0}
                      max={capPoints}
                      inputMode="numeric"
                      value={s.b}
                      onChange={(e) => setExactScore(idx, 'b', e.target.value)}
                      className="h-11 w-full text-center font-mono text-base font-bold tabular-nums rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0E7C5B] focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* Match format override controls (number of sets & points per set) */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1.5">
                Số ván trận này
              </label>
              <select
                value={matchBestOf}
                onChange={(e) => handleChangeBestOf(Number(e.target.value) as BestOfSets)}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 focus:border-[#0E7C5B] focus:outline-none"
              >
                {SET_COUNT_OPTIONS.map((count) => (
                  <option key={count} value={count}>
                    {count} ván{count === stageDefault.bestOf ? ' (mặc định)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1.5">
                Điểm thắng mỗi ván
              </label>
              <select
                value={matchPointsPerSet}
                onChange={(e) => handleChangePointsPerSet(Number(e.target.value))}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 focus:border-[#0E7C5B] focus:outline-none"
              >
                {POINT_TARGET_OPTIONS.map((pts) => (
                  <option key={pts} value={pts}>
                    {pts} điểm{pts === stageDefault.pointsPerSet ? ' (mặc định)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Court & status controls */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1.5">
                Sân thi đấu
              </label>
              <select
                value={court}
                onChange={(e) => setCourt(Number(e.target.value))}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 focus:border-[#0E7C5B] focus:outline-none"
              >
                {Array.from({ length: Math.max(courtsCount, 4) }, (_, i) => i + 1).map((c) => (
                  <option key={c} value={c}>
                    Sân {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1.5">
                Trạng thái trận
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as MatchStatus)}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 focus:border-[#0E7C5B] focus:outline-none"
              >
                <option value="scheduled">Sắp đấu</option>
                <option value="live">Đang đấu</option>
                <option value="completed">Đã kết thúc</option>
              </select>
            </div>
          </div>

          {/* Next-match auto-notification preview */}
          {match.status !== 'completed' && nextScheduledMatch && (
            <div className="flex items-start gap-2.5 bg-amber-50/80 border border-amber-200/70 rounded-xl px-3.5 py-3 text-xs text-amber-950">
              <Bell className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Khi chốt kết thúc trận này, hệ thống sẽ tự động gửi thông báo gọi sân cho cặp kế tiếp:{' '}
                <strong className="font-semibold">
                  {nextScheduledMatch.pairAName} vs {nextScheduledMatch.pairBName}
                </strong>{' '}
                (Sân {nextScheduledMatch.court}).
              </p>
            </div>
          )}

          {error && (
            <p className="text-sm font-medium text-red-700 bg-red-50 px-3.5 py-2.5 rounded-xl">
              {error}
            </p>
          )}
        </div>

        {/* Sticky footer actions */}
        <div className="p-4 border-t border-slate-100 bg-white flex gap-2.5 shrink-0 pb-safe">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave()}
            className="flex-1 h-12 rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-semibold text-slate-800 transition-colors"
          >
            {saving ? 'Đang lưu...' : 'Lưu tạm tỉ số'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave('completed')}
            className="flex-1 h-12 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Chốt kết quả</span>
          </button>
        </div>
      </div>
    </div>
  );
}
