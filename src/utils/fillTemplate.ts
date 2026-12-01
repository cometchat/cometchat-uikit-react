import { containsRtl, getGlobalLayoutDirection } from './layoutDirection';

/** FIRST STRONG ISOLATE and POP DIRECTIONAL ISOLATE: `<bdi>` for plain text (Unicode UAX #9). */
const FSI = '\u2068';
const PDI = '\u2069';

/**
 * Fill a translated template's `{name}` placeholders, in one pass.
 *
 * WHY THIS EXISTS: chaining `template.replace('{actor}', name).replace('{member}', other)` goes
 * wrong with text people type. A string replacement reads `$&`, `$'`, `` $` `` and `$$` in the
 * value as patterns, so a member named `Al$&ice` shows as `Al{member}ice`; and each later
 * `replace` scans the earlier values, so an actor named `{member}` takes the member's name. Names,
 * captions and message text are all user-controlled. This replaces every placeholder at once, with
 * each value inserted as it is.
 *
 * A placeholder with no value in `values` is left as written.
 *
 * Right-to-left (RE3.2): when the template or a value is in a right-to-left script, or the kit's
 * global layout direction is `rtl`, each value is isolated (FSI...PDI, the plain-text form of
 * `<bdi>`) so a name, file name or number can't reorder the words around it. Otherwise values are
 * inserted exactly as they are, and all-left-to-right output is unchanged.
 */
export function fillTemplate(template: string, values: Record<string, string | number>): string {
  const isolate =
    getGlobalLayoutDirection() === 'rtl' ||
    containsRtl(template) ||
    Object.values(values).some(v => typeof v === 'string' && containsRtl(v));
  return template.replace(/\{([A-Za-z_]+)\}/g, (placeholder: string, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(values, name)) return placeholder;
    const value = String(values[name]);
    return isolate && value !== '' ? `${FSI}${value}${PDI}` : value;
  });
}

/**
 * Isolates `value` (the plain-text form of `<bdi>`) when it or any of the `context` strings has
 * right-to-left text, or the kit's global layout direction is `rtl`. For a name placed next to
 * other text outside a template, such as the "Name: message" subtitle prefix (RE3.2).
 * All-left-to-right text is returned unchanged.
 */
export function isolateForBidi(value: string, ...context: string[]): string {
  return value !== '' &&
    (getGlobalLayoutDirection() === 'rtl' || [value, ...context].some(s => containsRtl(s)))
    ? `${FSI}${value}${PDI}`
    : value;
}
