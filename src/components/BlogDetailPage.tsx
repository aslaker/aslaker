import { useCallback, type ReactNode } from 'react'
import { BlogDetail } from './sections/blog'
import type { Writing } from '../types'

interface BlogDetailPageProps {
  writing: Writing
  relatedWritings: Writing[]
  /** Post body, rendered from the post's Markdown by the Astro page */
  children?: ReactNode
  /** Hero image, an `<img>` with a resized srcset in the Astro page's `hero` slot */
  hero?: ReactNode
}

export function BlogDetailPage({ writing, relatedWritings, children, hero }: BlogDetailPageProps) {
  const handleTagClick = useCallback((tag: string) => {
    // Navigate to blog list with tag filter
    // Using URL params would require more setup, so we'll just go to blog list
    window.location.href = `/blog`
  }, [])

  const handleRelatedPostClick = useCallback((relatedSlug: string) => {
    window.location.href = `/blog/${relatedSlug}`
  }, [])

  const handleBack = useCallback(() => {
    window.location.href = '/blog'
  }, [])

  return (
    <BlogDetail
      writing={writing}
      relatedWritings={relatedWritings}
      onTagClick={handleTagClick}
      onRelatedPostClick={handleRelatedPostClick}
      onBack={handleBack}
      hero={hero}
    >
      {children}
    </BlogDetail>
  )
}
