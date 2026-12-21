import serverless from 'serverless-http';
import { createApiApp } from '../server.ts';
import { createCloudflareKvPersistence, type CloudflareKvNamespaceLike } from '../server/persistence.ts';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  TOURNAMENT_KV: CloudflareKvNamespaceLike;
  ADMIN_PASSCODE?: string;
  SESSION_SECRET?: string;
  GEMINI_API_KEY?: string;
}

type ServerlessHandler = ReturnType<typeof serverless>;
let cachedHandler: ServerlessHandler | null = null;

function getHandler(env: Env): ServerlessHandler {
  // server.ts reads optional secrets from process.env (nodejs_compat).
  if (env.ADMIN_PASSCODE) process.env.ADMIN_PASSCODE = env.ADMIN_PASSCODE;
  if (env.SESSION_SECRET) process.env.SESSION_SECRET = env.SESSION_SECRET;
  if (env.GEMINI_API_KEY) process.env.GEMINI_API_KEY = env.GEMINI_API_KEY;
  if (!cachedHandler) {
    const app = createApiApp(createCloudflareKvPersistence(env.TOURNAMENT_KV));
    cachedHandler = serverless(app);
  }
  return cachedHandler;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }
    if (!env.TOURNAMENT_KV) {
      return Response.json(
        { error: 'Chưa cấu hình binding KV TOURNAMENT_KV cho Worker.' },
        { status: 500 }
      );
    }
    const headers: Record<string, string> = {};
    request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
    let body: string | null = null;
    let isBase64Encoded = false;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const buf = await request.arrayBuffer();
      if (buf.byteLength > 0) {
        body = Buffer.from(buf).toString('base64');
        isBase64Encoded = true;
      }
    }
    const queryStringParameters: Record<string, string> = {};
    url.searchParams.forEach((value, key) => { queryStringParameters[key] = value; });
    try {
      const result: any = await getHandler(env)({
        httpMethod: request.method,
        path: url.pathname,
        rawUrl: request.url,
        rawQuery: url.search.replace(/^\?/, ''),
        headers,
        queryStringParameters,
        body,
        isBase64Encoded,
      } as any, {} as any);
      const resHeaders = new Headers();
      for (const [k, v] of Object.entries(result.headers ?? {})) {
        if (v !== undefined) resHeaders.set(k, String(v));
      }
      for (const [k, vals] of Object.entries(result.multiValueHeaders ?? {})) {
        if (Array.isArray(vals)) vals.forEach((v) => resHeaders.append(k, String(v)));
      }
      resHeaders.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      const status = typeof result.statusCode === 'number' ? result.statusCode : 200;
      if (status === 204 || status === 304) return new Response(null, { status, headers: resHeaders });
      const responseBody = result.isBase64Encoded && typeof result.body === 'string'
        ? Buffer.from(result.body, 'base64')
        : result.body ?? '';
      return new Response(responseBody, { status, headers: resHeaders });
    } catch (err) {
      console.error('Cloudflare Worker API error:', err);
      return Response.json(
        { error: 'Không thể lưu hoặc đồng bộ dữ liệu lúc này. Vui lòng thử lại.' },
        { status: 500 }
      );
    }
  },
};
