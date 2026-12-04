// incomingRingingCall: the callee's side of the Calls SDK 5.1 ringing flow.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import { callStore } from '../callStore';
import { STATUS_POLL_MS, STATUS_READ_TIMEOUT_MS, leaveSession } from '../ringingCall';
import { onRingingCallEnded } from '../callEndSync';
import { setCallEventsEmitter, trackRingingSession } from '../callEvents';
import { closeTabSync } from '../ringTabSync';
import type { CometChatEvent } from '../../CometChatEvents.types';
import { FakeBroadcastChannel } from './fakeBroadcastChannel';
import {
  ANSWER_PREPARE_WAIT_MS,
  ANSWER_STATUS_WAIT_MS,
  CALLEE_RING_TIMEOUT_MS,
  CALLER_JOIN_WAIT_MS,
  answerIncomingCall,
  endIncomingRingForLogout,
  canRingIncomingCalls,
  declineIncomingCall,
  dismissIncomingRing,
  handOverIncomingCall,
  incomingRingStore,
  isRingingFlowCall,
  onIncomingRingEnded,
  receiveIncomingCall,
  type IncomingRingEnd,
} from '../incomingRingingCall';

const calls = vi.hoisted(() => ({ sdk: null as Record<string, unknown> | null }));

vi.mock('../../../CometChatUIKit/CometChatCalls', () => ({
  get CometChatUIKitCalls() {
    return calls.sdk;
  },
}));

/** A stand-in for the Calls SDK's CallSession, whose events a test fires. */
function fakeSession(sessionId = 's1') {
  const listeners = new Map<string, Set<() => void>>();
  return {
    sessionId,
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
      listeners.get(event)?.forEach(listener => {
        listener();
      });
    },
  };
}

/** Give the fake SDK its static event listeners, and return a way to fire them. */
function withSDKEvents() {
  const listeners = new Map<string, Set<() => void>>();
  calls.sdk!.addEventListener = vi.fn(
    (event: string, listener: () => void) => {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
      return () => {
        set.delete(listener);
      };
    }
  );
  return {
    emit(event: string) {
      listeners.get(event)?.forEach(listener => {
        listener();
      });
    },
    count: (event: string) => listeners.get(event)?.size ?? 0,
  };
}

let session = fakeSession();
const sdk = () =>
  calls.sdk as unknown as {
    connect: ReturnType<typeof vi.fn>;
    endCall: ReturnType<typeof vi.fn>;
    getActiveSession: ReturnType<typeof vi.fn>;
    getUserAuthToken: ReturnType<typeof vi.fn>;
  };

const alice = new CometChat.User('alice');
alice.setName('Alice');
const bob = new CometChat.User('bob');

function incoming({
  sessionId = 's1',
  from = alice,
  group = false,
  type = 'audio',
  initiatedAt = Math.floor(Date.now() / 1000),
}: {
  sessionId?: string;
  from?: CometChat.User;
  group?: boolean;
  type?: string;
  initiatedAt?: number;
} = {}) {
  const call = new CometChat.Call(
    group ? 'team' : 'me',
    type,
    group ? CometChat.RECEIVER_TYPE.GROUP : CometChat.RECEIVER_TYPE.USER
  );
  call.setSessionId(sessionId);
  call.setSender(from);
  call.setInitiatedAt(initiatedAt);
  return call;
}

const options = (overrides: Partial<Parameters<typeof receiveIncomingCall>[1]> = {}) => ({
  loggedInUid: 'me',
  context: { appId: 'app1', region: 'us', sender: null },
  ...overrides,
});

function statusIs(status: string) {
  vi.mocked(fetch).mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({ data: [{ status }] }),
  } as unknown as Response);
}

/** Ring for `call`, and let the prepare resolve. */
async function ring(call = incoming()) {
  expect(receiveIncomingCall(call, options())).toBe('ringing');
  await vi.advanceTimersByTimeAsync(0);
  return call;
}

let ended: { reason: IncomingRingEnd; sessionId: string }[] = [];
let stopListening: () => void = () => undefined;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
  statusIs('initiated');
  session = fakeSession();
  calls.sdk = {
    connect: vi.fn(() => Promise.resolve(session)),
    endCall: vi.fn().mockResolvedValue({ error: null }),
    getActiveSession: vi.fn(() => null),
    getUserAuthToken: vi.fn(() => 'calls-token'),
    // readCallStatus reads the token from an SDK that rings.
    initiateCall: vi.fn(),
  };
  ended = [];
  stopListening = onIncomingRingEnded((r, reason) => {
    ended.push({ reason, sessionId: r.sessionId });
  });
});

