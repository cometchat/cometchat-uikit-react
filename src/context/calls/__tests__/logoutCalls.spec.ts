// logoutCalls: CometChatUIKit.logout() ends this tab's ringing-flow or group call first (K12).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { callStore, type RingingSession } from '../callStore';
import { LOGOUT_CALL_WAIT_MS, endRingingCallsForLogout } from '../logoutCalls';

const calls = vi.hoisted(() => ({ sdk: null as Record<string, unknown> | null }));
vi.mock('../../../CometChatUIKit/CometChatCalls', () => ({
  get CometChatUIKitCalls() {
    return calls.sdk;
  },
}));

const incoming = vi.hoisted(() => ({ endForLogout: vi.fn() }));
vi.mock('../incomingRingingCall', () => ({
  endIncomingRingForLogout: () => incoming.endForLogout() as Promise<void>,
}));

const tabs = vi.hoisted(() => ({ close: vi.fn() }));
vi.mock('../ringTabSync', () => ({
  closeTabSync: () => {
    tabs.close();
  },
}));

function fakeSession(sessionId: string) {
  return {
    sessionId,
    join: vi.fn(),
    leave: vi.fn().mockResolvedValue(undefined),
    isSessionActive: vi.fn(() => true),
    addEventListener: vi.fn(() => () => undefined),
  };
}

function callFor(sessionId: string) {
  const call = new CometChat.Call('bob', 'audio', CometChat.RECEIVER_TYPE.USER);
  call.setSessionId(sessionId);
  return call;
}

const sdk = () =>
  calls.sdk as { endCall: ReturnType<typeof vi.fn>; leaveSession: ReturnType<typeof vi.fn> };

function ringOut(sessionId = 'out-1') {
  callStore.dispatch({
    type: 'OUTGOING_CALL_PLACED',
    call: callFor(sessionId),
    owner: 'button',
    screens: 'host',
    screenOptions: {},
    flow: 'ringing',
    session: fakeSession(sessionId),
  });
}

function joined(session: RingingSession | null, sessionId = 'joined-1') {
  callStore.dispatch({
    type: 'INCOMING_CALL_ANSWERED',
    call: callFor(sessionId),
    owner: 'card',
    screens: 'host',
    screenOptions: {},
    session,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  calls.sdk = {
    endCall: vi.fn().mockResolvedValue({ error: null }),
    leaveSession: vi.fn().mockResolvedValue(undefined),
    initiateCall: vi.fn(),
  };
  incoming.endForLogout.mockReset().mockResolvedValue(undefined);
  tabs.close.mockReset();
});

afterEach(() => {
  callStore.dispatch({ type: 'CALL_RESET' });
  vi.useRealTimers();
});

describe('endRingingCallsForLogout', () => {
  it('cancels a call ringing out', async () => {
    ringOut('out-cancel');

    await endRingingCallsForLogout();

    expect(sdk().endCall).toHaveBeenCalledWith('out-cancel', 'cancelled');
    expect(callStore.getState().owner).toBe('');
  });

  it('stops a call ringing in, through the callee flow', async () => {
    await endRingingCallsForLogout();
    expect(incoming.endForLogout).toHaveBeenCalled();
    expect(sdk().endCall).not.toHaveBeenCalled();
  });

  it('leaves a joined call, then closes its screen', async () => {
    const session = fakeSession('joined-leave');
    joined(session, 'joined-leave');

    await endRingingCallsForLogout();

    expect(session.leave).toHaveBeenCalledTimes(1);
    expect(sdk().endCall).not.toHaveBeenCalled();
    expect(callStore.getState().owner).toBe('');
  });

  it('leaves a call joined directly, without a prepared session', async () => {
    joined(null, 'joined-direct');

    await endRingingCallsForLogout();

    expect(sdk().leaveSession).toHaveBeenCalled();
    expect(callStore.getState().owner).toBe('');
  });

  it('drops a call still being placed', async () => {
    callStore.dispatch({ type: 'RINGING_CALL_PLACING', owner: 'button', screens: 'host', screenOptions: {} });

    await endRingingCallsForLogout();

    expect(callStore.getState().owner).toBe('');
  });

  it(`waits ${String(LOGOUT_CALL_WAIT_MS)} ms at most`, async () => {
    const session = fakeSession('joined-slow');
    session.leave.mockReturnValue(new Promise(() => undefined));
    joined(session, 'joined-slow');
    let done = false;

    void endRingingCallsForLogout().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(LOGOUT_CALL_WAIT_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(done).toBe(true);
    expect(callStore.getState().owner).toBe('');
    expect(tabs.close).toHaveBeenCalled();
  });

  describe('a group call', () => {
    const startGroupCall = () => {
      callStore.dispatch({
        type: 'GROUP_CALL_STARTED',
        sessionId: 'group-1',
        isGroupAudioCall: false,
        owner: 'button',
        screens: 'host',
        screenOptions: {},
      });
    };

    it('leaves it, then closes its screen', async () => {
      startGroupCall();

      await endRingingCallsForLogout();

      expect(sdk().leaveSession).toHaveBeenCalledTimes(1);
      expect(sdk().endCall).not.toHaveBeenCalled();
      expect(callStore.getState().owner).toBe('');
    });

    it(`closes its screen after ${String(LOGOUT_CALL_WAIT_MS)} ms when leaving never finishes`, async () => {
      sdk().leaveSession.mockReturnValue(new Promise(() => undefined));
      startGroupCall();

      void endRingingCallsForLogout();
      await vi.advanceTimersByTimeAsync(LOGOUT_CALL_WAIT_MS);

      expect(callStore.getState().owner).toBe('');
    });
  });

  it('resolves when ending the call fails', async () => {
    sdk().endCall.mockRejectedValue(new Error('offline'));
    incoming.endForLogout.mockRejectedValue(new Error('gone'));
    ringOut('out-fails');

    await expect(endRingingCallsForLogout()).resolves.toBeUndefined();
  });
});
