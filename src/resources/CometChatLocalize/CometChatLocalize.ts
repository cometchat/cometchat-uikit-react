/**
 * CometChatLocalize — core localization service class.
 *
 * Simple key-value lookup with fallback language support.
 * React integration is in LocaleProvider.
 */

import { translationResources } from './translations';
import type {
  CometChatLocalizeInstance,
  TranslateFunction,
  TDateTimeParser,
  TDateTimeParserInput,
  MissingKeyHandler,
  LocalizationSettings,
} from './localize.types';
import type { CometChatDateFormatConfig } from '../../components/base/CometChatDate/CometChatDate.types';
import { formatDateWithConfig } from './dateFormat.utils';
import { getLanguageDirection } from '../../utils/layoutDirection';

const DEFAULT_LNG = 'en-us';

export interface CometChatLocalizeOptions {
  language?: string;
  translationsForLanguage?: Record<string, string>;
  fallbackLanguage?: string;
}

export class CometChatLocalize implements CometChatLocalizeInstance {
  private static _sharedInstance: CometChatLocalize | null = null;

  /**
   * Returns the shared CometChatLocalize instance (set by LocaleProvider on mount).
   * Use this in non-React code (plugins, utilities) to access `getLocalizedString()` without a hook.
   */
  static getSharedInstance(): CometChatLocalize | null {
    return CometChatLocalize._sharedInstance;
  }

  /**
   * Called by LocaleProvider to register the active instance for static access.
   */
  static setSharedInstance(instance: CometChatLocalize) {
    CometChatLocalize._sharedInstance = instance;
  }

  /**
   * Returns the writing direction of a language: `'rtl'` for every language written in a
   * right-to-left script (Arabic, Hebrew, Persian, Urdu, Pashto, Sindhi, Sorani Kurdish, Uyghur,
   * Yiddish, Dhivehi…, and tags such as `pa-Arab`), in any region (e.g. `ar-SA`); otherwise `'ltr'`.
   *
   * With no argument, uses the language the kit's strings are shown in (`'en-us'` before one is
   * set): a language with no strings of its own shows the fallback language's, and returns its
   * direction.
   *
   * This only reports the direction; it changes nothing. The kit never sets the app's direction:
   * apps set `<html dir>` themselves, or use `UIKitSettingsBuilder.setLayoutDirection()`.
   *
   * @example
   * ```typescript
   * document.documentElement.dir = CometChatLocalize.getDirection('ar'); // 'rtl'
   * ```
   */
  static getDirection(language?: string): 'ltr' | 'rtl' {
    return getLanguageDirection(
      language ?? CometChatLocalize._sharedInstance?.getDisplayedLanguage() ?? DEFAULT_LNG
    );
  }

  currentLanguage: string;
  private fallbackLanguage: string;
  private translations: Record<string, Record<string, string>>;
  private setLanguageCallback: (t: TranslateFunction) => void = () => {
    /* noop */
  };

  private missingKeyHandler: MissingKeyHandler | undefined;
  private timezone: string | undefined;
  private disableDateTimeLocalization = false;
  private disableAutoDetection = false;
  private calendarObject: CometChatDateFormatConfig | undefined;

  t: TranslateFunction = (key: string) => key;
  tDateTimeParser: TDateTimeParser;

  constructor(options: CometChatLocalizeOptions = {}) {
    this.currentLanguage = (options.language ?? DEFAULT_LNG).toLowerCase();
    this.fallbackLanguage = (options.fallbackLanguage ?? DEFAULT_LNG).toLowerCase();

    // Flatten the nested { lang: { translation: { key: value } } } structure to { lang: { key: value } }
    this.translations = {};
    for (const [lang, namespaces] of Object.entries(translationResources)) {
      this.translations[lang] = namespaces.translation ?? {};
    }

    // Merge custom translations if provided
    if (options.translationsForLanguage) {
      const existing = this.translations[this.currentLanguage] ?? {};
      this.translations[this.currentLanguage] = { ...existing, ...options.translationsForLanguage };
    }

    // Create the getLocalizedString() function
    this.t = this.createTranslateFunction();

    this.tDateTimeParser = (input?: TDateTimeParserInput) => (input ? new Date(input) : new Date());
  }

