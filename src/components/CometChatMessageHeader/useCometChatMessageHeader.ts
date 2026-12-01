/**
 * useCometChatMessageHeader — data hook for the message header component.
 *
 * Orchestrates the Manager (SDK listeners), Reducer (state), and exposes
 * a clean API for the Provider and UI sub-components.
 *
 * Responsibilities:
 * - Initializes state from user/group props
 * - Attaches SDK listeners (user status, typing, group member, connection)
 * - Manages typing timeout auto-clear (2 seconds)
 * - Connection recovery (re-attaches listeners on reconnect)
 *
 * Call logic has been moved to the standalone CometChatCallButtons component.
 */

import { useCallback, useEffect, useId, useReducer, useRef } from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { messageHeaderReducer, initialMessageHeaderState } from './CometChatMessageHeader.reducer';
import {
  attachUserStatusListener,
  attachTypingListener,
  attachGroupMemberListener,
  attachConnectionListener,
} from './CometChatMessageHeaderManager';
import { useLoggedInUser } from '../../hooks/useLoggedInUser';
import { useCometChatEvents } from '../../hooks/useCometChatEvents';
import { useLocale } from '../../context/locale/LocaleContext';
import { fillTemplate } from '../../utils/fillTemplate';
import { formatLocaleNumber } from '../../resources/CometChatLocalize/dateFormat.utils';
import { OfflineHub } from '../../utils/offline/hub';
import {
  runGroupListener,
  sweptGroupEventsForUser,
  type GroupListenerCallbacks,
} from '../../utils/offline/groupActions';

const TYPING_TIMEOUT_MS = 2000;

export interface CometChatUseCometChatMessageHeaderOptions {
  user?: CometChat.User;
  group?: CometChat.Group;
  hideUserStatus?: boolean;
  onError?: ((error: CometChat.CometChatException) => void) | null;
}

