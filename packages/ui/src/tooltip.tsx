import { createContext, isValidElement, useContext, useMemo, type ReactNode } from 'react'
import { Tooltip as Primitive, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip'
import { KbdGroup } from './kbd'

type TooltipConfig = {
  delay: number
  closeDelay: number
  disabled: boolean
}

const defaultConfig: TooltipConfig = {
  delay: 300,
  closeDelay: 0,
  disabled: false,
}

const TooltipContext = createContext<TooltipConfig>(defaultConfig)

export function TooltipProvider({
  delay = defaultConfig.delay,
  closeDelay = defaultConfig.closeDelay,
  disabled = defaultConfig.disabled,
  children,
}: {
  delay?: number
  closeDelay?: number
  disabled?: boolean
  children: ReactNode
}) {
  const value = useMemo(() => ({ delay, closeDelay, disabled }), [delay, closeDelay, disabled])
  return <TooltipContext.Provider value={value}>{children}</TooltipContext.Provider>
}

export function Tooltip({
  content,
  shortcut,
  side = 'top',
  align = 'center',
  sideOffset = 6,
  delay,
  closeDelay,
  disabled,
  open,
  defaultOpen,
  onOpenChange,
  toggleable,
  closeOnPress,
  type,
  children,
}: {
  content: ReactNode
  shortcut?: readonly string[]
  side?: 'top' | 'bottom' | 'left' | 'right'
  align?: 'start' | 'center' | 'end'
  sideOffset?: number
  delay?: number
  closeDelay?: number
  disabled?: boolean
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  toggleable?: boolean
  closeOnPress?: boolean
  type?: 'description' | 'label'
  children: ReactNode
}) {
  const config = useContext(TooltipContext)
  return (
    <Primitive
      delay={delay ?? config.delay}
      closeDelay={closeDelay ?? config.closeDelay}
      disabled={disabled ?? config.disabled}
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}
      toggleable={toggleable}
      closeOnPress={closeOnPress}
      type={type}
    >
      {isValidElement(children) ? (
        <TooltipTrigger render={children} />
      ) : (
        <TooltipTrigger
          data-slot="tooltip-trigger"
          className="inline-flex items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {children}
        </TooltipTrigger>
      )}
      <TooltipContent
        data-slot="tooltip-content"
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={8}
        className="z-50 inline-flex max-w-xs items-center gap-2 rounded-md bg-foreground px-2.5 py-1.5 text-xs font-medium text-background shadow-md outline-none"
      >
        <span data-slot="tooltip-text">{content}</span>
        {shortcut && shortcut.length > 0 && <KbdGroup keys={shortcut} aria-hidden />}
      </TooltipContent>
    </Primitive>
  )
}
