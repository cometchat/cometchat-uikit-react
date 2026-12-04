import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatConversationsContext } from '../CometChatConversations.context';
import { CometChatLocalize } from '../../../resources/CometChatLocalize/CometChatLocalize';
import { resolvePinSaveFeatures, resetPinSaveFeatures } from '../../../utils/pinSaveFeatures';
import type { CometChatConversationsContextValue } from '../CometChatConversations.types';
import { LocaleContext } from '../../../context/locale/LocaleContext';
import { arabicLocaleContext } from '../../../testing/locale';

// Mock IntersectionObserver
vi.stubGlobal(
  'IntersectionObserver',
  vi.fn(() => ({ observe: vi.fn(), disconnect: vi.fn(), unobserve: vi.fn() }))
);

// Mock base components
vi.mock('../../base/CometChatAvatar/CometChatAvatar', () => ({
  CometChatAvatar: {
    Root: ({ children, name }: { children?: React.ReactNode; name?: string }) => (
      <div data-testid="avatar" data-name={name}>
        {children}
      </div>
    ),
    Image: () => <span data-testid="avatar-image" />,
    Initials: () => <span data-testid="avatar-initials" />,
    StatusIndicator: ({ status }: { status?: string }) => (
      <span data-testid="status-indicator" data-status={status} />
    ),
  },
}));
vi.mock('../../base/CometChatCheckbox/CometChatCheckbox', () => ({
  CometChatCheckbox: (props: { checked?: boolean }) => (
    <input type="checkbox" data-testid="checkbox" checked={props.checked} readOnly />
  ),
}));
vi.mock('../../base/CometChatRadioButton/CometChatRadioButton', () => ({
  CometChatRadioButton: (props: { checked?: boolean }) => (
    <input type="radio" data-testid="radio" checked={props.checked} readOnly />
  ),
}));
vi.mock('../../base/CometChatConfirmDialog/CometChatConfirmDialog', () => ({
  CometChatConfirmDialog: {
    Root: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    Icon: () => null,
    Content: () => null,
    Actions: () => null,
  },
}));
vi.mock('../../base/CometChatDate', () => ({
  // CometChatDate is a callable component with attached sub-components
  // (Object.assign(Component, { Root, Text })), so the mock must be callable too.
  CometChatDate: Object.assign(
    ({ children }: { children?: React.ReactNode }) => <span data-testid="date">{children}</span>,
    {
      Root: ({ children }: { children?: React.ReactNode }) => (
        <span data-testid="date">{children}</span>
      ),
      Text: () => <span>time</span>,
    }
  ),
}));

// Import the Item component after mocks
import { CometChatConversationsItem } from '../CometChatConversationsItem';

// --- Helpers ---

interface MockConversationOverrides {
  id?: string;
  type?: string;
  name?: string;
  avatar?: string;
  status?: string;
  lastMessageType?: string | null;
  lastMessageText?: string;
  lastMessageCategory?: string;
  lastMessageSentAt?: number;
  lastMessageSenderId?: string;
  lastMessageId?: number;
  lastMessageReadAt?: number;
  lastMessageDeliveredAt?: number;
  lastMessageDeletedAt?: number | null;
  unreadCount?: number;
  callStatus?: string;
  groupType?: string;
}

function createMockConversation(overrides: MockConversationOverrides = {}) {
  const defaults = {
    id: 'conv-1',
    type: 'user',
    name: 'Alice',
    avatar: 'https://example.com/alice.png',
    status: 'online',
    lastMessageType: 'text' as string | null,
    lastMessageText: 'Hello',
    lastMessageCategory: 'message',
    lastMessageSentAt: Math.floor(Date.now() / 1000),
    lastMessageSenderId: 'other-user',
    lastMessageId: 123,
    lastMessageReadAt: 0,
    lastMessageDeliveredAt: 0,
    lastMessageDeletedAt: null as number | null,
    unreadCount: 0,
    callStatus: 'ended',
    groupType: 'public',
    ...overrides,
  };

  return {
    getConversationId: () => defaults.id,
    getConversationType: () => defaults.type,
    getConversationWith: () =>
      defaults.type === 'user'
        ? {
            getUid: () => defaults.id,
            getName: () => defaults.name,
            getAvatar: () => defaults.avatar,
            getStatus: () => defaults.status,
          }
        : {
            getGuid: () => defaults.id,
            getName: () => defaults.name,
            getIcon: () => defaults.avatar,
            getType: () => defaults.groupType,
          },
    getLastMessage: () =>
      defaults.lastMessageType
        ? {
            getId: () => defaults.lastMessageId,
            getType: () => defaults.lastMessageType,
            getCategory: () => defaults.lastMessageCategory,
            getText: () => defaults.lastMessageText,
            getSentAt: () => defaults.lastMessageSentAt,
            getSender: () => ({
              getUid: () => defaults.lastMessageSenderId,
              getName: () => 'Sender',
            }),
            getReadAt: () => defaults.lastMessageReadAt,
            getDeliveredAt: () => defaults.lastMessageDeliveredAt,
            getDeletedAt: () => defaults.lastMessageDeletedAt,
            getConversationText: () => null,
            getMessage: () => 'Action message',
            getCallInitiator: () => ({
              getUid: () => defaults.lastMessageSenderId,
            }),
            getInitiator: () => ({
              getUid: () => defaults.lastMessageSenderId,
            }),
            getStatus: () => defaults.callStatus,
          }
        : null,
    getUnreadMessageCount: () => defaults.unreadCount,
  } as unknown as CometChat.Conversation;
}

