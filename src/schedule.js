// Running a routine by itself at set times, using the Mac's own scheduler (launchd).
// Only ever called because a person asked: the `tandem schedule` command or the panel.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROUTINES, OPENAI } from './paths.js';
import { cleanName, readRoutine } from './routines.js';
import { findNode } from './where.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// TANDEM_LAUNCH_AGENTS is for tests: the file is written there and the scheduler is left alone.
const TEST_DIR = process.env.TANDEM_LAUNCH_AGENTS || '';
const agentsDir = () => TEST_DIR || path.join(os.homedir(), 'Library', 'LaunchAgents');
export const plistPath = (name) => path.join(agentsDir(), `com.tandem.routine.${cleanName(name)}.plist`);

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function plistFor(name, opts = {}) {
  const hour = opts.hour === undefined || opts.hour === true ? 7 : Number(opts.hour);
  const minute = opts.minute === undefined || opts.minute === true ? 0 : Number(opts.minute);
  if (!(hour >= 0 && hour <= 23) || !(minute >= 0 && minute <= 59)) throw new Error('Use an hour from 0 to 23 and a minute from 0 to 59.');
  const node = findNode();
  if (!node) throw new Error('Scheduling needs Node.js installed on this Mac (nodejs.org). In the Claude app you can instead ask Claude to run the routine.');
  const one = (extra) => {
    const rows = Object.entries({ ...extra, Hour: hour, Minute: minute }).map(([k, v]) => `      <key>${k}</key><integer>${Number(v)}</integer>`);
    return `    <dict>\n${rows.join('\n')}\n    </dict>`;
  };
  let when;
  if (opts.weekdays) when = [1, 2, 3, 4, 5].map((d) => one({ Weekday: d }));
  else if (opts.weekday !== undefined) when = [one({ Weekday: opts.weekday })];
  else if (opts.day !== undefined) when = [one({ Day: opts.day })];
  else when = [one({})];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.tandem.routine.${xml(name)}</string>
  <key>ProgramArguments</key><array>
    <string>${xml(node)}</string><string>${xml(path.join(root, 'bin', 'tandem.js'))}</string><string>run</string><string>${xml(name)}</string>
  </array>
  <key>StartCalendarInterval</key><array>
${when.join('\n')}
  </array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(process.env.PATH || '')}</string><key>HOME</key><string>${xml(os.homedir())}</string></dict>
  <key>StandardOutPath</key><string>${xml(path.join(ROUTINES, name + '.log'))}</string>
  <key>StandardErrorPath</key><string>${xml(path.join(ROUTINES, name + '.log'))}</string>
</dict></plist>
`;
}

export function schedule(name, opts = {}) {
  const clean = cleanName(name);
  const r = readRoutine(clean);
  if (!r) throw new Error(`There is no routine "${name}".`);
  if (!r.approved) throw new Error(`Approve the routine first, so it can run without asking.`);
  const plist = plistFor(clean, opts);
  const dest = plistPath(clean);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (!TEST_DIR) { try { execFileSync('launchctl', ['bootout', `gui/${process.getuid()}`, dest], { stdio: 'ignore' }); } catch {} }
  fs.writeFileSync(dest, plist);
  if (!TEST_DIR) execFileSync('launchctl', ['bootstrap', `gui/${process.getuid()}`, dest], { stdio: 'ignore' });
  return scheduleOf(clean);
}

export function unschedule(name) {
  const dest = plistPath(name);
  if (!fs.existsSync(dest)) return false;
  if (!TEST_DIR) { try { execFileSync('launchctl', ['bootout', `gui/${process.getuid()}`, dest], { stdio: 'ignore' }); } catch {} }
  fs.rmSync(dest);
  return true;
}

// In words, for lists: "weekdays at 7:00", "every day at 6:30", or '' when not scheduled.
export function scheduleOf(name) {
  if (OPENAI) return ''; // launchd jobs belong to the Claude profile.
  let raw;
  try { raw = fs.readFileSync(plistPath(name), 'utf8'); } catch { return ''; }
  const num = (k) => { const m = new RegExp(`<key>${k}</key><integer>(\\d+)</integer>`).exec(raw); return m ? Number(m[1]) : null; };
  const h = num('Hour');
  const m = num('Minute');
  const at = h === null ? '' : ` at ${h}:${String(m || 0).padStart(2, '0')}`;
  const weekdays = [...raw.matchAll(/<key>Weekday<\/key><integer>(\d+)<\/integer>/g)].map((x) => Number(x[1]));
  const day = num('Day');
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  if (weekdays.length === 5) return `weekdays${at}`;
  if (weekdays.length === 1) return `every ${names[weekdays[0]] || 'week'}${at}`;
  if (day !== null) return `on day ${day} of each month${at}`;
  return `every day${at}`;
}
