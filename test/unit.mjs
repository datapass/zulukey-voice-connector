// Unit tests for the voice connector: no network, no dependencies. node test/unit.mjs
import worker from '../src/index.js';
import { connectorToken, requestSecret, keyCheck, unlock, cleanDetails, parseFields, VERSION } from '../src/lib.js';
let pass = 0, fail = 0;
const ok = (name, c) => { (c ? pass++ : fail++); console.log((c ? 'PASS ' : 'FAIL ') + name); };
const enc = new TextEncoder();

const LOCK = 'L'.repeat(43);
const env = { ZULUKEY_API_KEY: 'zk_agent_' + 'k'.repeat(43), ZULUKEY_LOCK_SECRET: LOCK, ZULUKEY_BASE_URL: 'http://127.0.0.1:9' };
const tok = await connectorToken(LOCK);
const call = (path, { method = 'POST', body, auth = tok, e = env } = {}) => worker.fetch(new Request('https://c.example' + path, {
  method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'Bearer ' + auth } : {}) },
  body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) }), e);

ok('token is stable and depends on the lock secret', tok === await connectorToken(LOCK) && tok !== await connectorToken(LOCK + 'x') && tok.length === 43);
const s1 = await requestSecret(LOCK, 'nonce-aaaaaaaaaaaaaa'), s2 = await requestSecret(LOCK, 'nonce-bbbbbbbbbbbbbb');
ok('per-request keys differ by nonce and are 32 bytes', s1 !== s2 && s1.length === 43 && /^[A-Za-z0-9_-]+$/.test(s1));
ok('key check is SHA-256 hex', /^[0-9a-f]{64}$/.test(await keyCheck(s1)));

// lock exactly as the person's browser does, then unlock
const salt = 'salt123', id = 'abcdefghijkl';
const ikm = await crypto.subtle.importKey('raw', enc.encode(s1), 'HKDF', false, ['deriveKey']);
const k = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(salt), info: enc.encode('zulukey-agent-v1') }, ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('zulukey-agent-v1|' + id) }, k, enc.encode(JSON.stringify({ v: 1, fields: { Email: 'a@b.co' } }))));
const b64 = btoa(String.fromCharCode(...iv, ...ct));
ok('unlocks what the browser locked', (await unlock(s1, salt, id, b64)).Email === 'a@b.co');
let threw = false; try { await unlock(s2, salt, id, b64); } catch { threw = true; }
ok('the wrong key cannot unlock', threw);
threw = false; try { await unlock(s1, salt, 'otherrequest', b64); } catch { threw = true; }
ok('details locked for one request cannot be unlocked as another', threw);
ok('cleanDetails keeps only asked fields and strips control characters',
  JSON.stringify(cleanDetails({ Email: 'x\u0000y\u202e', Other: 'no' }, ['Email', 'Missing'])) === '{"Email":"x y"}');
ok('fields parse from list, string and objects',
  parseFields(['Email', ' Name ']).length === 2 && parseFields('Email, Service address').length === 2
  && parseFields('["Email"]')[0].label === 'Email' && parseFields([{ label: 'Email' }, {}, 3]).length === 1 && parseFields(5).length === 0);

let r = await call('/health', { method: 'GET', auth: null });
let j = await r.json();
ok('health answers without a token and shows no secrets', r.status === 200 && j.configured === true && j.version === VERSION
  && !JSON.stringify(j).includes(LOCK) && r.headers.get('Access-Control-Allow-Origin') === '*');
