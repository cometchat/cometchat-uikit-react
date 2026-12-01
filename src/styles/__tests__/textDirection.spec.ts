/**
 * Text direction and mirroring in right-to-left layouts: the stylesheet rules jsdom can't lay out,
 * checked as rules. Content in its own direction (a file name, a message preview, a list item's
 * name) is cut at its end with "…" and stays on the layout's start side, which comes from
 * `--cometchat-layout-start` (index.css): with its own direction, "start" would be its text's.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '../..');
const read = (rel: string): string => readFileSync(join(SRC, rel), 'utf8');

const LAYOUT_START = 'var(--cometchat-layout-start, start)';

interface Rule {
  /** The selector list, whitespace collapsed. */
  selector: string;
  declarations: Record<string, string>;
}

/** Every innermost rule of a stylesheet (rules inside @supports and @layer included). */
function rules(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector = '', body = '']) => ({
    selector: selector.replace(/\s+/g, ' ').trim(),
    declarations: Object.fromEntries(
      body
        .split(';')
        .map(d => d.trim())
        .filter(Boolean)
        .map(d => {
          const colon = d.indexOf(':');
          return [d.slice(0, colon).trim(), d.slice(colon + 1).trim()];
        })
    ),
  }));
}

/** The declarations of the rules whose selector list is exactly `selector`, merged in order. */
function declarationsOf(css: string, selector: string): Record<string, string> {
  const wanted = selector.replace(/\s+/g, ' ').trim();
  const matching = rules(css).filter(r => r.selector === wanted);
  expect(matching, `no rule for ${wanted}`).not.toHaveLength(0);
  return Object.assign({}, ...matching.map(r => r.declarations)) as Record<string, string>;
}

/**
 * The declarations of the right-to-left-only rule for `selectors`:
 * `:where(a:dir(rtl), b:dir(rtl))<suffix>`, with zero specificity.
 */
function rtlOnly(css: string, selectors: string[], suffix = ''): Record<string, string> {
  const squash = (s: string) => s.replace(/\s+/g, '');
  const wanted = squash(`:where(${selectors.map(s => `${s}:dir(rtl)`).join(',')})${suffix}`);
  const matching = rules(css).filter(r => squash(r.selector) === wanted);
  expect(matching, `no rule for ${wanted}`).not.toHaveLength(0);
  return Object.assign({}, ...matching.map(r => r.declarations)) as Record<string, string>;
}

/**
 * In a left-to-right layout the element is as it was before RTL support: no direction or side of
 * its own, so an app's text-align on the list or its container still reaches it.
 */
function expectNoPinnedSide(css: string, selector: string): void {
  const wanted = selector.replace(/\s+/g, ' ').trim();
  for (const rule of rules(css).filter(r => r.selector === wanted)) {
    expect(rule.declarations, wanted).not.toHaveProperty('text-align');
    expect(rule.declarations, wanted).not.toHaveProperty('unicode-bidi');
  }
}

