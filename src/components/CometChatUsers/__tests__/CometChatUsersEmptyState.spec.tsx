import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { CometChatUsersEmptyState } from '../CometChatUsersEmptyState';
import { CometChatUsersContext } from '../CometChatUsers.context';
import type { CometChatUsersContextValue } from '../CometChatUsers.types';
import { LocaleContext } from '../../../context/locale/LocaleContext';
import { arabicLocaleContext } from '../../../testing/locale';

/** The empty state reads only fetchState from the list's context. */
const emptyList = { fetchState: 'empty', users: [] } as unknown as CometChatUsersContextValue;

function subtitle(ui: React.ReactElement): string | null | undefined {
  const { container } = render(ui);
  return container.querySelector('.cometchat-users__empty-state-subtitle')?.textContent;
}

describe('CometChatUsersEmptyState', () => {
  it('says there are no users, in English by default', () => {
    expect(
      subtitle(
        <CometChatUsersContext.Provider value={emptyList}>
          <CometChatUsersEmptyState />
        </CometChatUsersContext.Provider>
      )
    ).toBe('There are no users available at the moment.');
  });

  // RTL QA: the subtitle was hard-coded English in the Arabic UI, laid out right to left, so its
  // full stop came first (".There are no users available at the moment").
  it('says it in the UI language', () => {
    expect(
      subtitle(
        <LocaleContext.Provider value={arabicLocaleContext}>
          <CometChatUsersContext.Provider value={emptyList}>
            <CometChatUsersEmptyState />
          </CometChatUsersContext.Provider>
        </LocaleContext.Provider>
      )
    ).toBe(arabicLocaleContext.getLocalizedString('user_empty_state_subtitle'));
    expect(arabicLocaleContext.getLocalizedString('user_empty_state_subtitle')).toMatch(/[؀-ۿ]/);
  });
});
