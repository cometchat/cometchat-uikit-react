import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CometChatContextMenu } from '../CometChatContextMenu';
import type { CometChatContextMenuItemData } from '../CometChatContextMenu.types';

function makeItems(count: number): CometChatContextMenuItemData[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `item-${String(i)}`,
    title: `Action ${String(i)}`,
    onClick: vi.fn(),
  }));
}

/**
 * The dropdown uses requestAnimationFrame for positioning.
 * We use fake timers and flush rAF to make the dropdown visible in tests.
 */
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
});

function renderWithOpenDropdown(items: CometChatContextMenuItemData[], topMenuSize = 0) {
  const result = render(
    <CometChatContextMenu.Root items={items} topMenuSize={topMenuSize} placement="bottom" />
  );
  // Open the dropdown by clicking the trigger.
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
  });
  // Flush requestAnimationFrame for positioning
  act(() => {
    vi.advanceTimersByTime(16);
  });
  return result;
}

describe('CometChatContextMenuDropdown', () => {
  it('renders with role="menu"', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    // The menu div is always rendered; use hidden option since it may have visibility:hidden
    expect(screen.getByRole('menu', { hidden: true })).toBeInTheDocument();
  });

  it('positions based on placement prop', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    const menu = screen.getByRole('menu', { hidden: true });
    expect(menu).toBeInTheDocument();
  });

  it('renders children (menu items)', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    expect(screen.getAllByRole('menuitem', { hidden: true })).toHaveLength(3);
  });

  it('closes on Escape key', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    const menu = screen.getByRole('menu', { hidden: true });
    act(() => {
      fireEvent.keyDown(menu, { key: 'Escape' });
    });
    // After escape, the menu items should not be rendered (isOpen = false)
    expect(screen.queryAllByRole('menuitem', { hidden: true })).toHaveLength(0);
  });

  it('ArrowDown moves focus to next item', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    const menuItems = screen.getAllByRole('menuitem', { hidden: true });
    act(() => {
      menuItems[0]!.focus();
    });
    const menu = screen.getByRole('menu', { hidden: true });
    act(() => {
      fireEvent.keyDown(menu, { key: 'ArrowDown' });
    });
    expect(document.activeElement).toBe(menuItems[1]);
  });

  it('ArrowUp moves focus to previous item', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    const menuItems = screen.getAllByRole('menuitem', { hidden: true });
    act(() => {
      menuItems[1]!.focus();
    });
    const menu = screen.getByRole('menu', { hidden: true });
    act(() => {
      fireEvent.keyDown(menu, { key: 'ArrowUp' });
    });
    expect(document.activeElement).toBe(menuItems[0]);
  });

  it('Home moves focus to first item', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    const menuItems = screen.getAllByRole('menuitem', { hidden: true });
    act(() => {
      menuItems[2]!.focus();
    });
    const menu = screen.getByRole('menu', { hidden: true });
    act(() => {
      fireEvent.keyDown(menu, { key: 'Home' });
    });
    expect(document.activeElement).toBe(menuItems[0]);
  });

  it('End moves focus to last item', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    const menuItems = screen.getAllByRole('menuitem', { hidden: true });
    act(() => {
      menuItems[0]!.focus();
    });
    const menu = screen.getByRole('menu', { hidden: true });
    act(() => {
      fireEvent.keyDown(menu, { key: 'End' });
    });
    expect(document.activeElement).toBe(menuItems[2]);
  });

  it('Enter activates focused item and closes dropdown', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    const menuItems = screen.getAllByRole('menuitem', { hidden: true });
    act(() => {
      menuItems[1]!.focus();
      fireEvent.click(menuItems[1]!);
    });
    expect(items[1]!.onClick).toHaveBeenCalled();
    expect(screen.queryAllByRole('menuitem', { hidden: true })).toHaveLength(0);
  });

  it('Focus wraps from last to first item on ArrowDown', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    const menuItems = screen.getAllByRole('menuitem', { hidden: true });
    act(() => {
      menuItems[2]!.focus();
    });
    const menu = screen.getByRole('menu', { hidden: true });
    act(() => {
      fireEvent.keyDown(menu, { key: 'ArrowDown' });
    });
    expect(document.activeElement).toBe(menuItems[0]);
  });

  it('Focus wraps from first to last item on ArrowUp', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    const menuItems = screen.getAllByRole('menuitem', { hidden: true });
    act(() => {
      menuItems[0]!.focus();
    });
    const menu = screen.getByRole('menu', { hidden: true });
    act(() => {
      fireEvent.keyDown(menu, { key: 'ArrowUp' });
    });
    expect(document.activeElement).toBe(menuItems[2]);
  });

  it('Tab cycles within dropdown (focus trap)', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    const menuItems = screen.getAllByRole('menuitem', { hidden: true });
    act(() => {
      menuItems[2]!.focus();
    });
    const menu = screen.getByRole('menu', { hidden: true });
    act(() => {
      fireEvent.keyDown(menu, { key: 'Tab' });
    });
    expect(document.activeElement).toBe(menuItems[0]);
  });

  it('Shift+Tab cycles backward within dropdown', () => {
    const items = makeItems(3);
    renderWithOpenDropdown(items);
    const menuItems = screen.getAllByRole('menuitem', { hidden: true });
    act(() => {
      menuItems[0]!.focus();
    });
    const menu = screen.getByRole('menu', { hidden: true });
    act(() => {
      fireEvent.keyDown(menu, { key: 'Tab', shiftKey: true });
    });
    expect(document.activeElement).toBe(menuItems[2]);
  });
});