/** The selectors listed in a flat `:where(a, b, …)<suffix>` rule that makes a declaration. */
function whereList(css: string, suffix: string, property: string, value: string): string[] {
  const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^:where\\(([^()]*)\\)${escaped}$`);
  const rule = rules(css).find(r => pattern.test(r.selector) && r.declarations[property] === value);
  expect(rule, `no :where(…)${suffix} rule with ${property}: ${value}`).toBeDefined();
  return (pattern.exec(rule?.selector ?? '')?.[1] ?? '').split(',').map(s => s.trim());
}

describe('text direction in right-to-left layouts (stylesheet rules)', () => {
  describe('search message results (CometChatSearch.css)', () => {
    const css = read('components/CometChatSearch/CometChatSearch.css');

    it('lets the preview shrink and cuts it at its end, inline so the ellipsis applies', () => {
      const content = declarationsOf(css, '.cometchat-search__messages-list-item-subtitle-content');
      expect(content).toMatchObject({
        'min-width': '0',
        overflow: 'hidden',
        'text-overflow': 'ellipsis',
        'white-space': 'nowrap',
      });
      // A flex container's text runs are flex items, which never get the ellipsis; and
      // match-parent resolves against the preview's own dir in Chromium.
      expect(content).not.toHaveProperty('display');
      expect(content).not.toHaveProperty('text-align');
    });

    it('keeps the type icon centred on the text, 2px before what follows', () => {
      expect(declarationsOf(css, '.cometchat-search__messages-subtitle-icon')).toMatchObject({
        display: 'inline-flex',
        'vertical-align': 'text-bottom',
        'margin-inline-end': '2px',
      });
    });
  });

  describe('saved message previews (CometChatSavedMessages.css)', () => {
    const css = read('components/CometChatSavedMessages/CometChatSavedMessages.css');

    it('lets the preview shrink and cuts it at its end, inline so the ellipsis applies', () => {
      const preview = declarationsOf(css, '.cometchat-saved-messages__item-preview');
      expect(preview).toMatchObject({
        'min-width': '0',
        overflow: 'hidden',
        'text-overflow': 'ellipsis',
        'white-space': 'nowrap',
      });
      expect(preview).not.toHaveProperty('display');
      expect(preview).not.toHaveProperty('text-align');
    });

    it('keeps the type icon centred on the text, 2px before what follows', () => {
      expect(declarationsOf(css, '.cometchat-saved-messages__item-subtitle-icon')).toMatchObject({
        display: 'inline-flex',
        'vertical-align': 'text-bottom',
        'margin-inline-end': '2px',
      });
    });
  });

  describe('file names and list item text', () => {
    it.each([
      ['components/CometChatFileBubble/CometChatFileBubble.css', '.cometchat-file-bubble__filename'],
      ['components/CometChatFilesBubble/CometChatFilesBubble.css', '.cometchat-files-bubble__card-name'],
      [
        'components/base/CometChatListItem/CometChatListItem.css',
        '.cometchat-list-item__title--text, .cometchat-list-item__subtitle--text',
      ],
    ])("%s: %s takes its own direction on the layout's start side, right to left only", (file, selector) => {
      const css = read(file);
      expect(rtlOnly(css, selector.split(', '))).toMatchObject({
        'unicode-bidi': 'plaintext',
        'text-align': LAYOUT_START,
      });
      expectNoPinnedSide(css, selector);
      for (const one of selector.split(', ')) expectNoPinnedSide(css, one);
    });

    it('cuts a file name at its end', () => {
      for (const [file, selector] of [
        ['components/CometChatFileBubble/CometChatFileBubble.css', '.cometchat-file-bubble__filename'],
        ['components/CometChatFilesBubble/CometChatFilesBubble.css', '.cometchat-files-bubble__card-name'],
      ] as const) {
        expect(declarationsOf(read(file), selector)).toMatchObject({
          overflow: 'hidden',
          'text-overflow': 'ellipsis',
          'white-space': 'nowrap',
        });
      }
    });

    it('makes a plain-text subtitle a block, so the ellipsis applies', () => {
      const css = read('components/base/CometChatListItem/CometChatListItem.css');
      expect(declarationsOf(css, '.cometchat-list-item__subtitle--text')).toMatchObject({
        display: 'block',
      });
      expect(declarationsOf(css, '.cometchat-list-item__subtitle')).toMatchObject({
        overflow: 'hidden',
        'text-overflow': 'ellipsis',
        'white-space': 'nowrap',
      });
    });

    it('treats a custom subtitle that is only text the same, with zero specificity', () => {
      const css = read('components/base/CometChatListItem/CometChatListItem.css');
      const child = ' > :where(:not(:empty):not(:has(*)))';
      expect(declarationsOf(css, `:where(.cometchat-list-item__subtitle)${child}`)).toMatchObject({
        'min-width': '0',
        overflow: 'hidden',
        'text-overflow': 'ellipsis',
      });
      expectNoPinnedSide(css, `:where(.cometchat-list-item__subtitle)${child}`);
      expect(rtlOnly(css, ['.cometchat-list-item__subtitle'], child)).toMatchObject({
        'unicode-bidi': 'plaintext',
        'text-align': LAYOUT_START,
      });
    });
  });

  describe('names in list items and the message header', () => {
    // RTL QA: "…rately long name to test end truncation", "…h-Worthington the Third of
    // Northumberland": a long English name in a right-to-left layout was cut at its start.
    it.each([
      ['components/CometChatConversations/CometChatConversations.css', '.cometchat-conversations__item-title'],
      ['components/CometChatUsers/CometChatUsers.css', '.cometchat-users__item-title'],
      ['components/CometChatGroups/CometChatGroups.css', '.cometchat-groups__item-title'],
      ['components/CometChatGroupMembers/CometChatGroupMembers.css', '.cometchat-group-members__item-title'],
      ['components/CometChatMessageHeader/CometChatMessageHeader.css', '.cometchat-message-header__title'],
      // RTL QA: "long search results are cut off the same way" — the message results' names.
      ['components/CometChatSearch/CometChatSearch.css', '.cometchat-search__messages-list-item-title'],
    ])("%s: %s takes its own direction, cut at its end, on the layout's start side", (file, selector) => {
      const css = read(file);
      expect(declarationsOf(css, selector)).toMatchObject({
        overflow: 'hidden',
        'text-overflow': 'ellipsis',
        'white-space': 'nowrap',
      });
      // Right to left only: in a left-to-right layout an app's text-align on the list reaches the
      // name, as before RTL support.
      expect(rtlOnly(css, [selector])).toMatchObject({
        'unicode-bidi': 'plaintext',
        'text-align': LAYOUT_START,
      });
      expectNoPinnedSide(css, selector);
    });
  });

  describe('quoted messages', () => {
    // RTL QA: an English quote was cut at its start in the bubble ("… an English message in the
    // same chat") and its full stop jumped to the front in the composer (".Hello Alice, … chat").
    it.each([
      ['components/CometChatMessageBubble/CometChatMessageReplyPreview.css', '.cometchat-message-reply-preview__title'],
      ['components/CometChatMessageBubble/CometChatMessageReplyPreview.css', '.cometchat-message-reply-preview__subtitle-text'],
    ])("%s: %s takes its own direction, cut at its end, on the layout's start side", (file, selector) => {
      expect(declarationsOf(read(file), selector)).toMatchObject({
        overflow: 'hidden',
        'text-overflow': 'ellipsis',
        'white-space': 'nowrap',
        'unicode-bidi': 'plaintext',
        'text-align': LAYOUT_START,
      });
    });

    it("the composer's reply sender takes its own direction, cut at its end, right to left only", () => {
      const css = read('components/CometChatMessageComposer/CometChatMessageComposer.css');
      const sender = '.cometchat-message-composer__reply-preview-sender';
      expect(declarationsOf(css, sender)).toMatchObject({
        overflow: 'hidden',
        'text-overflow': 'ellipsis',
        'white-space': 'nowrap',
      });
      expect(rtlOnly(css, [sender])).toMatchObject({
        'unicode-bidi': 'plaintext',
        'text-align': LAYOUT_START,
      });
      expectNoPinnedSide(css, sender);
    });

    it("the composer's reply and edit previews read the quoted text in its own direction, right to left only", () => {
      const css = read('components/CometChatMessageComposer/CometChatMessageComposer.css');
      const previews = [
        '.cometchat-message-composer__reply-preview-subtitle',
        '.cometchat-message-composer__edit-preview-subtitle',
        '.cometchat-message-composer__reply-preview-caption',
        '.cometchat-message-composer__edit-preview-caption',
      ];
      expect(rtlOnly(css, previews)).toMatchObject({
        'unicode-bidi': 'plaintext',
        'text-align': LAYOUT_START,
      });
      for (const preview of previews) expectNoPinnedSide(css, preview);
    });
  });

  describe('action messages', () => {
    // RTL QA: with an English UI in a right-to-left layout, "Alice Johnson banned ليلى حسن" read
    // "ليلى حسن banned Alice Johnson"; with an Arabic UI in a left-to-right layout, Arabic action
    // sentences were pulled apart. The sentence is in the UI language, so it takes its direction.
    it("reads in the UI language's direction, whatever the layout's", () => {
      const labels = whereList(
        read('styles/index.css'),
        '',
        'direction',
        'var(--cometchat-language-direction)'
      );
      expect(labels).toContain('.cometchat-action-bubble__text');
    });
  });

  describe("the message header's subtitle", () => {
    // RTL QA: an English UI with the kit right to left must read "Last seen 7 minutes ago", not
    // "7 minutes ago Last seen", and "Typing..." with the dots before it, not "...Typing". Each
    // subtitle is a row of pieces in the UI language, so the row takes the UI language's direction.
    it.each([
      '.cometchat-message-header__subtitle--last-active',
      '.cometchat-message-header__subtitle--members',
      '.cometchat-message-header__subtitle--typing',
    ])("%s reads in the UI language's direction, whatever the layout's", selector => {
      const labels = whereList(
        read('styles/index.css'),
        '',
        'direction',
        'var(--cometchat-language-direction)'
      );
      expect(labels).toContain(selector);
    });
  });

  describe("the users list's empty state", () => {
    // RTL QA: ".There are no users available at the moment" — now translated, and a label.
    it("reads in the UI language's direction", () => {
      const labels = whereList(
        read('styles/index.css'),
        '',
        'direction',
        'var(--cometchat-language-direction)'
      );
      expect(labels).toEqual(
        expect.arrayContaining(['.cometchat-users__empty-state-title', '.cometchat-users__empty-state-subtitle'])
      );
    });
  });

  describe("the AI chat's greeting and intro", () => {
    // RTL QA: the agent's English intro read "!I am here to assist you" in the Arabic UI.
    const intro = [
      '.cometchat-ai-assistant-chat__empty-state-greeting-message',
      '.cometchat-ai-assistant-chat__empty-state-intro-message',
    ];

    it('take their direction from their own text, as content', () => {
      const contentRule = rules(read('styles/index.css')).find(
        r =>
          r.selector.includes('.cometchat-smart-replies__item') &&
          r.declarations['unicode-bidi'] === 'plaintext'
      );
      for (const selector of intro) expect(contentRule?.selector).toContain(selector);
    });

    it("are not labels in the UI language's direction", () => {
      const labels = whereList(
        read('styles/index.css'),
        '',
        'direction',
        'var(--cometchat-language-direction)'
      );
      for (const selector of intro) expect(labels).not.toContain(selector);
    });
  });

  describe('placeholders (index.css)', () => {
    const css = read('styles/index.css');
    const fields = [
      '.cometchat-search-bar__input',
      '.cometchat-create-poll__question-input',
      '.cometchat-create-poll__option-input',
      '.cometchat-flag-message-dialog__remark-input',
      '.cometchat-link-dialog__input',
    ];

    it("reads a placeholder in its own order on the layout's start side, right to left only", () => {
      expect(rtlOnly(css, fields, '::placeholder')).toMatchObject({
        'unicode-bidi': 'plaintext',
        'text-align': LAYOUT_START,
      });
      // In a left-to-right layout a placeholder follows its field's text-align, as before.
      const ltrPlaceholders = rules(css).filter(
        r => r.selector.endsWith('::placeholder') && !r.selector.includes(':dir(rtl)')
      );
      for (const rule of ltrPlaceholders) expect(rule.declarations).not.toHaveProperty('text-align');
    });

    it('keeps labels that had no text-align of their own on the start side, right to left only', () => {
      expect(
        rtlOnly(css, [
          '.cometchat-groups__item-subtitle',
          '.cometchat-message-composer__input-placeholder',
          '.cometchat-audio-bubble__error-message',
        ])
      ).toMatchObject({ 'text-align': LAYOUT_START });
    });

    it('still gives the text typed in the field its own direction', () => {
      expect(whereList(css, '', 'unicode-bidi', 'plaintext')).toEqual(
        expect.arrayContaining(fields)
      );
    });
  });

  describe("the report dialog's remark label", () => {
    it('reads "Reason (Optional)" in the UI language\'s direction as a whole', () => {
      const labels = whereList(
        read('styles/index.css'),
        '',
        'direction',
        'var(--cometchat-language-direction)'
      );
      expect(labels).toContain('.cometchat-flag-message-dialog__remark-label');
    });

    it('is as wide as its text, so it stays on the layout\'s start side', () => {
      expect(
        declarationsOf(
          read('components/CometChatFlagMessageDialog/CometChatFlagMessageDialog.css'),
          '.cometchat-flag-message-dialog__remark-label'
        )
      ).toMatchObject({ 'align-self': 'flex-start' });
    });
  });

  describe('AI code blocks', () => {
    it.each([
      ['components/CometChatAIAssistantChat/CometChatAIAssistantBubble.css', '.cometchat-ai-assistant-bubble__content pre'],
      ['components/CometChatAIAssistantChat/CometChatStreamMessageBubble.css', '.cometchat-stream-message-bubble__content pre'],
    ])('%s: code reads left to right', (file, selector) => {
      expect(declarationsOf(read(file), selector)).toMatchObject({
        direction: 'ltr',
        'unicode-bidi': 'isolate',
      });
    });
  });

  describe('search: the media icon in a result mirrors with the list, not its text', () => {
    const css = read('components/CometChatSearch/CometChatSearch.css');
    const icon = '.cometchat-search__messages-subtitle-icon.cometchat-icon--mirror';

    it('mirrors in a right-to-left list, even inside left-to-right text', () => {
      expect(
        declarationsOf(css, `.cometchat-search__messages-list-item-subtitle:dir(rtl) ${icon}`)
      ).toMatchObject({ transform: 'scaleX(-1)' });
    });

    it('stays as drawn in a left-to-right list, even inside right-to-left text', () => {
      expect(
        declarationsOf(css, `.cometchat-search__messages-list-item-subtitle:dir(ltr) ${icon}`)
      ).toMatchObject({ transform: 'none' });
    });

    it('mirrors from the nearest [dir] where :dir() is not supported', () => {
      expect(
        declarationsOf(css, `[dir='rtl'] .cometchat-search__messages-list-item-subtitle ${icon}`)
      ).toMatchObject({ transform: 'scaleX(-1)' });
    });

    // F45: index.css's fallback ([dir='rtl'] .cometchat-icon--mirror) would otherwise match the
    // message text's own dir="rtl", which sits between the subtitle and the icon.
    it('where :dir() is not supported, stays as drawn in a left-to-right list, even inside right-to-left text', () => {
      const fallback = rules(css).filter(
        r => r.selector.endsWith(icon) && !r.selector.includes(':dir(')
      );
      const subtitle = `.cometchat-search__messages-list-item-subtitle ${icon}`;
      expect(declarationsOf(css, subtitle)).toMatchObject({ transform: 'none' });
      expect(
        declarationsOf(
          css,
          `[dir='rtl'] [dir='ltr'] .cometchat-search__messages-list-item-subtitle ${icon}`
        )
      ).toMatchObject({ transform: 'none' });
      // Only a [dir] above the subtitle (the list's) decides; none sits between it and the icon.
      for (const rule of fallback) {
        expect(rule.selector.split('.cometchat-search__messages-list-item-subtitle')[1]).toBe(
          ` ${icon}`
        );
      }
      // Each beats index.css's fallback ([dir='rtl'] .cometchat-icon--mirror, two classes).
      expect(fallback.map(r => (r.selector.match(/[.[]/g) ?? []).length)).toEqual([3, 4, 5]);
    });
  });

  describe("a link preview's title, description and domain", () => {
    it('the domain takes its own direction (plaintext); the line-clamped title and description use dir="auto" instead', () => {
      const plaintextRules = rules(read('styles/index.css')).filter(
        r => r.declarations['unicode-bidi'] === 'plaintext'
      );
      expect(
        plaintextRules.some(r => r.selector.includes('.cometchat-text-bubble__link-preview-domain'))
      ).toBe(true);
      // plaintext on a line-clamped box moves the "…" in Firefox and drops it in Safari.
      for (const clamped of ['title', 'description']) {
        expect(
          plaintextRules.some(r => r.selector.includes(`.cometchat-text-bubble__link-preview-${clamped}`))
        ).toBe(false);
      }
    });
  });

  describe('toast', () => {
    it("keeps the text's lines on the layout's start side, in their own direction, right to left only", () => {
      const css = read('components/base/CometChatToast/CometChatToast.css');
      expect(rtlOnly(css, ['.cometchat-toast__text'])).toMatchObject({
        'unicode-bidi': 'plaintext',
        'text-align': LAYOUT_START,
      });
      expectNoPinnedSide(css, '.cometchat-toast__text');
    });
  });

  // F38: in left-to-right text a mention is as on dev-v7 (no unicode-bidi), so "@" stays in
  // front of an Arabic name in an English sentence.
  describe('mentions', () => {
    const css = read('styles/index.css');

    it('are isolated in their own direction in right-to-left text only', () => {
      expect(declarationsOf(css, '.cometchat-mentions:where(:dir(rtl))')).toEqual({
        'unicode-bidi': 'plaintext',
      });
      expectNoPinnedSide(css, '.cometchat-mentions');
    });

    it('follow the nearest [dir] where :dir() is not supported', () => {
      expect(declarationsOf(css, ":where([dir='rtl']) .cometchat-mentions")).toEqual({
        'unicode-bidi': 'plaintext',
      });
      expect(declarationsOf(css, ":where([dir='rtl'] [dir='ltr']) .cometchat-mentions")).toEqual({
        'unicode-bidi': 'normal',
      });
    });
  });

  // F44: the RTL rule has the class's own specificity (0,1,0), not (0,2,0), so an app's rule on
  // the class still wins; it beats the kit's LTR rule only by coming after it.
  describe('RTL shifts keep the specificity of the class they shift', () => {
    it.each([
      [
        'components/CometChatMessageComposer/CometChatMessageComposerTray.css',
        '.cometchat-message-composer__tray-remove-button',
        'translate(50%, -50%)',
        'translate(-50%, -50%)',
      ],
      [
        'components/CometChatMessageHeader/CometChatMessageHeader.css',
        '.cometchat-message-header__status-indicator',
        'translate(25%, 25%)',
        'translate(-25%, 25%)',
      ],
    ])('%s', (file, cls, ltr, rtl) => {
      const all = rules(read(file));
      const index = (selector: string) => all.findIndex(r => r.selector === selector);
      const base = index(cls);
      const modern = index(`${cls}:where(:dir(rtl))`);
      const fallback = index(`:where([dir='rtl']) ${cls}`);
      expect(all[base]?.declarations.transform).toBe(ltr);
      expect(all[modern]?.declarations.transform).toBe(rtl);
      expect(all[fallback]?.declarations.transform).toBe(rtl);
      expect(modern).toBeGreaterThan(base);
      expect(fallback).toBeGreaterThan(base);
      // No other rule sets the transform with a direction outside :where().
      const shifts = all.filter(r => r.selector.includes(cls) && 'transform' in r.declarations);
      for (const rule of shifts) expect([base, modern, fallback]).toContain(all.indexOf(rule));
    });
  });
});
