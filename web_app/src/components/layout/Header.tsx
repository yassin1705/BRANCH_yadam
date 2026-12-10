import { Bell, Menu } from 'lucide-react'
import { useState } from 'react'
import type { ActivityEvent, AiEngineStatus } from '../../types/claim'
import { formatRelativeTime } from '../../utils/formatters'

interface HeaderProps {
  title: string
  subtitle?: string
  onOpenMobileMenu: () => void
  recentEvents: ActivityEvent[]
  engineStatus: AiEngineStatus
}

export function Header({
  title,
  subtitle,
  onOpenMobileMenu,
  recentEvents,
  engineStatus,
}: HeaderProps) {
  const [notifOpen, setNotifOpen] = useState(false)

  return (
    <header className="h-14 bg-white border-b border-[#E6EBF2] px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden p-1.5 rounded-md border border-[#E6EBF2] text-[#172B45] hover:bg-[#F7F9FC]"
          aria-label="Open navigation"
        >
          <Menu className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <h1 className="text-sm font-semibold text-[#172B45] truncate">{title}</h1>
          {subtitle && (
            <p className="text-xs text-[#738198] truncate hidden sm:block">{subtitle}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((prev) => !prev)}
            className="relative p-1.5 rounded-md border border-[#E6EBF2] text-[#738198] hover:text-[#172B45] hover:bg-[#F7F9FC]"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {recentEvents.length > 0 && (
              <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#3569A5]" />
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 rounded-lg bg-white border border-[#E6EBF2] shadow-sm z-30 p-3">
              <div className="flex items-center justify-between pb-2 border-b border-[#E6EBF2]">
                <span className="text-xs font-semibold text-[#172B45]">System & Activity</span>
                <span className="text-[11px] text-[#738198]">{engineStatus.modelName}</span>
              </div>
              <div className="mt-2 space-y-2 max-h-60 overflow-y-auto">
                {recentEvents.length === 0 ? (
                  <p className="text-xs text-[#738198] py-3 text-center">
                    No recent processing events.
                  </p>
                ) : (
                  recentEvents.slice(0, 5).map((evt) => (
                    <div key={evt.id} className="text-xs border-b border-[#E6EBF2]/60 pb-2 last:border-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#172B45] truncate">{evt.title}</span>
                        <span className="text-[11px] text-[#9AA7B8] shrink-0">
                          {formatRelativeTime(evt.timestamp)}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#738198] mt-0.5 truncate">{evt.description}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-[#E6EBF2]">
          <div className="w-7 h-7 rounded-md bg-[#EAF1FA] text-[#173F75] text-xs font-semibold flex items-center justify-center">
            CR
          </div>
        </div>
      </div>
    </header>
  )
}
