/**
 * The call placed from this tab, shared by every call button.
 *
 * Each `CometChatCallButtons` used to keep its own copy, so a call died with the button that placed
 * it (switching chats removed the calling screen while the call kept ringing), and the other
 * buttons didn't know a call was in progress. Keeping the call here fixes both, and gives the Calls
 * SDK 5.1 ringing flow one place for what belongs to the call rather than to a button.
 *
 * Whether an incoming call is ringing is not kept here: each button still tracks that itself, as
 * before, so a button that mounts later never inherits a stale flag.
 */
import { useSyncExternalStore } from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import type { CometChatCallButtonsState } from '../../components/CometChatCallButtons/useCometChatCallButtons';

/**
 * Who draws the call screens.
 * - `host`: `CometChatProvider`, so they stay up when the button that placed the call unmounts.
 * - `owner`: whoever placed the call, as before. Used without `CometChatProvider`, and by apps that
 *   draw their own screens from `useCometChatCallButtons`.
 */
export type CallScreensOwner = 'host' | 'owner';

/** What the placing component gave its call screens. The host uses these when it draws them. */
export interface CallScreenOptions {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the Calls SDK's settings are untyped
  callSettings?: any;
  onError?: ((error: CometChat.CometChatException) => void) | null;
  onCallEnded?: () => void;
}

/**
 * How the call runs.
 * - `ringing`: a 1:1 call on the Calls SDK 5.1 ringing flow (see `ringingCall.ts`).
 * - `legacy`: a group call, which sends the meeting message and joins its session directly.
 */
export type CallFlow = 'legacy' | 'ringing';

/**
 * The Calls SDK's `CallSession`, as far as the kit uses it. Typed here because the Calls SDK is an
 * optional peer, so the kit's types can't name its own.
 */
export interface RingingSession {
  join(container: HTMLElement): Promise<{ error?: unknown } | undefined>;
  leave(): Promise<void>;
  addEventListener(event: string, listener: (...args: unknown[]) => void): () => void;
  /** Whether a prepare, join or call is live. */
  isSessionActive?(): boolean;
  /** The session it describes now: the SDK keeps one object, for whichever session is live. */
  readonly sessionId?: string | null;
}

/** The placed call. `callButtonsDisabled` is left out: a button works it out from this. */
export type PlacedCall = Omit<CometChatCallButtonsState, 'callButtonsDisabled'> & {
  /** The hook instance that placed the call, or `''` with no call. */
  owner: string;
  screens: CallScreensOwner;
  screenOptions: CallScreenOptions;
  flow: CallFlow;
  /** The ringing flow's prepared session, which the caller joins once the call is answered. */
  session: RingingSession | null;
  /** On the ringing flow, whether one of the callee's devices is ringing for the outgoing call. */
  calleeRinging: boolean;
};

export type CallStoreAction =
  | {
      // The ringing flow's request is out: no screen yet, but every button is disabled, so a
      // second click can't place a second call.
      type: 'RINGING_CALL_PLACING';
      owner: string;
      screens: CallScreensOwner;
      screenOptions: CallScreenOptions;
    }
  | {
      type: 'OUTGOING_CALL_PLACED';
      call: CometChat.Call;
      owner: string;
      screens: CallScreensOwner;
      screenOptions: CallScreenOptions;
      flow?: CallFlow;
      session?: RingingSession | null;
    }
  | {
      type: 'GROUP_CALL_STARTED';
      sessionId: string;
      isGroupAudioCall: boolean;
      owner: string;
      screens: CallScreensOwner;
      screenOptions: CallScreenOptions;
    }
  | {
      // The ringing flow's callee answered: the screens join the session prepared while it rang,
      // or, without one, join the call directly.
      type: 'INCOMING_CALL_ANSWERED';
      call: CometChat.Call;
      owner: string;
      screens: CallScreensOwner;
      screenOptions: CallScreenOptions;
      session: RingingSession | null;
    }
  | { type: 'OUTGOING_CALL_RINGING'; sessionId: string }
  | { type: 'OUTGOING_CALL_ACCEPTED'; sessionId: string }
  | { type: 'CALL_RESET' };

