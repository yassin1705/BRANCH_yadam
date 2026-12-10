import type {
  ClaimDocument,
  ClaimFormFields,
  DecisionExplanation,
  DecisionStatus,
  EvidenceSnippet,
  ExtractedFieldItem,
  FraudAnalysis,
  FraudIndicator,
  FraudRiskLevel,
  PolicyClauseEvaluation,
} from '../types/claim'
import { formatNatureSinistre } from '../utils/formatters'

function findSnippet(rawOcrText: string, value: string): string | undefined {
  if (!rawOcrText || !value) return undefined
  const lines = rawOcrText.split('\n').map((l) => l.trim()).filter(Boolean)
  const lowerVal = value.toLowerCase()
  const match = lines.find((line) => line.toLowerCase().includes(lowerVal))
  if (match) return match
  const firstToken = lowerVal.split(/\s+/)[0]
  if (firstToken && firstToken.length >= 3) {
    return lines.find((line) => line.toLowerCase().includes(firstToken))
  }
  return undefined
}

export function evaluateClaim(
  fields: ClaimFormFields,
  rawOcrText: string,
  documents: ClaimDocument[]
): {
  extractedFields: ExtractedFieldItem[]
  evidenceSnippets: EvidenceSnippet[]
  policyClauses: PolicyClauseEvaluation[]
  fraudAnalysis: FraudAnalysis
  decision: DecisionExplanation
} {
  const primaryDocName = documents[0]?.name ?? 'Declaration Form'

  const contradictions: string[] = []
  const missingDocuments: string[] = []

  // Detect contradictions
  if (fields.appel_assistance === 'oui' && !fields.assistance_precision.trim()) {
    contradictions.push('Assistance requested ("oui") without specifying assistance provider.')
  }
  if (fields.appel_remorquage === 'oui' && !fields.remorquage_precision.trim()) {
    contradictions.push('Towing requested ("oui") without specifying towing provider.')
  }
  if (fields.constat_police === 'oui' && fields.pv_police === 'non' && fields.recepisse === 'non') {
    contradictions.push('Police report indicated ("constat_police: oui"), but neither PV nor police receipt is attached.')
  }

  // Build categorized extracted field records
  const fieldDefs: Array<{
    key: keyof ClaimFormFields
    label: string
    category: ExtractedFieldItem['category']
    required?: boolean
  }> = [
    { key: 'nom_prenom', label: 'Policyholder Full Name', category: 'Policyholder', required: true },
    { key: 'num_police', label: 'Policy Number', category: 'Policyholder', required: true },
    { key: 'tel_assure', label: 'Policyholder Phone', category: 'Policyholder' },
    { key: 'tel_conducteur', label: 'Driver Phone', category: 'Policyholder' },
    { key: 'num_permis', label: 'Driver License Number', category: 'Policyholder', required: true },
    { key: 'validite_permis', label: 'License Expiration Date', category: 'Policyholder', required: true },
    { key: 'permis_expire', label: 'License Expired', category: 'Policyholder' },
    { key: 'immatriculation', label: 'Registration Number', category: 'Vehicle', required: true },
    { key: 'marque', label: 'Vehicle Make & Model', category: 'Vehicle', required: true },
    { key: 'date_mise_circulation', label: 'First Registration Date', category: 'Vehicle' },
    { key: 'vehicule_roulant', label: 'Vehicle Drivable', category: 'Vehicle' },
    { key: 'date_heure_accident', label: 'Accident Date & Time', category: 'Accident', required: true },
    { key: 'lieu_accident', label: 'Accident Location', category: 'Accident', required: true },
    { key: 'nature_sinistre', label: 'Peril / Nature of Claim', category: 'Accident', required: true },
    { key: 'points_de_choc', label: 'Impact Zones', category: 'Accident' },
    { key: 'circonstances', label: 'Circumstances & Damage Description', category: 'Accident', required: true },
    { key: 'premiere_declaration', label: 'First Declaration', category: 'Claim' },
    { key: 'type_declaration', label: 'Declaration Channel', category: 'Claim' },
    { key: 'conducteur_blesse', label: 'Driver Injured', category: 'Claim' },
    { key: 'autres_blesses', label: 'Other Injuries', category: 'Claim' },
    { key: 'ivresse', label: 'Alcohol / Impairment', category: 'Claim' },
    { key: 'constat_amiable', label: 'Amicable Report (Constat Amiable)', category: 'Claim' },
    { key: 'constat_police', label: 'Police Report', category: 'Claim' },
    { key: 'pv_police', label: 'Police / Gendarmerie PV', category: 'Claim' },
    { key: 'recepisse', label: 'Police Receipt (Récépissé)', category: 'Claim' },
    { key: 'appel_assistance', label: 'Assistance Requested', category: 'Claim' },
    { key: 'assistance_precision', label: 'Assistance Provider', category: 'Claim' },
    { key: 'appel_remorquage', label: 'Towing Requested', category: 'Claim' },
    { key: 'remorquage_precision', label: 'Towing Provider', category: 'Claim' },
  ]

  const extractedFields: ExtractedFieldItem[] = fieldDefs.map((def) => {
    const raw = fields[def.key]
    let strVal = ''
    if (Array.isArray(raw)) {
      strVal = raw.join(', ')
    } else if (typeof raw === 'boolean') {
      strVal = raw ? 'Yes' : 'No'
    } else {
      strVal = String(raw ?? '').trim()
    }

    let status: ExtractedFieldItem['status'] = 'extracted'
    let note: string | undefined

    if (!strVal) {
      status = def.required ? 'missing' : 'missing'
      if (def.required) {
        note = 'Required field not detected in OCR output.'
      }
    } else if (
      def.key === 'circonstances' &&
      strVal.toUpperCase().includes('CAUSES RÉELLES ET EXACTES')
    ) {
      status = 'uncertain'
      note = 'OCR captured section header; verify handwritten narrative.'
    } else if (
      (def.key === 'assistance_precision' && fields.appel_assistance === 'oui' && !strVal) ||
      (def.key === 'remorquage_precision' && fields.appel_remorquage === 'oui' && !strVal)
    ) {
      status = 'contradictory'
      note = 'Service marked as requested without provider details.'
    }

    return {
      key: def.key,
      label: def.label,
      category: def.category,
      value: strVal,
      status,
      sourceDocument: primaryDocName,
      evidenceSnippet: findSnippet(rawOcrText, strVal),
      note,
    }
  })

  // Evidence snippets for EvidenceViewer
  const evidenceSnippets: EvidenceSnippet[] = []
  const snippetTargets: Array<{ label: string; val: string }> = [
    { label: 'Policyholder', val: fields.nom_prenom },
    { label: 'Policy Number', val: fields.num_police },
    { label: 'Vehicle', val: `${fields.marque} ${fields.immatriculation}`.trim() },
    { label: 'Accident Date & Location', val: fields.lieu_accident || fields.date_heure_accident },
    { label: 'Circumstances', val: fields.circonstances },
  ]
  snippetTargets.forEach((item, idx) => {
    if (item.val) {
      evidenceSnippets.push({
        id: `ev-${idx + 1}`,
        label: item.label,
        text: findSnippet(rawOcrText, item.val) ?? item.val,
        documentName: primaryDocName,
        page: 1,
      })
    }
  })

  // Policy Clause Identification
  const policyClauses: PolicyClauseEvaluation[] = [
    {
      id: 'clause-license',
      code: 'CG-AUTO-01',
      title: 'Valid Driver License Requirement',
      summary: 'Coverage requires the driver to hold a valid, non-expired driving license at the time of the incident.',
      applicability: fields.permis_expire ? 'Applicable' : 'Not Applicable',
      explanation: fields.permis_expire
        ? `Driver license (${fields.num_permis || 'on file'}) expired on ${fields.validite_permis || 'record'}, triggering the invalid-license exclusion.`
        : `Driver license (${fields.num_permis || 'on file'}) is valid until ${fields.validite_permis || 'N/A'}.`,
      sourceReference: 'General Auto Policy Conditions — Art. 4.1',
    },
    {
      id: 'clause-sobriety',
      code: 'CG-AUTO-03',
      title: 'Impairment & Intoxication Exclusion',
      summary: 'Claims involving driving under the influence of alcohol or narcotics are excluded from material damage coverage.',
      applicability: fields.ivresse === 'oui' ? 'Applicable' : 'Not Applicable',
      explanation:
        fields.ivresse === 'oui'
          ? 'Declaration indicates driver impairment ("ivresse: oui"), triggering policy exclusion.'
          : 'No impairment declared ("ivresse: non").',
      sourceReference: 'General Auto Policy Conditions — Art. 5.2',
    },
    {
      id: 'clause-peril',
      code: 'CG-AUTO-02',
      title: `Covered Peril: ${formatNatureSinistre(fields.nature_sinistre)}`,
      summary: 'Evaluates whether the declared incident type falls within covered automobile material damage guarantees.',
      applicability: fields.nature_sinistre ? 'Applicable' : 'Requires Verification',
      explanation: fields.nature_sinistre
        ? `Declared peril "${formatNatureSinistre(fields.nature_sinistre)}" is covered subject to policy limits and supporting documentation.`
        : 'Nature of claim could not be determined from the declaration.',
      sourceReference: 'General Auto Policy Conditions — Art. 2.1',
    },
    {
      id: 'clause-pv',
      code: 'CG-AUTO-04',
      title: 'Official Report / Police PV Requirement',
      summary: 'Theft, fire, vandalism, or bodily injury claims require an official Police/Gendarmerie PV or receipt.',
      applicability:
        ['incendie', 'vol', 'vandalisme'].includes(fields.nature_sinistre) ||
        fields.conducteur_blesse === 'oui' ||
        fields.autres_blesses === 'oui'
          ? 'Applicable'
          : 'Not Applicable',
      explanation:
        fields.pv_police === 'oui' || fields.recepisse === 'oui'
          ? 'Official police PV or receipt is declared as available.'
          : 'No police PV or receipt declared; required for theft, fire, vandalism, or injury claims.',
      sourceReference: 'Claims Documentation Protocol — Art. 8.3',
    },
    {
      id: 'clause-assistance',
      code: 'CG-AUTO-06',
      title: 'Roadside Assistance & Towing',
      summary: 'Covers authorized roadside assistance and vehicle towing when the vehicle is immobilized.',
      applicability:
        fields.appel_assistance === 'oui' || fields.appel_remorquage === 'oui'
          ? 'Applicable'
          : 'Not Applicable',
      explanation:
        fields.appel_assistance === 'oui' || fields.appel_remorquage === 'oui'
          ? `Assistance/towing requested (${[fields.assistance_precision, fields.remorquage_precision].filter(Boolean).join(', ') || 'provider not specified'}).`
          : 'No roadside assistance or towing requested.',
      sourceReference: 'Assistance Endorsement — Art. 1.2',
    },
  ]

  // Missing documents check
  if (
    (['incendie', 'vol', 'vandalisme'].includes(fields.nature_sinistre) ||
      fields.conducteur_blesse === 'oui' ||
      fields.autres_blesses === 'oui') &&
    fields.pv_police === 'non' &&
    fields.recepisse === 'non'
  ) {
    missingDocuments.push('Police / Gendarmerie PV or official receipt (Récépissé)')
  }
  if (fields.nature_sinistre === 'collision' && fields.constat_amiable === 'non' && fields.constat_police === 'non') {
    missingDocuments.push('Amicable Accident Report (Constat Amiable) or Police Report')
  }

  // Fraud Risk Assessment
  const indicators: FraudIndicator[] = []
  let score = 8

  if (fields.permis_expire) {
    score += 35
    indicators.push({
      id: 'ind-expired-license',
      title: 'Expired Driver License',
      severity: 'High',
      description: 'Driver license validity date precedes the declared accident date.',
      evidence: `License ${fields.num_permis || 'N/A'} valid until ${fields.validite_permis || 'N/A'}`,
      confidence: 0.95,
    })
  }
  if (fields.premiere_declaration === 'non') {
    score += 22
    indicators.push({
      id: 'ind-repeat-decl',
      title: 'Non-Initial Declaration',
      severity: 'Medium',
      description: 'Claim is marked as not the first declaration; check for duplicate or prior claim filings.',
      evidence: 'premiere_declaration = "non"',
      confidence: 0.88,
    })
  }
  if (missingDocuments.length > 0) {
    score += 18
    indicators.push({
      id: 'ind-missing-pv',
      title: 'Missing Supporting Official Report',
      severity: 'Medium',
      description: 'Claim type or injury status normally requires an official police PV or constat.',
      evidence: missingDocuments.join('; '),
      confidence: 0.85,
    })
  }
  if (contradictions.length > 0) {
    score += 15
    indicators.push({
      id: 'ind-contradiction',
      title: 'Form Field Inconsistency',
      severity: 'Low',
      description: 'One or more declared checkboxes conflict with supporting precision fields.',
      evidence: contradictions[0],
      confidence: 0.8,
    })
  }

  score = Math.min(100, score)
  const level: FraudRiskLevel = score >= 60 ? 'High' : score >= 30 ? 'Medium' : 'Low'

  const fraudAnalysis: FraudAnalysis = {
    score,
    level,
    indicators,
    summary:
      indicators.length === 0
        ? 'No significant anomaly or fraud-risk indicators detected in the extracted declaration.'
        : `${indicators.length} risk indicator(s) flagged for reviewer attention. Indicators are signals for verification, not proof of fraud.`,
  }

  // Explainable Decision Generation
  const humanReviewReasons: string[] = []
  if (fields.conducteur_blesse === 'oui' || fields.autres_blesses === 'oui') {
    humanReviewReasons.push('Bodily injury reported; mandatory adjuster & medical review required.')
  }
  if (fields.premiere_declaration === 'non') {
    humanReviewReasons.push('Marked as subsequent declaration; verify against prior claim records.')
  }
  if (missingDocuments.length > 0) {
    humanReviewReasons.push(`Missing required supporting document(s): ${missingDocuments.join(', ')}.`)
  }
  if (contradictions.length > 0) {
    humanReviewReasons.push('Contradictory form entries require manual verification.')
  }
  if (!fields.nom_prenom || !fields.num_police || !fields.immatriculation) {
    humanReviewReasons.push('Core policyholder or vehicle identifiers are incomplete.')
  }

  let status: DecisionStatus = 'COVERED'
  let summary = ''

  if (fields.permis_expire || fields.ivresse === 'oui') {
    status = 'NOT COVERED'
    summary = fields.permis_expire
      ? `Claim recommended for denial under exclusion CG-AUTO-01: driver license (${fields.num_permis}) expired on ${fields.validite_permis}.`
      : 'Claim recommended for denial under exclusion CG-AUTO-03: driver impairment reported.'
  } else if (humanReviewReasons.length > 0) {
    status = 'HUMAN REVIEW'
    summary = `Claim routed to human review due to ${humanReviewReasons.length} verification trigger(s) (${humanReviewReasons[0]})`
  } else {
    status = 'COVERED'
    summary = `Claim meets policy coverage criteria under ${formatNatureSinistre(fields.nature_sinistre)} with valid license and no blocking exclusions.`
  }

  const supportingEvidence = [
    fields.nom_prenom ? `Policyholder: ${fields.nom_prenom} (Policy ${fields.num_police || 'N/A'})` : '',
    fields.marque ? `Vehicle: ${fields.marque} (${fields.immatriculation || 'N/A'})` : '',
    fields.circonstances ? `Reported circumstances: "${fields.circonstances}"` : '',
  ].filter(Boolean)

  const decision: DecisionExplanation = {
    status,
    summary,
    applicableClauses: policyClauses
      .filter((c) => c.applicability === 'Applicable')
      .map((c) => `${c.code} — ${c.title}`),
    supportingEvidence,
    missingDocuments,
    contradictionsDetected: contradictions,
    fraudIndicators: indicators.map((i) => `${i.title} (${i.severity})`),
    humanReviewReasons,
    disclaimer: 'AI-generated assessment. Final claim validation remains subject to authorized human review.',
  }

  return {
    extractedFields,
    evidenceSnippets,
    policyClauses,
    fraudAnalysis,
    decision,
  }
}
