import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Dices,
  LayoutGrid,
  Loader2,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
  Trophy,
  Volume2,
} from 'lucide-react';
import type {
  Athlete,
  Category,
  CategoryDrawConfig,
  Match,
  Pair,
  PairingMode,
  SkillTier,
  TournamentState,
} from '../types';
import { CATEGORY_LABELS } from '../types';
import {
  canAthletePlayCategory,
  computeFinalRoundRobinStandings,
  computeGroupStandings,
  createDefaultTierPartnerMap,
  formatGroupTierSummary,
  formatPairingRuleLabel,
  partitionXdSlots,
  resolveAthleteTier,
  TIER_ORDER,
} from '../lib/tournamentEngine';
import { MatchCard } from './MatchCard';
import { PairEditorModal } from './PairEditorModal';

interface DrawResult {
  drawnPairs: Pair[];
  balanceSummary: {
    avgSkill: number;
    spread: number;
    afCount?: number;
    beCount?: number;
    cdCount?: number;
    adCount: number;
    bcCount: number;
  };
  unmatchedCount: number;
}

interface GroupsViewProps {
  state: TournamentState;
  isAdmin: boolean;
  speakingId: string | null;
  loadingSpeechId: string | null;
  onSelectAthleteForDraw: (athlete: Athlete, category: Category) => void;
  onGenerateDraw: (
    category: Category,
    groupCount: number,
    pairingMode: PairingMode,
    shuffleWithinBand: boolean,
    allowedTiers?: SkillTier[]
  ) => Promise<DrawResult>;
  onResetCategoryDraw: (category: Category) => Promise<void>;
  onRebalanceGroups: (
    category: Category,
    groupCount: number
  ) => Promise<Array<{ groupId: string; pairCount: number; tierSummary: string }>>;
  onGenerateKnockout: (category: Category) => Promise<void>;
  onSpeakCategoryDraw: (category: Category, pairs: Pair[]) => void;
  onSpeakMatch: (match: Match) => void;
  onEditScore: (match: Match) => void;
  onEditSchedule: (match: Match) => void;
  onAddPair: (payload: {
    category: Category;
    player1Id: string;
    player2Id: string;
    groupId: string;
  }) => Promise<void>;
  onUpdatePair: (
    pairId: string,
    payload: { player1Id: string; player2Id: string; groupId: string }
  ) => Promise<void>;
  onDeletePair: (pairId: string) => Promise<void>;
  onUpdateCategoryDrawConfig: (
    category: Category,
    patch: Partial<CategoryDrawConfig>
  ) => Promise<void>;
  onOpenPoster: (scope: Category) => void;
  onOpenMotionScorer: (match: Match) => void;
}

