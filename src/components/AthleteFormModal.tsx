import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Athlete, Category, Gender, SkillTier } from '../types';
import {
  canAthletePlayCategory,
  resolveAthleteTier,
  skillToTier,
  TIER_DEFAULT_SKILL,
  TIER_ORDER,
} from '../lib/tournamentEngine';

const TIER_SHORT_DESC: Record<SkillTier, string> = {
  A: 'Xuất sắc',
  B: 'Rất mạnh',
  C: 'Mạnh',
  D: 'Khá',
  E: 'TB khá',
  F: 'Trung bình',
  G: 'Cơ bản',
  H: 'Mới chơi',
};

interface AthleteFormModalProps {
  open: boolean;
  editing: Athlete | null;
  onClose: () => void;
  onSave: (payload: Omit<Athlete, 'id'>, editingId?: string) => Promise<void>;
}

export function AthleteFormModal({
  open,
  editing,
  onClose,
  onSave,
}: AthleteFormModalProps) {
  const [name, setName] = useState('');
  const [gender, setGender] = useState<Gender>('M');
  const [tier, setTier] = useState<SkillTier>('C');
  const [skill, setSkill] = useState<number>(TIER_DEFAULT_SKILL.C);
  const [categories, setCategories] = useState<Category[]>(['MD', 'XD']);
  const [crossGenderEligible, setCrossGenderEligible] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.name);
      setGender(editing.gender);
      setTier(resolveAthleteTier(editing));
      setSkill(editing.skill);
      setCategories(editing.categories);
      setCrossGenderEligible(Boolean(editing.crossGenderEligible));
      setNote(editing.note ?? '');
    } else {
      setName('');
      setGender('M');
      setTier('C');
      setSkill(TIER_DEFAULT_SKILL.C);
      setCategories(['MD', 'XD']);
      setCrossGenderEligible(false);
      setNote('');
    }
    setError(null);
    setSaving(false);
  }, [open, editing]);

  if (!open) return null;

  function handleSelectTier(nextTier: SkillTier) {
    setTier(nextTier);
    setSkill(TIER_DEFAULT_SKILL[nextTier]);
  }

  function handleSkillSlider(nextSkill: number) {
    setSkill(nextSkill);
    setTier(skillToTier(nextSkill));
  }

  function handleGenderChange(nextGender: Gender) {
    setGender(nextGender);
    setCategories((prev) => {
      const cleaned = prev.filter((c) =>
        canAthletePlayCategory({ gender: nextGender, crossGenderEligible }, c)
      );
      const primary: Category = nextGender === 'M' ? 'MD' : 'WD';
      if (!cleaned.includes(primary)) cleaned.unshift(primary);
      return cleaned;
    });
  }

  function handleToggleCrossGender(nextValue: boolean) {
    setCrossGenderEligible(nextValue);
    setCategories((prev) => {
      if (nextValue) return prev;
      const cleaned = prev.filter((c) =>
        canAthletePlayCategory({ gender, crossGenderEligible: false }, c)
      );
      if (cleaned.length === 0) {
        return [gender === 'M' ? 'MD' : 'WD', 'XD'];
      }
      return cleaned;
    });
  }

  function toggleCategory(cat: Category) {
    setCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Vui lòng nhập tên vận động viên.');
      return;
    }
    if (categories.length === 0) {
      setError('Chọn ít nhất 1 nội dung đăng ký.');
      return;
    }
    setSaving(true);
    try {
      const payload: Omit<Athlete, 'id'> = {
        name: name.trim(),
        gender,
        tier,
        skill,
        categories,
        crossGenderEligible,
        note: note.trim() || undefined,
      };
      await onSave(payload, editing?.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu vận động viên.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="athlete-modal-title"
    >
      <div className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-2xl p-6 pb-8 md:pb-6 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-4 md:hidden" />
        <div className="flex items-center justify-between mb-4">
          <h3 id="athlete-modal-title" className="text-lg font-bold text-slate-900">
            {editing ? 'Cập nhật vận động viên' : 'Thêm vận động viên mới'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-400 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Họ tên VĐV
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              required
              placeholder="Ví dụ: Nguyễn Minh Quân"
              className="w-full h-12 px-4 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0E7C5B] focus:outline-none text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Giới tính
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['M', 'Nam'],
                  ['F', 'Nữ'],
                ] as Array<[Gender, string]>
              ).map(([g, label]) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => handleGenderChange(g)}
                  className={`h-11 rounded-xl border text-sm font-semibold transition-colors flex items-center justify-center gap-2 ${
                    gender === g
                      ? g === 'M'
                        ? 'border-sky-500 bg-sky-50 text-sky-700'
                        : 'border-rose-500 bg-rose-50 text-rose-700'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${g === 'M' ? 'bg-sky-500' : 'bg-rose-500'}`}
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Cross-gender eligibility option */}
          <div>
            <button
              type="button"
              role="checkbox"
              aria-checked={crossGenderEligible}
              onClick={() => handleToggleCrossGender(!crossGenderEligible)}
              className={`w-full min-h-[52px] px-3.5 py-2.5 rounded-xl border text-left flex items-start gap-3 transition-colors ${
                crossGenderEligible
                  ? 'border-[#0E7C5B] bg-emerald-50/80 text-slate-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span
                className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center text-xs font-bold shrink-0 transition-colors ${
                  crossGenderEligible
                    ? 'border-[#0E7C5B] bg-[#0E7C5B] text-white'
                    : 'border-slate-300 bg-white text-transparent'
                }`}
                aria-hidden="true"
              >
                ✓
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900">
                  {gender === 'M'
                    ? 'Nam đánh được nội dung Nữ / vị trí Nữ'
                    : 'Nữ đánh được nội dung Nam / vị trí Nam'}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                  {gender === 'M'
                    ? 'Cho phép VĐV nam này đánh Đôi Nữ và đứng vị trí Nữ khi ghép Đôi Nam Nữ.'
                    : 'Cho phép VĐV nữ này đánh Đôi Nam và đứng vị trí Nam khi ghép Đôi Nam Nữ.'}
                </div>
              </div>
            </button>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Xếp hạng trình độ (8 cấp từ A đến H)
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {TIER_ORDER.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleSelectTier(t)}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-left transition-colors ${
                    tier === t
                      ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-sm font-bold">Trình {t}</div>
                  <div className="text-[11px] opacity-80">{TIER_SHORT_DESC[t]}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-600">
                Điểm chi tiết (để xếp hạt giống)
              </label>
              <span className="font-mono text-xs font-bold text-[#0E7C5B] tabular-nums">
                {skill.toFixed(1)} · Trình {tier}
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              step={0.1}
              value={skill}
              onChange={(e) => handleSkillSlider(Number(e.target.value))}
              className="w-full accent-[#0E7C5B] h-2 cursor-pointer"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Nội dung đăng ký
            </label>
            <div className="flex flex-wrap gap-2">
              {(['MD', 'WD', 'XD'] as Category[])
                .filter((cat) => canAthletePlayCategory({ gender, crossGenderEligible }, cat))
                .map((cat) => {
                  const checked = categories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`min-h-[42px] px-4 rounded-xl border text-xs font-semibold transition-colors ${
                        checked
                          ? 'border-[#0E7C5B] bg-emerald-50 text-[#0E7C5B]'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {cat === 'MD' ? 'Đôi Nam' : cat === 'WD' ? 'Đôi Nữ' : 'Đôi Nam Nữ'}
                    </button>
                  );
                })}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Ghi chú lối đánh (tùy chọn)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={120}
              placeholder="Ví dụ: Đánh lưới tốt, thuận tay trái..."
              className="w-full h-11 px-4 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0E7C5B] focus:outline-none text-sm"
            />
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
              className="flex-1 h-12 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] disabled:opacity-60 text-white text-sm font-semibold"
            >
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Thêm VĐV'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
