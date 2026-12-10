import { Activity, AlertTriangle, FileText, ScanSearch, ShieldCheck, Upload } from 'lucide-react'
import type { ActivityEvent, ActivityEventType } from '../../types/claim'
import { formatRelativeTime } from '../../utils/formatters'
import { Card, CardHeader } from '../common/Card'

const EVENT_ICONS: Record<ActivityEventType, typeof Activity> = {
  uploaded: Upload,
  ocr_completed: ScanSearch,
  clauses_identified: FileText,
  fraud_detected: AlertTriangle,
  decision_generated: ShieldCheck,
  error: AlertTriangle,
}

export function ActivityTimeline({ events }: { events: ActivityEvent[] }) {
  return (
    <Card padding="md" className="h-full flex flex-col">
      <CardHeader
        title="Processing Activity"
        description="Recent extraction, clause, and decision events."
      />

      <div className="mt-4 flex-1">
        {events.length === 0 ? (
          <div className="py-8 text-center">
            <Activity className="w-5 h-5 text-[#9AA7B8] mx-auto mb-2" />
            <p className="text-xs text-[#738198]">No processing activity recorded yet.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {events.slice(0, 7).map((evt) => {
              const Icon = EVENT_ICONS[evt.type] ?? Activity
              return (
                <li
                  key={evt.id}
                  className="flex items-start gap-2.5 pb-3 border-b border-[#E6EBF2]/70 last:border-0 last:pb-0"
                >
                  <div className="w-6 h-6 rounded bg-[#EAF1FA] text-[#173F75] flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-[#172B45] truncate">{evt.title}</p>
                      <span className="text-[11px] text-[#9AA7B8] shrink-0 font-mono-tabular">
                        {formatRelativeTime(evt.timestamp)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#738198] mt-0.5 leading-snug">
                      {evt.description}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </Card>
  )
}
