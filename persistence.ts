import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getStore } from '@netlify/blobs';
import type { TournamentState } from '../src/types.ts';

export interface StoredAdminCredential {
  salt: string;
  hash: string;
  createdAt: string;
}

export interface PersistedFile {
  activeTournamentId: string;
  tournaments: TournamentState[];
  adminCredential: StoredAdminCredential | null;
  sessionSecret?: string;
}

export interface LegacyPersistedFile {
  state?: TournamentState;
  activeTournamentId?: string;
  tournaments?: TournamentState[];
  adminCredential?: StoredAdminCredential | null;
  sessionSecret?: string;
}

export interface StorePersistence {
  readonly mode: 'file' | 'netlify-blobs' | 'cloudflare-kv';
  readonly reloadPerRequest: boolean;
  load(): Promise<LegacyPersistedFile | null>;
  save(data: PersistedFile): Promise<void>;
}

const NETLIFY_STORE_NAME = 'badminton-nct-store';
const NETLIFY_BLOB_KEY = 'tournament-store-v1';

const NETLIFY_SITE_ID_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NETLIFY_SITE_DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.netlify\.app)?$/i;

function sanitizeEnvValue(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!trimmed) return null;
  // Ignore obvious template placeholders that may be auto-injected in dev environments
  if (/^(your_|my_|replace_|example_|placeholder|<.*>)/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function hasNativeNetlifyBlobsContext(): boolean {
  const g = globalThis as { netlifyBlobsContext?: unknown };
  if (typeof g.netlifyBlobsContext === 'string' && g.netlifyBlobsContext.trim().length > 0) {
    return true;
  }
  return Boolean(process.env.NETLIFY_BLOBS_CONTEXT?.trim());
}

function isNetlifyServerlessRuntime(): boolean {
  return Boolean(
    hasNativeNetlifyBlobsContext() ||
      process.env.NETLIFY === 'true' ||
      process.env.AWS_LAMBDA_FUNCTION_NAME
  );
}

interface ParsedExternalNetlifyConfig {
  siteID: string | null;
  siteDomain: string | null;
  token: string;
}

function parseExternalNetlifyConfig(): ParsedExternalNetlifyConfig | null {
  const rawSiteId = sanitizeEnvValue(process.env.NETLIFY_SITE_ID);
  const token = sanitizeEnvValue(process.env.NETLIFY_AUTH_TOKEN);
  if (!rawSiteId || !token) return null;
  if (token.length < 16 || /\s/.test(token)) return null;

  if (NETLIFY_SITE_ID_UUID_RE.test(rawSiteId)) {
    return { siteID: rawSiteId, siteDomain: null, token };
  }

  // Also accept a Netlify site slug (e.g. "caulong-nct") or URL ("https://caulong-nct.netlify.app")
  // and resolve it safely against the hardcoded Netlify REST API.
  let candidate = rawSiteId.toLowerCase();
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      candidate = parsed.hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  candidate = candidate.replace(/\/.*$/, '').trim();
  if (!NETLIFY_SITE_DOMAIN_RE.test(candidate)) {
    return null;
  }
  const siteDomain = candidate.endsWith('.netlify.app') ? candidate : `${candidate}.netlify.app`;
  return { siteID: null, siteDomain, token };
}

async function resolveSiteIdFromNetlifyApi(siteDomain: string, token: string): Promise<string> {
  if (!NETLIFY_SITE_DOMAIN_RE.test(siteDomain)) {
    throw new Error('400 invalid site domain');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    // Hardcoded Netlify API origin (never user-supplied host)
    const res = await fetch(
      `https://api.netlify.com/api/v1/sites/${encodeURIComponent(siteDomain)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      }
    );
    if (!res.ok) {
      throw new Error(`Netlify site lookup failed (${res.status})`);
    }
    const data = (await res.json()) as { id?: unknown };
    if (typeof data.id !== 'string' || !NETLIFY_SITE_ID_UUID_RE.test(data.id)) {
      throw new Error('400 invalid site ID returned by Netlify API');
    }
    return data.id;
  } finally {
    clearTimeout(timeout);
  }
}

function getNetlifyBlobStore(
  consistency: 'strong' | 'eventual' = 'strong',
  explicitCreds?: { siteID: string; token: string } | null
) {
  // Always prefer Netlify's native injected Blobs context when running inside Netlify Functions
  if (hasNativeNetlifyBlobsContext()) {
    return getStore({
      name: NETLIFY_STORE_NAME,
      consistency,
    });
  }
  if (explicitCreds) {
    return getStore({
      name: NETLIFY_STORE_NAME,
      siteID: explicitCreds.siteID,
      token: explicitCreds.token,
      consistency,
    });
  }
  const parsed = parseExternalNetlifyConfig();
  if (parsed?.siteID) {
    return getStore({
      name: NETLIFY_STORE_NAME,
      siteID: parsed.siteID,
      token: parsed.token,
      consistency,
    });
  }
  return getStore({
    name: NETLIFY_STORE_NAME,
    consistency,
  });
}

function isConsistencyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; message?: unknown };
  return (
    e.name === 'BlobsConsistencyError' ||
    (typeof e.message === 'string' && e.message.includes('uncachedEdgeURL'))
  );
}

function isPermanentNetlifyCredentialError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    /\b(400|401|403|404)\b/.test(msg) ||
    /invalid site ID|invalid site domain|unauthorized|forbidden|site not found/i.test(msg)
  );
}

export function createFilePersistence(
  dataFile: string = path.resolve(process.cwd(), 'data', 'tournament-store.json')
): StorePersistence {
  return {
    mode: 'file',
    reloadPerRequest: false,
    async load(): Promise<LegacyPersistedFile | null> {
      if (!fs.existsSync(dataFile)) return null;
      const raw = fs.readFileSync(dataFile, 'utf8');
      if (!raw.trim()) return null;
      return JSON.parse(raw) as LegacyPersistedFile;
    },
    async save(data: PersistedFile): Promise<void> {
      const dir = path.dirname(dataFile);
      fs.mkdirSync(dir, { recursive: true });
      const payload: PersistedFile = {
        activeTournamentId: data.activeTournamentId,
        tournaments: data.tournaments,
        adminCredential: data.adminCredential,
        sessionSecret: data.sessionSecret,
      };
      const uniqueSuffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
      const tempPath = `${dataFile}.${uniqueSuffix}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tempPath, dataFile);
    },
  };
}

