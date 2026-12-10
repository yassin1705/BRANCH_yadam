import type { ReactNode } from 'react'
import type {
  ClauseApplicability,
  DecisionStatus,
  FieldExtractionStatus,
  FraudRiskLevel,
  ProcessingStatus,
} from '../../types/claim'

type BadgeTone = 'blue' | 'navy' | 'red' | 'amber' | 'green' | 'neutral'

interface BadgeProps {
  tone?: BadgeTone
  children: ReactNode
  className?: string
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  blue: 'bg-[#EAF1FA] text-[#173F75] border-[#D3E2F4]',
  navy: 'bg-[#173F75] text-white border-[#173F75]',
  red: 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]',
  amber: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]',
  green: 'bg-[#ECFDF3] text-[#067647] border-[#ABEFC6]',
  neutral: 'bg-[#F7F9FC] text-[#738198] border-[#E6EBF2]',
}

export function Badge({ tone = 'neutral', children, className = '' }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium border whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  )
}

export function DecisionBadge({ status }: { status: DecisionStatus }) {
  if (status === 'COVERED') return <Badge tone="blue">Covered</Badge>
  if (status === 'NOT COVERED') return <Badge tone="red">Not Covered</Badge>
  return <Badge tone="amber">Human Review</Badge>
}

export function FraudRiskBadge({ level }: { level: FraudRiskLevel }) {
  if (level === 'Low') return <Badge tone="green">Low</Badge>
  if (level === 'Medium') return <Badge tone="amber">Medium</Badge>
  return <Badge tone="red">High</Badge>
}

export function ProcessingStatusBadge({ status }: { status: ProcessingStatus }) {
  if (status === 'Completed') return <Badge tone="green">Completed</Badge>
  if (status === 'In Progress') return <Badge tone="blue">In Progress</Badge>
  if (status === 'Failed') return <Badge tone="red">Failed</Badge>
  return <Badge tone="neutral">Pending</Badge>
}

export function FieldStatusBadge({ status }: { status: FieldExtractionStatus }) {
  if (status === 'extracted') return <Badge tone="blue">Extracted</Badge>
  if (status === 'missing') return <Badge tone="neutral">Missing</Badge>
  if (status === 'uncertain') return <Badge tone="amber">Uncertain</Badge>
  return <Badge tone="red">Contradictory</Badge>
}

export function ClauseApplicabilityBadge({ status }: { status: ClauseApplicability }) {
  if (status === 'Applicable') return <Badge tone="blue">Applicable</Badge>
  if (status === 'Requires Verification') return <Badge tone="amber">Requires Verification</Badge>
  return <Badge tone="neutral">Not Applicable</Badge>
}