export const noPlacedCall: PlacedCall = {
  activeCall: null,
  showOutgoingCallScreen: false,
  showOngoingCall: false,
  callSessionId: '',
  isDirectCalling: false,
  isGroupAudioCall: false,
  owner: '',
  screens: 'owner',
  screenOptions: {},
  flow: 'legacy',
  session: null,
  calleeRinging: false,
};

export function callStoreReducer(state: PlacedCall, action: CallStoreAction): PlacedCall {
  switch (action.type) {
    case 'RINGING_CALL_PLACING':
      return {
        ...noPlacedCall,
        owner: action.owner,
        screens: action.screens,
        screenOptions: action.screenOptions,
        flow: 'ringing',
      };

    case 'OUTGOING_CALL_PLACED':
      return {
        ...noPlacedCall,
        activeCall: action.call,
        showOutgoingCallScreen: true,
        owner: action.owner,
        screens: action.screens,
        screenOptions: action.screenOptions,
        flow: action.flow ?? 'legacy',
        session: action.session ?? null,
      };

    case 'GROUP_CALL_STARTED':
      return {
        ...noPlacedCall,
        showOngoingCall: true,
        callSessionId: action.sessionId,
        isDirectCalling: true,
        isGroupAudioCall: action.isGroupAudioCall,
        owner: action.owner,
        screens: action.screens,
        screenOptions: action.screenOptions,
      };

    case 'INCOMING_CALL_ANSWERED':
      return {
        ...noPlacedCall,
        activeCall: action.call,
        showOngoingCall: true,
        callSessionId: action.call.getSessionId(),
        owner: action.owner,
        screens: action.screens,
        screenOptions: action.screenOptions,
        flow: 'ringing',
        session: action.session,
      };

    case 'OUTGOING_CALL_RINGING':
      if (
        !state.showOutgoingCallScreen ||
        state.calleeRinging ||
        state.activeCall?.getSessionId() !== action.sessionId
      ) {
        return state;
      }
      return { ...state, calleeRinging: true };

    case 'OUTGOING_CALL_ACCEPTED':
      // Every mounted button hears the acceptance, so only the first one changes anything.
      if (!state.showOutgoingCallScreen) return state;
      return {
        ...state,
        showOutgoingCallScreen: false,
        showOngoingCall: true,
        callSessionId: action.sessionId,
        isDirectCalling: false,
        isGroupAudioCall: false,
      };

    case 'CALL_RESET':
      return state.owner === '' ? state : noPlacedCall;

    default:
      return state;
  }
}

let current: PlacedCall = noPlacedCall;
const subscribers = new Set<() => void>();

export const callStore = {
  getState: (): PlacedCall => current,

  dispatch: (action: CallStoreAction): void => {
    const next = callStoreReducer(current, action);
    if (next === current) return;
    current = next;
    subscribers.forEach(notify => {
      notify();
    });
  },

  subscribe: (notify: () => void): (() => void) => {
    subscribers.add(notify);
    return () => {
      subscribers.delete(notify);
    };
  },
};

/** The placed call, re-rendering when it changes. */
export function usePlacedCall(): PlacedCall {
  return useSyncExternalStore(callStore.subscribe, callStore.getState, callStore.getState);
}

/** Whether `state` is a call in progress. */
export function isCallInProgress(state: PlacedCall): boolean {
  return state.owner !== '';
}

/**
 * The Chat SDK's call events, as they affect the placed call. Every mounted button and the host
 * attach these, so each change is safe to apply more than once.
 */
export function placedCallHandlers(loggedInUid: string | undefined) {
  return {
    onOutgoingCallAccepted: (call: CometChat.Call) => {
      // The callee's own tabs hear their acceptance too.
      if (call.getSender().getUid() === loggedInUid) return;
      if (call.getSessionId() !== callStore.getState().activeCall?.getSessionId()) return;
      callStore.dispatch({ type: 'OUTGOING_CALL_ACCEPTED', sessionId: call.getSessionId() });
    },
    onOutgoingCallRejected: (call?: CometChat.Call) => {
      // Only with Connect legacy ringing on does this arrive, and then a busy reply to someone
      // else's call reaches every tab too, so it must be this call's.
      const state = callStore.getState();
      if (!call || call.getSessionId() !== state.activeCall?.getSessionId()) return;
      callStore.dispatch({ type: 'CALL_RESET' });
    },
  };
}
