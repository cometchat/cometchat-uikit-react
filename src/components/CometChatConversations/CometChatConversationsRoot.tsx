import React, { useCallback, useMemo, useState } from 'react';
import { CometChatConversationsContext } from './CometChatConversations.context';
import { useCometChatConversations } from './useCometChatConversations';
import { CometChatConversationsList } from './CometChatConversationsList';
import { CometChatConversationsHeader } from './CometChatConversationsHeader';
import { CometChatConversationsSearchBar } from './CometChatConversationsSearchBar';
import { CometChatConversationsEmptyState } from './CometChatConversationsEmptyState';
import { CometChatConversationsErrorState } from './CometChatConversationsErrorState';
import { CometChatConversationsLoadingState } from './CometChatConversationsLoadingState';
import { CometChatConfirmDialog } from '../base/CometChatConfirmDialog/CometChatConfirmDialog';
import { CometChatToast } from '../base/CometChatToast';
import { CometChatPinSaveConfirmDialog } from '../base/CometChatPinSaveConfirmDialog';
import type {
  CometChatConversationsRootProps,
  CometChatConversationsContextValue,
} from './CometChatConversations.types';
import {
  CometChatLayoutDirectionScope,
  useCometChatLayoutDirection,
} from '../../context/LayoutDirectionContext';
import './CometChatConversations.css';
import { useLocale } from '../../context/locale/LocaleContext';
import { useGlobalConfig } from '../../context/GlobalConfigContext';
import { CometChatConversationsOfflineNotices } from './CometChatConversationsOfflineNotices';

/**
 * CometChatConversationsRoot — Provider + default layout.
 *
 * Wraps children with the CometChatConversations context. If no children are provided,
 * renders the default layout (Header + SearchBar + List + state views).
 */
