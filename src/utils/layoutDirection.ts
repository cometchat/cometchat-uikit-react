/**
 * Layout direction (RTL support) — types, the global setting and the resolver.
 *
 * Plain module with no React or SDK imports, so `UIKitSettings`,
 * `CometChatUIKit` and the React hook can all depend on it without an import
 * cycle. The React side lives in `context/LayoutDirectionContext.tsx`.
 *
 * Contract (RTL decision F2, 2026-11-10):
 * - Global: `'auto'` (default, follow the app) | `'ltr'` | `'rtl'`.
 * - Component prop: `'ltr'` | `'rtl'`; unset = inherit.
 * - A component decides its direction, first match wins:
 *   its own setting → the nearest enclosing kit component's setting →
 *   the global setting (when `'ltr'`/`'rtl'`) → the app's direction.
 *   (Audio and video players are always LTR; they set that themselves.)
 */

/** The kit's global layout direction. `'auto'` follows the app's own direction. */
export type CometChatLayoutDirection = 'auto' | 'ltr' | 'rtl';

/** A concrete direction, as written to a component's `dir` attribute. */
export type CometChatTextDirection = 'ltr' | 'rtl';

let globalLayoutDirection: CometChatLayoutDirection = 'auto';

/**
 * @internal
 * Sets the global direction. Called by `CometChatUIKit.init()` and
 * `CometChatUIKit.setLayoutDirection()`. Components read it when they mount,
 * so a change applies to components created afterwards.
 */
export function setGlobalLayoutDirection(direction: CometChatLayoutDirection): void {
  globalLayoutDirection = normalizeLayoutDirection(direction);
}

/** @internal Returns the global direction set at init or by the runtime setter. */
export function getGlobalLayoutDirection(): CometChatLayoutDirection {
  return globalLayoutDirection;
}

/** @internal Coerces any input to a valid global direction (unknown → `'auto'`). */
export function normalizeLayoutDirection(direction: unknown): CometChatLayoutDirection {
  return direction === 'ltr' || direction === 'rtl' ? direction : 'auto';
}

/** @internal Coerces a component prop to a concrete direction, or `undefined` (inherit). */
function normalizeComponentDirection(direction: unknown): CometChatTextDirection | undefined {
  return direction === 'ltr' || direction === 'rtl' ? direction : undefined;
}

export interface LayoutDirectionSources {
  /** The component's own `layoutDirection` prop. */
  own?: CometChatTextDirection | undefined;
  /** The direction of the nearest enclosing kit component, if it has one. */
  inherited?: CometChatTextDirection | undefined;
  /** The global setting. */
  global?: CometChatLayoutDirection | undefined;
}

/**
 * @internal
 * Resolves the `dir` a component writes on its root element.
 *
 * Returns `undefined` when nothing is set and the global setting is `'auto'`:
 * the component then writes no `dir` and follows the app, as it does today.
 */
export function resolveLayoutDirection({
  own,
  inherited,
  global,
}: LayoutDirectionSources): CometChatTextDirection | undefined {
  return (
    normalizeComponentDirection(own) ??
    normalizeComponentDirection(inherited) ??
    normalizeComponentDirection(global)
  );
}

/** Scripts written right-to-left (ISO 15924), as `Intl.Locale#maximize()` reports them. */
const RTL_SCRIPTS: ReadonlySet<string> = new Set([
  'Arab',
  'Hebr',
  'Thaa',
  'Syrc',
  'Nkoo',
  'Adlm',
  'Rohg',
  'Mand',
  'Samr',
  'Mend',
  'Yezi',
]);

/** Base language codes written right-to-left, for a tag `Intl.Locale` can't read. */
const RTL_LANGUAGES: ReadonlySet<string> = new Set([
  'ar',
  'he',
  'iw',
  'fa',
  'ur',
  'ps',
  'sd',
  'ckb',
  'ug',
  'yi',
  'dv',
]);

/**
 * @internal
 * `'rtl'` for a language written in a right-to-left script: Arabic, Hebrew, Persian, Urdu, Pashto,
 * Sindhi, Sorani Kurdish, Uyghur, Yiddish, Dhivehi… in any region (`ar-SA`), or any tag that names
 * such a script (`pa-Arab`). Otherwise `'ltr'`. Backs `CometChatLocalize.getDirection()`.
 */
