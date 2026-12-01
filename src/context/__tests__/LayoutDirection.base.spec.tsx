/**
 * Layout direction for base components and the overlays kit components open (RTL plan, RE1.3).
 *
 * Base components have no direction setting of their own: inside a kit component they follow it,
 * on their own they follow the global setting, and with the global setting at 'auto' they write
 * nothing (today's behaviour). Overlays are portalled out of the opener's DOM, so they cannot
 * inherit `dir` from it; they carry the opener's direction through React context instead
 * (DevEx doc §6, QA rows 26–30).
 */
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import React from 'react';
import {
  CometChatLayoutDirectionProvider,
  CometChatLayoutDirectionScope,
  useCometChatLayoutDirection,
} from '../LayoutDirectionContext';
import { setGlobalLayoutDirection } from '../../utils/layoutDirection';
import type { CometChatTextDirection } from '../../utils/layoutDirection';
import { CometChatAvatar } from '../../components/base/CometChatAvatar/CometChatAvatar';
import { CometChatButton } from '../../components/base/CometChatButton/CometChatButton';
import { CometChatActionSheet } from '../../components/base/CometChatActionSheet/CometChatActionSheet';
import { CometChatConfirmDialog } from '../../components/base/CometChatConfirmDialog/CometChatConfirmDialog';
import { CometChatTooltip } from '../../components/base/CometChatTooltip/CometChatTooltip';
import { CometChatActionBubble } from '../../components/base/CometChatActionBubble/CometChatActionBubble';

/** Stand-in for a public kit component (the pattern every one of them follows). */
function KitComponent({
  testId,
  layoutDirection,
  children,
}: {
  testId: string;
  layoutDirection?: CometChatTextDirection;
  children?: React.ReactNode;
}) {
  const dir = useCometChatLayoutDirection(layoutDirection);
  return (
    <CometChatLayoutDirectionScope direction={dir}>
      <div data-testid={testId} dir={dir}>
        {children}
      </div>
    </CometChatLayoutDirectionScope>
  );
}

const avatar = (container: HTMLElement) => container.querySelector('.cometchat-avatar');

/** The direction an element gets from the DOM: its own `dir`, else the nearest ancestor's. */
const effectiveDir = (el: Element | null) => el?.closest('[dir]')?.getAttribute('dir') ?? null;

describe('base components', () => {
  afterEach(() => setGlobalLayoutDirection('auto'));

  it("write no dir with global 'auto' and nothing set (QA row 32)", () => {
    const { container } = render(
      <KitComponent testId="c">
        <CometChatAvatar name="Ana" />
        <CometChatButton text="Send" />
      </KitComponent>
    );
    expect(screen.getByTestId('c')).not.toHaveAttribute('dir');
    expect(avatar(container)).not.toHaveAttribute('dir');
    expect(screen.getByRole('button', { name: 'Send' })).not.toHaveAttribute('dir');
  });

  it('follow the global setting when used on their own (QA row 26)', () => {
    setGlobalLayoutDirection('rtl');
    const { container } = render(
      <>
        <CometChatAvatar name="Ana" />
        <CometChatButton text="Send" />
      </>
    );
    expect(avatar(container)).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('button', { name: 'Send' })).toHaveAttribute('dir', 'rtl');
  });

  it('follow the <CometChatProvider layoutDirection> global setting too', () => {
    const { container } = render(
      <CometChatLayoutDirectionProvider layoutDirection="rtl">
        <CometChatAvatar name="Ana" />
      </CometChatLayoutDirectionProvider>
    );
    expect(avatar(container)).toHaveAttribute('dir', 'rtl');
  });

  it('follow the component they sit in, over the global setting (QA row 27)', () => {
    setGlobalLayoutDirection('rtl');
    render(
      <>
        <KitComponent testId="overridden" layoutDirection="ltr">
          <CometChatAvatar name="Inside" />
        </KitComponent>
        <KitComponent testId="other">
          <CometChatAvatar name="Outside" />
        </KitComponent>
      </>
    );
    const inside = screen.getByTestId('overridden').querySelector('.cometchat-avatar');
    const outside = screen.getByTestId('other').querySelector('.cometchat-avatar');
    // In place, a base component writes nothing: it takes the direction from the component's root.
    expect(inside).not.toHaveAttribute('dir');
    expect(effectiveDir(inside)).toBe('ltr');
    expect(effectiveDir(outside)).toBe('rtl');
  });

  it('do not undo an element in between that sets its own dir (an LTR player, an app wrapper)', () => {
    setGlobalLayoutDirection('rtl');
    render(
      <KitComponent testId="c">
        <div data-testid="player" dir="ltr">
          <CometChatButton text="Download" />
        </div>
      </KitComponent>
    );
    const button = screen.getByRole('button', { name: 'Download' });
    expect(button).not.toHaveAttribute('dir');
    expect(effectiveDir(button)).toBe('ltr');
  });

  it('a component whose root is a base component passes its direction to it as dir', () => {
    render(<CometChatActionBubble messageText="Ana joined" dir="rtl" />);
    expect(screen.getByRole('status')).toHaveAttribute('dir', 'rtl');
  });

  it("follow an overridden component in an RTL app with global 'auto' (QA row 28)", () => {
    render(
      <div dir="rtl">
        <KitComponent testId="overridden" layoutDirection="ltr">
          <CometChatAvatar name="Inside" />
        </KitComponent>
        <KitComponent testId="other">
          <CometChatAvatar name="Outside" />
        </KitComponent>
      </div>
    );
    expect(effectiveDir(screen.getByTestId('overridden').querySelector('.cometchat-avatar'))).toBe(
      'ltr'
    );
    // Not overridden: writes nothing and follows the app's own dir.
    expect(screen.getByTestId('other').querySelector('.cometchat-avatar')).not.toHaveAttribute(
      'dir'
    );
  });

  it('let a caller-supplied dir on a native-element base component win', () => {
    setGlobalLayoutDirection('rtl');
    render(<CometChatButton dir="ltr" text="Send" />);
    expect(screen.getByRole('button', { name: 'Send' })).toHaveAttribute('dir', 'ltr');
  });
});

