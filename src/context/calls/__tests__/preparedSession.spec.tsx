/**
 * A direct join while the Calls SDK holds a prepared session (SESSION_ALREADY_PREPARED), and the
 * ringing flow's onConnectionClosed backstop in CometChatOngoingCall.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatOngoingCall } from '../../../components/CometChatOngoingCall/CometChatOngoingCall';
import { UIKitSettingsBuilder } from '../../../CometChatUIKit/UIKitSettings';
import { callStore } from '../callStore';
import { dismissIncomingRing, incomingRingStore, receiveIncomingCall } from '../incomingRingingCall';
import { isAlreadyPrepared, makeWayForJoin } from '../preparedSession';

const kit = vi.hoisted(() => ({ settings: { current: null as unknown } }));
vi.mock('../../../CometChatUIKit/CometChatUIKit', () => ({
  CometChatUIKit: {
    getSettings: () => kit.settings.current,
    getLoggedInUser: () => ({ getUid: () => 'me' }),
  },
}));

const chat = vi.hoisted(() => ({
  getLoggedinUser: vi.fn(),
  endCall: vi.fn(),
  clearActiveCall: vi.fn(),
}));
vi.mock('@cometchat/chat-sdk-javascript', async () => {
  const { CometChat: Real } = await vi.importActual<typeof import('@cometchat/chat-sdk-javascript')>(
    '@cometchat/chat-sdk-javascript'
  );
  return { CometChat: Object.assign({}, Real, chat) };
});

/**
 * A stand-in for the Calls SDK's CallSession. Like the SDK's, its listeners are on the one event
 * bus `CometChatCalls.addEventListener` uses too, and leaving it closes the connection.
 */
function fakeSession(sessionId: string) {
  const session = {
    sessionId,
    join: vi.fn().mockResolvedValue({ error: null }),
    leave: vi.fn(() => {
      session.isSessionActive.mockReturnValue(false);
      if (calls.active === session) calls.active = null;
      emit('onConnectionClosed');
      return Promise.resolve();
    }),
    isSessionActive: vi.fn(() => true),
    addEventListener: vi.fn((event: string, listener: () => void) => calls.addEventListener(event, listener)),
  };
  return session;
}

/** Publish an SDK event on the shared bus. */
function emit(event: string) {
  [...(calls.listeners.get(event) ?? [])].forEach(listener => {
    listener();
  });
}

const calls = vi.hoisted(() => {
  /** The SDK's single event bus: every `addEventListener`, static or on a session, is on it. */
  const listeners = new Map<string, Set<() => void>>();
  return {
    listeners,
    active: null as unknown,
    connect: vi.fn(),
    endCall: vi.fn(),
    initiateCall: vi.fn(),
    getUserAuthToken: vi.fn(() => null),
    getActiveSession: vi.fn((): unknown => calls.active),
    generateToken: vi.fn(),
    joinSession: vi.fn(),
    leaveSession: vi.fn(),
    addEventListener: vi.fn((name: string, listener: () => void) => {
      const set = listeners.get(name) ?? new Set();
      set.add(listener);
      listeners.set(name, set);
      return () => {
        set.delete(listener);
      };
    }),
  };
});
vi.mock('../../../CometChatUIKit/CometChatCalls', () => ({ CometChatUIKitCalls: calls }));

const me = { getUid: () => 'me', getName: () => 'Me', getAuthToken: () => 'auth-token' };
const prepared = { data: null, error: { name: 'SESSION_ALREADY_PREPARED', message: 'prepared' } };

function callingSettings() {
  kit.settings.current = new UIKitSettingsBuilder()
    .setAppId('app1')
    .setRegion('us')
    .setCallingEnabled(true)
    .build();
}

function ringFor(sessionId: string) {
  const call = new CometChat.Call('me', 'audio', CometChat.RECEIVER_TYPE.USER);
  call.setSessionId(sessionId);
  call.setSender(new CometChat.User('alice'));
  call.setInitiatedAt(Math.floor(Date.now() / 1000));
  receiveIncomingCall(call, { loggedInUid: 'me', context: { appId: 'app1', region: 'us', sender: null } });
}

beforeEach(() => {
  vi.clearAllMocks();
  calls.active = null;
  calls.listeners.clear();
  chat.getLoggedinUser.mockResolvedValue(me);
  calls.generateToken.mockResolvedValue({ token: 'call-token' });
  calls.joinSession.mockResolvedValue({ data: null, error: null });
  calls.endCall.mockResolvedValue({ error: null });
  callingSettings();
});

afterEach(() => {
  dismissIncomingRing();
  callStore.dispatch({ type: 'CALL_RESET' });
});

describe('isAlreadyPrepared', () => {
  it('reads the error by name or code', () => {
    expect(isAlreadyPrepared(prepared)).toBe(true);
    expect(isAlreadyPrepared({ error: { code: 'SESSION_ALREADY_PREPARED' } })).toBe(true);
    expect(isAlreadyPrepared({ error: null })).toBe(false);
    expect(isAlreadyPrepared(undefined)).toBe(false);
  });
});

