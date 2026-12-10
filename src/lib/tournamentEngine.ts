import type {
  Athlete,
  BestOfSets,
  Category,
  CategoryDrawConfig,
  Match,
  MatchFormatRule,
  NotificationItem,
  Pair,
  PairingMode,
  PairingRule,
  SetScore,
  SkillTier,
  StandingRow,
  TournamentState,
  TournamentSummary,
} from '../types.ts';
import { CATEGORY_LABELS } from '../types.ts';

export const DEFAULT_QUALIFYING_FORMAT: MatchFormatRule = {
  bestOf: 1,
  pointsPerSet: 21,
};

export const DEFAULT_FINAL_FORMAT: MatchFormatRule = {
  bestOf: 3,
  pointsPerSet: 15,
};

export function isValidBestOf(value: unknown): value is BestOfSets {
  return value === 1 || value === 3 || value === 5;
}

export function isValidPointsPerSet(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 5 && value <= 31;
}

export function getSetCapPoints(pointsPerSet: number): number {
  if (pointsPerSet === 21) return 30;
  if (pointsPerSet === 15) return 21;
  if (pointsPerSet === 11) return 15;
  if (pointsPerSet >= 30) return pointsPerSet;
  return Math.min(40, pointsPerSet + Math.min(9, Math.max(4, Math.round(pointsPerSet * 0.4))));
}

export function getEffectiveMatchFormat(
  match: Pick<Match, 'stage' | 'bestOf' | 'pointsPerSet'>,
  formats: {
    qualifyingFormat?: MatchFormatRule;
    finalFormat?: MatchFormatRule;
  }
): MatchFormatRule {
  const stageDefault =
    match.stage === 'final'
      ? formats.finalFormat ?? DEFAULT_FINAL_FORMAT
      : formats.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;

  return {
    bestOf: isValidBestOf(match.bestOf) ? match.bestOf : stageDefault.bestOf,
    pointsPerSet: isValidPointsPerSet(match.pointsPerSet)
      ? match.pointsPerSet
      : stageDefault.pointsPerSet,
  };
}

