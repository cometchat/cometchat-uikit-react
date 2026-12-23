import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildUser,
  buildGroup,
  buildTextMessage,
  buildActionMessage,
} from '../../../testing/mock-builders';

// Hoist mocks for vi.mock factory
const {
  mockFetchPrevious,
  mockFetchNext,
  mockSendMessage,
  mockSendMediaMessage,
  mockEditMessage,
  mockDeleteMessage,
  mockMarkAsRead,
  mockMarkConversationAsRead,
  mockMarkAsDelivered,
  mockGetConversation,
  mockMarkMessageAsUnread,
  mockBuild,
  mockWithParent,
  mockGetMessageDetails,
} = vi.hoisted(() => ({
  mockFetchPrevious: vi.fn().mockResolvedValue([]),
  mockFetchNext: vi.fn().mockResolvedValue([]),
  mockSendMessage: vi.fn().mockResolvedValue({}),
  mockSendMediaMessage: vi.fn().mockResolvedValue({}),
  mockEditMessage: vi.fn().mockResolvedValue({}),
  mockDeleteMessage: vi.fn().mockResolvedValue({}),
  mockMarkAsRead: vi.fn().mockResolvedValue(undefined),
  mockMarkConversationAsRead: vi.fn().mockResolvedValue(undefined),
  mockMarkAsDelivered: vi.fn().mockResolvedValue(undefined),
  mockGetConversation: vi.fn().mockResolvedValue({}),
  mockMarkMessageAsUnread: vi.fn().mockResolvedValue({}),
  mockBuild: vi.fn(),
  mockWithParent: vi.fn(),
  mockGetMessageDetails: vi.fn(),
}));

vi.mock('@cometchat/chat-sdk-javascript', () => {
  const builderInstance = {
    setLimit: vi.fn().mockReturnThis(),
    setUID: vi.fn().mockReturnThis(),
    setGUID: vi.fn().mockReturnThis(),
    setParentMessageId: vi.fn().mockReturnThis(),
    setTypes: vi.fn().mockReturnThis(),
    setCategories: vi.fn().mockReturnThis(),
    setMessageId: vi.fn().mockReturnThis(),
    hideReplies: vi.fn().mockReturnThis(),
    hideDeletedMessages: vi.fn().mockReturnThis(),
    withParent: mockWithParent.mockReturnThis(),
    build: mockBuild.mockReturnValue({
      fetchPrevious: mockFetchPrevious,
      fetchNext: mockFetchNext,
    }),
  };

  return {
    CometChat: {
      RECEIVER_TYPE: { USER: 'user', GROUP: 'group' },
      MessagesRequestBuilder: vi.fn().mockImplementation(() => builderInstance),
      TextMessage: vi.fn().mockImplementation(() => ({
        setParentMessageId: vi.fn(),
      })),
      MediaMessage: vi.fn().mockImplementation(() => ({
        setParentMessageId: vi.fn(),
      })),
      sendMessage: mockSendMessage,
      sendMediaMessage: mockSendMediaMessage,
      editMessage: mockEditMessage,
      deleteMessage: mockDeleteMessage,
      markAsRead: mockMarkAsRead,
      markConversationAsRead: mockMarkConversationAsRead,
      markAsDelivered: mockMarkAsDelivered,
      getConversation: mockGetConversation,
      markMessageAsUnread: mockMarkMessageAsUnread,
      getMessageDetails: mockGetMessageDetails,
    },
  };
});

import { CometChatMessageListManager } from '../CometChatMessageListManager';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('CometChatMessageListManager — withParent', () => {
  const user = buildUser({ uid: 'user-1' });

  it('does NOT request the parent in an ordinary thread', () => {
    // Regression: the parent is rendered by the thread header, so including it
    // in the reply list showed the same message twice.
    new CometChatMessageListManager({ user: user as never, parentMessageId: 42 });
    expect(mockWithParent).toHaveBeenCalledWith(false);
  });

  it('DOES request the parent in agent chat, where cards are thread replies', () => {
    new CometChatMessageListManager({
      user: user as never,
      parentMessageId: 42,
      isAgentChat: true,
    });
    expect(mockWithParent).toHaveBeenCalledWith(true);
  });

  it('does not touch withParent outside a thread', () => {
    new CometChatMessageListManager({ user: user as never });
    expect(mockWithParent).not.toHaveBeenCalled();
  });
});

