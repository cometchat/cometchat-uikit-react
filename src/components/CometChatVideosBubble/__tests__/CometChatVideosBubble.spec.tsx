import { render, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatVideosBubble } from '../CometChatVideosBubble';
import { buildUser } from '../../../testing/mock-builders';
import { LocaleContext } from '../../../context/locale/LocaleContext';
import { arabicLocaleContext } from '../../../testing/locale';

// These tests exercise valid videos (layout, thumbnails, captions). The real
// probe never resolves in jsdom, so force a 'valid' result — the thumbnail and
// duration now render only once the media is confirmed to be a video. Invalid
// behaviour is covered in CometChatVideosBubble.unsupported.spec.tsx.
vi.mock('../../../hooks/useVideoMeta', () => ({
  useVideoMeta: () => ({ duration: null, status: 'valid' }),
}));

// The tile preloads the thumbnail via `new Image()` and only renders it after
// onload — which never fires in jsdom. Stub Image so onload fires synchronously.
beforeEach(() => {
  vi.stubGlobal(
    'Image',
    class MockImage {
      onload: (() => void) | null = null;
      private _src = '';
      get src() {
        return this._src;
      }
      set src(value: string) {
        this._src = value;
        if (value) this.onload?.();
      }
    }
  );
});

// --- Message builders ---

function buildVideoMessage(
  options: {
    urls?: string[];
    caption?: string;
    senderName?: string;
    metadata?: Record<string, unknown>;
  } = {}
): CometChat.MediaMessage {
  const urls = options.urls ?? ['https://example.com/video.mp4'];
  const caption = options.caption ?? '';
  const attachments = urls.map(url => ({
    url,
    getUrl: () => url,
    getSize: () => 1024000,
  }));

  return {
    getId: () => 1,
    getType: () => 'video',
    getCategory: () => 'message',
    getSender: () =>
      buildUser({
        name: options.senderName ?? 'Test User',
        avatar: '',
      }) as unknown as CometChat.User,
    getSentAt: () => Math.floor(Date.now() / 1000),
    getDeliveredAt: () => 0,
    getReadAt: () => 0,
    getEditedAt: () => 0,
    getDeletedAt: () => 0,
    getReplyCount: () => 0,
    getMuid: () => 'muid-1',
    getCaption: () => caption,
    getData: () => ({ text: caption }),
    getAttachments: () => attachments,
    getMentionedUsers: () => [],
    getMetadata: () => options.metadata ?? {},
    getReactions: () => [],
  } as unknown as CometChat.MediaMessage;
}

