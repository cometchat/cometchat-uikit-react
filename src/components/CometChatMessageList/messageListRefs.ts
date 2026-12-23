import type { RefObject } from 'react';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import type { CometChatMessageListManager } from './CometChatMessageListManager';
import type {
  CometChatMessageListAction,
  CometChatMessageListState,
  CometChatUseMessageListOptions,
} from './CometChatMessageList.types';
import { isListSettled } from './CometChatMessageList.utils';
import { serverIdOf } from '../../utils/offline/identity';

// ---------------------------------------------------------------------------
// Shared refs type
// ---------------------------------------------------------------------------

/**
 * Shared mutable refs passed from the orchestrator hook to each sub-hook.
 *
 * These refs act as the coordination layer between sub-hooks — each sub-hook
 * reads/writes the same refs, exactly as they did when everything lived in
 * a single file. No new coupling is introduced.
 */
export interface MessageListRefs {
  /** Monotonically increasing counter to detect stale async results. */
  generationRef: RefObject<number>;
  /** The current SDK manager instance. Replaced on reconnection or scrollToBottom re-fetch. */
  managerRef: RefObject<CometChatMessageListManager | null>;
  /** Guards against concurrent fetchPrevious calls. */
  isFetchingPrevRef: RefObject<boolean>;
  /** Guards against concurrent fetchNext calls. */
  isFetchingNextRef: RefObject<boolean>;
  /** Guards against duplicate markMessageAsUnread calls for the same message. */
  lastUnreadMarkedIdRef: RefObject<string>;
  /** Tracks the current group reference for group event matching. */
  groupRef: RefObject<CometChat.Group | undefined>;
  /**
   * Tracks current reducer state so the useCometChatEvents handler can read it
   * without re-subscribing on every state change.
   */
  stateRef: RefObject<CometChatMessageListState>;
  /** Keeps callback refs stable so the event handler doesn't re-subscribe. */
  optionsRef: RefObject<CometChatUseMessageListOptions>;
  /**
   * Core initialization logic. Stored so the connection/connected handler
   * can re-run initialization on reconnection. Pass true when the list wasn't
   * reset, to keep the user's Mark as unread.
   */
  initializeRef: RefObject<((keepMarkedUnread?: boolean) => void) | null>;
  /**
   * Offline support: loads an edge that stopped at "Connect to load more" once the connection
   * returns (D84). Set by the scroll hook; the connection handler calls it.
   */
  reconnectEdgesRef?: RefObject<(() => void) | null>;
  /**
   * Records the prepend bookkeeping of an older page before it lands, so the rows the
   * user is reading stay where they are. Set by the view's scroll hook, which owns the
   * scroll container; the data hook calls it before an older read it starts itself (the
   * reconnect edge load, D84 rule 9), exactly as the top sentinel and the scroll retry
   * at a "Connect to load older messages" footer do for the reads the user starts.
   */
  markOlderPrependRef?: RefObject<(() => void) | null>;
  /**
   * The newest message from someone else that the list doesn't show and that
   * arrived unread (the user wasn't at the newest messages), or null. Reaching
   * the bottom then reads the chat, and a read held offline reaches it.
   */
  unreadNotShownRef?: RefObject<CometChat.BaseMessage | null>;
  /** The chat of a Mark as unread the server hasn't answered yet, or null. */
  markingUnreadRef?: RefObject<MarkedChat | null>;
  /**
   * Pending messages map for AI agent chat.
   * When streaming ends, these are spliced into the list replacing the run_started bubble.
   */
  pendingMessagesMap: Record<string, CometChat.BaseMessage[]>;
}

/** The chat a Mark as unread was made in. */
export interface MarkedChat {
  receiverId: string;
  receiverType: string;
}

/** Dispatch function type for the message list reducer. */
export type MessageListDispatch = React.Dispatch<CometChatMessageListAction>;

/**
 * Remember `message`, a message from someone else that the list doesn't show,
 * as unread, unless a newer one is already remembered.
 */
export function noteUnreadNotShown(
  refs: Pick<MessageListRefs, 'unreadNotShownRef'>,
  message: CometChat.BaseMessage
): void {
  const ref = refs.unreadNotShownRef;
  if (!ref) return;
  if (!ref.current || serverIdOf(message) > serverIdOf(ref.current)) ref.current = message;
}

/**
 * Whether the user is at the newest messages. The view reports "at the bottom"
 * from a marker under the last row, so a list with no rows never does: an empty
 * chat is all on screen.
 */
export function isAtNewest(
  state: Pick<CometChatMessageListState, 'hasReachedLatest' | 'isAtBottom' | 'fetchState'>
): boolean {
  return state.hasReachedLatest && (state.isAtBottom || state.fetchState === 'empty');
}

/**
 * Whether the user marked this chat unread, so nothing reads it on its own. A
 * mark still on its way counts: a read sent after it would undo it.
 */
export function keepsUnread(
  refs: Pick<MessageListRefs, 'stateRef' | 'managerRef' | 'markingUnreadRef'>
): boolean {
  if (refs.stateRef.current.markedUnreadByUser) return true;
  const marking = refs.markingUnreadRef?.current;
  const manager = refs.managerRef.current;
  return (
    !!marking &&
    !!manager &&
    marking.receiverId === manager.getReceiverId() &&
    marking.receiverType === manager.getReceiverType()
  );
}

/**
 * Whether a message the list doesn't show (or a group notice) is read as it
 * arrives, live or in a sweep: the user is at the newest messages, hasn't
 * marked the chat unread, and the list has finished loading. While a reload or
 * a jump is still loading, the state says "at the newest" before anything is on
 * screen, so the message waits until the user reaches the bottom.
 */
export function readsHiddenNow(
  refs: Pick<MessageListRefs, 'stateRef' | 'managerRef' | 'markingUnreadRef'>
): boolean {
  const state = refs.stateRef.current;
  return isAtNewest(state) && isListSettled(state) && !keepsUnread(refs);
}