afterEach(() => {
  dismissIncomingRing();
  callStore.dispatch({ type: 'CALL_RESET' });
  closeTabSync();
  FakeBroadcastChannel.reset();
  stopListening();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// V11: only a call its caller placed on the ringing flow rings on it.
describe('isRingingFlowCall', () => {
  /** An `initiated` call message as Chat API sends it, its call entity's data as given. */
  function callMessage(callData: Record<string, unknown>) {
    return {
      id: '101',
      conversationId: 'alice_user_me',
      sender: 'alice',
      receiverType: 'user',
      receiver: 'me',
      category: 'call',
      type: 'audio',
      sentAt: 1_700_000_000,
      updatedAt: 1_700_000_000,
      data: {
        action: 'initiated',
        entities: {
          by: { entity: { uid: 'alice', name: 'Alice' }, entityType: 'user' },
          for: { entity: { uid: 'me', name: 'Me' }, entityType: 'user' },
          on: {
            entity: {
              sessionid: 'v1-or-v2',
              status: 'initiated',
              type: 'audio',
              initiatedAt: 1_700_000_000,
              data: {
                entities: {
                  sender: { entity: { uid: 'alice', name: 'Alice' }, entityType: 'user' },
                  receiver: { entity: { uid: 'me', name: 'Me' }, entityType: 'user' },
                },
                ...callData,
              },
            },
            entityType: 'call',
          },
        },
      },
    };
  }

  it('reads the stamp off a call the Chat SDK built from the call message', async () => {
    const stamped = await CometChat.CometChatHelper.processMessage(callMessage({ ringingFlow: 'v2' }));
    const unstamped = await CometChat.CometChatHelper.processMessage(callMessage({}));

    expect(stamped).toBeInstanceOf(CometChat.Call);
    expect(isRingingFlowCall(stamped as CometChat.Call)).toBe(true);
    expect(isRingingFlowCall(unstamped as CometChat.Call)).toBe(false);
  });

  it('falls back to the raw message, and takes nothing but v2', () => {
    const fromRaw = incoming();
    fromRaw.setRawMessage(callMessage({ ringingFlow: 'v2' }));
    expect(isRingingFlowCall(fromRaw)).toBe(true);

    const other = incoming();
    other.setData(callMessage({ ringingFlow: 'v1' }).data);
    other.setRawMessage(callMessage({ ringingFlow: 'v2' }));
    expect(isRingingFlowCall(other)).toBe(false);

    expect(isRingingFlowCall(incoming())).toBe(false);
  });
});

describe('receiveIncomingCall', () => {
  it('rings, and prepares the session with the settings fixed now', async () => {
    const call = await ring(incoming({ type: 'video' }));

    expect(incomingRingStore.getState()).toMatchObject({ call, sessionId: 's1', isGroup: false });
    expect(sdk().connect).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ sessionType: 'VIDEO', isPeerCall: true })
    );
  });

  it("prepares only once the last call's session closed", async () => {
    trackRingingSession('last-call');
    const last = fakeSession('last-call');
    sdk().getActiveSession.mockReturnValue(last);
    receiveIncomingCall(incoming(), options());
    await vi.advanceTimersByTimeAsync(0);
    expect(sdk().connect).not.toHaveBeenCalled();

    last.emit('onConnectionClosed');
    await vi.advanceTimersByTimeAsync(0);

    expect(sdk().connect).toHaveBeenCalledWith('s1', expect.any(Object));
  });

  it("fixes the app's call settings into the prepare", async () => {
    receiveIncomingCall(incoming(), options({ callSettings: { layout: 'SPOTLIGHT', isPeerCall: false } }));
    await vi.advanceTimersByTimeAsync(0);

    // The app's settings go on top of the defaults; the call's type and isPeerCall win.
    expect(sdk().connect).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ layout: 'SPOTLIGHT', sessionType: 'VOICE', isPeerCall: true })
    );
  });

  it("rings a group call from another app with isPeerCall false", async () => {
    await ring(incoming({ group: true }));

    expect(incomingRingStore.getState()?.isGroup).toBe(true);
    expect(sdk().connect).toHaveBeenCalledWith('s1', expect.objectContaining({ isPeerCall: false }));
  });

  it("ignores the user's own call, which the Chat SDK reports to them as incoming", () => {
    expect(receiveIncomingCall(incoming({ from: new CometChat.User('me') }), options())).toBe('ignored');
    expect(incomingRingStore.getState()).toBeNull();
    expect(sdk().connect).not.toHaveBeenCalled();
  });

  it('ignores an initiated older than the ring time, as a reconnect can deliver late', () => {
    const old = Math.floor(Date.now() / 1000) - CALLEE_RING_TIMEOUT_MS / 1000 - 5;
    expect(receiveIncomingCall(incoming({ initiatedAt: old }), options())).toBe('ignored');
    expect(sdk().endCall).not.toHaveBeenCalled();
  });

  it('ignores the same call delivered again, rather than answering it busy', async () => {
    await ring();
    expect(receiveIncomingCall(incoming(), options())).toBe('ignored');
    expect(sdk().endCall).not.toHaveBeenCalled();
    expect(sdk().connect).toHaveBeenCalledTimes(1);
  });

  it('ignores a call without a Calls SDK that rings', () => {
    calls.sdk = { init: vi.fn() };
    expect(canRingIncomingCalls()).toBe(false);
    expect(receiveIncomingCall(incoming(), options())).toBe('ignored');
  });

  describe('a call that arrives while another rings or runs here', () => {
    it('answers a 1:1 call busy, and never shows it', async () => {
      await ring();

      expect(receiveIncomingCall(incoming({ sessionId: 's2', from: bob }), options())).toBe('busy');

      expect(sdk().endCall).toHaveBeenCalledWith('s2', 'busy');
      expect(incomingRingStore.getState()?.sessionId).toBe('s1');
      expect(sdk().connect).toHaveBeenCalledTimes(1);
    });

    it('rings for a new 1:1 call from the caller whose call rings here, who gave up on that one', async () => {
      await ring();

      expect(receiveIncomingCall(incoming({ sessionId: 's2' }), options())).toBe('ringing');

      expect(sdk().endCall).not.toHaveBeenCalled();
      expect(ended).toEqual([{ reason: 'over', sessionId: 's1' }]);
      expect(incomingRingStore.getState()?.sessionId).toBe('s2');
      await vi.advanceTimersByTimeAsync(0);
      expect(session.leave).toHaveBeenCalled();
    });

    it("answers busy a late initiated for the caller's older call", async () => {
      const now = Math.floor(Date.now() / 1000);
      await ring(incoming({ sessionId: 's2', initiatedAt: now }));

      expect(receiveIncomingCall(incoming({ sessionId: 's1', initiatedAt: now - 10 }), options())).toBe(
        'busy'
      );
      expect(incomingRingStore.getState()?.sessionId).toBe('s2');
    });

    it('sends nothing for a group call', async () => {
      await ring();

      expect(receiveIncomingCall(incoming({ sessionId: 's2', group: true }), options())).toBe('busy');

      expect(sdk().endCall).not.toHaveBeenCalled();
      expect(incomingRingStore.getState()?.sessionId).toBe('s1');
    });

    it('is busy during a call on the call store', () => {
      callStore.dispatch({
        type: 'GROUP_CALL_STARTED',
        sessionId: 'g1',
        isGroupAudioCall: true,
        owner: 'button',
        screens: 'host',
        screenOptions: {},
      });

      expect(receiveIncomingCall(incoming({ sessionId: 's2' }), options())).toBe('busy');
      expect(sdk().endCall).toHaveBeenCalledWith('s2', 'busy');
    });

    it("isn't busy for the last call's session that is still closing", () => {
      trackRingingSession('last-call');
      sdk().getActiveSession.mockReturnValue(fakeSession('last-call'));

      expect(receiveIncomingCall(incoming({ sessionId: 's2' }), options())).toBe('ringing');
      expect(sdk().endCall).not.toHaveBeenCalled();
    });

    it('is busy during a call the Calls SDK joined some other way, such as a group call', () => {
      sdk().getActiveSession.mockReturnValue(fakeSession('group-meeting'));

      expect(receiveIncomingCall(incoming({ sessionId: 's2' }), options())).toBe('busy');
      expect(sdk().endCall).toHaveBeenCalledWith('s2', 'busy');
    });

    it("doesn't count a joined session that is no longer active", () => {
      const left = fakeSession('group-meeting');
      left.isSessionActive.mockReturnValue(false);
      sdk().getActiveSession.mockReturnValue(left);

      expect(receiveIncomingCall(incoming({ sessionId: 's2' }), options())).toBe('ringing');
    });
  });
});

