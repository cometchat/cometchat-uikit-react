/**
 * Unit tests for useOngoingCall: joining a session (token, settings, listeners),
 * the Calls SDK's leave events, ending a call for default and direct calling,
 * listener cleanup, and error reporting.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { GlobalConfigProvider } from '../../context/GlobalConfigContext';

type Listener = (payload?: unknown) => void;
type Fn = ReturnType<typeof vi.fn>;
interface CallsSdkMock {
  generateToken: Fn;
  joinSession: Fn;
  leaveSession: Fn;
  addEventListener: Fn;
  getActiveSession: Fn;
}

const mocks = vi.hoisted(() => {
  class CometChatException {
    constructor(public code: string) {}
  }
  const listeners = new Map<string, (payload?: unknown) => void>();
  const unsubscribe = vi.fn();
  return {
    CometChatException,
    listeners,
    unsubscribe,
    calls: null as CallsSdkMock | null,
    sdk: {
      getLoggedinUser: vi.fn(),
      endCall: vi.fn(),
      clearActiveCall: vi.fn(),
    },
  };
});

vi.mock('@cometchat/chat-sdk-javascript', () => ({
  CometChat: mocks.sdk,
  CometChatException: mocks.CometChatException,
}));

vi.mock('../../CometChatUIKit/CometChatCalls', () => ({
  get CometChatUIKitCalls() {
    return mocks.calls;
  },
}));

import { useOngoingCall, type UseOngoingCallOptions } from '../useOngoingCall';

function installCallsSdk(): CallsSdkMock {
  const calls: CallsSdkMock = {
    generateToken: vi.fn().mockResolvedValue({ token: 'tok-1' }),
    joinSession: vi.fn(),
    leaveSession: vi.fn(),
    getActiveSession: vi.fn(() => null),
    addEventListener: vi.fn((name: string, cb: Listener) => {
      mocks.listeners.set(name, cb);
      return mocks.unsubscribe;
    }),
  };
  mocks.calls = calls;
  return calls;
}

function fire(name: string, payload?: unknown) {
  const listener = mocks.listeners.get(name);
  if (!listener) throw new Error(`no "${name}" listener registered`);
  act(() => {
    listener(payload);
  });
}

function setup(options: Partial<UseOngoingCallOptions> = {}) {
  const onCallEnded = vi.fn();
  const onError = vi.fn();
  const hook = renderHook(() =>
    useOngoingCall({ sessionId: 's1', onCallEnded, onError, ...options })
  );
  return { ...hook, onCallEnded, onError };
}

const frame = document.createElement('div');

describe('useOngoingCall', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listeners.clear();
    mocks.sdk.getLoggedinUser.mockResolvedValue({ getUid: () => 'me' });
    mocks.sdk.endCall.mockResolvedValue(undefined);
    installCallsSdk();
  });

  describe('startCall', () => {
    it('generates a token, joins with video settings and marks the call active', async () => {
      const calls = installCallsSdk();
      const { result } = setup();
      expect(result.current.isCallActive).toBe(false);

      await act(() => result.current.startCall(frame));

      expect(calls.generateToken).toHaveBeenCalledWith('s1');
      expect(calls.joinSession).toHaveBeenCalledWith(
        'tok-1',
        expect.objectContaining({ sessionType: 'VIDEO' }),
        frame
      );
      expect(result.current.isCallActive).toBe(true);
      expect([...mocks.listeners.keys()].sort()).toEqual([
        'onConnectionClosed',
        'onConnectionFailed',
        'onLeaveSessionButtonClicked',
        'onSessionLeft',
      ]);
    });

    it('joins audio-only calls as a voice session', async () => {
      const calls = installCallsSdk();
      const { result } = setup({ isAudioOnly: true });
      await act(() => result.current.startCall(frame));
      expect(calls.joinSession).toHaveBeenCalledWith(
        'tok-1',
        expect.objectContaining({ sessionType: 'VOICE' }),
        frame
      );
    });

    it("joins with callSettings, else the app's global settings, over the defaults", async () => {
      const global = { layout: 'SIDEBAR', sessionType: 'VIDEO' };
      const wrapper = ({ children }: { children: React.ReactNode }) =>
        React.createElement(GlobalConfigProvider, {
          config: { callSettingsBuilder: global },
          children,
        });
      const joinedWith = async (options: Partial<UseOngoingCallOptions>) => {
        const calls = installCallsSdk();
        const { result } = renderHook(() => useOngoingCall({ sessionId: 's1', ...options }), {
          wrapper,
        });
        await act(() => result.current.startCall(frame));
        return calls.joinSession.mock.calls[0]?.[1] as Record<string, unknown>;
      };

      // The global settings, with the call's type over theirs…
      expect(await joinedWith({ isAudioOnly: true })).toMatchObject({
        layout: 'SIDEBAR',
        sessionType: 'VOICE',
        startAudioMuted: false,
      });
      // …until the hook is given its own.
      expect(
        await joinedWith({ isAudioOnly: true, callSettings: { layout: 'SPOTLIGHT' } })
      ).toMatchObject({
        layout: 'SPOTLIGHT',
        sessionType: 'VOICE',
      });
      // Without isAudioOnly, the settings' own session type decides.
      expect(await joinedWith({ callSettings: { sessionType: 'VOICE' } })).toMatchObject({
        sessionType: 'VOICE',
      });
    });

    it('uses the latest session id', async () => {
      const calls = installCallsSdk();
      const { result, rerender } = renderHook(
        (props: { sessionId: string }) => useOngoingCall(props),
        {
          initialProps: { sessionId: 's1' },
        }
      );
      rerender({ sessionId: 's2' });
      await act(() => result.current.startCall(frame));
      expect(calls.generateToken).toHaveBeenCalledWith('s2');
    });

    it('reports when the Calls SDK is not installed', async () => {
      mocks.calls = null;
      const { result, onError } = setup();
      await act(() => result.current.startCall(frame));
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('Calls SDK not available') })
      );
      expect(result.current.isCallActive).toBe(false);
    });

    it('reports a failed token request and stays inactive', async () => {
      const calls = installCallsSdk();
      calls.generateToken.mockRejectedValue(new mocks.CometChatException('ERR_TOKEN'));
      const { result, onError } = setup();
      await act(() => result.current.startCall(frame));
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'ERR_TOKEN' }));
      expect(calls.joinSession).not.toHaveBeenCalled();
      expect(result.current.isCallActive).toBe(false);
    });

    // Known issue: the "No logged-in user found" error is a plain Error, and the catch only
    // forwards CometChatException instances, so the caller is never told why the call didn't start.
    it.fails('reports when nobody is logged in', async () => {
      mocks.sdk.getLoggedinUser.mockResolvedValue(null);
      const { result, onError } = setup();
      await act(() => result.current.startCall(frame));
      expect(onError).toHaveBeenCalled();
    });
  });

  describe('a 1:1 call on the Calls SDK ringing flow', () => {
    const refused = { error: { name: 'SESSION_ALREADY_PREPARED', message: 'prepared' } };
    function preparedSession(joinResult: unknown = { error: null }) {
      const session = {
        sessionId: 's1',
        isSessionActive: () => true,
        join: vi.fn().mockResolvedValue(joinResult),
      };
      mocks.calls!.getActiveSession.mockReturnValue(session);
      mocks.calls!.joinSession.mockResolvedValue(refused);
      return session;
    }

    it('joins the session prepared for it when the direct join is refused', async () => {
      const session = preparedSession();
      const { result, onError } = setup();
      await act(() => result.current.startCall(frame));
      await waitFor(() => {
        expect(session.join).toHaveBeenCalledWith(frame);
      });
      expect(result.current.isCallActive).toBe(true);
      expect(onError).not.toHaveBeenCalled();
    });

    it('reports a failed join of the prepared session and stays inactive', async () => {
      preparedSession({ error: { name: 'JOIN_FAILED', message: 'no' } });
      const { result, onError } = setup();
      await act(() => result.current.startCall(frame));
      await waitFor(() => {
        expect(onError).toHaveBeenCalledWith({ name: 'JOIN_FAILED', message: 'no' });
      });
      expect(result.current.isCallActive).toBe(false);
    });

    it('reports a failed first join too, and stays inactive', async () => {
      mocks.calls!.joinSession.mockResolvedValue({ error: { name: 'JOIN_FAILED', message: 'no' } });
      const { result, onError } = setup();
      await act(() => result.current.startCall(frame));
      await waitFor(() => {
        expect(onError).toHaveBeenCalledWith({ name: 'JOIN_FAILED', message: 'no' });
      });
      expect(result.current.isCallActive).toBe(false);
    });

    it('ends the call once when its connection closes after joining', async () => {
      const session = preparedSession();
      const { result, onCallEnded } = setup();
      await act(() => result.current.startCall(frame));
      await waitFor(() => {
        expect(session.join).toHaveBeenCalled();
      });
      await act(() => Promise.resolve());
      fire('onConnectionClosed');
      fire('onSessionLeft');
      expect(result.current.isCallActive).toBe(false);
      expect(onCallEnded).toHaveBeenCalledTimes(1);
    });

    it('does not end the call for a connection that closes before it joined', async () => {
      mocks.calls!.joinSession.mockReturnValue(new Promise(() => undefined));
      const { result, onCallEnded } = setup();
      await act(() => result.current.startCall(frame));
      fire('onConnectionClosed');
      expect(result.current.isCallActive).toBe(true);
      expect(onCallEnded).not.toHaveBeenCalled();
    });
  });

  describe('a connection lost for good', () => {
    /** What the Calls SDK reports when it gives up on a connection; on a 1:1 session it reports nothing more. */
    const lostForGood = {
      name: 'connection.otherError',
      message: 'item-not-found',
      recoverable: false,
    };

    it('ends the call once, leaves the session and clears the active call, once joined', async () => {
      const { result, onCallEnded } = setup();
      await act(() => result.current.startCall(frame));
      await act(() => Promise.resolve());
      fire('onConnectionFailed', lostForGood);
      fire('onConnectionFailed', lostForGood);
      fire('onSessionLeft');
      expect(onCallEnded).toHaveBeenCalledTimes(1);
      expect(mocks.calls!.leaveSession).toHaveBeenCalledTimes(1);
      expect(mocks.sdk.clearActiveCall).toHaveBeenCalled();
      expect(result.current.isCallActive).toBe(false);
    });

    it('keeps the call through a failure the Calls SDK recovers from', async () => {
      const { result, onCallEnded } = setup();
      await act(() => result.current.startCall(frame));
      await act(() => Promise.resolve());
      fire('onConnectionFailed', { ...lostForGood, recoverable: true });
      expect(onCallEnded).not.toHaveBeenCalled();
      expect(mocks.calls!.leaveSession).not.toHaveBeenCalled();
      expect(result.current.isCallActive).toBe(true);
    });

    it('leaves a failure before the join to the join', async () => {
      mocks.calls!.joinSession.mockReturnValue(new Promise(() => undefined));
      const { result, onCallEnded } = setup();
      await act(() => result.current.startCall(frame));
      fire('onConnectionFailed', lostForGood);
      expect(onCallEnded).not.toHaveBeenCalled();
      expect(mocks.calls!.leaveSession).not.toHaveBeenCalled();
    });
  });

  describe('leave events from the call screen', () => {
    it('session left: clears the active call (default calling) and reports the end', async () => {
      const { result, onCallEnded } = setup();
      await act(() => result.current.startCall(frame));
      fire('onSessionLeft');
      expect(mocks.sdk.clearActiveCall).toHaveBeenCalled();
      expect(result.current.isCallActive).toBe(false);
      expect(onCallEnded).toHaveBeenCalledTimes(1);
    });

    it('session left with direct calling does not touch the active call', async () => {
      const { result, onCallEnded } = setup({ isDirectCalling: true });
      await act(() => result.current.startCall(frame));
      fire('onSessionLeft');
      expect(mocks.sdk.clearActiveCall).not.toHaveBeenCalled();
      expect(onCallEnded).toHaveBeenCalledTimes(1);
    });

    it('leave button: ends the call on the server, then leaves the session', async () => {
      const calls = installCallsSdk();
      const { result, onCallEnded } = setup();
      await act(() => result.current.startCall(frame));
      fire('onLeaveSessionButtonClicked');
      await waitFor(() => expect(onCallEnded).toHaveBeenCalledTimes(1));
      expect(mocks.sdk.endCall).toHaveBeenCalledWith('s1');
      expect(calls.leaveSession).toHaveBeenCalled();
      expect(result.current.isCallActive).toBe(false);
    });

    it('leave button: reports a failed server end and keeps the session', async () => {
      const calls = installCallsSdk();
      mocks.sdk.endCall.mockRejectedValue(new mocks.CometChatException('ERR_END'));
      const { result, onError, onCallEnded } = setup();
      await act(() => result.current.startCall(frame));
      fire('onLeaveSessionButtonClicked');
      await waitFor(() =>
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'ERR_END' }))
      );
      expect(calls.leaveSession).not.toHaveBeenCalled();
      expect(onCallEnded).not.toHaveBeenCalled();
    });

    it('leave button with direct calling leaves without a server call', async () => {
      const calls = installCallsSdk();
      const { result, onCallEnded } = setup({ isDirectCalling: true });
      await act(() => result.current.startCall(frame));
      fire('onLeaveSessionButtonClicked');
      expect(mocks.sdk.endCall).not.toHaveBeenCalled();
      expect(calls.leaveSession).toHaveBeenCalled();
      expect(onCallEnded).toHaveBeenCalledTimes(1);
    });
  });

  describe('endCall / endSession', () => {
    it('endCall ends on the server, leaves and reports the end', async () => {
      const calls = installCallsSdk();
      const { result, onCallEnded } = setup();
      await act(() => result.current.startCall(frame));
      await act(() => result.current.endCall());
      expect(mocks.sdk.endCall).toHaveBeenCalledWith('s1');
      expect(calls.leaveSession).toHaveBeenCalled();
      expect(mocks.unsubscribe).toHaveBeenCalledTimes(4);
      expect(result.current.isCallActive).toBe(false);
      expect(onCallEnded).toHaveBeenCalledTimes(1);
    });

    it('endCall reports a server failure and keeps the call', async () => {
      mocks.sdk.endCall.mockRejectedValue(new mocks.CometChatException('ERR_END'));
      const { result, onError, onCallEnded } = setup();
      await act(() => result.current.startCall(frame));
      await act(() => result.current.endCall());
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'ERR_END' }));
      expect(onCallEnded).not.toHaveBeenCalled();
      expect(result.current.isCallActive).toBe(true);
    });

    it('endCall with direct calling skips the server', async () => {
      const { result, onCallEnded } = setup({ isDirectCalling: true });
      await act(() => result.current.endCall());
      expect(mocks.sdk.endCall).not.toHaveBeenCalled();
      expect(onCallEnded).toHaveBeenCalledTimes(1);
    });

    it('endSession leaves locally even without the Calls SDK', () => {
      mocks.calls = null;
      const { result } = setup();
      act(() => {
        result.current.endSession();
      });
      expect(result.current.isCallActive).toBe(false);
    });
  });

  it('replaces listeners when a call is restarted and removes them on unmount', async () => {
    const { result, unmount } = setup();
    await act(() => result.current.startCall(frame));
    await act(() => result.current.startCall(frame));
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(4);
    unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(8);
  });
});
