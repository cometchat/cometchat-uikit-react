import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { claimLanguageDirection, LocaleProvider } from '../LocaleProvider';
import { useLocale } from '../LocaleContext';
import { CometChatLocalize } from '../../../resources/CometChatLocalize/CometChatLocalize';
import { localizeCount } from '../../../resources/CometChatLocalize/localizeCount';

/** Helper component that reads from useLocale() and displays context values. */
function LocaleConsumer() {
  const ctx = useLocale();
  return (
    <div>
      <span data-testid="language">{ctx.language}</span>
      <span data-testid="dateLocaleLanguage">{ctx.dateLocaleLanguage}</span>
      <span data-testid="timezone">{ctx.timezone ?? 'undefined'}</span>
      <span data-testid="calendarObject">
        {ctx.calendarObject ? JSON.stringify(ctx.calendarObject) : 'undefined'}
      </span>
    </div>
  );
}

describe('LocaleProvider — context expansion', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exposes timezone from the CometChatLocalize instance', () => {
    const localize = new CometChatLocalize({ language: 'en-us' });
    localize.init({ timezone: 'America/Chicago' });

    render(
      <LocaleProvider localizeInstance={localize}>
        <LocaleConsumer />
      </LocaleProvider>
    );

    expect(screen.getByTestId('timezone').textContent).toBe('America/Chicago');
  });

  it('exposes calendarObject from the CometChatLocalize instance', () => {
    const localize = new CometChatLocalize({ language: 'en-us' });
    const config = { today: 'hh:mm A', yesterday: 'Yesterday' };
    localize.init({ calendarObject: config });

    render(
      <LocaleProvider localizeInstance={localize}>
        <LocaleConsumer />
      </LocaleProvider>
    );

    expect(screen.getByTestId('calendarObject').textContent).toBe(JSON.stringify(config));
  });

  it('exposes dateLocaleLanguage from the CometChatLocalize instance', () => {
    const localize = new CometChatLocalize({ language: 'de' });

    render(
      <LocaleProvider localizeInstance={localize}>
        <LocaleConsumer />
      </LocaleProvider>
    );

    expect(screen.getByTestId('dateLocaleLanguage').textContent).toBe('de');
  });

  it('shows timezone as undefined when not configured', () => {
    const localize = new CometChatLocalize({ language: 'en-us' });

    render(
      <LocaleProvider localizeInstance={localize}>
        <LocaleConsumer />
      </LocaleProvider>
    );

    expect(screen.getByTestId('timezone').textContent).toBe('undefined');
  });

  it('updates dateLocaleLanguage when setCurrentLanguage is called', () => {
    const localize = new CometChatLocalize({ language: 'en-us' });

    render(
      <LocaleProvider localizeInstance={localize}>
        <LocaleConsumer />
      </LocaleProvider>
    );

    expect(screen.getByTestId('dateLocaleLanguage').textContent).toBe('en-us');

    act(() => {
      localize.setCurrentLanguage('fr');
    });

    expect(screen.getByTestId('dateLocaleLanguage').textContent).toBe('fr');
  });

  it('disableAutoDetection prevents browser language detection and uses fallback', () => {
    vi.stubGlobal('window', {
      document: window.document,
      navigator: {
        language: 'de',
        languages: ['de'],
      },
    });

    const localize = new CometChatLocalize({ language: 'en-us', fallbackLanguage: 'fr' });
    localize.init({ disableAutoDetection: true });

    // When disableAutoDetection is true, getDefaultLanguage returns fallback
    expect(localize.getDefaultLanguage()).toBe('fr');

    render(
      <LocaleProvider localizeInstance={localize}>
        <LocaleConsumer />
      </LocaleProvider>
    );

    // The instance language should remain as set, not auto-detected
    expect(screen.getByTestId('language').textContent).toBe('en-us');
  });

  it('uses provided localizeInstance prop', () => {
    const localize = new CometChatLocalize({ language: 'ja' });
    localize.addTranslation({ ja: { HELLO: 'こんにちは' } });
    localize.setCurrentLanguage('ja');

    function TranslationConsumer() {
      const { getLocalizedString } = useLocale();
      return <span data-testid="translated">{getLocalizedString('HELLO')}</span>;
    }

    render(
      <LocaleProvider localizeInstance={localize}>
        <TranslationConsumer />
      </LocaleProvider>
    );

    expect(screen.getByTestId('translated').textContent).toBe('こんにちは');
  });

  it("gives components a translate function that keeps an app's own count words from 7.3", () => {
    // The app changed an old word and not the plural key that replaced it: the components get
    // the app's word, before and after a language change (to a language added with old words only).
    const localize = new CometChatLocalize({ language: 'en-us' });
    localize.addTranslation({
      'en-us': { message_header_members: 'Participants' },
      pl: { message_header_members: 'Członkowie' },
    });

    function MemberCount() {
      const { getLocalizedString, language } = useLocale();
      return (
        <span data-testid="members">
          {localizeCount(getLocalizedString, language, 'group_member_count', 5)}
        </span>
      );
    }

    render(
      <LocaleProvider localizeInstance={localize}>
        <MemberCount />
      </LocaleProvider>
    );
    expect(screen.getByTestId('members').textContent).toBe('5 Participants');

    act(() => localize.setCurrentLanguage('pl'));
    expect(screen.getByTestId('members').textContent).toBe('5 Członkowie');
  });

  it('multiple LocaleProvider instances operate independently', () => {
    const localize1 = new CometChatLocalize({ language: 'en-us' });
    localize1.init({ timezone: 'UTC' });

    const localize2 = new CometChatLocalize({ language: 'de' });
    localize2.init({ timezone: 'Europe/Berlin' });

    function Consumer({ testId }: { testId: string }) {
      const ctx = useLocale();
      return (
        <div>
          <span data-testid={`${testId}-lang`}>{ctx.language}</span>
          <span data-testid={`${testId}-tz`}>{ctx.timezone ?? 'undefined'}</span>
        </div>
      );
    }

    render(
      <div>
        <LocaleProvider localizeInstance={localize1}>
          <Consumer testId="first" />
        </LocaleProvider>
        <LocaleProvider localizeInstance={localize2}>
          <Consumer testId="second" />
        </LocaleProvider>
      </div>
    );

    expect(screen.getByTestId('first-lang').textContent).toBe('en-us');
    expect(screen.getByTestId('first-tz').textContent).toBe('UTC');
    expect(screen.getByTestId('second-lang').textContent).toBe('de');
    expect(screen.getByTestId('second-tz').textContent).toBe('Europe/Berlin');
  });
});