describe('while it rings', () => {
  it('reads one status at a time on a slow network, and an answer shares the read in flight', async () => {
    await ring();
    vi.mocked(fetch).mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('aborted'));
          });
        })
    );

    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 3);
    expect(fetch).toHaveBeenCalledTimes(1);

    const answered = answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
    await vi.advanceTimersByTimeAsync(ANSWER_STATUS_WAIT_MS);
    expect(await answered).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(STATUS_READ_TIMEOUT_MS).toBeGreaterThan(STATUS_POLL_MS);
  });

  it('stops when the caller gave up, read from the status, and leaves the prepared session', async () => {
    await ring();
    statusIs('cancelled');

    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);

    expect(incomingRingStore.getState()).toBeNull();
    expect(ended).toEqual([{ reason: 'over', sessionId: 's1' }]);
    expect(session.leave).toHaveBeenCalled();
  });

  it.each(['rejected', 'busy', 'unanswered', 'ended'])('stops on a final status: %s', async status => {
    await ring();
    statusIs(status);
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(incomingRingStore.getState()).toBeNull();
  });

  it('stops without leaving when the call was answered on another device', async () => {
    await ring();
    statusIs('ongoing');

    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);

    expect(ended).toEqual([{ reason: 'answered-elsewhere', sessionId: 's1' }]);
    expect(session.leave).not.toHaveBeenCalled();
  });

  // V6: a group call is `ongoing` once any member joins, not when this user answered elsewhere.
  it('keeps a group call ringing, and its prepared session, while others are in it', async () => {
    await ring(incoming({ group: true }));
    statusIs('ongoing');

    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 3);

    expect(incomingRingStore.getState()?.isGroup).toBe(true);
    expect(ended).toEqual([]);
    expect(session.leave).not.toHaveBeenCalled();
  });

  it('still stops a group call that ends, and leaves its prepared session', async () => {
    await ring(incoming({ group: true }));
    statusIs('ongoing');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    statusIs('ended');

    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);

    expect(ended).toEqual([{ reason: 'over', sessionId: 's1' }]);
    expect(session.leave).toHaveBeenCalled();
  });

  it('times a group call out after 60 s while others are in it, and leaves its session', async () => {
    await ring(incoming({ group: true }));
    statusIs('ongoing');

    await vi.advanceTimersByTimeAsync(CALLEE_RING_TIMEOUT_MS);

    expect(ended).toEqual([{ reason: 'timed-out', sessionId: 's1' }]);
    expect(session.leave).toHaveBeenCalled();
  });

  it('keeps ringing while the status is unreadable or still initiated', async () => {
    await ring();
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false } as Response);
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 2);
    expect(incomingRingStore.getState()).not.toBeNull();
  });

  it('stops when the prepared session closes', async () => {
    await ring();

    session.emit('onConnectionClosed');

    expect(ended).toEqual([{ reason: 'closed', sessionId: 's1' }]);
  });

  it('stops after 60 s and leaves the prepared session, sending nothing', async () => {
    await ring();

    await vi.advanceTimersByTimeAsync(CALLEE_RING_TIMEOUT_MS - 1);
    expect(incomingRingStore.getState()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1);

    expect(ended).toEqual([{ reason: 'timed-out', sessionId: 's1' }]);
    expect(session.leave).toHaveBeenCalled();
    expect(sdk().endCall).not.toHaveBeenCalled();
  });

  it('stops polling once it stopped ringing', async () => {
    await ring();
    dismissIncomingRing();
    vi.mocked(fetch).mockClear();
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 3);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('leaves a prepare that settles after the ring stopped', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    sdk().connect.mockReturnValueOnce(new Promise(r => (resolve = r)));
    receiveIncomingCall(incoming(), options());
    await vi.advanceTimersByTimeAsync(0);

    dismissIncomingRing();
    resolve(session);
    await vi.advanceTimersByTimeAsync(0);

    expect(session.leave).toHaveBeenCalled();
  });

  it('only stops for a cancel of the call it rings', async () => {
    await ring();
    dismissIncomingRing('over', 'another-call');
    expect(incomingRingStore.getState()).not.toBeNull();
    dismissIncomingRing('over', 's1');
    expect(incomingRingStore.getState()).toBeNull();
  });
});

