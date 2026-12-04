// ringingCall: the caller's side of the Calls SDK 5.1 ringing flow, on the shared call store.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { callStore } from '../callStore';
import { onRingingCallEnded } from '../callEndSync';
import { chatSDKMayTell, setCallEventsEmitter } from '../callEvents';
import type { CometChatEvent } from '../../CometChatEvents.types';
import {
  RING_TIMEOUT_MS,
  STATUS_POLL_MS,
  STATUS_READ_TIMEOUT_MS,
  PLACE_CALL_WAIT_MS,
  cancelCall,
  endRingingCall,
  placeRingingCall,
  SESSION_CLOSE_WAIT_MS,
  readCallStatus,
  ringingSessionSettings,
  waitForSessionClosed,
  type PlaceRingingCallOptions,
} from '../ringingCall';

const calls = vi.hoisted(() => ({
  sdk: {
    initiateCall: vi.fn(),
    endCall: vi.fn(),
    getUserAuthToken: vi.fn(() => 'calls-token'),
    getLoggedInUser: vi.fn(),
  } as Record<string, unknown> | null,
}));

vi.mock('../../../CometChatUIKit/CometChatCalls', () => ({
  get CometChatUIKitCalls() {
    return calls.sdk;
  },
}));

const legacy = vi.hoisted(() => ({ rejectCall: vi.fn(), clearActiveCall: vi.fn() }));
vi.mock('@cometchat/chat-sdk-javascript', async () => {
  const { CometChat: Real } = await vi.importActual<typeof import('@cometchat/chat-sdk-javascript')>(
    '@cometchat/chat-sdk-javascript'
  );
  return { CometChat: Object.assign({}, Real, legacy) };
});

const sdk = () => calls.sdk as unknown as {
  initiateCall: ReturnType<typeof vi.fn>;
  endCall: ReturnType<typeof vi.fn>;
  getUserAuthToken: ReturnType<typeof vi.fn>;
  getLoggedInUser: ReturnType<typeof vi.fn>;
};

/** A stand-in for the Calls SDK's CallSession, whose events a test fires. */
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
      listeners.get(event)?.forEach(listener => {
        listener(payload);
      });
    },
    listening(event: string) {
      return listeners.get(event)?.size ?? 0;
    },
  };
}

const bob = new CometChat.User('bob');
bob.setName('Bob');
const me = new CometChat.User('me');

let session = fakeSession();

function initiated(sessionId = 's1') {
  return {
    data: {
      sessionId,
      messageId: '901',
      conversationId: 'bob_user_me',
      sender: 'me',
      receiver: 'bob',
      receiverType: 'user',
      type: 'audio',
      status: 'initiated',
      initiatedAt: 1_793_000_000,
      session,
    },
    error: null,
  };
}

const context = { appId: 'app1', region: 'us', sender: me };

function options(overrides: Partial<PlaceRingingCallOptions> = {}): PlaceRingingCallOptions {
  return {
    receiver: bob,
    type: 'audio',
    owner: 'button-1',
    screens: 'host',
    screenOptions: {},
    context,
    ...overrides,
  };
}

/** The status the poll's next read returns. */
function statusIs(status: string) {
  vi.mocked(fetch).mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({ data: [{ status }] }),
  } as unknown as Response);
}

async function placeCall() {
  sdk().initiateCall.mockResolvedValueOnce(initiated());
  const result = await placeRingingCall(options());
  expect(result.status).toBe('placed');
  return result;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn());
  calls.sdk = {
    initiateCall: vi.fn(),
    endCall: vi.fn().mockResolvedValue({ error: null }),
    getUserAuthToken: vi.fn(() => 'calls-token'),
    getLoggedInUser: vi.fn(),
  };
  session = fakeSession();
  statusIs('initiated');
  callStore.dispatch({ type: 'CALL_RESET' });
  legacy.rejectCall.mockReset().mockResolvedValue({});
  legacy.clearActiveCall.mockReset();
});

