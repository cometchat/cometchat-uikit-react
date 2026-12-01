import { describe, it, expect, vi } from 'vitest';
import { localizeDigits } from '../dateFormat.utils';
import { localizeFileSize } from '../localizeFileSize';
import en from '../resources/en-us/translation.json';
import ar from '../resources/ar/translation.json';

const strings =
  (table: Record<string, string>) =>
  (key: string): string =>
    table[key] ?? key;

describe('localizeDigits', () => {
  it('leaves text unchanged in English and without a locale', () => {
    expect(localizeDigits('1:05 / 12:30', 'en-us')).toBe('1:05 / 12:30');
    expect(localizeDigits('2.50', undefined)).toBe('2.50');
  });

  it("writes Arabic digits and the Arabic decimal point for the kit's Arabic locale", () => {
    expect(localizeDigits('1:05 / 12:30', 'ar-u-nu-arab')).toBe('١:٠٥ / ١٢:٣٠');
    expect(localizeDigits('2.50', 'ar-u-nu-arab')).toBe('٢٫٥٠');
  });

  it('changes only a decimal point that sits between digits', () => {
    expect(localizeDigits('Loading... 3.5', 'ar-u-nu-arab')).toBe('Loading... ٣٫٥');
  });

  it('builds the number format once per locale, not on every call (audio playback ticks)', () => {
    const RealNumberFormat = Intl.NumberFormat;
    const construct = vi
      .spyOn(Intl, 'NumberFormat')
      .mockImplementation(
        (...args: ConstructorParameters<typeof Intl.NumberFormat>) => new RealNumberFormat(...args)
      );
    try {
      // Locales no other test in this file uses, so nothing is cached yet.
      for (const [latin, persian] of [
        ['0:00', '۰:۰۰'],
        ['0:01', '۰:۰۱'],
        ['0:02', '۰:۰۲'],
        ['0:03', '۰:۰۳'],
        ['0:04', '۰:۰۴'],
      ] as const) {
        expect(localizeDigits(latin, 'fa-u-nu-arabext')).toBe(persian);
        expect(localizeDigits('1:05', 'en-GB')).toBe('1:05');
        expect(localizeDigits('1:05', 'not a locale')).toBe('1:05');
      }
      expect(construct).toHaveBeenCalledTimes(3);
    } finally {
      construct.mockRestore();
    }
  });
});

describe('localizeFileSize', () => {
  it('reads exactly as before in English', () => {
    for (const size of ['512 B', '1.50 KB', '2.34 MB', '1.20 GB']) {
      expect(localizeFileSize(size, strings(en), 'en-us')).toBe(size);
    }
  });

  it('gives Arabic digits and the Arabic unit', () => {
    expect(localizeFileSize('2.34 MB', strings(ar), 'ar-u-nu-arab')).toBe('٢٫٣٤ ميغابايت');
    expect(localizeFileSize('512 B', strings(ar), 'ar-u-nu-arab')).toBe('٥١٢ بايت');
  });

  it('keeps the English unit when a language has no unit string', () => {
    expect(localizeFileSize('2.34 MB', key => key, 'ar-u-nu-arab')).toBe('٢٫٣٤ MB');
  });

  it('only changes the digits of a size it does not recognise', () => {
    expect(localizeFileSize('', strings(ar), 'ar-u-nu-arab')).toBe('');
    expect(localizeFileSize('2 MiB', strings(ar), 'ar-u-nu-arab')).toBe('٢ MiB');
  });
});
