import { useEffect, useMemo, useReducer, useRef } from 'react';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import { isOfflineOn } from '../../utils/offline/gate';
import { CometChatUIKit } from '../../CometChatUIKit/CometChatUIKit';
import type { CometChatMessageListManager } from './CometChatMessageListManager';
import { messageListReducer, initialMessageListState } from './CometChatMessageList.reducer';
import type {
  CometChatUseMessageListOptions,
  CometChatUseMessageListReturn,
  CometChatMessageListState,
} from './CometChatMessageList.types';
import {
  useDefaultMessageTypes,
  useDefaultMessageCategories,
} from '../../hooks/useDefaultMessageTypes';
import { categoriesToRequest, isListSettled } from './CometChatMessageList.utils';
import { useMessageListInit } from './useMessageListInit';
import { useMessageListEvents } from './useMessageListEvents';
import { useMessageListActions } from './useMessageListActions';
import { useMessageListScroll } from './useMessageListScroll';
import type { MarkedChat, MessageListRefs } from './messageListRefs';
import { useGlobalConfig } from '../../context/GlobalConfigContext';

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * useCometChatMessageList — orchestration hook for the message list data layer.
 *
 * Creates a CometChatMessageListManager for SDK calls, uses useReducer for state,
 * subscribes to SDK events via useCometChatEvents, and exposes a clean API.
 *
 *
 * The hook is split into sub-hooks for maintainability:
 * - useMessageListInit      — initialization effect
 * - useMessageListEvents    — real-time SDK event handling
 * - useMessageListActions   — send, edit, delete, mark as unread
 * - useMessageListScroll    — pagination, scroll state, goToMessage, scrollToBottom
 */
