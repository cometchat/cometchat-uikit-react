import { useMemo } from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import {
  CometChatConversations,
  CometChatUsers,
  CometChatGroups,
  CometChatCallLogs,
  CometChatContextMenu,
  CometChatLocalize,
  useLocale,
  type CometChatContextMenuItemData,
} from '@cometchat/chat-uikit-react';
import userIconAsset from '../../assets/user.svg';
import startChatIconAsset from '../../assets/start_chat.svg';
import logoutIconAsset from '../../assets/logout.svg';
import { useFeatureProps } from '../../config/useFeatureProps';
import saveIconAsset from '../../assets/save.svg';
import languageIconAsset from '../../assets/language.svg';
import textDirectionLtrIconAsset from '../../assets/text_direction_l_to_r.svg';
import textDirectionRtlIconAsset from '../../assets/text_direction_r_to_l.svg';
import './CometChatSelector.css';
import { assetUrl } from '../../utils/assetUrl';
import { KIT_DIRECTIONS, useKitDirection } from '../../context/KitDirectionContext';
import {
  LANGUAGE_OPTIONS,
  getLanguageOptionName,
  useLanguage,
} from '../../context/LanguageContext';

const userIcon = assetUrl(userIconAsset);
const startChatIcon = assetUrl(startChatIconAsset);
const logoutIcon = assetUrl(logoutIconAsset);
const saveIcon = assetUrl(saveIconAsset);
const languageIcon = assetUrl(languageIconAsset);
const textDirectionLtrIcon = assetUrl(textDirectionLtrIconAsset);
const textDirectionRtlIcon = assetUrl(textDirectionRtlIconAsset);

interface SelectorProps {
  activeTab?: string;
  activeItem?: CometChat.User | CometChat.Group | CometChat.Conversation;
  loggedInUser?: CometChat.User;
  onSelectorItemClicked?: (
    input: CometChat.User | CometChat.Group | CometChat.Conversation,
    type: string
  ) => void;
  onLogout?: () => void;
  onNewChatClicked?: () => void;
  onCreateGroupClicked?: () => void;
  onSearchClicked?: () => void;
  onSavedMessagesClicked?: () => void;
}

