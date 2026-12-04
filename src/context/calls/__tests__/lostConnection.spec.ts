// lostConnection: a ringing-flow call screen ends when its connection is lost for good, which the
// Calls SDK doesn't report as leaving a 1:1 call.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STATUS_POLL_MS, type RingingCallContext } from '../ringingCall';
import { MAX_LIVE_STATUS_READS, isLostForGood, watchLostConnection } from '../lostConnection';

const calls = vi.hoisted(() => ({
  sdk: {
    initiateCall: vi.fn(),
    endCall: vi.fn(),
    getUserAuthToken: vi.fn(() => 'calls-token'),
  } as Record<string, unknown> | null,
}));

vi.mock('../../../CometChatUIKit/CometChatCalls', () => ({
  get CometChatUIKitCalls() {
    return calls.sdk;
  },
}));

const context: RingingCallContext = { appId: 'app1', region: 'us', sender: null };
/** What the Calls SDK reports for a 1:1 call whose connection it gave up on; it reports nothing more. */
const lostForGood = {
  name: 'connection.otherError',
  message: 'item-not-found',
  recoverable: false,
};

function fakeSession() {
  const listeners = new Map<string, Set<(payload?: unknown) => void>>();
  return {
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
    count: (event: string) => listeners.get(event)?.size ?? 0,
  };
}

/** The next status reads return `status`; null makes them fail, as with the network down. */
function statusIs(status: string | null) {
  vi.mocked(fetch).mockResolvedValue(
    (status === null
      ? { ok: false, json: () => Promise.resolve({}) }
      : { ok: true, json: () => Promise.resolve({ data: [{ status }] }) }) as unknown as Response
  );
}

let session: ReturnType<typeof fakeSession>;
let onLost: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn());
  statusIs('ongoing');
  session = fakeSession();
  onLost = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('isLostForGood', () => {
  it('is a connection failure the Calls SDK says it cannot recover from', () => {
    expect(isLostForGood(lostForGood)).toBe(true);
    expect(isLostForGood({ ...lostForGood, recoverable: true })).toBe(false);
    expect(isLostForGood({ name: 'connection.otherError' })).toBe(false);
    expect(isLostForGood(undefined)).toBe(false);
    expect(isLostForGood(null)).toBe(false);
  });
});

describe('watchLostConnection', () => {
  it('counts the call lost, once, when its connection fails for good', () => {
    watchLostConnection(session, 's1', context, onLost);
    session.emit('onConnectionFailed', lostForGood);
    session.emit('onConnectionFailed', lostForGood);
    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it('keeps the call through a failure the Calls SDK recovers from, reading its status meanwhile', async () => {
    watchLostConnection(session, 's1', context, onLost);
    session.emit('onConnectionFailed', { ...lostForGood, recoverable: true });
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onLost).not.toHaveBeenCalled();
  });

  it("reads the call's status while the connection is down, and counts it lost once the call is over", async () => {
    watchLostConnection(session, 's1', context, onLost);
    session.emit('onConnectionLost');
    statusIs(null);
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 2);
    statusIs('ongoing');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(onLost).not.toHaveBeenCalled();
    // The other person's side ended it.
    statusIs('ended');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe(
      'https://app1.call-us.cometchat.io/v3.0/calls/s1'
    );
  });

  it('reads one status at a time, however often the connection is lost', async () => {
    watchLostConnection(session, 's1', context, onLost);
    session.emit('onConnectionLost');
    session.emit('onConnectionLost');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('stops reading the status once the connection is back', async () => {
    watchLostConnection(session, 's1', context, onLost);
    session.emit('onConnectionLost');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    session.emit('onConnectionRestored');
    vi.mocked(fetch).mockClear();
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 3);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('stops reading once the status has shown the call going for a while, should the Calls SDK never say the connection is back', async () => {
    watchLostConnection(session, 's1', context, onLost);
    session.emit('onConnectionLost');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * MAX_LIVE_STATUS_READS);
    expect(fetch).toHaveBeenCalledTimes(MAX_LIVE_STATUS_READS);
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 3);
    expect(fetch).toHaveBeenCalledTimes(MAX_LIVE_STATUS_READS);
    expect(onLost).not.toHaveBeenCalled();
  });

  it('reads no status without the session ID, but still counts a failure for good', async () => {
    watchLostConnection(session, undefined, context, onLost);
    session.emit('onConnectionLost');
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 2);
    expect(fetch).not.toHaveBeenCalled();
    session.emit('onConnectionFailed', lostForGood);
    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it('stops listening and reading once stopped', async () => {
    const stop = watchLostConnection(session, 's1', context, onLost);
    session.emit('onConnectionLost');
    stop();
    expect(session.count('onConnectionFailed')).toBe(0);
    expect(session.count('onConnectionLost')).toBe(0);
    expect(session.count('onConnectionRestored')).toBe(0);
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 3);
    expect(fetch).not.toHaveBeenCalled();
  });
});
