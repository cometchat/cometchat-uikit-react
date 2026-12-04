import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import type { CometChatIncomingCallProps } from './CometChatIncomingCall.types';
import { CometChatAvatar } from '../base/CometChatAvatar/CometChatAvatar';
import { CometChatOngoingCall } from '../CometChatOngoingCall/CometChatOngoingCall';
import type { SessionSettings } from '../CometChatOngoingCall/CometChatOngoingCall.types';
import { CometChatSoundManager } from '../../resources/CometChatSoundManager/CometChatSoundManager';
import { usePublishEvent } from '../../hooks/usePublishEvent';
import { CometChatUIKit } from '../../CometChatUIKit/CometChatUIKit';
import { useGlobalConfig, type CometChatGlobalConfig } from '../../context/GlobalConfigContext';
import {
  CometChatLayoutDirectionScope,
  useCometChatLayoutDirection,
} from '../../context/LayoutDirectionContext';
import './CometChatIncomingCall.css';
import { useLocale } from '../../context/locale/LocaleContext';
import { fillTemplate } from '../../utils/fillTemplate';
import { CometChatCallButtonsScreens } from '../CometChatCallButtons/CometChatCallButtonsScreens';
import { useHasCallHost } from '../../context/calls/CometChatCallHost';
import {
  callStore,
  isCallInProgress,
  usePlacedCall,
  type CallScreenOptions,
} from '../../context/calls/callStore';
import { ringingCallContext } from '../../context/calls/ringingCall';
import {
  answerIncomingCall,
  canRingIncomingCalls,
  declineIncomingCall,
  dismissIncomingRing,
  handOverIncomingCall,
  incomingRingStore,
  isRingingFlowCall,
  onIncomingRingEnded,
  receiveIncomingCall,
  useIncomingRing,
} from '../../context/calls/incomingRingingCall';
import { listenToOtherTabs } from '../../context/calls/ringTabSync';

/** Whether incoming calls ring on the Calls SDK 5.1 ringing flow: the Calls SDK has its methods. */
function ringingFlowOn(): boolean {
  return canRingIncomingCalls();
}

/**
 * Whether a call or ring of the ringing flow is here, which a call on today's flow must not
 * interrupt: one ringing, being answered, or on the call store.
 */
function ringingFlowBusy(): boolean {
  return incomingRingStore.getState() !== null || isCallInProgress(callStore.getState());
}

/** The app's settings for `call`: the card's builder, else the provider's, as the call buttons do. */
function callSettingsFor(
  call: CometChat.Call,
  {
    callSettingsBuilder,
    globalConfig,
  }: Pick<CometChatIncomingCallProps, 'callSettingsBuilder'> & { globalConfig: CometChatGlobalConfig }
): unknown {
  return callSettingsBuilder?.(call) ?? globalConfig.callSettingsBuilder;
}

/**
 * CometChatIncomingCall — listens for incoming calls and shows accept/reject UI.
 *
 * When an incoming call is received, displays a card with caller info and
 * Accept/Decline buttons. On accept, transitions to the ongoing call screen.
 *
 * Render this component at the app root level (it manages its own visibility).
 */
