import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import en from '../locales/en.js';

/**
 * Minimal translation layer (Stage 11 scaffolding). English is the only language shipped;
 * new languages are added as locales/<code>.js and listed in LOCALES. Strings use {name}
 * placeholders and a small ICU-style plural: {count, plural, one {# point} other {# points}}.
 */
export const LOCALES = [{ code: 'en', label: 'English', dict: en, htmlLang: 'en-NG' }];
const STORAGE_KEY = 'nine.locale';

function plural(n, forms, locale) {
  const rule = new Intl.PluralRules(locale).select(n);
  return (forms[rule] ?? forms.other ?? '').replace(/#/g, String(n));
}

/** Translate `key` with `dict`, falling back to English and then to the key itself. */
export function translate(dict, key, vars = {}, locale = 'en') {
  const raw = dict[key] ?? en[key] ?? key;
  return raw.replace(
    /\{(\w+), plural, ((?:\w+ \{[^}]*\}\s*)+)\}|\{(\w+)\}/g,
    (_m, pName, pBody, name) => {
      if (name) return vars[name] == null ? `{${name}}` : String(vars[name]);
      const forms = Object.fromEntries(
        [...pBody.matchAll(/(\w+) \{([^}]*)\}/g)].map((x) => [x[1], x[2]]),
      );
      return plural(Number(vars[pName] ?? 0), forms, locale);
    },
  );
}

const pick = (code) => LOCALES.find((l) => l.code === code) || LOCALES[0];
const I18n = createContext(null);

export function I18nProvider({ children }) {
  const [code, setCode] = useState(() => {
    try {
      return pick(localStorage.getItem(STORAGE_KEY)).code;
    } catch {
      return 'en';
    }
  });
  const locale = pick(code);
  useEffect(() => {
    document.documentElement.lang = locale.htmlLang;
  }, [locale]);
  const setLocale = useCallback((next) => {
    setCode(pick(next).code);
    try {
      localStorage.setItem(STORAGE_KEY, pick(next).code);
    } catch {
      /* private mode: keep it for this visit */
    }
  }, []);
  const value = useMemo(
    () => ({
      locale: locale.code,
      setLocale,
      t: (key, vars) => translate(locale.dict, key, vars, locale.htmlLang),
    }),
    [locale, setLocale],
  );
  return <I18n.Provider value={value}>{children}</I18n.Provider>;
}

/** `const { t } = useT(); t('consent.title')`. Works without a provider (English). */
export function useT() {
  return (
    useContext(I18n) || { locale: 'en', setLocale: () => {}, t: (k, v) => translate(en, k, v) }
  );
}
