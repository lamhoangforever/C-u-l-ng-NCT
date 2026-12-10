import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  createAutoPersistence,
  type LegacyPersistedFile,
  type PersistedFile,
  type StoredAdminCredential,
  type StorePersistence,
} from './server/persistence.ts';
import type {
  Athlete,
  AudioVoiceName,
  BestOfSets,
  Category,
  Gender,
  Match,
  MatchFormatRule,
  MatchStatus,
  NotificationItem,
  NotificationType,
  PairingMode,
  SetScore,
  SkillTier,
  TournamentState,
  TournamentStatus,
  TournamentSummary,
} from './src/types.ts';
import { CATEGORY_LABELS } from './src/types.ts';
import {
  buildBulkDrawSpeech,
  buildCourtCallSpeech,
  buildMatchResultSpeech,
  buildPairDrawSpeech,
  getAnnouncementStyle,
  resolveNotificationSpeechText,
  sanitizeTextForSpeech,
} from './src/lib/announcements.ts';
import {
  addDaysToDate,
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
  generateThreeTeamFinalRoundRobin,
  getDefaultStartDate,
  getEffectiveMatchFormat,
  getSetCapPoints,
  isValidBestOf,
  isValidDateString,
  isValidPointsPerSet,
  isValidSkillTier,
  isValidTimeString,
  normalizeCategoryDrawConfig,
  performMemberRandomDraw,
  rebalanceCategoryGroups,
  resolveAthleteTier,
  skillToTier,
  TIER_ORDER,
} from './src/lib/tournamentEngine.ts';

// Lazily initialized v1beta client for Gemini 3.8 TTS (avoids startup warnings/errors when key is unset)
let ttsAiClient: GoogleGenAI | null = null;
function getTtsAi(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!ttsAiClient) {
    ttsAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return ttsAiClient;
}

const VALID_TTS_VOICES = new Set<AudioVoiceName>(['Kore', 'Fenrir']);
const VALID_NOTIF_TYPES = new Set<NotificationType>([
  'next_match',
  'match_finished',
  'court_call',
  'draw_complete',
]);

// Bounded in-memory LRU cache for synthesized PA WAV audio
const TTS_CACHE_LIMIT = 50;
const ttsCache = new Map<string, string>();
const ttsRateWindow = new Map<string, number[]>();

function isTtsRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const windowMs = 60_000;
  const maxReqs = 30;
  const prev = ttsRateWindow.get(ipKey) ?? [];
  const recent = prev.filter((t) => now - t < windowMs);
  if (recent.length >= maxReqs) {
    ttsRateWindow.set(ipKey, recent);
    return true;
  }
  recent.push(now);
  ttsRateWindow.set(ipKey, recent);
  return false;
}

function getCachedTts(key: string): string | null {
  const hit = ttsCache.get(key);
  if (!hit) return null;
  // Refresh LRU recency
  ttsCache.delete(key);
  ttsCache.set(key, hit);
  return hit;
}

function setCachedTts(key: string, base64Wav: string): void {
  if (ttsCache.has(key)) {
    ttsCache.delete(key);
  } else if (ttsCache.size >= TTS_CACHE_LIMIT) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey) ttsCache.delete(oldestKey);
  }
  ttsCache.set(key, base64Wav);
}

function resolveServerPort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isInteger(cliPort) && cliPort > 0 && cliPort < 65536) {
      return cliPort;
    }
  }
  // Dev server must always run on port 3000 (avoid colliding with Cloud Run nginx on PORT=8080)
  if (process.env.NODE_ENV !== 'production') {
    return 3000;
  }
  const envPort = Number(process.env.PORT);
  return Number.isInteger(envPort) && envPort > 0 ? envPort : 3000;
}

function isPlaceholderEnvValue(val: string): boolean {
  return /^(my_|your_|replace_|change_me|example_|placeholder|<.*>)/i.test(val);
}

