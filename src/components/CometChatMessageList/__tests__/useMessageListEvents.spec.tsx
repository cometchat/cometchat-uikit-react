/**
 * Tests for useMessageListEvents.
 *
 * Drives the hook by emitting fake SDK events via a mocked CometChatEvents context,
 * then asserts the reducer actions dispatched in response.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CALL_END_FETCH_DELAYS_MS, announceRingingCallEnded } from '../../../context/calls/callEndSync';
import { publishCallEvent, setCallEventsEmitter } from '../../../context/calls/callEvents';
import { renderHook, act, waitFor } from '@testing-library/react';
import { CometChatEventsContext } from '../../../context/CometChatEventsContext';
import type { CometChatEvent } from '../../../context/CometChatEvents.types';
import { CometChatMessageStatus } from '../../../context/CometChatEvents.types';

vi.mock('../../../utils/offline/gate', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../utils/offline/gate')>()),
  isOfflineOn: vi.fn(() => false),
}));
vi.mock('../CometChatMessageList.sound', () => ({
  playIncomingSound: vi.fn(),
}));

import { playIncomingSound } from '../CometChatMessageList.sound';
import { useMessageListEvents } from '../useMessageListEvents';
import type { MessageListRefs } from '../messageListRefs';
import type {
  CometChatMessageListAction,
  CometChatMessageListState,
  CometChatUseMessageListOptions,
} from '../CometChatMessageList.types';
import { initialMessageListState } from '../CometChatMessageList.types';
import { messageListReducer } from '../CometChatMessageList.reducer';
import { isOfflineOn } from '../../../utils/offline/gate';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import {
  buildUser,
  buildGroup,
  buildTextMessage,
  buildMediaMessage,
  buildActionMessage,
} from '../../../testing/mock-builders';

// --- Test harness ---

function makeRefs(
  initialState: CometChatMessageListState = initialMessageListState,
  options: Partial<CometChatUseMessageListOptions> = {}
) {
  const manager = {
    markAsRead: vi.fn().mockResolvedValue(undefined),
    markConversationAsRead: vi.fn().mockResolvedValue(undefined),
    getPageLimit: vi.fn().mockReturnValue(30),
  };
  const loggedInUser = options.loggedInUser ?? (buildUser({ uid: 'me' }) as never);
  const refs: MessageListRefs = {
    generationRef: { current: 0 },
    managerRef: { current: manager as never },
    isFetchingPrevRef: { current: false },
    isFetchingNextRef: { current: false },
    lastUnreadMarkedIdRef: { current: '' },
    groupRef: { current: undefined },
    stateRef: { current: initialState },
    optionsRef: {
      current: {
        loggedInUser,
        ...options,
      } as CometChatUseMessageListOptions,
    },
    initializeRef: { current: null },
    unreadNotShownRef: { current: null },
    pendingMessagesMap: {},
  };
  return { refs, manager };
}

type Emit = (event: CometChatEvent) => void;

function setup(
  options: Parameters<typeof useMessageListEvents>[0],
  refs: MessageListRefs
): {
  emit: Emit;
  dispatched: CometChatMessageListAction[];
  publish: ReturnType<typeof vi.fn>;
} {
  const handlers = new Set<(event: CometChatEvent) => void>();
  const publish = vi.fn();
  const bridge = {
    subscribe: (handler: (event: CometChatEvent) => void) => {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    publish,
  };

  const dispatched: CometChatMessageListAction[] = [];
  const emit: Emit = event => {
    handlers.forEach(h => h(event));
  };

  renderHook(
    () => {
      useMessageListEvents(options, refs, a => dispatched.push(a));
    },
    {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <CometChatEventsContext.Provider value={bridge}>{children}</CometChatEventsContext.Provider>
      ),
    }
  );

  return { emit, dispatched, publish };
}

function baseOptions(
  overrides: Partial<Parameters<typeof useMessageListEvents>[0]>
): Parameters<typeof useMessageListEvents>[0] {
  return {
    user: undefined,
    group: undefined,
    loggedInUser: buildUser({ uid: 'me' }) as never,
    messagesRequestBuilder: undefined,
    parentMessage: undefined,
    parentMessageId: undefined,
    messageTypes: ['text'],
    messageCategories: ['message'],
    disableSoundForMessages: false,
    customSoundForMessages: undefined,
    scrollToBottomOnNewMessages: false,
    hideReceipts: false,
    ...overrides,
  } as Parameters<typeof useMessageListEvents>[0];
}

describe('useMessageListEvents', () => {
  const me = buildUser({ uid: 'me' });
  const peer = buildUser({ uid: 'peer' });
  const user = buildUser({ uid: 'peer' });
  const group = buildGroup({ guid: 'room' });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ---------------------------------------------------------------------------
  // Received messages
  // ---------------------------------------------------------------------------

  it('dispatches MESSAGE_RECEIVED + markAsRead when at bottom and hasReachedLatest', () => {
    const { refs, manager } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: true,
    });
    const msg = Object.assign(buildTextMessage({ id: 10, sender: peer as never }), {
      setReadAt: vi.fn(),
    });

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: msg as never });
    });

    expect(dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(true);
    expect(manager.markAsRead).toHaveBeenCalledWith(msg);
    expect(playIncomingSound).toHaveBeenCalled();
  });

  it('does not mark as read when scrolled up', () => {
    const { refs, manager } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: false,
    });
    const msg = Object.assign(buildTextMessage({ id: 10, sender: peer as never }), {
      setReadAt: vi.fn(),
    });

    const { emit } = setup(baseOptions({ user: user as never, loggedInUser: me as never }), refs);

    act(() => {
      emit({ type: 'message/text-received', message: msg as never });
    });

    expect(manager.markAsRead).not.toHaveBeenCalled();
  });

  it('skips sound when disableSoundForMessages is true', () => {
    const { refs } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: true,
    });
    const msg = Object.assign(buildTextMessage({ id: 10, sender: peer as never }), {
      setReadAt: vi.fn(),
    });

    const { emit } = setup(
      baseOptions({
        user: user as never,
        loggedInUser: me as never,
        disableSoundForMessages: true,
      }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: msg as never });
    });

    expect(playIncomingSound).not.toHaveBeenCalled();
  });

  it('ignores messages for a different conversation', () => {
    const { refs } = makeRefs({ ...initialMessageListState });
    const msg = Object.assign(
      buildTextMessage({
        id: 1,
        sender: buildUser({ uid: 'someone-else' }) as never,
        receiverId: 'different-peer',
      }),
      { setReadAt: vi.fn() }
    );

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: msg as never });
    });

    expect(dispatched).toHaveLength(0);
  });

  it('treats messages from logged-in user on another tab as own-from-elsewhere', () => {
    const { refs, manager } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: true,
      markedUnreadByUser: true,
    });
    // Message from the logged-in user, new id (not in messages), receiverId matches the peer
    const msg = Object.assign(
      buildTextMessage({ id: 10, sender: me as never, receiverId: 'peer' }),
      { setReadAt: vi.fn() }
    );

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: msg as never });
    });

    // Own message from elsewhere clears the markedUnreadByUser state
    expect(dispatched.some(a => a.type === 'SET_MARKED_UNREAD_BY_USER')).toBe(true);
    expect(dispatched.some(a => a.type === 'SET_CONVERSATION_READ')).toBe(true);
    expect(manager.markConversationAsRead).toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // Case 2 — the author is auto-subscribed to their own message's thread by default
  // ---------------------------------------------------------------------------

  it('stamps a same-device send subscribed (ui:message/sent), even top-level', () => {
    const { refs } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: true,
    });
    // Top-level own message with NO parentMessageId, threadSubscribed defaults to false.
    const msg = buildTextMessage({
      id: 20,
      sender: me as never,
      receiverId: 'peer',
      muid: 'muid-20',
    });
    expect(msg.isThreadSubscribed()).toBe(false);

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({
        type: 'ui:message/sent',
        message: msg as never,
        status: CometChatMessageStatus.inprogress,
      });
    });

    expect(msg.isThreadSubscribed()).toBe(true);
    expect(dispatched.some(a => a.type === 'MESSAGE_SEND_START')).toBe(true);
  });

  it('stamps an own message arriving over the socket from another device', () => {
    const { refs } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: true,
    });
    // From the logged-in user, new id (not tracked) → own-from-elsewhere path.
    const msg = Object.assign(
      buildTextMessage({ id: 21, sender: me as never, receiverId: 'peer' }),
      { setReadAt: vi.fn() }
    );
    expect(msg.isThreadSubscribed()).toBe(false);

    const { emit } = setup(baseOptions({ user: user as never, loggedInUser: me as never }), refs);

    act(() => {
      emit({ type: 'message/text-received', message: msg as never });
    });

    expect(msg.isThreadSubscribed()).toBe(true);
  });

  it('does NOT stamp a socket message from someone else', () => {
    const { refs } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: true,
    });
    const msg = Object.assign(
      buildTextMessage({ id: 22, sender: peer as never, receiverId: 'peer' }),
      { setReadAt: vi.fn() }
    );

    const { emit } = setup(baseOptions({ user: user as never, loggedInUser: me as never }), refs);

    act(() => {
      emit({ type: 'message/text-received', message: msg as never });
    });

    // Untrusted socket flag stays as-is — the server/fetch decides for others.
    expect(msg.isThreadSubscribed()).toBe(false);
  });

  it('dispatches UPDATE_REPLY_COUNT for thread replies in non-thread mode', () => {
    const { refs } = makeRefs();
    const threadReply = Object.assign(
      buildTextMessage({
        id: 99,
        sender: peer as never,
        receiverId: 'peer',
        parentMessageId: 5,
      }),
      { setReadAt: vi.fn() }
    );

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: threadReply as never });
    });

    const updateReply = dispatched.find(a => a.type === 'UPDATE_REPLY_COUNT');
    expect(updateReply).toMatchObject({ parentMessageId: 5 });
  });

  // ---------------------------------------------------------------------------
  // Case 3 — an incoming reply that @mentions me mirrors a subscribe
  // ---------------------------------------------------------------------------

  const mirrorEvent = {
    type: 'ui:thread/subscription-changed',
    parentMessageId: 5,
    subscribed: true,
  };

  it('mirrors a subscribe when an incoming reply from someone else @mentions me', () => {
    const { refs } = makeRefs();
    const reply = Object.assign(
      buildTextMessage({
        id: 99,
        sender: peer as never,
        receiverId: 'peer',
        parentMessageId: 5,
        mentionedUsers: [me as never],
      }),
      { setReadAt: vi.fn() }
    );

    const { emit, publish } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: reply as never });
    });

    expect(publish).toHaveBeenCalledWith(mirrorEvent);
  });

  it('does NOT mirror a reply that does not mention me', () => {
    const { refs } = makeRefs();
    const reply = Object.assign(
      buildTextMessage({ id: 99, sender: peer as never, receiverId: 'peer', parentMessageId: 5 }),
      { setReadAt: vi.fn() }
    );

    const { emit, publish, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: reply as never });
    });

    // The reply is still counted, it just doesn't auto-subscribe me.
    expect(dispatched.some(a => a.type === 'UPDATE_REPLY_COUNT')).toBe(true);
    expect(publish).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'ui:thread/subscription-changed' })
    );
  });

  it('mirrors on my own reply arriving from another device (Case 4b), even in the main list', () => {
    // Panel closed (no parentMessage): the reply isn't displayed, but authoring it
    // still subscribes me to the parent, so the flip must mirror to mounted surfaces.
    const { refs } = makeRefs();
    const reply = Object.assign(
      buildTextMessage({ id: 99, sender: me as never, receiverId: 'peer', parentMessageId: 5 }),
      { setReadAt: vi.fn() }
    );

    const { emit, publish } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: reply as never });
    });

    expect(publish).toHaveBeenCalledWith(mirrorEvent);
  });

  it('mirrors a same-device threaded send on success (ui:message/sent), panel closed', () => {
    const { refs } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: true,
    });
    const reply = buildTextMessage({
      id: 30,
      sender: me as never,
      receiverId: 'peer',
      parentMessageId: 5,
      muid: 'muid-30',
    });

    const { emit, publish } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({
        type: 'ui:message/sent',
        message: reply as never,
        status: CometChatMessageStatus.success,
      });
    });

    expect(publish).toHaveBeenCalledWith(mirrorEvent);
  });

  // ---------------------------------------------------------------------------
  // Edit-mention — an edited reply that @mentions me subscribes me
  // ---------------------------------------------------------------------------

  it('subscribes me when a thread reply is edited to mention me (edit-mention)', () => {
    const { refs } = makeRefs();
    const edited = Object.assign(
      buildTextMessage({
        id: 40,
        sender: peer as never,
        receiverId: 'peer',
        parentMessageId: 5,
        mentionedUsers: [me as never],
      }),
      { setReadAt: vi.fn() }
    );

    const { emit, publish } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/edited', message: edited as never });
    });

    expect(publish).toHaveBeenCalledWith(mirrorEvent);
  });

  it('does NOT re-subscribe when I edit my own reply without a mention', () => {
    const { refs } = makeRefs();
    const edited = Object.assign(
      buildTextMessage({ id: 41, sender: me as never, receiverId: 'peer', parentMessageId: 5 }),
      { setReadAt: vi.fn() }
    );

    const { emit, publish } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/edited', message: edited as never });
    });

    expect(publish).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'ui:thread/subscription-changed' })
    );
  });

  it('does NOT subscribe on a top-level message edited to mention me', () => {
    const { refs } = makeRefs();
    const edited = Object.assign(
      // No parentMessageId — a top-level mention never subscribes.
      buildTextMessage({
        id: 42,
        sender: peer as never,
        receiverId: 'peer',
        mentionedUsers: [me as never],
      }),
      { setReadAt: vi.fn() }
    );

    const { emit, publish } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/edited', message: edited as never });
    });

    expect(publish).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'ui:thread/subscription-changed' })
    );
  });

  it('subscribes me when I edit my OWN reply to mention me (ui:compose/edit, same device)', () => {
    // My own edit publishes ui:compose/edit, not message/edited.
    const { refs } = makeRefs();
    const edited = buildTextMessage({
      id: 43,
      sender: me as never,
      receiverId: 'peer',
      parentMessageId: 5,
      mentionedUsers: [me as never],
    });

    const { emit, publish } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({
        type: 'ui:compose/edit',
        message: edited as never,
        status: CometChatMessageStatus.success,
      });
    });

    expect(publish).toHaveBeenCalledWith(mirrorEvent);
  });

  it('does NOT re-subscribe when I edit my OWN reply without a mention (ui:compose/edit)', () => {
    const { refs } = makeRefs();
    const edited = buildTextMessage({
      id: 44,
      sender: me as never,
      receiverId: 'peer',
      parentMessageId: 5,
    });

    const { emit, publish } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({
        type: 'ui:compose/edit',
        message: edited as never,
        status: CometChatMessageStatus.success,
      });
    });

    expect(publish).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'ui:thread/subscription-changed' })
    );
  });

  // ---------------------------------------------------------------------------
  // Thread view — an appended reply is stamped from the parent (socket reads false)
  // ---------------------------------------------------------------------------

  it('stamps an appended reply from a FOLLOWED parent in a thread view', () => {
    const parent = buildTextMessage({ id: 5, threadSubscribed: true });
    const { refs } = makeRefs();
    const reply = Object.assign(
      buildTextMessage({ id: 99, sender: peer as never, receiverId: 'peer', parentMessageId: 5 }),
      { setReadAt: vi.fn() }
    );

    const { emit, dispatched } = setup(
      baseOptions({
        user: user as never,
        loggedInUser: me as never,
        parentMessageId: 5,
        parentMessage: parent as never,
      }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: reply as never });
    });

    // It was appended (thread view) and carries the thread's followed state.
    expect(dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(true);
    expect(reply.isThreadSubscribed()).toBe(true);
  });

  it('stamps an appended reply from an UNFOLLOWED parent as not-following', () => {
    const parent = buildTextMessage({ id: 5, threadSubscribed: false });
    const { refs } = makeRefs();
    const reply = Object.assign(
      buildTextMessage({ id: 99, sender: peer as never, receiverId: 'peer', parentMessageId: 5 }),
      { setReadAt: vi.fn() }
    );

    const { emit } = setup(
      baseOptions({
        user: user as never,
        loggedInUser: me as never,
        parentMessageId: 5,
        parentMessage: parent as never,
      }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: reply as never });
    });

    expect(reply.isThreadSubscribed()).toBe(false);
  });

  it('an arriving mention in a thread view stamps the reply, the parent, and mirrors', () => {
    const parent = buildTextMessage({ id: 5, threadSubscribed: false });
    const { refs } = makeRefs();
    const reply = Object.assign(
      buildTextMessage({
        id: 99,
        sender: peer as never,
        receiverId: 'peer',
        parentMessageId: 5,
        mentionedUsers: [me as never],
      }),
      { setReadAt: vi.fn() }
    );

    const { emit, publish } = setup(
      baseOptions({
        user: user as never,
        loggedInUser: me as never,
        parentMessageId: 5,
        parentMessage: parent as never,
      }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: reply as never });
    });

    expect(reply.isThreadSubscribed()).toBe(true);
    expect(parent.isThreadSubscribed()).toBe(true);
    expect(publish).toHaveBeenCalledWith({
      type: 'ui:thread/subscription-changed',
      parentMessageId: 5,
      subscribed: true,
    });
  });

  // ---------------------------------------------------------------------------
  // Errored / rejected sends are scoped to their own list (main vs. thread)
  // ---------------------------------------------------------------------------

  it('does NOT dispatch MESSAGE_SEND_ERROR for a thread reply in the main list', () => {
    // A media message rejected inside a thread (parentMessageId set) must not
    // leak its error into the main list, which has no parentMessageId.
    const { refs } = makeRefs();
    const rejected = buildTextMessage({
      id: 42,
      sender: me as never,
      receiverId: 'peer',
      parentMessageId: 5,
      muid: 'muid-42',
    });

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({
        type: 'ui:message/sent',
        message: rejected as never,
        status: CometChatMessageStatus.error,
      });
    });

    expect(dispatched.some(a => a.type === 'MESSAGE_SEND_ERROR')).toBe(false);
  });

  it('dispatches MESSAGE_SEND_ERROR for a thread reply in its own thread list', () => {
    const { refs } = makeRefs();
    const rejected = buildTextMessage({
      id: 42,
      sender: me as never,
      receiverId: 'peer',
      parentMessageId: 5,
      muid: 'muid-42',
    });

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never, parentMessageId: 5 }),
      refs
    );

    act(() => {
      emit({
        type: 'ui:message/sent',
        message: rejected as never,
        status: CometChatMessageStatus.error,
      });
    });

    const err = dispatched.find(a => a.type === 'MESSAGE_SEND_ERROR');
    expect(err).toMatchObject({ muid: 'muid-42' });
  });

  it('dispatches MESSAGE_SEND_ERROR for a non-thread message in the main list', () => {
    // A normal (non-thread) errored send still surfaces in the main list, even
    // if receiverId were cleared on failure — we only scope by parentMessageId.
    const { refs } = makeRefs();
    const rejected = buildTextMessage({
      id: 43,
      sender: me as never,
      receiverId: 'peer',
      muid: 'muid-43',
    });

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({
        type: 'ui:message/sent',
        message: rejected as never,
        status: CometChatMessageStatus.error,
      });
    });

    const err = dispatched.find(a => a.type === 'MESSAGE_SEND_ERROR');
    expect(err).toMatchObject({ muid: 'muid-43' });
  });

  // ---------------------------------------------------------------------------
  // Message edited / deleted / moderated
  // ---------------------------------------------------------------------------

  it('dispatches MESSAGE_EDITED for messages in this conversation', () => {
    const { refs } = makeRefs();
    const msg = buildTextMessage({
      id: 10,
      sender: peer as never,
      receiverId: 'peer',
    });

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/edited', message: msg as never });
    });

    expect(dispatched.some(a => a.type === 'MESSAGE_EDITED')).toBe(true);
  });

  it('dispatches MESSAGE_DELETED and invokes onMessageDeleted callback', () => {
    const { refs } = makeRefs();
    const onMessageDeleted = vi.fn();
    const msg = buildTextMessage({
      id: 10,
      sender: peer as never,
      receiverId: 'peer',
    });

    const refsWithOpts = {
      ...refs,
      optionsRef: {
        current: {
          loggedInUser: me as never,
          onMessageDeleted,
        } as CometChatUseMessageListOptions,
      },
    };

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refsWithOpts
    );

    act(() => {
      emit({ type: 'message/deleted', message: msg as never });
    });

    expect(dispatched.some(a => a.type === 'MESSAGE_DELETED')).toBe(true);
    expect(onMessageDeleted).toHaveBeenCalledWith(msg);
  });

  it('dispatches MESSAGE_MODERATED for the matching conversation', () => {
    const { refs } = makeRefs();
    const msg = buildTextMessage({
      id: 10,
      sender: peer as never,
      receiverId: 'peer',
    });

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/moderated', message: msg as never });
    });

    expect(dispatched.some(a => a.type === 'MESSAGE_MODERATED')).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // Receipts
  // ---------------------------------------------------------------------------

  it('skips receipts when hideReceipts is true', () => {
    const { refs } = makeRefs();
    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never, hideReceipts: true }),
      refs
    );

    const receipt = {
      getMessageId: () => '10',
      getReceiver: () => 'me',
      getReceiverType: () => 'user',
      getSender: () => peer,
      getDeliveredAt: () => 1,
      getReadAt: () => 0,
    };

    act(() => {
      emit({ type: 'receipt/delivered', receipt } as never);
    });

    expect(dispatched).toHaveLength(0);
  });

  it('dispatches RECEIPT_UPDATE for 1:1 delivered receipts', () => {
    const { refs } = makeRefs();
    const receipt = {
      getMessageId: () => '10',
      getReceiver: () => 'me',
      getReceiverType: () => 'user',
      getSender: () => peer,
      getDeliveredAt: () => 1234,
      getReadAt: () => 0,
    };

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'receipt/delivered', receipt } as never);
    });

    const receiptAction = dispatched.find(a => a.type === 'RECEIPT_UPDATE');
    expect(receiptAction).toMatchObject({ receiptType: 'delivered', messageId: 10 });
  });

  it('dispatches RECEIPT_UPDATE for group read-by-all receipts', () => {
    const { refs } = makeRefs();
    const receipt = {
      getMessageId: () => '20',
      getReceiver: () => group,
      getReceiverType: () => 'group',
      getSender: () => peer,
      getDeliveredAt: () => 0,
      getReadAt: () => 5555,
    };

    const { emit, dispatched } = setup(
      baseOptions({ group: group as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'receipt/read-by-all', receipt } as never);
    });

    const receiptAction = dispatched.find(a => a.type === 'RECEIPT_UPDATE');
    expect(receiptAction).toMatchObject({ receiptType: 'read', messageId: 20 });
  });

  it('ignores per-user receipts in a group chat', () => {
    const { refs } = makeRefs();
    const receipt = {
      getMessageId: () => '20',
      getReceiver: () => 'me',
      getReceiverType: () => 'user',
      getSender: () => peer,
      getDeliveredAt: () => 1,
      getReadAt: () => 0,
    };

    const { emit, dispatched } = setup(
      baseOptions({ group: group as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'receipt/delivered', receipt } as never);
    });

    expect(dispatched).toHaveLength(0);
  });

  it('ignores broadcast receipts in a 1:1 chat', () => {
    const { refs } = makeRefs();
    const receipt = {
      getMessageId: () => '20',
      getReceiver: () => group,
      getReceiverType: () => 'group',
      getSender: () => peer,
      getDeliveredAt: () => 1,
      getReadAt: () => 0,
    };

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'receipt/read-by-all', receipt } as never);
    });

    expect(dispatched).toHaveLength(0);
  });

  // ---------------------------------------------------------------------------
  // Group member events
  // ---------------------------------------------------------------------------

  it('dispatches MESSAGE_RECEIVED + UPDATE_GROUP_REFERENCE on member-joined', () => {
    const { refs } = makeRefs();
    const actionMsg = Object.assign(buildTextMessage({ id: 100 }), { setReadAt: vi.fn() });

    const { emit, dispatched } = setup(
      baseOptions({ group: group as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({
        type: 'group/member-joined',
        action: actionMsg,
        joinedGroup: group,
      } as never);
    });

    const types = dispatched.map(a => a.type);
    expect(types).toContain('UPDATE_GROUP_REFERENCE');
    expect(types).toContain('MESSAGE_RECEIVED');
  });

  // ---------------------------------------------------------------------------
  // Reactions
  // ---------------------------------------------------------------------------

  it('ignores reactions for unknown messages', () => {
    const { refs } = makeRefs();
    const reactionEvent = {
      getReceiverId: () => 'peer',
      getReceiverType: () => 'user',
      getParentMessageId: () => 0,
      getReaction: () => ({
        getReactedBy: () => peer,
        getMessageId: () => 999,
      }),
    };

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'reaction/added', event: reactionEvent } as never);
    });

    // The reaction is for conversation but messageId doesn't exist in state, so no REACTION_UPDATE
    expect(dispatched.some(a => a.type === 'REACTION_UPDATE')).toBe(false);
  });

  it('dispatches REACTION_UPDATE when the reacted message is in state', async () => {
    // Use the SDK helper to produce an updated message — the hook calls
    // CometChatHelper.updateMessageWithReactionInfo. We assert the helper was
    // invoked and the dispatched update references a message object.
    const { CometChat } = await import('@cometchat/chat-sdk-javascript');
    const helperSpy = vi
      .spyOn(CometChat.CometChatHelper, 'updateMessageWithReactionInfo')
      .mockImplementation(msg => msg);

    const existing = buildTextMessage({ id: 77 });
    const { refs } = makeRefs({
      ...initialMessageListState,
      messages: [existing as never],
    });
    const reactionEvent = {
      getReceiverId: () => 'peer',
      getReceiverType: () => 'user',
      getParentMessageId: () => 0,
      getReaction: () => ({
        getReactedBy: () => peer,
        getMessageId: () => 77,
      }),
    };

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'reaction/added', event: reactionEvent } as never);
    });

    expect(helperSpy).toHaveBeenCalled();
    const reactionUpdate = dispatched.find(a => a.type === 'REACTION_UPDATE');
    expect(reactionUpdate).toMatchObject({ messageId: 77 });

    helperSpy.mockRestore();
  });

  it('dispatches REACTION_UPDATE with REACTION_REMOVED for reaction/removed events', async () => {
    const { CometChat } = await import('@cometchat/chat-sdk-javascript');
    const helperSpy = vi
      .spyOn(CometChat.CometChatHelper, 'updateMessageWithReactionInfo')
      .mockImplementation(msg => msg);

    const existing = buildTextMessage({ id: 77 });
    const { refs } = makeRefs({
      ...initialMessageListState,
      messages: [existing as never],
    });
    const reactionEvent = {
      getReceiverId: () => 'peer',
      getReceiverType: () => 'user',
      getParentMessageId: () => 0,
      getReaction: () => ({
        getReactedBy: () => peer,
        getMessageId: () => '77', // string path
      }),
    };

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'reaction/removed', event: reactionEvent } as never);
    });

    expect(helperSpy).toHaveBeenCalledWith(
      existing,
      expect.anything(),
      CometChat.REACTION_ACTION.REACTION_REMOVED
    );
    expect(dispatched.some(a => a.type === 'REACTION_UPDATE')).toBe(true);

    helperSpy.mockRestore();
  });

  // ---------------------------------------------------------------------------
  // Other received-message types (media / custom / interactive)
  // ---------------------------------------------------------------------------

  it('handles message/media-received events', () => {
    const { refs } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: true,
    });
    const msg = Object.assign(buildTextMessage({ id: 10, sender: peer as never }), {
      setReadAt: vi.fn(),
    });

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/media-received', message: msg as never });
    });

    expect(dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(true);
  });

  it('handles message/custom-received events', () => {
    const { refs } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: true,
    });
    const msg = Object.assign(buildTextMessage({ id: 10, sender: peer as never }), {
      setReadAt: vi.fn(),
    });

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/custom-received', message: msg as never });
    });

    expect(dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(true);
  });

  it('handles message/interactive-received events', () => {
    const { refs } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: true,
    });
    const msg = Object.assign(buildTextMessage({ id: 10, sender: peer as never }), {
      setReadAt: vi.fn(),
    });

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'message/interactive-received', message: msg as never });
    });

    expect(dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(true);
  });

  it('forces SET_AT_BOTTOM when scrollToBottomOnNewMessages is true', () => {
    const { refs } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      isAtBottom: false,
    });
    const msg = Object.assign(buildTextMessage({ id: 10, sender: peer as never }), {
      setReadAt: vi.fn(),
    });

    const { emit, dispatched } = setup(
      baseOptions({
        user: user as never,
        loggedInUser: me as never,
        scrollToBottomOnNewMessages: true,
      }),
      refs
    );

    act(() => {
      emit({ type: 'message/text-received', message: msg as never });
    });

    const setAtBottom = dispatched.find(a => a.type === 'SET_AT_BOTTOM');
    expect(setAtBottom).toMatchObject({ isAtBottom: true });
  });

  // ---------------------------------------------------------------------------
  // Group events — remaining variants
  // ---------------------------------------------------------------------------

  const groupEventVariants: {
    type:
      | 'group/member-left'
      | 'group/member-kicked'
      | 'group/member-banned'
      | 'group/member-unbanned'
      | 'group/member-added'
      | 'group/member-scope-changed';
    groupKey:
      | 'leftGroup'
      | 'kickedFrom'
      | 'bannedFrom'
      | 'unbannedFrom'
      | 'addedTo'
      | 'changedGroup';
  }[] = [
    { type: 'group/member-left', groupKey: 'leftGroup' },
    { type: 'group/member-kicked', groupKey: 'kickedFrom' },
    { type: 'group/member-banned', groupKey: 'bannedFrom' },
    { type: 'group/member-unbanned', groupKey: 'unbannedFrom' },
    { type: 'group/member-added', groupKey: 'addedTo' },
    { type: 'group/member-scope-changed', groupKey: 'changedGroup' },
  ];

  for (const variant of groupEventVariants) {
    it(`handles ${variant.type} events`, () => {
      const { refs } = makeRefs();
      const actionMsg = Object.assign(buildTextMessage({ id: 100 }), { setReadAt: vi.fn() });

      const { emit, dispatched } = setup(
        baseOptions({ group: group as never, loggedInUser: me as never }),
        refs
      );

      act(() => {
        emit({
          type: variant.type,
          action: actionMsg,
          [variant.groupKey]: group,
        } as never);
      });

      const types = dispatched.map(a => a.type);
      expect(types).toContain('UPDATE_GROUP_REFERENCE');
      expect(types).toContain('MESSAGE_RECEIVED');
    });
  }

  it('ignores group events for a different group', () => {
    const { refs } = makeRefs();
    const otherGroup = buildGroup({ guid: 'other-room' });
    const actionMsg = Object.assign(buildTextMessage({ id: 100 }), { setReadAt: vi.fn() });

    const { emit, dispatched } = setup(
      baseOptions({ group: group as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({
        type: 'group/member-joined',
        action: actionMsg,
        joinedGroup: otherGroup,
      } as never);
    });

    expect(dispatched).toHaveLength(0);
  });

  // ---------------------------------------------------------------------------
  // Connection recovery
  // ---------------------------------------------------------------------------

  it('connection/connected with no messages triggers a full re-init', () => {
    const { refs, manager } = makeRefs();
    refs.initializeRef.current = vi.fn();
    // Attach a fetchNext + initNextRequest to the manager so the hook can
    // route through the recovery branch, though the "no messages" branch
    // skips it entirely.
    (manager as Record<string, unknown>).fetchNext = vi.fn().mockResolvedValue([]);
    (manager as Record<string, unknown>).initNextRequest = vi.fn();

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'connection/connected' } as never);
    });

    expect(dispatched.some(a => a.type === 'RESET')).toBe(true);
    expect(refs.initializeRef.current).toHaveBeenCalled();
  });

  it('connection/connected with existing messages fetches newer via fetchNext', async () => {
    const existing = buildTextMessage({ id: 5 });
    const { refs, manager } = makeRefs({
      ...initialMessageListState,
      messages: [existing as never],
    });

    (manager as Record<string, unknown>).initNextRequest = vi.fn();
    const newer = [buildTextMessage({ id: 6 })];
    (manager as Record<string, unknown>).fetchNext = vi.fn().mockResolvedValue(newer);

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'connection/connected' } as never);
    });

    await waitFor(() => {
      expect(dispatched.some(a => a.type === 'FETCH_NEXT_SUCCESS')).toBe(true);
    });
  });

  // D2: an un-acked own message (id 0) at the bottom must not skip the catch-up.
  it('connection/connected anchors the catch-up on the newest row with a server id (D2)', async () => {
    const acked = buildTextMessage({ id: 5 });
    const pending = buildTextMessage({ id: 0, muid: 'm-1' });
    const { refs, manager } = makeRefs({
      ...initialMessageListState,
      messages: [acked as never, pending as never],
    });
    const initNextRequest = vi.fn();
    (manager as Record<string, unknown>).initNextRequest = initNextRequest;
    (manager as Record<string, unknown>).fetchNext = vi.fn().mockResolvedValue([]);

    const { emit } = setup(baseOptions({ user: user as never, loggedInUser: me as never }), refs);

    act(() => {
      emit({ type: 'connection/connected' } as never);
    });

    await waitFor(() => {
      expect(initNextRequest).toHaveBeenCalledWith(5);
      expect((manager as Record<string, ReturnType<typeof vi.fn>>).fetchNext).toHaveBeenCalled();
    });
  });

  it('connection/connected falls back to re-init when fetchNext rejects', async () => {
    const existing = buildTextMessage({ id: 5 });
    const { refs, manager } = makeRefs({
      ...initialMessageListState,
      messages: [existing as never],
    });
    refs.initializeRef.current = vi.fn();

    (manager as Record<string, unknown>).initNextRequest = vi.fn();
    (manager as Record<string, unknown>).fetchNext = vi
      .fn()
      .mockRejectedValue(new Error('network error'));

    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'connection/connected' } as never);
    });

    await waitFor(() => {
      expect(dispatched.some(a => a.type === 'RESET')).toBe(true);
      expect(refs.initializeRef.current).toHaveBeenCalled();
    });
  });

  it('ignores unknown event types', () => {
    const { refs } = makeRefs();
    const { emit, dispatched } = setup(
      baseOptions({ user: user as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit({ type: 'some/unknown-event' } as never);
    });

    expect(dispatched).toHaveLength(0);
  });
});

describe('useMessageListEvents: a ringing-flow call ended', () => {
  const me = buildUser({ uid: 'me' });
  const peer = buildUser({ uid: 'peer' });

  function endedCall(receiverId = 'peer', sessionId = `ended-${String(Math.random())}`) {
    return {
      getSessionId: () => sessionId,
      getSender: () => ({ getUid: () => 'me' }),
      getReceiverId: () => receiverId,
      getReceiverType: () => 'user',
      getParentMessageId: () => 0,
    } as unknown as CometChat.Call;
  }
  const outcome = (sessionId: string, id: number) =>
    ({
      getId: () => id,
      getCategory: () => 'call',
      getSessionId: () => sessionId,
      getStatus: () => 'rejected',
      getSender: () => ({ getUid: () => 'me' }),
      getReadAt: () => 0,
      getMuid: () => `call-${String(id)}`,
    }) as never;

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function listWithMessages() {
    const { refs, manager } = makeRefs({
      ...initialMessageListState,
      hasReachedLatest: true,
      messages: [buildTextMessage({ id: 5, readAt: 100 }) as never],
    });
    (manager as Record<string, unknown>).initNextRequest = vi.fn();
    (manager as Record<string, unknown>).fetchNext = vi.fn().mockResolvedValue([]);
    return {
      refs,
      manager: manager as unknown as {
        initNextRequest: ReturnType<typeof vi.fn>;
        fetchNext: ReturnType<typeof vi.fn>;
      },
    };
  }

  it("fetches this chat's newer messages until the call's outcome is there", async () => {
    const { refs, manager } = listWithMessages();
    const call = endedCall();
    manager.fetchNext.mockResolvedValueOnce([]).mockResolvedValueOnce([outcome(call.getSessionId(), 6)]);
    const { dispatched } = setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

    announceRingingCallEnded(call);
    await vi.advanceTimersByTimeAsync(CALL_END_FETCH_DELAYS_MS[2]);

    expect(manager.initNextRequest).toHaveBeenCalledWith(5);
    expect(manager.fetchNext).toHaveBeenCalledTimes(2);
    expect(dispatched.filter(a => a.type === 'FETCH_NEXT_SUCCESS')).toHaveLength(1);
  });

  it('fetches from the newest message the server has, past one still sending at the bottom', async () => {
    const { refs, manager } = listWithMessages();
    refs.stateRef.current = {
      ...refs.stateRef.current,
      messages: [...refs.stateRef.current.messages, buildTextMessage({ id: 0 }) as never],
    };
    setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

    announceRingingCallEnded(endedCall());
    await vi.advanceTimersByTimeAsync(CALL_END_FETCH_DELAYS_MS[0]);

    expect(manager.initNextRequest).toHaveBeenCalledWith(5);
    expect(manager.fetchNext).toHaveBeenCalled();
  });

  it('fetches after the newest message the server has, and a fetched copy of one still sending folds into its row', async () => {
    const { refs, manager } = listWithMessages();
    refs.stateRef.current = {
      ...refs.stateRef.current,
      messages: [
        ...refs.stateRef.current.messages,
        buildTextMessage({ id: 0, muid: 'sending' }) as never,
        // A streaming placeholder without a muid matches nothing fetched.
        buildTextMessage({ id: -1, muid: '' }) as never,
      ],
    };
    const call = endedCall();
    const reply = { ...(outcome(call.getSessionId(), 8) as object), getMuid: () => '' };
    manager.fetchNext.mockResolvedValueOnce([buildTextMessage({ id: 7, muid: 'sending' }), reply]);
    const { dispatched } = setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

    announceRingingCallEnded(call);
    await vi.advanceTimersByTimeAsync(CALL_END_FETCH_DELAYS_MS[0]);

    expect(manager.initNextRequest).toHaveBeenCalledWith(5);
    const fetched = dispatched.find(a => a.type === 'FETCH_NEXT_SUCCESS') as CometChatMessageListAction;
    const next = messageListReducer(refs.stateRef.current, fetched);
    expect(next.messages.filter(m => m.getMuid() === 'sending')).toHaveLength(1);
    expect(next.messages.map(m => m.getId())).toEqual([5, 7, -1, 8]);
  });

  it("with offline on, puts the call's rows above an own message not sent yet", async () => {
    vi.mocked(isOfflineOn).mockReturnValue(true);
    try {
      const { refs, manager } = listWithMessages();
      const notSent = { ...buildTextMessage({ id: 0, muid: 'not-sent', sentAt: 50 }), getStatus: () => 'FAILED' };
      refs.stateRef.current = {
        ...refs.stateRef.current,
        messages: [...refs.stateRef.current.messages, notSent as never],
      };
      const call = endedCall();
      const reply = { ...(outcome(call.getSessionId(), 8) as object), getMuid: () => '', getSentAt: () => Date.now() };
      manager.fetchNext.mockResolvedValueOnce([reply]);
      const { dispatched } = setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

      announceRingingCallEnded(call);
      await vi.advanceTimersByTimeAsync(CALL_END_FETCH_DELAYS_MS[0]);

      expect(dispatched.some(a => a.type === 'FETCH_NEXT_SUCCESS')).toBe(false);
      const upsert = dispatched.find(a => a.type === 'OFFLINE_UPSERT') as CometChatMessageListAction;
      const next = messageListReducer(refs.stateRef.current, upsert);
      expect(next.messages.map(m => m.getId())).toEqual([5, 8, 0]);
    } finally {
      vi.mocked(isOfflineOn).mockReturnValue(false);
    }
  });

  it('with offline on, a live call event is placed by identity like other live messages', () => {
    vi.mocked(isOfflineOn).mockReturnValue(true);
    try {
      const { refs } = listWithMessages();
      // A list that shows calls: one that doesn't never adds them live.
      const { emit, dispatched } = setup(
        baseOptions({
          user: peer as never,
          loggedInUser: me as never,
          messageTypes: ['text', 'audio'],
          messageCategories: ['message', 'call'],
        }),
        refs
      );
      const call = {
        ...(endedCall() as object),
        getCategory: () => 'call',
        getType: () => 'audio',
      } as unknown as CometChat.Call;

      emit({ type: 'call/incoming', call: call as never });

      expect(dispatched.find(a => a.type === 'MESSAGE_RECEIVED')).toMatchObject({ offline: { swept: false } });
    } finally {
      vi.mocked(isOfflineOn).mockReturnValue(false);
    }
  });

  it("doesn't add the ringing flow's own call/* copies: it fetches the call's messages instead", () => {
    const { refs } = listWithMessages();
    const { emit, dispatched } = setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);
    let copy: unknown = null;
    setCallEventsEmitter(event => {
      copy = (event as { call: unknown }).call;
    });
    publishCallEvent('call/rejected', endedCall('peer', 'list-kit-copy'), 'rejected');
    setCallEventsEmitter(null);

    emit({ type: 'call/rejected', call: copy as never });

    expect(dispatched.filter(a => a.type === 'MESSAGE_RECEIVED')).toHaveLength(0);
  });

  it("leaves another chat's list alone", async () => {
    const { refs, manager } = listWithMessages();
    setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

    announceRingingCallEnded(endedCall('someone-else'));
    await vi.advanceTimersByTimeAsync(Math.max(...CALL_END_FETCH_DELAYS_MS));

    expect(manager.fetchNext).not.toHaveBeenCalled();
  });

  it("doesn't fetch while older messages are shown", async () => {
    const { refs, manager } = listWithMessages();
    refs.stateRef.current = { ...refs.stateRef.current, hasReachedLatest: false };
    setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

    announceRingingCallEnded(endedCall());
    await vi.advanceTimersByTimeAsync(Math.max(...CALL_END_FETCH_DELAYS_MS));

    expect(manager.fetchNext).not.toHaveBeenCalled();
  });

  describe("marking the call's messages read", () => {
    /** A call message: `initiated` live, or the outcome the fetch brings. */
    const callMessage = (sessionId: string, id: number, from: string, status: string) => {
      let readAt = 0;
      return {
        getId: () => id,
        getCategory: () => 'call',
        getSessionId: () => sessionId,
        getStatus: () => status,
        getSender: () => ({ getUid: () => from }),
        getReadAt: () => readAt,
        setReadAt: (at: number) => {
          readAt = at;
        },
        getConversationId: () => 'me_user_peer',
        getMuid: () => `call-${String(id)}`,
      };
    };

    /** The list at the bottom, after the call's `initiated` came live. */
    function atBottomAfterInitiated(sessionId: string) {
      const { refs, manager } = listWithMessages();
      const initiated = callMessage(sessionId, 6, 'peer', 'initiated');
      refs.stateRef.current = {
        ...refs.stateRef.current,
        isAtBottom: true,
        messages: [buildTextMessage({ id: 5, sender: peer as never, readAt: 100 }) as never, initiated as never],
      };
      (manager as Record<string, unknown>).initNextRequest = vi.fn();
      return {
        refs,
        initiated,
        manager: manager as unknown as {
          fetchNext: ReturnType<typeof vi.fn>;
          markConversationAsRead: ReturnType<typeof vi.fn>;
        },
      };
    }

    it('marks the chat read when the list shows the newest messages, as for a live message', async () => {
      const call = endedCall();
      const { refs, manager } = atBottomAfterInitiated(call.getSessionId());
      manager.fetchNext.mockResolvedValue([callMessage(call.getSessionId(), 7, 'peer', 'cancelled')]);
      const { dispatched, publish } = setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

      announceRingingCallEnded(call);
      await vi.advanceTimersByTimeAsync(Math.max(...CALL_END_FETCH_DELAYS_MS));

      expect(manager.markConversationAsRead).toHaveBeenCalledTimes(1);
      expect(dispatched.some(a => a.type === 'SET_CONVERSATION_READ')).toBe(true);
      expect(publish).toHaveBeenCalledWith({ type: 'ui:conversation/read', conversationId: 'me_user_peer' });
    });

    it("marks the caller's live initiated read when the outcome is the user's own decline", async () => {
      const call = endedCall();
      const { refs, manager, initiated } = atBottomAfterInitiated(call.getSessionId());
      manager.fetchNext.mockResolvedValue([callMessage(call.getSessionId(), 7, 'me', 'rejected')]);
      setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

      announceRingingCallEnded(call);
      await vi.advanceTimersByTimeAsync(Math.max(...CALL_END_FETCH_DELAYS_MS));

      expect(manager.markConversationAsRead).toHaveBeenCalledTimes(1);
      expect(initiated.getReadAt()).toBeGreaterThan(0);
    });

    it('marks it read when the outcome came live and the fetch brings nothing', async () => {
      const call = endedCall();
      const { refs, manager } = atBottomAfterInitiated(call.getSessionId());
      manager.fetchNext.mockResolvedValue([]);
      setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

      announceRingingCallEnded(call);
      await vi.advanceTimersByTimeAsync(Math.max(...CALL_END_FETCH_DELAYS_MS));

      // Once: the message is read from then on.
      expect(manager.markConversationAsRead).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['scrolled up', { isAtBottom: false }],
      ['the user marked the chat unread', { markedUnreadByUser: true }],
    ])("doesn't mark it read when %s", async (_, change) => {
      const call = endedCall();
      const { refs, manager } = atBottomAfterInitiated(call.getSessionId());
      refs.stateRef.current = { ...refs.stateRef.current, ...change };
      manager.fetchNext.mockResolvedValue([callMessage(call.getSessionId(), 7, 'peer', 'cancelled')]);
      setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

      announceRingingCallEnded(call);
      await vi.advanceTimersByTimeAsync(Math.max(...CALL_END_FETCH_DELAYS_MS));

      expect(manager.markConversationAsRead).not.toHaveBeenCalled();
    });

    it("doesn't mark it read while more newer messages wait to load", async () => {
      const call = endedCall();
      const { refs, manager } = atBottomAfterInitiated(call.getSessionId());
      const page = Array.from({ length: 30 }, (_, i) => callMessage(call.getSessionId(), 7 + i, 'peer', 'cancelled'));
      manager.fetchNext.mockResolvedValue(page);
      setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

      announceRingingCallEnded(call);
      await vi.advanceTimersByTimeAsync(Math.max(...CALL_END_FETCH_DELAYS_MS));

      expect(manager.markConversationAsRead).not.toHaveBeenCalled();
    });

    it("doesn't mark it again when everyone else's messages are read", async () => {
      const call = endedCall();
      const { refs, manager, initiated } = atBottomAfterInitiated(call.getSessionId());
      initiated.setReadAt(200);
      manager.fetchNext.mockResolvedValue([callMessage(call.getSessionId(), 7, 'me', 'rejected')]);
      setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

      announceRingingCallEnded(call);
      await vi.advanceTimersByTimeAsync(Math.max(...CALL_END_FETCH_DELAYS_MS));

      expect(manager.markConversationAsRead).not.toHaveBeenCalled();
    });
  });
});