export function getLanguageDirection(language: string): CometChatTextDirection {
  const tag = language.trim().replace(/_/g, '-');
  try {
    // The language's likely script, or the one the tag names (Intl.Locale is ES2020).
    const script = new Intl.Locale(tag).maximize().script;
    if (script) return RTL_SCRIPTS.has(script) ? 'rtl' : 'ltr';
  } catch {
    // Not a valid language tag: fall back to the base language below.
  }
  const base = tag.toLowerCase().split('-')[0] ?? '';
  return RTL_LANGUAGES.has(base) ? 'rtl' : 'ltr';
}

/**
 * @internal
 * Whether an element lays out right-to-left, from its computed `direction` (the `dir` it gets from
 * the kit setting or from the page). DevEx doc §4.5: read the direction from the element.
 */
export function isRtlElement(el: Element | null | undefined): boolean {
  const view = el?.ownerDocument.defaultView;
  return el && view ? view.getComputedStyle(el).direction === 'rtl' : false;
}

/**
 * @internal
 * Maps a physical left/right arrow key to the logical one for keyboard navigation: in a
 * right-to-left layout the item to the left is the next one, so `ArrowLeft` means "forward".
 * Returns `'ArrowRight'` for forward and `'ArrowLeft'` for back; any other key is returned as is.
 *
 * @param key The `KeyboardEvent.key`.
 * @param el The element whose layout the keys move through (usually `event.currentTarget`).
 */
export function logicalArrowKey(key: string, el: Element | null | undefined): string {
  if ((key === 'ArrowLeft' || key === 'ArrowRight') && isRtlElement(el)) {
    return key === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
  }
  return key;
}

const RTL_STRONG =
  /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u200F\u202B\u202E\u2067\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
const ANY_LETTER = /[\p{L}\u200E\u202A\u202D\u2066]/u;
/** A letter of any script. */
const LETTER = /\p{L}/u;
/** The right-to-left mark, embedding, override and isolate: strong without being letters. */
const RTL_MARK = /[\u200F\u202B\u202E\u2067]/u;
/**
 * The characters of the right-to-left blocks that are strong (bidi class R or AL) without being
 * letters: Arabic and Hebrew punctuation such as "؟", "؛" and "־", Syriac marks, N'Ko digits.
 * Generated from the Unicode 17 character data. The weak ones (the Arabic comma "،", Arabic-Indic
 * digits, combining marks) are left out.
 */
const RTL_STRONG_NON_LETTER =
  /[\u05BE\u05C0\u05C3\u05C6\u05F3-\u05F4\u0608\u060B\u060D\u061B-\u061F\u066D\u06D4\u06FD-\u06FE\u0700-\u070D\u070F\u07C0-\u07C9\u07FE-\u07FF\u0830-\u083E\u085E\u0888\uFBB2-\uFBC2\uFDFC\u{10857}-\u{1085F}\u{10877}-\u{1087F}\u{108A7}-\u{108AF}\u{108FB}-\u{108FF}\u{10916}-\u{1091B}\u{1093F}\u{109BC}-\u{109BD}\u{109C0}-\u{109CF}\u{109D2}-\u{109FF}\u{10A40}-\u{10A48}\u{10A50}-\u{10A58}\u{10A7D}-\u{10A7F}\u{10A9D}-\u{10A9F}\u{10AC8}\u{10AEB}-\u{10AF6}\u{10B58}-\u{10B5F}\u{10B78}-\u{10B7F}\u{10B99}-\u{10B9C}\u{10BA9}-\u{10BAF}\u{10CFA}-\u{10CFF}\u{10D8E}-\u{10D8F}\u{10EAD}\u{10F1D}-\u{10F26}\u{10F51}-\u{10F59}\u{10F86}-\u{10F89}\u{10FC5}-\u{10FCB}\u{1E8C7}-\u{1E8CF}\u{1E950}-\u{1E959}\u{1E95E}-\u{1E95F}\u{1EC71}-\u{1ECB4}\u{1ED01}-\u{1ED3D}]/u;

/**
 * @internal
 * Whether a text contains right-to-left characters: Hebrew, Arabic, Syriac, Thaana, NKo and the
 * other right-to-left scripts (BMP and supplementary planes), or a right-to-left control mark.
 */
export function containsRtl(text: string): boolean {
  return RTL_STRONG.test(text);
}

