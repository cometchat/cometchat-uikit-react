import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import { useLocale } from '../../context/locale/LocaleContext';
import { useCometChatLayoutDirection } from '../../context/LayoutDirectionContext';
import { useOverlayContainer } from '../../context/OverlayContainerContext';
import type { RingingSession } from '../../context/calls/callStore';
import { leaveSession, ringingCallContext } from '../../context/calls/ringingCall';
import { watchLostConnection } from '../../context/calls/lostConnection';
import { CometChatUIKit } from '../../CometChatUIKit/CometChatUIKit';
import '../CometChatOngoingCall/CometChatOngoingCall.css';

/** @internal */
export interface CometChatPreparedCallProps {
  /** The session the Calls SDK prepared while the call rang. */
  session: RingingSession;
  /** The call's session ID, to read its status while the connection is down. */
  sessionId?: string;
  onCallEnded: () => void;
  onError?: ((error: CometChat.CometChatException) => void) | null;
}

/**
 * @internal The ongoing call screen of a ringing-flow call: joins the session prepared while it rang,
 * since `generateToken` and `joinSession` would be refused with a session prepared. It looks
 * like `CometChatOngoingCall` and ends the same way: on leaving, or when the call closes. It also
 * ends when its connection is lost for good (see `watchLostConnection`), which the Calls SDK
 * doesn't report as leaving.
 */
export const CometChatPreparedCall: React.FC<CometChatPreparedCallProps> = ({
  session,
  sessionId,
  onCallEnded,
  onError,
}) => {
  const { getLocalizedString } = useLocale();
  const dir = useCometChatLayoutDirection();
  const overlayContainer = useOverlayContainer();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const onCallEndedRef = useRef(onCallEnded);
  onCallEndedRef.current = onCallEnded;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  // Kept across React's development remount, so the session is joined once.
  const joinedRef = useRef(false);
  const endedRef = useRef(false);

  useEffect(() => {
    if (!frame) return;
    const end = () => {
      if (endedRef.current) return;
      endedRef.current = true;
      onCallEndedRef.current();
    };
    const unsubscribers = [
      session.addEventListener('onSessionLeft', end),
      session.addEventListener('onConnectionClosed', end),
      session.addEventListener('onLeaveSessionButtonClicked', () => {
        void session.leave();
      }),
      watchLostConnection(
        session,
        sessionId,
        ringingCallContext(CometChatUIKit.getSettings(), null),
        () => {
          // Leave what is left of the session, so the next call isn't kept waiting for it.
          void (sessionId
            ? leaveSession(session, sessionId)
            : session.leave().catch(() => undefined));
          end();
        }
      ),
    ];

    if (!joinedRef.current) {
      joinedRef.current = true;
      const fail = (error: unknown) => {
        if (endedRef.current) return;
        onErrorRef.current?.(error as CometChat.CometChatException);
        end();
      };
      session.join(frame).then(result => {
        if (result?.error) fail(result.error);
      }, fail);
    }

    return () => {
      unsubscribers.forEach(unsubscribe => {
        unsubscribe();
      });
    };
  }, [frame, session, sessionId]);

  if (!overlayContainer) return null;

  return createPortal(
    <div dir={dir} className="cometchat-call-overlay cometchat-call-overlay--ongoing">
      {/* The call screen is the Calls SDK's own UI: always left to right, never mirrored by the
          kit's direction or the page's, as in CometChatOngoingCall. */}
      <div
        dir="ltr"
        className="cometchat-ongoing-call"
        ref={setFrame}
        style={{ width: '100%', height: '100%', borderRadius: 'inherit', border: 'none' }}
        role="dialog"
        aria-label={getLocalizedString('accessibility_ongoing_call')}
      />
    </div>,
    overlayContainer
  );
};

CometChatPreparedCall.displayName = 'CometChatPreparedCall';
