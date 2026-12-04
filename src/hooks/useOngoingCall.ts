/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
/**
 * useOngoingCall — hook for managing ongoing call sessions.
 *
 * Handles:
 * - Generating a call token via CometChatUIKitCalls.generateToken()
 * - Joining a call session via CometChatUIKitCalls.joinSession()
 * - Leaving a call session via CometChatUIKitCalls.leaveSession()
 * - Registering granular event listeners via addEventListener()
 *
 * Usage:
 * ```tsx
 * const { startCall, endSession, endCall, isCallActive } = useOngoingCall({
 *   sessionId: 'abc123',
 *   isAudioOnly: false,
 *   isDirectCalling: false,
 *   onCallEnded: () => { ... },
 *   onError: (err) => { ... },
 * });
 * ```
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { CometChat, CometChatException } from '@cometchat/chat-sdk-javascript';
import { CometChatUIKitCalls } from '../CometChatUIKit/CometChatCalls';
import { isAlreadyPrepared, makeWayForJoin } from '../context/calls/preparedSession';
import { isLostForGood } from '../context/calls/lostConnection';
import { callSessionSettings } from '../context/calls/sessionSettings';
import { useGlobalConfig } from '../context/GlobalConfigContext';
import type { SessionSettings } from '../components/CometChatOngoingCall/CometChatOngoingCall.types';

export interface UseOngoingCallOptions {
  /** The call session ID. */
  sessionId: string;
  /**
   * Whether this is a voice call. When given, it sets the session type over `callSettings`;
   * without it, `callSettings.sessionType` decides, else the call is a video call.
   */
  isAudioOnly?: boolean;
  /** Whether this uses direct calling (group) vs default calling (user). Default: false. */
  isDirectCalling?: boolean;
  /**
   * Session settings for the call, laid over the kit's defaults, so set only what you change.
   * Falls back to `GlobalConfig.callSettingsBuilder`.
   */
  callSettings?: SessionSettings;
  /** Callback when the call ends (from any source). */
  onCallEnded?: () => void;
  /** Error callback. */
  onError?: ((error: CometChat.CometChatException) => void) | null;
}

export interface UseOngoingCallReturn {
  /** Start the call session — renders the call UI into the provided element. */
  startCall: (callScreenFrame: HTMLElement) => Promise<void>;
  /** End the current session (local cleanup only). */
  endSession: () => void;
  /** End the call fully (server + local + events). */
  endCall: () => Promise<void>;
  /** Whether a call session is currently active. */
  isCallActive: boolean;
}

