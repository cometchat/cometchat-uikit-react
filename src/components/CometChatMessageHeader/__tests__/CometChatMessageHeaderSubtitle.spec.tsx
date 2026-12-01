import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CometChatMessageHeaderSubtitle } from '../CometChatMessageHeaderSubtitle';
import { CometChatMessageHeaderContext } from '../CometChatMessageHeader.context';
import type { CometChatMessageHeaderContextValue } from '../CometChatMessageHeader.types';

// A test can switch the digits' locale.
const locale = vi.hoisted(() => ({
  dateLocaleLanguage: 'en-us',
  language: 'en-us',
  strings: null as Record<string, string> | null,
}));
vi.mock('../../../context/locale/LocaleContext', () => ({
  useLocale: () => ({
    // Keys come back as-is; the count labels get a template so the word still shows.
    getLocalizedString: (key: string) =>
      locale.strings?.[key] ??
      ({
        group_member_count_one: '{{count}} message_header_member',
        group_member_count_other: '{{count}} message_header_members',
      } as Record<string, string>)[key] ??
      key,
    language: locale.language,
    dateLocaleLanguage: locale.dateLocaleLanguage,
  }),
}));

function createContextValue(
  overrides: Partial<CometChatMessageHeaderContextValue> = {}
): CometChatMessageHeaderContextValue {
  return {
    user: null,
    group: null,
    userStatus: 'offline',
    lastActiveAt: null,
    isTyping: false,
    typingText: '',
    groupMemberCount: 0,
    hideUserStatus: false,
    displayName: '',
    avatarImage: '',
    avatarName: '',
    isUserConversation: false,
    isGroupConversation: false,
    summaryGenerationMessageCount: 1000,
    hideVoiceCallButton: false,
    hideVideoCallButton: false,
    ...overrides,
  };
}

function renderSubtitle(contextOverrides: Partial<CometChatMessageHeaderContextValue> = {}) {
  const contextValue = createContextValue(contextOverrides);
  return render(
    <CometChatMessageHeaderContext.Provider value={contextValue}>
      <CometChatMessageHeaderSubtitle />
    </CometChatMessageHeaderContext.Provider>
  );
}

