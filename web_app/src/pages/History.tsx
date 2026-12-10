import { FileSearch, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../components/common/Button'
import { Card } from '../components/common/Card'
import { ConfirmDialog } from '../components/common/ConfirmDialog'
import { EmptyState } from '../components/common/EmptyState'
import { TableSkeleton } from '../components/common/LoadingSkeleton'
import { useToast } from '../components/common/Toast'
import { ClaimsFilters } from '../components/history/ClaimsFilters'
import { ClaimsTable, type SortDir, type SortField } from '../components/history/ClaimsTable'
import { AppLayout } from '../components/layout/AppLayout'
import {
  clearAllClaimsApi,
  deleteClaimById,
  fetchClaims,
} from '../services/claimsService'
import type { ClaimRecord, DecisionStatus, FraudRiskLevel } from '../types/claim'

export function History() {
  const navigate = useNavigate()
  const { addToast } = useToast()

  const [claims, setClaims] = useState<ClaimRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [decision, setDecision] = useState<'ALL' | DecisionStatus>('ALL')
  const [risk, setRisk] = useState<'ALL' | FraudRiskLevel>('ALL')
  const [dateFilter, setDateFilter] = useState('')
  const [sortField, setSortField] = useState<SortField>('submissionDate')
  const [sortDir, setSortDir] = useState<SortDir>('desc')

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [clearAllOpen, setClearAllOpen] = useState(false)

  useEffect(() => {
    let mounted = true
    fetchClaims()
      .then((data) => {
        if (mounted) setClaims(data)
      })
      .catch(() => {
        if (mounted) setClaims([])
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return claims
      .filter((c) => {
        if (decision !== 'ALL' && c.decision.status !== decision) return false
        if (risk !== 'ALL' && c.fraudAnalysis.level !== risk) return false
        if (dateFilter && !c.submissionDate.startsWith(dateFilter)) return false
        if (!q) return true
        return (
          c.claimId.toLowerCase().includes(q) ||
          c.fields.nom_prenom.toLowerCase().includes(q)
        )
      })
      .sort((a, b) => {
        let cmp = 0
        if (sortField === 'claimId') {
          cmp = a.claimId.localeCompare(b.claimId)
        } else if (sortField === 'nom_prenom') {
          cmp = a.fields.nom_prenom.localeCompare(b.fields.nom_prenom)
        } else if (sortField === 'fraudScore') {
          cmp = a.fraudAnalysis.score - b.fraudAnalysis.score
        } else {
          cmp =
            new Date(a.submissionDate).getTime() - new Date(b.submissionDate).getTime()
        }
        return sortDir === 'asc' ? cmp : -cmp
      })
  }, [claims, search, decision, risk, dateFilter, sortField, sortDir])

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDir('desc')
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    try {
      await deleteClaimById(deleteTarget)
      setClaims((prev) => prev.filter((c) => c.claimId !== deleteTarget))
      addToast({
        tone: 'info',
        title: `Removed ${deleteTarget}`,
        description: 'Claim deleted from claims_db.json.',
      })
    } catch {
      addToast({
        tone: 'error',
        title: 'Delete Failed',
        description: 'Could not delete claim from backend.',
      })
    } finally {
      setDeleteTarget(null)
    }
  }

  const handleConfirmClearAll = async () => {
    try {
      await clearAllClaimsApi()
      setClaims([])
      addToast({
        tone: 'info',
        title: 'Claim history cleared',
        description: 'All records removed from claims_db.json.',
      })
    } catch {
      addToast({
        tone: 'error',
        title: 'Clear Failed',
        description: 'Could not clear claims from backend.',
      })
    } finally {
      setClearAllOpen(false)
    }
  }

  return (
    <AppLayout
      title="Claim History"
      subtitle="Access previously analyzed claims, decisions, and supporting evidence."
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#172B45] tracking-[-0.015em]">
              Claim History
            </h2>
            <p className="text-xs text-[#738198] mt-0.5">
              Access previously analyzed claims, decisions, and supporting evidence.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {claims.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setClearAllOpen(true)}
                icon={<Trash2 className="w-3.5 h-3.5" />}
              >
                Clear History
              </Button>
            )}
            <Button size="sm" onClick={() => navigate('/processing')}>
              Process New Claim
            </Button>
          </div>
        </div>

        <ClaimsFilters
          search={search}
          onSearchChange={setSearch}
          decision={decision}
          onDecisionChange={setDecision}
          risk={risk}
          onRiskChange={setRisk}
          dateFilter={dateFilter}
          onDateFilterChange={setDateFilter}
          onReset={() => {
            setSearch('')
            setDecision('ALL')
            setRisk('ALL')
            setDateFilter('')
          }}
        />

        {loading ? (
          <Card padding="none">
            <TableSkeleton rows={5} />
          </Card>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<FileSearch className="w-5 h-5" />}
            title="No claims found"
            description={
              claims.length === 0
                ? 'No claims have been processed yet. Submit a claim document on the Document Processing page.'
                : 'No claims match your active search or filter criteria.'
            }
            action={
              <Button size="sm" onClick={() => navigate('/processing')}>
                Process New Claim
              </Button>
            }
          />
        ) : (
          <ClaimsTable
            claims={filtered}
            sortField={sortField}
            sortDir={sortDir}
            onSort={handleSort}
            onDeleteClaim={(id) => setDeleteTarget(id)}
          />
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget ?? ''}?`}
        description="This will permanently remove the claim record from claims_db.json."
        confirmLabel="Delete Claim"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={clearAllOpen}
        title="Clear all claim history?"
        description="This removes all stored claims and processing activity from the synthetic database."
        confirmLabel="Clear All"
        destructive
        onConfirm={handleConfirmClearAll}
        onCancel={() => setClearAllOpen(false)}
      />
    </AppLayout>
  )
}
