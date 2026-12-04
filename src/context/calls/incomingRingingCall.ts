/**
 * The callee's side of the Calls SDK 5.1 ringing flow.
 *
 * An incoming call still arrives through the Chat SDK's `CallListener`: on the web nothing else
 * reports it. Only a call placed on the ringing flow (see `isRingingFlowCall`) comes here; one
 * placed on today's flow is answered as today. From there, for the call ringing on this device,
 * this module:
 * - ignores the user's own call, a call it already rings, and an `initiated` older than the ring
 *   time, which can arrive late after a reconnect;
 * - answers a 1:1 call that arrives while a call rings or runs here with `busy`, and never shows
 *   it; a group call then gets nothing;
 * - stops ringing for a 1:1 call when its caller places a new one, and rings for that;
 * - prepares the call's session while it rings, with the settings fixed now (the session's
 *   `join()` takes none);
 * - reads the call's status every 3 s, and stops ringing when the caller gave up, the call was
 *   declined elsewhere or is over, a 1:1 call was answered elsewhere (a group call is `ongoing`
 *   once anyone joins), or when the prepared session closes;
 * - stops ringing after 60 s;
 * - on an answer, reads the status once more (a cancel shows only there) and, if the call still
 *   rings, moves it onto `callStore`, whose screens join the prepared session; a 1:1 call then
 *   ends here if the caller doesn't join, as when the answer crossed the caller's cancel;
 * - on a decline, ends the call as `rejected` (a group call is only left: nothing is sent);
 * - tells the user's other tabs when it answers, declines or answers `busy`, and stops ringing
 *   when another tab does (see `ringTabSync.ts`);
 * - publishes the `call/*` events the Chat SDK no longer reports (see `callEvents.ts`).
 */
import { useSyncExternalStore } from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatUIKitCalls } from '../../CometChatUIKit/CometChatCalls';
import {
  callStore,
  isCallInProgress,
  type CallScreenOptions,
  type CallScreensOwner,
  type RingingSession,
} from './callStore';
import {
  RING_OVER,
  STATUS_POLL_MS,
  isAnsweredCallOnScreen,
  leaveSession,
  readCallStatus,
  ringingSessionSettings,
  settleWithin,
  waitForSessionClosed,
  watchAnsweredCall,
  type RingingCallContext,
} from './ringingCall';
import { announceRingingCallEnded } from './callEndSync';
import {
  callEventForStatus,
  isRingingSession,
  publishCallEvent,
  trackRingingSession,
} from './callEvents';
import {
  listenToOtherTabs,
  onOtherTabRingEnded,
  tellOtherTabs,
  type RingEndedMessage,
  type RingTabOutcome,
} from './ringTabSync';

/** How long the callee rings at most, as the ringing docs say. */
export const CALLEE_RING_TIMEOUT_MS = 60_000;

/** Why a ring ended. */
export type IncomingRingEnd =
  /** Answered here: the call is on `callStore` now. */
  | 'answered'
  /** Answered here by an app's own `onAccept`, which takes the prepared session over. */
  | 'handed-over'
  | 'declined'
  /** The caller gave up, or the call was declined on another device. */
  | 'over'
  /** Answered on another device. */
  | 'answered-elsewhere'
  | 'timed-out'
  /** The prepared session closed. */
  | 'closed'
  /** Nobody is left to answer it here: the card went away, or the user logged out. */
  | 'dismissed';

/** The call ringing on this device. */
export interface IncomingRing {
  call: CometChat.Call;
  sessionId: string;
  isGroup: boolean;
}

interface CalleeSDK {
  connect(sessionId: string, settings: Record<string, unknown>): Promise<RingingSession>;
  endCall(sessionId: string, status: string): Promise<{ error?: unknown } | undefined>;
  getActiveSession?(): RingingSession | null;
}

/** The Calls SDK, if it is one with the callee's ringing methods (5.1 or later). */
function calleeSDK(): CalleeSDK | null {
  const sdk = CometChatUIKitCalls as Partial<CalleeSDK> | null | undefined;
  return sdk && typeof sdk.connect === 'function' && typeof sdk.endCall === 'function'
    ? (sdk as CalleeSDK)
    : null;
}

