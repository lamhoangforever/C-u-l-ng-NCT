import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Check,
  CheckCircle2,
  Eye,
  FolderPlus,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Trophy,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  Athlete,
  BestOfSets,
  Category,
  Gender,
  MatchFormatRule,
  SkillTier,
  TournamentState,
  TournamentSummary,
} from '../types';
import { CATEGORY_SHORT } from '../types';
import {
  canAthletePlayCategory,
  DEFAULT_FINAL_FORMAT,
  DEFAULT_QUALIFYING_FORMAT,
  formatDateFullVi,
  getDefaultStartDate,
  resolveAthleteTier,
  TIER_DEFAULT_SKILL,
  TIER_ORDER,
} from '../lib/tournamentEngine';

interface DraftAthlete {
  id: string;
  selected: boolean;
  isNew?: boolean;
  name: string;
  gender: Gender;
  tier: SkillTier;
  skill: number;
  categories: Category[];
  crossGenderEligible: boolean;
  note?: string;
}

export interface CreateTournamentPayload {
  tournamentName: string;
  startDate: string;
  startTime: string;
  courtsCount: number;
  matchDurationMinutes: number;
  qualifyingFormat: MatchFormatRule;
  finalFormat: MatchFormatRule;
  completePrevious: boolean;
  sourceTournamentId: string;
  athletes: Array<Omit<Athlete, 'id'> & { id?: string }>;
}

interface TournamentManagerModalProps {
  open: boolean;
  initialView: 'list' | 'create';
  activeState: TournamentState;
  viewingState: TournamentState | null;
  activeTournamentId: string;
  tournaments: TournamentSummary[];
  isAdmin: boolean;
  onClose: () => void;
  onOpenAdminLogin: () => void;
  onViewTournament: (id: string) => Promise<void>;
  onActivateTournament: (id: string) => Promise<void>;
  onCompleteTournament: (id: string) => Promise<void>;
  onReopenTournament: (id: string) => Promise<void>;
  onDeleteTournament: (id: string) => Promise<void>;
  onCreateTournament: (payload: CreateTournamentPayload) => Promise<void>;
  onFetchTournamentState: (id: string) => Promise<TournamentState>;
}

function suggestNewTournamentName(currentName: string): string {
  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const base = `Giải Cầu Lông Hội NCT · Tháng ${month}/${year}`;
  if (currentName.trim().toLowerCase() === base.toLowerCase()) {
    return `${base} (Đợt 2)`;
  }
  return base;
}

function mapAthletesToDraft(athletes: Athlete[]): DraftAthlete[] {
  return athletes.map((a) => ({
    id: a.id,
    selected: true,
    name: a.name,
    gender: a.gender,
    tier: resolveAthleteTier(a),
    skill: a.skill,
    categories: [...a.categories],
    crossGenderEligible: Boolean(a.crossGenderEligible),
    note: a.note,
  }));
}