describe('answerIncomingCall', () => {
  it('answers without the prepared session when it never settles, and leaves it if it lands late', async () => {
    let land: (value: unknown) => void = () => undefined;
    sdk().connect.mockReturnValueOnce(new Promise(resolve => (land = resolve)));
    const call = await ring();

    const answered = answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
    await vi.advanceTimersByTimeAsync(ANSWER_STATUS_WAIT_MS + ANSWER_PREPARE_WAIT_MS);

    // The call screen joins directly, and this tab isn't left busy waiting.
    expect(await answered).toBe(call);
    expect(callStore.getState()).toMatchObject({ showOngoingCall: true, callSessionId: 's1', session: null });

    land(session);
    await vi.advanceTimersByTimeAsync(0);
    expect(session.leave).not.toHaveBeenCalled();

    callStore.dispatch({ type: 'CALL_RESET' });
    await vi.advanceTimersByTimeAsync(0);
    expect(session.leave).toHaveBeenCalled();
  });

  it('moves the call onto the call store with its prepared session', async () => {
    const call = await ring();

    const answered = await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });

    expect(answered).toBe(call);
    expect(incomingRingStore.getState()).toBeNull();
    expect(callStore.getState()).toMatchObject({
      activeCall: call,
      showOngoingCall: true,
      showOutgoingCallScreen: false,
      callSessionId: 's1',
      flow: 'ringing',
      session,
      owner: 'card',
      screens: 'host',
    });
    expect(ended).toEqual([{ reason: 'answered', sessionId: 's1' }]);
    expect(session.leave).not.toHaveBeenCalled();
  });

  it('waits for a prepare still in flight', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    sdk().connect.mockReturnValueOnce(new Promise(r => (resolve = r)));
    receiveIncomingCall(incoming(), options());
    await vi.advanceTimersByTimeAsync(0);

    const answering = answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
    resolve(session);
    await answering;

    expect(callStore.getState().session).toBe(session);
  });

  it('answers another 1:1 call busy while the answered prepare settles', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    sdk().connect.mockReturnValueOnce(new Promise(r => (resolve = r)));
    receiveIncomingCall(incoming(), options());
    await vi.advanceTimersByTimeAsync(0);

    const answering = answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
    expect(receiveIncomingCall(incoming({ sessionId: 's2', from: bob }), options())).toBe('busy');
    expect(sdk().endCall).toHaveBeenCalledWith('s2', 'busy');
    // The answered call itself, delivered again, is neither rung for nor answered busy.
    expect(receiveIncomingCall(incoming(), options())).toBe('ignored');
    resolve(session);
    await answering;

    expect(callStore.getState().callSessionId).toBe('s1');
  });

  it('joins directly when the prepare failed', async () => {
    sdk().connect.mockRejectedValueOnce({ name: 'TOKEN_GENERATION_FAILED' });
    await ring();

    await answerIncomingCall({ owner: 'card', screens: 'owner', screenOptions: {} });

    expect(callStore.getState()).toMatchObject({ showOngoingCall: true, session: null, callSessionId: 's1' });
  });

  it('leaves the session when the store drops the answered call', async () => {
    await ring();
    await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });

    callStore.dispatch({ type: 'CALL_RESET' });

    expect(session.leave).toHaveBeenCalled();
  });

  it("doesn't join a call the caller gave up on a moment ago, which only the status shows", async () => {
    await ring();
    statusIs('cancelled');

    const answered = await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });

    expect(answered).toBeNull();
    expect(incomingRingStore.getState()).toBeNull();
    expect(ended).toEqual([{ reason: 'over', sessionId: 's1' }]);
    expect(callStore.getState().showOngoingCall).toBe(false);
    expect(session.leave).toHaveBeenCalled();
  });

  it("doesn't join a 1:1 call answered on another device, and leaves its session alone", async () => {
    await ring();
    statusIs('ongoing');

    expect(await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} })).toBeNull();

    expect(ended).toEqual([{ reason: 'answered-elsewhere', sessionId: 's1' }]);
    expect(callStore.getState().showOngoingCall).toBe(false);
    expect(session.leave).not.toHaveBeenCalled();
  });

  it("answers anyway when the status doesn't come back in time", async () => {
    const call = await ring();
    vi.mocked(fetch).mockReturnValueOnce(new Promise<Response>(() => undefined));

    const answering = answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
    await vi.advanceTimersByTimeAsync(ANSWER_STATUS_WAIT_MS);

    expect(await answering).toBe(call);
    expect(ended).toEqual([{ reason: 'answered', sessionId: 's1' }]);
  });

  it('answers once for two clicks while the status is read', async () => {
    const call = await ring();

    const answers = await Promise.all([
      answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} }),
      answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} }),
    ]);

    expect(answers).toEqual([call, null]);
    expect(ended).toEqual([{ reason: 'answered', sessionId: 's1' }]);
  });

  it('does nothing with nothing ringing', async () => {
    expect(await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} })).toBeNull();
    expect(callStore.getState().owner).toBe('');
  });

  describe('waiting for the caller to join', () => {
    it('ends the call here when the status shows the caller gave up as it was answered', async () => {
      withSDKEvents();
      await ring();
      await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
      expect(callStore.getState().showOngoingCall).toBe(true);

      // The cancel crossed the answer: only the next status read shows it.
      statusIs('cancelled');
      await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);

      expect(callStore.getState().showOngoingCall).toBe(false);
      expect(session.leave).toHaveBeenCalled();
    });

    it("ends the call here when the caller still hasn't joined", async () => {
      withSDKEvents();
      await ring();
      await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
      statusIs('ongoing');

      await vi.advanceTimersByTimeAsync(CALLER_JOIN_WAIT_MS - 1);
      expect(callStore.getState().showOngoingCall).toBe(true);
      await vi.advanceTimersByTimeAsync(1);

      expect(callStore.getState().showOngoingCall).toBe(false);
      expect(session.leave).toHaveBeenCalled();
      // A new call rings rather than being answered busy.
      expect(receiveIncomingCall(incoming({ sessionId: 's2' }), options())).toBe('ringing');
    });

    it('stops waiting, and reading the status, once the caller joins', async () => {
      const events = withSDKEvents();
      await ring();
      await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
      vi.mocked(fetch).mockClear();

      events.emit('onParticipantJoined');
      await vi.advanceTimersByTimeAsync(CALLER_JOIN_WAIT_MS * 2);

      expect(callStore.getState()).toMatchObject({ showOngoingCall: true, callSessionId: 's1' });
      expect(fetch).not.toHaveBeenCalled();
      expect(events.count('onParticipantJoined')).toBe(0);
    });

    it('stops waiting when the call ends first', async () => {
      const events = withSDKEvents();
      await ring();
      await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
      vi.mocked(fetch).mockClear();

      callStore.dispatch({ type: 'CALL_RESET' });
      await vi.advanceTimersByTimeAsync(CALLER_JOIN_WAIT_MS);

      expect(fetch).not.toHaveBeenCalled();
      expect(events.count('onParticipantJoined')).toBe(0);
    });

    it("doesn't wait on a group call, which goes on with whoever is in it", async () => {
      withSDKEvents();
      await ring(incoming({ group: true }));
      await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
      statusIs('ended');

      await vi.advanceTimersByTimeAsync(CALLER_JOIN_WAIT_MS);

      expect(callStore.getState().showOngoingCall).toBe(true);
    });
  });
});

