/**
 * When the message list reads a chat, through the whole hook: the real reducer,
 * sub-hooks and offline hub, with only the manager's SDK calls stubbed. The
 * sub-hook specs set the list's state by hand, so they can't show what happens
 * between one step and the next: a message that arrives during a jump, or a
 * read that fails after the user has moved on.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { CometChat } from '@cometchat/chat-sdk-javascript';

vi.mock('../CometChatMessageList.sound', () => ({ playIncomingSound: vi.fn() }));
vi.mock('../../../hooks/useDefaultMessageTypes', () => ({
  useDefaultMessageTypes: () => ['text'],
  useDefaultMessageCategories: () => ['message'],
}));

import { useCometChatMessageList } from '../useCometChatMessageList';
import { CometChatMessageListManager } from '../CometChatMessageListManager';
import type { CometChatUseMessageListOptions } from '../CometChatMessageList.types';
import { CometChatEventsContext } from '../../../context/CometChatEventsContext';
import type { CometChatSDKEvent } from '../../../context/CometChatEvents.types';
import { OfflineHub } from '../../../utils/offline/hub';
import {
  installOfflineSdk,
  offlineMessage,
  textMessage,
  type OfflineSdkFake,
} from '../../../testing/offline-sdk-fake';

const me = new CometChat.User({ uid: 'me', name: 'me' });
const peer = new CometChat.User({ uid: 'peer', name: 'peer' });
const other = new CometChat.User({ uid: 'other', name: 'other' });

const text = (id: number, from = 'peer') =>
  offlineMessage(textMessage(`t${String(id)}`, 'me', 'user', from), { id, sentAt: id });

/** A call: a list of messages leaves it out. */
const hidden = (id: number, from = 'peer') => {
  const call = text(id, from);
  call.setType('audio');
  call.setCategory('call' as never);
  return call;
};

/** A promise settled from outside. */
function later<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

type Page = Parameters<CometChatMessageListManager['fetchPreviousTwoPhase']>[0];

