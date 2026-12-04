import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import type { CometChatOngoingCallProps } from './CometChatOngoingCall.types';
import { CometChatUIKitCalls } from '../../CometChatUIKit/CometChatCalls';
import { useGlobalConfig } from '../../context/GlobalConfigContext';
import { useLocale } from '../../context/locale/LocaleContext';
import { useCometChatEvents } from '../../hooks/useCometChatEvents';
import { useOverlayContainer } from '../../context/OverlayContainerContext';
import { isAlreadyPrepared, makeWayForJoin } from '../../context/calls/preparedSession';
import { isKitPublishedCall } from '../../context/calls/callEvents';
import { isLostForGood } from '../../context/calls/lostConnection';
import { callSessionSettings } from '../../context/calls/sessionSettings';
import { useCometChatLayoutDirection } from '../../context/LayoutDirectionContext';
import './CometChatOngoingCall.css';

/**
 * CometChatOngoingCall — renders the Calls SDK call UI in a full-screen container.
 *
 * When mounted with a valid sessionID:
 * 1. Gets the logged-in user's auth token
 * 2. Generates a call token via CometChatUIKitCalls.generateToken()
 * 3. Registers event listeners via CometChatUIKitCalls.addEventListener()
 * 4. Joins the session via CometChatUIKitCalls.joinSession()
 *
 * The Calls SDK renders its own UI (video/audio, controls) into the container element.
 */
