'use client';

/**
 * Layout direction (RTL) — React side.
 *
 * - `CometChatLayoutDirectionProvider` carries the global setting passed to
 *   `<CometChatProvider layoutDirection>`.
 * - `CometChatLayoutDirectionScope` is placed by a kit component around its
 *   children, so components nested inside it (and the popovers, menus and
 *   dialogs it portals out of its DOM) inherit its direction.
 * - `useCometChatLayoutDirection(prop)` returns the `dir` a component writes on
 *   its root element, or `undefined` to follow the app (global `'auto'`).
 *
 * All three are internal; the public surface is the `layoutDirection` prop,
 * `UIKitSettingsBuilder.setLayoutDirection()` and
 * `CometChatUIKit.setLayoutDirection()`.
 */

import React, { createContext, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  getGlobalLayoutDirection,
  normalizeLayoutDirection,
  resolveLayoutDirection,
} from '../utils/layoutDirection';
import type { CometChatLayoutDirection, CometChatTextDirection } from '../utils/layoutDirection';

interface LayoutDirectionContextValue {
  /** Direction of the nearest enclosing kit component that resolved one. */
  inherited?: CometChatTextDirection;
  /** Global setting from `<CometChatProvider layoutDirection>`, when passed. */
  global?: CometChatLayoutDirection;
}

const LayoutDirectionContext = createContext<LayoutDirectionContextValue>({});

/** @internal Used by `CometChatProvider` for its `layoutDirection` prop. */
export function CometChatLayoutDirectionProvider({
  layoutDirection,
  children,
}: {
  layoutDirection?: CometChatLayoutDirection | undefined;
  children: ReactNode;
}) {
  const parent = useContext(LayoutDirectionContext);
  const value = useMemo<LayoutDirectionContextValue>(
    () =>
      layoutDirection === undefined
        ? parent
        : { ...parent, global: normalizeLayoutDirection(layoutDirection) },
    [parent, layoutDirection]
  );
  return (
    <LayoutDirectionContext.Provider value={value}>{children}</LayoutDirectionContext.Provider>
  );
}

/**
 * @internal
 * Resolves the direction for a kit component.
 *
 * The global setting from `CometChatUIKit` is read once, when the component
 * mounts (F2 decision 3: no live re-layout). The `<CometChatProvider>` prop is
 * React state, so it re-renders like any other prop.
 *
 * @param own The component's `layoutDirection` prop.
 * @returns The `dir` to write on the component's root, or `undefined`.
 */
export function useCometChatLayoutDirection(
  own?: CometChatTextDirection
): CometChatTextDirection | undefined {
  const { inherited, global } = useContext(LayoutDirectionContext);
  const [globalAtMount] = useState(getGlobalLayoutDirection);
  return resolveLayoutDirection({
    own,
    inherited,
    global: global ?? globalAtMount,
  });
}

/**
 * @internal
 * Direction for a base component, which has no setting of its own (F2).
 *
 * In place inside a kit component it writes nothing: the DOM already carries the enclosing
 * component's `dir`, and writing it again would undo an element in between that sets its own
 * (the always-LTR media players, or an app's `dir` wrapper around a custom view).
 * It writes the resolved direction when it is used on its own (the global setting) and when it
 * portals out of the opener's DOM (`portalled`), where nothing would carry the direction across.
 *
 * @param portalled `true` for a root rendered through a portal (dialog, sheet, tooltip, viewer).
 */
export function useCometChatBaseLayoutDirection(
  portalled = false
): CometChatTextDirection | undefined {
  const { inherited } = useContext(LayoutDirectionContext);
  const dir = useCometChatLayoutDirection();
  return portalled || inherited === undefined ? dir : undefined;
}

/**
 * @internal
 * Passes a component's resolved direction down to the components nested in it.
 * With no direction (global `'auto'`, nothing set), it passes nothing on.
 */
export function CometChatLayoutDirectionScope({
  direction,
  children,
}: {
  direction: CometChatTextDirection | undefined;
  children: ReactNode;
}) {
  const parent = useContext(LayoutDirectionContext);
  const value = useMemo<LayoutDirectionContextValue>(
    () => (direction === undefined ? parent : { ...parent, inherited: direction }),
    [parent, direction]
  );
  return (
    <LayoutDirectionContext.Provider value={value}>{children}</LayoutDirectionContext.Provider>
  );
}
