import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Users, X } from 'lucide-react';
import type { Athlete, Category, Pair } from '../types';
import { CATEGORY_LABELS } from '../types';
import {
  canAthletePlayCategory,
  canAthletesFormPair,
  derivePairingRule,
  formatPairingRuleLabel,
  resolveAthleteTier,
} from '../lib/tournamentEngine';

interface PairEditorModalProps {
  open: boolean;
  category: Category;
  editingPair: Pair | null;
  athletes: Athlete[];
  pairs: Pair[];
  onClose: () => void;
  onSave: (payload: {
    player1Id: string;
    player2Id: string;
    groupId: string;
  }) => Promise<void>;
}

const GROUP_OPTIONS = ['A', 'B', 'C', 'D'] as const;

function formatAthleteOptionLabel(a: Athlete, category: Category): string {
  const base = `${a.name} · Trình ${resolveAthleteTier(a)} (${a.skill.toFixed(1)})`;
  if (category === 'XD') {
    const genderText = a.gender === 'M' ? 'Nam' : 'Nữ';
    const crossText = a.crossGenderEligible
      ? a.gender === 'M'
        ? ' · đánh vị trí Nữ'
        : ' · đánh vị trí Nam'
      : '';
    return `${base} · ${genderText}${crossText}`;
  }
  if (a.crossGenderEligible) {
    return `${base} · ${a.gender === 'M' ? 'Nam (chéo giới)' : 'Nữ (chéo giới)'}`;
  }
  return base;
}