r = await call('/health', { method: 'GET', auth: null, e: {} });
ok('health says when it is not set up', (await r.json()).configured === false);
r = await call('/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'ping' }, e: {} });
ok('not set up: other endpoints refuse with 503', r.status === 503);
r = await call('/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'ping' }, auth: null });
ok('no token: 401', r.status === 401);
r = await call('/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'ping' }, auth: tok.slice(0, -1) + (tok.endsWith('A') ? 'B' : 'A') });
ok('wrong token: 401', r.status === 401);
r = await call('/mcp', { method: 'GET' });
ok('GET /mcp: 405', r.status === 405);
r = await call('/mcp', { body: '{not json' });
ok('bad JSON: parse error', r.status === 400 && (await r.json()).error.code === -32700);
r = await call('/mcp', { body: { jsonrpc: '2.0', id: 7, method: 'initialize', params: { protocolVersion: '2025-06-18' } } });
j = await r.json();
ok('initialize answers with the client protocol', j.id === 7 && j.result.protocolVersion === '2025-06-18' && j.result.capabilities.tools);
r = await call('/mcp', { body: { jsonrpc: '2.0', method: 'notifications/initialized' } });
ok('notifications get 202 with no body', r.status === 202);
r = await call('/mcp', { body: { jsonrpc: '2.0', id: 2, method: 'tools/list' } });
j = await r.json();
const names = j.result.tools.map((t) => t.name);
ok('tools/list: three tools', JSON.stringify(names) === '["request_details","get_details","cancel_request"]');
ok('no send_to without Twilio', !('send_to' in j.result.tools[0].inputSchema.properties));
r = await call('/mcp', { body: { jsonrpc: '2.0', id: 3, method: 'tools/list' }, e: { ...env, TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't', TWILIO_FROM_NUMBER: '+15125550100' } });
ok('send_to offered with Twilio', 'send_to' in (await r.json()).result.tools[0].inputSchema.properties);
r = await call('/mcp', { body: [{ jsonrpc: '2.0', id: 1, method: 'ping' }] });
ok('batches refused', r.status === 400);
r = await call('/mcp', { body: { jsonrpc: '2.0', id: 4, method: 'nope' } });
ok('unknown method: -32601', (await r.json()).error.code === -32601);
r = await call('/mcp', { body: { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_details', arguments: { request_id: 'bad' } } } });
j = await r.json();
ok('get_details with a bad id is an error the agent can read', j.result.isError && /not valid/.test(j.result.content[0].text));
r = await call('/mcp', { body: { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'request_details', arguments: { fields: [] } } } });
ok('request_details with no fields explains what to send', (await r.json()).result.isError);
r = await call('/webhook/request', { body: { args: { fields: 'Email' } } });
j = await r.json();
ok('ZuluKey unreachable: 502 with a plain message', r.status === 502 && /could not be reached/.test(j.message));
r = await call('/nowhere', { body: {} });
ok('unknown path: 404', r.status === 404);
r = await call('/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'ping' }, e: { ...env, ZULUKEY_BASE_URL: 'http://evil.example' } });
ok('a plain-http ZuluKey address (other than this machine) is refused', r.status === 503);
// a dropped connection during a status check is retried; a collect is not
{
  const { getDetails } = await import('../src/lib.js');
  const real = globalThis.fetch; let n = 0, collects = 0;
  globalThis.fetch = async (url, opt) => {
    if (String(url).endsWith('/collect')) { collects++; return new Response(JSON.stringify({ message: 'gone' }), { status: 410 }); }
    if (++n === 1) throw new TypeError('fetch failed');   // the first status check: the connection drops
    return new Response(JSON.stringify({ status: 'declined', fields: ['Email'] }), { status: 200 });
  };
  const c = { base: 'https://zk.example', apiKey: 'k', lock: LOCK };
  const r = await getDetails(c, { request_id: 'abcdefghijkl.nonce-aaaaaaaaaaaaaa', wait_seconds: 5 }, { pollMs: 10 });
  ok('a dropped status check is retried instead of failing the call', r.ok && r.data.status === 'declined' && n === 2);
  n = 0; globalThis.fetch = async (url) => { n++; throw new TypeError('fetch failed'); };
  let threw = false; try { await getDetails(c, { request_id: 'abcdefghijkl.nonce-aaaaaaaaaaaaaa', wait_seconds: 5 }, { pollMs: 10 }); } catch { threw = true; }
  ok('if ZuluKey stays unreachable, it gives up after a few tries', threw && n === 4);
  globalThis.fetch = real;
}
console.log(`\nvoice connector unit: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