const PORT = resolveServerPort();
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const ENV_SESSION_SECRET = (() => {
  const raw = process.env.SESSION_SECRET?.trim().replace(/^["']|["']$/g, '').trim();
  if (!raw || raw.length < 16 || isPlaceholderEnvValue(raw)) return null;
  return raw;
})();

function createDefaultPersistedFile(): PersistedFile {
  const seed = createSeedTournamentState();
  seed.id = 'trn_seed_default';
  return {
    activeTournamentId: seed.id,
    tournaments: [seed],
    adminCredential: null,
    sessionSecret: ENV_SESSION_SECRET ? undefined : crypto.randomBytes(32).toString('hex'),
  };
}

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void> | void
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function normalizeState(raw: TournamentState): TournamentState {
  const startDate = isValidDateString(raw.startDate) ? raw.startDate : getDefaultStartDate();
  const day2Date = addDaysToDate(startDate, 1);
  const startTime = isValidTimeString(raw.startTime) ? raw.startTime : '08:00';
  const matchDurationMinutes =
    Number.isInteger(raw.matchDurationMinutes) &&
    raw.matchDurationMinutes >= 10 &&
    raw.matchDurationMinutes <= 90
      ? raw.matchDurationMinutes
      : 25;

  const athletes = raw.athletes.map((a) => ({
    ...a,
    tier: resolveAthleteTier(a),
    crossGenderEligible: Boolean(a.crossGenderEligible),
  }));
  const athleteTierById = new Map(athletes.map((a) => [a.id, a.tier]));
  const pairs = raw.pairs.map((p) => {
    const t0 =
      (p.playerTiers?.[0] && isValidSkillTier(p.playerTiers[0]) ? p.playerTiers[0] : undefined) ??
      athleteTierById.get(p.playerIds[0]) ??
      skillToTier(p.playerSkills[0]);
    const t1 =
      (p.playerTiers?.[1] && isValidSkillTier(p.playerTiers[1]) ? p.playerTiers[1] : undefined) ??
      athleteTierById.get(p.playerIds[1]) ??
      skillToTier(p.playerSkills[1]);
    const derivedRule = p.pairingRule ?? derivePairingRule(t0, t1);
    return {
      ...p,
      playerTiers: [t0, t1] as [SkillTier, SkillTier],
      pairingRule: derivedRule,
    };
  });

  const needsTimeFill = new Set<string>();
  const matchesWithDefaults = raw.matches.map((m) => {
    const validDate = isValidDateString(m.scheduledDate)
      ? m.scheduledDate
      : m.category === 'XD'
        ? day2Date
        : startDate;
    if (!isValidTimeString(m.scheduledTime)) {
      needsTimeFill.add(m.id);
      return { ...m, scheduledDate: validDate, scheduledTime: startTime };
    }
    return { ...m, scheduledDate: validDate };
  });

  const finalMatches =
    needsTimeFill.size > 0
      ? autoArrangeScheduledMatches(
          matchesWithDefaults,
          raw.courtsCount || 3,
          startTime,
          matchDurationMinutes,
          needsTimeFill,
          startDate
        )
      : matchesWithDefaults;

  const qualifyingFormat: MatchFormatRule = {
    bestOf: isValidBestOf(raw.qualifyingFormat?.bestOf)
      ? raw.qualifyingFormat.bestOf
      : DEFAULT_QUALIFYING_FORMAT.bestOf,
    pointsPerSet: isValidPointsPerSet(raw.qualifyingFormat?.pointsPerSet)
      ? raw.qualifyingFormat.pointsPerSet
      : DEFAULT_QUALIFYING_FORMAT.pointsPerSet,
  };

  const finalFormat: MatchFormatRule = {
    bestOf: isValidBestOf(raw.finalFormat?.bestOf)
      ? raw.finalFormat.bestOf
      : DEFAULT_FINAL_FORMAT.bestOf,
    pointsPerSet: isValidPointsPerSet(raw.finalFormat?.pointsPerSet)
      ? raw.finalFormat.pointsPerSet
      : DEFAULT_FINAL_FORMAT.pointsPerSet,
  };

  const nowIso = new Date().toISOString();
  const id =
    typeof raw.id === 'string' && raw.id.trim().length > 0
      ? raw.id.trim()
      : `trn_${crypto.randomBytes(4).toString('hex')}`;
  const status: TournamentStatus = raw.status === 'completed' ? 'completed' : 'active';
  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt.trim().length > 0
      ? raw.createdAt
      : raw.updatedAt || nowIso;
  const completedAt =
    status === 'completed'
      ? typeof raw.completedAt === 'string' && raw.completedAt.trim().length > 0
        ? raw.completedAt
        : raw.updatedAt || nowIso
      : undefined;

  return {
    ...raw,
    id,
    status,
    createdAt,
    completedAt,
    bestOf: qualifyingFormat.bestOf,
    qualifyingFormat,
    finalFormat,
    categoryDrawConfig: normalizeCategoryDrawConfig(raw.categoryDrawConfig),
    startDate,
    startTime,
    matchDurationMinutes,
    athletes,
    pairs,
    matches: finalMatches,
  };
}

function hydratePersistedStore(parsed: LegacyPersistedFile | null): {
  file: PersistedFile;
  needsSave: boolean;
} {
  const existingSecret =
    typeof parsed?.sessionSecret === 'string' && parsed.sessionSecret.trim().length >= 32
      ? parsed.sessionSecret.trim()
      : undefined;
  const resolvedSecret = ENV_SESSION_SECRET
    ? existingSecret
    : existingSecret ?? crypto.randomBytes(32).toString('hex');
  const secretWasGenerated = !ENV_SESSION_SECRET && !existingSecret;

  if (parsed && Array.isArray(parsed.tournaments) && parsed.tournaments.length > 0) {
    const seenIds = new Set<string>();
    const normalizedList = parsed.tournaments
      .filter((item): item is TournamentState => Boolean(item && Array.isArray(item.athletes)))
      .map((item) => {
        const norm = normalizeState(item);
        if (seenIds.has(norm.id)) {
          norm.id = `trn_${crypto.randomBytes(4).toString('hex')}`;
        }
        seenIds.add(norm.id);
        return norm;
      });
    if (normalizedList.length > 0) {
      const activeId =
        typeof parsed.activeTournamentId === 'string' &&
        normalizedList.some((t) => t.id === parsed.activeTournamentId)
          ? parsed.activeTournamentId
          : normalizedList[0].id;
      return {
        file: {
          activeTournamentId: activeId,
          tournaments: normalizedList,
          adminCredential: parsed.adminCredential ?? null,
          sessionSecret: resolvedSecret,
        },
        needsSave: secretWasGenerated,
      };
    }
  }

  // Backward-compatible migration from legacy single-tournament store
  if (parsed && parsed.state && Array.isArray(parsed.state.athletes)) {
    const migrated = normalizeState(parsed.state);
    return {
      file: {
        activeTournamentId: migrated.id,
        tournaments: [migrated],
        adminCredential: parsed.adminCredential ?? null,
        sessionSecret: resolvedSecret,
      },
      needsSave: true,
    };
  }

  return {
    file: createDefaultPersistedFile(),
    needsSave: true,
  };
}

// --- Password & Token Security Helpers ---

function getEnvAdminPasscode(): string | null {
  const raw = process.env.ADMIN_PASSCODE?.trim().replace(/^["']|["']$/g, '').trim();
  if (!raw || raw.length === 0 || isPlaceholderEnvValue(raw)) return null;
  return raw;
}

function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function timingSafeCompareText(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

// (Auth token verification & store-scoped helpers are initialized inside createApiApp)

// --- Input Validation Helpers ---

const VALID_CATEGORIES = new Set<Category>(['MD', 'WD', 'XD']);
const VALID_GENDERS = new Set<Gender>(['M', 'F']);
const VALID_TIERS = new Set<SkillTier>(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
const VALID_PAIRING_MODES = new Set<PairingMode>([
  'tier_balanced',
  'random_selected',
  'balanced_elo',
]);
const VALID_STATUSES = new Set<MatchStatus>(['scheduled', 'live', 'completed']);

function isValidCategory(v: unknown): v is Category {
  return typeof v === 'string' && VALID_CATEGORIES.has(v as Category);
}

function parseTierArray(raw: unknown): SkillTier[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = Array.from(
    new Set(raw.filter((item): item is SkillTier => typeof item === 'string' && VALID_TIERS.has(item as SkillTier)))
  );
  return cleaned.length > 0 ? cleaned : undefined;
}

function parseAthleteBody(body: Record<string, unknown>): {
  error?: string;
  value?: Omit<Athlete, 'id'>;
} {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 1 || name.length > 60) {
    return { error: 'Tên vận động viên phải từ 1 đến 60 ký tự.' };
  }
  const gender = body.gender;
  if (typeof gender !== 'string' || !VALID_GENDERS.has(gender as Gender)) {
    return { error: 'Giới tính không hợp lệ (Nam hoặc Nữ).' };
  }
  const skillRaw = Number(body.skill);
  if (!Number.isFinite(skillRaw) || skillRaw < 1 || skillRaw > 10) {
    return { error: 'Điểm trình độ phải nằm trong khoảng 1.0 đến 10.0.' };
  }
  const skill = Math.round(skillRaw * 10) / 10;

  let tier: SkillTier;
  if (typeof body.tier === 'string' && VALID_TIERS.has(body.tier as SkillTier)) {
    tier = body.tier as SkillTier;
  } else {
    tier = skillToTier(skill);
  }

  const crossGenderEligible = Boolean(body.crossGenderEligible);

  if (!Array.isArray(body.categories)) {
    return { error: 'Vui lòng chọn ít nhất một nội dung thi đấu.' };
  }
  const categories = Array.from(
    new Set(
      body.categories.filter((c): c is Category => {
        if (!isValidCategory(c)) return false;
        return canAthletePlayCategory({ gender: gender as Gender, crossGenderEligible }, c);
      })
    )
  );
  if (categories.length === 0) {
    return { error: 'Nội dung thi đấu không phù hợp với giới tính hoặc tùy chọn đánh chéo giới của VĐV.' };
  }

  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 120) : undefined;
  return {
    value: {
      name,
      gender: gender as Gender,
      tier,
      skill,
      categories,
      crossGenderEligible,
      note: note || undefined,
    },
  };
}

function parseSets(
  raw: unknown,
  maxSets = 5,
  maxPoints = 40
): { error?: string; sets?: SetScore[] } {
  const allowedSets = Math.max(1, Math.min(5, maxSets));
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > allowedSets) {
    return { error: `Trận đấu phải có từ 1 đến ${allowedSets} ván.` };
  }
  const sets: SetScore[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      return { error: 'Dữ liệu điểm ván không hợp lệ.' };
    }
    const obj = item as Record<string, unknown>;
    const a = Number(obj.a);
    const b = Number(obj.b);
    if (
      !Number.isInteger(a) ||
      !Number.isInteger(b) ||
      a < 0 ||
      a > maxPoints ||
      b < 0 ||
      b > maxPoints
    ) {
      return { error: `Điểm mỗi ván phải là số nguyên từ 0 đến ${maxPoints}.` };
    }
    sets.push({ a, b });
  }
  return { sets };
}

function formatSetScoresText(sets: SetScore[]): string {
  return sets
    .filter((s) => s.a > 0 || s.b > 0)
    .map((s) => `${s.a}-${s.b}`)
    .join(', ');
}

// --- Express API App Factory (Shared by Node Server & Netlify Functions) ---

export interface ApiAppInstance {
  app: express.Express;
  closeSseClients: () => void;
}

export function createApiApp(
  persistence: StorePersistence = createAutoPersistence()
): express.Express {
  return createApiAppWithLifecycle(persistence).app;
}

function createApiAppWithLifecycle(
  persistence: StorePersistence = createAutoPersistence()
): ApiAppInstance {
  const app = express();
  app.set('etag', false);
  app.disable('x-powered-by');
  const sseClients = new Set<Response>();
  const revokedTokenIds = new Set<string>();

  let rawStore: PersistedFile = createDefaultPersistedFile();
  let storeLoaded = false;
  let writeLockChain: Promise<void> = Promise.resolve();

  function acquireWriteLock(): Promise<() => void> {
    let release!: () => void;
    const nextGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = writeLockChain;
    writeLockChain = prev.then(() => nextGate);
    return prev.then(() => release);
  }

  async function saveStore(data: PersistedFile): Promise<void> {
    await persistence.save(data);
  }

  async function ensureStoreLoaded(forceReload = false, forWrite = false): Promise<void> {
    if (!forceReload && storeLoaded) return;
    try {
      const parsed = await persistence.load();
      const { file } = hydratePersistedStore(parsed);
      rawStore = file;
      storeLoaded = true;
    } catch (err) {
      console.error('Could not load tournament store from persistence:', err);
      if (forWrite || !storeLoaded) {
        const storageErr = new Error(
          'Không thể kết nối kho lưu trữ dữ liệu lúc này. Vui lòng thử lại sau giây lát.'
        ) as Error & { statusCode?: number };
        storageErr.statusCode = 503;
        throw storageErr;
      }
    }
  }

  const store = {
    get activeTournamentId(): string {
      return rawStore.activeTournamentId;
    },
    set activeTournamentId(id: string) {
      rawStore.activeTournamentId = id;
    },
    get tournaments(): TournamentState[] {
      return rawStore.tournaments;
    },
    set tournaments(list: TournamentState[]) {
      rawStore.tournaments = list;
    },
    get adminCredential(): StoredAdminCredential | null {
      return rawStore.adminCredential;
    },
    set adminCredential(cred: StoredAdminCredential | null) {
      rawStore.adminCredential = cred;
    },
    get sessionSecret(): string | undefined {
      return rawStore.sessionSecret;
    },
    set sessionSecret(secret: string | undefined) {
      rawStore.sessionSecret = secret;
    },
    get state(): TournamentState {
      const active = rawStore.tournaments.find((t) => t.id === rawStore.activeTournamentId);
      if (active) return active;
      if (rawStore.tournaments.length === 0) {
        const seed = createSeedTournamentState();
        rawStore.tournaments = [seed];
        rawStore.activeTournamentId = seed.id;
        return seed;
      }
      rawStore.activeTournamentId = rawStore.tournaments[0].id;
      return rawStore.tournaments[0];
    },
    set state(next: TournamentState) {
      const normalized = normalizeState(next);
      const idx = rawStore.tournaments.findIndex((t) => t.id === rawStore.activeTournamentId);
      if (idx >= 0) {
        rawStore.tournaments[idx] = normalized;
      } else {
        rawStore.tournaments.unshift(normalized);
      }
      rawStore.activeTournamentId = normalized.id;
    },
  };

  function getSessionSecret(): string {
    if (ENV_SESSION_SECRET) return ENV_SESSION_SECRET;
    const envPass = getEnvAdminPasscode();
    if (envPass) {
      return crypto
        .createHash('sha256')
        .update(`nct-badminton-session-v1:${envPass}`)
        .digest('hex');
    }
    if (rawStore.sessionSecret && rawStore.sessionSecret.length >= 32) {
      return rawStore.sessionSecret;
    }
    if (rawStore.adminCredential?.salt && rawStore.adminCredential?.hash) {
      return crypto
        .createHash('sha256')
        .update(
          `nct-badminton-cred-v1:${rawStore.adminCredential.salt}:${rawStore.adminCredential.hash}`
        )
        .digest('hex');
    }
    rawStore.sessionSecret = crypto.randomBytes(32).toString('hex');
    return rawStore.sessionSecret;
  }

  function verifyAdminPassword(candidate: string): boolean {
    const envPass = getEnvAdminPasscode();
    if (envPass) {
      return timingSafeCompareText(candidate, envPass);
    }
    if (!store.adminCredential) {
      return false;
    }
    const { hash } = hashPassword(candidate, store.adminCredential.salt);
    const expectedBuf = Buffer.from(store.adminCredential.hash, 'hex');
    const actualBuf = Buffer.from(hash, 'hex');
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  }

  function signSessionToken(payload: Record<string, unknown>): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  function issueAdminToken(): string {
    return signSessionToken({
      jti: crypto.randomBytes(16).toString('hex'),
      role: 'admin',
      iat: Date.now(),
      exp: Date.now() + TOKEN_TTL_MS,
    });
  }

  function verifyBearerToken(authHeader: string | undefined): { valid: boolean; jti?: string } {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return { valid: false };
    }
    const token = authHeader.slice(7).trim();
    const dotIdx = token.indexOf('.');
    if (dotIdx <= 0) return { valid: false };

    const encoded = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(encoded)
      .digest('base64url');

    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false };
    }

    try {
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
        jti?: string;
        role?: string;
        exp?: number;
      };
      if (payload.role !== 'admin' || typeof payload.exp !== 'number' || Date.now() > payload.exp) {
        return { valid: false };
      }
      if (!payload.jti || revokedTokenIds.has(payload.jti)) {
        return { valid: false };
      }
      return { valid: true, jti: payload.jti };
    } catch {
      return { valid: false };
    }
  }

  function requireAdmin(req: Request, res: Response, next: NextFunction): void {
    const check = verifyBearerToken(req.headers.authorization);
    if (!check.valid) {
      res.status(401).json({ error: 'Chỉ quản trị viên mới có quyền thực hiện thao tác này.' });
      return;
    }
    next();
  }

  function getTournamentsPayload(): {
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
    return {
      activeTournamentId: activeId,
      tournaments: summaries,
    };
  }

  function broadcastState(
    eventType: 'state' | 'notification' | 'tournaments',
    payload: unknown
  ): void {
    if (sseClients.size === 0) return;
    const frame = `event: ${eventType}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  function pushNotification(notif: NotificationItem): void {
    store.state.notifications = [notif, ...store.state.notifications].slice(0, 60);
    broadcastState('notification', notif);
  }

  async function persistAndBroadcast(): Promise<void> {
    store.state.updatedAt = new Date().toISOString();
    await saveStore(rawStore);
    broadcastState('state', store.state);
    broadcastState('tournaments', getTournamentsPayload());
  }

  // Normalize Netlify Functions redirect paths (/.netlify/functions/api/* -> /api/*)
  app.use((req, _res, next) => {
    if (req.url.startsWith('/.netlify/functions/api')) {
      const stripped = req.url.slice('/.netlify/functions/api'.length);
      req.url = stripped.startsWith('/api')
        ? stripped
        : `/api${stripped.startsWith('/') ? stripped : `/${stripped}`}`;
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // Prevent CDN/browser caching on API endpoints, serialize mutations, and hydrate latest store state
  app.use(
    '/api',
    asyncHandler(async (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('CDN-Cache-Control', 'no-store');
      res.setHeader('Netlify-CDN-Cache-Control', 'no-store');
      res.setHeader('Surrogate-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('Vary', 'Authorization');

      const method = req.method.toUpperCase();
      const isReadOnlyMethod = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
      const isStatelessPost =
        method === 'POST' &&
        (req.path === '/tts' || req.path === '/auth/login' || req.path === '/auth/logout');
      const isMutation = !isReadOnlyMethod && !isStatelessPost;

      if (isMutation) {
        const release = await acquireWriteLock();
        let released = false;
        const releaseOnce = () => {
          if (released) return;
          released = true;
          release();
        };
        res.once('finish', releaseOnce);
        res.once('close', releaseOnce);
        try {
          await ensureStoreLoaded(persistence.reloadPerRequest, true);
        } catch (err) {
          releaseOnce();
          throw err;
        }
        next();
        return;
      }

      await ensureStoreLoaded(persistence.reloadPerRequest, false);
      next();
    })
  );

  function computeSyncVersion(): string {
    const parts = store.tournaments
      .map((t) => `${t.id}:${t.status}:${t.updatedAt}`)
      .sort()
      .join('|');
    const latestNotif = store.state.notifications[0]?.id ?? '';
    return `${store.activeTournamentId}#${store.tournaments.length}#${latestNotif}#${parts}`;
  }

  // Lightweight sync metadata endpoint for cross-device live sync
  app.get('/api/sync', (_req, res) => {
    res.json({
      updatedAt: store.state.updatedAt,
      activeTournamentId: store.activeTournamentId,
      tournamentsCount: store.tournaments.length,
      latestNotificationId: store.state.notifications[0]?.id ?? null,
      syncVersion: computeSyncVersion(),
      storageMode: persistence.mode,
    });
  });

  // Auth status (Admin vs Viewer)
  app.get('/api/auth/status', (req, res) => {
    const envPass = getEnvAdminPasscode();
    const check = verifyBearerToken(req.headers.authorization);
    res.json({
      authenticated: check.valid,
      envConfigured: Boolean(envPass),
      needsSetup: !envPass && !store.adminCredential,
    });
  });

  // First-run one-time admin password setup
  app.post(
    '/api/auth/setup',
    asyncHandler(async (req, res) => {
      if (getEnvAdminPasscode() || store.adminCredential) {
        res.status(409).json({ error: 'Mật khẩu quản trị viên đã được thiết lập.' });
        return;
      }
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (password.length < 4 || password.length > 128) {
        res.status(400).json({ error: 'Mật khẩu quản trị viên cần tối thiểu 4 ký tự.' });
        return;
      }
      const hashed = hashPassword(password);
      store.adminCredential = {
        salt: hashed.salt,
        hash: hashed.hash,
        createdAt: new Date().toISOString(),
      };
      getSessionSecret();
      await saveStore(rawStore);
      const token = issueAdminToken();
      res.status(201).json({ token });
    })
  );

  // Admin login
  app.post('/api/auth/login', (req, res) => {
    if (!getEnvAdminPasscode() && !store.adminCredential) {
      res.status(409).json({ error: 'Chưa thiết lập mật khẩu quản trị viên lần đầu.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (!password || password.length > 128) {
      res.status(400).json({ error: 'Vui lòng nhập mật khẩu quản trị viên.' });
      return;
    }
    if (!verifyAdminPassword(password)) {
      res.status(401).json({ error: 'Mật khẩu quản trị viên không đúng.' });
      return;
    }
    const token = issueAdminToken();
    res.json({ token });
  });

  // Logout
  app.post('/api/auth/logout', (req, res) => {
    const check = verifyBearerToken(req.headers.authorization);
    if (check.valid && check.jti) {
      revokedTokenIds.add(check.jti);
    }
    res.json({ ok: true });
  });

  // Public read-only tournament state
  app.get('/api/state', (_req, res) => {
    res.json(store.state);
  });

  // Public list of saved tournaments (summaries)
  app.get('/api/tournaments', (_req, res) => {
    res.json(getTournamentsPayload());
  });

  // Public read-only view of a specific saved tournament
  app.get('/api/tournaments/:id', (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const found = store.tournaments.find((t) => t.id === id);
    if (!found) {
      res.status(404).json({ error: 'Không tìm thấy giải đấu đã lưu.' });
      return;
    }
    res.json({ state: found });
  });

  // Create a new tournament reusing/customizing athletes from an existing tournament (Admin only)
  app.post(
    '/api/tournaments',
    requireAdmin,
    asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawName = typeof body.tournamentName === 'string' ? body.tournamentName.trim() : '';
    if (rawName.length < 2 || rawName.length > 80) {
      res.status(400).json({ error: 'Tên giải đấu mới cần từ 2 đến 80 ký tự.' });
      return;
    }

    const startDate =
      typeof body.startDate === 'string' && isValidDateString(body.startDate)
        ? body.startDate
        : getDefaultStartDate();
    const startTime =
      typeof body.startTime === 'string' && isValidTimeString(body.startTime)
        ? body.startTime
        : store.state.startTime || '08:00';

    const courtsRaw = body.courtsCount !== undefined ? Number(body.courtsCount) : store.state.courtsCount;
    if (!Number.isInteger(courtsRaw) || courtsRaw < 1 || courtsRaw > 12) {
      res.status(400).json({ error: 'Số lượng sân phải từ 1 đến 12.' });
      return;
    }

    const durRaw =
      body.matchDurationMinutes !== undefined
        ? Number(body.matchDurationMinutes)
        : store.state.matchDurationMinutes;
    if (!Number.isInteger(durRaw) || durRaw < 10 || durRaw > 90) {
      res.status(400).json({ error: 'Thời lượng mỗi trận phải từ 10 đến 90 phút.' });
      return;
    }

    const currentQual = store.state.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
    const rawQual =
      body.qualifyingFormat && typeof body.qualifyingFormat === 'object'
        ? (body.qualifyingFormat as Record<string, unknown>)
        : null;
    const qualifyingFormat: MatchFormatRule = {
      bestOf:
        rawQual && isValidBestOf(Number(rawQual.bestOf))
          ? (Number(rawQual.bestOf) as BestOfSets)
          : currentQual.bestOf,
      pointsPerSet:
        rawQual && isValidPointsPerSet(Number(rawQual.pointsPerSet))
          ? Number(rawQual.pointsPerSet)
          : currentQual.pointsPerSet,
    };

    const currentFinal = store.state.finalFormat ?? DEFAULT_FINAL_FORMAT;
    const rawFinal =
      body.finalFormat && typeof body.finalFormat === 'object'
        ? (body.finalFormat as Record<string, unknown>)
        : null;
    const finalFormat: MatchFormatRule = {
      bestOf:
        rawFinal && isValidBestOf(Number(rawFinal.bestOf))
          ? (Number(rawFinal.bestOf) as BestOfSets)
          : currentFinal.bestOf,
      pointsPerSet:
        rawFinal && isValidPointsPerSet(Number(rawFinal.pointsPerSet))
          ? Number(rawFinal.pointsPerSet)
          : currentFinal.pointsPerSet,
    };

    const sourceId = typeof body.sourceTournamentId === 'string' ? body.sourceTournamentId.trim() : '';
    const sourceTournament =
      (sourceId ? store.tournaments.find((t) => t.id === sourceId) : undefined) ?? store.state;

    const nextAthletes: Athlete[] = [];
    const usedIds = new Set<string>();

    if (Array.isArray(body.athletes)) {
      if (body.athletes.length > 120) {
        res.status(400).json({ error: 'Tối đa 120 vận động viên cho mỗi giải đấu.' });
        return;
      }
      for (let idx = 0; idx < body.athletes.length; idx++) {
        const item = body.athletes[idx];
        if (!item || typeof item !== 'object') {
          res.status(400).json({ error: `Dữ liệu vận động viên thứ ${idx + 1} không hợp lệ.` });
          return;
        }
        const obj = item as Record<string, unknown>;
        const parsed = parseAthleteBody(obj);
        if (parsed.error || !parsed.value) {
          res.status(400).json({
            error: `VĐV thứ ${idx + 1}: ${parsed.error ?? 'Thông tin không hợp lệ.'}`,
          });
          return;
        }
        const rawId = typeof obj.id === 'string' ? obj.id.trim() : '';
        const cleanId =
          rawId.length > 0 && rawId.length <= 48 && !usedIds.has(rawId)
            ? rawId
            : `ath_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}_${idx}`;
        usedIds.add(cleanId);
        nextAthletes.push({ id: cleanId, ...parsed.value });
      }
    } else {
      for (const a of sourceTournament.athletes) {
        nextAthletes.push({
          ...a,
          categories: [...a.categories],
        });
      }
    }

    const now = new Date().toISOString();
    const completePrevious = body.completePrevious !== false;
    if (completePrevious && store.state.status !== 'completed') {
      store.state.status = 'completed';
      store.state.completedAt = now;
      store.state.updatedAt = now;
    }

    const newTournament: TournamentState = {
      id: `trn_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      status: 'active',
      createdAt: now,
      tournamentName: rawName,
      courtsCount: courtsRaw,
      bestOf: qualifyingFormat.bestOf,
      qualifyingFormat,
      finalFormat,
      categoryDrawConfig: normalizeCategoryDrawConfig(sourceTournament.categoryDrawConfig),
      startDate,
      startTime,
      matchDurationMinutes: durRaw,
      athletes: nextAthletes,
      pairs: [],
      matches: [],
      notifications: [
        {
          id: `notif_new_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
          type: 'draw_complete',
          title: 'Khởi tạo giải đấu mới',
          message: `Giải "${rawName}" đã bắt đầu với ${nextAthletes.length} vận động viên. Mời bốc thăm chia cặp thi đấu!`,
          createdAt: now,
        },
      ],
      updatedAt: now,
    };

    store.tournaments.unshift(newTournament);
    store.activeTournamentId = newTournament.id;
    await saveStore(rawStore);
    broadcastState('state', store.state);
    broadcastState('tournaments', getTournamentsPayload());

    res.status(201).json({
      state: newTournament,
      ...getTournamentsPayload(),
    });
    })
  );

  // Switch active tournament (Admin only)
  app.post(
    '/api/tournaments/:id/activate',
    requireAdmin,
    asyncHandler(async (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const target = store.tournaments.find((t) => t.id === id);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy giải đấu cần chuyển.' });
      return;
    }
    store.activeTournamentId = target.id;
    target.updatedAt = new Date().toISOString();
    await saveStore(rawStore);
    broadcastState('state', store.state);
    broadcastState('tournaments', getTournamentsPayload());
    res.json({
      state: store.state,
      ...getTournamentsPayload(),
    });
    })
  );

  // Mark a tournament as completed / archived (Admin only)
  app.post(
    '/api/tournaments/:id/complete',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      const target = store.tournaments.find((t) => t.id === id);
      if (!target) {
        res.status(404).json({ error: 'Không tìm thấy giải đấu.' });
        return;
      }
      const now = new Date().toISOString();
      target.status = 'completed';
      target.completedAt = now;
      target.updatedAt = now;
      await saveStore(rawStore);
      broadcastState('state', store.state);
      broadcastState('tournaments', getTournamentsPayload());
      res.json({
        state: target,
        activeState: store.state,
        ...getTournamentsPayload(),
      });
    })
  );

  // Reopen a completed tournament (Admin only)
  app.post(
    '/api/tournaments/:id/reopen',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      const target = store.tournaments.find((t) => t.id === id);
      if (!target) {
        res.status(404).json({ error: 'Không tìm thấy giải đấu.' });
        return;
      }
      target.status = 'active';
      target.completedAt = undefined;
      target.updatedAt = new Date().toISOString();
      await saveStore(rawStore);
      broadcastState('state', store.state);
      broadcastState('tournaments', getTournamentsPayload());
      res.json({
        state: target,
        activeState: store.state,
        ...getTournamentsPayload(),
      });
    })
  );

  // Delete an archived tournament (Admin only; keeps at least 1 tournament)
  app.delete(
    '/api/tournaments/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      const idx = store.tournaments.findIndex((t) => t.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Không tìm thấy giải đấu cần xóa.' });
        return;
      }
      if (store.tournaments.length <= 1) {
        res.status(400).json({ error: 'Cần giữ lại ít nhất 1 giải đấu trong hệ thống.' });
        return;
      }
      store.tournaments.splice(idx, 1);
      if (store.activeTournamentId === id) {
        store.activeTournamentId = store.tournaments[0].id;
      }
      store.state.updatedAt = new Date().toISOString();
      await saveStore(rawStore);
      broadcastState('state', store.state);
      broadcastState('tournaments', getTournamentsPayload());
      res.json({
        state: store.state,
        ...getTournamentsPayload(),
      });
    })
  );

  // Public real-time Server-Sent Events stream (Node server mode; serverless uses /api/sync)
  app.get('/api/events', (req, res) => {
    if (persistence.reloadPerRequest) {
      res.status(204).end();
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: state\ndata: ${JSON.stringify(store.state)}\n\n`);
    res.write(`event: tournaments\ndata: ${JSON.stringify(getTournamentsPayload())}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // Synthesize Vietnamese stadium PA voice audio via Gemini 3.8 Flash Lite TTS
  app.post('/api/tts', async (req, res) => {
    const ipKey = req.ip || 'local';
    if (isTtsRateLimited(ipKey)) {
      res.status(429).json({
        error: 'Hệ thống phát loa đang bận, vui lòng thử lại sau ít giây.',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Chưa cấu hình GEMINI_API_KEY cho giọng đọc tự nhiên.',
        code: 'NO_GEMINI_KEY',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const voiceName: AudioVoiceName =
      typeof body.voiceName === 'string' && VALID_TTS_VOICES.has(body.voiceName as AudioVoiceName)
        ? (body.voiceName as AudioVoiceName)
        : 'Kore';

    let spokenText = '';
    let notifType: NotificationType = 'court_call';

    if (typeof body.notificationId === 'string' && body.notificationId.trim()) {
      const notif = store.state.notifications.find((n) => n.id === body.notificationId);
      if (notif) {
        spokenText = resolveNotificationSpeechText(notif);
        notifType = notif.type;
      }
    }

    if (!spokenText && typeof body.text === 'string') {
      spokenText = sanitizeTextForSpeech(body.text);
      if (typeof body.type === 'string' && VALID_NOTIF_TYPES.has(body.type as NotificationType)) {
        notifType = body.type as NotificationType;
      }
    }

    if (spokenText.length < 3) {
      res.status(400).json({ error: 'Nội dung đọc thông báo không hợp lệ.' });
      return;
    }
    if (spokenText.length > 550) {
      spokenText = spokenText.slice(0, 550);
    }

    const cacheKey = `${voiceName}:${notifType}:${spokenText}`;
    const cachedAudio = getCachedTts(cacheKey);
    if (cachedAudio) {
      res.json({ audioBase64: cachedAudio, mimeType: 'audio/wav', cached: true });
      return;
    }

    try {
      const ttsAi = getTtsAi();
      if (!ttsAi) {
        res.status(503).json({
          error: 'Chưa cấu hình GEMINI_API_KEY cho giọng đọc tự nhiên.',
          code: 'NO_GEMINI_KEY',
        });
        return;
      }
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: spokenText,
                speechMetadata: {
                  style: getAnnouncementStyle(notifType),
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const audioBase64 =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!audioBase64) {
        res.status(502).json({ error: 'Không nhận được dữ liệu âm thanh từ máy chủ giọng đọc.' });
        return;
      }

      setCachedTts(cacheKey, audioBase64);
      res.json({ audioBase64, mimeType: 'audio/wav', cached: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi tạo âm thanh thông báo.';
      console.error('Gemini TTS error:', msg);
      res.status(502).json({ error: 'Không thể tạo giọng đọc lúc này, chuyển sang giọng đọc trình duyệt.' });
    }
  });

  // --- Single-Athlete Random Draw Route (Admin taps an athlete's name to draw A×D or B×C partner) ---

  app.post(
    '/api/draw/:category/athlete/:athleteId',
    requireAdmin,
    asyncHandler(async (req, res) => {
    const category = req.params.category;
    const athleteId = req.params.athleteId;
    if (!isValidCategory(category)) {
      res.status(400).json({ error: 'Nội dung thi đấu không hợp lệ.' });
      return;
    }

    const athlete = store.state.athletes.find((a) => a.id === athleteId);
    const configuredPartnerTiers = athlete
      ? store.state.categoryDrawConfig?.[category]?.tierPartnerMap?.[resolveAthleteTier(athlete)]
      : undefined;
    const allowedPartnerTiers =
      parseTierArray(req.body?.allowedPartnerTiers) ?? configuredPartnerTiers;

    const rawPreferredGroupCount =
      req.body?.preferredGroupCount ??
      store.state.categoryDrawConfig?.[category]?.groupCount;
    const parsedGroupCount = Number(rawPreferredGroupCount);
    const preferredGroupCount =
      Number.isInteger(parsedGroupCount) && parsedGroupCount >= 1 && parsedGroupCount <= 4
        ? parsedGroupCount
        : undefined;

    const result = performMemberRandomDraw({
      state: store.state,
      athleteId,
      category,
      preferredGroupCount,
      allowedPartnerTiers,
    });

    if (result.error || !result.newPair || !result.updatedPairs || !result.updatedMatches) {
      res.status(400).json({ error: result.error ?? 'Không thể bốc thăm lúc này.' });
      return;
    }

    store.state.pairs = result.updatedPairs;
    store.state.matches = result.updatedMatches;

    const ruleText = formatPairingRuleLabel(result.newPair);
    const createdMatches = result.createdMatches ?? [];

    // Draw result announcement: paired athlete names only (no match date or time)
    pushNotification({
      id: `notif_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      type: 'draw_complete',
      category,
      title: `Kết quả bốc thăm · ${CATEGORY_LABELS[category]}`,
      message: `${result.newPair.playerNames[0]} [Trình ${result.newPair.playerTiers[0]}] ghép cặp cùng ${result.newPair.playerNames[1]} [Trình ${result.newPair.playerTiers[1]}] (${ruleText} · Bảng ${result.newPair.groupId}).`,
      speechText: buildPairDrawSpeech(result.newPair),
      pairNames: [result.newPair.name, `Bảng ${result.newPair.groupId}`],
      createdAt: new Date().toISOString(),
    });

    await persistAndBroadcast();
    res.json({
      newPair: result.newPair,
      createdMatches,
      state: store.state,
    });
    })
  );

  // --- Admin Protected Routes ---

  // Update tournament settings (courts, bestOf, startDate, startTime, matchDurationMinutes)
  app.patch(
    '/api/tournament/settings',
    requireAdmin,
    asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.tournamentName === 'string') {
      const trimmed = body.tournamentName.trim();
      if (trimmed.length >= 2 && trimmed.length <= 80) {
        store.state.tournamentName = trimmed;
      }
    }
    if (body.courtsCount !== undefined) {
      const c = Number(body.courtsCount);
      if (Number.isInteger(c) && c >= 1 && c <= 12) {
        store.state.courtsCount = c;
      }
    }
    const currentQual = store.state.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
    const currentFinal = store.state.finalFormat ?? DEFAULT_FINAL_FORMAT;
    if (isValidBestOf(body.bestOf)) {
      store.state.bestOf = body.bestOf;
      store.state.qualifyingFormat = {
        ...currentQual,
        bestOf: body.bestOf,
      };
    }
    if (body.qualifyingFormat && typeof body.qualifyingFormat === 'object') {
      const qf = body.qualifyingFormat as Record<string, unknown>;
      const latestQual = store.state.qualifyingFormat ?? DEFAULT_QUALIFYING_FORMAT;
      const nextBestOf = isValidBestOf(qf.bestOf)
        ? qf.bestOf
        : latestQual.bestOf;
      const nextPoints = isValidPointsPerSet(qf.pointsPerSet)
        ? qf.pointsPerSet
        : latestQual.pointsPerSet;
      store.state.qualifyingFormat = {
        bestOf: nextBestOf,
        pointsPerSet: nextPoints,
      };
      store.state.bestOf = nextBestOf;
    }
    if (body.finalFormat && typeof body.finalFormat === 'object') {
      const ff = body.finalFormat as Record<string, unknown>;
      const nextBestOf = isValidBestOf(ff.bestOf)
        ? ff.bestOf
        : currentFinal.bestOf;
      const nextPoints = isValidPointsPerSet(ff.pointsPerSet)
        ? ff.pointsPerSet
        : currentFinal.pointsPerSet;
      store.state.finalFormat = {
        bestOf: nextBestOf,
        pointsPerSet: nextPoints,
      };
    }
    if (isValidDateString(body.startDate)) {
      store.state.startDate = body.startDate.trim();
    }
    if (isValidTimeString(body.startTime)) {
      store.state.startTime = body.startTime.trim();
    }
    if (body.matchDurationMinutes !== undefined) {
      const d = Number(body.matchDurationMinutes);
      if (Number.isInteger(d) && d >= 10 && d <= 90) {
        store.state.matchDurationMinutes = d;
      }
    }
    if (body.categoryDrawConfig && typeof body.categoryDrawConfig === 'object') {
      const incoming = body.categoryDrawConfig as Record<string, unknown>;
      const current = normalizeCategoryDrawConfig(store.state.categoryDrawConfig);
      const merged: Record<
        Category,
        {
          allowedTiers?: SkillTier[];
          tierPartnerMap?: Record<SkillTier, SkillTier[]>;
          groupCount?: number;
        }
      > = {
        MD: { ...current.MD },
        WD: { ...current.WD },
        XD: { ...current.XD },
      };
      for (const cat of ['MD', 'WD', 'XD'] as Category[]) {
        const patchCat = incoming[cat];
        if (!patchCat || typeof patchCat !== 'object') continue;
        const obj = patchCat as Record<string, unknown>;
        const nextAllowed = parseTierArray(obj.allowedTiers);
        if (nextAllowed) {
          merged[cat].allowedTiers = nextAllowed;
        }
        if (obj.tierPartnerMap && typeof obj.tierPartnerMap === 'object') {
          const mapPatch = obj.tierPartnerMap as Record<string, unknown>;
          const nextMap: Record<SkillTier, SkillTier[]> = { ...current[cat].tierPartnerMap };
          for (const tier of TIER_ORDER) {
            const parsedList = parseTierArray(mapPatch[tier]);
            if (parsedList) {
              nextMap[tier] = parsedList;
            }
          }
          merged[cat].tierPartnerMap = nextMap;
        }
        if (obj.groupCount !== undefined) {
          const gc = Number(obj.groupCount);
          if (Number.isInteger(gc) && gc >= 1 && gc <= 4) {
            merged[cat].groupCount = gc;
          }
        }
      }
      store.state.categoryDrawConfig = normalizeCategoryDrawConfig(merged);
    }
    await persistAndBroadcast();
    res.json(store.state);
    })
  );

  // Auto-arrange all scheduled match dates, times & courts (Admin only)
  app.post(
    '/api/schedule/auto-arrange',
    requireAdmin,
    asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (isValidDateString(body.startDate)) {
      store.state.startDate = body.startDate.trim();
    }
    if (isValidTimeString(body.startTime)) {
      store.state.startTime = body.startTime.trim();
    }
    if (body.matchDurationMinutes !== undefined) {
      const d = Number(body.matchDurationMinutes);
      if (Number.isInteger(d) && d >= 10 && d <= 90) {
        store.state.matchDurationMinutes = d;
      }
    }
    if (body.courtsCount !== undefined) {
      const c = Number(body.courtsCount);
      if (Number.isInteger(c) && c >= 1 && c <= 12) {
        store.state.courtsCount = c;
      }
    }

    store.state.matches = autoArrangeScheduledMatches(
      store.state.matches,
      store.state.courtsCount,
      store.state.startTime,
      store.state.matchDurationMinutes,
      undefined,
      store.state.startDate
    );

    await persistAndBroadcast();
    res.json(store.state);
    })
  );

  // Admin adjusts individual match date, time, court, or order
  app.patch(
    '/api/matches/:id/schedule',
    requireAdmin,
    asyncHandler(async (req, res) => {
    const id = req.params.id;
    const matchIdx = store.state.matches.findIndex((m) => m.id === id);
    if (matchIdx === -1) {
      res.status(404).json({ error: 'Không tìm thấy trận đấu.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const current = store.state.matches[matchIdx];
    let scheduledDate = current.scheduledDate || store.state.startDate;
    let scheduledTime = current.scheduledTime;
    let court = current.court;
    let order = current.order;

    if (body.scheduledDate !== undefined) {
      if (!isValidDateString(body.scheduledDate)) {
        res.status(400).json({ error: 'Ngày thi đấu không hợp lệ (định dạng YYYY-MM-DD).' });
        return;
      }
      scheduledDate = body.scheduledDate.trim();
    }

    if (body.scheduledTime !== undefined) {
      if (!isValidTimeString(body.scheduledTime)) {
        res.status(400).json({ error: 'Giờ thi đấu không hợp lệ (định dạng HH:MM).' });
        return;
      }
      scheduledTime = body.scheduledTime.trim();
    }

    if (body.court !== undefined) {
      const c = Number(body.court);
      if (!Number.isInteger(c) || c < 1 || c > 12) {
        res.status(400).json({ error: 'Số sân không hợp lệ (1–12).' });
        return;
      }
      court = c;
    }

    if (body.order !== undefined) {
      const o = Number(body.order);
      if (!Number.isInteger(o) || o < 1 || o > 999) {
        res.status(400).json({ error: 'Thứ tự trận không hợp lệ.' });
        return;
      }
      order = o;
    }

    const updated: Match = {
      ...current,
      scheduledDate,
      scheduledTime,
      court,
      order,
      updatedAt: new Date().toISOString(),
    };
    store.state.matches[matchIdx] = updated;
    await persistAndBroadcast();
    res.json({ match: updated, state: store.state });
    })
  );

  // --- Admin Pair Management (Add / Edit / Delete pairs manually) ---

  const VALID_GROUP_IDS = new Set(['A', 'B', 'C', 'D']);

  function buildValidatedPairPayload(options: {
    category: Category;
    player1Id: string;
    player2Id: string;
    groupId: string;
    excludePairId?: string;
  }): {
    error?: string;
    players?: [Athlete, Athlete];
    tiers?: [SkillTier, SkillTier];
    pairingRule?: import('./src/types.ts').PairingRule;
    combinedSkill?: number;
    groupId?: string;
  } {
    const { category, player1Id, player2Id, groupId, excludePairId } = options;
    if (!VALID_GROUP_IDS.has(groupId)) {
      return { error: 'Bảng đấu không hợp lệ (chọn A, B, C hoặc D).' };
    }
    if (!player1Id || !player2Id || player1Id === player2Id) {
      return { error: 'Vui lòng chọn 2 vận động viên khác nhau.' };
    }
    const a1 = store.state.athletes.find((a) => a.id === player1Id);
    const a2 = store.state.athletes.find((a) => a.id === player2Id);
    if (!a1 || !a2) {
      return { error: 'Không tìm thấy vận động viên đã chọn.' };
    }

    if (!canAthletesFormPair(a1, a2, category)) {
      if (category === 'MD') {
        return {
          error:
            'Nội dung Đôi Nam yêu cầu VĐV Nam hoặc VĐV Nữ có bật quyền đánh nội dung Nam.',
        };
      }
      if (category === 'WD') {
        return {
          error:
            'Nội dung Đôi Nữ yêu cầu VĐV Nữ hoặc VĐV Nam có bật quyền đánh nội dung Nữ.',
        };
      }
      return {
        error:
          'Nội dung Đôi Nam Nữ cần 1 vị trí Nam và 1 vị trí Nữ (VĐV đánh chéo giới có thể đảm nhận vị trí còn lại).',
      };
    }

    const otherCatPairs = store.state.pairs.filter(
      (p) => p.category === category && p.id !== excludePairId
    );
    for (const p of otherCatPairs) {
      if (p.playerIds.includes(a1.id)) {
        return { error: `${a1.name} đã thuộc cặp ${p.name} ở nội dung này.` };
      }
      if (p.playerIds.includes(a2.id)) {
        return { error: `${a2.name} đã thuộc cặp ${p.name} ở nội dung này.` };
      }
    }

    const t1 = resolveAthleteTier(a1);
    const t2 = resolveAthleteTier(a2);
    const ordered: [Athlete, Athlete] =
      TIER_ORDER.indexOf(t1) <= TIER_ORDER.indexOf(t2) ? [a1, a2] : [a2, a1];
    const orderedTiers: [SkillTier, SkillTier] = [
      resolveAthleteTier(ordered[0]),
      resolveAthleteTier(ordered[1]),
    ];
    const pairingRule = derivePairingRule(orderedTiers[0], orderedTiers[1]);
    const combinedSkill = Math.round(((ordered[0].skill + ordered[1].skill) / 2) * 10) / 10;

    return {
      players: ordered,
      tiers: orderedTiers,
      pairingRule,
      combinedSkill,
      groupId,
    };
  }

  function reseedCategoryPairs(category: Category): void {
    const others = store.state.pairs.filter((p) => p.category !== category);
    const cat = store.state.pairs
      .filter((p) => p.category === category)
      .sort((a, b) => b.combinedSkill - a.combinedSkill)
      .map((p, idx) => ({ ...p, seed: idx + 1 }));
    store.state.pairs = [...others, ...cat];
  }

  function appendGroupMatchesForPair(pair: import('./src/types.ts').Pair): Match[] {
    const opponents = store.state.pairs.filter(
      (p) =>
        p.category === pair.category &&
        p.groupId === pair.groupId &&
        p.id !== pair.id
    );
    const now = new Date().toISOString();
    let seq = store.state.matches.reduce((max, m) => Math.max(max, m.order), 0) + 1;
    const rawNew: Match[] = [];

    for (const opp of opponents) {
      const exists = store.state.matches.some(
        (m) =>
          m.category === pair.category &&
          m.stage === 'group' &&
          ((m.pairAId === pair.id && m.pairBId === opp.id) ||
            (m.pairAId === opp.id && m.pairBId === pair.id))
      );
      if (exists) continue;
      rawNew.push({
        id: `${pair.category.toLowerCase()}_m${seq}_${crypto.randomBytes(2).toString('hex')}`,
        order: seq,
        category: pair.category,
        stage: 'group',
        stageLabel: `Bảng ${pair.groupId}`,
        groupId: pair.groupId,
        court: 1,
        scheduledDate: store.state.startDate,
        scheduledTime: store.state.startTime,
        pairAId: pair.id,
        pairBId: opp.id,
        pairAName: pair.name,
        pairBName: opp.name,
        pairASkill: pair.combinedSkill,
        pairBSkill: opp.combinedSkill,
        sets: [{ a: 0, b: 0 }],
        setsWonA: 0,
        setsWonB: 0,
        status: 'scheduled',
        winnerId: null,
        updatedAt: now,
      });
      seq += 1;
    }

    if (rawNew.length === 0) return [];
    const newIds = new Set(rawNew.map((m) => m.id));
    store.state.matches = autoArrangeScheduledMatches(
      [...store.state.matches, ...rawNew],
      store.state.courtsCount,
      store.state.startTime,
      store.state.matchDurationMinutes,
      newIds,
      store.state.startDate
    );
    return store.state.matches.filter((m) => newIds.has(m.id));
  }

  // Add a pair manually (Admin only)
  app.post(
    '/api/pairs',
    requireAdmin,
    asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const category = body.category;
    const player1Id = typeof body.player1Id === 'string' ? body.player1Id.trim() : '';
    const player2Id = typeof body.player2Id === 'string' ? body.player2Id.trim() : '';
    const groupId =
      typeof body.groupId === 'string' ? body.groupId.trim().toUpperCase() : 'A';

    if (!isValidCategory(category)) {
      res.status(400).json({ error: 'Nội dung thi đấu không hợp lệ.' });
      return;
    }

    const validated = buildValidatedPairPayload({
      category,
      player1Id,
      player2Id,
      groupId,
    });
    if (
      validated.error ||
      !validated.players ||
      !validated.tiers ||
      !validated.pairingRule ||
      validated.combinedSkill === undefined ||
      !validated.groupId
    ) {
      res.status(400).json({ error: validated.error ?? 'Dữ liệu cặp đấu không hợp lệ.' });
      return;
    }

    const [p1, p2] = validated.players;
    const now = new Date().toISOString();
    const newPair: import('./src/types.ts').Pair = {
      id: `${category.toLowerCase()}_p_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      category,
      name: `${p1.name} / ${p2.name}`,
      playerIds: [p1.id, p2.id],
      playerNames: [p1.name, p2.name],
      playerSkills: [p1.skill, p2.skill],
      playerTiers: validated.tiers,
      pairingRule: validated.pairingRule,
      combinedSkill: validated.combinedSkill,
      seed: store.state.pairs.filter((p) => p.category === category).length + 1,
      groupId: validated.groupId,
      drawnAt: now,
    };

    store.state.pairs.push(newPair);
    reseedCategoryPairs(category);
    const savedPair = store.state.pairs.find((p) => p.id === newPair.id) ?? newPair;
    const createdMatches = appendGroupMatchesForPair(savedPair);

    // Name-only draw announcement (no match date/time)
    pushNotification({
      id: `notif_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      type: 'draw_complete',
      category,
      title: `Bổ sung cặp đấu · ${CATEGORY_LABELS[category]}`,
      message: `${savedPair.playerNames[0]} [Trình ${savedPair.playerTiers[0]}] ghép cặp cùng ${savedPair.playerNames[1]} [Trình ${savedPair.playerTiers[1]}] (Bảng ${savedPair.groupId}).`,
      speechText: buildPairDrawSpeech(savedPair),
      pairNames: [savedPair.name, `Bảng ${savedPair.groupId}`],
      createdAt: now,
    });

    await persistAndBroadcast();
    res.status(201).json({ pair: savedPair, createdMatches, state: store.state });
    })
  );

  // Edit an existing pair's players or group (Admin only)
  app.put(
    '/api/pairs/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
    const id = req.params.id;
    const idx = store.state.pairs.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Không tìm thấy cặp thi đấu.' });
      return;
    }
    const existing = store.state.pairs[idx];
    const body = (req.body ?? {}) as Record<string, unknown>;
    const player1Id = typeof body.player1Id === 'string' ? body.player1Id.trim() : existing.playerIds[0];
    const player2Id = typeof body.player2Id === 'string' ? body.player2Id.trim() : existing.playerIds[1];
    const groupId =
      typeof body.groupId === 'string'
        ? body.groupId.trim().toUpperCase()
        : existing.groupId;

    const validated = buildValidatedPairPayload({
      category: existing.category,
      player1Id,
      player2Id,
      groupId,
      excludePairId: existing.id,
    });
    if (
      validated.error ||
      !validated.players ||
      !validated.tiers ||
      !validated.pairingRule ||
      validated.combinedSkill === undefined ||
      !validated.groupId
    ) {
      res.status(400).json({ error: validated.error ?? 'Dữ liệu cặp đấu không hợp lệ.' });
      return;
    }

    const [p1, p2] = validated.players;
    const groupChanged = existing.groupId !== validated.groupId;
    const updatedPair: import('./src/types.ts').Pair = {
      ...existing,
      name: `${p1.name} / ${p2.name}`,
      playerIds: [p1.id, p2.id],
      playerNames: [p1.name, p2.name],
      playerSkills: [p1.skill, p2.skill],
      playerTiers: validated.tiers,
      pairingRule: validated.pairingRule,
      combinedSkill: validated.combinedSkill,
      groupId: validated.groupId,
    };

    store.state.pairs[idx] = updatedPair;
    reseedCategoryPairs(existing.category);

    // Sync pair names & skill on existing matches
    store.state.matches = store.state.matches
      .filter((m) => {
        if (
          groupChanged &&
          m.stage === 'group' &&
          m.status === 'scheduled' &&
          (m.pairAId === id || m.pairBId === id)
        ) {
          return false;
        }
        return true;
      })
      .map((m) => {
        if (m.pairAId === id) {
          return { ...m, pairAName: updatedPair.name, pairASkill: updatedPair.combinedSkill };
        }
        if (m.pairBId === id) {
          return { ...m, pairBName: updatedPair.name, pairBSkill: updatedPair.combinedSkill };
        }
        return m;
      });

    if (groupChanged) {
      appendGroupMatchesForPair(updatedPair);
    }

    const savedPair = store.state.pairs.find((p) => p.id === id) ?? updatedPair;
    await persistAndBroadcast();
    res.json({ pair: savedPair, state: store.state });
    })
  );

  // Delete a pair (Admin only)
  app.delete(
    '/api/pairs/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = req.params.id;
      const existing = store.state.pairs.find((p) => p.id === id);
      if (!existing) {
        res.status(404).json({ error: 'Không tìm thấy cặp thi đấu.' });
        return;
      }
      store.state.pairs = store.state.pairs.filter((p) => p.id !== id);
      store.state.matches = store.state.matches.filter(
        (m) => !(m.status === 'scheduled' && (m.pairAId === id || m.pairBId === id))
      );
      reseedCategoryPairs(existing.category);
      await persistAndBroadcast();
      res.json({ state: store.state });
    })
  );

  // Add athlete
  app.post(
    '/api/athletes',
    requireAdmin,
    asyncHandler(async (req, res) => {
      if (store.state.athletes.length >= 120) {
        res.status(400).json({ error: 'Danh sách tối đa 120 vận động viên.' });
        return;
      }
      const parsed = parseAthleteBody((req.body ?? {}) as Record<string, unknown>);
      if (parsed.error || !parsed.value) {
        res.status(400).json({ error: parsed.error ?? 'Dữ liệu không hợp lệ.' });
        return;
      }
      const athlete: Athlete = {
        id: `ath_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
        ...parsed.value,
      };
      store.state.athletes.push(athlete);
      await persistAndBroadcast();
      res.status(201).json({ athlete, state: store.state });
    })
  );

  // Bulk import athletes (Admin only, supports append/merge or replace)
  app.post(
    '/api/athletes/import',
    requireAdmin,
    asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const mode = body.mode === 'replace' ? 'replace' : 'append';
    const rawList = Array.isArray(body.athletes) ? body.athletes : null;
    if (!rawList || rawList.length === 0) {
      res.status(400).json({ error: 'Danh sách vận động viên nhập vào đang trống.' });
      return;
    }
    if (rawList.length > 120) {
      res.status(400).json({ error: 'Mỗi lần nhập tối đa 120 vận động viên.' });
      return;
    }

    const validated: Array<Omit<Athlete, 'id'>> = [];
    for (let i = 0; i < rawList.length; i++) {
      const item = rawList[i];
      if (!item || typeof item !== 'object') {
        res.status(400).json({ error: `Dòng ${i + 1} không hợp lệ.` });
        return;
      }
      const parsed = parseAthleteBody(item as Record<string, unknown>);
      if (parsed.error || !parsed.value) {
        res.status(400).json({ error: `Dòng ${i + 1}: ${parsed.error ?? 'Dữ liệu không hợp lệ.'}` });
        return;
      }
      validated.push(parsed.value);
    }

    let addedCount = 0;
    let updatedCount = 0;

    if (mode === 'replace') {
      const seenNames = new Set<string>();
      const nextAthletes: Athlete[] = [];
      for (const item of validated) {
        const key = item.name.trim().toLowerCase();
        if (seenNames.has(key)) continue;
        seenNames.add(key);
        nextAthletes.push({
          id: `ath_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
          ...item,
        });
      }
      addedCount = nextAthletes.length;
      store.state.athletes = nextAthletes;
      store.state.pairs = [];
      store.state.matches = [];
    } else {
      const existingByName = new Map(
        store.state.athletes.map((a, idx) => [a.name.trim().toLowerCase(), idx])
      );
      for (const item of validated) {
        const key = item.name.trim().toLowerCase();
        const existingIdx = existingByName.get(key);
        if (existingIdx !== undefined) {
          const prev = store.state.athletes[existingIdx];
          store.state.athletes[existingIdx] = { id: prev.id, ...item };
          updatedCount += 1;
        } else {
          if (store.state.athletes.length >= 120) {
            res.status(400).json({ error: 'Vượt quá giới hạn tối đa 120 vận động viên.' });
            return;
          }
          const created: Athlete = {
            id: `ath_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
            ...item,
          };
          existingByName.set(key, store.state.athletes.length);
          store.state.athletes.push(created);
          addedCount += 1;
        }
      }
    }

    await persistAndBroadcast();
    res.status(201).json({
      addedCount,
      updatedCount,
      totalCount: store.state.athletes.length,
      state: store.state,
    });
    })
  );

  // Update athlete
  app.put(
    '/api/athletes/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = req.params.id;
      const idx = store.state.athletes.findIndex((a) => a.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Không tìm thấy vận động viên.' });
        return;
      }
      const parsed = parseAthleteBody((req.body ?? {}) as Record<string, unknown>);
      if (parsed.error || !parsed.value) {
        res.status(400).json({ error: parsed.error ?? 'Dữ liệu không hợp lệ.' });
        return;
      }
      const updated: Athlete = { id, ...parsed.value };
      store.state.athletes[idx] = updated;
      await persistAndBroadcast();
      res.json({ athlete: updated, state: store.state });
    })
  );

  // Delete athlete
  app.delete(
    '/api/athletes/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = req.params.id;
      const before = store.state.athletes.length;
      store.state.athletes = store.state.athletes.filter((a) => a.id !== id);
      if (store.state.athletes.length === before) {
        res.status(404).json({ error: 'Không tìm thấy vận động viên.' });
        return;
      }
      await persistAndBroadcast();
      res.json({ state: store.state });
    })
  );

  // Admin resets a category's pairs/matches to open a fresh member self-draw session
  app.post(
    '/api/draw/:category/reset',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const category = req.params.category;
      if (!isValidCategory(category)) {
        res.status(400).json({ error: 'Nội dung thi đấu không hợp lệ.' });
        return;
      }
      store.state.pairs = store.state.pairs.filter((p) => p.category !== category);
      store.state.matches = store.state.matches.filter((m) => m.category !== category);

      pushNotification({
        id: `notif_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
        type: 'draw_complete',
        category,
        title: `Mở phiên bốc thăm · ${CATEGORY_LABELS[category]}`,
        message: `Quản trị viên đã mở phiên bốc thăm mới cho nội dung ${CATEGORY_LABELS[category]}. Chọn tên vận động viên để bắt đầu bốc thăm ngẫu nhiên!`,
        speechText: `Thông báo mở phiên bốc thăm mới nội dung ${CATEGORY_LABELS[category]}. Mời ban tổ chức và các vận động viên theo dõi kết quả bốc thăm.`,
        createdAt: new Date().toISOString(),
      });

      await persistAndBroadcast();
      res.json({ state: store.state });
    })
  );

  // Admin auto-divides already-drawn pairs across groups so each group has equal per-tier athlete counts
  app.post(
    '/api/draw/:category/rebalance-groups',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const category = req.params.category;
      if (!isValidCategory(category)) {
        res.status(400).json({ error: 'Nội dung thi đấu không hợp lệ.' });
        return;
      }
      const fallbackGroupCount = store.state.categoryDrawConfig?.[category]?.groupCount ?? 2;
      const groupCountRaw = Number(req.body?.groupCount ?? fallbackGroupCount);
      const groupCount = Number.isInteger(groupCountRaw)
        ? Math.min(4, Math.max(1, groupCountRaw))
        : fallbackGroupCount;
      if (store.state.categoryDrawConfig?.[category]) {
        store.state.categoryDrawConfig[category].groupCount = groupCount;
      }

      const result = rebalanceCategoryGroups({
        state: store.state,
        category,
        groupCount,
      });

      if (result.error || !result.updatedPairs || !result.updatedMatches) {
        res.status(400).json({ error: result.error ?? 'Không thể chia bảng tự động lúc này.' });
        return;
      }

      store.state.pairs = result.updatedPairs;
      store.state.matches = result.updatedMatches;

      const summaryText = (result.groupSummaries ?? [])
        .map((g) => `Bảng ${g.groupId}: ${g.pairCount} cặp (${g.tierSummary})`)
        .join(' · ');

      pushNotification({
        id: `notif_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
        type: 'draw_complete',
        category,
        title: `Chia bảng cân bằng trình · ${CATEGORY_LABELS[category]}`,
        message: summaryText,
        createdAt: new Date().toISOString(),
      });

      await persistAndBroadcast();
      res.json({
        groupLetters: result.groupLetters ?? [],
        groupSummaries: result.groupSummaries ?? [],
        state: store.state,
      });
    })
  );

  // Admin bulk random A×D / B×C or balanced draw for a category
  app.post(
    '/api/draw/:category',
    requireAdmin,
    asyncHandler(async (req, res) => {
    const category = req.params.category;
    if (!isValidCategory(category)) {
      res.status(400).json({ error: 'Nội dung thi đấu không hợp lệ.' });
      return;
    }
    const fallbackGroupCount = store.state.categoryDrawConfig?.[category]?.groupCount ?? 2;
    const groupCountRaw = Number(req.body?.groupCount ?? fallbackGroupCount);
    const groupCount = Number.isInteger(groupCountRaw)
      ? Math.min(4, Math.max(1, groupCountRaw))
      : fallbackGroupCount;
    if (store.state.categoryDrawConfig?.[category]) {
      store.state.categoryDrawConfig[category].groupCount = groupCount;
    }
    const pairingModeRaw = req.body?.pairingMode;
    const normalizedMode = pairingModeRaw === 'tier_ad_bc' ? 'tier_balanced' : pairingModeRaw;
    const pairingMode: PairingMode =
      typeof normalizedMode === 'string' && VALID_PAIRING_MODES.has(normalizedMode as PairingMode)
        ? (normalizedMode as PairingMode)
        : 'tier_balanced';
    const parsedAllowedTiers = parseTierArray(req.body?.allowedTiers);
    const allowedTiers =
      parsedAllowedTiers ?? store.state.categoryDrawConfig?.[category]?.allowedTiers;
    if (parsedAllowedTiers && store.state.categoryDrawConfig?.[category]) {
      store.state.categoryDrawConfig[category].allowedTiers = parsedAllowedTiers;
    }
    const shuffleWithinBand = Boolean(req.body?.shuffleWithinBand ?? true);

    const otherPairs = store.state.pairs.filter((p) => p.category !== category);
    const otherMatches = store.state.matches.filter((m) => m.category !== category);
    const maxOrder = otherMatches.reduce((max, m) => Math.max(max, m.order), 0);

    const result = generateCategoryDraw({
      athletes: store.state.athletes,
      category,
      groupCount,
      courtsCount: store.state.courtsCount,
      startDate: store.state.startDate,
      startTime: store.state.startTime,
      matchDurationMinutes: store.state.matchDurationMinutes,
      pairingMode,
      allowedTiers,
      shuffleWithinBand,
      startOrder: maxOrder + 1,
      existingOtherMatches: otherMatches,
    });

    if (result.pairs.length < 2) {
      res.status(400).json({
        error: `Cần ít nhất 2 cặp VĐV đủ điều kiện trong các trình đã chọn để bốc thăm nội dung ${CATEGORY_LABELS[category]}.`,
      });
      return;
    }

    store.state.pairs = [...otherPairs, ...result.pairs];
    store.state.matches = [...otherMatches, ...result.matches];

    const pairNamesSummary = result.pairs
      .map((p) => `${p.playerNames[0]} + ${p.playerNames[1]} (Bảng ${p.groupId})`)
      .join(' · ');

    // Draw result announcement: paired athlete names only (no match date/time)
    pushNotification({
      id: `notif_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      type: 'draw_complete',
      category,
      title: `Kết quả bốc thăm · ${CATEGORY_LABELS[category]}`,
      message: pairNamesSummary,
      speechText: buildBulkDrawSpeech(category, result.pairs),
      createdAt: new Date().toISOString(),
    });

    await persistAndBroadcast();
    res.json({
      pairsCreated: result.pairs.length,
      matchesCreated: result.matches.length,
      unmatchedCount: result.unmatched.length,
      drawnPairs: result.pairs,
      balanceSummary: result.balanceSummary,
      state: store.state,
    });
    })
  );

  // Generate knockout stage (Admin only)
  app.post(
    '/api/knockout/:category',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const category = req.params.category;
      if (!isValidCategory(category)) {
        res.status(400).json({ error: 'Nội dung thi đấu không hợp lệ.' });
        return;
      }

      const created = generateKnockoutMatches(store.state, category);
      if (created.length === 0) {
        res.status(400).json({
          error: 'Chưa đủ bảng đấu hoặc cặp đấu để tạo vòng loại trực tiếp.',
        });
        return;
      }

      store.state.matches = [
        ...store.state.matches.filter((m) => !(m.category === category && m.stage !== 'group')),
        ...created,
      ];

      const isPlayoff = created[0]?.stage === 'playoff';
      const isFinalRoundRobin = created[0]?.stage === 'final_round_robin';
      pushNotification({
        id: `notif_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
        type: 'next_match',
        category,
        court: created[0].court,
        matchId: created[0].id,
        title: isPlayoff
          ? `Vòng loại chéo 3 bảng · ${CATEGORY_LABELS[category]}`
          : isFinalRoundRobin
            ? `Vòng tròn Chung kết · ${CATEGORY_LABELS[category]}`
            : `Vòng loại trực tiếp · ${CATEGORY_LABELS[category]}`,
        message: isPlayoff
          ? `Đã xếp 3 trận loại chéo (1A–2B, 1B–2C, 1C–2A): ${created.map((c) => `${c.stageLabel}: ${c.pairAName} vs ${c.pairBName}`).join(' · ')}. 3 đội thắng vào Vòng tròn Chung kết tranh Nhất, Nhì và Ba.`
          : isFinalRoundRobin
            ? `Đã xếp lịch ${created.length} trận vòng tròn Chung kết giữa 3 đội thắng để tính điểm chọn Nhất, Nhì và Ba.`
            : `Đã xếp lịch ${created.map((c) => `${c.stageLabel} (${c.scheduledTime} · Sân ${c.court}): ${c.pairAName} vs ${c.pairBName}`).join(' · ')}.`,
        speechText: buildCourtCallSpeech(created[0]),
        createdAt: new Date().toISOString(),
      });

      await persistAndBroadcast();
      res.json({ created, state: store.state });
    })
  );

  // Update match score (Admin only)
  app.patch(
    '/api/matches/:id/score',
    requireAdmin,
    asyncHandler(async (req, res) => {
    const id = req.params.id;
    const matchIdx = store.state.matches.findIndex((m) => m.id === id);
    if (matchIdx === -1) {
      res.status(404).json({ error: 'Không tìm thấy trận đấu.' });
      return;
    }

    const match = store.state.matches[matchIdx];
    const wasCompleted = match.status === 'completed';
    const body = (req.body ?? {}) as Record<string, unknown>;

    let matchBestOf: BestOfSets | undefined = match.bestOf;
    if (body.bestOf === null) {
      matchBestOf = undefined;
    } else if (body.bestOf !== undefined) {
      const bVal = Number(body.bestOf);
      if (!isValidBestOf(bVal)) {
        res.status(400).json({ error: 'Số ván đấu phải là 1, 3 hoặc 5.' });
        return;
      }
      matchBestOf = bVal;
    }

    let matchPointsPerSet: number | undefined = match.pointsPerSet;
    if (body.pointsPerSet === null) {
      matchPointsPerSet = undefined;
    } else if (body.pointsPerSet !== undefined) {
      const pVal = Number(body.pointsPerSet);
      if (!isValidPointsPerSet(pVal)) {
        res.status(400).json({ error: 'Điểm thắng mỗi ván phải từ 5 đến 31.' });
        return;
      }
      matchPointsPerSet = pVal;
    }

    const effectiveFormat = getEffectiveMatchFormat(
      { stage: match.stage, bestOf: matchBestOf, pointsPerSet: matchPointsPerSet },
      store.state
    );
    const maxCap = Math.max(30, getSetCapPoints(effectiveFormat.pointsPerSet));

    const parsedSets = parseSets(body.sets, effectiveFormat.bestOf, maxCap);
    if (parsedSets.error || !parsedSets.sets) {
      res.status(400).json({ error: parsedSets.error ?? 'Điểm ván không hợp lệ.' });
      return;
    }

    let court = match.court;
    if (body.court !== undefined) {
      const c = Number(body.court);
      if (!Number.isInteger(c) || c < 1 || c > 12) {
        res.status(400).json({ error: 'Số sân không hợp lệ (1–12).' });
        return;
      }
      court = c;
    }

    let scheduledDate = match.scheduledDate || store.state.startDate;
    if (body.scheduledDate !== undefined) {
      if (!isValidDateString(body.scheduledDate)) {
        res.status(400).json({ error: 'Ngày thi đấu không hợp lệ (YYYY-MM-DD).' });
        return;
      }
      scheduledDate = body.scheduledDate.trim();
    }

    let scheduledTime = match.scheduledTime;
    if (body.scheduledTime !== undefined) {
      if (!isValidTimeString(body.scheduledTime)) {
        res.status(400).json({ error: 'Giờ thi đấu không hợp lệ (HH:MM).' });
        return;
      }
      scheduledTime = body.scheduledTime.trim();
    }

    const evalResult = evaluateMatchSets(
      parsedSets.sets,
      effectiveFormat.bestOf,
      match.pairAId,
      match.pairBId,
      effectiveFormat.pointsPerSet
    );

    let nextStatus: MatchStatus = match.status;
    if (typeof body.status === 'string' && VALID_STATUSES.has(body.status as MatchStatus)) {
      nextStatus = body.status as MatchStatus;
    } else if (evalResult.autoCompleted) {
      nextStatus = 'completed';
    } else {
      const hasAnyPoint = parsedSets.sets.some((s) => s.a > 0 || s.b > 0);
      nextStatus = hasAnyPoint ? 'live' : 'scheduled';
    }

    let winnerId: string | null = evalResult.winnerId;
    if (nextStatus === 'completed' && !winnerId) {
      if (evalResult.setsWonA > evalResult.setsWonB) {
        winnerId = match.pairAId;
      } else if (evalResult.setsWonB > evalResult.setsWonA) {
        winnerId = match.pairBId;
      } else if (body.winnerId === match.pairAId || body.winnerId === match.pairBId) {
        winnerId = body.winnerId as string;
      } else {
        const totalA = parsedSets.sets.reduce((s, x) => s + x.a, 0);
        const totalB = parsedSets.sets.reduce((s, x) => s + x.b, 0);
        if (totalA > totalB) winnerId = match.pairAId;
        else if (totalB > totalA) winnerId = match.pairBId;
      }
    }

    if (nextStatus !== 'completed') {
      winnerId = null;
    }

    const now = new Date().toISOString();
    const updatedMatch: Match = {
      ...match,
      court,
      scheduledDate,
      scheduledTime,
      bestOf: matchBestOf,
      pointsPerSet: matchPointsPerSet,
      sets: parsedSets.sets,
      setsWonA: evalResult.setsWonA,
      setsWonB: evalResult.setsWonB,
      status: nextStatus,
      winnerId,
      updatedAt: now,
      completedAt: nextStatus === 'completed' ? match.completedAt ?? now : undefined,
    };

    store.state.matches[matchIdx] = updatedMatch;

    let notifiedNextMatch: Match | null = null;

    if (!wasCompleted && updatedMatch.status === 'completed') {
      const winnerName =
        updatedMatch.winnerId === updatedMatch.pairAId
          ? updatedMatch.pairAName
          : updatedMatch.winnerId === updatedMatch.pairBId
            ? updatedMatch.pairBName
            : 'Hòa';
      const loserName =
        updatedMatch.winnerId === updatedMatch.pairAId
          ? updatedMatch.pairBName
          : updatedMatch.pairAName;

      pushNotification({
        id: `notif_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
        type: 'match_finished',
        category: updatedMatch.category,
        matchId: updatedMatch.id,
        court: updatedMatch.court,
        title: `Kết thúc · ${CATEGORY_LABELS[updatedMatch.category]} (${updatedMatch.stageLabel})`,
        message: `${winnerName} thắng ${loserName} với tổng tỉ số ${updatedMatch.setsWonA}–${updatedMatch.setsWonB} (${formatSetScoresText(updatedMatch.sets)}).`,
        speechText: buildMatchResultSpeech(updatedMatch),
        pairNames: [updatedMatch.pairAName, updatedMatch.pairBName],
        createdAt: now,
      });

      // Auto-create Final if both Semi-Finals just completed
      if (updatedMatch.stage === 'semi') {
        const semis = store.state.matches.filter(
          (m) => m.category === updatedMatch.category && m.stage === 'semi'
        );
        const existingFinal = store.state.matches.find(
          (m) => m.category === updatedMatch.category && m.stage === 'final'
        );
        if (
          !existingFinal &&
          semis.length === 2 &&
          semis.every((s) => s.status === 'completed' && s.winnerId)
        ) {
          const [sf1, sf2] = semis;
          const p1Id = sf1.winnerId!;
          const p2Id = sf2.winnerId!;
          const p1Name = p1Id === sf1.pairAId ? sf1.pairAName : sf1.pairBName;
          const p2Name = p2Id === sf2.pairAId ? sf2.pairAName : sf2.pairBName;
          const p1Skill = p1Id === sf1.pairAId ? sf1.pairASkill : sf1.pairBSkill;
          const p2Skill = p2Id === sf2.pairAId ? sf2.pairASkill : sf2.pairBSkill;
          const maxOrder = store.state.matches.reduce((max, m) => Math.max(max, m.order), 0);

          const rawFinal: Match = {
            id: `${updatedMatch.category.toLowerCase()}_final_${Date.now().toString(36).slice(-4)}`,
            order: maxOrder + 1,
            category: updatedMatch.category,
            stage: 'final',
            stageLabel: 'Chung kết',
            court: 1,
            scheduledDate: updatedMatch.scheduledDate || store.state.startDate,
            scheduledTime: store.state.startTime,
            pairAId: p1Id,
            pairBId: p2Id,
            pairAName: p1Name,
            pairBName: p2Name,
            pairASkill: p1Skill,
            pairBSkill: p2Skill,
            sets: [{ a: 0, b: 0 }],
            setsWonA: 0,
            setsWonB: 0,
            status: 'scheduled',
            winnerId: null,
            updatedAt: now,
          };
          const newIdSet = new Set([rawFinal.id]);
          store.state.matches = autoArrangeScheduledMatches(
            [...store.state.matches, rawFinal],
            store.state.courtsCount,
            store.state.startTime,
            store.state.matchDurationMinutes,
            newIdSet,
            store.state.startDate
          );
        }
      }

      // Auto-create 3-team Final Round-Robin if all 3 cross-playoff matches just completed
      if (updatedMatch.stage === 'playoff') {
        const existingFrr = store.state.matches.some(
          (m) => m.category === updatedMatch.category && m.stage === 'final_round_robin'
        );
        if (!existingFrr) {
          const createdFrr = generateThreeTeamFinalRoundRobin(
            store.state,
            updatedMatch.category
          );
          if (createdFrr.length > 0) {
            store.state.matches = [...store.state.matches, ...createdFrr];
            pushNotification({
              id: `notif_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
              type: 'next_match',
              category: updatedMatch.category,
              court: createdFrr[0].court,
              matchId: createdFrr[0].id,
              title: `Vòng tròn Chung kết 3 đội · ${CATEGORY_LABELS[updatedMatch.category]}`,
              message: `Đã xác định 3 đội thắng vòng loại chéo và xếp lịch 3 trận Vòng tròn Chung kết tính điểm tranh Nhất, Nhì và Ba.`,
              speechText: buildCourtCallSpeech(createdFrr[0]),
              createdAt: now,
            });
          }
        }
      }

      notifiedNextMatch = findNextMatchForCourt(store.state.matches, updatedMatch);
      if (notifiedNextMatch) {
        const nextNotif = buildNextMatchNotification(notifiedNextMatch, updatedMatch);
        pushNotification({
          ...nextNotif,
          speechText: buildCourtCallSpeech(notifiedNextMatch, updatedMatch),
        });
      }
    }

    await persistAndBroadcast();
    res.json({
      match: updatedMatch,
      notifiedNextMatch,
      state: store.state,
    });
    })
  );

  // Manual court call notification (Admin only)
  app.post(
    '/api/notifications/call',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const matchId = typeof req.body?.matchId === 'string' ? req.body.matchId : '';
      const match = store.state.matches.find((m) => m.id === matchId);
      if (!match) {
        res.status(404).json({ error: 'Không tìm thấy trận đấu để gọi sân.' });
        return;
      }
      const dateShort = formatDateShortVi(match.scheduledDate);
      const whenText = dateShort ? `${dateShort} · ${match.scheduledTime}` : match.scheduledTime;
      const notif: NotificationItem = {
        id: `notif_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
        type: 'court_call',
        category: match.category,
        matchId: match.id,
        court: match.court,
        title: `Thông báo gọi sân · Sân ${match.court} (${whenText})`,
        message: `Mời cặp ${match.pairAName} gặp ${match.pairBName} (${CATEGORY_LABELS[match.category]} · ${match.stageLabel}) khẩn trương vào Sân ${match.court}!`,
        speechText: buildCourtCallSpeech(match),
        pairNames: [match.pairAName, match.pairBName],
        createdAt: new Date().toISOString(),
      };
      pushNotification(notif);
      await persistAndBroadcast();
      res.json({ notification: notif, state: store.state });
    })
  );

  // Reset active tournament to fresh demo data (Admin only; preserves other archived tournaments)
  app.post(
    '/api/tournament/reset-demo',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const fresh = createSeedTournamentState();
      fresh.id = store.state.id;
      store.state = fresh;
      await persistAndBroadcast();
      res.json(store.state);
    })
  );

  // Ensure unmatched /api/* routes always return JSON 404 rather than SPA index.html (200)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint không tồn tại.' });
  });

  // Centralized JSON error handler for /api/* routes
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API route error:', err);
    if (res.headersSent) return;
    const statusCode =
      err &&
      typeof err === 'object' &&
      typeof (err as { statusCode?: unknown }).statusCode === 'number' &&
      (err as { statusCode: number }).statusCode >= 400 &&
      (err as { statusCode: number }).statusCode < 600
        ? (err as { statusCode: number }).statusCode
        : 500;
    const message =
      statusCode === 503 && err instanceof Error && err.message
        ? err.message
        : 'Không thể lưu hoặc đồng bộ dữ liệu lúc này. Vui lòng thử lại.';
    res.status(statusCode).json({ error: message });
  });

  const closeSseClients = (): void => {
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // ignore closed client
      }
    }
    sseClients.clear();
  };

  return { app, closeSseClients };
}

async function startServer(): Promise<void> {
  const persistence = createAutoPersistence();
  const { app, closeSseClients } = createApiAppWithLifecycle(persistence);

  // Mount Vite middleware in dev (loaded dynamically so serverless esbuild doesn't bundle Vite)
  let viteServer: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;
  if (process.env.NODE_ENV !== 'production') {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const viteModuleId = 'vite';
    const viteMod = (await import(viteModuleId)) as typeof import('vite');
    viteServer = await viteMod.createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: disableHmr ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT} (storage: ${persistence.mode})`);
  });

  const shutdown = () => {
    closeSseClients();
    httpServer.close(() => {
      if (viteServer) {
        void viteServer.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

const isDirectRun = (() => {
  if (
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.NETLIFY ||
    process.env.NETLIFY_BLOBS_CONTEXT
  ) {
    return false;
  }
  if (typeof process.argv[1] !== 'string') return false;
  try {
    const metaUrl = typeof import.meta === 'object' ? import.meta.url : undefined;
    if (typeof metaUrl === 'string' && metaUrl.startsWith('file:')) {
      return path.resolve(process.argv[1]) === fileURLToPath(metaUrl);
    }
  } catch {
    // Ignore in CJS serverless bundles where import.meta is empty
  }
  return false;
})();

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
