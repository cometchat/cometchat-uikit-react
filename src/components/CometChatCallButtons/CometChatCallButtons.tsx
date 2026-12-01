import React, { useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import type { CometChatCallButtonsProps } from './CometChatCallButtons.types';
import { useCometChatCallButtons } from './useCometChatCallButtons';
import { CometChatOutgoingCall } from '../CometChatOutgoingCall/CometChatOutgoingCall';
import { CometChatOngoingCall } from '../CometChatOngoingCall/CometChatOngoingCall';
import { useLocale } from '../../context/locale/LocaleContext';
import { useOverlayContainer } from '../../context/OverlayContainerContext';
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
  } = useCometChatCallButtons({ user, group, onError });

  /** Nearest `.cometchat` root — the outgoing-call overlay portals here (see below). */
  const overlayContainer = useOverlayContainer();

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
              onCallCanceled={() => void cancelOutgoingCall()}
              onError={
                onError
                  ? (error: CometChat.CometChatException) => {
                      onError(error);
                    }
                  : null
              }
            />
          </div>,
          overlayContainer
        )}

      {/* Ongoing Call — full-screen overlay when a call is active */}
      {showOngoingCall && callSessionId && (
        <CometChatOngoingCall
          sessionID={callSessionId}
          isAudioOnly={isGroupAudioCall || activeCall?.getType() === 'audio'}
          isDirectCalling={isDirectCalling}
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          callSettings={callSettingsBuilder}
          onCallEnded={handleCallEnded}
          onError={
            onError
              ? (error: CometChat.CometChatException) => {
                  onError(error);
                }
              : null
          }
        />
      )}
    </CometChatLayoutDirectionScope>
  );
};

CometChatCallButtons.displayName = 'CometChatCallButtons';
