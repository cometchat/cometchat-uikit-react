/**
 * <CometChatCallHost /> draws the screens of a call placed from the call buttons, so the call
 * survives its button unmounting. The real buttons, store, ringing controller and call screens run;
 * only the SDKs are mocked.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatCallHost } from '../CometChatCallHost';
import { callStore } from '../callStore';
import { CometChatCallButtons } from '../../../components/CometChatCallButtons/CometChatCallButtons';
import { useCometChatCallButtons } from '../../../components/CometChatCallButtons/useCometChatCallButtons';
import { MockCometChatProvider, createMockSDKBridge } from '../../../testing/mock-providers';
import type { CometChatSDKEvent } from '../../CometChatEvents.types';
import { buildUser } from '../../../testing/mock-builders';

interface CallHandlers {
  onIncomingCallReceived?: (call: CometChat.Call) => void;
  onOutgoingCallAccepted?: (call: CometChat.Call) => void;
  onOutgoingCallRejected?: (call: CometChat.Call) => void;
}

const sdk = vi.hoisted(() => {
  const callListeners = new Map<string, unknown>();
  return {
    callListeners,
    addCallListener: vi.fn((id: string, listener: unknown) => {
      callListeners.set(id, listener);
    }),
    removeCallListener: vi.fn((id: string) => {
      callListeners.delete(id);
    }),
    initiateCall: vi.fn(),
    rejectCall: vi.fn(),
    clearActiveCall: vi.fn(),
    sendCustomMessage: vi.fn(),
    getLoggedinUser: vi.fn(),
  };
});

const calls = vi.hoisted(() => ({
  initiateCall: vi.fn(),
  endCall: vi.fn(),
  getUserAuthToken: vi.fn(() => 'calls-token'),
  addEventListener: vi.fn(() => () => undefined),
}));

vi.mock('@cometchat/chat-sdk-javascript', async () => {
  const { CometChat } = await vi.importActual<typeof import('@cometchat/chat-sdk-javascript')>(
    '@cometchat/chat-sdk-javascript'
  );
  return {
    CometChat: Object.assign({}, CometChat, {
      CallListener: vi.fn((callbacks: unknown) => callbacks),
      addCallListener: sdk.addCallListener,
      removeCallListener: sdk.removeCallListener,
      initiateCall: sdk.initiateCall,
      rejectCall: sdk.rejectCall,
      clearActiveCall: sdk.clearActiveCall,
      sendCustomMessage: sdk.sendCustomMessage,
      getLoggedinUser: sdk.getLoggedinUser,
    }),
  };
});

vi.mock('../../../CometChatUIKit/CometChatCalls', () => ({ CometChatUIKitCalls: calls }));

/** A stand-in for the Calls SDK's prepared CallSession, whose events a test fires. */
function fakeSession() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    join: vi.fn().mockResolvedValue({ error: null }),
    leave: vi.fn().mockResolvedValue(undefined),
    isSessionActive: vi.fn(() => true),
    addEventListener: vi.fn((event: string, listener: () => void) => {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
      return () => {
        set.delete(listener);
      };
    }),
    emit(event: string) {
      act(() => {
        listeners.get(event)?.forEach(listener => {
          listener();
        });
      });
    },
  };
}

let session = fakeSession();

const me = { getUid: () => 'me', getName: () => 'Me', getAuthToken: () => 'auth-token' };
const bob = buildUser({ uid: 'bob', name: 'Bob' }) as unknown as CometChat.User;
const carol = buildUser({ uid: 'carol', name: 'Carol' }) as unknown as CometChat.User;

/** The Chat SDK's report of the placed call, as it comes with Connect legacy ringing on. */
const reported = {
  getSessionId: () => 'session-1',
  getSender: () => bob,
} as unknown as CometChat.Call;

const outgoingCalls = () => screen.queryAllByRole('dialog', { name: 'Outgoing call' });
const ongoingCall = () => screen.queryByRole('dialog', { name: 'Ongoing call' });
const settle = () => act(() => Promise.resolve());

/** The host's own call listener, once it has attached one. */
function hostListener(): CallHandlers {
  const entry = [...sdk.callListeners.entries()].find(([id]) => id.startsWith('CometChatCallHost_'));
  if (!entry) throw new Error('the host attached no call listener');
  return entry[1] as CallHandlers;
}

const bridge = createMockSDKBridge();
const onCallEnded = vi.fn();
const onError = vi.fn();
const settings = { layout: 'SPOTLIGHT' };

/** An app with the host around it, showing the call buttons of one chat, or no chat. */
function App({ chatWith }: { chatWith: CometChat.User | null }) {
  return (
    <MockCometChatProvider sdkBridge={bridge.value}>
      <CometChatCallHost>
        {chatWith && (
          <CometChatCallButtons
            user={chatWith}
            callSettingsBuilder={settings}
            onCallEnded={onCallEnded}
            onError={onError}
          />
        )}
      </CometChatCallHost>
    </MockCometChatProvider>
  );
}

/** Calls Bob, then opens a screen with no chat, so his call buttons unmount. */
async function callBobThenLeaveTheChat() {
  const view = render(<App chatWith={bob} />);
  fireEvent.click(screen.getByRole('button', { name: 'Video call' }));
  await waitFor(() => {
    expect(outgoingCalls()).toHaveLength(1);
  });
  view.rerender(<App chatWith={null} />);
  await settle();
  return view;
}