describe('CometChatMessageListManager', () => {
  const user = buildUser({ uid: 'user-1' });
  const group = buildGroup({ guid: 'group-1' });

  it('creates with user', () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    expect(manager.getReceiverId()).toBe('user-1');
    expect(manager.getReceiverType()).toBe('user');
  });

  it('creates with group', () => {
    const manager = new CometChatMessageListManager({ group: group as never });
    expect(manager.getReceiverId()).toBe('group-1');
    expect(manager.getReceiverType()).toBe('group');
  });

  it('fetchPrevious calls SDK', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    await manager.fetchPrevious();
    expect(mockFetchPrevious).toHaveBeenCalled();
  });

  it('fetchNext returns empty when no next request', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    const result = await manager.fetchNext();
    expect(result).toEqual([]);
  });

  it('fetchNext works after initNextRequest', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    manager.initNextRequest(100);
    await manager.fetchNext();
    expect(mockFetchNext).toHaveBeenCalled();
  });

  it('fetchAroundMessageId fetches and initializes next request', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    await manager.fetchAroundMessageId(50);
    expect(mockFetchPrevious).toHaveBeenCalled();
    // After fetchAround, fetchNext should work
    await manager.fetchNext();
    expect(mockFetchNext).toHaveBeenCalled();
  });

  it('sendTextMessage calls SDK', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    await manager.sendTextMessage('hello');
    expect(mockSendMessage).toHaveBeenCalled();
  });

  it('sendMediaMessage calls SDK', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    const file = new File([''], 'test.jpg', { type: 'image/jpeg' });
    await manager.sendMediaMessage(file, 'image');
    expect(mockSendMediaMessage).toHaveBeenCalled();
  });

  it('editMessage calls SDK', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    await manager.editMessage({} as never);
    expect(mockEditMessage).toHaveBeenCalled();
  });

  it('deleteMessage calls SDK', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    await manager.deleteMessage(123);
    expect(mockDeleteMessage).toHaveBeenCalled();
  });

  it('markAsRead calls SDK', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    await manager.markAsRead({} as never);
    expect(mockMarkAsRead).toHaveBeenCalled();
  });

  it('markConversationAsRead calls SDK with correct params', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    await manager.markConversationAsRead();
    expect(mockMarkConversationAsRead).toHaveBeenCalledWith('user-1', 'user');
  });

  it('markAsDelivered calls SDK', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    await manager.markAsDelivered({} as never);
    expect(mockMarkAsDelivered).toHaveBeenCalled();
  });

  it('getConversation calls SDK', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    await manager.getConversation();
    expect(mockGetConversation).toHaveBeenCalledWith('user-1', 'user');
  });

  it('markMessageAsUnread calls SDK and returns conversation', async () => {
    const manager = new CometChatMessageListManager({ user: user as never });
    await manager.markMessageAsUnread({} as never);
    expect(mockMarkMessageAsUnread).toHaveBeenCalled();
  });

  it('sendTextMessage passes parentMessageId when provided', async () => {
    const { CometChat } = await import('@cometchat/chat-sdk-javascript');
    const manager = new CometChatMessageListManager({ user: user as never });
    await manager.sendTextMessage('hello', 42);
    // TextMessage constructor was called
    expect(CometChat.TextMessage).toHaveBeenCalled();
    // The instance should have setParentMessageId called
    const instance = (CometChat.TextMessage as unknown as ReturnType<typeof vi.fn>).mock.results[0]
      ?.value;
    expect(instance.setParentMessageId).toHaveBeenCalledWith(42);
  });

  it('sendMediaMessage passes parentMessageId when provided', async () => {
    const { CometChat } = await import('@cometchat/chat-sdk-javascript');
    const manager = new CometChatMessageListManager({ user: user as never });
    const file = new File([''], 'test.jpg', { type: 'image/jpeg' });
    await manager.sendMediaMessage(file, 'image', 42);
    const instance = (CometChat.MediaMessage as unknown as ReturnType<typeof vi.fn>).mock.results[0]
      ?.value;
    expect(instance.setParentMessageId).toHaveBeenCalledWith(42);
  });

  it('errors propagate (not caught)', async () => {
    mockFetchPrevious.mockRejectedValueOnce(new Error('SDK error'));
    const manager = new CometChatMessageListManager({ user: user as never });
    await expect(manager.fetchPrevious()).rejects.toThrow('SDK error');
  });
});

