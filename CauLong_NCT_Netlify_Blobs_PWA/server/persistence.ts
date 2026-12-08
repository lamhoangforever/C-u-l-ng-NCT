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

function getNetlifyBlobStore() {
  const siteID = process.env.NETLIFY_SITE_ID?.trim();
  const token = process.env.NETLIFY_AUTH_TOKEN?.trim();
  if (siteID && token) {
    return getStore({
      name: NETLIFY_STORE_NAME,
      siteID,
      token,
      consistency: 'strong',
    });
  }
  // Inside Netlify Functions runtime, credentials are injected automatically
  return getStore({
    name: NETLIFY_STORE_NAME,
    consistency: 'strong',
  });
}

export function createNetlifyBlobsPersistence(): StorePersistence {
  return {
    mode: 'netlify-blobs',
    reloadPerRequest: true,
    async load(): Promise<LegacyPersistedFile | null> {
      const blobStore = getNetlifyBlobStore();
      const raw = await blobStore.get(NETLIFY_BLOB_KEY, { type: 'text' });
      if (!raw || typeof raw !== 'string') return null;
      return JSON.parse(raw) as LegacyPersistedFile;
    },
    async save(data: PersistedFile): Promise<void> {
      const blobStore = getNetlifyBlobStore();
      const payload: PersistedFile = {
        activeTournamentId: data.activeTournamentId,
        tournaments: data.tournaments,
        adminCredential: data.adminCredential,
        sessionSecret: data.sessionSecret,
      };
      await blobStore.set(NETLIFY_BLOB_KEY, JSON.stringify(payload));
    },
  };
}

export function isNetlifyBlobsConfigured(): boolean {
  const isNetlifyRuntime = Boolean(
    process.env.NETLIFY || process.env.NETLIFY_BLOBS_CONTEXT || process.env.AWS_LAMBDA_FUNCTION_NAME
  );
  const hasExplicitCreds = Boolean(
    process.env.NETLIFY_SITE_ID?.trim() && process.env.NETLIFY_AUTH_TOKEN?.trim()
  );
  return isNetlifyRuntime || hasExplicitCreds;
}

export function createAutoPersistence(): StorePersistence {
  if (isNetlifyBlobsConfigured()) {
    return createNetlifyBlobsPersistence();
  }
  return createFilePersistence();
}