describe.each([
  ['offline support off', false],
  ['offline support on', true],
])('reads of the open chat, %s', (_name, offlineOn) => {
  let fake: OfflineSdkFake;
  const listeners = new Set<(event: CometChatSDKEvent) => void>();
  const manager = CometChatMessageListManager.prototype;
  /** The manager's read calls and its older page, as stubs. */
  let sdk: ReturnType<typeof stubSdk>;
  /** The newest page a fresh open or reload answers with. */
  let newest: CometChat.BaseMessage[];
  let unread: number;

  const stubSdk = () => ({
    markAsRead: vi.spyOn(manager, 'markAsRead').mockResolvedValue(undefined),
    markConversationAsRead: vi.spyOn(manager, 'markConversationAsRead').mockResolvedValue(undefined),
    fetchPreviousTwoPhase: vi.spyOn(manager, 'fetchPreviousTwoPhase').mockImplementation(page => {
      page.onServer(newest);
      return Promise.resolve();
    }),
  });

  beforeEach(() => {
    OfflineHub.resetForTests();
    fake = installOfflineSdk({ enabled: offlineOn });
    if (offlineOn) OfflineHub.getInstance().start();
    listeners.clear();
    newest = [];
    unread = 0;
    const conversation = () =>
      ({
        getLastReadMessageId: () => '1',
        getUnreadMessageCount: () => unread,
        getConversationId: () => 'me_user_peer',
      }) as unknown as CometChat.Conversation;
    vi.spyOn(manager, 'getConversation').mockImplementation(() => Promise.resolve(conversation()));
    vi.spyOn(manager, 'getConversationTwoPhase').mockImplementation(() => Promise.resolve(conversation()));
    vi.spyOn(manager, 'fetchPrevious').mockImplementation(() => Promise.resolve(newest));
    vi.spyOn(manager, 'markAsDelivered').mockResolvedValue(undefined);
    sdk = stubSdk();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fake.restore();
    OfflineHub.resetForTests();
  });

  async function open(options: Partial<CometChatUseMessageListOptions> = {}) {
    const publish = vi.fn();
    const bridge = {
      subscribe: (fn: (event: CometChatSDKEvent) => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      publish,
    };
    const view = renderHook(
      (props: Partial<CometChatUseMessageListOptions>) =>
        useCometChatMessageList({
          user: peer,
          loggedInUser: me,
          messageTypes: ['text'],
          messageCategories: ['message'],
          ...options,
          ...props,
        }),
      {
        initialProps: {},
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <CometChatEventsContext.Provider value={bridge}>{children}</CometChatEventsContext.Provider>
        ),
      }
    );
    await settle();
    sdk.markConversationAsRead.mockClear();
    sdk.markAsRead.mockClear();
    return { ...view, publish };
  }

  const settle = () =>
    act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });

  /**
   * Settle until `done` holds. Offline support reads a jump's pages over several
   * ticks, and until it ends the list still has the values a reset gave it.
   */
  async function settleUntil(done: () => boolean) {
    for (let step = 0; step < 20 && !done(); step += 1) await settle();
  }

  const arrives = (call: CometChat.BaseMessage) => {
    act(() => {
      listeners.forEach(listener => {
        listener({ type: 'call/incoming', call } as unknown as CometChatSDKEvent);
      });
    });
  };

  const reads = () =>
    sdk.markAsRead.mock.calls.length +
    sdk.markConversationAsRead.mock.calls.length;

  /**
   * A jump to a message the list doesn't show, held at its last step: the rows
   * before the target are in, the ones after it aren't.
   */
  function jumpTo(id: number, before: CometChat.BaseMessage[]) {
    const last = later<{ rows: CometChat.BaseMessage[]; more: boolean }>();
    const target = hidden(id);
    vi.spyOn(manager, 'fetchAroundMessageId').mockImplementation(() =>
      last.promise.then(({ rows, more }) => ({
        messages: [...before, ...rows],
        hasMoreNewer: more,
        anchor: target,
      }))
    );
    vi.spyOn(manager, 'getMessageDetailsTwoPhase').mockResolvedValue(target);
    sdk.fetchPreviousTwoPhase.mockImplementation((page: Page) => {
      page.onServer(before);
      return Promise.resolve();
    });
    vi.spyOn(manager, 'fetchNextTwoPhase').mockImplementation((page: Page) =>
      last.promise.then(({ rows, more }) => {
        // A raw page that isn't empty says there is more to read.
        page.onServer(rows, more && rows.length === 0 ? [hidden(id + 1)] : rows);
      })
    );
    return last;
  }

  describe('a call the list leaves out, arriving during a jump', () => {
    it('is read when the jump ends at the newest messages with nothing to show', async () => {
      const { result, publish } = await open();
      const jump = jumpTo(40, []);
      act(() => {
        void result.current.goToMessage(40);
      });
      await settle();
      arrives(hidden(50));
      expect(reads()).toBe(0);

      jump.resolve({ rows: [], more: false });
      await settle();
      expect(result.current.isEmpty).toBe(true);
      expect(reads()).toBe(1);
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'ui:conversation/read' })
      );
    });

    it('is left unread when the user marked the chat unread before the jump', async () => {
      newest = [text(60)];
      const { result } = await open();
      vi.spyOn(manager, 'markMessageAsUnread').mockResolvedValue({
        getLastReadMessageId: () => '59',
        getUnreadMessageCount: () => 1,
      } as unknown as CometChat.Conversation);
      await act(() => result.current.markMessageAsUnread(text(60)));
      const jump = jumpTo(40, []);
      act(() => {
        void result.current.goToMessage(40);
      });
      await settle();
      arrives(hidden(61));
      jump.resolve({ rows: [], more: false });
      await settle();
      expect(result.current.state.markedUnreadByUser).toBe(true);
      expect(reads()).toBe(0);
    });

    it('waits while the jump still has rows to load, and is read at the bottom', async () => {
      const { result } = await open();
      const jump = jumpTo(40, [text(38)]);
      act(() => {
        void result.current.goToMessage(40);
      });
      await settle();
      // Offline support draws the rows before the target first.
      expect(result.current.allMessages).toHaveLength(offlineOn ? 1 : 0);
      arrives(hidden(50));
      expect(reads()).toBe(0);

      jump.resolve({ rows: [text(45)], more: false });
      await settleUntil(() => result.current.allMessages.length === 2);
      expect(result.current.allMessages).toHaveLength(2);
      await settle();
      expect(reads()).toBe(0);
      act(() => {
        result.current.markConversationAsReadIfUnread();
      });
      expect(reads()).toBe(1);
    });

    it('is left unread when the jump stops short of the newest messages', async () => {
      const { result } = await open();
      const jump = jumpTo(40, []);
      act(() => {
        void result.current.goToMessage(40);
      });
      await settle();
      arrives(hidden(50));
      jump.resolve({ rows: [], more: true });
      await settleUntil(() => !result.current.hasReachedLatest);
      expect(result.current.hasReachedLatest).toBe(false);
      await settle();
      expect(reads()).toBe(0);
    });
  });

  /** Any event, as the SDK's listeners deliver it. */
  const emits = (event: unknown) => {
    act(() => {
      listeners.forEach(listener => {
        listener(event as CometChatSDKEvent);
      });
    });
  };

  describe('an open chat with nothing to show', () => {
    /** The view drops its bottom marker with the last row, so it reports "not at the bottom". */
    const openEmpty = async () => {
      const list = await open();
      act(() => {
        list.result.current.setAtBottom(false);
      });
      expect(list.result.current.isEmpty).toBe(true);
      return list;
    };

    it('reads a call it leaves out as it arrives', async () => {
      await openEmpty();
      arrives(hidden(50));
      expect(reads()).toBe(1);
    });

    it.each([
      ['a custom message it leaves out', 'custom', 'message/custom-received'],
      ['its first message', 'message', 'message/text-received'],
    ])('reads %s as it arrives', async (_what, category, type) => {
      await openEmpty();
      const message = text(50);
      message.setCategory(category as never);
      emits({ type, message });
      expect(reads()).toBe(1);
    });
  });

  it('reads no call that arrives while Mark as unread is on its way', async () => {
    newest = [text(42)];
    const { result } = await open();
    const answer = later<CometChat.Conversation>();
    vi.spyOn(manager, 'markMessageAsUnread').mockReturnValue(answer.promise);
    act(() => {
      void result.current.markMessageAsUnread(text(42));
    });
    arrives(hidden(50));
    answer.resolve({
      getLastReadMessageId: () => '41',
      getUnreadMessageCount: () => 1,
    } as unknown as CometChat.Conversation);
    await settle();
    expect(result.current.state.markedUnreadByUser).toBe(true);
    expect(reads()).toBe(0);
  });

  if (!offlineOn) return;

  it('reads no call a sweep brings while a jump is still loading', async () => {
    newest = [text(60)];
    const { result } = await open();
    const jump = jumpTo(40, [text(39)]);
    act(() => {
      void result.current.goToMessage(40);
    });
    await settle();
    fake.calls.length = 0;
    act(() => {
      fake.fire('sync', 'onMessageSyncCompleted', [hidden(70)], 'CAUGHT_UP');
    });
    expect(reads()).toBe(0);
    jump.resolve({ rows: [text(41)], more: true });
    await settle();
    expect(reads()).toBe(0);
  });

  it('keeps Mark as unread when a reload that failed offline is read again', async () => {
    newest = [text(42)];
    unread = 1;
    const view = await open();
    vi.spyOn(manager, 'markMessageAsUnread').mockResolvedValue({
      getLastReadMessageId: () => '41',
      getUnreadMessageCount: () => 1,
    } as unknown as CometChat.Conversation);
    await act(() => view.result.current.markMessageAsUnread(text(42)));
    fake.connected = false;
    sdk.fetchPreviousTwoPhase.mockImplementationOnce((page: Page) => {
      page.onError(new Error('offline'), true);
      return Promise.resolve();
    });
    view.rerender({ hideGroupActionMessages: true });
    await settle();
    fake.connected = true;
    act(() => {
      fake.fire('sync', 'onMessageSyncCompleted', [], 'CAUGHT_UP');
    });
    await settle();
    expect(view.result.current.allMessages).toHaveLength(1);
    expect(view.result.current.state.markedUnreadByUser).toBe(true);
    expect(reads()).toBe(0);
  });

  /**
   * A read can fail long after it was sent. Whatever happened in between, a read
   * the user still wants is sent after the next sync, and one they don't isn't.
   */
  describe('a read that fails, by what started it and what happened before it failed', () => {
    type List = Awaited<ReturnType<typeof open>>;
    const held = (user: CometChat.User) =>
      OfflineHub.getInstance().readStillUnsent(user.getUid(), 'user');

    /** Each way a chat is read; every one answers with the read still on its way. */
    const started: Record<string, () => Promise<{ list: List; fail: () => void }>> = {
      'opening the chat': async () => {
        const read = later<undefined>();
        newest = [text(42)];
        unread = 1;
        sdk.markConversationAsRead.mockReturnValueOnce(read.promise);
        const list = await open();
        return { list, fail: () => read.reject(new Error('offline')) };
      },
      'a call arriving at the bottom': async () => {
        newest = [text(42)];
        const list = await open();
        const read = later<undefined>();
        sdk.markAsRead.mockReturnValueOnce(read.promise);
        arrives(hidden(43));
        expect(reads()).toBe(1);
        return { list, fail: () => read.reject(new Error('offline')) };
      },
      'reaching the bottom': async () => {
        newest = [text(42)];
        const list = await open();
        act(() => {
          list.result.current.setAtBottom(false);
        });
        arrives(hidden(43));
        expect(reads()).toBe(0);
        const read = later<undefined>();
        sdk.markConversationAsRead.mockReturnValueOnce(read.promise);
        act(() => {
          list.result.current.setAtBottom(true);
          list.result.current.markConversationAsReadIfUnread();
        });
        expect(reads()).toBe(1);
        return { list, fail: () => read.reject(new Error('offline')) };
      },
      'scroll to bottom reloading the list': async () => {
        newest = [text(42)];
        const list = await open();
        const jump = jumpTo(10, [text(9)]);
        act(() => {
          void list.result.current.goToMessage(10);
        });
        jump.resolve({ rows: [text(11)], more: true });
        await settle();
        expect(list.result.current.hasReachedLatest).toBe(false);
        const read = later<undefined>();
        sdk.markConversationAsRead.mockReturnValueOnce(read.promise);
        sdk.fetchPreviousTwoPhase.mockImplementation(page => {
          page.onServer(newest);
          return Promise.resolve();
        });
        act(() => {
          list.result.current.scrollToBottom();
        });
        await settle();
        expect(reads()).toBe(1);
        return { list, fail: () => read.reject(new Error('offline')) };
      },
    };

    const between: Record<string, { then: (list: List) => Promise<void>; sentAgain: boolean }> = {
      'nothing else': { then: () => Promise.resolve(), sentAgain: true },
      'opening another chat': {
        then: async list => {
          unread = 0;
          list.rerender({ user: other });
          await settle();
        },
        sentAgain: true,
      },
      'logging out and in again': {
        then: async () => {
          act(() => {
            fake.fire('login', 'logoutSuccess');
            fake.fire('login', 'loginSuccess', me);
          });
          await settle();
        },
        sentAgain: false,
      },
      'marking the chat unread': {
        then: async list => {
          vi.spyOn(manager, 'markMessageAsUnread').mockResolvedValue({
            getLastReadMessageId: () => '41',
            getUnreadMessageCount: () => 1,
          } as unknown as CometChat.Conversation);
          await act(() => list.result.current.markMessageAsUnread(text(42)));
        },
        sentAgain: false,
      },
      // The same user is still signed in: the read is theirs.
      'the device cache being reset': {
        then: async () => {
          act(() => {
            fake.fire('cacheReset', 'onOfflineCacheReset', 'CORRUPTED', 0);
          });
          await settle();
        },
        sentAgain: true,
      },
    };

    const cases = Object.entries(started).flatMap(([by, start]) =>
      Object.entries(between).map(([event, { then, sentAgain }]) => ({ by, event, start, then, sentAgain }))
    );

    it.each(cases)('$by, then $event: sent again $sentAgain', async ({ start, then, sentAgain }) => {
      const { list, fail } = await start();
      await then(list);
      fail();
      await settle();
      expect(held(peer)).toBe(sentAgain);
      // Never held for a chat it wasn't sent in.
      expect(held(other)).toBe(false);
    });
  });

  /**
   * Mark as unread drops the chat's held read, or the next sync would send it
   * and undo the mark. The answer can be late too: it drops the read of the chat
   * and the session it was made in, and no other.
   */
  describe('a held read, when Mark as unread is answered late', () => {
    const marks = async (before: (list: Awaited<ReturnType<typeof open>>) => Promise<void>) => {
      newest = [text(42)];
      const list = await open();
      const hub = OfflineHub.getInstance();
      hub.rememberReadWhileOffline('peer', 'user', text(42));
      hub.rememberReadWhileOffline('other', 'user', text(7, 'other'));
      const answer = later<CometChat.Conversation>();
      vi.spyOn(manager, 'markMessageAsUnread').mockReturnValue(answer.promise);
      act(() => {
        void list.result.current.markMessageAsUnread(text(42));
      });
      await before(list);
      answer.resolve({
        getLastReadMessageId: () => '41',
        getUnreadMessageCount: () => 1,
      } as unknown as CometChat.Conversation);
      await settle();
      fake.calls.length = 0;
      fake.fire('sync', 'onMessageSyncCompleted', [], 'CAUGHT_UP');
      return fake.callsTo('markAsRead').flat();
    };

    it('is not sent, and the other chat keeps its own', async () => {
      expect(await marks(() => Promise.resolve())).toEqual([7]);
    });

    it('is not sent after opening another chat', async () => {
      expect(
        await marks(async list => {
          list.rerender({ user: other });
          await settle();
        })
      ).toEqual([7]);
    });

    it('is not sent after the device cache was reset', async () => {
      expect(
        await marks(async () => {
          act(() => {
            fake.fire('cacheReset', 'onOfflineCacheReset', 'CORRUPTED', 0);
          });
          await settle();
        })
      ).toEqual([7]);
    });

    it('is sent when it belongs to the next session', async () => {
      expect(
        await marks(async () => {
          act(() => {
            fake.fire('login', 'logoutSuccess');
            fake.fire('login', 'loginSuccess', me);
          });
          await settle();
          OfflineHub.getInstance().rememberReadWhileOffline('peer', 'user', text(43));
        })
      ).toEqual([43]);
    });
  });
});
