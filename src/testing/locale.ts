/**
 * Locale contexts for tests, without the providers' imports (the SDK, plugins), so a spec with a
 * minimal SDK mock can use them.
 */
import type { TranslationContextValue } from '../resources/CometChatLocalize/localize.types';
import ar from '../resources/CometChatLocalize/resources/ar/translation.json';

/**
 * The locale context LocaleProvider gives an Arabic UI: Arabic translations, and dates and counts
 * in Arabic digits ('ar-u-nu-arab', as CometChatLocalize.getDateLocaleLanguage() returns for 'ar').
 */
export const arabicLocaleContext: TranslationContextValue = {
  getLocalizedString: (key: string) => (ar as Record<string, string>)[key] ?? key,
  tDateTimeParser: input => (input ? new Date(input) : new Date()),
  language: 'ar',
  dateLocaleLanguage: 'ar-u-nu-arab',
};
