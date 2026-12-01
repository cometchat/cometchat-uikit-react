import React from 'react';
import type { ReactNode } from 'react';

/**
 * Renders a translated template's `{name}` placeholders as React nodes, with each value in its
 * own `<bdi>` (RTL plan RE3.2), so a name in another script can't reorder the words around it
 * and the value can be styled on its own. Text-only callers use `fillTemplate`.
 *
 * A placeholder with no value in `values` is left as written.
 *
 * @param template The translated template, e.g. `'{first} and {second} are typing'`.
 * @param values The values by placeholder name.
 * @param valueClassName Optional class for each value's `<bdi>`.
 */
export function renderTemplate(
  template: string,
  values: Record<string, string | number>,
  valueClassName?: string
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  const placeholder = /\{([A-Za-z_]+)\}/g;
  for (let m = placeholder.exec(template); m; m = placeholder.exec(template)) {
    const name = m[1] ?? '';
    if (!Object.prototype.hasOwnProperty.call(values, name)) continue;
    if (m.index > last) nodes.push(template.slice(last, m.index));
    nodes.push(
      <bdi key={`${name}-${String(m.index)}`} className={valueClassName}>
        {String(values[name])}
      </bdi>
    );
    last = m.index + m[0].length;
  }
  if (last < template.length) nodes.push(template.slice(last));
  return nodes;
}