/** Whether the Calls SDK can ring on the callee's side. */
export function canRingIncomingCalls(): boolean {
  return calleeSDK() !== null;
}

/** The flow a ringing-flow caller's call is stamped with, in the call's own data. */
const RINGING_FLOW_STAMP = 'v2';

/** The `ringingFlow` of the call entity in a call message's data, if it has one. */
function stampIn(data: unknown): unknown {
  const entity = (
    data as { entities?: { on?: { entity?: { data?: { ringingFlow?: unknown } } } } } | null | undefined
  )?.entities?.on?.entity;
  return entity?.data?.ringingFlow;
}

/**
 * Whether `call` was placed on the ringing flow. The backend stamps such a call `ringingFlow: v2`
 * in its data, which reaches the callee on the call message's call entity; a call placed on
 * today's flow carries no stamp, and is answered with today's `acceptCall`/`rejectCall`.
 */
export function isRingingFlowCall(call: CometChat.Call): boolean {
  const fromData = stampIn((call as { getData?: () => unknown }).getData?.());
  if (fromData !== undefined) return fromData === RINGING_FLOW_STAMP;
  const raw = (call as { getRawMessage?: () => unknown }).getRawMessage?.() as
    | { data?: unknown }
    | null
    | undefined;
  return stampIn(raw?.data) === RINGING_FLOW_STAMP;
}

interface RingState {
  ring: IncomingRing;
  /** Who it rings for, and in which app: what the other tabs are told. */
  uid: string;
  appId: string;
  /** Where its status is read. */
  context: RingingCallContext;
  /** The prepare started for it; resolves null if it failed. */
  prepared: Promise<RingingSession | null>;
  /** Resolves once the prepared session is left, after a ring that ended unanswered here. */
  left: Promise<void>;
  /** The status read in flight, which the next tick and an answer share instead of reading again. */
  reading: Promise<boolean> | null;
  stop: () => void;
}

let current: RingState | null = null;
/**
 * The call answered here while its prepare settles: it no longer rings, and isn't on `callStore`
 * yet, but this device is busy with it.
 */
let answering: string | null = null;
const subscribers = new Set<() => void>();
const endListeners = new Set<(ring: IncomingRing, reason: IncomingRingEnd) => void>();

function notify() {
  subscribers.forEach(subscriber => {
    subscriber();
  });
}

/** Calls another tab answered or declined, which this tab must not ring for if they arrive late. */
const endedInOtherTabs = new Map<string, { uid: string; at: number }>();

function endedInAnotherTab(sessionId: string, uid: string | undefined): boolean {
  const now = Date.now();
  for (const [id, entry] of endedInOtherTabs) {
    if (now - entry.at >= CALLEE_RING_TIMEOUT_MS) endedInOtherTabs.delete(id);
  }
  return endedInOtherTabs.get(sessionId)?.uid === (uid ?? '');
}

/** Another tab answered, declined or answered busy: stop ringing here too. */
function heardFromOtherTab(message: RingEndedMessage): void {
  endedInOtherTabs.set(message.sessionId, { uid: message.uid, at: Date.now() });
  const state = current;
  if (state?.ring.sessionId !== message.sessionId || state.uid !== message.uid) return;
  if (message.outcome === 'answered') {
    publishCallEvent('call/accepted', state.ring.call, 'ongoing');
    endRing(state, 'answered-elsewhere');
  } else if (message.outcome === 'dismissed') {
    // A group ring let go of in another tab: it stops here too, as it did there, but the call
    // isn't over, so nothing is published and nothing is fetched.
    endRing(state, 'dismissed');
  } else {
    publishCallEvent('call/rejected', state.ring.call, message.outcome === 'busy' ? 'busy' : 'rejected');
    endRing(state, 'over');
  }
}

onOtherTabRingEnded(heardFromOtherTab);

function tell(state: RingState, outcome: RingTabOutcome): void {
  tellOtherTabs(state.appId, { sessionId: state.ring.sessionId, uid: state.uid, outcome });
}

