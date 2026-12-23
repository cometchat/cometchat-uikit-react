import { useEffect, useRef } from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatMessageListManager } from './CometChatMessageListManager';
import type {
  CometChatMessageListManagerOptions,
} from './CometChatMessageList.types';
import { useCometChatEvents } from '../../hooks/useCometChatEvents';
import { usePublishEvent } from '../../context/CometChatEventsContext';
import type { CometChatEvent } from '../../context/CometChatEvents.types';
import { CometChatMessageStatus } from '../../context/CometChatEvents.types';
import {
  isMessageForConversation,
  isThreadReplyForConversation,
  isReactionForConversation,
  showsLiveMessage,
} from './CometChatMessageList.utils';
import { playIncomingSound } from './CometChatMessageList.sound';
import {
  applyIncomingReplySubscription,
  writeThreadSubscribed,
  mirrorThreadSubscribed,
} from '../../utils/CometChatThreadSubscription';
import { noop, extractGroupFromEvent } from './messageListHelpers';
import { isAtNewest, keepsUnread, noteUnreadNotShown, readsHiddenNow } from './messageListRefs';
import type { MessageListRefs, MessageListDispatch } from './messageListRefs';
import { CometChatUIKitConstants } from '../../constants/CometChatUIKitConstants';
import { fetchAfterCallEnd, isCallOutcome, onRingingCallEnded } from '../../context/calls/callEndSync';
import { isKitPublishedCall } from '../../context/calls/callEvents';
import {
  startStreamingMessage,
  isStreaming as isStreamingActive,
  subscribeToStreamState,
  getStreamState,
} from '../CometChatAIAssistantChat/CometChatAIStreamingService';
import { createStreamingMessage } from '../../utils/CometChatStreamingMessageFactory';
import { isOfflineOn } from '../../utils/offline/gate';
import { newestServerId } from '../../utils/offline/reconcile';
import { localIdOf } from '../../utils/offline/identity';
import { OfflineHub } from '../../utils/offline/hub';
import {
  applyMessageSync,
  applyMessagesUpdated,
  applySendState,
  failStrandedSends,
  holdReceiptIfUnshown,
  isSwept,
  offlineStateOf,
  recoverEmptyChat,
  refreshNewestWindow,
  holdReadIfItFails,
  type OfflineListContext,
} from './messageListOffline';

// ---------------------------------------------------------------------------
// Real-time event handling sub-hook
// ---------------------------------------------------------------------------

export interface UseMessageListEventsOptions {
  user: CometChat.User | undefined;
  group: CometChat.Group | undefined;
  loggedInUser: CometChat.User;
  messagesRequestBuilder: CometChat.MessagesRequestBuilder | undefined;
  /** The thread's parent message (thread view), for stamping realtime replies. */
  parentMessage: CometChat.BaseMessage | undefined;
  parentMessageId: number | undefined;
  messageTypes: string[] | undefined;
  messageCategories: string[];
  disableSoundForMessages: boolean;
  customSoundForMessages: string | undefined;
  scrollToBottomOnNewMessages: boolean;
  hideReceipts: boolean;
}

/**
 * Real-time event handling via useCometChatEvents.
 *
 * Subscribes to SDK events and dispatches the appropriate reducer actions.
 * Handles: message received/edited/deleted, receipts, reactions, group actions,
 * and connection recovery.
 */
