import { ArrowUpDown, ChevronRight, FileSearch, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ClaimRecord, DecisionStatus, FraudRiskLevel } from '../../types/claim'
import { formatDateShort } from '../../utils/formatters'
import { DecisionBadge, FraudRiskBadge } from '../common/Badge'
import { Button } from '../common/Button'
import { Card, CardHeader } from '../common/Card'
import { EmptyState } from '../common/EmptyState'

interface RecentClaimsProps {
  claims: ClaimRecord[]
}

export function RecentClaims({ claims }: RecentClaimsProps) {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [decisionFilter, setDecisionFilter] = useState<'ALL' | DecisionStatus>('ALL')
  const [riskFilter, setRiskFilter] = useState<'ALL' | FraudRiskLevel>('ALL')
  const [sortAsc, setSortAsc] = useState(false)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return claims
      .filter((c) => {
        if (decisionFilter !== 'ALL' && c.decision.status !== decisionFilter) return false
        if (riskFilter !== 'ALL' && c.fraudAnalysis.level !== riskFilter) return false
        if (!q) return true
        return (
          c.claimId.toLowerCase().includes(q) ||
          c.fields.nom_prenom.toLowerCase().includes(q) ||
          c.fields.marque.toLowerCase().includes(q) ||
          c.fields.immatriculation.toLowerCase().includes(q)
        )
      })
      .sort((a, b) => {
        const diff = new Date(a.submissionDate).getTime() - new Date(b.submissionDate).getTime()
        return sortAsc ? diff : -diff
      })
      .slice(0, 6)
  }, [claims, search, decisionFilter, riskFilter, sortAsc])

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="p-4 border-b border-[#E6EBF2] space-y-3">
        <CardHeader
          title="Recent Claims"
          description="Latest evaluated automobile insurance declarations."
          action={
            <Button variant="ghost" size="sm" onClick={() => navigate('/history')}>
              View all
              <ChevronRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          }
        />

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[#9AA7B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search claim ID, policyholder, or vehicle..."
              className="w-full h-8 pl-8 pr-3 text-xs bg-[#F7F9FC] border border-[#E6EBF2] rounded-md text-[#172B45] placeholder:text-[#9AA7B8] focus:outline-none focus:border-[#3569A5]"
            />
          </div>

          <select
            value={decisionFilter}
            onChange={(e) => setDecisionFilter(e.target.value as 'ALL' | DecisionStatus)}
            className="h-8 px-2.5 text-xs bg-white border border-[#E6EBF2] rounded-md text-[#172B45] focus:outline-none focus:border-[#3569A5]"
            aria-label="Filter by decision"
          >
            <option value="ALL">All Decisions</option>
            <option value="COVERED">Covered</option>
            <option value="NOT COVERED">Not Covered</option>
            <option value="HUMAN REVIEW">Human Review</option>
          </select>

          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value as 'ALL' | FraudRiskLevel)}
            className="h-8 px-2.5 text-xs bg-white border border-[#E6EBF2] rounded-md text-[#172B45] focus:outline-none focus:border-[#3569A5]"
            aria-label="Filter by fraud risk"
          >
            <option value="ALL">All Risk Levels</option>
            <option value="Low">Low Risk</option>
            <option value="Medium">Medium Risk</option>
            <option value="High">High Risk</option>
          </select>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSortAsc((prev) => !prev)}
            icon={<ArrowUpDown className="w-3.5 h-3.5" />}
          >
            {sortAsc ? 'Oldest' : 'Newest'}
          </Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-4">
          <EmptyState
            icon={<FileSearch className="w-5 h-5" />}
            title="No matching claims"
            description="No claims match your current filters, or no claims have been processed yet."
            action={
              <Button size="sm" onClick={() => navigate('/processing')}>
                Process New Claim
              </Button>
            }
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E6EBF2] bg-[#F7F9FC] text-[11px] font-medium uppercase tracking-wider text-[#738198]">
                <th className="py-2.5 px-4">Claim ID</th>
                <th className="py-2.5 px-4">Policyholder</th>
                <th className="py-2.5 px-4">Submission Date</th>
                <th className="py-2.5 px-4">Vehicle</th>
                <th className="py-2.5 px-4">Fraud Risk</th>
                <th className="py-2.5 px-4">Decision</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6EBF2] text-xs">
              {filtered.map((claim) => (
                <tr
                  key={claim.claimId}
                  onClick={() => navigate(`/history/${claim.claimId}`)}
                  className="hover:bg-[#F7F9FC] transition-colors cursor-pointer"
                >
                  <td className="py-3 px-4 font-mono-tabular font-medium text-[#173F75]">
                    {claim.claimId}
                  </td>
                  <td className="py-3 px-4 font-medium text-[#172B45]">
                    {claim.fields.nom_prenom || '—'}
                  </td>
                  <td className="py-3 px-4 text-[#738198] font-mono-tabular">
                    {formatDateShort(claim.submissionDate)}
                  </td>
                  <td className="py-3 px-4 text-[#738198]">
                    <span>{claim.fields.marque || '—'}</span>
                    {claim.fields.immatriculation && (
                      <span className="ml-1.5 text-[11px] font-mono-tabular text-[#9AA7B8]">
                        {claim.fields.immatriculation}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <FraudRiskBadge level={claim.fraudAnalysis.level} />
                  </td>
                  <td className="py-3 px-4">
                    <DecisionBadge status={claim.decision.status} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        navigate(`/history/${claim.claimId}`)
                      }}
                      className="text-xs font-medium text-[#3569A5] hover:text-[#173F75]"
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
