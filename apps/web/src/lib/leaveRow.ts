/**
 * Call it with the pressed button before its row (`data-row`) goes away, or the browser drops the
 * focus. It goes to the next row, else to the one before, else to the first button after the rows.
 */
export function leaveRow(button: HTMLElement) {
  const row = button.closest<HTMLElement>('[data-row]');
  if (!row) throw new Error('leaveRow needs a button inside a data-row'); // G21
  const other = [row.nextElementSibling, row.previousElementSibling].find((sibling) =>
    sibling?.matches('[data-row]'),
  );
  const target = other
    ? // the row itself when it can take the focus: a screen reader then says which one it is
      other.matches('[tabindex]')
      ? other
      : other.querySelector('button')
    : [...document.querySelectorAll('button:not(:disabled)')].find(
        (one) => row.compareDocumentPosition(one) === Node.DOCUMENT_POSITION_FOLLOWING,
      );
  (target as HTMLElement | null | undefined)?.focus();
}
