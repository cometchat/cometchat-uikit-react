import React, { createContext, useContext, useEffect, useId } from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatCallButtonsScreens } from '../../components/CometChatCallButtons/CometChatCallButtonsScreens';
import { useCometChatEvents } from '../../hooks/useCometChatEvents';
import { useLoggedInUser } from '../../hooks/useLoggedInUser';
import { callStore, isCallInProgress, placedCallHandlers, usePlacedCall } from './callStore';
import { cancelCall } from './ringingCall';

const CallHostContext = createContext(false);

CallHostContext.displayName = 'CometChatCallHostContext';

/** @internal Whether a `CometChatCallHost` above draws the call buttons' screens. */
export function useHasCallHost(): boolean {
  return useContext(CallHostContext);
}

/**
 * @internal Draws the screens of a call placed from the call buttons, so they stay up when the
 * button that placed it unmounts, as it does when the user opens another chat.
 * `CometChatProvider` renders it around the app.
 */
export const CometChatCallHost: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <CallHostContext.Provider value={true}>
    {children}
    <HostedCallScreens />
  </CallHostContext.Provider>
);

CometChatCallHost.displayName = 'CometChatCallHost';

function HostedCallScreens() {
  const placedCall = usePlacedCall();
  const loggedInUid = useLoggedInUser()?.getUid();
  const instanceId = useId();
  const hosted = placedCall.screens === 'host' && isCallInProgress(placedCall);

  // The button that placed the call may be gone, so the host also hears how it went.
  useEffect(() => {
    if (!hosted) return;
    const listenerId = `CometChatCallHost_call_${instanceId}`;
    CometChat.addCallListener(
      listenerId,
      new CometChat.CallListener(placedCallHandlers(loggedInUid))
    );
    return () => {
      CometChat.removeCallListener(listenerId);
    };
  }, [hosted, instanceId, loggedInUid]);

  useCometChatEvents(event => {
    if (event.type !== 'ui:call/ended') return;
    const state = callStore.getState();
    if (state.screens !== 'host' || !isCallInProgress(state)) return;
    callStore.dispatch({ type: 'CALL_RESET' });
  }, []);

  if (!hosted) return null;

  const { screenOptions } = placedCall;
  return (
    <CometChatCallButtonsScreens
      activeCall={placedCall.activeCall}
      showOutgoingCallScreen={placedCall.showOutgoingCallScreen}
      showOngoingCall={placedCall.showOngoingCall}
      callSessionId={placedCall.callSessionId}
      isDirectCalling={placedCall.isDirectCalling}
      isGroupAudioCall={placedCall.isGroupAudioCall}
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      callSettings={screenOptions.callSettings}
      onCancel={() => void cancelCall(screenOptions.onError)}
      onCallEnded={() => {
        callStore.dispatch({ type: 'CALL_RESET' });
        screenOptions.onCallEnded?.();
      }}
      onError={screenOptions.onError}
    />
  );
}
