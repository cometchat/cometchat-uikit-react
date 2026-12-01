import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatGroupActionBubble } from '../CometChatGroupActionBubble';
import { covers } from '../../../testing/covers';

/** An action message in the shape getActionMessageText reads. */
function action(kind: string, by: string, on: string): CometChat.BaseMessage {
  return { action: kind, actionBy: { name: by }, actionOn: { name: on } } as unknown as CometChat.BaseMessage;
}

describe('CometChatGroupActionBubble', () => {
  it('shows who did what, as a sentence', () => {
    render(<CometChatGroupActionBubble message={action('added', 'Alice', 'Bob')} />);
    expect(screen.getByText('Alice added Bob')).toBeInTheDocument();
  });

  // RTL QA: the sentence reads in the UI language's direction (index.css, on the text element),
  // so an Arabic name in an English sentence must be isolated to keep "banned" after the actor.
  it('isolates the names of an English sentence with a right-to-left name', () => {
    const { container } = render(
      <CometChatGroupActionBubble message={action('banned', 'Alice Johnson', 'ليلى حسن')} />
    );
    expect(container.querySelector('.cometchat-action-bubble__text')?.textContent).toBe(
      '\u2068Alice Johnson\u2069 banned \u2068ليلى حسن\u2069'
    );
  });

  it('passes its class name to the bubble', () => {
    const { container } = render(
      <CometChatGroupActionBubble message={action('joined', 'Alice', 'Alice')} className="custom" />
    );
    expect(container.querySelector('.custom')).toHaveTextContent('Alice joined');
  });
});

describe('layoutDirection', () => {
  it('writes dir on the root element when layoutDirection is set', () => {
    covers('CometChatGroupActionBubble.layoutDirection', 'ltr', 'rtl');
    const { container } = render(
      <CometChatGroupActionBubble message={action('added', 'Alice', 'Bob')} layoutDirection="rtl" />
    );
    expect(container.querySelector('.cometchat-action-bubble')).toHaveAttribute('dir', 'rtl');

    const { container: ltr } = render(
      <CometChatGroupActionBubble message={action('added', 'Alice', 'Bob')} layoutDirection="ltr" />
    );
    expect(ltr.querySelector('.cometchat-action-bubble')).toHaveAttribute('dir', 'ltr');
  });

  it('writes no dir when layoutDirection is not set', () => {
    covers('CometChatGroupActionBubble.layoutDirection', 'default');
    const { container } = render(
      <CometChatGroupActionBubble message={action('added', 'Alice', 'Bob')} />
    );
    expect(container.querySelector('.cometchat-action-bubble')).toBeInTheDocument();
    expect(container.querySelector('.cometchat-action-bubble')).not.toHaveAttribute('dir');
  });
});
