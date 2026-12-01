import { describe, expect, it } from 'vitest';
import { CometChatLocalize } from '../CometChatLocalize';
import { localizeCount } from '../localizeCount';

const t = (language: string) => {
  const localize = new CometChatLocalize({ language });
  return (key: string) => localize.getLocalizedString(key);
};

describe('localizeCount', () => {
  // Arabic: 0 and 100+ take the singular, 1 and 2 have their own words, 3–10 the plural, 11–99
  // the singular with tanween ("Arabic counts use the wrong word form" in the RTL review).
  it.each([
    [0, '0 عضو'],
    [1, 'عضو واحد'],
    [2, 'عضوان'],
    [5, '5 أعضاء'],
    [11, '11 عضوًا'],
    [100, '100 عضو'],
  ])('Arabic: %i members reads "%s"', (count, expected) => {
    expect(localizeCount(t('ar'), 'ar', 'group_member_count', count)).toBe(expected);
  });

  it.each([
    ['last_seen_minutes_ago', 1, 'منذ دقيقة'],
    ['last_seen_minutes_ago', 2, 'منذ دقيقتين'],
    ['last_seen_minutes_ago', 7, 'منذ 7 دقائق'],
    ['last_seen_minutes_ago', 45, 'منذ 45 دقيقة'],
    ['last_seen_hours_ago', 2, 'منذ ساعتين'],
    ['thread_reply_count', 2, 'ردّان'],
  ])('Arabic: %s for %i reads "%s"', (key, count, expected) => {
    expect(localizeCount(t('ar'), 'ar', key, count)).toBe(expected);
  });

  it('puts the formatted number in the phrase (Arabic digits)', () => {
    expect(localizeCount(t('ar'), 'ar', 'group_member_count', 5, '٥')).toBe('٥ أعضاء');
  });

  it('keeps English and other languages as they were: number, then word', () => {
    expect(localizeCount(t('en-us'), 'en-us', 'group_member_count', 1)).toBe('1 Member');
    expect(localizeCount(t('en-us'), 'en-us', 'group_member_count', 2)).toBe('2 Members');
    expect(localizeCount(t('de'), 'de', 'group_member_count', 3)).toBe('3 Mitglieder');
  });

  it('uses the _other form when a language has no form for the category', () => {
    // Russian has "few" for 2, but only _one/_other are translated here.
    const other = t('ru')('group_member_count_other');
    expect(localizeCount(t('ru'), 'ru', 'group_member_count', 2)).toBe(other.replace('{{count}}', '2'));
  });

  // The RTL review (round 2): the "one" form was the verb "Reply" in several languages, Russian
  // and Lithuanian had no 2-4 or 5+ forms, and "last seen" put the number before "vor"/"hace".
  it('a reply count is a noun in every form, with Russian and Lithuanian plural forms', () => {
    const replies = (language: string, n: number) =>
      localizeCount(t(language), language, 'thread_reply_count', n, String(n));
    expect(replies('fr', 0)).toBe('0 Réponse');
    expect(replies('pt', 1)).toBe('1 Resposta');
    expect(replies('ru', 21)).toBe('21 Ответ');
    expect(replies('ru', 3)).toBe('3 Ответа');
    expect(replies('ru', 5)).toBe('5 Ответов');
    expect(replies('lt', 0)).toBe('0 Atsakymų');
    expect(replies('lt', 7)).toBe('7 Atsakymai');
    expect(replies('ar', 2)).toBe('ردّان');
    expect(replies('en-us', 1)).toBe('1 Reply');
    expect(replies('en-us', 0)).toBe('0 Replies');
  });

  it('"last seen" puts the number inside the phrase, once', () => {
    const minutes = (language: string, n: number) =>
      localizeCount(t(language), language, 'last_seen_minutes_ago', n, String(n));
    expect(minutes('de', 5)).toBe('vor 5 Minuten');
    expect(minutes('es', 1)).toBe('hace 1 minuto');
    expect(minutes('sv', 1)).toBe('1 minut sedan');
    expect(minutes('ru', 5)).toBe('5 минут назад');
    expect(minutes('en-us', 5)).toBe('5 minutes ago');
  });
});

describe("localizeCount keeps an app's own strings from before the plural keys (Prajwal, Raj F2)", () => {
  it('a language the app added with only the old words uses them, not the English fallback', () => {
    const localize = new CometChatLocalize({ language: 'pl' });
    localize.addTranslation({
      pl: { message_header_members: 'Członkowie', thread_reply: 'Odpowiedź' },
    });
    expect(localizeCount(localize.t, 'pl', 'group_member_count', 5)).toBe('5 Członkowie');
    expect(localizeCount(localize.t, 'pl', 'thread_reply_count', 1)).toBe('1 Odpowiedź');
    // A count the app gave no word for still reads in the fallback language's plural form.
    expect(localizeCount(localize.t, 'pl', 'thread_view_reply_count', 5)).toBe('5 Replies');
  });

  it("an app's changed old word wins over the kit's new wording", () => {
    const localize = new CometChatLocalize({ language: 'en-us' });
    localize.addTranslation({ 'en-us': { thread_replies: 'Comments' } });
    expect(localizeCount(localize.t, 'en-us', 'thread_reply_count', 3)).toBe('3 Comments');
    // The singular wasn't changed: the kit's own form.
    expect(localizeCount(localize.t, 'en-us', 'thread_reply_count', 1)).toBe('1 Reply');
  });

  it("but an app's changed plural key wins over its changed old word", () => {
    const localize = new CometChatLocalize({ language: 'en-us' });
    localize.addTranslation({
      'en-us': { thread_replies: 'Comments', thread_reply_count_other: '{{count}} Answers' },
    });
    expect(localizeCount(localize.t, 'en-us', 'thread_reply_count', 3)).toBe('3 Answers');
  });

  it('built-in languages are unchanged', () => {
    const ar = new CometChatLocalize({ language: 'ar' });
    expect(localizeCount(ar.t, 'ar', 'group_member_count', 2)).toBe(
      ar.t('group_member_count_two').replace('{{count}}', '2')
    );
    const en = new CometChatLocalize({ language: 'en-us' });
    expect(localizeCount(en.t, 'en-us', 'group_member_count', 5)).toBe('5 Members');
  });
});
