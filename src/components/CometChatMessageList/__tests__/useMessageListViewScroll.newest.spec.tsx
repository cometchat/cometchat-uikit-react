/**
 * The view reports "at the bottom" from a marker under the last row, and the
 * marker reports only changes. When the newer pages run out with the bottom
 * already in view, nothing changes, so the list looks once by itself.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import { useMessageListViewScroll } from '../useMessageListViewScroll';

interface Observer {
  report: (isIntersecting: boolean) => void;
  target: Element | null;
}
let observers: Observer[] = [];
/** As a browser's: it reports once when it starts, and then only changes. */
class FakeIntersectionObserver {
  private readonly entry: Observer;
  constructor(callback: IntersectionObserverCallback) {
    let last: boolean | undefined;
    this.entry = {
      target: null,
      report: isIntersecting => {
        if (isIntersecting === last) return;
        last = isIntersecting;
        callback([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
      },
    };
    observers.push(this.entry);
  }
  observe(target: Element) {
    this.entry.target = target;
  }
  unobserve() {
    this.entry.target = null;
  }
  disconnect() {
    this.entry.target = null;
  }
}

const row = { getId: () => 1, getSentAt: () => 1 } as unknown as CometChat.BaseMessage;

function Probe(props: { hasReachedLatest: boolean; markedUnreadByUser?: boolean; read: () => void }) {
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const { bottomSentinelRef } = useMessageListViewScroll({
    scrollContainerRef,
    allMessages: [row],
    isFetchingMore: false,
    hasMore: false,
    hasMoreNewer: !props.hasReachedLatest,
    state: {
      isAtBottom: true,
      scrollToMessageId: null,
      newMessageCount: 0,
      markedUnreadByUser: props.markedUnreadByUser ?? false,
      hasReachedLatest: props.hasReachedLatest,
    },
    fetchPrevious: () => Promise.resolve(),
    fetchNext: () => Promise.resolve(),
    setAtBottom: () => undefined,
    markConversationAsReadIfUnread: props.read,
    scrollToMessage: () => undefined,
  });
  return (
    <div ref={scrollContainerRef}>
      <div ref={bottomSentinelRef} className="bottom" />
    </div>
  );
}

describe('the newer pages run out', () => {
  const realObserver = globalThis.IntersectionObserver;
  beforeEach(() => {
    observers = [];
    globalThis.IntersectionObserver =
      FakeIntersectionObserver as unknown as typeof IntersectionObserver;
  });
  afterEach(() => {
    globalThis.IntersectionObserver = realObserver;
  });

  /** The browser's next look at the bottom marker. */
  const reportsBottom = (inView: boolean) => {
    act(() => {
      observers
        .filter(o => o.target?.className === 'bottom')
        .forEach(o => {
          o.report(inView);
        });
    });
  };

  function reachTheNewest(inView: boolean, markedUnreadByUser = false) {
    const read = vi.fn();
    const view = render(<Probe hasReachedLatest={false} read={read} />);
    reportsBottom(inView);
    expect(read).not.toHaveBeenCalled();
    view.rerender(<Probe hasReachedLatest read={read} markedUnreadByUser={markedUnreadByUser} />);
    reportsBottom(inView);
    return { read, view };
  }

  it('at the bottom: the chat is read, once', () => {
    const { read, view } = reachTheNewest(true);
    expect(read).toHaveBeenCalledTimes(1);
    view.rerender(<Probe hasReachedLatest read={read} />);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('further up: nothing is read', () => {
    expect(reachTheNewest(false).read).not.toHaveBeenCalled();
  });

  it('a chat the user marked unread stays unread', () => {
    expect(reachTheNewest(true, true).read).not.toHaveBeenCalled();
  });

  it('a list that opens at the newest messages leaves the read to the open', () => {
    const read = vi.fn();
    render(<Probe hasReachedLatest read={read} />);
    reportsBottom(true);
    expect(read).not.toHaveBeenCalled();
  });
});
