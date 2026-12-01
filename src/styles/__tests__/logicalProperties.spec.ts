/**
 * Right-to-left layouts mirror only what is written with logical properties.
 *
 * `margin-inline-start`, `padding-inline-end`, `inset-inline-start`, `border-inline-start`,
 * `text-align: start` follow the direction; `margin-left`, `padding-right`, `left`, `right`,
 * `border-left`, `float: left` and `text-align: left` stay put, so a component that uses them
 * comes out half-mirrored in RTL.
 *
 * A four-value `margin`, `padding`, `scroll-margin`, `scroll-padding` or `inset` whose right and
 * left differ (`margin: 0 8px 0 0`) is physical too. With one, two or three values right and left
 * are the same, so it mirrors as it is.
 *
 * The physical declarations left are deliberate: centring (`left: 50%`), full-width boxes
 * (`left: 0; right: 0`), audio and video players that are always left to right, popover arrows,
 * and the RTL alignment rules themselves. `physical-properties.baseline.json` lists them per
 * stylesheet, so a new one fails even where another was removed: remove a line when you remove
 * one. A new one needs the logical property instead, or, when it must stay physical, a line in
 * the baseline and a comment.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import baseline from './physical-properties.baseline.json';

const SRC = join(__dirname, '../..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return name.endsWith('.css') ? [path] : [];
  });
}

const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * Physical left/right declarations: the box properties by name, and `float`, `clear` and
 * `text-align` only with a left or right value.
 */
const PHYSICAL =
  /(?<![-\w])((?:scroll-)?margin-(?:left|right)|(?:scroll-)?padding-(?:left|right)|border-(?:left|right)(?:-[a-z]+)?|left|right|float|clear|text-align)\s*:\s*([^;{}]+)/g;

/** Shorthands whose four values are top, right, bottom, left. */
const SIDES_SHORTHAND = /(?<![-\w])((?:scroll-)?margin|(?:scroll-)?padding|inset)\s*:\s*([^;{}]+)/g;

/** A value's space-separated parts, keeping `var(…)` and `calc(…)` whole. */
function valueParts(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let part = '';
  for (const ch of value.replace(/!important\s*$/, '').trim()) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (part) parts.push(part);
      part = '';
    } else {
      part += ch;
    }
  }
  if (part) parts.push(part);
  return parts;
}

export function physicalDeclarations(css: string): string[] {
  const text = withoutComments(css);
  const sides = [...text.matchAll(PHYSICAL)]
    .map(([, property = '', value = '']) => ({ property, value: value.trim() }))
    .filter(
      ({ property, value }) =>
        !['float', 'clear', 'text-align'].includes(property) || /^(left|right)\b/.test(value)
    );
  const shorthands = [...text.matchAll(SIDES_SHORTHAND)]
    .map(([, property = '', value = '']) => ({ property, value: value.trim() }))
    .filter(({ value }) => {
      const parts = valueParts(value);
      return parts.length === 4 && parts[1] !== parts[3];
    });
  return [...sides, ...shorthands].map(
    ({ property, value }) => `${property}: ${value.replace(/\s+/g, ' ')}`
  );
}

describe('logical properties', () => {
  it('finds physical declarations and leaves logical ones alone', () => {
    expect(
      physicalDeclarations(`
        .a { margin-right: 8px; margin-inline-end: 8px; /* left: 0 */ }
        .b { inset-inline-start: 0; left: 50%; text-align: start; text-align: right; }
        .c { border-left-color: red; float: none; float: left; transform-origin: left; }
      `)
    ).toEqual([
      'margin-right: 8px',
      'left: 50%',
      'text-align: right',
      'border-left-color: red',
      'float: left',
    ]);
  });

  it('finds four-value shorthands whose right and left differ, and scroll-margin/padding sides', () => {
    expect(
      physicalDeclarations(`
        .a { margin: 0 8px 0 0; padding: 0 0 0 12px !important; inset: 0 auto 0 0; }
        .b { scroll-padding: 0 4px 0 0; scroll-margin-left: 4px; scroll-padding-right: 2px; }
        .c { margin: 0 var(--x, 4px) 0 calc(2px + 2px); padding: 4px 8px 4px 8px; }
        .d { margin: 0; margin: 0 8px; padding: 2px 8px 4px; inset: 0; scroll-margin: 1px 2px; }
        .e { margin-block: 0 8px; padding-inline: 0 12px; --x-margin: 0 8px 0 0; }
      `)
    ).toEqual([
      'scroll-margin-left: 4px',
      'scroll-padding-right: 2px',
      'margin: 0 8px 0 0',
      'padding: 0 0 0 12px !important',
      'inset: 0 auto 0 0',
      'scroll-padding: 0 4px 0 0',
      'margin: 0 var(--x, 4px) 0 calc(2px + 2px)',
    ]);
  });

  it('lists the physical declarations left in each stylesheet, so a new one fails even where another was removed', () => {
    const found = Object.fromEntries(
      files(SRC)
        .map(
          path =>
            [relative(SRC, path), physicalDeclarations(readFileSync(path, 'utf8')).sort()] as const
        )
        .filter(([, declarations]) => declarations.length > 0)
        .sort(([a], [b]) => a.localeCompare(b))
    );
    expect(found).toEqual(baseline);
  });
});