afterEach(() => {
  callStore.dispatch({ type: 'CALL_RESET' });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A status read that never answers, until it is aborted. */
function hangingFetch() {
  vi.mocked(fetch).mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      })
  );
}

describe('ringingSessionSettings', () => {
  it("freezes the call's type and a peer call on top of the defaults and the app's settings", () => {
    expect(ringingSessionSettings('audio', { layout: 'TILE', sessionType: 'VIDEO', isPeerCall: false })).toEqual({
      startAudioMuted: false,
      startVideoPaused: false,
      hideControlPanel: false,
      hideLeaveSessionButton: false,
      hideToggleAudioButton: false,
      hideToggleVideoButton: false,
      layout: 'TILE',
      sessionType: 'VOICE',
      isPeerCall: true,
    });
    expect(ringingSessionSettings('video', undefined)).toMatchObject({ sessionType: 'VIDEO', isPeerCall: true });
  });
});

describe('placeRingingCall', () => {
  it('gives up after 15 s and frees the buttons, and cancels a call placed after all', async () => {
    let land: (value: unknown) => void = () => undefined;
    sdk().initiateCall.mockReturnValueOnce(new Promise(resolve => (land = resolve)));

    const placing = placeRingingCall(options());
    await vi.advanceTimersByTimeAsync(PLACE_CALL_WAIT_MS);

    expect(await placing).toMatchObject({ status: 'failed', error: { code: 'CALL_NOT_PLACED' } });
    expect(callStore.getState().owner).toBe('');

    land(initiated());
    await vi.advanceTimersByTimeAsync(0);
    expect(sdk().endCall).toHaveBeenCalledWith('s1', 'cancelled');
    expect(session.leave).toHaveBeenCalled();
  });

  it('places the call on the Calls SDK and shows it ringing, as a Chat SDK call', async () => {
    const result = await placeCall();

    // The Calls SDK finds the Chat SDK's user itself: the kit doesn't hand it one.
    expect(sdk().getLoggedInUser).not.toHaveBeenCalled();
    expect(sdk().initiateCall).toHaveBeenCalledWith('bob', {
      type: 'audio',
      receiverType: 'user',
      sessionSettings: expect.objectContaining({ sessionType: 'VOICE', isPeerCall: true }),
    });
    const state = callStore.getState();
    expect(state).toMatchObject({
      flow: 'ringing',
      showOutgoingCallScreen: true,
      owner: 'button-1',
      screens: 'host',
      session,
    });
    expect(result.status === 'placed' && result.call).toBe(state.activeCall);
    expect(state.activeCall?.getSessionId()).toBe('s1');
    expect(state.activeCall?.getReceiver().getName()).toBe('Bob');
  });

  it('freezes the call settings it is given into the prepared session', async () => {
    sdk().initiateCall.mockResolvedValueOnce(initiated());
    await placeRingingCall(options({ type: 'video', callSettings: { layout: 'SPOTLIGHT' } }));
    expect(sdk().initiateCall).toHaveBeenCalledWith('bob', {
      type: 'video',
      receiverType: 'user',
      sessionSettings: expect.objectContaining({ layout: 'SPOTLIGHT', sessionType: 'VIDEO' }),
    });
  });

  it('disables every button while the request is out, and places one call for two clicks', async () => {
    let finish: (value: unknown) => void = () => undefined;
    sdk().initiateCall.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));

    const first = placeRingingCall(options());
    expect(callStore.getState().owner).toBe('button-1');
    expect(await placeRingingCall(options({ owner: 'button-2' }))).toEqual({ status: 'skipped' });

    finish(initiated());
    expect((await first).status).toBe('placed');
    expect(sdk().initiateCall).toHaveBeenCalledTimes(1);
  });

  it('reports why the call could not be placed, and frees the buttons', async () => {
    const error = { name: 'USER_NOT_LOGGED_IN', message: 'No user is logged in' };
    sdk().initiateCall.mockResolvedValueOnce({ data: null, error });
    expect(await placeRingingCall(options())).toEqual({ status: 'failed', error });
    expect(callStore.getState().owner).toBe('');

    sdk().initiateCall.mockResolvedValueOnce({ data: null, error: null });
    expect(await placeRingingCall(options())).toMatchObject({ status: 'failed', error: { code: 'CALL_NOT_PLACED' } });

    sdk().initiateCall.mockRejectedValueOnce(new Error('offline'));
    expect(await placeRingingCall(options())).toMatchObject({ status: 'failed' });
    expect(callStore.getState().owner).toBe('');
  });

  it('says so without a Calls SDK that rings', async () => {
    calls.sdk = { joinSession: vi.fn() };
    expect(await placeRingingCall(options())).toMatchObject({
      status: 'failed',
      error: { code: 'CALLS_SDK_UNAVAILABLE' },
    });
    expect(callStore.getState().owner).toBe('');
  });

  it('cancels a call that was dropped while its request was out', async () => {
    let finish: (value: unknown) => void = () => undefined;
    sdk().initiateCall.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
    const placing = placeRingingCall(options());
    await vi.advanceTimersByTimeAsync(0);
    expect(sdk().initiateCall).toHaveBeenCalled();

    callStore.dispatch({ type: 'CALL_RESET' });
    finish(initiated('s9'));

    expect(await placing).toEqual({ status: 'skipped' });
    expect(sdk().endCall).toHaveBeenCalledWith('s9', 'cancelled');
    expect(callStore.getState().owner).toBe('');
  });
});

