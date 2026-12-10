import { AlertTriangle, Info, ShieldCheck } from 'lucide-react'
import type { FraudAnalysis } from '../../types/claim'
import { FraudRiskBadge } from '../common/Badge'
import { Card, CardHeader } from '../common/Card'

export function FraudRiskPanel({ analysis }: { analysis: FraudAnalysis }) {
  const barColor =
    analysis.level === 'High'
      ? 'bg-[#B42318]'
      : analysis.level === 'Medium'
      ? 'bg-[#B54708]'
      : 'bg-[#067647]'

  return (
    <Card padding="md" className="space-y-4">
      <CardHeader
        title="Fraud Risk Assessment"
        description="Automated anomaly and consistency screening."
        action={<FraudRiskBadge level={analysis.level} />}
      />

      <div className="p-3.5 rounded-md bg-[#F7F9FC] border border-[#E6EBF2]">
        <div className="flex items-baseline justify-between mb-2">
          <span className="text-xs font-medium text-[#738198]">Overall Risk Score</span>
          <span className="text-lg font-semibold font-mono-tabular text-[#172B45]">
            {analysis.score}
            <span className="text-xs text-[#9AA7B8] font-normal"> / 100</span>
          </span>
        </div>

        <div className="w-full h-2 rounded-full bg-[#E6EBF2] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
            style={{ width: `${analysis.score}%` }}
          />
        </div>

        <p className="text-xs text-[#738198] mt-2.5 leading-relaxed">{analysis.summary}</p>
      </div>

      {analysis.criteriaScores && Object.keys(analysis.criteriaScores).length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {Object.entries(analysis.criteriaScores).map(([key, val]) => (
            <div
              key={key}
              className="p-2.5 rounded-md bg-white border border-[#E6EBF2] text-xs"
            >
              <span className="text-[11px] uppercase tracking-wider text-[#738198] block">
                {key}
              </span>
              <span className="mt-0.5 block font-mono-tabular font-semibold text-[#172B45]">
                {val === null || val === undefined ? 'Not evaluated' : `${Math.round(val * 100)} / 100`}
              </span>
            </div>
          ))}
        </div>
      )}

      {analysis.alerts && analysis.alerts.length > 0 && (
        <div className="p-3 rounded-md bg-[#FFFAEB] border border-[#FEDF89] space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B54708]">
            Data Quality Alerts ({analysis.alerts.length})
          </p>
          <ul className="text-xs text-[#7A2E0E] list-disc list-inside space-y-0.5">
            {analysis.alerts.map((al, i) => (
              <li key={i}>{al}</li>
            ))}
          </ul>
        </div>
      )}

      {analysis.indicators.length === 0 ? (
        <div className="flex items-center gap-2 text-xs text-[#067647] bg-[#ECFDF3] border border-[#ABEFC6] rounded-md p-3">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>No fraud-risk indicators detected in the submitted declaration.</span>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#738198]">
            Detected Indicators ({analysis.indicators.length})
          </p>
          {analysis.indicators.map((ind) => (
            <div
              key={ind.id}
              className="p-3 rounded-md border border-[#E6EBF2] bg-white space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#B54708] shrink-0" />
                  <span className="text-xs font-semibold text-[#172B45]">{ind.title}</span>
                </div>
                <FraudRiskBadge level={ind.severity} />
              </div>
              <p className="text-xs text-[#738198]">{ind.description}</p>
              <p className="text-[11px] font-mono-tabular text-[#173F75] bg-[#EAF1FA]/50 px-2 py-1 rounded">
                Evidence: {ind.evidence}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-start gap-2 text-[11px] text-[#738198] pt-2 border-t border-[#E6EBF2]">
        <Info className="w-3.5 h-3.5 text-[#3569A5] shrink-0 mt-0.5" />
        <span>
          A fraud-risk indicator is an automated verification signal, not proof of fraud.
        </span>
      </div>
    </Card>
  )
}
