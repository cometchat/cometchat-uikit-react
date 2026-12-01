import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { CometChatThreadView } from '../CometChatThreadView';
import { LocaleContext } from '../../../../context/locale/LocaleContext';
import { arabicLocaleContext } from '../../../../testing/locale';

describe('CometChatThreadViewReplyCount', () => {
  it('renders formatted reply count text for plural', () => {
    render(
      <CometChatThreadView.Root replyCount={3} onClick={() => {}}>
        <CometChatThreadView.ReplyCount />
      </CometChatThreadView.Root>
    );
    expect(screen.getByText('3 Replies')).toBeInTheDocument();
  });

  it('renders singular text for 1 reply', () => {
    render(
      <CometChatThreadView.Root replyCount={1} onClick={() => {}}>
        <CometChatThreadView.ReplyCount />
      </CometChatThreadView.Root>
    );
    expect(screen.getByText('1 Reply')).toBeInTheDocument();
  });

  it('renders 999+ for counts over 999', () => {
    render(
      <CometChatThreadView.Root replyCount={1500} onClick={() => {}}>
        <CometChatThreadView.ReplyCount />
      </CometChatThreadView.Root>
    );
    expect(screen.getByText('999+ Replies')).toBeInTheDocument();
  });

  // RTL QA: "5 ردود" — the count stayed in Latin digits in the Arabic UI.
  it("writes the count in the UI language's digits", () => {
    const { container } = render(
      <LocaleContext.Provider value={arabicLocaleContext}>
        <CometChatThreadView.Root replyCount={5} onClick={() => {}}>
          <CometChatThreadView.ReplyCount />
        </CometChatThreadView.Root>
        <CometChatThreadView.Root replyCount={1500} onClick={() => {}}>
          <CometChatThreadView.ReplyCount />
        </CometChatThreadView.Root>
      </LocaleContext.Provider>
    );
    const counts = [...container.querySelectorAll('.cometchat-thread-view__count')];
    // Arabic word forms: 3–10 take the plural (٥ ردود); "999+" follows 999, which takes the
    // singular with tanween (٩٩٩+ ردًا).
    expect(counts[0]?.textContent).toBe('٥ ردود');
    expect(counts[1]?.textContent).toBe('٩٩٩+ ردًا');
  });

  it('renders custom text when provided', () => {
    render(
      <CometChatThreadView.Root replyCount={5} onClick={() => {}}>
        <CometChatThreadView.ReplyCount text="View thread" />
      </CometChatThreadView.Root>
    );
    expect(screen.getByText('View thread')).toBeInTheDocument();
  });

  it('reads replyCount from context when no text override', () => {
    render(
      <CometChatThreadView.Root replyCount={42} onClick={() => {}}>
        <CometChatThreadView.ReplyCount />
      </CometChatThreadView.Root>
    );
    expect(screen.getByText('42 Replies')).toBeInTheDocument();
  });

  it('applies custom className', () => {
    render(
      <CometChatThreadView.Root replyCount={1} onClick={() => {}}>
        <CometChatThreadView.ReplyCount className="custom-count" />
      </CometChatThreadView.Root>
    );
    const span = screen.getByText('1 Reply');
    expect(span.className).toContain('custom-count');
  });
});
