import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Dices,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { Athlete, Category, Match, Pair, SkillTier, TournamentState } from '../types';
import { CATEGORY_LABELS } from '../types';
import {
  canAthletePlayCategory,
  canAthletesFormPair,
  compareMatchDateTime,
  formatDateShortVi,
  formatPairingRuleLabel,
  getCrossGenderLabel,
  resolveAthleteTier,
  TIER_ORDER,
  TIER_PARTNER_MAP,
} from '../lib/tournamentEngine';

interface AthleteDrawModalProps {
  athlete: Athlete | null;
  initialCategory?: Category;
  state: TournamentState;
  isAdmin: boolean;
  speakingId: string | null;
  loadingSpeechId: string | null;
  onClose: () => void;
  onDrawForAthlete: (
    category: Category,
    athleteId: string,
    allowedPartnerTiers?: SkillTier[],
    preferredGroupCount?: number
  ) => Promise<{ newPair: Pair; createdMatches: Match[] }>;
  onUpdateCategoryPartnerTiers: (
    category: Category,
    sourceTier: SkillTier,
    partnerTiers: SkillTier[]
  ) => Promise<void>;
  onEditAthlete: (athlete: Athlete) => void;
  onDeleteAthlete: (athleteId: string) => Promise<void>;
  onSpeakDrawResult: (pair: Pair) => void;
  onOpenAdminLogin: () => void;
}

