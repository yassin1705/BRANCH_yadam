import type { ReactNode } from 'react'
import { Card } from '../common/Card'

interface StatCardProps {
  label: string
  value: number
  icon: ReactNode
  note?: string
}

export function StatCard({ label, value, icon, note }: StatCardProps) {
  return (
    <Card padding="md" className="flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#738198]">{label}</span>
        <div className="w-7 h-7 rounded-md bg-[#EAF1FA] text-[#173F75] flex items-center justify-center shrink-0">
          {icon}
        </div>
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold tracking-[-0.02em] text-[#172B45] font-mono-tabular">
          {value}
        </span>
        {note && <span className="text-[11px] text-[#9AA7B8]">{note}</span>}
      </div>
    </Card>
  )
}