export function useOngoingCall(options: UseOngoingCallOptions): UseOngoingCallReturn {
  const { sessionId, isAudioOnly, isDirectCalling = false, onCallEnded, onError } = options;
  const globalConfig = useGlobalConfig();
  const appCallSettings: unknown = options.callSettings ?? globalConfig.callSettingsBuilder;
  const [isCallActive, setIsCallActive] = useState(false);
  const sessionIdRef = useRef(sessionId);
  sessionIdRef.current = sessionId;
  const unsubscribersRef = useRef<(() => void)[]>([]);
  /** Whether this call's join went through, so a connection that closes now ends it. */
  const joinedRef = useRef(false);
  /** Whether this call already ended here, so it is reported once. */
  const endedRef = useRef(false);

  // Keep callbacks in refs to avoid recreating functions on every render
  const onCallEndedRef = useRef(onCallEnded);
  onCallEndedRef.current = onCallEnded;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // The app's settings over the kit's defaults. `isAudioOnly`, when given, is the call's type.
  const getCallSettings = useCallback(() => {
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

    const unsubSessionLeft = CometChatUIKitCalls.addEventListener('onSessionLeft', () => {
      if (!isDirectCalling) {
        CometChat.clearActiveCall();
      }
      setIsCallActive(false);
      if (endedRef.current) return;
      endedRef.current = true;
      onCallEndedRef.current?.();
    });

    // The connection closing ends the call too: on the Calls SDK ringing flow a hang-up closes the
    // room for both people without this side hearing onSessionLeft. Only once joined: until then
    // the close may be another session's.
    const unsubConnectionClosed = CometChatUIKitCalls.addEventListener('onConnectionClosed', () => {
      if (!joinedRef.current || endedRef.current) return;
      endedRef.current = true;
      setIsCallActive(false);
      onCallEndedRef.current?.();
    });

    const unsubLeaveButton = CometChatUIKitCalls.addEventListener(
      'onLeaveSessionButtonClicked',
      () => {
        const sid = sessionIdRef.current;
        if (!isDirectCalling) {
          CometChat.endCall(sid)
            .then(() => {
              CometChatUIKitCalls.leaveSession();
              setIsCallActive(false);
              onCallEndedRef.current?.();
            })
            .catch((err: unknown) => {
              if (err instanceof CometChatException) onErrorRef.current?.(err);
            });
        } else {
          CometChatUIKitCalls.leaveSession();
          setIsCallActive(false);
          onCallEndedRef.current?.();
        }
      }
    );

    // A 1:1 call whose connection the Calls SDK gave up on (`recoverable: false`): it tries to end
    // the room over the dead connection and never reports leaving, so the call ends here instead.
    const unsubConnectionFailed = CometChatUIKitCalls.addEventListener(
      'onConnectionFailed',
      (failure: unknown) => {
        if (!isLostForGood(failure) || !joinedRef.current || endedRef.current) return;
        endedRef.current = true;
        CometChatUIKitCalls.leaveSession();
        if (!isDirectCalling) {
          CometChat.clearActiveCall();
        }
        setIsCallActive(false);
        onCallEndedRef.current?.();
      }
    );

    unsubscribersRef.current = [
      unsubSessionLeft,
      unsubLeaveButton,
      unsubConnectionClosed,
      unsubConnectionFailed,
    ];
  }, [isDirectCalling]);

  // Cleanup listeners on unmount
  useEffect(() => {
    return () => {
      unsubscribersRef.current.forEach(unsub => {
        unsub();
      });
      unsubscribersRef.current = [];
    };
  }, []);

  const startCall = useCallback(
    async (callScreenFrame: HTMLElement) => {
      if (!CometChatUIKitCalls) {
        onErrorRef.current?.(
          new Error('Calls SDK not available. Install @cometchat/calls-sdk-javascript.')
        );
        return;
      }

      try {
        const user = await CometChat.getLoggedinUser();
        if (!user) {
          throw new Error('No logged-in user found');
        }

        const sid = sessionIdRef.current;

        // Register event listeners before joining
        joinedRef.current = false;
        endedRef.current = false;
        registerEventListeners();

        const tokenResponse = await CometChatUIKitCalls.generateToken(sid);
        const callToken = tokenResponse.token;

        const callSettings = getCallSettings();

        const join = (): unknown =>
          CometChatUIKitCalls.joinSession(callToken, callSettings, callScreenFrame);
        const joined = join();
        setIsCallActive(true);
        // A 1:1 call on the Calls SDK ringing flow has its session prepared already (while it rang,
        // or when it was placed), and a direct join of it is refused: join that session instead.
        void Promise.resolve(joined)
          .then(async result => {
            let final: unknown = result;
            if (isAlreadyPrepared(result)) {
              const prepared = await makeWayForJoin(sid);
              final = prepared ? await prepared.join(callScreenFrame) : await join();
            }
            const error = (final as { error?: unknown } | null | undefined)?.error;
            if (!error) {
              joinedRef.current = true;
              return;
            }
            // A join that failed, the first or the retry, is reported.
            setIsCallActive(false);
            onErrorRef.current?.(error as CometChat.CometChatException);
          })
          .catch((error: unknown) => {
            setIsCallActive(false);
            onErrorRef.current?.(error as CometChat.CometChatException);
          });
      } catch (error) {
        if (error instanceof CometChatException) onErrorRef.current?.(error);
      }
    },
    [getCallSettings, registerEventListeners]
  );

  const endSession = useCallback(() => {
    if (CometChatUIKitCalls) {
      CometChatUIKitCalls.leaveSession();
    }
    // Clean up listeners
    unsubscribersRef.current.forEach(unsub => {
      unsub();
    });
    unsubscribersRef.current = [];
    setIsCallActive(false);
  }, []);

  const endCall = useCallback(async () => {
    const sid = sessionIdRef.current;

    if (!isDirectCalling) {
      try {
        await CometChat.endCall(sid);
        endSession();
        onCallEnded?.();
      } catch (error) {
        if (error instanceof CometChatException) onError?.(error);
      }
    } else {
      endSession();
      onCallEnded?.();
    }
  }, [isDirectCalling, endSession, onCallEnded, onError]);

  return { startCall, endSession, endCall, isCallActive };
}
