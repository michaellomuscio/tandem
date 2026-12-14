// Saved sites and their sign-in health, plus the robots.txt check used before collecting
// many pages.
import { S, Refuse, sleep, attach, settle, logEvent, writeStartPage, requireAccess, cleanUrl } from './core.js';
import { CLI } from './paths.js';
import { signInProbe, detectWall } from './pageside.js';
import { loadSites, saveSites, hostOf } from './config.js';

const LOGIN_URL = /(^|[/._-])(log[-_]?in|sign[-_]?in|signin|sso|auth|authorize|session\/new|accounts)([/._?-]|$)/i;

// Loads a page in a background tab and says whether it looks signed in.
async function probe(ctx, url, marker) {
  requireAccess(ctx.session, url);
  const page = await S.context.newPage();
  const rec = attach(page, ctx.session.id);
  try {
    try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch {
      return { verdict: 'could not load', detail: 'the page did not open' };
    }
    await settle(page);
    await sleep(1200);
    const finalUrl = page.url();
    const p = await page.evaluate(signInProbe, marker || '').catch(() => ({}));
    const wall = await page.evaluate(detectWall).catch(() => null);
    if (wall === 'human-check') return { verdict: 'needs you', detail: 'the site is showing an "are you human" check' };
    if (rec.status === 401 || rec.status === 403) return { verdict: 'needs sign-in', detail: `the site answered ${rec.status}` };
    if (p.password) return { verdict: 'needs sign-in', detail: 'it shows a password field' };
    const moved = hostOf(finalUrl) !== hostOf(url) || new URL(finalUrl).pathname !== new URL(url).pathname;
    if (moved && LOGIN_URL.test(finalUrl.split('?')[0])) return { verdict: 'needs sign-in', detail: `it redirected to ${hostOf(finalUrl)}${new URL(finalUrl).pathname}` };
    if (marker) return p.marker ? { verdict: 'signed in', detail: `found "${marker}"` } : { verdict: 'unclear', detail: `did not find "${marker}" on the page` };
    return { verdict: 'signed in', detail: 'no sign-in prompt appeared' };
  } finally {
    await page.close().catch(() => {});
  }
}

// which: a saved site name, a URL, or empty for every saved site.
export async function checkSite(ctx, which) {
  const sites = loadSites();
  let todo;
  if (!which) todo = Object.keys(sites).map((n) => ({ name: n, ...sites[n] }));
  else if (sites[which]) todo = [{ name: which, ...sites[which] }];
  else todo = [{ name: hostOf(cleanUrl(which)), url: cleanUrl(which), adhoc: true }];
  if (!todo.length) throw new Refuse('No sites are saved yet. The user adds one in the panel (Sites tab, the button "Keep an eye on this sign-in", with the site in front) or with `' + CLI + ' sites add <name> <url>`. You can also pass a url to check one page.');
  const out = [];
  for (const s of todo) {
    let r;
    try { r = await probe(ctx, s.url, s.marker); } catch (e) { r = { verdict: 'not checked', detail: String(e.message || e).split('\n')[0] }; }
    out.push({ name: s.name, ...r });
    logEvent(ctx, null, 'check_sign_in', `${s.name}: ${r.verdict}`);
    if (!s.adhoc) {
      const fresh = loadSites();
      if (fresh[s.name]) { fresh[s.name].status = r.verdict; fresh[s.name].checked = new Date().toISOString(); saveSites(fresh); }
    }
  }
  writeStartPage();
  return out;
}

// ---------------------------------------------------------------- robots.txt

const robotsCache = new Map();

function parseRobots(txt) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const raw of String(txt).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase();
    const v = m[2].trim();
    if (k === 'user-agent') {
      if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(v.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (cur && (k === 'allow' || k === 'disallow') && v) cur.rules.push({ allow: k === 'allow', path: v });
    }
  }
  return (groups.find((g) => g.agents.includes('*')) || { rules: [] }).rules;
}

function ruleMatches(rule, pathname) {
  const re = new RegExp('^' + rule.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*').replace(/\\\$$/, '$'));
  return re.test(pathname);
}

// Returns '' when robots.txt allows the URL for general crawlers, else the rule that bars it.
export async function robotsBars(url) {
  let u;
  try { u = new URL(url); } catch { return ''; }
  if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') {
    if (!process.env.TANDEM_TEST_ROBOTS) return '';
  }
  const key = u.origin;
  let entry = robotsCache.get(key);
  if (!entry || Date.now() - entry.at > 3600000) {
    let rules = [];
    try {
      const r = await fetch(u.origin + '/robots.txt', { signal: AbortSignal.timeout(6000), redirect: 'follow' });
      if (r.ok) rules = parseRobots((await r.text()).slice(0, 500000));
    } catch {}
    entry = { at: Date.now(), rules };
    robotsCache.set(key, entry);
  }
  const target = u.pathname + u.search;
  let best = null;
  for (const r of entry.rules) {
    if (!ruleMatches(r.path, target)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return best && !best.allow ? `Disallow: ${best.path}` : '';
}