/**
 * Replaces each `open`…`close` pair (with at least `minInside` characters between them) by a
 * space, as `/open[^close]*close/g` would, in one pass. The regular expression rescans the rest of
 * the text from every unmatched `open`, so a long message of `open` characters with no `close`
 * (FSI without PDI, "<" without ">") took about 300 ms per row.
 */
function replacePairs(text: string, open: string, close: string, minInside: number): string {
  let out = '';
  let kept = 0;
  let from = 0;
  for (;;) {
    const start = text.indexOf(open, from);
    if (start === -1) break;
    const end = text.indexOf(close, start + 1);
    // No `close` after this `open` means none after any later `open` either.
    if (end === -1) break;
    if (end - start - 1 < minInside) {
      from = end + 1;
      continue;
    }
    out += `${text.slice(kept, start)} `;
    kept = end + 1;
    from = kept;
  }
  return out + text.slice(kept);
}

/**
 * Replaces each first-strong isolate (FSI U+2068 … PDI U+2069, such as an isolated sender name)
 * with a space, in one pass. Isolates nested inside it (LRI, RLI or FSI … PDI) are counted, so
 * the isolate ends at its own PDI, not at the inner one. An isolate with no closing PDI is left
 * as it is (it runs to the end of the text, which the bidi algorithm would skip anyway).
 */
function skipIsolates(text: string): string {
  let out = '';
  let kept = 0;
  let start = -1;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (depth === 0) {
      if (code === 0x2068) {
        start = i;
        depth = 1;
      }
    } else if (code === 0x2066 || code === 0x2067 || code === 0x2068) {
      depth++;
    } else if (code === 0x2069) {
      depth--;
      if (depth === 0) {
        out += `${text.slice(kept, start)} `;
        kept = i + 1;
      }
    }
  }
  return out + text.slice(kept);
}

/**
 * Replaces each mention span (`<span class="…cometchat-mention…">…</span>`) with a space, in one
 * pass: every character is read a bounded number of times, so hostile input such as an unclosed
 * `<span class="cometchat-mention` repeated thousands of times stays linear (a regex over the
 * whole text backtracks cubically on it).
 */
function skipMentions(text: string): string {
  const openTag = /<span/gi;
  const closeTag = /<\/span>/gi;
  const mentionClass = /class="[^"]*cometchat-mention[^"]*"/i;
  let out = '';
  let kept = 0;
  let from = 0;
  for (;;) {
    openTag.lastIndex = from;
    const open = openTag.exec(text);
    if (!open) break;
    const tagEnd = text.indexOf('>', open.index);
    // No `>` after this tag means none after any later one either.
    if (tagEnd === -1) break;
    from = tagEnd + 1;
    if (!mentionClass.test(text.slice(open.index, tagEnd))) continue;
    closeTag.lastIndex = from;
    const close = closeTag.exec(text);
    // An unclosed mention is left as it is; no later mention can be closed either.
    if (!close) break;
    out += `${text.slice(kept, open.index)} `;
    kept = close.index + close[0].length;
    from = kept;
  }
  return out + text.slice(kept);
}

/**
 * @internal
 * The direction of a text's first strong character (UAX #9 P2), or `undefined` when it has none
 * (only digits, punctuation, emoji…), so the caller can leave it to inherit the surrounding
 * direction. Mentions and isolated text (FSI…PDI, such as a sender name) are skipped, as the bidi
 * algorithm skips isolates (RE3.2).
 *
 * @param html Sanitised HTML or plain text.
 */
export function firstStrongDirection(html: string): CometChatTextDirection | undefined {
  const text = replacePairs(skipMentions(skipIsolates(html)), '<', '>', 1).replace(
    /&[a-z0-9#]+;/gi,
    ' '
  );
  for (const char of text) {
    // Only a letter (or an explicit right-to-left mark) is strong: Arabic-Indic digits, the Arabic
    // comma and combining marks sit in the Arabic block but are weak, so "٣ apples" reads left to
    // right (UAX #9 P2), as iOS and Android read it.
    if (
      RTL_MARK.test(char) ||
      RTL_STRONG_NON_LETTER.test(char) ||
      (LETTER.test(char) && RTL_STRONG.test(char))
    ) {
      return 'rtl';
    }
    if (ANY_LETTER.test(char)) return 'ltr';
  }
  return undefined;
}
