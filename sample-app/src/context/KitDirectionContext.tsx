import { createContext, useContext } from 'react';
import type { CometChatLayoutDirection } from '@cometchat/chat-uikit-react';

/**
 * "Kit direction" switch (RTL plan, task RE1.3).
 *
 * The UI Kit's global layout direction, passed to `<CometChatProvider layoutDirection>`. It is
 * separate from the language: `'auto'` follows the page's own direction (today's behaviour),
 * `'ltr'`/`'rtl'` force the kit's components either way without touching `<html dir>`.
 * Kept in localStorage so a reload keeps the choice.
 */

const STORAGE_KEY = 'cometchat-kit-direction';

export const KIT_DIRECTIONS: readonly CometChatLayoutDirection[] = ['auto', 'ltr', 'rtl'];

export function readStoredKitDirection(): CometChatLayoutDirection {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return KIT_DIRECTIONS.includes(stored as CometChatLayoutDirection)
      ? (stored as CometChatLayoutDirection)
      : 'auto';
  } catch {
    return 'auto';
  }
}

export function storeKitDirection(direction: CometChatLayoutDirection): void {
  try {
    localStorage.setItem(STORAGE_KEY, direction);
  } catch {
    // Storage blocked (private mode, sandboxed iframe): the switch still works for this session.
  }
}

interface KitDirectionContextValue {
  kitDirection: CometChatLayoutDirection;
  setKitDirection: (direction: CometChatLayoutDirection) => void;
}

/**
 * `null` when the shell renders no switch. The sample app's own `App.tsx` provides one; the Chat
 * Builder and its exported app don't, because there the direction comes from the builder's
 * `layout.layoutDirection` setting, and the menu hides the switch rather than show one that does
 * nothing.
 */
export const KitDirectionContext = createContext<KitDirectionContextValue | null>(null);

export const useKitDirection = () => useContext(KitDirectionContext);
