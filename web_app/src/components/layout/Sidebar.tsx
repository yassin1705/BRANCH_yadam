import { FileSearch, History, LayoutDashboard, X } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import type { AiEngineStatus } from '../../types/claim'
import { Tooltip } from '../common/Tooltip'

interface SidebarProps {
  mobileOpen: boolean
  onCloseMobile: () => void
  engineStatus: AiEngineStatus
}

const NAV_ITEMS = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { label: 'History', to: '/history', icon: History },
  { label: 'Document Processing', to: '/processing', icon: FileSearch },
]

function YadamMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="2" y="2" width="20" height="20" rx="4" fill="#173F75" />
      <path
        d="M7.5 8.5L12 13L16.5 8.5M12 13V17.5"
        stroke="#FFFFFF"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="7.5" cy="8.5" r="1.25" fill="#93C5FD" />
      <circle cx="16.5" cy="8.5" r="1.25" fill="#93C5FD" />
    </svg>
  )
}

export function Sidebar({ mobileOpen, onCloseMobile, engineStatus }: SidebarProps) {
  const content = (
    <aside className="flex flex-col h-full w-[245px] bg-white border-r border-[#E6EBF2] select-none">
      {/* Brand */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-[#E6EBF2]">
        <div className="flex items-center gap-2.5">
          <YadamMark />
          <div className="flex items-baseline gap-1.5">
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-[#102C50]">
              Yadam
            </span>
            <span className="text-[10px] font-medium uppercase tracking-wider text-[#738198]">
              Claims AI
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1 rounded text-[#738198] hover:text-[#172B45]"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Primary">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={onCloseMobile}
              className={({ isActive }) =>
                `relative flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] font-medium transition-colors duration-150 ${
                  isActive
                    ? 'bg-[#EAF1FA] text-[#173F75]'
                    : 'text-[#738198] hover:bg-[#F7F9FC] hover:text-[#172B45]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#173F75]"
                      aria-hidden="true"
                    />
                  )}
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[#173F75]' : 'text-[#9AA7B8]'
                    }`}
                  />
                  <span>{item.label}</span>
                </>
              )}
            </NavLink>
          )
        })}
      </nav>

      {/* Footer Status & Reviewer */}
      <div className="p-3 border-t border-[#E6EBF2] space-y-3">
        <Tooltip content={engineStatus.message}>
          <div className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md bg-[#F7F9FC] border border-[#E6EBF2]">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                engineStatus.operational ? 'bg-[#067647]' : 'bg-[#B54708]'
              }`}
            />
            <span className="text-xs font-medium text-[#172B45] truncate">
              {engineStatus.operational ? 'AI Engine Operational' : 'AI Engine Offline'}
            </span>
          </div>
        </Tooltip>

        <div className="flex items-center gap-2.5 px-2 py-1">
          <div className="w-7 h-7 rounded-md bg-[#173F75] text-white text-xs font-semibold flex items-center justify-center shrink-0">
            YA
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#172B45] truncate">Claims Reviewer</p>
            <p className="text-[11px] text-[#738198] truncate">Auto Material Desk</p>
          </div>
        </div>
      </div>
    </aside>
  )

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden lg:block shrink-0">{content}</div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#102C50]/30"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  )
}
