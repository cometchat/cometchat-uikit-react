import type { RingingSession } from './callStore';
import { STATUS_POLL_MS, readCallStatus, type RingingCallContext } from './ringingCall';

/**
 * How many status reads in a row may show the call still going before the reads stop, in case the
 * Calls SDK never says that the connection is back.
 */
export const MAX_LIVE_STATUS_READS = 20;

/** Whether the Calls SDK's `onConnectionFailed` says it gave up on the connection. */
export function isLostForGood(failure: unknown): boolean {
  return (failure as { recoverable?: unknown } | null | undefined)?.recoverable === false;
}

/**
 * Calls `onLost` once when a ringing-flow call's connection is lost for good, and returns a
 * function that stops watching.
 *
 * The session is a 1:1 call. When the Calls SDK gives up on a 1:1 call's connection (a network
 * drop long enough that the server let the connection go), it tries to end the room over that dead
 * connection, which fails, and it never reports leaving: the call screen would stay up with an
 * error. So a connection failure that can't recover counts as lost. While the connection is down,
 * the call's status is read every few seconds too, so a call that ended meanwhile counts as lost
 * even if the Calls SDK reports nothing.
 */
export function watchLostConnection(
  session: Pick<RingingSession, 'addEventListener'>,
  sessionId: string | null | undefined,
  context: RingingCallContext,
  onLost: () => void
): () => void {
  let lost = false;
  let stopReads: (() => void) | null = null;
  const stopReading = () => {
    stopReads?.();
    stopReads = null;
  };
  const markLost = () => {
    if (lost) return;
    lost = true;
    stopReading();
    onLost();
  };
  const readStatusWhileLost = () => {
    if (lost || stopReads || !sessionId) return;
    let reading = false;
    let liveReads = 0;
    const timer = setInterval(() => {
      if (reading) return;
      reading = true;
      void readCallStatus(sessionId, context)
        .then(status => {
          // Unread while the network is down.
          if (!status) return;
          if (status !== 'ongoing' && status !== 'initiated') {
            markLost();
          } else if (++liveReads >= MAX_LIVE_STATUS_READS) {
            stopReading();
          }
        })
        .finally(() => {
          reading = false;
        });
    }, STATUS_POLL_MS);
    stopReads = () => {
      clearInterval(timer);
    };
  };

  const unsubscribers = [
    session.addEventListener('onConnectionFailed', (failure?: unknown) => {
      if (isLostForGood(failure)) markLost();
      else readStatusWhileLost();
    }),
    session.addEventListener('onConnectionLost', readStatusWhileLost),
    session.addEventListener('onConnectionRestored', stopReading),
  ];
  return () => {
    unsubscribers.forEach(unsubscribe => {
      unsubscribe();
    });
    stopReading();
  };
}
