import { createContext, useContext, useEffect, useReducer } from 'react';
import { CometChatLocalize } from '@cometchat/chat-uikit-react';

/**
 * Language picker (RTL plan, task RE6.1).
 *
 * The app's language, passed to `<CometChatProvider locale>`. The app — not the kit — also writes
 * `<html lang>` and `<html dir>` from it (see App.tsx), the same path a customer's app takes when
 * it switches to a right-to-left language. Separate from the "Kit direction" switch.
 * Kept in localStorage so a reload keeps the choice.
 */

const STORAGE_KEY = 'cometchat-language';

/** The picker's "System language" choice: the app follows the browser's language. */
export const SYSTEM_LANGUAGE = 'system';

/** The picker's choices: English, Arabic, and the browser's own language. */
export const LANGUAGE_OPTIONS: readonly string[] = ['en-us', 'ar', SYSTEM_LANGUAGE];

/**
 * The language the app runs in for a picker choice, or the choice itself. "System language" is the
 * first of the browser's languages the kit has strings for (or its base language), else English:
 * a Hebrew or Persian browser gets English left to right, not English laid out right to left.
 */
export function resolveLanguage(choice: string): string {
  if (choice !== SYSTEM_LANGUAGE) return choice;
  try {
    return (CometChatLocalize.getSharedInstance() ?? new CometChatLocalize()).getBrowserLanguage();
  } catch {
    return 'en-us';
  }
}

/**
 * `resolveLanguage(choice)`, kept current: while "System language" is picked, a change of the
 * browser's language while the app is open (the window's `languagechange` event) resolves it again.
 * The listener is removed when another language is picked or the component unmounts.
 */
export function useResolvedLanguage(choice: string): string {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (choice !== SYSTEM_LANGUAGE) return undefined;
    window.addEventListener('languagechange', rerender);
    return () => window.removeEventListener('languagechange', rerender);
  }, [choice]);
  return resolveLanguage(choice);
}

/** A picker choice's label: "English", "العربية", or "System language" in the UI language. */
export function getLanguageOptionName(
  choice: string,
  getLocalizedString: (key: string) => string
): string {
  if (choice === SYSTEM_LANGUAGE) return getLocalizedString('language_system');
  if (choice === 'en-us') return getLanguageName('en');
  return getLanguageName(choice);
}

/** A language's name in that language (its endonym), e.g. "Deutsch", "日本語", "العربية". */
export function getLanguageName(language: string): string {
  try {
    const name = new Intl.DisplayNames([language], { type: 'language' }).of(language);
    if (name) return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
  } catch {
    // Unknown or malformed code: fall through and show the code itself.
  }
  return language;
}

/**
 * The stored language, lower-cased like the picker's codes ("AR" → "ar"), or `fallback` when
 * nothing is stored or the value isn't a language tag `Intl` can read. It's read when the app
 * mounts, before the kit has listed its languages, so it isn't checked against that list.
 */
export function readStoredLanguage(fallback: string): string {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)?.trim().toLowerCase();
    if (!stored) return fallback;
    Intl.getCanonicalLocales(stored); // throws on a malformed tag such as "en_us"
    return stored;
  } catch {
    return fallback;
  }
}

export function storeLanguage(language: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Storage blocked (private mode, sandboxed iframe): the picker still works for this session.
  }
}

interface LanguageContextValue {
  /** The picker's choice: a language code or SYSTEM_LANGUAGE. */
  language: string;
  /** The language the app runs in (the choice, resolved; follows the browser for "System"). */
  appLanguage: string;
  setLanguage: (language: string) => void;
}

/**
 * `null` when the shell renders no picker (the Chat Builder and its exported app), so the menu
 * hides it rather than show one that does nothing.
 */
export const LanguageContext = createContext<LanguageContextValue | null>(null);

export const useLanguage = () => useContext(LanguageContext);
