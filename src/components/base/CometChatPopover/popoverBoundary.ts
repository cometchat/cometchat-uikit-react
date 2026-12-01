/** The left and right edges of the box a popover should stay inside, in viewport coordinates. */
export interface PopoverBoundary {
  left: number;
  right: number;
}

/** A computed value that leaves the property at its initial value ('' where jsdom omits it). */
const isInitial = (value: string): boolean =>
  value === '' || value === 'none' || value === 'auto' || value === 'normal';

/**
 * Properties that start a stacking context at any value but their initial one, read by their CSS
 * name, so a property the browser (or jsdom) doesn't know reads as '' and is skipped.
 */
const STACKING_PROPERTIES = [
  'translate',
  'rotate',
  'scale',
  'backdrop-filter',
  '-webkit-backdrop-filter',
  'mask-image',
  '-webkit-mask-image',
  'mask-border-source',
  '-webkit-mask-box-image-source',
  'offset-path',
  'view-transition-name',
];

/** `will-change` values that start a stacking context (any property that does, above or below). */
const STACKING_WILL_CHANGE = new Set([
  'transform',
  'translate',
  'rotate',
  'scale',
  'opacity',
  'filter',
  'backdrop-filter',
  '-webkit-backdrop-filter',
  'perspective',
  'clip-path',
  'mask',
  'mask-image',
  'mask-border',
  '-webkit-mask',
  '-webkit-mask-image',
  'mix-blend-mode',
  'isolation',
  'contain',
  'offset-path',
  'view-transition-name',
  'z-index',
]);

/**
 * Whether an element starts a stacking context (CSS 2.1 Appendix E, CSS Positioned Layout 3):
 * what it contains, a `position: fixed` popover included, is painted at its level.
 */
function startsStackingContext(style: CSSStyleDeclaration, parent: CSSStyleDeclaration | null) {
  if (style.position === 'fixed' || style.position === 'sticky') return true;
  // z-index applies to positioned boxes, and to flex and grid items without a position.
  const positioned = style.position !== '' && style.position !== 'static';
  if (
    !isInitial(style.zIndex) &&
    (positioned || /(^|\s|-)(flex|grid)$/.test(parent?.display ?? ''))
  ) {
    return true;
  }
  const opacity = parseFloat(style.opacity);
  return (
    (!Number.isNaN(opacity) && opacity < 1) ||
    !isInitial(style.transform) ||
    !isInitial(style.filter) ||
    !isInitial(style.perspective) ||
    !isInitial(style.clipPath) ||
    !isInitial(style.mixBlendMode) ||
    style.isolation === 'isolate' ||
    /\b(layout|paint|strict|content)\b/.test(style.contain) ||
    // A size or inline-size container gets layout containment.
    /\b(size|inline-size)\b/.test(style.getPropertyValue('container-type')) ||
    STACKING_PROPERTIES.some(name => !isInitial(style.getPropertyValue(name))) ||
    style
      .getPropertyValue('will-change')
      .split(',')
      .some(name => STACKING_WILL_CHANGE.has(name.trim()))
  );
}

/**
 * The nearest ancestor of `el` that starts a stacking context, or `null` when none does below the
 * document's root.
 *
 * A popover is `position: fixed`, so an ancestor's `overflow` doesn't cut it off, but it is still
 * painted inside that ancestor's stacking context: where it spills out of the ancestor's box, a
 * neighbouring panel in a higher layer paints over it. An app's conversation list beside the
 * message pane the composer sits in is the usual case. (The context menu keeps to its container for
 * the same reason, menuBoundary.ts.)
 */
export function getStackingAncestor(el: Element): Element | null {
  const view = el.ownerDocument.defaultView;
  if (!view) return null;
  const root = el.ownerDocument.documentElement;
  let node = el.parentElement;
  while (node && node !== root) {
    const parent = node.parentElement;
    if (startsStackingContext(view.getComputedStyle(node), parent ? view.getComputedStyle(parent) : null)) {
      return node;
    }
    node = parent;
  }
  return null;
}

/**
 * The horizontal box a popover opened from inside `ancestor` stays in: the ancestor's box, clipped
 * to the window, or the window itself without one.
 */
export function getPopoverBoundary(ancestor: Element | null, win: Window): PopoverBoundary {
  if (!ancestor) return { left: 0, right: win.innerWidth };
  const { left, right } = ancestor.getBoundingClientRect();
  return { left: Math.max(left, 0), right: Math.min(right, win.innerWidth) };
}
