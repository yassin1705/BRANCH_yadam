import { AlertTriangle, Clock, Files, Plus, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../components/common/Button'
import { Card } from '../components/common/Card'
import { TableSkeleton } from '../components/common/LoadingSkeleton'
import { ActivityTimeline } from '../components/dashboard/ActivityTimeline'
import { RecentClaims } from '../components/dashboard/RecentClaims'
import { StatCard } from '../components/dashboard/StatCard'
import { AppLayout } from '../components/layout/AppLayout'
import { fetchActivityEvents, fetchClaims } from '../services/claimsService'
import type { ActivityEvent, ClaimRecord } from '../types/claim'

export function Dashboard() {
  const navigate = useNavigate()
  const [claims, setClaims] = useState<ClaimRecord[]>([])
  const [events, setEvents] = useState<ActivityEvent[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let mounted = true
    Promise.all([fetchClaims(), fetchActivityEvents()])
      .then(([loadedClaims, loadedEvents]) => {
        if (!mounted) return
        setClaims(loadedClaims)
        setEvents(loadedEvents)
      })
      .catch(() => {
        if (!mounted) return
        setClaims([])
        setEvents([])
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  const totalClaims = claims.length
  const approvedClaims = claims.filter((c) => c.decision.status === 'COVERED').length
  const fraudAlerts = claims.filter((c) => c.fraudAnalysis.level !== 'Low').length
  const pendingReview = claims.filter((c) => c.decision.status === 'HUMAN REVIEW').length

  return (
    <AppLayout
      title="Claims Intelligence"
      subtitle="Monitor, analyze, and evaluate automobile insurance claims."
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-[#172B45] tracking-[-0.015em]">
              Claims Intelligence
            </h2>
            <p className="text-xs text-[#738198] mt-0.5">
              Monitor, analyze, and evaluate automobile insurance claims.
            </p>
          </div>
          <Button
            onClick={() => navigate('/processing')}
            icon={<Plus className="w-4 h-4" />}
          >
            Process New Claim
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Total Claims"
            value={totalClaims}
            icon={<Files className="w-4 h-4" />}
          />
          <StatCard
            label="Approved Claims"
            value={approvedClaims}
            icon={<ShieldCheck className="w-4 h-4" />}
          />
          <StatCard
            label="Fraud Alerts"
            value={fraudAlerts}
            icon={<AlertTriangle className="w-4 h-4" />}
          />
          <StatCard
            label="Pending Review"
            value={pendingReview}
            icon={<Clock className="w-4 h-4" />}
          />
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-8">
            {loading ? (
              <Card padding="none">
                <TableSkeleton rows={4} />
              </Card>
            ) : (
              <RecentClaims claims={claims} />
            )}
          </div>
          <div className="xl:col-span-4">
            <ActivityTimeline events={events} />
          </div>
        </div>
      </div>
    </AppLayout>
  )
}