function createMockContext(
  overrides: Partial<CometChatConversationsContextValue> = {}
): CometChatConversationsContextValue {
  return {
    conversations: [],
    fetchState: 'loaded',
    hasMore: false,
    error: null,
    selectedConversationIds: [],
    selectedConversationsMap: new Map(),
    activeConversationId: null,
    searchText: '',
    selectionMode: 'none',
    hideUserStatus: false,
    hideUnreadCount: false,
    hideReceipts: false,
    loggedInUserId: 'user-1',
    options: undefined,
    conversationToBeDeleted: null,
    fetchNext: vi.fn(),
    setSearchText: vi.fn(),
    selectConversation: vi.fn(),
    deselectConversation: vi.fn(),
    selectRange: vi.fn(),
    deselectRange: vi.fn(),
    clearSelection: vi.fn(),
    setActiveConversation: vi.fn(),
    handleItemClick: vi.fn(),
    deleteConversation: vi.fn(),
    setConversationToBeDeleted: vi.fn(),
    pinConversation: vi.fn(),
    unpinConversation: vi.fn(),
    pinToastText: '',
    pinToastVariant: 'default' as const,
    clearPinToast: vi.fn(),
    pinConfirmState: null,
    confirmPinAction: vi.fn(),
    cancelPinAction: vi.fn(),
    typingIndicatorMap: new Map(),
    hideGroupType: false,
    showScrollbar: false,
    hideDeleteConversation: false,
    showSearchBar: false,
    pinToastId: 0,
    pinIsBusy: false,
    ...overrides,
  };
}

function renderWithContext(
  conversation: CometChat.Conversation,
  contextOverrides: Partial<CometChatConversationsContextValue> = {},
  itemProps: Partial<React.ComponentProps<typeof CometChatConversationsItem>> = {}
) {
  const ctx = createMockContext(contextOverrides);
  return {
    ctx,
    ...render(
      <CometChatConversationsContext.Provider value={ctx}>
        <CometChatConversationsItem conversation={conversation} {...itemProps} />
      </CometChatConversationsContext.Provider>
    ),
  };
}

/**
 * The options a row currently offers, however they are presented.
 *
 * A lone option renders as a bare icon button; two or more collapse behind a
 * "more" trigger. Tests care which actions exist, not which shape they took.
 */
function rowOptionLabels(container: HTMLElement): string[] {
  const trigger = container.querySelector<HTMLElement>('.cometchat-context-menu__trigger');
  if (trigger) {
    fireEvent.click(trigger);
    return Array.from(
      container.querySelectorAll('.cometchat-context-menu__dropdown-item-title')
    ).map(el => el.textContent ?? '');
  }
  return Array.from(container.querySelectorAll('.cometchat-context-menu__top-menu-item')).map(
    el => el.getAttribute('aria-label') ?? ''
  );
}

/** Click a row option by label, whatever shape it took. */
function clickRowOption(container: HTMLElement, label: string): void {
  const trigger = container.querySelector<HTMLElement>('.cometchat-context-menu__trigger');
  if (trigger) {
    fireEvent.click(trigger);
    const match = Array.from(
      container.querySelectorAll<HTMLElement>('.cometchat-context-menu__dropdown-item')
    ).find(el => el.textContent?.includes(label));
    if (match) fireEvent.click(match);
    return;
  }
  const icon = Array.from(
    container.querySelectorAll<HTMLElement>('.cometchat-context-menu__top-menu-item')
  ).find(el => el.getAttribute('aria-label') === label);
  if (icon) fireEvent.click(icon);
}

// --- Tests ---

