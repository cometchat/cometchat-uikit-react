/**
 * A count with its noun, in the UI language's grammar: "5 Members", "عضوان" (two members).
 *
 * `key` has a `<key>_<category>` form per plural category the language uses (`Intl.PluralRules`):
 * `_one` and `_other`, plus `_zero`, `_two`, `_few` and `_many` in Arabic, `_few` and `_many` in
 * Russian, and `_few` in Lithuanian. Each form is the whole phrase with `{{count}}` for the number;
 * a missing form falls back to `<key>_other`.
 */
export function localizeCount(
  localize: (key: string) => string,
  language: string,
  key: string,
  count: number,
  formattedCount = String(count)
): string {
  let category = 'other';
  try {
    category = new Intl.PluralRules(language || 'en').select(count);
  } catch {
    category = count === 1 ? 'one' : 'other';
  }
  const pick = (candidate: string): string => {
    const text = localize(candidate);
    return text && text !== candidate ? text : '';
  };
  const text = pick(`${key}_${category}`) || pick(`${key}_other`) || formattedCount;
  return text.replace(/\{\{count\}\}/g, formattedCount);
}