describe('declineIncomingCall', () => {
  it('ends a 1:1 call as rejected', async () => {
    await ring();

    expect(await declineIncomingCall()).toBeNull();

    expect(sdk().endCall).toHaveBeenCalledWith('s1', 'rejected');
    expect(ended).toEqual([{ reason: 'declined', sessionId: 's1' }]);
    expect(incomingRingStore.getState()).toBeNull();
  });

  it("reports the SDK's error", async () => {
    await ring();
    const error = { name: 'NETWORK_ERROR', message: 'offline' };
    sdk().endCall.mockResolvedValueOnce({ error });
    expect(await declineIncomingCall()).toBe(error);

    await ring(incoming({ sessionId: 's2' }));
    sdk().endCall.mockRejectedValueOnce(error);
    expect(await declineIncomingCall()).toBe(error);
  });

  it('only leaves a group call, sending nothing', async () => {
    await ring(incoming({ group: true }));

    await declineIncomingCall();

    expect(sdk().endCall).not.toHaveBeenCalled();
    expect(session.leave).toHaveBeenCalled();
  });
});

describe('fetching how the call went', () => {
  let announced: string[] = [];
  let off: () => void = () => undefined;
  beforeEach(() => {
    announced = [];
    off = onRingingCallEnded(call => {
      announced.push(call.getSessionId());
    });
  });
  afterEach(() => {
    off();
  });

  it('is asked for when the caller gave up', async () => {
    await ring(incoming({ sessionId: 'gave-up' }));
    statusIs('cancelled');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(announced).toEqual(['gave-up']);
  });

  it('is asked for on a decline', async () => {
    await ring(incoming({ sessionId: 'declined' }));
    await declineIncomingCall();
    expect(announced).toEqual(['declined']);
  });

  it('waits for the end of an answered call', async () => {
    await ring(incoming({ sessionId: 'answered' }));
    await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
    expect(announced).toEqual([]);

    callStore.dispatch({ type: 'CALL_RESET' });
    expect(announced).toEqual(['answered']);
  });

  it('is not asked for when answered elsewhere', async () => {
    await ring(incoming({ sessionId: 'elsewhere' }));
    statusIs('ongoing');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(announced).toEqual([]);
  });

  it('is asked for a 1:1 call answered busy, but not for a group call that gets nothing', async () => {
    await ring(incoming({ sessionId: 'ringing' }));

    receiveIncomingCall(incoming({ sessionId: 'busy', from: bob }), options());
    receiveIncomingCall(incoming({ sessionId: 'group', group: true }), options());

    expect(announced).toEqual(['busy']);
  });
});