export const incomingRingStore = {
  getState: (): IncomingRing | null => current?.ring ?? null,
  subscribe: (subscriber: () => void): (() => void) => {
    subscribers.add(subscriber);
    return () => {
      subscribers.delete(subscriber);
    };
  },
};

/** The call ringing on this device, re-rendering when it changes. */
export function useIncomingRing(): IncomingRing | null {
  return useSyncExternalStore(
    incomingRingStore.subscribe,
    incomingRingStore.getState,
    incomingRingStore.getState
  );
}

/** Hear every ring that ends, and why (to stop the ring tone, say). */
export function onIncomingRingEnded(
  listener: (ring: IncomingRing, reason: IncomingRingEnd) => void
): () => void {
  endListeners.add(listener);
  return () => {
    endListeners.delete(listener);
  };
}

/** When the call was placed, in seconds, or 0 if the call doesn't say. */
function placedAt(call: CometChat.Call): number {
  return call.getInitiatedAt() || call.getSentAt() || 0;
}

/**
 * Whether a call is ringing or running on this device: one the kit knows, or one the Calls SDK
 * joined some other way, such as a group call from its message. A ringing-flow call's own session
 * doesn't count: it is still closing for a moment after the call ended, and a call placed again at
 * once would be answered busy.
 */
function busyHere(): boolean {
  if (current !== null || answering !== null || isCallInProgress(callStore.getState())) return true;
  const active = calleeSDK()?.getActiveSession?.();
  return !!active && active.isSessionActive?.() !== false && !isRingingSession(active.sessionId);
}

/** Whether `sessionId` is the call ringing or running here already. */
function knownHere(sessionId: string): boolean {
  if (current?.ring.sessionId === sessionId || answering === sessionId) return true;
  const placed = callStore.getState();
  return (
    isCallInProgress(placed) &&
    (placed.callSessionId === sessionId || placed.activeCall?.getSessionId() === sessionId)
  );
}

export interface ReceiveIncomingCallOptions {
  loggedInUid: string | undefined;
  /** The app's settings for this call (`callSettingsBuilder(call)`), fixed into the prepare. */
  callSettings?: unknown;
  context: RingingCallContext;
  /** A call on today's flow rings or runs here, which this module doesn't know of. */
  busy?: boolean;
}

export type ReceiveIncomingCallResult =
  | 'ringing'
  /** Answered `busy` (1:1), or dropped (group), because a call rings or runs here. */
  | 'busy'
  | 'ignored';

/** Take an incoming call from the Chat SDK's `CallListener`, and ring for it if it should. */
export function receiveIncomingCall(
  call: CometChat.Call,
  options: ReceiveIncomingCallOptions
): ReceiveIncomingCallResult {
  const sdk = calleeSDK();
  const sessionId = call.getSessionId();
  if (!sdk || !sessionId) return 'ignored';
  // The Chat SDK reports the caller's own 1:1 call to them as incoming too.
  if (options.loggedInUid && call.getSender().getUid() === options.loggedInUid) return 'ignored';
  // The same call again, as another listener or a reconnect delivers it.
  if (knownHere(sessionId)) return 'ignored';
  const at = placedAt(call);
  if (at > 0 && Date.now() / 1000 - at > CALLEE_RING_TIMEOUT_MS / 1000) return 'ignored';
  const { appId } = options.context;
  listenToOtherTabs(appId);
  // Answered or declined in another tab before it reached this one.
  if (endedInAnotherTab(sessionId, options.loggedInUid)) return 'ignored';

  const isGroup = call.getReceiverType() === CometChat.RECEIVER_TYPE.GROUP;
  if (current && replacesRing(current, call, isGroup)) endReplacedRing(current);
  if (options.busy || busyHere()) {
    if (!isGroup) {
      void sdk.endCall(sessionId, 'busy').catch(() => undefined);
      // The user's other tabs may be ringing for it.
      tellOtherTabs(appId, { sessionId, uid: options.loggedInUid ?? '', outcome: 'busy' });
      // The lists fetch how it went, as after a decline.
      announceRingingCallEnded(call);
    }
    return 'busy';
  }

  startRing({ call, sessionId, isGroup }, sdk, options);
  return 'ringing';
}

