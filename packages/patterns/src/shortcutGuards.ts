export function shortcutIsReserved(): boolean {
  // UI SDK can keep a dismissed picker mounted for typeahead.
  return (
    document.documentElement.dataset.recordingShortcut === 'true' ||
    Boolean(
      document.querySelector(
        ':is(dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]):not([hidden], [data-closed])',
      ),
    )
  )
}
