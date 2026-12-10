import { ArrowUpDown, ChevronLeft, ChevronRight, Eye, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ClaimRecord } from '../../types/claim'
import { formatDateShort } from '../../utils/formatters'
import { DecisionBadge, FraudRiskBadge, ProcessingStatusBadge } from '../common/Badge'
import { Button } from '../common/Button'
import { Card } from '../common/Card'

export type SortField = 'claimId' | 'nom_prenom' | 'submissionDate' | 'fraudScore'
export type SortDir = 'asc' | 'desc'

interface ClaimsTableProps {
  claims: ClaimRecord[]
  sortField: SortField
  sortDir: SortDir
  onSort: (field: SortField) => void
  onDeleteClaim: (claimId: string) => void
}

const PAGE_SIZE = 8

export function ClaimsTable({
  claims,
  sortField,
  sortDir,
  onSort,
  onDeleteClaim,
}: ClaimsTableProps) {
  const navigate = useNavigate()
  const [page, setPage] = useState(1)

  const totalPages = Math.max(1, Math.ceil(claims.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const slice = claims.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const renderSortHeader = (label: string, field: SortField) => (
    <button
      type="button"
      onClick={() => onSort(field)}
      className="inline-flex items-center gap-1 hover:text-[#172B45] transition-colors"
    >
      <span>{label}</span>
      <ArrowUpDown
        className={`w-3 h-3 ${sortField === field ? 'text-[#173F75]' : 'text-[#9AA7B8]'}`}
      />
    </button>
  )

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E6EBF2] bg-[#F7F9FC] text-[11px] font-medium uppercase tracking-wider text-[#738198]">
              <th className="py-2.5 px-4">{renderSortHeader('Claim ID', 'claimId')}</th>
              <th className="py-2.5 px-4">{renderSortHeader('Policyholder', 'nom_prenom')}</th>
              <th className="py-2.5 px-4">Vehicle</th>
              <th className="py-2.5 px-4">{renderSortHeader('Date', 'submissionDate')}</th>
              <th className="py-2.5 px-4">Processing Status</th>
              <th className="py-2.5 px-4">{renderSortHeader('Fraud Risk', 'fraudScore')}</th>
              <th className="py-2.5 px-4">Final Decision</th>
              <th className="py-2.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E6EBF2] text-xs">
            {slice.map((claim) => (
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
                <td className="py-3 px-4 text-[#738198]">
                  <span>{claim.fields.marque || '—'}</span>
                  {claim.fields.immatriculation && (
                    <span className="ml-1.5 text-[11px] font-mono-tabular text-[#9AA7B8]">
                      {claim.fields.immatriculation}
                    </span>
                  )}
                </td>
                <td className="py-3 px-4 text-[#738198] font-mono-tabular">
                  {formatDateShort(claim.submissionDate)}
                </td>
                <td className="py-3 px-4">
                  <ProcessingStatusBadge status={claim.processingStatus} />
                </td>
                <td className="py-3 px-4">
                  <FraudRiskBadge level={claim.fraudAnalysis.level} />
                </td>
                <td className="py-3 px-4">
                  <DecisionBadge status={claim.decision.status} />
                </td>
                <td className="py-3 px-4 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        navigate(`/history/${claim.claimId}`)
                      }}
                      className="p-1.5 rounded text-[#3569A5] hover:bg-[#EAF1FA]"
                      aria-label={`View ${claim.claimId}`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onDeleteClaim(claim.claimId)
                      }}
                      className="p-1.5 rounded text-[#9AA7B8] hover:text-[#B42318] hover:bg-[#FEF3F2]"
                      aria-label={`Delete ${claim.claimId}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="px-4 py-3 border-t border-[#E6EBF2] bg-white flex items-center justify-between text-xs text-[#738198]">
        <span>
          Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, claims.length)} of{' '}
          <span className="font-mono-tabular font-medium text-[#172B45]">{claims.length}</span> claims
          {sortDir === 'asc' ? ' (ascending)' : ''}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            icon={<ChevronLeft className="w-3.5 h-3.5" />}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
            <ChevronRight className="w-3.5 h-3.5 ml-1" />
          </Button>
        </div>
      </div>
    </Card>
  )
}
