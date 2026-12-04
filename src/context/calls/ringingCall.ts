/**
 * The caller's side of the Calls SDK 5.1 ringing flow, which every 1:1 call placed from the call
 * buttons rings on.
 *
 * The Calls SDK places the call and prepares the caller's session, but on the web nothing else runs
 * the call: no ring timeout, and with Connect legacy ringing off (the backend default) the Chat SDK
 * hears nothing after `initiated`. So, for the call in `callStore`, this module:
 * - ends it as `unanswered` 45 s after it was placed;
 * - notes when one of the callee's devices prepares the session (`onParticipantConnected`), so
 *   the calling screen can say it is ringing;
 * - takes the callee joining the prepared session (`onParticipantJoined`) as the answer;
 * - reads the call's status every 3 s for a decline, busy or ring-out, which no event reports;
 * - closes it when the prepared session closes before anyone joined, and ends it as `unanswered`
 *   unless its status shows how it went;
 * - lets a cancel win over a late answer, and leaves the session when the call is dropped;
 * - publishes the `call/*` events the Chat SDK no longer reports (see `callEvents.ts`).
 *
 * Only 1:1 calls ring. Group calls keep the meeting message.
 */
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatUIKitCalls } from '../../CometChatUIKit/CometChatCalls';
import {
  callStore,
  isCallInProgress,
  type CallScreenOptions,
  type CallScreensOwner,
  type RingingSession,
} from './callStore';
import { toCall, type InitiatedCallData } from './toCall';
import { callSessionSettings } from './sessionSettings';
import { announceRingingCallEnded } from './callEndSync';
import { callEventForStatus, publishCallEvent, trackRingingSession } from './callEvents';

/** How long the caller rings before giving up, as the docs and Android's kit use. */
export const RING_TIMEOUT_MS = 45_000;
/** How often the caller reads the call's status while it rings. */
export const STATUS_POLL_MS = 3_000;
/** How long one status read may take before it counts as unread, so a stuck request can't stop the reads. */
export const STATUS_READ_TIMEOUT_MS = 10_000;
/** How long placing a call may take before it counts as failed, so a stuck request can't keep every call button off. */
export const PLACE_CALL_WAIT_MS = 15_000;

/** How long a new call waits at most for the last call's session to close. */
export const SESSION_CLOSE_WAIT_MS = 3_000;

/** Statuses after which nobody will answer. */
export const RING_OVER = new Set(['rejected', 'busy', 'cancelled', 'unanswered', 'ended']);

/** Where the call's status is read, and who is calling. */
export interface RingingCallContext {
  appId: string;
  region: string;
  /** The Calls SDK's custom `host` (from `UIKitSettings.callAppSettings`), if the app set one. */
  host?: string | null;
  /** The logged-in user, as the call's initiator. */
  sender: CometChat.User | null;
}

/** Where the call's status is read, from the kit's settings. */
export function ringingCallContext(
  settings:
    | { getAppId(): string; getRegion(): string; getCallAppSettings(): unknown }
    | null
    | undefined,
  sender: CometChat.User | null
): RingingCallContext {
  const callAppSettings = settings?.getCallAppSettings() as { host?: string } | undefined;
  return {
    appId: settings?.getAppId() ?? '',
    region: settings?.getRegion() ?? '',
    host: callAppSettings?.host,
    sender,
  };
}

interface RingingSDK {
  getActiveSession?(): RingingSession | null;
  initiateCall(
    receiver: string,
    options: Record<string, unknown>
  ): Promise<{ data?: (InitiatedCallData & { session?: RingingSession }) | null; error?: unknown }>;
  endCall(sessionId: string, status: string): Promise<{ error?: unknown } | undefined>;
  getUserAuthToken?(): string | null;
}

/** The Calls SDK, if it is one with the ringing methods (5.1 or later). */
function ringingSDK(): RingingSDK | null {
  const sdk = CometChatUIKitCalls as Partial<RingingSDK> | null | undefined;
  return sdk && typeof sdk.initiateCall === 'function' && typeof sdk.endCall === 'function'
    ? (sdk as RingingSDK)
    : null;
}

function kitError(code: string, message: string): CometChat.CometChatException {
  return { code, name: code, message, details: message } as unknown as CometChat.CometChatException;
}