export const CometChatIncomingCall: React.FC<CometChatIncomingCallProps> = ({
  onAccept,
  onDecline,
  onCallEnded,
  disableSoundForCalls: disableSoundProp,
  customSoundForCalls: customSoundProp,
  callSettingsBuilder,
  onError,
  itemView,
  leadingView,
  titleView,
  subtitleView,
  trailingView,
  className,
  layoutDirection,
}) => {
  const dir = useCometChatLayoutDirection(layoutDirection);
  const { getLocalizedString } = useLocale();
  const [legacyIncomingCall, setIncomingCall] = useState<CometChat.Call | null>(null);
  const [showOngoingCall, setShowOngoingCall] = useState(false);
  const [sessionId, setSessionId] = useState('');
  const legacyCallRef = useRef<CometChat.Call | null>(null);
  const listenerId = useId();
  const publish = usePublishEvent();
  const globalConfig = useGlobalConfig();

  // The ringing flow: the call rings in a store that also prepares its session, and once answered
  // it moves onto the call store, whose screens the provider's host draws (or, without one, this).
  const ringingFlow = ringingFlowOn();
  const ring = useIncomingRing();
  const placedCall = usePlacedCall();
  const hasCallHost = useHasCallHost();
  const owner = `CometChatIncomingCall_${listenerId}`;
  // A call an older app placed on today's flow still rings, and is answered, as today.
  const incomingCall = (ringingFlow ? ring?.call : null) ?? legacyIncomingCall;
  const callRef = ringingFlow && ring ? { current: ring.call } : legacyCallRef;
  // Read when a call rings or is answered, so the latest props are used.
  const latest = useRef({ callSettingsBuilder, onError, onCallEnded, globalConfig });
  latest.current = { callSettingsBuilder, onError, onCallEnded, globalConfig };
  /** Whether a call on today's flow rings (its card shows) or runs here. */
  const legacyBusy = useRef(false);
  legacyBusy.current = legacyIncomingCall !== null || showOngoingCall;

  // Resolve sound config: prop > globalConfig > default
  const disableSoundForCalls = disableSoundProp ?? globalConfig.disableSoundForCalls ?? false;
  const customSoundForCalls = customSoundProp ?? globalConfig.customSoundForCalls;

  // Attach SDK call listener
  useEffect(() => {
    const id = `incoming_call_${listenerId}_${String(Date.now())}`;

    CometChat.addCallListener(
      id,
      new CometChat.CallListener({
        onIncomingCallReceived: (call: CometChat.Call) => {
          const loggedInUser = CometChatUIKit.getLoggedInUser();
          if (call.getSender().getUid() === loggedInUser?.getUid()) {
            return;
          }

          // Only a call its caller placed on the ringing flow rings on it: one an older app
          // placed on today's flow is answered with today's acceptCall.
          if (ringingFlowOn() && isRingingFlowCall(call)) {
            const result = receiveIncomingCall(call, {
              loggedInUid: loggedInUser?.getUid(),
              callSettings: callSettingsFor(call, latest.current),
              context: ringingCallContext(CometChatUIKit.getSettings(), loggedInUser),
              busy: legacyBusy.current,
            });
            if (result === 'ringing' && !disableSoundForCalls) {
              CometChatSoundManager.onIncomingCall(customSoundForCalls);
            }
            return;
          }

          if (ringingFlowOn() && ringingFlowBusy()) {
            // A ringing-flow call rings or runs here: a 1:1 caller hears busy, as on that flow.
            if (call.getReceiverType() !== CometChat.RECEIVER_TYPE.GROUP) {
              CometChat.rejectCall(call.getSessionId(), CometChat.CALL_STATUS.BUSY).catch(
                () => undefined
              );
            }
            return;
          }

          legacyCallRef.current = call;
          setIncomingCall(call);
          // Play incoming call sound
          if (!disableSoundForCalls) {
            CometChatSoundManager.onIncomingCall(customSoundForCalls);
          }
        },
        onIncomingCallCancelled: (call?: CometChat.Call) => {
          const sessionId = call?.getSessionId();
          const legacy = legacyCallRef.current;
          const legacyCancelled = !!legacy && (!sessionId || legacy.getSessionId() === sessionId);
          if (ringingFlowOn() && !legacyCancelled) {
            // Only heard with Connect legacy ringing on, or from a caller on today's flow.
            dismissIncomingRing('over', sessionId);
            return;
          }
          legacyCallRef.current = null;
          setIncomingCall(null);
          CometChatSoundManager.pause();
        },
        onOutgoingCallAccepted: (call: CometChat.Call) => {
          void call;
        },
        onOutgoingCallRejected: () => {
          if (ringingFlowOn() && !legacyCallRef.current) return;
          CometChatSoundManager.pause();
          legacyCallRef.current = null;
          setIncomingCall(null);
          setShowOngoingCall(false);
        },
      })
    );

    return () => {
      CometChat.removeCallListener(id);
    };
  }, [listenerId, disableSoundForCalls, customSoundForCalls]);

  // Hear the other tabs from the start: one may answer a call before it reaches this tab.
  useEffect(() => {
    if (ringingFlowOn()) listenToOtherTabs(CometChatUIKit.getSettings()?.getAppId() ?? '');
  }, []);

  // However a ring ends (answered, declined, given up, timed out), its tone stops.
  useEffect(
    () =>
      onIncomingRingEnded(() => {
        CometChatSoundManager.pause();
      }),
    []
  );

  // Without this card nobody can answer the call ringing here, and a call whose screens it draws
  // can't go on without it.
  useEffect(
    () => () => {
      if (!ringingFlowOn()) return;
      if (incomingRingStore.getState()) dismissIncomingRing('dismissed');
      const state = callStore.getState();
      if (state.owner === owner && state.screens === 'owner') callStore.dispatch({ type: 'CALL_RESET' });
    },
    [owner]
  );

  /** The ringing flow's answered call ended. */
  const handleRingingCallEnded = useCallback(() => {
    // Other components (MessageHeader) re-enable their call buttons.
    publish({ type: 'ui:call/ended' });
    latest.current.onCallEnded?.();
  }, [publish]);

  const acceptRinging = useCallback(
    async (call: CometChat.Call) => {
      if (onAccept) {
        // The app answers: the prepared session stays for it to join.
        handOverIncomingCall();
        onAccept(call);
        return;
      }
      const screenOptions: CallScreenOptions = {
        callSettings: callSettingsFor(call, latest.current),
        onError: (error: CometChat.CometChatException) => latest.current.onError?.(error),
        onCallEnded: handleRingingCallEnded,
      };
      const answered = await answerIncomingCall({
        owner,
        screens: hasCallHost ? 'host' : 'owner',
        screenOptions,
      });
      if (answered) publish({ type: 'ui:call/accepted', call: answered });
    },
    [onAccept, owner, hasCallHost, handleRingingCallEnded, publish]
  );

  const declineRinging = useCallback(
    async (call: CometChat.Call) => {
      if (onDecline) {
        // The app declines: the kit only stops ringing and leaves the prepared session.
        dismissIncomingRing('declined');
        onDecline(call);
        publish({ type: 'ui:call/rejected', call });
        return;
      }
      const error = await declineIncomingCall();
      publish({ type: 'ui:call/rejected', call });
      if (error) onError?.(error as CometChat.CometChatException);
    },
    [onDecline, onError, publish]
  );

  const handleAccept = useCallback(async () => {
    const ringing = ringingFlowOn() ? incomingRingStore.getState()?.call : undefined;
    if (ringing) {
      await acceptRinging(ringing);
      return;
    }
    const callRef = legacyCallRef;
    if (!callRef.current) return;
    CometChatSoundManager.pause();

    if (onAccept) {
      onAccept(callRef.current);
      return;
    }

    try {
      const acceptedCall = await CometChat.acceptCall(callRef.current.getSessionId());
      publish({ type: 'ui:call/accepted', call: acceptedCall as unknown as CometChat.Call });
      setSessionId(acceptedCall.getSessionId());
      setIncomingCall(null);
      setShowOngoingCall(true);
    } catch (error) {
      console.error('[CometChatIncomingCall] acceptCall error:', error);
      onError?.(error as CometChat.CometChatException);
    }
  }, [onAccept, onError, publish, acceptRinging]);

  const handleDecline = useCallback(async () => {
    const ringing = ringingFlowOn() ? incomingRingStore.getState()?.call : undefined;
    if (ringing) {
      await declineRinging(ringing);
      return;
    }
    const callRef = legacyCallRef;
    if (!callRef.current) return;
    CometChatSoundManager.pause();

    if (onDecline) {
      onDecline(callRef.current);
      publish({ type: 'ui:call/rejected', call: callRef.current });
      setIncomingCall(null);
      callRef.current = null;
      return;
    }

    try {
      const rejectedCall = await CometChat.rejectCall(
        callRef.current.getSessionId(),
        CometChat.CALL_STATUS.REJECTED
      );
      CometChat.clearActiveCall();
      publish({ type: 'ui:call/rejected', call: rejectedCall as unknown as CometChat.Call });
      setIncomingCall(null);
      callRef.current = null;
    } catch (error) {
      onError?.(error as CometChat.CometChatException);
    }
  }, [onDecline, onError, publish, declineRinging]);

  const handleCallEnded = useCallback(() => {
    setShowOngoingCall(false);
    setSessionId('');
    legacyCallRef.current = null;
    // Notify other components (MessageHeader) that the call ended so they re-enable buttons
    publish({ type: 'ui:call/ended' });
    onCallEnded?.();
  }, [onCallEnded, publish]);

  const isAudioOnly = callRef.current?.getType() === 'audio';

  // The ringing flow's answered call, when no provider's host draws it.
  if (ringingFlow && placedCall.owner === owner && placedCall.screens === 'owner') {
    const { screenOptions } = placedCall;
    return (
      <CometChatLayoutDirectionScope direction={dir}>
        <CometChatCallButtonsScreens
          activeCall={placedCall.activeCall}
          showOutgoingCallScreen={false}
          showOngoingCall={placedCall.showOngoingCall}
          callSessionId={placedCall.callSessionId}
          isDirectCalling={placedCall.isDirectCalling}
          isGroupAudioCall={placedCall.isGroupAudioCall}
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          callSettings={screenOptions.callSettings}
          onCancel={() => undefined}
          onCallEnded={() => {
            callStore.dispatch({ type: 'CALL_RESET' });
            screenOptions.onCallEnded?.();
          }}
          onError={screenOptions.onError}
        />
      </CometChatLayoutDirectionScope>
    );
  }

  // Ongoing call screen (after accepting)
  if (showOngoingCall && sessionId) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const resolvedCallSettings: SessionSettings | undefined =
      callSettingsBuilder && callRef.current ? callSettingsBuilder(callRef.current) : undefined;

    return (
      <CometChatOngoingCall
        sessionID={sessionId}
        isAudioOnly={isAudioOnly}
        isDirectCalling={false}
        {...(resolvedCallSettings !== undefined && { callSettings: resolvedCallSettings })}
        onCallEnded={handleCallEnded}
        onError={onError ?? null}
        layoutDirection={dir}
      />
    );
  }

  // No incoming call
  if (!incomingCall) return null;

  const callerName = incomingCall.getSender().getName() || 'Unknown';
  const callerAvatar = incomingCall.getSender().getAvatar();
  const isVoiceCall = incomingCall.getType() === 'audio';

  const rootClass = ['cometchat-incoming-call', className].filter(Boolean).join(' ');

  return (
    <CometChatLayoutDirectionScope direction={dir}>
      <div
        className={rootClass}
        role="alertdialog"
        aria-label={fillTemplate(getLocalizedString(
          isVoiceCall ? 'accessibility_incoming_voice_call_from' : 'accessibility_incoming_video_call_from'
        ), { name: callerName })}
        dir={dir}
      >
        {itemView ? (
          itemView(incomingCall)
        ) : (
          <div className={'cometchat-incoming-call__info'}>
            <div className={'cometchat-incoming-call__avatar'}>
              {leadingView ? (
                leadingView(incomingCall)
              ) : (
                <CometChatAvatar.Root name={callerName} image={callerAvatar} size="medium">
                  <CometChatAvatar.Image />
                  <CometChatAvatar.Initials />
                </CometChatAvatar.Root>
              )}
            </div>
            <div className={'cometchat-incoming-call__details'}>
              {titleView ? (
                titleView(incomingCall)
              ) : (
                <div className={'cometchat-incoming-call__title'}>{callerName}</div>
              )}
              {subtitleView ? (
                subtitleView(incomingCall)
              ) : (
                <div className={'cometchat-incoming-call__subtitle'}>
                  {getLocalizedString(isVoiceCall ? 'incoming_call_voice' : 'incoming_call_video')}
                </div>
              )}
            </div>
            {trailingView && (
              <div className={'cometchat-incoming-call__trailing'}>{trailingView(incomingCall)}</div>
            )}
          </div>
        )}

        <div className={'cometchat-incoming-call__button-group'}>
          <button
            type="button"
            className={'cometchat-incoming-call__button-decline'}
            onClick={() => void handleDecline()}
            aria-label={getLocalizedString('incoming_call_confirm_no')}
          >
            {getLocalizedString('incoming_call_confirm_no')}
          </button>
          <button
            type="button"
            className={'cometchat-incoming-call__button-accept'}
            onClick={() => void handleAccept()}
            aria-label={getLocalizedString('incoming_call_confirm_yes')}
          >
            {getLocalizedString('incoming_call_confirm_yes')}
          </button>
        </div>
      </div>
    </CometChatLayoutDirectionScope>
  );
};

CometChatIncomingCall.displayName = 'CometChatIncomingCall';