describe('CometChatMessageListManager — the message a jump opens at follows the list filter', () => {
  const group = buildGroup({ guid: 'group-1' });
  const notice = buildActionMessage({ id: 50, groupId: 'group-1' });
  const text = (id: number) =>
    buildTextMessage({ id, receiverType: 'group', receiverId: 'group-1' });

  /** The page before the target, the target (or how reading it fails), the page after it. */
  function primeWindow(target: Promise<unknown> = Promise.resolve(notice)) {
    mockFetchPrevious.mockResolvedValueOnce([text(40)]);
    mockFetchNext.mockResolvedValueOnce([text(60)]);
    mockGetMessageDetails.mockReturnValueOnce(target);
  }

  it('leaves out a target of a type the list does not load, and still reports it as the anchor', async () => {
    primeWindow();
    const manager = new CometChatMessageListManager({
      group: group as never,
      messageTypes: ['text'],
      messageCategories: ['message'],
    });
    const result = await manager.fetchAroundMessageId(50);
    expect(result.messages.map(m => m.getId())).toEqual([40, 60]);
    expect(result.anchor).toBe(notice);
  });

  it('keeps a target the list shows', async () => {
    primeWindow();
    const manager = new CometChatMessageListManager({
      group: group as never,
      messageTypes: ['text', 'groupMember'],
      messageCategories: ['message', 'action'],
    });
    const result = await manager.fetchAroundMessageId(50);
    expect(result.messages.map(m => m.getId())).toEqual([40, 50, 60]);
    expect(result.anchor).toBe(notice);
  });

  it('reports no anchor when the target cannot be read', async () => {
    primeWindow(Promise.reject(new Error('not found')));
    const manager = new CometChatMessageListManager({ group: group as never });
    const result = await manager.fetchAroundMessageId(50);
    expect(result.messages.map(m => m.getId())).toEqual([40, 60]);
    expect(result.anchor).toBeNull();
  });

  it("acceptsMessage goes by a consumer builder's types and categories over the list props", () => {
    const builder = {
      types: ['groupMember'],
      categories: ['action'],
      setGUID: vi.fn(),
      setMessageId: vi.fn(),
      build: () => ({ fetchPrevious: mockFetchPrevious, fetchNext: mockFetchNext }),
    };
    const manager = new CometChatMessageListManager({
      group: group as never,
      builder: builder as never,
      messageTypes: ['text'],
      messageCategories: ['message'],
    });
    expect(manager.acceptsMessage(notice as never)).toBe(true);
    expect(manager.acceptsMessage(text(1) as never)).toBe(false);
  });
});

