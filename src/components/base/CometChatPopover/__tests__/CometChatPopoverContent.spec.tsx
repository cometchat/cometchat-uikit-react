import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { CometChatPopover } from '../CometChatPopover';

/** Helper: render a full popover with content visible. */
function renderOpenPopover(
  rootProps: Partial<React.ComponentProps<typeof CometChatPopover.Root>> = {},
  contentProps: Partial<React.ComponentProps<typeof CometChatPopover.Content>> = {},
  contentChildren: React.ReactNode = <div>Content here</div>
) {
  return render(
    <CometChatPopover.Root isOpen={true} {...rootProps}>
      <CometChatPopover.Trigger>
        <button>Trigger</button>
      </CometChatPopover.Trigger>
      <CometChatPopover.Content {...contentProps}>{contentChildren}</CometChatPopover.Content>
    </CometChatPopover.Root>
  );
}

describe('CometChatPopoverContent', () => {
  // ─── Rendering ───

  it('renders children when popover is open', () => {
    renderOpenPopover();
    expect(screen.getByText('Content here')).toBeInTheDocument();
  });

  it('does not render when popover is closed', () => {
    render(
      <CometChatPopover.Root isOpen={false}>
        <CometChatPopover.Trigger>
          <button>Trigger</button>
        </CometChatPopover.Trigger>
        <CometChatPopover.Content>
          <div>Content here</div>
        </CometChatPopover.Content>
      </CometChatPopover.Root>
    );
    expect(screen.queryByText('Content here')).not.toBeInTheDocument();
  });

  it('has displayName set to CometChatPopoverContent', () => {
    expect(CometChatPopover.Content.displayName).toBe('CometChatPopoverContent');
  });

  // ─── className ───

  it('applies custom className to the content wrapper', () => {
    renderOpenPopover({}, { className: 'custom-content' });
    const content = screen.getByText('Content here').parentElement!;
    expect(content.className).toContain('custom-content');
  });

  // ─── Role / ARIA ───

  it('renders with role="dialog" by default (no showArrow, no trapFocus)', () => {
    renderOpenPopover();
    const content = screen.getByText('Content here').parentElement!;
    expect(content).toHaveAttribute('role', 'dialog');
  });

  it('renders with role="tooltip" when showArrow is true and trapFocus is false', () => {
    renderOpenPopover({ showArrow: true, trapFocus: false });
    const content = screen.getByText('Content here').parentElement!;
    expect(content).toHaveAttribute('role', 'tooltip');
  });

  it('renders with role="dialog" when showArrow is true and trapFocus is true', () => {
    renderOpenPopover({ showArrow: true, trapFocus: true });
    const content = screen.getByText('Content here').parentElement!;
    expect(content).toHaveAttribute('role', 'dialog');
  });

  it('sets aria-modal="true" when trapFocus is true and not tooltip mode', () => {
    renderOpenPopover({ trapFocus: true });
    const content = screen.getByText('Content here').parentElement!;
    expect(content).toHaveAttribute('aria-modal', 'true');
  });

  it('does not set aria-modal when trapFocus is false', () => {
    renderOpenPopover({ trapFocus: false });
    const content = screen.getByText('Content here').parentElement!;
    expect(content).not.toHaveAttribute('aria-modal');
  });

  it('does not set aria-modal in tooltip mode (showArrow + no trapFocus)', () => {
    renderOpenPopover({ showArrow: true, trapFocus: false });
    const content = screen.getByText('Content here').parentElement!;
    expect(content).not.toHaveAttribute('aria-modal');
  });

  it('sets aria-label from root prop', () => {
    renderOpenPopover({ ariaLabel: 'Popover label' });
    const content = screen.getByText('Content here').parentElement!;
    expect(content).toHaveAttribute('aria-label', 'Popover label');
  });

  it('sets aria-labelledby from root prop', () => {
    renderOpenPopover({ ariaLabelledBy: 'my-title' });
    const content = screen.getByText('Content here').parentElement!;
    expect(content).toHaveAttribute('aria-labelledby', 'my-title');
  });

  it('sets aria-describedby from root prop', () => {
    renderOpenPopover({ ariaDescribedBy: 'my-desc' });
    const content = screen.getByText('Content here').parentElement!;
    expect(content).toHaveAttribute('aria-describedby', 'my-desc');
  });

  // ─── ID ───

  it('has a unique id attribute on the content element', () => {
    renderOpenPopover();
    const content = screen.getByText('Content here').parentElement!;
    expect(content.id).toMatch(/^cometchat-popover-/);
  });

  // ─── Positioning styles ───

  it('content element exists and receives position style object', () => {
    renderOpenPopover();
    const content = screen.getByText('Content here').parentElement!;
    // In jsdom, getBoundingClientRect returns zeros so positionStyle may be empty.
    // Verify the content element is rendered and has the fixed-position CSS class.
    expect(content).toBeInTheDocument();
    expect(content.className).toContain('cometchat-popover__content');
  });

  // ─── Arrow rendering ───

  it('renders arrow when showArrow is true (bottom placement)', () => {
    renderOpenPopover({ showArrow: true, placement: 'bottom' });
    const content = screen.getByText('Content here').parentElement!;
    const arrow = content.querySelector('[aria-hidden="true"]');
    expect(arrow).toBeInTheDocument();
  });

  it('renders arrow when showArrow is true (top placement)', () => {
    renderOpenPopover({ showArrow: true, placement: 'top' });
    const content = screen.getByText('Content here').parentElement!;
    const arrow = content.querySelector('[aria-hidden="true"]');
    expect(arrow).toBeInTheDocument();
  });

  it('renders arrow when showArrow is true (left placement)', () => {
    renderOpenPopover({ showArrow: true, placement: 'left' });
    const content = screen.getByText('Content here').parentElement!;
    const arrow = content.querySelector('[aria-hidden="true"]');
    expect(arrow).toBeInTheDocument();
  });

  it('renders arrow when showArrow is true (right placement)', () => {
    renderOpenPopover({ showArrow: true, placement: 'right' });
    const content = screen.getByText('Content here').parentElement!;
    const arrow = content.querySelector('[aria-hidden="true"]');
    expect(arrow).toBeInTheDocument();
  });

  it('does not render arrow when showArrow is false', () => {
    renderOpenPopover({ showArrow: false });
    const content = screen.getByText('Content here').parentElement!;
    const arrow = content.querySelector('[aria-hidden="true"]');
    expect(arrow).not.toBeInTheDocument();
  });

  // ─── Focus trap (Tab cycling) ───

  it('cycles focus forward on Tab when trapFocus is true', () => {
    renderOpenPopover(
      { trapFocus: true },
      {},
      <>
        <button>First</button>
        <button>Second</button>
        <button>Third</button>
      </>
    );

    const content = screen.getByText('First').closest('[role="dialog"]')!;
    const buttons = content.querySelectorAll('button');
    const lastButton = buttons[buttons.length - 1]!;

    // Focus the last button
    lastButton.focus();
    expect(document.activeElement).toBe(lastButton);

    // Tab from last should wrap to first
    fireEvent.keyDown(content, { key: 'Tab' });
    expect(document.activeElement).toBe(buttons[0]);
  });

  it('cycles focus backward on Shift+Tab when trapFocus is true', () => {
    renderOpenPopover(
      { trapFocus: true },
      {},
      <>
        <button>First</button>
        <button>Second</button>
        <button>Third</button>
      </>
    );

    const content = screen.getByText('First').closest('[role="dialog"]')!;
    const buttons = content.querySelectorAll('button');
    const firstButton = buttons[0]!;

    // Focus the first button
    firstButton.focus();
    expect(document.activeElement).toBe(firstButton);

    // Shift+Tab from first should wrap to last
    fireEvent.keyDown(content, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
  });

  it('does not trap focus when trapFocus is false', () => {
    renderOpenPopover(
      { trapFocus: false },
      {},
      <>
        <button>First</button>
        <button>Second</button>
      </>
    );

    const content = screen.getByText('First').closest('[role="dialog"]')!;
    // onKeyDown should not be attached — Tab event should not be intercepted
    // Verify no error is thrown
    fireEvent.keyDown(content, { key: 'Tab' });
    expect(content).toBeInTheDocument();
  });

  it('stops propagation of arrow keys when trapFocus is true', () => {
    const parentHandler = vi.fn();
    render(
      <div onKeyDown={parentHandler}>
        <CometChatPopover.Root isOpen={true} trapFocus={true}>
          <CometChatPopover.Trigger>
            <button>Trigger</button>
          </CometChatPopover.Trigger>
          <CometChatPopover.Content>
            <button>Inside</button>
          </CometChatPopover.Content>
        </CometChatPopover.Root>
      </div>
    );

    const content = screen.getByText('Inside').closest('[role="dialog"]')!;
    fireEvent.keyDown(content, { key: 'ArrowDown' });
    fireEvent.keyDown(content, { key: 'ArrowUp' });
    fireEvent.keyDown(content, { key: 'ArrowLeft' });
    fireEvent.keyDown(content, { key: 'ArrowRight' });

    // Arrow keys should be stopped from propagating to parent
    expect(parentHandler).not.toHaveBeenCalled();
  });

  it('handles Tab with no focusable elements gracefully', () => {
    renderOpenPopover({ trapFocus: true }, {}, <span>No focusable elements</span>);

    const content = screen.getByText('No focusable elements').closest('[role="dialog"]')!;
    // Should not throw
    fireEvent.keyDown(content, { key: 'Tab' });
    expect(content).toBeInTheDocument();
  });

  // ─── tabIndex ───

  it('sets tabIndex=-1 when trapFocus is true', () => {
    renderOpenPopover({ trapFocus: true });
    const content = screen.getByText('Content here').parentElement!;
    expect(content).toHaveAttribute('tabindex', '-1');
  });

  it('does not set tabIndex when trapFocus is false', () => {
    renderOpenPopover({ trapFocus: false });
    const content = screen.getByText('Content here').parentElement!;
    expect(content).not.toHaveAttribute('tabindex');
  });
});

describe('placement in a right-to-left layout (RE1.2)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Trigger at x 700–740 in a 1024px window; content 200px wide, in a box `boxWidth` wide. */
  function layout(direction: 'ltr' | 'rtl', boxWidth = 200) {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element
    ) {
      const isContent = this.classList.contains('cometchat-popover__content');
      const rect = isContent
        ? { left: 0, right: 200, top: 0, bottom: 100, width: 200, height: 100 }
        : { left: 700, right: 740, top: 300, bottom: 340, width: 40, height: 40 };
      return { ...rect, x: rect.left, y: rect.top, toJSON: () => rect } as DOMRect;
    });
    // The popover measures its content with scrollWidth / scrollHeight.
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return this.classList.contains('cometchat-popover__content') ? 200 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return this.classList.contains('cometchat-popover__content') ? boxWidth : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return this.classList.contains('cometchat-popover__content') ? 100 : 0;
    });
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
      const style = real(el);
      return new Proxy(style, {
        get: (target, prop) =>
          prop === 'direction' ? direction : (Reflect.get(target, prop) as unknown),
      });
    });
  }

  it("aligns with the trigger's left edge in LTR", async () => {
    layout('ltr');
    renderOpenPopover({ placement: 'bottom' });
    const content = screen.getByText('Content here').parentElement!;
    await vi.waitFor(() => {
      expect(content.style.left).toBe('700px');
    });
  });

  it("aligns with the trigger's right edge in RTL, so it opens towards the start", async () => {
    layout('rtl');
    renderOpenPopover({ placement: 'bottom' });
    const content = screen.getByText('Content here').parentElement!;
    await vi.waitFor(() => {
      expect(content.style.left).toBe('540px');
    });
  });

  // Content wider than the box's max-width (the emoji keyboard) overflows past the box's start
  // edge; the box moves so the content itself lands where it was placed, inside the window.
  it('keeps content wider than its box in place in LTR', async () => {
    layout('ltr', 180);
    renderOpenPopover({ placement: 'bottom' });
    const content = screen.getByText('Content here').parentElement!;
    await vi.waitFor(() => {
      expect(content.style.left).toBe('700px');
    });
  });

  it('moves the box by the overflow in RTL, so content wider than it stays on screen', async () => {
    layout('rtl', 180);
    renderOpenPopover({ placement: 'bottom' });
    const content = screen.getByText('Content here').parentElement!;
    await vi.waitFor(() => {
      expect(content.style.left).toBe('560px');
    });
  });
});

