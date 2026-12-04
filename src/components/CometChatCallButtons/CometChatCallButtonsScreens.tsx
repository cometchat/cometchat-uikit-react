import React from 'react';
import { createPortal } from 'react-dom';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatOutgoingCall } from '../CometChatOutgoingCall/CometChatOutgoingCall';
import { CometChatOngoingCall } from '../CometChatOngoingCall/CometChatOngoingCall';
import { CometChatPreparedCall } from './CometChatPreparedCall';
import { useOverlayContainer } from '../../context/OverlayContainerContext';
import { useCometChatLayoutDirection } from '../../context/LayoutDirectionContext';
import { usePlacedCall } from '../../context/calls/callStore';
import { callSessionSettings } from '../../context/calls/sessionSettings';
import type { SessionSettings } from '../CometChatOngoingCall/CometChatOngoingCall.types';
import { useGlobalConfig } from '../../context/GlobalConfigContext';
import type { CometChatCallButtonsState } from './useCometChatCallButtons';

/** @internal */
export interface CometChatCallButtonsScreensProps extends Omit<
  CometChatCallButtonsState,
  'callButtonsDisabled'
> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the Calls SDK's settings are untyped
  callSettings?: any;
  onCancel: () => void;
  onCallEnded: () => void;
  onError?: ((error: CometChat.CometChatException) => void) | null;
}

/**
 * @internal The outgoing and ongoing call screens of a call placed from the call buttons. Drawn by
 * `CometChatProvider`'s call host, or, without one, by the button that placed the call.
 */
export const CometChatCallButtonsScreens: React.FC<CometChatCallButtonsScreensProps> = ({
  activeCall,
  showOutgoingCallScreen,
  showOngoingCall,
  callSessionId,
  isDirectCalling,
  isGroupAudioCall,
  callSettings,
  onCancel,
  onCallEnded,
  onError,
}) => {
  /** Nearest `.cometchat` root — the outgoing-call overlay portals here (see below). */
  const overlayContainer = useOverlayContainer();
  // The overlay portals out of the buttons' DOM, so it carries their direction (or the provider's,
  // when the call host draws it) itself.
  const dir = useCometChatLayoutDirection();
  // A ringing-flow call joins the session the Calls SDK prepared while it rang.
  const { flow, session } = usePlacedCall();
  const preparedSession = flow === 'ringing' ? session : null;
  const globalConfig = useGlobalConfig();
  const isAudioOnly = isGroupAudioCall || activeCall?.getType() === 'audio';
  // A ringing call without a prepared session joins directly, with the settings the prepare uses.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- the app's settings are untyped
  const ongoingCallSettings: SessionSettings | undefined =
    flow === 'ringing'
      ? callSessionSettings(callSettings ?? globalConfig.callSettingsBuilder, {
          type: isAudioOnly ? 'audio' : 'video',
          isPeerCall: activeCall?.getReceiverType() !== 'group',
        })
      : callSettings;
  const reportError = onError
    ? (error: CometChat.CometChatException) => {
        onError(error);
      }
    : null;

  return (
    <>
      {/*
        Outgoing Call — portalled to the app root rather than rendered in place.
      */}
      {showOutgoingCallScreen &&
        activeCall &&
        overlayContainer &&
        createPortal(
          <div dir={dir} className="cometchat-call-overlay cometchat-call-overlay--outgoing">
            <CometChatOutgoingCall
              call={activeCall}
              onCallCanceled={onCancel}
              onError={reportError}
            />
          </div>,
          overlayContainer
        )}

      {/* Ongoing Call — full-screen overlay when a call is active */}
      {showOngoingCall && callSessionId && preparedSession && (
        <CometChatPreparedCall
          session={preparedSession}
          sessionId={callSessionId}
          onCallEnded={onCallEnded}
          onError={reportError}
        />
      )}
      {showOngoingCall && callSessionId && !preparedSession && (
        <CometChatOngoingCall
          sessionID={callSessionId}
          isAudioOnly={isAudioOnly}
          isDirectCalling={isDirectCalling}
          callSettings={ongoingCallSettings}
          onCallEnded={onCallEnded}
          onError={reportError}
        />
      )}
    </>
  );
};

CometChatCallButtonsScreens.displayName = 'CometChatCallButtonsScreens';
