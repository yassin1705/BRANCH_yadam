import { FileText, X } from 'lucide-react'
import type { ClaimDocument } from '../../types/claim'
import { formatFileSize } from '../../utils/formatters'
import { Badge } from '../common/Badge'

interface UploadedFileListProps {
  documents: ClaimDocument[]
  onRemove: (id: string) => void
  disabled?: boolean
}

export function UploadedFileList({ documents, onRemove, disabled }: UploadedFileListProps) {
  if (documents.length === 0) return null

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-[#738198]">
          Selected Documents ({documents.length})
        </span>
      </div>

      <ul className="divide-y divide-[#E6EBF2] border border-[#E6EBF2] rounded-lg bg-white">
        {documents.map((doc) => (
          <li key={doc.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded bg-[#EAF1FA] text-[#173F75] flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#172B45] truncate">{doc.name}</p>
                <p className="text-[11px] text-[#738198] font-mono-tabular">
                  {doc.mimeType || 'document'} · {formatFileSize(doc.size)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {doc.status === 'ready' && <Badge tone="neutral">Ready</Badge>}
              {doc.status === 'processing' && <Badge tone="blue">Processing</Badge>}
              {doc.status === 'processed' && <Badge tone="green">Processed</Badge>}
              {doc.status === 'failed' && <Badge tone="red">Failed</Badge>}

              <button
                type="button"
                disabled={disabled}
                onClick={() => onRemove(doc.id)}
                className="p-1 rounded text-[#9AA7B8] hover:text-[#B42318] hover:bg-[#FEF3F2] disabled:opacity-40"
                aria-label={`Remove ${doc.name}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
