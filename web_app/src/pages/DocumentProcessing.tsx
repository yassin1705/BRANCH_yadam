import { AlertCircle, BrainCircuit, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { ClaimDetailsView } from '../components/claims/ClaimDetailsView'
import { Button } from '../components/common/Button'
import { Card } from '../components/common/Card'
import { useToast } from '../components/common/Toast'
import { AppLayout } from '../components/layout/AppLayout'
import { ProcessingPipeline } from '../components/processing/ProcessingPipeline'
import { UploadedFileList } from '../components/processing/UploadedFileList'
import { UploadZone } from '../components/processing/UploadZone'
import { BackendApiError, processClaimFile } from '../services/claimsService'
import { validateDocumentFile } from '../services/ocrService'
import type {
  ClaimDocument,
  ClaimRecord,
  PipelineStage,
  PipelineStageId,
  ProcessingStatus,
} from '../types/claim'

interface SelectedFileEntry {
  doc: ClaimDocument
  file: File
}

const INITIAL_STAGES: PipelineStage[] = [
  {
    id: 'validation',
    title: 'Document Validation',
    description: 'Verifying file format, size constraints, and readability.',
    status: 'Pending',
  },
  {
    id: 'ocr',
    title: 'OCR & Information Extraction',
    description: 'Running GLM-OCR text recognition on uploaded claim documents.',
    status: 'Pending',
  },
  {
    id: 'structuring',
    title: 'Evidence Structuring',
    description: 'Mapping extracted text and checkboxes into the 29-field claim schema.',
    status: 'Pending',
  },
  {
    id: 'policy',
    title: 'Policy Clause Identification',
    description: 'Evaluating applicable automobile policy conditions and exclusions.',
    status: 'Pending',
  },
  {
    id: 'fraud',
    title: 'Fraud Risk Assessment',
    description: 'Screening for license expiration, duplicate declarations, and inconsistencies.',
    status: 'Pending',
  },
  {
    id: 'decision',
    title: 'Explainable Decision Generation',
    description: 'Synthesizing coverage recommendation with traceable supporting evidence.',
    status: 'Pending',
  },
]

export function DocumentProcessing() {
  const { addToast } = useToast()

  const [entries, setEntries] = useState<SelectedFileEntry[]>([])
  const [stages, setStages] = useState<PipelineStage[]>(INITIAL_STAGES)
  const [isProcessing, setIsProcessing] = useState(false)
  const [errorState, setErrorState] = useState<{
    title: string
    message: string
    recovery: string
  } | null>(null)
  const [resultClaim, setResultClaim] = useState<ClaimRecord | null>(null)

  const updateStage = (id: PipelineStageId, status: ProcessingStatus, detail?: string) => {
    setStages((prev) =>
      prev.map((s) => (s.id === id ? { ...s, status, detail: detail ?? s.detail } : s))
    )
  }

  const handleFilesSelected = (fileList: FileList | File[]) => {
    setErrorState(null)
    const incoming = Array.from(fileList)
    const accepted: SelectedFileEntry[] = []

    for (const file of incoming) {
      const check = validateDocumentFile(file)
      if (!check.valid) {
        addToast({ tone: 'error', title: check.title, description: check.message })
        setErrorState({
          title: check.title,
          message: check.message,
          recovery: 'Select a valid PNG, JPG, or JPEG file under 15 MB.',
        })
        continue
      }

      const previewUrl = URL.createObjectURL(file)
      accepted.push({
        file,
        doc: {
          id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          status: 'ready',
          previewUrl,
        },
      })
    }

    if (accepted.length > 0) {
      setEntries((prev) => [...prev, ...accepted])
      setResultClaim(null)
      setStages(INITIAL_STAGES)
    }
  }

  const handleRemoveFile = (id: string) => {
    setEntries((prev) => {
      const target = prev.find((e) => e.doc.id === id)
      if (target?.doc.previewUrl) URL.revokeObjectURL(target.doc.previewUrl)
      return prev.filter((e) => e.doc.id !== id)
    })
  }

  const handleReset = () => {
    entries.forEach((e) => {
      if (e.doc.previewUrl) URL.revokeObjectURL(e.doc.previewUrl)
    })
    setEntries([])
    setStages(INITIAL_STAGES)
    setErrorState(null)
    setResultClaim(null)
  }

  const handleAnalyze = async () => {
    if (entries.length === 0) return

    setIsProcessing(true)
    setErrorState(null)
    setResultClaim(null)
    setStages(INITIAL_STAGES)

    const primary = entries[0]
    try {
      updateStage('validation', 'Completed', `${primary.doc.name} validated.`)
      updateStage('ocr', 'In Progress', `Running GLM-OCR pipeline on ${primary.doc.name}...`)
      setEntries((prev) =>
        prev.map((e, i) => (i === 0 ? { ...e, doc: { ...e.doc, status: 'processing' } } : e))
      )

      const claim = await processClaimFile(primary.file)

      // Preserve local previewUrl for EvidenceViewer
      if (claim.documents[0] && primary.doc.previewUrl) {
        claim.documents[0].previewUrl = primary.doc.previewUrl
      }

      updateStage('ocr', 'Completed', 'Unstructured OCR text extracted.')
      updateStage('structuring', 'Completed', 'Mapped 29 schema fields.')
      updateStage(
        'policy',
        'Completed',
        `${claim.policyClauses.filter((c) => c.applicability === 'Applicable').length} applicable clause(s) identified.`
      )
      updateStage(
        'fraud',
        'Completed',
        `Risk score ${claim.fraudAnalysis.score}/100 (${claim.fraudAnalysis.level}).`
      )
      updateStage('decision', 'Completed', `Recommendation: ${claim.decision.status}.`)

      setEntries((prev) =>
        prev.map((e) => ({ ...e, doc: { ...e.doc, status: 'processed' } }))
      )
      setResultClaim(claim)
      addToast({
        tone: 'success',
        title: `Claim ${claim.claimId} saved`,
        description: `Recommendation: ${claim.decision.status}`,
      })
    } catch (err) {
      const apiErr = err instanceof BackendApiError ? err : null
      const failedStage = (apiErr?.stage as PipelineStageId | undefined) || 'ocr'
      const title = apiErr?.title || 'Processing Failed'
      const message =
        err instanceof Error ? err.message : 'An unexpected error occurred during analysis.'
      const recovery =
        apiErr?.recovery || 'Ensure the Python backend and Ollama are running.'

      updateStage(failedStage, 'Failed', message)
      setEntries((prev) =>
        prev.map((e) =>
          e.doc.status === 'processing' ? { ...e, doc: { ...e.doc, status: 'failed' } } : e
        )
      )
      setErrorState({ title, message, recovery })
      addToast({ tone: 'error', title, description: message })
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <AppLayout
      title="Document Processing"
      subtitle="Submit an automobile insurance claim for intelligent extraction, analysis, and explainable evaluation."
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#172B45] tracking-[-0.015em]">
              Document Processing
            </h2>
            <p className="text-xs text-[#738198] mt-0.5">
              Submit an automobile insurance claim for intelligent extraction, analysis, and
              explainable evaluation.
            </p>
          </div>
          {(entries.length > 0 || resultClaim) && (
            <Button
              variant="secondary"
              size="sm"
              disabled={isProcessing}
              onClick={handleReset}
              icon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              New Analysis
            </Button>
          )}
        </div>

        {!resultClaim && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-4">
              <Card padding="md" className="space-y-4">
                <UploadZone onFilesSelected={handleFilesSelected} disabled={isProcessing} />
                <UploadedFileList
                  documents={entries.map((e) => e.doc)}
                  onRemove={handleRemoveFile}
                  disabled={isProcessing}
                />

                <div className="flex items-center justify-between pt-2 border-t border-[#E6EBF2]">
                  <span className="text-[11px] text-[#738198]">
                    Backend pipeline + <span className="font-mono-tabular">glm-ocr</span>
                  </span>
                  <Button
                    onClick={handleAnalyze}
                    disabled={entries.length === 0 || isProcessing}
                    icon={<BrainCircuit className="w-4 h-4" />}
                  >
                    {isProcessing ? 'Analyzing Claim...' : 'Analyze Claim'}
                  </Button>
                </div>
              </Card>

              {errorState && (
                <div className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] p-4 flex items-start gap-3">
                  <AlertCircle className="w-4 h-4 text-[#B42318] shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <p className="font-semibold text-[#B42318]">{errorState.title}</p>
                    <p className="text-[#7A271A] mt-0.5">{errorState.message}</p>
                    <p className="text-[#738198] mt-1.5">
                      <span className="font-medium text-[#172B45]">Recovery:</span>{' '}
                      {errorState.recovery}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-5">
              <ProcessingPipeline stages={stages} />
            </div>
          </div>
        )}

        {resultClaim && <ClaimDetailsView claim={resultClaim} />}
      </div>
    </AppLayout>
  )
}
