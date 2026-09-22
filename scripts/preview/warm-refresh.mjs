// Local-only design review. No backend, auth provider, database, or messaging service.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createServer } from 'vite';
import { configureMemberFixture, serveMemberFixture, memberReviewLinks } from './member-fixtures.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const appOrigin = 'http://127.0.0.1:5173';
const sessions = new Map();
const now = '2026-09-22T15:00:00.000Z';
const providers = Object.fromEntries(['google', 'apple'].map(id => [id, { id, name: id, type: 'oauth' }]));
const user = { id: 'synthetic-review-only', email: 'preview@example.com', name: 'Preview account', role: 'USER', state: 'VERIFIED_ONBOARDING', emailVerifiedAt: now, createdAt: now, updatedAt: now };
const reviewBar = `<aside id="design-review-label" style="padding:8px 16px;background:#302033;color:#fff;text-align:center;font:14px/1.5 system-ui">Local design preview · Synthetic data only · No messages sent · <a style="color:#fff;text-decoration:underline" href="http://127.0.0.1:4173/review">Review screens</a></aside>`;
const localLinks = `<script>document.addEventListener('DOMContentLoaded',()=>{document.querySelectorAll('a[href]').forEach(a=>{if(a.href.startsWith('https://intake.verami.app/'))a.href=a.href.replace('https://intake.verami.app','${appOrigin}');});});</script>`;
const csp = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws://127.0.0.1:5173; font-src 'self'; frame-src 'none'; form-action 'self'; base-uri 'self'";
function label(html) { return html.replace(/<body([^>]*)>/, `<body$1>${reviewBar}`).replace('</body>', `${localLinks}</body>`); }
// Same isolated, account-bound admission fixture used by the repo's browser tests.
const admissionFixture = `<script>localStorage.setItem('verami:launch-gate',JSON.stringify({mode:'IN_PILOT',allowed:true,checkedAt:Date.now(),userId:'synthetic-review-only',inviteRequired:false,verifiedState:'TX'}));</script>`;
function json(res, body, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); }
async function body(req) { let text = ''; for await (const chunk of req) { text += chunk; if (text.length > 1_000_000) throw new Error('Fixture request too large'); } return text; }
function session(req, res) {
  let id = /(?:^|; )verami_design_preview=([a-f0-9-]+)/.exec(req.headers.cookie || '')?.[1];
  if (!sessions.has(id)) {
    id = randomUUID();
    sessions.set(id, { signedIn: false, scenario: 'login', draft: null, phoneVerified: false });
    res.setHeader('Set-Cookie', `verami_design_preview=${id}; Path=/; HttpOnly; SameSite=Strict`);
  }
  return sessions.get(id);
}
async function fixture(req, res, next) {
  const url = new URL(req.url, appOrigin);
  const p = url.pathname;
  if (!p.startsWith('/api/') && !p.startsWith('/v1/') && p !== '/me' && p !== '/__fixture') return next();
  const state = session(req, res);
  if (p === '/__fixture') {
    state.scenario = url.searchParams.get('state') || 'account';
    state.signedIn = ['account', 'draft-error', 'save-error'].includes(state.scenario);
    state.draft = null;
    state.phoneVerified = false;
    const memberPath = configureMemberFixture(state);
    res.writeHead(302, { Location: memberPath ?? (state.signedIn ? '/intake/account' : '/login?callbackUrl=%2Fdashboard') });
    return res.end();
  }
  if (p === '/api/auth/session') {
    if (state.scenario === 'loading') await new Promise(resolve => setTimeout(resolve, 12_000));
    return json(res, state.signedIn ? { user: { ...user, ...(state.complete ? { intakeComplete: true } : {}) }, backendToken: 'local-synthetic-token' } : {});
  }
  if (p === '/api/auth/providers') return json(res, state.scenario === 'unavailable' ? {} : providers);
  if (p === '/api/auth/csrf') return json(res, { csrfToken: 'local-fixture' });
  if (p.startsWith('/api/auth/signin/')) {
    if (state.scenario === 'login-error') return json(res, { error: 'Synthetic sign-in error' }, 503);
    const data = new URLSearchParams(await body(req));
    state.signedIn = true;
    const target = data.get('callbackUrl') || '/intake/account';
    return json(res, { url: target.startsWith('/') && !target.startsWith('//') ? target : '/intake/account' });
  }
  if (p === '/api/auth/signout') { state.signedIn = false; return json(res, { url: '/login' }); }
  if (p === '/v1/csrf-token') return json(res, { ok: true, csrfEnabled: false });
  if (p === '/v1/launch/status') return json(res, req.method === 'GET'
    ? { regionKey: 'texas', name: 'Texas', mode: 'PUBLIC', inviteRequired: false, radiusMiles: 40 }
    : { allowed: true, mode: 'IN_PILOT', reason: 'IN_PILOT', needsWaitlist: false, inviteAccepted: false, riskFlags: [], reasonCodes: ['GPS_IN_PILOT'], recommendedNextStep: 'CONTINUE', pilotRegionName: 'Texas' });
  if (p === '/me') return state.signedIn ? json(res, {
    user: { ...user, ...(state.complete ? { intakeComplete: true } : {}), phone: state.phoneVerified ? '+12125550123' : null, phoneVerifiedAt: state.phoneVerified ? now : null },
    profile: null, intake: state.complete ? { status: 'SUBMITTED' } : null, features: { canAccessIntake: true, canUseMessaging: false, canSeeDiscovery: false, profileStatus: 'VERIFIED_ONBOARDING' }, nextStep: state.complete ? 'DASHBOARD' : 'COMPLETE_INTAKE',
  }) : json(res, { error: 'UNAUTHORIZED' }, 401);
  if (p === '/v1/intake/status') return json(res, { progressPercent: state.complete ? 100 : 0, nextStepPath: state.complete ? '/dashboard' : '/intake/account', isComplete: Boolean(state.complete) });
  if (p === '/v1/intake/draft') return state.scenario === 'draft-error' ? json(res, { error: 'Synthetic draft unavailable' }, 503) : json(res, { ok: true, draft: state.draft, updatedAt: state.draft ? now : null });
  if (p === '/v1/intake/save-draft') {
    if (state.scenario === 'save-error') return json(res, { message: 'Synthetic save failure. Your changes have not been saved.' }, 503);
    state.draft = JSON.parse(await body(req)).draft;
    return json(res, { ok: true, draft: state.draft, updatedAt: now });
  }
  if (await serveMemberFixture(req, res, state, json)) return;
  if (p === '/api/identity/status') return json(res, { phoneVerified: state.phoneVerified, phoneVerifiedAt: state.phoneVerified ? now : null, selfieStatus: 'not_started', selfieReviewReason: null });
  if (p === '/api/identity/phone/start') return json(res, { ok: true });
  if (p === '/api/identity/phone/check') {
    const data = JSON.parse(await body(req));
    if (data.code !== '123456') return json(res, { message: 'Synthetic code incorrect. Use 123456 for this local preview.' }, 400);
    state.phoneVerified = true;
    return json(res, { ok: true, phoneVerified: true });
  }
  // Unknown endpoints fail closed. This server never proxies to a real API.
  return json(res, { message: 'This integration is not available in the local design preview.' }, 501);
}

