import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CometChatThreadHeaderReplyCount } from '../CometChatThreadHeaderReplyCount';
import { CometChatThreadHeaderContext } from '../CometChatThreadHeader.context';
import type { CometChatThreadHeaderContextValue } from '../CometChatThreadHeader.types';
import en from '../../../resources/CometChatLocalize/resources/en-us/translation.json';
import ar from '../../../resources/CometChatLocalize/resources/ar/translation.json';
import ru from '../../../resources/CometChatLocalize/resources/ru/translation.json';
import fr from '../../../resources/CometChatLocalize/resources/fr/translation.json';

// The real translations, so every plural form a language has is exercised; a test can switch
// the language and the digits' locale.
const strings: Record<string, Record<string, string>> = { 'en-us': en, ar, ru, fr };
const locale = vi.hoisted(() => ({ language: 'en-us', dateLocaleLanguage: 'en-us' }));
vi.mock('../../../hooks/useLocale', () => ({
  useLocale: () => ({
    getLocalizedString: (key: string) => strings[locale.language]?.[key] ?? key,
    language: locale.language,
    dateLocaleLanguage: locale.dateLocaleLanguage,
  }),
}));

afterEach(() => {
  Object.assign(locale, { language: 'en-us', dateLocaleLanguage: 'en-us' });
});

function createMockContext(
  overrides: Partial<CometChatThreadHeaderContextValue> = {}
): CometChatThreadHeaderContextValue {
  return {
    parentMessage: {} as CometChatThreadHeaderContextValue['parentMessage'],
    replyCount: 5,
    senderName: 'John Doe',
    onClose: vi.fn(),
    ...overrides,
  };
}

function renderWithContext(
  ui: React.ReactElement,
  contextValue: CometChatThreadHeaderContextValue
) {
  return render(
    <CometChatThreadHeaderContext.Provider value={contextValue}>
      {ui}
    </CometChatThreadHeaderContext.Provider>
  );
}

describe('CometChatThreadHeaderReplyCount', () => {
  it('displays correct count text (singular for 1)', () => {
    renderWithContext(<CometChatThreadHeaderReplyCount />, createMockContext({ replyCount: 1 }));
    expect(screen.getByText('1 Reply')).toBeInTheDocument();
  });

  it('displays correct count text (plural for > 1)', () => {
    renderWithContext(<CometChatThreadHeaderReplyCount />, createMockContext({ replyCount: 5 }));
    expect(screen.getByText('5 Replies')).toBeInTheDocument();
  });

  it('displays "999+" for counts > 999', () => {
    renderWithContext(<CometChatThreadHeaderReplyCount />, createMockContext({ replyCount: 1500 }));
    expect(screen.getByText('999+ Replies')).toBeInTheDocument();
  });

  it('displays "0 Replies" for zero', () => {
    renderWithContext(<CometChatThreadHeaderReplyCount />, createMockContext({ replyCount: 0 }));
    expect(screen.getByText('0 Replies')).toBeInTheDocument();
  });

  // RTL QA: "5 ردود" — the count stayed in Latin digits in the Arabic UI.
  it("writes the count in the UI language's digits", () => {
    locale.dateLocaleLanguage = 'ar-u-nu-arab';
    renderWithContext(<CometChatThreadHeaderReplyCount />, createMockContext({ replyCount: 5 }));
    expect(screen.getByText('٥ Replies')).toBeInTheDocument();
  });

  const text = (replyCount: number) => {
    const { container, unmount } = renderWithContext(
      <CometChatThreadHeaderReplyCount />,
      createMockContext({ replyCount })
    );
    const content = container.querySelector(
      '.cometchat-thread-header__reply-count-text'
    )?.textContent;
    unmount();
    return content;
  };

  it('uses every Arabic plural form, in Arabic digits', () => {
    Object.assign(locale, { language: 'ar', dateLocaleLanguage: 'ar-u-nu-arab' });
    expect([0, 1, 2, 3, 11, 100, 1500].map(text)).toEqual([
      '٠ رد',
      'رد واحد',
      'ردّان',
      '٣ ردود',
      '١١ ردًا',
      '١٠٠ رد',
      '٩٩٩+ ردًا',
    ]);
  });

  it('uses the Russian one, few and many forms', () => {
    Object.assign(locale, { language: 'ru', dateLocaleLanguage: 'ru' });
    expect([1, 3, 5, 21, 22].map(text)).toEqual([
      '1 Ответ',
      '3 Ответа',
      '5 Ответов',
      '21 Ответ',
      '22 Ответа',
    ]);
  });

  it('uses the French singular for zero and one', () => {
    Object.assign(locale, { language: 'fr', dateLocaleLanguage: 'fr' });
    expect([0, 1, 2].map(text)).toEqual(['0 Réponse', '1 Réponse', '2 Réponses']);
  });

  it('shows divider by default', () => {
    const { container } = renderWithContext(
      <CometChatThreadHeaderReplyCount />,
      createMockContext()
    );
    const divider = container.querySelector('[aria-hidden="true"]');
    expect(divider).toBeInTheDocument();
  });

  it('hides divider when showDivider={false}', () => {
    const { container } = renderWithContext(
      <CometChatThreadHeaderReplyCount showDivider={false} />,
      createMockContext()
    );
    const divider = container.querySelector('[aria-hidden="true"]');
    expect(divider).not.toBeInTheDocument();
  });

  it('has aria-live="polite"', () => {
    const { container } = renderWithContext(
      <CometChatThreadHeaderReplyCount />,
      createMockContext()
    );
    const liveRegion = container.querySelector('[aria-live="polite"]');
    expect(liveRegion).toBeInTheDocument();
  });

  it('has aria-atomic="true"', () => {
    const { container } = renderWithContext(
      <CometChatThreadHeaderReplyCount />,
      createMockContext()
    );
    const liveRegion = container.querySelector('[aria-atomic="true"]');
    expect(liveRegion).toBeInTheDocument();
  });
});
