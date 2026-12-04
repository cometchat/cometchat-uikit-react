// callEndSync: catching up with a ringing-flow call's messages once it ends.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import {
  CALL_END_FETCH_DELAYS_MS,
  announceRingingCallEnded,
  fetchAfterCallEnd,
  isCallOutcome,
  onRingingCallEnded,
} from '../callEndSync';
import { callStore } from '../callStore';
import { watchAnsweredCall } from '../ringingCall';

vi.mock('../../../CometChatUIKit/CometChatCalls', () => ({ CometChatUIKitCalls: null }));

let sessionCounter = 0;
function callWith(status = 'initiated', sessionId = `s${String((sessionCounter += 1))}`) {
  const call = new CometChat.Call('bob', 'audio', CometChat.RECEIVER_TYPE.USER);
  call.setSessionId(sessionId);
  call.setStatus(status);
  return call;
}

let heard: string[] = [];
let stop: () => void = () => undefined;

beforeEach(() => {
  vi.useFakeTimers();
  heard = [];
  stop = onRingingCallEnded(call => {
    heard.push(call.getSessionId());
  });
});

afterEach(() => {
  stop();
  callStore.dispatch({ type: 'CALL_RESET' });
  vi.useRealTimers();
});

describe('announceRingingCallEnded', () => {
  it('tells every listener, once per call', () => {
    const call = callWith();
    announceRingingCallEnded(call);
    announceRingingCallEnded(call);
    announceRingingCallEnded(null);
    expect(heard).toEqual([call.getSessionId()]);
  });

  it('tells a call again after a while', () => {
    const call = callWith();
    announceRingingCallEnded(call);
    vi.advanceTimersByTime(10_000);
    announceRingingCallEnded(call);
    expect(heard).toHaveLength(2);
  });

  it('stops telling a listener that unsubscribed', () => {
    stop();
    announceRingingCallEnded(callWith());
    expect(heard).toEqual([]);
  });
});

describe('fetchAfterCallEnd', () => {
  const lastDelay = Math.max(...CALL_END_FETCH_DELAYS_MS);

  it('fetches after each delay until it has what it was after', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    fetchAfterCallEnd(fetch);

    await vi.advanceTimersByTimeAsync(CALL_END_FETCH_DELAYS_MS[0] - 1);
    expect(fetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CALL_END_FETCH_DELAYS_MS[2]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('tries every delay while it fails', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('offline'));
    fetchAfterCallEnd(fetch);
    await vi.advanceTimersByTimeAsync(lastDelay);
    expect(fetch).toHaveBeenCalledTimes(CALL_END_FETCH_DELAYS_MS.length);
  });

  it('stops when told to', async () => {
    const fetch = vi.fn().mockResolvedValue(false);
    fetchAfterCallEnd(fetch)();
    await vi.advanceTimersByTimeAsync(lastDelay);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('isCallOutcome', () => {
  it("is the call's message past initiated", () => {
    expect(isCallOutcome(callWith('rejected', 'x') as unknown as CometChat.BaseMessage, 'x')).toBe(true);
    expect(isCallOutcome(callWith('initiated', 'x') as unknown as CometChat.BaseMessage, 'x')).toBe(false);
    expect(isCallOutcome(callWith('ended', 'y') as unknown as CometChat.BaseMessage, 'x')).toBe(false);
    expect(isCallOutcome(new CometChat.TextMessage('bob', 'hi', 'user'), 'x')).toBe(false);
    expect(isCallOutcome(null, 'x')).toBe(false);
  });
});

describe('an answered ringing-flow call', () => {
  it('is announced when it ends', () => {
    const call = callWith();
    callStore.dispatch({
      type: 'INCOMING_CALL_ANSWERED',
      call,
      owner: 'card',
      screens: 'host',
      screenOptions: {},
      session: null,
    });
    watchAnsweredCall(call, null);
    expect(heard).toEqual([]);

    callStore.dispatch({ type: 'CALL_RESET' });

    expect(heard).toEqual([call.getSessionId()]);
  });
});
