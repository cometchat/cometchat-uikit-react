import { describe, it, expect, vi, afterEach } from 'vitest';
import { CometChatLocalize } from '../CometChatLocalize';
import { formatDateFromPattern, formatLocaleDateTime, formatLocaleNumber } from '../dateFormat.utils';

describe('CometChatLocalize', () => {
  describe('setCurrentLanguage', () => {
    it('updates the current language to lowercase', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.setCurrentLanguage('FR');
      expect(localize.currentLanguage).toBe('fr');
    });

    it('triggers the registered language-change callback with new t()', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      const callback = vi.fn();
      localize.registerSetLanguageCallback(callback);

      localize.setCurrentLanguage('de');

      expect(callback).toHaveBeenCalledTimes(1);
      expect(typeof callback.mock.calls[0]![0]).toBe('function');
    });

    it('recreates t() to resolve keys against the new language', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.addTranslation({
        fr: { HELLO: 'Bonjour' },
        'en-us': { HELLO: 'Hello' },
      });
      localize.setCurrentLanguage('fr');
      expect(localize.t('HELLO')).toBe('Bonjour');
    });
  });

  describe('getCurrentLanguage', () => {
    it('returns the active language code', () => {
      const localize = new CometChatLocalize({ language: 'de' });
      expect(localize.getCurrentLanguage()).toBe('de');
    });

    it('reflects changes after setCurrentLanguage', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.setCurrentLanguage('es');
      expect(localize.getCurrentLanguage()).toBe('es');
    });
  });

  describe('addTranslation', () => {
    it('merges translations for multiple languages', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.addTranslation({
        'en-us': { GREETING: 'Hi' },
        fr: { GREETING: 'Salut' },
      });

      expect(localize.t('GREETING')).toBe('Hi');
      localize.setCurrentLanguage('fr');
      expect(localize.t('GREETING')).toBe('Salut');
    });

    it('overwrites existing keys with new values', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.addTranslation({ 'en-us': { KEY: 'old' } });
      localize.addTranslation({ 'en-us': { KEY: 'new' } });
      // Recreate t() to pick up changes
      localize.setCurrentLanguage('en-us');
      expect(localize.t('KEY')).toBe('new');
    });

    it('preserves existing translations when adding new keys', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.addTranslation({ 'en-us': { A: 'alpha' } });
      localize.addTranslation({ 'en-us': { B: 'beta' } });
      localize.setCurrentLanguage('en-us');
      expect(localize.t('A')).toBe('alpha');
      expect(localize.t('B')).toBe('beta');
    });
  });

  describe('init()', () => {
    it('sets the language when provided', () => {
      const localize = new CometChatLocalize();
      localize.init({ language: 'fr' });
      expect(localize.getCurrentLanguage()).toBe('fr');
    });

    it('sets the fallback language when provided', () => {
      const localize = new CometChatLocalize();
      localize.addTranslation({ de: { FALLBACK_KEY: 'Deutsch' } });
      localize.init({ fallbackLanguage: 'de', language: 'ja' });
      // Key not in 'ja', should fall back to 'de'
      expect(localize.t('FALLBACK_KEY')).toBe('Deutsch');
    });

    it('merges translationsForLanguage into the store', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.init({
        translationsForLanguage: {
          'en-us': { CUSTOM: 'custom value' },
        },
      });
      expect(localize.t('CUSTOM')).toBe('custom value');
    });

    it('stores timezone configuration', () => {
      const localize = new CometChatLocalize();
      localize.init({ timezone: 'America/New_York' });
      expect(localize.getTimezone()).toBe('America/New_York');
    });

    it('stores calendarObject configuration', () => {
      const localize = new CometChatLocalize();
      const config = { today: 'hh:mm A', yesterday: 'Yesterday' };
      localize.init({ calendarObject: config });
      expect(localize.getCalendarObject()).toEqual(config);
    });

    it('stores disableAutoDetection flag', () => {
      const localize = new CometChatLocalize();
      localize.init({ disableAutoDetection: true });
      expect(localize.getDefaultLanguage()).toBe('en-us'); // returns fallback when disabled
    });

    it('stores disableDateTimeLocalization flag', () => {
      const localize = new CometChatLocalize({ language: 'fr' });
      localize.init({ disableDateTimeLocalization: true });
      expect(localize.getDateLocaleLanguage()).toBe('en-US');
    });

    it('stores missingKeyHandler callback', () => {
      const handler = vi.fn().mockReturnValue('handled');
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.init({ missingKeyHandler: handler });
      const result = localize.t('NONEXISTENT_KEY');
      expect(handler).toHaveBeenCalledWith('NONEXISTENT_KEY');
      expect(result).toBe('handled');
    });

    it('merges settings additively — later calls do not clear unspecified properties', () => {
      const localize = new CometChatLocalize();
      localize.init({ timezone: 'UTC', language: 'fr' });
      localize.init({ disableDateTimeLocalization: true });

      // timezone should still be set from first call
      expect(localize.getTimezone()).toBe('UTC');
      // language should still be 'fr' from first call
      expect(localize.getCurrentLanguage()).toBe('fr');
      // new setting from second call
      expect(localize.getDateLocaleLanguage()).toBe('en-US');
    });
  });

  describe('configurable fallback language', () => {
    it('defaults fallback to en-us when not configured', () => {
      const localize = new CometChatLocalize({ language: 'xx' });
      // 'calls_missed_call' is a key in en-us translations
      const result = localize.t('calls_missed_call');
      expect(result).toBe('Missed Call');
    });

    it('uses configured fallback language when key is missing in current', () => {
      const localize = new CometChatLocalize({ language: 'xx', fallbackLanguage: 'de' });
      // Key should resolve from 'de' fallback
      const result = localize.t('calls_missed_call');
      expect(result).not.toBe('calls_missed_call'); // should resolve from de fallback
    });

    it('returns raw key when not found in current or fallback', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      expect(localize.t('TOTALLY_NONEXISTENT_KEY_XYZ')).toBe('TOTALLY_NONEXISTENT_KEY_XYZ');
    });
  });

  describe('missing key handler', () => {
    it('invokes handler when key is not found in current or fallback', () => {
      const handler = vi.fn();
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.init({ missingKeyHandler: handler });
      localize.t('MISSING_KEY_ABC');
      expect(handler).toHaveBeenCalledWith('MISSING_KEY_ABC');
    });

    it('uses handler return value as translation when it returns a string', () => {
      const handler = vi.fn().mockReturnValue('dynamic fallback');
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.init({ missingKeyHandler: handler });
      expect(localize.t('MISSING_KEY_ABC')).toBe('dynamic fallback');
    });

    it('returns raw key when handler returns void', () => {
      const handler = vi.fn().mockReturnValue(undefined);
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.init({ missingKeyHandler: handler });
      expect(localize.t('MISSING_KEY_ABC')).toBe('MISSING_KEY_ABC');
    });

    it('returns raw key when no handler is configured', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      expect(localize.t('MISSING_KEY_ABC')).toBe('MISSING_KEY_ABC');
    });
  });

  describe('t() lookup order', () => {
    it('looks up current language first', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.addTranslation({
        'en-us': { KEY: 'english' },
        fr: { KEY: 'french' },
      });
      localize.setCurrentLanguage('en-us');
      expect(localize.t('KEY')).toBe('english');
    });

    it('falls back to fallback language when not in current', () => {
      const localize = new CometChatLocalize({ language: 'xx', fallbackLanguage: 'fr' });
      localize.addTranslation({ fr: { KEY: 'french' } });
      // Recreate t() after adding translations
      localize.setCurrentLanguage('xx');
      expect(localize.t('KEY')).toBe('french');
    });

    it('invokes handler when not in current or fallback', () => {
      const handler = vi.fn().mockReturnValue('from handler');
      const localize = new CometChatLocalize({ language: 'xx', fallbackLanguage: 'yy' });
      localize.init({ missingKeyHandler: handler });
      expect(localize.t('UNKNOWN')).toBe('from handler');
    });

    it("a regional language falls back to its base language's strings before the fallback language", () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.addTranslation({
        'en-us': { KEY: 'english', OWN: 'english own' },
        ar: { KEY: 'arabic', OWN: 'arabic own' },
        'ar-sa': { OWN: 'saudi own' },
      });
      localize.setCurrentLanguage('ar-SA');
      expect(localize.t('KEY')).toBe('arabic');
      // A string of the regional language's own still comes first.
      expect(localize.t('OWN')).toBe('saudi own');
    });

    it('Traditional Chinese (Hong Kong, Macau, Hant) reads the zh-tw strings, not zh', () => {
      const localize = new CometChatLocalize({ language: 'en-us' });
      localize.addTranslation({ zh: { KEY: 'simplified' }, 'zh-tw': { KEY: 'traditional' } });
      for (const language of ['zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-HK']) {
        localize.setCurrentLanguage(language);
        expect(localize.t('KEY')).toBe('traditional');
      }
      localize.setCurrentLanguage('zh-CN');
      expect(localize.t('KEY')).toBe('simplified');
    });

    it('formats Arabic dates and times in Arabic digits, as iOS does', () => {
      const localize = new CometChatLocalize({ language: 'ar' });
      expect(localize.getDateLocaleLanguage()).toBe('ar-u-nu-arab');
      // 6:28 PM in UTC: "٠٦:٢٨ م".
      const time = formatDateFromPattern(new Date(Date.UTC(2026, 10, 12, 18, 28)), 'hh:mm A', {
        locale: localize.getDateLocaleLanguage(),
        timezone: 'UTC',
      });
      expect(time).toBe('\u0660\u0666:\u0662\u0668 \u0645');
      // A regional Arabic keeps its own digits.
      localize.setCurrentLanguage('ar-MA');
      expect(localize.getDateLocaleLanguage()).toBe('ar-ma');
    });

    it('writes counts in date texts in the locale digits', () => {
      expect(formatLocaleNumber(15, 'ar-u-nu-arab')).toBe('\u0661\u0665');
      expect(formatLocaleNumber(15, 'en-us')).toBe('15');
      expect(formatLocaleNumber(15)).toBe('15');
    });

    // RTL QA: the full-screen viewer's date was "11/18/2026, 2:12:06 PM" in the Arabic UI.
    // RTL QA: the full-screen viewer showed the browser's numeric "18/11/2026, 16:24:16" in the
    // Arabic UI. It now writes the date like the rest of the kit: month name, no seconds, in the
    // kit's locale, digits and timezone ("Nov 18, 2026, 2:12 PM"; "١٨ نوفمبر ٢٠٢٦، ٢:١٢ م").
    it("writes the date with the month's name and the time, in the locale's format and digits, in its timezone", () => {
      const sentAt = Date.UTC(2026, 10, 18, 14, 12, 6) / 1000;
      expect(formatLocaleDateTime(sentAt, { locale: 'en-us', timezone: 'UTC' })).toBe('Nov 18, 2026, 2:12 PM');
      expect(formatLocaleDateTime(sentAt, { locale: 'en-gb', timezone: 'UTC' })).toBe('18 Nov 2026, 14:12');
      const arabic = formatLocaleDateTime(sentAt, { locale: 'ar-u-nu-arab', timezone: 'UTC' });
      expect(arabic).toContain('نوفمبر');
      expect(arabic).toContain('،');
      expect(arabic).not.toMatch(/[0-9]/);
      expect(arabic).not.toMatch(/[/,]/);
      // A locale Intl can't read falls back to the browser's, in the same style.
      expect(formatLocaleDateTime(sentAt, { locale: 'not a locale!', timezone: 'UTC' })).toBe(
        new Date(sentAt * 1000).toLocaleString(undefined, {
          day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
        })
      );
    });

    it('returns raw key as last resort', () => {
      const localize = new CometChatLocalize({ language: 'xx', fallbackLanguage: 'yy' });
      expect(localize.t('UNKNOWN')).toBe('UNKNOWN');
    });
  });
});