// Ignore all private .env files and inherited VITE settings for this process only.
for (const key of Object.keys(process.env)) if (key.startsWith('VITE_')) delete process.env[key];
process.env.VITE_API_BASE_URL = appOrigin;
process.env.VITE_MEMBER_API_BASE_URL = appOrigin;
process.chdir(path.join(root, 'apps/web'));
const vite = await createServer({
  root: path.join(root, 'apps/web'), envDir: false,
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  plugins: [{ name: 'local-design-fixtures', configureServer(server) {
    server.middlewares.use((req, res, next) => {
      res.setHeader('Content-Security-Policy', csp);
      res.setHeader('Permissions-Policy', 'camera=(), microphone=()');
      fixture(req, res, next).catch(() => json(res, { message: 'Local fixture error' }, 500));
    });
  }, transformIndexHtml: { order: 'post', handler: html => label(html).replace('</head>', `${admissionFixture}</head>`) } }],
});
await vite.listen();

const review = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Verami design review</title><body style="font:18px/1.7 system-ui;max-width:760px;margin:40px auto;padding:24px;color:#302033;background:#fff8f2"><h1>Verami, a warmer hello.</h1><p>Local review only. All account states are synthetic. No email, SMS, real sign-in, or payments. Use fictional details only; drafts live in server memory until restart.</p><p><a href="/evidence/review.html">Open the before/after screenshot gallery</a> · <a href="/baseline">Browse the original homepage</a></p><ol><li><a href="/">A · Warm Spark homepage</a></li><li><a href="/?direction=lilac">B · Fresh Lilac hero (same copy and links)</a></li><li><a href="${appOrigin}/__fixture?state=login">Login · simulated Google / Apple buttons</a></li><li><a href="${appOrigin}/__fixture?state=account">First intake · synthetic account</a> (code: 123456)</li><li><a href="${appOrigin}/visual-preview.html">Existing introduction card · fictional example</a></li></ol><p>Other states: <a href="${appOrigin}/__fixture?state=login-error">Sign-in error</a> · <a href="${appOrigin}/__fixture?state=unavailable">Unavailable</a> · <a href="${appOrigin}/__fixture?state=loading">Session loading</a> · <a href="${appOrigin}/__fixture?state=draft-error">Draft load error</a> · <a href="${appOrigin}/__fixture?state=save-error">Save error</a></p><p>Opening an account fixture simulates an already eligible account, as in existing browser tests. The real app's gates are unchanged. Homepage links open the existing local eligibility, waitlist, and login screens.</p></body></html>`;
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };
const landingRoot = path.join(root, 'landing');
const landing = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1:4173');
    res.setHeader('Content-Security-Policy', csp);
    if (url.pathname === '/review') { res.writeHead(200, { 'Content-Type': mime['.html'] }); return res.end(review.replace('</body>', `<h2>Continue the journey</h2><p><a href="/evidence/p2-review.html">New: compare the continued Warm Spark screens</a></p><p>All states below use fictional accounts. Assessment prompts retain repository wording, but ordering and responses here are layout fixtures, with no scoring. Camera and microphone access are disabled in this preview.</p><ol>${memberReviewLinks}</ol></body>`)); }
    if (url.pathname === '/baseline') {
      const original = await readFile(path.join(root, 'output/playwright/warm-refresh/baseline-index.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': mime['.html'] }); return res.end(label(original));
    }
    const artifact = /^\/evidence\/([a-zA-Z0-9.-]+\.(?:png|html|json))$/.exec(url.pathname)?.[1];
    if (artifact) {
      const data = await readFile(path.join(root, 'output/playwright/warm-refresh', artifact));
      res.writeHead(200, { 'Content-Type': mime[path.extname(artifact)] || 'application/json' }); return res.end(data);
    }
    let target = path.resolve(landingRoot, `.${decodeURIComponent(url.pathname)}`);
    if (!target.startsWith(landingRoot + path.sep) && target !== landingRoot) { res.writeHead(403); return res.end(); }
    if ((await stat(target).catch(() => null))?.isDirectory()) target = path.join(target, 'index.html');
    else if (!path.extname(target)) target += '.html';
    const data = await readFile(target);
    res.writeHead(200, { 'Content-Type': mime[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(target.endsWith('.html') ? label(data.toString()) : data);
  } catch { res.writeHead(404); res.end('Not found'); }
});
landing.listen(4173, '127.0.0.1', () => console.log('Local design review: http://127.0.0.1:4173/review'));
async function close() { landing.close(); await vite.close(); process.exit(); }
process.on('SIGINT', close);
process.on('SIGTERM', close);