export function TournamentManagerModal({
  open,
  initialView,
  activeState,
  viewingState,
  activeTournamentId,
  tournaments,
  isAdmin,
  onClose,
  onOpenAdminLogin,
  onViewTournament,
  onActivateTournament,
  onCompleteTournament,
  onReopenTournament,
  onDeleteTournament,
  onCreateTournament,
  onFetchTournamentState,
}: TournamentManagerModalProps) {
  const [view, setView] = useState<'list' | 'create'>(initialView);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCompleteId, setConfirmCompleteId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  // Create wizard state
  const [sourceName, setSourceName] = useState(activeState.tournamentName);
  const [sourceId, setSourceId] = useState(activeState.id);
  const [loadingSource, setLoadingSource] = useState(false);
  const [tournamentName, setTournamentName] = useState('');
  const [startDate, setStartDate] = useState(getDefaultStartDate());
  const [startTime, setStartTime] = useState(activeState.startTime || '08:00');
  const [courtsCount, setCourtsCount] = useState(activeState.courtsCount || 3);
  const [matchDurationMinutes, setMatchDurationMinutes] = useState(
    activeState.matchDurationMinutes || 25
  );
  const [qualifyingFormat, setQualifyingFormat] = useState<MatchFormatRule>(
    () => ({ ...(activeState.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT) })
  );
  const [finalFormat, setFinalFormat] = useState<MatchFormatRule>(
    () => ({ ...(activeState.finalFormat ?? DEFAULT_FINAL_FORMAT) })
  );
  const [completePrevious, setCompletePrevious] = useState(activeState.status === 'active');
  const [draftAthletes, setDraftAthletes] = useState<DraftAthlete[]>([]);
  const [rosterSearch, setRosterSearch] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Quick-add new athlete inside wizard
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newGender, setNewGender] = useState<Gender>('M');
  const [newTier, setNewTier] = useState<SkillTier>('C');
  const [newCrossGender, setNewCrossGender] = useState(false);
  const [newCategories, setNewCategories] = useState<Category[]>(['MD', 'XD']);
  const [quickAddError, setQuickAddError] = useState<string | null>(null);

  function initializeCreateFromState(source: TournamentState) {
    setSourceId(source.id);
    setSourceName(source.tournamentName);
    setTournamentName(suggestNewTournamentName(source.tournamentName));
    setStartDate(getDefaultStartDate());
    setStartTime(source.startTime || '08:00');
    setCourtsCount(source.courtsCount || 3);
    setMatchDurationMinutes(source.matchDurationMinutes || 25);
    setQualifyingFormat({ ...(source.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT) });
    setFinalFormat({ ...(source.finalFormat ?? DEFAULT_FINAL_FORMAT) });
    setCompletePrevious(activeState.status === 'active');
    setDraftAthletes(mapAthletesToDraft(source.athletes));
    setRosterSearch('');
    setShowQuickAdd(false);
    setCreateError(null);
  }

  useEffect(() => {
    if (!open) return;
    setListError(null);
    setConfirmCompleteId(null);
    setConfirmDeleteId(null);
    const nextView = initialView === 'create' && isAdmin ? 'create' : 'list';
    setView(nextView);
    if (nextView === 'create') {
      initializeCreateFromState(viewingState ?? activeState);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialView, isAdmin]);

  const currentViewedId = viewingState?.id ?? activeTournamentId;

  const rosterStats = useMemo(() => {
    let selected = 0;
    let male = 0;
    let female = 0;
    for (const a of draftAthletes) {
      if (!a.selected) continue;
      selected++;
      if (a.gender === 'M') male++;
      else female++;
    }
    return { selected, total: draftAthletes.length, male, female };
  }, [draftAthletes]);

  const filteredDraftAthletes = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return draftAthletes;
    return draftAthletes.filter((a) => {
      const hay = `${a.name} ${a.gender === 'M' ? 'nam' : 'nữ'} trình ${a.tier}`.toLowerCase();
      return hay.includes(q);
    });
  }, [draftAthletes, rosterSearch]);

  if (!open) return null;

  async function handleStartCreateFromTournament(id: string) {
    if (!isAdmin) {
      onOpenAdminLogin();
      return;
    }
    setListError(null);
    if (id === activeState.id) {
      initializeCreateFromState(activeState);
      setView('create');
      return;
    }
    if (viewingState && id === viewingState.id) {
      initializeCreateFromState(viewingState);
      setView('create');
      return;
    }
    setLoadingSource(true);
    setBusyId(id);
    try {
      const loaded = await onFetchTournamentState(id);
      initializeCreateFromState(loaded);
      setView('create');
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Không thể tải danh sách VĐV của giải này.');
    } finally {
      setLoadingSource(false);
      setBusyId(null);
    }
  }

  async function handleListAction(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    setListError(null);
    try {
      await fn();
      setConfirmCompleteId(null);
      setConfirmDeleteId(null);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Thao tác không thành công.');
    } finally {
      setBusyId(null);
    }
  }

  function updateDraftAthlete(id: string, updater: (prev: DraftAthlete) => DraftAthlete) {
    setDraftAthletes((prev) => prev.map((a) => (a.id === id ? updater(a) : a)));
  }

  function toggleDraftCategory(athlete: DraftAthlete, cat: Category) {
    if (!canAthletePlayCategory(athlete, cat)) return;
    const exists = athlete.categories.includes(cat);
    const nextCats = exists
      ? athlete.categories.filter((c) => c !== cat)
      : [...athlete.categories, cat];
    if (nextCats.length === 0) return;
    updateDraftAthlete(athlete.id, (prev) => ({ ...prev, categories: nextCats }));
  }

  function toggleDraftCrossGender(athlete: DraftAthlete) {
    const nextCross = !athlete.crossGenderEligible;
    const validCats = athlete.categories.filter((cat) =>
      canAthletePlayCategory({ gender: athlete.gender, crossGenderEligible: nextCross }, cat)
    );
    const fallbackCat: Category = athlete.gender === 'M' ? 'MD' : 'WD';
    updateDraftAthlete(athlete.id, (prev) => ({
      ...prev,
      crossGenderEligible: nextCross,
      categories: validCats.length > 0 ? validCats : [fallbackCat],
    }));
  }

  function handleQuickGenderChange(g: Gender) {
    setNewGender(g);
    const valid = newCategories.filter((cat) =>
      canAthletePlayCategory({ gender: g, crossGenderEligible: newCrossGender }, cat)
    );
    setNewCategories(valid.length > 0 ? valid : g === 'M' ? ['MD', 'XD'] : ['WD', 'XD']);
  }

  function handleQuickCrossChange(enabled: boolean) {
    setNewCrossGender(enabled);
    const valid = newCategories.filter((cat) =>
      canAthletePlayCategory({ gender: newGender, crossGenderEligible: enabled }, cat)
    );
    setNewCategories(valid.length > 0 ? valid : [newGender === 'M' ? 'MD' : 'WD']);
  }

  function toggleQuickCategory(cat: Category) {
    if (!canAthletePlayCategory({ gender: newGender, crossGenderEligible: newCrossGender }, cat)) {
      return;
    }
    setNewCategories((prev) => {
      if (prev.includes(cat)) {
        return prev.length > 1 ? prev.filter((c) => c !== cat) : prev;
      }
      return [...prev, cat];
    });
  }

  function handleAddQuickAthlete() {
    const trimmed = newName.trim();
    if (trimmed.length < 1) {
      setQuickAddError('Vui lòng nhập tên vận động viên.');
      return;
    }
    const created: DraftAthlete = {
      id: `new_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      selected: true,
      isNew: true,
      name: trimmed,
      gender: newGender,
      tier: newTier,
      skill: TIER_DEFAULT_SKILL[newTier],
      categories: newCategories.length > 0 ? [...newCategories] : [newGender === 'M' ? 'MD' : 'WD'],
      crossGenderEligible: newCrossGender,
    };
    setDraftAthletes((prev) => [created, ...prev]);
    setNewName('');
    setNewCrossGender(false);
    setQuickAddError(null);
    setShowQuickAdd(false);
  }

  async function handleSubmitCreate(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = tournamentName.trim();
    if (cleanName.length < 2) {
      setCreateError('Tên giải đấu mới cần ít nhất 2 ký tự.');
      return;
    }
    const selectedAthletes = draftAthletes.filter((a) => a.selected);
    if (selectedAthletes.length === 0) {
      setCreateError('Vui lòng chọn hoặc thêm ít nhất 1 vận động viên tham gia giải đấu mới.');
      return;
    }
    setSubmitting(true);
    setCreateError(null);
    try {
      await onCreateTournament({
        tournamentName: cleanName,
        startDate,
        startTime,
        courtsCount,
        matchDurationMinutes,
        qualifyingFormat,
        finalFormat,
        completePrevious,
        sourceTournamentId: sourceId,
        athletes: selectedAthletes.map((a) => ({
          id: a.isNew ? undefined : a.id,
          name: a.name,
          gender: a.gender,
          tier: a.tier,
          skill: a.skill,
          categories: a.categories,
          crossGenderEligible: a.crossGenderEligible,
          note: a.note,
        })),
      });
      onClose();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Không thể tạo giải đấu mới.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quản lý các giải đấu đã lưu"
    >
      <div className="bg-white w-full md:max-w-3xl max-h-[92vh] rounded-t-3xl md:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base md:text-lg font-extrabold text-slate-900">
              {view === 'list' ? 'Lưu trữ & Quản lý Giải đấu' : 'Tạo giải đấu mới'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {view === 'list'
                ? `${tournaments.length} giải đấu đã lưu · Xem lại lịch sử hoặc khởi tạo mùa giải mới`
                : `Kế thừa danh sách VĐV từ "${sourceName}" — tùy chọn giữ, bỏ hoặc bổ sung VĐV`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="min-w-[40px] min-h-[40px] rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switch Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-100 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setView('list')}
              className={`min-h-[40px] rounded-lg text-xs md:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                view === 'list'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Archive className="w-4 h-4" />
              <span>Các giải đấu ({tournaments.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!isAdmin) {
                  onOpenAdminLogin();
                  return;
                }
                if (draftAthletes.length === 0) {
                  initializeCreateFromState(viewingState ?? activeState);
                }
                setView('create');
              }}
              className={`min-h-[40px] rounded-lg text-xs md:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                view === 'create'
                  ? 'bg-white text-[#0E7C5B] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FolderPlus className="w-4 h-4" />
              <span>Tạo giải mới</span>
            </button>
          </div>
        </div>

        {/* Body */}
        {view === 'list' ? (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {listError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
                {listError}
              </div>
            )}

            {!isAdmin && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Bạn có thể xem lại bất kỳ giải đấu nào. Đăng nhập Quản trị để kết thúc hoặc tạo giải mới.</span>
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

            <div className="space-y-3">
              {tournaments.map((item) => {
                const isActive = item.id === activeTournamentId;
                const isViewing = item.id === currentViewedId;
                const isBusy = busyId === item.id;
                const championEntries = (
                  ['MD', 'WD', 'XD'] as Category[]
                ).filter((cat) => Boolean(item.champions[cat]));

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border p-4 transition-colors ${
                      isActive
                        ? 'border-[#0E7C5B] bg-emerald-50/35'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                          <span
                            className={
                              item.status === 'completed' ? 'text-slate-600' : 'text-[#0E7C5B]'
                            }
                          >
                            {item.status === 'completed' ? 'Đã kết thúc' : 'Đang diễn ra'}
                          </span>
                          {isActive && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="text-emerald-800">Giải chính hiện tại</span>
                            </>
                          )}
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-500 font-normal">
                            {formatDateFullVi(item.startDate)}
                          </span>
                        </div>
                        <h3 className="text-base font-extrabold text-slate-900 mt-1">
                          {item.tournamentName}
                        </h3>
                        <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                          {item.athleteCount} VĐV · {item.pairCount} cặp ·{' '}
                          {item.completedMatchCount}/{item.matchCount} trận hoàn thành
                        </p>

                        {championEntries.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-amber-800">
                            <Trophy className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            {championEntries.map((cat) => (
                              <span key={cat}>
                                <span className="text-slate-500">{CATEGORY_SHORT[cat]}:</span>{' '}
                                <span className="font-semibold text-slate-900">
                                  {item.champions[cat]}
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy || isViewing}
                          onClick={() =>
                            handleListAction(item.id, async () => {
                              await onViewTournament(item.id);
                              onClose();
                            })
                          }
                          className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                            isViewing
                              ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-default'
                              : 'border-slate-200 bg-white text-slate-800 hover:border-[#0E7C5B] hover:text-[#0E7C5B]'
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{isViewing ? 'Đang xem' : 'Xem giải'}</span>
                        </button>

                        {isAdmin && !isActive && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleListAction(item.id, async () => {
                                await onActivateTournament(item.id);
                                onClose();
                              })
                            }
                            className="min-h-[40px] px-3 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white flex items-center gap-1.5 transition-colors"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            <span>Đặt làm giải chính</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Admin lifecycle actions */}
                    {isAdmin && (
                      <div className="mt-3 pt-3 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy || loadingSource}
                            onClick={() => handleStartCreateFromTournament(item.id)}
                            className="min-h-[38px] px-3 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664B] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                          >
                            {loadingSource && isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <FolderPlus className="w-3.5 h-3.5" />
                            )}
                            <span>Tạo giải mới từ DS VĐV này</span>
                          </button>

                          {item.status === 'active' ? (
                            confirmCompleteId === item.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleListAction(item.id, () => onCompleteTournament(item.id))
                                  }
                                  className="min-h-[38px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                                >
                                  Xác nhận kết thúc
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCompleteId(null)}
                                  className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-600"
                                >
                                  Hủy
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  setConfirmCompleteId(item.id);
                                }}
                                className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white hover:border-amber-500 hover:text-amber-700 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Kết thúc giải</span>
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleListAction(item.id, () => onReopenTournament(item.id))
                              }
                              className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white hover:border-[#0E7C5B] hover:text-[#0E7C5B] text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Mở lại giải</span>
                            </button>
                          )}
                        </div>

                        {tournaments.length > 1 && (
                          <div>
                            {confirmDeleteId === item.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleListAction(item.id, () => onDeleteTournament(item.id))
                                  }
                                  className="min-h-[36px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                                >
                                  Xóa hẳn
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-600"
                                >
                                  Hủy
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setConfirmCompleteId(null);
                                  setConfirmDeleteId(item.id);
                                }}
                                className="min-h-[36px] px-2.5 rounded-xl text-xs font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50 flex items-center gap-1 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Xóa</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitCreate} className="flex-1 flex flex-col min-h-0">
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Tournament Info & Settings */}
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tên giải đấu mới
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={tournamentName}
                    onChange={(e) => setTournamentName(e.target.value)}
                    placeholder="VD: Giải Cầu Lông Hội NCT · Tháng 12"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0E7C5B]"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <label className="block">
                    <span className="block text-xs font-medium text-slate-600 mb-1">
                      Ngày khai mạc
                    </span>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-xl border border-slate-200 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0E7C5B]"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-xs font-medium text-slate-600 mb-1">
                      Giờ bắt đầu
                    </span>
                    <input
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-xl border border-slate-200 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0E7C5B]"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-xs font-medium text-slate-600 mb-1">Số sân</span>
                    <select
                      value={courtsCount}
                      onChange={(e) => setCourtsCount(Number(e.target.value))}
                      className="w-full h-10 px-2.5 rounded-xl border border-slate-200 text-xs font-mono text-slate-900 bg-white focus:outline-none focus:border-[#0E7C5B]"
                    >
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n} sân
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="block text-xs font-medium text-slate-600 mb-1">
                      Mỗi trận
                    </span>
                    <select
                      value={matchDurationMinutes}
                      onChange={(e) => setMatchDurationMinutes(Number(e.target.value))}
                      className="w-full h-10 px-2.5 rounded-xl border border-slate-200 text-xs font-mono text-slate-900 bg-white focus:outline-none focus:border-[#0E7C5B]"
                    >
                      {[15, 20, 25, 30, 35, 40].map((m) => (
                        <option key={m} value={m}>
                          {m} phút
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">Vòng loại</span>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={qualifyingFormat.bestOf}
                        onChange={(e) =>
                          setQualifyingFormat((prev) => ({
                            ...prev,
                            bestOf: Number(e.target.value) as BestOfSets,
                          }))
                        }
                        className="h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                      >
                        <option value={1}>1 ván</option>
                        <option value={3}>3 ván</option>
                        <option value={5}>5 ván</option>
                      </select>
                      <select
                        value={qualifyingFormat.pointsPerSet}
                        onChange={(e) =>
                          setQualifyingFormat((prev) => ({
                            ...prev,
                            pointsPerSet: Number(e.target.value),
                          }))
                        }
                        className="h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                      >
                        {[11, 15, 21, 31].map((pts) => (
                          <option key={pts} value={pts}>
                            {pts} điểm
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">Chung kết</span>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={finalFormat.bestOf}
                        onChange={(e) =>
                          setFinalFormat((prev) => ({
                            ...prev,
                            bestOf: Number(e.target.value) as BestOfSets,
                          }))
                        }
                        className="h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                      >
                        <option value={1}>1 ván</option>
                        <option value={3}>3 ván</option>
                        <option value={5}>5 ván</option>
                      </select>
                      <select
                        value={finalFormat.pointsPerSet}
                        onChange={(e) =>
                          setFinalFormat((prev) => ({
                            ...prev,
                            pointsPerSet: Number(e.target.value),
                          }))
                        }
                        className="h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                      >
                        {[11, 15, 21, 31].map((pts) => (
                          <option key={pts} value={pts}>
                            {pts} điểm
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {activeState.status === 'active' && (
                  <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={completePrevious}
                      onChange={(e) => setCompletePrevious(e.target.checked)}
                      className="w-4 h-4 accent-[#0E7C5B] rounded"
                    />
                    <span className="text-xs text-slate-700">
                      Lưu và đánh dấu giải hiện tại{' '}
                      <strong className="text-slate-900">"{activeState.tournamentName}"</strong> là{' '}
                      <strong>Đã kết thúc</strong> trước khi bắt đầu giải mới
                    </span>
                  </label>
                )}
              </div>

              {/* Inherited & Editable Athlete Roster */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Danh sách vận động viên tham gia
                    </h3>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      Đã chọn {rosterStats.selected}/{rosterStats.total} VĐV · {rosterStats.male}{' '}
                      Nam · {rosterStats.female} Nữ
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setDraftAthletes((prev) => prev.map((a) => ({ ...a, selected: true })))
                      }
                      className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Chọn tất cả
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftAthletes((prev) => prev.map((a) => ({ ...a, selected: false })))
                      }
                      className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Bỏ chọn
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowQuickAdd((s) => !s);
                        setQuickAddError(null);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-emerald-50 border border-[#0E7C5B] text-[#0E7C5B] text-xs font-semibold flex items-center gap-1 hover:bg-emerald-100/70"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Thêm VĐV mới</span>
                    </button>
                  </div>
                </div>

                {/* Inline quick-add athlete form */}
                {showQuickAdd && (
                  <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-950">
                        Bổ sung vận động viên mới vào giải này
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowQuickAdd(false)}
                        className="text-xs font-medium text-slate-500 hover:text-slate-800"
                      >
                        Đóng
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="Họ tên vận động viên..."
                        className="sm:col-span-6 h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#0E7C5B]"
                      />
                      <select
                        value={newGender}
                        onChange={(e) => handleQuickGenderChange(e.target.value as Gender)}
                        className="sm:col-span-3 h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                      >
                        <option value="M">Nam</option>
                        <option value="F">Nữ</option>
                      </select>
                      <select
                        value={newTier}
                        onChange={(e) => setNewTier(e.target.value as SkillTier)}
                        className="sm:col-span-3 h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold font-mono"
                      >
                        {TIER_ORDER.map((t) => (
                          <option key={t} value={t}>
                            Trình {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newCrossGender}
                            onChange={(e) => handleQuickCrossChange(e.target.checked)}
                            className="w-4 h-4 accent-[#0E7C5B]"
                          />
                          <span>
                            {newGender === 'M' ? 'Có thể đánh vị trí Nữ' : 'Có thể đánh vị trí Nam'}
                          </span>
                        </label>
                        <div className="flex items-center gap-1">
                          {(['MD', 'WD', 'XD'] as Category[]).map((cat) => {
                            const allowed = canAthletePlayCategory(
                              { gender: newGender, crossGenderEligible: newCrossGender },
                              cat
                            );
                            const active = newCategories.includes(cat);
                            return (
                              <button
                                key={cat}
                                type="button"
                                disabled={!allowed}
                                onClick={() => toggleQuickCategory(cat)}
                                className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors ${
                                  !allowed
                                    ? 'border-slate-200 bg-slate-100 text-slate-300 cursor-not-allowed'
                                    : active
                                      ? 'border-[#0E7C5B] bg-[#0E7C5B] text-white'
                                      : 'border-slate-200 bg-white text-slate-600'
                                }`}
                              >
                                {CATEGORY_SHORT[cat]}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddQuickAthlete}
                        className="min-h-[38px] px-3.5 rounded-lg bg-[#0E7C5B] hover:bg-[#0B664B] text-white text-xs font-semibold flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Thêm vào danh sách</span>
                      </button>
                    </div>
                    {quickAddError && (
                      <p className="text-xs font-medium text-rose-600">{quickAddError}</p>
                    )}
                  </div>
                )}

                {/* Search roster */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={rosterSearch}
                    onChange={(e) => setRosterSearch(e.target.value)}
                    placeholder="Tìm tên VĐV, giới tính hoặc trình..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50/70 text-xs focus:outline-none focus:bg-white focus:border-[#0E7C5B]"
                  />
                </div>

                {/* Editable athlete rows */}
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {filteredDraftAthletes.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Không có vận động viên phù hợp.
                    </div>
                  ) : (
                    filteredDraftAthletes.map((athlete) => (
                      <div
                        key={athlete.id}
                        className={`px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                          athlete.selected ? 'bg-white' : 'bg-slate-50/80 opacity-60'
                        }`}
                      >
                        <label className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={athlete.selected}
                            onChange={() =>
                              updateDraftAthlete(athlete.id, (prev) => ({
                                ...prev,
                                selected: !prev.selected,
                              }))
                            }
                            className="w-4 h-4 accent-[#0E7C5B] shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {athlete.name}
                              {athlete.isNew && (
                                <span className="ml-1.5 text-[11px] font-semibold text-[#0E7C5B]">
                                  · Mới
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {athlete.gender === 'M' ? 'Nam' : 'Nữ'}
                              {athlete.crossGenderEligible
                                ? athlete.gender === 'M'
                                  ? ' · Có thể đánh vị trí Nữ'
                                  : ' · Có thể đánh vị trí Nam'
                                : ''}
                            </p>
                          </div>
                        </label>

                        {athlete.selected && (
                          <div className="flex flex-wrap items-center gap-1.5 pl-6 sm:pl-0 shrink-0">
                            <select
                              aria-label={`Trình độ của ${athlete.name}`}
                              value={athlete.tier}
                              onChange={(e) => {
                                const nextTier = e.target.value as SkillTier;
                                updateDraftAthlete(athlete.id, (prev) => ({
                                  ...prev,
                                  tier: nextTier,
                                  skill: TIER_DEFAULT_SKILL[nextTier],
                                }));
                              }}
                              className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs font-mono font-bold text-slate-800"
                            >
                              {TIER_ORDER.map((t) => (
                                <option key={t} value={t}>
                                  Trình {t}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              onClick={() => toggleDraftCrossGender(athlete)}
                              className={`h-8 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                                athlete.crossGenderEligible
                                  ? 'border-amber-500 bg-amber-50 text-amber-800'
                                  : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              Đánh chéo
                            </button>

                            <div className="flex items-center gap-1">
                              {(['MD', 'WD', 'XD'] as Category[]).map((cat) => {
                                const allowed = canAthletePlayCategory(athlete, cat);
                                const active = athlete.categories.includes(cat);
                                return (
                                  <button
                                    key={cat}
                                    type="button"
                                    disabled={!allowed}
                                    onClick={() => toggleDraftCategory(athlete, cat)}
                                    className={`h-8 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                                      !allowed
                                        ? 'border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed'
                                        : active
                                          ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                                          : 'border-slate-200 bg-white text-slate-500'
                                    }`}
                                  >
                                    {cat === 'MD' ? 'Nam' : cat === 'WD' ? 'Nữ' : 'Nam-Nữ'}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/80 shrink-0 space-y-2">
              {createError && (
                <p className="text-xs font-semibold text-rose-600">{createError}</p>
              )}
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setView('list')}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Quay lại
                </button>
                <button
                  type="submit"
                  disabled={submitting || rosterStats.selected === 0}
                  className="min-h-[44px] px-5 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664B] disabled:opacity-50 text-white text-sm font-bold flex items-center gap-2 transition-colors"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Tạo giải đấu mới ({rosterStats.selected} VĐV)</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
