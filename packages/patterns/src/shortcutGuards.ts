export function isImeConfirming(event: {
  keyCode?: number
  nativeEvent?: { isComposing?: boolean }
}): boolean {
  return Boolean(event.nativeEvent?.isComposing || event.keyCode === 229)
}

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