describe("waiting for the last call's session to close", () => {
  function closingSession() {
    const last = fakeSession();
    calls.sdk!.getActiveSession = vi.fn(() => last);
    return last;
  }

  it('places the call once the last session closed', async () => {
    const last = closingSession();
    sdk().initiateCall.mockResolvedValueOnce(initiated());
    const placing = placeRingingCall(options());
    await vi.advanceTimersByTimeAsync(0);
    expect(sdk().initiateCall).not.toHaveBeenCalled();
    // The buttons are disabled meanwhile.
    expect(callStore.getState().owner).toBe('button-1');

    last.emit('onConnectionClosed');

    expect((await placing).status).toBe('placed');
    expect(last.listening('onConnectionClosed')).toBe(0);
  });

  it(`waits ${String(SESSION_CLOSE_WAIT_MS)} ms at most`, async () => {
    closingSession();
    sdk().initiateCall.mockResolvedValueOnce(initiated());
    const placing = placeRingingCall(options());

    await vi.advanceTimersByTimeAsync(SESSION_CLOSE_WAIT_MS - 1);
    expect(sdk().initiateCall).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect((await placing).status).toBe('placed');
  });

  it("doesn't wait without a live session", async () => {
    const last = closingSession();
    last.isSessionActive.mockReturnValue(false);
    await expect(waitForSessionClosed()).resolves.toBeUndefined();
  });

  it('places nothing when the call is dropped meanwhile', async () => {
    const last = closingSession();
    const placing = placeRingingCall(options());
    callStore.dispatch({ type: 'CALL_RESET' });
    last.emit('onConnectionClosed');

    expect(await placing).toEqual({ status: 'skipped' });
    expect(sdk().initiateCall).not.toHaveBeenCalled();
  });
});

