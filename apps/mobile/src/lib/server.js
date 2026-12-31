import { API_URL, HOME_URL, setApiUrl } from '../config';
import { getPref, setPref } from './prefs';
import { clearTokens } from '../auth/storage';

/**
 * Which server the app talks to. The admin sets it on the live site (Admin › Settings ›
 * Mobile app server); the app asks the server it was built for (HOME_URL) at launch and when it
 * comes back to the foreground. Only the home server decides, so two servers can't send the app
 * back and forth. A new server is used only once it answers, and switching signs the user out
 * (accounts on two servers are different accounts).
 */

/** Before the first request: use the server chosen last time. */
export async function loadServer() {
  const saved = await getPref('server');
  if (saved && isAllowed(saved)) setApiUrl(saved);
}

/** https only, unless the build itself talks to a local http server (development, tests). */
// (React Native's URL class can't read parts of an address, so a pattern does it.)
function isAllowed(url) {
  const m = /^(https?):\/\/[a-z0-9.-]+(:\d+)?$/i.exec(String(url));
  return Boolean(m) && (m[1] === 'https' || HOME_URL.startsWith('http:'));
}

async function answers(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${url}/api/v1/bootstrap`, {
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** The home server's answer: { url } from its /bootstrap, or undefined when it can't be reached. */
async function homeChoice(timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${HOME_URL}/api/v1/bootstrap`, {
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!res.ok) return undefined;
    return JSON.parse(await res.text())?.appServer;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Follow the admin's choice. `boot` is the /bootstrap just read from the server in use: when that
 * is the home server it already holds the answer. Returns true when the server changed.
 */
export async function followServerChoice(boot) {
  const choice = API_URL === HOME_URL ? boot?.appServer : await homeChoice();
  if (choice === undefined) return false; // home unreachable or an older server: stay put
  const want = String(choice?.url || HOME_URL).replace(/\/+$/, '');
  if (want === API_URL || !isAllowed(want)) return false;
  if (want !== HOME_URL && !(await answers(want))) return false;
  await clearTokens();
  await setPref('server', want === HOME_URL ? null : want);
  setApiUrl(want);
  return true;
}