// ---------------------------------------------------------------------------
// The list's filter on the live paths
// ---------------------------------------------------------------------------

describe('useMessageListEvents: a live message the list does not show', () => {
  const me = buildUser({ uid: 'me' });
  const peer = buildUser({ uid: 'peer' });
  const group = buildGroup({ guid: 'room' });
  /** A list whose types and categories include group member notices. */
  const showsNotices = {
    messageTypes: ['text', 'groupMember'],
    messageCategories: ['message', 'action'],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  function notice(id = 200, actionBy = peer) {
    return Object.assign(buildActionMessage({ id, groupId: 'room', actionBy, actionOn: peer }), {
      setReadAt: vi.fn(),
    });
  }

  function joined(action: ReturnType<typeof notice>): CometChatEvent {
    return { type: 'group/member-joined', action, joinedGroup: group } as never;
  }

  /** A call message; an outgoing one is sent by me to the peer. */
  function call(id: number, sender = peer) {
    const receiverId = sender === me ? 'peer' : 'me';
    return Object.assign(buildTextMessage({ id, sender: sender as never, receiverId }), {
      getType: () => 'audio',
      getCategory: () => 'call',
      setReadAt: vi.fn(),
    });
  }

  const atBottom = {
    ...initialMessageListState,
    hasReachedLatest: true,
    isAtBottom: true,
    fetchState: 'loaded' as const,
  };
  const scrolledUp = { ...atBottom, isAtBottom: false };

  it('a group notice outside messageTypes / messageCategories updates the group but adds no row', () => {
    const { refs } = makeRefs(atBottom);
    const { emit, dispatched } = setup(
      baseOptions({ group: group as never, loggedInUser: me as never }),
      refs
    );

    act(() => {
      emit(joined(notice()));
    });

    expect(dispatched.map(a => a.type)).toEqual(['UPDATE_GROUP_REFERENCE']);
  });

  it('hideGroupActionMessages keeps a live group notice out of the list', () => {
    const { refs } = makeRefs(atBottom, { hideGroupActionMessages: true });
    const { emit, dispatched } = setup(
      baseOptions({ group: group as never, loggedInUser: me as never, ...showsNotices }),
      refs
    );

    act(() => {
      emit(joined(notice()));
    });

    expect(dispatched.map(a => a.type)).toEqual(['UPDATE_GROUP_REFERENCE']);
  });

  it('a list that shows group notices still adds them live', () => {
    const { refs } = makeRefs(atBottom);
    const action = notice();
    const { emit, dispatched } = setup(
      baseOptions({ group: group as never, loggedInUser: me as never, ...showsNotices }),
      refs
    );

    act(() => {
      emit(joined(action));
    });

    expect(dispatched).toContainEqual(
      expect.objectContaining({ type: 'MESSAGE_RECEIVED', message: action })
    );
  });

  it("a consumer builder's types and categories decide, not the list props", () => {
    const hiding = makeRefs(atBottom);
    const hidingList = setup(
      baseOptions({
        group: group as never,
        loggedInUser: me as never,
        ...showsNotices,
        messagesRequestBuilder: new CometChat.MessagesRequestBuilder()
          .setTypes(['text'])
          .setCategories(['message']),
      }),
      hiding.refs
    );
    const showing = makeRefs(atBottom);
    const showingList = setup(
      baseOptions({
        group: group as never,
        loggedInUser: me as never,
        messagesRequestBuilder: new CometChat.MessagesRequestBuilder()
          .setTypes(['groupMember'])
          .setCategories(['action']),
      }),
      showing.refs
    );

    // Both lists hear the same event.
    const event = joined(notice());
    act(() => {
      hidingList.emit(event);
      showingList.emit(event);
    });

    expect(hidingList.dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(false);
    expect(showingList.dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(true);
  });

  it('a thread list takes the group reference from a group event, never the notice', () => {
    const { refs } = makeRefs(atBottom);
    const { emit, dispatched } = setup(
      baseOptions({
        group: group as never,
        loggedInUser: me as never,
        parentMessageId: 5,
        ...showsNotices,
      }),
      refs
    );

    act(() => {
      emit(joined(notice()));
    });

    expect(dispatched.map(a => a.type)).toEqual(['UPDATE_GROUP_REFERENCE']);
  });

  it('a live message of a type the list leaves out: no row, no sound, no forced scroll; still read at the bottom', () => {
    const { refs, manager } = makeRefs(atBottom);
    const image = Object.assign(
      buildMediaMessage({ id: 30, type: 'image', sender: peer, receiverId: 'me' }),
      { setReadAt: vi.fn() }
    );
    const { emit, dispatched } = setup(
      baseOptions({
        user: peer as never,
        loggedInUser: me as never,
        scrollToBottomOnNewMessages: true,
      }),
      refs
    );

    act(() => {
      emit({ type: 'message/media-received', message: image as never });
    });

    expect(dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(false);
    expect(dispatched.some(a => a.type === 'SET_AT_BOTTOM')).toBe(false);
    expect(playIncomingSound).not.toHaveBeenCalled();
    // The user has the chat open at its newest message, as before.
    expect(manager.markAsRead).toHaveBeenCalledWith(image);
  });

  it('a live message of a type the list leaves out, while scrolled up: left for the bottom to read', () => {
    const { refs, manager } = makeRefs({ ...atBottom, isAtBottom: false });
    const image = buildMediaMessage({ id: 31, type: 'image', sender: peer, receiverId: 'me' });
    const text = buildTextMessage({ id: 32, sender: peer as never, receiverId: 'me' });
    const { emit } = setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);

    // A shown message is the last row, so reaching the bottom finds it unread.
    act(() => {
      emit({ type: 'message/text-received', message: text as never });
    });
    expect(refs.unreadNotShownRef?.current).toBeNull();

    act(() => {
      emit({ type: 'message/media-received', message: image as never });
    });
    expect(manager.markAsRead).not.toHaveBeenCalled();
    expect(refs.unreadNotShownRef?.current).toBe(image);
  });

  it('a hidden live message read at once at the bottom leaves nothing for later', () => {
    const { refs } = makeRefs(atBottom);
    const image = Object.assign(
      buildMediaMessage({ id: 33, type: 'image', sender: peer, receiverId: 'me' }),
      { setReadAt: vi.fn() }
    );
    const { emit } = setup(baseOptions({ user: peer as never, loggedInUser: me as never }), refs);
    act(() => {
      emit({ type: 'message/media-received', message: image as never });
    });
    expect(refs.unreadNotShownRef?.current).toBeNull();
  });

  it('a live call is added only when the list shows calls', () => {
    const hiding = makeRefs(atBottom);
    const hidingList = setup(
      baseOptions({ user: peer as never, loggedInUser: me as never }),
      hiding.refs
    );
    const showing = makeRefs(atBottom);
    const showingList = setup(
      baseOptions({
        user: peer as never,
        loggedInUser: me as never,
        messageTypes: ['text', 'audio'],
        messageCategories: ['message', 'call'],
      }),
      showing.refs
    );

    const event = { type: 'call/incoming', call: call(40) } as never;
    act(() => {
      hidingList.emit(event);
      showingList.emit(event);
    });

    expect(hidingList.dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(false);
    expect(showingList.dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(true);
  });

  it('a call the list leaves out is read at the newest messages, else when the user reaches the bottom', () => {
    const onMessageRead = vi.fn();
    const reading = makeRefs(atBottom, { onMessageRead });
    const readingList = setup(
      baseOptions({ user: peer as never, loggedInUser: me as never }),
      reading.refs
    );
    const away = makeRefs(scrolledUp);
    const awayList = setup(baseOptions({ user: peer as never, loggedInUser: me as never }), away.refs);
    const seen = call(42);
    const missed = call(43);

    act(() => {
      readingList.emit({ type: 'call/incoming', call: seen } as never);
      awayList.emit({ type: 'call/cancelled', call: missed } as never);
    });

    expect(reading.manager.markAsRead).toHaveBeenCalledWith(seen);
    expect(seen.setReadAt).toHaveBeenCalled();
    expect(readingList.publish).toHaveBeenCalledWith({ type: 'ui:message/read', message: seen });
    expect(onMessageRead).toHaveBeenCalledWith(seen);
    expect(reading.refs.unreadNotShownRef?.current).toBeNull();
    // Scrolled up: nothing read yet; reaching the bottom reads it.
    expect(away.manager.markAsRead).not.toHaveBeenCalled();
    expect(away.refs.unreadNotShownRef?.current).toBe(missed);
    expect(awayList.dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(false);
  });

  it('a call the list leaves out that arrives while the list is still loading waits for the bottom', () => {
    // After a reset (a reload, a jump) the state says "at the newest" before
    // anything is on screen.
    const loading = makeRefs({ ...atBottom, fetchState: 'loading' });
    const list = setup(baseOptions({ user: peer as never, loggedInUser: me as never }), loading.refs);
    const missed = call(44);

    act(() => {
      list.emit({ type: 'call/incoming', call: missed } as never);
    });

    expect(loading.manager.markAsRead).not.toHaveBeenCalled();
    expect(loading.refs.unreadNotShownRef?.current).toBe(missed);
  });

  it('a hidden call is not read when it is my own or the user marked the chat unread', () => {
    const own = makeRefs(atBottom);
    const ownList = setup(baseOptions({ user: peer as never, loggedInUser: me as never }), own.refs);
    const marked = makeRefs({ ...atBottom, markedUnreadByUser: true });
    const markedList = setup(
      baseOptions({ user: peer as never, loggedInUser: me as never }),
      marked.refs
    );

    act(() => {
      ownList.emit({ type: 'call/accepted', call: call(44, me) } as never);
      markedList.emit({ type: 'call/incoming', call: call(45) } as never);
    });

    expect(own.manager.markAsRead).not.toHaveBeenCalled();
    expect(own.refs.unreadNotShownRef?.current).toBeNull();
    expect(marked.manager.markAsRead).not.toHaveBeenCalled();
  });

  it('a call someone else placed, answered in this app, is read when the list leaves it out', () => {
    const { refs, manager } = makeRefs(atBottom);
    const { emit, dispatched } = setup(
      baseOptions({ user: peer as never, loggedInUser: me as never }),
      refs
    );
    const answered = call(46);

    act(() => {
      emit({ type: 'ui:call/accepted', call: answered } as never);
    });

    expect(dispatched.some(a => a.type === 'MESSAGE_RECEIVED')).toBe(false);
    expect(manager.markAsRead).toHaveBeenCalledWith(answered);
  });

  it("the user's own group action from this app is added as an own action", () => {
    const { refs } = makeRefs(scrolledUp);
    const action = notice(201, me);
    const { emit, dispatched } = setup(
      baseOptions({ group: group as never, loggedInUser: me as never, ...showsNotices }),
      refs
    );

    act(() => {
      emit({ type: 'ui:group/member-kicked', message: action, user: peer, group } as never);
    });

    expect(dispatched).toContainEqual({
      type: 'MESSAGE_RECEIVED',
      message: action,
      isLocalGroupAction: true,
      ownAction: true,
    });
  });

  it('an own group action the list hides adds no row and forces no scroll', () => {
    const { refs } = makeRefs(scrolledUp, { hideGroupActionMessages: true });
    const { emit, dispatched } = setup(
      baseOptions({
        group: group as never,
        loggedInUser: me as never,
        scrollToBottomOnNewMessages: true,
        ...showsNotices,
      }),
      refs
    );

    act(() => {
      emit({
        type: 'ui:group/member-added',
        messages: [notice(202, me), notice(203, me)],
        group,
      } as never);
    });

    expect(dispatched.map(a => a.type)).toEqual(['UPDATE_GROUP_REFERENCE']);
  });

  it("a call the user places from this app is added as an own action", () => {
    const { refs } = makeRefs(scrolledUp);
    const outgoing = call(41, me);
    const { emit, dispatched } = setup(
      baseOptions({
        user: peer as never,
        loggedInUser: me as never,
        messageTypes: ['text', 'audio'],
        messageCategories: ['message', 'call'],
      }),
      refs
    );

    act(() => {
      emit({ type: 'ui:call/outgoing', call: outgoing } as never);
    });

    expect(dispatched).toContainEqual({
      type: 'MESSAGE_RECEIVED',
      message: outgoing,
      ownAction: true,
    });
  });

  it('the new-message badge counts only what the list shows (events through the reducer)', () => {
    const { refs } = makeRefs(scrolledUp);
    const { emit, dispatched } = setup(
      baseOptions({ group: group as never, loggedInUser: me as never }),
      refs
    );
    const text = Object.assign(
      buildTextMessage({ id: 50, sender: peer as never, receiverType: 'group', receiverId: 'room' }),
      { setReadAt: vi.fn() }
    );

    act(() => {
      emit(joined(notice(204)));
      emit(joined(notice(205)));
      emit({ type: 'message/text-received', message: text as never });
    });

    const state = dispatched.reduce<CometChatMessageListState>(messageListReducer, scrolledUp);
    expect(state.messages.map(m => m.getId())).toEqual([50]);
    expect(state.newMessageCount).toBe(1);
  });

  it("the user's own group action never moves the badge", () => {
    const { refs } = makeRefs({ ...scrolledUp, newMessageCount: 2 });
    const { emit, dispatched } = setup(
      baseOptions({ group: group as never, loggedInUser: me as never, ...showsNotices }),
      refs
    );

    act(() => {
      emit({ type: 'ui:group/member-kicked', message: notice(206, me), user: peer, group } as never);
    });

    const state = dispatched.reduce<CometChatMessageListState>(messageListReducer, {
      ...scrolledUp,
      newMessageCount: 2,
    });
    expect(state.messages).toHaveLength(1);
    expect(state.newMessageCount).toBe(2);
  });
});

describe('useMessageListEvents: a live group notice while the user reads the newest messages', () => {
  const me = buildUser({ uid: 'me' });
  const peer = buildUser({ uid: 'peer' });
  const group = buildGroup({ guid: 'room' });
  const atBottom = {
    ...initialMessageListState,
    hasReachedLatest: true,
    isAtBottom: true,
    fetchState: 'loaded' as const,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  function notice(actionBy = peer) {
    return Object.assign(buildActionMessage({ id: 300, groupId: 'room', actionBy }), {
      setReadAt: vi.fn(),
    });
  }

  function hear(
    state: CometChatMessageListState,
    action: ReturnType<typeof notice>,
    overrides: Partial<Parameters<typeof useMessageListEvents>[0]> = {},
    event: CometChatEvent = { type: 'group/member-joined', action, joinedGroup: group } as never
  ) {
    const onMessageRead = vi.fn();
    const { refs, manager } = makeRefs(state, { onMessageRead });
    const { emit, publish } = setup(
      baseOptions({ group: group as never, loggedInUser: me as never, ...overrides }),
      refs
    );
    act(() => {
      emit(event);
    });
    return { manager, publish, onMessageRead, refs };
  }

  it('while the list is still loading (a reload or a jump), a notice waits for the bottom', () => {
    // After a reset the state says "at the newest" before anything is on screen.
    for (const fetchState of ['idle', 'loading'] as const) {
      const action = notice();
      const { manager, refs } = hear({ ...atBottom, fetchState }, action);
      expect(manager.markAsRead).not.toHaveBeenCalled();
      expect(refs.unreadNotShownRef?.current).toBe(action);
    }
    // A chat with nothing to show is on screen: read.
    expect(hear({ ...atBottom, fetchState: 'empty' }, notice()).manager.markAsRead).toHaveBeenCalled();
  });

  it('a notice that the user was kicked or banned is not read, now or at the bottom', () => {
    for (const type of ['group/member-kicked', 'group/member-banned'] as const) {
      const action = notice();
      const event = (
        type === 'group/member-kicked'
          ? { type, action, kickedUser: me, kickedBy: peer, kickedFrom: group }
          : { type, action, bannedUser: me, bannedBy: peer, bannedFrom: group }
      ) as never;
      const { manager, refs } = hear(atBottom, action, {}, event);
      expect(manager.markAsRead).not.toHaveBeenCalled();
      expect(refs.unreadNotShownRef?.current).toBeNull();
    }
    // Someone else kicked: read as before.
    const other = notice();
    const kickedOther = { type: 'group/member-kicked', action: other, kickedUser: buildUser({ uid: 'third' }), kickedBy: peer, kickedFrom: group } as never;
    expect(hear(atBottom, other, {}, kickedOther).manager.markAsRead).toHaveBeenCalledWith(other);
  });

  it('scrolled up: a notice the list leaves out is left for the bottom to read', () => {
    const scrolledUp = { ...atBottom, isAtBottom: false };
    const action = notice();
    expect(hear(scrolledUp, action).refs.unreadNotShownRef?.current).toBe(action);
    // Read at once, shown, my own, or in a thread: nothing left for later.
    expect(hear(atBottom, notice()).refs.unreadNotShownRef?.current).toBeNull();
    const shows = { messageTypes: ['text', 'groupMember'], messageCategories: ['message', 'action'] };
    expect(hear(scrolledUp, notice(), shows).refs.unreadNotShownRef?.current).toBeNull();
    expect(hear(scrolledUp, notice(me)).refs.unreadNotShownRef?.current).toBeNull();
    expect(
      hear(scrolledUp, notice(), { parentMessageId: 5 }).refs.unreadNotShownRef?.current
    ).toBeNull();
  });

  it('a notice the list leaves out is read, like any message from someone else', () => {
    const action = notice();
    const { manager, publish, onMessageRead } = hear(atBottom, action);

    expect(manager.markAsRead).toHaveBeenCalledWith(action);
    expect(action.setReadAt).toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith({ type: 'ui:message/read', message: action });
    expect(onMessageRead).toHaveBeenCalledWith(action);
  });

  it('a notice the list shows is read too', () => {
    const action = notice();
    const { manager } = hear(atBottom, action, {
      messageTypes: ['text', 'groupMember'],
      messageCategories: ['message', 'action'],
    });
    expect(manager.markAsRead).toHaveBeenCalledWith(action);
  });

  it('scrolled up, or reading older messages: not read', () => {
    expect(
      hear({ ...atBottom, isAtBottom: false }, notice()).manager.markAsRead
    ).not.toHaveBeenCalled();
    expect(
      hear({ ...atBottom, hasReachedLatest: false }, notice()).manager.markAsRead
    ).not.toHaveBeenCalled();
  });

  it('a thread list, a chat marked unread, or my own action: not read', () => {
    expect(hear(atBottom, notice(), { parentMessageId: 5 }).manager.markAsRead).not.toHaveBeenCalled();
    expect(
      hear({ ...atBottom, markedUnreadByUser: true }, notice()).manager.markAsRead
    ).not.toHaveBeenCalled();
    expect(hear(atBottom, notice(me)).manager.markAsRead).not.toHaveBeenCalled();
  });
});
