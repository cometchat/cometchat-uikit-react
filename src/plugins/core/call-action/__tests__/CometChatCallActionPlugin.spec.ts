// The call plugin's preview is what the conversation list shows for a call: it asks the plugin
// registry before its own fallback, and this plugin is registered by default.
import { describe, it, expect } from 'vitest';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatCallActionPlugin } from '../CometChatCallActionPlugin';
import { CometChatUIKitConstants } from '../../../../constants/CometChatUIKitConstants';

const { calls, MessageTypes } = CometChatUIKitConstants;
const me = { getUid: () => 'me' } as unknown as CometChat.User;

function call(status: string, initiator: string, type: string = MessageTypes.audio) {
  return {
    getStatus: () => status,
    getType: () => type,
    getCallInitiator: () => ({ getUid: () => initiator }),
  } as unknown as CometChat.BaseMessage;
}

const translate = (key: string) => `t:${key}`;
const preview = (message: CometChat.BaseMessage, t?: (key: string) => string) =>
  CometChatCallActionPlugin.getLastMessagePreview?.(message, me, t);

describe('CometChatCallActionPlugin.getLastMessagePreview', () => {
  it('tells the caller how their call went', () => {
    expect(preview(call(calls.cancelled, 'me'), translate)).toBe(
      't:conversation_subtitle_cancelled_call'
    );
    expect(preview(call(calls.rejected, 'me'), translate)).toBe(
      't:conversation_subtitle_rejected_call'
    );
  });

  it('calls a cancelled or busy call a missed call for the person called, and a declined one rejected', () => {
    expect(preview(call(calls.cancelled, 'bob'), translate)).toBe(
      't:conversation_subtitle_missed_call'
    );
    expect(preview(call(calls.busy, 'bob'), translate)).toBe(
      't:conversation_subtitle_missed_call'
    );
    expect(preview(call(calls.rejected, 'bob'), translate)).toBe(
      't:conversation_subtitle_rejected_call'
    );
  });

  it('reads in English without a translator', () => {
    expect(preview(call(calls.cancelled, 'me'))).toBe('Call Canceled');
    expect(preview(call(calls.rejected, 'bob'))).toBe('Call Rejected');
  });

  it("doesn't read \"Voice call\" or \"Video call\" for a call whose status it knows", () => {
    expect(preview(call(calls.ended, 'bob', MessageTypes.video))).toBe('Call Ended');
  });
});
