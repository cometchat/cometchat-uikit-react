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

/**
 * Stand-in for a kit component: resolves its direction, writes it as `dir` on
 * its root and passes it down — the pattern every public component follows.
 */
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
    <div data-testid={testId} dir={dir}>
      <CometChatLayoutDirectionScope direction={dir}>{children}</CometChatLayoutDirectionScope>
    </div>
  );
}

const dirOf = (testId: string) => screen.getByTestId(testId).getAttribute('dir');

describe('useCometChatLayoutDirection', () => {
  afterEach(() => setGlobalLayoutDirection('auto'));

  it("writes no dir with global 'auto' and nothing set, so it follows the app", () => {
    render(
      <div dir="rtl">
        <KitComponent testId="c" />
      </div>
    );
    expect(dirOf('c')).toBeNull();
  });

  it('applies the global setting (QA row 26)', () => {
    setGlobalLayoutDirection('rtl');
    render(<KitComponent testId="c" />);
    expect(dirOf('c')).toBe('rtl');
  });

  it('lets one component override the global setting (QA row 27)', () => {
    setGlobalLayoutDirection('rtl');
    render(
      <>
        <KitComponent testId="overridden" layoutDirection="ltr" />
        <KitComponent testId="other" />
      </>
    );
    expect(dirOf('overridden')).toBe('ltr');
    expect(dirOf('other')).toBe('rtl');
  });

  it("overrides one component in an RTL app with global 'auto' (QA row 28)", () => {
    render(
      <div dir="rtl">
        <KitComponent testId="overridden" layoutDirection="ltr" />
        <KitComponent testId="other" />
      </div>
    );
    expect(dirOf('overridden')).toBe('ltr');
    expect(dirOf('other')).toBeNull(); // follows the app's rtl
  });

  it('nested components inherit the outer setting, over the global one (QA row 29)', () => {
    setGlobalLayoutDirection('rtl');
    render(
      <KitComponent testId="outer" layoutDirection="ltr">
        <KitComponent testId="inner" />
        <KitComponent testId="inner-own" layoutDirection="rtl">
          <KitComponent testId="deepest" />
        </KitComponent>
      </KitComponent>
    );
    expect(dirOf('outer')).toBe('ltr');
    expect(dirOf('inner')).toBe('ltr');
    expect(dirOf('inner-own')).toBe('rtl');
    expect(dirOf('deepest')).toBe('rtl');
  });

  it('a wrapper dir does not override the global setting; the prop does', () => {
    setGlobalLayoutDirection('rtl');
    render(
      <div dir="ltr">
        <KitComponent testId="c" />
      </div>
    );
    expect(dirOf('c')).toBe('rtl');
  });

  it('reads the global setting when the component mounts, not live', () => {
    setGlobalLayoutDirection('rtl');
    const { rerender } = render(<KitComponent testId="c" />);
    setGlobalLayoutDirection('ltr');
    rerender(<KitComponent testId="c" />);
    expect(dirOf('c')).toBe('rtl');

    render(<KitComponent testId="later" />);
    expect(dirOf('later')).toBe('ltr');
  });
});

describe('CometChatLayoutDirectionProvider', () => {
  afterEach(() => setGlobalLayoutDirection('auto'));

  it('sets the global direction for components inside it', () => {
    render(
      <CometChatLayoutDirectionProvider layoutDirection="rtl">
        <KitComponent testId="c" />
      </CometChatLayoutDirectionProvider>
    );
    expect(dirOf('c')).toBe('rtl');
  });

  it('takes precedence over the init setting when passed', () => {
    setGlobalLayoutDirection('rtl');
    render(
      <CometChatLayoutDirectionProvider layoutDirection="auto">
        <KitComponent testId="c" />
      </CometChatLayoutDirectionProvider>
    );
    expect(dirOf('c')).toBeNull();
  });

  it('leaves the init setting in place when the prop is not passed', () => {
    setGlobalLayoutDirection('rtl');
    render(
      <CometChatLayoutDirectionProvider>
        <KitComponent testId="c" />
      </CometChatLayoutDirectionProvider>
    );
    expect(dirOf('c')).toBe('rtl');
  });

  it('updates components when the prop changes', () => {
    const { rerender } = render(
      <CometChatLayoutDirectionProvider layoutDirection="rtl">
        <KitComponent testId="c" />
      </CometChatLayoutDirectionProvider>
    );
    rerender(
      <CometChatLayoutDirectionProvider layoutDirection="ltr">
        <KitComponent testId="c" />
      </CometChatLayoutDirectionProvider>
    );
    expect(dirOf('c')).toBe('ltr');
  });

  it('a component prop still overrides the provider', () => {
    render(
      <CometChatLayoutDirectionProvider layoutDirection="rtl">
        <KitComponent testId="c" layoutDirection="ltr" />
      </CometChatLayoutDirectionProvider>
    );
    expect(dirOf('c')).toBe('ltr');
  });
});