export const TIER_ORDER: SkillTier[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export const TIER_DEFAULT_SKILL: Record<SkillTier, number> = {
  A: 9.4,
  B: 8.3,
  C: 7.2,
  D: 6.1,
  E: 5.0,
  F: 3.9,
  G: 2.8,
  H: 1.8,
};

export const TIER_PARTNER_MAP: Record<SkillTier, SkillTier> = {
  A: 'H',
  H: 'A',
  B: 'G',
  G: 'B',
  C: 'F',
  F: 'C',
  D: 'E',
  E: 'D',
};

export const TIER_DESCRIPTIONS: Record<SkillTier, string> = {
  A: 'Trình A · Xuất sắc',
  B: 'Trình B · Rất mạnh',
  C: 'Trình C · Mạnh',
  D: 'Trình D · Khá',
  E: 'Trình E · Trung bình khá',
  F: 'Trình F · Trung bình',
  G: 'Trình G · Cơ bản',
  H: 'Trình H · Mới chơi',
};

export function createDefaultTierPartnerMap(): Record<SkillTier, SkillTier[]> {
  return {
    A: ['H'],
    B: ['G'],
    C: ['F'],
    D: ['E'],
    E: ['D'],
    F: ['C'],
    G: ['B'],
    H: ['A'],
  };
}

export function createDefaultCategoryDrawConfig(): Record<Category, CategoryDrawConfig> {
  return {
    MD: { allowedTiers: [...TIER_ORDER], tierPartnerMap: createDefaultTierPartnerMap(), groupCount: 2 },
    WD: { allowedTiers: [...TIER_ORDER], tierPartnerMap: createDefaultTierPartnerMap(), groupCount: 2 },
    XD: { allowedTiers: [...TIER_ORDER], tierPartnerMap: createDefaultTierPartnerMap(), groupCount: 2 },
  };
}

export function normalizeCategoryDrawConfig(
  raw?: Partial<Record<Category, Partial<CategoryDrawConfig>>> | null
): Record<Category, CategoryDrawConfig> {
  const defaults = createDefaultCategoryDrawConfig();
  const categories: Category[] = ['MD', 'WD', 'XD'];

  for (const cat of categories) {
    const entry = raw?.[cat];
    if (!entry || typeof entry !== 'object') continue;

    const isLegacySixTier =
      Boolean(entry.tierPartnerMap) &&
      !entry.tierPartnerMap?.G &&
      !entry.tierPartnerMap?.H;

    if (Array.isArray(entry.allowedTiers)) {
      const cleaned = TIER_ORDER.filter((t) => entry.allowedTiers?.includes(t));
      if (isLegacySixTier && cleaned.length === 6 && !cleaned.includes('G') && !cleaned.includes('H')) {
        defaults[cat].allowedTiers = [...TIER_ORDER];
      } else if (cleaned.length > 0) {
        defaults[cat].allowedTiers = cleaned;
      }
    }

    if (entry.tierPartnerMap && typeof entry.tierPartnerMap === 'object') {
      const map = createDefaultTierPartnerMap();
      for (const tier of TIER_ORDER) {
        const list = entry.tierPartnerMap[tier];
        if (Array.isArray(list)) {
          const cleaned = TIER_ORDER.filter((t) => list.includes(t));
          if (cleaned.length > 0) {
            map[tier] = cleaned;
          }
        }
      }
      defaults[cat].tierPartnerMap = map;
    }

    const rawGroupCount = Number(entry.groupCount);
    if (Number.isInteger(rawGroupCount) && rawGroupCount >= 1 && rawGroupCount <= 4) {
      defaults[cat].groupCount = rawGroupCount;
    }
  }

  return defaults;
}

export function isValidSkillTier(value: unknown): value is SkillTier {
  return (
    value === 'A' ||
    value === 'B' ||
    value === 'C' ||
    value === 'D' ||
    value === 'E' ||
    value === 'F' ||
    value === 'G' ||
    value === 'H'
  );
}

export function skillToTier(skill: number): SkillTier {
  if (skill >= 8.9) return 'A';
  if (skill >= 7.8) return 'B';
  if (skill >= 6.7) return 'C';
  if (skill >= 5.6) return 'D';
  if (skill >= 4.5) return 'E';
  if (skill >= 3.4) return 'F';
  if (skill >= 2.3) return 'G';
  return 'H';
}

export function getSkillTier(skill: number, explicitTier?: SkillTier): string {
  const tier = explicitTier ?? skillToTier(skill);
  return `Trình ${tier}`;
}

export function resolveAthleteTier(athlete: Pick<Athlete, 'skill' | 'tier'>): SkillTier {
  if (isValidSkillTier(athlete.tier)) {
    return athlete.tier;
  }
  return skillToTier(athlete.skill);
}

/**
 * Cross-gender eligibility helpers:
 * - Male with crossGenderEligible=true can play WD and take the Female slot in XD.
 * - Female with crossGenderEligible=true can play MD and take the Male slot in XD.
 */
export function canAthletePlayCategory(
  athlete: Pick<Athlete, 'gender' | 'crossGenderEligible'>,
  category: Category
): boolean {
  if (category === 'XD') return true;
  if (category === 'MD') {
    return athlete.gender === 'M' || (athlete.gender === 'F' && Boolean(athlete.crossGenderEligible));
  }
  return athlete.gender === 'F' || (athlete.gender === 'M' && Boolean(athlete.crossGenderEligible));
}

export function getAthleteXdRoles(
  athlete: Pick<Athlete, 'gender' | 'crossGenderEligible'>
): Array<'M' | 'F'> {
  if (athlete.gender === 'M') {
    return athlete.crossGenderEligible ? ['M', 'F'] : ['M'];
  }
  return athlete.crossGenderEligible ? ['F', 'M'] : ['F'];
}

export function canAthletesFormPair(
  a: Pick<Athlete, 'id' | 'gender' | 'crossGenderEligible'>,
  b: Pick<Athlete, 'id' | 'gender' | 'crossGenderEligible'>,
  category: Category
): boolean {
  if (a.id === b.id) return false;
  if (category === 'MD') {
    return canAthletePlayCategory(a, 'MD') && canAthletePlayCategory(b, 'MD');
  }
  if (category === 'WD') {
    return canAthletePlayCategory(a, 'WD') && canAthletePlayCategory(b, 'WD');
  }
  const rolesA = getAthleteXdRoles(a);
  const rolesB = getAthleteXdRoles(b);
  return (
    (rolesA.includes('M') && rolesB.includes('F')) ||
    (rolesA.includes('F') && rolesB.includes('M'))
  );
}

export function getCrossGenderLabel(
  athlete: Pick<Athlete, 'gender' | 'crossGenderEligible'>
): string | null {
  if (!athlete.crossGenderEligible) return null;
  return athlete.gender === 'M' ? 'Đánh nội dung/vị trí Nữ' : 'Đánh nội dung/vị trí Nam';
}

export function derivePairingRule(t1: SkillTier, t2: SkillTier): PairingRule {
  const pair = [t1, t2].sort((a, b) => TIER_ORDER.indexOf(a) - TIER_ORDER.indexOf(b));
  const key = `${pair[0]}-${pair[1]}`;
  if (key === 'A-H') return 'A-H';
  if (key === 'B-G') return 'B-G';
  if (key === 'C-F') return 'C-F';
  if (key === 'D-E') return 'D-E';
  if (key === 'A-F') return 'A-F';
  if (key === 'B-E') return 'B-E';
  if (key === 'C-D') return 'C-D';
  return 'custom';
}

export function formatPairingRuleLabel(
  pair: Pick<Pair, 'pairingRule' | 'playerTiers'>
): string {
  switch (pair.pairingRule) {
    case 'A-H':
      return 'Cặp A–H';
    case 'B-G':
      return 'Cặp B–G';
    case 'C-F':
      return 'Cặp C–F';
    case 'D-E':
      return 'Cặp D–E';
    case 'A-F':
      return 'Cặp A–F';
    case 'B-E':
      return 'Cặp B–E';
    case 'C-D':
      return 'Cặp C–D';
    case 'A-D':
      return 'Cặp A–D';
    case 'B-C':
      return 'Cặp B–C';
    case 'custom':
      return `Cặp ${pair.playerTiers[0]}–${pair.playerTiers[1]}`;
    default:
      return 'Cân bằng';
  }
}

export function parseTimeToMinutes(hhmm: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!m) return 8 * 60; // default 08:00
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = ((totalMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(clamped / 60);
  const min = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function getDefaultStartDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function addDaysToDate(yyyyMmDd: string, days: number): string {
  const base = isValidDateString(yyyyMmDd) ? yyyyMmDd.trim() : getDefaultStartDate();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatDateShortVi(yyyyMmDd?: string): string {
  if (!yyyyMmDd || !isValidDateString(yyyyMmDd)) return '';
  const [, m, d] = yyyyMmDd.trim().split('-');
  return `${d}/${m}`;
}

export function formatDateFullVi(yyyyMmDd?: string): string {
  if (!yyyyMmDd || !isValidDateString(yyyyMmDd)) return '';
  const [y, m, d] = yyyyMmDd.trim().split('-');
  return `${d}/${m}/${y}`;
}

export function formatDateWithWeekdayVi(yyyyMmDd?: string): string {
  if (!yyyyMmDd || !isValidDateString(yyyyMmDd)) return '';
  const [y, m, d] = yyyyMmDd.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const wd = weekdays[dt.getUTCDay()] ?? '';
  return `${wd} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

export function compareMatchDateTime(
  a: Pick<Match, 'scheduledDate' | 'scheduledTime' | 'order'>,
  b: Pick<Match, 'scheduledDate' | 'scheduledTime' | 'order'>
): number {
  const da = a.scheduledDate || '';
  const db = b.scheduledDate || '';
  if (da !== db) return da.localeCompare(db);
  const ta = parseTimeToMinutes(a.scheduledTime || '08:00');
  const tb = parseTimeToMinutes(b.scheduledTime || '08:00');
  if (ta !== tb) return ta - tb;
  return a.order - b.order;
}

export function isValidTimeString(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

/**
 * Automatically assigns courts and non-overlapping date+time slots to scheduled matches
 * while respecting already-locked live/completed matches and preventing a pair
 * from playing two matches at the exact same time slot.
 * If slots pass 21:00 on a day, automatically rolls over to the next day at startTime.
 */
export function autoArrangeScheduledMatches(
  matches: Match[],
  courtsCount: number,
  startTime: string,
  durationMinutes: number,
  onlyMatchIds?: Set<string>,
  startDate?: string
): Match[] {
  const courts = Math.max(1, courtsCount);
  const baseDate = isValidDateString(startDate) ? startDate.trim() : getDefaultStartDate();
  const startMin = parseTimeToMinutes(startTime);
  const step = Math.max(10, Math.min(90, durationMinutes));
  const dayCutoffMin = 21 * 60; // Roll over to next day after 21:00

  // Track occupied slots: court -> Set<`${date}|${min}`>, pairId -> Set<`${date}|${min}`>
  const courtSlots = new Map<number, Set<string>>();
  const pairSlots = new Map<string, Set<string>>();

  const reserve = (
    court: number,
    date: string,
    minute: number,
    pairAId: string,
    pairBId: string
  ) => {
    const slotKey = `${date}|${minute}`;
    if (!courtSlots.has(court)) courtSlots.set(court, new Set());
    courtSlots.get(court)!.add(slotKey);
    if (!pairSlots.has(pairAId)) pairSlots.set(pairAId, new Set());
    pairSlots.get(pairAId)!.add(slotKey);
    if (!pairSlots.has(pairBId)) pairSlots.set(pairBId, new Set());
    pairSlots.get(pairBId)!.add(slotKey);
  };

  for (const m of matches) {
    const shouldArrange =
      m.status === 'scheduled' && (!onlyMatchIds || onlyMatchIds.has(m.id));
    if (!shouldArrange && isValidTimeString(m.scheduledTime)) {
      const mDate = isValidDateString(m.scheduledDate) ? m.scheduledDate : baseDate;
      reserve(m.court, mDate, parseTimeToMinutes(m.scheduledTime), m.pairAId, m.pairBId);
    }
  }

  const ordered = [...matches].sort((a, b) => a.order - b.order);
  const updatedById = new Map<string, Match>();

  for (const m of ordered) {
    const shouldArrange =
      m.status === 'scheduled' && (!onlyMatchIds || onlyMatchIds.has(m.id));
    if (!shouldArrange) {
      updatedById.set(m.id, {
        ...m,
        scheduledDate: isValidDateString(m.scheduledDate) ? m.scheduledDate : baseDate,
      });
      continue;
    }

    const preferredStartDate = isValidDateString(m.scheduledDate) ? m.scheduledDate : baseDate;
    let chosenCourt = 1;
    let chosenDate = preferredStartDate;
    let chosenMin = startMin;
    let found = false;

    for (let dayOffset = 0; dayOffset < 14 && !found; dayOffset++) {
      const candidateDate = addDaysToDate(preferredStartDate, dayOffset);
      for (let slotIdx = 0; slotIdx < 60 && !found; slotIdx++) {
        const candidateMin = startMin + slotIdx * step;
        if (candidateMin > dayCutoffMin) break;
        const slotKey = `${candidateDate}|${candidateMin}`;
        const pairABusy = pairSlots.get(m.pairAId)?.has(slotKey);
        const pairBBusy = pairSlots.get(m.pairBId)?.has(slotKey);
        if (pairABusy || pairBBusy) continue;

        for (let c = 1; c <= courts; c++) {
          if (!courtSlots.get(c)?.has(slotKey)) {
            chosenCourt = c;
            chosenDate = candidateDate;
            chosenMin = candidateMin;
            found = true;
            break;
          }
        }
      }
    }

    reserve(chosenCourt, chosenDate, chosenMin, m.pairAId, m.pairBId);
    updatedById.set(m.id, {
      ...m,
      court: chosenCourt,
      scheduledDate: chosenDate,
      scheduledTime: formatMinutesToTime(chosenMin),
    });
  }

  return matches.map((m) => updatedById.get(m.id) ?? m);
}

export function isSetFinished(set: SetScore, pointsPerSet = 21): 'A' | 'B' | null {
  const { a, b } = set;
  const target = isValidPointsPerSet(pointsPerSet) ? pointsPerSet : 21;
  const cap = getSetCapPoints(target);
  if (a >= cap && a > b) return 'A';
  if (b >= cap && b > a) return 'B';
  if (a >= target && a - b >= 2) return 'A';
  if (b >= target && b - a >= 2) return 'B';
  return null;
}

export function evaluateMatchSets(
  sets: SetScore[],
  bestOf: BestOfSets,
  pairAId: string,
  pairBId: string,
  pointsPerSet = 21
): {
  setsWonA: number;
  setsWonB: number;
  winnerId: string | null;
  autoCompleted: boolean;
} {
  let setsWonA = 0;
  let setsWonB = 0;
  for (const s of sets) {
    const w = isSetFinished(s, pointsPerSet);
    if (w === 'A') setsWonA += 1;
    else if (w === 'B') setsWonB += 1;
  }
  const setsToWin = Math.floor(bestOf / 2) + 1;
  let winnerId: string | null = null;
  if (setsWonA >= setsToWin) winnerId = pairAId;
  else if (setsWonB >= setsToWin) winnerId = pairBId;

  return {
    setsWonA,
    setsWonB,
    winnerId,
    autoCompleted: winnerId !== null,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pairSpread(pairs: Array<[Athlete, Athlete]>): number {
  if (pairs.length <= 1) return 0;
  const totals = pairs.map(([p1, p2]) => p1.skill + p2.skill);
  const mean = totals.reduce((sum, v) => sum + v, 0) / totals.length;
  const variance = totals.reduce((sum, v) => sum + (v - mean) ** 2, 0) / totals.length;
  const range = Math.max(...totals) - Math.min(...totals);
  return range * 2 + Math.sqrt(variance);
}

interface FormedPairEntry {
  players: [Athlete, Athlete];
  rule: PairingRule;
}

export function computeGroupTierCounts(groupPairs: Pair[]): Record<SkillTier, number> {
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
  for (const p of groupPairs) {
    const t0 = p.playerTiers?.[0] && isValidSkillTier(p.playerTiers[0])
      ? p.playerTiers[0]
      : skillToTier(p.playerSkills[0]);
    const t1 = p.playerTiers?.[1] && isValidSkillTier(p.playerTiers[1])
      ? p.playerTiers[1]
      : skillToTier(p.playerSkills[1]);
    counts[t0] += 1;
    counts[t1] += 1;
  }
  return counts;
}

export function formatGroupTierSummary(groupPairs: Pair[]): string {
  const counts = computeGroupTierCounts(groupPairs);
  return TIER_ORDER.filter((t) => counts[t] > 0)
    .map((t) => `${counts[t]}${t}`)
    .join(' · ');
}

function getPairTiersSafe(pair: Pick<Pair, 'playerTiers' | 'playerSkills'>): [SkillTier, SkillTier] {
  const t0 =
    pair.playerTiers?.[0] && isValidSkillTier(pair.playerTiers[0])
      ? pair.playerTiers[0]
      : skillToTier(pair.playerSkills[0]);
  const t1 =
    pair.playerTiers?.[1] && isValidSkillTier(pair.playerTiers[1])
      ? pair.playerTiers[1]
      : skillToTier(pair.playerSkills[1]);
  return [t0, t1];
}

function computePartitionCost(
  buckets: Pair[][],
  totalTierCounts: Record<SkillTier, number>
): number {
  const gCount = buckets.length;
  if (gCount <= 1) return 0;

  const perGroupTiers = buckets.map((b) => computeGroupTierCounts(b));

  // Primary objective: make the number of athletes of EVERY tier (A..H) equal across groups
  let tierCost = 0;
  for (let idx = 0; idx < TIER_ORDER.length; idx++) {
    const tier = TIER_ORDER[idx];
    const total = totalTierCounts[tier];
    if (total === 0) continue;

    const target = total / gCount;
    let minC = Infinity;
    let maxC = -Infinity;
    let sqDev = 0;
    for (let g = 0; g < gCount; g++) {
      const c = perGroupTiers[g][tier];
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
      const diff = c - target;
      sqDev += diff * diff;
    }
    const excessSpread = Math.max(0, maxC - minC - 1);
    // Slightly prioritize stronger tiers (A -> H) when an odd distribution forces a trade-off
    const tierWeight = 1 + (TIER_ORDER.length - 1 - idx) * 0.08;
    tierCost += tierWeight * (excessSpread * 1000 + sqDev * 100);
  }

  // Secondary objective: balance average pair skill across groups without sacrificing tier equality
  const nonEmptyAvgs = buckets
    .filter((b) => b.length > 0)
    .map((b) => b.reduce((s, p) => s + p.combinedSkill, 0) / b.length);
  let skillCost = 0;
  if (nonEmptyAvgs.length > 1) {
    const overallAvg = nonEmptyAvgs.reduce((s, v) => s + v, 0) / nonEmptyAvgs.length;
    skillCost = nonEmptyAvgs.reduce((s, v) => s + (v - overallAvg) ** 2, 0);
  }

  return tierCost + skillCost;
}

/**
 * Automatically divides pairs across `groupCount` groups so that:
 * 1. Group pair counts differ by at most 1.
 * 2. The count of athletes of each skill tier (A..H) in every group is as equal as possible
 *    (e.g., 4 tier-A athletes across 2 groups -> 2 in Group A and 2 in Group B).
 * 3. Average combined skill across groups is balanced as a tiebreaker.
 */
export function assignPairsToTierBalancedGroups(
  inputPairs: Pair[],
  groupCount: number
): { pairs: Pair[]; groupLetters: string[] } {
  if (inputPairs.length === 0) {
    return { pairs: [], groupLetters: [] };
  }

  const maxGroups = Math.max(1, Math.floor(inputPairs.length / 2));
  const actualGroups = Math.min(Math.max(1, Math.floor(groupCount)), maxGroups);
  const groupLetters = Array.from({ length: actualGroups }, (_, i) => String.fromCharCode(65 + i));

  if (actualGroups === 1) {
    return {
      pairs: inputPairs.map((p) => ({ ...p, groupId: 'A' })),
      groupLetters,
    };
  }

  const totalTierCounts = computeGroupTierCounts(inputPairs);
  const baseSize = Math.floor(inputPairs.length / actualGroups);
  const remainder = inputPairs.length % actualGroups;
  const maxCapacities = groupLetters.map((_, idx) => baseSize + (idx < remainder ? 1 : 0));

  // Order pairs by their strongest tier first (shuffled within identical tier compositions)
  const ordered = shuffleArray(inputPairs.map((p) => ({ ...p }))).sort((a, b) => {
    const ta = getPairTiersSafe(a)
      .map((t) => TIER_ORDER.indexOf(t))
      .sort((x, y) => x - y);
    const tb = getPairTiersSafe(b)
      .map((t) => TIER_ORDER.indexOf(t))
      .sort((x, y) => x - y);
    if (ta[0] !== tb[0]) return ta[0] - tb[0];
    if (ta[1] !== tb[1]) return ta[1] - tb[1];
    return b.combinedSkill - a.combinedSkill;
  });

  // Phase 1: Greedy tier-balanced placement respecting group capacity
  const buckets: Pair[][] = groupLetters.map(() => []);
  for (const pair of ordered) {
    let bestGroupIdx = 0;
    let bestScore = Infinity;

    const currentTotalTiers = computeGroupTierCounts(buckets.flat().concat(pair));
    for (let g = 0; g < actualGroups; g++) {
      if (buckets[g].length >= maxCapacities[g]) continue;
      buckets[g].push(pair);
      const sizePenalty = buckets[g].length * 0.001;
      const cost = computePartitionCost(buckets, currentTotalTiers) + sizePenalty;
      buckets[g].pop();
      if (cost < bestScore - 1e-9) {
        bestScore = cost;
        bestGroupIdx = g;
      }
    }
    buckets[bestGroupIdx].push(pair);
  }

  // Phase 2: Local search pairwise swaps across groups to reach global tier-balance optimum
  let currentCost = computePartitionCost(buckets, totalTierCounts);
  let improved = true;
  let guard = 0;
  while (improved && guard < 80) {
    improved = false;
    guard += 1;
    for (let g1 = 0; g1 < actualGroups; g1++) {
      for (let g2 = g1 + 1; g2 < actualGroups; g2++) {
        for (let i = 0; i < buckets[g1].length; i++) {
          for (let j = 0; j < buckets[g2].length; j++) {
            const tmp = buckets[g1][i];
            buckets[g1][i] = buckets[g2][j];
            buckets[g2][j] = tmp;

            const candidateCost = computePartitionCost(buckets, totalTierCounts);
            if (candidateCost + 1e-9 < currentCost) {
              currentCost = candidateCost;
              improved = true;
            } else {
              // Revert swap
              buckets[g2][j] = buckets[g1][i];
              buckets[g1][i] = tmp;
            }
          }
        }
      }
    }
  }

  // Shuffle group letter assignment so Group A isn't systematically heavier when remainder > 0
  const assignedByPairId = new Map<string, string>();
  buckets.forEach((groupPairs, gIdx) => {
    const letter = groupLetters[gIdx];
    for (const p of groupPairs) {
      assignedByPairId.set(p.id, letter);
    }
  });

  const assignedPairs = inputPairs.map((p) => ({
    ...p,
    groupId: assignedByPairId.get(p.id) ?? 'A',
  }));

  return { pairs: assignedPairs, groupLetters };
}

function pickBestGroupForNewPair(
  existingCatPairs: Pair[],
  newPair: Pair,
  groupLetters: string[]
): string {
  if (groupLetters.length <= 1) return groupLetters[0] ?? 'A';

  const bucketsByLetter = new Map<string, Pair[]>();
  for (const g of groupLetters) {
    bucketsByLetter.set(
      g,
      existingCatPairs.filter((p) => p.groupId === g)
    );
  }

  const minCount = Math.min(...groupLetters.map((g) => bucketsByLetter.get(g)!.length));
  const candidateLetters = groupLetters.filter((g) => bucketsByLetter.get(g)!.length === minCount);
  const allPairsWithNew = [...existingCatPairs, newPair];
  const totalTierCounts = computeGroupTierCounts(allPairsWithNew);

  let bestGroup = candidateLetters[0];
  let bestScore = Infinity;

  for (const candidate of candidateLetters) {
    const simulated = groupLetters.map((g) => {
      const list = bucketsByLetter.get(g)!;
      return g === candidate ? [...list, newPair] : list;
    });
    const cost = computePartitionCost(simulated, totalTierCounts);
    if (cost < bestScore - 1e-9) {
      bestScore = cost;
      bestGroup = candidate;
    }
  }

  return bestGroup;
}

/**
 * Member self-draw: when a logged-in athlete clicks "Bốc thăm đồng đội",
 * randomly picks an unpaired partner following A×D and B×C rules, assigns a balanced group,
 * and automatically generates & schedules round-robin matches against existing pairs in that group!
 */
export function performMemberRandomDraw(options: {
  state: TournamentState;
  athleteId: string;
  category: Category;
  preferredGroupCount?: number;
  allowedPartnerTiers?: SkillTier[];
}): {
  error?: string;
  newPair?: Pair;
  createdMatches?: Match[];
  updatedPairs?: Pair[];
  updatedMatches?: Match[];
} {
  const { state, athleteId, category, allowedPartnerTiers } = options;
  const athlete = state.athletes.find((a) => a.id === athleteId);
  if (!athlete) {
    return { error: 'Không tìm thấy thông tin vận động viên.' };
  }

  if (!athlete.categories.includes(category)) {
    return { error: `${athlete.name} chưa đăng ký nội dung ${CATEGORY_LABELS[category]}.` };
  }
  if (!canAthletePlayCategory(athlete, category)) {
    return {
      error:
        category === 'MD'
          ? 'Nội dung Đôi Nam chỉ dành cho VĐV Nam hoặc VĐV Nữ có bật quyền đánh nội dung Nam.'
          : 'Nội dung Đôi Nữ chỉ dành cho VĐV Nữ hoặc VĐV Nam có bật quyền đánh nội dung Nữ.',
    };
  }

  const catPairs = state.pairs.filter((p) => p.category === category);
  const alreadyPaired = catPairs.find((p) => p.playerIds.includes(athleteId));
  if (alreadyPaired) {
    return { error: `${athlete.name} đã bốc thăm xong cặp ${alreadyPaired.name} ở nội dung này rồi.` };
  }

  const pairedPlayerIds = new Set<string>();
  for (const p of catPairs) {
    pairedPlayerIds.add(p.playerIds[0]);
    pairedPlayerIds.add(p.playerIds[1]);
  }

  // Eligible unpaired candidates for this category (respecting cross-gender eligibility)
  const unpairedPool = state.athletes.filter((a) => {
    if (a.id === athleteId || pairedPlayerIds.has(a.id)) return false;
    if (!a.categories.includes(category)) return false;
    return canAthletesFormPair(athlete, a, category);
  });

  if (unpairedPool.length === 0) {
    return {
      error: `Hiện không còn VĐV nào chưa ghép cặp phù hợp ở nội dung ${CATEGORY_LABELS[category]}.`,
    };
  }

  const myTier = resolveAthleteTier(athlete);
  const cleanAllowedTiers =
    allowedPartnerTiers && allowedPartnerTiers.length > 0
      ? Array.from(new Set(allowedPartnerTiers.filter(isValidSkillTier)))
      : [];

  let partner: Athlete;
  let pairingRule: PairingRule;

  if (cleanAllowedTiers.length > 0) {
    const allowedSet = new Set(cleanAllowedTiers);
    const filteredCandidates = unpairedPool.filter((a) => allowedSet.has(resolveAthleteTier(a)));
    if (filteredCandidates.length === 0) {
      const availableTiers = Array.from(new Set(unpairedPool.map((a) => resolveAthleteTier(a)))).sort(
        (a, b) => TIER_ORDER.indexOf(a) - TIER_ORDER.indexOf(b)
      );
      return {
        error: `Không có VĐV chưa ghép thuộc trình ${cleanAllowedTiers.join(', ')}. Hiện còn VĐV ở trình: ${availableTiers.join(', ')}.`,
      };
    }
    partner = shuffleArray(filteredCandidates)[0];
    pairingRule = derivePairingRule(myTier, resolveAthleteTier(partner));
  } else {
    const targetTier = TIER_PARTNER_MAP[myTier];
    const exactTierCandidates = unpairedPool.filter((a) => resolveAthleteTier(a) === targetTier);

    if (exactTierCandidates.length > 0) {
      partner = shuffleArray(exactTierCandidates)[0];
      pairingRule = derivePairingRule(myTier, targetTier);
    } else {
      // Fallback: pick randomly among closest balancing candidates so member isn't blocked
      const targetSkill = 12.4 - athlete.skill;
      const sortedFallback = [...unpairedPool].sort(
        (a, b) => Math.abs(a.skill - targetSkill) - Math.abs(b.skill - targetSkill)
      );
      const topBand = sortedFallback.slice(0, Math.min(2, sortedFallback.length));
      partner = shuffleArray(topBand)[0];
      pairingRule = 'balanced';
    }
  }

  // Decide group count based on explicit/persisted category setting, existing groups, or total eligible pairs
  const existingGroups = Array.from(new Set(catPairs.map((p) => p.groupId))).sort();
  const eligibleAthletesForCat = state.athletes.filter(
    (a) => a.categories.includes(category) && canAthletePlayCategory(a, category)
  );
  let expectedTotalPairs: number;
  if (category === 'XD') {
    const { maleSlot, femaleSlot } = partitionXdSlots(eligibleAthletesForCat);
    expectedTotalPairs = Math.min(maleSlot.length, femaleSlot.length);
  } else {
    expectedTotalPairs = Math.floor(eligibleAthletesForCat.length / 2);
  }
  const effectiveExpectedPairs = Math.max(expectedTotalPairs, catPairs.length + 1);
  const maxSensibleGroups = Math.max(1, Math.min(4, Math.floor(effectiveExpectedPairs / 2) || 1));

  const configuredGroupCount = state.categoryDrawConfig?.[category]?.groupCount;
  const rawRequested = options.preferredGroupCount ?? configuredGroupCount;
  const requestedGroups =
    typeof rawRequested === 'number' && Number.isInteger(rawRequested) && rawRequested >= 1
      ? Math.min(4, rawRequested)
      : undefined;

  const desiredGroups = requestedGroups
    ? Math.min(requestedGroups, Math.max(maxSensibleGroups, existingGroups.length, 1))
    : existingGroups.length >= 2
      ? existingGroups.length
      : effectiveExpectedPairs >= 4
        ? 2
        : 1;
  const groupLetters = Array.from(
    { length: Math.max(1, Math.min(4, desiredGroups)) },
    (_, i) => String.fromCharCode(65 + i)
  );

  // Order names so higher tier appears first (A before H)
  const p1 = TIER_ORDER.indexOf(myTier) <= TIER_ORDER.indexOf(resolveAthleteTier(partner)) ? athlete : partner;
  const p2 = p1.id === athlete.id ? partner : athlete;
  const now = new Date().toISOString();

  const draftPair: Pair = {
    id: `${category.toLowerCase()}_p${catPairs.length + 1}_${Date.now().toString(36).slice(-4)}`,
    category,
    name: `${p1.name} / ${p2.name}`,
    playerIds: [p1.id, p2.id],
    playerNames: [p1.name, p2.name],
    playerSkills: [p1.skill, p2.skill],
    playerTiers: [resolveAthleteTier(p1), resolveAthleteTier(p2)],
    pairingRule,
    combinedSkill: round1((p1.skill + p2.skill) / 2),
    seed: catPairs.length + 1,
    groupId: 'A',
    drawnByAthleteId: athleteId,
    drawnAt: now,
  };

  // Pick group that keeps group pair counts even AND balances per-tier athlete counts across groups
  const assignedGroup = pickBestGroupForNewPair(catPairs, draftPair, groupLetters);
  const newPair: Pair = {
    ...draftPair,
    groupId: assignedGroup,
  };

  // Re-compute seeds for this category cleanly
  const nextCatPairs = [...catPairs, newPair]
    .sort((a, b) => b.combinedSkill - a.combinedSkill)
    .map((p, idx) => ({ ...p, seed: idx + 1 }));
  const finalNewPair = nextCatPairs.find((p) => p.id === newPair.id)!;

  const updatedPairs = [
    ...state.pairs.filter((p) => p.category !== category),
    ...nextCatPairs,
  ];

  // Automatically create round-robin group matches between newPair and every existing pair in assignedGroup!
  const opponentsInGroup = catPairs.filter((p) => p.groupId === assignedGroup);
  let seq = state.matches.reduce((max, m) => Math.max(max, m.order), 0) + 1;
  const rawNewMatches: Match[] = opponentsInGroup.map((opp) => {
    const matchObj: Match = {
      id: `${category.toLowerCase()}_m${seq}_${Date.now().toString(36).slice(-4)}`,
      order: seq,
      category,
      stage: 'group',
      stageLabel: `Bảng ${assignedGroup}`,
      groupId: assignedGroup,
      court: 1,
      scheduledDate: state.startDate || getDefaultStartDate(),
      scheduledTime: state.startTime,
      pairAId: finalNewPair.id,
      pairBId: opp.id,
      pairAName: finalNewPair.name,
      pairBName: opp.name,
      pairASkill: finalNewPair.combinedSkill,
      pairBSkill: opp.combinedSkill,
      sets: [{ a: 0, b: 0 }],
      setsWonA: 0,
      setsWonB: 0,
      status: 'scheduled',
      winnerId: null,
      updatedAt: now,
    };
    seq += 1;
    return matchObj;
  });

  const newIds = new Set(rawNewMatches.map((m) => m.id));
  const combinedMatches = [...state.matches, ...rawNewMatches];
  const scheduledAll = autoArrangeScheduledMatches(
    combinedMatches,
    state.courtsCount,
    state.startTime,
    state.matchDurationMinutes,
    newIds,
    state.startDate || getDefaultStartDate()
  );

  const createdMatches = scheduledAll.filter((m) => newIds.has(m.id));

  return {
    newPair: finalNewPair,
    createdMatches,
    updatedPairs,
    updatedMatches: scheduledAll,
  };
}

/**
 * Partitions XD-registered athletes into Male-slot and Female-slot pools,
 * automatically moving cross-gender-eligible players (e.g., weaker males who can play
 * the Female position in XD, or stronger females who can play the Male position)
 * to balance the two slots when club gender counts are unequal.
 */
export function partitionXdSlots(athletes: Athlete[]): {
  maleSlot: Athlete[];
  femaleSlot: Athlete[];
} {
  const maleSlot: Athlete[] = [];
  const femaleSlot: Athlete[] = [];
  const flexMen: Athlete[] = [];
  const flexWomen: Athlete[] = [];

  for (const a of athletes) {
    if (a.gender === 'M') {
      if (a.crossGenderEligible) flexMen.push(a);
      else maleSlot.push(a);
    } else {
      if (a.crossGenderEligible) flexWomen.push(a);
      else femaleSlot.push(a);
    }
  }

  // Weakest cross-eligible men fill Female slot first when men outnumber women
  flexMen.sort((a, b) => a.skill - b.skill);
  for (const m of flexMen) {
    if (femaleSlot.length < maleSlot.length) {
      femaleSlot.push(m);
    } else {
      maleSlot.push(m);
    }
  }

  // Strongest cross-eligible women fill Male slot first when women outnumber men
  flexWomen.sort((a, b) => b.skill - a.skill);
  for (const w of flexWomen) {
    if (maleSlot.length < femaleSlot.length) {
      maleSlot.push(w);
    } else {
      femaleSlot.push(w);
    }
  }

  return { maleSlot, femaleSlot };
}

function createEmptyTierBuckets(): Record<SkillTier, Athlete[]> {
  return { A: [], B: [], C: [], D: [], E: [], F: [], G: [], H: [] };
}

function filterEligibleByTiers(
  athletes: Athlete[],
  category: Category,
  allowedTiers?: SkillTier[]
): Athlete[] {
  const tierSet =
    allowedTiers && allowedTiers.length > 0
      ? new Set(allowedTiers.filter(isValidSkillTier))
      : new Set(TIER_ORDER);
  return athletes.filter(
    (a) =>
      a.categories.includes(category) &&
      canAthletePlayCategory(a, category) &&
      tierSet.has(resolveAthleteTier(a))
  );
}

/**
 * Balanced tier-based random pairing draw for a category (8-tier A–H):
 * Pairs opposite ends (A-H, B-G, C-F, D-E) first, then balances remaining players high-vs-low.
 */
export function buildTierRandomPairs(
  athletes: Athlete[],
  category: Category,
  allowedTiers?: SkillTier[]
): { formed: FormedPairEntry[]; unmatched: Athlete[] } {
  const formed: FormedPairEntry[] = [];
  const eligible = filterEligibleByTiers(athletes, category, allowedTiers);

  if (category === 'XD') {
    const { maleSlot, femaleSlot } = partitionXdSlots(eligible);
    const menByTier = createEmptyTierBuckets();
    const womenByTier = createEmptyTierBuckets();

    for (const a of maleSlot) menByTier[resolveAthleteTier(a)].push(a);
    for (const a of femaleSlot) womenByTier[resolveAthleteTier(a)].push(a);

    for (const t of TIER_ORDER) {
      menByTier[t] = shuffleArray(menByTier[t]);
      womenByTier[t] = shuffleArray(womenByTier[t]);
    }

    const pairBuckets = (
      bucket1: Athlete[],
      bucket2: Athlete[],
      rule: PairingRule
    ) => {
      while (bucket1.length > 0 && bucket2.length > 0) {
        const p1 = bucket1.pop()!;
        const p2 = bucket2.pop()!;
        formed.push({ players: [p1, p2], rule });
      }
    };

    pairBuckets(menByTier.A, womenByTier.H, 'A-H');
    pairBuckets(womenByTier.A, menByTier.H, 'A-H');
    pairBuckets(menByTier.B, womenByTier.G, 'B-G');
    pairBuckets(womenByTier.B, menByTier.G, 'B-G');
    pairBuckets(menByTier.C, womenByTier.F, 'C-F');
    pairBuckets(womenByTier.C, menByTier.F, 'C-F');
    pairBuckets(menByTier.D, womenByTier.E, 'D-E');
    pairBuckets(womenByTier.D, menByTier.E, 'D-E');

    const leftoverMen = TIER_ORDER.flatMap((t) => menByTier[t]).sort((x, y) => y.skill - x.skill);
    const leftoverWomen = TIER_ORDER.flatMap((t) => womenByTier[t]).sort(
      (x, y) => x.skill - y.skill
    );

    const extraCount = Math.min(leftoverMen.length, leftoverWomen.length);
    for (let i = 0; i < extraCount; i++) {
      const p1 = leftoverMen[i];
      const p2 = leftoverWomen[i];
      formed.push({
        players: [p1, p2],
        rule: derivePairingRule(resolveAthleteTier(p1), resolveAthleteTier(p2)),
      });
    }

    const unmatched = [
      ...leftoverMen.slice(extraCount),
      ...leftoverWomen.slice(extraCount),
    ];
    return { formed, unmatched };
  }

  const buckets = createEmptyTierBuckets();
  for (const a of eligible) {
    buckets[resolveAthleteTier(a)].push(a);
  }

  for (const t of TIER_ORDER) {
    buckets[t] = shuffleArray(buckets[t]);
  }

  const pairSamePoolBuckets = (b1: Athlete[], b2: Athlete[], rule: PairingRule) => {
    while (b1.length > 0 && b2.length > 0) {
      formed.push({ players: [b1.pop()!, b2.pop()!], rule });
    }
  };

  pairSamePoolBuckets(buckets.A, buckets.H, 'A-H');
  pairSamePoolBuckets(buckets.B, buckets.G, 'B-G');
  pairSamePoolBuckets(buckets.C, buckets.F, 'C-F');
  pairSamePoolBuckets(buckets.D, buckets.E, 'D-E');

  const leftovers = TIER_ORDER.flatMap((t) => buckets[t]).sort((x, y) => y.skill - x.skill);
  const extraPairs = Math.floor(leftovers.length / 2);
  const activeLeftovers = leftovers.slice(0, extraPairs * 2);
  for (let i = 0; i < extraPairs; i++) {
    const p1 = activeLeftovers[i];
    const p2 = activeLeftovers[activeLeftovers.length - 1 - i];
    formed.push({
      players: [p1, p2],
      rule: derivePairingRule(resolveAthleteTier(p1), resolveAthleteTier(p2)),
    });
  }

  const unmatched = leftovers.slice(extraPairs * 2);
  return { formed, unmatched };
}

/**
 * Pure random pairing among athletes belonging to admin-selected tiers.
 */
export function buildRandomSelectedPairs(
  athletes: Athlete[],
  category: Category,
  allowedTiers?: SkillTier[]
): { formed: FormedPairEntry[]; unmatched: Athlete[] } {
  const eligible = filterEligibleByTiers(athletes, category, allowedTiers);
  const formed: FormedPairEntry[] = [];

  if (category === 'XD') {
    const { maleSlot, femaleSlot } = partitionXdSlots(eligible);
    const shuffledM = shuffleArray(maleSlot);
    const shuffledF = shuffleArray(femaleSlot);
    const count = Math.min(shuffledM.length, shuffledF.length);
    for (let i = 0; i < count; i++) {
      const p1 = shuffledM[i];
      const p2 = shuffledF[i];
      formed.push({
        players: [p1, p2],
        rule: derivePairingRule(resolveAthleteTier(p1), resolveAthleteTier(p2)),
      });
    }
    return {
      formed,
      unmatched: [...shuffledM.slice(count), ...shuffledF.slice(count)],
    };
  }

  const shuffled = shuffleArray(eligible);
  const pairCount = Math.floor(shuffled.length / 2);
  for (let i = 0; i < pairCount; i++) {
    const p1 = shuffled[i * 2];
    const p2 = shuffled[i * 2 + 1];
    formed.push({
      players: [p1, p2],
      rule: derivePairingRule(resolveAthleteTier(p1), resolveAthleteTier(p2)),
    });
  }
  return {
    formed,
    unmatched: shuffled.slice(pairCount * 2),
  };
}

export function buildBalancedPairs(
  athletes: Athlete[],
  category: Category,
  shuffleWithinBand = true,
  allowedTiers?: SkillTier[]
): { formed: FormedPairEntry[]; unmatched: Athlete[] } {
  const jitter = () => (shuffleWithinBand ? (Math.random() - 0.5) * 0.45 : 0);
  const eligible = filterEligibleByTiers(athletes, category, allowedTiers);

  if (category === 'XD') {
    const { maleSlot, femaleSlot } = partitionXdSlots(eligible);
    const men = maleSlot
      .map((a) => ({ a, key: a.skill + jitter() }))
      .sort((x, y) => y.key - x.key)
      .map((x) => x.a);

    const women = femaleSlot
      .map((a) => ({ a, key: a.skill + jitter() }))
      .sort((x, y) => x.key - y.key)
      .map((x) => x.a);

    const count = Math.min(men.length, women.length);
    const pairs: Array<[Athlete, Athlete]> = [];
    for (let i = 0; i < count; i++) {
      pairs.push([men[i], women[i]]);
    }

    let improved = true;
    let guard = 0;
    while (improved && guard < 40) {
      improved = false;
      guard++;
      const currentScore = pairSpread(pairs);
      for (let i = 0; i < pairs.length; i++) {
        for (let j = i + 1; j < pairs.length; j++) {
          const candidate: Array<[Athlete, Athlete]> = pairs.map((p) => [p[0], p[1]]);
          const temp = candidate[i][1];
          candidate[i][1] = candidate[j][1];
          candidate[j][1] = temp;
          if (pairSpread(candidate) + 1e-6 < currentScore) {
            pairs[i][1] = candidate[i][1];
            pairs[j][1] = candidate[j][1];
            improved = true;
            break;
          }
        }
        if (improved) break;
      }
    }

    const unmatched = [...men.slice(count), ...women.slice(count)];
    return {
      formed: pairs.map((players) => ({ players, rule: 'balanced' as const })),
      unmatched,
    };
  }

  const pool = eligible
    .map((a) => ({ a, key: a.skill + jitter() }))
    .sort((x, y) => y.key - x.key)
    .map((x) => x.a);

  const pairCount = Math.floor(pool.length / 2);
  const active = pool.slice(0, pairCount * 2);
  const unmatched = pool.slice(pairCount * 2);

  const pairs: Array<[Athlete, Athlete]> = [];
  for (let i = 0; i < pairCount; i++) {
    pairs.push([active[i], active[active.length - 1 - i]]);
  }

  let improved = true;
  let guard = 0;
  while (improved && guard < 40) {
    improved = false;
    guard++;
    const currentScore = pairSpread(pairs);
    for (let i = 0; i < pairs.length; i++) {
      for (let j = i + 1; j < pairs.length; j++) {
        const swaps: Array<[[Athlete, Athlete], [Athlete, Athlete]]> = [
          [
            [pairs[i][0], pairs[j][1]],
            [pairs[j][0], pairs[i][1]],
          ],
          [
            [pairs[i][0], pairs[j][0]],
            [pairs[i][1], pairs[j][1]],
          ],
        ];
        for (const [newI, newJ] of swaps) {
          const candidate = pairs.map((p, idx) => (idx === i ? newI : idx === j ? newJ : p));
          if (pairSpread(candidate) + 1e-6 < currentScore) {
            pairs[i] = newI;
            pairs[j] = newJ;
            improved = true;
            break;
          }
        }
        if (improved) break;
      }
      if (improved) break;
    }
  }

  return {
    formed: pairs.map((players) => ({ players, rule: 'balanced' as const })),
    unmatched,
  };
}

function buildRoundRobinSchedule(groupPairs: Pair[]): Array<[Pair, Pair]> {
  const list: Array<Pair | null> = [...groupPairs];
  if (list.length % 2 !== 0) {
    list.push(null);
  }
  const n = list.length;
  const rounds = n - 1;
  const matchups: Array<[Pair, Pair]> = [];

  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < n / 2; i++) {
      const p1 = list[i];
      const p2 = list[n - 1 - i];
      if (p1 && p2) {
        matchups.push(r % 2 === 0 ? [p1, p2] : [p2, p1]);
      }
    }
    const last = list.pop()!;
    list.splice(1, 0, last);
  }
  return matchups;
}

export function generateCategoryDraw(options: {
  athletes: Athlete[];
  category: Category;
  groupCount: number;
  courtsCount: number;
  startDate?: string;
  startTime?: string;
  matchDurationMinutes?: number;
  pairingMode?: PairingMode;
  allowedTiers?: SkillTier[];
  shuffleWithinBand: boolean;
  startOrder: number;
  existingOtherMatches?: Match[];
}): {
  pairs: Pair[];
  matches: Match[];
  unmatched: Athlete[];
  balanceSummary: {
    avgSkill: number;
    spread: number;
    afCount: number;
    beCount: number;
    cdCount: number;
    adCount: number;
    bcCount: number;
  };
} {
  const {
    athletes,
    category,
    courtsCount,
    startDate = getDefaultStartDate(),
    startTime = '08:00',
    matchDurationMinutes = 25,
    pairingMode = 'tier_balanced',
    allowedTiers,
    shuffleWithinBand,
    startOrder,
    existingOtherMatches = [],
  } = options;

  const { formed, unmatched } =
    pairingMode === 'tier_balanced'
      ? buildTierRandomPairs(athletes, category, allowedTiers)
      : pairingMode === 'random_selected'
        ? buildRandomSelectedPairs(athletes, category, allowedTiers)
        : buildBalancedPairs(athletes, category, shuffleWithinBand, allowedTiers);

  if (formed.length < 2) {
    return {
      pairs: [],
      matches: [],
      unmatched,
      balanceSummary: {
        avgSkill: 0,
        spread: 0,
        afCount: 0,
        beCount: 0,
        cdCount: 0,
        adCount: 0,
        bcCount: 0,
      },
    };
  }

  const maxGroups = Math.max(1, Math.floor(formed.length / 2));
  const actualGroups = Math.min(Math.max(1, options.groupCount), maxGroups);

  const sortedFormed = [...formed].sort(
    (a, b) =>
      b.players[0].skill +
      b.players[1].skill -
      (a.players[0].skill + a.players[1].skill)
  );

  const draftPairs: Pair[] = sortedFormed.map((entry, idx) => {
    const [p1, p2] = entry.players;
    const combined = round1((p1.skill + p2.skill) / 2);
    return {
      id: `${category.toLowerCase()}_p${idx + 1}_${Date.now().toString(36).slice(-4)}`,
      category,
      name: `${p1.name} / ${p2.name}`,
      playerIds: [p1.id, p2.id],
      playerNames: [p1.name, p2.name],
      playerSkills: [p1.skill, p2.skill],
      playerTiers: [resolveAthleteTier(p1), resolveAthleteTier(p2)],
      pairingRule: entry.rule,
      combinedSkill: combined,
      seed: idx + 1,
      groupId: 'A',
    };
  });

  // Automatically divide pairs across groups so each group has equal per-tier athlete counts
  const { pairs, groupLetters: assignedGroupLetters } = assignPairsToTierBalancedGroups(
    draftPairs,
    actualGroups
  );

  const perGroupMatches = assignedGroupLetters.map((g) => {
    const gPairs = pairs.filter((p) => p.groupId === g);
    return {
      groupId: g,
      matchups: buildRoundRobinSchedule(gPairs),
    };
  });

  const maxLen = Math.max(...perGroupMatches.map((g) => g.matchups.length), 0);
  const rawMatches: Match[] = [];
  const now = new Date().toISOString();
  let seq = startOrder;

  for (let idx = 0; idx < maxLen; idx++) {
    for (const gm of perGroupMatches) {
      const pairing = gm.matchups[idx];
      if (!pairing) continue;
      const [pairA, pairB] = pairing;
      rawMatches.push({
        id: `${category.toLowerCase()}_m${seq}_${Date.now().toString(36).slice(-4)}`,
        order: seq,
        category,
        stage: 'group',
        stageLabel: `Bảng ${gm.groupId}`,
        groupId: gm.groupId,
        court: 1,
        scheduledDate: startDate,
        scheduledTime: startTime,
        pairAId: pairA.id,
        pairBId: pairB.id,
        pairAName: pairA.name,
        pairBName: pairB.name,
        pairASkill: pairA.combinedSkill,
        pairBSkill: pairB.combinedSkill,
        sets: [{ a: 0, b: 0 }],
        setsWonA: 0,
        setsWonB: 0,
        status: 'scheduled',
        winnerId: null,
        updatedAt: now,
      });
      seq += 1;
    }
  }

  const newIds = new Set(rawMatches.map((m) => m.id));
  const arranged = autoArrangeScheduledMatches(
    [...existingOtherMatches, ...rawMatches],
    courtsCount,
    startTime,
    matchDurationMinutes,
    newIds,
    startDate
  );
  const matches = arranged.filter((m) => newIds.has(m.id));

  const skills = pairs.map((p) => p.combinedSkill);
  const avgSkill = round1(skills.reduce((s, v) => s + v, 0) / skills.length);
  const spread = round1(Math.max(...skills) - Math.min(...skills));
  const afCount = pairs.filter((p) => p.pairingRule === 'A-F').length;
  const beCount = pairs.filter((p) => p.pairingRule === 'B-E').length;
  const cdCount = pairs.filter((p) => p.pairingRule === 'C-D').length;
  const adCount = pairs.filter((p) => p.pairingRule === 'A-D').length;
  const bcCount = pairs.filter((p) => p.pairingRule === 'B-C').length;

  return {
    pairs,
    matches,
    unmatched,
    balanceSummary: { avgSkill, spread, afCount, beCount, cdCount, adCount, bcCount },
  };
}

/**
 * Re-divides already-drawn pairs of a category across `groupCount` groups
 * so each group has an equal count of athletes per skill tier (A..H),
 * and regenerates round-robin group matches cleanly.
 */
export function rebalanceCategoryGroups(options: {
  state: TournamentState;
  category: Category;
  groupCount: number;
}): {
  error?: string;
  updatedPairs?: Pair[];
  updatedMatches?: Match[];
  groupLetters?: string[];
  groupSummaries?: Array<{ groupId: string; pairCount: number; tierSummary: string }>;
} {
  const { state, category, groupCount } = options;
  const catPairs = state.pairs.filter((p) => p.category === category);
  if (catPairs.length < 2) {
    return {
      error: `Cần ít nhất 2 cặp đã bốc thăm ở nội dung ${CATEGORY_LABELS[category]} để chia bảng tự động.`,
    };
  }

  const hasStartedGroupMatch = state.matches.some(
    (m) => m.category === category && m.stage === 'group' && m.status !== 'scheduled'
  );
  if (hasStartedGroupMatch) {
    return {
      error:
        'Đã có trận vòng bảng đang thi đấu hoặc đã hoàn tất ở nội dung này, không thể chia lại bảng tự động.',
    };
  }

  const { pairs: balancedCatPairs, groupLetters } = assignPairsToTierBalancedGroups(
    catPairs,
    groupCount
  );

  const otherPairs = state.pairs.filter((p) => p.category !== category);
  const otherMatches = state.matches.filter(
    (m) => !(m.category === category && m.stage === 'group')
  );
  const maxOrder = otherMatches.reduce((max, m) => Math.max(max, m.order), 0);

  const perGroupMatches = groupLetters.map((g) => ({
    groupId: g,
    matchups: buildRoundRobinSchedule(balancedCatPairs.filter((p) => p.groupId === g)),
  }));

  const maxLen = Math.max(...perGroupMatches.map((g) => g.matchups.length), 0);
  const rawMatches: Match[] = [];
  const now = new Date().toISOString();
  const baseDate = state.startDate || getDefaultStartDate();
  let seq = maxOrder + 1;

  for (let idx = 0; idx < maxLen; idx++) {
    for (const gm of perGroupMatches) {
      const pairing = gm.matchups[idx];
      if (!pairing) continue;
      const [pairA, pairB] = pairing;
      rawMatches.push({
        id: `${category.toLowerCase()}_m${seq}_${Date.now().toString(36).slice(-4)}`,
        order: seq,
        category,
        stage: 'group',
        stageLabel: `Bảng ${gm.groupId}`,
        groupId: gm.groupId,
        court: 1,
        scheduledDate: baseDate,
        scheduledTime: state.startTime,
        pairAId: pairA.id,
        pairBId: pairB.id,
        pairAName: pairA.name,
        pairBName: pairB.name,
        pairASkill: pairA.combinedSkill,
        pairBSkill: pairB.combinedSkill,
        sets: [{ a: 0, b: 0 }],
        setsWonA: 0,
        setsWonB: 0,
        status: 'scheduled',
        winnerId: null,
        updatedAt: now,
      });
      seq += 1;
    }
  }

  const newIds = new Set(rawMatches.map((m) => m.id));
  const arrangedAll = autoArrangeScheduledMatches(
    [...otherMatches, ...rawMatches],
    state.courtsCount,
    state.startTime,
    state.matchDurationMinutes,
    newIds,
    baseDate
  );

  const groupSummaries = groupLetters.map((g) => {
    const gPairs = balancedCatPairs.filter((p) => p.groupId === g);
    return {
      groupId: g,
      pairCount: gPairs.length,
      tierSummary: formatGroupTierSummary(gPairs),
    };
  });

  return {
    updatedPairs: [...otherPairs, ...balancedCatPairs],
    updatedMatches: arrangedAll,
    groupLetters,
    groupSummaries,
  };
}

export function computeGroupStandings(
  pairs: Pair[],
  matches: Match[],
  category: Category
): Record<string, StandingRow[]> {
  const catPairs = pairs.filter((p) => p.category === category);
  const catGroupMatches = matches.filter(
    (m) => m.category === category && m.stage === 'group' && m.status === 'completed'
  );

  const map = new Map<string, StandingRow>();
  for (const p of catPairs) {
    map.set(p.id, {
      pairId: p.id,
      pairName: p.name,
      groupId: p.groupId,
      combinedSkill: p.combinedSkill,
      seed: p.seed,
      played: 0,
      won: 0,
      lost: 0,
      setsWon: 0,
      setsLost: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      matchPoints: 0,
    });
  }

  for (const m of catGroupMatches) {
    const rowA = map.get(m.pairAId);
    const rowB = map.get(m.pairBId);
    if (!rowA || !rowB) continue;

    rowA.played += 1;
    rowB.played += 1;

    rowA.setsWon += m.setsWonA;
    rowA.setsLost += m.setsWonB;
    rowB.setsWon += m.setsWonB;
    rowB.setsLost += m.setsWonA;

    for (const s of m.sets) {
      rowA.pointsFor += s.a;
      rowA.pointsAgainst += s.b;
      rowB.pointsFor += s.b;
      rowB.pointsAgainst += s.a;
    }

    if (m.winnerId === m.pairAId) {
      rowA.won += 1;
      rowA.matchPoints += 2;
      rowB.lost += 1;
    } else if (m.winnerId === m.pairBId) {
      rowB.won += 1;
      rowB.matchPoints += 2;
      rowA.lost += 1;
    }
  }

  const grouped: Record<string, StandingRow[]> = {};
  for (const row of map.values()) {
    if (!grouped[row.groupId]) grouped[row.groupId] = [];
    grouped[row.groupId].push(row);
  }

  for (const g of Object.keys(grouped)) {
    grouped[g].sort((a, b) => {
      if (b.matchPoints !== a.matchPoints) return b.matchPoints - a.matchPoints;
      const setDiffA = a.setsWon - a.setsLost;
      const setDiffB = b.setsWon - b.setsLost;
      if (setDiffB !== setDiffA) return setDiffB - setDiffA;
      const ptDiffA = a.pointsFor - a.pointsAgainst;
      const ptDiffB = b.pointsFor - b.pointsAgainst;
      if (ptDiffB !== ptDiffA) return ptDiffB - ptDiffA;
      return a.seed - b.seed;
    });
  }

  return grouped;
}

export function computeFinalRoundRobinStandings(
  pairs: Pair[],
  matches: Match[],
  category: Category
): StandingRow[] {
  const finalRrMatches = matches.filter(
    (m) => m.category === category && m.stage === 'final_round_robin'
  );
  if (finalRrMatches.length === 0) return [];

  const pairById = new Map<string, Pair>();
  for (const p of pairs) {
    if (p.category === category) pairById.set(p.id, p);
  }

  const map = new Map<string, StandingRow>();
  const ensureRow = (pairId: string, fallbackName: string, fallbackSkill: number) => {
    if (map.has(pairId)) return;
    const p = pairById.get(pairId);
    map.set(pairId, {
      pairId,
      pairName: p?.name ?? fallbackName,
      groupId: p?.groupId ?? 'CK',
      combinedSkill: p?.combinedSkill ?? fallbackSkill,
      seed: p?.seed ?? 99,
      played: 0,
      won: 0,
      lost: 0,
      setsWon: 0,
      setsLost: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      matchPoints: 0,
    });
  };

  for (const m of finalRrMatches) {
    ensureRow(m.pairAId, m.pairAName, m.pairASkill);
    ensureRow(m.pairBId, m.pairBName, m.pairBSkill);
  }

  const headToHeadWinner = new Map<string, string>();

  for (const m of finalRrMatches) {
    if (m.status !== 'completed') continue;
    const rowA = map.get(m.pairAId);
    const rowB = map.get(m.pairBId);
    if (!rowA || !rowB) continue;

    rowA.played += 1;
    rowB.played += 1;

    rowA.setsWon += m.setsWonA;
    rowA.setsLost += m.setsWonB;
    rowB.setsWon += m.setsWonB;
    rowB.setsLost += m.setsWonA;

    for (const s of m.sets) {
      rowA.pointsFor += s.a;
      rowA.pointsAgainst += s.b;
      rowB.pointsFor += s.b;
      rowB.pointsAgainst += s.a;
    }

    if (m.winnerId === m.pairAId) {
      rowA.won += 1;
      rowA.matchPoints += 2;
      rowB.lost += 1;
      headToHeadWinner.set(`${m.pairAId}|${m.pairBId}`, m.pairAId);
      headToHeadWinner.set(`${m.pairBId}|${m.pairAId}`, m.pairAId);
    } else if (m.winnerId === m.pairBId) {
      rowB.won += 1;
      rowB.matchPoints += 2;
      rowA.lost += 1;
      headToHeadWinner.set(`${m.pairAId}|${m.pairBId}`, m.pairBId);
      headToHeadWinner.set(`${m.pairBId}|${m.pairAId}`, m.pairBId);
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.matchPoints !== a.matchPoints) return b.matchPoints - a.matchPoints;
    const setDiffA = a.setsWon - a.setsLost;
    const setDiffB = b.setsWon - b.setsLost;
    if (setDiffB !== setDiffA) return setDiffB - setDiffA;
    const ptDiffA = a.pointsFor - a.pointsAgainst;
    const ptDiffB = b.pointsFor - b.pointsAgainst;
    if (ptDiffB !== ptDiffA) return ptDiffB - ptDiffA;
    const h2h = headToHeadWinner.get(`${a.pairId}|${b.pairId}`);
    if (h2h === a.pairId) return -1;
    if (h2h === b.pairId) return 1;
    return a.seed - b.seed;
  });
}

export function generateKnockoutMatches(
  state: TournamentState,
  category: Category
): Match[] {
  const standings = computeGroupStandings(state.pairs, state.matches, category);
  const groupKeys = Object.keys(standings).sort();
  if (groupKeys.length === 0) return [];

  const maxOrder = state.matches.reduce((max, m) => Math.max(max, m.order), 0);
  const now = new Date().toISOString();
  const koDate = state.startDate || getDefaultStartDate();
  const created: Match[] = [];

  if (groupKeys.length === 1) {
    const rows = standings[groupKeys[0]];
    if (rows.length < 2) return [];
    const [top1, top2] = rows;
    created.push({
      id: `${category.toLowerCase()}_final_${Date.now().toString(36).slice(-4)}`,
      order: maxOrder + 1,
      category,
      stage: 'final',
      stageLabel: 'Chung kết',
      court: 1,
      scheduledDate: koDate,
      scheduledTime: state.startTime,
      pairAId: top1.pairId,
      pairBId: top2.pairId,
      pairAName: top1.pairName,
      pairBName: top2.pairName,
      pairASkill: top1.combinedSkill,
      pairBSkill: top2.combinedSkill,
      sets: [{ a: 0, b: 0 }],
      setsWonA: 0,
      setsWonB: 0,
      status: 'scheduled',
      winnerId: null,
      updatedAt: now,
    });
  } else if (groupKeys.length === 3) {
    // 3 groups (A, B, C): Cross-playoff rule:
    // Match 1: 1st Group A vs 2nd Group B
    // Match 2: 1st Group B vs 2nd Group C
    // Match 3: 1st Group C vs 2nd Group A
    // The 3 winners automatically advance to a 3-team Final Round-Robin for 1st, 2nd, and 3rd.
    const gA = standings[groupKeys[0]] || [];
    const gB = standings[groupKeys[1]] || [];
    const gC = standings[groupKeys[2]] || [];
    if (gA.length < 2 || gB.length < 2 || gC.length < 2) return [];

    const crossMatchups: Array<{
      label: string;
      pairA: StandingRow;
      pairB: StandingRow;
      court: number;
    }> = [
      { label: 'Loại chéo 1 (1A–2B)', pairA: gA[0], pairB: gB[1], court: 1 },
      { label: 'Loại chéo 2 (1B–2C)', pairA: gB[0], pairB: gC[1], court: Math.min(2, state.courtsCount) },
      { label: 'Loại chéo 3 (1C–2A)', pairA: gC[0], pairB: gA[1], court: Math.min(3, state.courtsCount) },
    ];

    let seq = maxOrder + 1;
    for (const item of crossMatchups) {
      created.push({
        id: `${category.toLowerCase()}_po${seq}_${Date.now().toString(36).slice(-4)}`,
        order: seq,
        category,
        stage: 'playoff',
        stageLabel: item.label,
        groupId: 'LC',
        court: item.court,
        scheduledDate: koDate,
        scheduledTime: state.startTime,
        pairAId: item.pairA.pairId,
        pairBId: item.pairB.pairId,
        pairAName: item.pairA.pairName,
        pairBName: item.pairB.pairName,
        pairASkill: item.pairA.combinedSkill,
        pairBSkill: item.pairB.combinedSkill,
        sets: [{ a: 0, b: 0 }],
        setsWonA: 0,
        setsWonB: 0,
        status: 'scheduled',
        winnerId: null,
        updatedAt: now,
      });
      seq += 1;
    }
  } else {
    let sf1A: StandingRow | undefined;
    let sf1B: StandingRow | undefined;
    let sf2A: StandingRow | undefined;
    let sf2B: StandingRow | undefined;

    if (groupKeys.length >= 4) {
      const gA = standings[groupKeys[0]] || [];
      const gB = standings[groupKeys[1]] || [];
      const gC = standings[groupKeys[2]] || [];
      const gD = standings[groupKeys[3]] || [];
      sf1A = gA[0];
      sf1B = gD[0];
      sf2A = gB[0];
      sf2B = gC[0];
    } else {
      const gA = standings[groupKeys[0]] || [];
      const gB = standings[groupKeys[1]] || [];
      sf1A = gA[0];
      sf1B = gB[1];
      sf2A = gB[0];
      sf2B = gA[1];
    }

    if (sf1A && sf1B && sf2A && sf2B) {
      created.push(
        {
          id: `${category.toLowerCase()}_sf1_${Date.now().toString(36).slice(-4)}`,
          order: maxOrder + 1,
          category,
          stage: 'semi',
          stageLabel: 'Bán kết 1',
          court: 1,
          scheduledDate: koDate,
          scheduledTime: state.startTime,
          pairAId: sf1A.pairId,
          pairBId: sf1B.pairId,
          pairAName: sf1A.pairName,
          pairBName: sf1B.pairName,
          pairASkill: sf1A.combinedSkill,
          pairBSkill: sf1B.combinedSkill,
          sets: [{ a: 0, b: 0 }],
          setsWonA: 0,
          setsWonB: 0,
          status: 'scheduled',
          winnerId: null,
          updatedAt: now,
        },
        {
          id: `${category.toLowerCase()}_sf2_${Date.now().toString(36).slice(-4)}`,
          order: maxOrder + 2,
          category,
          stage: 'semi',
          stageLabel: 'Bán kết 2',
          court: Math.min(2, state.courtsCount),
          scheduledDate: koDate,
          scheduledTime: state.startTime,
          pairAId: sf2A.pairId,
          pairBId: sf2B.pairId,
          pairAName: sf2A.pairName,
          pairBName: sf2B.pairName,
          pairASkill: sf2A.combinedSkill,
          pairBSkill: sf2B.combinedSkill,
          sets: [{ a: 0, b: 0 }],
          setsWonA: 0,
          setsWonB: 0,
          status: 'scheduled',
          winnerId: null,
          updatedAt: now,
        }
      );
    }
  }

  if (created.length === 0) return [];
  const newIds = new Set(created.map((c) => c.id));
  const existingWithoutOldKo = state.matches.filter(
    (m) => !(m.category === category && m.stage !== 'group')
  );
  const arranged = autoArrangeScheduledMatches(
    [...existingWithoutOldKo, ...created],
    state.courtsCount,
    state.startTime,
    state.matchDurationMinutes,
    newIds,
    state.startDate || getDefaultStartDate()
  );
  return arranged.filter((m) => newIds.has(m.id));
}

/**
 * Generates the 3-team Final Round-Robin matches once all 3 cross-playoff matches
 * (1A–2B, 1B–2C, 1C–2A) have completed, so the 3 winning pairs play round-robin
 * to decide 1st (Nhất), 2nd (Nhì), and 3rd (Ba).
 */
export function generateThreeTeamFinalRoundRobin(
  state: TournamentState,
  category: Category
): Match[] {
  const playoffs = state.matches
    .filter((m) => m.category === category && m.stage === 'playoff')
    .sort((a, b) => a.order - b.order);

  if (playoffs.length !== 3 || !playoffs.every((m) => m.status === 'completed' && m.winnerId)) {
    return [];
  }

  const winners = playoffs.map((m) => {
    const winId = m.winnerId!;
    const isA = winId === m.pairAId;
    return {
      pairId: winId,
      pairName: isA ? m.pairAName : m.pairBName,
      skill: isA ? m.pairASkill : m.pairBSkill,
    };
  });

  // Deduplicate safety check
  if (new Set(winners.map((w) => w.pairId)).size !== 3) {
    return [];
  }

  const maxOrder = state.matches.reduce((max, m) => Math.max(max, m.order), 0);
  const now = new Date().toISOString();
  const baseDate = playoffs[playoffs.length - 1]?.scheduledDate || state.startDate || getDefaultStartDate();

  const matchups: Array<[typeof winners[number], typeof winners[number], string]> = [
    [winners[0], winners[1], 'CK vòng tròn 1'],
    [winners[1], winners[2], 'CK vòng tròn 2'],
    [winners[2], winners[0], 'CK vòng tròn 3'],
  ];

  const created: Match[] = matchups.map(([a, b, label], idx) => ({
    id: `${category.toLowerCase()}_frr_${maxOrder + idx + 1}_${Date.now().toString(36).slice(-4)}`,
    order: maxOrder + idx + 1,
    category,
    stage: 'final_round_robin',
    stageLabel: label,
    groupId: 'CK',
    court: 1,
    scheduledDate: baseDate,
    scheduledTime: state.startTime,
    pairAId: a.pairId,
    pairBId: b.pairId,
    pairAName: a.pairName,
    pairBName: b.pairName,
    pairASkill: a.skill,
    pairBSkill: b.skill,
    sets: [{ a: 0, b: 0 }],
    setsWonA: 0,
    setsWonB: 0,
    status: 'scheduled',
    winnerId: null,
    updatedAt: now,
  }));

  const newIds = new Set(created.map((c) => c.id));
  const existingWithoutOldFrr = state.matches.filter(
    (m) => !(m.category === category && m.stage === 'final_round_robin')
  );
  const arranged = autoArrangeScheduledMatches(
    [...existingWithoutOldFrr, ...created],
    state.courtsCount,
    state.startTime,
    state.matchDurationMinutes,
    newIds,
    baseDate
  );

  return arranged.filter((m) => newIds.has(m.id));
}

export function findNextMatchForCourt(
  matches: Match[],
  finishedMatch: Match
): Match | null {
  const scheduled = matches
    .filter((m) => m.status === 'scheduled' && m.id !== finishedMatch.id)
    .sort(compareMatchDateTime);

  const sameCourt = scheduled.find((m) => m.court === finishedMatch.court);
  if (sameCourt) return sameCourt;
  return scheduled[0] ?? null;
}

export function buildNextMatchNotification(nextMatch: Match, previousMatch?: Match): NotificationItem {
  const catLabel = CATEGORY_LABELS[nextMatch.category];
  const dateShort = formatDateShortVi(nextMatch.scheduledDate);
  const whenLabel = dateShort ? `${dateShort} · ${nextMatch.scheduledTime}` : nextMatch.scheduledTime;
  const now = new Date().toISOString();
  return {
    id: `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    type: 'next_match',
    category: nextMatch.category,
    matchId: nextMatch.id,
    court: nextMatch.court,
    title: `Gọi sân tự động · Sân ${nextMatch.court} (${whenLabel})`,
    message: previousMatch
      ? `Trận trước vừa kết thúc. Mời cặp ${nextMatch.pairAName} gặp ${nextMatch.pairBName} (${catLabel} · ${nextMatch.stageLabel}) ra Sân ${nextMatch.court} thi đấu!`
      : `Mời cặp ${nextMatch.pairAName} gặp ${nextMatch.pairBName} (${catLabel} · ${nextMatch.stageLabel}) chuẩn bị ra Sân ${nextMatch.court} lúc ${whenLabel}!`,
    pairNames: [nextMatch.pairAName, nextMatch.pairBName],
    createdAt: now,
  };
}

/**
 * Seeded tournament with 6-level Trình A–F athletes, including cross-gender-eligible
 * players (e.g., weaker male players who can take the Female position in XD / WD,
 * and strong female players who can play MD / Male position in XD).
 */
export function createSeedTournamentState(): TournamentState {
  const now = new Date().toISOString();
  const startDate = getDefaultStartDate();
  const day2Date = addDaysToDate(startDate, 1);
  const startTime = '08:00';
  const matchDurationMinutes = 25;

  const athletes: Athlete[] = [
    // 12 Nam: trải đều từ A đến F (2 nam yếu E/F đánh được vị trí Nữ)
    { id: 'ath_m1', name: 'Minh Tuấn', gender: 'M', tier: 'A', skill: 9.2, categories: ['MD', 'XD'], note: 'Đập cầu tốt' },
    { id: 'ath_m2', name: 'Hoàng Nam', gender: 'M', tier: 'A', skill: 8.8, categories: ['MD', 'XD'], note: 'Điều cầu chắc' },
    { id: 'ath_m3', name: 'Quốc Bảo', gender: 'M', tier: 'B', skill: 8.1, categories: ['MD'] },
    { id: 'ath_m4', name: 'Đức Thịnh', gender: 'M', tier: 'B', skill: 7.7, categories: ['MD', 'XD'] },
    { id: 'ath_m5', name: 'Thanh Tùng', gender: 'M', tier: 'C', skill: 6.9, categories: ['MD', 'XD'] },
    { id: 'ath_m6', name: 'Anh Khoa', gender: 'M', tier: 'C', skill: 6.5, categories: ['MD'] },
    { id: 'ath_m7', name: 'Hữu Phước', gender: 'M', tier: 'D', skill: 5.8, categories: ['MD', 'XD'] },
    { id: 'ath_m8', name: 'Gia Huy', gender: 'M', tier: 'D', skill: 5.3, categories: ['MD', 'XD'] },
    { id: 'ath_m9', name: 'Trung Kiên', gender: 'M', tier: 'E', skill: 4.5, categories: ['MD', 'XD'] },
    { id: 'ath_m10', name: 'Văn Dũng', gender: 'M', tier: 'E', skill: 4.2, categories: ['MD', 'WD', 'XD'], crossGenderEligible: true, note: 'Đánh vị trí Nữ đôi nam nữ' },
    { id: 'ath_m11', name: 'Nhật Minh', gender: 'M', tier: 'F', skill: 3.4, categories: ['MD', 'XD'] },
    { id: 'ath_m12', name: 'Bảo Long', gender: 'M', tier: 'F', skill: 3.1, categories: ['MD', 'WD', 'XD'], crossGenderEligible: true, note: 'Nam đánh được nội dung Nữ' },
    // 8 Nữ: trải đều từ A đến F (1 nữ mạnh đánh được nội dung Nam)
    { id: 'ath_f1', name: 'Thu Hà', gender: 'F', tier: 'A', skill: 8.8, categories: ['WD', 'MD', 'XD'], crossGenderEligible: true, note: 'Bắt lưới nhanh · đánh được nội dung Nam' },
    { id: 'ath_f2', name: 'Khánh Linh', gender: 'F', tier: 'B', skill: 7.9, categories: ['WD', 'XD'] },
    { id: 'ath_f3', name: 'Phương Anh', gender: 'F', tier: 'C', skill: 6.8, categories: ['WD', 'XD'] },
    { id: 'ath_f4', name: 'Ngọc Mai', gender: 'F', tier: 'C', skill: 6.4, categories: ['WD', 'XD'] },
    { id: 'ath_f5', name: 'Thảo Vy', gender: 'F', tier: 'D', skill: 5.6, categories: ['WD', 'XD'] },
    { id: 'ath_f6', name: 'Minh Châu', gender: 'F', tier: 'E', skill: 4.6, categories: ['WD', 'XD'] },
    { id: 'ath_f7', name: 'Quỳnh Như', gender: 'F', tier: 'E', skill: 4.1, categories: ['WD', 'XD'] },
    { id: 'ath_f8', name: 'Lan Anh', gender: 'F', tier: 'F', skill: 3.3, categories: ['WD', 'XD'] },
  ];

  // Pre-draw 8 MD athletes (leaving 4 athletes ready for instant tap-to-draw!)
  const waitingMdIds = new Set(['ath_m3', 'ath_m6', 'ath_m9', 'ath_m12']);
  const mdReadyAthletes = athletes.filter((a) => !waitingMdIds.has(a.id));

  const md = generateCategoryDraw({
    athletes: mdReadyAthletes,
    category: 'MD',
    groupCount: 2,
    courtsCount: 3,
    startDate,
    startTime,
    matchDurationMinutes,
    pairingMode: 'tier_balanced',
    shuffleWithinBand: true,
    startOrder: 1,
  });

  const wd = generateCategoryDraw({
    athletes,
    category: 'WD',
    groupCount: 1,
    courtsCount: 3,
    startDate,
    startTime,
    matchDurationMinutes,
    pairingMode: 'tier_balanced',
    shuffleWithinBand: true,
    startOrder: md.matches.length + 1,
    existingOtherMatches: md.matches,
  });

  // Schedule Đôi Nam Nữ on Day 2 to reflect multi-day tournament schedule
  const xd = generateCategoryDraw({
    athletes,
    category: 'XD',
    groupCount: 2,
    courtsCount: 3,
    startDate: day2Date,
    startTime,
    matchDurationMinutes,
    pairingMode: 'tier_balanced',
    shuffleWithinBand: true,
    startOrder: md.matches.length + wd.matches.length + 1,
    existingOtherMatches: [...md.matches, ...wd.matches],
  });

  const allMatches = [...md.matches, ...wd.matches, ...xd.matches];

  if (allMatches[0]) {
    allMatches[0].sets = [{ a: 21, b: 18 }];
    allMatches[0].setsWonA = 1;
    allMatches[0].setsWonB = 0;
    allMatches[0].status = 'completed';
    allMatches[0].winnerId = allMatches[0].pairAId;
    allMatches[0].completedAt = now;
  }

  if (allMatches[1]) {
    allMatches[1].sets = [{ a: 16, b: 14 }];
    allMatches[1].setsWonA = 0;
    allMatches[1].setsWonB = 0;
    allMatches[1].status = 'live';
  }

  const wdFirstIdx = md.matches.length;
  if (allMatches[wdFirstIdx]) {
    allMatches[wdFirstIdx].sets = [{ a: 18, b: 17 }];
    allMatches[wdFirstIdx].setsWonA = 0;
    allMatches[wdFirstIdx].setsWonB = 0;
    allMatches[wdFirstIdx].status = 'live';
  }

  const xdFirstIdx = md.matches.length + wd.matches.length;
  if (allMatches[xdFirstIdx]) {
    allMatches[xdFirstIdx].sets = [{ a: 21, b: 15 }];
    allMatches[xdFirstIdx].setsWonA = 1;
    allMatches[xdFirstIdx].setsWonB = 0;
    allMatches[xdFirstIdx].status = 'completed';
    allMatches[xdFirstIdx].winnerId = allMatches[xdFirstIdx].pairAId;
    allMatches[xdFirstIdx].completedAt = now;
  }

  const nextScheduled = allMatches.find((m) => m.status === 'scheduled');
  const notifications: NotificationItem[] = [];
  if (nextScheduled) {
    notifications.push(buildNextMatchNotification(nextScheduled, allMatches[0]));
  }
  if (allMatches[0]) {
    notifications.push({
      id: 'notif_seed_1',
      type: 'match_finished',
      category: allMatches[0].category,
      matchId: allMatches[0].id,
      court: allMatches[0].court,
      title: `Kết thúc trận · ${CATEGORY_LABELS[allMatches[0].category]}`,
      message: `${allMatches[0].pairAName} thắng ${allMatches[0].pairBName} với tỉ số 1–0 (21-18).`,
      pairNames: [allMatches[0].pairAName, allMatches[0].pairBName],
      createdAt: now,
    });
  }

  return {
    id: `trn_seed_${Date.now().toString(36)}`,
    tournamentName: 'Giải Cầu Lông Nội Bộ Mở Rộng',
    status: 'active',
    courtsCount: 3,
    bestOf: DEFAULT_QUALIFYING_FORMAT.bestOf,
    qualifyingFormat: { ...DEFAULT_QUALIFYING_FORMAT },
    finalFormat: { ...DEFAULT_FINAL_FORMAT },
    categoryDrawConfig: createDefaultCategoryDrawConfig(),
    startDate,
    startTime,
    matchDurationMinutes,
    athletes,
    pairs: [...md.pairs, ...wd.pairs, ...xd.pairs],
    matches: allMatches,
    notifications,
    createdAt: now,
    updatedAt: now,
  };
}

export function buildTournamentSummary(t: TournamentState): TournamentSummary {
  const champions: Partial<Record<Category, string>> = {};
  const categories: Category[] = ['MD', 'WD', 'XD'];

  for (const cat of categories) {
    const finalMatch = t.matches.find(
      (m) => m.category === cat && m.stage === 'final' && m.status === 'completed' && m.winnerId
    );
    if (finalMatch) {
      champions[cat] =
        finalMatch.winnerId === finalMatch.pairAId ? finalMatch.pairAName : finalMatch.pairBName;
      continue;
    }
    const finalRrMatches = t.matches.filter(
      (m) => m.category === cat && m.stage === 'final_round_robin'
    );
    if (finalRrMatches.length > 0 && finalRrMatches.every((m) => m.status === 'completed')) {
      const rrStandings = computeFinalRoundRobinStandings(t.pairs, t.matches, cat);
      if (rrStandings.length > 0) {
        champions[cat] = rrStandings[0].pairName;
        continue;
      }
    }
    // Fallback when tournament is completed with single-group round-robin only
    if (t.status === 'completed') {
      const catMatches = t.matches.filter((m) => m.category === cat);
      if (catMatches.length > 0 && catMatches.every((m) => m.status === 'completed')) {
        const standings = computeGroupStandings(t.pairs, t.matches, cat);
        const groups = Object.keys(standings).sort();
        if (groups.length === 1 && standings[groups[0]].length > 0) {
          champions[cat] = standings[groups[0]][0].pairName;
        }
      }
    }
  }

  return {
    id: t.id,
    tournamentName: t.tournamentName,
    status: t.status,
    startDate: t.startDate,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    completedAt: t.completedAt,
    athleteCount: t.athletes.length,
    pairCount: t.pairs.length,
    matchCount: t.matches.length,
    completedMatchCount: t.matches.filter((m) => m.status === 'completed').length,
    champions,
  };
}

/**
 * Validates and normalizes an incoming TournamentState payload on the client.
 * Returns null if the payload is malformed (e.g. empty object or non-state response),
 * preventing partial/corrupted objects from overwriting valid app state.
 */
export function normalizeClientTournamentState(raw: unknown): TournamentState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<TournamentState>;
  if (!Array.isArray(obj.athletes)) return null;

  const rawQual = obj.qualifyingFormat as Partial<MatchFormatRule> | undefined;
  const rawFinal = obj.finalFormat as Partial<MatchFormatRule> | undefined;

  const qualifyingFormat: MatchFormatRule = {
    bestOf: isValidBestOf(rawQual?.bestOf)
      ? rawQual.bestOf
      : isValidBestOf(obj.bestOf)
        ? obj.bestOf
        : DEFAULT_QUALIFYING_FORMAT.bestOf,
    pointsPerSet: isValidPointsPerSet(rawQual?.pointsPerSet)
      ? rawQual.pointsPerSet
      : DEFAULT_QUALIFYING_FORMAT.pointsPerSet,
  };

  const finalFormat: MatchFormatRule = {
    bestOf: isValidBestOf(rawFinal?.bestOf)
      ? rawFinal.bestOf
      : DEFAULT_FINAL_FORMAT.bestOf,
    pointsPerSet: isValidPointsPerSet(rawFinal?.pointsPerSet)
      ? rawFinal.pointsPerSet
      : DEFAULT_FINAL_FORMAT.pointsPerSet,
  };

  const nowIso = new Date().toISOString();

  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id : 'trn_active',
    tournamentName:
      typeof obj.tournamentName === 'string' && obj.tournamentName.trim()
        ? obj.tournamentName
        : 'Giải Cầu Lông Nội Bộ Mở Rộng',
    status: obj.status === 'completed' ? 'completed' : 'active',
    courtsCount:
      typeof obj.courtsCount === 'number' && Number.isInteger(obj.courtsCount) && obj.courtsCount >= 1
        ? obj.courtsCount
        : 3,
    bestOf: qualifyingFormat.bestOf,
    qualifyingFormat,
    finalFormat,
    categoryDrawConfig: normalizeCategoryDrawConfig(obj.categoryDrawConfig),
    startDate: isValidDateString(obj.startDate) ? obj.startDate : getDefaultStartDate(),
    startTime: isValidTimeString(obj.startTime) ? obj.startTime : '08:00',
    matchDurationMinutes:
      typeof obj.matchDurationMinutes === 'number' &&
      Number.isInteger(obj.matchDurationMinutes) &&
      obj.matchDurationMinutes >= 10
        ? obj.matchDurationMinutes
        : 25,
    athletes: obj.athletes,
    pairs: Array.isArray(obj.pairs) ? obj.pairs : [],
    matches: Array.isArray(obj.matches) ? obj.matches : [],
    notifications: Array.isArray(obj.notifications) ? obj.notifications : [],
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : nowIso,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : nowIso,
    completedAt: typeof obj.completedAt === 'string' && obj.completedAt ? obj.completedAt : undefined,
  };
}


