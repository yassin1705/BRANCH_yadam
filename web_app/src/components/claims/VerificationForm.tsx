import { Save } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type {
  ClaimFormFields,
  DeclarationType,
  ImpactZone,
  NatureSinistre,
  YesNoValue,
} from '../../types/claim'
import { Button } from '../common/Button'
import { Card, CardHeader } from '../common/Card'

interface VerificationFormProps {
  initialFields: ClaimFormFields
  saving: boolean
  onSave: (updated: ClaimFormFields) => Promise<void>
}

const IMPACT_ZONES: ImpactZone[] = ['AVANT', 'ARRIERE', 'GAUCHE', 'DROITE']

const YES_NO_FIELDS: Array<{ key: keyof ClaimFormFields; label: string }> = [
  { key: 'premiere_declaration', label: 'First Declaration' },
  { key: 'conducteur_blesse', label: 'Driver Injured' },
  { key: 'autres_blesses', label: 'Other Injuries' },
  { key: 'ivresse', label: 'Alcohol / Impairment' },
  { key: 'vehicule_roulant', label: 'Vehicle Drivable' },
  { key: 'constat_amiable', label: 'Amicable Report (Constat Amiable)' },
  { key: 'constat_police', label: 'Police Report' },
  { key: 'pv_police', label: 'Police / Gendarmerie PV' },
  { key: 'recepisse', label: 'Police Receipt (Récépissé)' },
  { key: 'appel_assistance', label: 'Assistance Requested' },
  { key: 'appel_remorquage', label: 'Towing Requested' },
]

