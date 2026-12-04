// toCall: the Chat SDK Call for a call placed with the Calls SDK's initiateCall (D5).
import { describe, it, expect, vi } from 'vitest';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { hasMessageId, toCall, type InitiatedCallData } from '../toCall';

const bob = new CometChat.User('bob');
bob.setName('Bob');
bob.setAvatar('https://example.com/bob.png');
const me = new CometChat.User('me');

const initiated: InitiatedCallData = {
  sessionId: 'v1.us.app.s1',
  messageId: '901',
  conversationId: 'bob_user_me',
  type: 'video',
  status: 'initiated',
  initiatedAt: 1_793_000_000,
};

describe('toCall', () => {
  it("builds the call the kit's screens, events and lists take, with the message's ID", () => {
    const call = toCall(initiated, bob, me);

    expect(call).toBeInstanceOf(CometChat.Call);
    expect(call.getId()).toBe(901);
    expect(hasMessageId(call)).toBe(true);
    expect(call.getSessionId()).toBe('v1.us.app.s1');
    expect(call.getConversationId()).toBe('bob_user_me');
    expect(call.getType()).toBe('video');
    expect(call.getStatus()).toBe('initiated');
    expect(call.getAction()).toBe('initiated');
    expect(call.getInitiatedAt()).toBe(1_793_000_000);
    expect(call.getSentAt()).toBe(1_793_000_000);
    expect(call.getReceiverId()).toBe('bob');
    expect(call.getReceiverType()).toBe('user');
    expect(call.getReceiver()).toBe(bob);
    expect(call.getCallReceiver()).toBe(bob);
    expect(call.getSender()).toBe(me);
    expect(call.getCallInitiator()).toBe(me);
  });

  it('leaves the ID unset without a usable message ID, so no bubble is drawn for it', () => {
    for (const messageId of ['', 'abc', '0', '-3', '1.5']) {
      expect(hasMessageId(toCall({ ...initiated, messageId }, bob, me))).toBe(false);
    }
  });

  it("is a call the Chat SDK can find the conversation for, as the conversation list asks", async () => {
    const loggedIn = vi.spyOn(CometChat, 'getLoggedinUser').mockResolvedValue(me);
    try {
      const conversation = await CometChat.CometChatHelper.getConversationFromMessage(toCall(initiated, bob, me));

      expect(conversation.getConversationId()).toBe('bob_user_me');
      expect(conversation.getConversationType()).toBe('user');
      expect((conversation.getConversationWith() as CometChat.User).getUid()).toBe('bob');
      expect((conversation.getLastMessage() as CometChat.Call).getSessionId()).toBe('v1.us.app.s1');
    } finally {
      loggedIn.mockRestore();
    }
  });

  it('leaves the initiator to the SDK when no logged-in user is known', () => {
    const call = toCall(initiated, bob, null);
    expect(call.getReceiver()).toBe(bob);
    expect(call.getSessionId()).toBe('v1.us.app.s1');
  });
});