describe('CometChatVideosBubble', () => {
  // --- Thumbnail present vs fallback (black square + play) ---
  // Thumbnails come from the `@injected` thumbnail-generation metadata (see the
  // metadata test below), not from the attachment — the SDK Attachment has no
  // thumbnail field.

  it('renders play icon over black tile when thumbnail is absent', () => {
    const { container } = render(
      <CometChatVideosBubble
        message={buildVideoMessage({ urls: ['https://example.com/video.mp4'] })}
        alignment="right"
      />
    );
    // No thumbnail image
    expect(container.querySelector('.cometchat-videos-bubble__thumbnail')).toBeNull();
    // Play icon is present
    expect(container.querySelector('.cometchat-videos-bubble__play-icon')).toBeTruthy();
    // Tile has dark background (the default CSS class)
    const tile = container.querySelector('.cometchat-videos-bubble__tile');
    expect(tile).toBeTruthy();
  });

  it('falls back to the top-level thumbnail-generation thumbnail for the first video', () => {
    // No per-attachment `attachments[]` array — the legacy top-level `url_medium`
    // applies to the first video only.
    const { container } = render(
      <CometChatVideosBubble
        message={buildVideoMessage({
          urls: ['https://example.com/video.mp4'],
          metadata: {
            '@injected': {
              extensions: {
                'thumbnail-generation': {
                  url_medium: 'https://example.com/generated-thumb.jpg',
                },
              },
            },
          },
        })}
        alignment="right"
      />
    );
    const thumb = container.querySelector('.cometchat-videos-bubble__thumbnail');
    expect(thumb).toBeTruthy();
    expect(thumb?.getAttribute('src')).toBe('https://example.com/generated-thumb.jpg');
  });

  it('renders a per-video thumbnail from thumbnail-generation attachments[]', () => {
    const { container } = render(
      <CometChatVideosBubble
        message={buildVideoMessage({
          urls: ['https://example.com/v0.mp4', 'https://example.com/v1.mp4'],
          metadata: {
            '@injected': {
              extensions: {
                'thumbnail-generation': {
                  attachments: [
                    { data: { thumbnails: { url_medium: 'https://example.com/thumb0.jpg' } } },
                    { data: { thumbnails: { url_medium: 'https://example.com/thumb1.jpg' } } },
                  ],
                  // Top-level should be ignored when a per-attachment thumbnail exists.
                  url_medium: 'https://example.com/top-level.jpg',
                },
              },
            },
          },
        })}
        alignment="right"
      />
    );
    const thumbs = container.querySelectorAll('.cometchat-videos-bubble__thumbnail');
    expect(thumbs).toHaveLength(2);
    expect(thumbs[0]?.getAttribute('src')).toBe('https://example.com/thumb0.jpg');
    expect(thumbs[1]?.getAttribute('src')).toBe('https://example.com/thumb1.jpg');
  });

  it('uses the top-level thumbnail as fallback only for the first video that lacks one', () => {
    const { container } = render(
      <CometChatVideosBubble
        message={buildVideoMessage({
          urls: ['https://example.com/v0.mp4', 'https://example.com/v1.mp4'],
          metadata: {
            '@injected': {
              extensions: {
                'thumbnail-generation': {
                  attachments: [
                    { data: { thumbnails: {} } }, // first video: no per-attachment thumbnail
                    { data: { thumbnails: { url_medium: 'https://example.com/thumb1.jpg' } } },
                  ],
                  url_medium: 'https://example.com/top-level.jpg',
                },
              },
            },
          },
        })}
        alignment="right"
      />
    );
    const thumbs = container.querySelectorAll('.cometchat-videos-bubble__thumbnail');
    expect(thumbs[0]?.getAttribute('src')).toBe('https://example.com/top-level.jpg');
    expect(thumbs[1]?.getAttribute('src')).toBe('https://example.com/thumb1.jpg');
  });

  // --- Layout counts ---

  it('renders single layout for 1 video', () => {
    const { container } = render(
      <CometChatVideosBubble
        message={buildVideoMessage({ urls: ['https://example.com/v1.mp4'] })}
        alignment="right"
      />
    );
    expect(container.querySelector('.cometchat-videos-bubble')).toHaveClass('cometchat-videos-bubble--single');
    expect(container.querySelector('.cometchat-videos-bubble__grid')).toBeNull();
    expect(container.querySelectorAll('.cometchat-videos-bubble__tile')).toHaveLength(1);
  });

  it('renders side-by-side grid for 2 videos', () => {
    const urls = ['https://example.com/v1.mp4', 'https://example.com/v2.mp4'];
    const { container } = render(
      <CometChatVideosBubble message={buildVideoMessage({ urls })} alignment="right" />
    );
    expect(container.querySelector('[class*="grid--two-col"]')).toBeTruthy();
    expect(container.querySelectorAll('.cometchat-videos-bubble__tile')).toHaveLength(2);
  });

  it('renders 3 videos in grid', () => {
    const urls = Array.from({ length: 3 }, (_, i) => `https://example.com/v${String(i)}.mp4`);
    const { container } = render(
      <CometChatVideosBubble message={buildVideoMessage({ urls })} alignment="right" />
    );
    const grid = container.querySelector('.cometchat-videos-bubble__grid');
    expect(grid).toHaveClass('cometchat-videos-bubble__grid--three');
    expect(grid?.querySelectorAll('.cometchat-videos-bubble__tile')).toHaveLength(3);
  });

  it('renders 4 videos in 2x2 grid', () => {
    const urls = Array.from({ length: 4 }, (_, i) => `https://example.com/v${String(i)}.mp4`);
    const { container } = render(
      <CometChatVideosBubble message={buildVideoMessage({ urls })} alignment="right" />
    );
    const grid = container.querySelector('.cometchat-videos-bubble__grid');
    expect(grid).toHaveClass('cometchat-videos-bubble__grid--2x2');
    expect(grid?.querySelectorAll('.cometchat-videos-bubble__tile')).toHaveLength(4);
    expect(container.querySelector('.cometchat-videos-bubble__overflow-tile')).toBeNull();
  });

  it('renders overflow indicator for 5+ videos', () => {
    const urls = Array.from({ length: 6 }, (_, i) => `https://example.com/v${String(i)}.mp4`);
    const { container } = render(
      <CometChatVideosBubble message={buildVideoMessage({ urls })} alignment="right" />
    );
    expect(container.querySelector('.cometchat-videos-bubble__overflow-tile')).toBeTruthy();
    expect(
      container.querySelector('.cometchat-videos-bubble__overflow-text')?.textContent
    ).toContain('+2');
  });

  // RTL: "+2" read "2+" in a right-to-left layout; the count is left to right.
  it('keeps the plus of the overflow count in front in a right-to-left layout', () => {
    const urls = Array.from({ length: 6 }, (_, i) => `https://example.com/v${String(i)}.mp4`);
    const { container } = render(
      <CometChatVideosBubble
        message={buildVideoMessage({ urls })}
        alignment="right"
        layoutDirection="rtl"
      />
    );
    expect(container.querySelector('.cometchat-videos-bubble__overflow-text')).toHaveAttribute(
      'dir',
      'ltr'
    );
  });

  // RTL QA: counts stayed in Latin digits in the Arabic UI.
  it("writes the overflow count in the UI language's digits", () => {
    const urls = Array.from({ length: 6 }, (_, i) => `https://example.com/v${String(i)}.mp4`);
    const { container } = render(
      <LocaleContext.Provider value={arabicLocaleContext}>
        <CometChatVideosBubble message={buildVideoMessage({ urls })} alignment="right" />
      </LocaleContext.Provider>
    );
    expect(container.querySelector('.cometchat-videos-bubble__overflow-text')).toHaveTextContent('+٢');
  });

  // --- Full-screen viewer date ---

  async function viewerDate(
    locale: typeof arabicLocaleContext,
    sentAt = Date.UTC(2026, 10, 18, 14, 12, 6) / 1000
  ) {
    const message = Object.assign(buildVideoMessage(), { getSentAt: () => sentAt });
    const { container } = render(
      <LocaleContext.Provider value={locale}>
        <CometChatVideosBubble message={message} alignment="right" />
      </LocaleContext.Provider>
    );
    fireEvent.click(container.querySelector('.cometchat-videos-bubble__tile')!);
    return waitFor(() => {
      const el = document.querySelector('.cometchat-fullscreen-viewer__sender-date');
      expect(el).not.toBeNull();
      return el!.textContent ?? '';
    });
  }

  // RTL QA: the viewer showed "11/18/2026, 2:12:06 PM" (the browser's locale) in the Arabic UI.
  it("dates the full-screen viewer in the kit's locale, not the browser's", async () => {
    const date = await viewerDate(arabicLocaleContext);
    // Like the kit's other dates, with the month's name ("١٨ نوفمبر ٢٠٢٦، …").
    expect(date).toContain('نوفمبر');
    expect(date).toContain('،');
    expect(date).not.toMatch(/[0-9/,]/);
  });

  it("dates the full-screen viewer in the kit's timezone, not the browser's", async () => {
    const date = await viewerDate({
      ...arabicLocaleContext,
      getLocalizedString: (key: string) => key,
      language: 'en-us',
      dateLocaleLanguage: 'en-US',
      timezone: 'Asia/Kolkata',
    });
    // 14:12 UTC is 19:42 in India; month name, no seconds.
    expect(date).toMatch(/^Nov 18, 2026, 7:42\sPM$/);
  });

  // --- Caption ---

  it('renders caption when present', () => {
    const { container } = render(
      <CometChatVideosBubble
        message={buildVideoMessage({ caption: 'Check this out' })}
        alignment="right"
      />
    );
    expect(container.querySelector('.cometchat-videos-bubble__caption')).toHaveTextContent(
      'Check this out'
    );
  });

  it('does not render caption when absent', () => {
    const { container } = render(
      <CometChatVideosBubble message={buildVideoMessage()} alignment="right" />
    );
    expect(container.querySelector('.cometchat-videos-bubble__caption')).toBeNull();
  });

  // --- Fullscreen open ---

  it('opens fullscreen viewer on tile click', () => {
    const onVideoClicked = vi.fn();
    const { container } = render(
      <CometChatVideosBubble
        message={buildVideoMessage()}
        alignment="right"
        onVideoClicked={onVideoClicked}
      />
    );
    const tile = container.querySelector('.cometchat-videos-bubble__tile');
    expect(tile).toBeTruthy();
    fireEvent.click(tile!);
    expect(onVideoClicked).toHaveBeenCalledTimes(1);
  });

  it('opens fullscreen on Enter key press', () => {
    const onVideoClicked = vi.fn();
    const { container } = render(
      <CometChatVideosBubble
        message={buildVideoMessage()}
        alignment="right"
        onVideoClicked={onVideoClicked}
      />
    );
    const tile = container.querySelector('.cometchat-videos-bubble__tile');
    fireEvent.keyDown(tile!, { key: 'Enter' });
    expect(onVideoClicked).toHaveBeenCalled();
  });

  // --- Accessibility ---

  it('tiles have role="button" and tabindex', () => {
    const { container } = render(
      <CometChatVideosBubble message={buildVideoMessage()} alignment="right" />
    );
    const tile = container.querySelector('.cometchat-videos-bubble__tile');
    expect(tile?.getAttribute('role')).toBe('button');
    expect(tile?.getAttribute('tabindex')).toBe('0');
  });

  // --- Uploading tile ---

  it('renders a non-focusable uploading tile while a sent video has no url yet', () => {
    // An optimistic message carries the local File in metadata and no
    // attachments, which yields a single attachment without a url.
    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' });
    const { container } = render(
      <CometChatVideosBubble
        message={buildVideoMessage({ urls: [], metadata: { file } })}
        alignment="right"
      />
    );
    const tile = container.querySelector('.cometchat-videos-bubble__tile');
    expect(tile).toHaveAttribute('role', 'button');
    expect(tile).toHaveAttribute('tabindex', '-1');
    expect(tile).toHaveAttribute('aria-label', 'Uploading video...');
    expect(container.querySelector('.cometchat-videos-bubble__placeholder')).toBeInTheDocument();
  });
});
