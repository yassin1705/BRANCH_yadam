import { FileText, ScanSearch } from 'lucide-react'
import { useState } from 'react'
import type { ClaimDocument, EvidenceSnippet } from '../../types/claim'
import { Card, CardHeader } from '../common/Card'

interface EvidenceViewerProps {
  documents: ClaimDocument[]
  rawOcrText: string
  evidenceSnippets: EvidenceSnippet[]
}

export function EvidenceViewer({
  documents,
  rawOcrText,
  evidenceSnippets,
}: EvidenceViewerProps) {
  const [selectedIdx, setSelectedIdx] = useState(0)
  const activeDoc = documents[selectedIdx] ?? documents[0]

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Left: Document Preview & Selector */}
      <Card padding="md" className="flex flex-col">
        <CardHeader
          title="Source Document"
          description="Original uploaded claim scan or PDF."
          action={
            documents.length > 1 ? (
              <select
                value={selectedIdx}
                onChange={(e) => setSelectedIdx(Number(e.target.value))}
                className="h-8 px-2 text-xs bg-white border border-[#E6EBF2] rounded-md text-[#172B45]"
                aria-label="Select document"
              >
                {documents.map((d, i) => (
                  <option key={d.id} value={i}>
                    {d.name}
                  </option>
                ))}
              </select>
            ) : undefined
          }
        />

        <div className="mt-4 flex-1 min-h-[340px] rounded-md border border-[#E6EBF2] bg-[#F7F9FC] flex items-center justify-center overflow-hidden p-3">
          {activeDoc?.previewUrl ? (
            activeDoc.mimeType === 'application/pdf' ? (
              <iframe
                src={activeDoc.previewUrl}
                title={activeDoc.name}
                className="w-full h-[380px] rounded border-0"
              />
            ) : (
              <img
                src={activeDoc.previewUrl}
                alt={activeDoc.name}
                className="max-h-[420px] w-auto object-contain rounded"
              />
            )
          ) : (
            <div className="text-center max-w-xs px-4">
              <FileText className="w-8 h-8 text-[#9AA7B8] mx-auto mb-2" />
              <p className="text-xs font-medium text-[#172B45]">{activeDoc?.name ?? 'Document'}</p>
              <p className="text-[11px] text-[#738198] mt-1">
                {activeDoc?.datasetPath
                  ? `Dataset reference: ${activeDoc.datasetPath}`
                  : 'Binary preview is available during the active upload session.'}
              </p>
            </div>
          )}
        </div>
      </Card>

      {/* Right: Extracted Evidence & Raw OCR */}
      <Card padding="md" className="flex flex-col space-y-4">
        <CardHeader
          title="Extracted Evidence & OCR Trace"
          description="Text snippets and raw GLM-OCR output linked to the source document."
          action={
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#173F75] bg-[#EAF1FA] px-2 py-0.5 rounded">
              <ScanSearch className="w-3 h-3" />
              GLM-OCR
            </span>
          }
        />

        {evidenceSnippets.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#738198]">
              Key Evidence Snippets
            </p>
            <div className="space-y-1.5">
              {evidenceSnippets.map((snip) => (
                <div
                  key={snip.id}
                  className="p-2.5 rounded-md bg-[#F7F9FC] border border-[#E6EBF2] text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#173F75]">{snip.label}</span>
                    <span className="text-[11px] font-mono-tabular text-[#9AA7B8]">
                      {snip.documentName} · p.{snip.page}
                    </span>
                  </div>
                  <p className="text-[#172B45] mt-1 font-mono-tabular text-[11px] leading-relaxed">
                    {snip.text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex-1 flex flex-col min-h-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#738198] mb-1.5">
            Raw Unstructured OCR Output
          </p>
          <pre className="flex-1 max-h-[240px] overflow-y-auto p-3 rounded-md bg-[#F7F9FC] border border-[#E6EBF2] text-[11px] font-mono-tabular text-[#172B45] whitespace-pre-wrap leading-relaxed">
            {activeDoc?.ocrText || rawOcrText || 'No raw OCR text recorded.'}
          </pre>
        </div>
      </Card>
    </div>
  )
}