describe('CometChatLocalize.getDirection', () => {
  const previous = CometChatLocalize.getSharedInstance();
  afterEach(() => {
    // Restores whatever was there before, null included.
    CometChatLocalize.setSharedInstance(previous!);
  });

  it("returns 'rtl' for Arabic, Hebrew, Persian and Urdu in any region", () => {
    expect(CometChatLocalize.getDirection('ar')).toBe('rtl');
    expect(CometChatLocalize.getDirection('ar-SA')).toBe('rtl');
    expect(CometChatLocalize.getDirection('he')).toBe('rtl');
    expect(CometChatLocalize.getDirection('fa-IR')).toBe('rtl');
    expect(CometChatLocalize.getDirection('ur')).toBe('rtl');
  });

  it("returns 'ltr' for the kit's other languages", () => {
    expect(CometChatLocalize.getDirection('en-us')).toBe('ltr');
    expect(CometChatLocalize.getDirection('fr')).toBe('ltr');
    expect(CometChatLocalize.getDirection('hi')).toBe('ltr');
  });

  it('uses the current language when called with no argument', () => {
    const localize = new CometChatLocalize({ language: 'en-us' });
    CometChatLocalize.setSharedInstance(localize);
    expect(CometChatLocalize.getDirection()).toBe('ltr');

    localize.setCurrentLanguage('ar');
    expect(CometChatLocalize.getDirection()).toBe('rtl');
  });

  it('does not change the document direction', () => {
    const before = document.documentElement.getAttribute('dir');
    CometChatLocalize.getDirection('ar');
    expect(document.documentElement.getAttribute('dir')).toBe(before);
  });
});

