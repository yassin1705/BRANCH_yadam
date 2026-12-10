import type { ClaimFormFields } from '../types/claim'
import { API_BASE_URL } from './api'

const OLLAMA_BASE_URL = '/ollama'

export const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024 // 15 MB
export const ACCEPTED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'application/pdf',
])

export class OcrServiceError extends Error {
  title: string
  recoveryAction: string

  constructor(title: string, message: string, recoveryAction: string) {
    super(message)
    this.name = 'OcrServiceError'
    this.title = title
    this.recoveryAction = recoveryAction
  }
}

export function validateDocumentFile(file: File): { valid: true } | { valid: false; title: string; message: string } {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  const validExt = ['png', 'jpg', 'jpeg', 'pdf'].includes(ext)
  if (!ACCEPTED_MIME_TYPES.has(file.type) && !validExt) {
    return {
      valid: false,
      title: 'Unsupported File Format',
      message: `"${file.name}" is not supported. Upload PNG, JPG, JPEG, or PDF documents.`,
    }
  }
  if (file.size === 0) {
    return {
      valid: false,
      title: 'Invalid Empty Document',
      message: `"${file.name}" is 0 bytes and cannot be processed.`,
    }
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      title: 'File Exceeds Size Limit',
      message: `"${file.name}" exceeds the 15 MB maximum upload limit.`,
    }
  }
  return { valid: true }
}

/**
 * Exact 29-field JSON schema matching src/axa_yadam/__init__.py STRUCTURED_SCHEMA
 */
