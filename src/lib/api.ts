import type {
  Athlete,
  AuthStatus,
  BestOfSets,
  Category,
  Match,
  MatchFormatRule,
  MatchStatus,
  Pair,
  PairingMode,
  SetScore,
  SkillTier,
  TournamentState,
  TournamentSummary,
} from '../types';

export interface SyncStatusResponse {
  updatedAt: string;
  activeTournamentId: string;
  tournamentsCount: number;
  latestNotificationId: string | null;
  syncVersion?: string;
  storageMode: 'file' | 'netlify-blobs';
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (method === 'GET' || method === 'HEAD') {
    if (!headers['Cache-Control']) headers['Cache-Control'] = 'no-cache';
    if (!headers['Pragma']) headers['Pragma'] = 'no-cache';
  }
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers,
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  let data: unknown = null;
  if (rawText.trim().length > 0) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const msg =
      data &&
      typeof data === 'object' &&
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Lỗi máy chủ (${res.status})`;
    throw new ApiError(msg, res.status);
  }

  if (!contentType.includes('application/json') || data === null || typeof data !== 'object') {
    throw new Error('Phản hồi từ máy chủ không đúng định dạng JSON.');
  }

  return data as T;
}

export const api = {
  getSync: () => requestJson<SyncStatusResponse>('/api/sync'),

  getState: () => requestJson<TournamentState>('/api/state'),

  getTournaments: () =>
    requestJson<{
      activeTournamentId: string;
      tournaments: TournamentSummary[];
    }>('/api/tournaments'),

  getTournamentById: (id: string) =>
    requestJson<{ state: TournamentState }>(`/api/tournaments/${encodeURIComponent(id)}`),

  createTournament: (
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
  ) =>
    requestJson<{
      state: TournamentState;
      activeTournamentId: string;
      tournaments: TournamentSummary[];
    }>('/api/tournaments', { method: 'POST', body: JSON.stringify(payload) }, token),

  activateTournament: (id: string, token: string | null) =>
    requestJson<{
      state: TournamentState;
      activeTournamentId: string;
      tournaments: TournamentSummary[];
    }>(`/api/tournaments/${encodeURIComponent(id)}/activate`, { method: 'POST' }, token),

  completeTournament: (id: string, token: string | null) =>
    requestJson<{
      state: TournamentState;
      activeState: TournamentState;
      activeTournamentId: string;
      tournaments: TournamentSummary[];
    }>(`/api/tournaments/${encodeURIComponent(id)}/complete`, { method: 'POST' }, token),

  reopenTournament: (id: string, token: string | null) =>
    requestJson<{
      state: TournamentState;
      activeState: TournamentState;
      activeTournamentId: string;
      tournaments: TournamentSummary[];
    }>(`/api/tournaments/${encodeURIComponent(id)}/reopen`, { method: 'POST' }, token),

  deleteTournament: (id: string, token: string | null) =>
    requestJson<{
      state: TournamentState;
      activeTournamentId: string;
      tournaments: TournamentSummary[];
    }>(`/api/tournaments/${encodeURIComponent(id)}`, { method: 'DELETE' }, token),

  getAuthStatus: (token?: string | null) => requestJson<AuthStatus>('/api/auth/status', {}, token),

  setupAdmin: (password: string) =>
    requestJson<{ token: string }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  loginAdmin: (password: string) =>
    requestJson<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  logout: (token: string | null) =>
    requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token),

  drawForAthlete: (
    category: Category,
    athleteId: string,
    token: string | null,
    allowedPartnerTiers?: SkillTier[],
    preferredGroupCount?: number
  ) => {
    const body: Record<string, unknown> = {};
    if (allowedPartnerTiers && allowedPartnerTiers.length > 0) {
      body.allowedPartnerTiers = allowedPartnerTiers;
    }
    if (
      typeof preferredGroupCount === 'number' &&
      Number.isInteger(preferredGroupCount) &&
      preferredGroupCount >= 1 &&
      preferredGroupCount <= 4
    ) {
      body.preferredGroupCount = preferredGroupCount;
    }
    return requestJson<{
      newPair: Pair;
      createdMatches: Match[];
      state: TournamentState;
    }>(
      `/api/draw/${encodeURIComponent(category)}/athlete/${encodeURIComponent(athleteId)}`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      token
    );
  },

  resetCategoryDraw: (category: Category, token: string | null) =>
    requestJson<{ state: TournamentState }>(
      `/api/draw/${encodeURIComponent(category)}/reset`,
      { method: 'POST' },
      token
    ),

  rebalanceCategoryGroups: (category: Category, groupCount: number, token: string | null) =>
    requestJson<{
      groupLetters: string[];
      groupSummaries: Array<{ groupId: string; pairCount: number; tierSummary: string }>;
      state: TournamentState;
    }>(
      `/api/draw/${encodeURIComponent(category)}/rebalance-groups`,
      { method: 'POST', body: JSON.stringify({ groupCount }) },
      token
    ),

  updateSettings: (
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
  ) =>
    requestJson<TournamentState>(
      '/api/tournament/settings',
      { method: 'PATCH', body: JSON.stringify(payload) },
      token
    ),

  autoArrangeSchedule: (
    payload: {
      startDate?: string;
      startTime?: string;
      matchDurationMinutes?: number;
      courtsCount?: number;
    },
    token: string | null
  ) =>
    requestJson<TournamentState>(
      '/api/schedule/auto-arrange',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  updateMatchSchedule: (
    matchId: string,
    payload: { scheduledDate?: string; scheduledTime?: string; court?: number; order?: number },
    token: string | null
  ) =>
    requestJson<{ match: Match; state: TournamentState }>(
      `/api/matches/${encodeURIComponent(matchId)}/schedule`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      token
    ),

  addPair: (
    payload: { category: Category; player1Id: string; player2Id: string; groupId: string },
    token: string | null
  ) =>
    requestJson<{ pair: Pair; createdMatches: Match[]; state: TournamentState }>(
      '/api/pairs',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  updatePair: (
    pairId: string,
    payload: { player1Id: string; player2Id: string; groupId: string },
    token: string | null
  ) =>
    requestJson<{ pair: Pair; state: TournamentState }>(
      `/api/pairs/${encodeURIComponent(pairId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      token
    ),

  deletePair: (pairId: string, token: string | null) =>
    requestJson<{ state: TournamentState }>(
      `/api/pairs/${encodeURIComponent(pairId)}`,
      { method: 'DELETE' },
      token
    ),

  addAthlete: (payload: Omit<Athlete, 'id'>, token: string | null) =>
    requestJson<{ athlete: Athlete; state: TournamentState }>(
      '/api/athletes',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  importAthletes: (
    payload: { athletes: Array<Omit<Athlete, 'id'>>; mode: 'append' | 'replace' },
    token: string | null
  ) =>
    requestJson<{
      addedCount: number;
      updatedCount: number;
      totalCount: number;
      state: TournamentState;
    }>('/api/athletes/import', { method: 'POST', body: JSON.stringify(payload) }, token),

  updateAthlete: (id: string, payload: Omit<Athlete, 'id'>, token: string | null) =>
    requestJson<{ athlete: Athlete; state: TournamentState }>(
      `/api/athletes/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      token
    ),

  deleteAthlete: (id: string, token: string | null) =>
    requestJson<{ state: TournamentState }>(
      `/api/athletes/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token
    ),

  generateDraw: (
    category: Category,
    payload: {
      groupCount: number;
      pairingMode: PairingMode;
      shuffleWithinBand: boolean;
      allowedTiers?: SkillTier[];
    },
    token: string | null
  ) =>
    requestJson<{
      pairsCreated: number;
      matchesCreated: number;
      unmatchedCount: number;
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
      state: TournamentState;
    }>(
      `/api/draw/${encodeURIComponent(category)}`,
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  generateKnockout: (category: Category, token: string | null) =>
    requestJson<{ created: Match[]; state: TournamentState }>(
      `/api/knockout/${encodeURIComponent(category)}`,
      { method: 'POST' },
      token
    ),

  updateMatchScore: (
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
  ) =>
    requestJson<{
      match: Match;
      notifiedNextMatch: Match | null;
      state: TournamentState;
    }>(
      `/api/matches/${encodeURIComponent(matchId)}/score`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      token
    ),

  callCourt: (matchId: string, token: string | null) =>
    requestJson<{ state: TournamentState }>(
      '/api/notifications/call',
      { method: 'POST', body: JSON.stringify({ matchId }) },
      token
    ),

  synthesizeSpeech: (payload: {
    notificationId?: string;
    text?: string;
    voiceName?: 'Kore' | 'Fenrir';
    type?: 'next_match' | 'match_finished' | 'court_call' | 'draw_complete';
  }) =>
    requestJson<{
      audioBase64: string;
      mimeType: string;
      cached: boolean;
    }>('/api/tts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resetDemo: (token: string | null) =>
    requestJson<TournamentState>('/api/tournament/reset-demo', { method: 'POST' }, token),
};
