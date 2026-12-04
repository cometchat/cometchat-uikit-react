/**
 * The call buttons with the internal ringing flow switch on: the real buttons, store, host,
 * controller and screens, with the SDKs mocked. Group calls and the switch off are covered by the
 * call buttons' own specs.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatCallHost } from '../CometChatCallHost';
import { callStore } from '../callStore';
import { CometChatCallButtons } from '../../../components/CometChatCallButtons/CometChatCallButtons';
import { useCometChatCallButtons } from '../../../components/CometChatCallButtons/useCometChatCallButtons';
import { CometChatOutgoingCall } from '../../../components/CometChatOutgoingCall/CometChatOutgoingCall';
import { MockCometChatProvider } from '../../../testing/mock-providers';
import { UIKitSettingsBuilder } from '../../../CometChatUIKit/UIKitSettings';
import type { CometChatEventsContextValue, CometChatUIEvent } from '../../CometChatEvents.types';

const kit = vi.hoisted(() => ({
  ready: { current: true },
  settings: { current: null as unknown },
}));

vi.mock('../../../CometChatUIKit/CometChatUIKit', () => ({
  CometChatUIKit: {
    getSettings: () => kit.settings.current,
    isCallingReady: () => kit.ready.current,
    getLoggedInUser: () => null,
  },
}));

const chat = vi.hoisted(() => ({
  addCallListener: vi.fn(),
  removeCallListener: vi.fn(),
  initiateCall: vi.fn(),
  sendCustomMessage: vi.fn(),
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
  const listeners = new Map<string, Set<(payload?: unknown) => void>>();
  return {
    join: vi.fn().mockResolvedValue({ error: null }),
    leave: vi.fn().mockResolvedValue(undefined),
    isSessionActive: vi.fn(() => true),
    addEventListener: vi.fn((event: string, listener: (payload?: unknown) => void) => {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
      return () => {
        set.delete(listener);
      };
    }),
    emit(event: string, payload?: unknown) {
      act(() => {
        listeners.get(event)?.forEach(listener => {
          listener(payload);
        });
      });
    },
  };
}

let session = fakeSession();

const calls = vi.hoisted(() => ({
  initiateCall: vi.fn(),
  endCall: vi.fn(),
  getUserAuthToken: vi.fn(() => 'calls-token'),
  getLoggedInUser: vi.fn(),
  generateToken: vi.fn(),
  joinSession: vi.fn(),
  addEventListener: vi.fn(() => () => undefined),
}));
vi.mock('../../../CometChatUIKit/CometChatCalls', () => ({ CometChatUIKitCalls: calls }));

const me = new CometChat.User('me');
const bob = new CometChat.User('bob');
bob.setName('Bob');

const published: CometChatUIEvent[] = [];
const events: CometChatEventsContextValue = {
  subscribe: () => () => undefined,
  publish: event => {
    published.push(event);
  },
};

const onCallEnded = vi.fn();
const onError = vi.fn();
const outgoingCall = () => screen.queryByRole('dialog', { name: 'Outgoing call' });
const ongoingCall = () => screen.queryByRole('dialog', { name: 'Ongoing call' });
const settle = () => act(() => Promise.resolve());

function App({ hosted = true, chatWith = bob }: { hosted?: boolean; chatWith?: CometChat.User | null }) {
  const buttons = chatWith && (
    <CometChatCallButtons
      user={chatWith}
      callSettingsBuilder={{ layout: 'SPOTLIGHT' }}
      onCallEnded={onCallEnded}
      onError={onError}
    />
  );
  return (
    <MockCometChatProvider eventsContext={events}>
      {hosted ? <CometChatCallHost>{buttons}</CometChatCallHost> : buttons}
    </MockCometChatProvider>
  );
}

async function callBob(options: { hosted?: boolean } = {}) {
  const view = render(<App {...options} />);
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Voice call' }));
  await waitFor(() => {
    expect(outgoingCall()).not.toBeNull();
  });
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  callStore.dispatch({ type: 'CALL_RESET' });
  published.length = 0;
  session = fakeSession();
  kit.ready.current = true;
  kit.settings.current = new UIKitSettingsBuilder()
    .setAppId('app1')
    .setRegion('us')
    .setCallingEnabled(true)
    .build();
  chat.getLoggedinUser.mockResolvedValue(me);
  calls.initiateCall.mockImplementation(() =>
    Promise.resolve({
      data: {
        sessionId: 's1',
        messageId: '901',
        conversationId: 'bob_user_me',
        type: 'audio',
        status: 'initiated',
        initiatedAt: 1_793_000_000,
        session,
      },
      error: null,
    })
  );
  calls.endCall.mockResolvedValue({ error: null });
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ data: [{ status: 'initiated' }] }) })
  );
});

afterEach(() => {
  callStore.dispatch({ type: 'CALL_RESET' });
  vi.unstubAllGlobals();
});

// Renders the whole call tree with the real Chat SDK models; slower on a loaded machine.
describe('call buttons on the ringing flow', { timeout: 15_000 }, () => {
  it('ring Bob through the Calls SDK, show the calling screen and announce the call', async () => {
    await callBob();

    expect(chat.initiateCall).not.toHaveBeenCalled();
    expect(calls.initiateCall).toHaveBeenCalledWith('bob', {
      type: 'audio',
      receiverType: 'user',
      sessionSettings: expect.objectContaining({ layout: 'SPOTLIGHT', sessionType: 'VOICE', isPeerCall: true }),
    });
    expect(within(outgoingCall()!).getByText('Bob')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Voice call' })).toBeDisabled();

    const announced = published.find(event => event.type === 'ui:call/outgoing');
    expect(announced?.type === 'ui:call/outgoing' && announced.call.getId()).toBe(901);
  });

  it("say Ringing... on the calling screen once Bob's device rings", async () => {
    await callBob();
    const subtitle = () => outgoingCall()!.querySelector('.cometchat-outgoing-call__subtitle');
    expect(subtitle()).toHaveTextContent('Outgoing Call');

    session.emit('onParticipantConnected', { pid: 'p1', uid: 'bob', name: 'Bob' });

    expect(subtitle()).toHaveTextContent('Ringing...');
  });

  it("place the hook's call with its settings, and say Ringing... on the app's own screen", async () => {
    function OwnScreens() {
      const call = useCometChatCallButtons({ user: bob, callSettingsBuilder: { layout: 'SIDEBAR' } });
      return (
        <>
          <button type="button" onClick={() => void call.initiateAudioCall()}>
            Call Bob my way
          </button>
          {call.showOutgoingCallScreen && call.activeCall && <CometChatOutgoingCall call={call.activeCall} />}
        </>
      );
    }
    render(
      <MockCometChatProvider eventsContext={events}>
        <OwnScreens />
      </MockCometChatProvider>
    );
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Call Bob my way' }));
    await waitFor(() => {
      expect(outgoingCall()).not.toBeNull();
    });

    expect(calls.initiateCall).toHaveBeenCalledWith('bob', {
      type: 'audio',
      receiverType: 'user',
      sessionSettings: expect.objectContaining({ layout: 'SIDEBAR', sessionType: 'VOICE' }),
    });
    const subtitle = () => outgoingCall()!.querySelector('.cometchat-outgoing-call__subtitle');
    expect(subtitle()).toHaveTextContent('Outgoing Call');

    session.emit('onParticipantConnected', { pid: 'p1', uid: 'bob', name: 'Bob' });

    expect(subtitle()).toHaveTextContent('Ringing...');
  });

  it('join the prepared session when Bob answers, and end the call when it is left', async () => {
    await callBob();

    session.emit('onParticipantJoined');

    await waitFor(() => {
      expect(session.join).toHaveBeenCalledWith(ongoingCall());
    });
    expect(calls.joinSession).not.toHaveBeenCalled();
    expect(outgoingCall()).toBeNull();

    session.emit('onSessionLeft');
    expect(onCallEnded).toHaveBeenCalledTimes(1);
    expect(ongoingCall()).toBeNull();
    expect(screen.getByRole('button', { name: 'Voice call' })).toBeEnabled();
  });

  it('cancel the call on the Calls SDK from the calling screen', async () => {
    await callBob();

    fireEvent.click(screen.getByRole('button', { name: 'End call' }));

    await waitFor(() => {
      expect(calls.endCall).toHaveBeenCalledWith('s1', 'cancelled');
    });
    expect(outgoingCall()).toBeNull();
  });

  it("report a failed cancel to the button's onError", async () => {
    calls.endCall.mockResolvedValue({ error: { name: 'ERROR', message: 'offline' } });
    await callBob();

    fireEvent.click(screen.getByRole('button', { name: 'End call' }));

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith({ name: 'ERROR', message: 'offline' });
    });
  });

  it("report the Calls SDK's refusal when no user is logged in, as after another tab logged out", async () => {
    kit.ready.current = false;
    const error = { name: 'USER_NOT_LOGGED_IN', message: 'No user is logged in' };
    calls.initiateCall.mockResolvedValue({ data: null, error });
    render(<App />);
    await settle();

    fireEvent.click(screen.getByRole('button', { name: 'Voice call' }));

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith(error);
    });
    expect(screen.getByRole('button', { name: 'Voice call' })).not.toBeDisabled();
  });

  it('report a call that could not be placed', async () => {
    calls.initiateCall.mockResolvedValue({ data: null, error: { name: 'VALIDATION_ERROR', message: 'bad' } });
    render(<App />);
    await settle();

    fireEvent.click(screen.getByRole('button', { name: 'Voice call' }));

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith({ name: 'VALIDATION_ERROR', message: 'bad' });
    });
    expect(outgoingCall()).toBeNull();
    expect(published.some(event => event.type === 'ui:call/outgoing')).toBe(false);
  });

  it('without a provider, cancel the call when the button that draws it unmounts', async () => {
    const view = await callBob({ hosted: false });

    view.rerender(<App hosted={false} chatWith={null} />);

    await waitFor(() => {
      expect(calls.endCall).toHaveBeenCalledWith('s1', 'cancelled');
    });
  });
});