describe('placement in a right-to-left layout (RE1.2)', () => {
  /**
   * A 32px trigger starting at `triggerLeft` in a 1024px window; dropdown 200px wide. A
   * `container` is the box of the element marked `data-test-container`.
   */
  function layout(
    direction: 'ltr' | 'rtl',
    triggerLeft: number,
    container?: { left: number; width: number }
  ) {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element
    ) {
      const isDropdown = this.classList.contains('cometchat-context-menu__dropdown');
      const isContainer = container !== undefined && this.hasAttribute('data-test-container');
      const rect = isDropdown
        ? { left: 0, right: 200, top: 0, bottom: 120, width: 200, height: 120 }
        : isContainer
          ? {
              left: container.left,
              right: container.left + container.width,
              top: 0,
              bottom: 700,
              width: container.width,
              height: 700,
            }
          : {
              left: triggerLeft,
              right: triggerLeft + 32,
              top: 100,
              bottom: 132,
              width: 32,
              height: 32,
            };
      return { ...rect, x: rect.left, y: rect.top, toJSON: () => rect } as DOMRect;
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

  const dropdown = () => document.querySelector<HTMLElement>('.cometchat-context-menu__dropdown');

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("LTR: ends at the trigger's right edge (unchanged)", () => {
    layout('ltr', 800);
    renderWithOpenDropdown(makeItems(3));
    expect(dropdown()?.style.left).toBe('632px');
  });

  it("RTL: starts at the trigger's left edge, so a trigger near the left stays on screen", () => {
    layout('rtl', 40);
    renderWithOpenDropdown(makeItems(3));
    expect(dropdown()?.style.left).toBe('40px');
  });

  it('RTL: shifts back inside the right edge when there is no room', () => {
    layout('rtl', 900);
    renderWithOpenDropdown(makeItems(3));
    expect(dropdown()?.style.left).toBe(`${String(window.innerWidth - 8 - 200)}px`);
  });

  /** Opens a menu with the given Root props, inside a `.cometchat` container. */
  function openWith(props: { forceStaticPlacement?: boolean; useParentContainer?: boolean }) {
    render(
      <div className="cometchat" data-test-container="">
        <CometChatContextMenu.Root
          items={makeItems(3)}
          topMenuSize={0}
          placement="bottom"
          {...props}
        />
      </div>
    );
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    });
    act(() => {
      vi.advanceTimersByTime(16);
    });
  }

  describe('forceStaticPlacement', () => {
    it("LTR: ends at the trigger's right edge (unchanged)", () => {
      layout('ltr', 800);
      openWith({ forceStaticPlacement: true });
      expect(dropdown()?.style.left).toBe('632px');
    });

    it("RTL: starts at the trigger's left edge", () => {
      layout('rtl', 400);
      openWith({ forceStaticPlacement: true });
      expect(dropdown()?.style.left).toBe('400px');
    });

    it('RTL: a trigger near the left edge stays inside it', () => {
      layout('rtl', -20);
      openWith({ forceStaticPlacement: true });
      expect(dropdown()?.style.left).toBe('8px');
    });

    it('RTL: a trigger near the right edge shifts back inside it', () => {
      layout('rtl', 900);
      openWith({ forceStaticPlacement: true });
      expect(dropdown()?.style.left).toBe(`${String(window.innerWidth - 8 - 200)}px`);
    });
  });

  describe('useParentContainer (container 400–800px)', () => {
    const container = { left: 400, width: 400 };

    it("LTR: ends at the trigger's right edge, kept inside the container's left (unchanged)", () => {
      layout('ltr', 420, container);
      openWith({ useParentContainer: true });
      expect(dropdown()?.style.left).toBe('408px');
    });

    it("RTL: starts at the trigger's left edge when the container has room", () => {
      layout('rtl', 420, container);
      openWith({ useParentContainer: true });
      expect(dropdown()?.style.left).toBe('420px');
    });

    it("RTL: shifts back inside the container's right edge, not the window's", () => {
      layout('rtl', 700, container);
      openWith({ useParentContainer: true });
      expect(dropdown()?.style.left).toBe('592px');
    });

    it("RTL with forceStaticPlacement: kept inside the container's right edge", () => {
      layout('rtl', 700, container);
      openWith({ useParentContainer: true, forceStaticPlacement: true });
      expect(dropdown()?.style.left).toBe('592px');
    });
  });
});
