import { describe, it, expect, afterEach } from 'vitest';
import { fillTemplate, isolateForBidi } from '../fillTemplate';
import { setGlobalLayoutDirection } from '../layoutDirection';

describe('fillTemplate', () => {
  it('fills every placeholder', () => {
    expect(fillTemplate('{actor} made {member} {scope}', { actor: 'Alice', member: 'Bob', scope: 'Admin' })).toBe(
      'Alice made Bob Admin'
    );
  });

  it('fills a placeholder each time it appears', () => {
    expect(fillTemplate('{name}, {name}!', { name: 'Ada' })).toBe('Ada, Ada!');
  });

  it('inserts numbers as text', () => {
    expect(fillTemplate('{count} replies', { count: 3 })).toBe('3 replies');
  });

  it.each(['$&', '$`', "$'", '$$', '$1', "Al$&ice $`x$'y$$z"])('keeps %s in a value as typed', value => {
    expect(fillTemplate('Hello {name}', { name: value })).toBe(`Hello ${value}`);
  });

  it("never fills a placeholder that a value brings in", () => {
    expect(fillTemplate('{actor} kicked {member}', { actor: '{member}', member: 'Carl' })).toBe('{member} kicked Carl');
  });

  it('leaves a placeholder with no value as written', () => {
    expect(fillTemplate('{name} reacted with {emoji}', { name: 'Ada' })).toBe('Ada reacted with {emoji}');
  });

  it('removes a placeholder whose value is empty', () => {
    expect(fillTemplate('Up to {count} files', { count: '' })).toBe('Up to  files');
  });
});

describe('fillTemplate in right-to-left text (RTL plan RE3.2)', () => {
  const FSI = '\u2068';
  const PDI = '\u2069';

  it('leaves all-left-to-right text exactly as before', () => {
    expect(fillTemplate('{actor} added {member}', { actor: 'Alice', member: 'Bob' })).toBe(
      'Alice added Bob'
    );
  });

  it('isolates each value when the template is right-to-left', () => {
    expect(fillTemplate('{actor} أضاف {member}', { actor: 'Alice', member: 'Bob (QA)' })).toBe(
      `${FSI}Alice${PDI} أضاف ${FSI}Bob (QA)${PDI}`
    );
  });

  it('isolates each value when a value is right-to-left', () => {
    expect(fillTemplate('{name} joined', { name: 'سارة' })).toBe(`${FSI}سارة${PDI} joined`);
  });

  it('isolates numbers in a right-to-left template too, but not empty values', () => {
    expect(fillTemplate('{count} ردود{none}', { count: 3, none: '' })).toBe(`${FSI}3${PDI} ردود`);
  });
});

describe('isolateForBidi (RTL plan RE3.2)', () => {
  it('returns all-left-to-right text unchanged', () => {
    expect(isolateForBidi('Alice', 'hello there')).toBe('Alice');
  });

  it('isolates a name next to right-to-left text, or a right-to-left name', () => {
    expect(isolateForBidi('Bob (QA)', 'مرحبا')).toBe('\u2068Bob (QA)\u2069');
    expect(isolateForBidi('سارة')).toBe('\u2068سارة\u2069');
  });

  it('leaves an empty value empty', () => {
    expect(isolateForBidi('', 'مرحبا')).toBe('');
  });
});

describe('fillTemplate under a global rtl layout (RE3.2)', () => {
  afterEach(() => {
    setGlobalLayoutDirection('auto');
  });

  it('isolates values in left-to-right text too, so an English UI in RTL keeps its order', () => {
    setGlobalLayoutDirection('rtl');
    expect(fillTemplate('{actor} removed {member}', { actor: 'Alice', member: 'Bob (QA)' })).toBe(
      '\u2068Alice\u2069 removed \u2068Bob (QA)\u2069'
    );
    expect(isolateForBidi('Bob (QA)', 'hi')).toBe('\u2068Bob (QA)\u2069');
  });
});