describe('while the call rings', () => {
  it('moves to the ongoing screen when the callee joins, and stops watching the ring', async () => {
    await placeCall();

    session.emit('onParticipantJoined');

    expect(callStore.getState()).toMatchObject({ showOngoingCall: true, callSessionId: 's1', session });
    expect(session.listening('onParticipantJoined')).toBe(0);
    await vi.advanceTimersByTimeAsync(RING_TIMEOUT_MS);
    expect(sdk().endCall).not.toHaveBeenCalled();
    expect(session.leave).not.toHaveBeenCalled();
  });

  it("notes the callee's device ringing once, and only for the callee", async () => {
    await placeCall();
    expect(callStore.getState().calleeRinging).toBe(false);

    session.emit('onParticipantConnected', { pid: 'p1', uid: 'someone-else', name: 'Eve' });
    expect(callStore.getState().calleeRinging).toBe(false);

    session.emit('onParticipantConnected', { pid: 'p2', uid: 'bob', name: 'Bob' });
    expect(callStore.getState()).toMatchObject({ calleeRinging: true, showOutgoingCallScreen: true });

    session.emit('onParticipantJoined');
    expect(callStore.getState().showOngoingCall).toBe(true);
    expect(session.listening('onParticipantConnected')).toBe(0);
  });

  it('closes when the prepared session closes before anyone joined, and leaves it', async () => {
    await placeCall();

    session.emit('onConnectionClosed');

    expect(callStore.getState().owner).toBe('');
    expect(session.leave).toHaveBeenCalled();
  });

  it('ends the call as unanswered when the room closes while it rings, once the status shows no outcome', async () => {
    await placeCall();

    session.emit('onConnectionClosed');
    expect(callStore.getState().owner).toBe('');
    await vi.advanceTimersByTimeAsync(0);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sdk().endCall).toHaveBeenCalledTimes(1);
    expect(sdk().endCall).toHaveBeenCalledWith('s1', 'unanswered');
  });

  it('ends the call as unanswered when the room closes and the status cannot be read', async () => {
    await placeCall();
    vi.mocked(fetch).mockResolvedValue({ ok: false } as Response);

    session.emit('onConnectionClosed');
    await vi.advanceTimersByTimeAsync(0);

    expect(sdk().endCall).toHaveBeenCalledWith('s1', 'unanswered');
  });

  it.each(['rejected', 'busy', 'cancelled', 'unanswered', 'ended', 'ongoing'])(
    "leaves a call whose status reads %s as it is when the room closes",
    async status => {
      await placeCall();
      statusIs(status);

      session.emit('onConnectionClosed');
      await vi.advanceTimersByTimeAsync(0);

      expect(callStore.getState().owner).toBe('');
      expect(sdk().endCall).not.toHaveBeenCalled();
    }
  );

  it("doesn't end a call again when its room closes after the ring ended", async () => {
    await placeCall();
    await cancelCall();

    session.emit('onConnectionClosed');
    await vi.advanceTimersByTimeAsync(0);

    expect(sdk().endCall).toHaveBeenCalledTimes(1);
    expect(sdk().endCall).toHaveBeenCalledWith('s1', 'cancelled');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reads the status every 3 s, and closes on a decline or busy', async () => {
    await placeCall();

    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(fetch).toHaveBeenCalledWith('https://app1.call-us.cometchat.io/v3.0/calls/s1', {
      headers: { accept: 'application/json', appid: 'app1', authtoken: 'calls-token' },
      cache: 'no-store',
      signal: expect.any(AbortSignal),
    });
    expect(callStore.getState().showOutgoingCallScreen).toBe(true);

    statusIs('busy');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(callStore.getState().owner).toBe('');
    expect(session.leave).toHaveBeenCalled();
  });

  it('reads one status at a time on a slow network, and reads again once a stuck read gives up', async () => {
    await placeCall();
    hangingFetch();

    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 3);
    expect(fetch).toHaveBeenCalledTimes(1);

    // The stuck read gives up 10 s after it started, and the tick after that reads again.
    await vi.advanceTimersByTimeAsync(STATUS_READ_TIMEOUT_MS);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('takes an ongoing status as the answer, when the prepared session missed it', async () => {
    await placeCall();
    statusIs('ongoing');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(callStore.getState().showOngoingCall).toBe(true);
  });

  it('ends the call as unanswered 45 s after it was placed', async () => {
    await placeCall();

    await vi.advanceTimersByTimeAsync(RING_TIMEOUT_MS - 1);
    expect(sdk().endCall).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(sdk().endCall).toHaveBeenCalledWith('s1', 'unanswered');
    expect(callStore.getState().owner).toBe('');
  });

  it('stops watching, and leaves the session, when something else drops the call', async () => {
    await placeCall();

    callStore.dispatch({ type: 'CALL_RESET' });

    expect(session.leave).toHaveBeenCalled();
    expect(session.listening('onParticipantJoined')).toBe(0);
    await vi.advanceTimersByTimeAsync(RING_TIMEOUT_MS);
    expect(sdk().endCall).not.toHaveBeenCalled();
  });

  it("doesn't leave a session that is no longer live", async () => {
    await placeCall();
    session.isSessionActive.mockReturnValue(false);
    session.emit('onConnectionClosed');
    expect(session.leave).not.toHaveBeenCalled();
  });
});

