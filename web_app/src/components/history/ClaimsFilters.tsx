import { Search, X } from 'lucide-react'
import type { DecisionStatus, FraudRiskLevel } from '../../types/claim'
import { Button } from '../common/Button'

interface ClaimsFiltersProps {
  search: string
  onSearchChange: (v: string) => void
  decision: 'ALL' | DecisionStatus
  onDecisionChange: (v: 'ALL' | DecisionStatus) => void
  risk: 'ALL' | FraudRiskLevel
  onRiskChange: (v: 'ALL' | FraudRiskLevel) => void
  dateFilter: string
  onDateFilterChange: (v: string) => void
  onReset: () => void
}

export function ClaimsFilters({
  search,
  onSearchChange,
  decision,
  onDecisionChange,
  risk,
  onRiskChange,
  dateFilter,
  onDateFilterChange,
  onReset,
}: ClaimsFiltersProps) {
  const hasFilters =
    Boolean(search) || decision !== 'ALL' || risk !== 'ALL' || Boolean(dateFilter)

  return (
    <div className="bg-white border border-[#E6EBF2] rounded-lg p-3.5 flex flex-wrap items-center gap-2.5">
      <div className="relative flex-1 min-w-[220px]">
        <Search className="w-3.5 h-3.5 text-[#9AA7B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search by Claim ID or Policyholder..."
          className="w-full h-8 pl-8 pr-3 text-xs bg-[#F7F9FC] border border-[#E6EBF2] rounded-md text-[#172B45] placeholder:text-[#9AA7B8] focus:outline-none focus:border-[#3569A5]"
        />
      </div>

      <select
        value={decision}
        onChange={(e) => onDecisionChange(e.target.value as 'ALL' | DecisionStatus)}
        className="h-8 px-2.5 text-xs bg-white border border-[#E6EBF2] rounded-md text-[#172B45] focus:outline-none focus:border-[#3569A5]"
        aria-label="Filter by final decision"
      >
        <option value="ALL">Decision: All</option>
        <option value="COVERED">Covered</option>
        <option value="NOT COVERED">Not Covered</option>
        <option value="HUMAN REVIEW">Human Review</option>
      </select>

      <select
        value={risk}
        onChange={(e) => onRiskChange(e.target.value as 'ALL' | FraudRiskLevel)}
        className="h-8 px-2.5 text-xs bg-white border border-[#E6EBF2] rounded-md text-[#172B45] focus:outline-none focus:border-[#3569A5]"
        aria-label="Filter by fraud risk"
      >
        <option value="ALL">Fraud Risk: All</option>
        <option value="Low">Low</option>
        <option value="Medium">Medium</option>
        <option value="High">High</option>
      </select>

      <input
        type="date"
        value={dateFilter}
        onChange={(e) => onDateFilterChange(e.target.value)}
        className="h-8 px-2.5 text-xs bg-white border border-[#E6EBF2] rounded-md text-[#172B45] focus:outline-none focus:border-[#3569A5]"
        aria-label="Filter by submission date"
      />

      {hasFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onReset}
          icon={<X className="w-3.5 h-3.5" />}
        >
          Clear
        </Button>
      )}
    </div>
  )
}
