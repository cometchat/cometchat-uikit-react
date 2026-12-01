import { afterEach, describe, expect, it } from 'vitest';
import {
  firstStrongDirection,
  getGlobalLayoutDirection,
  getLanguageDirection,
  isRtlElement,
  logicalArrowKey,
  normalizeLayoutDirection,
  resolveLayoutDirection,
  setGlobalLayoutDirection,
} from '../layoutDirection';

describe('resolveLayoutDirection', () => {
  it('writes no dir when nothing is set and the global is auto (today’s behaviour)', () => {
    expect(resolveLayoutDirection({})).toBeUndefined();
    expect(resolveLayoutDirection({ global: 'auto' })).toBeUndefined();
  });

  it('uses the global setting when it is ltr or rtl', () => {
    expect(resolveLayoutDirection({ global: 'rtl' })).toBe('rtl');
    expect(resolveLayoutDirection({ global: 'ltr' })).toBe('ltr');
  });

  it('prefers the enclosing component over the global setting', () => {
    expect(resolveLayoutDirection({ inherited: 'ltr', global: 'rtl' })).toBe('ltr');
    expect(resolveLayoutDirection({ inherited: 'rtl', global: 'auto' })).toBe('rtl');
  });

  it('prefers the component’s own setting over everything else', () => {
    expect(resolveLayoutDirection({ own: 'ltr', inherited: 'rtl', global: 'rtl' })).toBe('ltr');
    expect(resolveLayoutDirection({ own: 'rtl', global: 'auto' })).toBe('rtl');
  });

  it("treats 'auto' or junk on a component as not set (inherit)", () => {
    expect(resolveLayoutDirection({ own: 'auto' as never, global: 'rtl' })).toBe('rtl');
    expect(resolveLayoutDirection({ own: 'up' as never, inherited: 'ltr' })).toBe('ltr');
  });
});

describe('normalizeLayoutDirection', () => {
  it('keeps the three valid values', () => {
    expect(normalizeLayoutDirection('auto')).toBe('auto');
    expect(normalizeLayoutDirection('ltr')).toBe('ltr');
    expect(normalizeLayoutDirection('rtl')).toBe('rtl');
  });

  it("maps anything else to 'auto'", () => {
    expect(normalizeLayoutDirection(undefined)).toBe('auto');
    expect(normalizeLayoutDirection('RTL')).toBe('auto');
    expect(normalizeLayoutDirection(1)).toBe('auto');
  });
});

describe('global layout direction', () => {
  afterEach(() => setGlobalLayoutDirection('auto'));

  it("starts as 'auto'", () => {
    expect(getGlobalLayoutDirection()).toBe('auto');
  });

  it('stores what is set, normalising invalid values', () => {
    setGlobalLayoutDirection('rtl');
    expect(getGlobalLayoutDirection()).toBe('rtl');
    setGlobalLayoutDirection('nope' as never);
    expect(getGlobalLayoutDirection()).toBe('auto');
  });
});

describe('getLanguageDirection', () => {
  it.each(['ar', 'he', 'iw', 'fa', 'ur', 'ps', 'sd', 'ckb', 'ug', 'yi', 'dv'])(
    "returns 'rtl' for %s",
    lang => {
      expect(getLanguageDirection(lang)).toBe('rtl');
    }
  );

  it('ignores region and case', () => {
    expect(getLanguageDirection('ar-SA')).toBe('rtl');
    expect(getLanguageDirection('AR')).toBe('rtl');
    expect(getLanguageDirection('he_IL')).toBe('rtl');
    expect(getLanguageDirection(' fa-ir ')).toBe('rtl');
  });

  it.each(['en-us', 'en-gb', 'fr', 'de', 'hi', 'zh-tw', 'ja', 'tr', ''])(
    "returns 'ltr' for %s",
    lang => {
      expect(getLanguageDirection(lang)).toBe('ltr');
    }
  );

  it('reads the script a tag names', () => {
    expect(getLanguageDirection('pa-Arab')).toBe('rtl');
    expect(getLanguageDirection('az-Arab-IR')).toBe('rtl');
    expect(getLanguageDirection('pa')).toBe('ltr');
  });

  it('falls back to the base language for a tag Intl.Locale cannot read', () => {
    expect(getLanguageDirection('ar-!!')).toBe('rtl');
    expect(getLanguageDirection('en-!!')).toBe('ltr');
  });

  it('does not treat languages that merely start with an RTL code as RTL', () => {
    expect(getLanguageDirection('arn')).toBe('ltr'); // Mapudungun
    expect(getLanguageDirection('hel')).toBe('ltr');
  });
});