export function createNetlifyBlobsPersistence(
  resolveExplicitCreds?: () => Promise<{ siteID: string; token: string } | null>
): StorePersistence {
  async function readBlob(consistency: 'strong' | 'eventual'): Promise<LegacyPersistedFile | null> {
    const creds = resolveExplicitCreds ? await resolveExplicitCreds() : null;
    const blobStore = getNetlifyBlobStore(consistency, creds);
    const raw = await blobStore.get(NETLIFY_BLOB_KEY, { type: 'text', consistency });
    if (!raw || typeof raw !== 'string') return null;
    return JSON.parse(raw) as LegacyPersistedFile;
  }

  async function writeBlob(data: PersistedFile, consistency: 'strong' | 'eventual'): Promise<void> {
    const creds = resolveExplicitCreds ? await resolveExplicitCreds() : null;
    const blobStore = getNetlifyBlobStore(consistency, creds);
    const payload: PersistedFile = {
      activeTournamentId: data.activeTournamentId,
      tournaments: data.tournaments,
      adminCredential: data.adminCredential,
      sessionSecret: data.sessionSecret,
    };
    await blobStore.set(NETLIFY_BLOB_KEY, JSON.stringify(payload));
  }

  return {
    mode: 'netlify-blobs',
    reloadPerRequest: true,
    async load(): Promise<LegacyPersistedFile | null> {
      try {
        return await readBlob('strong');
      } catch (err) {
        if (isConsistencyError(err)) {
          return await readBlob('eventual');
        }
        throw err;
      }
    },
    async save(data: PersistedFile): Promise<void> {
      try {
        await writeBlob(data, 'strong');
      } catch (err) {
        if (isConsistencyError(err)) {
          await writeBlob(data, 'eventual');
          return;
        }
        throw err;
      }
    },
  };
}

/**
 * Hybrid persistence for non-Netlify Node servers configured with explicit
 * NETLIFY_SITE_ID (UUID or site slug/URL) + NETLIFY_AUTH_TOKEN:
 * - Syncs strongly across containers via Netlify Blobs (reloadPerRequest = true)
 * - Mirrors data locally to ./data/tournament-store.json
 * - Cleanly disables remote retries if credentials are permanently rejected (400/401/403/404)
 */
