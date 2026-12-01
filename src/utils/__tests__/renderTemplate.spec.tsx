import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderTemplate } from '../renderTemplate';

const html = (nodes: React.ReactNode) => render(<p>{nodes}</p>).container.innerHTML;

describe('renderTemplate (RTL plan RE3.2)', () => {
  it('puts each value in its own <bdi>', () => {
    expect(html(renderTemplate('{first} and {second} are typing', { first: 'سارة', second: 'Bob' }))).toBe(
      '<p><bdi>سارة</bdi> and <bdi>Bob</bdi> are typing</p>'
    );
  });

  it('adds the class to each value and keeps text after the last placeholder', () => {
    expect(html(renderTemplate('{name} يكتب', { name: 'Ana' }, 'who'))).toBe(
      '<p><bdi class="who">Ana</bdi> يكتب</p>'
    );
  });

  it('leaves a placeholder without a value as written', () => {
    expect(html(renderTemplate('{name} and {other}', { name: 'Ana' }))).toBe(
      '<p><bdi>Ana</bdi> and {other}</p>'
    );
  });
});