describe('overlays opened from a component (QA row 30)', () => {
  afterEach(() => setGlobalLayoutDirection('auto'));

  it("an action sheet portals out of the opener but keeps the opener's direction", () => {
    render(
      <KitComponent testId="opener" layoutDirection="rtl">
        <CometChatActionSheet.Root isOpen onClose={() => {}}>
          <span>Sheet content</span>
        </CometChatActionSheet.Root>
      </KitComponent>
    );
    const sheet = screen.getByRole('dialog');
    // Portalled: not inside the opener, so it cannot inherit dir from the DOM.
    expect(screen.getByTestId('opener')).not.toContainElement(sheet);
    expect(sheet).toHaveAttribute('dir', 'rtl');
  });

  it('a confirm dialog follows an opener set to ltr inside a global rtl', () => {
    setGlobalLayoutDirection('rtl');
    render(
      <KitComponent testId="opener" layoutDirection="ltr">
        <CometChatConfirmDialog.Root isOpen onClose={() => {}}>
          <span>Confirm content</span>
        </CometChatConfirmDialog.Root>
      </KitComponent>
    );
    const backdrop = document.querySelector('.cometchat-confirm-dialog__backdrop');
    expect(screen.getByTestId('opener')).not.toContainElement(backdrop as HTMLElement);
    expect(backdrop).toHaveAttribute('dir', 'ltr');
  });

  it("a tooltip portals to the body with the opener's direction", () => {
    function Opener() {
      const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
      return (
        <KitComponent testId="opener" layoutDirection="rtl">
          <button ref={setAnchor}>Anchor</button>
          {anchor && (
            <CometChatTooltip anchorEl={anchor} role="tooltip">
              Tip
            </CometChatTooltip>
          )}
        </KitComponent>
      );
    }
    render(<Opener />);
    const tip = screen.getByRole('tooltip');
    expect(screen.getByTestId('opener')).not.toContainElement(tip);
    expect(tip).toHaveAttribute('dir', 'rtl');
  });

  it("an overlay opened with nothing set writes no dir (global 'auto')", () => {
    render(
      <KitComponent testId="opener">
        <CometChatActionSheet.Root isOpen onClose={() => {}}>
          <span>Sheet content</span>
        </CometChatActionSheet.Root>
      </KitComponent>
    );
    expect(screen.getByRole('dialog')).not.toHaveAttribute('dir');
  });
});

describe('runtime CometChatUIKit.setLayoutDirection() (F2 decision 3)', () => {
  afterEach(() => setGlobalLayoutDirection('auto'));

  it('components already on screen keep their direction (no live re-layout)', () => {
    render(<KitComponent testId="existing" />);
    setGlobalLayoutDirection('rtl');
    expect(screen.getByTestId('existing')).not.toHaveAttribute('dir');
  });

  it('components created afterwards read the new setting (reopen the screen)', () => {
    function Screen({ items }: { items: string[] }) {
      return (
        <>
          {items.map(id => (
            <KitComponent key={id} testId={id} />
          ))}
        </>
      );
    }
    const { rerender } = render(<Screen items={['first']} />);
    setGlobalLayoutDirection('rtl');
    rerender(<Screen items={['first', 'second']} />);
    expect(screen.getByTestId('first')).not.toHaveAttribute('dir');
    expect(screen.getByTestId('second')).toHaveAttribute('dir', 'rtl');
  });
});
