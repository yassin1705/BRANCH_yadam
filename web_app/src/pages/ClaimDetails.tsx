import { ArrowLeft, FileWarning } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ClaimDetailsView } from '../components/claims/ClaimDetailsView'
import { Button } from '../components/common/Button'
import { Card } from '../components/common/Card'
import { EmptyState } from '../components/common/EmptyState'
import { LoadingSkeleton } from '../components/common/LoadingSkeleton'
import { AppLayout } from '../components/layout/AppLayout'
import { fetchClaimById } from '../services/claimsService'
import type { ClaimRecord } from '../types/claim'

export function ClaimDetails() {
  const { claimId } = useParams<{ claimId: string }>()
  const navigate = useNavigate()
  const [claim, setClaim] = useState<ClaimRecord | undefined>(undefined)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!claimId) {
      setLoading(false)
      return
    }
    let mounted = true
    fetchClaimById(claimId)
      .then((data) => {
        if (mounted) setClaim(data)
      })
      .catch(() => {
        if (mounted) setClaim(undefined)
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [claimId])

  return (
    <AppLayout
      title={claim ? `Claim ${claim.claimId}` : 'Claim Details'}
      subtitle={
        claim
          ? `${claim.fields.nom_prenom || 'Unknown Policyholder'} · ${claim.fields.marque || 'Vehicle'}`
          : 'Inspecting claim record from synthetic database.'
      }
    >
      {loading ? (
        <Card padding="lg" className="space-y-3">
          <LoadingSkeleton className="h-5 w-48" />
          <LoadingSkeleton className="h-24 w-full" />
        </Card>
      ) : !claim ? (
        <EmptyState
          icon={<FileWarning className="w-5 h-5" />}
          title="Claim record not found"
          description={`No claim with identifier "${claimId ?? ''}" exists in claims_db.json.`}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/history')}
              icon={<ArrowLeft className="w-3.5 h-3.5" />}
            >
              Back to Claim History
            </Button>
          }
        />
      ) : (
        <ClaimDetailsView claim={claim} />
      )}
    </AppLayout>
  )
}