describe('CometChatLocalize.getDisplayedLanguage', () => {
  it.each([
    ['ar', 'ar'],
    ['ar-sa', 'ar'],
    ['he', 'en-us'],
    ['fa-ir', 'en-us'],
  ])('%s shows the strings of %s', (language, shown) => {
    expect(new CometChatLocalize({ language }).getDisplayedLanguage()).toBe(shown);
  });
});

describe('CometChatLocalize.getBrowserLanguage — languages without strings', () => {
  afterEach(() => vi.unstubAllGlobals());

  // The sample app's "System language" uses this, so a Hebrew or Persian browser gets a language
  // the kit can show (and its direction), not English laid out right to left.
  it.each([
    [['ar-SA'], 'ar'],
    [['he-IL', 'fr-FR'], 'fr'],
    [['he-IL'], 'en-us'],
    [['fa'], 'en-us'],
  ])('a %j browser runs in %s', (languages, expected) => {
    vi.stubGlobal('navigator', { languages, language: languages[0] });
    expect(new CometChatLocalize().getBrowserLanguage()).toBe(expected);
  });
});

describe('hasTranslation reads the same languages as getLocalizedString (Raj F63)', () => {
  it('finds a key in the base language of a regional tag, and in zh-tw for Traditional Chinese', () => {
    const localize = new CometChatLocalize({ language: 'en-us', fallbackLanguage: 'en-us' });
    localize.addTranslation({ ar: { only_in_arabic: 'نص' }, 'zh-tw': { only_in_zh_tw: '文字' } });
    expect(localize.hasTranslation('only_in_arabic', 'ar-SA')).toBe(true);
    expect(localize.hasTranslation('only_in_zh_tw', 'zh-HK')).toBe(true);
    expect(localize.hasTranslation('only_in_arabic', 'fr')).toBe(false);
  });
});

