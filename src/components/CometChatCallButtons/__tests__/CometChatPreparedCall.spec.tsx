// CometChatPreparedCall: the ongoing screen of a ringing-flow call, joining the prepared session.
import React, { StrictMode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import { CometChatPreparedCall } from '../CometChatPreparedCall';
import { CometChatLayoutDirectionProvider } from '../../../context/LayoutDirectionContext';

function fakeSession() {
  const listeners = new Map<string, Set<(payload?: unknown) => void>>();
  return {
    join: vi.fn().mockResolvedValue({ error: null }),
    leave: vi.fn().mockResolvedValue(undefined),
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

const ongoingCall = () => screen.getByRole('dialog', { name: 'Ongoing call' });

describe('CometChatPreparedCall', () => {
  it('joins the prepared session once, into the call screen, even when React mounts it twice', async () => {
    const session = fakeSession();
    render(
      <StrictMode>
        <CometChatPreparedCall session={session} onCallEnded={vi.fn()} />
      </StrictMode>
    );

    await waitFor(() => {
      expect(session.join).toHaveBeenCalledTimes(1);
    });
    expect(session.join).toHaveBeenCalledWith(ongoingCall());
    expect(ongoingCall()).toHaveClass('cometchat-ongoing-call');
  });

  it('leaves when the leave button is pressed, and ends once the session is left', async () => {
    const session = fakeSession();
    const onCallEnded = vi.fn();
    render(<CometChatPreparedCall session={session} onCallEnded={onCallEnded} />);
    await waitFor(() => {
      expect(session.join).toHaveBeenCalled();
    });

    session.emit('onLeaveSessionButtonClicked');
    expect(session.leave).toHaveBeenCalledTimes(1);
    expect(onCallEnded).not.toHaveBeenCalled();

    session.emit('onSessionLeft');
    session.emit('onConnectionClosed');
    expect(onCallEnded).toHaveBeenCalledTimes(1);
  });

  it('ends when the call closes on the other side', async () => {
    const session = fakeSession();
    const onCallEnded = vi.fn();
    render(<CometChatPreparedCall session={session} onCallEnded={onCallEnded} />);
    await waitFor(() => {
      expect(session.join).toHaveBeenCalled();
    });

    session.emit('onConnectionClosed');
    expect(onCallEnded).toHaveBeenCalledTimes(1);
  });

  it('reports a failed join, returned or thrown, and ends the call', async () => {
    const refused = { name: 'SESSION_CANCELLED', message: 'cancelled' };
    for (const join of [
      vi.fn().mockResolvedValue({ error: refused }),
      vi.fn().mockRejectedValue(refused),
    ]) {
      const session = { ...fakeSession(), join };
      const onError = vi.fn();
      const onCallEnded = vi.fn();
      const view = render(
        <CometChatPreparedCall session={session} onCallEnded={onCallEnded} onError={onError} />
      );

      await waitFor(() => {
        expect(onError).toHaveBeenCalledWith(refused);
      });
      expect(onCallEnded).toHaveBeenCalledTimes(1);
      view.unmount();
    }
  });

  it('ends, and leaves what is left of the session, when its connection is lost for good', async () => {
    const session = fakeSession();
    const onCallEnded = vi.fn();
    render(<CometChatPreparedCall session={session} sessionId="s1" onCallEnded={onCallEnded} />);
    await waitFor(() => {
      expect(session.join).toHaveBeenCalled();
    });

    // What the Calls SDK reports for a 1:1 call whose connection it gave up on; it reports nothing more.
    session.emit('onConnectionFailed', {
      name: 'connection.otherError',
      message: 'item-not-found',
      recoverable: false,
    });
    expect(onCallEnded).toHaveBeenCalledTimes(1);
    expect(session.leave).toHaveBeenCalledTimes(1);
  });

  it('keeps the call through a connection failure the Calls SDK recovers from', async () => {
    const session = fakeSession();
    const onCallEnded = vi.fn();
    render(<CometChatPreparedCall session={session} sessionId="s1" onCallEnded={onCallEnded} />);
    await waitFor(() => {
      expect(session.join).toHaveBeenCalled();
    });

    session.emit('onConnectionFailed', {
      name: 'connection.otherError',
      message: 'x',
      recoverable: true,
    });
    expect(onCallEnded).not.toHaveBeenCalled();
    expect(session.leave).not.toHaveBeenCalled();
  });

  it('stops listening once unmounted', async () => {
    const session = fakeSession();
    const onCallEnded = vi.fn();
    const view = render(<CometChatPreparedCall session={session} onCallEnded={onCallEnded} />);
    await waitFor(() => {
      expect(session.join).toHaveBeenCalled();
    });

    view.unmount();
    session.emit('onSessionLeft');
    expect(onCallEnded).not.toHaveBeenCalled();
  });

  describe('direction', () => {
    it('keeps the Calls SDK call screen left to right under a right-to-left kit', () => {
      render(
        <CometChatLayoutDirectionProvider layoutDirection="rtl">
          <CometChatPreparedCall session={fakeSession()} onCallEnded={vi.fn()} />
        </CometChatLayoutDirectionProvider>
      );
      expect(document.querySelector('.cometchat-call-overlay--ongoing')).toHaveAttribute('dir', 'rtl');
      expect(ongoingCall()).toHaveAttribute('dir', 'ltr');
    });

    it('writes no dir on the overlay without a kit direction, and keeps the call screen left to right', () => {
      render(<CometChatPreparedCall session={fakeSession()} onCallEnded={vi.fn()} />);
      expect(document.querySelector('.cometchat-call-overlay--ongoing')).not.toHaveAttribute('dir');
      expect(ongoingCall()).toHaveAttribute('dir', 'ltr');
    });
  });
});
