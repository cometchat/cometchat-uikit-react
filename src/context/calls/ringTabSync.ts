/**
 * Keeps a browser's tabs in step on the Calls SDK 5.1 ringing flow.
 *
 * An incoming call rings in every tab the user has open. Without this, a tab only learns that
 * another tab answered or declined at its next status read, up to 3 s later, and rings on until
 * then. So a tab that answers, declines or answers `busy` tells the others over a
 * `BroadcastChannel`, and they stop ringing at once. A tab never hears its own messages.
 *
 * Without `BroadcastChannel` nothing is sent, and the tabs fall back on the status read.
 */

/**
 * How a ring ended in the tab that tells the others. `dismissed` is a group ring the user let go
 * of: it stops ringing for them, but the call goes on for the group's other members.
 */
export type RingTabOutcome = 'answered' | 'declined' | 'busy' | 'dismissed';

export interface RingEndedMessage {
  type: 'ring-ended';
  sessionId: string;
  /** Whose ring it was: in session storage mode, two tabs can be two people. */
  uid: string;
  outcome: RingTabOutcome;
}

const CHANNEL_PREFIX = 'cometchat-uikit-ringing';
const OUTCOMES: readonly string[] = ['answered', 'declined', 'busy', 'dismissed'];

let channel: BroadcastChannel | null = null;
let channelName = '';
const listeners = new Set<(message: RingEndedMessage) => void>();

function isRingEndedMessage(data: unknown): data is RingEndedMessage {
  const message = data as Partial<RingEndedMessage> | null;
  return (
    !!message &&
    message.type === 'ring-ended' &&
    typeof message.sessionId === 'string' &&
    message.sessionId !== '' &&
    typeof message.uid === 'string' &&
    typeof message.outcome === 'string' &&
    OUTCOMES.includes(message.outcome)
  );
}

/** Open the app's channel, if this browser has one. One channel per page, for one app. */
function open(appId: string): BroadcastChannel | null {
  if (typeof BroadcastChannel !== 'function' || !appId) return null;
  const name = `${CHANNEL_PREFIX}:${appId}`;
  if (channel && channelName === name) return channel;
  channel?.close();
  try {
    channel = new BroadcastChannel(name);
  } catch {
    channel = null;
    channelName = '';
    return null;
  }
  channelName = name;
  channel.onmessage = (event: MessageEvent) => {
    const data: unknown = event.data;
    if (!isRingEndedMessage(data)) return;
    listeners.forEach(listener => {
      listener(data);
    });
  };
  return channel;
}

/** Start hearing the other tabs, before any call rings, so a late incoming call is known. */
export function listenToOtherTabs(appId: string): void {
  open(appId);
}

/** Tell the other tabs how a ring ended here. */
export function tellOtherTabs(appId: string, message: Omit<RingEndedMessage, 'type'>): void {
  try {
    open(appId)?.postMessage({ type: 'ring-ended', ...message } satisfies RingEndedMessage);
  } catch {
    // A closed channel: the other tabs read the status instead.
  }
}

/** Hear the rings the other tabs ended. */
export function onOtherTabRingEnded(listener: (message: RingEndedMessage) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Close the channel (on logout). The next ring opens it again. */
export function closeTabSync(): void {
  channel?.close();
  channel = null;
  channelName = '';
}