export function useCometChatMessageHeader(options: CometChatUseCometChatMessageHeaderOptions) {
  const { user, group, hideUserStatus = false } = options;
  const [state, dispatch] = useReducer(messageHeaderReducer, initialMessageHeaderState);
  const instanceId = useId();
  const loggedInUser = useLoggedInUser();
  const { getLocalizedString, dateLocaleLanguage } = useLocale();
  const loggedInUserIdRef = useRef<string | null>(null);
  loggedInUserIdRef.current = loggedInUser?.getUid() ?? null;

  // Typing timeout refs
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingUsersTimeoutRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // --- Clear typing timeout ---
  const clearTypingTimeout = useCallback(() => {
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
  }, []);

  // --- Initialize state from user/group ---
  useEffect(() => {
    dispatch({ type: 'RESET' });

    if (user) {
      const isBlocked = user.getBlockedByMe() || user.getHasBlockedMe();
      if (isBlocked) {
        dispatch({ type: 'SET_USER_STATUS', status: 'offline', lastActiveAt: null });
      } else {
        const rawStatus: string = user.getStatus();
        const status = rawStatus === 'online' ? ('online' as const) : ('offline' as const);
        const lastActiveAt: number | null = user.getLastActiveAt() || null;
        dispatch({ type: 'SET_USER_STATUS', status, lastActiveAt });
      }
    }

    if (group) {
      const count: number = (group.getMembersCount() as number | undefined) ?? 0;
      dispatch({ type: 'SET_GROUP_MEMBER_COUNT', count });
    }
  }, [user, group]);

  // --- User status listener ---
  useEffect(() => {
    if (!user || hideUserStatus) return;
    if (user.getBlockedByMe() || user.getHasBlockedMe()) return;

    const userId = user.getUid();
    const listenerId = `CometChatMessageHeader_user_${instanceId}`;

    const cleanup = attachUserStatusListener(listenerId, userId, {
      onUserOnline: () => {
        dispatch({ type: 'SET_USER_STATUS', status: 'online', lastActiveAt: null });
      },
      onUserOffline: (offlineUser: CometChat.User) => {
        const lastActive: number =
          (offlineUser.getLastActiveAt() as number | undefined) ?? Date.now();
        dispatch({ type: 'SET_USER_STATUS', status: 'offline', lastActiveAt: lastActive });
      },
    });

    return cleanup;
  }, [user, hideUserStatus, instanceId]);

  // --- Typing listener ---
  useEffect(() => {
    if (!user && !group) return;

    const entityId = user ? user.getUid() : group ? group.getGuid() : '';
    const entityType: 'user' | 'group' = user ? 'user' : 'group';
    const listenerId = `CometChatMessageHeader_typing_${instanceId}`;

    if (!entityId) return;

    // Copy ref value for cleanup (avoids stale ref warning)
    const typingUsersTimeouts = typingUsersTimeoutRef.current;

    const cleanup = attachTypingListener(listenerId, entityId, entityType, {
      onTypingStarted: (indicator: CometChat.TypingIndicator) => {
        clearTypingTimeout();
        dispatch({ type: 'SET_TYPING_INDICATOR', indicator });

        // For group conversations, track individual typing users
        if (entityType === 'group') {
          const sender = indicator.getSender();
          const senderId = sender.getUid();
          dispatch({ type: 'ADD_TYPING_USER', user: sender });

          // Clear individual user timeout if exists
          const existingTimeout = typingUsersTimeoutRef.current.get(senderId);
          if (existingTimeout) clearTimeout(existingTimeout);

          // Set individual user timeout
          const timeout = setTimeout(() => {
            dispatch({ type: 'REMOVE_TYPING_USER', userId: senderId });
            typingUsersTimeoutRef.current.delete(senderId);
          }, TYPING_TIMEOUT_MS);
          typingUsersTimeoutRef.current.set(senderId, timeout);
        }
      },
      onTypingEnded: (indicator: CometChat.TypingIndicator) => {
        if (entityType === 'group') {
          const sender = indicator.getSender();
          const senderId = sender.getUid();
          dispatch({ type: 'REMOVE_TYPING_USER', userId: senderId });
          const existingTimeout = typingUsersTimeoutRef.current.get(senderId);
          if (existingTimeout) {
            clearTimeout(existingTimeout);
            typingUsersTimeoutRef.current.delete(senderId);
          }
        }

        clearTypingTimeout();
        dispatch({ type: 'SET_TYPING_INDICATOR', indicator: null });
      },
    });

    return () => {
      cleanup();
      clearTypingTimeout();
      typingUsersTimeouts.forEach(timeout => {
        clearTimeout(timeout);
      });
      typingUsersTimeouts.clear();
    };
  }, [user, group, instanceId, clearTypingTimeout]);

  // --- Group member listener ---
  useEffect(() => {
    if (!group) return;

    const groupId = group.getGuid();
    const listenerId = `CometChatMessageHeader_group_${instanceId}`;

    const callbacks = {
      onGroupMemberJoined: () => {
        dispatch({ type: 'INCREMENT_GROUP_MEMBER_COUNT' });
      },
      onGroupMemberLeft: () => {
        dispatch({ type: 'DECREMENT_GROUP_MEMBER_COUNT' });
      },
      onGroupMemberKicked: () => {
        dispatch({ type: 'DECREMENT_GROUP_MEMBER_COUNT' });
      },
      onGroupMemberBanned: () => {
        dispatch({ type: 'DECREMENT_GROUP_MEMBER_COUNT' });
      },
      onMemberAddedToGroup: () => {
        dispatch({ type: 'INCREMENT_GROUP_MEMBER_COUNT' });
      },
      onGroupMemberScopeChanged: () => {
        // Scope changes don't affect member count
      },
    };
    const cleanup = attachGroupMemberListener(listenerId, groupId, callbacks);

    // Offline support: a group action that affected the user while offline
    // comes only through the sweep; run the same handler for this group
    // (UIK-SYNC-03).
    const hub = OfflineHub.getInstance();
    const sweptCallbacks: GroupListenerCallbacks = callbacks;
    const stopSweep = hub.messageSync.subscribe(event => {
      if (event.gen !== hub.gen) return;
      const uid = loggedInUserIdRef.current;
      for (const groupEvent of sweptGroupEventsForUser(event.messages, uid)) {
        const groupOf = (groupEvent.action.getActionFor() ?? null) as CometChat.Group | null;
        if (groupOf?.getGuid() !== groupId) continue;
        runGroupListener(groupEvent, sweptCallbacks);
      }
    });

    return () => {
      cleanup();
      stopSweep();
    };
  }, [group, instanceId]);

  // --- Connection listener ---
  useEffect(() => {
    if (!user && !group) return;

    const listenerId = `CometChatMessageHeader_conn_${instanceId}`;

    const cleanup = attachConnectionListener(listenerId, {
      onConnected: () => {
        dispatch({ type: 'SET_CONNECTION_STATUS', status: 'connected' });
      },
      onDisconnected: () => {
        dispatch({ type: 'SET_CONNECTION_STATUS', status: 'disconnected' });
      },
    });

    return cleanup;
  }, [user, group, instanceId]);

  // --- UI Events subscription (cross-component communication) ---
  useCometChatEvents(
    event => {
      // --- Group UI events: update member count and subtitle ---
      if (
        event.type === 'ui:group/member-added' ||
        event.type === 'ui:group/member-kicked' ||
        event.type === 'ui:group/member-banned'
      ) {
        if (event.group.getGuid() === group?.getGuid()) {
          const count = event.group.getMembersCount() || 0;
          if (count > 0) {
            dispatch({ type: 'SET_GROUP_MEMBER_COUNT', count });
          }
        }
      }
      if (event.type === 'ui:group/left') {
        if (event.group.getGuid() === group?.getGuid()) {
          const count = event.group.getMembersCount() || 0;
          if (count > 0) {
            dispatch({ type: 'SET_GROUP_MEMBER_COUNT', count });
          }
        }
      }
      if (event.type === 'ui:group/member-joined') {
        if (event.joinedGroup.getGuid() === group?.getGuid()) {
          const count = event.joinedGroup.getMembersCount() || 0;
          if (count > 0) {
            dispatch({ type: 'SET_GROUP_MEMBER_COUNT', count });
          }
        }
      }
    },
    [user?.getUid(), group?.getGuid()]
  );

  // --- Compute typing text ---
  // Every case is translated, and reads in English as on dev-v7: "typing"
  // (`typing_indicator_typing`), "{name} is typing", "{first} and {second} are typing" and
  // "{name} and {count} others are typing" (`typing_indicator_others`, the count in the locale's
  // digits). fillTemplate isolates the names when right-to-left text is involved.
  const typingText = (() => {
    if (!state.typingIndicator) return '';

    const typing = getLocalizedString('typing_indicator_typing');
    if (user || !group) return typing;

    const names = state.typingUsers.map(typingUser => typingUser.getName());
    if (names.length === 0) {
      const senderName = state.typingIndicator.getSender().getName();
      return senderName
        ? fillTemplate(getLocalizedString('typing_indicator_one'), { name: senderName })
        : typing;
    }
    if (names.length === 1) {
      return fillTemplate(getLocalizedString('typing_indicator_one'), { name: names[0] ?? '' });
    }
    if (names.length === 2) {
      return fillTemplate(getLocalizedString('typing_indicator_two'), {
        first: names[0] ?? '',
        second: names[1] ?? '',
      });
    }
    return fillTemplate(getLocalizedString('typing_indicator_others'), {
      name: names[0] ?? '',
      count: formatLocaleNumber(names.length - 1, dateLocaleLanguage),
    });
  })();

  return {
    ...state,
    isTyping: state.typingIndicator !== null || state.typingUsers.length > 0,
    typingText,
    loggedInUser,
  };
}
