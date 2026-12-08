import { connectLambda } from '@netlify/blobs';
import serverless from 'serverless-http';
import { createApiApp } from '../../server.ts';
import { createNetlifyBlobsPersistence } from '../../server/persistence.ts';

let cachedHandler: ReturnType<typeof serverless> | null = null;

function getHandler() {
  if (!cachedHandler) {
    const app = createApiApp(createNetlifyBlobsPersistence());
    cachedHandler = serverless(app);
  }
  return cachedHandler;
}

export const handler = async (event: unknown, context: unknown) => {
  // Attach Netlify Blobs runtime context for v1 Lambda-compatible functions
  if (event && typeof event === 'object') {
    try {
      connectLambda(event as Parameters<typeof connectLambda>[0]);
    } catch {
      // Ignore if running in v2 / explicit env credentials mode
    }
  }
  const fn = getHandler();
  return fn(event as Parameters<typeof fn>[0], context as Parameters<typeof fn>[1]);
};