describe('CometChatConversationsItem', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // 0. A row rebuilt from the device store can hold a plain peer object
  it('draws a row whose peer is a bare { uid } object instead of a User', () => {
    // The first message to a new contact came back from the store as `{ uid }`, with no getters.
    // The row used to throw "getUid is not a function" and the whole app went blank.
    const conv = createMockConversation();
    (conv as unknown as { getConversationWith: () => unknown }).getConversationWith = () =>
      ({ uid: 'bob' }) as unknown as CometChat.User;

    expect(() => {
      renderWithContext(conv);
    }).not.toThrow();
    expect(screen.getByRole('option')).toBeInTheDocument();
  });

  // 0b. A group row with only a guid
  it('draws a group row whose peer is a bare { guid } object', () => {
    const conv = createMockConversation({ type: 'group' });
    (conv as unknown as { getConversationWith: () => unknown }).getConversationWith = () =>
      ({ guid: 'g-1' }) as unknown as CometChat.Group;

    expect(() => {
      renderWithContext(conv);
    }).not.toThrow();
    expect(screen.getByRole('option')).toBeInTheDocument();
  });

  // 1. Renders conversation name and avatar
  it('renders conversation name and avatar', () => {
    const conv = createMockConversation({ name: 'Alice', avatar: 'https://example.com/alice.png' });
    renderWithContext(conv);

    expect(screen.getByTestId('avatar')).toHaveAttribute('data-name', 'Alice');
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  // 1b. Android parity: an id-only peer renders its id rather than a blank row.
  it('renders the peer id when the peer carries no name', () => {
    // The shape the SDK stamps on a chat composed offline: a peer with an id and
    // no display fields yet. Android renders the uid here; so must this.
    const conv = createMockConversation({ id: 'e2e-user-3', name: undefined });
    renderWithContext(conv);

    expect(screen.getByText('e2e-user-3')).toBeInTheDocument();
  });

  it('renders the peer id when the peer is a plain object from the store', () => {
    // A row rebuilt from the device store: no accessors at all, just `{ uid }`.
    // The mock is a plain object, so overriding its accessor in place loses nothing.
    const conv = Object.assign(createMockConversation({ id: 'e2e-user-3' }), {
      getConversationWith: () => ({ uid: 'e2e-user-3' }),
    }) as unknown as Parameters<typeof renderWithContext>[0];
    renderWithContext(conv);

    expect(screen.getByText('e2e-user-3')).toBeInTheDocument();
  });

  // 2. Shows online status for user conversations
  it('shows online status for user conversations', () => {
    const conv = createMockConversation({ type: 'user', status: 'online' });
    renderWithContext(conv);

    const indicator = screen.getByTestId('status-indicator');
    expect(indicator).toHaveAttribute('data-status', 'online');
  });

  // 3. Does NOT show status for group conversations
  it('does NOT show status for group conversations', () => {
    const conv = createMockConversation({ type: 'group' });
    renderWithContext(conv);

    expect(screen.queryByTestId('status-indicator')).not.toBeInTheDocument();
  });

  // 4. Shows unread badge when unreadCount > 0
  it('shows unread badge when unreadCount > 0', () => {
    const conv = createMockConversation({ unreadCount: 5 });
    renderWithContext(conv);

    expect(screen.getByText('5')).toBeInTheDocument();
  });

  // 5. Hides unread badge when hideUnreadCount is true
  it('hides unread badge when hideUnreadCount is true', () => {
    const conv = createMockConversation({ unreadCount: 5 });
    renderWithContext(conv, { hideUnreadCount: true });

    expect(screen.queryByText('5')).not.toBeInTheDocument();
  });

  // 6. Shows "99+" when unread count exceeds 99
  it('shows "99+" when unread count exceeds 99', () => {
    const conv = createMockConversation({ unreadCount: 150 });
    renderWithContext(conv);

    expect(screen.getByText('99+')).toBeInTheDocument();
  });

  // RTL QA: the unread badge stayed in Latin digits in the Arabic UI, beside an Arabic time.
  it("writes the unread count in the UI language's digits", () => {
    const badges = [5, 150].map(unreadCount => {
      const { container, unmount } = render(
        <LocaleContext.Provider value={arabicLocaleContext}>
          <CometChatConversationsContext.Provider value={createMockContext()}>
            <CometChatConversationsItem conversation={createMockConversation({ unreadCount })} />
          </CometChatConversationsContext.Provider>
        </LocaleContext.Provider>
      );
      const text = container.querySelector('.cometchat-conversations__item-unread-badge')?.textContent;
      unmount();
      return text;
    });
    expect(badges).toEqual(['٥', '٩٩+']);
  });

  // 7. Shows receipt icon for messages sent by logged-in user
  it('shows receipt icon (sent/delivered/read) for messages sent by logged-in user', () => {
    const conv = createMockConversation({
      lastMessageSenderId: 'user-1',
      lastMessageDeliveredAt: 1000,
    });
    const { container } = renderWithContext(conv, { loggedInUserId: 'user-1' });

    const receiptEl = container.querySelector('[class*="cometchat-conversations__item-receipt"]');
    expect(receiptEl).toBeInTheDocument();
  });

  // 7b. A sent-but-not-yet-delivered message reads as 'sent' (single tick).
  it('shows the sent receipt for a delivered-pending message', () => {
    const conv = createMockConversation({
      lastMessageSenderId: 'user-1',
      lastMessageSentAt: Math.floor(Date.now() / 1000),
      lastMessageDeliveredAt: 0,
      lastMessageReadAt: 0,
    });
    const { container } = renderWithContext(conv, { loggedInUserId: 'user-1' });

    const receiptEl = container.querySelector('[class*="cometchat-conversations__item-receipt--"]');
    expect(receiptEl?.className).toContain('cometchat-conversations__item-receipt--sent');
  });

  // 7c. A read message is announced as read, not as sent.
  it('labels the receipt of a read message "Message read", which a sent one is not', () => {
    // The label's words come from the kit's shared CometChatLocalize, which every app has
    // (CometChatUIKit.init() creates it); the rest of this file runs without one.
    vi.spyOn(CometChatLocalize, 'getSharedInstance').mockReturnValue(new CometChatLocalize());
    const receipt = (readAt: number) =>
      renderWithContext(
        createMockConversation({
          lastMessageSenderId: 'user-1',
          lastMessageDeliveredAt: readAt,
          lastMessageReadAt: readAt,
        }),
        { loggedInUserId: 'user-1' }
      ).container.querySelector('.cometchat-conversations__item-receipt');

    const read = receipt(2000);
    expect(read).toHaveClass('cometchat-conversations__item-receipt--read');
    expect(read).toHaveAttribute('aria-label', 'Message read');
    const sent = receipt(0);
    expect(sent).toHaveClass('cometchat-conversations__item-receipt--sent');
    expect(sent).toHaveAttribute('aria-label', 'Message sent');
  });

  // 7d. Without a shared localizer the label is English, never the raw key.
  it('labels a read receipt "Message read" even with no shared localizer, not with its key', () => {
    const conv = createMockConversation({
      lastMessageSenderId: 'user-1',
      lastMessageDeliveredAt: 2000,
      lastMessageReadAt: 2000,
    });
    const { container } = renderWithContext(conv, { loggedInUserId: 'user-1' });

    expect(CometChatLocalize.getSharedInstance()).toBeNull();
    expect(container.querySelector('.cometchat-conversations__item-receipt')).toHaveAttribute(
      'aria-label',
      'Message read'
    );
  });

  // 8. Does NOT show receipt for messages from others
  it('does NOT show receipt for messages from others', () => {
    const conv = createMockConversation({ lastMessageSenderId: 'other-user' });
    const { container } = renderWithContext(conv, { loggedInUserId: 'user-1' });

    const receiptEl = container.querySelector('[class*="cometchat-conversations__item-receipt--"]');
    expect(receiptEl).not.toBeInTheDocument();
  });

  // 9. Shows correct subtitle for text messages
  it('shows correct subtitle for text messages', () => {
    const conv = createMockConversation({
      lastMessageType: 'text',
      lastMessageText: 'Hello world',
      lastMessageCategory: 'message',
    });
    renderWithContext(conv);

    expect(screen.getByText('Hello world')).toBeInTheDocument();
  });

  // 10. Shows "Image" with icon for image messages
  it('shows "Image" with icon for image messages', () => {
    const conv = createMockConversation({
      lastMessageType: 'image',
      lastMessageCategory: 'message',
    });
    const { container } = renderWithContext(conv);

    expect(screen.getByText('Image')).toBeInTheDocument();
    const iconEl = container.querySelector(
      '[class*="cometchat-conversations__item-subtitle-icon--image"]'
    );
    expect(iconEl).toBeInTheDocument();
  });

  // 11. Shows "Video" with icon for video messages
  it('shows "Video" with icon for video messages', () => {
    const conv = createMockConversation({
      lastMessageType: 'video',
      lastMessageCategory: 'message',
    });
    const { container } = renderWithContext(conv);

    expect(screen.getByText('Video')).toBeInTheDocument();
    const iconEl = container.querySelector(
      '[class*="cometchat-conversations__item-subtitle-icon--video"]'
    );
    expect(iconEl).toBeInTheDocument();
  });

  // 12. Shows "Audio" with icon for audio messages
  it('shows "Audio" with icon for audio messages', () => {
    const conv = createMockConversation({
      lastMessageType: 'audio',
      lastMessageCategory: 'message',
    });
    const { container } = renderWithContext(conv);

    expect(screen.getByText('Audio')).toBeInTheDocument();
    const iconEl = container.querySelector(
      '[class*="cometchat-conversations__item-subtitle-icon--audio"]'
    );
    expect(iconEl).toBeInTheDocument();
  });

  // 13. Shows "File" with icon for file messages
  it('shows "File" with icon for file messages', () => {
    const conv = createMockConversation({
      lastMessageType: 'file',
      lastMessageCategory: 'message',
    });
    const { container } = renderWithContext(conv);

    expect(screen.getByText('File')).toBeInTheDocument();
    const iconEl = container.querySelector(
      '[class*="cometchat-conversations__item-subtitle-icon--file"]'
    );
    expect(iconEl).toBeInTheDocument();
  });

  // 14. Shows type for poll messages (plugin provides friendly name when registry available)
  it('shows "Poll" for poll messages', () => {
    const conv = createMockConversation({
      lastMessageType: 'extension_poll',
      lastMessageCategory: 'custom',
    });
    renderWithContext(conv);

    expect(screen.getByText('Poll')).toBeInTheDocument();
  });

  // 15. Shows type for sticker messages (plugin provides friendly name when registry available)
  it('shows "Sticker" for sticker messages', () => {
    const conv = createMockConversation({
      lastMessageType: 'extension_sticker',
      lastMessageCategory: 'custom',
    });
    renderWithContext(conv);

    expect(screen.getByText('Sticker')).toBeInTheDocument();
  });

  // 16. Shows type for whiteboard messages (plugin provides friendly name when registry available)
  it('shows "Collaborative Whiteboard" for whiteboard messages', () => {
    const conv = createMockConversation({
      lastMessageType: 'extension_whiteboard',
      lastMessageCategory: 'custom',
    });
    renderWithContext(conv);

    expect(screen.getByText('Collaborative Whiteboard')).toBeInTheDocument();
  });

  // 17. Shows type for document messages (plugin provides friendly name when registry available)
  it('shows "Collaborative Document" for document messages', () => {
    const conv = createMockConversation({
      lastMessageType: 'extension_document',
      lastMessageCategory: 'custom',
    });
    renderWithContext(conv);

    expect(screen.getByText('Collaborative Document')).toBeInTheDocument();
  });

  // 18. Shows how a call went, from the user's side
  it.each([
    ['user-1', 'initiated', 'audio', 'Outgoing Call'],
    ['other-user', 'initiated', 'audio', 'Incoming Call'],
    ['other-user', 'ongoing', 'video', 'Call Answered'],
    ['user-1', 'ended', 'audio', 'Call Ended'],
    ['user-1', 'cancelled', 'audio', 'Call Canceled'],
    ['user-1', 'unanswered', 'video', 'Call Unanswered'],
    ['user-1', 'rejected', 'audio', 'Call Rejected'],
    ['user-1', 'busy', 'audio', 'Call Busy'],
    ['other-user', 'cancelled', 'audio', 'Missed Call'],
    ['other-user', 'unanswered', 'video', 'Missed Call'],
    ['other-user', 'rejected', 'audio', 'Call Rejected'],
    ['other-user', 'busy', 'audio', 'Missed Call'],
  ])('a call placed by %s that is %s (%s) reads "%s"', (initiator, status, type, text) => {
    const conv = createMockConversation({
      lastMessageType: type,
      lastMessageCategory: 'call',
      lastMessageSenderId: initiator,
      callStatus: status,
    });
    renderWithContext(conv, { loggedInUserId: 'user-1' });

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  // 19. A status it doesn't know still reads "Voice call" or "Video call"
  it.each([
    ['audio', 'Voice call'],
    ['video', 'Video call'],
  ])('an %s call with an unknown status reads "%s"', (type, text) => {
    const conv = createMockConversation({
      lastMessageType: type,
      lastMessageCategory: 'call',
      callStatus: 'something-new',
    });
    renderWithContext(conv);

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  // 20. Shows "Click to start conversation" when no last message
  it('shows "Click to start conversation" when no last message', () => {
    const conv = createMockConversation({ lastMessageType: null });
    renderWithContext(conv);

    expect(screen.getByText('Click to start conversation')).toBeInTheDocument();
  });

  // 21. Shows "Message is deleted" for deleted messages
  it('shows "Message is deleted" for deleted messages', () => {
    const conv = createMockConversation({ lastMessageDeletedAt: 1000 });
    renderWithContext(conv);

    expect(screen.getByText('Message is deleted')).toBeInTheDocument();
  });

  // 22. Without formatters, raw markdown is rendered as-is (formatters provide the conversion)
  it('renders bold markdown in subtitle (**bold** → <b>)', () => {
    const conv = createMockConversation({
      lastMessageType: 'text',
      lastMessageText: '**bold text**',
      lastMessageCategory: 'message',
    });
    const { container } = renderWithContext(conv);

    const subtitleText = container.querySelector(
      '[class*="cometchat-conversations__item-subtitle-text"]'
    );
    expect(subtitleText).toBeInTheDocument();
    // Without a plugin registry providing formatters, raw text is rendered as-is
    expect(subtitleText?.textContent).toContain('**bold text**');
  });

  // 23. Shows delete button on hover (via CSS class)
  it('shows the row menu on hover (via CSS class)', () => {
    // Delete used to be a standalone button; it now lives in a dropdown alongside
    // Pin/Unpin, so the menu — not the button — is what the row exposes.
    const conv = createMockConversation();
    const { container } = renderWithContext(conv);

    const menuView = container.querySelector('[class*="cometchat-conversations__item-menu-view"]');
    expect(menuView).toBeInTheDocument();
    expect(
      container.querySelector('[class*="cometchat-conversations__item-options"]')
    ).toBeTruthy();
  });

  // 24. Calls setConversationToBeDeleted when delete button clicked
  it('calls setConversationToBeDeleted from the menu', () => {
    const conv = createMockConversation();
    const { ctx, container } = renderWithContext(conv);

    clickRowOption(container, 'Delete conversation');
    expect(ctx.setConversationToBeDeleted).toHaveBeenCalledWith(conv);
  });

  // 25. Shows active state when conversation is active
  it('shows active state when conversation is active', () => {
    const conv = createMockConversation({ id: 'conv-1' });
    const { container } = renderWithContext(conv, { activeConversationId: 'conv-1' });

    const item = container.querySelector('[class*="cometchat-conversations__item--active"]');
    expect(item).toBeInTheDocument();
  });

  // 26. Shows selected state when conversation is selected
  it('shows selected state when conversation is selected', () => {
    const conv = createMockConversation({ id: 'conv-1' });
    const { container } = renderWithContext(conv, {
      selectedConversationIds: ['conv-1'],
    });

    const item = container.querySelector('[class*="cometchat-conversations__item--selected"]');
    expect(item).toBeInTheDocument();
  });
});

describe('CometChatConversationsItem — hideDeleteButton', () => {
  // These assert how Delete interacts with the OTHER menu entry, so the pin
  // feature has to be on; with it off there would be nothing else in the menu.
  beforeEach(async () => {
    resetPinSaveFeatures();
    vi.spyOn(CometChat, 'isPinMessageEnabled').mockResolvedValue(true);
    vi.spyOn(CometChat, 'isSaveMessageEnabled').mockResolvedValue(true);
    vi.spyOn(CometChat, 'isPinConversationEnabled').mockResolvedValue(true);
    await resolvePinSaveFeatures();
  });

  afterEach(() => {
    resetPinSaveFeatures();
  });

  it('hides the delete button when hideDeleteButton is true', () => {
    // BEHAVIOUR CHANGE: this used to remove the menu entirely, because Delete was
    // the only action in it. Pin/Unpin now shares that menu, so hiding Delete
    // leaves the menu in place with Pin only. Use `hidePinConversation` as well to
    // get the old "no menu at all" result — asserted below.
    const conv = createMockConversation();
    const { container } = renderWithContext(conv, {}, { hideDeleteButton: true });

    expect(screen.queryByRole('button', { name: 'Delete conversation' })).not.toBeInTheDocument();
    expect(
      container.querySelector('[class*="cometchat-conversations__item-menu-view"]')
    ).toBeInTheDocument();
  });

  it('removes the menu entirely when both delete and pin are hidden', () => {
    const conv = createMockConversation();
    const { container } = renderWithContext(
      conv,
      { hidePinConversation: true },
      { hideDeleteButton: true }
    );

    const menuView = container.querySelector('[class*="cometchat-conversations__item-menu-view"]');
    expect(menuView).not.toBeInTheDocument();
  });

  it('applies subtle-hover modifier class when hideDeleteButton is true', () => {
    const conv = createMockConversation();
    const { container } = renderWithContext(conv, {}, { hideDeleteButton: true });

    const item = container.querySelector('[class*="cometchat-conversations__item--subtle-hover"]');
    expect(item).toBeInTheDocument();
  });

  it('does NOT apply subtle-hover modifier when hideDeleteButton is false', () => {
    const conv = createMockConversation();
    const { container } = renderWithContext(conv);

    const item = container.querySelector('[class*="cometchat-conversations__item--subtle-hover"]');
    expect(item).not.toBeInTheDocument();
  });
});

describe('CometChatConversationsItem — group type icon', () => {
  it('labels the icon of a private group conversation', () => {
    const conv = createMockConversation({ type: 'group', groupType: 'private' });
    const { container } = renderWithContext(conv);

    const icon = container.querySelector('.cometchat-conversations__item-group-type');
    expect(icon).toHaveAttribute('aria-label', 'Private group');
    expect(icon).toHaveClass('cometchat-conversations__item-group-type--private');
  });

  it('labels the icon of a password group conversation', () => {
    const conv = createMockConversation({ type: 'group', groupType: 'password' });
    const { container } = renderWithContext(conv);

    const icon = container.querySelector('.cometchat-conversations__item-group-type');
    expect(icon).toHaveAttribute('aria-label', 'Password protected group');
    expect(icon).toHaveClass('cometchat-conversations__item-group-type--password');
  });

  it('shows no icon for a public group conversation', () => {
    const conv = createMockConversation({ type: 'group', groupType: 'public' });
    const { container } = renderWithContext(conv);

    expect(container.querySelector('.cometchat-conversations__item-group-type')).toBeNull();
  });

  it('shows no icon when hideGroupType is set', () => {
    const conv = createMockConversation({ type: 'group', groupType: 'private' });
    const { container } = renderWithContext(conv, { hideGroupType: true });

    expect(container.querySelector('.cometchat-conversations__item-group-type')).toBeNull();
  });
});

describe('CometChatConversationsItem — context-optional (standalone usage)', () => {
  it('renders without crashing when no context provider is present', () => {
    const conv = createMockConversation({ name: 'Bob' });
    const { container } = render(<CometChatConversationsItem conversation={conv} />);

    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(container.querySelector('[role="option"]')).toBeInTheDocument();
  });

  it('uses prop values when no context is available', () => {
    const conv = createMockConversation({ name: 'Bob', status: 'online' });
    const { container } = render(
      <CometChatConversationsItem
        conversation={conv}
        hideUserStatus={true}
        hideDeleteButton={true}
      />
    );

    // Status indicator should be hidden
    expect(screen.queryByTestId('status-indicator')).not.toBeInTheDocument();
    // Delete button should be hidden
    expect(screen.queryByRole('button', { name: 'Delete conversation' })).not.toBeInTheDocument();
    // Item should still render
    expect(container.querySelector('[role="option"]')).toBeInTheDocument();
  });

  it('does not show selection controls when no context is available', () => {
    const conv = createMockConversation();
    render(<CometChatConversationsItem conversation={conv} />);

    expect(screen.queryByTestId('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByTestId('radio')).not.toBeInTheDocument();
  });
});

describe('CometChatConversationsItem — pin conversation', () => {
  // The option is plan-gated. Resolve the flag on before every case so these
  // exercise the UI rather than the gate; the gate has its own test below.
  beforeEach(async () => {
    resetPinSaveFeatures();
    vi.spyOn(CometChat, 'isPinMessageEnabled').mockResolvedValue(true);
    vi.spyOn(CometChat, 'isSaveMessageEnabled').mockResolvedValue(true);
    vi.spyOn(CometChat, 'isPinConversationEnabled').mockResolvedValue(true);
    await resolvePinSaveFeatures();
  });

  afterEach(() => {
    resetPinSaveFeatures();
  });

  /** Overlay pin attributes onto the shared conversation fixture. */
  function withPin(conv: CometChat.Conversation, pin: 'global' | 'user' | 'none') {
    Object.assign(conv, {
      getPinnedAt: () => (pin === 'none' ? undefined : 100),
      getPinnedBy: () => (pin === 'global' ? 'app_system' : pin === 'user' ? 'me' : undefined),
      isPinned: () => pin !== 'none',
      isSystemPinned: () => pin === 'global',
    });
    return conv;
  }

  function openMenu(container: HTMLElement) {
    const trigger = container.querySelector<HTMLElement>('.cometchat-context-menu__trigger');
    expect(trigger).toBeTruthy();
    fireEvent.click(trigger!);
  }

  it('shows a pin indicator on a pinned conversation', () => {
    const conv = withPin(createMockConversation(), 'user');
    renderWithContext(conv);
    expect(screen.getByRole('img', { name: 'Pinned' })).toHaveClass(
      'cometchat-conversations__item-pin-indicator'
    );
  });

  it('shows the same indicator for an admin-global pin', () => {
    // One glyph for both tiers — they differ by available actions, not by icon.
    const conv = withPin(createMockConversation(), 'global');
    renderWithContext(conv);
    expect(screen.getByRole('img', { name: 'Pinned' })).toHaveClass(
      'cometchat-conversations__item-pin-indicator'
    );
  });

  it('shows no indicator when unpinned', () => {
    const conv = withPin(createMockConversation(), 'none');
    const { container } = renderWithContext(conv);
    expect(container.querySelector('.cometchat-conversations__item-pin-indicator')).toBeNull();
  });

  it('offers Pin on an unpinned conversation', () => {
    const conv = withPin(createMockConversation(), 'none');
    const { container, ctx } = renderWithContext(conv);
    openMenu(container);
    fireEvent.click(screen.getByText('Pin conversation'));
    expect(ctx.pinConversation).toHaveBeenCalledWith(conv);
  });

  it('offers Unpin on a user-pinned conversation', () => {
    const conv = withPin(createMockConversation(), 'user');
    const { container, ctx } = renderWithContext(conv);
    openMenu(container);
    fireEvent.click(screen.getByText('Unpin conversation'));
    expect(ctx.unpinConversation).toHaveBeenCalledWith(conv);
  });

  it('offers no unpin on an admin-global pin, but keeps Delete', () => {
    // The server rejects unpinning a global pin. Delete stays: it clears the
    // conversation while the row remains, like a freshly admin-pinned chat.
    const conv = withPin(createMockConversation(), 'global');
    const { container } = renderWithContext(conv);
    expect(rowOptionLabels(container)).toEqual(['Delete conversation']);
  });

  it('drops Pin/Unpin when hidePinConversation is set', () => {
    const conv = withPin(createMockConversation(), 'none');
    const { container } = renderWithContext(conv, { hidePinConversation: true });
    expect(rowOptionLabels(container)).toEqual(['Delete conversation']);
  });

  it('keeps Pin available when delete is hidden', () => {
    const conv = withPin(createMockConversation(), 'none');
    const { container } = renderWithContext(conv, { hideDeleteConversation: true });
    expect(rowOptionLabels(container)).toEqual(['Pin conversation']);
  });
});

describe('CometChatConversationsItem — pin conversation feature gate', () => {
  afterEach(() => {
    resetPinSaveFeatures();
  });

  it('offers no Pin option when the plan flag is off', async () => {
    resetPinSaveFeatures();
    vi.spyOn(CometChat, 'isPinMessageEnabled').mockResolvedValue(true);
    vi.spyOn(CometChat, 'isSaveMessageEnabled').mockResolvedValue(true);
    vi.spyOn(CometChat, 'isPinConversationEnabled').mockResolvedValue(false);
    await resolvePinSaveFeatures();

    const conv = createMockConversation();
    const { container } = renderWithContext(conv);

    // Delete is unaffected — it is not plan-gated.
    expect(rowOptionLabels(container)).toEqual(['Delete conversation']);
  });

  it('offers no Pin option before the flag has resolved', () => {
    // Resolution is async. Until it lands the gate reads false, so the option is
    // withheld rather than flashing in and out.
    resetPinSaveFeatures();
    const conv = createMockConversation();
    const { container } = renderWithContext(conv);

    expect(rowOptionLabels(container)).not.toContain('Pin conversation');
  });
});

describe('CometChatConversationsItem — menu presentation', () => {
  afterEach(() => {
    resetPinSaveFeatures();
  });

  async function withPinEnabled(enabled: boolean) {
    resetPinSaveFeatures();
    vi.spyOn(CometChat, 'isPinMessageEnabled').mockResolvedValue(true);
    vi.spyOn(CometChat, 'isSaveMessageEnabled').mockResolvedValue(true);
    vi.spyOn(CometChat, 'isPinConversationEnabled').mockResolvedValue(enabled);
    await resolvePinSaveFeatures();
  }

  it('shows a lone option as a bare icon, not behind a "more" trigger', async () => {
    // With Pin Conversation off, Delete is the only action — the row should look
    // as it did before pinning existed: one icon on hover, one click.
    await withPinEnabled(false);
    const conv = createMockConversation();
    const { container } = renderWithContext(conv);

    expect(container.querySelector('.cometchat-context-menu__trigger')).toBeNull();
    const topItems = container.querySelectorAll('.cometchat-context-menu__top-menu-item');
    expect(topItems).toHaveLength(1);
    expect(topItems[0]).toHaveAttribute('aria-label', 'Delete conversation');
  });

  it('acts directly when the lone option is clicked — no menu to open', async () => {
    await withPinEnabled(false);
    const conv = createMockConversation();
    const { container, ctx } = renderWithContext(conv);

    fireEvent.click(
      container.querySelector<HTMLElement>('.cometchat-context-menu__top-menu-item')!
    );
    expect(ctx.setConversationToBeDeleted).toHaveBeenCalledWith(conv);
  });

  it('collapses into a "more" trigger once there are two options', async () => {
    await withPinEnabled(true);
    const conv = createMockConversation();
    const { container } = renderWithContext(conv);

    expect(container.querySelector('.cometchat-context-menu__trigger')).toBeTruthy();
    expect(container.querySelectorAll('.cometchat-context-menu__top-menu-item')).toHaveLength(0);
  });

  it('gives both menu entries an icon', async () => {
    await withPinEnabled(true);
    const conv = createMockConversation();
    const { container } = renderWithContext(conv);

    fireEvent.click(container.querySelector<HTMLElement>('.cometchat-context-menu__trigger')!);
    const icons = container.querySelectorAll('.cometchat-context-menu__dropdown-item-icon');
    expect(icons).toHaveLength(2);
    // Delete supplies its own colour rather than the menu's grey filter.
    expect(container.querySelector('.cometchat-conversations__item-delete-glyph')).toBeTruthy();
  });
});

describe('CometChatConversationsItem — last message direction and group actions', () => {
  const subtitleText = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('.cometchat-conversations__item-subtitle-text');

  it('gives the last message the direction of its first letter', () => {
    const arabic = renderWithContext(
      createMockConversation({ lastMessageText: 'مرحبا John' })
    );
    expect(subtitleText(arabic.container)?.getAttribute('dir')).toBe('rtl');
    arabic.unmount();

    const english = renderWithContext(createMockConversation({ lastMessageText: 'Hello' }));
    expect(subtitleText(english.container)?.getAttribute('dir')).toBe('ltr');
    english.unmount();

    // No letter: left to right, as its bubble reads it, so "123 + 456 = 579" isn't reversed in a
    // right-to-left list.
    const digits = renderWithContext(createMockConversation({ lastMessageText: '123 + 456 = 579' }));
    expect(subtitleText(digits.container)?.getAttribute('dir')).toBe('ltr');
  });

  /** A group conversation whose last message is "Ali kicked Omar". */
  function kickedConversation() {
    const base = createMockConversation({
      type: 'group',
      lastMessageType: 'groupMember',
      lastMessageCategory: 'action',
    });
    const message = Object.assign(base.getLastMessage()!, {
      action: 'kicked',
      actionBy: { name: 'Ali' },
      actionOn: { name: 'Omar' },
      getAction: () => 'kicked',
      getActionBy: () => ({ getName: () => 'Ali' }),
      getActionOn: () => ({ getName: () => 'Omar' }),
    });
    (base as unknown as { getLastMessage: () => unknown }).getLastMessage = () => message;
    return base;
  }

  const previous = CometChatLocalize.getSharedInstance();
  afterEach(() => {
    CometChatLocalize.setSharedInstance(previous!);
  });

  it('builds a group action from the same sentence template as the message list', () => {
    CometChatLocalize.setSharedInstance(new CometChatLocalize({ language: 'en-us' }));
    const { container } = renderWithContext(kickedConversation());
    expect(subtitleText(container)?.textContent).toBe('Ali kicked Omar');
  });

  it("puts the names where the language's sentence puts them", () => {
    CometChatLocalize.setSharedInstance(new CometChatLocalize({ language: 'ar' }));
    const { container } = renderWithContext(kickedConversation());
    // "طرد {actor} {member}": the verb first, then each name isolated.
    expect(subtitleText(container)?.textContent).toBe(
      'طرد ⁨Ali⁩ ⁨Omar⁩'
    );
  });
});