export function VerificationForm({ initialFields, saving, onSave }: VerificationFormProps) {
  const [fields, setFields] = useState<ClaimFormFields>(initialFields)

  const setField = <K extends keyof ClaimFormFields>(key: K, value: ClaimFormFields[K]) => {
    setFields((prev) => ({ ...prev, [key]: value }))
  }

  const toggleZone = (zone: ImpactZone) => {
    setFields((prev) => {
      const exists = prev.points_de_choc.includes(zone)
      return {
        ...prev,
        points_de_choc: exists
          ? prev.points_de_choc.filter((z) => z !== zone)
          : [...prev.points_de_choc, zone],
      }
    })
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    await onSave(fields)
  }

  const inputClass =
    'w-full h-9 px-3 text-xs font-medium bg-white border border-[#E6EBF2] rounded-md text-[#0B192C] focus:outline-none focus:border-[#0F2B52]'
  const labelClass = 'block text-[11px] font-semibold text-[#475569] mb-1'

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Card padding="md">
        <CardHeader
          title="Verification"
          description="Review and correct any OCR-extracted fields, then save to re-evaluate policy clauses, fraud risk, and decision."
          action={
            <Button
              type="submit"
              size="sm"
              disabled={saving}
              icon={<Save className="w-3.5 h-3.5" />}
            >
              {saving ? 'Saving...' : 'Save & Re-evaluate'}
            </Button>
          }
        />

        {/* Policyholder & Driver */}
        <div className="mt-5 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F2B52]">
            Policyholder & Driver
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>Policyholder Full Name</label>
              <input
                type="text"
                value={fields.nom_prenom}
                onChange={(e) => setField('nom_prenom', e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Policy Number</label>
              <input
                type="text"
                value={fields.num_police}
                onChange={(e) => setField('num_police', e.target.value)}
                className={`${inputClass} font-mono-tabular`}
              />
            </div>
            <div>
              <label className={labelClass}>Policyholder Phone</label>
              <input
                type="text"
                value={fields.tel_assure}
                onChange={(e) => setField('tel_assure', e.target.value)}
                className={`${inputClass} font-mono-tabular`}
              />
            </div>
            <div>
              <label className={labelClass}>Driver Phone</label>
              <input
                type="text"
                value={fields.tel_conducteur}
                onChange={(e) => setField('tel_conducteur', e.target.value)}
                className={`${inputClass} font-mono-tabular`}
              />
            </div>
            <div>
              <label className={labelClass}>Driver License Number</label>
              <input
                type="text"
                value={fields.num_permis}
                onChange={(e) => setField('num_permis', e.target.value)}
                className={`${inputClass} font-mono-tabular`}
              />
            </div>
            <div>
              <label className={labelClass}>License Validity Date</label>
              <input
                type="text"
                value={fields.validite_permis}
                onChange={(e) => setField('validite_permis', e.target.value)}
                className={`${inputClass} font-mono-tabular`}
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B192C] pt-1">
            <input
              type="checkbox"
              checked={fields.permis_expire}
              onChange={(e) => setField('permis_expire', e.target.checked)}
              className="rounded border-[#CBD5E1]"
            />
            <span>Driver license expired at time of incident</span>
          </label>
        </div>

        {/* Vehicle */}
        <div className="mt-6 pt-5 border-t border-[#E6EBF2] space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F2B52]">Vehicle</h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>Registration Number</label>
              <input
                type="text"
                value={fields.immatriculation}
                onChange={(e) => setField('immatriculation', e.target.value)}
                className={`${inputClass} font-mono-tabular`}
              />
            </div>
            <div>
              <label className={labelClass}>Vehicle Make & Model</label>
              <input
                type="text"
                value={fields.marque}
                onChange={(e) => setField('marque', e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>First Registration Date</label>
              <input
                type="text"
                value={fields.date_mise_circulation}
                onChange={(e) => setField('date_mise_circulation', e.target.value)}
                className={`${inputClass} font-mono-tabular`}
              />
            </div>
          </div>
        </div>

        {/* Accident */}
        <div className="mt-6 pt-5 border-t border-[#E6EBF2] space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F2B52]">Accident</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className={labelClass}>Accident Date & Time</label>
              <input
                type="text"
                value={fields.date_heure_accident}
                onChange={(e) => setField('date_heure_accident', e.target.value)}
                className={`${inputClass} font-mono-tabular`}
              />
            </div>
            <div>
              <label className={labelClass}>Accident Location</label>
              <input
                type="text"
                value={fields.lieu_accident}
                onChange={(e) => setField('lieu_accident', e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Nature of Claim</label>
              <select
                value={fields.nature_sinistre}
                onChange={(e) => setField('nature_sinistre', e.target.value as NatureSinistre)}
                className={inputClass}
              >
                <option value="">Select peril</option>
                <option value="cas_fortuit">cas_fortuit</option>
                <option value="renversement">renversement</option>
                <option value="vandalisme">vandalisme</option>
                <option value="collision">collision</option>
                <option value="bris_de_glace">bris_de_glace</option>
                <option value="vol">vol</option>
                <option value="incendie">incendie</option>
                <option value="autres">autres</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Declaration Channel</label>
              <select
                value={fields.type_declaration}
                onChange={(e) => setField('type_declaration', e.target.value as DeclarationType)}
                className={inputClass}
              >
                <option value="">Select channel</option>
                <option value="intermediaire">intermediaire</option>
                <option value="directe">directe</option>
              </select>
            </div>
          </div>

          <div>
            <label className={labelClass}>Impact Zones (Points de choc)</label>
            <div className="flex flex-wrap gap-2 mt-1">
              {IMPACT_ZONES.map((zone) => {
                const active = fields.points_de_choc.includes(zone)
                return (
                  <button
                    key={zone}
                    type="button"
                    onClick={() => toggleZone(zone)}
                    className={`px-3 py-1 rounded text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-[#0F2B52] text-white border-[#0F2B52]'
                        : 'bg-white text-[#475569] border-[#E6EBF2] hover:bg-[#F7F9FC]'
                    }`}
                  >
                    {zone}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <label className={labelClass}>Circumstances & Damage Description</label>
            <textarea
              rows={3}
              value={fields.circonstances}
              onChange={(e) => setField('circonstances', e.target.value)}
              className="w-full p-3 text-xs font-medium bg-white border border-[#E6EBF2] rounded-md text-[#0B192C] focus:outline-none focus:border-[#0F2B52]"
            />
          </div>
        </div>

        {/* Checkboxes & Precision */}
        <div className="mt-6 pt-5 border-t border-[#E6EBF2] space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F2B52]">
            Declarations & Supporting Flags
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {YES_NO_FIELDS.map(({ key, label }) => (
              <div key={String(key)}>
                <label className={labelClass}>{label}</label>
                <select
                  value={String(fields[key] ?? '')}
                  onChange={(e) => setField(key, e.target.value as YesNoValue)}
                  className={inputClass}
                >
                  <option value="">—</option>
                  <option value="oui">oui</option>
                  <option value="non">non</option>
                </select>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className={labelClass}>Assistance Provider (Precision)</label>
              <input
                type="text"
                value={fields.assistance_precision}
                onChange={(e) => setField('assistance_precision', e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Towing Provider (Precision)</label>
              <input
                type="text"
                value={fields.remorquage_precision}
                onChange={(e) => setField('remorquage_precision', e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
        </div>
      </Card>
    </form>
  )
}
