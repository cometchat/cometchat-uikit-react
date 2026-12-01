import type { CometChatListItemSubtitleProps } from './CometChatListItem.types';
import './CometChatListItem.css';

export function CometChatListItemSubtitle({ children, className }: CometChatListItemSubtitleProps) {
  // Plain text ("Hey, are you free?") takes its own direction and is cut at its end with "…"; a
  // custom node keeps the flex row (CometChatListItem.css, RTL).
  const isText = typeof children === 'string' || typeof children === 'number';
  return (
    <div
      className={[
        'cometchat-list-item__subtitle',
        isText ? 'cometchat-list-item__subtitle--text' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </div>
  );
}