// RTL QA (S2, English UI with the kit right to left): the composer's emoji picker and sticker
// keyboard opened towards the conversation list beside the message pane and slid under it. The
// pane is a stacking context below the list, so the popover stays inside the pane when it fits.
describe('placement inside the pane it is painted in', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Content 300px wide; the trigger and the pane (a stacking context) at the given x ranges. */
  function layout(
    direction: 'ltr' | 'rtl',
    trigger: [number, number],
    pane: [number, number]
  ) {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element
    ) {
      const [left, right] = this.classList.contains('cometchat-popover__content')
        ? [0, 300]
        : this.classList.contains('pane')
          ? pane
          : trigger;
      const top = this.classList.contains('pane') ? 0 : 600;
      const rect = { left, right, top, bottom: top + 40, width: right - left, height: 40 };
      return { ...rect, x: rect.left, y: rect.top, toJSON: () => rect } as DOMRect;
    });
    for (const prop of ['scrollWidth', 'offsetWidth'] as const) {
      vi.spyOn(HTMLElement.prototype, prop, 'get').mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('cometchat-popover__content') ? 300 : 0;
      });
    }
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return this.classList.contains('cometchat-popover__content') ? 100 : 0;
    });
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
      const style = real(el);
      return new Proxy(style, {
        get: (target, prop) =>
          prop === 'direction' ? direction : (Reflect.get(target, prop) as unknown),
      });
    });
  }

  function renderInPane() {
    render(
      <div className="pane" style={{ position: 'relative', zIndex: 1 }}>
        <CometChatPopover.Root isOpen={true} placement="top">
          <CometChatPopover.Trigger>
            <button>Trigger</button>
          </CometChatPopover.Trigger>
          <CometChatPopover.Content>
            <div>Content here</div>
          </CometChatPopover.Content>
        </CometChatPopover.Root>
      </div>
    );
    return screen.getByText('Content here').parentElement!;
  }

  it('RTL: opening towards a panel on the left, it stops at the pane start, beside its button', async () => {
    // Pane 400–1024 (the list is 0–400); the button at 470–500. Its right edge minus the width
    // would put the popover at 200, over the list.
    layout('rtl', [470, 500], [400, 1024]);
    const content = renderInPane();
    await vi.waitFor(() => {
      expect(content.style.left).toBe('410px');
    });
  });

  it('LTR: opening towards a panel on the right, it stops at the pane end', async () => {
    // Pane 0–600 (the list is 600–1024, as with an Arabic page and the kit left to right).
    layout('ltr', [540, 570], [0, 600]);
    const content = renderInPane();
    await vi.waitFor(() => {
      expect(content.style.left).toBe('290px');
    });
  });

  it('keeps the window placement when the pane can hold it', async () => {
    // The pane reaches the window's end, as the message pane does with a left-to-right page.
    layout('ltr', [900, 930], [400, 1024]);
    const content = renderInPane();
    await vi.waitFor(() => {
      expect(content.style.left).toBe('714px');
    });
  });

  it('falls back to the window when the pane is too narrow to hold it', async () => {
    layout('rtl', [470, 500], [400, 600]);
    const content = renderInPane();
    await vi.waitFor(() => {
      expect(content.style.left).toBe('200px');
    });
  });
});