describe('once answered', () => {
  it('leaves the session when the call is dropped without it ending', async () => {
    await placeCall();
    session.emit('onParticipantJoined');

    callStore.dispatch({ type: 'CALL_RESET' });

    expect(session.leave).toHaveBeenCalledTimes(1);
  });
});

describe('endRingingCall', () => {
  it('closes the screen at once, then cancels the call, ignoring a late answer', async () => {
    await placeCall();

    const ending = endRingingCall('cancelled');
    expect(callStore.getState().owner).toBe('');
    session.emit('onParticipantJoined');
    await ending;

    expect(sdk().endCall).toHaveBeenCalledWith('s1', 'cancelled');
    expect(callStore.getState().showOngoingCall).toBe(false);
  });

  it("reports the SDK's error, returned or thrown", async () => {
    const onError = vi.fn();
    await placeCall();
    sdk().endCall.mockResolvedValueOnce({ error: { name: 'ERROR' } });
    await endRingingCall('cancelled', onError);
    expect(onError).toHaveBeenLastCalledWith({ name: 'ERROR' });

    await placeCall();
    sdk().endCall.mockRejectedValueOnce(new Error('offline'));
    await endRingingCall('cancelled', onError);
    expect(onError).toHaveBeenLastCalledWith(new Error('offline'));
  });

  it('does nothing without a ringing call', async () => {
    await endRingingCall('cancelled');
    expect(sdk().endCall).not.toHaveBeenCalled();
  });

  it('only closes the screen when the SDK has gone', async () => {
    await placeCall();
    const endCall = sdk().endCall;
    calls.sdk = null;
    await endRingingCall('cancelled');
    expect(callStore.getState().owner).toBe('');
    expect(endCall).not.toHaveBeenCalled();
  });
});

describe('cancelCall', () => {
  it('cancels the call on the Calls SDK, never on the Chat SDK', async () => {
    await placeCall();
    await cancelCall();
    expect(sdk().endCall).toHaveBeenCalledWith('s1', 'cancelled');
    expect(legacy.rejectCall).not.toHaveBeenCalled();
  });
});

describe('readCallStatus', () => {
  it("reads from the app's custom Calls host, and a single record", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: { status: 'rejected' } }),
    } as unknown as Response);
    expect(await readCallStatus('s 1', { ...context, host: 'https://calls.example.com/v3.0' })).toBe('rejected');
    expect(fetch).toHaveBeenCalledWith('https://calls.example.com/v3.0/calls/s%201', expect.anything());
  });

  it("never takes the browser's cached reply, which can be 10 s old", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: [{ status: 'cancelled' }] }),
    } as unknown as Response);
    await readCallStatus('s1', context);
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ cache: 'no-store' }));
  });

  it('gives up on a read that takes longer than 10 s', async () => {
    hangingFetch();
    const read = readCallStatus('s1', context);
    await vi.advanceTimersByTimeAsync(STATUS_READ_TIMEOUT_MS);
    expect(await read).toBeNull();
  });

  it("is null when it can't be read", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false } as unknown as Response);
    expect(await readCallStatus('s1', context)).toBeNull();

    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    expect(await readCallStatus('s1', context)).toBeNull();

    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({}) } as unknown as Response);
    expect(await readCallStatus('s1', context)).toBeNull();

    sdk().getUserAuthToken.mockReturnValueOnce(null);
    expect(await readCallStatus('s1', context)).toBeNull();
  });
});

