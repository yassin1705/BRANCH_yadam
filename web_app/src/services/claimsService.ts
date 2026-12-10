import type { ActivityEvent, ClaimRecord } from '../types/claim'
import { API_BASE_URL } from './api'

export class BackendApiError extends Error {
  stage?: string
  title: string
  recovery: string

  constructor(title: string, message: string, recovery: string, stage?: string) {
    super(message)
    this.name = 'BackendApiError'
    this.title = title
    this.recovery = recovery
    this.stage = stage
  }
}

export async function fetchClaims(): Promise<ClaimRecord[]> {
  const res = await fetch(`${API_BASE_URL}/claims`, {
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch claims (HTTP ${res.status})`)
  }
  return (await res.json()) as ClaimRecord[]
}

export async function fetchClaimById(claimId: string): Promise<ClaimRecord | undefined> {
  const res = await fetch(`${API_BASE_URL}/claims/${encodeURIComponent(claimId)}`, {
    signal: AbortSignal.timeout(5000),
  })
  if (res.status === 404) return undefined
  if (!res.ok) {
    throw new Error(`Failed to fetch claim ${claimId} (HTTP ${res.status})`)
  }
  return (await res.json()) as ClaimRecord
}

export async function fetchActivityEvents(): Promise<ActivityEvent[]> {
  const res = await fetch(`${API_BASE_URL}/activity`, {
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch activity (HTTP ${res.status})`)
  }
  return (await res.json()) as ActivityEvent[]
}

export async function deleteClaimById(claimId: string): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/claims/${encodeURIComponent(claimId)}`, {
    method: 'DELETE',
  })
  if (!res.ok) {
    throw new Error(`Failed to delete claim ${claimId} (HTTP ${res.status})`)
  }
}

export async function clearAllClaimsApi(): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/claims`, {
    method: 'DELETE',
  })
  if (!res.ok) {
    throw new Error(`Failed to clear claims (HTTP ${res.status})`)
  }
}

export async function updateClaimFields(
  claimId: string,
  fields: Record<string, unknown>
): Promise<ClaimRecord> {
  const res = await fetch(`${API_BASE_URL}/claims/${encodeURIComponent(claimId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  })
  if (!res.ok) {
    throw new Error(`Failed to update claim ${claimId} (HTTP ${res.status})`)
  }
  return (await res.json()) as ClaimRecord
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const idx = result.indexOf(',')
      resolve(idx >= 0 ? result.slice(idx + 1) : result)
    }
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`))
    reader.readAsDataURL(file)
  })
}

export async function processClaimFile(file: File): Promise<ClaimRecord> {
  return processClaimFolder([file])
}

export async function processClaimFolder(
  files: File[],
  folderName?: string
): Promise<ClaimRecord> {
  const encodedFiles = await Promise.all(
    files.map(async (file) => ({
      filename: file.name,
      mimeType: file.type || 'image/png',
      contentBase64: await fileToBase64(file),
    }))
  )

  let res: Response
  try {
    res = await fetch(`${API_BASE_URL}/claims/process-folder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        folderName,
        files: encodedFiles,
      }),
      signal: AbortSignal.timeout(180_000),
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new BackendApiError(
        'Processing Timeout',
        'Claim processing exceeded 180 seconds.',
        'Retry with a single claim folder or lower-resolution scan.',
        'ocr'
      )
    }
    throw new BackendApiError(
      'Backend API Unavailable',
      'Could not connect to the Yadam Python backend.',
      'Start the backend server with: uv run python -m axa_yadam.server',
      'validation'
    )
  }

  const data = (await res.json()) as ClaimRecord & {
    stage?: string
    title?: string
    message?: string
    recovery?: string
  }

  if (!res.ok) {
    throw new BackendApiError(
      data.title || 'Processing Failed',
      data.message || `Backend returned HTTP ${res.status}`,
      data.recovery || 'Check backend logs and retry.',
      data.stage
    )
  }

  return data
}

export function exportClaimJson(claim: ClaimRecord): void {
  const blob = new Blob([JSON.stringify(claim, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${claim.claimId}-structured.json`
  a.click()
  URL.revokeObjectURL(url)
}

export function downloadClaimReport(claim: ClaimRecord): void {
  const lines = [
    `YADAM — AUTOMOBILE INSURANCE CLAIM ANALYSIS REPORT`,
    `==================================================`,
    `Claim ID:         ${claim.claimId}`,
    `Policyholder:     ${claim.fields.nom_prenom || 'N/A'}`,
    `Policy Number:    ${claim.fields.num_police || 'N/A'}`,
    `Vehicle:          ${claim.fields.marque || 'N/A'} (${claim.fields.immatriculation || 'N/A'})`,
    `Accident Date:    ${claim.fields.date_heure_accident || 'N/A'}`,
    `Location:         ${claim.fields.lieu_accident || 'N/A'}`,
    `Submission Date:  ${claim.submissionDate}`,
    ``,
    `FINAL RECOMMENDATION: ${claim.decision.status}`,
    `Summary: ${claim.decision.summary}`,
    ``,
    `FRAUD RISK ASSESSMENT: ${claim.fraudAnalysis.level} (${claim.fraudAnalysis.score}/100)`,
    `${claim.fraudAnalysis.summary}`,
    ...claim.fraudAnalysis.indicators.map((i) => `  - [${i.severity}] ${i.title}: ${i.evidence}`),
    ``,
    `APPLICABLE POLICY CLAUSES:`,
    ...claim.policyClauses.map((c) => `  - ${c.code} (${c.applicability}): ${c.explanation}`),
    ``,
    `DISCLAIMER: ${claim.decision.disclaimer}`,
  ]
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${claim.claimId}-analysis-report.txt`
  a.click()
  URL.revokeObjectURL(url)
}
