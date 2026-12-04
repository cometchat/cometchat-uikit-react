/**
 * useCometChatCallButtons — standalone hook for managing the call lifecycle.
 *
 * Handles:
 * - Call initiation (user calls ring through the Calls SDK, group calls send a meeting message)
 * - Outgoing call state (waiting for answer)
 * - Ongoing call state (active call session)
 * - SDK call listeners (accepted, rejected, cancelled)
 * - UI event listeners (call/ended, call/rejected, call/join)
 *
 * The placed call is shared by every call button (see `callStore`), so it outlives the button
 * that placed it, and every button is disabled while it lasts. The returned call state is this
 * hook's own: another button's call shows here only as `callButtonsDisabled`.
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { useLoggedInUser } from '../../hooks/useLoggedInUser';
import { useCometChatEvents } from '../../hooks/useCometChatEvents';
import { usePublishEvent } from '../../hooks/usePublishEvent';
import { CometChatUIKitConstants } from '../../constants/CometChatUIKitConstants';
import { CometChatMessageStatus } from '../../context/CometChatEvents.types';
import { useGlobalConfig } from '../../context/GlobalConfigContext';
import { CometChatUIKit } from '../../CometChatUIKit/CometChatUIKit';
import { isOfflineOn } from '../../utils/offline/gate';
import { isQuietRejection } from '../../utils/offline/send';
import {
  callStore,
  isCallInProgress,
  placedCallHandlers,
  usePlacedCall,
  type CallScreenOptions,
  type CallScreensOwner,
} from '../../context/calls/callStore';
import {
  cancelCall,
  endRingingCall,
  placeRingingCall,
  ringingCallContext,
} from '../../context/calls/ringingCall';
import { hasMessageId } from '../../context/calls/toCall';
import {
  canRingIncomingCalls,
  isRingingFlowCall,
  useIncomingRing,
} from '../../context/calls/incomingRingingCall';

// --- State ---

export interface CometChatCallButtonsState {
  /** Active outgoing call object. */
  activeCall: CometChat.Call | null;
  /** Whether call buttons are disabled (during active call). */
  callButtonsDisabled: boolean;
  /** Whether to show outgoing call screen. */
  showOutgoingCallScreen: boolean;
  /** Whether to show ongoing call screen. */
  showOngoingCall: boolean;
  /** Call session ID. */
  callSessionId: string;
  /** Whether current call uses direct calling (group) vs default (user). */
  isDirectCalling: boolean;
  /** Whether current group call is audio-only. */
  isGroupAudioCall: boolean;
}

const noCallHere: Omit<CometChatCallButtonsState, 'callButtonsDisabled'> = {
  activeCall: null,
  showOutgoingCallScreen: false,
  showOngoingCall: false,
  callSessionId: '',
  isDirectCalling: false,
  isGroupAudioCall: false,
};

// --- Hook Options ---