/** Whether `call` is a newer 1:1 call from the caller whose 1:1 call rings here, who gave up on it. */
function replacesRing(state: RingState, call: CometChat.Call, isGroup: boolean): boolean {
  const { ring } = state;
  if (isGroup || ring.isGroup || ring.sessionId === call.getSessionId()) return false;
  if (ring.call.getSender().getUid() !== call.getSender().getUid()) return false;
  // An `initiated` for an older call, delivered late, replaces nothing.
  return placedAt(call) >= placedAt(ring.call);
}

/** Stop ringing for a call its caller replaced, and publish how it ended once its status says. */
function endReplacedRing(state: RingState) {
  endRing(state, 'over');
  void readCallStatus(state.ring.sessionId, state.context).then(
    status => {
      if (!status) return;
      const type = callEventForStatus(status);
      if (type) publishCallEvent(type, state.ring.call, status);
    },
    () => undefined
  );
}

function startRing(ring: IncomingRing, sdk: CalleeSDK, options: ReceiveIncomingCallOptions) {
  const cleanups: (() => void)[] = [];
  const state: RingState = {
    ring,
    uid: options.loggedInUid ?? '',
    appId: options.context.appId,
    context: options.context,
    prepared: Promise.resolve(null),
    left: Promise.resolve(),
    reading: null,
    stop: () => {
      cleanups.forEach(cleanup => {
        cleanup();
      });
      cleanups.length = 0;
    },
  };
  const ringing = () => current === state;

  const type = ring.call.getType() === CometChat.CALL_TYPE.AUDIO ? 'audio' : 'video';
  const settings = ringingSessionSettings(type, options.callSettings, { isPeerCall: !ring.isGroup });
  // A prepare now would find the last call's session still closing.
  state.prepared = waitForSessionClosed()
    .then(() => (ringing() ? sdk.connect(ring.sessionId, settings) : null))
    .then(
      session => {
        if (session && ringing()) {
          cleanups.push(
            session.addEventListener('onConnectionClosed', () => {
              endRing(state, 'closed');
            })
          );
        }
        return session;
      },
      () => null
    );

  const timeout = setTimeout(() => {
    endRing(state, 'timed-out');
  }, CALLEE_RING_TIMEOUT_MS);
  cleanups.push(() => {
    clearTimeout(timeout);
  });

  const poll = setInterval(() => {
    void endIfOver(state);
  }, STATUS_POLL_MS);
  cleanups.push(() => {
    clearInterval(poll);
  });

  trackRingingSession(ring.sessionId);
  current = state;
  notify();
}

/**
 * Stop ringing. The prepared session is left, unless the call was answered: here (the call store
 * owns it now, or the app's `onAccept` does) or elsewhere, where the backend closes it, and
 * leaving could end the call for the others.
 */
function endRing(state: RingState, reason: IncomingRingEnd): boolean {
  if (current !== state) return false;
  state.stop();
  current = null;
  notify();
  endListeners.forEach(listener => {
    listener(state.ring, reason);
  });
  if (reason !== 'answered' && reason !== 'handed-over' && reason !== 'answered-elsewhere') {
    state.left = state.prepared.then(session => leaveSession(session, state.ring.sessionId));
  }
  if (reason === 'over' || reason === 'declined' || reason === 'closed' || reason === 'timed-out') {
    // The lists fetch how it went.
    announceRingingCallEnded(state.ring.call);
  }
  return true;
}

/**
 * Read the call's status, and stop ringing if the caller gave up, the call was declined elsewhere
 * or is over, or a 1:1 call was answered elsewhere. Resolves whether it stopped the ring. A read
 * already in flight is shared, so a slow network doesn't stack reads up.
 */
function endIfOver(state: RingState): Promise<boolean> {
  state.reading ??= readAndEndIfOver(state).finally(() => {
    state.reading = null;
  });
  return state.reading;
}