describe("an app's own handlers", () => {
  it('hands the prepared session over to a custom onAccept', async () => {
    await ring();

    handOverIncomingCall();
    await vi.advanceTimersByTimeAsync(0);

    expect(incomingRingStore.getState()).toBeNull();
    expect(ended).toEqual([{ reason: 'handed-over', sessionId: 's1' }]);
    expect(session.leave).not.toHaveBeenCalled();
    expect(callStore.getState().owner).toBe('');
  });

  it('leaves the prepared session after a custom onDecline, sending nothing', async () => {
    await ring();

    dismissIncomingRing('declined');
    await vi.advanceTimersByTimeAsync(0);

    expect(session.leave).toHaveBeenCalled();
    expect(sdk().endCall).not.toHaveBeenCalled();
  });
});

describe('leaveSession', () => {
  it("leaves a session that is still the call's", async () => {
    await leaveSession(session as never, 's1');
    expect(session.leave).toHaveBeenCalled();
  });

  it("doesn't leave the SDK's session once it describes another call", async () => {
    await leaveSession(fakeSession('s2') as never, 's1');
    expect(session.leave).not.toHaveBeenCalled();
  });

  it("doesn't leave a session that is no longer active", async () => {
    session.isSessionActive.mockReturnValue(false);
    await leaveSession(session as never, 's1');
    expect(session.leave).not.toHaveBeenCalled();
  });
});