  /**
   * Creates the translate function bound to the current language and fallback settings.
   */
  private createTranslateFunction(): TranslateFunction {
    // A regional language with no translation of its own reads its base language's strings
    // ('ar-sa' → 'ar', 'pt-br' → 'pt') before the fallback language, so 'ar-SA' shows Arabic in
    // the right-to-left layout its direction gives it, not English. Traditional Chinese (Hong Kong,
    // Macau, the Hant script) reads the Traditional strings ('zh-tw'), not the Simplified ones.
    const traditionalChinese = /^zh-(hk|mo|hant)(-|$)/i.test(this.currentLanguage);
    const baseLanguage = traditionalChinese
      ? 'zh-tw'
      : (this.currentLanguage.split('-')[0] ?? this.currentLanguage);
    const ownLanguages =
      baseLanguage !== this.currentLanguage
        ? [this.currentLanguage, baseLanguage]
        : [this.currentLanguage];
    // The string in the shown language itself (not the fallback language), and whether the app
    // changed it (addTranslation, translationsForLanguage). localizeCount uses it to keep an app's
    // own wording of the counts it had before the plural keys.
    const lookupOwnLanguage = (key: string): { text: string; custom: boolean } | undefined => {
      for (const lang of ownLanguages) {
        const text = this.translations[lang]?.[key];
        if (text !== undefined) {
          return { text, custom: text !== translationResources[lang]?.translation?.[key] };
        }
      }
      return undefined;
    };
    const translate = (key: string): string => {
      const result =
        this.translations[this.currentLanguage]?.[key] ??
        (baseLanguage !== this.currentLanguage
          ? this.translations[baseLanguage]?.[key]
          : undefined) ??
        this.translations[this.fallbackLanguage]?.[key];

      if (result !== undefined) {
        return result;
      }

      // Key not found — invoke missing key handler if configured
      if (this.missingKeyHandler) {
        const handlerResult = this.missingKeyHandler(key);
        if (typeof handlerResult === 'string') {
          return handlerResult;
        }
      }

      return key;
    };
    return Object.assign(translate, { lookupOwnLanguage });
  }

  init(settings: LocalizationSettings = {}) {
    if (settings.fallbackLanguage !== undefined) {
      this.fallbackLanguage = settings.fallbackLanguage.toLowerCase();
    }
    if (settings.translationsForLanguage !== undefined) {
      this.addTranslation(settings.translationsForLanguage);
    }
    if (settings.timezone !== undefined) {
      this.timezone = settings.timezone;
    }
    if (settings.calendarObject !== undefined) {
      this.calendarObject = settings.calendarObject;
    }
    if (settings.disableAutoDetection !== undefined) {
      this.disableAutoDetection = settings.disableAutoDetection;
    }
    if (settings.disableDateTimeLocalization !== undefined) {
      this.disableDateTimeLocalization = settings.disableDateTimeLocalization;
    }
    if (settings.missingKeyHandler !== undefined) {
      this.missingKeyHandler = settings.missingKeyHandler;
    }

    // Recreate getLocalizedString() to pick up any new fallback/handler settings
    this.t = this.createTranslateFunction();

    // Set language last so the recreated getLocalizedString() already has the updated fallback/handler
    if (settings.language !== undefined) {
      this.setCurrentLanguage(settings.language);
    }
  }

  getTranslators() {
    return { t: this.t, tDateTimeParser: this.tDateTimeParser };
  }

  /**
   * Adds translations for one or more languages. Existing keys are overwritten.
   */
  addTranslation(resources: Record<string, Record<string, string>>) {
    for (const [language, translations] of Object.entries(resources)) {
      const lang = language.toLowerCase();
      if (!this.translations[lang]) {
        this.translations[lang] = translations;
      } else {
        this.translations[lang] = { ...this.translations[lang], ...translations };
      }
    }
  }

  /**
   * Sets the active language and recreates the getLocalizedString() function.
   */
  setCurrentLanguage(language: string) {
    this.currentLanguage = language.toLowerCase();
    this.t = this.createTranslateFunction();
    this.setLanguageCallback(this.t);
  }

  /**
   * Returns the currently active language code.
   */
  getCurrentLanguage(): string {
    return this.currentLanguage;
  }

  /**
   * Language codes that currently have at least one registered translation.
   */
  getAvailableLanguages(): string[] {
    return Object.keys(this.translations);
  }

