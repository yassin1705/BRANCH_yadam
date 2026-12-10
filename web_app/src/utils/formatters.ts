import type { NatureSinistre } from '../types/claim'

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function formatDateShort(isoString: string): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return isoString
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

export function formatDateTime(isoString: string): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return isoString
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function formatRelativeTime(isoString: string): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return isoString
  const diffMs = Date.now() - date.getTime()
  const diffMin = Math.floor(diffMs / 60000)
  if (diffMin < 1) return 'Just now'
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 7) return `${diffDay}d ago`
  return formatDateShort(isoString)
}

const NATURE_LABELS: Record<Exclude<NatureSinistre, ''>, string> = {
  cas_fortuit: 'Fortuitous Event (Cas fortuit)',
  renversement: 'Vehicle Rollover (Renversement)',
  vandalisme: 'Vandalism (Acte de vandalisme)',
  collision: 'Collision',
  bris_de_glace: 'Glass Breakage (Bris de glace)',
  vol: 'Theft (Vol)',
  incendie: 'Fire (Incendie)',
  autres: 'Other Peril (Autres)',
}

export function formatNatureSinistre(nature: NatureSinistre): string {
  if (!nature) return 'Not identified'
  return NATURE_LABELS[nature] ?? nature
}
