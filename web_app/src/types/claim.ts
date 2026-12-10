export type YesNoValue = 'oui' | 'non' | ''

export type NatureSinistre =
  | 'cas_fortuit'
  | 'renversement'
  | 'vandalisme'
  | 'collision'
  | 'bris_de_glace'
  | 'vol'
  | 'incendie'
  | 'autres'
  | ''

export type ImpactZone = 'AVANT' | 'ARRIERE' | 'GAUCHE' | 'DROITE'

export type DeclarationType = 'intermediaire' | 'directe' | ''

/**
 * Exact 29 fields matching dataset/labels/*.json and src/axa_yadam/__init__.py STRUCTURED_SCHEMA
 */
export interface ClaimFormFields {
  nom_prenom: string
  num_police: string
  immatriculation: string
  marque: string
  tel_assure: string
  date_heure_accident: string
  date_mise_circulation: string
  tel_conducteur: string
  num_permis: string
  validite_permis: string
  permis_expire: boolean
  lieu_accident: string
  nature_sinistre: NatureSinistre
  points_de_choc: ImpactZone[]
  circonstances: string
  premiere_declaration: YesNoValue
  type_declaration: DeclarationType
  conducteur_blesse: YesNoValue
  autres_blesses: YesNoValue
  ivresse: YesNoValue
  vehicule_roulant: YesNoValue
  constat_amiable: YesNoValue
  constat_police: YesNoValue
  pv_police: YesNoValue
  recepisse: YesNoValue
  appel_assistance: YesNoValue
  appel_remorquage: YesNoValue
  assistance_precision: string
  remorquage_precision: string
}

export type DecisionStatus = 'COVERED' | 'NOT COVERED' | 'HUMAN REVIEW'
export type FraudRiskLevel = 'Low' | 'Medium' | 'High'
export type ProcessingStatus = 'Pending' | 'In Progress' | 'Completed' | 'Failed'

export type PipelineStageId =
  | 'validation'
  | 'ocr'
  | 'structuring'
  | 'policy'
  | 'fraud'
  | 'decision'

export interface PipelineStage {
  id: PipelineStageId
  title: string
  description: string
  status: ProcessingStatus
  detail?: string
}

export type FieldExtractionStatus = 'extracted' | 'missing' | 'uncertain' | 'contradictory'
export type FieldCategory = 'Policyholder' | 'Vehicle' | 'Accident' | 'Claim'

export interface ExtractedFieldItem {
  key: keyof ClaimFormFields
  label: string
  category: FieldCategory
  value: string
  status: FieldExtractionStatus
  sourceDocument: string
  evidenceSnippet?: string
  note?: string
  evidenceId?: string
}

export type ClauseApplicability = 'Applicable' | 'Not Applicable' | 'Requires Verification'

export interface PolicyClauseEvaluation {
  id: string
  code: string
  title: string
  summary: string
  applicability: ClauseApplicability
  explanation: string
  sourceReference: string
  evidenceId?: string
}

export interface FraudIndicator {
  id: string
  title: string
  severity: FraudRiskLevel
  description: string
  evidence: string
  confidence?: number
  evidenceId?: string
}

export interface FraudAnalysis {
  score: number
  level: FraudRiskLevel
  indicators: FraudIndicator[]
  summary: string
  criteriaScores?: Record<string, number | null>
  alerts?: string[]
  unavailableReason?: string
}

export interface DamageEvaluation {
  damages: Record<string, number>
  estimated_costs_dh: Record<string, number>
  total_estimated_cost_dh: number
  details: {
    number_of_images: number
    detected_instances: Record<string, number>
  }
  unavailableReason?: string
  evidenceId?: string
  damageEvidenceIds?: Record<string, string>
}

export interface DecisionExplanation {
  status: DecisionStatus
  summary: string
  applicableClauses: string[]
  supportingEvidence: string[]
  evidenceIds?: string[]
  missingDocuments: string[]
  contradictionsDetected: string[]
  fraudIndicators: string[]
  humanReviewReasons: string[]
  disclaimer: string
}

export interface EvidenceSnippet {
  id: string
  label: string
  text: string
  documentName: string
  page: number
  confidence?: number
}

export interface EvidenceRecord {
  evidence_id: string
  source_type: 'form' | 'image' | 'pdf' | 'audio' | 'contract'
  source_ref?: string
  claim: string
  confidence: number
  attributes?: Record<string, unknown>
}

export interface EvidenceStore {
  claim_id: string
  domain: 'auto'
  evidences: EvidenceRecord[]
  fraud: { score: number; signals: string[] }
  consistency: {
    status: 'consistent' | 'ambiguous' | 'inconsistent'
    issues: string[]
  }
}

export interface ClaimDocument {
  id: string
  name: string
  originalName?: string
  convertedFrom?: string
  role?: 'declaration' | 'damage_photo'
  mimeType: string
  size: number
  status: 'ready' | 'processing' | 'processed' | 'failed'
  previewUrl?: string
  datasetPath?: string
  ocrText?: string
  error?: string
}

export type ClaimDataSource = 'live-glm-ocr' | 'backend-api' | 'dataset-demo'

export interface ClaimRecord {
  id: string
  claimId: string
  folderName?: string
  policyId: string
  vehicleId: string
  submissionDate: string
  source: ClaimDataSource
  processingStatus: ProcessingStatus
  documents: ClaimDocument[]
  rawOcrText: string
  fields: ClaimFormFields
  extractedFields: ExtractedFieldItem[]
  evidenceSnippets: EvidenceSnippet[]
  evidenceStore?: EvidenceStore
  policyClauses: PolicyClauseEvaluation[]
  damageEvaluation?: DamageEvaluation
  fraudAnalysis: FraudAnalysis
  decision: DecisionExplanation
}

export type ActivityEventType =
  | 'uploaded'
  | 'ocr_completed'
  | 'clauses_identified'
  | 'fraud_detected'
  | 'decision_generated'
  | 'error'

export interface ActivityEvent {
  id: string
  claimId: string
  type: ActivityEventType
  title: string
  description: string
  timestamp: string
}

export interface AiEngineStatus {
  operational: boolean
  provider: 'ollama-glm-ocr' | 'backend-api' | 'unavailable'
  modelName: string
  message: string
  checkedAt: string
}
