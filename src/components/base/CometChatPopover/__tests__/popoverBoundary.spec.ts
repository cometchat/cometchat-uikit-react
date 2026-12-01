import { describe, it, expect, afterEach, vi } from 'vitest';
import { getPopoverBoundary, getStackingAncestor } from '../popoverBoundary';

/** `<div style=outer><div style=middle><button/></div></div>` in the document; returns them. */
function tree(outer: string, middle = '') {
  const root = document.createElement('div');
  root.setAttribute('style', outer);
  const mid = document.createElement('div');
  mid.setAttribute('style', middle);
  const button = document.createElement('button');
  mid.appendChild(button);
  root.appendChild(mid);
  document.body.appendChild(root);
  return { root, mid, button };
}

describe('getStackingAncestor', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  // RTL QA (S2): the sample app's message pane is `position: relative; z-index: 1`, below the
  // conversation list's 2, so the part of the emoji picker that spilled over the list was under it.
  it('finds a positioned ancestor with a z-index (an app pane)', () => {
    const { root, button } = tree('position: relative; z-index: 1');
    expect(getStackingAncestor(button)).toBe(root);
  });

  it('finds a flex item with a z-index, which needs no position', () => {
    const { mid, button } = tree('display: flex', 'z-index: 1');
    expect(getStackingAncestor(button)).toBe(mid);
  });

  it.each([
    ['transform', 'transform: translateX(0px)'],
    ['opacity', 'opacity: 0.5'],
    ['position: fixed', 'position: fixed'],
    ['position: sticky', 'position: sticky'],
  ])('finds an ancestor with %s', (_name, style) => {
    const { root, button } = tree(style);
    expect(getStackingAncestor(button)).toBe(root);
  });

  it.each([
    ['translate', 'translate: 10px'],
    ['rotate', 'rotate: 10deg'],
    ['scale', 'scale: 2'],
    ['mask-image', 'mask-image: url(mask.png)'],
    ['container-type: inline-size', 'container-type: inline-size'],
    ['container-type: size', 'container-type: size'],
    ['offset-path', 'offset-path: path("M0 0")'],
    ['view-transition-name', 'view-transition-name: pane'],
    ['will-change: translate', 'will-change: translate'],
    ['will-change: backdrop-filter', 'will-change: scroll-position, backdrop-filter'],
    ['will-change: mask', 'will-change: mask'],
  ])('finds an ancestor with %s', (_name, style) => {
    const { root, button } = tree(style);
    expect(getStackingAncestor(button)).toBe(root);
  });

  it.each([
    ['backdrop-filter', 'blur(4px)'],
    ['-webkit-backdrop-filter', 'blur(4px)'],
    ['-webkit-mask-image', 'url(mask.png)'],
  ])(
    'finds an ancestor with %s (unknown to jsdom, so read from a stubbed style)',
    (name, value) => {
      const { root, button } = tree('');
      const real = window.getComputedStyle.bind(window);
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
        const style = real(el);
        if (el !== root) return style;
        return new Proxy(style, {
          get: (target, prop) =>
            prop === 'getPropertyValue'
              ? (p: string) => (p === name ? value : target.getPropertyValue(p))
              : (Reflect.get(target, prop) as unknown),
        });
      });
      expect(getStackingAncestor(button)).toBe(root);
      vi.restoreAllMocks();
    }
  );

  it.each([
    ['container-type: normal', 'container-type: normal'],
    ['will-change: scroll-position', 'will-change: scroll-position, contents'],
    ['translate: none', 'translate: none'],
  ])('skips an ancestor with %s', (_name, style) => {
    const { button } = tree(style);
    expect(getStackingAncestor(button)).toBeNull();
  });

  it('skips ancestors that only position or clip', () => {
    const { button } = tree('position: relative; overflow: hidden', 'position: absolute');
    expect(getStackingAncestor(button)).toBeNull();
  });

  it('ignores a z-index on a box that is neither positioned nor a flex or grid item', () => {
    const { button } = tree('display: block', 'z-index: 5');
    expect(getStackingAncestor(button)).toBeNull();
  });

  it('returns the nearest one', () => {
    const { mid, button } = tree('position: relative; z-index: 1', 'position: relative; z-index: 3');
    expect(getStackingAncestor(button)).toBe(mid);
  });
});

describe('getPopoverBoundary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is the window without an ancestor', () => {
    expect(getPopoverBoundary(null, window)).toEqual({ left: 0, right: window.innerWidth });
  });

  it("is the ancestor's box, clipped to the window", () => {
    const pane = document.createElement('div');
    vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue({
      left: -40,
      right: window.innerWidth + 40,
    } as DOMRect);
    expect(getPopoverBoundary(pane, window)).toEqual({ left: 0, right: window.innerWidth });

    vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue({ left: 420, right: 900 } as DOMRect);
    expect(getPopoverBoundary(pane, window)).toEqual({ left: 420, right: 900 });
  });
});
