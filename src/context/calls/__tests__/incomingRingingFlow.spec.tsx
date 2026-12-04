/**
 * CometChatIncomingCall with the internal ringing flow switch on: the real card, ring module, call
 * store, host and screens, with the SDKs mocked. The switch off is covered by the card's own specs.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatCallHost } from '../CometChatCallHost';
import { callStore } from '../callStore';
import { dismissIncomingRing, incomingRingStore } from '../incomingRingingCall';
import { CometChatIncomingCall } from '../../../components/CometChatIncomingCall/CometChatIncomingCall';
import { CometChatCallButtons } from '../../../components/CometChatCallButtons/CometChatCallButtons';
import type { CometChatIncomingCallProps } from '../../../components/CometChatIncomingCall/CometChatIncomingCall.types';
import { MockCometChatProvider } from '../../../testing/mock-providers';
import { UIKitSettingsBuilder } from '../../../CometChatUIKit/UIKitSettings';
import { GlobalConfigProvider, type CometChatGlobalConfig } from '../../GlobalConfigContext';
import type { CometChatEventsContextValue, CometChatUIEvent } from '../../CometChatEvents.types';

const kit = vi.hoisted(() => ({ settings: { current: null as unknown } }));

vi.mock('../../../CometChatUIKit/CometChatUIKit', () => ({
  CometChatUIKit: {
    getSettings: () => kit.settings.current,
    isCallingReady: () => true,
    getLoggedInUser: () => ({ getUid: () => 'me' }),
  },
}));

const sound = vi.hoisted(() => ({ onIncomingCall: vi.fn(), pause: vi.fn() }));
vi.mock('../../../resources/CometChatSoundManager/CometChatSoundManager', () => ({
  CometChatSoundManager: sound,
}));

const chat = vi.hoisted(() => ({
  addCallListener: vi.fn(),
  removeCallListener: vi.fn(),
  acceptCall: vi.fn(),
  rejectCall: vi.fn(),
  getLoggedinUser: vi.fn(),
}));

vi.mock('@cometchat/chat-sdk-javascript', async () => {
  const { CometChat: Real } = await vi.importActual<typeof import('@cometchat/chat-sdk-javascript')>(
    '@cometchat/chat-sdk-javascript'
  );
  return {
    CometChat: Object.assign({}, Real, chat, { CallListener: vi.fn((callbacks: unknown) => callbacks) }),
  };
});

function fakeSession() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    sessionId: 's1',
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

const calls = vi.hoisted(() => ({
  connect: vi.fn(),
  endCall: vi.fn(),
  initiateCall: vi.fn(),
  getActiveSession: vi.fn(() => null),
  getUserAuthToken: vi.fn(() => 'calls-token'),
  generateToken: vi.fn(),
  joinSession: vi.fn(),
  addEventListener: vi.fn(() => () => undefined),
}));
vi.mock('../../../CometChatUIKit/CometChatCalls', () => ({ CometChatUIKitCalls: calls }));

const alice = new CometChat.User('alice');
alice.setName('Alice');
const bob = new CometChat.User('bob');
bob.setName('Bob');

/**
 * A call as the Chat SDK's CallListener hands it over. One placed on the ringing flow carries the
 * backend's `ringingFlow: v2` stamp in its call entity's data; one placed on today's flow doesn't.
 */
function incoming(
  sessionId = 's1',
  type = 'video',
  flow: 'ringing' | 'legacy' = 'ringing',
  from: CometChat.User = alice
) {
  const call = new CometChat.Call('me', type, CometChat.RECEIVER_TYPE.USER);
  call.setSessionId(sessionId);
  call.setSender(from);
  call.setInitiatedAt(Math.floor(Date.now() / 1000));
  const entity = { sessionid: sessionId, status: 'initiated', data: flow === 'ringing' ? { ringingFlow: 'v2' } : {} };
  call.setData({ action: 'initiated', entities: { on: { entity, entityType: 'call' } } });
  return call;
}

const published: CometChatUIEvent[] = [];
const events: CometChatEventsContextValue = {
  subscribe: () => () => undefined,
  publish: event => {
    published.push(event);
  },
};

const card = () => screen.queryByRole('alertdialog');
const ongoingCall = () => screen.queryByRole('dialog', { name: 'Ongoing call' });
const settle = () => act(() => Promise.resolve());

