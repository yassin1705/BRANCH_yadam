import { FileText, FolderOpen, Upload } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'

export interface DroppedFileItem {
  file: File
  relativePath: string
}

interface UploadZoneProps {
  onFilesSelected: (files: FileList | File[] | DroppedFileItem[]) => void
  disabled?: boolean
}

const directoryInputAttributes = {
  webkitdirectory: '',
  directory: '',
}

async function collectFilesFromEntry(
  entry: FileSystemEntry,
  prefix = ''
): Promise<DroppedFileItem[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry
    return new Promise((resolve) => {
      fileEntry.file(
        (file) =>
          resolve([
            {
              file,
              relativePath: prefix ? `${prefix}/${file.name}` : file.name,
            },
          ]),
        () => resolve([])
      )
    })
  }
  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry
    const reader = dirEntry.createReader()
    const entries: FileSystemEntry[] = await new Promise((resolve) => {
      const all: FileSystemEntry[] = []
      const readBatch = () => {
        reader.readEntries(
          (batch) => {
            if (batch.length === 0) {
              resolve(all)
            } else {
              all.push(...batch)
              readBatch()
            }
          },
          () => resolve(all)
        )
      }
      readBatch()
    })
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name
    const nested = await Promise.all(
      entries.map((child) => collectFilesFromEntry(child, nextPrefix))
    )
    return nested.flat()
  }
  return []
}

export function UploadZone({ onFilesSelected, disabled }: UploadZoneProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    if (!disabled) setIsDragging(true)
  }

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
    if (disabled) return

    const items = Array.from(e.dataTransfer.items || [])
    const entries = items
      .map((item) => item.webkitGetAsEntry?.())
      .filter((entry): entry is FileSystemEntry => entry != null)

    if (entries.length > 0) {
      const collected = (
        await Promise.all(entries.map((entry) => collectFilesFromEntry(entry)))
      ).flat()
      if (collected.length > 0) {
        onFilesSelected(collected)
        return
      }
    }

    if (e.dataTransfer.files.length > 0) {
      onFilesSelected(e.dataTransfer.files)
    }
  }

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
      className={`border border-dashed rounded-lg p-8 text-center transition-colors ${
        disabled
          ? 'bg-[#F7F9FC] border-[#E6EBF2] opacity-60 cursor-not-allowed'
          : isDragging
          ? 'bg-[#EAF1FA]/70 border-[#173F75]'
          : 'bg-white border-[#CBD5E1] hover:border-[#3569A5] hover:bg-[#F7F9FC]/60'
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFilesSelected(e.target.files)
            e.target.value = ''
          }
        }}
        className="hidden"
        disabled={disabled}
      />

      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...directoryInputAttributes}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFilesSelected(e.target.files)
            e.target.value = ''
          }
        }}
        className="hidden"
        disabled={disabled}
      />

      <div className="w-10 h-10 rounded-md bg-[#EAF1FA] text-[#173F75] flex items-center justify-center mx-auto mb-3">
        <FileText className="w-5 h-5" />
      </div>

      <p className="text-sm font-medium text-[#172B45]">
        Drop a claim folder (e.g. <code className="font-mono-tabular text-xs">data/claims/fraud</code>) or documents here
      </p>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && folderInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#173F75] text-white hover:bg-[#102E57] disabled:opacity-50 cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>Select Claim Folder</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#EAF1FA] text-[#173F75] hover:bg-[#DCE7F7] disabled:opacity-50 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Browse Files</span>
        </button>
      </div>

      <p className="text-[11px] text-[#9AA7B8] mt-3">
        Accepts folders with <code className="font-mono-tabular">img_xxxx.png</code> (auto-converted to PDF for GLM-OCR) + vehicle damage photos (<code className="font-mono-tabular">.jpg/.png</code> for YOLO cost &amp; EXIF fraud analysis)
      </p>
    </div>
  )
}
