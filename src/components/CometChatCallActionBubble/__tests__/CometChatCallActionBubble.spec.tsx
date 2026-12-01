import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatCallActionBubble } from '../CometChatCallActionBubble';
import { buildUser } from '../../../testing/mock-builders';
import { covers } from '../../../testing/covers';

vi.mock('../../../hooks/useLoggedInUser', () => ({
  useLoggedInUser: () => buildUser({ uid: 'me', name: 'Me' }),
}));

function call(status: string, initiatorUid: string, type = 'audio'): CometChat.Call {
  return {
    getStatus: () => status,
    getType: () => type,
    getCallInitiator: () => buildUser({ uid: initiatorUid }),
    getCallReceiver: () => buildUser({ uid: initiatorUid === 'me' ? 'them' : 'me' }),
  } as unknown as CometChat.Call;
}

describe('CometChatCallActionBubble', () => {
  it('says the call ended, with the ended-call icon', () => {
    const { container } = render(<CometChatCallActionBubble message={call('ended', 'me')} />);
    expect(screen.getByText('Call Ended')).toBeInTheDocument();
    expect(container.querySelector('.cometchat-action-bubble__icon--call-ended')).not.toBeNull();
  });

  it('marks an unanswered incoming video call as missed', () => {
    const { container } = render(<CometChatCallActionBubble message={call('unanswered', 'them', 'video')} />);
    expect(screen.getByText('Missed Call')).toBeInTheDocument();
    expect(container.querySelector('.cometchat-action-bubble__icon--missed-video')).not.toBeNull();
  });

  it('describes my own unanswered call from my side', () => {
    render(<CometChatCallActionBubble message={call('unanswered', 'me')} />);
    expect(screen.getByText('Unanswered Call')).toBeInTheDocument();
  });

  // RTL (RE2.1): the base action bubble mirrors the call-direction icon; the hung-up handset stays.
  it('mirrors a missed call icon once, and leaves the ended call icon as drawn', () => {
    const missed = render(<CometChatCallActionBubble message={call('unanswered', 'them', 'video')} />);
    const icon = missed.container.querySelector('.cometchat-action-bubble__icon--missed-video');
    expect(icon?.className.split(' ').filter(c => c === 'cometchat-icon--mirror')).toHaveLength(1);

    const ended = render(<CometChatCallActionBubble message={call('ended', 'me')} />);
    expect(
      ended.container.querySelector('.cometchat-action-bubble__icon--call-ended')
    ).not.toHaveClass('cometchat-icon--mirror');
  });
});

describe('layoutDirection', () => {
  it('writes dir on the root element when layoutDirection is set', () => {
    covers('CometChatCallActionBubble.layoutDirection', 'ltr', 'rtl');
    const { container } = render(
      <CometChatCallActionBubble message={call('ended', 'me')} layoutDirection="rtl" />
    );
    expect(container.querySelector('.cometchat-action-bubble')).toHaveAttribute('dir', 'rtl');

    const { container: ltr } = render(
      <CometChatCallActionBubble message={call('ended', 'me')} layoutDirection="ltr" />
    );
    expect(ltr.querySelector('.cometchat-action-bubble')).toHaveAttribute('dir', 'ltr');
  });

  it('writes no dir when layoutDirection is not set', () => {
    covers('CometChatCallActionBubble.layoutDirection', 'default');
    const { container } = render(<CometChatCallActionBubble message={call('ended', 'me')} />);
    expect(container.querySelector('.cometchat-action-bubble')).toBeInTheDocument();
    expect(container.querySelector('.cometchat-action-bubble')).not.toHaveAttribute('dir');
  });
});