export const CometChatOngoingCall: React.FC<CometChatOngoingCallProps> = ({
  sessionID,
  isAudioOnly,
  isDirectCalling = false,
  callSettings: callSettingsProp,
  // The older name for `callSettings`, still honoured.
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  callSettingsBuilder,
  onCallEnded,
  onError,
  className,
  layoutDirection,
}) => {
  const dir = useCometChatLayoutDirection(layoutDirection);
  const { getLocalizedString } = useLocale();
  const overlayContainer = useOverlayContainer();
  const callScreenFrameRef = useRef<HTMLDivElement | null>(null);
  const [loggedInUser, setLoggedInUser] = useState<CometChat.User | null>(null);
  const globalConfig = useGlobalConfig();
  const unsubscribersRef = useRef<(() => void)[]>([]);
  /** Whether this join has ended (the ringing flow hears both onSessionLeft and onConnectionClosed). */
  const endedRef = useRef(false);
  /**
   * Whether this join went through. The Calls SDK has one event bus, so a connection closing
   * before then may be another session's, such as the prepared one left to make way for this join.
   */
  const joinedRef = useRef(false);
  /** A connection closed before the join went through: it ends the call if the join then fails. */
  const closedBeforeJoinRef = useRef(false);

  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const appCallSettings = callSettingsProp ?? callSettingsBuilder ?? globalConfig.callSettingsBuilder;

  // Keep callbacks in refs to avoid stale closures
  const onCallEndedRef = useRef(onCallEnded);
  onCallEndedRef.current = onCallEnded;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // Get logged-in user on mount
  useEffect(() => {
    CometChat.getLoggedinUser().then(
      (user: CometChat.User | null) => {
        if (user) {
          setLoggedInUser(user);
        }
      },
      (error: unknown) => {
        onErrorRef.current?.(error as CometChat.CometChatException);
      }
    );
  }, []);

  // The app's settings over the kit's defaults. `isAudioOnly`, when given, is the call's type.
  const getCallSettings = useCallback(() => {
    if (!CometChatUIKitCalls) return null;
    const type = isAudioOnly === undefined ? undefined : isAudioOnly ? 'audio' : 'video';
    return callSessionSettings(appCallSettings, { type });
  }, [isAudioOnly, appCallSettings]);

  // Register event listeners
  const registerEventListeners = useCallback(() => {
    if (!CometChatUIKitCalls) return;

    // Clean up any existing listeners
    unsubscribersRef.current.forEach(unsub => {
      unsub();
    });
    unsubscribersRef.current = [];

    /* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */

    const unsubSessionLeft = CometChatUIKitCalls.addEventListener('onSessionLeft', () => {
      if (!isDirectCalling) {
        CometChat.clearActiveCall();
      }
      // The connection closing below may have ended it already.
      if (endedRef.current) return;
      endedRef.current = true;
      onCallEndedRef.current?.();
    });

    // The connection closing also ends the call: the backend can close the room (a hang-up for
    // both on a ringing call) without this side hearing onSessionLeft. Only once joined: until
    // then the close may be another session's.
    const unsubConnectionClosed = CometChatUIKitCalls.addEventListener('onConnectionClosed', () => {
      if (endedRef.current) return;
      if (!joinedRef.current) {
        closedBeforeJoinRef.current = true;
        return;
      }
      endedRef.current = true;
      onCallEndedRef.current?.();
    });

    const unsubLeaveButton = CometChatUIKitCalls.addEventListener(
      'onLeaveSessionButtonClicked',
      () => {
        if (!isDirectCalling) {
          CometChat.endCall(sessionID)
            .then(() => {
              CometChatUIKitCalls.leaveSession();
              CometChat.clearActiveCall();
              onCallEndedRef.current?.();
            })
            .catch((err: unknown) => {
              console.error('[CometChatOngoingCall] endCall error:', err);
              onErrorRef.current?.(err as CometChat.CometChatException);
            });
        } else {
          CometChatUIKitCalls.leaveSession();
          onCallEndedRef.current?.();
        }
      }
    );

    // A connection the Calls SDK gave up on. A 1:1 session the ringing flow prepared (an app's own
    // onAccept joins one) then tries to end the room over that dead connection, which fails, and
    // never reports leaving: the call ends here instead.
    const unsubConnectionFailed = CometChatUIKitCalls.addEventListener(
      'onConnectionFailed',
      (failure: unknown) => {
        if (!isLostForGood(failure) || endedRef.current || !joinedRef.current) return;
        endedRef.current = true;
        CometChatUIKitCalls.leaveSession();
        if (!isDirectCalling) {
          CometChat.clearActiveCall();
        }
        onCallEndedRef.current?.();
      }
    );

    /* eslint-enable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    unsubscribersRef.current = [
      unsubSessionLeft,
      unsubLeaveButton,
      unsubConnectionClosed,
      unsubConnectionFailed,
    ];
  }, [isDirectCalling, sessionID]);

  // Start the call session once we have the logged-in user and a valid sessionID
  const startCall = useCallback(() => {
    if (!loggedInUser || !sessionID) return;

    // Get the Calls SDK — re-read from the module in case it was loaded after mount
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const callsSDK = CometChatUIKitCalls;
    if (!callsSDK) {
      console.error(
        '[CometChatOngoingCall] CometChatUIKitCalls is null — Calls SDK not initialized. Ensure @cometchat/calls-sdk-javascript is installed and callingEnabled={true} is passed to CometChatProvider.'
      );
      onErrorRef.current?.(
        new Error(
          'Calls SDK not available. Install @cometchat/calls-sdk-javascript and pass callingEnabled={true} to CometChatProvider.'
        ) as unknown as CometChat.CometChatException
      );
      return;
    }

    // Register event listeners before joining
    endedRef.current = false;
    joinedRef.current = false;
    closedBeforeJoinRef.current = false;
    registerEventListeners();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
    callsSDK.generateToken(sessionID, loggedInUser.getAuthToken()).then(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (res: any) => {
        const container = callScreenFrameRef.current;
        const join = (): unknown =>
          // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
          callsSDK.joinSession(
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            res?.token,
            getCallSettings(),
            container
          );
        const joined = join();
        /** Whether the join went through; if not, a connection that closed meanwhile ends it. */
        const settle = (result: unknown): boolean => {
          const error = (result as { error?: unknown } | null | undefined)?.error;
          if (!error) {
            joinedRef.current = true;
            return true;
          }
          if (closedBeforeJoinRef.current && !endedRef.current) {
            endedRef.current = true;
            onCallEndedRef.current?.();
          }
          return false;
        };
        // A session prepared while a call rang is in the way: join it if it is this call's (an
        // app's own onAccept), or end that ring and join this call.
        void Promise.resolve(joined)
          .then(async result => {
            let final = result;
            if (isAlreadyPrepared(result)) {
              const prepared = await makeWayForJoin(sessionID);
              // The prepared session that was left closed its connection: that didn't end this call.
              closedBeforeJoinRef.current = false;
              final = prepared && container ? await prepared.join(container) : await join();
            }
            if (settle(final)) return;
            // A join that failed, the first or the retry, is reported.
            const error = (final as { error?: unknown } | undefined)?.error;
            onErrorRef.current?.(error as CometChat.CometChatException);
          })
          .catch((error: unknown) => {
            onErrorRef.current?.(error as CometChat.CometChatException);
          });
      },
      (err: unknown) => {
        console.error('[CometChatOngoingCall] generateToken error:', err);
        onErrorRef.current?.(err as CometChat.CometChatException);
      }
    );
  }, [sessionID, getCallSettings, loggedInUser, registerEventListeners]);

  useEffect(() => {
    if (sessionID && loggedInUser) {
      startCall();
    }

    // Cleanup event listeners on unmount
    return () => {
      unsubscribersRef.current.forEach(unsub => {
        unsub();
      });
      unsubscribersRef.current = [];
    };
  }, [sessionID, loggedInUser, startCall]);

  useCometChatEvents(
    event => {
      if (event.type === 'call/ended') {
        const call = event.call;
        // The ringing flow publishes its own once the call has ended: nothing is left to end here.
        if (isKitPublishedCall(call)) return;
        if (call.getSessionId() === sessionID) {
          if (!isDirectCalling) {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            CometChatUIKitCalls?.leaveSession();
            CometChat.clearActiveCall();
          }
          onCallEndedRef.current?.();
        }
      }
    },
    [sessionID, isDirectCalling]
  );

  if (!sessionID || !overlayContainer) return null;
  const rootClass = ['cometchat-ongoing-call', className].filter(Boolean).join(' ');

  return createPortal(
    <div dir={dir} className="cometchat-call-overlay cometchat-call-overlay--ongoing">
      {/* The call screen is the Calls SDK's own UI: always left to right, never mirrored by the
          kit's direction or the page's. */}
      <div
        dir="ltr"
        className={rootClass}
        ref={callScreenFrameRef}
        style={{
          width: '100%',
          height: '100%',
          borderRadius: 'inherit',
          border: 'none',
        }}
        role="dialog"
        aria-label={getLocalizedString('accessibility_ongoing_call')}
      />
    </div>,
    overlayContainer
  );
};

CometChatOngoingCall.displayName = 'CometChatOngoingCall';
