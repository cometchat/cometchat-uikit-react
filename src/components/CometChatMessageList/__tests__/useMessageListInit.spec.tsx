/**
 * Tests for useMessageListInit.
 *
 * Mocks the Manager constructor so `new CometChatMessageListManager(...)` returns
 * a stub with controllable async methods. Asserts the dispatches produced by
 * the initialization sequence across the major branches:
 *   - normal latest fetch (no target)
 *   - startFromUnread when there's a lastReadId + unread
 *   - explicit goToMessageId
 *   - no conversation available (getConversation rejects)
 *   - fetch failure path
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const createdManagers: Record<string, ReturnType<typeof vi.fn>>[] = [];
let currentManagerFactory: (() => Record<string, ReturnType<typeof vi.fn>>) | null = null;

vi.mock('../CometChatMessageListManager', () => {
  return {
    CometChatMessageListManager: vi.fn().mockImplementation(() => {
      const made = currentManagerFactory
        ? currentManagerFactory()
        : {
            fetchPrevious: vi.fn().mockResolvedValue([]),
            fetchAroundMessageId: vi.fn().mockResolvedValue({ messages: [], hasMoreNewer: false }),
            markAsDelivered: vi.fn().mockResolvedValue(undefined),
            markConversationAsRead: vi.fn().mockResolvedValue(undefined),
            getConversation: vi.fn().mockResolvedValue({
              getLastReadMessageId: () => null,
              getUnreadMessageCount: () => 0,
            }),
          };
      // The list's own request starts at the newest messages unless a test says not.
      const inst = { startsAtNewest: vi.fn().mockReturnValue(true), ...made };
      createdManagers.push(inst);
      return inst;
    }),
  };
});

import { useMessageListInit } from '../useMessageListInit';
import { CometChatMessageListManager } from '../CometChatMessageListManager';
import { CometChatEventsContext } from '../../../context/CometChatEventsContext';
import type { MessageListRefs } from '../messageListRefs';
import type {
  CometChatMessageListAction,
  CometChatUseMessageListOptions,
} from '../CometChatMessageList.types';
import { initialMessageListState } from '../CometChatMessageList.types';
import {
  buildUser,
  buildGroup,
  buildTextMessage,
  buildActionMessage,
} from '../../../testing/mock-builders';

function makeRefs(options: Partial<CometChatUseMessageListOptions> = {}) {
  const loggedInUser = options.loggedInUser ?? (buildUser({ uid: 'me' }) as never);
  const refs: MessageListRefs = {
    generationRef: { current: 0 },
    managerRef: { current: null },
    isFetchingPrevRef: { current: false },
    isFetchingNextRef: { current: false },
    lastUnreadMarkedIdRef: { current: '' },
    groupRef: { current: undefined },
    stateRef: { current: initialMessageListState },
    optionsRef: {
      current: {
        loggedInUser,
        ...options,
      } as CometChatUseMessageListOptions,
    },
    initializeRef: { current: null },
    pendingMessagesMap: {},
  };
  return refs;
}

function useHarness(options: Parameters<typeof useMessageListInit>[0], refs: MessageListRefs) {
  const [dispatched, setDispatched] = React.useState<CometChatMessageListAction[]>([]);
  const dispatch = React.useCallback((action: CometChatMessageListAction) => {
    setDispatched(list => [...list, action]);
  }, []);
  useMessageListInit(options, refs, dispatch);
  return { dispatched };
}

describe('useMessageListInit', () => {
  const loggedInUser = buildUser({ uid: 'me' });
  const user = buildUser({ uid: 'peer' });
  const group = buildGroup({ guid: 'room' });

  beforeEach(() => {
    vi.clearAllMocks();
    createdManagers.length = 0;
    currentManagerFactory = null;
  });

  function baseOptions(
    overrides: Partial<Parameters<typeof useMessageListInit>[0]>
  ): Parameters<typeof useMessageListInit>[0] {
    return {
      user: undefined,
      group: undefined,
      loggedInUser: loggedInUser as never,
      messagesRequestBuilder: undefined,
      parentMessageId: undefined,
      startFromUnreadMessages: false,
      goToMessageId: undefined,
      messageTypes: ['text'],
      messageCategories: ['message'],
      onError: undefined,
      onActiveChatChanged: undefined,
      ...overrides,
    } as Parameters<typeof useMessageListInit>[0];
  }

  it('turning group notices on or off in an open chat reloads it with the new request', async () => {
    const refs = makeRefs();
    const chat = { group: group as never, messageCategories: ['message', 'action'] };
    const { rerender } = renderHook(
      ({ opts }: { opts: Parameters<typeof useMessageListInit>[0] }) => useHarness(opts, refs),
      { initialProps: { opts: baseOptions(chat) } }
    );
    await waitFor(() => {
      expect(createdManagers[0]?.fetchPrevious).toHaveBeenCalledTimes(1);
    });

    // A new render with the same flag reloads nothing.
    rerender({ opts: baseOptions(chat) });
    await new Promise(r => setTimeout(r, 5));
    expect(createdManagers).toHaveLength(1);

    rerender({
      opts: baseOptions({ ...chat, hideGroupActionMessages: true, messageCategories: ['message'] }),
    });
    await waitFor(() => {
      expect(createdManagers[1]?.fetchPrevious).toHaveBeenCalledTimes(1);
    });
    const Manager = vi.mocked(CometChatMessageListManager);
    expect(Manager.mock.calls[1]?.[0]).toMatchObject({ messageCategories: ['message'] });

    rerender({ opts: baseOptions(chat) });
    await waitFor(() => {
      expect(createdManagers[2]?.fetchPrevious).toHaveBeenCalledTimes(1);
    });
    expect(Manager.mock.calls[2]?.[0]).toMatchObject({ messageCategories: ['message', 'action'] });
  });

  it('turning group notices on or off keeps a Mark as unread the user made in this chat', async () => {
    const peer = buildUser({ uid: 'peer' });
    const unread = Object.assign(buildTextMessage({ id: 10, sender: peer as never }), {
      setReadAt: vi.fn(),
      setDeliveredAt: vi.fn(),
    });
    currentManagerFactory = () => ({
      fetchPrevious: vi.fn().mockResolvedValue([unread]),
      fetchAroundMessageId: vi.fn().mockResolvedValue({ messages: [], hasMoreNewer: false }),
      markAsDelivered: vi.fn().mockResolvedValue(undefined),
      markConversationAsRead: vi.fn().mockResolvedValue(undefined),
      getConversation: vi.fn().mockResolvedValue({
        getLastReadMessageId: () => '9',
        getUnreadMessageCount: () => 1,
      }),
    });
    const refs = makeRefs();
    const chat = { group: group as never, messageCategories: ['message', 'action'] };
    const { result, rerender } = renderHook(
      ({ opts }: { opts: Parameters<typeof useMessageListInit>[0] }) => useHarness(opts, refs),
      { initialProps: { opts: baseOptions(chat) } }
    );
    // Opening the chat reads it.
    await waitFor(() => {
      expect(createdManagers[0]?.markConversationAsRead).toHaveBeenCalledTimes(1);
    });

    // The user marks message 10 unread, then the app hides group notices.
    refs.stateRef.current = {
      ...initialMessageListState,
      markedUnreadByUser: true,
      unreadCount: 1,
      lastReadMessageId: 9,
      showUnreadBanner: true,
    };
    rerender({
      opts: baseOptions({ ...chat, hideGroupActionMessages: true, messageCategories: ['message'] }),
    });
    await waitFor(() => {
      expect(createdManagers[1]?.fetchPrevious).toHaveBeenCalledTimes(1);
    });
    await new Promise(r => setTimeout(r, 5));
    expect(createdManagers[1]?.markConversationAsRead).not.toHaveBeenCalled();
    const types = result.current.dispatched.map(a => a.type);
    const reload = result.current.dispatched.slice(types.lastIndexOf('RESET'));
    expect(reload).toContainEqual({ type: 'SET_MARKED_UNREAD_BY_USER', value: true });
    expect(reload).toContainEqual({ type: 'SET_UNREAD_COUNT', count: 1 });
    expect(reload).toContainEqual({ type: 'SET_LAST_READ_MESSAGE_ID', messageId: 9 });
    expect(reload).toContainEqual({ type: 'SET_SHOW_UNREAD_BANNER', value: true });
    expect(reload).not.toContainEqual({ type: 'SET_UNREAD_COUNT', count: 0 });

    // Opening another chat starts afresh and reads it.
    rerender({
      opts: baseOptions({ user: peer as never, hideGroupActionMessages: true }),
    });
    await waitFor(() => {
      expect(createdManagers[2]?.markConversationAsRead).toHaveBeenCalledTimes(1);
    });
  });

  it('is a no-op when neither user nor group is provided', async () => {
    const refs = makeRefs();
    const { result } = renderHook(() => useHarness(baseOptions({}), refs));

    await new Promise(r => setTimeout(r, 5));

    expect(createdManagers).toHaveLength(0);
    expect(result.current.dispatched).toHaveLength(0);
  });

  it('runs the normal latest-fetch init when user is provided and no target', async () => {
    const peer = buildUser({ uid: 'peer' });
    const msgs = [
      Object.assign(buildTextMessage({ id: 10, sender: peer as never }), {
        setReadAt: vi.fn(),
        setDeliveredAt: vi.fn(),
      }),
    ];
    const fetchPrevious = vi.fn().mockResolvedValue(msgs);
    const getConversation = vi.fn().mockResolvedValue({
      getLastReadMessageId: () => null,
      getUnreadMessageCount: () => 0,
    });
    currentManagerFactory = () => ({
      fetchPrevious,
      fetchAroundMessageId: vi.fn().mockResolvedValue({ messages: [], hasMoreNewer: false }),
      markAsDelivered: vi.fn().mockResolvedValue(undefined),
      markConversationAsRead: vi.fn().mockResolvedValue(undefined),
      getConversation,
    });

    const refs = makeRefs();
    const onActiveChatChanged = vi.fn();
    const { result } = renderHook(() =>
      useHarness(baseOptions({ user: user as never, onActiveChatChanged }), refs)
    );

    await waitFor(() => {
      const types = result.current.dispatched.map(a => a.type);
      expect(types).toContain('FETCH_PREVIOUS_SUCCESS');
      expect(types).toContain('SET_HAS_REACHED_LATEST');
    });

    expect(createdManagers).toHaveLength(1);
    expect(createdManagers[0]?.fetchPrevious).toHaveBeenCalled();

    await waitFor(() => {
      expect(onActiveChatChanged).toHaveBeenCalled();
    });
  });

  it('fetches around lastReadId when startFromUnreadMessages is true and there are unread', async () => {
    const peer = buildUser({ uid: 'peer' });
    const msgs = [
      Object.assign(buildTextMessage({ id: 40, sender: peer as never }), {
        setReadAt: vi.fn(),
        setDeliveredAt: vi.fn(),
      }),
      Object.assign(buildTextMessage({ id: 50, sender: peer as never }), {
        setReadAt: vi.fn(),
        setDeliveredAt: vi.fn(),
      }),
      Object.assign(buildTextMessage({ id: 60, sender: peer as never }), {
        setReadAt: vi.fn(),
        setDeliveredAt: vi.fn(),
      }),
    ];
    currentManagerFactory = () => ({
      fetchPrevious: vi.fn().mockResolvedValue([]),
      fetchAroundMessageId: vi.fn().mockResolvedValue({
        messages: msgs,
        hasMoreNewer: true,
      }),
      markAsDelivered: vi.fn().mockResolvedValue(undefined),
      markConversationAsRead: vi.fn().mockResolvedValue(undefined),
      getConversation: vi.fn().mockResolvedValue({
        getLastReadMessageId: () => '50',
        getUnreadMessageCount: () => 3,
      }),
    });

    const refs = makeRefs();
    const { result } = renderHook(() =>
      useHarness(baseOptions({ user: user as never, startFromUnreadMessages: true }), refs)
    );

    await waitFor(() => {
      const types = result.current.dispatched.map(a => a.type);
      expect(types).toContain('FETCH_AROUND_SUCCESS');
      expect(types).toContain('SET_LAST_READ_MESSAGE_ID');
      // Target equals lastReadId, so banner should be shown
      expect(types).toContain('SET_SHOW_UNREAD_BANNER');
    });
  });

  it('fetches around goToMessageId when explicitly provided', async () => {
    const peer = buildUser({ uid: 'peer' });
    const msgs = [
      Object.assign(buildTextMessage({ id: 77, sender: peer as never }), {
        setReadAt: vi.fn(),
        setDeliveredAt: vi.fn(),
      }),
    ];
    currentManagerFactory = () => ({
      fetchPrevious: vi.fn().mockResolvedValue([]),
      fetchAroundMessageId: vi.fn().mockResolvedValue({
        messages: msgs,
        hasMoreNewer: false,
      }),
      markAsDelivered: vi.fn().mockResolvedValue(undefined),
      markConversationAsRead: vi.fn().mockResolvedValue(undefined),
      getConversation: vi.fn().mockResolvedValue({
        getLastReadMessageId: () => null,
        getUnreadMessageCount: () => 0,
      }),
    });

    const refs = makeRefs();
    const { result } = renderHook(() =>
      useHarness(baseOptions({ user: user as never, goToMessageId: 77 }), refs)
    );

    await waitFor(() => {
      const around = result.current.dispatched.find(a => a.type === 'FETCH_AROUND_SUCCESS');
      expect(around).toMatchObject({ targetMessageId: 77, highlight: true });
    });
  });

  it('proceeds with init when conversation fetch rejects (non-fatal)', async () => {
    currentManagerFactory = () => ({
      fetchPrevious: vi.fn().mockResolvedValue([]),
      fetchAroundMessageId: vi.fn(),
      markAsDelivered: vi.fn().mockResolvedValue(undefined),
      markConversationAsRead: vi.fn().mockResolvedValue(undefined),
      getConversation: vi.fn().mockRejectedValue(new Error('no convo yet')),
    });

    const refs = makeRefs();
    const { result } = renderHook(() => useHarness(baseOptions({ user: user as never }), refs));

    await waitFor(() => {
      const types = result.current.dispatched.map(a => a.type);
      expect(types).toContain('FETCH_PREVIOUS_SUCCESS');
    });
  });

  it('dispatches FETCH_PREVIOUS_ERROR when fetchPrevious fails during init', async () => {
    currentManagerFactory = () => ({
      fetchPrevious: vi.fn().mockRejectedValue(new Error('nope')),
      fetchAroundMessageId: vi.fn(),
      markAsDelivered: vi.fn().mockResolvedValue(undefined),
      markConversationAsRead: vi.fn().mockResolvedValue(undefined),
      getConversation: vi.fn().mockResolvedValue({
        getLastReadMessageId: () => null,
        getUnreadMessageCount: () => 0,
      }),
    });

    const refs = makeRefs();
    const onError = vi.fn();
    const { result } = renderHook(() =>
      useHarness(baseOptions({ user: user as never, onError }), refs)
    );

    await waitFor(() => {
      // Init dispatches FETCH_PREVIOUS_ERROR when fetchPrevious rejects
      expect(result.current.dispatched.some(a => a.type === 'FETCH_PREVIOUS_ERROR')).toBe(true);
      const errorAction = result.current.dispatched.find(a => a.type === 'FETCH_PREVIOUS_ERROR');
      expect((errorAction as { error: string }).error).toBe('nope');
    });
  });

  it('exposes the initialize callback on refs.initializeRef', async () => {
    const refs = makeRefs();

    renderHook(() => useHarness(baseOptions({ user: user as never }), refs));

    await waitFor(() => {
      expect(refs.initializeRef.current).toBeTypeOf('function');
    });
  });

  it('runs init for a group conversation', async () => {
    const refs = makeRefs();
    const { result } = renderHook(() => useHarness(baseOptions({ group: group as never }), refs));

    await waitFor(() => {
      expect(result.current.dispatched.some(a => a.type === 'FETCH_PREVIOUS_SUCCESS')).toBe(true);
    });

    expect(createdManagers).toHaveLength(1);
  });

  it('marks last incoming message as delivered on init', async () => {
    const other = buildUser({ uid: 'peer' });
    const lastMsg = Object.assign(buildTextMessage({ id: 50, sender: other as never }), {
      setReadAt: vi.fn(),
      setDeliveredAt: vi.fn(),
    });
    const markAsDelivered = vi.fn().mockResolvedValue(undefined);
    currentManagerFactory = () => ({
      fetchPrevious: vi.fn().mockResolvedValue([lastMsg]),
      fetchAroundMessageId: vi.fn(),
      markAsDelivered,
      markConversationAsRead: vi.fn().mockResolvedValue(undefined),
      getConversation: vi.fn().mockResolvedValue({
        getLastReadMessageId: () => null,
        getUnreadMessageCount: () => 0,
      }),
    });

    const refs = makeRefs();
    renderHook(() => useHarness(baseOptions({ user: user as never }), refs));

    await waitFor(() => {
      expect(markAsDelivered).toHaveBeenCalledWith(lastMsg);
    });
  });

  it('skips markAsDelivered when the last message is from the logged-in user', async () => {
    const lastMsg = Object.assign(buildTextMessage({ id: 50, sender: loggedInUser as never }), {
      setReadAt: vi.fn(),
      setDeliveredAt: vi.fn(),
    });
    const markAsDelivered = vi.fn().mockResolvedValue(undefined);
    currentManagerFactory = () => ({
      fetchPrevious: vi.fn().mockResolvedValue([lastMsg]),
      fetchAroundMessageId: vi.fn(),
      markAsDelivered,
      markConversationAsRead: vi.fn().mockResolvedValue(undefined),
      getConversation: vi.fn().mockResolvedValue({
        getLastReadMessageId: () => null,
        getUnreadMessageCount: () => 0,
      }),
    });

    const refs = makeRefs();
    const { result } = renderHook(() => useHarness(baseOptions({ user: user as never }), refs));

    await waitFor(() => {
      expect(result.current.dispatched.some(a => a.type === 'FETCH_PREVIOUS_SUCCESS')).toBe(true);
    });

    // Wait for any async path that would call markAsDelivered
    await new Promise(r => setTimeout(r, 20));

    expect(markAsDelivered).not.toHaveBeenCalled();
  });

  // D1: the reconnect path bumps the generation and replaces the manager before
  // calling initializeRef; a re-run must use those, not the values captured at
  // mount, or it bails out as stale and an empty chat never leaves 'idle'.
  it('initializeRef re-runs against the current manager and generation (D1)', async () => {
    const refs = makeRefs();
    const { result } = renderHook(() =>
      useHarness(baseOptions({ user: user as never }), refs)
    );
    await waitFor(() => {
      expect(result.current.dispatched.some(a => a.type === 'FETCH_PREVIOUS_SUCCESS')).toBe(true);
    });
    const firstRunSuccesses = result.current.dispatched.filter(
      a => a.type === 'FETCH_PREVIOUS_SUCCESS'
    ).length;

    // What connection/connected does for an empty list.
    const reconnectManager = {
      startsAtNewest: () => true,
      fetchPrevious: vi.fn().mockResolvedValue([]),
      fetchAroundMessageId: vi.fn().mockResolvedValue({ messages: [], hasMoreNewer: false }),
      markAsDelivered: vi.fn().mockResolvedValue(undefined),
      markConversationAsRead: vi.fn().mockResolvedValue(undefined),
      getConversation: vi.fn().mockResolvedValue({
        getLastReadMessageId: () => null,
        getUnreadMessageCount: () => 0,
      }),
    };
    refs.generationRef.current += 1;
    refs.managerRef.current = reconnectManager as never;
    refs.initializeRef.current?.();

    await waitFor(() => {
      expect(reconnectManager.fetchPrevious).toHaveBeenCalledTimes(1);
      expect(
        result.current.dispatched.filter(a => a.type === 'FETCH_PREVIOUS_SUCCESS').length
      ).toBe(firstRunSuccesses + 1);
    });
    expect(reconnectManager.getConversation).toHaveBeenCalledTimes(1);
  });
});


describe('useMessageListInit: opening at a read point the list does not show', () => {
  const peer = buildUser({ uid: 'peer' });
  const group = buildGroup({ guid: 'room' });
  const shown = [40, 60].map(id =>
    Object.assign(
      buildTextMessage({ id, sender: peer as never, receiverType: 'group', receiverId: 'room' }),
      { setReadAt: vi.fn(), setDeliveredAt: vi.fn() }
    )
  );

  beforeEach(() => {
    vi.clearAllMocks();
    createdManagers.length = 0;
  });

  /**
   * The read point is 50, a group notice: the window around it holds 40 and 60,
   * and newer messages follow unless `reachesNewest`.
   */
  function open(anchor: unknown, reachesNewest = false) {
    currentManagerFactory = () => ({
      fetchPrevious: vi.fn().mockResolvedValue([]),
      fetchAroundMessageId: vi.fn().mockResolvedValue({
        messages: shown,
        hasMoreNewer: !reachesNewest,
        anchor,
      }),
      markAsDelivered: vi.fn().mockResolvedValue(undefined),
      markConversationAsRead: vi.fn().mockResolvedValue(undefined),
      getConversation: vi.fn().mockResolvedValue({
        getLastReadMessageId: () => '50',
        getUnreadMessageCount: () => 3,
      }),
    });
    const refs = makeRefs();
    return renderHook(() => {
      const [dispatched, setDispatched] = React.useState<CometChatMessageListAction[]>([]);
      const dispatch = React.useCallback((action: CometChatMessageListAction) => {
        setDispatched(list => [...list, action]);
      }, []);
      useMessageListInit(
        {
          user: undefined,
          group: group as never,
          loggedInUser: buildUser({ uid: 'me' }) as never,
          messagesRequestBuilder: undefined,
          parentMessageId: undefined,
          startFromUnreadMessages: true,
          goToMessageId: undefined,
          messageTypes: ['text'],
          messageCategories: ['message'],
          onError: undefined,
          onActiveChatChanged: undefined,
        },
        refs,
        dispatch
      );
      return { dispatched };
    });
  }

  it('marks the conversation read and shows the banner, as for a shown read point', async () => {
    const { result } = open(buildActionMessage({ id: 50, groupId: 'room' }));

    await waitFor(() => {
      expect(result.current.dispatched).toContainEqual({
        type: 'SET_SHOW_UNREAD_BANNER',
        value: true,
      });
    });
    expect(createdManagers[0]?.markConversationAsRead).toHaveBeenCalled();
    expect(result.current.dispatched).toContainEqual({ type: 'SET_UNREAD_COUNT', count: 0 });
  });

  it('a read point that could not be read, in a window short of the newest, leaves the unread count', async () => {
    const { result } = open(null);

    await waitFor(() => {
      expect(result.current.dispatched).toContainEqual({ type: 'SET_UNREAD_COUNT', count: 3 });
    });
    expect(createdManagers[0]?.markConversationAsRead).not.toHaveBeenCalled();
  });

  it('a window that reaches the newest message is read, even with no anchor', async () => {
    const { result } = open(null, true);

    await waitFor(() => {
      expect(result.current.dispatched).toContainEqual({ type: 'SET_UNREAD_COUNT', count: 0 });
    });
    expect(createdManagers[0]?.markConversationAsRead).toHaveBeenCalled();
  });
});

