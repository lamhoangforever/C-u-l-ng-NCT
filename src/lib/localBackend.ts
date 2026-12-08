import type {
  Athlete,
  AuthStatus,
  BestOfSets,
  Category,
  Match,
  MatchFormatRule,
  MatchStatus,
  NotificationItem,
  Pair,
  PairingMode,
  SetScore,
  SkillTier,
  TournamentState,
  TournamentSummary,
} from '../types';
import { CATEGORY_LABELS } from '../types';
import {
  buildBulkDrawSpeech,
  buildCourtCallSpeech,
  buildMatchResultSpeech,
  buildPairDrawSpeech,
} from './announcements';
import {
  autoArrangeScheduledMatches,
  buildNextMatchNotification,
  buildTournamentSummary,
  canAthletePlayCategory,
  canAthletesFormPair,
  createSeedTournamentState,
  DEFAULT_FINAL_FORMAT,
  DEFAULT_QUALIFYING_FORMAT,
  derivePairingRule,
  evaluateMatchSets,
  findNextMatchForCourt,
  formatDateShortVi,
  formatPairingRuleLabel,
  generateCategoryDraw,
  generateKnockoutMatches,
  getDefaultStartDate,
  getEffectiveMatchFormat,
  isValidBestOf,
  isValidDateString,
  isValidPointsPerSet,
  isValidTimeString,
  normalizeCategoryDrawConfig,
  normalizeClientTournamentState,
  performMemberRandomDraw,
  resolveAthleteTier,
  skillToTier,
} from './tournamentEngine';

const STORAGE_KEY = 'cl_nct_pwa_store_v1';

interface LocalAdminCred {
  salt: string;
  hash: string;
}

interface LocalStoreData {
  activeTournamentId: string;
  tournaments: TournamentState[];
  adminCredential: LocalAdminCred | null;
}

const activeSessionTokens = new Set<string>();

function randomId(prefix: string): string {
  const bytes = new Uint8Array(4);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

async function hashPasswordClient(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback deterministic hash for non-secure contexts
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function loadLocalStore(): LocalStoreData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalStoreData>;
      if (Array.isArray(parsed.tournaments) && parsed.tournaments.length > 0) {
        const normalized = parsed.tournaments
          .map((t) => normalizeClientTournamentState(t))
          .filter((t): t is TournamentState => t !== null);
        if (normalized.length > 0) {
          const activeId =
            typeof parsed.activeTournamentId === 'string' &&
            normalized.some((t) => t.id === parsed.activeTournamentId)
              ? parsed.activeTournamentId
              : normalized[0].id;
          return {
            activeTournamentId: activeId,
            tournaments: normalized,
            adminCredential: parsed.adminCredential ?? null,
          };
        }
      }
    }
  } catch {
    // Ignore corrupted localStorage and seed fresh data
  }
  const seed = createSeedTournamentState();
  const initial: LocalStoreData = {
    activeTournamentId: seed.id,
    tournaments: [seed],
    adminCredential: null,
  };
  saveLocalStore(initial);
  return initial;
}

