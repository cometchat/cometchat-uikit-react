import React from 'react';
import { useCometChatNotificationFeedContext } from './CometChatNotificationFeed.context';
import { useLocale } from '../../context/locale/LocaleContext';
import type { CometChatNotificationFeedHeaderProps } from './CometChatNotificationFeed.types';
import './CometChatNotificationFeed.css';
import { MIRROR_ICON_CLASS } from '../../utils/mirroredIcons';

/**
 * CometChatNotificationFeedHeader — Header with title, back button, and mark-all-read.
 */
export const CometChatNotificationFeedHeader: React.FC<CometChatNotificationFeedHeaderProps> = ({
  title: titleProp,
  showBackButton: showBackButtonProp,
  onBackPress: onBackPressProp,
  children,
}) => {
  const ctx = useCometChatNotificationFeedContext();
  const { getLocalizedString } = useLocale();
  const displayTitle = titleProp ?? ctx.title;
  const showBack = showBackButtonProp ?? ctx.showBackButton;
  const handleBackPress = onBackPressProp ?? ctx.onBackPress;

  if (!ctx.showHeader) return null;

  return (
    <div className="cometchat-notification-feed__header">
      {children ?? (
        <>
          <div className="cometchat-notification-feed__header-left">
            {showBack && (
              <div
                className={`cometchat-notification-feed__header-back ${MIRROR_ICON_CLASS}`}
                onClick={handleBackPress}
                role="button"
                tabIndex={0}
                aria-label={getLocalizedString('accessibility_back')}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') handleBackPress?.();
                }}
              />
            )}
            <h2 className="cometchat-notification-feed__header-title">{displayTitle}</h2>
          </div>
        </>
      )}
    </div>
  );
};

CometChatNotificationFeedHeader.displayName = 'CometChatNotificationFeed.Header';
