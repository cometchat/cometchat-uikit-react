/**
 * The `call/*` events of Calls SDK 5.1 ringing-flow calls.
 *
 * `useCometChatEvents` users hear the Chat SDK's call events as `call/accepted`, `call/rejected`,
 * `call/cancelled` and `call/ended`. With Connect legacy ringing off (the backend default), the
 * Chat SDK hears only a ringing-flow call's `initiated`, so those events would never come. The kit
 * publishes them instead, from what it learns about the call: its status read, its session, and
 * the other tabs.
 *
 * With the setting on, the Chat SDK reports them too. Each event of a ringing-flow call is told
 * once, whichever reports it first (see `claimCallEvent`), so nobody hears it twice.
 *
 * The kit's own lists don't take these: they show the call's real messages, which they fetch when
 * the call ends (see `callEndSync.ts`). The published call is a copy of the kit's, with the status
 * the event is about, and with the "initiated" message's ID it would replace that bubble.
 */
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import type { CometChatEvent } from '../CometChatEvents.types';

export type RingingCallEventType = 'call/accepted' | 'call/rejected' | 'call/cancelled' | 'call/ended';

/** How long a ringing-flow session, and each event told for it, is remembered. */
const REMEMBER_MS = 10 * 60_000;

let emit: ((event: CometChatEvent) => void) | null = null;
/** Sessions of the ringing-flow calls this tab placed or rang for, and when. */
const ringingSessions = new Map<string, number>();
/** `${type} ${sessionId}` of each event told, and when. */
const told = new Map<string, number>();
const published = new WeakSet();

function forget(map: Map<string, number>, now: number) {
  for (const [key, at] of map) {
    if (now - at >= REMEMBER_MS) map.delete(key);
  }
}

/** Where the events go: `CometChatEventsProvider`'s bus, while one is mounted. */
export function setCallEventsEmitter(fn: ((event: CometChatEvent) => void) | null): void {
  emit = fn;
}

/** Note a ringing-flow call placed or ringing here, so its Chat SDK events are told once. */
export function trackRingingSession(sessionId: string): void {
  const now = Date.now();
  forget(ringingSessions, now);
  ringingSessions.set(sessionId, now);
}

/** Whether `sessionId` is a ringing-flow call placed or ringing here. */
export function isRingingSession(sessionId: string | null | undefined): boolean {
  return !!sessionId && ringingSessions.has(sessionId);
}

/**
 * Claim telling `type` for `sessionId`: true the first time, false once someone told it. Both the
 * kit and the Chat SDK's listener claim before they tell an event of a ringing-flow call.
 */
export function claimCallEvent(type: RingingCallEventType, sessionId: string): boolean {
  const key = `${type} ${sessionId}`;
  const now = Date.now();
  forget(told, now);
  if (told.has(key)) return false;
  told.set(key, now);
  return true;
}

/**
 * Whether the Chat SDK's listener should tell `type` for `call`: always for a call of today's flow,
 * and for a ringing-flow call only if the kit hasn't told it already.
 */
export function chatSDKMayTell(type: RingingCallEventType, call: CometChat.Call): boolean {
  const sessionId = (call as Partial<Pick<CometChat.Call, 'getSessionId'>> | null)?.getSessionId?.();
  return !sessionId || !isRingingSession(sessionId) || claimCallEvent(type, sessionId);
}

/** Whether `call` is one the kit published, rather than a message from the Chat SDK. */
export function isKitPublishedCall(call: unknown): boolean {
  return typeof call === 'object' && call !== null && published.has(call);
}

/** A copy of `call` with `status`, so the event says what happened. */
function withStatus(call: CometChat.Call, status: string): CometChat.Call {
  const copy = Object.assign(
    Object.create(Object.getPrototypeOf(call) as object | null) as CometChat.Call,
    call
  );
  const writable = copy as Partial<Pick<CometChat.Call, 'setStatus' | 'setAction'>>;
  writable.setStatus?.(status);
  writable.setAction?.(status);
  return copy;
}

/** Tell `type` for a ringing-flow call, once, with the call's `status`. */
export function publishCallEvent(
  type: RingingCallEventType,
  call: CometChat.Call,
  status: string
): void {
  if (!claimCallEvent(type, call.getSessionId())) return;
  const copy = withStatus(call, status);
  published.add(copy);
  emit?.({ type, call: copy });
}

/** The event a status read means, for the side that didn't cause it. */
export function callEventForStatus(status: string): RingingCallEventType | null {
  switch (status) {
    case 'ongoing':
      return 'call/accepted';
    case 'rejected':
    case 'busy':
      return 'call/rejected';
    case 'cancelled':
    case 'unanswered':
      return 'call/cancelled';
    case 'ended':
      return 'call/ended';
    default:
      return null;
  }
}
