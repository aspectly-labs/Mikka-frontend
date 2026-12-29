import type { Components } from 'streamdown/core'
import { isSafeArtifactMarkdownHref } from '../artifactHelpers'

export const markdownLinks: Components = {
  img: () => null,
  a: ({ href, children }) =>
    isSafeArtifactMarkdownHref(href) ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium underline underline-offset-2 wrap-anywhere"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
}