function App({
  hosted = true,
  globalConfig = {},
  children,
  ...props
}: {
  hosted?: boolean;
  globalConfig?: CometChatGlobalConfig;
  children?: React.ReactNode;
} & CometChatIncomingCallProps) {
  const incomingCard = (
    <>
      {children}
      <CometChatIncomingCall {...props} />
    </>
  );
  return (
    <MockCometChatProvider eventsContext={events}>
      <GlobalConfigProvider config={globalConfig}>
        {hosted ? <CometChatCallHost>{incomingCard}</CometChatCallHost> : incomingCard}
      </GlobalConfigProvider>
    </MockCometChatProvider>
  );
}

/** The card's Chat SDK call listener. */
function listener() {
  const registered = chat.addCallListener.mock.calls;
  return registered[registered.length - 1]?.[1] as {
    onIncomingCallReceived: (call: CometChat.Call) => void;
    onIncomingCallCancelled: (call?: CometChat.Call) => void;
  };
}

async function ring(call = incoming()) {
  act(() => {
    listener().onIncomingCallReceived(call);
  });
  await settle();
  return call;
}

beforeEach(() => {
  vi.clearAllMocks();
  callStore.dispatch({ type: 'CALL_RESET' });
  published.length = 0;
  session = fakeSession();
  calls.connect.mockImplementation(() => Promise.resolve(session));
  calls.endCall.mockResolvedValue({ error: null });
  calls.getActiveSession.mockReturnValue(null);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ data: [{ status: 'initiated' }] }) }))
  );
  kit.settings.current = new UIKitSettingsBuilder()
    .setAppId('app1')
    .setRegion('us')
    .setCallingEnabled(true)
    .build();
});

afterEach(() => {
  act(() => {
    dismissIncomingRing();
    callStore.dispatch({ type: 'CALL_RESET' });
  });
  vi.unstubAllGlobals();
});