describe('CometChatMessageHeaderSubtitle', () => {
  describe('User conversation', () => {
    it('shows "Online" for online user', () => {
      renderSubtitle({
        isUserConversation: true,
        userStatus: 'online',
      });
      expect(screen.getByText('message_header_online')).toBeInTheDocument();
    });

    it('shows "Last seen" for offline user with lastActiveAt', () => {
      const oneHourAgo = Date.now() - 3600000;
      renderSubtitle({
        isUserConversation: true,
        userStatus: 'offline',
        lastActiveAt: oneHourAgo,
      });
      expect(screen.getByText('message_header_last_seen')).toBeInTheDocument();
    });

    it('says "minutes ago" in the Arabic word form (منذ دقيقتين, منذ ٧ دقائق, منذ ٤٥ دقيقة)', async () => {
      const ar = (await import('../../../resources/CometChatLocalize/resources/ar/translation.json'))
        .default as Record<string, string>;
      Object.assign(locale, { language: 'ar', dateLocaleLanguage: 'ar-u-nu-arab', strings: ar });
      try {
        for (const [minutes, expected] of [
          [2, 'منذ دقيقتين'],
          [7, 'منذ ٧ دقائق'],
          [45, 'منذ ٤٥ دقيقة'],
        ] as const) {
          const { container, unmount } = renderSubtitle({
            isUserConversation: true,
            userStatus: 'offline',
            lastActiveAt: Date.now() - minutes * 60000 - 5000,
          });
          expect(container.querySelector('bdi')).toHaveTextContent(expected);
          unmount();
        }
      } finally {
        Object.assign(locale, { language: 'en-us', dateLocaleLanguage: 'en-us', strings: null });
      }
    });

    it('shows "Offline" for offline user without lastActiveAt', () => {
      const { container } = renderSubtitle({
        isUserConversation: true,
        userStatus: 'offline',
        lastActiveAt: null,
      });
      const wrapper = container.querySelector('[class*="subtitle-wrapper"]');
      expect(wrapper).toBeInTheDocument();
      expect(screen.getByText('message_header_offline')).toBeInTheDocument();
    });

    it('shows nothing when hideUserStatus is true', () => {
      const { container } = renderSubtitle({
        isUserConversation: true,
        userStatus: 'online',
        hideUserStatus: true,
      });
      const wrapper = container.querySelector('[class*="subtitle-wrapper"]');
      expect(wrapper).toBeInTheDocument();
      // Should not show "Online"
      expect(screen.queryByText('message_header_online')).not.toBeInTheDocument();
    });
  });

  describe('Group conversation', () => {
    it('shows member count with "Members" for plural', () => {
      renderSubtitle({
        isGroupConversation: true,
        groupMemberCount: 12,
      });
      expect(screen.getByText(/12/)).toBeInTheDocument();
      expect(screen.getByText(/message_header_members/)).toBeInTheDocument();
    });

    it('shows "Member" for singular', () => {
      renderSubtitle({
        isGroupConversation: true,
        groupMemberCount: 1,
      });
      expect(screen.getByText(/1/)).toBeInTheDocument();
      expect(screen.getByText(/message_header_member$/)).toBeInTheDocument();
    });

    // RTL QA: "5 أعضاء" — the count stayed in Latin digits in the Arabic UI.
    it("writes the member count in the UI language's digits", () => {
      locale.dateLocaleLanguage = 'ar-u-nu-arab';
      try {
        const { container } = renderSubtitle({ isGroupConversation: true, groupMemberCount: 12 });
        expect(container.querySelector('.cometchat-message-header__subtitle--members')).toHaveTextContent(
          /^١٢ message_header_members$/
        );
      } finally {
        locale.dateLocaleLanguage = 'en-us';
      }
    });

    it('uses the Arabic word form for the count (two members: "عضوان")', async () => {
      const ar = (await import('../../../resources/CometChatLocalize/resources/ar/translation.json'))
        .default as Record<string, string>;
      Object.assign(locale, { language: 'ar', dateLocaleLanguage: 'ar-u-nu-arab', strings: ar });
      try {
        const { container, rerender } = renderSubtitle({ isGroupConversation: true, groupMemberCount: 2 });
        expect(container.querySelector('.cometchat-message-header__subtitle--members')).toHaveTextContent(/^عضوان$/);
        rerender(
          <CometChatMessageHeaderContext.Provider value={createContextValue({ isGroupConversation: true, groupMemberCount: 11 })}>
            <CometChatMessageHeaderSubtitle />
          </CometChatMessageHeaderContext.Provider>
        );
        expect(container.querySelector('.cometchat-message-header__subtitle--members')).toHaveTextContent(/^١١ عضوًا$/);
      } finally {
        Object.assign(locale, { language: 'en-us', dateLocaleLanguage: 'en-us', strings: null });
      }
    });

    it('shows "0 Members" for empty group', () => {
      renderSubtitle({
        isGroupConversation: true,
        groupMemberCount: 0,
      });
      expect(screen.getByText(/0/)).toBeInTheDocument();
      expect(screen.getByText(/message_header_members/)).toBeInTheDocument();
    });
  });

  describe('Typing indicator', () => {
    it('shows typing indicator for user conversation', () => {
      renderSubtitle({
        isUserConversation: true,
        isTyping: true,
        typingText: 'typing',
      });
      expect(screen.getByText('typing')).toBeInTheDocument();
      expect(screen.getByRole('status')).toBeInTheDocument();
    });

    it('shows typing indicator for group with single user', () => {
      renderSubtitle({
        isGroupConversation: true,
        isTyping: true,
        typingText: 'Alice is typing',
      });
      expect(screen.getByText('Alice is typing')).toBeInTheDocument();
    });

    it('shows typing indicator for group with two users', () => {
      renderSubtitle({
        isGroupConversation: true,
        isTyping: true,
        typingText: 'Alice and Bob are typing',
      });
      expect(screen.getByText('Alice and Bob are typing')).toBeInTheDocument();
    });

    it('shows typing indicator for group with multiple users', () => {
      renderSubtitle({
        isGroupConversation: true,
        isTyping: true,
        typingText: 'Alice and 2 others are typing',
      });
      expect(screen.getByText('Alice and 2 others are typing')).toBeInTheDocument();
    });

    it('has aria-live="polite" when typing', () => {
      const { container } = renderSubtitle({
        isUserConversation: true,
        isTyping: true,
        typingText: 'typing',
      });
      const wrapper = container.querySelector('[aria-live="polite"]');
      expect(wrapper).toBeInTheDocument();
    });

    it('renders animated typing dots', () => {
      const { container } = renderSubtitle({
        isUserConversation: true,
        isTyping: true,
        typingText: 'typing',
      });
      // The dots container has 3 child dot spans
      const dotsContainer = container.querySelector('[class*="typing-dots"]');
      expect(dotsContainer).toBeInTheDocument();
      const dots = dotsContainer?.children;
      expect(dots).toHaveLength(3);
    });

    it('typing indicator takes priority over status', () => {
      renderSubtitle({
        isUserConversation: true,
        userStatus: 'online',
        isTyping: true,
        typingText: 'typing',
      });
      expect(screen.getByText('typing')).toBeInTheDocument();
      expect(screen.queryByText('Online')).not.toBeInTheDocument();
    });

    it('typing indicator takes priority over member count', () => {
      renderSubtitle({
        isGroupConversation: true,
        groupMemberCount: 12,
        isTyping: true,
        typingText: 'Alice is typing',
      });
      expect(screen.getByText('Alice is typing')).toBeInTheDocument();
      expect(screen.queryByText(/12/)).not.toBeInTheDocument();
    });
  });

  describe('No entity', () => {
    it('renders empty wrapper when no user or group', () => {
      const { container } = renderSubtitle({
        isUserConversation: false,
        isGroupConversation: false,
        summaryGenerationMessageCount: 1000,
        hideVoiceCallButton: false,
        hideVideoCallButton: false,
      });
      const wrapper = container.querySelector('[class*="subtitle-wrapper"]');
      expect(wrapper).toBeInTheDocument();
      expect(wrapper?.textContent).toBe('');
    });
  });
});
