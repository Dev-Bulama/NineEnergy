import { describe, it, expect } from 'vitest';
import { needsFreshPage, readScriptsNote } from './scripts.jsx';

describe('pages with admin scripts', () => {
  const note = { doc: 'public', fp: { public: 'aaa', app: 'bbb', admin: '' }, chat: true };

  it('reloads only when the next page gets different scripts', () => {
    expect(needsFreshPage('/faqs', note)).toBe(false);
    expect(needsFreshPage('/app/services', note)).toBe(true); // different set
    expect(needsFreshPage('/login', note)).toBe(true); // script-free page
    expect(needsFreshPage('/app/buy/airtime', note)).toBe(true);
  });

  it('leaving a script-free page reloads only if the next page has scripts', () => {
    const free = { doc: null, fp: { public: 'aaa', app: '', admin: '' } };
    expect(needsFreshPage('/app/services', free)).toBe(false);
    expect(needsFreshPage('/app/buy/data', free)).toBe(false);
    expect(needsFreshPage('/', free)).toBe(true);
  });

  it('never reloads when no scripts are set up', () => {
    expect(needsFreshPage('/login', null)).toBe(false);
  });

  it('reads the note the server leaves in the page', () => {
    document.head.innerHTML =
      '<meta name="nine-scripts" content="{&quot;doc&quot;:&quot;app&quot;,&quot;fp&quot;:{}}">';
    expect(readScriptsNote(document)).toEqual({ doc: 'app', fp: {} });
    document.head.innerHTML = '';
    expect(readScriptsNote(document)).toBeNull();
  });
});