function createHybridExternalNetlifyPersistence(
  config: ParsedExternalNetlifyConfig
): StorePersistence {
  const local = createFilePersistence();
  let resolvedSiteId: string | null = config.siteID;
  let resolvePromise: Promise<string> | null = null;
  let remoteDisabled = false;
  let remoteRetryAfterMs = 0;
  let loggedRemoteFailure = false;

  const resolveCreds = async (): Promise<{ siteID: string; token: string }> => {
    if (resolvedSiteId) {
      return { siteID: resolvedSiteId, token: config.token };
    }
    if (!config.siteDomain) {
      throw new Error('400 invalid site ID');
    }
    if (!resolvePromise) {
      resolvePromise = resolveSiteIdFromNetlifyApi(config.siteDomain, config.token)
        .then((id) => {
          resolvedSiteId = id;
          return id;
        })
        .catch((err) => {
          resolvePromise = null;
          throw err;
        });
    }
    const id = await resolvePromise;
    return { siteID: id, token: config.token };
  };

  const remote = createNetlifyBlobsPersistence(resolveCreds);

  const canTryRemote = () => !remoteDisabled && Date.now() >= remoteRetryAfterMs;

  const markRemoteFailure = (err: unknown) => {
    if (isPermanentNetlifyCredentialError(err)) {
      remoteDisabled = true;
      if (!loggedRemoteFailure) {
        loggedRemoteFailure = true;
        console.log(
          '[persistence] External Netlify Blobs credentials rejected outside Netlify runtime; using local file storage.'
        );
      }
      return;
    }
    remoteRetryAfterMs = Date.now() + 10_000;
    if (!loggedRemoteFailure) {
      loggedRemoteFailure = true;
      console.log(
        '[persistence] External Netlify Blobs temporarily unreachable outside Netlify runtime.'
      );
    }
  };

  const markRemoteHealthy = () => {
    remoteRetryAfterMs = 0;
    loggedRemoteFailure = false;
  };

  return {
    get mode(): 'file' | 'netlify-blobs' | 'cloudflare-kv' {
      return remoteDisabled ? 'file' : 'netlify-blobs';
    },
    get reloadPerRequest(): boolean {
      return !remoteDisabled;
    },
    async load(): Promise<LegacyPersistedFile | null> {
      if (canTryRemote()) {
        try {
          const remoteData = await remote.load();
          markRemoteHealthy();
          if (remoteData) {
            if (Array.isArray(remoteData.tournaments) && remoteData.tournaments.length > 0) {
              try {
                await local.save({
                  activeTournamentId: remoteData.activeTournamentId || remoteData.tournaments[0].id,
                  tournaments: remoteData.tournaments,
                  adminCredential: remoteData.adminCredential ?? null,
                  sessionSecret: remoteData.sessionSecret,
                });
              } catch {
                // Best-effort local mirror only
              }
            }
            return remoteData;
          }
          // Remote store is genuinely empty — seed it from existing local file if present
          const localData = await local.load();
          if (localData && Array.isArray(localData.tournaments) && localData.tournaments.length > 0) {
            try {
              await remote.save({
                activeTournamentId: localData.activeTournamentId || localData.tournaments[0].id,
                tournaments: localData.tournaments,
                adminCredential: localData.adminCredential ?? null,
                sessionSecret: localData.sessionSecret,
              });
            } catch (syncErr) {
              markRemoteFailure(syncErr);
            }
          }
          return localData;
        } catch (err) {
          markRemoteFailure(err);
          if (!remoteDisabled) {
            // Transient network error while remote sync is active: fall back to local mirror on read
            // only if local mirror exists; otherwise propagate error so we don't overwrite cloud data
            const fallback = await local.load();
            if (fallback) return fallback;
            throw err;
          }
        }
      }
      return local.load();
    },
    async save(data: PersistedFile): Promise<void> {
      if (!remoteDisabled) {
        try {
          await remote.save(data);
          markRemoteHealthy();
          try {
            await local.save(data);
          } catch {
            // Best-effort local mirror
          }
          return;
        } catch (err) {
          if (isPermanentNetlifyCredentialError(err)) {
            markRemoteFailure(err);
            // Fall through to local file storage when credentials are permanently invalid
          } else {
            // Transient error: retry once after a short delay before failing the write
            await new Promise((r) => setTimeout(r, 300));
            try {
              await remote.save(data);
              markRemoteHealthy();
              try {
                await local.save(data);
              } catch {
                // Best-effort local mirror
              }
              return;
            } catch (retryErr) {
              markRemoteFailure(retryErr);
              if (!remoteDisabled) {
                throw retryErr;
              }
            }
          }
        }
      }
      await local.save(data);
    },
  };
}

export function isNetlifyBlobsConfigured(): boolean {
  return isNetlifyServerlessRuntime() || Boolean(parseExternalNetlifyConfig());
}

export function createAutoPersistence(): StorePersistence {
  if (isNetlifyServerlessRuntime()) {
    return createNetlifyBlobsPersistence();
  }
  const externalConfig = parseExternalNetlifyConfig();
  if (externalConfig) {
    return createHybridExternalNetlifyPersistence(externalConfig);
  }
  return createFilePersistence();
}

export interface CloudflareKvNamespaceLike {
  get(key: string, type: 'text'): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

const CLOUDFLARE_KV_KEY = 'tournament-store-v1';

export function createCloudflareKvPersistence(
  kv: CloudflareKvNamespaceLike
): StorePersistence {
  return {
    mode: 'cloudflare-kv',
    reloadPerRequest: true,
    async load(): Promise<LegacyPersistedFile | null> {
      const raw = await kv.get(CLOUDFLARE_KV_KEY, 'text');
      if (!raw) return null;
      return JSON.parse(raw) as LegacyPersistedFile;
    },
    async save(data: PersistedFile): Promise<void> {
      const payload: PersistedFile = {
        activeTournamentId: data.activeTournamentId,
        tournaments: data.tournaments,
        adminCredential: data.adminCredential,
        sessionSecret: data.sessionSecret,
      };
      await kv.put(CLOUDFLARE_KV_KEY, JSON.stringify(payload));
    },
  };
}
