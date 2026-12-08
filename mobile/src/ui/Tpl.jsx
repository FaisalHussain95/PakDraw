import React from 'react';
import Ltr from './Ltr';

/** Plain-string fill of a `{n}` template (accessibility labels, tests). */
export function fillTemplate(template, n) {
  return String(template).split('{n}').join(String(n));
}

/**
 * D-29 / PD-039 — Inline parts of a `{n}` template, for use INSIDE a <Txt>:
 * the text pieces stay in the parent's language and font, the number is a
 * nested <Ltr> (Latin font, LTR). Ages are never hard-coded in strings.
 */
export default function Tpl({ template, n, size, lh, color, testID }) {
  const pieces = String(template).split('{n}');
  return pieces.map((piece, i) => (
    <React.Fragment key={i}>
      {piece}
      {i < pieces.length - 1 ? (
        <Ltr size={size} lh={lh} color={color} testID={testID}>
          {String(n)}
        </Ltr>
      ) : null}
    </React.Fragment>
  ));
}
