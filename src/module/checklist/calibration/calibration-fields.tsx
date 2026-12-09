import { DatePickerField } from '@/components/form/DatePickerField'
import { FileUploadField } from '@/components/form/FileUploadField'
import { SingleSelectField } from '@/components/form/SingleSelectField'
import { TextField } from '@/components/form/TextField'
import { Badge } from '@/components/ui/badge'
import { api } from '@/core/interceptor/api.interceptor'
import { cn } from '@/core/lib/utils'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface CalFile {
  fileName:    string
  fileUrl:     string
  fileType:    string
  fileSize:    number
  uploadedBy?: string | null
}

export interface CalibrationInput {
  dueDate:          string   // 'YYYY-MM-DD'
  startDate:        string
  certificateDate:  string
  result:           string
  calibrationBy:    string
  remark:           string
  mpe:              string
  internalMpe:      string
  maxRepeatability: string
  measurementRange: string
  resolution:       string
  minCapacity:      string
  maxCapacity:      string
  correctionFactor: string
  mpeRefer:         string
  referFiles:       CalFile[]   // → calibration_record.refer_standard (JSON)
  attachments:      CalFile[]   // → calibration_record.attachment (JSON)
}

export const emptyCalibration: CalibrationInput = {
  dueDate: '', startDate: '', certificateDate: '', result: '', calibrationBy: '', remark: '',
  mpe: '', internalMpe: '', maxRepeatability: '', measurementRange: '', resolution: '',
  minCapacity: '', maxCapacity: '', correctionFactor: '', mpeRefer: '',
  referFiles: [], attachments: [],
}

/** key ของ error ที่ validateCalibration คืน — ใช้กับ getStepStatus ของแต่ละหน้า */
export const CAL_ERROR_FIELDS = ['calibrationDueDate', 'calibrationStartDate', 'referStandard'] as const

// ─── Constants (ตรงกับหน้า calibration/edit และ backend) ──────────────────────

/** ผลการสอบเทียบ — value ที่เก็บใน DB */
export const RESULT_OPTIONS: { value: string; labelKey: string }[] = [
  { value: 'Pass ISO17025', labelKey: 'status_pass_iso17025' },
  { value: 'Pass ISO9001',  labelKey: 'status_pass_iso9001' },
  { value: 'Not Pass',      labelKey: 'status_not_pass' },
]

/** ตรงกับ backend CalibrationService.MPE_REFER_STANDARD */
export const MPE_REFER_STANDARD = 'Standard'
export const MPE_REFER_OPTIONS: { value: string; labelKey: string }[] = [
  { value: MPE_REFER_STANDARD,  labelKey: 'mpe_refer_standard' },
  { value: 'Procedure',         labelKey: 'mpe_refer_procedure' },
  { value: 'Resolution (3-5x)', labelKey: 'mpe_refer_resolution' },
  { value: 'Manual',            labelKey: 'mpe_refer_manual' },
]

type SpecField = 'mpe' | 'internalMpe' | 'maxRepeatability' | 'measurementRange' | 'resolution'
  | 'minCapacity' | 'maxCapacity' | 'correctionFactor'

/** ทุกช่องเป็นข้อความอิสระ — รองรับทศนิยม, ±, หน่วย (เช่น "±0.05 mm") */
const SPEC_FIELDS: { id: SpecField; labelKey: string }[] = [
  { id: 'mpe',              labelKey: 'mpe' },
  { id: 'internalMpe',      labelKey: 'internal_mpe' },
  { id: 'maxRepeatability', labelKey: 'max_repeatability' },
  { id: 'measurementRange', labelKey: 'measurement_range' },
  { id: 'resolution',       labelKey: 'resolution' },
  { id: 'minCapacity',      labelKey: 'min_capacity' },
  { id: 'maxCapacity',      labelKey: 'max_capacity' },
  { id: 'correctionFactor', labelKey: 'correction_factor' },
]

type CalStatus = 'On Time' | 'Overdue' | 'Pending'

const STATUS_LABEL_KEY: Record<CalStatus, string> = {
  'On Time': 'status_on_time',
  Overdue:   'status_overdue',
  Pending:   'status_pending',
}

const STATUS_BADGE_CLASS: Record<CalStatus, string> = {
  'On Time': 'bg-emerald-100 text-emerald-600 dark:text-emerald-100',
  Overdue:   'bg-red-100 text-red-600 dark:text-red-100',
  Pending:   'bg-zinc-100 text-zinc-600 dark:text-zinc-100',
}