export function useMessageListEvents(
  options: UseMessageListEventsOptions,
  refs: MessageListRefs,
  dispatch: MessageListDispatch
): void {
  const {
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
  } = options;

  const publish = usePublishEvent();

  /** Context for one offline (ON-path) operation of this list. */
  const offlineContext = (): OfflineListContext => {
    // The manager reads each option only when it is set.
    const managerOpts: CometChatMessageListManagerOptions = {
      user,
      group,
      builder: messagesRequestBuilder,
      parentMessageId,
      messageTypes,
      messageCategories,
      isAgentChat: refs.optionsRef.current.isAgentChat,
    };
    return {
      refs,
      dispatch,
      publish,
      user,
      group,
      parentMessageId,
      loggedInUser,
      isAgentChat: refs.optionsRef.current.isAgentChat ?? false,
      messageTypes,
      messageCategories,
      ...(messagesRequestBuilder && { builder: messagesRequestBuilder }),
      makeManager: () => new CometChatMessageListManager(managerOpts),
    };
  };
  const offlineContextRef = useRef(offlineContext);
  offlineContextRef.current = offlineContext;

  /** Whether this list shows a message arriving live (see showsLiveMessage). */
  const showsLive = (message: CometChat.BaseMessage): boolean =>
    showsLiveMessage(
      {
        messageTypes,
        messageCategories,
        builder: messagesRequestBuilder,
        hideGroupActionMessages: refs.optionsRef.current.hideGroupActionMessages,
      },
      message
    );

  /**
   * Send the read receipt for a message that arrived live. With offline support
   * on, a receipt that fails is sent again after the next sync, up to this
   * message, as the list's other reads are (AC-7.4). The chat is taken now: the
   * list may show another one by the time the receipt fails.
   */
  const sendLiveRead = (message: CometChat.BaseMessage): void => {
    const manager = refs.managerRef.current;
    if (!manager) return;
    manager
      .markAsRead(message)
      .catch(isOfflineOn() ? holdReadIfItFails(offlineContextRef.current(), message) : noop);
  };

  /**
   * Someone else's message that this list doesn't show: read it now if the
   * user is at the newest messages, or else when they reach the bottom, so it
   * doesn't keep the chat unread. Threads leave receipts to the main list.
   */
  const readOrHoldNotShown = (message: CometChat.BaseMessage): void => {
    if (parentMessageId || message.getSender().getUid() === loggedInUser.getUid()) return;
    if (readsHiddenNow(refs)) {
      sendLiveRead(message);
      message.setReadAt(Math.floor(Date.now() / 1000));
      publish({ type: 'ui:message/read', message });
      refs.optionsRef.current.onMessageRead?.(message);
    } else {
      noteUnreadNotShown(refs, message);
    }
  };

  useCometChatEvents(
    (event: CometChatEvent) => {
      const currentState = refs.stateRef.current;
      const opts = refs.optionsRef.current;

      switch (event.type) {
        // --- Message received ---
        case 'message/text-received':
        case 'message/media-received':
        case 'message/custom-received':
        case 'message/interactive-received':
        case 'message/card-received':
        case 'message/ai-assistant-received': {
          const msg = event.message as CometChat.BaseMessage;

          // When an agentic message arrives (AI response), collect it in pendingMessagesMap.
          // When streaming ends, processPendingMessages() will replace the run_started bubble.
          if (
            opts.isAgentChat &&
            msg.getCategory() === CometChatUIKitConstants.MessageCategory.agentic
          ) {
            // Extract runId from the message
            const msgWithData = msg as unknown as {
              getAssistantMessageData?: () => { getRunId?: () => string };
              getToolArgumentMessageData?: () => { getRunId?: () => string };
              getToolResultMessageData?: () => { getRunId?: () => string };
            };
            const assistantData = msgWithData.getAssistantMessageData?.();
            const toolArgData = msgWithData.getToolArgumentMessageData?.();
            const toolResultData = msgWithData.getToolResultMessageData?.();
            const runId =
              assistantData?.getRunId?.() ??
              toolArgData?.getRunId?.() ??
              toolResultData?.getRunId?.() ??
              '';

            if (runId) {
              // Store in pending map
              refs.pendingMessagesMap[runId] ??= [];
              refs.pendingMessagesMap[runId].push(msg);

              const chatId = user?.getUid() ?? group?.getGuid() ?? '';
              if (!isStreamingActive(chatId)) {
                dispatch({
                  type: 'PROCESS_PENDING_MESSAGES',
                  pendingMessagesMap: refs.pendingMessagesMap,
                });
                refs.pendingMessagesMap = {};
              }
              break;
            }
          }

          // Check if this message belongs to the current conversation.
          // isMessageForConversation excludes messages from the logged-in user
          // (they normally go through the optimistic send flow). However, messages
          // sent by the logged-in user from another tab/device/backend arrive via
          // SDK events and must still be appended if they're not already in the
          // optimistic queue or confirmed message list.
          const isFromLoggedInUser = msg.getSender().getUid() === loggedInUser.getUid();
          const isForConversation = isMessageForConversation(
            msg,
            user,
            group,
            parentMessageId,
            loggedInUser.getUid()
          );

          // For own messages: check if it's already tracked (pending or confirmed).
          // If not, it came from another tab/device — treat it as a received message.
          let isOwnMessageFromElsewhere = false;
          if (isFromLoggedInUser && !isForConversation) {
            const alreadyInMessagesById = currentState.messages.some(
              m => m.getId() === msg.getId()
            );
            // Check for an in-flight pending entry by muid so we don't
            // double-render a send that is still round-tripping.
            const msgMuid = msg.getMuid() || '';
            const alreadyInMessagesByMuid =
              msgMuid !== '' && currentState.messages.some(m => m.getMuid() === msgMuid);
            isOwnMessageFromElsewhere =
              !alreadyInMessagesById &&
              !alreadyInMessagesByMuid &&
              isMessageForConversation(msg, user, group, parentMessageId, loggedInUser.getUid(), {
                excludeSender: false,
              });
          }

          // Offline support: one gate read for this event. A message the SDK's
          // catch-up sweep delivered makes no sound, gets no per-message
          // receipt and no unread +1 (UIK-SYNC-02); one read follows the sweep.
          const offlineOn = isOfflineOn();
          const swept = offlineOn && isSwept(msg);

          if (isForConversation || isOwnMessageFromElsewhere) {
            // Case 2 — the author is auto-subscribed to their own message's thread by
            // default. An own message arriving over the socket (sent from another tab/
            // device) carries threadSubscribed:false / no flag, which we don't trust;
            // derive the flag from the known default instead. Type-agnostic — covers
            // text/media/custom/interactive/card (poll, collaborative, sticker, …).
            // Placed before the reply reconciliation so a thread reply's parent-inherit
            // still wins in a thread view (Case 4 is unchanged).
            if (isFromLoggedInUser) {
              writeThreadSubscribed(msg, true);
            }
            // A socket-delivered reply carries threadSubscribed:false / no flag. In a thread
            // view we hold the authoritative parent, so stamp the reply with the
            // thread's current state (and handle a mention that subscribes me)
            // before it is appended and rendered. A no-op for non-thread messages.
            applyIncomingReplySubscription({
              reply: msg,
              parentMessage,
              loggedInUserUid: loggedInUser.getUid(),
              publish,
            });

            // A message this list never loads isn't added live: no row, count
            // or sound. Its receipts below still go out: the chat is open.
            const shown = showsLive(msg);

            // hasReachedLatest check is done by the reducer
            if (shown) {
              dispatch({
                type: 'MESSAGE_RECEIVED',
                message: msg,
                fromLoggedInUser: isOwnMessageFromElsewhere,
                ...(offlineOn && { offline: { swept } }),
              });
            }

            if (!isFromLoggedInUser && !msg.getDeliveredAt() && !swept) {
              refs.managerRef.current?.markAsDelivered(msg).catch(noop);
            }

            // If this is our own message (from another tab/device) AND we had
            // manually marked unread in this session, clear that state and mark
            // the conversation as read. The banner stays visible.
            if (isOwnMessageFromElsewhere && currentState.markedUnreadByUser) {
              refs.managerRef.current?.markConversationAsRead().catch(noop);
              dispatch({ type: 'SET_MARKED_UNREAD_BY_USER', value: false });
              dispatch({ type: 'SET_UNREAD_COUNT', count: 0 });
              dispatch({ type: 'SET_CONVERSATION_READ' });
            }

            if (shown && !disableSoundForMessages && !isOwnMessageFromElsewhere && !swept) {
              playIncomingSound(customSoundForMessages);
            }

            // Mark as read if at bottom and at latest, but NOT if user manually
            // marked unread, and NEVER on our own messages (from another tab/device
            // or our own optimistic send bouncing back).
            const readNow =
              !isOwnMessageFromElsewhere &&
              !swept &&
              isAtNewest(currentState) &&
              !keepsUnread(refs);
            // A hidden message left unread: reaching the bottom reads it.
            if (!shown && !readNow && !isFromLoggedInUser && !swept) {
              noteUnreadNotShown(refs, msg);
            }
            if (readNow) {
              sendLiveRead(msg);
              // Set readAt locally so markConversationAsReadIfUnread won't re-trigger
              const now = Math.floor(Date.now() / 1000);
              msg.setReadAt(now);
              // Publish ui:message/read so other components (thread header, conversations list) can react
              publish({ type: 'ui:message/read', message: msg });
              opts.onMessageRead?.(msg);
            }

            // scrollToBottomOnNewMessages force-scroll
            if (shown && scrollToBottomOnNewMessages) {
              dispatch({ type: 'SET_AT_BOTTOM', isAtBottom: true });
            }
          } else if (isThreadReplyForConversation(msg, user, group)) {
            // Thread reply — update reply count on parent. A swept reply is
            // already counted in the parent the sweep delivers.
            if (!disableSoundForMessages && !swept) {
              playIncomingSound(customSoundForMessages);
            }
            if (!swept) {
              dispatch({
                type: 'UPDATE_REPLY_COUNT',
                parentMessageId: msg.getParentMessageId(),
              });
            }

            // Case 3 — a reply from someone else that @mentions me subscribes me
            // to the thread. The reply isn't displayed in the main list (no parent
            // held), so this only flips the mounted surfaces via the mirror.
            applyIncomingReplySubscription({
              reply: msg,
              parentMessage,
              loggedInUserUid: loggedInUser.getUid(),
              publish,
            });
          }
          break;
        }

        // --- Message edited ---
        case 'message/edited': {
          const msg = event.message;
          const isForConv = isMessageForConversation(
            msg,
            user,
            group,
            parentMessageId,
            loggedInUser.getUid()
          );
          const isOwnEdit = msg.getSender().getUid() === loggedInUser.getUid();
          // Include own edits (sender exclusion in isMessageForConversation would reject them)
          if (isForConv || isOwnEdit) {
            // Clone to ensure a new reference for React re-render
            const clonedMsg = Object.assign(
              Object.create(Object.getPrototypeOf(msg) as object),
              msg
            ) as CometChat.BaseMessage;
            dispatch({ type: 'MESSAGE_EDITED', message: clonedMsg });
          }

          // Edit-mention — an edited thread reply that @mentions me subscribes me to the
          // parent (server-side), whoever edited it (mine or someone else's) and whether
          // the mention was just added or preserved. Runs regardless of panel open, via
          // the same reconciliation as an arriving reply — but with
          // ownAuthorshipSubscribes:false, since editing my own message does NOT
          // re-subscribe me (only a mention does). A no-op on top-level / non-thread
          // edits, so a top-level mention never subscribes.
          if (isForConv || isThreadReplyForConversation(msg, user, group)) {
            applyIncomingReplySubscription({
              reply: msg,
              parentMessage,
              loggedInUserUid: loggedInUser.getUid(),
              publish,
              ownAuthorshipSubscribes: false,
            });
          }
          break;
        }

        // --- Pin / Save ---
        // Pin is broadcast to every member; save is private to the acting user's
        // own devices. The `ui:*` variants are this tab's optimistic flip, which
        // mutates the message in place and so still needs a dispatch to re-render.
        // All four are idempotent — state is read off the message, never toggled.
        case 'message/pinned':
        case 'message/unpinned':
        case 'ui:message/pin-changed': {
          dispatch({ type: 'MESSAGE_PIN_SAVE_UPDATE', message: event.message, scope: 'pin' });
          break;
        }

        case 'message/saved':
        case 'message/unsaved':
        case 'ui:message/save-changed': {
          dispatch({ type: 'MESSAGE_PIN_SAVE_UPDATE', message: event.message, scope: 'save' });
          break;
        }

        // --- Message deleted ---
        case 'message/deleted': {
          const msg = event.message;
          // Include own deletes (sender exclusion in isMessageForConversation would reject them)
          if (
            isMessageForConversation(msg, user, group, parentMessageId, loggedInUser.getUid()) ||
            msg.getSender().getUid() === loggedInUser.getUid()
          ) {
            dispatch({ type: 'MESSAGE_DELETED', message: msg });
            opts.onMessageDeleted?.(msg);
          }
          break;
        }

        // --- Message moderated ---
        // Server-pushed update when AI/manual moderation changes a message's
        // moderationStatus (approved / disapproved). replace in place by id,
        // but the reducer guards against downgrading a disapproved message.
        case 'message/moderated': {
          const msg = event.message;
          if (
            isMessageForConversation(msg, user, group, parentMessageId, loggedInUser.getUid()) ||
            msg.getSender().getUid() === loggedInUser.getUid()
          ) {
            dispatch({ type: 'MESSAGE_MODERATED', message: msg });
          }
          break;
        }

        // --- Receipts (gated by hideReceipts) ---
        case 'receipt/delivered':
        case 'receipt/read':
        case 'receipt/delivered-to-all':
        case 'receipt/read-by-all': {
          if (hideReceipts) {
            break;
          }
          const receipt = event.receipt;
          const isBroadcast =
            event.type === 'receipt/delivered-to-all' || event.type === 'receipt/read-by-all';
          const inGroupChat = group != null;

          // Filter by conversation kind: groups only use broadcast receipts,
          // 1:1 chats only use per-user receipts.
          if (inGroupChat !== isBroadcast) {
            break;
          }

          // Filter by conversation target: skip receipts that belong to a
          // different chat (SDK fires listeners globally per connection).
          const receiptReceiverType = receipt.getReceiverType();
          if (inGroupChat) {
            const receiver = receipt.getReceiver() as unknown;
            const guid =
              typeof receiver === 'string'
                ? receiver
                : (receiver as { getGuid?: () => string } | null)?.getGuid?.();
            if (receiptReceiverType !== 'group' || guid !== group.getGuid()) {
              break;
            }
          } else if (user) {
            const receiver = receipt.getReceiver() as unknown;
            const receiverUid = typeof receiver === 'string' ? receiver : undefined;
            const senderUid = receipt.getSender().getUid();
            if (receiverUid !== loggedInUser.getUid() || senderUid !== user.getUid()) {
              break;
            }
          }

          const receiptType =
            event.type === 'receipt/delivered' || event.type === 'receipt/delivered-to-all'
              ? 'delivered'
              : 'read';
          const receiptMessageId = parseInt(receipt.getMessageId(), 10);
          const receiptTimestamp =
            receiptType === 'delivered' ? receipt.getDeliveredAt() : receipt.getReadAt();
          // Offline support: unsent rows never show a receipt, and a receipt
          // for an id whose ack has not landed is held until it does.
          const offlineReceipt = isOfflineOn();
          if (offlineReceipt) {
            holdReceiptIfUnshown({ refs }, receiptMessageId, receiptType, receiptTimestamp);
          }
          dispatch({
            type: 'RECEIPT_UPDATE',
            receiptType,
            messageId: receiptMessageId,
            timestamp: receiptTimestamp,
            loggedInUserId: loggedInUser.getUid(),
            ...(offlineReceipt && { offline: true }),
          });
          break;
        }

        // --- Reactions ---
        case 'reaction/added':
        case 'reaction/removed': {
          const reactionEvent = event.event;
          if (isReactionForConversation(reactionEvent, user, group, parentMessageId)) {
            const rawMessageId = reactionEvent.getReaction().getMessageId();
            // SDK may return string despite number type annotation
            const messageId =
              typeof rawMessageId === 'string' ? parseInt(rawMessageId, 10) : rawMessageId;
            const existingMsg = currentState.messages.find(
              m => String(m.getId()) === String(messageId)
            );
            if (existingMsg) {
              const action =
                event.type === 'reaction/added'
                  ? CometChat.REACTION_ACTION.REACTION_ADDED
                  : CometChat.REACTION_ACTION.REACTION_REMOVED;
              const updatedMsg = CometChat.CometChatHelper.updateMessageWithReactionInfo(
                existingMsg,
                reactionEvent.getReaction(),
                action
              ) as CometChat.BaseMessage;
              dispatch({
                type: 'REACTION_UPDATE',
                messageId,
                reactions: updatedMsg.getReactions(),
              });
            }
          }
          break;
        }

        // --- Group actions ---
        case 'group/member-joined':
        case 'group/member-left':
        case 'group/member-kicked':
        case 'group/member-banned':
        case 'group/member-unbanned':
        case 'group/member-added':
        case 'group/member-scope-changed': {
          const actionMsg = event.action;
          const eventGroup = extractGroupFromEvent(event);

          // Update group reference
          if (eventGroup && group?.getGuid() === eventGroup.getGuid()) {
            refs.groupRef.current = eventGroup;
            dispatch({ type: 'UPDATE_GROUP_REFERENCE', group: eventGroup });

            // At the newest messages the notice is read, shown or not, or it
            // alone keeps the chat unread. Threads leave receipts to the main list.
            // A notice that the user was removed from the group isn't read: they
            // are no longer a member there.
            const notice = actionMsg as CometChat.BaseMessage;
            const removedUser =
              event.type === 'group/member-kicked'
                ? event.kickedUser
                : event.type === 'group/member-banned'
                  ? event.bannedUser
                  : undefined;
            const noticeFromOther =
              notice.getSender().getUid() !== loggedInUser.getUid() &&
              removedUser?.getUid() !== loggedInUser.getUid();
            const noticeReadNow = !parentMessageId && readsHiddenNow(refs) && noticeFromOther;
            if (noticeReadNow) {
              sendLiveRead(notice);
              notice.setReadAt(Math.floor(Date.now() / 1000));
              publish({ type: 'ui:message/read', message: notice });
              opts.onMessageRead?.(notice);
            }

            // Threads, and lists that filter out or hide action messages, take
            // only the group reference.
            if (parentMessageId) break;
            if (!showsLive(notice)) {
              // A hidden notice left unread: reaching the bottom reads it.
              if (noticeFromOther && !noticeReadNow) noteUnreadNotShown(refs, notice);
              break;
            }

            // Add action message to list (sorted by identity with offline on)
            dispatch({
              type: 'MESSAGE_RECEIVED',
              message: notice,
              ...(isOfflineOn() && { offline: { swept: false } }),
            });

            // Scroll/unread behavior same as regular messages
            if (scrollToBottomOnNewMessages || currentState.isAtBottom) {
              dispatch({ type: 'SET_AT_BOTTOM', isAtBottom: true });
            }
          }
          break;
        }

        // --- Connection recovery ---
        case 'connection/connected': {
          // Offline support: the SDK's catch-up sweep delivers what was missed
          // (outbox flush → conversations → changelog); the list makes no
          // fetch of its own (UIK-SYNC-01). It consumes the sweep via the hub.
          if (isOfflineOn()) {
            // A "Connect to load more" footer now loads on scroll as well as on tap
            // (UIK-READ-03), and a blocked edge loads its page once by itself (D84).
            dispatch({ type: 'OFFLINE_CONNECTED' });
            recoverEmptyChat(offlineContextRef.current());
            refs.reconnectEdgesRef?.current?.();
            break;
          }
          // Offline turned off mid-session (kill switch): un-acked rows the
          // offline path left behind turn failed (direct), with a notice.
          failStrandedSends(offlineContextRef.current());

          // Do NOT reset/clear the list — that causes a blank screen.
          const messages = currentState.messages;
          const manager = refs.managerRef.current;
          if (!manager || messages.length === 0) {
            // No messages loaded yet — fall back to full re-init
            refs.generationRef.current += 1;
            dispatch({ type: 'RESET' });

            // A fresh manager with the list's request configuration.
            refs.managerRef.current = offlineContextRef.current().makeManager();

            if (refs.initializeRef.current) {
              refs.initializeRef.current();
            }
            break;
          }

          // Fetch newer messages from the newest row the server knows. An
          // un-acked own send (id 0) or a streaming placeholder (negative id)
          // at the bottom must not skip the catch-up.
          let lastMsgId = 0;
          for (let i = messages.length - 1; i >= 0; i--) {
            const id = Number(messages[i]?.getId());
            if (id > 0) {
              lastMsgId = id;
              break;
            }
          }
          if (lastMsgId > 0) {
            manager.initNextRequest(lastMsgId);
            const gen = refs.generationRef.current;

            const fetchMissed = async () => {
              try {
                const newMessages = await manager.fetchNext();
                if (refs.generationRef.current !== gen) return;

                if (newMessages.length > 0) {
                  const full = newMessages.length >= manager.getPageLimit();
                  dispatch({
                    type: 'FETCH_NEXT_SUCCESS',
                    messages: newMessages,
                    hasMoreNewer: full,
                  });

                  // If no more newer messages, we've caught up
                  if (!full) {
                    dispatch({ type: 'SET_HAS_REACHED_LATEST', hasReachedLatest: true });
                  }
                }
              } catch {
                // On failure, fall back to full re-init
                refs.generationRef.current += 1;
                dispatch({ type: 'RESET' });

                refs.managerRef.current = offlineContextRef.current().makeManager();

                if (refs.initializeRef.current) {
                  refs.initializeRef.current();
                }
              }
            };

            void fetchMissed();
          }
          break;
        }

        // --- Call events ---
        case 'call/incoming':
        case 'call/accepted':
        case 'call/rejected':
        case 'call/cancelled':
        case 'call/ended': {
          const callMsg = event.call;
          // The ringing flow's own copy: the list fetches the call's messages when it ends.
          if (isKitPublishedCall(callMsg)) break;
          if (
            !isMessageForConversation(callMsg, user, group, parentMessageId, loggedInUser.getUid(), {
              excludeSender: false,
            })
          ) {
            break;
          }
          if (showsLive(callMsg)) {
            // With offline on, sorted by identity like other live messages: below the sent rows.
            dispatch({
              type: 'MESSAGE_RECEIVED',
              message: callMsg,
              ...(isOfflineOn() && { offline: { swept: false } }),
            });
          } else {
            readOrHoldNotShown(callMsg);
          }
          break;
        }

        // --- UI Events: message sent by local composer (optimistic flow) ---
        case 'ui:message/sent': {
          const msg = event.message;
          // Offline support: an own message the SDK has given a local handle is
          // on the offline path; the hub's send-state channel places its row
          // (by identity, in sorted place). Everything else here still runs.
          const offlineOnForThisSend = isOfflineOn();
          const placedByOfflineHub = offlineOnForThisSend && localIdOf(msg) !== '';
          // Kill switch, at the next operation: a send made with offline off
          // turns the rows the offline path left unsent failed (direct).
          if (!offlineOnForThisSend && event.status === CometChatMessageStatus.inprogress) {
            failStrandedSends(offlineContextRef.current());
          }

          // Case 2 — sending any message auto-subscribes the author to its thread.
          // Stamp the outgoing message's own flag so it shows subscribed in realtime,
          // without depending on the send response carrying it. This event is the
          // single same-device display choke point for every send that publishes it
          // (text, media, batch, sticker, custom). An errored send created no thread,
          // so skip it. `msg` is always authored by the logged-in user here.
          if (event.status !== CometChatMessageStatus.error) {
            writeThreadSubscribed(msg, true);
          }

          // inprogress: add the pending message immediately (optimistic display)
          if (event.status === CometChatMessageStatus.inprogress) {
            const isForConv = isMessageForConversation(
              msg,
              user,
              group,
              parentMessageId,
              loggedInUser.getUid(),
              { excludeSender: false, isAgentChat: opts.isAgentChat ?? false }
            );
            if (!isForConv) break;

            // In agent chat, do NOT remove the completed streaming bubble — it holds
            // the previous AI response.
            // In our flow, no SDK message arrives — the streaming bubble IS the final
            // response. The bubble component snapshots its text when streaming ends,
            // so it renders independently of the global stream state.
            // A new streaming bubble is added on 'success' for the next response.

            const muid = msg.getMuid() || '';
            if (muid && !placedByOfflineHub) {
              const currentState = refs.stateRef.current;

              if (!currentState.hasReachedLatest) {
                break;
              }

              dispatch({ type: 'MESSAGE_SEND_START', muid, message: msg });
              dispatch({ type: 'SET_AT_BOTTOM', isAtBottom: true });
            }
            break;
          }

          if (event.status === CometChatMessageStatus.error) {
            // Scope the errored/rejected message to the list it belongs to so a
            // thread-level rejection doesn't leak into the main list (and vice
            // versa). We check ONLY the thread scoping here — mirroring
            // isMessageForConversation()'s parent logic — and deliberately skip
            // its receiver matching, because the SDK may clear receiverId on
            // failure, which would wrongly reject a valid same-conversation error.
            // parentMessageId, unlike receiverId, is set by the composer before
            // publishing and is not cleared on failure.
            const msgParentId = msg.getParentMessageId() || 0;
            if (parentMessageId) {
              // Thread list: accept only its own thread's messages.
              if (msgParentId !== parentMessageId) break;
            } else if (msgParentId && !(opts.isAgentChat ?? false)) {
              // Main list: reject thread replies (agent chat shows them inline).
              break;
            }

            const errorMuid = msg.getMuid() || '';
            if (errorMuid && !placedByOfflineHub) {
              dispatch({
                type: 'MESSAGE_SEND_ERROR',
                muid: errorMuid,
                message: msg,
                error: 'Send failed',
              });
            }
            break;
          }

          // Case 4 (same device) — an own threaded send subscribes the author to the
          // parent thread. Mirror the flip on success (a failed send, handled above,
          // created no thread) so the thread header/parent bubble agree — from
          // whichever list (thread or main) is mounted; idempotent, so overlap is
          // harmless. This is the single display-side home for the mirror; the send
          // sites (composer/sticker) no longer do it.
          const sentParentId = msg.getParentMessageId() || 0;
          if (sentParentId) {
            mirrorThreadSubscribed(sentParentId, publish);
          }

          // Check if this message belongs to the current conversation.
          // Pass isAgentChat so thread replies are not rejected in agent chat mode
          const isForConv = isMessageForConversation(
            msg,
            user,
            group,
            parentMessageId,
            loggedInUser.getUid(),
            { excludeSender: false, isAgentChat: opts.isAgentChat ?? false }
          );
          // For error events, skip the conversation check — the SDK may clear
          // receiverId on failure. The message was already added via inprogress.
          if (
            !isForConv &&
            (event.status as CometChatMessageStatus) !== CometChatMessageStatus.error
          ) {
            // Not for this list — but check if it's a thread reply for this conversation
            // (main list needs to update reply count when a thread reply is sent locally)
            if (isThreadReplyForConversation(msg, user, group)) {
              dispatch({ type: 'UPDATE_REPLY_COUNT', parentMessageId: msg.getParentMessageId() });
            }
            break;
          }

          // Replace the pending (optimistic) message with the confirmed one.
          const msgMuid = msg.getMuid() || '';
          const hasByMuid =
            msgMuid !== '' && currentState.messages.some(m => m.getMuid() === msgMuid);

          if (placedByOfflineHub) {
            // Placed by the hub's send-state channel.
          } else if (hasByMuid && msgMuid) {
            dispatch({ type: 'MESSAGE_SEND_SUCCESS', muid: msgMuid, confirmedMessage: msg });
          } else {
            // No pending found by muid — check by id to avoid duplicating
            const alreadyByIdInReducer = currentState.messages.some(
              m => m.getId() && String(m.getId()) === String(msg.getId())
            );
            if (!alreadyByIdInReducer) {
              dispatch({ type: 'MESSAGE_RECEIVED', message: msg, fromLoggedInUser: true });
            }
          }

          // In agent chat: after adding the sent message, add a streaming bubble placeholder.
          // The streaming bubble (run_started type) shows "Thinking..." while the AI generates a response.
          if (opts.isAgentChat && currentState.messages.length > 0) {
            const chatId = msg.getReceiverId();
            const msgId = msg.getId() || Date.now();
            startStreamingMessage(chatId, msgId);

            const agentUser = user;
            if (agentUser) {
              const streamingMsg = createStreamingMessage({
                originalMessageId: msgId,
                sender: agentUser,
                receiver: loggedInUser,
                chatId,
              });

              dispatch({
                type: 'ADD_STREAMING_BUBBLE',
                message: streamingMsg,
              });

              // Force scroll to bottom so the "Thinking..." bubble is visible
              dispatch({ type: 'SET_AT_BOTTOM', isAtBottom: true });
            }
          }

          // Auto-scroll if at bottom
          if (currentState.isAtBottom && currentState.hasReachedLatest) {
            dispatch({ type: 'SET_AT_BOTTOM', isAtBottom: true });
          }

          // Clear unread state when the user sends a message
          if (currentState.markedUnreadByUser) {
            refs.managerRef.current?.markConversationAsRead().catch(() => {
              /* non-fatal */
            });
            dispatch({ type: 'SET_MARKED_UNREAD_BY_USER', value: false });
            dispatch({ type: 'SET_UNREAD_COUNT', count: 0 });
            dispatch({ type: 'SET_CONVERSATION_READ' });
          }

          break;
        }

        // --- UI Events: message edited by local composer ---
        // Only react to 'success' status (the confirmed edit from the SDK).
        // 'inprogress' means the composer entered edit mode — no list update needed.
        // 'error'/'cancelled' means the edit failed or was cancelled — no list update.
        case 'ui:compose/edit': {
          if (event.status !== CometChatMessageStatus.success) break;
          const msg = event.message;
          dispatch({ type: 'MESSAGE_EDITED', message: msg });

          // Edit-mention (my OWN edit, same device) — editing my reply to (re)mention
          // me subscribes me to the parent. My own edit publishes ui:compose/edit
          // (someone else's arrives as message/edited over the socket), so the same
          // reconciliation must run here too. Own authorship alone doesn't re-subscribe
          // on an edit (ownAuthorshipSubscribes:false) — only the mention does.
          // isThreadReplyForConversation includes my own messages (receiver match) and
          // is false for top-level, so a top-level edit-mention never subscribes.
          if (isThreadReplyForConversation(msg, user, group)) {
            applyIncomingReplySubscription({
              reply: msg,
              parentMessage,
              loggedInUserUid: loggedInUser.getUid(),
              publish,
              ownAuthorshipSubscribes: false,
            });
          }
          break;
        }

        // --- UI Events: group actions performed locally (from GroupMembers component) ---
        case 'ui:group/member-added':
        case 'ui:group/member-kicked':
        case 'ui:group/member-banned':
        case 'ui:group/member-unbanned':
        case 'ui:group/member-scope-changed':
        case 'ui:group/left': {
          // Only handle if this is the same group
          // eslint-disable-next-line @typescript-eslint/prefer-optional-chain
          if (!group || event.group.getGuid() !== group.getGuid()) break;
          if (parentMessageId) break; // Don't add action messages in thread mode

          // Update group reference
          refs.groupRef.current = event.group;
          dispatch({ type: 'UPDATE_GROUP_REFERENCE', group: event.group });

          // Add the action message(s), unless the list filters or hides them.
          const actionMessages = (
            event.type === 'ui:group/member-added'
              ? event.messages
              : 'message' in event
                ? [event.message]
                : []
          ) as CometChat.BaseMessage[];
          let added = false;
          for (const actionMsg of actionMessages) {
            if (!showsLive(actionMsg)) continue;
            dispatch({
              type: 'MESSAGE_RECEIVED',
              message: actionMsg,
              isLocalGroupAction: true,
              // The user's own action, from this app's group screens.
              ownAction: true,
            });
            added = true;
          }

          // Scroll behavior
          if (added && (scrollToBottomOnNewMessages || currentState.isAtBottom)) {
            dispatch({ type: 'SET_AT_BOTTOM', isAtBottom: true });
          }
          break;
        }

        // --- UI Events: group ownership changed ---
        case 'ui:group/ownership-changed': {
          // eslint-disable-next-line @typescript-eslint/prefer-optional-chain
          if (!group || event.group.getGuid() !== group.getGuid()) break;
          refs.groupRef.current = event.group;
          dispatch({ type: 'UPDATE_GROUP_REFERENCE', group: event.group });
          break;
        }

        // --- UI Events: call actions performed locally ---
        // The user's own call actions are never counted as new (ownAction).
        case 'ui:call/outgoing':
        case 'ui:call/accepted':
        case 'ui:call/rejected': {
          const call = event.call;
          if (
            isMessageForConversation(call, user, group, parentMessageId, loggedInUser.getUid(), {
              excludeSender: false,
            })
          ) {
            if (showsLive(call)) {
              dispatch({ type: 'MESSAGE_RECEIVED', message: call, ownAction: true });
            } else {
              // A call someone else started, answered here.
              readOrHoldNotShown(call);
            }
          }
          break;
        }

        case 'ui:call/ended': {
          if (event.call) {
            const call = event.call;
            if (
              isMessageForConversation(call, user, group, parentMessageId, loggedInUser.getUid(), {
                excludeSender: false,
              })
            ) {
              if (showsLive(call)) {
                dispatch({ type: 'MESSAGE_RECEIVED', message: call, ownAction: true });
              } else {
                readOrHoldNotShown(call);
              }
            }
          }
          break;
        }

        default:
          break;
      }
    },
    [
      user?.getUid(),
      group?.getGuid(),
      parentMessageId,
      loggedInUser.getUid(),
      disableSoundForMessages,
      customSoundForMessages,
      scrollToBottomOnNewMessages,
      hideReceipts,
    ]
  );

  // --- Offline support: the hub's private channels (inert with offline off) ---
  useEffect(() => {
    const hub = OfflineHub.getInstance();
    const ctx = () => offlineContextRef.current();
    const unsubscribers = [
      hub.sendState.subscribe(event => {
        applySendState(ctx(), event);
      }),
      hub.messageSync.subscribe(event => {
        applyMessageSync(ctx(), event, refs.optionsRef.current.hideGroupActionMessages ?? false);
      }),
      hub.messagesUpdated.subscribe(event => {
        applyMessagesUpdated(ctx(), event);
      }),
      hub.syncFailed.subscribe(event => {
        // A failed message sweep: refresh the newest window once (README §3.7).
        if (event.phase === 'message' && event.gen === hub.gen) void refreshNewestWindow(ctx());
      }),
      hub.session.subscribe(() => {
        // Logout, user switch or cache reset: drop this list's rows so no
        // frame of the old session's data is shown. Only a list that used the
        // offline path reacts, so logout with offline off is unchanged.
        const offlineState = offlineStateOf(refs);
        if (!offlineState.used) return;
        offlineState.held.clear();
        refs.generationRef.current += 1;
        dispatch({ type: 'RESET' });
      }),
      hub.login.subscribe(() => {
        // Another user is signed in now (a user switch, or a login after the
        // logout that cleared this list): load this chat for them, instead of
        // staying on the blank frame `session` left until the list is
        // remounted. Only a list that used the offline path cleared itself.
        const offlineState = offlineStateOf(refs);
        if (!offlineState.used) return;
        // Except when the chat on screen is the user who just signed in: after a
        // switch from A to B, a list still pointed at B would load B's chat with
        // themselves. It stays cleared until the app points it at a chat for the
        // new user (Aanshi Q2 on #2460).
        const peerUid = refs.optionsRef.current.user?.getUid();
        const signedInUid = hub.signedInUid;
        if (peerUid && signedInUid && peerUid === signedInUid) return;
        const fresh = ctx().makeManager();
        refs.generationRef.current += 1;
        dispatch({ type: 'RESET' });
        refs.managerRef.current = fresh;
        refs.initializeRef.current?.();
      }),
      hub.cacheReset.subscribe(() => {
        // Everything shown came from the old cache: reload, two-phase.
        const fresh = ctx().makeManager();
        refs.generationRef.current += 1;
        dispatch({ type: 'RESET' });
        refs.managerRef.current = fresh;
        refs.initializeRef.current?.();
      }),
    ];
    return () => {
      unsubscribers.forEach(stop => {
        stop();
      });
    };
  }, [refs, dispatch]);

  // Subscribe to streaming state changes.
  const chatId = user?.getUid() ?? group?.getGuid() ?? '';
  const wasStreamingRef = useRef(false);
  useEffect(() => {
    if (!chatId) return;

    const unsubscribe = subscribeToStreamState(chatId, () => {
      const state = getStreamState(chatId);
      const isCurrentlyStreaming = state.hasStarted && !state.isComplete;

      // process pending messages whenever streaming transitions from
      // active → inactive (whether by run_finished setting isComplete=true, or by
      // stopStreamingMessage deleting the state entirely).
      if (wasStreamingRef.current && !isCurrentlyStreaming) {
        const pendingMap = refs.pendingMessagesMap;
        if (Object.keys(pendingMap).length > 0) {
          dispatch({ type: 'PROCESS_PENDING_MESSAGES', pendingMessagesMap: pendingMap });
          refs.pendingMessagesMap = {};
        }
        // If no pending SDK messages, the streaming bubble keeps its own
        // snapshotted text (handled inside CometChatStreamMessageBubble).
      }

      wasStreamingRef.current = isCurrentlyStreaming;
    });

    return () => {
      unsubscribe();
      refs.pendingMessagesMap = {};
    };
  }, [chatId, dispatch, refs]);

  // A ringing-flow call in this chat ended: its later call messages reach no tab, so fetch the
  // messages after the last one shown, as after a reconnect, until the call's outcome is there.
  const loggedInUid = loggedInUser.getUid();
  useEffect(() => {
    const stops: (() => void)[] = [];
    const unsubscribe = onRingingCallEnded(call => {
      if (
        !isMessageForConversation(call, user, group, parentMessageId, loggedInUid, {
          excludeSender: false,
        })
      ) {
        return;
      }
      const sessionId = call.getSessionId();
      stops.push(
        fetchAfterCallEnd(async () => {
          const state = refs.stateRef.current;
          const manager = refs.managerRef.current;
          // From the newest message the server has: an own message still sending (id 0) or a
          // streaming placeholder (a negative id) may be at the bottom.
          const lastId = newestServerId(state.messages);
          // Only when the newest messages are shown: otherwise they load on scrolling down.
          if (!manager || !lastId || !state.hasReachedLatest) return true;
          const generation = refs.generationRef.current;
          manager.initNextRequest(lastId);
          const newer = await manager.fetchNext();
          if (refs.generationRef.current !== generation) return true;
          if (newer.length > 0) {
            const more = newer.length >= manager.getPageLimit();
            if (isOfflineOn()) {
              // Offline support keeps unsent messages at the bottom: the call's rows go into their
              // sorted place above them, not after them.
              dispatch({ type: 'OFFLINE_UPSERT', messages: newer });
              if (more) dispatch({ type: 'FETCH_NEXT_SUCCESS', messages: [], hasMoreNewer: true });
            } else {
              // A copy of a message still sending folds into its row (the reducer matches the muid).
              dispatch({ type: 'FETCH_NEXT_SUCCESS', messages: newer, hasMoreNewer: more });
            }
            if (!more) dispatch({ type: 'SET_HAS_REACHED_LATEST', hasReachedLatest: true });
          }
          // Nothing marks a call's messages read as they land, so mark the chat read here, as a live
          // message is marked: the list is at the bottom with the newest messages, the user hasn't
          // marked it unread, and someone else's message is still unread.
          const onScreen =
            !parentMessageId &&
            state.isAtBottom &&
            !state.markedUnreadByUser &&
            newer.length < manager.getPageLimit();
          const unread = onScreen ? newestFromOthers([...state.messages, ...newer], loggedInUid) : undefined;
          if (unread && !unread.getReadAt()) {
            manager.markConversationAsRead().catch(noop);
            unread.setReadAt(Math.floor(Date.now() / 1000));
            dispatch({ type: 'SET_CONVERSATION_READ' });
            publish({ type: 'ui:conversation/read', conversationId: unread.getConversationId() });
            const onConversationRead = refs.optionsRef.current.onConversationMarkedAsRead;
            if (onConversationRead) manager.getConversation().then(onConversationRead, noop);
          }
          return newer.some(message => isCallOutcome(message, sessionId));
        })
      );
    });
    return () => {
      unsubscribe();
      stops.forEach(stop => {
        stop();
      });
    };
  }, [user, group, parentMessageId, loggedInUid, dispatch, refs, publish]);
}

/** The newest of `messages` that someone other than `myUid` sent. */
function newestFromOthers(
  messages: CometChat.BaseMessage[],
  myUid: string
): CometChat.BaseMessage | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message && message.getSender().getUid() !== myUid) return message;
  }
  return undefined;
}