async function readAndEndIfOver(state: RingState): Promise<boolean> {
  const { ring } = state;
  const status = await readCallStatus(ring.sessionId, state.context);
  if (!status || current !== state) return false;
  // A group call is `ongoing` once any member joins, which says nothing about this user: it rings
  // on until it times out, is declined here, or the call is over.
  const answeredElsewhere = status === 'ongoing' && !ring.isGroup;
  if (!answeredElsewhere && !RING_OVER.has(status)) return false;
  const type = callEventForStatus(status);
  if (type) publishCallEvent(type, ring.call, status);
  return endRing(state, answeredElsewhere ? 'answered-elsewhere' : 'over');
}

/** How long an answer waits for the call's status before it joins anyway. */
export const ANSWER_STATUS_WAIT_MS = 2_000;
/**
 * How long an answer waits for the session prepared while the call rang. It is normally ready
 * long before; one that never settles doesn't hold the answer up, and the call is joined directly.
 */
export const ANSWER_PREPARE_WAIT_MS = 10_000;

/**
 * A prepared session that landed after the answer stopped waiting for it: left once the call is
 * over. Until then the call screen's direct join, refused while it is prepared, joins it instead.
 */
function leaveWhenOver(session: RingingSession | null, sessionId: string): void {
  if (!session) return;
  const over = () => {
    const state = callStore.getState();
    return !(isCallInProgress(state) && state.callSessionId === sessionId);
  };
  if (over()) {
    void leaveSession(session, sessionId);
    return;
  }
  const unsubscribe = callStore.subscribe(() => {
    if (!over()) return;
    unsubscribe();
    void leaveSession(session, sessionId);
  });
}

/** The ringing call with this session, if it rings here. */
function ringFor(sessionId?: string): RingState | null {
  if (!current) return null;
  return sessionId === undefined || current.ring.sessionId === sessionId ? current : null;
}

export interface AnswerIncomingCallOptions {
  owner: string;
  screens: CallScreensOwner;
  screenOptions: CallScreenOptions;
}

/**
 * Answer the ringing call: it moves onto `callStore`, whose screens join the session prepared
 * while it rang (or, if the prepare failed, join it directly). Resolves with the call, or null if
 * nothing rings.
 */
export async function answerIncomingCall(
  options: AnswerIncomingCallOptions
): Promise<CometChat.Call | null> {
  const state = ringFor();
  if (!state) return null;
  // The callee hears of a cancel only from the status read, so a call the caller gave up on a
  // moment ago still rings here. A read that doesn't come back in time doesn't hold the answer up.
  let wait: ReturnType<typeof setTimeout> | undefined;
  const over = await Promise.race([
    endIfOver(state),
    new Promise<false>(resolve => {
      wait = setTimeout(() => {
        resolve(false);
      }, ANSWER_STATUS_WAIT_MS);
    }),
  ]);
  clearTimeout(wait);
  // Over, or the ring ended some other way (another tab, a second click) while the status was read.
  if (over || !endRing(state, 'answered')) return null;
  tell(state, 'answered');
  const { call } = state.ring;
  answering = state.ring.sessionId;
  let session: RingingSession | null = null;
  try {
    const prepared = await settleWithin(state.prepared, ANSWER_PREPARE_WAIT_MS);
    if (prepared.settled) {
      session = prepared.value;
    } else {
      // The prepare never settled: the call is joined directly, as when the prepare fails.
      const { sessionId } = state.ring;
      void state.prepared.then(late => {
        leaveWhenOver(late, sessionId);
      });
    }
  } finally {
    answering = null;
  }
  callStore.dispatch({
    type: 'INCOMING_CALL_ANSWERED',
    call,
    owner: options.owner,
    screens: options.screens,
    screenOptions: options.screenOptions,
    session,
  });
  const endHere = watchAnsweredCall(call, session);
  if (!state.ring.isGroup) waitForCaller(call.getSessionId(), state.context, endHere);
  return call;
}

/** How long the callee waits, once it answered a 1:1 call, for the caller to join it. */
export const CALLER_JOIN_WAIT_MS = 15_000;

/**
 * After a 1:1 answer, end the call here if the caller hasn't joined within `CALLER_JOIN_WAIT_MS`,
 * or sooner once its status shows it over. An answer that crosses the caller's cancel would
 * otherwise join an empty room that nobody ends (the backend then reports the call `ongoing`).
 */