const API_BASE = import.meta.env.VITE_API_URL ?? ''

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** ค่าวันที่ (string / Date / [y,m,d]) → 'YYYY-MM-DD' ตามเวลาท้องถิ่น (ไม่ใช้ toISOString) */
export function toDateStr(val: unknown): string {
  if (!val) return ''
  if (Array.isArray(val)) {
    const [y, m, d] = val as number[]
    return y && m && d ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : ''
  }
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return ''
    return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`
  }
  const s = String(val).trim()
  return s.includes('T') ? s.split('T')[0] : s.slice(0, 10)
}

/** 'YYYY-MM-DD' → Date เวลาท้องถิ่น 00:00 */
const parseDateStr = (s?: string | null) => {
  if (!s) return null
  const [y, m, d] = s.slice(0, 10).split('-').map(Number)
  return y && m && d ? new Date(y, m - 1, d) : null
}

/** ทันเวลา/เลยกำหนด จาก due date + certificate date (เกณฑ์เดียวกับ backend) */
export const computeCalibrationStatus = (due?: string | null, cert?: string | null): CalStatus | null => {
  const dd = due?.slice(0, 10), cc = cert?.slice(0, 10)
  if (!dd) return null
  if (cc) return cc <= dd ? 'On Time' : 'Overdue'
  return dd < toDateStr(new Date()) ? 'Overdue' : 'Pending'
}

/** JSON string / array ของไฟล์ → array (ข้อความเก่าที่ไม่ใช่ JSON ได้ []) */
export const parseCalFiles = (raw: unknown): CalFile[] => {
  if (!raw) return []
  let v: unknown = raw
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { return [] } }
  return Array.isArray(v) ? v.filter((f: any) => f && typeof f.fileName === 'string') : []
}

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))

/**
 * response (calibration_record / CalibrationResponseDTO / JSON ใน register) → state ของฟอร์ม
 * รองรับชื่อ field เก่าจาก register: results, measuringRange
 */
export function calibrationFromApi(c: any): CalibrationInput {
  if (!c) return { ...emptyCalibration }
  return {
    dueDate:          toDateStr(c.dueDate),
    startDate:        toDateStr(c.startDate),
    certificateDate:  toDateStr(c.certificateDate),
    result:           s(c.result ?? c.results),
    calibrationBy:    s(c.calibrationBy),
    remark:           s(c.remark),
    mpe:              s(c.mpe),
    internalMpe:      s(c.internalMpe),
    maxRepeatability: s(c.maxRepeatability),
    measurementRange: s(c.measurementRange ?? c.measuringRange),
    resolution:       s(c.resolution),
    minCapacity:      s(c.minCapacity),
    maxCapacity:      s(c.maxCapacity),
    correctionFactor: s(c.correctionFactor),
    mpeRefer:         s(c.mpeRefer),
    referFiles:       parseCalFiles(c.referStandard),
    attachments:      parseCalFiles(c.attachment),
  }
}

/** มีการกรอกอะไรไว้บ้างไหม (ใช้กันข้อมูลหายเงียบ ๆ เมื่อไม่ได้ใส่ due date) */
const hasAnyCalibrationData = (c: CalibrationInput) =>
  Object.entries(c).some(([k, v]) => k !== 'dueDate' && (Array.isArray(v) ? v.length > 0 : !!String(v).trim()))

/**
 * ตรวจข้อมูลสอบเทียบ — คืน { field: errorKey } (ส่ง errorKey เข้า t())
 * @param required ประเภทเครื่องบังคับสอบเทียบ (machine_type.is_calibration)
 */
export function validateCalibration(c: CalibrationInput, required: boolean): Record<string, string> {
  const e: Record<string, string> = {}
  if (!c.dueDate) {
    if (required || hasAnyCalibrationData(c)) e.calibrationDueDate = 'calibration_due_date_required'
    return e
  }
  if (c.certificateDate && !c.startDate)                         e.calibrationStartDate = 'start_date_required_with_certificate'
  else if (c.startDate && c.certificateDate && c.startDate > c.certificateDate) e.calibrationStartDate = 'start_date_after_certificate'
  if (c.mpeRefer === MPE_REFER_STANDARD && c.referFiles.length === 0) e.referStandard = 'refer_standard_file_required'
  return e
}

/**
 * state → CalibrationDTO (ชื่อ field ตรงกับ calibration_record)
 * - clearEmpty=false (สร้างใหม่): ช่องว่าง = null
 * - clearEmpty=true  (แก้ไข):    ช่องว่าง = '' → backend (COALESCE) ล้างค่าได้, null = ไม่แก้
 * ไฟล์ส่งเป็น JSON string เสมอ — "[]" = ล้างค่า
 */
export function calibrationToDTO(c: CalibrationInput, clearEmpty = false) {
  const txt = (v: string) => (v.trim() ? v.trim() : clearEmpty ? '' : null)
  const isStandard = c.mpeRefer === MPE_REFER_STANDARD
  return {
    dueDate:          c.dueDate         || null,
    startDate:        c.startDate       || null,
    certificateDate:  c.certificateDate || null,
    result:           c.result          || null,
    calibrationBy:    txt(c.calibrationBy),
    remark:           txt(c.remark),
    mpe:              txt(c.mpe),
    internalMpe:      txt(c.internalMpe),
    maxRepeatability: txt(c.maxRepeatability),
    measurementRange: txt(c.measurementRange),
    resolution:       txt(c.resolution),
    minCapacity:      txt(c.minCapacity),
    maxCapacity:      txt(c.maxCapacity),
    correctionFactor: txt(c.correctionFactor),
    mpeRefer:         txt(c.mpeRefer),
    // ไฟล์อ้างอิงใช้เฉพาะเมื่อเลือก Standard — ตัวเลือกอื่นล้างเป็น "[]"
    referStandard:    JSON.stringify(isStandard ? c.referFiles : []),
    attachment:       JSON.stringify(c.attachments),
  }
}

// ─── File upload (อัปโหลดทันที / ลบทันที เหมือนหน้า calibration/edit) ─────────

function useCalFileField(
  files: CalFile[],
  setFiles: (files: CalFile[]) => void,
  onUploadingChange: (uploading: boolean) => void,
  t: (k: string) => string,
) {
  const [newFiles, setNewFiles] = useState<File[]>([])
  const filesRef     = useRef(files)
  const queueRef     = useRef<Set<string>>(new Set())
  const timeoutRef   = useRef<ReturnType<typeof setTimeout> | null>(null)
  const uploadingRef = useRef(false)
  useEffect(() => { filesRef.current = files }, [files])

  const fileKey = (f: File) => `${f.name}-${f.size}-${f.lastModified}`

  const uploadFile = async (file: File): Promise<CalFile> => {
    const fd = new FormData()
    fd.append('file', file)
    const raw: any = await api.post('/api/files/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } })
    const dto: CalFile = raw?.fileName ? raw : raw?.data
    if (!dto?.fileName) throw new Error('Upload response missing fileName')
    return dto
  }

  const handleFilesChange = (incoming: File[]) => {
    const realFiles = incoming.filter(f => f instanceof File)
    setNewFiles(realFiles)
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    timeoutRef.current = setTimeout(() => {
      if (!realFiles.length || uploadingRef.current) return
      const toUpload = realFiles.filter(f => {
        const key = fileKey(f)
        if (queueRef.current.has(key)) return false
        if (filesRef.current.some(uf => uf.fileName === f.name)) return false
        queueRef.current.add(key)
        return true
      })
      if (!toUpload.length) return

      uploadingRef.current = true
      onUploadingChange(true)
      ;(async () => {
        try {
          const results: CalFile[] = []
          for (const file of toUpload) {
            try { results.push(await uploadFile(file)) }
            catch (err) { console.error(`Failed to upload ${file.name}:`, err) }
          }
          if (results.length) {
            setFiles([...filesRef.current, ...results])
            toast.success(t('files_uploaded').replace('{count}', String(results.length)))
          }
        } catch {
          toast.error(t('failed_to_upload_files'))
        } finally {
          toUpload.forEach(f => queueRef.current.delete(fileKey(f)))
          uploadingRef.current = false
          onUploadingChange(false)
        }
      })()
    }, 100)
  }

  const handleDeleteFile = async (fileId: any) => {
    const f = filesRef.current.find(u => u.fileName === fileId || u.fileName.includes(fileId))
    if (!f) return
    try {
      await api.delete(`/api/files/delete/${encodeURIComponent(f.fileName)}`)
      setFiles(filesRef.current.filter(u => u.fileName !== f.fileName))
      toast.success(t('file_deleted'))
    } catch {
      toast.error(t('failed_to_delete_file'))
    }
  }

  const fieldFiles = files.map(f => ({ id: f.fileName, name: f.fileName, size: f.fileSize, url: f.fileUrl, type: f.fileType }))

  return { newFiles, handleFilesChange, handleDeleteFile, fieldFiles }
}

// ─── Component ────────────────────────────────────────────────────────────────

export function CalibrationFields({
  value, onChange, errors = {}, t, required = false, dueDateLocked = false, onUploadingChange,
}: {
  value:     CalibrationInput
  onChange:  (patch: Partial<CalibrationInput>) => void
  /** { field: errorKey } จาก validateCalibration */
  errors?:   Record<string, string>
  t:         (k: string) => string
  /** ประเภทเครื่องบังคับสอบเทียบ → แสดง * ที่ due date */
  required?: boolean
  /** แก้ due date ไม่ได้ (เช่น ไม่ใช่ ADMIN ตอนแก้ record ที่มีอยู่) */
  dueDateLocked?: boolean
  onUploadingChange?: (uploading: boolean) => void
}) {
  // นับงานอัปโหลดของทั้งสองช่องรวมกัน แล้วแจ้ง parent
  const uploadingCount = useRef(0)
  const trackUploading = (on: boolean) => {
    uploadingCount.current = Math.max(0, uploadingCount.current + (on ? 1 : -1))
    onUploadingChange?.(uploadingCount.current > 0)
  }

  const refer       = useCalFileField(value.referFiles,  files => onChange({ referFiles: files }),  trackUploading, t)
  const attachments = useCalFileField(value.attachments, files => onChange({ attachments: files }), trackUploading, t)

  // ข้อความ error สำรอง เผื่อยังไม่มี key แปลภาษา
  const ERROR_FALLBACK: Record<string, string> = {
    calibration_due_date_required:        'กรุณาระบุวันครบกำหนดสอบเทียบ',
    start_date_required_with_certificate: 'กรุณาระบุวันที่เริ่มเมื่อมีวันที่ได้ใบรับรอง',
    start_date_after_certificate:         'วันที่เริ่มต้องไม่อยู่หลังวันที่ได้ใบรับรอง',
    refer_standard_file_required:         'กรุณาแนบไฟล์ Refer Standard',
  }
  const tr = (key: string) => { const v = t(key); return v && v !== key ? v : (ERROR_FALLBACK[key] ?? key) }

  const status          = computeCalibrationStatus(value.dueDate, value.certificateDate)
  const isStandardRefer = value.mpeRefer === MPE_REFER_STANDARD

  // ค่าเก่าที่ไม่อยู่ในตัวเลือก (เช่น "PASS" จากฟอร์มเดิม) — แสดงไว้ไม่ให้หาย
  const legacyResult   = value.result   && !RESULT_OPTIONS.some(o => o.value === value.result)       ? value.result   : null
  const legacyMpeRefer = value.mpeRefer && !MPE_REFER_OPTIONS.some(o => o.value === value.mpeRefer) ? value.mpeRefer : null

  const resultOptions = [
    ...RESULT_OPTIONS.map(o => ({ value: o.value, label: t(o.labelKey) })),
    ...(legacyResult ? [{ value: legacyResult, label: legacyResult }] : []),
  ]
  const mpeReferOptions = [
    ...MPE_REFER_OPTIONS.map(o => ({ value: o.value, label: t(o.labelKey) })),
    ...(legacyMpeRefer ? [{ value: legacyMpeRefer, label: legacyMpeRefer }] : []),
  ]

  const err = (k: string) => (errors[k] ? tr(errors[k]) : undefined)

  const handleDateChange = (field: 'dueDate' | 'startDate' | 'certificateDate', date: unknown) => {
    const next = { ...value, [field]: toDateStr(date) }
    onChange({ [field]: next[field] })
    // เตือนทันทีเมื่อ cert เกิน due
    if (field !== 'startDate' && next.certificateDate && computeCalibrationStatus(next.dueDate, next.certificateDate) === 'Overdue')
      toast.warning(t('cert_exceeds_due_date'), { duration: 4000 })
    // เตือนเมื่อวันที่เริ่มอยู่หลังวันที่ได้ cert
    if (next.startDate && next.certificateDate && next.startDate > next.certificateDate)
      toast.warning(t('start_date_after_certificate'))
  }

  const handleDownloadFile = (file: any) => {
    const name = file?.fileName || file?.name
    if (name) window.open(`${API_BASE}/api/files/download/${encodeURIComponent(name)}`, '_blank')
    else toast.error(t('file_not_found'))
  }

  const rejectFile = (file: File, message: string) =>
    toast.error(message, { description: `"${file.name}" ${t('could_not_be_uploaded')}` })

  const FieldError = ({ name }: { name: string }) =>
    errors[name] ? <p className="text-sm text-destructive mt-1">{tr(errors[name])}</p> : null

  return (
    <div className="space-y-6">

      {/* ── วันที่ + ผล ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <div className={dueDateLocked ? 'pointer-events-none opacity-50' : ''}>
            <DatePickerField id="calibrationDueDate" label={required ? `${t('due_date')} *` : t('due_date')}
              value={parseDateStr(value.dueDate)} onChange={d => handleDateChange('dueDate', d)} />
          </div>
          <FieldError name="calibrationDueDate" />
        </div>
        <div>
          <DatePickerField id="calibrationStartDate" label={t('start_date')}
            value={parseDateStr(value.startDate)} onChange={d => handleDateChange('startDate', d)} />
          <FieldError name="calibrationStartDate" />
        </div>
        <DatePickerField id="certificateDate" label={t('certificate_date')}
          value={parseDateStr(value.certificateDate)} onChange={d => handleDateChange('certificateDate', d)} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <SingleSelectField
          key={`cal-result-${value.result || 'e'}`}
          id="calibrationResult" label={t('result')}
          value={value.result ? [value.result] : []}
          onChange={v => onChange({ result: v[0] || '' })}
          options={resultOptions} />

        {/* สถานะคำนวณอัตโนมัติ — ไม่ให้เลือกเอง */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium">{t('calibration_status')}</label>
          <div className="flex min-h-[40px] items-center rounded-lg border border-border bg-muted/40 px-3">
            {status
              ? <Badge className={STATUS_BADGE_CLASS[status]}>{t(STATUS_LABEL_KEY[status])}</Badge>
              : <span className="text-sm text-muted-foreground">-</span>}
          </div>
        </div>

        <TextField id="calibrationBy" label={t('calibration_by')}
          value={value.calibrationBy} onChange={v => onChange({ calibrationBy: v })} />
      </div>

      <div className="space-y-1.5">
        <label className="text-sm font-medium">{t('remark')}</label>
        <textarea
          rows={3} placeholder={t('remark_placeholder')}
          value={value.remark}
          onChange={e => onChange({ remark: e.target.value })}
          className="w-full border border-border rounded-lg px-3 py-2.5 bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
        />
      </div>

      {/* ── Specification ── */}
      <div className="space-y-4">
        <p className="text-sm font-semibold">{t('calibration_specification')}</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {SPEC_FIELDS.map(({ id, labelKey }) => (
            <TextField key={id} id={`cal-${id}`} label={t(labelKey)}
              value={value[id]} onChange={v => onChange({ [id]: v } as Partial<CalibrationInput>)} />
          ))}

          <SingleSelectField
            key={`cal-mpeRefer-${value.mpeRefer || 'e'}`}
            id="mpeRefer" label={t('mpe_refer')}
            value={value.mpeRefer ? [value.mpeRefer] : []}
            onChange={v => onChange({ mpeRefer: v[0] || '' })}
            options={mpeReferOptions} />

          {/* Refer Standard — บังคับอัปโหลดเมื่อเลือก Standard */}
          {isStandardRefer && (
            <div id="referStandard" className="space-y-2 md:col-span-2">
              <label className="text-sm font-medium">
                {t('refer_standard')} <span className="text-destructive">*</span>
              </label>
              <div className={cn('rounded-md', errors.referStandard && 'ring-2 ring-destructive ring-offset-2')}>
                <FileUploadField
                  id="referStandardFiles" maxFiles={10}
                  value={refer.newFiles} uploadedFiles={refer.fieldFiles}
                  onChange={refer.handleFilesChange}
                  onDownloadFile={handleDownloadFile}
                  onDeleteUploadedFile={refer.handleDeleteFile}
                  onFileReject={rejectFile} />
              </div>
              {err('referStandard') && <p className="text-sm text-destructive">{err('referStandard')}</p>}
            </div>
          )}
        </div>
      </div>

      {/* ── Attachment ── */}
      <div className="space-y-2">
        <label className="text-sm font-medium">{t('attachment')}</label>
        <FileUploadField
          id="calibrationAttachments" maxFiles={10}
          value={attachments.newFiles} uploadedFiles={attachments.fieldFiles}
          onChange={attachments.handleFilesChange}
          onDownloadFile={handleDownloadFile}
          onDeleteUploadedFile={attachments.handleDeleteFile}
          onFileReject={rejectFile} />
      </div>
    </div>
  )
}