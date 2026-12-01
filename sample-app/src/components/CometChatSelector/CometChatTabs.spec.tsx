// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The tabs need only the kit's useLocale; the stub returns each key, so the spec needs no UI Kit
// build.
vi.mock('@cometchat/chat-uikit-react', () => ({
  useLocale: () => ({ getLocalizedString: (key: string) => key }),
}));
vi.mock('../../config/SettingsContext', () => ({
  useSettings: () => ({ layout: { tabs: ['chats', 'calls', 'users', 'groups'] } }),
}));

const { CometChatTabs } = await import('./CometChatTabs');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
const onTabClicked = vi.fn();

const tabs = () =>
  Array.from(container.querySelectorAll<HTMLElement>('.cometchat-tab-component__tab'));
const tab = (id: string) => container.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!;
const press = (element: HTMLElement, key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => {
    element.dispatchEvent(event);
  });
  return event;
};

beforeEach(() => {
  onTabClicked.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<CometChatTabs activeTab="users" onTabClicked={onTabClicked} />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('CometChatTabs', () => {
  it('exposes the bar as a tablist of focusable tabs, the active one selected', () => {
    const bar = container.querySelector('.cometchat-tab-component')!;
    expect(bar.getAttribute('role')).toBe('tablist');
    expect(tabs().map(t => t.dataset.tabId)).toEqual(['chats', 'calls', 'users', 'groups']);
    for (const t of tabs()) {
      expect(t.getAttribute('role')).toBe('tab');
      expect(t.tabIndex).toBe(0);
      expect(t.getAttribute('aria-selected')).toBe(String(t.dataset.tabId === 'users'));
    }
  });

  it('adds no elements: one tab element per tab, as before', () => {
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(4);
    expect(tab('chats').children).toHaveLength(2); // icon and name
  });

  it.each(['Enter', ' '])('opens a tab with %j, like a click', key => {
    const event = press(tab('groups'), key);
    expect(onTabClicked).toHaveBeenCalledWith({ id: 'groups', name: 'sample_tab_groups' });
    expect(event.defaultPrevented).toBe(true);
  });

  it('ignores other keys', () => {
    const event = press(tab('groups'), 'a');
    expect(onTabClicked).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('still opens a tab on click', () => {
    act(() => tab('calls').click());
    expect(onTabClicked).toHaveBeenCalledWith({ id: 'calls', name: 'sample_tab_calls' });
  });
});
