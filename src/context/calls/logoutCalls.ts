/**
 * What `CometChatUIKit.logout()` does with a Calls SDK 5.1 ringing-flow call in this tab, as
 * Android's kit does: a call ringing out is cancelled, a call ringing in stops ringing here, and a
 * joined call is left. A group call the call buttons started is left too: `CometChatProvider`
 * keeps drawing it otherwise, still joined, over the next user's sign-in. It waits for that at
 * most `LOGOUT_CALL_WAIT_MS`, so a slow network can't hold the logout up.
 *
 * It runs before the Chat SDK logs out: the Calls SDK reads the Chat SDK's user for `endCall`,
 * and finds nobody once the Chat SDK has logged out.
 */
import { CometChatUIKitCalls } from '../../CometChatUIKit/CometChatCalls';
import { callStore, isCallInProgress } from './callStore';
import { endIncomingRingForLogout } from './incomingRingingCall';
import { endRingingCall, leaveSession } from './ringingCall';
import { closeTabSync } from './ringTabSync';

/** How long the logout waits at most for the call to end. */
export const LOGOUT_CALL_WAIT_MS = 3_000;

/** End this tab's calls for a logout. Never rejects. */
export async function endRingingCallsForLogout(limitMs = LOGOUT_CALL_WAIT_MS): Promise<void> {
  const work: Promise<unknown>[] = [endIncomingRingForLogout()];

  const placed = callStore.getState();
  if (placed.flow === 'ringing') {
    if (placed.showOutgoingCallScreen) {
      work.push(endRingingCall('cancelled'));
    } else if (placed.showOngoingCall) {
      // Left first, so the screen closing doesn't leave it a second time.
      work.push(leaveJoinedCall(placed.session, placed.callSessionId));
    } else {
      // Still being placed: the placing sees it dropped, and cancels what it placed.
      callStore.dispatch({ type: 'CALL_RESET' });
    }
  } else if (placed.showOngoingCall) {
    // A group call, joined directly.
    work.push(leaveJoinedCall(null, placed.callSessionId));
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.allSettled(work),
    new Promise<void>(resolve => {
      timer = setTimeout(resolve, limitMs);
    }),
  ]);
  clearTimeout(timer);

  // Whatever is left of the call goes with the session.
  if (isCallInProgress(callStore.getState())) callStore.dispatch({ type: 'CALL_RESET' });
  closeTabSync();
}

async function leaveJoinedCall(
  session: Parameters<typeof leaveSession>[0],
  sessionId: string
): Promise<void> {
  if (session) {
    await leaveSession(session, sessionId);
  } else {
    // Joined directly, as when the prepare failed.
    const sdk = CometChatUIKitCalls as { leaveSession?: () => Promise<void> } | null | undefined;
    try {
      await sdk?.leaveSession?.();
    } catch {
      // Already gone.
    }
  }
  callStore.dispatch({ type: 'CALL_RESET' });
}
