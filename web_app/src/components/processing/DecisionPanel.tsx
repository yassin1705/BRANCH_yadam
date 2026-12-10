import { AlertTriangle, CheckCircle2, Clock, ShieldCheck, XCircle } from 'lucide-react'
import type { DecisionExplanation } from '../../types/claim'
import { Card } from '../common/Card'

export function DecisionPanel({ decision }: { decision: DecisionExplanation }) {
  const styles =
    decision.status === 'COVERED'
      ? {
          border: 'border-[#D3E2F4]',
          bg: 'bg-[#EAF1FA]/60',
          badgeBg: 'bg-[#173F75] text-white',
          icon: <CheckCircle2 className="w-5 h-5 text-[#173F75]" />,
        }
      : decision.status === 'NOT COVERED'
      ? {
          border: 'border-[#FECDCA]',
          bg: 'bg-[#FEF3F2]',
          badgeBg: 'bg-[#B42318] text-white',
          icon: <XCircle className="w-5 h-5 text-[#B42318]" />,
        }
      : {
          border: 'border-[#FEDF89]',
          bg: 'bg-[#FFFAEB]',
          badgeBg: 'bg-[#B54708] text-white',
          icon: <Clock className="w-5 h-5 text-[#B54708]" />,
        }

  return (
    <Card padding="lg" className="space-y-5">
      {/* Prominent Recommendation Header */}
      <div className={`p-4 rounded-lg border ${styles.border} ${styles.bg}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {styles.icon}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#738198]">
                Explainable Decision Recommendation
              </p>
              <h3 className="text-base font-semibold text-[#172B45] mt-0.5">
                {decision.status}
              </h3>
            </div>
          </div>
          <span className={`px-3 py-1 rounded text-xs font-semibold tracking-wide ${styles.badgeBg}`}>
            {decision.status}
          </span>
        </div>
        <p className="text-xs text-[#172B45] mt-3 leading-relaxed">{decision.summary}</p>
      </div>

      {/* Traceable Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="p-3.5 rounded-md border border-[#E6EBF2] bg-[#F7F9FC]/60">
          <p className="font-semibold text-[#172B45] mb-2">Applicable Policy Clauses</p>
          {decision.applicableClauses.length === 0 ? (
            <p className="text-[#738198]">No specific clauses triggered.</p>
          ) : (
            <ul className="space-y-1 text-[#738198] list-disc list-inside">
              {decision.applicableClauses.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="p-3.5 rounded-md border border-[#E6EBF2] bg-[#F7F9FC]/60">
          <p className="font-semibold text-[#172B45] mb-2">Supporting Evidence</p>
          {decision.supportingEvidence.length === 0 ? (
            <p className="text-[#738198]">No supporting evidence extracted.</p>
          ) : (
            <ul className="space-y-1 text-[#738198] list-disc list-inside">
              {decision.supportingEvidence.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="p-3.5 rounded-md border border-[#E6EBF2] bg-[#F7F9FC]/60">
          <p className="font-semibold text-[#172B45] mb-2">Missing Documents</p>
          {decision.missingDocuments.length === 0 ? (
            <p className="text-[#067647]">All required supporting documents accounted for.</p>
          ) : (
            <ul className="space-y-1 text-[#B54708] list-disc list-inside">
              {decision.missingDocuments.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="p-3.5 rounded-md border border-[#E6EBF2] bg-[#F7F9FC]/60">
          <p className="font-semibold text-[#172B45] mb-2">
            Contradictions & Human Review Triggers
          </p>
          {decision.contradictionsDetected.length === 0 &&
          decision.humanReviewReasons.length === 0 &&
          decision.fraudIndicators.length === 0 ? (
            <p className="text-[#067647]">No contradictions or manual review triggers.</p>
          ) : (
            <ul className="space-y-1 text-[#738198] list-disc list-inside">
              {decision.contradictionsDetected.map((c, i) => (
                <li key={`c-${i}`} className="text-[#B42318]">
                  {c}
                </li>
              ))}
              {decision.fraudIndicators.map((f, i) => (
                <li key={`f-${i}`}>{f}</li>
              ))}
              {decision.humanReviewReasons.map((r, i) => (
                <li key={`r-${i}`}>{r}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Mandatory Disclaimer */}
      <div className="flex items-center gap-2 pt-3 border-t border-[#E6EBF2] text-[11px] text-[#738198]">
        {decision.status === 'HUMAN REVIEW' ? (
          <AlertTriangle className="w-3.5 h-3.5 text-[#B54708] shrink-0" />
        ) : (
          <ShieldCheck className="w-3.5 h-3.5 text-[#173F75] shrink-0" />
        )}
        <span>{decision.disclaimer}</span>
      </div>
    </Card>
  )
}