const STRUCTURED_SCHEMA = {
  type: 'object',
  properties: {
    nom_prenom: { type: 'string' },
    num_police: { type: 'string' },
    immatriculation: { type: 'string' },
    marque: { type: 'string' },
    tel_assure: { type: 'string' },
    date_heure_accident: { type: 'string' },
    date_mise_circulation: { type: 'string' },
    tel_conducteur: { type: 'string' },
    num_permis: { type: 'string' },
    validite_permis: { type: 'string' },
    permis_expire: { type: 'boolean' },
    lieu_accident: { type: 'string' },
    nature_sinistre: {
      type: 'string',
      enum: [
        'cas_fortuit',
        'renversement',
        'vandalisme',
        'collision',
        'bris_de_glace',
        'vol',
        'incendie',
        'autres',
      ],
    },
    points_de_choc: {
      type: 'array',
      items: {
        type: 'string',
        enum: ['AVANT', 'ARRIERE', 'GAUCHE', 'DROITE'],
      },
    },
    circonstances: { type: 'string' },
    premiere_declaration: { type: 'string', enum: ['oui', 'non'] },
    type_declaration: { type: 'string', enum: ['intermediaire', 'directe'] },
    conducteur_blesse: { type: 'string', enum: ['oui', 'non'] },
    autres_blesses: { type: 'string', enum: ['oui', 'non'] },
    ivresse: { type: 'string', enum: ['oui', 'non'] },
    vehicule_roulant: { type: 'string', enum: ['oui', 'non'] },
    constat_amiable: { type: 'string', enum: ['oui', 'non'] },
    constat_police: { type: 'string', enum: ['oui', 'non'] },
    pv_police: { type: 'string', enum: ['oui', 'non'] },
    recepisse: { type: 'string', enum: ['oui', 'non'] },
    appel_assistance: { type: 'string', enum: ['oui', 'non'] },
    appel_remorquage: { type: 'string', enum: ['oui', 'non'] },
    assistance_precision: { type: 'string' },
    remorquage_precision: { type: 'string' },
  },
  required: [
    'nom_prenom',
    'num_police',
    'immatriculation',
    'marque',
    'tel_assure',
    'date_heure_accident',
    'date_mise_circulation',
    'tel_conducteur',
    'num_permis',
    'validite_permis',
    'permis_expire',
    'lieu_accident',
    'nature_sinistre',
    'points_de_choc',
    'circonstances',
    'premiere_declaration',
    'type_declaration',
    'conducteur_blesse',
    'autres_blesses',
    'ivresse',
    'vehicule_roulant',
    'constat_amiable',
    'constat_police',
    'pv_police',
    'recepisse',
    'appel_assistance',
    'appel_remorquage',
    'assistance_precision',
    'remorquage_precision',
  ],
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const commaIdx = result.indexOf(',')
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result)
    }
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`))
    reader.readAsDataURL(file)
  })
}

async function callGlmOcr(prompt: string, imageB64: string, formatSchema?: object): Promise<string> {
  const payload: Record<string, unknown> = {
    model: 'glm-ocr',
    stream: false,
    options: { num_ctx: 16384, num_predict: 4096, temperature: 0 },
    messages: [
      {
        role: 'user',
        content: prompt,
        images: [imageB64],
      },
    ],
  }

  if (formatSchema) {
    payload.format = formatSchema
  }

  let response: Response
  try {
    response = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(180_000),
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new OcrServiceError(
        'Processing Timeout',
        'GLM-OCR exceeded the 180-second processing window.',
        'Retry with a single page or lower-resolution scan.'
      )
    }
    throw new OcrServiceError(
      'AI Engine Unavailable',
      'Could not connect to the local Ollama GLM-OCR service.',
      'Start Ollama (ollama serve) and verify glm-ocr is pulled (ollama pull glm-ocr).'
    )
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '')
    throw new OcrServiceError(
      'OCR Extraction Failed',
      `GLM-OCR returned HTTP ${response.status}${errText ? `: ${errText}` : '.'}`,
      'Verify the glm-ocr model is installed and the uploaded image is not corrupted.'
    )
  }

  const data = (await response.json()) as { message?: { content?: string } }
  const content = data.message?.content
  if (!content) {
    throw new OcrServiceError(
      'Empty OCR Response',
      'GLM-OCR completed without returning extracted text.',
      'Check image legibility and try uploading a clearer scan.'
    )
  }
  return content
}

export async function extractDocumentWithOcr(file: File): Promise<{
  unstructuredText: string
  structuredFields: ClaimFormFields
}> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')

  if (isPdf) {
    if (API_BASE_URL) {
      const formData = new FormData()
      formData.append('file', file)
      const res = await fetch(`${API_BASE_URL}/documents/ingest`, {
        method: 'POST',
        body: formData,
        signal: AbortSignal.timeout(180_000),
      })
      if (!res.ok) {
        throw new OcrServiceError(
          'Backend PDF Ingestion Failed',
          `Backend returned HTTP ${res.status} while processing "${file.name}".`,
          'Verify the backend PDF ingestion service is running.'
        )
      }
      return (await res.json()) as {
        unstructuredText: string
        structuredFields: ClaimFormFields
      }
    }

    throw new OcrServiceError(
      'PDF Ingestion Requires Backend Rasterizer',
      `Direct browser-to-Ollama GLM-OCR accepts image files (PNG, JPG, JPEG). "${file.name}" is a PDF.`,
      'Upload a PNG/JPG scan (e.g. from dataset/images/) or configure VITE_API_BASE_URL for server-side PDF ingestion.'
    )
  }

  const imageB64 = await fileToBase64(file)
  const unstructuredText = (await callGlmOcr('Text Recognition:', imageB64)).trim()

  const structuredPrompt =
    'Extract the claim form data into the JSON schema using the image and OCR text.\n' +
    'Rules:\n' +
    '- For circonstances, extract the handwritten accident description sentence.\n' +
    '- For checkboxes and points_de_choc, include only marked/checked values.\n' +
    '- Use "" for assistance_precision and remorquage_precision if blank.\n\n' +
    `OCR text:\n${unstructuredText}`

  const structuredRaw = await callGlmOcr(structuredPrompt, imageB64, STRUCTURED_SCHEMA)
  let structuredFields: ClaimFormFields
  try {
    structuredFields = JSON.parse(structuredRaw) as ClaimFormFields
  } catch {
    throw new OcrServiceError(
      'Structured Parsing Failed',
      'GLM-OCR returned malformed JSON during evidence structuring.',
      'Retry extraction or inspect the raw unstructured OCR output.'
    )
  }

  return { unstructuredText, structuredFields }
}
