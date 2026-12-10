import { FileText, Upload } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'

interface UploadZoneProps {
  onFilesSelected: (files: FileList | File[]) => void
  disabled?: boolean
}

export function UploadZone({ onFilesSelected, disabled }: UploadZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    if (!disabled) setIsDragging(true)
  }

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
    if (!disabled && e.dataTransfer.files.length > 0) {
      onFilesSelected(e.dataTransfer.files)
    }
  }

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => !disabled && inputRef.current?.click()}
      role="button"
      tabIndex={disabled ? -1 : 0}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          inputRef.current?.click()
        }
      }}
      className={`border border-dashed rounded-lg p-8 text-center transition-colors ${
        disabled
          ? 'bg-[#F7F9FC] border-[#E6EBF2] opacity-60 cursor-not-allowed'
          : isDragging
          ? 'bg-[#EAF1FA]/70 border-[#173F75] cursor-pointer'
          : 'bg-white border-[#CBD5E1] hover:border-[#3569A5] hover:bg-[#F7F9FC]/60 cursor-pointer'
      }`}
    >
      <input
        ref={inputRef}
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

      <div className="w-10 h-10 rounded-md bg-[#EAF1FA] text-[#173F75] flex items-center justify-center mx-auto mb-3">
        <FileText className="w-5 h-5" />
      </div>

      <p className="text-sm font-medium text-[#172B45]">Drop your documents here</p>
      <p className="text-xs text-[#3569A5] font-medium mt-1 inline-flex items-center gap-1">
        <Upload className="w-3.5 h-3.5" />
        <span>or browse files</span>
      </p>
      <p className="text-[11px] text-[#9AA7B8] mt-3">
        Supported formats: PNG, JPG, JPEG (live GLM-OCR) · PDF (backend ingestion) · Max 15 MB per file
      </p>
    </div>
  )
}
