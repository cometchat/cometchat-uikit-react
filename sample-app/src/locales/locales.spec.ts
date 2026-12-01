import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const srcRoot = resolve(here, '..');
/** The kit's own bundle: the sample app also uses its `sample_*` and shared keys. */
const kitEnUs = resolve(srcRoot, '../../src/resources/CometChatLocalize/resources/en-us/translation.json');

const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;
const locales = readdirSync(here).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5));
const enUs = readJson(join(here, 'en-us.json'));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.(spec|test)\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('sample app translations', () => {
  it('ships the same languages as the kit', () => {
    expect(locales.length).toBe(20);
    const index = readFileSync(join(here, 'index.ts'), 'utf8');
    for (const locale of locales) expect(index).toContain(`'./${locale}.json'`);
  });

  // A key missing from a language shows the English text there.
  it.each(locales)('%s has every key en-us has, and no others', locale => {
    const translations = readJson(join(here, `${locale}.json`));
    // A language may need plural forms English doesn't (Arabic: `_zero`, `_two`, `_few`,
    // `_many`); those are allowed where en-us has the key's `_other` form (utils/localizeCount).
    const isPluralForm = (key: string) => {
      const base = /^(.+)_(zero|two|few|many)$/.exec(key)?.[1];
      return base !== undefined && `${base}_other` in enUs;
    };
    expect(Object.keys(translations).filter(key => !isPluralForm(key)).sort()).toEqual(
      Object.keys(enUs).sort()
    );
    for (const [key, value] of Object.entries(translations)) {
      expect(value.trim(), `${locale}: ${key}`).not.toBe('');
    }
  });

  // RTL QA: the login and app credentials screens, and the group dialogs' screen-reader labels,
  // were English in the Arabic UI.
  it.each([
    'sign_in_to_cometchat',
    'using_sample_users',
    'or',
    'your_uid',
    'enter_your_uid',
    'login',
    'login_failed',
    'change',
    'app_credentials',
    'region',
    'app_id',
    'auth_keys',
    'enter_app_id',
    'enter_auth_key',
    'continue',
    'create_group',
    'close',
    'back',
    'group_type',
  ])('%s is translated into Arabic', key => {
    const ar = readJson(join(here, 'ar.json'));
    expect(ar[key]).toMatch(/[\u0600-\u06FF]/);
  });

  it('defines every key the app asks for', () => {
    const known = { ...readJson(kitEnUs), ...enUs };
    const missing: string[] = [];
    for (const file of sourceFiles(srcRoot)) {
      for (const [, key = ''] of readFileSync(file, 'utf8').matchAll(/getLocalizedString\(\s*'([a-z0-9_]+)'\s*\)/g)) {
        if (!(key in known)) missing.push(`${relative(srcRoot, file)}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  // The app's translations are merged over the kit's, so an unused key with a kit key's name
  // silently replaces the kit's text (the Groups list once read "Select a group from the list…").
  it('overrides a kit key only where the app uses it', () => {
    const kit = readJson(kitEnUs);
    const used = new Set<string>();
    for (const file of sourceFiles(srcRoot)) {
      for (const [, key = ''] of readFileSync(file, 'utf8').matchAll(/getLocalizedString\(\s*'([a-z0-9_]+)'\s*\)/g)) {
        used.add(key);
      }
    }
    const overrides = Object.keys(enUs).filter(key => key in kit && enUs[key] !== kit[key] && !used.has(key));
    expect(overrides).toEqual([]);
  });
});

describe('counts', () => {
  const countKeys = Object.keys(enUs)
    .filter(key => key.endsWith('_other'))
    .map(key => key.slice(0, -'_other'.length));

  // utils/localizeCount picks `<key>_<Intl.PluralRules category>` and falls back to `_other`, so a
  // missing category shows the wrong form (Russian 2-4 once used the 5+ form).
  it.each(locales)('%s has a form for every plural category its counts use', locale => {
    const translations = readJson(join(here, `${locale}.json`));
    const rules = new Intl.PluralRules(locale);
    const categories = new Set(Array.from({ length: 1001 }, (_, n) => rules.select(n)));
    const missing = countKeys.flatMap(key =>
      [...categories]
        .filter(category => !(`${key}_${category}` in translations))
        .map(category => `${key}_${category}`)
    );
    expect(missing).toEqual([]);
  });

  // These languages put the noun in a different form for one than for many; the `_one` form once
  // repeated the plural ("1 Mitglieder hinzufügen").
  it.each(['de', 'es', 'fr', 'it', 'lt', 'nl', 'pt', 'ru', 'sv'])(
    '%s has a singular for one',
    locale => {
      const translations = readJson(join(here, `${locale}.json`));
      for (const key of countKeys) {
        expect(translations[`${key}_one`], `${locale}: ${key}`).not.toBe(
          translations[`${key}_other`]
        );
      }
    }
  );
});

describe('no hard-coded English in the UI', () => {
  const components = sourceFiles(join(srcRoot, 'components')).filter(file => file.endsWith('.tsx'));

  // Screen readers read these; a literal stays English in every language. "CometChat" is a name.
  it('labels, titles, placeholders and alt texts are translated', () => {
    const found: string[] = [];
    for (const file of components) {
      const source = readFileSync(file, 'utf8');
      for (const [attribute] of source.matchAll(/\b(?:aria-label|title|placeholder|alt)="[^"]*[A-Za-z][^"]*"/g)) {
        if (attribute !== 'alt="CometChat"') found.push(`${relative(srcRoot, file)}: ${attribute}`);
      }
      for (const [attribute] of source.matchAll(/\balt=\{`[^`]*[A-Za-z][^`]*`\}/g)) {
        found.push(`${relative(srcRoot, file)}: ${attribute}`);
      }
    }
    expect(found).toEqual([]);
  });

  it.each(['CometChatLogin/CometChatLogin.tsx', 'CometChatCredentials/CometChatCredentials.tsx'])(
    '%s shows no English text of its own',
    file => {
      const source = readFileSync(join(srcRoot, 'components', file), 'utf8');
      // Text between JSX tags; the region codes (US, EU, IN) are codes, not words.
      const text = [...source.matchAll(/>\s*([^<>{}]*[A-Za-z][^<>{}]*?)\s*</g)]
        .map(([, words = '']) => words.trim())
        .filter(words => words && !/^(US|EU|IN)$/.test(words) && !/[=;()]/.test(words));
      expect(text).toEqual([]);
    }
  );
});
