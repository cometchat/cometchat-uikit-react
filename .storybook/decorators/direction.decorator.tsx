import React, { useLayoutEffect } from 'react';
import type { Decorator } from '@storybook/react';
import { CometChatLayoutDirectionProvider } from '../../src/context/LayoutDirectionContext';
import type { CometChatLayoutDirection } from '../../src/utils/layoutDirection';

export type StoryDirection = 'ltr' | 'rtl';

/**
 * Direction decorator for Storybook stories.
 *
 * Sets `dir` on the document root from the global "Direction" toolbar, so
 * every story can be viewed left-to-right and right-to-left. This is the
 * same path a customer's app takes when it sets `<html dir="rtl">` (the kit's
 * `auto` direction), copied from the Web Foundation Design System's toolbar.
 *
 * The previous `dir` is restored when the story unmounts, so a story that
 * sets its own direction is not left behind for the next one.
 */
export const withDirection: Decorator = (Story, context) => {
  const direction: StoryDirection = context.globals?.['direction'] === 'rtl' ? 'rtl' : 'ltr';

  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute('dir');
    root.setAttribute('dir', direction);
    return () => {
      if (previous === null) {
        root.removeAttribute('dir');
      } else {
        root.setAttribute('dir', previous);
      }
    };
  }, [direction]);

  return <Story />;
};

/**
 * Kit direction decorator: the kit's own global setting, separate from the page's direction.
 *
 * Wraps the story in the same provider `<CometChatProvider layoutDirection>` uses, so every kit
 * component in it resolves `ltr`/`rtl` from the global setting (QA rows 26–27). `auto` (the
 * default) sets nothing, so stories follow the Direction toolbar exactly as before.
 */
export const withKitDirection: Decorator = (Story, context) => {
  const value = context.globals?.['kitDirection'];
  const kitDirection: CometChatLayoutDirection | undefined =
    value === 'ltr' || value === 'rtl' ? value : undefined;
  // Always rendered (undefined = not set), so switching the toolbar doesn't remount the story.
  return (
    <CometChatLayoutDirectionProvider layoutDirection={kitDirection}>
      <Story />
    </CometChatLayoutDirectionProvider>
  );
};
