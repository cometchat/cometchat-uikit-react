import type { CometChatAvatarRootProps } from './CometChatAvatar.types';
import { CometChatAvatarContext } from './CometChatAvatar.context';
import { useCometChatAvatar } from './useCometChatAvatar';
import { useLocale } from '../../../context/locale/LocaleContext';
import { useCometChatBaseLayoutDirection } from '../../../context/LayoutDirectionContext';
import './CometChatAvatar.css';

export function CometChatAvatarRoot({
  name = '',
  image = '',
  size = 'medium',
  className,
  children,
}: CometChatAvatarRootProps) {
  const dir = useCometChatBaseLayoutDirection();
  const { imageLoaded, imageError } = useCometChatAvatar({ image });
  const { getLocalizedString } = useLocale();

  const contextValue = { name, image, size, imageLoaded, imageError };

  return (
    <CometChatAvatarContext.Provider value={contextValue}>
      <div
        className={`cometchat-avatar ${className ?? ''}`}
        data-size={size}
        role="img"
        aria-label={name || getLocalizedString('accessibility_avatar')}
        dir={dir}
      >
        {children}
      </div>
    </CometChatAvatarContext.Provider>
  );
}
