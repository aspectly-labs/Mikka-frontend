import { useLayoutEffect } from 'react'

function applyTheme(root: HTMLElement, dark: boolean) {
  if (root.classList.contains('dark') === dark) return
  root.classList.toggle('dark', dark)
  // Switch foreground and background together without interrupting motion or loading indicators.
  for (const animation of root.getAnimations({ subtree: true })) {
    if (animation instanceof CSSTransition && animation.transitionProperty.endsWith('color'))
      animation.finish()
  }
}

export function useDocumentTheme(systemDark: boolean, dark: boolean) {
  useLayoutEffect(() => {
    const root = document.documentElement
    applyTheme(root, dark)
    return () => applyTheme(root, systemDark)
  }, [systemDark, dark])
}
