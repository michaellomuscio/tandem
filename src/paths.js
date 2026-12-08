import os from 'node:os';
import path from 'node:path';

export const HOME = process.env.TANDEM_HOME || path.join(os.homedir(), '.tandem');
export const PROFILE = path.join(HOME, 'profile');
export const SOCK = path.join(HOME, 'daemon.sock');
export const ACTIVITY_LOG = path.join(HOME, 'activity.log');
export const DAEMON_LOG = path.join(HOME, 'daemon.log');
export const CONFIG = path.join(HOME, 'config.json');
export const POLICY = path.join(HOME, 'policy.json');
export const SITES = path.join(HOME, 'sites.json');
export const RUNS = path.join(HOME, 'runs');
export const ROUTINES = path.join(HOME, 'routines');
export const OUTBOX = path.join(HOME, 'outbox');
export const START_PAGE = path.join(HOME, 'start.html');
export const TELEGRAM_ENV = path.join(HOME, 'telegram.env');
export const CHROME =
  process.env.TANDEM_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// The person's home folder: what "~" in a routine's save folder stands for. TANDEM_USER_HOME
// points it somewhere else for tests and recordings, so a job that saves "on the Desktop"
// never touches the real one.
export const USER_HOME = process.env.TANDEM_USER_HOME || os.homedir();

export function expand(p) {
  const s = String(p || '');
  if (s === '~') return USER_HOME;
  if (s.startsWith('~/')) return path.join(USER_HOME, s.slice(2));
  return s;
}
