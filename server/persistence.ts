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
  readonly mode: 'file' | 'netlify-blobs';
  readonly reloadPerRequest: boolean;
  load(): Promise<LegacyPersistedFile | null>;
  save(data: PersistedFile): Promise<void>;
}

const NETLIFY_STORE_NAME = 'badminton-nct-store';
const NETLIFY_BLOB_KEY = 'tournament-store-v1';

function sanitizeEnvValue(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!trimmed) return null;
  // Ignore obvious template placeholders that may be auto-injected in dev environments
  if (
    /^(your_|my_|replace_|example_|placeholder|<.*>)/i.test(trimmed) ||
    /^https?:\/\//i.test(trimmed)
  ) {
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

function getExplicitNetlifyCreds(): { siteID: string; token: string } | null {
  const siteID = sanitizeEnvValue(process.env.NETLIFY_SITE_ID);
  const token = sanitizeEnvValue(process.env.NETLIFY_AUTH_TOKEN);
  if (!siteID || !token) return null;
  return { siteID, token };
}

function getNetlifyBlobStore(consistency: 'strong' | 'eventual' = 'strong') {
  // Always prefer Netlify's native injected Blobs context when running inside Netlify Functions
  if (hasNativeNetlifyBlobsContext()) {
    return getStore({
      name: NETLIFY_STORE_NAME,
      consistency,
    });
  }
  const explicit = getExplicitNetlifyCreds();
  if (explicit) {
    return getStore({
      name: NETLIFY_STORE_NAME,
      siteID: explicit.siteID,
      token: explicit.token,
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

export function createFilePersistence(
  dataFile: string = path.resolve(process.cwd(), 'data', 'tournament-store.json')
): StorePersistence {
  return {
    mode: 'file',
    reloadPerRequest: false,
    async load(): Promise<LegacyPersistedFile | null> {
      if (!fs.existsSync(dataFile)) return null;
      const raw = fs.readFileSync(dataFile, 'utf8');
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
      const tempPath = `${dataFile}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tempPath, dataFile);
    },
  };
}

export function createNetlifyBlobsPersistence(): StorePersistence {
  async function readBlob(consistency: 'strong' | 'eventual'): Promise<LegacyPersistedFile | null> {
    const blobStore = getNetlifyBlobStore(consistency);
    const raw = await blobStore.get(NETLIFY_BLOB_KEY, { type: 'text' });
    if (!raw || typeof raw !== 'string') return null;
    return JSON.parse(raw) as LegacyPersistedFile;
  }

  async function writeBlob(data: PersistedFile, consistency: 'strong' | 'eventual'): Promise<void> {
    const blobStore = getNetlifyBlobStore(consistency);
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
 * NETLIFY_SITE_ID + NETLIFY_AUTH_TOKEN: syncs with Netlify Blobs when reachable,
 * mirrors locally to ./data/tournament-store.json, and gracefully falls back to
 * local file storage if remote credentials are invalid or unreachable.
 */
function createHybridExternalNetlifyPersistence(): StorePersistence {
  const remote = createNetlifyBlobsPersistence();
  const local = createFilePersistence();
  let remoteRetryAfterMs = 0;
  let loggedRemoteFailure = false;

  const canTryRemote = () => Date.now() >= remoteRetryAfterMs;

  const markRemoteFailure = (op: string, err: unknown) => {
    remoteRetryAfterMs = Date.now() + 60_000;
    if (!loggedRemoteFailure) {
      loggedRemoteFailure = true;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        `[persistence] Netlify Blobs ${op} failed outside Netlify runtime (${msg}); falling back to local file store.`
      );
    }
  };

  const markRemoteHealthy = () => {
    remoteRetryAfterMs = 0;
    loggedRemoteFailure = false;
  };

  return {
    mode: 'file',
    reloadPerRequest: false,
    async load(): Promise<LegacyPersistedFile | null> {
      if (canTryRemote()) {
        try {
          const remoteData = await remote.load();
          markRemoteHealthy();
          if (remoteData) {
            return remoteData;
          }
          // Remote store is empty — seed it from existing local file if present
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
              markRemoteFailure('initial seed sync', syncErr);
            }
          }
          return localData;
        } catch (err) {
          markRemoteFailure('load', err);
        }
      }
      return local.load();
    },
    async save(data: PersistedFile): Promise<void> {
      // Always persist locally first so writes never fail in local/preview environments
      await local.save(data);
      if (canTryRemote()) {
        try {
          await remote.save(data);
          markRemoteHealthy();
        } catch (err) {
          markRemoteFailure('save', err);
        }
      }
    },
  };
}

export function isNetlifyBlobsConfigured(): boolean {
  return isNetlifyServerlessRuntime() || Boolean(getExplicitNetlifyCreds());
}

export function createAutoPersistence(): StorePersistence {
  if (isNetlifyServerlessRuntime()) {
    return createNetlifyBlobsPersistence();
  }
  if (getExplicitNetlifyCreds()) {
    return createHybridExternalNetlifyPersistence();
  }
  return createFilePersistence();
}
