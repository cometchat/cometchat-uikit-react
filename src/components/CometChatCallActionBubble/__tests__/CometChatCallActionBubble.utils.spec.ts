/**
 * Unit tests for the call action bubble helpers: who sent the call, whether it
 * counts as missed, the status text for each side of the call, and the icon.
 */
import { describe, it, expect } from 'vitest';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import {
  isSentByMe,
  isMissedCall,
  getCallStatusText,
  getCallIconClass,
  getCallPreviewText,
} from '../CometChatCallActionBubble.utils';
import { CometChatUIKitConstants } from '../../../constants/CometChatUIKitConstants';

const { calls, MessageTypes } = CometChatUIKitConstants;
const me = { getUid: () => 'me' } as unknown as CometChat.User;

function call(
  status: string,
  initiator: string,
  type: string = MessageTypes.audio
): CometChat.Call {
  return {
    getStatus: () => status,
    getType: () => type,
    getCallInitiator: () => ({ getUid: () => initiator }),
  } as unknown as CometChat.Call;
}

const translate = (key: string) => `t:${key}`;

describe('isSentByMe', () => {
  it('is true only when I started the call', () => {
    expect(isSentByMe(call(calls.initiated, 'me'), me)).toBe(true);
    expect(isSentByMe(call(calls.initiated, 'bob'), me)).toBe(false);
  });
});

describe('isMissedCall', () => {
  it.each([calls.busy, calls.unanswered, calls.cancelled])(
    'a %s call from someone else is missed',
    status => {
      expect(isMissedCall(call(status, 'bob'), me)).toBe(true);
    }
  );

  it.each([calls.initiated, calls.ongoing, calls.ended, calls.rejected])(
    'a %s call from someone else is not missed',
    status => {
      expect(isMissedCall(call(status, 'bob'), me)).toBe(false);
    }
  );

  it('a call I started is never missed, nor one with no initiator', () => {
    expect(isMissedCall(call(calls.unanswered, 'me'), me)).toBe(false);
    expect(isMissedCall(call(calls.unanswered, ''), me)).toBe(false);
  });
});

describe('getCallStatusText', () => {
  it.each([
    [calls.initiated, 'call_action_outgoing', 'Outgoing Call'],
    [calls.cancelled, 'call_action_cancelled', 'Cancelled Call'],
    [calls.rejected, 'call_action_rejected', 'Rejected Call'],
    [calls.busy, 'call_action_busy', 'Busy Call'],
    [calls.ended, 'call_action_ended', 'Call Ended'],
    [calls.ongoing, 'call_action_answered', 'Answered Call'],
    [calls.unanswered, 'call_action_unanswered', 'Unanswered Call'],
    ['something-new', 'call_action_outgoing', 'Outgoing Call'],
  ])('my %s call reads %s', (status, key, fallback) => {
    expect(getCallStatusText(call(status, 'me'), me, translate)).toBe(`t:${key}`);
    expect(getCallStatusText(call(status, 'me'), me)).toBe(fallback);
  });

  it.each([
    [calls.initiated, 'call_action_incoming', 'Incoming Call'],
    [calls.ongoing, 'call_action_answered', 'Answered Call'],
    [calls.ended, 'call_action_ended', 'Call Ended'],
    [calls.unanswered, 'call_action_missed', 'Missed Call'],
    [calls.cancelled, 'call_action_missed', 'Missed Call'],
    [calls.busy, 'call_action_missed', 'Missed Call'],
    [calls.rejected, 'call_action_rejected', 'Rejected Call'],
    ['something-new', 'call_action_outgoing', 'Outgoing Call'],
  ])("someone else's %s call reads %s", (status, key, fallback) => {
    expect(getCallStatusText(call(status, 'bob'), me, translate)).toBe(`t:${key}`);
    expect(getCallStatusText(call(status, 'bob'), me)).toBe(fallback);
  });
});

describe('getCallIconClass', () => {
  const icon = (status: string, initiator: string, type: string) =>
    getCallIconClass(call(status, initiator, type), me).replace(
      'cometchat-action-bubble__icon--',
      ''
    );

  it('shows a missed icon for missed calls, by media type', () => {
    expect(icon(calls.unanswered, 'bob', MessageTypes.audio)).toBe('missed-audio');
    expect(icon(calls.busy, 'bob', MessageTypes.video)).toBe('missed-video');
  });

  it('shows the ended icon once a call has ended, whoever started it', () => {
    expect(icon(calls.ended, 'me', MessageTypes.video)).toBe('call-ended');
    expect(icon(calls.ended, 'bob', MessageTypes.audio)).toBe('call-ended');
  });

  it('otherwise shows the direction and media type', () => {
    expect(icon(calls.initiated, 'me', MessageTypes.audio)).toBe('outgoing-audio');
    expect(icon(calls.ongoing, 'me', MessageTypes.video)).toBe('outgoing-video');
    expect(icon(calls.initiated, 'bob', MessageTypes.audio)).toBe('incoming-audio');
    expect(icon(calls.rejected, 'bob', MessageTypes.video)).toBe('incoming-video');
  });
});

describe('getCallPreviewText', () => {
  const t = (key: string, fallback: string) => `${key}|${fallback}`;
  const preview = (c: CometChat.Call) => getCallPreviewText(c, 'me', t).split('|')[0];

  it.each([
    [calls.initiated, 'conversation_subtitle_outgoing_call'],
    [calls.ongoing, 'conversation_subtitle_answered_call'],
    [calls.ended, 'conversation_subtitle_ended_call'],
    [calls.unanswered, 'conversation_subtitle_unasnwered_call'],
    [calls.cancelled, 'conversation_subtitle_cancelled_call'],
    [calls.busy, 'conversation_subtitle_busy_call'],
    [calls.rejected, 'conversation_subtitle_rejected_call'],
  ])('tells the caller how their %s call went', (status, key) => {
    expect(preview(call(status, 'me'))).toBe(key);
  });

  it.each([calls.unanswered, calls.cancelled, calls.busy])(
    'calls a %s call a missed call for the person called',
    status => {
      expect(preview(call(status, 'bob'))).toBe('conversation_subtitle_missed_call');
    }
  );

  it('calls a call the person called declined a rejected call, as their bubble does', () => {
    expect(preview(call(calls.rejected, 'bob'))).toBe('conversation_subtitle_rejected_call');
  });

  it('says incoming, answered or ended for the person called', () => {
    expect(preview(call(calls.initiated, 'bob'))).toBe('conversation_subtitle_incoming_call');
    expect(preview(call(calls.ongoing, 'bob'))).toBe('conversation_subtitle_answered_call');
    expect(preview(call(calls.ended, 'bob'))).toBe('conversation_subtitle_ended_call');
  });

  it('reads "Voice call" or "Video call" for a status it does not know, and falls back to English', () => {
    expect(getCallPreviewText(call('new', 'me'), 'me', t)).toBe('conversation_subtitle_voice_call|Voice call');
    expect(getCallPreviewText(call('new', 'me', MessageTypes.video), 'me', t)).toBe(
      'conversation_subtitle_video_call|Video call'
    );
  });

  it("treats a call without its initiator as the user's own", () => {
    const noInitiator = { getStatus: () => calls.cancelled, getType: () => MessageTypes.audio } as unknown as CometChat.Call;
    expect(preview(noInitiator)).toBe('conversation_subtitle_cancelled_call');
  });
});