export function AthleteDrawModal({
  athlete,
  initialCategory,
  state,
  isAdmin,
  speakingId,
  loadingSpeechId,
  onClose,
  onDrawForAthlete,
  onUpdateCategoryPartnerTiers,
  onEditAthlete,
  onDeleteAthlete,
  onSpeakDrawResult,
  onOpenAdminLogin,
}: AthleteDrawModalProps) {
  const [selectedCat, setSelectedCat] = useState<Category>('MD');
  const [spinning, setSpinning] = useState(false);
  const [rouletteName, setRouletteName] = useState<string | null>(null);
  const [freshResult, setFreshResult] = useState<{
    category: Category;
    newPair: Pair;
    createdMatches: Match[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editingRule, setEditingRule] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const spinTimerRef = useRef<number | null>(null);

  const myTier = athlete ? resolveAthleteTier(athlete) : 'A';
  const defaultTargetTier = TIER_PARTNER_MAP[myTier];

  const availableCategories = useMemo(() => {
    if (!athlete) return [] as Category[];
    return athlete.categories.filter((c) => canAthletePlayCategory(athlete, c));
  }, [athlete]);

  useEffect(() => {
    if (!athlete) return;
    const defaultCat =
      initialCategory && availableCategories.includes(initialCategory)
        ? initialCategory
        : availableCategories[0] ?? (athlete.gender === 'M' ? 'MD' : 'WD');
    setSelectedCat(defaultCat);
    setFreshResult(null);
    setRouletteName(null);
    setError(null);
    setSpinning(false);
    setConfirmDelete(false);
    setDeleting(false);
    setEditingRule(false);
    return () => {
      if (spinTimerRef.current) {
        window.clearInterval(spinTimerRef.current);
        spinTimerRef.current = null;
      }
    };
  }, [athlete, initialCategory]);

  // Read once-per-category configured partner tiers & group count for this category
  const configuredPartnerTiers = useMemo<SkillTier[]>(() => {
    const saved = state.categoryDrawConfig?.[selectedCat]?.tierPartnerMap?.[myTier];
    if (saved && saved.length > 0) return saved;
    return [defaultTargetTier];
  }, [state.categoryDrawConfig, selectedCat, myTier, defaultTargetTier]);

  const configuredGroupCount = state.categoryDrawConfig?.[selectedCat]?.groupCount ?? 2;

  const existingPair = useMemo(() => {
    if (!athlete) return null;
    return (
      state.pairs.find(
        (p) => p.category === selectedCat && p.playerIds.includes(athlete.id)
      ) ?? null
    );
  }, [state.pairs, athlete, selectedCat]);

  const allEligibleCandidates = useMemo(() => {
    if (!athlete || !canAthletePlayCategory(athlete, selectedCat)) return [] as Athlete[];
    const pairedIds = new Set(
      state.pairs
        .filter((p) => p.category === selectedCat)
        .flatMap((p) => p.playerIds)
    );
    return state.athletes.filter((a) => {
      if (a.id === athlete.id || pairedIds.has(a.id)) return false;
      if (!a.categories.includes(selectedCat)) return false;
      return canAthletesFormPair(athlete, a, selectedCat);
    });
  }, [state.athletes, state.pairs, athlete, selectedCat]);

  const countByTier = useMemo(() => {
    const counts: Record<SkillTier, number> = {
      A: 0,
      B: 0,
      C: 0,
      D: 0,
      E: 0,
      F: 0,
      G: 0,
      H: 0,
    };
    for (const c of allEligibleCandidates) {
      counts[resolveAthleteTier(c)] += 1;
    }
    return counts;
  }, [allEligibleCandidates]);

  const filteredCandidates = useMemo(() => {
    const allowedSet = new Set(configuredPartnerTiers);
    return allEligibleCandidates.filter((a) => allowedSet.has(resolveAthleteTier(a)));
  }, [allEligibleCandidates, configuredPartnerTiers]);

  const scheduledMatchesForPair = useMemo(() => {
    const pairId =
      freshResult && freshResult.category === selectedCat
        ? freshResult.newPair.id
        : existingPair?.id;
    if (!pairId) return [];
    return state.matches
      .filter((m) => m.pairAId === pairId || m.pairBId === pairId)
      .sort(compareMatchDateTime);
  }, [state.matches, existingPair, freshResult, selectedCat]);

  if (!athlete) return null;

  const isMale = athlete.gender === 'M';
  const activePair =
    freshResult && freshResult.category === selectedCat
      ? freshResult.newPair
      : existingPair;
  const partnerName = activePair
    ? activePair.playerIds[0] === athlete.id
      ? activePair.playerNames[1]
      : activePair.playerNames[0]
    : null;
  const partnerActualTier = activePair
    ? activePair.playerIds[0] === athlete.id
      ? activePair.playerTiers[1]
      : activePair.playerTiers[0]
    : null;

  const configuredTiersSummary =
    configuredPartnerTiers.length === TIER_ORDER.length
      ? 'Mọi trình A–H'
      : `Trình ${configuredPartnerTiers.join(', ')}`;

  async function handleToggleCategoryPartnerTier(t: SkillTier) {
    if (!isAdmin || savingRule) return;
    setError(null);
    const exists = configuredPartnerTiers.includes(t);
    const next = exists
      ? configuredPartnerTiers.filter((x) => x !== t)
      : TIER_ORDER.filter((tier) => tier === t || configuredPartnerTiers.includes(tier));
    if (next.length === 0) return;

    setSavingRule(true);
    try {
      await onUpdateCategoryPartnerTiers(selectedCat, myTier, next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu thiết lập trình bốc thăm.');
    } finally {
      setSavingRule(false);
    }
  }

  async function handleApplyPreset(next: SkillTier[]) {
    if (!isAdmin || savingRule) return;
    setError(null);
    setSavingRule(true);
    try {
      await onUpdateCategoryPartnerTiers(selectedCat, myTier, next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu thiết lập trình bốc thăm.');
    } finally {
      setSavingRule(false);
    }
  }

  async function handleStartDraw() {
    if (!athlete || spinning) return;
    setError(null);
    setSpinning(true);

    if (filteredCandidates.length > 0) {
      let tick = 0;
      setRouletteName(filteredCandidates[0].name);
      spinTimerRef.current = window.setInterval(() => {
        tick += 1;
        setRouletteName(filteredCandidates[tick % filteredCandidates.length].name);
      }, 75);
    }

    try {
      const [res] = await Promise.all([
        onDrawForAthlete(
          selectedCat,
          athlete.id,
          configuredPartnerTiers,
          configuredGroupCount
        ),
        new Promise((resolve) => setTimeout(resolve, 750)),
      ]);
      if (spinTimerRef.current) {
        window.clearInterval(spinTimerRef.current);
        spinTimerRef.current = null;
      }
      setRouletteName(null);
      setFreshResult({
        category: selectedCat,
        newPair: res.newPair,
        createdMatches: res.createdMatches,
      });
    } catch (err) {
      if (spinTimerRef.current) {
        window.clearInterval(spinTimerRef.current);
        spinTimerRef.current = null;
      }
      setRouletteName(null);
      setError(err instanceof Error ? err.message : 'Không thể bốc thăm lúc này.');
    } finally {
      setSpinning(false);
    }
  }

  async function handleConfirmDelete() {
    if (!athlete || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await onDeleteAthlete(athlete.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa vận động viên.');
      setDeleting(false);
    }
  }

  const athleteCrossLabel = getCrossGenderLabel(athlete);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="athlete-draw-title"
    >
      <div className="w-full md:max-w-lg max-h-[92vh] bg-white rounded-t-3xl md:rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        {/* Header with full athlete details & Admin Edit/Delete actions */}
        <div className="px-5 md:px-6 pt-4 pb-3 border-b border-slate-100 shrink-0">
          <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-3 md:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                <span
                  className={`inline-flex items-center gap-1.5 ${
                    isMale ? 'text-sky-700' : 'text-rose-700'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${isMale ? 'bg-sky-500' : 'bg-rose-500'}`}
                    aria-hidden="true"
                  />
                  <span>{isMale ? 'Nam' : 'Nữ'}</span>
                </span>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-[#0E7C5B]">Trình {myTier}</span>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-slate-500 tabular-nums">
                  {athlete.skill.toFixed(1)} điểm
                </span>
              </div>
              <h2
                id="athlete-draw-title"
                className="text-lg font-bold text-slate-900 mt-0.5 leading-snug break-words"
              >
                {athlete.name}
              </h2>
              {(athleteCrossLabel || athlete.note) && (
                <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                  {athleteCrossLabel && (
                    <span className="font-medium text-[#0E7C5B]">{athleteCrossLabel}</span>
                  )}
                  {athleteCrossLabel && athlete.note ? ' · ' : ''}
                  {athlete.note}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="min-w-[40px] min-h-[40px] -mt-1 -mr-1.5 flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-xl shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Admin detail actions: Edit / Delete athlete */}
          {isAdmin && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {confirmDelete ? (
                <div className="flex flex-wrap items-center gap-2 w-full bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  <span className="text-xs font-semibold text-rose-800 flex-1">
                    Xóa VĐV này khỏi giải đấu?
                  </span>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleConfirmDelete}
                    className="min-h-[34px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                  >
                    {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[34px] px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={spinning}
                    onClick={() => {
                      onClose();
                      onEditAthlete(athlete);
                    }}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-white hover:border-[#0E7C5B] hover:text-[#0E7C5B] text-xs font-semibold text-slate-700 flex items-center gap-1.5 transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Sửa thông tin</span>
                  </button>
                  <button
                    type="button"
                    disabled={spinning}
                    onClick={() => setConfirmDelete(true)}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-white hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 text-xs font-semibold text-slate-600 flex items-center gap-1.5 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa VĐV</span>
                  </button>
                </>
              )}
            </div>
          )}

          {/* Category tabs if athlete registered in multiple categories */}
          {availableCategories.length > 1 && (
            <div className="mt-3 flex gap-1 p-1 bg-slate-100 rounded-xl">
              {availableCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  disabled={spinning}
                  onClick={() => {
                    setSelectedCat(cat);
                    setError(null);
                    setEditingRule(false);
                  }}
                  className={`flex-1 min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                    selectedCat === cat
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Scrollable content */}
        <div className="p-5 md:p-6 overflow-y-auto space-y-4 flex-1">
          {/* Pairing showcase: Selected Athlete + Drawn/Target Partner */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
            <div className="rounded-2xl border border-slate-200 bg-[#F6F8F7] p-3.5 text-center">
              <p className="font-mono text-xs font-bold text-[#0E7C5B]">
                Trình {myTier}
              </p>
              <p className="text-sm font-bold text-slate-900 mt-1 leading-snug break-words">
                {athlete.name}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {CATEGORY_LABELS[selectedCat]}
              </p>
            </div>

            <span className="font-mono text-base font-bold text-slate-400">+</span>

            <div
              className={`rounded-2xl border p-3.5 text-center transition-colors ${
                activePair
                  ? 'border-[#0E7C5B] bg-emerald-50/70'
                  : spinning
                    ? 'border-amber-400 bg-amber-50/60'
                    : 'border-dashed border-slate-300 bg-white'
              }`}
            >
              <p
                className={`font-mono text-xs font-bold ${
                  activePair ? 'text-[#0E7C5B]' : 'text-amber-700'
                }`}
              >
                {partnerActualTier ? `Trình ${partnerActualTier}` : configuredTiersSummary}
              </p>
              <p className="text-sm font-bold text-slate-900 mt-1 leading-snug break-words">
                {spinning
                  ? rouletteName ?? 'Đang chọn...'
                  : partnerName ?? 'Chờ bốc thăm'}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {activePair
                  ? `Bảng ${activePair.groupId} · TB ${activePair.combinedSkill.toFixed(1)}`
                  : spinning
                    ? 'Đang quay ngẫu nhiên'
                    : `Còn ${filteredCandidates.length} ứng viên`}
              </p>
            </div>
          </div>

          {activePair ? (
            /* Paired state + auto-scheduled matches */
            <div className="space-y-3">
              <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-xl px-4 py-3 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#0E7C5B] shrink-0 mt-0.5" />
                <div className="text-xs text-slate-800 leading-relaxed">
                  <p className="font-bold text-[#0E7C5B]">
                    Đã hoàn tất bắt cặp · {formatPairingRuleLabel(activePair)} · Bảng {activePair.groupId}
                  </p>
                  <p className="mt-0.5">
                    <strong>{activePair.playerNames[0]}</strong> [Trình {activePair.playerTiers[0]}] bắt cặp cùng{' '}
                    <strong>{activePair.playerNames[1]}</strong> [Trình {activePair.playerTiers[1]}].
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <CalendarClock className="w-4 h-4 text-[#0E7C5B]" />
                  <span>Lịch thi đấu tự động ({scheduledMatchesForPair.length} trận)</span>
                </p>
                {scheduledMatchesForPair.length === 0 ? (
                  <p className="text-xs text-slate-500 bg-[#F6F8F7] rounded-xl px-3.5 py-3">
                    Đang chờ cặp tiếp theo bốc thăm vào Bảng {activePair.groupId} để hệ thống tự động xếp giờ đấu.
                  </p>
                ) : (
                  <div className="border border-slate-200/80 rounded-xl divide-y divide-slate-100">
                    {scheduledMatchesForPair.map((m) => {
                      const opp =
                        m.pairAId === activePair.id ? m.pairBName : m.pairAName;
                      return (
                        <div
                          key={m.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-slate-800 truncate">
                            Gặp <strong className="font-semibold">{opp}</strong>
                          </span>
                          <span className="font-mono font-semibold text-[#0E7C5B] tabular-nums whitespace-nowrap shrink-0">
                            {m.scheduledDate ? `${formatDateShortVi(m.scheduledDate)} · ` : ''}
                            {m.scheduledTime} · Sân {m.court}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Ready to draw using category's saved once-per-category tier rule */
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200/90 bg-white px-3.5 py-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800">
                      Thiết lập {CATEGORY_LABELS[selectedCat]}: Trình {myTier} ↔ {configuredTiersSummary} · Chia {configuredGroupCount} bảng
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Áp dụng chung cho toàn bộ nội dung {CATEGORY_LABELS[selectedCat]} (thiết lập 1 lần).
                    </p>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={spinning}
                      onClick={() => setEditingRule((v) => !v)}
                      className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 hover:border-[#0E7C5B] hover:text-[#0E7C5B] text-[11px] font-semibold text-slate-700 flex items-center gap-1 shrink-0 transition-colors"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>{editingRule ? 'Xong' : 'Đổi quy tắc'}</span>
                    </button>
                  )}
                </div>

                {editingRule && isAdmin && (
                  <div className="pt-2.5 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-600 font-medium">
                        Lưu trình ghép cho Trình {myTier} ({CATEGORY_LABELS[selectedCat]}):
                      </span>
                      <div className="flex items-center gap-2 font-semibold">
                        <button
                          type="button"
                          disabled={savingRule}
                          onClick={() => handleApplyPreset([defaultTargetTier])}
                          className="text-[#0E7C5B] hover:underline"
                        >
                          Mặc định ({defaultTargetTier})
                        </button>
                        <span className="text-slate-300">·</span>
                        <button
                          type="button"
                          disabled={savingRule}
                          onClick={() => handleApplyPreset([...TIER_ORDER])}
                          className="text-slate-600 hover:text-slate-900 hover:underline"
                        >
                          Tất cả
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {TIER_ORDER.map((t) => {
                        const active = configuredPartnerTiers.includes(t);
                        const count = countByTier[t];
                        return (
                          <button
                            key={t}
                            type="button"
                            disabled={spinning || savingRule}
                            onClick={() => handleToggleCategoryPartnerTier(t)}
                            className={`min-h-[44px] px-2 py-1.5 rounded-xl border text-center transition-colors ${
                              active
                                ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            } ${count === 0 && !active ? 'opacity-60' : ''}`}
                          >
                            <div className="text-xs font-bold font-mono">Trình {t}</div>
                            <div className="text-[10px] font-mono tabular-nums opacity-80">
                              {count} VĐV
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-[#F6F8F7] rounded-xl p-3.5 space-y-1.5">
                <p className="text-xs font-bold text-slate-800">
                  Ứng viên phù hợp ({filteredCandidates.length} VĐV · {configuredTiersSummary})
                </p>
                {filteredCandidates.length > 0 ? (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {filteredCandidates
                      .map((c) => {
                        const cross =
                          selectedCat === 'XD' && c.gender === athlete.gender && c.crossGenderEligible
                            ? c.gender === 'M'
                              ? ' · vị trí Nữ'
                              : ' · vị trí Nam'
                            : c.crossGenderEligible &&
                                ((selectedCat === 'WD' && c.gender === 'M') ||
                                  (selectedCat === 'MD' && c.gender === 'F'))
                              ? ' · chéo giới'
                              : '';
                        return `${c.name} [${resolveAthleteTier(c)}${cross}]`;
                      })
                      .join(' · ')}
                  </p>
                ) : allEligibleCandidates.length > 0 ? (
                  <p className="text-xs text-amber-800 leading-relaxed">
                    Hiện chưa có VĐV nào còn trống ở {configuredTiersSummary}. Còn ứng viên ở trình{' '}
                    {TIER_ORDER.filter((t) => countByTier[t] > 0).join(', ')} — bạn có thể bấm{' '}
                    <strong>Đổi quy tắc</strong> ở trên hoặc thiết lập tại tab Bảng đấu.
                  </p>
                ) : (
                  <p className="text-xs text-slate-500">
                    Không còn vận động viên nào chưa ghép cặp phù hợp cho nội dung {CATEGORY_LABELS[selectedCat]}.
                  </p>
                )}
              </div>

              {!isAdmin && (
                <p className="text-xs text-slate-500 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Chỉ quản trị viên mới có quyền nhấn bốc thăm và chỉnh sửa vận động viên.</span>
                </p>
              )}
            </div>
          )}

          {error && (
            <p className="text-sm font-medium text-red-700 bg-red-50 px-3.5 py-2.5 rounded-xl">
              {error}
            </p>
          )}
        </div>

        {/* Footer CTA */}
        <div className="p-4 border-t border-slate-100 bg-white flex gap-2.5 shrink-0 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-12 rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-semibold text-slate-700"
          >
            Đóng
          </button>

          {activePair ? (
            <button
              type="button"
              onClick={() => onSpeakDrawResult(activePair)}
              className="flex-[1.5] h-12 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              {loadingSpeechId === `pair_${activePair.id}` ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : speakingId === `pair_${activePair.id}` ? (
                <Square className="w-4 h-4 fill-current" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
              <span>
                {speakingId === `pair_${activePair.id}`
                  ? 'Dừng đọc loa'
                  : 'Phát loa kết quả'}
              </span>
            </button>
          ) : isAdmin ? (
            <button
              type="button"
              disabled={spinning || filteredCandidates.length === 0}
              onClick={handleStartDraw}
              className="flex-[1.5] h-12 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              {spinning ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Dices className="w-4 h-4" />
              )}
              <span>{spinning ? 'Đang bốc thăm...' : 'Bốc thăm ngẫu nhiên'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAdminLogin();
              }}
              className="flex-[1.5] h-12 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Lock className="w-4 h-4" />
              <span>Đăng nhập Quản trị</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
