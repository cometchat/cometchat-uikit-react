import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import {
  CometChatOngoingCall,
  CometChatOutgoingCall,
  useCometChatCallButtons,
  useOverlayContainer,
} from '@cometchat/chat-uikit-react';

export type CardCallTarget = { user: CometChat.User } | { group: CometChat.Group };

const reportError = (error: CometChat.CometChatException) => {
  console.error('[sample-app] card call failed', error);
};

/**
 * Places the call that a card's `initiateCall` action asks for, with the kit's
 * `useCometChatCallButtons`, so it goes the way a call from the call buttons does: a 1:1 call
 * rings through the Calls SDK, and a group call starts a meeting. The hook leaves the call's
 * screens to its caller, so they come back as `screens`, drawn as the call buttons draw theirs.
 */
export function useCardActionCall(): {
  placeCall: (target: CardCallTarget, callType: string) => void;
  screens: ReactNode;
} {
  const [request, setRequest] = useState<{ target: CardCallTarget; callType: string } | null>(
    null
  );
  const target = request?.target;
  const call = useCometChatCallButtons({
    user: target && 'user' in target ? target.user : undefined,
    group: target && 'group' in target ? target.group : undefined,
    onError: reportError,
  });
  const overlayContainer = useOverlayContainer();
  const pending = useRef(false);

  const placeCall = useCallback((next: CardCallTarget, callType: string) => {
    pending.current = true;
    setRequest({ target: next, callType });
  }, []);

  // Placed on the render after the request, once the hook has its user or group.
  const { callButtonsDisabled, initiateAudioCall, initiateVideoCall } = call;
  useEffect(() => {
    if (!request || !pending.current) return;
    pending.current = false;
    // A call already ringing or in progress: the call buttons are off too.
    if (callButtonsDisabled) return;
    void (request.callType === CometChat.CALL_TYPE.AUDIO
      ? initiateAudioCall()
      : initiateVideoCall());
  }, [request, callButtonsDisabled, initiateAudioCall, initiateVideoCall]);

  let screens: ReactNode = null;
  if (call.showOutgoingCallScreen && call.activeCall && overlayContainer) {
    screens = createPortal(
      <div className="cometchat-call-overlay cometchat-call-overlay--outgoing">
        <CometChatOutgoingCall
          call={call.activeCall}
          onCallCanceled={() => void call.cancelOutgoingCall()}
          onError={reportError}
        />
      </div>,
      overlayContainer
    );
  } else if (call.showOngoingCall && call.callSessionId) {
    screens = (
      <CometChatOngoingCall
        sessionID={call.callSessionId}
        isAudioOnly={
          call.isGroupAudioCall || call.activeCall?.getType() === CometChat.CALL_TYPE.AUDIO
        }
        isDirectCalling={call.isDirectCalling}
        onCallEnded={call.resetCallState}
        onError={reportError}
      />
    );
  }

  return { placeCall, screens };
}
