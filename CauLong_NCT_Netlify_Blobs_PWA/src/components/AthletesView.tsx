import { useMemo, useState } from 'react';
import { ChevronRight, Download, Plus, Search, Upload } from 'lucide-react';
import type { Athlete, Category, Gender, SkillTier, TournamentState } from '../types';
import { CATEGORY_SHORT } from '../types';
import { exportAthletesCsvFile } from '../lib/athleteCsv';
import { resolveAthleteTier, TIER_ORDER } from '../lib/tournamentEngine';
import { AthleteImportModal } from './AthleteImportModal';

interface AthletesViewProps {
  state: TournamentState;
  isAdmin: boolean;
  onSelectAthleteForDraw: (athlete: Athlete) => void;
  onOpenAddAthlete: () => void;
  onImportAthletes: (payload: {
    athletes: Array<Omit<Athlete, 'id'>>;
    mode: 'append' | 'replace';
  }) => Promise<{ addedCount: number; updatedCount: number; totalCount: number }>;
}

export function AthletesView({
  state,
  isAdmin,
  onSelectAthleteForDraw,
  onOpenAddAthlete,
  onImportAthletes,
}: AthletesViewProps) {
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState<'ALL' | Gender>('ALL');
  const [tierFilter, setTierFilter] = useState<'ALL' | SkillTier>('ALL');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...state.athletes]
      .filter((a) => {
        const athTier = resolveAthleteTier(a);
        if (genderFilter !== 'ALL' && a.gender !== genderFilter) return false;
        if (tierFilter !== 'ALL' && athTier !== tierFilter) return false;
        if (q && !`${a.name} ${a.note ?? ''} trình ${athTier}`.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const tA = TIER_ORDER.indexOf(resolveAthleteTier(a));
        const tB = TIER_ORDER.indexOf(resolveAthleteTier(b));
        if (tA !== tB) return tA - tB;
        return b.skill - a.skill;
      });
  }, [state.athletes, search, genderFilter, tierFilter]);

  const counts = useMemo(() => {
    const men = state.athletes.filter((a) => a.gender === 'M').length;
    const women = state.athletes.filter((a) => a.gender === 'F').length;
    const byTier: Record<SkillTier, number> = {
      A: 0,
      B: 0,
      C: 0,
      D: 0,
      E: 0,
      F: 0,
      G: 0,
      H: 0,
    };
    for (const a of state.athletes) {
      byTier[resolveAthleteTier(a)] += 1;
    }
    return { total: state.athletes.length, men, women, byTier };
  }, [state.athletes]);

  const pairedCategoriesByAthlete = useMemo(() => {
    const map = new Map<string, Set<Category>>();
    for (const pair of state.pairs) {
      for (const pid of pair.playerIds) {
        let set = map.get(pid);
        if (!set) {
          set = new Set<Category>();
          map.set(pid, set);
        }
        set.add(pair.category);
      }
    }
    return map;
  }, [state.pairs]);

  return (
    <div className="space-y-4">
      {/* Header summary */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-4 md:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div>
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              {counts.total} VĐV ({counts.men} Nam · {counts.women} Nữ) ·{' '}
              {TIER_ORDER.map((t) => `${t}:${counts.byTier[t]}`).join(' ')}
            </p>
            <h2 className="text-lg md:text-xl font-bold text-slate-900 mt-0.5">
              Danh sách Vận động viên
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Chọn tên VĐV để xem chi tiết, bốc thăm{isAdmin ? ' hoặc sửa, xóa' : ''}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => exportAthletesCsvFile(state.athletes)}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs md:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-[#0E7C5B]" />
              <span>Xuất CSV</span>
            </button>

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setImportNotice(null);
                    setImportModalOpen(true);
                  }}
                  className="min-h-[40px] px-3 py-2 rounded-xl border border-[#0E7C5B] bg-emerald-50/70 hover:bg-emerald-50 text-[#0E7C5B] text-xs md:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" />
                  <span>Nhập DS</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenAddAthlete}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0E7C5B] hover:bg-[#0B664A] text-white text-xs md:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Thêm VĐV</span>
                </button>
              </>
            )}
          </div>
        </div>

        {importNotice && (
          <p className="text-xs font-medium text-[#0E7C5B] bg-emerald-50 px-3.5 py-2.5 rounded-xl">
            {importNotice}
          </p>
        )}
      </section>

      {/* Search, gender & tier filters */}
      <div className="space-y-2.5">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên VĐV..."
              className="w-full h-11 pl-9 pr-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#0E7C5B] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-xl sm:w-64">
            {(
              [
                ['ALL', 'Tất cả'],
                ['M', 'Nam'],
                ['F', 'Nữ'],
              ] as Array<['ALL' | Gender, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setGenderFilter(id)}
                className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                  genderFilter === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {id !== 'ALL' && (
                  <span
                    className={`w-2 h-2 rounded-full ${id === 'M' ? 'bg-sky-500' : 'bg-rose-500'}`}
                    aria-hidden="true"
                  />
                )}
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Tier filter tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              ['ALL', 'Mọi trình độ'],
              ...TIER_ORDER.map((t): [SkillTier, string] => [t, `Trình ${t} (${counts.byTier[t]})`]),
            ] as Array<['ALL' | SkillTier, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTierFilter(id)}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                tierFilter === id
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Gender color legend */}
        <div className="flex items-center justify-between px-1 text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-sky-500" aria-hidden="true" />
              <span>Nam</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-500" aria-hidden="true" />
              <span>Nữ</span>
            </span>
          </div>
          <span className="font-mono tabular-nums">{filtered.length} VĐV</span>
        </div>
      </div>

      {/* Athlete list — clean mobile rows prioritizing full name readability */}
      <section className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Không tìm thấy vận động viên phù hợp.
          </div>
        ) : (
          filtered.map((ath, idx) => {
            const athTier = resolveAthleteTier(ath);
            const pairedCats = pairedCategoriesByAthlete.get(ath.id);
            const hasUnpairedCategory = ath.categories.some((c) => !pairedCats?.has(c));
            const isMale = ath.gender === 'M';
            return (
              <button
                key={ath.id}
                type="button"
                onClick={() => onSelectAthleteForDraw(ath)}
                className="w-full px-3.5 md:px-5 py-3 flex items-center gap-2.5 md:gap-3.5 min-h-[56px] text-left hover:bg-slate-50/80 active:bg-slate-100/80 transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0E7C5B]"
              >
                {/* Gender color accent bar */}
                <span
                  aria-label={isMale ? 'Nam' : 'Nữ'}
                  className={`w-1 self-stretch rounded-full shrink-0 ${
                    isMale ? 'bg-sky-500' : 'bg-rose-500'
                  }`}
                />

                {/* Index colored by gender */}
                <span
                  className={`w-5 text-[11px] font-mono font-semibold tabular-nums shrink-0 ${
                    isMale ? 'text-sky-600' : 'text-rose-600'
                  }`}
                >
                  {String(idx + 1).padStart(2, '0')}
                </span>

                {/* Full name & minimal essential subline */}
                <div className="flex-1 min-w-0">
                  <p className="text-[15px] font-semibold text-slate-900 group-hover:text-[#0E7C5B] transition-colors leading-snug break-words">
                    {ath.name}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                    {ath.categories.map((c) => CATEGORY_SHORT[c]).join(' · ')}
                    {ath.crossGenderEligible && (
                      <>
                        <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                        <span className="font-medium text-[#0E7C5B]">
                          {isMale ? 'Đánh vị trí Nữ' : 'Đánh vị trí Nam'}
                        </span>
                      </>
                    )}
                    {hasUnpairedCategory && (
                      <>
                        <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                        <span className="font-medium text-amber-700">Chờ bốc</span>
                      </>
                    )}
                  </p>
                </div>

                {/* Compact Tier + detail chevron */}
                <div className="flex items-center gap-1 shrink-0 pl-1">
                  <span className="font-mono text-xs md:text-sm font-bold tabular-nums text-[#0E7C5B] whitespace-nowrap">
                    Trình {athTier}
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#0E7C5B] transition-colors" />
                </div>
              </button>
            );
          })
        )}
      </section>

      {isAdmin && (
        <AthleteImportModal
          open={importModalOpen}
          onClose={() => setImportModalOpen(false)}
          onImport={async (payload) => {
            const res = await onImportAthletes(payload);
            const parts: string[] = [];
            if (res.addedCount > 0) parts.push(`thêm mới ${res.addedCount} VĐV`);
            if (res.updatedCount > 0) parts.push(`cập nhật ${res.updatedCount} VĐV`);
            setImportNotice(
              `Đã nhập danh sách thành công (${parts.join(', ') || `${res.totalCount} VĐV`}). Tổng hiện có ${res.totalCount} VĐV.`
            );
            return res;
          }}
        />
      )}
    </div>
  );
}