beforeEach(() => {
  callStore.dispatch({ type: 'CALL_RESET' });
  sdk.callListeners.clear();
  vi.clearAllMocks();
  session = fakeSession();
  calls.initiateCall.mockImplementation(() =>
    Promise.resolve({
      data: {
        sessionId: 'session-1',
        messageId: '901',
        conversationId: 'bob_user_me',
        type: 'video',
        status: 'initiated',
        initiatedAt: 1_793_000_000,
        session,
      },
      error: null,
    })
  );
  calls.endCall.mockResolvedValue({ error: null });
  sdk.getLoggedinUser.mockResolvedValue(me);
  // The status poll: the call keeps ringing.
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ data: [{ status: 'initiated' }] }) })
  );
});

afterEach(() => {
  callStore.dispatch({ type: 'CALL_RESET' });
  vi.unstubAllGlobals();
});

describe('CometChatCallHost', () => {
  it('draws the calling screen once, and keeps it when the user opens another chat', async () => {
    const view = await callBobThenLeaveTheChat();

    expect(outgoingCalls()).toHaveLength(1);
    expect(within(outgoingCalls()[0]!).getByText('Bob')).toBeInTheDocument();

    view.rerender(<App chatWith={carol} />);
    await settle();
    expect(screen.getByRole('button', { name: 'Voice call' })).toBeDisabled();
    expect(outgoingCalls()).toHaveLength(1);
  });

  it('cancels the call from the kept screen', async () => {
    await callBobThenLeaveTheChat();

    fireEvent.click(screen.getByRole('button', { name: 'End call' }));

    await waitFor(() => {
      expect(outgoingCalls()).toHaveLength(0);
    });
    await waitFor(() => {
      expect(calls.endCall).toHaveBeenCalledWith('session-1', 'cancelled');
    });
    expect(sdk.rejectCall).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("closes the kept screen and reports the error to the button's onError when cancelling fails", async () => {
    const ended = { code: 'ERR_CALL_ENDED' };
    calls.endCall.mockResolvedValue({ error: ended });
    await callBobThenLeaveTheChat();

    fireEvent.click(screen.getByRole('button', { name: 'End call' }));

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith(ended);
    });
    expect(outgoingCalls()).toHaveLength(0);
  });

  it("joins with the button's settings when the call is answered, and calls its onCallEnded on leaving", async () => {
    await callBobThenLeaveTheChat();
    expect(sdk.callListeners.size).toBe(1);
    // The settings are frozen into the session prepared while the call rings.
    expect(calls.initiateCall).toHaveBeenCalledWith('bob', {
      type: 'video',
      receiverType: 'user',
      sessionSettings: expect.objectContaining({ layout: 'SPOTLIGHT', sessionType: 'VIDEO' }),
    });

    session.emit('onParticipantJoined');

    await waitFor(() => {
      expect(session.join).toHaveBeenCalledWith(ongoingCall());
    });
    expect(outgoingCalls()).toHaveLength(0);

    session.emit('onSessionLeft');
    expect(onCallEnded).toHaveBeenCalledTimes(1);
    expect(ongoingCall()).toBeNull();
    expect(callStore.getState().owner).toBe('');
  });

  it("reports a failed join to the button's onError, with the Chat SDK's report as the answer", async () => {
    const denied = { code: 'ERR_TOKEN', message: 'no token' };
    session.join.mockResolvedValue({ error: denied });
    await callBobThenLeaveTheChat();

    act(() => {
      hostListener().onOutgoingCallAccepted?.(reported);
    });

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith(denied);
    });
    expect(ongoingCall()).toBeNull();
  });

  it('closes the kept screen when Bob declines', async () => {
    await callBobThenLeaveTheChat();

    act(() => {
      hostListener().onOutgoingCallRejected?.(reported);
    });

    expect(outgoingCalls()).toHaveLength(0);
    expect(session.leave).toHaveBeenCalled();
    expect(sdk.clearActiveCall).not.toHaveBeenCalled();
  });

  it('closes the kept screen when the UI reports a call ended', async () => {
    await callBobThenLeaveTheChat();

    act(() => {
      bridge.emit({ type: 'ui:call/ended' } as unknown as CometChatSDKEvent);
    });

    expect(outgoingCalls()).toHaveLength(0);
    expect(callStore.getState().owner).toBe('');
  });

  it('listens for the call only while it draws one', async () => {
    render(<App chatWith={bob} />);
    await settle();
    expect([...sdk.callListeners.keys()].some(id => id.startsWith('CometChatCallHost_'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Video call' }));
    await waitFor(() => {
      expect(outgoingCalls()).toHaveLength(1);
    });
    expect(hostListener()).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'End call' }));
    await waitFor(() => {
      expect(outgoingCalls()).toHaveLength(0);
    });
    expect([...sdk.callListeners.keys()].some(id => id.startsWith('CometChatCallHost_'))).toBe(false);
  });

  it('ignores the UI reporting a call ended while it draws no call', async () => {
    render(<App chatWith={bob} />);
    await settle();
    const dispatch = vi.spyOn(callStore, 'dispatch');

    act(() => {
      bridge.emit({ type: 'ui:call/ended' } as unknown as CometChatSDKEvent);
    });

    // Only the button resets; the host has nothing to close.
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(callStore.getState().owner).toBe('');
    dispatch.mockRestore();
  });

  it('leaves a call placed through useCometChatCallButtons to the code that placed it', async () => {
    function OwnCallUI() {
      const { initiateVideoCall, showOutgoingCallScreen } = useCometChatCallButtons({ user: bob });
      return (
        <button type="button" onClick={() => void initiateVideoCall()}>
          {showOutgoingCallScreen ? 'Calling Bob' : 'Call Bob'}
        </button>
      );
    }
    render(
      <MockCometChatProvider>
        <CometChatCallHost>
          <OwnCallUI />
        </CometChatCallHost>
      </MockCometChatProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Call Bob' }));

    expect(await screen.findByRole('button', { name: 'Calling Bob' })).toBeInTheDocument();
    expect(outgoingCalls()).toHaveLength(0);
  });
});
