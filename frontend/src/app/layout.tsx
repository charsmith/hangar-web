import type { Metadata } from 'next'
import './globals.css'
import { AppShell } from '@/components/shell/AppShell'
import { SWRProvider } from '@/lib/SWRProvider'
import { RefreshProvider } from '@/lib/RefreshProvider'

export const metadata: Metadata = {
  title: {
    default: 'hangar-web',
    template: '%s | hangar-web',
  },
  description: 'pi charter run dashboard',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body>
        <SWRProvider>
          <RefreshProvider>
            <AppShell>{children}</AppShell>
          </RefreshProvider>
        </SWRProvider>
      </body>
    </html>
  )
}
