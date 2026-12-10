import { ArrowLeft, Download, Eye, FileJson } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { downloadClaimReport, exportClaimJson, updateClaimFields } from '../../services/claimsService'
import type { ClaimFormFields, ClaimRecord, FieldCategory } from '../../types/claim'
import { useToast } from '../common/Toast'
import { VerificationForm } from './VerificationForm'
import { formatDateTime, formatNatureSinistre } from '../../utils/formatters'
import {
  Badge,
  ClauseApplicabilityBadge,
  DecisionBadge,
  FieldStatusBadge,
  FraudRiskBadge,
  ProcessingStatusBadge,
} from '../common/Badge'
import { Button } from '../common/Button'
import { Card, CardHeader } from '../common/Card'
import { DecisionPanel } from '../processing/DecisionPanel'
import { EvidenceViewer } from '../processing/EvidenceViewer'
import { FraudRiskPanel } from '../processing/FraudRiskPanel'

type DetailTab =
  | 'overview'
  | 'verification'
  | 'evidence'
  | 'extracted'
  | 'damage'
  | 'policy'
  | 'fraud'
  | 'decision'

const TABS: Array<{ id: DetailTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'verification', label: 'Verification' },
  { id: 'evidence', label: 'Documents & Evidence' },
  { id: 'extracted', label: 'Extracted Information' },
  { id: 'damage', label: 'Damage & Cost' },
  { id: 'policy', label: 'Insurance Policy' },
  { id: 'fraud', label: 'Fraud Analysis' },
  { id: 'decision', label: 'Decision & Explanation' },
]

const CATEGORIES: FieldCategory[] = ['Policyholder', 'Vehicle', 'Accident', 'Claim']

