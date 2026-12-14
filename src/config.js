// Settings you can edit by hand. Each file is read fresh when needed, so a change takes
// effect on the next action without restarting anything.
//   config.json  where files go, how you are notified
//   policy.json  what Claude may do on which site
//   sites.json   the sites you have signed in to, for `tandem check`
import fs from 'node:fs';
import path from 'node:path';
import { CLI, ASSISTANT, OPENAI, TELEGRAM_ENV, HOME, CONFIG, POLICY, SITES, OUTBOX, ROUTINES, RUNS, expand } from './paths.js';

const DEFAULT_CONFIG = {
  downloadDir: path.join(HOME, 'downloads'),
  uploadRoots: [OUTBOX],
  runScreenshots: true,
  keepRunsDays: 30,
  notify: {
    mac: true,
    command: '',
    remindMinutes: [5, 15],
    telegram: { enabled: false, chatId: '', tokenFile: OPENAI ? TELEGRAM_ENV : '~/.tandem/telegram.env', buttons: false, apiBase: 'https://api.telegram.org' },
  },
};

const DEFAULT_POLICY = {
  _help: [
    `unlisted: what ${ASSISTANT} may do on sites not named below: "ask", "read" or "blocked".`,
    'sites: per-site mode. "ask" = may act, but you approve anything that looks irreversible.',
    '       "read" = may look and click around, never type, upload or press a risky button. "blocked" = may not open it.',
    'alwaysAsk / neverAsk: button labels per site that always / never need your approval.',
    'A site name also covers its subdomains.',
  ],
  unlisted: 'ask',
  sites: {},
  alwaysAsk: { 'substack.com': ['Continue', 'Publish', 'Send', 'Schedule'] },
  neverAsk: {},
};

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
}

export function ensureFiles() {
  for (const d of [HOME, OUTBOX, ROUTINES, RUNS]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(CONFIG)) writeJson(CONFIG, DEFAULT_CONFIG);
  if (!fs.existsSync(POLICY)) writeJson(POLICY, DEFAULT_POLICY);
  if (!fs.existsSync(SITES)) writeJson(SITES, { sites: {} });
}

export function loadConfig() {
  const c = readJson(CONFIG, {});
  const n = c.notify || {};
  return {
    ...DEFAULT_CONFIG,
    ...c,
    notify: { ...DEFAULT_CONFIG.notify, ...n, telegram: { ...DEFAULT_CONFIG.notify.telegram, ...(n.telegram || {}) } },
  };
}
export function saveConfig(c) { writeJson(CONFIG, c); }

export function loadPolicy() {
  const p = readJson(POLICY, {});
  return {
    unlisted: ['ask', 'read', 'blocked'].includes(p.unlisted) ? p.unlisted : 'ask',
    sites: p.sites && typeof p.sites === 'object' ? p.sites : {},
    alwaysAsk: p.alwaysAsk && typeof p.alwaysAsk === 'object' ? p.alwaysAsk : {},
    neverAsk: p.neverAsk && typeof p.neverAsk === 'object' ? p.neverAsk : {},
  };
}
export function savePolicy(p) { writeJson(POLICY, { _help: DEFAULT_POLICY._help, ...p }); }

export function loadSites() {
  const s = readJson(SITES, {});
  return s.sites && typeof s.sites === 'object' ? s.sites : {};
}
export function saveSites(sites) { writeJson(SITES, { sites }); }

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

// "substack.com" covers "x.substack.com".
export function hostMatches(host, name) {
  // A name may have been written as an address or with a port ("portal.school.org:8443"): only the host counts.
  const n = String(name || '').toLowerCase().trim().replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/^www\./, '').replace(/^\*\./, '');
  return !!n && (host === n || host.endsWith('.' + n));
}

export function lookup(map, host) {
  let best = null;
  let bestLen = -1;
  for (const k of Object.keys(map || {})) {
    if (hostMatches(host, k) && k.length > bestLen) { best = map[k]; bestLen = k.length; }
  }
  return best;
}

// The mode that applies to a URL for a session: blocked | read | ask.
// overlay comes from a routine: { allowSites: [...], mode: 'read' }.
export function modeFor(url, overlay) {
  if (!/^https?:/i.test(url)) return 'ask'; // blank and local start pages
  const host = hostOf(url);
  const policy = loadPolicy();
  let mode = lookup(policy.sites, host) || policy.unlisted;
  if (!['ask', 'read', 'blocked'].includes(mode)) mode = 'ask';
  if (overlay) {
    if (Array.isArray(overlay.allowSites) && overlay.allowSites.length && !overlay.allowSites.some((s) => hostMatches(host, s))) return 'blocked';
    if (overlay.mode === 'read' && mode === 'ask') mode = 'read';
  }
  return mode;
}

export function labelListed(map, host, label) {
  const low = String(label || '').toLowerCase();
  for (const k of Object.keys(map || {})) {
    if (!hostMatches(host, k)) continue;
    for (const entry of [].concat(map[k] || [])) {
      const e = String(entry).toLowerCase().trim();
      if (e && (low === e || new RegExp('(^|\\W)' + e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\W|$)').test(low))) return true;
    }
  }
  return false;
}

// Is this file one Claude may upload? Returns the real path, or throws with the reason.
export function checkUploadPath(p) {
  const cfg = loadConfig();
  const raw = expand(p);
  if (!path.isAbsolute(raw)) throw new Error(`"${p}" must be a full path.`);
  let real;
  try { real = fs.realpathSync(raw); } catch { throw new Error(`There is no file at ${p}.`); }
  if (!fs.statSync(real).isFile()) throw new Error(`${p} is not a file.`);
  for (const root of cfg.uploadRoots || []) {
    let r;
    try { r = fs.realpathSync(expand(root)); } catch { continue; }
    const rel = path.relative(r, real);
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
    if (rel.split(path.sep).some((seg) => seg.startsWith('.'))) throw new Error(`${p} is a hidden file, which Tandem will not upload.`);
    return real;
  }
  throw new Error(
    `${p} is outside the folders Tandem may upload from (${(cfg.uploadRoots || []).join(', ')}). ` +
      `Ask the user to copy the file into one of them, or to add its folder with \`${CLI} allow-upload <folder>\`.`,
  );
}

export function safeName(name, fallback) {
  const base = path.basename(String(name || '')).replace(/[\x00-\x1f/\\:]/g, '_').replace(/^\.+/, '').slice(0, 140);
  return base || fallback;
}

// A path in dir that does not overwrite an existing file.
export function freshPath(dir, name) {
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let p = path.join(dir, name);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${stem} (${i})${ext}`);
  return p;
}

export function downloadDir() {
  return expand(loadConfig().downloadDir || DEFAULT_CONFIG.downloadDir);
}
