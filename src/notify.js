// Reaching you when Claude needs you: a Mac banner, an optional command of your own, and
// optionally Telegram. Messages carry the reason and the site, never page content.
import fs from 'node:fs';
import https from 'node:https';
import { spawn, execFile } from 'node:child_process';
import { loadConfig } from './config.js';
import { expand, CLI } from './paths.js';

const quiet = () => !!process.env.TANDEM_NO_NOTIFY;

function token(cfg) {
  try {
    const raw = fs.readFileSync(expand(cfg.tokenFile), 'utf8');
    const m = /^\s*(?:export\s+)?TELEGRAM_BOT_TOKEN\s*=\s*["']?([^"'\s]+)/m.exec(raw);
    return m ? m[1] : raw.trim().split(/\s+/)[0] || '';
  } catch {
    return '';
  }
}

function postJson(url, body, viaIp) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const data = JSON.stringify(body);
    const req = https.request(
      {
        host: viaIp || u.hostname,
        servername: u.hostname,
        port: u.port || 443,
        path: u.pathname,
        method: 'POST',
        headers: { host: u.host, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) },
      },
      (res) => {
        let out = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (out += c));
        res.on('end', () => { try { resolve(JSON.parse(out)); } catch { reject(new Error('unreadable reply')); } });
      },
    );
    req.setTimeout(40000, () => req.destroy(new Error('timed out')));
    req.on('error', (e) => reject(new Error(e.code || 'network error')));
    req.end(data);
  });
}

// api.telegram.org can fail to resolve on some networks while everything else works, so a
// failed send is retried once through an address looked up over HTTPS.
async function tg(method, body) {
  const cfg = loadConfig().notify.telegram;
  const tok = token(cfg);
  if (!tok) throw new Error('no Telegram token (run `' + CLI + ' notify setup`)');
  const base = String(cfg.apiBase || 'https://api.telegram.org').replace(/\/$/, '');
  if (!base.startsWith('https:')) {
    // A local stand-in, used by the test suite.
    const r = await fetch(`${base}/bot${tok}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return r.json();
  }
  const url = `${base}/bot${tok}/${method}`;
  try {
    return await postJson(url, body);
  } catch (first) {
    try {
      const host = new URL(base).hostname;
      const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${host}&type=A`, { headers: { accept: 'application/dns-json' } });
      const ip = ((await r.json()).Answer || []).map((a) => a.data).find((d) => /^\d+\.\d+\.\d+\.\d+$/.test(d));
      if (!ip) throw first;
      return await postJson(url, body, ip);
    } catch {
      throw first;
    }
  }
}

export function telegramReady() {
  const cfg = loadConfig().notify.telegram;
  return !!(cfg.enabled && cfg.chatId && token(cfg));
}

export async function sendTelegram(text, buttons) {
  const cfg = loadConfig().notify.telegram;
  const body = { chat_id: cfg.chatId, text, disable_web_page_preview: true };
  if (buttons && cfg.buttons) body.reply_markup = { inline_keyboard: [buttons.map((b) => ({ text: b.text, callback_data: b.data }))] };
  const r = await tg('sendMessage', body);
  if (!r || !r.ok) throw new Error((r && r.description) || 'Telegram refused the message');
  return r.result;
}

// kind: takeover | approval | done | reminder | test
export async function notify({ text, kind, approvalId }) {
  const cfg = loadConfig().notify;
  const results = [];
  if (cfg.mac && process.platform === 'darwin' && !quiet()) {
    execFile('osascript', ['-e', 'on run argv', '-e', 'display notification (item 1 of argv) with title "Tandem browser"', '-e', 'end run', text], () => {});
    results.push('mac');
  }
  if (cfg.command) {
    try {
      const child = spawn('/bin/sh', ['-c', cfg.command], { detached: true, stdio: 'ignore', env: { ...process.env, TANDEM_MESSAGE: text, TANDEM_KIND: kind || '' } });
      child.on('error', () => {});
      child.unref();
      results.push('command');
    } catch {}
  }
  if (cfg.telegram.enabled && cfg.telegram.chatId) {
    try {
      const buttons = approvalId ? [{ text: 'Approve', data: `tandem:${approvalId}:y` }, { text: 'Deny', data: `tandem:${approvalId}:n` }] : null;
      await sendTelegram(text, buttons);
      results.push('telegram');
      if (buttons && cfg.telegram.buttons) startPoller();
    } catch (e) {
      console.error(new Date().toISOString(), 'telegram send failed:', e.message);
    }
  }
  return results;
}

// Reminders: one timer set per open request, cleared when it is answered.
const timers = new Map();
export function remind(key, text) {
  cancelReminders(key);
  const mins = (loadConfig().notify.remindMinutes || []).map(Number).filter((m) => m > 0);
  timers.set(key, mins.map((m) => setTimeout(() => notify({ text: `Still waiting (${m} min): ${text}`, kind: 'reminder' }).catch(() => {}), m * 60000)));
}
export function cancelReminders(key) {
  for (const t of timers.get(key) || []) clearTimeout(t);
  timers.delete(key);
}

// Approve / Deny buttons in Telegram. Off unless notify.telegram.buttons is true, because
// it reads the bot's updates: use it only with a bot nothing else listens on.
let polling = false;
let offset = 0;
let onDecision = null;
let stillPending = () => false;
export function setDecisionHandler(fn, pendingFn) { onDecision = fn; stillPending = pendingFn; }

async function startPoller() {
  if (polling) return;
  polling = true;
  try {
    while (stillPending()) {
      const cfg = loadConfig().notify.telegram;
      if (!cfg.enabled || !cfg.buttons) break;
      let r;
      try { r = await tg('getUpdates', { timeout: 20, offset, allowed_updates: ['callback_query'] }); } catch { await new Promise((x) => setTimeout(x, 5000)); continue; }
      if (!r || !r.ok) { await new Promise((x) => setTimeout(x, 5000)); continue; }
      for (const u of r.result || []) {
        offset = Math.max(offset, u.update_id + 1);
        const q = u.callback_query;
        if (!q) continue;
        const m = /^tandem:([a-z0-9]+):([yn])$/.exec(q.data || '');
        // Only the owner's own account may answer.
        if (!m || String(q.from && q.from.id) !== String(cfg.chatId)) continue;
        const done = onDecision ? onDecision(m[1], m[2] === 'y') : null;
        const reply = done ? (m[2] === 'y' ? 'Approved' : 'Denied') : 'That request is no longer open';
        tg('answerCallbackQuery', { callback_query_id: q.id, text: reply }).catch(() => {});
        if (q.message) tg('editMessageText', { chat_id: q.message.chat.id, message_id: q.message.message_id, text: `${q.message.text}\n\n${reply}.` }).catch(() => {});
      }
    }
  } finally {
    polling = false;
  }
}
