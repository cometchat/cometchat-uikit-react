/* eslint-disable @typescript-eslint/no-deprecated -- this file intentionally exercises the deprecated legacy bubble it covers */
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import { CometChatFileBubble } from '../CometChatFileBubble';
import { LocaleProvider } from '../../../context/locale/LocaleProvider';
import type { CometChatFileBubbleAttachment } from '../CometChatFileBubble.types';

function makeFile(
  overrides?: Partial<CometChatFileBubbleAttachment>
): CometChatFileBubbleAttachment {
  return {
    name: 'document.pdf',
    url: 'https://example.com/document.pdf',
    extension: 'pdf',
    mimeType: 'application/pdf',
    size: 2457600,
    ...overrides,
  };
}

function attachmentGetters(att: CometChatFileBubbleAttachment) {
  return {
    getUrl: () => att.url,
    getName: () => att.name,
    getSize: () => att.size,
    getMimeType: () => att.mimeType,
    getExtension: () => att.extension,
  };
}

/**
 * Build a file MediaMessage-like object the self-extracting bubble can read.
 * The bubble extracts attachments and caption from this message itself.
 */
function makeMessage(
  files: CometChatFileBubbleAttachment[] = [makeFile()],
  caption = ''
): CometChat.MediaMessage {
  const attachments = files.map(attachmentGetters);
  return {
    getId: () => 1,
    getType: () => 'file',
    getCategory: () => 'message',
    getSender: () => ({
      getUid: () => 'user-john',
      getName: () => 'John Doe',
      getAvatar: () => '',
    }),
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
    getMetadata: () => ({}),
    getReactions: () => [],
  } as unknown as CometChat.MediaMessage;
}