describe('logicalArrowKey', () => {
  const el = (direction: 'ltr' | 'rtl') => {
    const div = document.createElement('div');
    div.style.direction = direction;
    document.body.appendChild(div);
    return div;
  };

  it('keeps the keys in a left-to-right layout', () => {
    const div = el('ltr');
    expect(logicalArrowKey('ArrowRight', div)).toBe('ArrowRight');
    expect(logicalArrowKey('ArrowLeft', div)).toBe('ArrowLeft');
    div.remove();
  });

  it('swaps left and right in a right-to-left layout (the next item is to the left)', () => {
    const div = el('rtl');
    expect(logicalArrowKey('ArrowLeft', div)).toBe('ArrowRight');
    expect(logicalArrowKey('ArrowRight', div)).toBe('ArrowLeft');
    expect(isRtlElement(div)).toBe(true);
    div.remove();
  });

  it('leaves other keys alone and handles a missing element', () => {
    const div = el('rtl');
    expect(logicalArrowKey('ArrowUp', div)).toBe('ArrowUp');
    expect(logicalArrowKey('Home', div)).toBe('Home');
    expect(logicalArrowKey('ArrowLeft', null)).toBe('ArrowLeft');
    div.remove();
  });
});

describe('firstStrongDirection', () => {
  it('reads the first strong character', () => {
    expect(firstStrongDirection('Hey! How are you?')).toBe('ltr');
    expect(firstStrongDirection('مرحبا! كيف حالك؟')).toBe('rtl');
    expect(firstStrongDirection('שלום')).toBe('rtl');
  });

  it('skips mentions, markup and entities', () => {
    expect(firstStrongDirection('<span class="cometchat-mentions">@John</span> كيف حالك؟')).toBe(
      'rtl'
    );
    expect(firstStrongDirection('<b>&amp;</b> שלום')).toBe('rtl');
  });

  it('returns undefined when there is no strong character, so the text inherits', () => {
    expect(firstStrongDirection('😂 2!')).toBeUndefined();
    expect(firstStrongDirection('10:30?')).toBeUndefined();
    expect(firstStrongDirection('')).toBeUndefined();
  });

  it('treats Arabic-Indic digits, the Arabic comma and combining marks as weak (UAX #9 P2)', () => {
    expect(firstStrongDirection('٣ apples')).toBe('ltr');
    expect(firstStrongDirection('، hello')).toBe('ltr');
    expect(firstStrongDirection('\u064B hello')).toBe('ltr');
    expect(firstStrongDirection('٣٤٥')).toBeUndefined();
    expect(firstStrongDirection('٣ تفاحات')).toBe('rtl');
    expect(firstStrongDirection('\u200F hello')).toBe('rtl');
  });

  it('skips a whole isolate, including one nested in it (Raj F17)', () => {
    // FSI "Alice ⁨Bob⁩ said" PDI, then Hebrew: the inner PDI doesn't end the outer isolate.
    expect(firstStrongDirection('\u2068Alice \u2068Bob\u2069 said\u2069 שלום')).toBe('rtl');
    expect(firstStrongDirection('\u2068שלום \u2067x\u2069 y\u2069 hello')).toBe('ltr');
    // An unclosed isolate is left as it is.
    expect(firstStrongDirection('\u2068hello')).toBe('ltr');
  });

  it('stays fast on deeply nested and unclosed isolates', () => {
    for (const input of [
      '\u2068'.repeat(20000),
      '\u2068a'.repeat(10000) + '\u2069'.repeat(10000),
    ]) {
      const started = performance.now();
      firstStrongDirection(input);
      expect(performance.now() - started).toBeLessThan(100);
    }
  });

  it('skips mentions, including several, in a single pass', () => {
    expect(
      firstStrongDirection(
        '<span class="cometchat-mentions">@John</span> <SPAN class="x cometchat-mentions">@Dan</SPAN> שלום'
      )
    ).toBe('rtl');
    expect(firstStrongDirection('<span class="other">hi</span> שלום')).toBe('ltr');
    expect(firstStrongDirection('<span class="cometchat-mentions">@John</span>')).toBeUndefined();
  });

  it('stays fast on hostile mention markup', () => {
    const inputs = [
      '<span class="cometchat-mention'.repeat(2000),
      '<span class="cometchat-mention">'.repeat(2000),
      `${'<span class="cometchat-mention">@a</span>'.repeat(2000)}<span`,
      `<span class="${'cometchat-mention '.repeat(4000)}`,
    ];
    for (const input of inputs) {
      const started = performance.now();
      firstStrongDirection(input);
      expect(performance.now() - started).toBeLessThan(100);
    }
  });

  it('treats the strong right-to-left punctuation as strong ("؟", "؛", "־")', () => {
    expect(firstStrongDirection('؟ hello')).toBe('rtl');
    expect(firstStrongDirection('؛ hello')).toBe('rtl');
    expect(firstStrongDirection('־ hello')).toBe('rtl');
    // The Arabic comma and Arabic-Indic digits stay weak.
    expect(firstStrongDirection('، ١ hello')).toBe('ltr');
  });

  it('skips isolated names, and keeps an unclosed isolate or "<" as text', () => {
    expect(firstStrongDirection('\u2068George\u2069: مرحبا')).toBe('rtl');
    expect(firstStrongDirection('\u2068\u2069 مرحبا')).toBe('rtl');
    expect(firstStrongDirection('\u2068George: مرحبا')).toBe('ltr');
    expect(firstStrongDirection('<> abc')).toBe('ltr');
    expect(firstStrongDirection('<<b> مرحبا')).toBe('rtl');
  });

  it('gives the same result as the regular expressions it replaces', () => {
    const before = (html: string) => {
      const text = html
        .replace(/\u2068[^\u2069]*\u2069/g, ' ')
        .replace(/<span[^>]*class="[^"]*cometchat-mention[^"]*"[^>]*>[\s\S]*?<\/span>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&[a-z0-9#]+;/gi, ' ');
      for (const char of text) {
        if (
          /[\u200F\u202B\u202E\u2067]/u.test(char) ||
          (/\p{L}/u.test(char) && /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/u.test(char))
        ) {
          return 'rtl';
        }
        if (/[\p{L}\u200E\u202A\u202D\u2066]/u.test(char)) return 'ltr';
      }
      return undefined;
    };
    const parts = ['\u2068', '\u2069', '<', '>', 'a', 'ب', ' ', '&amp;', '1'];
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 3000; i++) {
      let html = '';
      for (let j = Math.floor(random() * 12); j > 0; j--) {
        html += parts[Math.floor(random() * parts.length)] ?? '';
      }
      // A nested isolate is where the scan deliberately differs from the old expression: it ends
      // at its own PDI (tested above).
      if (/\u2068[^\u2069]*\u2068[^\u2069]*\u2069/.test(html)) continue;
      expect(firstStrongDirection(html), JSON.stringify(html)).toBe(before(html));
    }
  });

  it('stays fast on long text with unclosed isolates or "<" (no quadratic rescans)', () => {
    for (const html of ['\u2068a'.repeat(25_000), '<a'.repeat(25_000)]) {
      const start = performance.now();
      firstStrongDirection(html);
      expect(performance.now() - start).toBeLessThan(100);
    }
  });
});