/** `promise`'s value if it settles within `ms`, or `{ settled: false }` once that time is up. */
export async function settleWithin<T>(
  promise: Promise<T>,
  ms: number
): Promise<{ settled: true; value: T } | { settled: false }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<{ settled: false }>(resolve => {
    timer = setTimeout(() => {
      resolve({ settled: false });
    }, ms);
  });
  try {
    return await Promise.race([promise.then(value => ({ settled: true as const, value })), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The settings the prepared session is frozen with: `session.join()` takes none, so the app's
 * call settings resolve here, at ring time, the way every call's do (see `callSessionSettings`).
 */
export function ringingSessionSettings(
  type: 'audio' | 'video',
  callSettings: unknown,
  { isPeerCall = true }: { isPeerCall?: boolean } = {}
): Record<string, unknown> {
  return callSessionSettings(callSettings, { type, isPeerCall });
}

/**
 * The call's status, from an endpoint the Calls SDK has no method for, or null when it can't
 * be read this time.
 */
export async function readCallStatus(
  sessionId: string,
  context: RingingCallContext
): Promise<string | null> {
  const authToken = ringingSDK()?.getUserAuthToken?.();
  if (!authToken || typeof fetch !== 'function') return null;
  const base = context.host ?? `https://${context.appId}.call-${context.region}.cometchat.io/v3.0`;
  const abort = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => {
    abort?.abort();
  }, STATUS_READ_TIMEOUT_MS);
  try {
    const response = await fetch(`${base}/calls/${encodeURIComponent(sessionId)}`, {
      headers: { accept: 'application/json', appid: context.appId, authtoken: authToken },
      cache: 'no-store',
      signal: abort?.signal,
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: { status?: unknown }[] | { status?: unknown } };
    const record = Array.isArray(body.data) ? body.data[0] : body.data;
    return typeof record?.status === 'string' ? record.status : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface PlaceRingingCallOptions {
  receiver: CometChat.User;
  type: 'audio' | 'video';
  owner: string;
  screens: CallScreensOwner;
  screenOptions: CallScreenOptions;
  /** The settings the call screen will use, frozen into the prepared session. */
  callSettings?: unknown;
  context: RingingCallContext;
}

export type PlaceRingingCallResult =
  | { status: 'placed'; call: CometChat.Call }
  | { status: 'failed'; error: unknown }
  /** Nothing to report: a call was already in progress, or this one was dropped while placing. */
  | { status: 'skipped' };

/**
 * Resolves once the Calls SDK's live session has closed, or at once with none, and after
 * `limitMs` at most. A call placed or answered just after the last one ended would otherwise find
 * that one's session still closing, and the SDK would reuse or refuse it.
 */
export function waitForSessionClosed(limitMs = SESSION_CLOSE_WAIT_MS): Promise<void> {
  const sdk = CometChatUIKitCalls as Pick<RingingSDK, 'getActiveSession'> | null | undefined;
  const active = typeof sdk?.getActiveSession === 'function' ? sdk.getActiveSession() : null;
  if (!active || active.isSessionActive?.() === false) return Promise.resolve();
  return new Promise(resolve => {
    let off: () => void = () => undefined;
    const done = () => {
      clearTimeout(timer);
      off();
      resolve();
    };
    const timer = setTimeout(done, limitMs);
    off = active.addEventListener('onConnectionClosed', done);
  });
}

/** Place a ringing 1:1 call, and watch it until it is answered or over. */
export async function placeRingingCall(
  options: PlaceRingingCallOptions
): Promise<PlaceRingingCallResult> {
  const { receiver, type, owner, screens, screenOptions, context } = options;
  // A second click before the buttons re-render.
  if (isCallInProgress(callStore.getState())) return { status: 'skipped' };

  const sdk = ringingSDK();
  if (!sdk) {
    return {
      status: 'failed',
      error: kitError(
        'CALLS_SDK_UNAVAILABLE',
        'Ringing calls need @cometchat/calls-sdk-javascript 5.1 or later.'
      ),
    };
  }

  callStore.dispatch({ type: 'RINGING_CALL_PLACING', owner, screens, screenOptions });
  const placedAt = Date.now();
  await waitForSessionClosed();
  const waited = callStore.getState();
  if (waited.owner !== owner || waited.flow !== 'ringing' || waited.activeCall) {
    // Dropped while the last call's session closed: nothing was placed.
    return { status: 'skipped' };
  }

  type InitiateResult = Awaited<ReturnType<RingingSDK['initiateCall']>>;
  const request: Promise<InitiateResult> = Promise.resolve()
    .then(() =>
      sdk.initiateCall(receiver.getUid(), {
        type,
        receiverType: 'user',
        sessionSettings: ringingSessionSettings(type, options.callSettings),
      })
    )
    // initiateCall reports failures rather than throwing; this is for an SDK that doesn't.
    .catch((error: unknown) => ({ error }));
  // A request that never comes back doesn't keep every call button off: after a while it counts
  // as failed, and a call it places after all is cancelled, since nobody is calling any more.
  const placed = await settleWithin(request, PLACE_CALL_WAIT_MS);
  let result: InitiateResult;
  if (placed.settled) {
    result = placed.value;
  } else {
    result = { error: kitError('CALL_NOT_PLACED', 'The call could not be placed.') };
    void request.then(late => {
      if (!late.data) return;
      void sdk.endCall(late.data.sessionId, 'cancelled');
      void leaveSession(late.data.session ?? null, late.data.sessionId);
    });
  }

  const state = callStore.getState();
  const stillPlacing = state.owner === owner && state.flow === 'ringing' && !state.activeCall;
  const initiated = result.data;
  if (result.error || !initiated) {
    if (stillPlacing) callStore.dispatch({ type: 'CALL_RESET' });
    return {
      status: 'failed',
      error: result.error ?? kitError('CALL_NOT_PLACED', 'The call could not be placed.'),
    };
  }
  if (!stillPlacing) {
    // Dropped while the request was out, so the callee is ringing for nothing.
    void sdk.endCall(initiated.sessionId, 'cancelled');
    return { status: 'skipped' };
  }

  const session = initiated.session ?? null;
  const call = toCall(initiated, receiver, context.sender);
  trackRingingSession(initiated.sessionId);
  callStore.dispatch({
    type: 'OUTGOING_CALL_PLACED',
    call,
    owner,
    screens,
    screenOptions,
    flow: 'ringing',
    session,
  });
  watchRing(call, session, placedAt, context);
  return { status: 'placed', call };
}

/**
 * End the ringing call as `cancelled` or `unanswered`. The screen closes at once, so an answer that
 * lands meanwhile is ignored, and an error from the SDK goes to `onError`.
 */
export async function endRingingCall(
  status: 'cancelled' | 'unanswered',
  onError?: ((error: CometChat.CometChatException) => void) | null
): Promise<void> {
  const state = callStore.getState();
  if (state.flow !== 'ringing' || !state.showOutgoingCallScreen || !state.activeCall) return;
  const sessionId = state.activeCall.getSessionId();
  callStore.dispatch({ type: 'CALL_RESET' });

  const sdk = ringingSDK();
  if (!sdk) return;
  let error: unknown;
  try {
    error = (await sdk.endCall(sessionId, status))?.error;
  } catch (thrown) {
    error = thrown;
  }
  if (error) onError?.(error as CometChat.CometChatException);
}

/** Cancel the call placed from the call buttons. */
export function cancelCall(
  onError?: ((error: CometChat.CometChatException) => void) | null
): Promise<void> {
  return endRingingCall('cancelled', onError);
}

/** Stops watching the ring in progress, if any. One ring is watched at a time. */
let stopWatchingRing: (() => void) | null = null;

function watchRing(
  call: CometChat.Call,
  session: RingingSession | null,
  placedAt: number,
  context: RingingCallContext
): void {
  const sessionId = call.getSessionId();
  stopWatchingRing?.();
  const cleanups: (() => void)[] = [];
  let watching = true;
  const stop = () => {
    if (!watching) return;
    watching = false;
    cleanups.forEach(cleanup => {
      cleanup();
    });
    if (stopWatchingRing === stop) stopWatchingRing = null;
  };
  stopWatchingRing = stop;

  const ringing = () => {
    const state = callStore.getState();
    return (
      state.flow === 'ringing' &&
      state.showOutgoingCallScreen &&
      state.activeCall?.getSessionId() === sessionId
    );
  };
  const answered = () => {
    if (!ringing()) return;
    publishCallEvent('call/accepted', call, 'ongoing');
    callStore.dispatch({ type: 'OUTGOING_CALL_ACCEPTED', sessionId });
  };
  const over = () => {
    if (ringing()) callStore.dispatch({ type: 'CALL_RESET' });
  };
  // A callee's device that leaves its prepared session (on a logout, say) closes the room: the
  // Calls SDK ends a 1:1 room when anyone leaves it. Nobody ended the call, so unless its status
  // shows how it went, it ends as `unanswered`: the callee's other devices stop ringing, and both
  // chats record it.
  const roomClosed = () => {
    if (!ringing()) return;
    callStore.dispatch({ type: 'CALL_RESET' });
    void readCallStatus(sessionId, context)
      .then(status => {
        if (status === 'ongoing' || (status && RING_OVER.has(status))) return;
        return ringingSDK()?.endCall(sessionId, 'unanswered');
      })
      .catch(() => undefined);
  };
  // The Calls SDK raises this for a remote that prepares the session, which on a 1:1 call is
  // one of the callee's devices starting to ring.
  const calleeRinging = (participant?: unknown) => {
    const uid = (participant as { uid?: unknown } | undefined)?.uid;
    if (typeof uid === 'string' && uid !== call.getReceiverId()) return;
    if (ringing()) callStore.dispatch({ type: 'OUTGOING_CALL_RINGING', sessionId });
  };

  // However the ring ends, the store says so: answered, or dropped (cancelled, declined, timed out,
  // reset by an event). A dropped call's prepared session is left; an answered one is joined.
  cleanups.push(
    callStore.subscribe(() => {
      if (ringing()) return;
      stop();
      const state = callStore.getState();
      if (state.flow === 'ringing' && state.showOngoingCall && state.callSessionId === sessionId) {
        watchAnsweredCall(call, session);
      } else {
        void leaveSession(session, sessionId);
        // Declined, busy, cancelled or rung out: the lists fetch how it went.
        announceRingingCallEnded(call);
      }
    })
  );

  const timeout = setTimeout(
    () => {
      if (ringing()) void endRingingCall('unanswered');
    },
    Math.max(0, RING_TIMEOUT_MS - (Date.now() - placedAt))
  );
  cleanups.push(() => {
    clearTimeout(timeout);
  });

  if (session) {
    cleanups.push(session.addEventListener('onParticipantConnected', calleeRinging));
    cleanups.push(session.addEventListener('onParticipantJoined', answered));
    cleanups.push(session.addEventListener('onConnectionClosed', roomClosed));
  }

  // One read at a time: on a slow network a tick skips while the last read is still out.
  let reading = false;
  const poll = setInterval(() => {
    if (reading) return;
    reading = true;
    void readCallStatus(sessionId, context)
      .then(status => {
        if (status === 'ongoing') answered();
        else if (status && RING_OVER.has(status)) {
          // A decline or busy reply, which no event reports.
          const type = callEventForStatus(status);
          if (type && ringing()) publishCallEvent(type, call, status);
          over();
        }
      })
      .finally(() => {
        reading = false;
      });
  }, STATUS_POLL_MS);
  cleanups.push(() => {
    clearInterval(poll);
  });
}

/** Whether the answered ringing-flow call `sessionId` is the one on the call screen. */
export function isAnsweredCallOnScreen(sessionId: string): boolean {
  const state = callStore.getState();
  return state.flow === 'ringing' && state.showOngoingCall && state.callSessionId === sessionId;
}

/**
 * Leave the answered call's session once the store drops it without the session having ended, so
 * a screen that unmounts (or a reset from an event) doesn't leave the user in the room. Done here
 * rather than in the screen, which React may unmount and mount again in development.
 *
 * Returns a function that ends the call here with the status it ended with, for an end the kit
 * found out about itself (see `incomingRingingCall.ts`), which publishes that status's event.
 */
export function watchAnsweredCall(
  call: CometChat.Call,
  session: RingingSession | null
): (status: string) => void {
  const sessionId = call.getSessionId();
  let endedAs = 'ended';
  const unsubscribe = callStore.subscribe(() => {
    if (isAnsweredCallOnScreen(sessionId)) return;
    unsubscribe();
    void leaveSession(session, sessionId);
    // Whoever hung up: the kit can't tell a hang-up here from one by the other person.
    publishCallEvent(callEventForStatus(endedAs) ?? 'call/ended', call, endedAs);
    announceRingingCallEnded(call);
  });
  return status => {
    if (!isAnsweredCallOnScreen(sessionId)) return;
    endedAs = status;
    callStore.dispatch({ type: 'CALL_RESET' });
  };
}

/**
 * Leave `session` if it is still the call `sessionId`'s. The Calls SDK has one session object,
 * which describes whatever session is live now, so a handle kept from an earlier call may be
 * another call's by the time it is left.
 */
export async function leaveSession(
  session: RingingSession | null,
  sessionId: string
): Promise<void> {
  if (!session || session.isSessionActive?.() === false) return;
  if (typeof session.sessionId === 'string' && session.sessionId !== sessionId) return;
  try {
    await session.leave();
  } catch {
    // Already gone.
  }
}