export const CometChatSelector = (props: SelectorProps) => {
  const {
    activeItem,
    activeTab,
    loggedInUser,
    onSelectorItemClicked = () => {},
    onLogout,
    onNewChatClicked,
    onCreateGroupClicked,
    onSearchClicked,
    onSavedMessagesClicked,
  } = props;

  const { getLocalizedString } = useLocale();
  const featureProps = useFeatureProps();
  // Both are null when the shell offers no such switch (the Chat Builder sets the direction itself).
  const kitDirectionSwitch = useKitDirection();
  const languagePicker = useLanguage();

  // `friendsOnly` restricts the users list to the logged-in user's friends. Built here rather
  // than in the config layer so that layer stays free of the Chat SDK.
  const usersRequestBuilder = useMemo(
    () =>
      featureProps.settings.chatFeatures.userManagement.friendsOnly
        ? new CometChat.UsersRequestBuilder().setLimit(30).friendsOnly(true)
        : undefined,
    [featureProps.settings.chatFeatures.userManagement.friendsOnly]
  );

  const getMenuOptions = (): CometChatContextMenuItemData[] => {
    const options: CometChatContextMenuItemData[] = [
      {
        id: 'logged-in-user',
        title: loggedInUser?.getName() || 'User',
        iconURL: userIcon,
        onClick: () => {},
        className: 'cometchat-conversations__header-menu-item--user',
      },
      {
        id: 'create-conversation',
        title: getLocalizedString('create_conversation'),
        iconURL: startChatIcon,
        onClick: () => {
          onNewChatClicked?.();
        },
      },
    ];

    if (featureProps.settings.chatFeatures.coreMessagingExperience.saveMessage) {
      options.push({
        id: 'saved-messages',
        title: getLocalizedString('selector_option_saved_messages'),
        iconURL: saveIcon,
        onClick: () => {
          onSavedMessagesClicked?.();
        },
      });
    }

    // "Kit direction" switch (RTL plan, RE1.3): the kit's own direction, separate from the language.
    // Its icon shows the direction the kit lays out in; "Auto" follows the page, which follows the language.
    if (kitDirectionSwitch) {
      const { kitDirection, setKitDirection } = kitDirectionSwitch;
      const effectiveKitDirection =
        kitDirection === 'auto'
          ? CometChatLocalize.getDirection(languagePicker?.appLanguage ?? 'en-us')
          : kitDirection;
      options.push({
        id: 'kit-direction',
        title: `${getLocalizedString('kit_direction')}: ${getLocalizedString(`kit_direction_${kitDirection}`)}`,
        iconURL: effectiveKitDirection === 'rtl' ? textDirectionRtlIcon : textDirectionLtrIcon,
        onClick: () => {},
        submenu: KIT_DIRECTIONS.map(direction => ({
          id: `kit-direction-${direction}`,
          title: getLocalizedString(`kit_direction_${direction}`),
          disabled: direction === kitDirection,
          onClick: () => {
            setKitDirection(direction);
          },
        })),
      });
    }

    // Language picker (RTL plan, RE6.1): English, Arabic, or the browser's language. Picking Arabic
    // makes the app set `<html dir="rtl">` (App.tsx); the kit direction above stays as it is.
    if (languagePicker) {
      const { language, setLanguage } = languagePicker;
      options.push({
        id: 'language',
        title: `${getLocalizedString('language')}: ${getLanguageOptionName(language, getLocalizedString)}`,
        iconURL: languageIcon,
        onClick: () => {},
        submenu: LANGUAGE_OPTIONS.map(code => ({
          id: `language-${code}`,
          title: getLanguageOptionName(code, getLocalizedString),
          disabled: code === language,
          onClick: () => {
            setLanguage(code);
          },
        })),
      });
    }

    options.push({
      id: 'log-out',
      title: getLocalizedString('log_out'),
      iconURL: logoutIcon,
      onClick: () => {
        onLogout?.();
      },
      className: 'cometchat-conversations__header-menu-item--logout',
    });
    return options;
  };

  const conversationsHeaderView = () => {
    return (
      <div className="cometchat-conversations__header">
        <div className="cometchat-conversations__header-title">{getLocalizedString('chats')}</div>
        <div className="cometchat-conversations__header-menu">
          <CometChatContextMenu
            items={getMenuOptions()}
            topMenuSize={0}
            placement="bottom"
            closeOnOutsideClick={true}
            onOptionClicked={item => {
              item.onClick();
            }}
          />
        </div>
      </div>
    );
  };

  return (
    <>
      {activeTab === 'chats' ? (
        <CometChatConversations
          headerView={conversationsHeaderView()}
          activeConversation={activeItem as CometChat.Conversation}
          onItemClick={e => {
            onSelectorItemClicked(e, 'updateSelectedItem');
          }}
          onSearchBarClicked={onSearchClicked}
          {...featureProps.conversations}
        />
      ) : activeTab === 'users' ? (
        <CometChatUsers
          {...featureProps.users}
          usersRequestBuilder={usersRequestBuilder}
          headerView={
            <div className="cometchat-users__header">
              <div className="cometchat-users__header-title">{getLocalizedString('users')}</div>
            </div>
          }
          activeUser={activeItem as CometChat.User}
          onItemClick={e => {
            onSelectorItemClicked(e, 'updateSelectedItemUser');
          }}
        />
      ) : activeTab === 'groups' ? (
        <CometChatGroups
          headerView={
            <div className="cometchat-groups__header">
              <div className="cometchat-groups__header-title">{getLocalizedString('groups')}</div>
              {featureProps.settings.chatFeatures.groupManagement.createGroup && (
                <button
                  className="cometchat-groups__header-create-group-button"
                  onClick={() => onCreateGroupClicked?.()}
                  aria-label={getLocalizedString('create_group_button')}
                  type="button"
                >
                  <span className="cometchat-groups__header-create-group-icon" />
                </button>
              )}
            </div>
          }
          activeGroup={activeItem as CometChat.Group}
          onItemClick={e => {
            onSelectorItemClicked(e, 'updateSelectedItemGroup');
          }}
        />
      ) : activeTab === 'calls' ? (
        <CometChatCallLogs
          onItemClick={call => {
            onSelectorItemClicked(call as CometChat.User, 'updateSelectedItemCall');
          }}
        />
      ) : null}
    </>
  );
};