export interface UseCometChatCallButtonsOptions {
  user?: CometChat.User;
  group?: CometChat.Group;
  onError?: ((error: CometChat.CometChatException) => void) | null;
  /**
   * Session settings (`SessionSettings`) for a 1:1 call this hook places, as
   * `CometChatCallButtons` takes them. A 1:1 call's session is set up when the call is placed, so
   * settings given later to your own `CometChatOngoingCall` don't reach it. Falls back to
   * GlobalConfig.callSettingsBuilder. A group call joins with your `CometChatOngoingCall`'s own.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- typed as on CometChatCallButtons
  callSettingsBuilder?: any;
}

/** @internal What `CometChatCallButtons` adds: who draws the screens, and with what. */
export interface CallButtonsControllerOptions extends UseCometChatCallButtonsOptions {
  screens: CallScreensOwner;
  screenOptions?: CallScreenOptions;
}

export function useCometChatCallButtons(options: UseCometChatCallButtonsOptions) {
  const { user, group, onError } = options;
  return useCallButtonsController({
    user,
    group,
    onError,
    screens: 'owner',
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    screenOptions: { callSettings: options.callSettingsBuilder },
  });
}

/** @internal `useCometChatCallButtons`, with the host drawing the screens when it says so. */
export function useCallButtonsController(options: CallButtonsControllerOptions) {
  const { user, group, onError, screens, screenOptions } = options;
  const placedCall = usePlacedCall();
  // An incoming call ringing disables this button, as it always has, until it is cancelled or
  // declined. Tracked per button, so one that mounts later starts enabled. A ringing-flow call
  // is followed through the incoming ring instead: the Chat SDK reports no cancel for it.
  const [incomingRinging, setIncomingRinging] = useState(false);
  const incomingRing = useIncomingRing();
  const instanceId = useId();
  const loggedInUser = useLoggedInUser();
  const publish = usePublishEvent();
  const globalConfig = useGlobalConfig();

  // Read when a call is placed, so the latest props reach the host's screens.
  const screenOptionsRef = useRef<CallScreenOptions>({});
  screenOptionsRef.current = screenOptions ?? {};

  // --- Error handler ---
  const handleError = useCallback(
    (error: unknown) => {
      if (onError) {
        onError(error as CometChat.CometChatException);
      }
    },
    [onError]
  );

  /** Back to no call, on this button and for the call it placed. */
  const resetCallState = useCallback(() => {
    setIncomingRinging(false);
    callStore.dispatch({ type: 'CALL_RESET' });
  }, []);

  // --- Conversation change ---
  // Re-enables a button that a missed ring left disabled. A call in progress carries on: the
  // calling screen used to vanish here while the call kept ringing.
  const scopeKey = `${user?.getUid() ?? ''}|${group?.getGuid() ?? ''}`;
  const scopeKeyRef = useRef(scopeKey);
  useEffect(() => {
    if (scopeKeyRef.current === scopeKey) return;
    scopeKeyRef.current = scopeKey;
    setIncomingRinging(false);
  }, [scopeKey]);

  // A call whose screens this button draws can't go on without it.
  useEffect(
    () => () => {
      const state = callStore.getState();
      if (state.owner !== instanceId || state.screens !== 'owner') return;
      if (state.flow === 'ringing' && state.showOutgoingCallScreen) {
        void endRingingCall('cancelled');
      } else {
        callStore.dispatch({ type: 'CALL_RESET' });
      }
    },
    [instanceId]
  );

  // --- Call listener ---
  const loggedInUid = loggedInUser?.getUid();
  useEffect(() => {
    if (!user && !group) return;

    const listenerId = `CometChatCallButtons_call_${instanceId}`;
    const placed = placedCallHandlers(loggedInUid);

    CometChat.addCallListener(
      listenerId,
      new CometChat.CallListener({
        onIncomingCallReceived: (call?: CometChat.Call) => {
          // The Chat SDK reports the caller's own 1:1 call to them as incoming too. On the ringing
          // flow no cancel follows to undo it, so the buttons would stay disabled after the call.
          if (loggedInUid && call?.getSender().getUid() === loggedInUid) return;
          if (call && canRingIncomingCalls() && isRingingFlowCall(call)) return;
          setIncomingRinging(true);
        },
        onIncomingCallCancelled: () => {
          setIncomingRinging(false);
        },
        onOutgoingCallAccepted: placed.onOutgoingCallAccepted,
        onOutgoingCallRejected: (call?: CometChat.Call) => {
          setIncomingRinging(false);
          // The store closes the call only on its own rejection, so the call goes with it.
          placed.onOutgoingCallRejected(call);
        },
      })
    );

    return () => {
      CometChat.removeCallListener(listenerId);
    };
  }, [user, group, instanceId, loggedInUid]);

  // --- UI Events subscription ---
  useCometChatEvents(
    event => {
      if (event.type === 'ui:call/rejected') {
        setIncomingRinging(false);
      }
      if (event.type === 'ui:call/ended') {
        resetCallState();
      }
    },
    [user?.getUid(), group?.getGuid()]
  );

  // --- Send group call "meeting" custom message ---
  const sendGroupCallMessage = useCallback(
    (targetGroup: CometChat.Group, sessionId: string, callType: string) => {
      const receiverId = targetGroup.getGuid();
      const customData = {
        sessionID: sessionId,
        sessionId: sessionId,
        callType,
      };

      const customMessage = new CometChat.CustomMessage(
        receiverId,
        CometChat.RECEIVER_TYPE.GROUP,
        CometChatUIKitConstants.calls.meeting,
        customData
      );

      (
        customMessage as unknown as {
          setMetadata: (m: Record<string, unknown>) => void;
        }
      ).setMetadata({ incrementUnreadCount: true });

      (
        customMessage as unknown as {
          shouldUpdateConversation: (v: boolean) => void;
        }
      ).shouldUpdateConversation(true);
      if (loggedInUser) {
        customMessage.setSender(loggedInUser);
      }

      // Offline support: read once for this send (README §3.4). The same helper
      // as every other send (UIK-SEND-10): a queued message is not a failure,
      // and the hub draws the row and emits the public events.
      if (isOfflineOn()) {
        CometChatUIKit.sendCustomMessage(customMessage).catch((error: unknown) => {
          // A logout or a removal is not an error to report (as on Android).
          if (!isQuietRejection(error)) handleError(error);
        });
        return;
      }

      CometChat.sendCustomMessage(customMessage).then(
        sentMessage => {
          publish({
            type: 'ui:message/sent',
            message: sentMessage,
            status: CometChatMessageStatus.success,
          });
        },
        (error: unknown) => {
          handleError(error);
        }
      );
    },
    [loggedInUser, publish, handleError]
  );

  /** A 1:1 call, which rings through the Calls SDK (see `ringingCall.ts`). */
  const placeRinging = useCallback(
    async (receiver: CometChat.User, isAudio: boolean) => {
      // After another tab logged out, the Calls SDK finds no user and refuses with USER_NOT_LOGGED_IN.
      const options = screenOptionsRef.current;
      const result = await placeRingingCall({
        receiver,
        type: isAudio ? 'audio' : 'video',
        owner: instanceId,
        screens,
        screenOptions: options,
        callSettings: options.callSettings ?? globalConfig.callSettingsBuilder,
        context: ringingCallContext(CometChatUIKit.getSettings(), loggedInUser),
      });
      if (result.status === 'failed') {
        handleError(result.error);
      } else if (result.status === 'placed' && hasMessageId(result.call)) {
        publish({ type: 'ui:call/outgoing', call: result.call });
      }
    },
    [handleError, instanceId, screens, globalConfig.callSettingsBuilder, loggedInUser, publish]
  );

  const startCall = useCallback(
    async (callType: string) => {
      const isAudio = callType === CometChat.CALL_TYPE.AUDIO;
      try {
        if (user) {
          await placeRinging(user, isAudio);
        } else if (group) {
          const sessionId = group.getGuid();
          sendGroupCallMessage(group, sessionId, isAudio ? 'audio' : 'video');
          callStore.dispatch({
            type: 'GROUP_CALL_STARTED',
            sessionId,
            isGroupAudioCall: isAudio,
            owner: instanceId,
            screens,
            screenOptions: screenOptionsRef.current,
          });
        }
      } catch (error) {
        handleError(error);
      }
    },
    [user, group, sendGroupCallMessage, handleError, instanceId, screens, placeRinging]
  );

  const initiateAudioCall = useCallback(
    () => startCall(CometChat.CALL_TYPE.AUDIO),
    [startCall]
  );

  const initiateVideoCall = useCallback(
    () => startCall(CometChat.CALL_TYPE.VIDEO),
    [startCall]
  );

  const cancelOutgoingCall = useCallback(async () => {
    if (!callStore.getState().activeCall) return;
    await cancelCall(handleError);
    setIncomingRinging(false);
  }, [handleError]);

  const ownCall = placedCall.owner === instanceId;
  const state: CometChatCallButtonsState = {
    ...(ownCall
      ? {
          activeCall: placedCall.activeCall,
          showOutgoingCallScreen: placedCall.showOutgoingCallScreen,
          showOngoingCall: placedCall.showOngoingCall,
          callSessionId: placedCall.callSessionId,
          isDirectCalling: placedCall.isDirectCalling,
          isGroupAudioCall: placedCall.isGroupAudioCall,
        }
      : noCallHere),
    callButtonsDisabled: incomingRinging || incomingRing !== null || isCallInProgress(placedCall),
  };

  return {
    ...state,
    initiateAudioCall,
    initiateVideoCall,
    cancelOutgoingCall,
    resetCallState,
  };
}