describe('CometChatIncomingCall on the ringing flow', () => {
  it('rings with the tone, and prepares with the callSettingsBuilder result', async () => {
    const builder = vi.fn(() => ({ layout: 'SPOTLIGHT' }));
    render(<App callSettingsBuilder={builder} />);
    const call = await ring();

    expect(card()).not.toBeNull();
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(sound.onIncomingCall).toHaveBeenCalled();
    expect(builder).toHaveBeenCalledWith(call);
    expect(calls.connect).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ layout: 'SPOTLIGHT', sessionType: 'VIDEO', isPeerCall: true })
    );
    expect(chat.acceptCall).not.toHaveBeenCalled();
  });

  it("prepares with the provider's callSettingsBuilder when the card has none", async () => {
    render(<App globalConfig={{ callSettingsBuilder: { layout: 'SIDEBAR', startVideoPaused: true } }} />);
    await ring();

    expect(calls.connect).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ layout: 'SIDEBAR', startVideoPaused: true, sessionType: 'VIDEO' })
    );
  });

  it("prefers the card's callSettingsBuilder to the provider's", async () => {
    render(
      <App
        callSettingsBuilder={() => ({ layout: 'SPOTLIGHT' })}
        globalConfig={{ callSettingsBuilder: { layout: 'SIDEBAR', startVideoPaused: true } }}
      />
    );
    await ring();

    const settings = calls.connect.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(settings.layout).toBe('SPOTLIGHT');
    expect(settings.startVideoPaused).toBe(false);
  });

  it("without a prepared session, the answer joins with the settings the prepare would have used", async () => {
    calls.connect.mockRejectedValueOnce({ name: 'TOKEN_GENERATION_FAILED' });
    calls.generateToken.mockResolvedValue({ token: 'call-token' });
    calls.joinSession.mockResolvedValue({ data: null, error: null });
    chat.getLoggedinUser.mockResolvedValue({ getUid: () => 'me', getAuthToken: () => 'auth-token' });
    render(<App globalConfig={{ callSettingsBuilder: { layout: 'SIDEBAR', sessionType: 'VIDEO' } }} />);
    await ring(incoming('s1', 'audio'));

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));

    await waitFor(() => {
      expect(calls.joinSession).toHaveBeenCalled();
    });
    expect(callStore.getState()).toMatchObject({ flow: 'ringing', session: null });
    // A voice call, whatever the settings say, and a hang-up ends it for both people.
    expect(calls.joinSession.mock.calls[0]?.[1]).toMatchObject({
      layout: 'SIDEBAR',
      sessionType: 'VOICE',
      isPeerCall: true,
      startAudioMuted: false,
    });
  });

  it('answering hands the call to the host, which joins the prepared session', async () => {
    render(<App />);
    const call = await ring();

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));

    await waitFor(() => {
      expect(ongoingCall()).not.toBeNull();
    });
    expect(card()).toBeNull();
    expect(session.join).toHaveBeenCalled();
    expect(sound.pause).toHaveBeenCalled();
    expect(published).toContainEqual({ type: 'ui:call/accepted', call });
    expect(callStore.getState()).toMatchObject({ screens: 'host', flow: 'ringing', session });
  });

  it('draws the answered call itself without a host, and ends it on leaving', async () => {
    const onCallEnded = vi.fn();
    render(<App hosted={false} onCallEnded={onCallEnded} />);
    await ring();

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => {
      expect(ongoingCall()).not.toBeNull();
    });
    expect(callStore.getState().screens).toBe('owner');

    session.emit('onSessionLeft');

    expect(ongoingCall()).toBeNull();
    expect(onCallEnded).toHaveBeenCalled();
    expect(published).toContainEqual({ type: 'ui:call/ended' });
    expect(callStore.getState().owner).toBe('');
  });

  it('declining ends the call as rejected and closes the card', async () => {
    render(<App />);
    const call = await ring();

    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    await settle();

    expect(calls.endCall).toHaveBeenCalledWith('s1', 'rejected');
    expect(chat.rejectCall).not.toHaveBeenCalled();
    expect(card()).toBeNull();
    expect(sound.pause).toHaveBeenCalled();
    expect(published).toContainEqual({ type: 'ui:call/rejected', call });
  });

  it("reports a decline the SDK couldn't send", async () => {
    const onError = vi.fn();
    const error = { name: 'NETWORK_ERROR', message: 'offline' };
    calls.endCall.mockResolvedValueOnce({ error });
    render(<App onError={onError} />);
    await ring();

    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith(error);
    });
  });

  it('closes the card when the Chat SDK reports a cancel of this call', async () => {
    render(<App />);
    const call = await ring();

    act(() => {
      listener().onIncomingCallCancelled(incoming('another'));
    });
    expect(card()).not.toBeNull();

    act(() => {
      listener().onIncomingCallCancelled(call);
    });
    expect(card()).toBeNull();
    expect(sound.pause).toHaveBeenCalled();
  });

  it('closes the card when the prepared session closes', async () => {
    render(<App />);
    await ring();

    session.emit('onConnectionClosed');

    expect(card()).toBeNull();
  });

  it('a custom onAccept takes the prepared session over', async () => {
    const onAccept = vi.fn();
    render(<App onAccept={onAccept} />);
    const call = await ring();

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await settle();

    expect(onAccept).toHaveBeenCalledWith(call);
    expect(card()).toBeNull();
    expect(session.leave).not.toHaveBeenCalled();
    expect(callStore.getState().owner).toBe('');
  });

  it('a custom onDecline is followed by leaving the prepared session, sending nothing', async () => {
    const onDecline = vi.fn();
    render(<App onDecline={onDecline} />);
    const call = await ring();

    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    await settle();

    expect(onDecline).toHaveBeenCalledWith(call);
    expect(session.leave).toHaveBeenCalled();
    expect(calls.endCall).not.toHaveBeenCalled();
    expect(published).toContainEqual({ type: 'ui:call/rejected', call });
  });

  it('answers a second call busy while one rings, without showing it or ringing again', async () => {
    render(<App />);
    await ring();
    sound.onIncomingCall.mockClear();

    await ring(incoming('s2', 'video', 'ringing', bob));

    expect(calls.endCall).toHaveBeenCalledWith('s2', 'busy');
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(sound.onIncomingCall).not.toHaveBeenCalled();
  });

  it('rings for a call its caller places again at once, before the cancel shows here', async () => {
    render(<App />);
    await ring();
    sound.onIncomingCall.mockClear();

    await ring(incoming('s2'));

    expect(calls.endCall).not.toHaveBeenCalledWith('s2', 'busy');
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(sound.onIncomingCall).toHaveBeenCalledTimes(1);
  });

  it("disables the call buttons while it rings, and enables them once the ring ends", async () => {
    render(
      <App>
        <CometChatCallButtons user={alice} />
      </App>
    );
    await settle();
    const call = incoming();
    act(() => {
      // Every listener hears it: the card's and the buttons'.
      for (const [, registered] of chat.addCallListener.mock.calls) {
        (registered as { onIncomingCallReceived?: (c: CometChat.Call) => void }).onIncomingCallReceived?.(call);
      }
    });
    await settle();
    const voice = () => screen.getByRole('button', { name: 'Voice call' });
    expect(card()).not.toBeNull();
    expect(voice()).toBeDisabled();

    // The caller gave up: the Chat SDK reports no cancel for a ringing-flow call.
    act(() => {
      dismissIncomingRing('over', 's1');
    });
    await settle();

    expect(card()).toBeNull();
    expect(voice()).toBeEnabled();
  });

  it('stops ringing when the card unmounts', async () => {
    const view = render(<App />);
    await ring();

    view.unmount();

    expect(incomingRingStore.getState()).toBeNull();
    await settle();
    expect(session.leave).toHaveBeenCalled();
  });

  // V11: a caller on today's flow (no stamp) is answered with today's acceptCall, switch on or not.
  describe('a call placed on today’s flow', () => {
    it('rings on today’s flow, and is answered with acceptCall', async () => {
      const call = incoming('s1', 'video', 'legacy');
      chat.acceptCall.mockResolvedValue(call);
      calls.generateToken.mockResolvedValue({ token: 'call-token' });
      calls.joinSession.mockResolvedValue({ data: null, error: null });
      chat.getLoggedinUser.mockResolvedValue({ getUid: () => 'me', getAuthToken: () => 'auth' });
      render(<App />);
      await ring(call);

      expect(card()).not.toBeNull();
      expect(sound.onIncomingCall).toHaveBeenCalled();
      expect(incomingRingStore.getState()).toBeNull();
      expect(calls.connect).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
      await settle();

      expect(chat.acceptCall).toHaveBeenCalledWith('s1');
      expect(calls.endCall).not.toHaveBeenCalled();
      expect(card()).toBeNull();
      await waitFor(() => {
        expect(calls.joinSession).toHaveBeenCalled();
      });
    });

    it('is declined with rejectCall', async () => {
      const call = incoming('s1', 'audio', 'legacy');
      chat.rejectCall.mockResolvedValue(call);
      render(<App />);
      await ring(call);

      fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
      await settle();

      expect(chat.rejectCall).toHaveBeenCalledWith('s1', CometChat.CALL_STATUS.REJECTED);
      expect(calls.endCall).not.toHaveBeenCalled();
      expect(card()).toBeNull();
    });

    it('closes the card when its caller cancels', async () => {
      render(<App />);
      const call = await ring(incoming('s1', 'audio', 'legacy'));

      act(() => {
        listener().onIncomingCallCancelled(call);
      });

      expect(card()).toBeNull();
      expect(sound.pause).toHaveBeenCalled();
    });

    it('is answered busy while a ringing-flow call rings', async () => {
      chat.rejectCall.mockResolvedValue(undefined);
      render(<App />);
      await ring();

      await ring(incoming('s2', 'audio', 'legacy'));

      expect(chat.rejectCall).toHaveBeenCalledWith('s2', CometChat.CALL_STATUS.BUSY);
      expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
      expect(incomingRingStore.getState()?.sessionId).toBe('s1');
    });

    it('makes a ringing-flow call that arrives meanwhile busy', async () => {
      render(<App />);
      await ring(incoming('s1', 'audio', 'legacy'));

      await ring(incoming('s2'));

      expect(calls.endCall).toHaveBeenCalledWith('s2', 'busy');
      expect(incomingRingStore.getState()).toBeNull();
      expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    });
  });

  it("uses today's flow when the Calls SDK can't ring", async () => {
    const { connect } = calls;
    (calls as { connect?: unknown }).connect = undefined;
    try {
      render(<App />);
      await ring();
      expect(card()).not.toBeNull();
      expect(incomingRingStore.getState()).toBeNull();
    } finally {
      calls.connect = connect;
    }
  });
});
