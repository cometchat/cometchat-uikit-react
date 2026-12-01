import { useEffect, useLayoutEffect } from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';

describe('useIsomorphicLayoutEffect', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('is useLayoutEffect in the browser, so the effect still runs before paint', async () => {
    const { useIsomorphicLayoutEffect } = await import('../useIsomorphicLayoutEffect');
    expect(useIsomorphicLayoutEffect).toBe(useLayoutEffect);
  });

  it('is useEffect on the server, so server rendering does not warn about a layout effect', async () => {
    vi.resetModules();
    vi.stubGlobal('window', undefined);
    const { useIsomorphicLayoutEffect } = await import('../useIsomorphicLayoutEffect');
    expect(useIsomorphicLayoutEffect).toBe(useEffect);
  });
});
