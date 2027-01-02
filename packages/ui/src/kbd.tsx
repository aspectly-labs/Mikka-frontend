type KeyProps = { 'aria-hidden'?: boolean }

export function Kbd({ children, 'aria-hidden': hidden }: KeyProps & { children: string }) {
  return (
    <kbd
      data-slot="kbd"
      dir="ltr"
      aria-hidden={hidden}
      className="pointer-events-none inline-flex select-none items-center justify-center min-w-5 rounded bg-muted p-0.5 px-1.5 font-sans text-xs font-medium text-muted-foreground"
    >
      {children}
    </kbd>
  )
}

export function KbdGroup({ keys, 'aria-hidden': hidden }: KeyProps & { keys: readonly string[] }) {
  if (keys.length === 1) return <Kbd aria-hidden={hidden}>{keys[0]}</Kbd>
  return (
    <kbd
      data-slot="kbd-group"
      dir="ltr"
      aria-hidden={hidden}
      className="pointer-events-none inline-flex select-none items-center gap-1"
    >
      {keys.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </kbd>
  )
}
