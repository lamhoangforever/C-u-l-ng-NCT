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
import { cacheServerStateSnapshot, localBackend } from './localBackend';

type BackendMode = 'unknown' | 'server' | 'local';
let backendMode: BackendMode = 'unknown';

export function isStaticPwaMode(): boolean {
  return backendMode === 'local';
}

class BackendUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackendUnavailableError';
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  let res: Response;
  try {
    const headers: Record<string, string> = {
      ...(options.headers as Record<string, string> | undefined),
    };
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    res = await fetch(url, { ...options, headers });
  } catch {
    throw new BackendUnavailableError('Không thể kết nối máy chủ API.');
  }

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

  // On static hosts (like Netlify), /api/* returns HTML (index.html) or 404 without JSON
  if (!contentType.includes('application/json') && (data === null || res.status === 404)) {
    throw new BackendUnavailableError('Chế độ ứng dụng tĩnh (Netlify / Offline).');
  }

  if (!res.ok) {
    const msg =
      data &&
      typeof data === 'object' &&
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Lỗi máy chủ (${res.status})`;
    throw new Error(msg);
  }
  if (data === null || typeof data !== 'object') {
    throw new BackendUnavailableError('Phản hồi từ máy chủ không hợp lệ.');
  }
  backendMode = 'server';
  return data as T;
}

async function withFallback<T>(
  serverCall: () => Promise<T>,
  localCall: () => Promise<T>
): Promise<T> {
  if (backendMode === 'local') {
    return localCall();
  }
  try {
    return await serverCall();
  } catch (err) {
    if (err instanceof BackendUnavailableError) {
      backendMode = 'local';
      return localCall();
    }
    throw err;
  }
}

export const api = {
  getState: () =>
    withFallback(
      async () => {
        const state = await requestJson<TournamentState>('/api/state');
        cacheServerStateSnapshot(state);
        return state;
      },
      () => localBackend.getState()
    ),

  getTournaments: () =>
    withFallback(
      () =>
        requestJson<{
          activeTournamentId: string;
          tournaments: TournamentSummary[];
        }>('/api/tournaments'),
      () => localBackend.getTournaments()
    ),

  getTournamentById: (id: string) =>
    withFallback(
      () => requestJson<{ state: TournamentState }>(`/api/tournaments/${encodeURIComponent(id)}`),
      () => localBackend.getTournamentById(id)
    ),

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
    withFallback(
      () =>
        requestJson<{
          state: TournamentState;
          activeTournamentId: string;
          tournaments: TournamentSummary[];
        }>('/api/tournaments', { method: 'POST', body: JSON.stringify(payload) }, token),
      () => localBackend.createTournament(payload, token)
    ),

  activateTournament: (id: string, token: string | null) =>
    withFallback(
      () =>
        requestJson<{
          state: TournamentState;
          activeTournamentId: string;
          tournaments: TournamentSummary[];
        }>(`/api/tournaments/${encodeURIComponent(id)}/activate`, { method: 'POST' }, token),
      () => localBackend.activateTournament(id, token)
    ),

  completeTournament: (id: string, token: string | null) =>
    withFallback(
      () =>
        requestJson<{
          state: TournamentState;
          activeState: TournamentState;
          activeTournamentId: string;
          tournaments: TournamentSummary[];
        }>(`/api/tournaments/${encodeURIComponent(id)}/complete`, { method: 'POST' }, token),
      () => localBackend.completeTournament(id, token)
    ),

  reopenTournament: (id: string, token: string | null) =>
    withFallback(
      () =>
        requestJson<{
          state: TournamentState;
          activeState: TournamentState;
          activeTournamentId: string;
          tournaments: TournamentSummary[];
        }>(`/api/tournaments/${encodeURIComponent(id)}/reopen`, { method: 'POST' }, token),
      () => localBackend.reopenTournament(id, token)
    ),

  deleteTournament: (id: string, token: string | null) =>
    withFallback(
      () =>
        requestJson<{
          state: TournamentState;
          activeTournamentId: string;
          tournaments: TournamentSummary[];
        }>(`/api/tournaments/${encodeURIComponent(id)}`, { method: 'DELETE' }, token),
      () => localBackend.deleteTournament(id, token)
    ),

  getAuthStatus: (token?: string | null) =>
    withFallback(
      () => requestJson<AuthStatus>('/api/auth/status', {}, token),
      () => localBackend.getAuthStatus(token)
    ),

  setupAdmin: (password: string) =>
    withFallback(
      () =>
        requestJson<{ token: string }>('/api/auth/setup', {
          method: 'POST',
          body: JSON.stringify({ password }),
        }),
      () => localBackend.setupAdmin(password)
    ),

  loginAdmin: (password: string) =>
    withFallback(
      () =>
        requestJson<{ token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ password }),
        }),
      () => localBackend.loginAdmin(password)
    ),

  logout: (token: string | null) =>
    withFallback(
      () => requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token),
      () => localBackend.logout(token)
    ),

  drawForAthlete: (
    category: Category,
    athleteId: string,
    token: string | null,
    allowedPartnerTiers?: SkillTier[]
  ) =>
    withFallback(
      () =>
        requestJson<{
          newPair: Pair;
          createdMatches: Match[];
          state: TournamentState;
        }>(
          `/api/draw/${encodeURIComponent(category)}/athlete/${encodeURIComponent(athleteId)}`,
          {
            method: 'POST',
            body: JSON.stringify(
              allowedPartnerTiers && allowedPartnerTiers.length > 0
                ? { allowedPartnerTiers }
                : {}
            ),
          },
          token
        ),
      () => localBackend.drawForAthlete(category, athleteId, token, allowedPartnerTiers)
    ),

  resetCategoryDraw: (category: Category, token: string | null) =>
    withFallback(
      () =>
        requestJson<{ state: TournamentState }>(
          `/api/draw/${encodeURIComponent(category)}/reset`,
          { method: 'POST' },
          token
        ),
      () => localBackend.resetCategoryDraw(category, token)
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
    withFallback(
      () =>
        requestJson<TournamentState>(
          '/api/tournament/settings',
          { method: 'PATCH', body: JSON.stringify(payload) },
          token
        ),
      () => localBackend.updateSettings(payload, token)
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
    withFallback(
      () =>
        requestJson<TournamentState>(
          '/api/schedule/auto-arrange',
          { method: 'POST', body: JSON.stringify(payload) },
          token
        ),
      () => localBackend.autoArrangeSchedule(payload, token)
    ),

  updateMatchSchedule: (
    matchId: string,
    payload: { scheduledDate?: string; scheduledTime?: string; court?: number; order?: number },
    token: string | null
  ) =>
    withFallback(
      () =>
        requestJson<{ match: Match; state: TournamentState }>(
          `/api/matches/${encodeURIComponent(matchId)}/schedule`,
          { method: 'PATCH', body: JSON.stringify(payload) },
          token
        ),
      () => localBackend.updateMatchSchedule(matchId, payload, token)
    ),

  addPair: (
    payload: { category: Category; player1Id: string; player2Id: string; groupId: string },
    token: string | null
  ) =>
    withFallback(
      () =>
        requestJson<{ pair: Pair; createdMatches: Match[]; state: TournamentState }>(
          '/api/pairs',
          { method: 'POST', body: JSON.stringify(payload) },
          token
        ),
      () => localBackend.addPair(payload, token)
    ),

  updatePair: (
    pairId: string,
    payload: { player1Id: string; player2Id: string; groupId: string },
    token: string | null
  ) =>
    withFallback(
      () =>
        requestJson<{ pair: Pair; state: TournamentState }>(
          `/api/pairs/${encodeURIComponent(pairId)}`,
          { method: 'PUT', body: JSON.stringify(payload) },
          token
        ),
      () => localBackend.updatePair(pairId, payload, token)
    ),

  deletePair: (pairId: string, token: string | null) =>
    withFallback(
      () =>
        requestJson<{ state: TournamentState }>(
          `/api/pairs/${encodeURIComponent(pairId)}`,
          { method: 'DELETE' },
          token
        ),
      () => localBackend.deletePair(pairId, token)
    ),

  addAthlete: (payload: Omit<Athlete, 'id'>, token: string | null) =>
    withFallback(
      () =>
        requestJson<{ athlete: Athlete; state: TournamentState }>(
          '/api/athletes',
          { method: 'POST', body: JSON.stringify(payload) },
          token
        ),
      () => localBackend.addAthlete(payload, token)
    ),

  importAthletes: (
    payload: { athletes: Array<Omit<Athlete, 'id'>>; mode: 'append' | 'replace' },
    token: string | null
  ) =>
    withFallback(
      () =>
        requestJson<{
          addedCount: number;
          updatedCount: number;
          totalCount: number;
          state: TournamentState;
        }>(
          '/api/athletes/import',
          { method: 'POST', body: JSON.stringify(payload) },
          token
        ),
      () => localBackend.importAthletes(payload, token)
    ),

  updateAthlete: (id: string, payload: Omit<Athlete, 'id'>, token: string | null) =>
    withFallback(
      () =>
        requestJson<{ athlete: Athlete; state: TournamentState }>(
          `/api/athletes/${encodeURIComponent(id)}`,
          { method: 'PUT', body: JSON.stringify(payload) },
          token
        ),
      () => localBackend.updateAthlete(id, payload, token)
    ),

  deleteAthlete: (id: string, token: string | null) =>
    withFallback(
      () =>
        requestJson<{ state: TournamentState }>(
          `/api/athletes/${encodeURIComponent(id)}`,
          { method: 'DELETE' },
          token
        ),
      () => localBackend.deleteAthlete(id, token)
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
    withFallback(
      () =>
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
      () => localBackend.generateDraw(category, payload, token)
    ),

  generateKnockout: (category: Category, token: string | null) =>
    withFallback(
      () =>
        requestJson<{ created: Match[]; state: TournamentState }>(
          `/api/knockout/${encodeURIComponent(category)}`,
          { method: 'POST' },
          token
        ),
      () => localBackend.generateKnockout(category, token)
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
    withFallback(
      () =>
        requestJson<{
          match: Match;
          notifiedNextMatch: Match | null;
          state: TournamentState;
        }>(
          `/api/matches/${encodeURIComponent(matchId)}/score`,
          { method: 'PATCH', body: JSON.stringify(payload) },
          token
        ),
      () => localBackend.updateMatchScore(matchId, payload, token)
    ),

  callCourt: (matchId: string, token: string | null) =>
    withFallback(
      () =>
        requestJson<{ state: TournamentState }>(
          '/api/notifications/call',
          { method: 'POST', body: JSON.stringify({ matchId }) },
          token
        ),
      () => localBackend.callCourt(matchId, token)
    ),

  synthesizeSpeech: (payload: {
    notificationId?: string;
    text?: string;
    voiceName?: 'Kore' | 'Fenrir';
    type?: 'next_match' | 'match_finished' | 'court_call' | 'draw_complete';
  }) => {
    if (backendMode === 'local') {
      return Promise.reject(new Error('offline_tts_fallback'));
    }
    return requestJson<{
      audioBase64: string;
      mimeType: string;
      cached: boolean;
    }>('/api/tts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  resetDemo: (token: string | null) =>
    withFallback(
      () => requestJson<TournamentState>('/api/tournament/reset-demo', { method: 'POST' }, token),
      () => localBackend.resetDemo(token)
    ),
};
