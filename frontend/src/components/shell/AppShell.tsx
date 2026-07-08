'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, List, BookOpen, Activity, Anchor } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useStats } from '@/lib/api'

interface NavItem {
  href: string
  label: string
  icon: React.ReactNode
  badge?: number
}

function SidebarLink({ href, label, icon, badge }: NavItem) {
  const pathname = usePathname()
  const active = href === '/' ? pathname === '/' : pathname.startsWith(href)

  return (
    <Link
      href={href}
      className={cn(
        'flex items-center gap-3 px-3 py-2 rounded-[var(--radius-md)] text-sm transition-colors',
        active
          ? 'bg-[oklch(0.65_0.20_250/0.15)] text-[oklch(0.65_0.20_250)]'
          : 'text-[oklch(0.58_0.010_250)] hover:text-[oklch(0.95_0.005_250)] hover:bg-[oklch(0.18_0.010_250)]'
      )}
    >
      <span className="w-4 h-4 shrink-0">{icon}</span>
      <span className="flex-1">{label}</span>
      {badge != null && badge > 0 && (
        <span className="text-xs bg-[oklch(0.65_0.20_250)] text-[oklch(0.98_0.005_250)] rounded-full px-1.5 py-0.5 min-w-[1.25rem] text-center">
          {badge}
        </span>
      )}
    </Link>
  )
}

interface AppShellProps {
  children: React.ReactNode
}

export function AppShell({ children }: AppShellProps) {
  const { data: stats } = useStats()

  const navItems: NavItem[] = [
    { href: '/', label: 'Dashboard', icon: <Home className="w-4 h-4" /> },
    { href: '/runs', label: 'Runs', icon: <List className="w-4 h-4" /> },
    { href: '/charters', label: 'Charters', icon: <BookOpen className="w-4 h-4" /> },
    {
      href: '/runs?outcome=running',
      label: 'Active',
      icon: <Activity className="w-4 h-4" />,
      badge: stats?.activeRuns,
    },
  ]

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="w-56 shrink-0 bg-[oklch(0.12_0.015_250)] border-r border-[oklch(0.25_0.010_250)] flex flex-col">
        {/* Logo */}
        <div className="flex items-center gap-2 px-4 py-4 border-b border-[oklch(0.25_0.010_250)]">
          <Anchor className="w-5 h-5 text-[oklch(0.65_0.20_250)]" />
          <span className="font-semibold text-sm tracking-tight text-[oklch(0.95_0.005_250)]">
            hangar-web
          </span>
        </div>

        {/* Nav */}
        <nav className="flex-1 p-3 space-y-0.5">
          {navItems.map((item) => (
            <SidebarLink key={item.href} {...item} />
          ))}
        </nav>

        {/* Footer */}
        <div className="p-3 border-t border-[oklch(0.25_0.010_250)]">
          <p className="text-xs text-[oklch(0.40_0.010_250)]">pi charter runs</p>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        <main className="flex-1 overflow-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
