import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { CometChatActionSheet } from '../CometChatActionSheet';
import type { CometChatActionSheetItemData } from '../CometChatActionSheet.types';
import { MIRROR_ICON_CLASS } from '../../../../utils/mirroredIcons';
import videocamIcon from '../../../../assets/videocam.svg';
import photoIcon from '../../../../assets/photo.svg';

/** Helper: wraps Item inside Root so context is available. */
function renderItem(
  item: CometChatActionSheetItemData,
  opts: { layoutMode?: 'list' | 'grid'; className?: string } = {}
) {
  return render(
    <CometChatActionSheet.Root isOpen={true} onClose={vi.fn()} layoutMode={opts.layoutMode}>
      <CometChatActionSheet.Layout mode={opts.layoutMode}>
        <CometChatActionSheet.Item item={item} className={opts.className} />
      </CometChatActionSheet.Layout>
    </CometChatActionSheet.Root>
  );
}

describe('CometChatActionSheetItem', () => {
  it('renders item title and icon', () => {
    renderItem({
      id: '1',
      title: 'Photo',
      icon: <svg data-testid="icon" />,
      onClick: vi.fn(),
    });
    expect(screen.getByText('Photo')).toBeInTheDocument();
    expect(screen.getByTestId('icon')).toBeInTheDocument();
  });

  it('renders subtitle when provided', () => {
    renderItem({
      id: '1',
      title: 'Photo',
      subtitle: 'Take a photo',
      onClick: vi.fn(),
    });
    expect(screen.getByText('Take a photo')).toBeInTheDocument();
  });

  it('calls item.onClick when clicked', () => {
    const onClick = vi.fn();
    renderItem({ id: '1', title: 'Photo', onClick });
    fireEvent.click(screen.getByRole('button', { name: /photo/i }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('does not call onClick when disabled is true', () => {
    const onClick = vi.fn();
    renderItem({ id: '1', title: 'Photo', onClick, disabled: true });
    fireEvent.click(screen.getByRole('button', { name: /photo/i }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('applies aria-disabled="true" when disabled', () => {
    renderItem({ id: '1', title: 'Photo', onClick: vi.fn(), disabled: true });
    expect(screen.getByRole('button', { name: /photo/i })).toHaveAttribute('aria-disabled', 'true');
  });

  it('renders as a <button> element', () => {
    renderItem({ id: '1', title: 'Photo', onClick: vi.fn() });
    const btn = screen.getByRole('button', { name: /photo/i });
    expect(btn.tagName).toBe('BUTTON');
  });

  it('applies custom className', () => {
    renderItem({ id: '1', title: 'Photo', onClick: vi.fn() }, { className: 'extra' });
    const btn = screen.getByRole('button', { name: /photo/i });
    expect(btn.className).toContain('extra');
  });

  // RTL (RE2.1): the kit's directional icons mirror wherever they are shown. An item's icon is a
  // node, so the sheet mirrors its box when the node draws one of the kit's directional icon URLs
  // (the videocam of "Attach Video") and doesn't mirror itself.
  describe('mirroring the icon in RTL', () => {
    const iconBox = (title: string) =>
      screen.getByRole('button', { name: title }).querySelector('.cometchat-action-sheet__item-icon');

    function ActionIcon({ src }: { src: string }) {
      return <img src={src} alt="" width={24} height={24} />;
    }

    it("mirrors the kit's videocam drawn by an <img>", () => {
      renderItem({ id: 'v', title: 'Attach Video', icon: <img src={videocamIcon} alt="" />, onClick: vi.fn() });
      expect(iconBox('Attach Video')).toHaveClass(MIRROR_ICON_CLASS);
    });

    it('mirrors it from a component that takes the src too', () => {
      renderItem({ id: 'v', title: 'Attach Video', icon: <ActionIcon src={videocamIcon} />, onClick: vi.fn() });
      expect(iconBox('Attach Video')).toHaveClass(MIRROR_ICON_CLASS);
    });

    it('leaves an icon that is not directional, or not the kit’s, as drawn', () => {
      renderItem({ id: 'p', title: 'Attach Image', icon: <img src={photoIcon} alt="" />, onClick: vi.fn() });
      expect(iconBox('Attach Image')).not.toHaveClass(MIRROR_ICON_CLASS);
    });

    it("leaves an app's own icon and a non-image node as drawn", () => {
      renderItem({ id: 'a', title: 'Mine', icon: <img src="https://example.com/videocam.svg" alt="" />, onClick: vi.fn() });
      expect(iconBox('Mine')).not.toHaveClass(MIRROR_ICON_CLASS);
    });

    it('does not flip back an icon that already mirrors itself', () => {
      renderItem({
        id: 'v',
        title: 'Attach Video',
        icon: <img src={videocamIcon} alt="" className={`my-icon ${MIRROR_ICON_CLASS}`} />,
        onClick: vi.fn(),
      });
      expect(iconBox('Attach Video')).not.toHaveClass(MIRROR_ICON_CLASS);
      expect(iconBox('Attach Video')?.querySelector('img')).toHaveClass(MIRROR_ICON_CLASS);
    });
  });
});
