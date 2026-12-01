import React from 'react';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import type { CometChatCallBubbleProps } from './CometChatCallBubble.types';
import {
  getCallSessionId,
  getCallType,
  getCallIconClass,
  getCallTitle,
  formatCallDate,
} from './CometChatCallBubble.utils';
import { getBubbleAlignment } from '../../utils/getBubbleAlignment';
import { useLocale } from '../../hooks/useLocale';
import { useLoggedInUser } from '../../hooks/useLoggedInUser';
import {
  CometChatLayoutDirectionScope,
  useCometChatLayoutDirection,
} from '../../context/LayoutDirectionContext';
import './CometChatCallBubble.css';
import { MIRROR_ICON_CLASS, isMirroredCallIcon } from '../../utils/mirroredIcons';

/**
 * CometChatCallBubble — renders a call bubble with icon, title, subtitle, and a Join button.
 * Used for group/conference call messages (direct call / meeting custom messages).
 *
 * Takes the SDK message and derives the call type, session ID, title, icon and timestamp
 * itself using the logged-in user (from useLoggedInUser) and localization (from useLocale),
 * so it can be rendered directly without a plugin.
 */
export const CometChatCallBubble: React.FC<CometChatCallBubbleProps> = ({
  message,
  alignment,
  onJoinClick,
  className,
  layoutDirection,
}) => {
  const dir = useCometChatLayoutDirection(layoutDirection);
  const { getLocalizedString, dateLocaleLanguage } = useLocale();
  const loggedInUser = useLoggedInUser();

  const customMsg = message as CometChat.CustomMessage;
  const isSentByMe = (alignment ?? getBubbleAlignment(message, loggedInUser)) === 'right';

  const callType = getCallType(customMsg);
  const sessionId = getCallSessionId(customMsg);
  const title = getCallTitle(callType, getLocalizedString);
  const iconClassName = getCallIconClass(callType, isSentByMe);
  const subtitle = formatCallDate(message.getSentAt(), dateLocaleLanguage);
  const buttonText = getLocalizedString('meeting_join') || 'Join';

  const rootClasses = [
    'cometchat-call-bubble',
    isSentByMe ? 'cometchat-call-bubble-outgoing' : 'cometchat-call-bubble-incoming',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const showButton = buttonText.trim().length > 0;

  return (
    <CometChatLayoutDirectionScope direction={dir}>
      <div dir={dir} className={rootClasses}>
        <div className={'cometchat-call-bubble__body'}>
          <div className={'cometchat-call-bubble__icon-wrapper'}>
            <div
              className={[
                'cometchat-call-bubble__icon-wrapper-icon',
                iconClassName,
                // Call icons (handset or videocam + direction arrow) mirror in RTL (RE2.1).
                isMirroredCallIcon(iconClassName) ? MIRROR_ICON_CLASS : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-hidden="true"
            />
          </div>
          <div className={'cometchat-call-bubble__body-content'}>
            <div className={'cometchat-call-bubble__body-content-title'}>{title}</div>
            {subtitle && (
              <div className={'cometchat-call-bubble__body-content-subtitle'}>
                {/* <bdi>: "13 Nov, 12:35 PM" keeps its order inside a right-to-left layout. */}
                <bdi>{subtitle}</bdi>
              </div>
            )}
          </div>
        </div>
        {showButton && (
          <button
            type="button"
            className={'cometchat-call-bubble__button'}
            onClick={() => onJoinClick?.(sessionId)}
          >
            {buttonText}
          </button>
        )}
      </div>
    </CometChatLayoutDirectionScope>
  );
};

CometChatCallBubble.displayName = 'CometChatCallBubble';
