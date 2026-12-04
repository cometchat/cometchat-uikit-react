/* eslint-disable @typescript-eslint/unbound-method */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { CometChatOngoingCall } from '../CometChatOngoingCall';
import { covers } from '../../../testing/covers';
import { CometChat } from '@cometchat/chat-sdk-javascript';

vi.mock('@cometchat/chat-sdk-javascript', () => ({
  CometChat: {
    getLoggedinUser: vi.fn(),
    endCall: vi.fn(),
    clearActiveCall: vi.fn(),
  },
}));

const { mockGenerateToken, mockJoinSession, mockLeaveSession, mockAddEventListener } = vi.hoisted(
  () => {
    const mockGenerateToken = vi.fn();
    const mockJoinSession = vi.fn();
    const mockLeaveSession = vi.fn();
    const mockAddEventListener = vi.fn().mockReturnValue(() => {});
    return {
      mockGenerateToken,
      mockJoinSession,
      mockLeaveSession,
      mockAddEventListener,
    };
  }
);

vi.mock('../../../CometChatUIKit/CometChatCalls', () => ({
  CometChatUIKitCalls: {
    generateToken: mockGenerateToken,
    joinSession: mockJoinSession,
    leaveSession: mockLeaveSession,
    addEventListener: mockAddEventListener,
  },
}));

vi.mock('../../../context/GlobalConfigContext', () => ({
  useGlobalConfig: () => ({
    callSettingsBuilder: null,
  }),
}));

vi.mock('../../../context/locale/LocaleContext', () => ({
  useLocale: () => ({
    getLocalizedString: (key: string) => {
      const map: Record<string, string> = {
        accessibility_ongoing_call: 'Ongoing call',
      };
      return map[key] ?? key;
    },
  }),
}));

