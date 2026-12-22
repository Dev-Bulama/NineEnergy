import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { scriptSurface } from '@nine/shared/scripts';

/**
 * Admin-added scripts (chat widgets, analytics) are written into the page by the server, and
 * the page's security policy allows exactly those. A script can't be unloaded, so moving
 * between pages that get different scripts (above all into sign-in, payment, PIN and receipt
 * pages, which get none) loads a fresh page instead of switching in place.
 *
 * The server leaves a note: { doc: surface this page was loaded for, fp: { surface: id of its
 * scripts }, chat: a chatbot is on this page }. No note means no scripts anywhere.
 */
export function readScriptsNote(doc = typeof document === 'undefined' ? null : document) {
  const content = doc?.querySelector('meta[name="nine-scripts"]')?.getAttribute('content');
  if (!content) return null;
  try {
    return JSON.parse(content);
  } catch {
    return null;
  }
}

const NOTE = readScriptsNote();
const scriptsOf = (note, surface) => (surface ? note.fp?.[surface] || '' : '');

/** Would this path get different scripts from the ones loaded on this page? */
export function needsFreshPage(pathname, note = NOTE) {
  if (!note) return false;
  return scriptsOf(note, scriptSurface(pathname)) !== scriptsOf(note, note.doc);
}

/** Is a chatbot widget running on this page (it brings its own chat button)? */
export const chatbotOnPage = () => Boolean(NOTE?.chat);

/** Renders nothing and reloads when the next page needs a different set of scripts. */
export function ScriptBoundary({ children }) {
  const { pathname, search, hash } = useLocation();
  const fresh = needsFreshPage(pathname);
  useEffect(() => {
    if (fresh) window.location.replace(`${pathname}${search}${hash}`);
  }, [fresh, pathname, search, hash]);
  return fresh ? null : children;
}