describe('useMessageListInit: a newest page that shows only part of the chat', () => {
  const peer = buildUser({ uid: 'peer' });
  const group = buildGroup({ guid: 'room' });
  const textIn = (id: number) =>
    Object.assign(
      buildTextMessage({ id, sender: peer as never, receiverType: 'group', receiverId: 'room' }),
      { setReadAt: vi.fn(), setDeliveredAt: vi.fn() }
    );

  beforeEach(() => {
    vi.clearAllMocks();
    createdManagers.length = 0;
  });

  /**
   * Open the group at its newest page. The read point is a group notice the
   * list leaves out (`lastRead`), and `unread` messages follow it on the server.
   */
  function openLatest(page: Promise<unknown>, lastRead: string, unread: number, startsAtNewest = true) {
    currentManagerFactory = () => ({
      startsAtNewest: vi.fn().mockReturnValue(startsAtNewest),
      fetchPrevious: vi.fn().mockReturnValue(page),
      fetchAroundMessageId: vi.fn(),
      markAsDelivered: vi.fn().mockResolvedValue(undefined),
      markConversationAsRead: vi.fn().mockResolvedValue(undefined),
      getConversation: vi.fn().mockResolvedValue({
        getLastReadMessageId: () => lastRead,
        getUnreadMessageCount: () => unread,
        getConversationId: () => 'group_room',
      }),
    });
    const publish = vi.fn();
    const bridge = { subscribe: () => () => undefined, publish };
    const refs = makeRefs();
    const view = renderHook(
      () => {
        const [dispatched, setDispatched] = React.useState<CometChatMessageListAction[]>([]);
        const dispatch = React.useCallback((action: CometChatMessageListAction) => {
          setDispatched(list => [...list, action]);
        }, []);
        useMessageListInit(
          {
            user: undefined,
            group: group as never,
            loggedInUser: buildUser({ uid: 'me' }) as never,
            messagesRequestBuilder: undefined,
            parentMessageId: undefined,
            startFromUnreadMessages: false,
            goToMessageId: undefined,
            messageTypes: ['text'],
            messageCategories: ['message'],
            onError: undefined,
            onActiveChatChanged: undefined,
          },
          refs,
          dispatch
        );
        return { dispatched };
      },
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <CometChatEventsContext.Provider value={bridge}>{children}</CometChatEventsContext.Provider>
        ),
      }
    );
    return { ...view, publish };
  }

  it('a read point between shown messages: read on open', async () => {
    const { result } = openLatest(Promise.resolve([textIn(40), textIn(60)]), '50', 3);

    await waitFor(() => {
      expect(result.current.dispatched).toContainEqual({ type: 'SET_UNREAD_COUNT', count: 0 });
    });
    expect(createdManagers[0]?.markConversationAsRead).toHaveBeenCalled();
  });

  it('a read point after every shown message, with only hidden messages unread: read on open', async () => {
    const { result } = openLatest(Promise.resolve([textIn(40), textIn(60)]), '70', 2);

    await waitFor(() => {
      expect(result.current.dispatched).toContainEqual({ type: 'SET_UNREAD_COUNT', count: 0 });
    });
    expect(createdManagers[0]?.markConversationAsRead).toHaveBeenCalled();
  });

  it('a chat the list shows nothing of: read on open, and the conversation list hears it', async () => {
    const { result, publish } = openLatest(Promise.resolve([]), '50', 2);

    await waitFor(() => {
      expect(result.current.dispatched).toContainEqual({ type: 'SET_UNREAD_COUNT', count: 0 });
    });
    expect(createdManagers[0]?.markConversationAsRead).toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith({
      type: 'ui:conversation/read',
      conversationId: 'group_room',
    });
  });

  it("an app's builder that starts at an older message: its page does not read the newer unread ones", async () => {
    // The builder was set to message 39; the read point (100) and 3 unread are newer.
    const { result } = openLatest(Promise.resolve([textIn(38), textIn(39)]), '100', 3, false);

    await waitFor(() => {
      expect(result.current.dispatched).toContainEqual({ type: 'SET_UNREAD_COUNT', count: 3 });
    });
    expect(createdManagers[0]?.markConversationAsRead).not.toHaveBeenCalled();
  });

  it('a page that failed to load marks nothing', async () => {
    const { result } = openLatest(Promise.reject(new Error('offline')), '50', 3);

    await waitFor(() => {
      expect(result.current.dispatched).toContainEqual({ type: 'SET_UNREAD_COUNT', count: 3 });
    });
    expect(createdManagers[0]?.markConversationAsRead).not.toHaveBeenCalled();
  });
});
