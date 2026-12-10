import { useEffect, useState, type ReactNode } from 'react'
import { checkAiEngineHealth } from '../../services/api'
import { fetchActivityEvents } from '../../services/claimsService'
import type { ActivityEvent, AiEngineStatus } from '../../types/claim'
import { Header } from './Header'
import { Sidebar } from './Sidebar'

interface AppLayoutProps {
  title: string
  subtitle?: string
  children: ReactNode
}

export function AppLayout({ title, subtitle, children }: AppLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [recentEvents, setRecentEvents] = useState<ActivityEvent[]>([])
  const [engineStatus, setEngineStatus] = useState<AiEngineStatus>({
    operational: false,
    provider: 'unavailable',
    modelName: 'glm-ocr',
    message: 'Checking AI Engine...',
    checkedAt: new Date().toISOString(),
  })

  useEffect(() => {
    let mounted = true
    checkAiEngineHealth().then((status) => {
      if (mounted) setEngineStatus(status)
    })
    fetchActivityEvents()
      .then((events) => {
        if (mounted) setRecentEvents(events)
      })
      .catch(() => {
        if (mounted) setRecentEvents([])
      })
    return () => {
      mounted = false
    }
  }, [title])

  return (
    <div className="min-h-screen flex bg-[#F7F9FC] text-[#172B45]">
      <Sidebar
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        engineStatus={engineStatus}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <Header
          title={title}
          subtitle={subtitle}
          onOpenMobileMenu={() => setMobileOpen(true)}
          recentEvents={recentEvents}
          engineStatus={engineStatus}
        />
        <main className="flex-1 p-4 lg:p-6 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>
    </div>
  )
}
