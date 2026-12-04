import React, { useCallback } from 'react';
import type { CometChatCallButtonsProps } from './CometChatCallButtons.types';
import { useCallButtonsController } from './useCometChatCallButtons';
import { CometChatCallButtonsScreens } from './CometChatCallButtonsScreens';
import { useLocale } from '../../context/locale/LocaleContext';
import { useHasCallHost } from '../../context/calls/CometChatCallHost';
import {
  CometChatLayoutDirectionScope,
  useCometChatLayoutDirection,
} from '../../context/LayoutDirectionContext';
import './CometChatCallButtons.css';
import { MIRROR_ICON_CLASS } from '../../utils/mirroredIcons';

/**
 * CometChatCallButtons — standalone component that renders voice and video call buttons
 * and manages the complete call lifecycle (outgoing + ongoing).
 *
 * Usage:
 * ```tsx
 * <CometChatCallButtons user={selectedUser} />
 * <CometChatCallButtons group={selectedGroup} />
 * <CometChatCallButtons user={user} hideVoiceCallButton />
 * ```
 *
 * This component is self-contained: clicking a button initiates the call,
 * shows the outgoing call UI, transitions to the ongoing call screen on acceptance,
 * and cleans up when the call ends.
 *
 * Inside `CometChatProvider`, the provider draws the call screens, so they stay up when this
 * button unmounts mid-call. Without it, this button draws them.
 */
export const CometChatCallButtons: React.FC<CometChatCallButtonsProps> = ({
  user,
  group,
  hideVoiceCallButton = false,
  hideVideoCallButton = false,
  onVoiceCallClick,
  onVideoCallClick,
  callSettingsBuilder,
  onError,
  onCallEnded,
  className,
  voiceCallButtonView,
  videoCallButtonView,
  layoutDirection,
}) => {
  const dir = useCometChatLayoutDirection(layoutDirection);
  const { getLocalizedString } = useLocale();
  const entity = user ?? group;
  const hasCallHost = useHasCallHost();

  const {
    callButtonsDisabled,
    showOutgoingCallScreen,
    showOngoingCall,
    callSessionId,
    isDirectCalling,
    isGroupAudioCall,
    activeCall,
    initiateAudioCall,
    initiateVideoCall,
    cancelOutgoingCall,
    resetCallState,
  } = useCallButtonsController({
    user,
    group,
    onError,
    screens: hasCallHost ? 'host' : 'owner',
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    screenOptions: { callSettings: callSettingsBuilder, onError, onCallEnded },
  });

  const handleVoiceCall = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation();
      if (callButtonsDisabled) return;

      if (onVoiceCallClick && entity) {
        onVoiceCallClick(entity);
      } else {
        void initiateAudioCall();
      }
    },
    [callButtonsDisabled, onVoiceCallClick, entity, initiateAudioCall]
  );

  const handleVideoCall = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation();
      if (callButtonsDisabled) return;

      if (onVideoCallClick && entity) {
        onVideoCallClick(entity);
      } else {
        void initiateVideoCall();
      }
    },
    [callButtonsDisabled, onVideoCallClick, entity, initiateVideoCall]
  );

  const handleKeyDown = useCallback(
    (handler: () => void) => (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        if (!callButtonsDisabled) handler();
      }
    },
    [callButtonsDisabled]
  );

  const handleCallEnded = useCallback(() => {
    resetCallState();
    onCallEnded?.();
  }, [resetCallState, onCallEnded]);

  // Nothing to show if both buttons are hidden and no active call screens
  if (hideVoiceCallButton && hideVideoCallButton && !showOutgoingCallScreen && !showOngoingCall) {
    return null;
  }

  const rootClasses = ['cometchat-call-buttons', className].filter(Boolean).join(' ');

  return (
    <CometChatLayoutDirectionScope direction={dir}>
      {/* Call buttons */}
      {(!hideVoiceCallButton || !hideVideoCallButton) && (
        <div
          dir={dir}
          className={rootClasses}
          onClick={e => {
            e.stopPropagation();
          }}
          onKeyDown={e => {
            if (e.key === 'Escape') e.stopPropagation();
          }}
          role="presentation"
        >
          {/* Voice Call Button */}
          {!hideVoiceCallButton &&
            (voiceCallButtonView ?? (
              <button
                type="button"
                className={'cometchat-call-buttons__button'}
                aria-label={getLocalizedString('call_button_voice_hover')}
                aria-disabled={callButtonsDisabled}
                disabled={callButtonsDisabled}
                tabIndex={0}
                onClick={handleVoiceCall}
                onKeyDown={handleKeyDown(() => {
                  if (onVoiceCallClick && entity) {
                    onVoiceCallClick(entity);
                  } else {
                    void initiateAudioCall();
                  }
                })}
              >
                <span
                  className={[
                    'cometchat-call-buttons__button-icon',
                    'cometchat-call-buttons__button-icon--voice',
                  ].join(' ')}
                  aria-hidden="true"
                />
              </button>
            ))}

          {/* Video Call Button */}
          {!hideVideoCallButton &&
            (videoCallButtonView ?? (
              <button
                type="button"
                className={'cometchat-call-buttons__button'}
                aria-label={getLocalizedString('call_button_video_hover')}
                aria-disabled={callButtonsDisabled}
                disabled={callButtonsDisabled}
                tabIndex={0}
                onClick={handleVideoCall}
                onKeyDown={handleKeyDown(() => {
                  if (onVideoCallClick && entity) {
                    onVideoCallClick(entity);
                  } else {
                    void initiateVideoCall();
                  }
                })}
              >
                <span
                  className={[
                    'cometchat-call-buttons__button-icon',
                    'cometchat-call-buttons__button-icon--video',
                    MIRROR_ICON_CLASS,
                  ].join(' ')}
                  aria-hidden="true"
                />
              </button>
            ))}
        </div>
      )}

      {!hasCallHost && (
        <CometChatCallButtonsScreens
          activeCall={activeCall}
          showOutgoingCallScreen={showOutgoingCallScreen}
          showOngoingCall={showOngoingCall}
          callSessionId={callSessionId}
          isDirectCalling={isDirectCalling}
          isGroupAudioCall={isGroupAudioCall}
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          callSettings={callSettingsBuilder}
          onCancel={() => void cancelOutgoingCall()}
          onCallEnded={handleCallEnded}
          onError={onError}
        />
      )}
    </CometChatLayoutDirectionScope>
  );
};

CometChatCallButtons.displayName = 'CometChatCallButtons';
