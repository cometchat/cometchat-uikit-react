/**
 * A count with its noun, in the UI language's grammar: "5 Members", "عضوان" (two members).
 *
 * `key` has a `<key>_<category>` form for each plural category the language uses
 * (`Intl.PluralRules`): English and most languages need `_one` and `_other`; Arabic also uses
 * `_zero`, `_two`, `_few` and `_many` (11 members is "١١ عضوًا", 3 members "٣ أعضاء"). Each form is
 * the whole phrase, with `{{count}}` where the number goes, so a language can drop the number
 * ("عضو واحد") or put it anywhere. A missing form falls back to `<key>_other`.
 *
 * @internal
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
  const legacy = legacyCount(localize, key, category, count, formattedCount);
  if (legacy !== undefined) return legacy;
  const pick = (candidate: string): string => {
    const text = localize(candidate);
    return text && text !== candidate ? text : '';
  };
  const text = pick(`${key}_${category}`) || pick(`${key}_other`) || formattedCount;
  return text.replace(/\{\{count\}\}/g, formattedCount);
}

/**
 * The single and plural word each count was written with before the plural keys (7.3 and
 * earlier), as "<count> <word>".
 */
const LEGACY_COUNT_KEYS: Record<string, readonly [string, string]> = {
  group_member_count: ['message_header_member', 'message_header_members'],
  thread_reply_count: ['thread_reply', 'thread_replies'],
  thread_view_reply_count: ['thread_view_reply', 'thread_view_replies'],
  last_seen_minutes_ago: ['message_header_minute_ago', 'message_header_minutes_ago'],
  last_seen_hours_ago: ['message_header_hour_ago', 'message_header_hours_ago'],
};

/** The translate function of a CometChatLocalize instance carries this lookup. */
interface OwnLanguageLookup {
  lookupOwnLanguage?: (key: string) => { text: string; custom: boolean } | undefined;
}

/**
 * The count as 7.3 wrote it, when that's what the app's own strings ask for:
 * - a language the app added (`addTranslation`) has the old word but not the plural keys
 *   (a custom 'pl' with `message_header_members`): its word, not the English fallback;
 * - the app changed the old word (`thread_replies: 'Comments'`) and not the plural keys:
 *   its word, not the kit's new wording.
 * Otherwise undefined, and the plural keys apply.
 */
function legacyCount(
  localize: (key: string) => string,
  key: string,
  category: string,
  count: number,
  formattedCount: string
): string | undefined {
  const lookup = (localize as OwnLanguageLookup).lookupOwnLanguage;
  const words = LEGACY_COUNT_KEYS[key];
  if (!lookup || !words) return undefined;
  const old = lookup(count === 1 ? words[0] : words[1]);
  if (!old) return undefined;
  const current = lookup(`${key}_${category}`) ?? lookup(`${key}_other`);
  if (!current || (old.custom && !current.custom)) return `${formattedCount} ${old.text}`;
  return undefined;
}
