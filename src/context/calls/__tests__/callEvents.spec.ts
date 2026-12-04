// callEvents: the call/* events of ringing-flow calls, which the Chat SDK no longer reports (K14).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import type { CometChatEvent } from '../../CometChatEvents.types';
import {
  callEventForStatus,
  chatSDKMayTell,
  claimCallEvent,
  isKitPublishedCall,
  isRingingSession,
  publishCallEvent,
  setCallEventsEmitter,
  trackRingingSession,
} from '../callEvents';

let session = 0;
/** A fresh session ID per test: the module remembers what it told. */
const nextSession = () => `events-${String((session += 1))}`;

function callFor(sessionId: string) {
  const call = new CometChat.Call('bob', 'audio', CometChat.RECEIVER_TYPE.USER);
  call.setSessionId(sessionId);
  call.setStatus('initiated');
  call.setId(901);
  return call;
}

let events: CometChatEvent[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  events = [];
  setCallEventsEmitter(event => {
    events.push(event);
  });
});

afterEach(() => {
  setCallEventsEmitter(null);
  vi.useRealTimers();
});

describe('publishCallEvent', () => {
  it("tells a copy of the call with the event's status, and leaves the kit's own alone", () => {
    const call = callFor(nextSession());

    publishCallEvent('call/rejected', call, 'busy');

    expect(events).toHaveLength(1);
    const told = (events[0] as { type: string; call: CometChat.Call }).call;
    expect(events[0]?.type).toBe('call/rejected');
    expect(told).not.toBe(call);
    expect(told).toBeInstanceOf(CometChat.Call);
    expect(told.getStatus()).toBe('busy');
    expect(told.getAction()).toBe('busy');
    expect(told.getSessionId()).toBe(call.getSessionId());
    expect(told.getId()).toBe(901);
    expect(call.getStatus()).toBe('initiated');
    expect(isKitPublishedCall(told)).toBe(true);
    expect(isKitPublishedCall(call)).toBe(false);
  });

  it('tells each event of a call once', () => {
    const call = callFor(nextSession());

    publishCallEvent('call/accepted', call, 'ongoing');
    publishCallEvent('call/accepted', call, 'ongoing');
    publishCallEvent('call/ended', call, 'ended');

    expect(events.map(event => event.type)).toEqual(['call/accepted', 'call/ended']);
  });

  it('tells nobody without an events provider, and does not throw', () => {
    setCallEventsEmitter(null);
    expect(() => {
      publishCallEvent('call/ended', callFor(nextSession()), 'ended');
    }).not.toThrow();
    expect(events).toEqual([]);
  });
});

describe("the Chat SDK's call events", () => {
  it("are always told for today's flow", () => {
    const call = callFor(nextSession());
    expect(chatSDKMayTell('call/accepted', call)).toBe(true);
    expect(chatSDKMayTell('call/accepted', call)).toBe(true);
  });

  it('are told once for a ringing-flow call, whoever tells first', () => {
    const first = callFor(nextSession());
    trackRingingSession(first.getSessionId());
    expect(isRingingSession(first.getSessionId())).toBe(true);
    expect(chatSDKMayTell('call/cancelled', first)).toBe(true);
    publishCallEvent('call/cancelled', first, 'cancelled');
    expect(events).toEqual([]);

    const second = callFor(nextSession());
    trackRingingSession(second.getSessionId());
    publishCallEvent('call/cancelled', second, 'cancelled');
    expect(chatSDKMayTell('call/cancelled', second)).toBe(false);
    expect(events).toHaveLength(1);
  });

  it('forgets a ringing-flow call after ten minutes', () => {
    const call = callFor(nextSession());
    trackRingingSession(call.getSessionId());
    claimCallEvent('call/ended', call.getSessionId());

    vi.advanceTimersByTime(10 * 60_000);
    trackRingingSession(nextSession());

    expect(isRingingSession(call.getSessionId())).toBe(false);
    expect(claimCallEvent('call/ended', call.getSessionId())).toBe(true);
  });

  it('are told for a call without a session ID', () => {
    expect(chatSDKMayTell('call/ended', {} as CometChat.Call)).toBe(true);
  });
});

describe('callEventForStatus', () => {
  it('maps each final status to its event', () => {
    expect(callEventForStatus('ongoing')).toBe('call/accepted');
    expect(callEventForStatus('rejected')).toBe('call/rejected');
    expect(callEventForStatus('busy')).toBe('call/rejected');
    expect(callEventForStatus('cancelled')).toBe('call/cancelled');
    expect(callEventForStatus('unanswered')).toBe('call/cancelled');
    expect(callEventForStatus('ended')).toBe('call/ended');
    expect(callEventForStatus('initiated')).toBeNull();
  });
});
