import { describe, expect, it } from 'vitest';
import { isolateEmailsIn } from '../isolateEmails';

const run = (html: string) => {
  const div = document.createElement('div');
  div.innerHTML = html;
  isolateEmailsIn(div);
  return div.innerHTML;
};

describe('isolateEmailsIn (RTL plan RE3.2)', () => {
  it('wraps an email address in <bdi dir="ltr">', () => {
    expect(run('اكتب إلى support@example.com الآن')).toBe(
      'اكتب إلى <bdi dir="ltr">support@example.com</bdi> الآن'
    );
  });

  it('keeps addresses with apostrophes and ampersands whole', () => {
    expect(run("o'neil@x.com and a&amp;b@y.io")).toBe(
      '<bdi dir="ltr">o\'neil@x.com</bdi> and <bdi dir="ltr">a&amp;b@y.io</bdi>'
    );
  });

  it('wraps every address, inside formatting too', () => {
    expect(run('<strong>a.b@x.io</strong>, c+d@y.co.uk')).toBe(
      '<strong><bdi dir="ltr">a.b@x.io</bdi></strong>, <bdi dir="ltr">c+d@y.co.uk</bdi>'
    );
  });

  it('leaves links, code and mentions alone, so mention clicks keep working', () => {
    const html =
      '<a href="mailto:x@y.com">x@y.com</a> <code>a@b.cd</code> <pre><code>c@d.ef</code></pre> ' +
      '<span class="cometchat-mentions" data-uid="u1">@john@acme.com</span>';
    expect(run(html)).toBe(html);
  });

  it('is idempotent', () => {
    const div = document.createElement('div');
    div.innerHTML = 'mail me@x.io';
    isolateEmailsIn(div);
    isolateEmailsIn(div);
    expect(div.querySelectorAll('bdi')).toHaveLength(1);
  });

  it('leaves text without an address unchanged', () => {
    expect(run('hello <b>world</b> @Ana')).toBe('hello <b>world</b> @Ana');
  });
});

describe('isolateEmailsIn — long text', () => {
  it('stays fast on a long run of letters before an "@" (no quadratic backtracking)', () => {
    const div = document.createElement('div');
    div.textContent = 'a'.repeat(40000) + '@';
    const start = performance.now();
    isolateEmailsIn(div);
    expect(performance.now() - start).toBeLessThan(100);
    expect(div.querySelectorAll('bdi')).toHaveLength(0);
  });

  it('still finds an address inside Arabic text', () => {
    const div = document.createElement('div');
    div.textContent = 'راسلني على ali@mail.co.uk شكرا';
    isolateEmailsIn(div);
    expect(div.querySelector('bdi')?.textContent).toBe('ali@mail.co.uk');
  });
});