describe("the user's other tabs", () => {
  const CHANNEL = 'cometchat-uikit-ringing:app1';
  const told = (other: FakeBroadcastChannel) =>
    other.received.map(m => {
      const { sessionId, uid, outcome } = m as { sessionId: string; uid: string; outcome: string };
      return `${outcome} ${sessionId} ${uid}`;
    });

  it('are told when this tab answers', async () => {
    const other = FakeBroadcastChannel.otherTab(CHANNEL);
    await ring(incoming({ sessionId: 'tab-answer' }));

    await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });

    expect(told(other)).toEqual(['answered tab-answer me']);
  });

  it("are told when an app's own onAccept answers", async () => {
    const other = FakeBroadcastChannel.otherTab(CHANNEL);
    await ring(incoming({ sessionId: 'tab-handover' }));

    handOverIncomingCall();

    expect(told(other)).toEqual(['answered tab-handover me']);
  });

  it('are told when this tab declines, and that a group call was only let go of', async () => {
    const other = FakeBroadcastChannel.otherTab(CHANNEL);
    await ring(incoming({ sessionId: 'tab-decline' }));
    await declineIncomingCall();
    await ring(incoming({ sessionId: 'tab-group', group: true }));
    await declineIncomingCall();
    await ring(incoming({ sessionId: 'tab-group-own', group: true }));
    dismissIncomingRing('declined');

    expect(told(other)).toEqual([
      'declined tab-decline me',
      'dismissed tab-group me',
      'dismissed tab-group-own me',
    ]);
  });

  it("are told when an app's own onDecline declines", async () => {
    const other = FakeBroadcastChannel.otherTab(CHANNEL);
    await ring(incoming({ sessionId: 'tab-own-decline' }));

    dismissIncomingRing('declined');

    expect(told(other)).toEqual(['declined tab-own-decline me']);
  });

  it('are told when this tab answers a 1:1 call busy', async () => {
    const other = FakeBroadcastChannel.otherTab(CHANNEL);
    await ring(incoming({ sessionId: 'tab-first' }));

    expect(receiveIncomingCall(incoming({ sessionId: 'tab-busy', from: bob }), options())).toBe('busy');

    expect(told(other)).toEqual(['busy tab-busy me']);
  });

  it('are not told when the ring only stops here', async () => {
    const other = FakeBroadcastChannel.otherTab(CHANNEL);
    await ring(incoming({ sessionId: 'tab-quiet' }));

    dismissIncomingRing('dismissed');
    await ring(incoming({ sessionId: 'tab-quiet-2' }));
    statusIs('cancelled');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);

    expect(told(other)).toEqual([]);
  });

  it('stop the ring here when one answers, without leaving the session the call is on', async () => {
    await ring(incoming({ sessionId: 'tab-elsewhere' }));
    const other = FakeBroadcastChannel.otherTab(CHANNEL);

    other.postMessage({ type: 'ring-ended', sessionId: 'tab-elsewhere', uid: 'me', outcome: 'answered' });
    await vi.advanceTimersByTimeAsync(0);

    expect(ended).toEqual([{ reason: 'answered-elsewhere', sessionId: 'tab-elsewhere' }]);
    expect(incomingRingStore.getState()).toBeNull();
    expect(session.leave).not.toHaveBeenCalled();
    expect(sdk().endCall).not.toHaveBeenCalled();
  });

  it('stop the ring here when one declines, and leave the prepared session, sending nothing', async () => {
    session = fakeSession('tab-declined');
    await ring(incoming({ sessionId: 'tab-declined' }));
    const other = FakeBroadcastChannel.otherTab(CHANNEL);

    other.postMessage({ type: 'ring-ended', sessionId: 'tab-declined', uid: 'me', outcome: 'declined' });
    await vi.advanceTimersByTimeAsync(0);

    expect(ended).toEqual([{ reason: 'over', sessionId: 'tab-declined' }]);
    expect(session.leave).toHaveBeenCalled();
    expect(sdk().endCall).not.toHaveBeenCalled();
  });

  it('stop a group ring here when one lets it go, quietly: the call goes on for the others', async () => {
    const announced: string[] = [];
    const events: string[] = [];
    const off = onRingingCallEnded(call => {
      announced.push(call.getSessionId());
    });
    setCallEventsEmitter(event => {
      events.push(event.type);
    });
    session = fakeSession('tab-group-elsewhere');
    await ring(incoming({ sessionId: 'tab-group-elsewhere', group: true }));
    const other = FakeBroadcastChannel.otherTab(CHANNEL);

    other.postMessage({ type: 'ring-ended', sessionId: 'tab-group-elsewhere', uid: 'me', outcome: 'dismissed' });
    await vi.advanceTimersByTimeAsync(0);
    off();
    setCallEventsEmitter(null);

    expect(ended).toEqual([{ reason: 'dismissed', sessionId: 'tab-group-elsewhere' }]);
    expect(session.leave).toHaveBeenCalled();
    expect(events).toEqual([]);
    expect(announced).toEqual([]);
    expect(sdk().endCall).not.toHaveBeenCalled();
  });

  it("leave another call's ring, and another user's, alone", async () => {
    await ring(incoming({ sessionId: 'tab-mine' }));
    const other = FakeBroadcastChannel.otherTab(CHANNEL);

    other.postMessage({ type: 'ring-ended', sessionId: 'tab-other-call', uid: 'me', outcome: 'answered' });
    other.postMessage({ type: 'ring-ended', sessionId: 'tab-mine', uid: 'someone-else', outcome: 'answered' });

    expect(incomingRingStore.getState()?.sessionId).toBe('tab-mine');
    expect(ended).toEqual([]);
  });

  it('keep a call answered elsewhere from ringing when it reaches this tab late', () => {
    receiveIncomingCall(incoming({ sessionId: 'unrelated' }), options());
    dismissIncomingRing();
    const other = FakeBroadcastChannel.otherTab(CHANNEL);

    other.postMessage({ type: 'ring-ended', sessionId: 'tab-late', uid: 'me', outcome: 'answered' });

    expect(receiveIncomingCall(incoming({ sessionId: 'tab-late' }), options())).toBe('ignored');
    // Another user's tab answering it doesn't stop it ringing for this one.
    other.postMessage({ type: 'ring-ended', sessionId: 'tab-late-2', uid: 'someone-else', outcome: 'answered' });
    expect(receiveIncomingCall(incoming({ sessionId: 'tab-late-2' }), options())).toBe('ringing');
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

  it.each([
    ['cancelled', 'call/cancelled'],
    ['unanswered', 'call/cancelled'],
    ['rejected', 'call/rejected'],
    ['ongoing', 'call/accepted'],
  ])('tells %s, read from the status, as %s', async (status, type) => {
    const sessionId = `ev-${status}`;
    await ring(incoming({ sessionId }));
    statusIs(status);
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);

    expect(events).toEqual([{ type, status, sessionId }]);
  });

  it('tells how a call its caller replaced ended, read from its status', async () => {
    await ring(incoming({ sessionId: 'ev-old' }));
    statusIs('cancelled');

    receiveIncomingCall(incoming({ sessionId: 'ev-new' }), options());
    await vi.advanceTimersByTimeAsync(0);

    expect(events).toEqual([{ type: 'call/cancelled', status: 'cancelled', sessionId: 'ev-old' }]);
  });

  it('tells call/ended when the answered call ends', async () => {
    await ring(incoming({ sessionId: 'ev-ended' }));
    await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
    expect(events).toEqual([]);

    callStore.dispatch({ type: 'CALL_RESET' });

    expect(events).toEqual([{ type: 'call/ended', status: 'ended', sessionId: 'ev-ended' }]);
  });

  it('tells call/cancelled when an answered call turns out cancelled', async () => {
    withSDKEvents();
    await ring(incoming({ sessionId: 'ev-crossed' }));
    await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });
    statusIs('cancelled');

    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);

    expect(events).toEqual([{ type: 'call/cancelled', status: 'cancelled', sessionId: 'ev-crossed' }]);
  });

  it("tells what another tab did", async () => {
    await ring(incoming({ sessionId: 'ev-tab' }));
    FakeBroadcastChannel.otherTab('cometchat-uikit-ringing:app1').postMessage({
      type: 'ring-ended',
      sessionId: 'ev-tab',
      uid: 'me',
      outcome: 'busy',
    });

    expect(events).toEqual([{ type: 'call/rejected', status: 'busy', sessionId: 'ev-tab' }]);
  });

  it("tells nothing for the user's own decline, timeout or answer", async () => {
    await ring(incoming({ sessionId: 'ev-own-decline' }));
    await declineIncomingCall();
    await ring(incoming({ sessionId: 'ev-own-timeout' }));
    await vi.advanceTimersByTimeAsync(CALLEE_RING_TIMEOUT_MS);
    await ring(incoming({ sessionId: 'ev-own-answer' }));
    await answerIncomingCall({ owner: 'card', screens: 'host', screenOptions: {} });

    expect(events).toEqual([]);
  });
});

describe('endIncomingRingForLogout', () => {
  it('stops the ring and leaves the prepared session, telling nobody', async () => {
    const other = FakeBroadcastChannel.otherTab('cometchat-uikit-ringing:app1');
    session = fakeSession('logout-ring');
    await ring(incoming({ sessionId: 'logout-ring' }));

    await endIncomingRingForLogout();

    expect(ended).toEqual([{ reason: 'dismissed', sessionId: 'logout-ring' }]);
    expect(session.leave).toHaveBeenCalled();
    expect(sdk().endCall).not.toHaveBeenCalled();
    expect(other.received).toEqual([]);
  });

  it('resolves at once with nothing ringing', async () => {
    await expect(endIncomingRingForLogout()).resolves.toBeUndefined();
  });
});
