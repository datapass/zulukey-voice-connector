// ZuluKey voice connector: the Worker's request handler. The logic is in lib.js; see README.md.
import { VERSION, config, ready, connectorToken, sameText, zk, mcp, requestDetails, getDetails, cancelRequest } from './lib.js';

// ── HTTP ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '600' };
function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } });
}
// Retell custom functions send {"call": ..., "name": ..., "args": {...}}; GoHighLevel sends the parameters themselves.
function argsOf(body) { return body && typeof body.args === 'object' && body.args ? body.args : (body || {}); }

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const c = config(env);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (request.method === 'OPTIONS' && (path === '/health' || path === '/check')) return new Response(null, { status: 204, headers: CORS });
    if (path === '/health' || path === '/') {
      return json({ ok: true, service: 'zulukey-voice-connector', version: VERSION, configured: ready(c), texting: !!c.twilio }, 200, CORS);
    }
    if (!ready(c)) return json({ error: 'not_configured', message: 'Set ZULUKEY_API_KEY and ZULUKEY_LOCK_SECRET (from your ZuluKey dashboard) in this Worker.' }, 503);
    const auth = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!sameText(auth, await connectorToken(c.lock))) {
      return json({ error: 'unauthorized', message: 'Send the connector token from your ZuluKey dashboard: Authorization: Bearer <token>.' }, 401,
        path === '/check' ? CORS : {});
    }
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
    let body;
    try { body = await request.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }

    try {
      if (path === '/mcp') {
        if (Array.isArray(body)) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Batches are not supported.' } }, 400);
        const out = await mcp(c, body);
        return out ? json(out) : new Response(null, { status: 202 });
      }
      if (path === '/check') {
        const r = await zk(c, 'GET', '/api/v1/agent-requests/zzzzzzzzzzzz');   // an id that never exists: 404 means the key works
        const keyOk = r.status === 404;
        return json({ ok: keyOk, token_ok: true, key_ok: keyOk, texting: !!c.twilio, version: VERSION,
          message: keyOk ? 'Connected.' : r.status === 401 ? 'ZuluKey did not accept ZULUKEY_API_KEY.' : 'ZuluKey answered ' + r.status + '.' }, 200, CORS);
      }
      const route = { '/webhook/request': requestDetails, '/webhook/details': getDetails, '/webhook/cancel': cancelRequest }[path];
      if (route) {
        const r = await route(c, argsOf(body));
        return json({ ok: r.ok, message: r.message, ...(r.data || {}) }, 200);
      }
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      return json({ ok: false, error: 'unreachable', message: 'ZuluKey could not be reached. Try again in a moment.' }, 502);
    }
  },
};
