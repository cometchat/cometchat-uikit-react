import React, { isValidElement } from 'react';
import type { CometChatActionSheetItemProps } from './CometChatActionSheet.types';
import { useCometChatActionSheetContext } from './CometChatActionSheet.context';
import { MIRROR_ICON_CLASS, isMirroredIcon } from '../../../utils/mirroredIcons';
import './CometChatActionSheet.css';

/**
 * Whether an item's icon is one of the kit's own directional icons (the videocam) drawn as an
 * image — an `<img src>`, or a component that takes a `src` — that doesn't mirror itself. Its box
 * then mirrors in RTL (RE2.1). An app's own icon is left as drawn, and one that already carries
 * the mirror class isn't flipped back.
 */
function needsMirror(icon: React.ReactNode): boolean {
  if (!isValidElement<{ src?: unknown; className?: unknown }>(icon)) return false;
  const { src, className } = icon.props;
  const mirrorsItself =
    typeof className === 'string' && className.split(/\s+/).includes(MIRROR_ICON_CLASS);
  return typeof src === 'string' && isMirroredIcon(src) && !mirrorsItself;
}

/**
 * A single action item rendered as a button inside the sheet.
 */
export const CometChatActionSheetItem: React.FC<CometChatActionSheetItemProps> = ({
  item,
  className,
}) => {
  const { layoutMode } = useCometChatActionSheetContext();
  const isGrid = layoutMode === 'grid';

  const baseClass = isGrid ? 'cometchat-action-sheet__item--grid' : 'cometchat-action-sheet__item';
  const combinedClass = className ? `${baseClass} ${className}` : baseClass;
  const finalClass = item.className ? `${combinedClass} ${item.className}` : combinedClass;
  const iconClass = needsMirror(item.icon)
    ? `cometchat-action-sheet__item-icon ${MIRROR_ICON_CLASS}`
    : 'cometchat-action-sheet__item-icon';

  return (
    <button
      type="button"
      className={finalClass}
      onClick={item.disabled ? undefined : item.onClick}
      disabled={item.disabled}
      aria-disabled={item.disabled}
    >
      {item.icon ? <span className={iconClass}>{item.icon}</span> : null}
      <span className={'cometchat-action-sheet__item-title'}>{item.title}</span>
      {item.subtitle && !isGrid ? (
        <span className={'cometchat-action-sheet__item-subtitle'}>{item.subtitle}</span>
      ) : null}
    </button>
  );
};