  /**
   * Whether a key resolves — in the given language, or failing that in the fallback.
   */
  hasTranslation(key: string, language?: string): boolean {
    const lang = (language ?? this.currentLanguage).toLowerCase();
    // The same languages getLocalizedString() reads: the language, its base ('ar-sa' → 'ar';
    // Traditional Chinese → 'zh-tw'), then the fallback.
    const base = /^zh-(hk|mo|hant)(-|$)/i.test(lang) ? 'zh-tw' : (lang.split('-')[0] ?? lang);
    return (
      this.translations[lang]?.[key] !== undefined ||
      this.translations[base]?.[key] !== undefined ||
      this.translations[this.fallbackLanguage]?.[key] !== undefined
    );
  }

  registerSetLanguageCallback(callback: (t: TranslateFunction) => void) {
    this.setLanguageCallback = callback;
  }

  // --- Date/time configuration getters ---

  /**
   * Returns the configured IANA timezone string, or undefined if not set.
   */
  getTimezone(): string | undefined {
    return this.timezone;
  }

  /**
   * Returns the locale language for date formatting.
   * Returns "en-US" when disableDateTimeLocalization is true, otherwise the current language,
   * except for `'ar'`, which returns `'ar-u-nu-arab'` so dates and counts use Arabic-Indic digits
   * (a regional tag such as `'ar-EG'` is returned as it is).
   */
  getDateLocaleLanguage(): string {
    if (this.disableDateTimeLocalization) {
      return 'en-US';
    }
    // Arabic dates and times in Arabic digits ("٠٦:٢٨ م"), as iOS formats them. The browser's
    // locale data gives plain 'ar' Latin digits; a regional tag ('ar-SA', 'ar-MA') keeps its own.
    if (this.currentLanguage === 'ar') return 'ar-u-nu-arab';
    return this.currentLanguage;
  }

  /**
   * Returns the stored calendar object configuration, or undefined if not set.
   */
  getCalendarObject(): CometChatDateFormatConfig | undefined {
    return this.calendarObject;
  }

  /**
   * Formats a Unix timestamp (seconds) using a CometChatDateFormatConfig.
   *
   * When a calendarObject argument is provided, uses it directly.
   * When not provided, falls back to the globally configured calendarObject from init().
   * If neither is available, uses a sensible default config.
   */
  formatDate(timestamp: number, calendarObject?: CometChatDateFormatConfig): string {
    const config = calendarObject ??
      this.calendarObject ?? {
        today: 'Today',
        yesterday: 'Yesterday',
        lastWeek: 'dddd',
        otherDays: 'DD MMM, YYYY',
      };

    return formatDateWithConfig(timestamp, config, {
      timezone: this.timezone,
      locale: this.getDateLocaleLanguage(),
    });
  }

  /**
   * @internal
   * The language whose strings are shown: the current language if it has translations, else its
   * base language ('ar-sa' → 'ar'), else the fallback language. A language the kit has no strings
   * for ('he', 'fa') shows the fallback's text, so its direction is the fallback's too.
   * `getDirection()` and the provider read it; apps use `getDirection()`.
   */
  getDisplayedLanguage(): string {
    if (this.translations[this.currentLanguage]) return this.currentLanguage;
    const baseLanguage = this.currentLanguage.split('-')[0] ?? this.currentLanguage;
    if (this.translations[baseLanguage]) return baseLanguage;
    return this.fallbackLanguage;
  }

  getBrowserLanguage(): string {
    if (typeof window === 'undefined') return this.fallbackLanguage;

    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    const languages = window.navigator.languages?.length
      ? window.navigator.languages
      : [window.navigator.language];

    for (const lang of languages) {
      const normalized = lang.toLowerCase();
      // Check full locale (e.g., "en-us")
      if (this.translations[normalized]) {
        return normalized;
      }
      // Check base language (e.g., "en")
      const baseLang = normalized.split('-')[0];
      if (baseLang && this.translations[baseLang]) {
        return baseLang;
      }
    }

    return this.fallbackLanguage;
  }

  getLocalizedString(key: string): string {
    return this.t(key);
  }

  getDefaultLanguage(): string {
    if (this.disableAutoDetection) {
      return this.fallbackLanguage;
    }
    return this.getBrowserLanguage();
  }
}
