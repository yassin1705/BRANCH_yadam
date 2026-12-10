import { AlertCircle, BrainCircuit, FolderCheck, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ClaimDetailsView } from '../components/claims/ClaimDetailsView'
import { Button } from '../components/common/Button'
import { Card } from '../components/common/Card'
import { useToast } from '../components/common/Toast'
import { AppLayout } from '../components/layout/AppLayout'
import { ProcessingPipeline } from '../components/processing/ProcessingPipeline'
import { UploadedFileList } from '../components/processing/UploadedFileList'
import { UploadZone, type DroppedFileItem } from '../components/processing/UploadZone'
import { BackendApiError, processClaimFolder } from '../services/claimsService'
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
  folderGroup: string
}

const IMG_TO_PDF_RE = /^img_\d+\.(png|jpe?g)$/i

function inferFolderGroup(relativePath: string): string {
  const parts = relativePath.split('/').filter(Boolean)
  if (parts.length >= 3) {
    return parts[parts.length - 2]
  }
  if (parts.length === 2) {
    return parts[0]
  }
  return 'Claim Bundle'
}

const INITIAL_STAGES: PipelineStage[] = [
  {
    id: 'validation',
    title: 'Document & Folder Ingestion',
    description: 'Validating claim folder files and converting img_xxxx.png scans to PDF.',
    status: 'Pending',
  },
  {
    id: 'ocr',
    title: 'OCR & Information Extraction',
    description: 'Running GLM-OCR text recognition on declaration documents.',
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
    title: 'Policy & Damage Cost Evaluation',
    description: 'Matching policy clauses and running YOLO damage cost estimation.',
    status: 'Pending',
  },
  {
    id: 'fraud',
    title: 'Fraud Risk Assessment',
    description: 'Evaluating form consistency, EXIF photo metadata, and CV damage alignment.',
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
  const [resultClaims, setResultClaims] = useState<ClaimRecord[]>([])
  const [activeClaimIdx, setActiveClaimIdx] = useState(0)

  const resultClaim = resultClaims[activeClaimIdx] ?? null

  const folderGroups = useMemo(() => {
    const map = new Map<string, SelectedFileEntry[]>()
    for (const entry of entries) {
      const list = map.get(entry.folderGroup) ?? []
      list.push(entry)
      map.set(entry.folderGroup, list)
    }
    return Array.from(map.entries()).map(([folderName, items]) => ({
      folderName,
      items,
    }))
  }, [entries])

  const pdfConversionCount = useMemo(
    () => entries.filter((e) => IMG_TO_PDF_RE.test(e.file.name)).length,
    [entries]
  )

  const updateStage = (id: PipelineStageId, status: ProcessingStatus, detail?: string) => {
    setStages((prev) =>
      prev.map((s) => (s.id === id ? { ...s, status, detail: detail ?? s.detail } : s))
    )
  }

  const handleFilesSelected = (input: FileList | File[] | DroppedFileItem[]) => {
    setErrorState(null)
    const rawItems: DroppedFileItem[] = Array.from(input as ArrayLike<File | DroppedFileItem>).map(
      (item) => {
        if ('file' in item && 'relativePath' in item) {
          return item
        }
        const f = item as File
        const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
        return { file: f, relativePath: rel }
      }
    )

    const accepted: SelectedFileEntry[] = []

    for (const { file, relativePath } of rawItems) {
      if (file.name.startsWith('.') || file.name === 'Thumbs.db') {
        continue
      }
      const check = validateDocumentFile(file)
      if (!check.valid) {
        addToast({ tone: 'error', title: check.title, description: check.message })
        setErrorState({
          title: check.title,
          message: check.message,
          recovery: 'Select a valid PNG, JPG, JPEG, or PDF file under 15 MB.',
        })
        continue
      }

      const previewUrl = URL.createObjectURL(file)
      const folderGroup = inferFolderGroup(relativePath)
      accepted.push({
        file,
        folderGroup,
        doc: {
          id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: relativePath !== file.name ? `${folderGroup}/${file.name}` : file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          status: 'ready',
          previewUrl,
        },
      })
    }

    if (accepted.length > 0) {
      setEntries((prev) => [...prev, ...accepted])
      setResultClaims([])
      setActiveClaimIdx(0)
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
    setResultClaims([])
    setActiveClaimIdx(0)
  }

  const handleAnalyze = async () => {
    if (folderGroups.length === 0) return

    setIsProcessing(true)
    setErrorState(null)
    setResultClaims([])
    setActiveClaimIdx(0)
    setStages(INITIAL_STAGES)

    const processed: ClaimRecord[] = []

    try {
      for (let i = 0; i < folderGroups.length; i++) {
        const group = folderGroups[i]
        const label =
          folderGroups.length > 1
            ? `[${i + 1}/${folderGroups.length}] ${group.folderName}`
            : group.folderName

        updateStage(
          'validation',
          'Completed',
          `${label}: ${group.items.length} file(s) validated & img_xxxx.png converted to PDF.`
        )
        updateStage('ocr', 'In Progress', `Running GLM-OCR + YOLO + Fraud pipeline on ${label}...`)

        setEntries((prev) =>
          prev.map((e) =>
            e.folderGroup === group.folderName
              ? { ...e, doc: { ...e.doc, status: 'processing' } }
              : e
          )
        )

        const claim = await processClaimFolder(
          group.items.map((item) => item.file),
          group.folderName
        )

        processed.push(claim)

        setEntries((prev) =>
          prev.map((e) =>
            e.folderGroup === group.folderName
              ? { ...e, doc: { ...e.doc, status: 'processed' } }
              : e
          )
        )
      }

      const last = processed[processed.length - 1]
      updateStage('ocr', 'Completed', 'Unstructured OCR text extracted.')
      updateStage('structuring', 'Completed', 'Mapped 29 schema fields.')
      updateStage(
        'policy',
        'Completed',
        `${last.policyClauses.filter((c) => c.applicability === 'Applicable').length} clause(s) · Est. repair ${last.damageEvaluation?.total_estimated_cost_dh ?? 0} DH.`
      )
      updateStage(
        'fraud',
        'Completed',
        `Risk score ${last.fraudAnalysis.score}/100 (${last.fraudAnalysis.level}).`
      )
      updateStage('decision', 'Completed', `Recommendation: ${last.decision.status}.`)

      setResultClaims(processed)
      setActiveClaimIdx(0)
      addToast({
        tone: 'success',
        title:
          processed.length === 1
            ? `Claim ${last.claimId} saved`
            : `${processed.length} claims processed & saved`,
        description: `Recommendation: ${last.decision.status}`,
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
      if (processed.length > 0) {
        setResultClaims(processed)
      }
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <AppLayout
      title="Document Processing"
      subtitle="Submit a claim folder or documents for OCR extraction, PDF conversion, damage cost evaluation, and fraud screening."
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#172B45] tracking-[-0.015em]">
              Document Processing
            </h2>
            <p className="text-xs text-[#738198] mt-0.5">
              Upload a claim folder (such as <code className="font-mono-tabular">data/claims/fraud</code>) to convert <code className="font-mono-tabular">img_xxxx.png</code> scans to PDF and run all AI modules.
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

                {folderGroups.length > 0 && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-[#EAF1FA]/60 border border-[#C7DAEE] text-xs text-[#173F75]">
                    <div className="flex items-center gap-2">
                      <FolderCheck className="w-4 h-4 shrink-0" />
                      <span>
                        Detected <strong>{folderGroups.length}</strong> claim folder(s) ·{' '}
                        <strong>{pdfConversionCount}</strong>{' '}
                        <code className="font-mono-tabular">img_xxxx.png</code> file(s) will be converted to PDF
                      </span>
                    </div>
                  </div>
                )}

                <UploadedFileList
                  documents={entries.map((e) => e.doc)}
                  onRemove={handleRemoveFile}
                  disabled={isProcessing}
                />

                <div className="flex items-center justify-between pt-2 border-t border-[#E6EBF2]">
                  <span className="text-[11px] text-[#738198]">
                    GLM-OCR + YOLO Cost Estimator + Fraud Detector
                  </span>
                  <Button
                    onClick={() => void handleAnalyze()}
                    disabled={entries.length === 0 || isProcessing}
                    icon={<BrainCircuit className="w-4 h-4" />}
                  >
                    {isProcessing
                      ? 'Analyzing Claim(s)...'
                      : folderGroups.length > 1
                      ? `Analyze ${folderGroups.length} Claims`
                      : 'Analyze Claim'}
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

        {resultClaims.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 p-3 rounded-lg bg-[#F7F9FC] border border-[#E6EBF2]">
            <span className="text-xs font-medium text-[#738198] mr-1">
              Processed Claims ({resultClaims.length}):
            </span>
            {resultClaims.map((c, idx) => (
              <button
                key={c.claimId}
                type="button"
                onClick={() => setActiveClaimIdx(idx)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  idx === activeClaimIdx
                    ? 'bg-[#173F75] text-white'
                    : 'bg-white border border-[#E6EBF2] text-[#172B45] hover:bg-[#EAF1FA]'
                }`}
              >
                {c.folderName ? `${c.folderName} (${c.claimId})` : c.claimId}
              </button>
            ))}
          </div>
        )}

        {resultClaim && <ClaimDetailsView key={resultClaim.claimId} claim={resultClaim} />}
      </div>
    </AppLayout>
  )
}