describe('makeWayForJoin', () => {
  it("hands back the prepared session when it is the call's", async () => {
    const session = fakeSession('s1');
    calls.active = session;
    expect(await makeWayForJoin('s1')).toBe(session);
    expect(session.leave).not.toHaveBeenCalled();
  });

  it('does nothing without a live session', async () => {
    expect(await makeWayForJoin('s1')).toBeNull();
  });

  it('stops the incoming call ringing here, and waits for its session to close', async () => {
    const session = fakeSession('ringing');
    calls.connect.mockResolvedValue(session);
    ringFor('ringing');
    await act(() => Promise.resolve());
    calls.active = session;

    expect(await makeWayForJoin('group-call')).toBeNull();

    expect(incomingRingStore.getState()).toBeNull();
    await waitFor(() => {
      expect(session.leave).toHaveBeenCalled();
    });
    // Only left here: the caller is told nothing.
    expect(calls.endCall).not.toHaveBeenCalled();
  });

  it('leaves a prepare the kit knows nothing of', async () => {
    const session = fakeSession('apps-own');
    calls.active = session;
    expect(await makeWayForJoin('group-call')).toBeNull();
    expect(session.leave).toHaveBeenCalled();
  });
});

describe('CometChatOngoingCall on the ringing flow', () => {
  it('joins the prepared session of its own call instead (an app’s own onAccept)', async () => {
    const session = fakeSession('s1');
    calls.active = session;
    calls.joinSession.mockResolvedValueOnce(prepared);

    render(<CometChatOngoingCall sessionID="s1" />);

    await waitFor(() => {
      expect(session.join).toHaveBeenCalled();
    });
    expect(calls.joinSession).toHaveBeenCalledTimes(1);
  });

  it('ends the ring in the way, then joins its own call (the group Join bubble)', async () => {
    const session = fakeSession('ringing');
    calls.active = session;
    calls.joinSession.mockResolvedValueOnce(prepared);

    render(<CometChatOngoingCall sessionID="group-call" isDirectCalling />);

    await waitFor(() => {
      expect(calls.joinSession).toHaveBeenCalledTimes(2);
    });
    expect(session.leave).toHaveBeenCalled();
    expect(session.join).not.toHaveBeenCalled();
  });

  it('reports a retry that still fails', async () => {
    const onError = vi.fn();
    calls.active = fakeSession('ringing');
    const failure = { name: 'NETWORK_ERROR', message: 'offline' };
    calls.joinSession.mockResolvedValueOnce(prepared).mockResolvedValueOnce({ data: null, error: failure });

    render(<CometChatOngoingCall sessionID="group-call" isDirectCalling onError={onError} />);

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith(failure);
    });
  });

  it('ends once when the connection closes as well as the session being left', async () => {
    const onCallEnded = vi.fn();
    render(<CometChatOngoingCall sessionID="s1" isDirectCalling onCallEnded={onCallEnded} />);
    await waitFor(() => {
      expect(calls.joinSession).toHaveBeenCalled();
    });

    await act(() => Promise.resolve());

    act(() => {
      emit('onConnectionClosed');
      emit('onSessionLeft');
    });

    expect(onCallEnded).toHaveBeenCalledTimes(1);
  });

  // V1: leaving the prepare in the way publishes onConnectionClosed on the bus this screen hears.
  it('is not ended by the close of the ring it made way for (the group Join bubble)', async () => {
    const onCallEnded = vi.fn();
    const session = fakeSession('ringing');
    calls.connect.mockResolvedValue(session);
    ringFor('ringing');
    await act(() => Promise.resolve());
    calls.active = session;
    calls.joinSession.mockResolvedValueOnce(prepared);

    render(<CometChatOngoingCall sessionID="group-call" isDirectCalling onCallEnded={onCallEnded} />);

    await waitFor(() => {
      expect(calls.joinSession).toHaveBeenCalledTimes(2);
    });
    expect(session.leave).toHaveBeenCalled();
    expect(onCallEnded).not.toHaveBeenCalled();

    // The joined call's own connection closing still ends it.
    act(() => {
      emit('onConnectionClosed');
    });
    expect(onCallEnded).toHaveBeenCalledTimes(1);
  });

  it('is not ended by the close of a prepare the kit knows nothing of', async () => {
    const onCallEnded = vi.fn();
    calls.active = fakeSession('apps-own');
    calls.joinSession.mockResolvedValueOnce(prepared);

    render(<CometChatOngoingCall sessionID="group-call" isDirectCalling onCallEnded={onCallEnded} />);

    await waitFor(() => {
      expect(calls.joinSession).toHaveBeenCalledTimes(2);
    });
    await act(() => Promise.resolve());
    expect(onCallEnded).not.toHaveBeenCalled();
  });

  it('ends when the connection closes while it joins, and the join is cancelled', async () => {
    const onCallEnded = vi.fn();
    let finish: (value: unknown) => void = () => undefined;
    calls.joinSession.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));

    render(<CometChatOngoingCall sessionID="s1" isDirectCalling onCallEnded={onCallEnded} />);
    await waitFor(() => {
      expect(calls.joinSession).toHaveBeenCalled();
    });

    act(() => {
      emit('onConnectionClosed');
    });
    expect(onCallEnded).not.toHaveBeenCalled();
    await act(async () => {
      finish({ data: null, error: { name: 'SESSION_CANCELLED', message: 'cancelled' } });
      await Promise.resolve();
    });

    expect(onCallEnded).toHaveBeenCalledTimes(1);
  });

});
