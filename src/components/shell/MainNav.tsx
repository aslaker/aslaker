import type { NavigationItem } from '../../types'

interface MainNavProps {
  items: NavigationItem[]
  onNavigate?: (href: string) => void
}

export function MainNav({ items, onNavigate }: MainNavProps) {
  return (
    <nav className="flex items-center gap-1">
      {items.map((item) => (
        <a
          key={item.href}
          href={item.href}
          aria-current={item.isActive ? 'true' : undefined}
          onClick={(e) => {
            if (onNavigate) {
              e.preventDefault()
              onNavigate(item.href)
            }
          }}
          className={`
            group relative px-3 py-2 text-sm font-medium transition-colors font-heading
            ${
              item.isActive
                ? ''
                : 'text-zinc-400 hover:text-zinc-100'
            }
          `}
          style={item.isActive ? { color: 'var(--theme-primary)' } : undefined}
        >
          {item.label}
          {/* Grows in for the section in view (scrollspy); peeks in on hover. */}
          <span
            aria-hidden="true"
            className={`absolute bottom-0 left-3 right-3 h-0.5 origin-left transition-[scale,opacity,box-shadow] duration-300 ease-[var(--ease-out-soft)] ${
              item.isActive ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-50 group-hover:scale-x-100'
            }`}
            style={{
              backgroundColor: 'var(--theme-primary)',
              boxShadow: item.isActive ? '0 0 10px rgba(var(--theme-primary-rgb), 0.8)' : 'none',
            }}
          />
        </a>
      ))}
    </nav>
  )
}
