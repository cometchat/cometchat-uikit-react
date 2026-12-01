/** The box a context menu's dropdown and submenus must stay inside, in viewport coordinates. */
export interface MenuBoundary {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * The viewport, or with `useParentContainer` the nearest `.cometchat` ancestor or scrollable
 * parent of `trigger`.
 *
 * Menus are `position: fixed`, so a container's `overflow: hidden` doesn't clip them, but the
 * container's stacking context still can: a panel beside it (an app's conversation list) paints
 * over the part of the menu that spills out. Keeping the dropdown and its submenus inside the
 * same box avoids that.
 */
export function getMenuBoundary(
  trigger: HTMLElement,
  useParentContainer: boolean,
  win: Window
): MenuBoundary {
  if (useParentContainer) {
    let parent: HTMLElement | null = trigger.parentElement;
    while (parent) {
      if (parent.classList.contains('cometchat') || parent.scrollHeight > parent.clientHeight) {
        const { top, bottom, left, right } = parent.getBoundingClientRect();
        return { top, bottom, left, right };
      }
      parent = parent.parentElement;
    }
  }
  return { top: 0, bottom: win.innerHeight, left: 0, right: win.innerWidth };
}