describe('CometChatOngoingCall', () => {
  const mockUser = {
    getAuthToken: () => 'auth-token-123',
    getUid: () => 'user-1',
    getName: () => 'Test User',
  } as unknown as CometChat.User;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(CometChat.getLoggedinUser).mockResolvedValue(mockUser);
    mockGenerateToken.mockResolvedValue({ token: 'call-token-abc' });
    mockJoinSession.mockImplementation(() => {});
    mockAddEventListener.mockReturnValue(() => {});
  });

  // ─── Rendering ──────────────────────────────────────────────────

  describe('rendering', () => {
    it('renders nothing when sessionID is empty', () => {
      const { container } = render(<CometChatOngoingCall sessionID="" />);
      expect(container.firstChild).toBeNull();
    });

    it('renders the call container when sessionID is provided', () => {
      render(<CometChatOngoingCall sessionID="session-123" />);
      const dialog = screen.getByRole('dialog');
      expect(dialog).toBeInTheDocument();
    });

    it('has role="dialog" with aria-label', () => {
      render(<CometChatOngoingCall sessionID="session-123" />);
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAttribute('aria-label', 'Ongoing call');
    });

    it('applies custom className', () => {
      render(<CometChatOngoingCall sessionID="session-123" className="my-call" />);
      const dialog = screen.getByRole('dialog');
      expect(dialog.className).toContain('my-call');
    });

    it('wraps the call screen in the restackable ongoing-call overlay, not inline styles', () => {
      render(<CometChatOngoingCall sessionID="session-123" />);
      const wrapper = screen.getByRole('dialog').parentElement!;
      expect(wrapper).toHaveClass('cometchat-call-overlay', 'cometchat-call-overlay--ongoing');
      expect(wrapper.getAttribute('style')).toBeNull();
    });
  });

  // ─── Call session initialization ────────────────────────────────

  describe('call session initialization', () => {
    it('gets logged-in user on mount', async () => {
      render(<CometChatOngoingCall sessionID="session-123" />);

      await waitFor(() => {
        expect(vi.mocked(CometChat.getLoggedinUser)).toHaveBeenCalled();
      });
    });

    it("generates a call token with sessionID and the logged-in user's auth token", async () => {
      render(<CometChatOngoingCall sessionID="session-123" />);

      await waitFor(() => {
        expect(mockGenerateToken).toHaveBeenCalledWith('session-123', 'auth-token-123');
      });
    });

    it('joins the session with the generated token', async () => {
      render(<CometChatOngoingCall sessionID="session-123" />);

      await waitFor(() => {
        expect(mockJoinSession).toHaveBeenCalledWith(
          'call-token-abc',
          expect.anything(),
          expect.anything()
        );
      });
    });

    it('registers event listeners before joining', async () => {
      render(<CometChatOngoingCall sessionID="session-123" />);

      await waitFor(() => {
        expect(mockAddEventListener).toHaveBeenCalledWith('onSessionLeft', expect.any(Function));
        expect(mockAddEventListener).toHaveBeenCalledWith(
          'onLeaveSessionButtonClicked',
          expect.any(Function)
        );
      });
    });

    it('calls onError when getLoggedinUser fails', async () => {
      const onError = vi.fn();
      const error = new Error('Auth failed');
      vi.mocked(CometChat.getLoggedinUser).mockRejectedValue(error);

      render(<CometChatOngoingCall sessionID="session-123" onError={onError} />);

      await waitFor(() => {
        expect(onError).toHaveBeenCalledWith(error);
      });
    });

    it('calls onError when the join fails, on the first try', async () => {
      const onError = vi.fn();
      const error = { name: 'JOIN_FAILED', message: 'no' };
      mockJoinSession.mockResolvedValue({ error });

      render(<CometChatOngoingCall sessionID="session-123" onError={onError} />);

      await waitFor(() => {
        expect(onError).toHaveBeenCalledWith(error);
      });
    });

    it('calls onError when the join throws', async () => {
      const onError = vi.fn();
      const error = new Error('join threw');
      mockJoinSession.mockRejectedValue(error);

      render(<CometChatOngoingCall sessionID="session-123" onError={onError} />);

      await waitFor(() => {
        expect(onError).toHaveBeenCalledWith(error);
      });
    });

    it('calls onError when generateToken fails', async () => {
      const onError = vi.fn();
      const error = new Error('Token generation failed');
      mockGenerateToken.mockRejectedValue(error);

      render(<CometChatOngoingCall sessionID="session-123" onError={onError} />);

      await waitFor(() => {
        expect(onError).toHaveBeenCalledWith(error);
      });
    });
  });

  // ─── A connection lost for good ─────────────────────

  describe('a connection lost for good', () => {
    /** What the Calls SDK reports when it gives up on a connection; on a 1:1 session it reports nothing more. */
    const lostForGood = {
      name: 'connection.otherError',
      message: 'item-not-found',
      recoverable: false,
    };
    const listener = (event: string) =>
      mockAddEventListener.mock.calls.find(([name]) => name === event)?.[1] as
        | ((payload?: unknown) => void)
        | undefined;

    it('ends the call and leaves the session once joined', async () => {
      const onCallEnded = vi.fn();
      render(<CometChatOngoingCall sessionID="session-123" onCallEnded={onCallEnded} />);
      await waitFor(() => {
        expect(mockJoinSession).toHaveBeenCalled();
      });
      // The join has gone through.
      await Promise.resolve();

      listener('onConnectionFailed')?.(lostForGood);
      listener('onConnectionFailed')?.(lostForGood);
      expect(onCallEnded).toHaveBeenCalledTimes(1);
      expect(mockLeaveSession).toHaveBeenCalledTimes(1);
      expect(CometChat.clearActiveCall).toHaveBeenCalled();
    });

    it('keeps the call through a failure the Calls SDK recovers from', async () => {
      const onCallEnded = vi.fn();
      render(<CometChatOngoingCall sessionID="session-123" onCallEnded={onCallEnded} />);
      await waitFor(() => {
        expect(mockJoinSession).toHaveBeenCalled();
      });
      await Promise.resolve();

      listener('onConnectionFailed')?.({ ...lostForGood, recoverable: true });
      expect(onCallEnded).not.toHaveBeenCalled();
      expect(mockLeaveSession).not.toHaveBeenCalled();
    });

    it('leaves a failure before the join to the join', async () => {
      const onCallEnded = vi.fn();
      mockJoinSession.mockImplementation(() => new Promise(() => undefined));
      render(<CometChatOngoingCall sessionID="session-123" onCallEnded={onCallEnded} />);
      await waitFor(() => {
        expect(mockJoinSession).toHaveBeenCalled();
      });

      listener('onConnectionFailed')?.(lostForGood);
      expect(onCallEnded).not.toHaveBeenCalled();
    });
  });

  // ─── Call settings ─────────────────────────────────

  describe('call settings', () => {
    it('passes default SessionSettings object to joinSession', async () => {
      render(<CometChatOngoingCall sessionID="session-123" />);

      await waitFor(() => {
        expect(mockJoinSession).toHaveBeenCalledWith(
          'call-token-abc',
          expect.objectContaining({
            sessionType: 'VIDEO',
            startAudioMuted: false,
            startVideoPaused: false,
          }),
          expect.anything()
        );
      });
    });

    it('sets sessionType to VOICE when isAudioOnly is true', async () => {
      render(<CometChatOngoingCall sessionID="session-123" isAudioOnly={true} />);

      await waitFor(() => {
        expect(mockJoinSession).toHaveBeenCalledWith(
          'call-token-abc',
          expect.objectContaining({
            sessionType: 'VOICE',
          }),
          expect.anything()
        );
      });
    });

    it('uses custom callSettings when provided, over the defaults', async () => {
      const customSettings = { sessionType: 'VOICE' as const, layout: 'TILE' as const };
      render(<CometChatOngoingCall sessionID="session-123" callSettings={customSettings} />);

      await waitFor(() => {
        expect(mockJoinSession).toHaveBeenCalledWith(
          'call-token-abc',
          expect.objectContaining({ ...customSettings, startAudioMuted: false }),
          expect.anything()
        );
      });
    });
  });

  // ─── Calls SDK not available ───────────────────────────────────

  describe('Calls SDK not available', () => {
    it('calls onError when CometChatUIKitCalls is null', async () => {
      const onError = vi.fn();
      mockGenerateToken.mockRejectedValue(new Error('SDK not available'));

      render(<CometChatOngoingCall sessionID="session-123" onError={onError} />);

      await waitFor(() => {
        expect(onError).toHaveBeenCalled();
      });
    });
  });

  // ─── displayName ───────────────────────────────────────────────

  it('has correct displayName', () => {
    expect(CometChatOngoingCall.displayName).toBe('CometChatOngoingCall');
  });

  describe('layoutDirection', () => {
    it('writes dir on the root element when layoutDirection is set', () => {
      covers('CometChatOngoingCall.layoutDirection', 'ltr', 'rtl');
      const { unmount } = render(<CometChatOngoingCall sessionID="session-123" layoutDirection="ltr" />);
      expect(document.querySelector('.cometchat-call-overlay--ongoing')).toHaveAttribute('dir', 'ltr');
      unmount();

      render(<CometChatOngoingCall sessionID="session-123" layoutDirection="rtl" />);
      const overlay = document.querySelector('.cometchat-call-overlay--ongoing');
      expect(overlay).toHaveAttribute('dir', 'rtl');
    });

    it('writes no dir when layoutDirection is not set', () => {
      covers('CometChatOngoingCall.layoutDirection', 'default');
      render(<CometChatOngoingCall sessionID="session-123" />);
      const overlay = document.querySelector('.cometchat-call-overlay--ongoing');
      expect(overlay).toBeInTheDocument();
      expect(overlay).not.toHaveAttribute('dir');
    });
  });
});
