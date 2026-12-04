// ringTabSync: a browser's tabs telling each other how a ringing-flow ring ended (K10).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  closeTabSync,
  listenToOtherTabs,
  onOtherTabRingEnded,
  tellOtherTabs,
  type RingEndedMessage,
} from '../ringTabSync';
import { FakeBroadcastChannel } from './fakeBroadcastChannel';

const CHANNEL = 'cometchat-uikit-ringing:app1';

let heard: RingEndedMessage[] = [];
let off: () => void = () => undefined;

beforeEach(() => {
  vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
  heard = [];
  off = onOtherTabRingEnded(message => {
    heard.push(message);
  });
});

afterEach(() => {
  off();
  closeTabSync();
  FakeBroadcastChannel.reset();
  vi.unstubAllGlobals();
});

describe('tellOtherTabs', () => {
  it("tells the app's other tabs, and not this one", () => {
    const other = FakeBroadcastChannel.otherTab(CHANNEL);
    const otherApp = FakeBroadcastChannel.otherTab('cometchat-uikit-ringing:app2');

    tellOtherTabs('app1', { sessionId: 's1', uid: 'me', outcome: 'answered' });

    expect(other.received).toEqual([{ type: 'ring-ended', sessionId: 's1', uid: 'me', outcome: 'answered' }]);
    expect(otherApp.received).toEqual([]);
    expect(heard).toEqual([]);
  });

  it('sends nothing without an app ID', () => {
    const other = FakeBroadcastChannel.otherTab('cometchat-uikit-ringing:');
    tellOtherTabs('', { sessionId: 's1', uid: 'me', outcome: 'declined' });
    expect(other.received).toEqual([]);
  });

  it('does nothing in a browser without BroadcastChannel', () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    expect(() => {
      tellOtherTabs('app1', { sessionId: 's1', uid: 'me', outcome: 'busy' });
      listenToOtherTabs('app1');
    }).not.toThrow();
  });
});

describe('hearing the other tabs', () => {
  it('hears what another tab tells, once it listens', () => {
    listenToOtherTabs('app1');
    const other = FakeBroadcastChannel.otherTab(CHANNEL);

    other.postMessage({ type: 'ring-ended', sessionId: 's1', uid: 'me', outcome: 'declined' });

    expect(heard).toEqual([{ type: 'ring-ended', sessionId: 's1', uid: 'me', outcome: 'declined' }]);
  });

  it('ignores anything that is not a ring-ended message', () => {
    listenToOtherTabs('app1');
    const other = FakeBroadcastChannel.otherTab(CHANNEL);

    other.postMessage(null);
    other.postMessage('ring-ended');
    other.postMessage({ type: 'ring-ended', sessionId: '', uid: 'me', outcome: 'answered' });
    other.postMessage({ type: 'ring-ended', sessionId: 's1', uid: 'me', outcome: 'hung-up' });
    other.postMessage({ type: 'something-else', sessionId: 's1', uid: 'me', outcome: 'answered' });

    expect(heard).toEqual([]);
  });

  it('stops hearing once closed, and listens again on the next ring', () => {
    listenToOtherTabs('app1');
    const other = FakeBroadcastChannel.otherTab(CHANNEL);
    closeTabSync();

    other.postMessage({ type: 'ring-ended', sessionId: 's1', uid: 'me', outcome: 'answered' });
    expect(heard).toEqual([]);

    listenToOtherTabs('app1');
    other.postMessage({ type: 'ring-ended', sessionId: 's2', uid: 'me', outcome: 'answered' });
    expect(heard.map(message => message.sessionId)).toEqual(['s2']);
  });

  it('keeps one channel for the app, and moves to another app’s', () => {
    listenToOtherTabs('app1');
    listenToOtherTabs('app1');
    expect([...FakeBroadcastChannel.open].filter(c => c.name === CHANNEL)).toHaveLength(1);

    listenToOtherTabs('app2');
    expect([...FakeBroadcastChannel.open].map(c => c.name)).toEqual(['cometchat-uikit-ringing:app2']);
  });
});