function waitForCaller(
  sessionId: string,
  context: RingingCallContext,
  endHere: (status: string) => void
): void {
  const sdk = CometChatUIKitCalls as {
    addEventListener?: (event: string, listener: () => void) => () => void;
  } | null;
  // Without the SDK's events, the caller's join can't be seen.
  if (typeof sdk?.addEventListener !== 'function') return;
  const cleanups: (() => void)[] = [];
  let waiting = true;
  const stop = () => {
    if (!waiting) return;
    waiting = false;
    cleanups.forEach(cleanup => {
      cleanup();
    });
  };
  const giveUp = (status: string) => {
    if (!waiting) return;
    stop();
    endHere(status);
  };

  // On a 1:1 call the only other person who can join is the caller.
  cleanups.push(sdk.addEventListener('onParticipantJoined', stop));
  cleanups.push(
    callStore.subscribe(() => {
      if (!isAnsweredCallOnScreen(sessionId)) stop();
    })
  );
  const deadline = setTimeout(() => {
    giveUp('ended');
  }, CALLER_JOIN_WAIT_MS);
  cleanups.push(() => {
    clearTimeout(deadline);
  });
  // One read at a time, as while it rang.
  let reading = false;
  const poll = setInterval(() => {
    if (reading) return;
    reading = true;
    void readCallStatus(sessionId, context)
      .then(status => {
        if (status && RING_OVER.has(status)) giveUp(status);
      })
      .finally(() => {
        reading = false;
      });
  }, STATUS_POLL_MS);
  cleanups.push(() => {
    clearInterval(poll);
  });
}

/**
 * The app answers with its own `onAccept`: the ring stops, and the prepared session stays for the
 * app to join (`CometChatUIKitCalls.getActiveSession().join(container)`).
 */
export function handOverIncomingCall(): void {
  const state = ringFor();
  if (state && endRing(state, 'handed-over')) tell(state, 'answered');
}

/**
 * Decline the ringing call: a 1:1 call ends as `rejected`, which also tears the prepared session
 * down. A group call is only left, and nothing is sent: the others may still answer. Resolves
 * with the SDK's error, if any.
 */
export async function declineIncomingCall(): Promise<unknown> {
  const state = ringFor();
  if (!state) return null;
  const { sessionId, isGroup } = state.ring;
  // The user's other tabs stop ringing too. A group call goes on for its other members.
  tell(state, isGroup ? 'dismissed' : 'declined');
  if (isGroup) {
    endRing(state, 'dismissed');
    return null;
  }
  endRing(state, 'declined');
  const sdk = calleeSDK();
  if (!sdk) return null;
  try {
    return (await sdk.endCall(sessionId, 'rejected'))?.error ?? null;
  } catch (error) {
    return error;
  }
}

/**
 * Stop ringing here and leave the prepared session, without ending the call as anything: the app
 * declined the call itself, nobody is left to answer it, or the Chat SDK reported a cancel. With
 * `sessionId`, only if that call is the one ringing. Leaving a 1:1 call's prepared session closes
 * its room (the Calls SDK ends a 1:1 room when anyone leaves it), so the call ends for the caller
 * too: this kit's caller ends it as `unanswered`, unless its status already shows how it went.
 */
export function dismissIncomingRing(
  reason: Extract<IncomingRingEnd, 'over' | 'dismissed' | 'declined'> = 'dismissed',
  sessionId?: string
): void {
  const state = ringFor(sessionId);
  if (!state || !endRing(state, reason)) return;
  // The app declined it: the user's other tabs stop ringing too.
  if (reason === 'declined') tell(state, state.ring.isGroup ? 'dismissed' : 'declined');
}

/**
 * Stop the ring for a logout: nobody is left to answer it here. Nothing declines the call, but
 * leaving a 1:1 call's prepared session closes its room, so the call ends for the caller and the
 * user's other devices too (this kit's caller ends it as `unanswered`). Resolves once the prepared
 * session is left.
 */
export function endIncomingRingForLogout(): Promise<void> {
  const state = ringFor();
  if (!state) return Promise.resolve();
  endRing(state, 'dismissed');
  return state.left;
}
