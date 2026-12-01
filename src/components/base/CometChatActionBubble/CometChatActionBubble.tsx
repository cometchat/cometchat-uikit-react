import React from 'react';
import type { CometChatActionBubbleProps } from './CometChatActionBubble.types';
import { useCometChatBaseLayoutDirection } from '../../../context/LayoutDirectionContext';
import { MIRROR_ICON_CLASS, isMirroredCallIcon } from '../../../utils/mirroredIcons';
import './CometChatActionBubble.css';

/**
 * CometChatActionBubble — renders a centered system message for actions.
 *
 * Used for group actions ("Alice joined the group") and call status messages
 * ("Missed Call", "Call Ended", etc.).
 *
 * Renders nothing if messageText is empty/whitespace.
 * Supports an optional icon via CSS class name.
 * Override the icon by targeting the class in your own CSS.
 *
 * Accessible: role="status", aria-label.
 */
export const CometChatActionBubble: React.FC<CometChatActionBubbleProps> = ({
  messageText,
  iconClassName,
  iconErrorColor = false,
  className,
  dir: dirProp,
}) => {
  const baseDir = useCometChatBaseLayoutDirection();
  const dir = dirProp ?? baseDir;
  const shouldRender = messageText.trim().length > 0;

  if (!shouldRender) return null;

  const rootClasses = ['cometchat-action-bubble', className].filter(Boolean).join(' ');
  // A call icon (handset or videocam + direction arrow) mirrors in RTL (RE2.1), however the
  // bubble is used; the hung-up handset and the error icon stay as drawn.
  const iconClasses = iconClassName?.split(/\s+/) ?? [];
  const mirrorIcon =
    iconClasses.some(isMirroredCallIcon) && !iconClasses.includes(MIRROR_ICON_CLASS);

  return (
    <div dir={dir} className={rootClasses} role="status" aria-label={messageText}>
      {iconClassName && (
        <div
          className={[
            'cometchat-action-bubble__icon',
            iconClassName,
            mirrorIcon ? MIRROR_ICON_CLASS : '',
            iconErrorColor ? 'cometchat-action-bubble__icon--error' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          aria-hidden="true"
        />
      )}
      <span
        className={[
          'cometchat-action-bubble__text',
          iconErrorColor ? 'cometchat-action-bubble__text--error' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {messageText}
      </span>
    </div>
  );
};

CometChatActionBubble.displayName = 'CometChatActionBubble';