export function GroupsView({
  state,
  isAdmin,
  speakingId,
  loadingSpeechId,
  onSelectAthleteForDraw,
  onGenerateDraw,
  onResetCategoryDraw,
  onRebalanceGroups,
  onGenerateKnockout,
  onSpeakCategoryDraw,
  onSpeakMatch,
  onEditScore,
  onEditSchedule,
  onAddPair,
  onUpdatePair,
  onDeletePair,
  onUpdateCategoryDrawConfig,
  onOpenPoster,
  onOpenMotionScorer,
}: GroupsViewProps) {
  const [category, setCategory] = useState<Category>('MD');
  const [pairingMode, setPairingMode] = useState<PairingMode>('tier_balanced');
  const [pendingGroupCount, setPendingGroupCount] = useState<Partial<Record<Category, number>>>({});
  const [shuffleWithinBand, setShuffleWithinBand] = useState<boolean>(true);
  const [showTierRuleMatrix, setShowTierRuleMatrix] = useState(false);
  const [savingTierConfig, setSavingTierConfig] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'redraw' | 'reset' | null>(null);
  const [busy, setBusy] = useState(false);
  const [shuffling, setShuffling] = useState(false);
  const [lastDrawPairs, setLastDrawPairs] = useState<Pair[] | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [editingPair, setEditingPair] = useState<Pair | null>(null);
  const [deletingPairId, setDeletingPairId] = useState<string | null>(null);
  const [pairBusy, setPairBusy] = useState(false);

  const categoryConfig = useMemo<CategoryDrawConfig>(() => {
    const saved = state.categoryDrawConfig?.[category];
    if (saved) return saved;
    return {
      allowedTiers: [...TIER_ORDER],
      tierPartnerMap: createDefaultTierPartnerMap(),
      groupCount: 2,
    };
  }, [state.categoryDrawConfig, category]);

  const selectedTiers = categoryConfig.allowedTiers;
  const tierPartnerMap = categoryConfig.tierPartnerMap;
  const groupCount = pendingGroupCount[category] ?? categoryConfig.groupCount ?? 2;

  const catPairs = useMemo(
    () => state.pairs.filter((p) => p.category === category),
    [state.pairs, category]
  );

  const standings = useMemo(
    () => computeGroupStandings(state.pairs, state.matches, category),
    [state.pairs, state.matches, category]
  );

  const groupKeys = Object.keys(standings).sort();

  const playoffMatches = useMemo(
    () =>
      state.matches
        .filter((m) => m.category === category && m.stage === 'playoff')
        .sort((a, b) => a.order - b.order),
    [state.matches, category]
  );

  const finalRoundRobinMatches = useMemo(
    () =>
      state.matches
        .filter((m) => m.category === category && m.stage === 'final_round_robin')
        .sort((a, b) => a.order - b.order),
    [state.matches, category]
  );

  const finalRoundRobinStandings = useMemo(
    () => computeFinalRoundRobinStandings(state.pairs, state.matches, category),
    [state.pairs, state.matches, category]
  );

  const knockoutMatches = useMemo(
    () =>
      state.matches
        .filter(
          (m) =>
            m.category === category &&
            m.stage !== 'group' &&
            m.stage !== 'playoff' &&
            m.stage !== 'final_round_robin'
        )
        .sort((a, b) => a.order - b.order),
    [state.matches, category]
  );

  const unpairedAthletes = useMemo(() => {
    const pairedIds = new Set(catPairs.flatMap((p) => p.playerIds));
    return state.athletes.filter((a) => {
      if (pairedIds.has(a.id) || !a.categories.includes(category)) return false;
      return canAthletePlayCategory(a, category);
    });
  }, [state.athletes, catPairs, category]);

  const tierBuckets = useMemo(() => {
    const empty = (): Record<SkillTier, number> => ({
      A: 0,
      B: 0,
      C: 0,
      D: 0,
      E: 0,
      F: 0,
      G: 0,
      H: 0,
    });
    const eligible = state.athletes.filter(
      (a) => a.categories.includes(category) && canAthletePlayCategory(a, category)
    );
    const total = empty();
    for (const a of eligible) {
      total[resolveAthleteTier(a)] += 1;
    }

    if (category === 'XD') {
      const { maleSlot, femaleSlot } = partitionXdSlots(eligible);
      const m = empty();
      const f = empty();
      for (const a of maleSlot) m[resolveAthleteTier(a)] += 1;
      for (const a of femaleSlot) f[resolveAthleteTier(a)] += 1;
      const crossCount = eligible.filter((a) => a.crossGenderEligible).length;
      return {
        isMixed: true as const,
        m,
        f,
        total,
        crossCount,
      };
    }

    const crossCount = eligible.filter((a) => a.crossGenderEligible).length;
    return {
      isMixed: false as const,
      m: empty(),
      f: empty(),
      total,
      crossCount,
    };
  }, [state.athletes, category]);

  const selectedTierEligibleCount = useMemo(() => {
    const set = new Set(selectedTiers);
    return state.athletes.filter(
      (a) =>
        a.categories.includes(category) &&
        canAthletePlayCategory(a, category) &&
        set.has(resolveAthleteTier(a))
    ).length;
  }, [state.athletes, category, selectedTiers]);

  const balanceStats = useMemo(() => {
    if (catPairs.length === 0) {
      return { avg: 0, spread: 0 };
    }
    const vals = catPairs.map((p) => p.combinedSkill);
    const avg = Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 10) / 10;
    const spread = Math.round((Math.max(...vals) - Math.min(...vals)) * 10) / 10;
    return { avg, spread };
  }, [catPairs]);

  async function persistCategoryConfig(patch: Partial<CategoryDrawConfig>) {
    if (!isAdmin || savingTierConfig) return;
    setError(null);
    setSavingTierConfig(true);
    try {
      await onUpdateCategoryDrawConfig(category, patch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu thiết lập trình bốc thăm.');
    } finally {
      setSavingTierConfig(false);
    }
  }

  async function handleGroupCountChange(nextVal: number) {
    if (!Number.isInteger(nextVal) || nextVal < 1 || nextVal > 4) return;
    setPendingGroupCount((prev) => ({ ...prev, [category]: nextVal }));
    if (!isAdmin) return;
    setError(null);
    try {
      await onUpdateCategoryDrawConfig(category, { groupCount: nextVal });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu số bảng chia.');
    } finally {
      setPendingGroupCount((prev) => {
        const next = { ...prev };
        delete next[category];
        return next;
      });
    }
  }

  function toggleDrawTier(t: SkillTier) {
    const exists = selectedTiers.includes(t);
    const next = exists
      ? selectedTiers.filter((x) => x !== t)
      : TIER_ORDER.filter((tier) => tier === t || selectedTiers.includes(tier));
    if (next.length === 0) return;
    void persistCategoryConfig({ allowedTiers: next });
  }

  function togglePartnerTierPair(sourceTier: SkillTier, targetTier: SkillTier) {
    const currentList = tierPartnerMap[sourceTier] ?? [];
    const exists = currentList.includes(targetTier);
    const nextSourceList = exists
      ? currentList.filter((x) => x !== targetTier)
      : TIER_ORDER.filter((tier) => tier === targetTier || currentList.includes(tier));
    if (nextSourceList.length === 0) return;

    const nextMap: Record<SkillTier, SkillTier[]> = {
      ...tierPartnerMap,
      [sourceTier]: nextSourceList,
    };

    // Keep pairing rules symmetric between tiers when toggling
    if (sourceTier !== targetTier) {
      const targetList = tierPartnerMap[targetTier] ?? [];
      if (!exists && !targetList.includes(sourceTier)) {
        nextMap[targetTier] = TIER_ORDER.filter(
          (tier) => tier === sourceTier || targetList.includes(tier)
        );
      } else if (exists && targetList.includes(sourceTier) && targetList.length > 1) {
        nextMap[targetTier] = targetList.filter((x) => x !== sourceTier);
      }
    }

    void persistCategoryConfig({ tierPartnerMap: nextMap });
  }

  function applyPartnerMapPreset(preset: 'balanced' | 'all') {
    if (preset === 'balanced') {
      void persistCategoryConfig({ tierPartnerMap: createDefaultTierPartnerMap() });
      return;
    }
    const allMap: Record<SkillTier, SkillTier[]> = {
      A: [...TIER_ORDER],
      B: [...TIER_ORDER],
      C: [...TIER_ORDER],
      D: [...TIER_ORDER],
      E: [...TIER_ORDER],
      F: [...TIER_ORDER],
      G: [...TIER_ORDER],
      H: [...TIER_ORDER],
    };
    void persistCategoryConfig({ tierPartnerMap: allMap });
  }

  async function executeDraw() {
    setBusy(true);
    setShuffling(true);
    setError(null);
    setFeedback(null);
    try {
      const [res] = await Promise.all([
        onGenerateDraw(category, groupCount, pairingMode, shuffleWithinBand, selectedTiers),
        new Promise((resolve) => setTimeout(resolve, 450)),
      ]);
      setConfirmAction(null);
      setLastDrawPairs(res.drawnPairs);
      const tierLabel =
        selectedTiers.length === TIER_ORDER.length
          ? 'A–H'
          : `Trình ${selectedTiers.join(', ')}`;
      if (pairingMode === 'tier_balanced') {
        setFeedback(
          `Bốc thăm xong (${CATEGORY_LABELS[category]} · ${tierLabel}): đã ghép ${res.drawnPairs.length} cặp cân bằng mạnh – yếu (độ lệch ±${res.balanceSummary.spread}).`
        );
      } else if (pairingMode === 'random_selected') {
        setFeedback(
          `Đã bốc thăm ngẫu nhiên ${res.drawnPairs.length} cặp trong nhóm ${tierLabel} cho ${CATEGORY_LABELS[category]}.`
        );
      } else {
        setFeedback(
          `Đã ghép ${res.drawnPairs.length} cặp cân bằng điểm (${tierLabel}, độ lệch ±${res.balanceSummary.spread}) cho ${CATEGORY_LABELS[category]}.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể bốc thăm chia bảng.');
    } finally {
      setBusy(false);
      setShuffling(false);
    }
  }

  async function executeResetCategory() {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await onResetCategoryDraw(category);
      setConfirmAction(null);
      setLastDrawPairs(null);
      setFeedback(
        `Đã xóa các cặp ${CATEGORY_LABELS[category]}. Giờ bạn có thể chọn từng tên VĐV để mở giao diện bốc thăm ngẫu nhiên theo các trình độ tùy chọn.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa cặp hiện tại.');
    } finally {
      setBusy(false);
    }
  }

  async function handleKnockout() {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await onGenerateKnockout(category);
      if (groupKeys.length === 3) {
        setFeedback(
          `Đã tạo 3 trận loại chéo (1A–2B, 1B–2C, 1C–2A) cho ${CATEGORY_LABELS[category]}. Sau khi xong 3 trận này, hệ thống sẽ tự động xếp Vòng tròn Chung kết cho 3 đội thắng để chọn Nhất, Nhì và Ba.`
        );
      } else {
        setFeedback(
          `Đã tạo lịch vòng loại trực tiếp cho ${CATEGORY_LABELS[category]} theo BXH hiện tại.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : groupKeys.length === 3
            ? 'Không thể tạo Vòng tròn Chung kết.'
            : 'Không thể tạo vòng loại trực tiếp.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRebalanceGroups() {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const summaries = await onRebalanceGroups(category, groupCount);
      const text = summaries
        .map((s) => `Bảng ${s.groupId} (${s.tierSummary})`)
        .join(' · ');
      setFeedback(
        `Đã tự động chia bảng cân bằng trình cho ${CATEGORY_LABELS[category]}: ${text}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể chia bảng cân bằng trình.');
    } finally {
      setBusy(false);
    }
  }

  function openAddPairModal() {
    setEditingPair(null);
    setDeletingPairId(null);
    setPairModalOpen(true);
  }

  function openEditPairModal(pair: Pair) {
    setEditingPair(pair);
    setDeletingPairId(null);
    setPairModalOpen(true);
  }

  async function handleSavePair(payload: {
    player1Id: string;
    player2Id: string;
    groupId: string;
  }) {
    setError(null);
    setFeedback(null);
    if (editingPair) {
      await onUpdatePair(editingPair.id, payload);
      setFeedback(`Đã cập nhật cặp thi đấu tại Bảng ${payload.groupId}.`);
    } else {
      await onAddPair({ category, ...payload });
      setFeedback(`Đã bổ sung cặp thi đấu mới vào Bảng ${payload.groupId}.`);
    }
  }

  async function handleConfirmDeletePair(pairId: string) {
    setPairBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await onDeletePair(pairId);
      setDeletingPairId(null);
      setFeedback(`Đã xóa cặp thi đấu khỏi nội dung ${CATEGORY_LABELS[category]}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa cặp thi đấu.');
    } finally {
      setPairBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Category selector */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-xl">
        {(['MD', 'WD', 'XD'] as Category[]).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => {
              setCategory(cat);
              setConfirmAction(null);
              setLastDrawPairs(null);
              setError(null);
              setFeedback(null);
            }}
            className={`min-h-[42px] rounded-lg text-xs md:text-sm font-semibold transition-colors whitespace-nowrap px-2 ${
              category === cat
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {CATEGORY_LABELS[cat]}
          </button>
        ))}
      </div>

      {/* Random Tier Pairing Draw & Balance Summary Card */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#0E7C5B]">
              Phân hạng Trình A – H · Hỗ trợ đánh chéo giới · Thiết lập trình bốc thăm theo nội dung
            </p>
            <h2 className="text-lg md:text-xl font-bold text-slate-900 mt-0.5">
              Bốc thăm bắt cặp & Bảng đấu {CATEGORY_LABELS[category]}
            </h2>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenPoster(category)}
                className="min-h-[38px] px-3.5 rounded-xl border border-[#0E7C5B] bg-emerald-50/70 hover:bg-emerald-50 text-[#0E7C5B] text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Xuất Poster bảng & sơ đồ dán sân</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-5 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
            <div>
              <p className="text-xs text-slate-500">Đã ghép cặp</p>
              <p className="font-mono text-lg font-bold tabular-nums text-slate-900">
                {catPairs.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">TB / Lệch</p>
              <p className="font-mono text-lg font-bold tabular-nums text-[#0E7C5B]">
                {catPairs.length > 0 ? `${balanceStats.avg} (±${balanceStats.spread})` : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Chờ bốc thăm</p>
              <p className="font-mono text-lg font-bold tabular-nums text-amber-700">
                {unpairedAthletes.length} VĐV
              </p>
            </div>
          </div>
        </div>

        {/* Clean 8-tier distribution strip without hardcoded pairing hints */}
        <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 bg-[#F6F8F7] rounded-xl p-3 text-center">
          {TIER_ORDER.map((t) => (
            <div key={t} className="bg-white/80 rounded-lg py-1.5 px-1 border border-slate-200/60">
              <p className="font-mono text-[11px] font-bold text-slate-700">Trình {t}</p>
              <p className="font-mono text-sm font-extrabold tabular-nums text-[#0E7C5B]">
                {tierBuckets.total[t]}
              </p>
            </div>
          ))}
        </div>

        {tierBuckets.crossCount > 0 && (
          <p className="text-xs text-[#0E7C5B] font-medium">
            Đã tính thêm {tierBuckets.crossCount} VĐV có tùy chọn đánh chéo giới (nam đánh vị trí nữ / nữ đánh nội dung nam) cho nội dung {CATEGORY_LABELS[category]}.
          </p>
        )}

        {/* Unpaired athletes waiting list — tap any athlete to open random draw modal */}
        {unpairedAthletes.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-amber-800">
              Đang chờ bốc thăm ({unpairedAthletes.length} VĐV) · Chọn vào tên VĐV để bốc thăm nhanh theo thiết lập {CATEGORY_LABELS[category]}:
            </p>
            <div className="flex flex-wrap gap-2">
              {unpairedAthletes.map((ath) => {
                const athTier = resolveAthleteTier(ath);
                const isMale = ath.gender === 'M';
                const crossShort = ath.crossGenderEligible
                  ? isMale
                    ? ' · vị trí Nữ'
                    : ' · vị trí Nam'
                  : '';
                return (
                  <button
                    key={ath.id}
                    type="button"
                    onClick={() => onSelectAthleteForDraw(ath, category)}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white hover:border-[#0E7C5B] hover:text-[#0E7C5B] text-xs font-semibold text-slate-800 flex items-center gap-1.5 transition-colors"
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isMale ? 'bg-sky-500' : 'bg-rose-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{ath.name}</span>
                    <span className="font-mono text-[11px] text-[#0E7C5B]">
                      [{athTier}{crossShort}]
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Admin draw controls */}
        {isAdmin && (
          <div className="pt-3 border-t border-slate-100 space-y-3.5">
            {/* Pairing mode selector */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setPairingMode('tier_balanced')}
                className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                  pairingMode === 'tier_balanced'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ghép cân bằng mạnh – yếu
              </button>
              <button
                type="button"
                onClick={() => setPairingMode('random_selected')}
                className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                  pairingMode === 'random_selected'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ngẫu nhiên trong trình đã chọn
              </button>
              <button
                type="button"
                onClick={() => setPairingMode('balanced_elo')}
                className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                  pairingMode === 'balanced_elo'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tối ưu điểm trình độ
              </button>
            </div>

            {/* Once-per-category persisted tier selection */}
            <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#0E7C5B]" />
                    <span>
                      Thiết lập trình bốc thăm · {CATEGORY_LABELS[category]} (lưu 1 lần cho nội dung này)
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Chọn các trình tham gia bốc thăm ({selectedTierEligibleCount} VĐV phù hợp)
                  </p>
                </div>
                {selectedTiers.length < TIER_ORDER.length && (
                  <button
                    type="button"
                    disabled={savingTierConfig}
                    onClick={() => void persistCategoryConfig({ allowedTiers: [...TIER_ORDER] })}
                    className="text-xs font-semibold text-[#0E7C5B] hover:underline"
                  >
                    Chọn tất cả A–H
                  </button>
                )}
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                {TIER_ORDER.map((t) => {
                  const active = selectedTiers.includes(t);
                  const count = tierBuckets.total[t];
                  return (
                    <button
                      key={t}
                      type="button"
                      disabled={savingTierConfig}
                      onClick={() => toggleDrawTier(t)}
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

              {/* Per-category partner tier pairing rules (used when tapping any athlete to draw) */}
              <div className="pt-2.5 border-t border-slate-200/80 space-y-2.5">
                <button
                  type="button"
                  onClick={() => setShowTierRuleMatrix((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 text-left text-xs font-semibold text-slate-700 hover:text-[#0E7C5B] transition-colors"
                >
                  <span>
                    Quy tắc ghép trình khi bốc thăm từng VĐV ({CATEGORY_LABELS[category]})
                  </span>
                  {showTierRuleMatrix ? (
                    <ChevronUp className="w-4 h-4 shrink-0 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0 text-slate-400" />
                  )}
                </button>

                {showTierRuleMatrix && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-500">
                        Chọn mỗi trình được ghép ngẫu nhiên với trình nào (áp dụng tự động khi bấm tên VĐV):
                      </span>
                      <div className="flex items-center gap-2 font-semibold">
                        <button
                          type="button"
                          disabled={savingTierConfig}
                          onClick={() => applyPartnerMapPreset('balanced')}
                          className="text-[#0E7C5B] hover:underline"
                        >
                          Mặc định A–H · B–G · C–F · D–E
                        </button>
                        <span className="text-slate-300">·</span>
                        <button
                          type="button"
                          disabled={savingTierConfig}
                          onClick={() => applyPartnerMapPreset('all')}
                          className="text-slate-600 hover:text-slate-900 hover:underline"
                        >
                          Mọi trình A–H
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {TIER_ORDER.map((sourceTier) => {
                        const allowedForRow = tierPartnerMap[sourceTier] ?? [];
                        const rowCount = tierBuckets.total[sourceTier];
                        return (
                          <div
                            key={sourceTier}
                            className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-slate-200/80 px-3 py-2"
                          >
                            <div className="flex items-center gap-2 min-w-[100px]">
                              <span className="font-mono text-xs font-bold text-slate-900">
                                Trình {sourceTier}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                                ({rowCount})
                              </span>
                              <span className="text-slate-400 text-xs">↔</span>
                            </div>
                            <div className="flex items-center gap-1 flex-wrap">
                              {TIER_ORDER.map((targetTier) => {
                                const active = allowedForRow.includes(targetTier);
                                return (
                                  <button
                                    key={targetTier}
                                    type="button"
                                    disabled={savingTierConfig}
                                    onClick={() => togglePartnerTierPair(sourceTier, targetTier)}
                                    className={`min-w-[34px] h-8 px-2 rounded-lg font-mono text-xs font-bold border transition-colors ${
                                      active
                                        ? 'border-[#0E7C5B] bg-[#0E7C5B] text-white'
                                        : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-900'
                                    }`}
                                  >
                                    {targetTier}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="group-count-select"
                  className="text-xs font-medium text-slate-600 whitespace-nowrap"
                >
                  Số bảng chia:
                </label>
                <select
                  id="group-count-select"
                  value={groupCount}
                  onChange={(e) => void handleGroupCountChange(Number(e.target.value))}
                  className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold text-slate-800 focus:border-[#0E7C5B] focus:outline-none"
                >
                  <option value={1}>1 bảng (vòng tròn)</option>
                  <option value={2}>2 bảng (A, B)</option>
                  <option value={3}>3 bảng (A, B, C)</option>
                  <option value={4}>4 bảng (A–D)</option>
                </select>
              </div>

              {pairingMode === 'balanced_elo' && (
                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none min-h-[40px]">
                  <input
                    type="checkbox"
                    checked={shuffleWithinBand}
                    onChange={(e) => setShuffleWithinBand(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#0E7C5B]"
                  />
                  <span>Trộn ngẫu nhiên nhẹ trong cùng nhóm điểm</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {confirmAction === null ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (catPairs.length > 0 && !lastDrawPairs) setConfirmAction('redraw');
                      else executeDraw();
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] disabled:opacity-60 text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    {shuffling ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Dices className="w-4 h-4" />
                    )}
                    <span>
                      {shuffling
                        ? 'Đang bốc thăm...'
                        : 'Bốc thăm nhanh toàn bộ'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={openAddPairModal}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-[#0E7C5B] bg-emerald-50/70 hover:bg-emerald-50 text-[#0E7C5B] text-sm font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Bổ sung cặp đấu</span>
                  </button>

                  {catPairs.length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmAction('reset')}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-sm font-semibold flex items-center gap-2 transition-colors text-left"
                    >
                      <RotateCcw className="w-4 h-4 text-amber-700 shrink-0" />
                      <span>Xóa cặp để bốc thăm từng VĐV</span>
                    </button>
                  )}

                  {catPairs.length >= 2 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRebalanceGroups}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-[#0E7C5B]/40 bg-white hover:bg-emerald-50/60 text-slate-900 text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <LayoutGrid className="w-4 h-4 text-[#0E7C5B]" />
                      <span>Chia bảng cân bằng trình</span>
                    </button>
                  )}

                  {catPairs.length >= 2 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleKnockout}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-sm font-semibold flex items-center gap-2 transition-colors text-left"
                    >
                      <Trophy className="w-4 h-4 text-[#0E7C5B] shrink-0" />
                      <span>
                        {groupKeys.length === 3
                          ? 'Tạo Loại chéo & CK vòng tròn'
                          : 'Tạo Bán kết / Chung kết'}
                      </span>
                    </button>
                  )}
                </>
              ) : confirmAction === 'redraw' ? (
                <div className="flex flex-wrap items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2">
                  <span className="text-xs font-medium text-amber-950">
                    Bốc thăm lại toàn bộ sẽ ghép mới tất cả cặp & lịch đấu {CATEGORY_LABELS[category]}?
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={executeDraw}
                    className="min-h-[36px] px-3 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    {busy ? 'Đang bốc thăm...' : 'Xác nhận'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[36px] px-3 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-semibold whitespace-nowrap"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2">
                  <span className="text-xs font-medium text-amber-950">
                    Xóa các cặp hiện tại của {CATEGORY_LABELS[category]} để chọn từng VĐV bốc thăm ngẫu nhiên lại?
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={executeResetCategory}
                    className="min-h-[36px] px-3 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    {busy ? 'Đang xóa...' : 'Xác nhận xóa cặp'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[36px] px-3 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-semibold whitespace-nowrap"
                  >
                    Hủy
                  </button>
                </div>
              )}
            </div>

            {feedback && (
              <p className="text-xs font-medium text-[#0E7C5B] bg-emerald-50 px-3.5 py-2.5 rounded-xl">
                {feedback}
              </p>
            )}
            {error && (
              <p className="text-xs font-medium text-red-700 bg-red-50 px-3.5 py-2.5 rounded-xl">
                {error}
              </p>
            )}

            {lastDrawPairs && lastDrawPairs.length > 0 && (
              <div className="bg-[#F6F8F7] rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-900">
                    Kết quả bốc thăm ngẫu nhiên vừa tạo ({lastDrawPairs.length} cặp)
                  </p>
                  <button
                    type="button"
                    onClick={() => setLastDrawPairs(null)}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800"
                  >
                    Ẩn
                  </button>
                </div>
                <div className="divide-y divide-slate-200/70">
                  {lastDrawPairs.map((p, i) => (
                    <div
                      key={p.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs md:text-sm"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-slate-400 mr-2 tabular-nums">
                          {i + 1}.
                        </span>
                        <span className="font-semibold text-slate-900">
                          {p.playerNames[0]}
                        </span>
                        <span className="font-mono text-xs text-[#0E7C5B] font-semibold ml-1">
                          [{p.playerTiers[0]}]
                        </span>
                        <span className="mx-1.5 text-slate-400">+</span>
                        <span className="font-semibold text-slate-900">
                          {p.playerNames[1]}
                        </span>
                        <span className="font-mono text-xs text-[#0E7C5B] font-semibold ml-1">
                          [{p.playerTiers[1]}]
                        </span>
                      </div>
                      <span className="text-xs font-mono text-slate-600 whitespace-nowrap shrink-0">
                        {formatPairingRuleLabel(p)} · Bảng {p.groupId}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Standings tables */}
      {groupKeys.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center">
          <p className="text-base font-semibold text-slate-800">
            Đang chờ bốc thăm cho nội dung {CATEGORY_LABELS[category]}
          </p>
          <p className="text-sm text-slate-500 mt-1">
            Chọn vào tên vận động viên ở trên để bốc thăm ngẫu nhiên theo các trình độ mong muốn, hoặc quản trị viên nhấn &ldquo;Bốc thăm nhanh toàn bộ&rdquo;.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {groupKeys.map((gKey) => {
            const rows = standings[gKey];
            const groupPairs = catPairs.filter((p) => p.groupId === gKey);
            const tierSummary = formatGroupTierSummary(groupPairs);
            const groupAvg =
              rows.length > 0
                ? (rows.reduce((s, r) => s + r.combinedSkill, 0) / rows.length).toFixed(1)
                : '0.0';

            return (
              <section
                key={gKey}
                className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden"
              >
                <div className="px-4 md:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Bảng {gKey}</h3>
                    {tierSummary && (
                      <p className="text-[11px] font-mono text-[#0E7C5B] font-semibold mt-0.5 tabular-nums">
                        Trình: {tierSummary}
                      </p>
                    )}
                  </div>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    {rows.length} cặp · TB {groupAvg}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="text-[11px] font-medium text-slate-400 border-b border-slate-100">
                        <th className="py-2.5 pl-4 pr-2 w-8">#</th>
                        <th className="py-2.5 pr-2">Cặp đấu</th>
                        <th className="py-2.5 px-2 text-center">Trận</th>
                        <th className="py-2.5 px-2 text-center">T–B</th>
                        <th className="py-2.5 px-2 text-center">HS Ván</th>
                        <th className="py-2.5 pl-2 pr-4 text-right">Điểm</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {rows.map((row, idx) => {
                        const setDiff = row.setsWon - row.setsLost;
                        const qualifies = idx < 2;
                        const pairInfo = catPairs.find((p) => p.id === row.pairId);
                        return (
                          <tr key={row.pairId} className={qualifies ? 'bg-emerald-50/30' : ''}>
                            <td className="py-3 pl-4 pr-2 font-mono text-xs font-bold tabular-nums text-slate-500">
                              <span className={qualifies ? 'text-[#0E7C5B]' : ''}>
                                {idx + 1}
                              </span>
                            </td>
                            <td className="py-3 pr-2">
                              <div className="font-semibold text-slate-900 leading-snug">
                                {row.pairName}
                              </div>
                              <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                                {pairInfo ? `${formatPairingRuleLabel(pairInfo)} · ` : ''}
                                Hạt giống #{row.seed} · TB {row.combinedSkill.toFixed(1)}
                              </div>
                            </td>
                            <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-slate-600">
                              {row.played}
                            </td>
                            <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                              {row.won}–{row.lost}
                            </td>
                            <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-slate-600">
                              {setDiff > 0 ? `+${setDiff}` : setDiff}
                            </td>
                            <td className="py-3 pl-2 pr-4 text-right font-mono text-sm font-bold tabular-nums text-slate-900">
                              {row.matchPoints}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* 3-Group Cross-Playoff stage (1A vs 2B, 1B vs 2C, 1C vs 2A -> 3 winners) */}
      {playoffMatches.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Vòng loại chéo 3 bảng · {CATEGORY_LABELS[category]}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Nhất A – Nhì B · Nhất B – Nhì C · Nhất C – Nhì A (3 đội thắng vào Vòng tròn Chung kết)
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-[#0E7C5B] tabular-nums">
              {playoffMatches.filter((m) => m.status === 'completed').length}/
              {playoffMatches.length} trận đã đấu
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
            {playoffMatches.map((m) => (
              <MatchCard
                key={m.id}
                match={m}
                qualifyingFormat={state.qualifyingFormat}
                finalFormat={state.finalFormat}
                isAdmin={isAdmin}
                speakingId={speakingId}
                loadingSpeechId={loadingSpeechId}
                onSpeakMatch={onSpeakMatch}
                onEditScore={onEditScore}
                onEditSchedule={onEditSchedule}
                onOpenMotionScorer={onOpenMotionScorer}
              />
            ))}
          </div>
          {finalRoundRobinMatches.length === 0 && (
            <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2.5">
              Khi nhập xong tỉ số cả 3 trận loại chéo, hệ thống sẽ tự động tạo 3 trận Vòng tròn Chung kết cho 3 đội thắng để tính điểm chọn Nhất, Nhì và Ba.
            </p>
          )}
        </section>
      )}

      {/* 3-Group Final Round-Robin stage (3 cross-playoff winners play round-robin for 1st, 2nd, 3rd) */}
      {finalRoundRobinMatches.length > 0 && (
        <section className="space-y-4">
          <div className="bg-white rounded-2xl border border-amber-200/90 overflow-hidden">
            <div className="px-4 md:px-5 py-3.5 bg-amber-50/70 border-b border-amber-200/70 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Vòng tròn Chung kết 3 đội · {CATEGORY_LABELS[category]}</span>
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  3 đội thắng vòng loại chéo (1A–2B, 1B–2C, 1C–2A) đấu vòng tròn tính điểm chọn Nhất, Nhì và Ba
                </p>
              </div>
              <span className="text-xs font-mono font-semibold text-amber-800 tabular-nums">
                {finalRoundRobinMatches.filter((m) => m.status === 'completed').length}/
                {finalRoundRobinMatches.length} trận đã đấu
              </span>
            </div>

            {finalRoundRobinStandings.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="text-[11px] font-medium text-slate-400 border-b border-slate-100">
                      <th className="py-2.5 pl-4 pr-2 w-16">Hạng</th>
                      <th className="py-2.5 pr-2">Cặp đấu</th>
                      <th className="py-2.5 px-2 text-center">Trận</th>
                      <th className="py-2.5 px-2 text-center">T–B</th>
                      <th className="py-2.5 px-2 text-center">HS Ván</th>
                      <th className="py-2.5 px-2 text-center">HS Điểm</th>
                      <th className="py-2.5 pl-2 pr-4 text-right">Điểm</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {finalRoundRobinStandings.map((row, idx) => {
                      const setDiff = row.setsWon - row.setsLost;
                      const ptDiff = row.pointsFor - row.pointsAgainst;
                      const rankLabel =
                        idx === 0 ? 'Nhất' : idx === 1 ? 'Nhì' : idx === 2 ? 'Ba' : `#${idx + 1}`;
                      const rowBg =
                        idx === 0
                          ? 'bg-amber-50/70'
                          : idx === 1
                            ? 'bg-slate-50/80'
                            : idx === 2
                              ? 'bg-orange-50/40'
                              : '';
                      const rankColor =
                        idx === 0
                          ? 'text-amber-700'
                          : idx === 1
                            ? 'text-slate-700'
                            : idx === 2
                              ? 'text-orange-700'
                              : 'text-slate-400';

                      return (
                        <tr key={row.pairId} className={rowBg}>
                          <td className="py-3 pl-4 pr-2 font-mono text-xs font-bold whitespace-nowrap">
                            <span className={rankColor}>{rankLabel}</span>
                          </td>
                          <td className="py-3 pr-2">
                            <div className="font-semibold text-slate-900 leading-snug">
                              {row.pairName}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                              Từ Bảng {row.groupId}
                            </div>
                          </td>
                          <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-slate-600">
                            {row.played}
                          </td>
                          <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                            {row.won}–{row.lost}
                          </td>
                          <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-slate-600">
                            {setDiff > 0 ? `+${setDiff}` : setDiff}
                          </td>
                          <td className="py-3 px-2 text-center font-mono text-xs tabular-nums text-slate-600">
                            {ptDiff > 0 ? `+${ptDiff}` : ptDiff}
                          </td>
                          <td className="py-3 pl-2 pr-4 text-right font-mono text-sm font-bold tabular-nums text-slate-900">
                            {row.matchPoints}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {finalRoundRobinMatches.map((m) => (
              <MatchCard
                key={m.id}
                match={m}
                qualifyingFormat={state.qualifyingFormat}
                finalFormat={state.finalFormat}
                isAdmin={isAdmin}
                speakingId={speakingId}
                loadingSpeechId={loadingSpeechId}
                onSpeakMatch={onSpeakMatch}
                onEditScore={onEditScore}
                onEditSchedule={onEditSchedule}
                onOpenMotionScorer={onOpenMotionScorer}
              />
            ))}
          </div>
        </section>
      )}

      {/* Knockout matches if created */}
      {knockoutMatches.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-base font-bold text-slate-900">
            Vòng loại trực tiếp · {CATEGORY_LABELS[category]}
          </h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {knockoutMatches.map((m) => (
              <MatchCard
                key={m.id}
                match={m}
                qualifyingFormat={state.qualifyingFormat}
                finalFormat={state.finalFormat}
                isAdmin={isAdmin}
                speakingId={speakingId}
                loadingSpeechId={loadingSpeechId}
                onSpeakMatch={onSpeakMatch}
                onEditScore={onEditScore}
                onEditSchedule={onEditSchedule}
                onOpenMotionScorer={onOpenMotionScorer}
              />
            ))}
          </div>
        </section>
      )}

      {/* Transparent pair tier breakdown + Admin Pair Management */}
      {(catPairs.length > 0 || isAdmin) && (
        <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Danh sách bắt cặp theo trình độ ({CATEGORY_LABELS[category]})
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                {isAdmin
                  ? 'Hiển thị hạng trình độ (A – H) của từng thành viên. Quản trị viên có thể bổ sung, đổi người hoặc đổi bảng trực tiếp.'
                  : 'Hiển thị hạng trình độ (A – H) của từng thành viên sau khi bốc thăm ngẫu nhiên.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isAdmin && (
                <button
                  type="button"
                  onClick={openAddPairModal}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Bổ sung cặp</span>
                </button>
              )}
              {catPairs.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSpeakCategoryDraw(category, catPairs)}
                  className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    speakingId === `draw_${category}`
                      ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  {loadingSpeechId === `draw_${category}` ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0E7C5B]" />
                  ) : speakingId === `draw_${category}` ? (
                    <Square className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-[#0E7C5B]" />
                  )}
                  <span>
                    {speakingId === `draw_${category}`
                      ? 'Dừng đọc'
                      : 'Phát loa kết quả bốc thăm'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {catPairs.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">
              Chưa có cặp nào trong nội dung này. Nhấn &ldquo;Bổ sung cặp&rdquo; hoặc bốc thăm để thêm cặp mới.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {[...catPairs]
                .sort((a, b) => a.seed - b.seed)
                .map((p) => {
                  const confirmingDelete = deletingPairId === p.id;
                  return (
                    <div
                      key={p.id}
                      className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-xs text-slate-400 mr-2 tabular-nums">
                          #{p.seed}
                        </span>
                        <span className="font-semibold text-slate-900">
                          {p.playerNames[0]}
                        </span>
                        <span className="font-mono text-xs text-[#0E7C5B] font-semibold ml-1 tabular-nums">
                          [Trình {p.playerTiers[0]}]
                        </span>
                        <span className="mx-1.5 text-slate-300">+</span>
                        <span className="font-semibold text-slate-900">
                          {p.playerNames[1]}
                        </span>
                        <span className="font-mono text-xs text-[#0E7C5B] font-semibold ml-1 tabular-nums">
                          [Trình {p.playerTiers[1]}]
                        </span>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                        <div className="text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          <span className="font-semibold text-slate-800">
                            {formatPairingRuleLabel(p)}
                          </span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span>Bảng {p.groupId}</span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <strong className="text-[#0E7C5B]">TB {p.combinedSkill.toFixed(1)}</strong>
                        </div>

                        {isAdmin && (
                          confirmingDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={pairBusy}
                                onClick={() => handleConfirmDeletePair(p.id)}
                                className="min-h-[34px] px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold whitespace-nowrap"
                              >
                                {pairBusy ? 'Đang xóa...' : 'Xóa'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingPairId(null)}
                                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold whitespace-nowrap"
                              >
                                Hủy
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditPairModal(p)}
                                aria-label={`Sửa cặp ${p.name}`}
                                title="Điều chỉnh cặp đấu"
                                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-[#0E7C5B] hover:bg-emerald-50/70 transition-colors"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingPairId(p.id)}
                                aria-label={`Xóa cặp ${p.name}`}
                                title="Xóa cặp đấu"
                                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      )}

      {isAdmin && (
        <PairEditorModal
          open={pairModalOpen}
          category={category}
          editingPair={editingPair}
          athletes={state.athletes}
          pairs={state.pairs}
          onClose={() => {
            setPairModalOpen(false);
            setEditingPair(null);
          }}
          onSave={handleSavePair}
        />
      )}
    </div>
  );
}