describe('LocaleProvider — UI language direction on the kit root', () => {
  // Without a theme root the attribute goes on the page body, where portalled dialogs land too.
  afterEach(() => {
    CometChatLocalize.setSharedInstance(new CometChatLocalize({ language: 'en-us' }));
  });

  it.each([
    ['en-us', 'ltr'],
    ['ar', 'rtl'],
    // Regional Arabic shows the Arabic strings; Hebrew has none, so it shows English, left to right.
    ['ar-sa', 'rtl'],
    ['he', 'ltr'],
  ])('%s writes %s, and the attribute goes away on unmount', (locale, direction) => {
    const { unmount } = render(
      <LocaleProvider locale={locale}>
        <span />
      </LocaleProvider>
    );
    expect(document.body).toHaveAttribute('data-cometchat-language-direction', direction);
    unmount();
    expect(document.body).not.toHaveAttribute('data-cometchat-language-direction');
  });
  it("two providers on the body: unmounting one keeps the other one's direction", () => {
    // Two embeds, each with its own localize instance.
    const english = render(
      <LocaleProvider localizeInstance={new CometChatLocalize({ language: 'en-us' })}>
        <span />
      </LocaleProvider>
    );
    const arabic = render(
      <LocaleProvider localizeInstance={new CometChatLocalize({ language: 'ar' })}>
        <span />
      </LocaleProvider>
    );
    expect(document.body).toHaveAttribute('data-cometchat-language-direction', 'rtl');
    arabic.unmount();
    expect(document.body).toHaveAttribute('data-cometchat-language-direction', 'ltr');
    english.unmount();
    expect(document.body).not.toHaveAttribute('data-cometchat-language-direction');
  });

  it('restores a value the element had before any provider', () => {
    const el = document.createElement('div');
    el.setAttribute('data-cometchat-language-direction', 'rtl');
    const releaseA = claimLanguageDirection(el, 'ltr');
    const releaseB = claimLanguageDirection(el, 'ltr');
    releaseA();
    expect(el).toHaveAttribute('data-cometchat-language-direction', 'ltr');
    releaseB();
    releaseB();
    expect(el).toHaveAttribute('data-cometchat-language-direction', 'rtl');
  });
});
