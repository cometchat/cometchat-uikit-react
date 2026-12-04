import { CometChat } from '@cometchat/chat-sdk-javascript';

/** The parts of the Calls SDK's `InitiatedCall` that the kit reads. */
export interface InitiatedCallData {
  sessionId: string;
  /** ID of the "call initiated" message the backend wrote. */
  messageId: string;
  conversationId: string;
  type: string;
  status: string;
  initiatedAt: number;
}

/**
 * The Chat SDK `Call` for a call placed with the Calls SDK's `initiateCall`.
 *
 * The kit's call screens, its `ui:call/*` events and the message and conversation lists all take a
 * `CometChat.Call`, and `initiateCall` returns a plain `InitiatedCall` with only the receiver's UID.
 * So the call is built here from that result and the users the button already knows, as Android's
 * `CallInitiationUtils.toCall` does. Its ID is the "call initiated" message's, so the bubble the
 * list fetches later replaces this one rather than adding a second.
 */
export function toCall(
  initiated: InitiatedCallData,
  receiver: CometChat.User,
  sender: CometChat.User | null
): CometChat.Call {
  const call = new CometChat.Call(receiver.getUid(), initiated.type, CometChat.RECEIVER_TYPE.USER);
  const id = Number(initiated.messageId);
  if (Number.isInteger(id) && id > 0) call.setId(id);
  call.setSessionId(initiated.sessionId);
  call.setConversationId(initiated.conversationId);
  call.setStatus(initiated.status);
  call.setAction(initiated.status);
  call.setInitiatedAt(initiated.initiatedAt);
  call.setSentAt(initiated.initiatedAt);
  call.setReceiver(receiver);
  call.setCallReceiver(receiver);
  if (sender) {
    call.setSender(sender);
    call.setCallInitiator(sender);
  }
  // Give the call the data a real call message has. Without it, the Chat SDK can't read the call
  // when the conversation list moves its chat to the top, and logs a `receiverType` error. The users
  // are left out on purpose: with them in the data, the SDK would return copies of them.
  call.setData({
    action: initiated.status,
    entities: {
      on: {
        entity: {
          sessionid: initiated.sessionId,
          type: initiated.type,
          status: initiated.status,
          receiverType: CometChat.RECEIVER_TYPE.USER,
          initiatedAt: initiated.initiatedAt,
        },
        entityType: 'call',
      },
    },
  });
  return call;
}

/** Whether `call` carries the ID of a message the backend wrote, so a bubble can show it. */
export function hasMessageId(call: CometChat.Call): boolean {
  const id = call.getId();
  return Number.isInteger(id) && id > 0;
}
