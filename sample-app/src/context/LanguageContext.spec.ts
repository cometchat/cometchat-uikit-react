// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The kit resolves "System language" from the browser's languages; the stub does the same with
// the two languages it has strings for, so the spec needs no UI Kit build.
vi.mock('@cometchat/chat-uikit-react', () => {
  class CometChatLocalize {
    static getSharedInstance() {
      return undefined;
    }
    getBrowserLanguage() {
      const language = navigator.language.toLowerCase();
      return ['en-us', 'ar'].includes(language) ? language : 'en-us';
    }
  }
  return { CometChatLocalize };
});

const { SYSTEM_LANGUAGE, useResolvedLanguage } = await import('./LanguageContext');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let browserLanguage = 'en-US';
let container: HTMLElement;
let root: Root;
let resolved: string[];

function Probe({ choice }: { choice: string }) {
  resolved.push(useResolvedLanguage(choice));
  return null;
}

const render = (choice: string) => act(() => root.render(createElement(Probe, { choice })));
const changeBrowserLanguage = (language: string) => {
  browserLanguage = language;
  act(() => {
    window.dispatchEvent(new Event('languagechange'));
  });
};
const latest = () => resolved[resolved.length - 1];

beforeEach(() => {
  browserLanguage = 'en-US';
  vi.spyOn(navigator, 'language', 'get').mockImplementation(() => browserLanguage);
  resolved = [];
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
});

describe('useResolvedLanguage', () => {
  it('follows a browser language change while "System language" is picked', () => {
    render(SYSTEM_LANGUAGE);
    expect(latest()).toBe('en-us');

    changeBrowserLanguage('ar');
    expect(latest()).toBe('ar');

    changeBrowserLanguage('en-US');
    expect(latest()).toBe('en-us');
  });

  it('ignores browser language changes for a picked language', () => {
    render('en-us');
    const renders = resolved.length;
    changeBrowserLanguage('ar');
    expect(resolved.length).toBe(renders);
    expect(latest()).toBe('en-us');
  });

  it('stops listening when another language is picked, and on unmount', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');

    render(SYSTEM_LANGUAGE);
    expect(add.mock.calls.filter(([type]) => type === 'languagechange')).toHaveLength(1);

    render('ar');
    expect(remove.mock.calls.filter(([type]) => type === 'languagechange')).toHaveLength(1);
    const renders = resolved.length;
    changeBrowserLanguage('en-US');
    expect(resolved.length).toBe(renders);

    render(SYSTEM_LANGUAGE);
    act(() => root.unmount());
    expect(remove.mock.calls.filter(([type]) => type === 'languagechange')).toHaveLength(2);
    root = createRoot(container); // afterEach unmounts again
  });
});