export const CometChatConversationsRoot: React.FC<CometChatConversationsRootProps> = ({
  conversationsRequestBuilder,
  searchRequestBuilder,
  searchKeyword,
  hideUserStatus: hideUserStatusProp,
  hideUnreadCount = false,
  hideReceipts: hideReceiptsProp,
  hideOfflineNotices = false,
  hideGroupType = false,
  lastMessageDateTimeFormat,
  disableSoundForMessages: disableSoundForMessagesProp,
  customSoundForMessages: customSoundForMessagesProp,
  selectionMode = 'none',
  activeConversation,
  options,
  onItemClick,
  onSelect,
  onError,
  onEmpty,
  onSearchBarClicked,
  hideDeleteConversation = false,
  hidePinConversation = false,
  showSearchBar = true,
  showScrollbar = false,
  searchView,
  textFormatters,
  children,
  layoutDirection,
}) => {
  const dir = useCometChatLayoutDirection(layoutDirection);
  const { getLocalizedString } = useLocale();
  const globalConfig = useGlobalConfig();
  const hideUserStatus = hideUserStatusProp ?? globalConfig.hideUserStatus ?? false;
  const hideReceipts = hideReceiptsProp ?? globalConfig.hideReceipts ?? false;
  const disableSoundForMessages =
    disableSoundForMessagesProp ?? globalConfig.disableSoundForMessages ?? false;
  const customSoundForMessages = customSoundForMessagesProp ?? globalConfig.customSoundForMessages;
  const hookReturn = useCometChatConversations({
    conversationsRequestBuilder,
    searchRequestBuilder,
    searchKeyword,
    hideUserStatus,
    disableSoundForMessages,
    customSoundForMessages,
    selectionMode,
    activeConversation,
    onError,
    onEmpty,
    onSelect,
    onItemClick,
  });

  const contextValue: CometChatConversationsContextValue = useMemo(
    () => ({
      ...hookReturn,
      selectionMode,
      hideUserStatus,
      hideUnreadCount,
      hideReceipts,
      hideGroupType,
      lastMessageDateTimeFormat,
      options,
      onSearchBarClicked,
      hideDeleteConversation,
      hidePinConversation,
      showSearchBar,
      showScrollbar,
      textFormatters,
    }),
    [
      hookReturn,
      selectionMode,
      hideUserStatus,
      hideUnreadCount,
      hideReceipts,
      hideGroupType,
      lastMessageDateTimeFormat,
      options,
      onSearchBarClicked,
      hideDeleteConversation,
      hidePinConversation,
      showSearchBar,
      showScrollbar,
      textFormatters,
    ]
  );

  const hasChildren = React.Children.count(children) > 0;

  const handleDeleteConfirm = useCallback(async () => {
    if (!hookReturn.conversationToBeDeleted) return;
    const convId = hookReturn.conversationToBeDeleted.getConversationId();
    await hookReturn.deleteConversation(convId);
    hookReturn.setConversationToBeDeleted(null);
  }, [hookReturn]);

  const handleDeleteCancel = useCallback(() => {
    hookReturn.setConversationToBeDeleted(null);
  }, [hookReturn]);

  const [conversationsRoot, setConversationsRoot] = useState<HTMLDivElement | null>(null);
  return (
    <CometChatConversationsContext.Provider value={contextValue}>
      <div
        ref={setConversationsRoot}
        className={'cometchat-conversations'}
        role="region"
        aria-label={getLocalizedString('conversation_chat_title')}
        dir={dir}
      >
        <CometChatLayoutDirectionScope direction={dir}>
          {hasChildren ? (
            children
          ) : (
            <>
              <CometChatConversationsHeader />
              {showSearchBar &&
                (searchView !== undefined ? searchView : <CometChatConversationsSearchBar />)}
              <CometChatConversationsLoadingState />
              <CometChatConversationsErrorState />
              <CometChatConversationsEmptyState />
              {(hookReturn.fetchState === 'loaded' || hookReturn.conversations.length > 0) && (
                <CometChatConversationsList />
              )}
            </>
          )}

          {/* Offline support: unsent messages lost in a cache reset. */}
          {!hideOfflineNotices && <CometChatConversationsOfflineNotices />}

          {/* Delete confirmation dialog — scoped to the conversation list, not the app.
              `container` points at this component's own root, so the dialog's backdrop dims exactly
              the list where the action was taken and the rest of the UI stays usable. */}
          {hookReturn.conversationToBeDeleted && (
            <CometChatConfirmDialog.Root
              isOpen={true}
              onClose={handleDeleteCancel}
              variant="danger"
              className={'cometchat-conversations__delete-dialog'}
              container={conversationsRoot}
            >
              <CometChatConfirmDialog.Icon />
              <CometChatConfirmDialog.Content
                title={getLocalizedString('conversation_delete_title')}
                messageText={getLocalizedString('conversation_delete_subtitle')}
              />
              <CometChatConfirmDialog.Actions
                cancelButtonText={getLocalizedString('conversation_delete_confirm_no')}
                confirmButtonText={getLocalizedString('conversation_delete_confirm_yes')}
                onConfirm={handleDeleteConfirm}
                onCancel={handleDeleteCancel}
              />
            </CometChatConfirmDialog.Root>
          )}

          {contextValue.pinConfirmState && (
            <CometChatPinSaveConfirmDialog
              action={contextValue.pinConfirmState.action}
              onConfirm={contextValue.confirmPinAction}
              onCancel={contextValue.cancelPinAction}
              isBusy={contextValue.pinIsBusy}
            />
          )}

          {/* Pin/unpin acknowledgement. Lives here rather than in the row so it
              survives the row being re-ordered out from under it. Keyed on the
              toast id so a repeat of the same text remounts and restarts its
              dismiss timer rather than reusing the previous one's. */}
          {contextValue.pinToastText && (
            <CometChatToast
              key={contextValue.pinToastId}
              text={contextValue.pinToastText}
              variant={contextValue.pinToastVariant}
              onClose={contextValue.clearPinToast}
              showCloseButton={false}
            />
          )}
        </CometChatLayoutDirectionScope>
      </div>
    </CometChatConversationsContext.Provider>
  );
};

CometChatConversationsRoot.displayName = 'CometChatConversations.Root';