export function ClaimDetailsView({ claim: initialClaim }: { claim: ClaimRecord }) {
  const navigate = useNavigate()
  const { addToast } = useToast()
  const [claim, setClaim] = useState<ClaimRecord>(initialClaim)
  const [activeTab, setActiveTab] = useState<DetailTab>('overview')
  const [saving, setSaving] = useState(false)

  const handleSaveVerification = async (updatedFields: ClaimFormFields) => {
    setSaving(true)
    try {
      const updated = await updateClaimFields(
        claim.claimId,
        updatedFields as unknown as Record<string, unknown>
      )
      // Preserve local previewUrl if present
      if (updated.documents[0] && claim.documents[0]?.previewUrl) {
        updated.documents[0].previewUrl = claim.documents[0].previewUrl
      }
      setClaim(updated)
      addToast({
        tone: 'success',
        title: `Claim ${claim.claimId} verified`,
        description: `Re-evaluated decision: ${updated.decision.status}`,
      })
    } catch {
      addToast({
        tone: 'error',
        title: 'Verification Save Failed',
        description: 'Could not save verified fields to the backend.',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-base font-semibold font-mono-tabular text-[#173F75]">
            {claim.claimId}
          </span>
          <DecisionBadge status={claim.decision.status} />
          <FraudRiskBadge level={claim.fraudAnalysis.level} />
          {claim.source === 'dataset-demo' && <Badge tone="neutral">Dataset Sample</Badge>}
          {claim.source === 'live-glm-ocr' && <Badge tone="blue">Live GLM-OCR</Badge>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => downloadClaimReport(claim)}
            icon={<Download className="w-3.5 h-3.5" />}
          >
            Download Analysis Report
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => exportClaimJson(claim)}
            icon={<FileJson className="w-3.5 h-3.5" />}
          >
            Export Structured Data
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setActiveTab('evidence')}
            icon={<Eye className="w-3.5 h-3.5" />}
          >
            View Original Documents
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/dashboard')}
            icon={<ArrowLeft className="w-3.5 h-3.5" />}
          >
            Return to Dashboard
          </Button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-[#E6EBF2] flex items-center gap-1 overflow-x-auto">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
              activeTab === tab.id
                ? 'border-[#173F75] text-[#173F75]'
                : 'border-transparent text-[#738198] hover:text-[#172B45]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          <Card padding="md">
            <CardHeader
              title="Claim Overview"
              description="Core claim identifiers, vehicle summary, and processing status."
              action={<ProcessingStatusBadge status={claim.processingStatus} />}
            />
            <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <div className="p-3 rounded-md bg-[#F7F9FC] border border-[#E6EBF2]">
                <dt className="text-[#738198]">Claim ID</dt>
                <dd className="mt-1 font-mono-tabular font-semibold text-[#172B45]">
                  {claim.claimId}
                </dd>
              </div>
              <div className="p-3 rounded-md bg-[#F7F9FC] border border-[#E6EBF2]">
                <dt className="text-[#738198]">Policyholder</dt>
                <dd className="mt-1 font-semibold text-[#172B45]">
                  {claim.fields.nom_prenom || 'Not extracted'}
                </dd>
              </div>
              <div className="p-3 rounded-md bg-[#F7F9FC] border border-[#E6EBF2]">
                <dt className="text-[#738198]">Vehicle</dt>
                <dd className="mt-1 font-semibold text-[#172B45]">
                  {claim.fields.marque || 'N/A'}{' '}
                  <span className="font-mono-tabular text-[#738198] font-normal">
                    ({claim.fields.immatriculation || 'N/A'})
                  </span>
                </dd>
              </div>
              <div className="p-3 rounded-md bg-[#F7F9FC] border border-[#E6EBF2]">
                <dt className="text-[#738198]">Accident Date</dt>
                <dd className="mt-1 font-mono-tabular font-medium text-[#172B45]">
                  {claim.fields.date_heure_accident || 'Not extracted'}
                </dd>
              </div>
              <div className="p-3 rounded-md bg-[#F7F9FC] border border-[#E6EBF2]">
                <dt className="text-[#738198]">Submission Date</dt>
                <dd className="mt-1 font-mono-tabular font-medium text-[#172B45]">
                  {formatDateTime(claim.submissionDate)}
                </dd>
              </div>
              <div className="p-3 rounded-md bg-[#F7F9FC] border border-[#E6EBF2]">
                <dt className="text-[#738198]">Declared Peril</dt>
                <dd className="mt-1 font-medium text-[#172B45]">
                  {formatNatureSinistre(claim.fields.nature_sinistre)}
                </dd>
              </div>
              {claim.damageEvaluation && (
                <div className="p-3 rounded-md bg-[#F7F9FC] border border-[#E6EBF2]">
                  <dt className="text-[#738198]">Estimated Repair Cost (YOLO)</dt>
                  <dd className="mt-1 font-mono-tabular font-semibold text-[#173F75]">
                    {claim.damageEvaluation.total_estimated_cost_dh.toLocaleString()} DH
                    <span className="ml-1.5 text-[11px] font-normal text-[#738198]">
                      ({claim.damageEvaluation.details.number_of_images} photo(s))
                    </span>
                  </dd>
                </div>
              )}
            </dl>
          </Card>

          <DecisionPanel decision={claim.decision} />
        </div>
      )}

      {activeTab === 'verification' && (
        <VerificationForm
          initialFields={claim.fields}
          saving={saving}
          onSave={handleSaveVerification}
        />
      )}

      {activeTab === 'evidence' && (
        <EvidenceViewer
          documents={claim.documents}
          rawOcrText={claim.rawOcrText}
          evidenceSnippets={claim.evidenceSnippets}
        />
      )}

      {activeTab === 'extracted' && (
        <div className="space-y-4">
          {CATEGORIES.map((category) => {
            const items = claim.extractedFields.filter((f) => f.category === category)
            return (
              <Card key={category} padding="none" className="overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E6EBF2] bg-[#F7F9FC]">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#172B45]">
                    {category} Information
                  </h3>
                </div>
                <div className="divide-y divide-[#E6EBF2]">
                  {items.map((item) => (
                    <div
                      key={String(item.key)}
                      className="px-4 py-3 grid grid-cols-1 md:grid-cols-12 gap-2 items-start text-xs"
                    >
                      <div className="md:col-span-4 font-medium text-[#738198]">{item.label}</div>
                      <div className="md:col-span-5 text-[#172B45]">
                        <p className="font-medium break-words">
                          {item.value || <span className="text-[#9AA7B8] italic">Not detected</span>}
                        </p>
                        {item.note && (
                          <p className="text-[11px] text-[#B54708] mt-0.5">{item.note}</p>
                        )}
                      </div>
                      <div className="md:col-span-3 flex items-center md:justify-end gap-2">
                        <FieldStatusBadge status={item.status} />
                        <span className="text-[11px] font-mono-tabular text-[#9AA7B8] truncate max-w-[110px]">
                          {item.sourceDocument}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {activeTab === 'damage' && (
        <Card padding="md" className="space-y-4">
          <CardHeader
            title="Damage & Repair Cost Evaluation"
            description="Automated vehicle damage detection via YOLOv11-seg (models/yolov11-seg-cardd.pt) and repair cost estimation."
            action={
              claim.damageEvaluation ? (
                <span className="text-sm font-mono-tabular font-semibold text-[#173F75] bg-[#EAF1FA] px-2.5 py-1 rounded">
                  Total: {claim.damageEvaluation.total_estimated_cost_dh.toLocaleString()} DH
                </span>
              ) : undefined
            }
          />
          {!claim.damageEvaluation ? (
            <p className="text-xs text-[#738198]">
              No damage cost evaluation was recorded for this claim.
            </p>
          ) : claim.damageEvaluation.unavailableReason ? (
            <div className="p-3 rounded-md bg-[#FFFAEB] border border-[#FEDF89] text-xs text-[#7A2E0E]">
              {claim.damageEvaluation.unavailableReason}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-[#738198]">
                Evaluated <strong>{claim.damageEvaluation.details.number_of_images}</strong> damage photo(s).
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {Object.entries(claim.damageEvaluation.estimated_costs_dh).map(([damageType, cost]) => {
                  const count = claim.damageEvaluation?.details.detected_instances[damageType] ?? 0
                  const detected = (claim.damageEvaluation?.damages[damageType] ?? 0) > 0
                  return (
                    <div
                      key={damageType}
                      className={`p-3 rounded-md border text-xs ${
                        detected
                          ? 'bg-[#EAF1FA]/40 border-[#C7DAEE]'
                          : 'bg-[#F7F9FC] border-[#E6EBF2] opacity-70'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold capitalize text-[#172B45]">{damageType}</span>
                        <span className="font-mono-tabular font-semibold text-[#173F75]">
                          {cost.toLocaleString()} DH
                        </span>
                      </div>
                      <p className="text-[11px] text-[#738198] mt-1">
                        {detected ? `${count} instance(s) detected` : 'Not detected'}
                      </p>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </Card>
      )}

      {activeTab === 'policy' && (
        <div className="space-y-3">
          {claim.policyClauses.map((clause) => (
            <Card key={clause.id} padding="md">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono-tabular font-semibold text-[#173F75]">
                      {clause.code}
                    </span>
                    <h4 className="text-sm font-semibold text-[#172B45]">{clause.title}</h4>
                  </div>
                  <p className="text-xs text-[#738198] mt-1">{clause.summary}</p>
                </div>
                <ClauseApplicabilityBadge status={clause.applicability} />
              </div>
              <div className="mt-3 p-3 rounded-md bg-[#F7F9FC] border border-[#E6EBF2] text-xs text-[#172B45]">
                {clause.explanation}
              </div>
              <p className="text-[11px] text-[#9AA7B8] mt-2">Source: {clause.sourceReference}</p>
            </Card>
          ))}
        </div>
      )}

      {activeTab === 'fraud' && <FraudRiskPanel analysis={claim.fraudAnalysis} />}

      {activeTab === 'decision' && <DecisionPanel decision={claim.decision} />}
    </div>
  )
}
