import serverless from 'serverless-http';
import { createApiApp } from '../../server.ts';
import { createNetlifyBlobsPersistence } from '../../server/persistence.ts';

type ServerlessHandler = ReturnType<typeof serverless>;

let cachedHandler: ServerlessHandler | null = null;

function getHandler(): ServerlessHandler {
  if (!cachedHandler) {
    const app = createApiApp(createNetlifyBlobsPersistence());
    cachedHandler = serverless(app);
  }
  return cachedHandler;
}

interface LambdaResult {
  statusCode?: number;
  headers?: Record<string, string | number | boolean | undefined>;
  multiValueHeaders?: Record<string, Array<string | number | boolean>>;
  body?: string;
  isBase64Encoded?: boolean;
}

/**
 * Netlify Functions v2 Web Fetch handler.
 * Using v2 ensures Netlify injects the full NETLIFY_BLOBS_CONTEXT (including uncachedEdgeURL)
 * required for strong-consistency Netlify Blobs reads and writes.
 */
export default async function handler(req: Request, context: unknown): Promise<Response> {
  const url = new URL(req.url);
  const headers: Record<string, string> = {};
  req.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });

  let body: string | null = null;
  let isBase64Encoded = false;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const arrayBuf = await req.arrayBuffer();
    if (arrayBuf.byteLength > 0) {
      body = Buffer.from(arrayBuf).toString('base64');
      isBase64Encoded = true;
    }
  }

  const queryStringParameters: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    queryStringParameters[key] = value;
  });

  const lambdaEvent = {
    httpMethod: req.method,
    path: url.pathname,
    rawUrl: req.url,
    rawQuery: url.search.replace(/^\?/, ''),
    headers,
    queryStringParameters,
    body,
    isBase64Encoded,
  };

  const fn = getHandler();
  let result: LambdaResult;
  try {
    result = (await fn(
      lambdaEvent as Parameters<ServerlessHandler>[0],
      (context ?? {}) as Parameters<ServerlessHandler>[1]
    )) as LambdaResult;
  } catch (err) {
    console.error('Netlify function error:', err);
    return new Response(
      JSON.stringify({
        error: 'Không thể lưu hoặc đồng bộ dữ liệu lúc này. Vui lòng thử lại.',
      }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'CDN-Cache-Control': 'no-store',
          'Netlify-CDN-Cache-Control': 'no-store',
          'Surrogate-Control': 'no-store',
          Pragma: 'no-cache',
          Expires: '0',
        },
      }
    );
  }

  const resHeaders = new Headers();
  if (result.headers) {
    for (const [k, v] of Object.entries(result.headers)) {
      if (v !== undefined) {
        resHeaders.set(k, String(v));
      }
    }
  }
  if (result.multiValueHeaders) {
    for (const [k, vals] of Object.entries(result.multiValueHeaders)) {
      if (!Array.isArray(vals)) continue;
      for (const v of vals) {
        resHeaders.append(k, String(v));
      }
    }
  }

  // Strictly prevent Netlify Edge CDN or proxies from caching any /api/* response
  resHeaders.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  resHeaders.set('CDN-Cache-Control', 'no-store');
  resHeaders.set('Netlify-CDN-Cache-Control', 'no-store');
  resHeaders.set('Surrogate-Control', 'no-store');
  resHeaders.set('Pragma', 'no-cache');
  resHeaders.set('Expires', '0');

  const status = typeof result.statusCode === 'number' ? result.statusCode : 200;
  if (status === 204 || status === 304) {
    return new Response(null, { status, headers: resHeaders });
  }

  const responseBody =
    result.isBase64Encoded && typeof result.body === 'string'
      ? Buffer.from(result.body, 'base64')
      : result.body ?? '';

  return new Response(responseBody, { status, headers: resHeaders });
}

export const config = {
  path: '/api/*',
};