describe("CometChatMessageListManager — an app's request builder gets the list's chat", () => {
  /** A builder like the SDK's: setters write fields on `this`; `built` records each build. */
  function appBuilder(fields: { uid?: string; guid?: string } = {}) {
    const built: { uid?: string; guid?: string; messageId?: number }[] = [];
    const builder = {
      ...fields,
      types: ['text'],
      setUID(this: Record<string, unknown>, uid: string) {
        this.uid = uid;
        return this;
      },
      setGUID(this: Record<string, unknown>, guid: string) {
        this.guid = guid;
        return this;
      },
      setMessageId(this: Record<string, unknown>, id: number) {
        this.messageId = id;
        return this;
      },
      build(this: { uid?: string; guid?: string; messageId?: number }) {
        built.push({ uid: this.uid, guid: this.guid, messageId: this.messageId });
        return { fetchPrevious: mockFetchPrevious, fetchNext: mockFetchNext };
      },
    };
    return { builder, built };
  }

  it('a 1:1 list sets its user, over a group the builder named', () => {
    const { builder, built } = appBuilder({ guid: 'other-group' });
    new CometChatMessageListManager({ user: buildUser({ uid: 'bob' }) as never, builder: builder as never });
    expect(built).toEqual([{ uid: 'bob', guid: undefined, messageId: undefined }]);
  });

  it('a group list sets its group, over a user the builder named', () => {
    const { builder, built } = appBuilder({ uid: 'someone' });
    new CometChatMessageListManager({ group: buildGroup({ guid: 'room' }) as never, builder: builder as never });
    expect(built).toEqual([{ uid: undefined, guid: 'room', messageId: undefined }]);
  });

  it("the pagination anchor and the chat go on a copy: the app's builder never changes", async () => {
    mockFetchPrevious.mockResolvedValueOnce([]);
    mockFetchNext.mockResolvedValueOnce([]);
    mockGetMessageDetails.mockReturnValueOnce(Promise.resolve(null));
    const { builder, built } = appBuilder();
    const manager = new CometChatMessageListManager({
      user: buildUser({ uid: 'bob' }) as never,
      builder: builder as never,
    });
    await manager.fetchAroundMessageId(50);
    expect(built.at(-1)).toEqual({ uid: 'bob', guid: undefined, messageId: 50 });
    expect(builder).not.toHaveProperty('uid');
    expect(builder).not.toHaveProperty('messageId');
  });
});

describe("CometChatMessageListManager — an app's builder's own limit and starting point", () => {
  const user = buildUser({ uid: 'bob' });
  const text = (id: number) => buildTextMessage({ id, receiverId: 'bob' });

  /** A builder like the SDK's, with the fields its setters write. */
  function appBuilder(fields: { limit?: number; id?: number; timestamp?: number } = {}) {
    return {
      ...fields,
      setUID: vi.fn(),
      setMessageId: vi.fn(),
      build: () => ({ fetchPrevious: mockFetchPrevious, fetchNext: mockFetchNext }),
    };
  }

  it("a jump's newer page is full at the builder's own limit, so more may follow", async () => {
    mockFetchPrevious.mockResolvedValueOnce([text(39)]);
    mockGetMessageDetails.mockReturnValueOnce(Promise.resolve(text(40)));
    mockFetchNext.mockResolvedValueOnce([text(41)]);
    const manager = new CometChatMessageListManager({
      user: user as never,
      builder: appBuilder({ limit: 1 }) as never,
    });

    const result = await manager.fetchAroundMessageId(40);

    expect(manager.getPageLimit()).toBe(1);
    expect(result.hasMoreNewer).toBe(true);
  });

  it("the list's own limit, or 30, without a builder limit", () => {
    expect(new CometChatMessageListManager({ user: user as never, limit: 50 }).getPageLimit()).toBe(50);
    expect(
      new CometChatMessageListManager({ user: user as never, builder: appBuilder() as never }).getPageLimit()
    ).toBe(30);
  });

  it('a builder set to a message id or a time does not start at the newest messages', () => {
    const startsAtNewest = (builder?: ReturnType<typeof appBuilder>) =>
      new CometChatMessageListManager({ user: user as never, builder: builder as never }).startsAtNewest();
    expect(startsAtNewest()).toBe(true);
    expect(startsAtNewest(appBuilder())).toBe(true);
    expect(startsAtNewest(appBuilder({ id: 39 }))).toBe(false);
    expect(startsAtNewest(appBuilder({ timestamp: 1_700_000_000 }))).toBe(false);
  });
});
