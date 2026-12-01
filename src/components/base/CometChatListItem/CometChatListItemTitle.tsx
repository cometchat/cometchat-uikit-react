import type { CometChatListItemTitleProps } from './CometChatListItem.types';
import './CometChatListItem.css';

export function CometChatListItemTitle({ children, className }: CometChatListItemTitleProps) {
  // Plain text (a name) takes its own direction and is cut at its end; a custom node is left to
  // its own layout (CometChatListItem.css, RTL).
  const isText = typeof children === 'string' || typeof children === 'number';
  return (
    <div
      className={[
        'cometchat-list-item__title',
        isText ? 'cometchat-list-item__title--text' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      title={typeof children === 'string' ? children : undefined}
    >
      {children}
    </div>
  );
}
