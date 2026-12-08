import React, { memo } from 'react';
import Ltr from './Ltr';
import { colors, numberScale } from './theme';

/** '#0428' (at least 4 digits). Display only. */
export function formatTicket(n) {
  return `#${String(n).padStart(4, '0')}`;
}

/**
 * PD-037 — Big ticket number (96 sp on the ticket, 72 sp on the duplicate
 * card). Always LTR, Latin, tabular. The ticket number is the only thing a
 * public display may show by default (CLAUDE.md).
 */
function TicketNumber({
  number,
  variant = 'ticket',
  color = colors.primary,
  testID,
}) {
  const s = numberScale[variant === 'dup' ? 'dupTicket' : 'ticket'];
  return (
    <Ltr
      size={s.size}
      lh={s.lh}
      color={color}
      align="center"
      testID={testID}
      accessibilityRole="text"
    >
      {formatTicket(number)}
    </Ltr>
  );
}

export default memo(TicketNumber);