export function useCometChatMessageList(
  options: CometChatUseMessageListOptions
): CometChatUseMessageListReturn {
  const {
    user,
    group,
    loggedInUser: loggedInUserProp,
    messagesRequestBuilder,
    parentMessage,
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- still honoured for back-compat when parentMessage is absent
    parentMessageId: parentMessageIdProp,
    startFromUnreadMessages = false,
    goToMessageId,
    messageTypes: messageTypesProp,
    messageCategories: messageCategoriesProp,
    disableSoundForMessages = false,
    customSoundForMessages,
    scrollToBottomOnNewMessages = false,
    hideReceipts: hideReceiptsProp,
    isAgentChat = false,
    textFormatters,
    onError,
    onActiveChatChanged,
    onMessageDeleted,
    onConversationMarkedAsRead,
    onConversationUpdated,
  } = options;

  // Resolved here rather than defaulted in the destructure, matching CometChatConversationsRoot
  // and CometChatSearchRoot: a plain `= false` default is indistinguishable from the caller
  // asking for `false`, and the bubble's own GlobalConfig fallback would never be reached.
  const globalConfig = useGlobalConfig();
  const hideReceipts = hideReceiptsProp ?? globalConfig.hideReceipts ?? false;

  // `parentMessage` is the preferred thread input; the deprecated `parentMessageId`
  // is still honoured when it is absent. Everything downstream keeps using the
  // derived id, so no other call site changes.
  const parentMessageId = parentMessage?.getId() ?? parentMessageIdProp;

  // The list only mounts inside an authenticated session, so a user is expected
  // either from the prop or the UIKit store. Narrow up front and fail loud rather
  // than assert — guarding before any hook keeps the hook order stable.
  const currentUser = loggedInUserProp ?? CometChatUIKit.getLoggedInUser();
  // Offline support: a logout clears this list through the hub, so it renders
  // once more before the app takes it away, with the user already gone. That
  // render keeps the user the list had. With offline off it never happens.
  const lastUserRef = useRef(currentUser);
  const offlineSeenRef = useRef(false);
  if (currentUser) {
    lastUserRef.current = currentUser;
    offlineSeenRef.current ||= isOfflineOn();
  }
  const loggedInUser = currentUser ?? (offlineSeenRef.current ? lastUserRef.current : null);
  if (!loggedInUser) {
    throw new Error(
      'useCometChatMessageList requires a logged-in user; use it inside an authenticated session.'
    );
  }

  // --- Default types/categories from the active plugin registry ---
  const defaultMessageTypes = useDefaultMessageTypes();
  const defaultMessageCategories = useDefaultMessageCategories();
  const messageTypes = messageTypesProp ?? defaultMessageTypes;
  const listCategories = messageCategoriesProp ?? defaultMessageCategories;
  // hideGroupActionMessages drops `action` from the request, offline and live filters.
  const messageCategories = categoriesToRequest(
    listCategories,
    options.hideGroupActionMessages === true
  );

  // --- Reducer ---
  const [state, dispatch] = useReducer(messageListReducer, initialMessageListState);

  // --- Refs ---
  const generationRef = useRef(0);
  const managerRef = useRef<CometChatMessageListManager | null>(null);
  const isFetchingPrevRef = useRef(false);
  const isFetchingNextRef = useRef(false);
  const lastUnreadMarkedIdRef = useRef('');
  const groupRef = useRef<CometChat.Group | undefined>(group);

  // stateRef tracks current state so the useCometChatEvents handler can read it
  // without re-subscribing on every state change.
  const stateRef = useRef<CometChatMessageListState>(state);
  stateRef.current = state;

  // Keep callback refs stable so the event handler doesn't re-subscribe.
  // Store the resolved loggedInUser (prop or SDK fallback) so consumers reading
  // through the ref get the same value as the rest of the hook.
  const optionsRef = useRef(options);
  optionsRef.current = { ...options, loggedInUser };

  /**
   * Core initialization logic. Extracted so it can be called from both
   * the initialization effect and the connection/connected handler.
   */
  const initializeRef = useRef<((keepMarkedUnread?: boolean) => void) | null>(null);
  const reconnectEdgesRef = useRef<(() => void) | null>(null);
  /**
   * The view's prepend bookkeeping, for an older read the kit starts itself.
   * Set by the view's scroll hook, called by the scroll hook's reconnect edge load.
   */
  const markOlderPrependRef = useRef<(() => void) | null>(null);
  const unreadNotShownRef = useRef<CometChat.BaseMessage | null>(null);
  const markingUnreadRef = useRef<MarkedChat | null>(null);

  // --- Shared refs object (memoized so sub-hook useCallback deps stay stable) ---
  // Each individual ref is already stable (from useRef), but the container object
  // must also be stable to avoid re-creating useCallbacks on every render.
  const refs: MessageListRefs = useMemo(
    () => ({
      generationRef,
      managerRef,
      isFetchingPrevRef,
      isFetchingNextRef,
      lastUnreadMarkedIdRef,
      groupRef,
      stateRef,
      optionsRef,
      initializeRef,
      reconnectEdgesRef,
      markOlderPrependRef,
      unreadNotShownRef,
      markingUnreadRef,
      pendingMessagesMap: {},
    }),
    []
  );

  // ---------------------------------------------------------------------------
  // Sub-hooks
  // ---------------------------------------------------------------------------

  // --- Initialization ---
  useMessageListInit(
    {
      user,
      group,
      loggedInUser,
      messagesRequestBuilder,
      parentMessageId,
      startFromUnreadMessages,
      goToMessageId,
      messageTypes,
      messageCategories,
      hideGroupActionMessages: options.hideGroupActionMessages === true,
      onError,
      isAgentChat,
      loadLastAgentConversation: options.loadLastAgentConversation ?? false,
      onActiveChatChanged,
    },
    refs,
    dispatch
  );

  // --- Real-time event handling ---
  useMessageListEvents(
    {
      user,
      group,
      loggedInUser,
      messagesRequestBuilder,
      parentMessage,
      parentMessageId,
      messageTypes,
      messageCategories,
      disableSoundForMessages,
      customSoundForMessages,
      scrollToBottomOnNewMessages,
      hideReceipts,
    },
    refs,
    dispatch
  );

  // --- Message actions (delete, mark as unread, react) ---
  const { deleteMessage, markMessageAsUnread, reactToMessage } = useMessageListActions(
    {
      onError,
      onMessageDeleted,
      onConversationUpdated,
    },
    refs,
    dispatch
  );

  // --- Scroll-dependent behavior (pagination, goToMessage, scrollToBottom) ---
  const {
    fetchPrevious,
    fetchNext,
    setAtBottom,
    clearNewMessageCount,
    markConversationAsReadIfUnread,
    scrollToMessage,
    goToMessage,
    scrollToBottom,
    offlineJumpToLatest,
  } = useMessageListScroll(
    {
      user,
      group,
      messagesRequestBuilder,
      parentMessageId,
      messageTypes,
      messageCategories,
      onError,
      onConversationMarkedAsRead,
      isAgentChat,
    },
    refs,
    dispatch
  );

  // A list with no rows has no bottom to reach. Once it has finished loading at
  // the newest messages, a message it doesn't show that arrived meanwhile is
  // read here.
  const emptyAtNewest =
    state.fetchState === 'empty' && state.hasReachedLatest && isListSettled(state);
  useEffect(() => {
    if (emptyAtNewest) markConversationAsReadIfUnread();
  }, [emptyAtNewest, markConversationAsReadIfUnread]);

  // ---------------------------------------------------------------------------
  // Computed values
  // ---------------------------------------------------------------------------

  // `state.messages` is the single source of truth (pending + confirmed +
  // edited + moderated + failed all coexist in one list)
  const allMessages = state.messages;

  const isLoading = state.fetchState === 'loading';
  const isEmpty = state.fetchState === 'empty';
  const isError = state.fetchState === 'error';

  // ---------------------------------------------------------------------------
  // Visual / option / date-format bag
  // ---------------------------------------------------------------------------
  // Grouped into a single object so the View / BubbleRenderer / DateSeparator
  const {
    hideStickyDate = false,
    hideAvatar = false,
    hideGroupActionMessages = false,
    quickOptionsCount = 2,
    hideReplyOption = false,
    hideReplyInThreadOption: hideReplyInThreadOptionProp = false,
    hideThreadSubscriptionOption = false,
    hideEditMessageOption = false,
    hideDeleteMessageOption = false,
    hideCopyMessageOption = false,
    hideReactionOption = false,
    hideMessageInfoOption = false,
    hideFlagMessageOption = false,
    hideMessagePrivatelyOption = false,
    hideTranslateMessageOption = false,
    showMarkAsUnreadOption: showMarkAsUnreadOptionProp = false,
    hidePinMessageOption = false,
    hideUnpinMessageOption = false,
    hideSaveMessageOption = false,
    hideUnsaveMessageOption = false,
    separatorDateTimeFormat,
    stickyDateTimeFormat,
    messageSentAtDateTimeFormat,
    messageInfoDateTimeFormat,
    reactionsRequestBuilder,
    onReactionClick,
    onReactionListItemClick,
    messageAlignment = 1,
    showScrollbar = false,
    hideDateSeparator = false,
    onThreadRepliesClick,
    onAvatarClick,
    onEditMessage,
    onReplyMessage,
    hideFlagRemarkField = false,
    disableTruncation = false,
    hideModerationView = false,
    hideOfflineNotices = false,
    bubbleView,
    showSmartReplies = false,
    smartRepliesKeywords = ['what', 'when', 'why', 'who', 'where', 'how', '?'],
    smartRepliesDelayDuration = 10000,
    showConversationStarters = false,
    loadLastAgentConversation = false,
  } = options;

  const hideReplyInThreadOption = parentMessageId ? true : hideReplyInThreadOptionProp;
  const showMarkAsUnreadOption = parentMessageId ? false : showMarkAsUnreadOptionProp;

  const optionsBag = useMemo(
    () => ({
      hideStickyDate,
      hideAvatar,
      hideGroupActionMessages,
      hideReceipts,
      quickOptionsCount,
      hideReplyOption,
      hideReplyInThreadOption,
      hideThreadSubscriptionOption,
      hideEditMessageOption,
      hideDeleteMessageOption,
      hideCopyMessageOption,
      hideReactionOption,
      hideMessageInfoOption,
      hideFlagMessageOption,
      hideMessagePrivatelyOption,
      hideTranslateMessageOption,
      showMarkAsUnreadOption,
      hidePinMessageOption,
      hideUnpinMessageOption,
      hideSaveMessageOption,
      hideUnsaveMessageOption,
      separatorDateTimeFormat,
      stickyDateTimeFormat,
      messageSentAtDateTimeFormat,
      messageInfoDateTimeFormat,
      reactionsRequestBuilder,
      onReactionClick,
      onReactionListItemClick,
      messageAlignment,
      showScrollbar,
      hideDateSeparator,
      onThreadRepliesClick,
      onAvatarClick,
      onEditMessage,
      onReplyMessage,
      hideFlagRemarkField,
      disableTruncation,
      hideModerationView,
      hideOfflineNotices,
      isAgentChat,
      textFormatters,
      bubbleView,
      showSmartReplies,
      smartRepliesKeywords,
      smartRepliesDelayDuration,
      showConversationStarters,
      loadLastAgentConversation,
    }),
    [
      hideStickyDate,
      hideAvatar,
      hideGroupActionMessages,
      hideReceipts,
      quickOptionsCount,
      hideReplyOption,
      hideReplyInThreadOption,
      hideThreadSubscriptionOption,
      hideEditMessageOption,
      hideDeleteMessageOption,
      hideCopyMessageOption,
      hideReactionOption,
      hideMessageInfoOption,
      hideFlagMessageOption,
      hideMessagePrivatelyOption,
      hideTranslateMessageOption,
      showMarkAsUnreadOption,
      hidePinMessageOption,
      hideUnpinMessageOption,
      hideSaveMessageOption,
      hideUnsaveMessageOption,
      separatorDateTimeFormat,
      stickyDateTimeFormat,
      messageSentAtDateTimeFormat,
      messageInfoDateTimeFormat,
      reactionsRequestBuilder,
      onReactionClick,
      onReactionListItemClick,
      messageAlignment,
      showScrollbar,
      hideDateSeparator,
      onThreadRepliesClick,
      onAvatarClick,
      onEditMessage,
      onReplyMessage,
      hideFlagRemarkField,
      disableTruncation,
      hideModerationView,
      hideOfflineNotices,
      isAgentChat,
      textFormatters,
      bubbleView,
      showSmartReplies,
      smartRepliesKeywords,
      smartRepliesDelayDuration,
      showConversationStarters,
      loadLastAgentConversation,
    ]
  );

  // ---------------------------------------------------------------------------
  // Return
  // ---------------------------------------------------------------------------

  return {
    state,
    allMessages,
    loggedInUser,
    user,
    group,
    parentMessageId,
    isLoading,
    isEmpty,
    isError,
    fetchPrevious,
    fetchNext,
    deleteMessage,
    scrollToMessage,
    goToMessage,
    setAtBottom,
    clearNewMessageCount,
    markConversationAsReadIfUnread,
    markMessageAsUnread,
    reactToMessage,
    scrollToBottom,
    offlineJumpToLatest,
    markOlderPrependRef,
    hasMore: state.hasMore,
    hasMoreNewer: state.hasMoreNewer,
    hasReachedLatest: state.hasReachedLatest,
    isFetchingMore: state.isFetchingMore,
    newMessageCount: state.newMessageCount,
    unreadCount: state.unreadCount,
    isConversationRead: state.isConversationRead,
    lastReadMessageId: state.lastReadMessageId,
    error: state.error,
    isAtBottom: state.isAtBottom,
    options: optionsBag,
  };
}
