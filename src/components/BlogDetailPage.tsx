import { useCallback, type ReactNode } from 'react'
import { BlogDetail } from './sections/blog'
import type { Writing } from '../types'

interface BlogDetailPageProps {
  writing: Writing
  relatedWritings: Writing[]
  /** Post body, rendered from Portable Text by the Astro page */
  children?: ReactNode
}

export function BlogDetailPage({ writing, relatedWritings, children }: BlogDetailPageProps) {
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
    >
      {children}
    </BlogDetail>
  )
}
