import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { CometChatListItem } from '../CometChatListItem';

/**
 * Helper: renders Title inside Root (required for context).
 */
function renderTitle(
  props: Partial<React.ComponentProps<typeof CometChatListItem.Title>> = {},
  children: React.ReactNode = 'Alice'
) {
  return render(
    <CometChatListItem.Root>
      <CometChatListItem.Title {...props}>{children}</CometChatListItem.Title>
    </CometChatListItem.Root>
  );
}

describe('CometChatListItemTitle', () => {
  // RTL: a plain-text title (a name) takes its own direction on the layout's start side and is cut
  // at its end (the modifier's rule is checked in styles/__tests__/textDirection.spec.ts); a custom
  // node keeps its own layout.
  it('marks a plain-text title as text', () => {
    renderTitle({}, 'Alexander Benjamin Christopher Davidson the Third');
    expect(screen.getByText('Alexander Benjamin Christopher Davidson the Third')).toHaveClass(
      'cometchat-list-item__title',
      'cometchat-list-item__title--text'
    );
  });

  it('leaves a custom title node unmarked', () => {
    renderTitle({}, <span>Custom</span>);
    const title = screen.getByText('Custom').parentElement;
    expect(title).toHaveClass('cometchat-list-item__title');
    expect(title).not.toHaveClass('cometchat-list-item__title--text');
  });

  it('renders text children', () => {
    renderTitle({}, 'Alice');
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  it('renders ReactNode children', () => {
    renderTitle({}, <span data-testid="custom-title">Custom</span>);
    expect(screen.getByTestId('custom-title')).toBeInTheDocument();
  });

  it('sets title attribute when children is a string (for tooltip on overflow)', () => {
    renderTitle({}, 'A very long name that might overflow');
    const el = screen.getByText('A very long name that might overflow');
    expect(el).toHaveAttribute('title', 'A very long name that might overflow');
  });

  it('does not set title attribute when children is not a string', () => {
    renderTitle({}, <span>Not a string</span>);
    const el = screen.getByText('Not a string').parentElement!;
    expect(el).not.toHaveAttribute('title');
  });

  it('applies custom className', () => {
    renderTitle({ className: 'my-title-class' }, 'Bob');
    const el = screen.getByText('Bob');
    expect(el.className).toContain('my-title-class');
  });

  it('renders without custom className', () => {
    renderTitle({}, 'Charlie');
    const el = screen.getByText('Charlie');
    expect(el).toBeInTheDocument();
    // Should still have the base CSS module class
    expect(el.className.length).toBeGreaterThan(0);
  });
});