describe('fetching how the call went', () => {
  it('is asked for when the call closes unanswered, and when an answered call ends', async () => {
    const announced: string[] = [];
    const off = onRingingCallEnded(call => {
      announced.push(call.getSessionId());
    });
    try {
      sdk().initiateCall.mockResolvedValueOnce(initiated('declined-call'));
      await placeRingingCall(options());
      statusIs('rejected');
      await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
      expect(announced).toEqual(['declined-call']);

      sdk().initiateCall.mockResolvedValueOnce(initiated('answered-call'));
      await placeRingingCall(options());
      session.emit('onParticipantJoined');
      expect(announced).toEqual(['declined-call']);
      callStore.dispatch({ type: 'CALL_RESET' });
      expect(announced).toEqual(['declined-call', 'answered-call']);
    } finally {
      off();
    }
  });
});

describe('the call/* events it publishes', () => {
  let events: { type: string; status: string; sessionId: string }[] = [];
  beforeEach(() => {
    events = [];
    setCallEventsEmitter((event: CometChatEvent) => {
      const call = (event as { call: CometChat.Call }).call;
      events.push({ type: event.type, status: call.getStatus(), sessionId: call.getSessionId() });
    });
  });
  afterEach(() => {
    setCallEventsEmitter(null);
  });

  it.each(['rejected', 'busy'])('tells call/rejected when the status reads %s', async status => {
    const sessionId = `caller-${status}`;
    sdk().initiateCall.mockResolvedValueOnce(initiated(sessionId));
    await placeRingingCall(options());
    statusIs(status);
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);

    expect(events).toEqual([{ type: 'call/rejected', status, sessionId }]);
  });

  it('tells call/accepted on the answer, once, and call/ended when the call ends', async () => {
    sdk().initiateCall.mockResolvedValueOnce(initiated('caller-answered'));
    await placeRingingCall(options());
    session.emit('onParticipantJoined');
    statusIs('ongoing');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(events).toEqual([{ type: 'call/accepted', status: 'ongoing', sessionId: 'caller-answered' }]);

    callStore.dispatch({ type: 'CALL_RESET' });

    expect(events).toEqual([
      { type: 'call/accepted', status: 'ongoing', sessionId: 'caller-answered' },
      { type: 'call/ended', status: 'ended', sessionId: 'caller-answered' },
    ]);
  });

  it("tells nothing for the caller's own cancel or ring-out", async () => {
    sdk().initiateCall.mockResolvedValueOnce(initiated('caller-cancel'));
    await placeRingingCall(options());
    await cancelCall();
    sdk().initiateCall.mockResolvedValueOnce(initiated('caller-timeout'));
    await placeRingingCall(options());
    await vi.advanceTimersByTimeAsync(RING_TIMEOUT_MS);

    expect(events).toEqual([]);
  });

  it("keeps the Chat SDK's own report of the same event from being told twice", async () => {
    sdk().initiateCall.mockResolvedValueOnce(initiated('caller-legacy-on'));
    await placeRingingCall(options());
    statusIs('rejected');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);

    const call = new CometChat.Call('bob', 'audio', CometChat.RECEIVER_TYPE.USER);
    call.setSessionId('caller-legacy-on');
    expect(chatSDKMayTell('call/rejected', call)).toBe(false);
  });
});
