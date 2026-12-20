import type { HTMLAttributes } from 'react';

// The same caption identifies the desktop column and its field on a narrow screen.
export function cardColumn(title: string) {
  return {
    title,
    onCell: () => ({ 'data-label': title }) as HTMLAttributes<HTMLTableCellElement>,
  };
}
