/**
 * Keeps email addresses left-to-right inside message text (RTL plan RE3.2).
 *
 * Message text takes each paragraph's direction from its own content, so an English message stays
 * left-to-right in an RTL chat and an Arabic one right-to-left. An email address inside
 * right-to-left text can still be split and reordered at its punctuation, so it is wrapped in
 * `<bdi dir="ltr">`. Code and links are isolated in CSS (CometChatTextBubble.css).
 *
 * Works on the rendered DOM, after the formatters and the sanitizer: it reads text nodes (already
 * unescaped) and never touches markup, attributes, links, code or mentions.
 */

// Linear time: the lookbehind starts a match only at the beginning of an address, and every
// part is bounded, so a long run of letters followed by "@" is not rescanned from each position.
const EMAIL =
  /(?<![\p{L}\p{N}._%+'&-])[\p{L}\p{N}._%+'&-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63})*\.\p{L}{2,63}/gu;
const SKIP = 'a, code, pre, bdi, .cometchat-mentions';

/** Wraps every email address in the text under `root` in `<bdi dir="ltr">`. Idempotent. */
export function isolateEmailsIn(root: Element): void {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (!text.data.includes('@')) continue;
    if (text.parentElement?.closest(SKIP)) continue;
    EMAIL.lastIndex = 0;
    if (EMAIL.test(text.data)) targets.push(text);
  }
  for (const text of targets) {
    const fragment = doc.createDocumentFragment();
    let last = 0;
    EMAIL.lastIndex = 0;
    for (let m = EMAIL.exec(text.data); m; m = EMAIL.exec(text.data)) {
      if (m.index > last) fragment.append(text.data.slice(last, m.index));
      const bdi = doc.createElement('bdi');
      bdi.setAttribute('dir', 'ltr');
      bdi.textContent = m[0];
      fragment.append(bdi);
      last = m.index + m[0].length;
    }
    if (last < text.data.length) fragment.append(text.data.slice(last));
    text.replaceWith(fragment);
  }
}
