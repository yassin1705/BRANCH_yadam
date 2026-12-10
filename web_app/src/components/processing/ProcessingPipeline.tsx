import { CheckCircle2, Circle, Loader2, XCircle } from 'lucide-react'
import type { PipelineStage } from '../../types/claim'
import { Card, CardHeader } from '../common/Card'

export function ProcessingPipeline({ stages }: { stages: PipelineStage[] }) {
  return (
    <Card padding="md">
      <CardHeader
        title="Claim Processing Pipeline"
        description="Real-time execution status across extraction, policy, and decision stages."
      />

      <ol className="mt-4 space-y-2.5">
        {stages.map((stage, idx) => (
          <li
            key={stage.id}
            className={`flex items-start gap-3 p-3 rounded-md border ${
              stage.status === 'In Progress'
                ? 'bg-[#EAF1FA]/50 border-[#D3E2F4]'
                : stage.status === 'Failed'
                ? 'bg-[#FEF3F2] border-[#FECDCA]'
                : 'bg-[#F7F9FC]/60 border-[#E6EBF2]'
            }`}
          >
            <div className="mt-0.5 shrink-0">
              {stage.status === 'Completed' && (
                <CheckCircle2 className="w-4 h-4 text-[#067647]" />
              )}
              {stage.status === 'In Progress' && (
                <Loader2 className="w-4 h-4 text-[#173F75] animate-spin" />
              )}
              {stage.status === 'Failed' && <XCircle className="w-4 h-4 text-[#B42318]" />}
              {stage.status === 'Pending' && <Circle className="w-4 h-4 text-[#9AA7B8]" />}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#172B45]">
                  <span className="font-mono-tabular text-[#738198] mr-1.5">0{idx + 1}.</span>
                  {stage.title}
                </p>
                <span className="text-[11px] font-medium text-[#738198]">{stage.status}</span>
              </div>
              <p className="text-[11px] text-[#738198] mt-0.5">{stage.detail || stage.description}</p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  )
}