export function PairEditorModal({
  open,
  category,
  editingPair,
  athletes,
  pairs,
  onClose,
  onSave,
}: PairEditorModalProps) {
  const [player1Id, setPlayer1Id] = useState('');
  const [player2Id, setPlayer2Id] = useState('');
  const [groupId, setGroupId] = useState('A');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Athletes already paired in other pairs of the same category
  const otherPairedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of pairs) {
      if (p.category !== category) continue;
      if (editingPair && p.id === editingPair.id) continue;
      ids.add(p.playerIds[0]);
      ids.add(p.playerIds[1]);
    }
    return ids;
  }, [pairs, category, editingPair]);

  const availablePool = useMemo(() => {
    return athletes
      .filter((a) => {
        if (otherPairedIds.has(a.id)) return false;
        return canAthletePlayCategory(a, category);
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [athletes, otherPairedIds, category]);

  const player1Options = useMemo(() => {
    if (category === 'XD') {
      // Show male-slot candidates first (Men + cross-eligible Women), then remaining
      return [...availablePool].sort((a, b) => {
        const aScore = a.gender === 'M' ? 0 : a.crossGenderEligible ? 1 : 2;
        const bScore = b.gender === 'M' ? 0 : b.crossGenderEligible ? 1 : 2;
        if (aScore !== bScore) return aScore - bScore;
        return a.name.localeCompare(b.name, 'vi');
      });
    }
    return availablePool;
  }, [availablePool, category]);

  const selectedP1 = useMemo(
    () => availablePool.find((a) => a.id === player1Id) ?? null,
    [availablePool, player1Id]
  );

  const player2Options = useMemo(() => {
    return availablePool.filter((a) => {
      if (a.id === player1Id) return false;
      if (!selectedP1) return true;
      return canAthletesFormPair(selectedP1, a, category);
    });
  }, [availablePool, player1Id, category, selectedP1]);

  const selectedP2 = useMemo(
    () => availablePool.find((a) => a.id === player2Id) ?? null,
    [availablePool, player2Id]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingPair) {
      setPlayer1Id(editingPair.playerIds[0]);
      setPlayer2Id(editingPair.playerIds[1]);
      setGroupId(editingPair.groupId || 'A');
    } else {
      const firstP1 = player1Options[0];
      const p1Id = firstP1?.id ?? '';
      const firstP2 = firstP1
        ? availablePool.find((a) => a.id !== p1Id && canAthletesFormPair(firstP1, a, category))
        : undefined;
      setPlayer1Id(p1Id);
      setPlayer2Id(firstP2?.id ?? '');

      // Default to least populated existing group (or A)
      const catPairs = pairs.filter((p) => p.category === category);
      const countA = catPairs.filter((p) => p.groupId === 'A').length;
      const countB = catPairs.filter((p) => p.groupId === 'B').length;
      setGroupId(countB < countA ? 'B' : 'A');
    }
  }, [open, editingPair, category]);

  // Keep player2 valid when player1 changes
  useEffect(() => {
    if (!open) return;
    if (player2Id && !player2Options.some((a) => a.id === player2Id)) {
      setPlayer2Id(player2Options[0]?.id ?? '');
    }
  }, [open, player1Id, player2Id, player2Options]);

  if (!open) return null;

  const preview =
    selectedP1 && selectedP2
      ? (() => {
          const t1 = resolveAthleteTier(selectedP1);
          const t2 = resolveAthleteTier(selectedP2);
          const rule = derivePairingRule(t1, t2);
          const avg = Math.round(((selectedP1.skill + selectedP2.skill) / 2) * 10) / 10;
          return {
            t1,
            t2,
            ruleLabel: formatPairingRuleLabel({ pairingRule: rule, playerTiers: [t1, t2] }),
            avg,
          };
        })()
      : null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!player1Id || !player2Id) {
      setError('Vui lòng chọn đủ 2 vận động viên cho cặp đấu.');
      return;
    }
    if (player1Id === player2Id) {
      setError('Hai vận động viên trong cặp phải khác nhau.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave({ player1Id, player2Id, groupId });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu cặp thi đấu.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pair-editor-title"
    >
      <div className="w-full md:max-w-md max-h-[92vh] bg-white rounded-t-3xl md:rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        <div className="px-6 pt-4 pb-3 border-b border-slate-100 shrink-0">
          <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-3 md:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#0E7C5B]">
                Quản trị cặp đấu · {CATEGORY_LABELS[category]}
              </p>
              <h2 id="pair-editor-title" className="text-lg font-bold text-slate-900 mt-0.5">
                {editingPair ? 'Điều chỉnh cặp thi đấu' : 'Bổ sung cặp thi đấu mới'}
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

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          {availablePool.length < 2 ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-900 leading-relaxed">
              Không đủ vận động viên chưa ghép cặp phù hợp cho nội dung {CATEGORY_LABELS[category]}. Bạn có thể thêm vận động viên mới hoặc bật tùy chọn đánh chéo giới ở mục <strong>VĐV</strong>.
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor="pair-player-1"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  {category === 'XD' ? 'Vận động viên 1 (vị trí Nam / Nữ)' : 'Vận động viên 1'}
                </label>
                <select
                  id="pair-player-1"
                  value={player1Id}
                  onChange={(e) => setPlayer1Id(e.target.value)}
                  required
                  className="w-full h-12 px-3.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0E7C5B] focus:outline-none text-sm font-medium text-slate-900"
                >
                  <option value="">-- Chọn vận động viên --</option>
                  {player1Options.map((a) => (
                    <option key={a.id} value={a.id}>
                      {formatAthleteOptionLabel(a, category)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="pair-player-2"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  {category === 'XD'
                    ? 'Vận động viên 2 (đồng đội ghép cặp)'
                    : 'Vận động viên 2'}
                </label>
                <select
                  id="pair-player-2"
                  value={player2Id}
                  onChange={(e) => setPlayer2Id(e.target.value)}
                  required
                  className="w-full h-12 px-3.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0E7C5B] focus:outline-none text-sm font-medium text-slate-900"
                >
                  <option value="">-- Chọn vận động viên --</option>
                  {player2Options.map((a) => (
                    <option key={a.id} value={a.id}>
                      {formatAthleteOptionLabel(a, category)}
                    </option>
                  ))}
                </select>
                {category === 'XD' && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Hỗ trợ ghép VĐV Nam có bật quyền đánh vị trí Nữ hoặc VĐV Nữ có bật quyền đánh vị trí Nam.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Xếp vào bảng đấu
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {GROUP_OPTIONS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGroupId(g)}
                      className={`min-h-[42px] rounded-xl border text-sm font-semibold transition-colors ${
                        groupId === g
                          ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Bảng {g}
                    </button>
                  ))}
                </div>
              </div>

              {preview && selectedP1 && selectedP2 && (
                <div className="bg-[#F6F8F7] border border-slate-200/80 rounded-xl p-3.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">Xem trước cặp đấu</span>
                    <span className="font-mono font-bold text-[#0E7C5B] tabular-nums">
                      {preview.ruleLabel} · TB {preview.avg.toFixed(1)}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-slate-900">
                    {selectedP1.name} <span className="font-mono text-xs text-[#0E7C5B]">[{preview.t1}]</span>
                    {' + '}
                    {selectedP2.name} <span className="font-mono text-xs text-[#0E7C5B]">[{preview.t2}]</span>
                  </p>
                  <p className="text-slate-500">
                    {editingPair
                      ? 'Đổi bảng sẽ tự động cập nhật lại các trận vòng bảng chưa đấu của cặp này.'
                      : 'Hệ thống sẽ tự động tạo lịch vòng tròn với các cặp khác trong Bảng ' + groupId + '.'}
                  </p>
                </div>
              )}
            </>
          )}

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
              disabled={saving || !player1Id || !player2Id}
              className="flex-1 h-12 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <Users className="w-4 h-4" />
              <span>
                {saving
                  ? 'Đang lưu...'
                  : editingPair
                    ? 'Lưu thay đổi'
                    : 'Thêm cặp đấu'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