function saveLocalStore(data: LocalStoreData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function cacheServerStateSnapshot(state: TournamentState): void {
  const normalized = normalizeClientTournamentState(state);
  if (!normalized) return;
  try {
    const store = loadLocalStore();
    const idx = store.tournaments.findIndex((t) => t.id === normalized.id);
    if (idx >= 0) {
      store.tournaments[idx] = normalized;
    } else {
      store.tournaments.unshift(normalized);
    }
    store.activeTournamentId = normalized.id;
    saveLocalStore(store);
  } catch {
    // Ignore cache write errors
  }
}

function getActiveTournament(store: LocalStoreData): TournamentState {
  const found = store.tournaments.find((t) => t.id === store.activeTournamentId);
  if (found) return found;
  if (store.tournaments.length === 0) {
    const seed = createSeedTournamentState();
    store.tournaments = [seed];
    store.activeTournamentId = seed.id;
    return seed;
  }
  store.activeTournamentId = store.tournaments[0].id;
  return store.tournaments[0];
}

function getTournamentsPayload(store: LocalStoreData): {
  activeTournamentId: string;
  tournaments: TournamentSummary[];
} {
  const activeId = store.activeTournamentId;
  const summaries = store.tournaments
    .map((t) => buildTournamentSummary(t))
    .sort((a, b) => {
      if (a.id === activeId) return -1;
      if (b.id === activeId) return 1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  return { activeTournamentId: activeId, tournaments: summaries };
}

function assertAdmin(token: string | null | undefined): void {
  if (!token || !activeSessionTokens.has(token)) {
    throw new Error('Chỉ quản trị viên mới có quyền thực hiện thao tác này.');
  }
}

function pushLocalNotif(state: TournamentState, notif: NotificationItem): void {
  state.notifications = [notif, ...state.notifications].slice(0, 60);
}

function reseedPairs(state: TournamentState, category: Category): void {
  const catPairs = state.pairs
    .filter((p) => p.category === category)
    .sort((a, b) => b.combinedSkill - a.combinedSkill);
  const seedById = new Map<string, number>();
  catPairs.forEach((p, i) => seedById.set(p.id, i + 1));
  state.pairs = state.pairs.map((p) =>
    p.category === category ? { ...p, seed: seedById.get(p.id) ?? p.seed } : p
  );
}

function appendGroupMatchesForPairLocal(state: TournamentState, pair: Pair): Match[] {
  const peers = state.pairs.filter(
    (p) => p.category === pair.category && p.groupId === pair.groupId && p.id !== pair.id
  );
  if (peers.length === 0) return [];

  const now = new Date().toISOString();
  let order = state.matches.reduce((max, m) => Math.max(max, m.order), 0);
  const created: Match[] = [];

  for (const opp of peers) {
    const exists = state.matches.some(
      (m) =>
        m.stage === 'group' &&
        m.category === pair.category &&
        ((m.pairAId === pair.id && m.pairBId === opp.id) ||
          (m.pairAId === opp.id && m.pairBId === pair.id))
    );
    if (exists) continue;
    order += 1;
    created.push({
      id: randomId(`m_${pair.category.toLowerCase()}`),
      category: pair.category,
      stage: 'group',
      stageLabel: `Bảng ${pair.groupId}`,
      groupId: pair.groupId,
      order,
      court: ((order - 1) % state.courtsCount) + 1,
      scheduledDate: state.startDate,
      scheduledTime: state.startTime,
      pairAId: opp.id,
      pairBId: pair.id,
      pairAName: opp.name,
      pairBName: pair.name,
      pairASkill: opp.combinedSkill,
      pairBSkill: pair.combinedSkill,
      sets: [{ a: 0, b: 0 }],
      setsWonA: 0,
      setsWonB: 0,
      status: 'scheduled',
      winnerId: null,
      updatedAt: now,
    });
  }

  if (created.length > 0) {
    const newIdSet = new Set(created.map((m) => m.id));
    state.matches = autoArrangeScheduledMatches(
      [...state.matches, ...created],
      state.courtsCount,
      state.startTime,
      state.matchDurationMinutes,
      newIdSet,
      state.startDate
    );
  }
  return state.matches.filter((m) => created.some((c) => c.id === m.id));
}

function formatSetScoresText(sets: SetScore[]): string {
  return sets
    .filter((s) => s.a > 0 || s.b > 0)
    .map((s) => `${s.a}-${s.b}`)
    .join(', ');
}

export const localBackend = {
  async getState(): Promise<TournamentState> {
    const store = loadLocalStore();
    return getActiveTournament(store);
  },

  async getTournaments(): Promise<{
    activeTournamentId: string;
    tournaments: TournamentSummary[];
  }> {
    const store = loadLocalStore();
    return getTournamentsPayload(store);
  },

  async getTournamentById(id: string): Promise<{ state: TournamentState }> {
    const store = loadLocalStore();
    const found = store.tournaments.find((t) => t.id === id);
    if (!found) throw new Error('Không tìm thấy giải đấu đã lưu.');
    return { state: found };
  },

  async getAuthStatus(token?: string | null): Promise<AuthStatus> {
    const store = loadLocalStore();
    return {
      authenticated: Boolean(token && activeSessionTokens.has(token)),
      needsSetup: !store.adminCredential,
      envConfigured: false,
    };
  },

  async setupAdmin(password: string): Promise<{ token: string }> {
    const store = loadLocalStore();
    if (store.adminCredential) {
      throw new Error('Mật khẩu quản trị viên đã được thiết lập.');
    }
    const clean = password.trim();
    if (clean.length < 4 || clean.length > 128) {
      throw new Error('Mật khẩu quản trị viên cần tối thiểu 4 ký tự.');
    }
    const salt = randomId('salt');
    const hash = await hashPasswordClient(clean, salt);
    store.adminCredential = { salt, hash };
    saveLocalStore(store);
    const token = randomId('local_admin');
    activeSessionTokens.add(token);
    return { token };
  },

  async loginAdmin(password: string): Promise<{ token: string }> {
    const store = loadLocalStore();
    if (!store.adminCredential) {
      throw new Error('Chưa thiết lập mật khẩu quản trị viên lần đầu.');
    }
    const hash = await hashPasswordClient(password.trim(), store.adminCredential.salt);
    if (hash !== store.adminCredential.hash) {
      throw new Error('Mật khẩu quản trị viên không đúng.');
    }
    const token = randomId('local_admin');
    activeSessionTokens.add(token);
    return { token };
  },

  async logout(token: string | null): Promise<{ ok: boolean }> {
    if (token) activeSessionTokens.delete(token);
    return { ok: true };
  },

  async createTournament(
    payload: {
      tournamentName: string;
      startDate?: string;
      startTime?: string;
      courtsCount?: number;
      matchDurationMinutes?: number;
      qualifyingFormat?: MatchFormatRule;
      finalFormat?: MatchFormatRule;
      completePrevious?: boolean;
      sourceTournamentId?: string;
      athletes?: Array<Omit<Athlete, 'id'> & { id?: string }>;
    },
    token: string | null
  ) {
    assertAdmin(token);
    const store = loadLocalStore();
    const active = getActiveTournament(store);
    const name = payload.tournamentName.trim();
    if (name.length < 2 || name.length > 80) {
      throw new Error('Tên giải đấu mới cần từ 2 đến 80 ký tự.');
    }
    const now = new Date().toISOString();
    const source =
      (payload.sourceTournamentId
        ? store.tournaments.find((t) => t.id === payload.sourceTournamentId)
        : undefined) ?? active;

    const nextAthletes: Athlete[] = Array.isArray(payload.athletes)
      ? payload.athletes.map((a, idx) => ({
          ...a,
          id: a.id?.trim() || `${randomId('ath')}_${idx}`,
          tier: resolveAthleteTier(a),
          crossGenderEligible: Boolean(a.crossGenderEligible),
          categories: [...a.categories],
        }))
      : source.athletes.map((a) => ({ ...a, categories: [...a.categories] }));

    if (payload.completePrevious !== false && active.status !== 'completed') {
      active.status = 'completed';
      active.completedAt = now;
      active.updatedAt = now;
    }

    const qualFmt = payload.qualifyingFormat ?? active.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
    const finalFmt = payload.finalFormat ?? active.finalFormat ?? DEFAULT_FINAL_FORMAT;

    const created: TournamentState = {
      id: randomId('trn'),
      status: 'active',
      createdAt: now,
      updatedAt: now,
      tournamentName: name,
      courtsCount: payload.courtsCount ?? active.courtsCount ?? 3,
      bestOf: qualFmt.bestOf,
      qualifyingFormat: { ...qualFmt },
      finalFormat: { ...finalFmt },
      categoryDrawConfig: normalizeCategoryDrawConfig(source.categoryDrawConfig),
      startDate:
        payload.startDate && isValidDateString(payload.startDate)
          ? payload.startDate
          : getDefaultStartDate(),
      startTime:
        payload.startTime && isValidTimeString(payload.startTime)
          ? payload.startTime
          : active.startTime || '08:00',
      matchDurationMinutes: payload.matchDurationMinutes ?? active.matchDurationMinutes ?? 25,
      athletes: nextAthletes,
      pairs: [],
      matches: [],
      notifications: [
        {
          id: randomId('notif'),
          type: 'draw_complete',
          title: 'Khởi tạo giải đấu mới',
          message: `Giải "${name}" đã bắt đầu với ${nextAthletes.length} vận động viên. Mời bốc thăm chia cặp thi đấu!`,
          createdAt: now,
        },
      ],
    };

    store.tournaments.unshift(created);
    store.activeTournamentId = created.id;
    saveLocalStore(store);
    return { state: created, ...getTournamentsPayload(store) };
  },

  async activateTournament(id: string, token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const target = store.tournaments.find((t) => t.id === id);
    if (!target) throw new Error('Không tìm thấy giải đấu cần chuyển.');
    store.activeTournamentId = target.id;
    saveLocalStore(store);
    return { state: target, ...getTournamentsPayload(store) };
  },

  async completeTournament(id: string, token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const target = store.tournaments.find((t) => t.id === id);
    if (!target) throw new Error('Không tìm thấy giải đấu.');
    const now = new Date().toISOString();
    target.status = 'completed';
    target.completedAt = now;
    target.updatedAt = now;
    saveLocalStore(store);
    return {
      state: target,
      activeState: getActiveTournament(store),
      ...getTournamentsPayload(store),
    };
  },

  async reopenTournament(id: string, token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const target = store.tournaments.find((t) => t.id === id);
    if (!target) throw new Error('Không tìm thấy giải đấu.');
    target.status = 'active';
    target.completedAt = undefined;
    target.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return {
      state: target,
      activeState: getActiveTournament(store),
      ...getTournamentsPayload(store),
    };
  },

  async deleteTournament(id: string, token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const idx = store.tournaments.findIndex((t) => t.id === id);
    if (idx === -1) throw new Error('Không tìm thấy giải đấu cần xóa.');
    if (store.tournaments.length <= 1) {
      throw new Error('Cần giữ lại ít nhất 1 giải đấu trong hệ thống.');
    }
    store.tournaments.splice(idx, 1);
    if (store.activeTournamentId === id) {
      store.activeTournamentId = store.tournaments[0].id;
    }
    saveLocalStore(store);
    return { state: getActiveTournament(store), ...getTournamentsPayload(store) };
  },

  async drawForAthlete(
    category: Category,
    athleteId: string,
    token: string | null,
    allowedPartnerTiers?: SkillTier[]
  ) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    const athlete = state.athletes.find((a) => a.id === athleteId);
    const configuredTiers = athlete
      ? state.categoryDrawConfig?.[category]?.tierPartnerMap?.[resolveAthleteTier(athlete)]
      : undefined;
    const result = performMemberRandomDraw({
      state,
      athleteId,
      category,
      allowedPartnerTiers:
        allowedPartnerTiers && allowedPartnerTiers.length > 0
          ? allowedPartnerTiers
          : configuredTiers,
    });
    if (result.error || !result.newPair || !result.updatedPairs || !result.updatedMatches) {
      throw new Error(result.error ?? 'Không thể bốc thăm lúc này.');
    }
    state.pairs = result.updatedPairs;
    state.matches = result.updatedMatches;
    const ruleText = formatPairingRuleLabel(result.newPair);
    pushLocalNotif(state, {
      id: randomId('notif'),
      type: 'draw_complete',
      category,
      title: `Kết quả bốc thăm · ${CATEGORY_LABELS[category]}`,
      message: `${result.newPair.playerNames[0]} [Trình ${result.newPair.playerTiers[0]}] ghép cặp cùng ${result.newPair.playerNames[1]} [Trình ${result.newPair.playerTiers[1]}] (${ruleText} · Bảng ${result.newPair.groupId}).`,
      speechText: buildPairDrawSpeech(result.newPair),
      pairNames: [result.newPair.name, `Bảng ${result.newPair.groupId}`],
      createdAt: new Date().toISOString(),
    });
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return {
      newPair: result.newPair,
      createdMatches: result.createdMatches ?? [],
      state,
    };
  },

  async resetCategoryDraw(category: Category, token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    state.pairs = state.pairs.filter((p) => p.category !== category);
    state.matches = state.matches.filter((m) => m.category !== category);
    pushLocalNotif(state, {
      id: randomId('notif'),
      type: 'draw_complete',
      category,
      title: `Mở phiên bốc thăm · ${CATEGORY_LABELS[category]}`,
      message: `Quản trị viên đã mở phiên bốc thăm mới cho nội dung ${CATEGORY_LABELS[category]}.`,
      createdAt: new Date().toISOString(),
    });
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return { state };
  },

  async updateSettings(
    payload: Partial<
      Pick<
        TournamentState,
        | 'tournamentName'
        | 'courtsCount'
        | 'bestOf'
        | 'qualifyingFormat'
        | 'finalFormat'
        | 'categoryDrawConfig'
        | 'startDate'
        | 'startTime'
        | 'matchDurationMinutes'
      >
    >,
    token: string | null
  ) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    if (typeof payload.tournamentName === 'string' && payload.tournamentName.trim().length >= 2) {
      state.tournamentName = payload.tournamentName.trim();
    }
    if (typeof payload.courtsCount === 'number' && payload.courtsCount >= 1 && payload.courtsCount <= 12) {
      state.courtsCount = payload.courtsCount;
    }
    if (payload.qualifyingFormat) {
      state.qualifyingFormat = {
        bestOf: isValidBestOf(payload.qualifyingFormat.bestOf)
          ? payload.qualifyingFormat.bestOf
          : state.qualifyingFormat.bestOf,
        pointsPerSet: isValidPointsPerSet(payload.qualifyingFormat.pointsPerSet)
          ? payload.qualifyingFormat.pointsPerSet
          : state.qualifyingFormat.pointsPerSet,
      };
      state.bestOf = state.qualifyingFormat.bestOf;
    }
    if (payload.finalFormat) {
      state.finalFormat = {
        bestOf: isValidBestOf(payload.finalFormat.bestOf)
          ? payload.finalFormat.bestOf
          : state.finalFormat.bestOf,
        pointsPerSet: isValidPointsPerSet(payload.finalFormat.pointsPerSet)
          ? payload.finalFormat.pointsPerSet
          : state.finalFormat.pointsPerSet,
      };
    }
    if (isValidDateString(payload.startDate)) state.startDate = payload.startDate;
    if (isValidTimeString(payload.startTime)) state.startTime = payload.startTime;
    if (
      typeof payload.matchDurationMinutes === 'number' &&
      payload.matchDurationMinutes >= 10 &&
      payload.matchDurationMinutes <= 90
    ) {
      state.matchDurationMinutes = payload.matchDurationMinutes;
    }
    if (payload.categoryDrawConfig) {
      state.categoryDrawConfig = normalizeCategoryDrawConfig(payload.categoryDrawConfig);
    }
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return state;
  },

  async autoArrangeSchedule(
    payload: {
      startDate?: string;
      startTime?: string;
      matchDurationMinutes?: number;
      courtsCount?: number;
    },
    token: string | null
  ) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    if (isValidDateString(payload.startDate)) state.startDate = payload.startDate;
    if (isValidTimeString(payload.startTime)) state.startTime = payload.startTime;
    if (payload.matchDurationMinutes) state.matchDurationMinutes = payload.matchDurationMinutes;
    if (payload.courtsCount) state.courtsCount = payload.courtsCount;
    state.matches = autoArrangeScheduledMatches(
      state.matches,
      state.courtsCount,
      state.startTime,
      state.matchDurationMinutes,
      undefined,
      state.startDate
    );
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return state;
  },

  async updateMatchSchedule(
    matchId: string,
    payload: { scheduledDate?: string; scheduledTime?: string; court?: number; order?: number },
    token: string | null
  ) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    const idx = state.matches.findIndex((m) => m.id === matchId);
    if (idx === -1) throw new Error('Không tìm thấy trận đấu.');
    const updated: Match = {
      ...state.matches[idx],
      scheduledDate:
        payload.scheduledDate && isValidDateString(payload.scheduledDate)
          ? payload.scheduledDate
          : state.matches[idx].scheduledDate,
      scheduledTime:
        payload.scheduledTime && isValidTimeString(payload.scheduledTime)
          ? payload.scheduledTime
          : state.matches[idx].scheduledTime,
      court: payload.court ?? state.matches[idx].court,
      order: payload.order ?? state.matches[idx].order,
      updatedAt: new Date().toISOString(),
    };
    state.matches[idx] = updated;
    state.updatedAt = updated.updatedAt;
    saveLocalStore(store);
    return { match: updated, state };
  },

  async addPair(
    payload: { category: Category; player1Id: string; player2Id: string; groupId: string },
    token: string | null
  ) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    const p1 = state.athletes.find((a) => a.id === payload.player1Id);
    const p2 = state.athletes.find((a) => a.id === payload.player2Id);
    if (!p1 || !p2 || p1.id === p2.id) {
      throw new Error('Vui lòng chọn 2 vận động viên khác nhau.');
    }
    if (!canAthletesFormPair(p1, p2, payload.category)) {
      throw new Error('Hai vận động viên không đáp ứng điều kiện ghép cặp cho nội dung này.');
    }
    const alreadyPaired = state.pairs.some(
      (p) =>
        p.category === payload.category &&
        (p.playerIds.includes(p1.id) || p.playerIds.includes(p2.id))
    );
    if (alreadyPaired) {
      throw new Error('Một trong hai vận động viên đã có cặp ở nội dung này.');
    }
    const t1 = resolveAthleteTier(p1);
    const t2 = resolveAthleteTier(p2);
    const now = new Date().toISOString();
    const newPair: Pair = {
      id: randomId(`${payload.category.toLowerCase()}_p`),
      category: payload.category,
      name: `${p1.name} / ${p2.name}`,
      playerIds: [p1.id, p2.id],
      playerNames: [p1.name, p2.name],
      playerSkills: [p1.skill, p2.skill],
      playerTiers: [t1, t2],
      pairingRule: derivePairingRule(t1, t2),
      combinedSkill: Math.round(((p1.skill + p2.skill) / 2) * 10) / 10,
      seed: state.pairs.filter((p) => p.category === payload.category).length + 1,
      groupId: payload.groupId.trim().toUpperCase() || 'A',
      drawnAt: now,
    };
    state.pairs.push(newPair);
    reseedPairs(state, payload.category);
    const createdMatches = appendGroupMatchesForPairLocal(state, newPair);
    pushLocalNotif(state, {
      id: randomId('notif'),
      type: 'draw_complete',
      category: payload.category,
      title: `Bổ sung cặp đấu · ${CATEGORY_LABELS[payload.category]}`,
      message: `${p1.name} [Trình ${t1}] ghép cặp cùng ${p2.name} [Trình ${t2}] (Bảng ${newPair.groupId}).`,
      speechText: buildPairDrawSpeech(newPair),
      pairNames: [newPair.name, `Bảng ${newPair.groupId}`],
      createdAt: now,
    });
    state.updatedAt = now;
    saveLocalStore(store);
    return { pair: newPair, createdMatches, state };
  },

  async updatePair(
    pairId: string,
    payload: { player1Id: string; player2Id: string; groupId: string },
    token: string | null
  ) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    const idx = state.pairs.findIndex((p) => p.id === pairId);
    if (idx === -1) throw new Error('Không tìm thấy cặp thi đấu.');
    const existing = state.pairs[idx];
    const p1 = state.athletes.find((a) => a.id === payload.player1Id);
    const p2 = state.athletes.find((a) => a.id === payload.player2Id);
    if (!p1 || !p2 || p1.id === p2.id) {
      throw new Error('Vui lòng chọn 2 vận động viên khác nhau.');
    }
    if (!canAthletesFormPair(p1, p2, existing.category)) {
      throw new Error('Hai vận động viên không phù hợp với nội dung này.');
    }
    const t1 = resolveAthleteTier(p1);
    const t2 = resolveAthleteTier(p2);
    const nextGroup = payload.groupId.trim().toUpperCase() || existing.groupId;
    const groupChanged = nextGroup !== existing.groupId;
    const updated: Pair = {
      ...existing,
      name: `${p1.name} / ${p2.name}`,
      playerIds: [p1.id, p2.id],
      playerNames: [p1.name, p2.name],
      playerSkills: [p1.skill, p2.skill],
      playerTiers: [t1, t2],
      pairingRule: derivePairingRule(t1, t2),
      combinedSkill: Math.round(((p1.skill + p2.skill) / 2) * 10) / 10,
      groupId: nextGroup,
    };
    state.pairs[idx] = updated;
    reseedPairs(state, existing.category);
    state.matches = state.matches
      .filter(
        (m) =>
          !(
            groupChanged &&
            m.stage === 'group' &&
            m.status === 'scheduled' &&
            (m.pairAId === pairId || m.pairBId === pairId)
          )
      )
      .map((m) => {
        if (m.pairAId === pairId) return { ...m, pairAName: updated.name, pairASkill: updated.combinedSkill };
        if (m.pairBId === pairId) return { ...m, pairBName: updated.name, pairBSkill: updated.combinedSkill };
        return m;
      });
    if (groupChanged) {
      appendGroupMatchesForPairLocal(state, updated);
    }
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return { pair: updated, state };
  },

  async deletePair(pairId: string, token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    const existing = state.pairs.find((p) => p.id === pairId);
    if (!existing) throw new Error('Không tìm thấy cặp thi đấu.');
    state.pairs = state.pairs.filter((p) => p.id !== pairId);
    state.matches = state.matches.filter(
      (m) => !(m.status === 'scheduled' && (m.pairAId === pairId || m.pairBId === pairId))
    );
    reseedPairs(state, existing.category);
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return { state };
  },

  async addAthlete(payload: Omit<Athlete, 'id'>, token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    const categories = payload.categories.filter((c) => canAthletePlayCategory(payload, c));
    if (categories.length === 0) {
      throw new Error('Nội dung thi đấu không phù hợp với giới tính của VĐV.');
    }
    const athlete: Athlete = {
      ...payload,
      id: randomId('ath'),
      tier: payload.tier ?? skillToTier(payload.skill),
      categories,
      crossGenderEligible: Boolean(payload.crossGenderEligible),
    };
    state.athletes.push(athlete);
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return { athlete, state };
  },

  async importAthletes(
    payload: { athletes: Array<Omit<Athlete, 'id'>>; mode: 'append' | 'replace' },
    token: string | null
  ) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    let addedCount = 0;
    let updatedCount = 0;

    if (payload.mode === 'replace') {
      const seen = new Set<string>();
      const next: Athlete[] = [];
      for (const item of payload.athletes) {
        const key = item.name.trim().toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({
          ...item,
          id: randomId('ath'),
          tier: resolveAthleteTier(item),
          crossGenderEligible: Boolean(item.crossGenderEligible),
        });
      }
      addedCount = next.length;
      state.athletes = next;
      state.pairs = [];
      state.matches = [];
    } else {
      const existingByName = new Map(
        state.athletes.map((a, idx) => [a.name.trim().toLowerCase(), idx])
      );
      for (const item of payload.athletes) {
        const key = item.name.trim().toLowerCase();
        const existingIdx = existingByName.get(key);
        if (existingIdx !== undefined) {
          state.athletes[existingIdx] = {
            ...item,
            id: state.athletes[existingIdx].id,
            tier: resolveAthleteTier(item),
            crossGenderEligible: Boolean(item.crossGenderEligible),
          };
          updatedCount += 1;
        } else {
          const created: Athlete = {
            ...item,
            id: randomId('ath'),
            tier: resolveAthleteTier(item),
            crossGenderEligible: Boolean(item.crossGenderEligible),
          };
          existingByName.set(key, state.athletes.length);
          state.athletes.push(created);
          addedCount += 1;
        }
      }
    }
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return { addedCount, updatedCount, totalCount: state.athletes.length, state };
  },

  async updateAthlete(id: string, payload: Omit<Athlete, 'id'>, token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    const idx = state.athletes.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error('Không tìm thấy vận động viên.');
    const updated: Athlete = {
      ...payload,
      id,
      tier: resolveAthleteTier(payload),
      crossGenderEligible: Boolean(payload.crossGenderEligible),
    };
    state.athletes[idx] = updated;
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return { athlete: updated, state };
  },

  async deleteAthlete(id: string, token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    state.athletes = state.athletes.filter((a) => a.id !== id);
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return { state };
  },

  async generateDraw(
    category: Category,
    payload: {
      groupCount: number;
      pairingMode: PairingMode;
      shuffleWithinBand: boolean;
      allowedTiers?: SkillTier[];
    },
    token: string | null
  ) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    const otherPairs = state.pairs.filter((p) => p.category !== category);
    const otherMatches = state.matches.filter((m) => m.category !== category);
    const maxOrder = otherMatches.reduce((max, m) => Math.max(max, m.order), 0);
    const allowedTiers =
      payload.allowedTiers ?? state.categoryDrawConfig?.[category]?.allowedTiers;

    const result = generateCategoryDraw({
      athletes: state.athletes,
      category,
      groupCount: payload.groupCount,
      courtsCount: state.courtsCount,
      startDate: state.startDate,
      startTime: state.startTime,
      matchDurationMinutes: state.matchDurationMinutes,
      pairingMode: payload.pairingMode,
      allowedTiers,
      shuffleWithinBand: payload.shuffleWithinBand,
      startOrder: maxOrder + 1,
      existingOtherMatches: otherMatches,
    });
    if (result.pairs.length < 2) {
      throw new Error(
        `Cần ít nhất 2 cặp VĐV đủ điều kiện trong các trình đã chọn để bốc thăm nội dung ${CATEGORY_LABELS[category]}.`
      );
    }
    state.pairs = [...otherPairs, ...result.pairs];
    state.matches = [...otherMatches, ...result.matches];
    pushLocalNotif(state, {
      id: randomId('notif'),
      type: 'draw_complete',
      category,
      title: `Kết quả bốc thăm · ${CATEGORY_LABELS[category]}`,
      message: result.pairs
        .map((p) => `${p.playerNames[0]} + ${p.playerNames[1]} (Bảng ${p.groupId})`)
        .join(' · '),
      speechText: buildBulkDrawSpeech(category, result.pairs),
      createdAt: new Date().toISOString(),
    });
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return {
      pairsCreated: result.pairs.length,
      matchesCreated: result.matches.length,
      unmatchedCount: result.unmatched.length,
      drawnPairs: result.pairs,
      balanceSummary: result.balanceSummary,
      state,
    };
  },

  async generateKnockout(category: Category, token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    const created = generateKnockoutMatches(state, category);
    if (created.length === 0) {
      throw new Error('Chưa đủ bảng đấu hoặc cặp đấu để tạo vòng loại trực tiếp.');
    }
    state.matches = [
      ...state.matches.filter((m) => !(m.category === category && m.stage !== 'group')),
      ...created,
    ];
    pushLocalNotif(state, {
      id: randomId('notif'),
      type: 'next_match',
      category,
      court: created[0].court,
      matchId: created[0].id,
      title: `Vòng loại trực tiếp · ${CATEGORY_LABELS[category]}`,
      message: `Đã xếp lịch ${created.map((c) => `${c.stageLabel} (${c.scheduledTime} · Sân ${c.court}): ${c.pairAName} vs ${c.pairBName}`).join(' · ')}.`,
      speechText: buildCourtCallSpeech(created[0]),
      createdAt: new Date().toISOString(),
    });
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return { created, state };
  },

  async updateMatchScore(
    matchId: string,
    payload: {
      sets: SetScore[];
      court?: number;
      scheduledTime?: string;
      status?: MatchStatus;
      winnerId?: string | null;
      bestOf?: BestOfSets | null;
      pointsPerSet?: number | null;
    },
    token: string | null
  ) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    const idx = state.matches.findIndex((m) => m.id === matchId);
    if (idx === -1) throw new Error('Không tìm thấy trận đấu.');
    const match = state.matches[idx];
    const matchBestOf =
      payload.bestOf === null
        ? undefined
        : payload.bestOf !== undefined
          ? payload.bestOf
          : match.bestOf;
    const matchPointsPerSet =
      payload.pointsPerSet === null
        ? undefined
        : payload.pointsPerSet !== undefined
          ? payload.pointsPerSet
          : match.pointsPerSet;

    const effective = getEffectiveMatchFormat(
      { stage: match.stage, bestOf: matchBestOf, pointsPerSet: matchPointsPerSet },
      state
    );
    const evaluated = evaluateMatchSets(
      payload.sets,
      effective.bestOf,
      match.pairAId,
      match.pairBId,
      effective.pointsPerSet
    );

    const nextStatus: MatchStatus =
      payload.status ?? (evaluated.winnerId ? 'completed' : match.status === 'scheduled' ? 'live' : match.status);
    const nextWinner =
      nextStatus === 'completed' ? payload.winnerId ?? evaluated.winnerId : null;
    const now = new Date().toISOString();
    const updated: Match = {
      ...match,
      court: payload.court ?? match.court,
      scheduledTime: payload.scheduledTime ?? match.scheduledTime,
      bestOf: matchBestOf,
      pointsPerSet: matchPointsPerSet,
      sets: payload.sets,
      setsWonA: evaluated.setsWonA,
      setsWonB: evaluated.setsWonB,
      status: nextStatus,
      winnerId: nextWinner,
      updatedAt: now,
    };
    const wasCompleted = match.status === 'completed';
    state.matches[idx] = updated;

    let notifiedNextMatch: Match | null = null;
    if (nextStatus === 'completed' && !wasCompleted) {
      const winnerName = nextWinner === updated.pairAId ? updated.pairAName : updated.pairBName;
      const loserName = nextWinner === updated.pairAId ? updated.pairBName : updated.pairAName;
      pushLocalNotif(state, {
        id: randomId('notif'),
        type: 'match_finished',
        category: updated.category,
        matchId: updated.id,
        court: updated.court,
        title: `Kết thúc trận · Sân ${updated.court} (${CATEGORY_LABELS[updated.category]})`,
        message: `${winnerName} thắng ${loserName} với tỉ số ${updated.setsWonA}–${updated.setsWonB} (${formatSetScoresText(updated.sets)}).`,
        speechText: buildMatchResultSpeech(updated),
        pairNames: [updated.pairAName, updated.pairBName],
        createdAt: now,
      });

      // Auto-create final if both semifinals finished
      if (updated.stage === 'semi') {
        const semis = state.matches
          .filter((m) => m.category === updated.category && m.stage === 'semi')
          .sort((a, b) => a.order - b.order);
        const hasFinal = state.matches.some(
          (m) => m.category === updated.category && m.stage === 'final'
        );
        if (semis.length === 2 && semis.every((s) => s.status === 'completed' && s.winnerId) && !hasFinal) {
          const [s1, s2] = semis;
          const p1Id = s1.winnerId!;
          const p2Id = s2.winnerId!;
          const rawFinal: Match = {
            id: randomId(`m_${updated.category.toLowerCase()}_final`),
            category: updated.category,
            stage: 'final',
            stageLabel: 'Chung kết',
            order: state.matches.reduce((m, x) => Math.max(m, x.order), 0) + 1,
            court: 1,
            scheduledDate: updated.scheduledDate || state.startDate,
            scheduledTime: state.startTime,
            pairAId: p1Id,
            pairBId: p2Id,
            pairAName: p1Id === s1.pairAId ? s1.pairAName : s1.pairBName,
            pairBName: p2Id === s2.pairAId ? s2.pairAName : s2.pairBName,
            pairASkill: p1Id === s1.pairAId ? s1.pairASkill : s1.pairBSkill,
            pairBSkill: p2Id === s2.pairAId ? s2.pairASkill : s2.pairBSkill,
            sets: [{ a: 0, b: 0 }],
            setsWonA: 0,
            setsWonB: 0,
            status: 'scheduled',
            winnerId: null,
            updatedAt: now,
          };
          state.matches = autoArrangeScheduledMatches(
            [...state.matches, rawFinal],
            state.courtsCount,
            state.startTime,
            state.matchDurationMinutes,
            new Set([rawFinal.id]),
            state.startDate
          );
        }
      }

      notifiedNextMatch = findNextMatchForCourt(state.matches, updated);
      if (notifiedNextMatch) {
        const nextNotif = buildNextMatchNotification(notifiedNextMatch, updated);
        pushLocalNotif(state, {
          ...nextNotif,
          speechText: buildCourtCallSpeech(notifiedNextMatch, updated),
        });
      }
    }

    state.updatedAt = now;
    saveLocalStore(store);
    return { match: updated, notifiedNextMatch, state };
  },

  async callCourt(matchId: string, token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const state = getActiveTournament(store);
    const match = state.matches.find((m) => m.id === matchId);
    if (!match) throw new Error('Không tìm thấy trận đấu để gọi sân.');
    const dateShort = formatDateShortVi(match.scheduledDate);
    const whenText = dateShort ? `${dateShort} · ${match.scheduledTime}` : match.scheduledTime;
    pushLocalNotif(state, {
      id: randomId('notif'),
      type: 'court_call',
      category: match.category,
      matchId: match.id,
      court: match.court,
      title: `Thông báo gọi sân · Sân ${match.court} (${whenText})`,
      message: `Mời cặp ${match.pairAName} gặp ${match.pairBName} (${CATEGORY_LABELS[match.category]} · ${match.stageLabel}) khẩn trương vào Sân ${match.court}!`,
      speechText: buildCourtCallSpeech(match),
      pairNames: [match.pairAName, match.pairBName],
      createdAt: new Date().toISOString(),
    });
    state.updatedAt = new Date().toISOString();
    saveLocalStore(store);
    return { state };
  },

  async resetDemo(token: string | null) {
    assertAdmin(token);
    const store = loadLocalStore();
    const active = getActiveTournament(store);
    const fresh = createSeedTournamentState();
    fresh.id = active.id;
    const idx = store.tournaments.findIndex((t) => t.id === active.id);
    if (idx >= 0) store.tournaments[idx] = fresh;
    else store.tournaments.unshift(fresh);
    saveLocalStore(store);
    return fresh;
  },
};