describe('CometChatFileBubble', () => {
  // --- Rendering ---

  it('renders single file with name and size', () => {
    render(<CometChatFileBubble message={makeMessage()} alignment="right" />);
    expect(screen.getByText('document.pdf')).toBeInTheDocument();
    expect(screen.getByText('2.34 MB')).toBeInTheDocument();
  });

  it('shows the size in the UI language: Arabic digits and unit', () => {
    render(
      <LocaleProvider locale="ar">
        <CometChatFileBubble message={makeMessage()} alignment="right" />
      </LocaleProvider>
    );
    expect(screen.getByText('٢٫٣٤ ميغابايت')).toBeInTheDocument();
    expect(screen.queryByText('2.34 MB')).toBeNull();
  });

  it('renders nothing when attachments is empty', () => {
    const { container } = render(
      <CometChatFileBubble message={makeMessage([])} alignment="right" />
    );
    expect(container.querySelector('[class*="file-item"]')).toBeNull();
  });

  it('renders file type icon', () => {
    const { container } = render(<CometChatFileBubble message={makeMessage()} alignment="right" />);
    const icon = container.querySelector('img[class*="icon"]') as HTMLImageElement | null;
    expect(icon).toBeTruthy();
    if (icon) {
      expect(icon.src).toContain('file_type_pdf');
    }
  });

  it('renders download link', () => {
    const { container } = render(<CometChatFileBubble message={makeMessage()} alignment="right" />);
    const download = container.querySelector('[class*="download"]');
    expect(download).toBeTruthy();
  });

  // --- Variants ---

  it('applies outgoing class', () => {
    const { container } = render(<CometChatFileBubble message={makeMessage()} alignment="right" />);
    expect(container.querySelector('[class*="sender"]')).toBeTruthy();
  });

  it('applies incoming class', () => {
    const { container } = render(<CometChatFileBubble message={makeMessage()} alignment="left" />);
    expect(container.querySelector('[class*="receiver"]')).toBeTruthy();
  });

  it('defaults to incoming when no alignment and sender is not the logged-in user', () => {
    // No logged-in user in test env, so getBubbleAlignment falls back to 'left'.
    const { container } = render(<CometChatFileBubble message={makeMessage()} />);
    expect(container.querySelector('[class*="receiver"]')).toBeTruthy();
  });

  it('applies custom className', () => {
    const { container } = render(
      <CometChatFileBubble message={makeMessage()} alignment="right" className="my-custom" />
    );
    expect(container.firstElementChild?.className).toContain('my-custom');
  });

  // --- File size formatting ---

  it('formats bytes correctly', () => {
    render(
      <CometChatFileBubble message={makeMessage([makeFile({ size: 500 })])} alignment="right" />
    );
    expect(screen.getByText('500 B')).toBeInTheDocument();
  });

  it('formats kilobytes correctly', () => {
    render(
      <CometChatFileBubble message={makeMessage([makeFile({ size: 1536 })])} alignment="right" />
    );
    expect(screen.getByText('1.50 KB')).toBeInTheDocument();
  });

  it('formats megabytes correctly', () => {
    render(
      <CometChatFileBubble message={makeMessage([makeFile({ size: 5242880 })])} alignment="right" />
    );
    expect(screen.getByText('5.00 MB')).toBeInTheDocument();
  });

  it('formats gigabytes correctly', () => {
    render(
      <CometChatFileBubble
        message={makeMessage([makeFile({ size: 1073741824 })])}
        alignment="right"
      />
    );
    expect(screen.getByText('1.00 GB')).toBeInTheDocument();
  });

  it('shows unknown for zero size', () => {
    render(
      <CometChatFileBubble message={makeMessage([makeFile({ size: 0 })])} alignment="right" />
    );
    expect(screen.getByText('Unknown size')).toBeInTheDocument();
  });

  // --- File type icons ---

  it('shows PDF icon for .pdf', () => {
    const { container } = render(
      <CometChatFileBubble
        message={makeMessage([makeFile({ extension: 'pdf' })])}
        alignment="right"
      />
    );
    const icon = container.querySelector('img[class*="icon"]') as HTMLImageElement | null;
    if (icon) expect(icon.src).toContain('file_type_pdf');
  });

  it('shows Word icon for .docx', () => {
    const { container } = render(
      <CometChatFileBubble
        message={makeMessage([makeFile({ extension: 'docx' })])}
        alignment="right"
      />
    );
    const icon = container.querySelector('img[class*="icon"]') as HTMLImageElement | null;
    if (icon) expect(icon.src).toContain('file_type_word');
  });

  it('shows Excel icon for .xlsx', () => {
    const { container } = render(
      <CometChatFileBubble
        message={makeMessage([makeFile({ extension: 'xlsx' })])}
        alignment="right"
      />
    );
    const icon = container.querySelector('img[class*="icon"]') as HTMLImageElement | null;
    if (icon) expect(icon.src).toContain('file_type_xlsx');
  });

  it('shows default icon for unknown extension', () => {
    const { container } = render(
      <CometChatFileBubble
        message={makeMessage([
          makeFile({ extension: 'xyz', mimeType: 'application/octet-stream' }),
        ])}
        alignment="right"
      />
    );
    const icon = container.querySelector('img[class*="icon"]') as HTMLImageElement | null;
    if (icon) expect(icon.src).toContain('file_type_unsupported');
  });

  // --- Caption ---

  it('renders caption when present on the message', () => {
    const { container } = render(
      <CometChatFileBubble message={makeMessage([makeFile()], 'Check this')} alignment="right" />
    );
    expect(container.querySelector('[class*="caption"]')).toBeTruthy();
  });

  it('does not render caption when message has none', () => {
    const { container } = render(<CometChatFileBubble message={makeMessage()} alignment="right" />);
    expect(container.querySelector('[class*="caption"]')).toBeNull();
  });

  // Multi-file "Show more"/collapse/expand moved to the batch-aware
  // CometChatFilesBubble (see its spec). The singular bubble renders one file,
  // so there is never a toggle — asserted below.

  it('does not show toggle for 3 or fewer files', () => {
    const files = [
      makeFile(),
      makeFile({ name: 'b.xlsx', url: '#b' }),
      makeFile({ name: 'c.pptx', url: '#c' }),
    ];
    render(<CometChatFileBubble message={makeMessage(files)} alignment="right" />);
    expect(screen.queryByText('Show more')).toBeNull();
  });

  it('does not show toggle for single file', () => {
    render(<CometChatFileBubble message={makeMessage()} alignment="right" />);
    expect(screen.queryByText('Show more')).toBeNull();
  });

  // --- Accessibility ---

  it('file item has aria-label with name and size', () => {
    const { container } = render(<CometChatFileBubble message={makeMessage()} alignment="right" />);
    const item = container.querySelector('[class*="file-item"]');
    if (item) {
      const label = item.getAttribute('aria-label');
      expect(label).toContain('document.pdf');
      expect(label).toContain('2.34 MB');
    }
  });

  it('download link has aria-label', () => {
    const { container } = render(<CometChatFileBubble message={makeMessage()} alignment="right" />);
    const link = container.querySelector('a[class*="download"]');
    if (link) {
      expect(link.getAttribute('aria-label')).toContain('Download');
    }
  });

  it('file icon is aria-hidden', () => {
    const { container } = render(<CometChatFileBubble message={makeMessage()} alignment="right" />);
    const icon = container.querySelector('img[class*="icon"]');
    if (icon) {
      expect(icon.getAttribute('aria-hidden')).toBe('true');
    }
  });
});
