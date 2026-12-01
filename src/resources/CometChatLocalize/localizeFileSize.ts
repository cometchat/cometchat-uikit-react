import { localizeDigits } from './dateFormat.utils';

const UNIT = /^([0-9.]+) (B|KB|MB|GB)$/;

/**
 * A file size the kit formatted ("2.50 MB") in the UI language: its digits and its unit
 * ("٢٫٥٠ ميغابايت" in Arabic), from the `file_size_b`, `file_size_kb`, `file_size_mb` and
 * `file_size_gb` strings. English reads exactly as before. Anything else is only given the
 * locale's digits.
 *
 * @internal
 */
export function localizeFileSize(
  size: string,
  localize: (key: string) => string,
  locale?: string
): string {
  const match = UNIT.exec(size);
  if (!match) return localizeDigits(size, locale);
  const [, value = '', unit = ''] = match;
  const key = `file_size_${unit.toLowerCase()}`;
  const template = localize(key);
  const digits = localizeDigits(value, locale);
  // The value is only digits, so it goes in as it is, with no isolation marks around it.
  return template && template !== key ? template.split('{size}').join(digits) : `${digits} ${unit}`;
}
