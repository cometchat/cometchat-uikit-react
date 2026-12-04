/**
 * Catching up with a ringing-flow call's messages once it ends.
 *
 * With Connect legacy ringing off (the backend default), the Chat SDK hears only a ringing-flow
 * call's `initiated`: the backend still writes how it ended (rejected, busy, cancelled, unanswered,
 * ended) as call messages, but they reach no tab. So when the kit learns a call ended, the message
 * list and conversation list fetch them. The message can land after the room closes, so they try
 * again a few times, until they have it.
 */
import type { CometChat } from '@cometchat/chat-sdk-javascript';

/**
 * When to fetch after a call ends. The backend sets no bound on how late the outcome lands, so the
 * last try waits longer.
 */
export const CALL_END_FETCH_DELAYS_MS = [1_500, 4_000, 8_000, 25_000] as const;

/** A call heard ending twice (from its status and from its session closing, say) is told once. */
const REPEAT_WINDOW_MS = 10_000;

const listeners = new Set<(call: CometChat.Call) => void>();
const announced = new Map<string, number>();

/** Hear each ringing-flow call that ends on this device. */
export function onRingingCallEnded(listener: (call: CometChat.Call) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Say that a ringing-flow call ended, so the lists fetch its messages. */
export function announceRingingCallEnded(call: CometChat.Call | null | undefined): void {
  if (!call) return;
  const sessionId = call.getSessionId();
  const now = Date.now();
  if (now - (announced.get(sessionId) ?? -Infinity) < REPEAT_WINDOW_MS) return;
  announced.set(sessionId, now);
  for (const [id, at] of announced) {
    if (now - at >= REPEAT_WINDOW_MS) announced.delete(id);
  }
  listeners.forEach(listener => {
    listener(call);
  });
}

/**
 * Run `fetch` after each of `CALL_END_FETCH_DELAYS_MS`, until it resolves true (it has what it
 * was after) or the returned function is called.
 */
export function fetchAfterCallEnd(fetch: () => Promise<boolean>): () => void {
  let stopped = false;
  const timers = CALL_END_FETCH_DELAYS_MS.map(delay =>
    setTimeout(() => {
      if (stopped) return;
      fetch().then(
        done => {
          if (done) stop();
        },
        () => undefined
      );
    }, delay)
  );
  const stop = () => {
    stopped = true;
    timers.forEach(timer => {
      clearTimeout(timer);
    });
  };
  return stop;
}

/** Whether `message` is the call `sessionId`'s message saying how it went, past `initiated`. */
export function isCallOutcome(message: CometChat.BaseMessage | null | undefined, sessionId: string): boolean {
  const call = message as
    | { getCategory?: () => string; getSessionId?: () => string; getStatus?: () => string }
    | null
    | undefined;
  const status = call?.getStatus?.();
  return (
    call?.getCategory?.() === 'call' &&
    call.getSessionId?.() === sessionId &&
    !!status &&
    status !== 'initiated'
  );
}
