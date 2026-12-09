import { DatePickerField } from '@/components/form/DatePickerField'
import { FileUploadField } from '@/components/form/FileUploadField'
import { SingleSelectField } from '@/components/form/SingleSelectField'
import { TextField } from '@/components/form/TextField'
import { FormLayout } from '@/components/layout/form-layout'
import type { FormStep } from '@/components/layout/form-sidebar'
import { ServerSingleSelect } from '@/components/select/server-single-select'
import { useTranslation } from '@/core/contexts/language-context'
import { api } from '@/core/interceptor/api.interceptor'
import type { ListResponse, MemberListDTO } from '@/core/types/common'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight, Download, FileText, InfoIcon, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

export const Route = createFileRoute('/checklist/machine/add')({
  component: RouteComponent,
  validateSearch: (search: Record<string, unknown>) => ({
    refId: search.refId ? Number(search.refId) : undefined,
  }),
})

// ─── Types ────────────────────────────────────────────────────────────────────

interface FileUploadResponse {
  fileName:    string
  fileUrl:     string
  fileType:    string
  fileSize:    number
  uploadedBy?: string | null
}

interface FileEntry extends FileUploadResponse {
  _markedForDelete?: boolean
  _fromRegister?:    boolean
}

interface ApiResponse<T = unknown> {
  code?: string; success?: boolean; message?: string; data?: T
}
interface CreateMachineResult { id: number; machineCode: string }

interface MachineTypeOption {
  label:              string
  value:              string
  id:                 string
  groupId:            string
  isMaintenance:      boolean
  isCalibration:      boolean
  equipmentCategory:  string | null
}

// ─── Constants ────────────────────────────────────────────────────────────────

const IMAGE_EXTS    = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])
const API_BASE      = import.meta.env.VITE_API_URL ?? ''
const SUCCESS_CODES = new Set(['MS001', 'MS003', 'MS017', 'MS031', 'MS040'])

const GENERAL_FIELDS = ['name', 'machineStatus', 'department', 'machineType', 'machineGroup', 'machineCode', 'resetPeriod', 'responsible', 'hasWarranty', 'warrantyNote', 'isNew']
const MAINT_FIELDS   = ['maintenancePeriod', 'maintenance1', 'maintenance2', 'maintenance3', 'maintenance4']
const CAL_FIELDS     = ['calibrationDueDate']

const maintenanceRounds = (p: string) => p === '3 MONTH' ? 4 : p === '6 MONTH' ? 2 : 0

// ─── Date helpers ─────────────────────────────────────────────────────────────
// ไม่ใช้ toISOString(): เป็น UTC → Date เที่ยงคืนเวลาไทยจะกลายเป็นวันก่อนหน้า

/** แปลงค่าวันที่ (string / Date / [y,m,d]) เป็น 'YYYY-MM-DD' ตามเวลาเครื่อง */
function toDateString(val: unknown): string {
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
  return s.includes('T') ? s.split('T')[0] : s
}
/** สำหรับ field ที่ backend เป็น LocalDate */
const toLocalDate     = (val: unknown): string | null => toDateString(val) || null
/** สำหรับ field ที่ backend เป็น LocalDateTime (MachineDTO.warrantyExpireDate) */
const toLocalDateTime = (val: unknown): string | null => { const d = toDateString(val); return d ? `${d}T00:00:00` : null }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function ReadOnlyField({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium">{label}</label>
      <div className="w-full border border-border rounded-lg px-3 py-2.5 bg-muted/40 text-sm text-muted-foreground min-h-[40px]">
        {value || '-'}
      </div>
    </div>
  )
}

function RequiredBanner({ text }: { text: string }) {
  return (
    <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-3 text-sm text-amber-800 dark:text-amber-200">
      <InfoIcon className="inline w-4 h-4 mr-2" />{text}
    </div>
  )
}

function isApiSuccess(r: ApiResponse | null | undefined): boolean {
  if (!r) return false
  if (typeof r.success === 'boolean') return r.success
  if (r.code) return SUCCESS_CODES.has(r.code)
  return false
}
function getApiErrorMessage(r: ApiResponse | null | undefined): string {
  return r?.message || r?.code || 'Unknown error'
}

function toDisplayUrl(f: FileEntry): string {
  return f.fileUrl || `/api/files/download/${encodeURIComponent(f.fileName)}`
}

const activeFiles = (files: FileEntry[]) => files.filter(f => !f._markedForDelete)

const isImageFile = (fileName: string) =>
  IMAGE_EXTS.has(fileName.split('.').pop()?.toLowerCase() ?? '')

const toFileUrl = (fileUrl: string) => {
  const filename = fileUrl.split('/').pop() ?? fileUrl
  return `${API_BASE}/api/files/download/${encodeURIComponent(filename)}`
}

// ─── AuthImage ────────────────────────────────────────────────────────────────

function AuthImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [failed,  setFailed]  = useState(false)

  useEffect(() => {
    let url = ''
    api.getInstance().get(src, { responseType: 'blob' })
      .then((res: any) => { url = URL.createObjectURL(res.data); setBlobUrl(url) })
      .catch(() => setFailed(true))
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [src])

  if (failed)   return null
  if (!blobUrl) return <div className="w-full h-full animate-pulse bg-muted rounded" />
  return <img src={blobUrl} alt={alt} className={className} />
}

// ─── ImageGalleryDialog ───────────────────────────────────────────────────────

function ImageGalleryDialog({
  files, initialIndex, open, onClose,
}: {
  files: FileEntry[]; initialIndex: number; open: boolean; onClose: () => void
}) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex)
  const [blobUrls, setBlobUrls]         = useState<Record<number, string>>({})
  const [loading, setLoading]           = useState(false)
  const blobUrlsRef = useRef<Record<number, string>>({})
  const imageFiles  = files.filter(f => isImageFile(f.fileName))

  useEffect(() => { if (open) setCurrentIndex(initialIndex) }, [open, initialIndex])

  useEffect(() => {
    if (!open || imageFiles.length === 0) return
    const idx = currentIndex
    if (blobUrlsRef.current[idx]) return
    setLoading(true)
    api.getInstance().get(toFileUrl(imageFiles[idx]?.fileUrl ?? ''), { responseType: 'blob' })
      .then((res: any) => {
        const url = URL.createObjectURL(res.data)
        blobUrlsRef.current[idx] = url
        setBlobUrls(prev => ({ ...prev, [idx]: url }))
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [open, currentIndex, imageFiles.length])

  useEffect(() => {
    if (!open) return
    const preload = (idx: number) => {
      if (idx < 0 || idx >= imageFiles.length || blobUrlsRef.current[idx]) return
      api.getInstance().get(toFileUrl(imageFiles[idx]?.fileUrl ?? ''), { responseType: 'blob' })
        .then((res: any) => {
          const url = URL.createObjectURL(res.data)
          blobUrlsRef.current[idx] = url
          setBlobUrls(prev => ({ ...prev, [idx]: url }))
        }).catch(() => {})
    }
    preload(currentIndex - 1)
    preload(currentIndex + 1)
  }, [open, currentIndex, imageFiles.length])

  useEffect(() => {
    return () => { Object.values(blobUrlsRef.current).forEach(url => URL.revokeObjectURL(url)) }
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape')     onClose()
      if (e.key === 'ArrowLeft')  setCurrentIndex(i => Math.max(0, i - 1))
      if (e.key === 'ArrowRight') setCurrentIndex(i => Math.min(imageFiles.length - 1, i + 1))
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [open, imageFiles.length, onClose])

  if (!open || imageFiles.length === 0) return null

  const currentFile    = imageFiles[currentIndex]
  const currentBlobUrl = blobUrls[currentIndex]
  const hasPrev        = currentIndex > 0
  const hasNext        = currentIndex < imageFiles.length - 1
  const goPrev = (e: React.MouseEvent) => { e.stopPropagation(); setCurrentIndex(i => Math.max(0, i - 1)) }
  const goNext = (e: React.MouseEvent) => { e.stopPropagation(); setCurrentIndex(i => Math.min(imageFiles.length - 1, i + 1)) }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-sm" onClick={onClose}>
      <div className="flex items-center justify-between px-4 py-3 bg-black/60 shrink-0" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-3 min-w-0">
          <p className="text-white text-sm truncate max-w-[50vw]">{currentFile?.fileName}</p>
          {imageFiles.length > 1 && <span className="text-white/50 text-sm shrink-0">{currentIndex + 1} / {imageFiles.length}</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {currentBlobUrl && (
            <a href={currentBlobUrl} download={currentFile?.fileName}
              className="flex items-center gap-1.5 text-white text-sm px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors"
              onClick={e => e.stopPropagation()}>
              <Download className="h-4 w-4" /> ดาวน์โหลด
            </a>
          )}
          <button onClick={onClose} className="flex items-center gap-1.5 text-white text-sm px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/20 transition-colors">
            <X className="h-4 w-4" /> ปิด
          </button>
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center relative overflow-hidden">
        {hasPrev && (
          <button onClick={goPrev} className="absolute left-3 z-10 flex items-center justify-center w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 text-white transition-all hover:scale-110 active:scale-95 shadow-lg" aria-label="ก่อนหน้า">
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}
        <div className="relative flex items-center justify-center w-full h-full px-16" onClick={e => e.stopPropagation()}>
          {loading || !currentBlobUrl ? (
            <div className="flex flex-col items-center gap-3">
              <div className="h-10 w-10 border-2 border-white border-t-transparent rounded-full animate-spin" />
              <p className="text-white/60 text-sm">กำลังโหลด...</p>
            </div>
          ) : (
            <img key={currentIndex} src={currentBlobUrl} alt={currentFile?.fileName}
              className="max-h-[80vh] max-w-full object-contain rounded-lg shadow-2xl select-none" draggable={false} />
          )}
        </div>
        {hasNext && (
          <button onClick={goNext} className="absolute right-3 z-10 flex items-center justify-center w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 text-white transition-all hover:scale-110 active:scale-95 shadow-lg" aria-label="ถัดไป">
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>
      {imageFiles.length > 1 && (
        <div className="flex justify-center gap-2 px-4 py-3 bg-black/60 shrink-0 overflow-x-auto" onClick={e => e.stopPropagation()}>
          {imageFiles.map((f, i) => (
            <button key={i} onClick={() => setCurrentIndex(i)}
              className={`shrink-0 w-14 h-14 rounded-md overflow-hidden border-2 transition-all ${
                i === currentIndex ? 'border-white scale-105' : 'border-white/20 opacity-50 hover:opacity-90 hover:border-white/50'
              }`}>
              {blobUrls[i] ? <img src={blobUrls[i]} alt={f.fileName} className="w-full h-full object-cover" /> : <div className="w-full h-full bg-white/10 animate-pulse" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── FilePreviewItem ──────────────────────────────────────────────────────────

function FilePreviewItem({ file, onOpenGallery, galleryIndex, onDelete }: {
  file: FileEntry; onOpenGallery?: (index: number) => void; galleryIndex?: number; onDelete: (fileName: string) => void
}) {
  const isImage = isImageFile(file.fileName)
  const src     = toFileUrl(file.fileUrl)
  const [loading, setLoading] = useState(false)

  const handleClick = async () => {
    if (isImage && onOpenGallery && galleryIndex !== undefined) { onOpenGallery(galleryIndex); return }
    setLoading(true)
    try {
      const res = await api.getInstance().get(src, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      window.open(url, '_blank')
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch { toast.error('โหลดไฟล์ไม่สำเร็จ') }
    finally { setLoading(false) }
  }

  return (
    <div className="group relative">
      <div onClick={handleClick} title={file.fileName}
        className="relative flex flex-col items-center justify-center w-20 h-20 rounded-lg border border-border bg-muted hover:border-primary transition-all overflow-hidden shrink-0 cursor-pointer">
        {isImage ? (
          <>
            <AuthImage src={src} alt={file.fileName} className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
              {loading ? <div className="h-5 w-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <p className="text-[10px] text-white text-center px-1">🔍 ดูเต็มจอ</p>}
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 p-1 w-full h-full">
            <FileText className="h-7 w-7 text-muted-foreground group-hover:text-primary transition-colors" />
            <span className="text-[10px] text-muted-foreground text-center leading-tight line-clamp-2 break-all px-1">{file.fileName}</span>
          </div>
        )}
      </div>
      <button onClick={e => { e.stopPropagation(); onDelete(file.fileName) }}
        className="absolute -top-1.5 -right-1.5 z-10 w-5 h-5 rounded-full bg-destructive text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-md hover:scale-110"
        title="ลบไฟล์">
        <X className="h-3 w-3" />
      </button>
    </div>
  )
}

// ─── FilePreviewGrid ──────────────────────────────────────────────────────────

function FilePreviewGrid({ files, onDelete }: { files: FileEntry[]; onDelete: (fileName: string) => void }) {
  const [galleryOpen,  setGalleryOpen]  = useState(false)
  const [galleryStart, setGalleryStart] = useState(0)

  const visibleFiles = activeFiles(files)
  if (visibleFiles.length === 0) return null

  const imageFiles = visibleFiles.filter(f => isImageFile(f.fileName))
  let imgCursor = 0
  const mapped = visibleFiles.map(f => {
    if (isImageFile(f.fileName)) return { file: f, galleryIndex: imgCursor++ }
    return { file: f, galleryIndex: null }
  })

  return (
    <>
      <div className="flex flex-wrap gap-3 mt-2">
        {mapped.map(({ file, galleryIndex }, i) => (
          <FilePreviewItem
            key={file.fileName + i}
            file={file}
            galleryIndex={galleryIndex ?? undefined}
            onOpenGallery={galleryIndex !== null ? (idx) => { setGalleryStart(idx); setGalleryOpen(true) } : undefined}
            onDelete={onDelete}
          />
        ))}
      </div>
      {imageFiles.length > 0 && (
        <ImageGalleryDialog files={imageFiles} initialIndex={galleryStart} open={galleryOpen} onClose={() => setGalleryOpen(false)} />
      )}
    </>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

function RouteComponent({ data }: any) {
  const navigate  = useNavigate()
  const { refId } = Route.useSearch()
  const { t }     = useTranslation('checklist')

  // ใช้ข้อความสำรองถ้ายังไม่มี key แปลภาษา
  const tt = (key: string, fallback: string) => { const v = t(key); return v && v !== key ? v : fallback }

  const [isSubmitting,     setIsSubmitting]     = useState(false)
  const [currentStep,      setCurrentStep]      = useState('general')
  const [errors,           setErrors]           = useState<Record<string, string>>({})
  const [isLoadingRefData, setIsLoadingRefData] = useState(false)

  const [cachedMachineGroups, setCachedMachineGroups] = useState<any[]>([])
  const [cachedMachineTypes,  setCachedMachineTypes]  = useState<MachineTypeOption[]>([])
  const [cachedResponsible,   setCachedResponsible]   = useState<any[]>([])
  const [cachedSupervisor,    setCachedSupervisor]    = useState<any[]>([])
  const [cachedManager,       setCachedManager]       = useState<any[]>([])
  const cachedDepartments = useRef<Array<{ value: string; label: string; businessUnit: string }>>([])

  const [imageFiles,    setImageFiles]    = useState<FileEntry[]>([])
  const [instrFiles,    setInstrFiles]    = useState<FileEntry[]>([])
  const [warrantyFiles, setWarrantyFiles] = useState<FileEntry[]>([])

  const [isUploadingImages,   setIsUploadingImages]   = useState(false)
  const [isUploadingInstr,    setIsUploadingInstr]    = useState(false)
  const [isUploadingWarranty, setIsUploadingWarranty] = useState(false)

  const imageUploadingSet    = useRef<Set<string>>(new Set())
  const instrUploadingSet    = useRef<Set<string>>(new Set())
  const warrantyUploadingSet = useRef<Set<string>>(new Set())
  const imageTimeoutRef    = useRef<ReturnType<typeof setTimeout> | null>(null)
  const instrTimeoutRef    = useRef<ReturnType<typeof setTimeout> | null>(null)
  const warrantyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const imageFilesRef    = useRef<FileEntry[]>([])
  const instrFilesRef    = useRef<FileEntry[]>([])
  const warrantyFilesRef = useRef<FileEntry[]>([])
  useEffect(() => { imageFilesRef.current    = imageFiles    }, [imageFiles])
  useEffect(() => { instrFilesRef.current    = instrFiles    }, [instrFiles])
  useEffect(() => { warrantyFilesRef.current = warrantyFiles }, [warrantyFiles])

  const machineStatusOptions = [
    { value: 'OPERATIONAL',       label: t('status_operational') },
    { value: 'UNDER MAINTENANCE', label: t('status_under_maintenance') },
  ]
  const maintenanceOptions = [
    { value: '6 MONTH', label: t('maintenance_6_month') },
    { value: '3 MONTH', label: t('maintenance_3_month') },
  ]
  const resetPeriodOptions = [
    { value: 'WEEKLY',  label: t('reset_weekly') },
    { value: 'MONTHLY', label: t('reset_monthly') },
  ]
  const resultOptions = [
    { value: 'PASS', label: t('status_pass') },
    { value: 'FAIL', label: t('status_not_pass') },
  ]
  const yesNoOptions = [{ value: 'YES', label: t('yes') }, { value: 'NO', label: t('no') }]
  const isNewOptions = [
    { value: 'YES', label: t('is_new_yes') },
    { value: 'NO',  label: t('is_new_no')  },
  ]

  const [formData, setFormData] = useState({
    name: '', machineCode: '', brand: '', model: '', serialNumber: '',
    machineGroup: '', machineGroupId: '', machineType: '', machineTypeId: '',
    department: '', businessUnit: '', responsible: '', responsibleName: '',
    supervisor: '', supervisorName: '', manager: '', managerName: '',
    machineStatus: '', resetPeriod: '', certificatePeriod: '', registerId: '',
    registerDate: '', note: '', maintenancePeriod: '',
    maintenance1: '', maintenance2: '', maintenance3: '', maintenance4: '',
    // ── calibration (ตรงกับ calibration_record) ──
    calibrationDueDate: '', calibrationStartDate: '', certificateDate: '',
    calibrationBy: '', result: '', mpe: '', internalMpe: '', maxRepeatability: '',
    resolution: '', minCapacity: '', maxCapacity: '', mpeRefer: '', referStandard: '',
    correctionFactor: '', measurementRange: '', calibrationRemark: '',
    hasWarranty: '', warrantyNote: '', warrantyExpireDate: '',
    isNew: '',
    // ── ได้จาก machine_type ที่เลือก ──
    requireMaintenance: false,
    requireCalibration: false,
    equipmentCategory:  '',
  })

  // ต้องประกาศหลัง formData เพราะ required ขึ้นกับประเภทเครื่องที่เลือก
  const formSteps: FormStep[] = [
    { id: 'general',     title: t('general'),     description: t('basic_information'),       required: true },
    { id: 'maintenance', title: t('maintenance'), description: t('maintenance_information'), required: formData.requireMaintenance },
    { id: 'calibration', title: t('calibration'), description: t('calibration_information'), required: formData.requireCalibration },
  ]

  useEffect(() => { window.scrollTo(0, 0) }, [])
  useEffect(() => { if (refId) fetchRegisterData(refId) }, [refId])
  useEffect(() => {
    fetchMachineGroup('')
    fetchSupervisor('', 0)
    fetchManager('', 0)
  }, [])
  useEffect(() => {
    const code = buildMachineCode()
    if (code) setFormData(prev => ({ ...prev, machineCode: code }))
  }, [formData.machineGroupId, formData.machineTypeId, formData.department])

  const toStr     = (val: any): string => String(val ?? '').trim()
  const getDeptCode = (dept: any): string => {
    if (!dept) return ''
    if (Array.isArray(dept)) return toStr(dept[0])
    return toStr(dept)
  }
  const buildMachineCode = (
    groupId = formData.machineGroupId,
    typeId  = formData.machineTypeId,
    dept    = formData.department,
  ): string => {
    const deptCode = getDeptCode(dept)
    if (groupId && typeId && deptCode) return `${groupId}${typeId}-${deptCode}`
    return formData.machineCode
  }

  // ─── File upload core ──────────────────────────────────────────────────────

  const uploadSingleFile = async (file: File): Promise<FileEntry> => {
    const fd = new FormData()
    fd.append('file', file)
    const raw = await api.post<any>('/api/files/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } })
    const dto: FileEntry = raw?.fileName ? raw : raw?.data
    if (!dto?.fileName) throw new Error('Upload response missing fileName')
    return dto
  }

  const handleFileUpload = async (
    files:        File[],
    filesRef:     React.MutableRefObject<FileEntry[]>,
    setFiles:     React.Dispatch<React.SetStateAction<FileEntry[]>>,
    uploadingSet: React.MutableRefObject<Set<string>>,
    setUploading: React.Dispatch<React.SetStateAction<boolean>>,
  ) => {
    const newFiles = files.filter(f => {
      const key = `${f.name}|${f.size}|${f.lastModified}`
      if (uploadingSet.current.has(key)) return false
      uploadingSet.current.add(key)
      return true
    })
    if (!newFiles.length) return
    setUploading(true)
    const results: FileEntry[] = []
    try {
      for (const file of newFiles) {
        try { results.push(await uploadSingleFile(file)) }
        catch (err) { console.error('Failed to upload:', file.name, err); toast.error(`Failed to upload: ${file.name}`) }
      }
      if (results.length) {
        setFiles(prev => [...prev, ...results])
        toast.success(t('files_uploaded').replace('{count}', String(results.length)))
      }
    } finally {
      newFiles.forEach(f => uploadingSet.current.delete(`${f.name}|${f.size}|${f.lastModified}`))
      setUploading(false)
    }
  }

  const handleImagesChange = (files: File[]) => {
    const real = files.filter(f => f instanceof File && f.size > 0 && f.lastModified > 0)
    if (imageTimeoutRef.current) clearTimeout(imageTimeoutRef.current)
    imageTimeoutRef.current = setTimeout(() => {
      if (real?.length && !isUploadingImages)
        handleFileUpload(real, imageFilesRef, setImageFiles, imageUploadingSet, setIsUploadingImages)
    }, 100)
  }
  const handleInstructionsChange = (files: File[]) => {
    const real = files.filter(f => f instanceof File && f.size > 0 && f.lastModified > 0)
    if (instrTimeoutRef.current) clearTimeout(instrTimeoutRef.current)
    instrTimeoutRef.current = setTimeout(() => {
      if (real?.length && !isUploadingInstr)
        handleFileUpload(real, instrFilesRef, setInstrFiles, instrUploadingSet, setIsUploadingInstr)
    }, 100)
  }
  const handleWarrantyChange = (files: File[]) => {
    const real = files.filter(f => f instanceof File && f.size > 0 && f.lastModified > 0)
    if (warrantyTimeoutRef.current) clearTimeout(warrantyTimeoutRef.current)
    warrantyTimeoutRef.current = setTimeout(() => {
      if (real?.length && !isUploadingWarranty)
        handleFileUpload(real, warrantyFilesRef, setWarrantyFiles, warrantyUploadingSet, setIsUploadingWarranty)
    }, 100)
  }

  const markForDelete = (fileId: string, setFiles: React.Dispatch<React.SetStateAction<FileEntry[]>>) => {
    setFiles(prev => prev.map(f => f.fileName === fileId ? { ...f, _markedForDelete: true } : f))
  }

  const handleDeleteImage    = (fileId: string) => markForDelete(fileId, setImageFiles)
  const handleDeleteInstr    = (fileId: string) => markForDelete(fileId, setInstrFiles)
  const handleDeleteWarranty = (fileId: string) => markForDelete(fileId, setWarrantyFiles)

  const handleWarrantyToggle = (val: string) => {
    handleInputChange('hasWarranty', val)
    if (val === 'NO') {
      handleInputChange('warrantyNote', '')
      handleInputChange('warrantyExpireDate', '')
      setWarrantyFiles(prev => prev.map(f => ({ ...f, _markedForDelete: true })))
    }
  }

  const handleDownloadFile = (file: any) => {
    const fileName = file?.fileName ?? file?.name
    if (!fileName) { toast.error(t('file_not_found')); return }
    const url = file?.fileUrl || `/api/files/download/${encodeURIComponent(fileName)}`
    window.open(`${API_BASE}${url}`, '_blank')
  }

  // ─── Fetch register ────────────────────────────────────────────────────────

  const fetchRegisterData = async (id: number) => {
    try {
      setIsLoadingRefData(true)
      const response = await api.get<any>(`/api/register/${id}`)
      const d = response?.data
      if (!d) return

      let maintenancePeriod = '', maintenance1 = '', maintenance2 = '', maintenance3 = '', maintenance4 = ''
      if (d.maintenance) {
        try {
          const items = typeof d.maintenance === 'string' ? JSON.parse(d.maintenance) : d.maintenance
          if (items?.length >= 4) maintenancePeriod = '3 MONTH'
          else if (items?.length >= 2) maintenancePeriod = '6 MONTH'
          maintenance1 = toDateString(items?.[0]?.dueDate)
          maintenance2 = toDateString(items?.[1]?.dueDate)
          maintenance3 = toDateString(items?.[2]?.dueDate)
          maintenance4 = toDateString(items?.[3]?.dueDate)
        } catch {}
      }

      // calibration ใน register เป็น JSON — รองรับทั้งชื่อ field ใหม่ (ตาม calibration_record) และชื่อเก่า
      let cal: Record<string, string> = {}
      if (d.calibration) {
        try {
          const items = typeof d.calibration === 'string' ? JSON.parse(d.calibration) : d.calibration
          const c = Array.isArray(items) ? items[0] : items
          if (c) cal = {
            calibrationDueDate:   toDateString(c.dueDate),
            calibrationStartDate: toDateString(c.startDate),
            certificateDate:      toDateString(c.certificateDate),
            calibrationBy:        c.calibrationBy    ?? '',
            result:               c.result           ?? c.results ?? '',
            mpe:                  c.mpe              ?? '',
            internalMpe:          c.internalMpe      ?? '',
            maxRepeatability:     c.maxRepeatability ?? '',
            resolution:           c.resolution       ?? '',
            minCapacity:          c.minCapacity      ?? '',
            maxCapacity:          c.maxCapacity      ?? '',
            mpeRefer:             c.mpeRefer         ?? '',
            referStandard:        c.referStandard    ?? '',
            correctionFactor:     c.correctionFactor ?? '',
            measurementRange:     c.measurementRange ?? c.measuringRange ?? '',
            calibrationRemark:    c.remark           ?? '',
          }
        } catch {}
      }

      if (d.attachment) {
        try {
          const files: any[] = typeof d.attachment === 'string' ? JSON.parse(d.attachment) : d.attachment
          setImageFiles(files.filter(f => IMAGE_EXTS.has(f.fileType?.toLowerCase() ?? '')).map(f => ({ ...f, _fromRegister: true })))
        } catch {}
      }
      if (d.workInstruction) {
        try {
          const files: any[] = typeof d.workInstruction === 'string' ? JSON.parse(d.workInstruction) : d.workInstruction
          setInstrFiles(files.filter(f => !!f.fileName).map(f => ({ ...f, _fromRegister: true })))
        } catch {}
      }

      let wFiles: any[] = []
      if (d.warrantyFiles) {
        try { wFiles = typeof d.warrantyFiles === 'string' ? JSON.parse(d.warrantyFiles) : d.warrantyFiles } catch {}
      }
      if (wFiles.length) setWarrantyFiles(wFiles.map(f => ({ ...f, _fromRegister: true })))

      let businessUnit = ''
      if (d.department) {
        try {
          const deptRes = await api.get<any>('/api/department/get/list', { params: { index: 0, size: 100 } })
          const found = (deptRes?.data || []).find((dept: any) => dept.departmentCode === d.department)
          businessUnit = found?.businessUnit || ''
        } catch {}
      }

      const supId = d.supervisorId ? String(d.supervisorId) : ''
      const mgrId = d.managerId    ? String(d.managerId)    : ''
      let supName = '', mgrName = ''
      if (supId || mgrId) {
        try {
          let supMembers = cachedSupervisor
          if (!supMembers.length) { const r = await fetchSupervisor('', 0); supMembers = r.data }
          let mgrMembers = cachedManager
          if (!mgrMembers.length) { const r = await fetchManager('', 0); mgrMembers = r.data }
          if (supId) supName = supMembers.find(m => String(m.value) === supId)?.fullName ?? ''
          if (mgrId) mgrName = mgrMembers.find(m => String(m.value) === mgrId)?.fullName ?? ''
        } catch {}
      }

      setFormData(prev => ({
        ...prev,
        name: d.machineName || '', brand: d.brand || '', model: d.model || '',
        serialNumber: d.serialNumber || '', department: d.department || '', businessUnit,
        responsible: d.responsibleId ? String(d.responsibleId) : '', responsibleName: d.responsibleName || '',
        supervisor: supId, supervisorName: supName, manager: mgrId, managerName: mgrName,
        registerId: String(id), registerDate: toDateString(new Date()),
        maintenancePeriod, maintenance1, maintenance2, maintenance3, maintenance4,
        ...cal,
        hasWarranty: d.hasWarranty || '', warrantyNote: d.warrantyNote || '',
        warrantyExpireDate: toDateString(d.warrantyExpireDate),
        // สร้างจาก register → ใช้ค่าที่เลือกไว้ใน register (เครื่องเดียวกัน)
        isNew: d.isNew === true ? 'YES' : d.isNew === false ? 'NO' : '',
      }))
      toast.success(t('register_data_loaded'))
    } catch { toast.error(t('failed_to_load_register')) }
    finally { setIsLoadingRefData(false) }
  }

  // ─── Validation ────────────────────────────────────────────────────────────

  const getGeneralErrors = (): Record<string, string> => {
    const e: Record<string, string> = {}
    if (!formData.name.trim())             e.name          = t('machine_name_required')
    if (!formData.machineGroupId.trim())   e.machineGroup  = t('machine_group_required')
    if (!formData.machineTypeId.trim())    e.machineType   = t('machine_type_required')
    if (!getDeptCode(formData.department)) e.department    = t('department_required')
    if (!formData.machineStatus.trim())    e.machineStatus = t('machine_status_required')
    if (!formData.resetPeriod.trim())      e.resetPeriod   = t('reset_period_required')
    if (!buildMachineCode())               e.machineCode   = t('machine_code_required')
    if (!String(formData.responsible ?? '').trim()) e.responsible = t('responsible_required')
    if (!String(formData.hasWarranty ?? '').trim()) e.hasWarranty = t('has_warranty_required')
    if (formData.hasWarranty === 'YES' && !String(formData.warrantyNote ?? '').trim()) e.warrantyNote = t('warranty_note_required')
    if (!String(formData.isNew ?? '').trim()) e.isNew = t('is_new_required')
    return e
  }

  /** บังคับเมื่อ machine_type.is_maintenance = true */
  const getMaintenanceErrors = (): Record<string, string> => {
    const e: Record<string, string> = {}
    if (!formData.requireMaintenance) return e
    if (!formData.maintenancePeriod) {
      e.maintenancePeriod = tt('maintenance_period_required', 'กรุณาเลือกรอบบำรุงรักษา')
      return e
    }
    for (let i = 1; i <= maintenanceRounds(formData.maintenancePeriod); i++) {
      if (!(formData as any)[`maintenance${i}`])
        e[`maintenance${i}`] = tt('maintenance_date_required', 'กรุณาระบุวันที่บำรุงรักษา')
    }
    return e
  }

  /** บังคับเมื่อ machine_type.is_calibration = true */
  const getCalibrationErrors = (): Record<string, string> => {
    const e: Record<string, string> = {}
    if (!formData.requireCalibration) return e
    if (!formData.calibrationDueDate)
      e.calibrationDueDate = tt('calibration_due_date_required', 'กรุณาระบุวันครบกำหนดสอบเทียบ')
    return e
  }

  /** คืน id ของ step แรกที่มี error หรือ null ถ้าผ่านทั้งหมด */
  const validateRequiredFields = (): string | null => {
    const genErr   = getGeneralErrors()
    const maintErr = getMaintenanceErrors()
    const calErr   = getCalibrationErrors()
    setErrors({ ...genErr, ...maintErr, ...calErr })
    if (Object.keys(genErr).length)   return 'general'
    if (Object.keys(maintErr).length) return 'maintenance'
    if (Object.keys(calErr).length)   return 'calibration'
    return null
  }

  const isGeneralValid = () => Object.keys(getGeneralErrors()).length === 0

  const isFormValid = () =>
    isGeneralValid()
    && Object.keys(getMaintenanceErrors()).length === 0
    && Object.keys(getCalibrationErrors()).length === 0

  const getStepStatus = (stepId: string): 'complete' | 'error' | 'incomplete' | 'empty' => {
    const hasErr = (fields: string[]) => Object.keys(errors).some(k => fields.includes(k))
    if (stepId === 'general') {
      if (hasErr(GENERAL_FIELDS)) return 'error'
      return isGeneralValid() ? 'complete' : 'incomplete'
    }
    if (stepId === 'maintenance') {
      if (!formData.requireMaintenance) return 'empty'
      if (hasErr(MAINT_FIELDS)) return 'error'
      return Object.keys(getMaintenanceErrors()).length ? 'incomplete' : 'complete'
    }
    if (stepId === 'calibration') {
      if (!formData.requireCalibration) return 'empty'
      if (hasErr(CAL_FIELDS)) return 'error'
      return Object.keys(getCalibrationErrors()).length ? 'incomplete' : 'complete'
    }
    return 'empty'
  }

  const FieldError = ({ name }: { name: string }) =>
    errors[name] ? <p className="text-sm text-destructive mt-1">{errors[name]}</p> : null

  // ─── Build DTO ─────────────────────────────────────────────────────────────

  const buildMachineDTO = (resolvedImages: FileEntry[], resolvedInstrs: FileEntry[], resolvedWarranty: FileEntry[]) => {
    const toFileItem = (f: FileEntry) => ({
      fileName: f.fileName, fileUrl: f.fileUrl ?? toDisplayUrl(f),
      fileType: f.fileType, fileSize: f.fileSize, uploadedBy: (f as any).uploadedBy ?? null,
    })
    const deptCode    = getDeptCode(formData.department)
    const machineCode = buildMachineCode()
    // ชื่อ field ตรงกับ CalibrationDTO / calibration_record
    const calibrationDTO = formData.calibrationDueDate ? {
      machineName:      formData.name,
      dueDate:          toLocalDate(formData.calibrationDueDate),
      startDate:        toLocalDate(formData.calibrationStartDate),
      certificateDate:  toLocalDate(formData.certificateDate),
      calibrationBy:    formData.calibrationBy     || null,
      result:           formData.result            || null,
      mpe:              formData.mpe               || null,
      internalMpe:      formData.internalMpe       || null,
      maxRepeatability: formData.maxRepeatability  || null,
      resolution:       formData.resolution        || null,
      minCapacity:      formData.minCapacity       || null,
      maxCapacity:      formData.maxCapacity       || null,
      mpeRefer:         formData.mpeRefer          || null,
      referStandard:    formData.referStandard     || null,
      correctionFactor: formData.correctionFactor  || null,
      measurementRange: formData.measurementRange  || null,
      remark:           formData.calibrationRemark || null,
    } : null
    const rounds = maintenanceRounds(formData.maintenancePeriod)
    const maintenanceList: any[] = []
    for (let i = 1; i <= rounds; i++) {
      const due = toLocalDate((formData as any)[`maintenance${i}`])
      if (!due) continue
      maintenanceList.push({
        machineName: formData.name, years: due.slice(0, 4), round: i,
        dueDate: due, status: 'On Time',
        planDate: null, actualDate: null, maintenanceBy: null, note: null, attachment: null,
      })
    }
    const allImages   = resolvedImages.map(toFileItem)
    const allInstrs   = resolvedInstrs.map(toFileItem)
    const allWarranty = resolvedWarranty.map(f => ({ ...toFileItem(f), category: 'WARRANTY' }))
    return {
      machineName: formData.name, machineCode,
      brand: formData.brand || null, model: formData.model || null, serialNumber: formData.serialNumber || null,
      department: deptCode || null, businessUnit: formData.businessUnit || null,
      // isCalibration ไม่ส่งแล้ว — ใช้ machine_type.is_calibration แทน
      responsiblePersonId:   formData.responsible ? Number(formData.responsible) : null,
      responsiblePersonName: formData.responsibleName || null,
      supervisorId:          formData.supervisor  ? Number(formData.supervisor)  : null,
      supervisorName:        formData.supervisorName || null,
      managerId:             formData.manager     ? Number(formData.manager)     : null,
      managerName:           formData.managerName || null,
      machineStatus: formData.machineStatus || null, machineGroupId: formData.machineGroupId || null,
      groups: formData.machineGroup || null, machineTypeId: formData.machineTypeId || null,
      machineTypeName: formData.machineType || null, maintenancePeriod: formData.maintenancePeriod || null,
      certificatePeriod: formData.certificatePeriod || null, resetPeriod: formData.resetPeriod || null,
      registerId: formData.registerId || null, registerDate: toLocalDate(formData.registerDate),
      calibration: calibrationDTO, maintenanceList: maintenanceList.length ? maintenanceList : null,
      image:           allImages.length ? JSON.stringify(allImages) : null,
      workInstruction: allInstrs.length ? JSON.stringify(allInstrs) : null,
      // backend เขียนทับ note เป็น REF:REGISTER-<id> เมื่อมี registerId
      note: refId ? `REF:REGISTER-${refId}` : (formData.note.trim() || null),
      hasWarranty: formData.hasWarranty || null,
      warrantyNote: formData.hasWarranty === 'YES' ? (formData.warrantyNote || null) : null,
      warrantyExpireDate: formData.hasWarranty === 'YES' ? toLocalDateTime(formData.warrantyExpireDate) : null,
      warrantyFiles: formData.hasWarranty === 'YES' && allWarranty.length ? JSON.stringify(allWarranty) : null,
      isNew: formData.isNew === 'YES',
    }
  }

  // ─── Submit ────────────────────────────────────────────────────────────────

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    const errorStep = validateRequiredFields()
    if (errorStep) { setCurrentStep(errorStep); toast.error(t('fill_required_fields')); return }
    setIsSubmitting(true)
    try {
      const filesToDeleteFromDisk = [
        ...imageFiles.filter(f => f._markedForDelete && !f._fromRegister),
        ...instrFiles.filter(f => f._markedForDelete && !f._fromRegister),
        ...warrantyFiles.filter(f => f._markedForDelete && !f._fromRegister),
      ]
      await Promise.allSettled(
        filesToDeleteFromDisk.map(f =>
          api.delete(`/api/files/delete/${encodeURIComponent(f.fileName)}`)
            .catch(err => console.warn('Failed to delete from disk:', f.fileName, err))
        )
      )
      const resolvedImages   = activeFiles(imageFiles)
      const resolvedInstrs   = activeFiles(instrFiles)
      const resolvedWarranty = activeFiles(warrantyFiles)
      const raw = await api.post('/api/machine/create', buildMachineDTO(resolvedImages, resolvedInstrs, resolvedWarranty))
      const resData: ApiResponse<CreateMachineResult> =
        (raw as any)?.success !== undefined || (raw as any)?.code !== undefined ? (raw as any) : (raw as any)?.data
      if (!isApiSuccess(resData)) {
        toast.error(t('failed_to_create_machine'), { description: getApiErrorMessage(resData) })
        return
      }
      const savedId = resData?.data?.id
      if (savedId) {
        api.post(`/api/machine/${savedId}/sync-to-lark`).catch(err => console.warn('[sync-to-lark] failed:', err))
      }
      toast.success(t('machine_created'))
      setTimeout(() => {
        if (savedId) {
          navigate({ to: '/checklist/machine/edit', search: { id: savedId, step: 'checklist' } })
        } else {
          navigate({ to: '/checklist/machine' })
        }
      }, 1000)
    } catch (error: any) {
      const serverMsg = error?.response?.data?.message || error?.response?.data?.code || error?.message || t('unknown_error')
      toast.error(t('failed_to_create_machine'), { description: serverMsg })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleInputChange = (field: string, value: any) => {
    setFormData(prev => ({ ...prev, [field]: value }))
    if (errors[field]) { const e = { ...errors }; delete e[field]; setErrors(e) }
  }

  // ─── Fetch helpers ─────────────────────────────────────────────────────────

  const fetchMachineGroup = async (keyword: string) => {
    try {
      const params: any = {}; if (keyword.trim()) params.keyword = keyword.trim()
      const response = await api.get<any>('/api/type/groups/distinct', { params })
      const arr: any[] = Array.isArray(response) ? response : Object.values(response).filter(v => v && typeof v === 'object' && 'machineGroupId' in (v as any))
      const data = arr.filter(i => i?.machineGroupId && i?.machineGroupName?.trim())
        .map(i => ({ label: i.machineGroupName, value: String(i.machineGroupId), id: String(i.machineGroupId) }))
        .sort((a, b) => a.id.localeCompare(b.id))
      setCachedMachineGroups(data)
      return { data, hasMore: false }
    } catch { toast.error(t('data_fetch_failed')); return { data: [], hasMore: false } }
  }

  const fetchMachineTypeByGroup = async (groupId: string): Promise<{ data: MachineTypeOption[]; hasMore: boolean }> => {
    if (!groupId) return { data: [], hasMore: false }
    try {
      const response = await api.get<any>('/api/type/types/by-group', { params: { machineGroupId: groupId, index: 0, size: 100 } })
      const arr: any[] = Array.isArray(response?.data) ? response.data : []
      const data: MachineTypeOption[] = arr.filter(i => i?.machineTypeId && i?.machineTypeName?.trim())
        .map(i => ({
          label:             i.machineTypeName,
          value:             String(i.machineTypeId),
          id:                String(i.machineTypeId),
          groupId:           String(i.machineGroupId),
          isMaintenance:     i.isMaintenance === true,
          isCalibration:     i.isCalibration === true,
          equipmentCategory: i.equipmentCategory ?? null,
        }))
        .sort((a, b) => a.id.localeCompare(b.id))
      setCachedMachineTypes(data)
      return { data, hasMore: false }
    } catch { toast.error(t('data_fetch_failed')); return { data: [], hasMore: false } }
  }

  const fetchMachineType = async (keyword: string, _index: number) => {
    const result = await fetchMachineTypeByGroup(formData.machineGroupId)
    if (keyword.trim()) return { data: result.data.filter(i => i.label.toLowerCase().includes(keyword.toLowerCase())), hasMore: false }
    return result
  }

  const changeMachineGroup = async (val: any) => {
    const value = toStr(val)
    const resetType = {
      machineType: '', machineTypeId: '', machineCode: '',
      requireMaintenance: false, requireCalibration: false, equipmentCategory: '',
    }
    if (!value) {
      setFormData(prev => ({ ...prev, machineGroup: '', machineGroupId: '', ...resetType }))
      setCachedMachineTypes([]); return
    }
    let groups = cachedMachineGroups
    if (!groups.length) { const r = await fetchMachineGroup(''); groups = r.data }
    const group = groups.find(g => g.value === value)
    if (group) {
      setFormData(prev => ({ ...prev, machineGroup: group.label, machineGroupId: group.value, ...resetType }))
      setCachedMachineTypes([])
      await fetchMachineTypeByGroup(group.value)
    }
  }

  const changeMachineType = async (val: any) => {
    const id = toStr(val)
    const noFlags = { requireMaintenance: false, requireCalibration: false, equipmentCategory: '' }
    if (!id) { setFormData(prev => ({ ...prev, machineType: '', machineTypeId: '', machineCode: '', ...noFlags })); return }
    let types = cachedMachineTypes.filter(ty => ty.groupId === formData.machineGroupId)
    if (!types.length) { const r = await fetchMachineTypeByGroup(formData.machineGroupId); types = r.data }
    const found = types.find(ty => ty.value === id)
    if (!found) { setFormData(prev => ({ ...prev, machineType: '', machineTypeId: '', ...noFlags })); return }

    setFormData(prev => ({
      ...prev,
      machineType:        found.label,
      machineTypeId:      id,
      requireMaintenance: found.isMaintenance,
      requireCalibration: found.isCalibration,
      equipmentCategory:  found.equipmentCategory ?? '',
    }))

    // เปลี่ยน type แล้วไม่บังคับอีกต่อไป → ล้าง error ค้างของ step นั้น
    setErrors(prev => {
      const next = { ...prev }
      if (!found.isMaintenance) MAINT_FIELDS.forEach(k => delete next[k])
      if (!found.isCalibration) CAL_FIELDS.forEach(k => delete next[k])
      return next
    })

    const notices = [
      found.isMaintenance && tt('maintenance_required_for_type', 'ประเภทนี้ต้องกรอกข้อมูลบำรุงรักษา'),
      found.isCalibration && tt('calibration_required_for_type', 'ประเภทนี้ต้องกรอกข้อมูลสอบเทียบ'),
    ].filter(Boolean)
    if (notices.length) toast.info(notices.join(' / '))
  }

  const fetchDepartments = async (keyword: string, index: number) => {
    try {
      const params: any = { index, size: 20 }; if (keyword.trim()) params.keyword = keyword.trim()
      const r = await api.get<any>('/api/department/get/list', { params })
      const mapped = (r.data || []).map((d: any) => ({ label: d.division ? `${d.department} - ${d.division}` : d.department, value: d.departmentCode, businessUnit: d.businessUnit || '' }))
      cachedDepartments.current = mapped
      return { data: mapped, hasMore: r.hasMore || false }
    } catch { toast.error(t('data_fetch_failed')); return { data: [], hasMore: false } }
  }

  const fetchMembers = async (keyword: string, index: number) => {
    const params: any = { index, size: 100 }; if (keyword.trim()) params.keyword = keyword.trim()
    const r = await api.get<ListResponse<MemberListDTO>>('/api/user/get/list', { params })
    return r.data.map((m: any) => ({ label: `${m.firstName} ${m.lastName}`, value: String(m.id || ''), fullName: `${m.firstName} ${m.lastName}` }))
  }

  // ─── Department change ─────────────────────────────────────────────────────
  // ผู้รับผิดชอบกรองจาก 2 หลักแรกของรหัสแผนก เช่น 611 → member.department_id LIKE '61%'
  const deptPrefix = (code: string) => (code ? code.trim().slice(0, 2) : '')

  const extractDeptCode = (val: any): string => {
    if (val && typeof val === 'object' && !Array.isArray(val)) return toStr(val.value ?? val.departmentCode)
    return getDeptCode(val)
  }

  const handleDepartmentChange = (val: any) => {
    const code = extractDeptCode(val)
    if (errors.department) { const e = { ...errors }; delete e.department; setErrors(e) }

    const clearPeople = {
      responsible: '', responsibleName: '',
      supervisor:  '', supervisorName:  '',
      manager:     '', managerName:     '',
    }

    if (!code) {
      setFormData(prev => ({ ...prev, department: '', businessUnit: '', ...clearPeople }))
      return
    }

    const found = cachedDepartments.current.find(d => String(d.value) === code)
    setFormData(prev => {
      const prefixChanged = deptPrefix(code) !== deptPrefix(getDeptCode(prev.department))
      return {
        ...prev,
        department:   code,
        businessUnit: found?.businessUnit || prev.businessUnit,
        // กลุ่มแผนก (2 หลักแรก) เปลี่ยน → ล้างผู้รับผิดชอบ/หัวหน้า/ผู้จัดการ
        ...(prefixChanged ? clearPeople : {}),
      }
    })
  }

  // ─── ผู้รับผิดชอบ: เฉพาะสมาชิกที่ department_id ขึ้นต้นด้วย 2 หลักแรกของแผนกที่เลือก ─
  const fetchResponsible = async (kw: string, idx: number) => {
    const code = getDeptCode(formData.department)
    if (!code) return { data: [], hasMore: false }
    try {
      const params: any = { departmentCode: code, index: idx, size: 100 }
      if (kw.trim()) params.keyword = kw.trim()
      const r = await api.get<any>('/api/user/get/by-department', { params })
      const d = (r?.data || []).map((m: any) => ({
        label:    `${m.firstName} ${m.lastName}`,
        value:    String(m.id),
        fullName: `${m.firstName} ${m.lastName}`,
      }))
      if (!kw) setCachedResponsible(d)
      return { data: d, hasMore: false }
    } catch { toast.error(t('data_fetch_failed')); return { data: [], hasMore: false } }
  }
  const fetchSupervisor = async (kw: string, idx: number) => {
    try { const d = await fetchMembers(kw, idx); setCachedSupervisor(d); return { data: d, hasMore: false } }
    catch { return { data: [], hasMore: false } }
  }
  const fetchManager = async (kw: string, idx: number) => {
    try { const d = await fetchMembers(kw, idx); setCachedManager(d); return { data: d, hasMore: false } }
    catch { return { data: [], hasMore: false } }
  }

  const handleResponsibleChange = async (selected: any) => {
    const val = Array.isArray(selected) ? selected[0] : selected
    if (!val) { setFormData(prev => ({ ...prev, responsible: '', responsibleName: '', supervisor: '', supervisorName: '', manager: '', managerName: '' })); return }
    const found = cachedResponsible.find(r => String(r.value) === String(val))
    setFormData(prev => ({ ...prev, responsible: val, responsibleName: found?.fullName ?? prev.responsibleName, supervisor: '', supervisorName: '', manager: '', managerName: '' }))
    try {
      const res = await api.get<any>(`/api/user/${val}`)
      const member = res.data
      const supId = member.supervisor ? String(member.supervisor) : ''
      const mgrId = member.manager    ? String(member.manager)    : ''
      let supMembers = cachedSupervisor
      if (!supMembers.length) { const r = await fetchSupervisor('', 0); supMembers = r.data }
      let mgrMembers = cachedManager
      if (!mgrMembers.length) { const r = await fetchManager('', 0); mgrMembers = r.data }
      setFormData(prev => ({
        ...prev,
        supervisor: supId, supervisorName: supMembers.find(m => String(m.value) === supId)?.fullName ?? '',
        manager:    mgrId, managerName:    mgrMembers.find(m => String(m.value) === mgrId)?.fullName ?? '',
      }))
    } catch {}
    if (errors.responsible) { const e = { ...errors }; delete e.responsible; setErrors(e) }
  }

  // ─── Step content ──────────────────────────────────────────────────────────

  const renderStepContent = () => {
    if (isLoadingRefData) return (
      <div className="px-2 pt-2">
        <div className="text-center py-12 text-muted-foreground">{t('loading')}</div>
      </div>
    )

    switch (currentStep) {
      case 'general': return (
        <div className="px-2 pt-2 space-y-4">
          {refId && (
            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4 mb-4">
              <p className="text-sm text-blue-700 dark:text-blue-200">
                <InfoIcon className="inline mr-2" />
                {t('creating_from_register').replace('{id}', String(refId))}
              </p>
            </div>
          )}
          <TextField id="name" label={t('name')} value={formData.name}
            onChange={v => handleInputChange('name', v)} error={errors.name} required />
          <SingleSelectField id="isNew" label={t('is_new')}
            value={formData.isNew ? [formData.isNew] : []}
            onChange={v => handleInputChange('isNew', v[0] || '')}
            options={isNewOptions} error={errors.isNew} required />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TextField id="machineCode" label={t('machine_code')} value={buildMachineCode()} onChange={() => {}} placeholder={t('auto_generated')} error={errors.machineCode} />
            <TextField id="serialNumber" label={t('serial_number')} value={formData.serialNumber} onChange={v => handleInputChange('serialNumber', v)} />
            <TextField id="brand" label={t('brand')} value={formData.brand} onChange={v => handleInputChange('brand', v)} />
            <TextField id="model" label={t('model')} value={formData.model} onChange={v => handleInputChange('model', v)} />
            <ServerSingleSelect key={`mg-${formData.machineGroupId || 'e'}`} id="machineGroup" title="group" label={t('machine_group')}
              placeholder={t('select_machine_group')} value={formData.machineGroupId}
              onChange={changeMachineGroup} fetchOptions={fetchMachineGroup} error={errors.machineGroup} required />
            {formData.machineGroupId ? (
              <ServerSingleSelect key={`mt-${formData.machineGroupId}-${formData.machineTypeId || 'e'}`} id="machineType" title="type" label={t('machine_type')}
                placeholder={t('select_machine_type')} value={formData.machineTypeId}
                onChange={changeMachineType} fetchOptions={fetchMachineType} error={errors.machineType} required />
            ) : (
              <div className="flex flex-col gap-2">
                <label className="text-sm text-gray-700">{t('machine_type')} <span className="text-red-500">*</span></label>
                <div className="p-3 bg-gray-50 border border-gray-300 rounded-lg text-gray-500 text-sm">{t('please_select_machine_group')}</div>
              </div>
            )}
            {formData.machineTypeId && (
              <ReadOnlyField label={tt('equipment_category', 'หมวดอุปกรณ์')} value={formData.equipmentCategory} />
            )}
            {formData.machineTypeId && (formData.requireMaintenance || formData.requireCalibration) && (
              <div className="md:col-span-2">
                <RequiredBanner text={[
                  formData.requireMaintenance && tt('maintenance_required_for_type', 'ประเภทนี้ต้องกรอกข้อมูลบำรุงรักษา'),
                  formData.requireCalibration && tt('calibration_required_for_type', 'ประเภทนี้ต้องกรอกข้อมูลสอบเทียบ'),
                ].filter(Boolean).join(' / ')} />
              </div>
            )}
            <ServerSingleSelect id="department-select" title="department" label={t('select_department')} placeholder={t('select_department')} value={formData.department}
              onChange={handleDepartmentChange}
              fetchOptions={fetchDepartments} error={errors.department} required />
            {getDeptCode(formData.department) ? (
              <ServerSingleSelect
                key={`resp-${deptPrefix(getDeptCode(formData.department))}-${formData.responsible || 'e'}`}
                id="responsible" title="responsible" label={t('responsible')}
                placeholder={t('select_responsible')} value={formData.responsible}
                initialLabel={formData.responsibleName}
                onChange={handleResponsibleChange}
                fetchOptions={fetchResponsible} error={errors.responsible} required />
            ) : (
              <div className="flex flex-col gap-2">
                <label className="text-sm font-medium">{t('responsible')} <span className="text-red-500">*</span></label>
                <div className="p-3 bg-muted/40 border border-border rounded-lg text-muted-foreground text-sm">
                  {t('please_select_department_first')}
                </div>
                {errors.responsible && <p className="text-sm text-destructive">{errors.responsible}</p>}
              </div>
            )}
            <ReadOnlyField label={t('supervisor')} value={formData.supervisorName} />
            <ReadOnlyField label={t('manager')}    value={formData.managerName} />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SingleSelectField id="machineStatus" label={t('machine_status')} value={[formData.machineStatus]}
              onChange={v => handleInputChange('machineStatus', v[0] || '')}
              options={machineStatusOptions} error={errors.machineStatus} required />
            <SingleSelectField id="resetPeriod" label={t('reset_period')} value={[formData.resetPeriod]}
              onChange={v => handleInputChange('resetPeriod', v[0] || '')}
              options={resetPeriodOptions} error={errors.resetPeriod} required />
            <TextField id="certificatePeriod" label={t('certificate_period')} value={formData.certificatePeriod} onChange={v => handleInputChange('certificatePeriod', v)} />
            {refId && <TextField id="registerDate" label={t('register_date')} value={formData.registerDate} onChange={() => {}} />}
          </div>
          {!refId && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium">{t('note')}</label>
              <textarea
                value={formData.note}
                onChange={e => handleInputChange('note', e.target.value)}
                rows={3}
                placeholder={t('note')}
                className="w-full border border-border rounded-lg px-3 py-2.5 bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              />
            </div>
          )}
          <div className="border rounded-lg p-4 space-y-4 bg-muted/30">
            <p className="text-sm font-semibold">{t('warranty')}</p>
            <SingleSelectField id="hasWarranty" label={t('has_warranty')} value={[formData.hasWarranty]}
              onChange={v => handleWarrantyToggle(v[0] || '')} options={yesNoOptions} error={errors.hasWarranty} />
            {formData.hasWarranty === 'YES' && (
              <>
                <TextField id="warrantyNote" label={t('warranty_note')} value={formData.warrantyNote}
                  onChange={v => handleInputChange('warrantyNote', v)} error={errors.warrantyNote} required />
                <DatePickerField id="warrantyExpireDate" label={t('warranty_expire_date')} value={formData.warrantyExpireDate} onChange={d => handleInputChange('warrantyExpireDate', d)} />
                <FileUploadField id="warranty-docs" label={t('warranty_documents')} maxFiles={10} value={[]} uploadedFiles={[]}
                  onChange={handleWarrantyChange} onDownloadFile={handleDownloadFile} onDeleteUploadedFile={handleDeleteWarranty}
                  onFileReject={(f, m) => toast.error(m, { description: `"${f.name}" ${t('could_not_be_uploaded')}` })} />
                {activeFiles(warrantyFiles).length > 0 && <FilePreviewGrid files={warrantyFiles} onDelete={handleDeleteWarranty} />}
              </>
            )}
          </div>
          <FileUploadField id="machine-images" label={t('images')} maxFiles={10} value={[]} uploadedFiles={[]}
            onChange={handleImagesChange} onDownloadFile={handleDownloadFile} onDeleteUploadedFile={handleDeleteImage}
            onFileReject={(f, m) => toast.error(m, { description: `"${f.name}" ${t('could_not_be_uploaded')}` })} />
          {activeFiles(imageFiles).length > 0 && <FilePreviewGrid files={imageFiles} onDelete={handleDeleteImage} />}
          <FileUploadField id="machine-instructions" label={t('work_instructions')} maxFiles={10} value={[]} uploadedFiles={[]}
            onChange={handleInstructionsChange} onDownloadFile={handleDownloadFile} onDeleteUploadedFile={handleDeleteInstr}
            onFileReject={(f, m) => toast.error(m, { description: `"${f.name}" ${t('could_not_be_uploaded')}` })} />
          {activeFiles(instrFiles).length > 0 && <FilePreviewGrid files={instrFiles} onDelete={handleDeleteInstr} />}
        </div>
      )

      case 'maintenance': return (
        <div className="px-2 pt-2 space-y-4">
          {formData.requireMaintenance && (
            <RequiredBanner text={tt('maintenance_required_banner', 'ประเภทเครื่องจักรนี้ต้องกำหนดรอบและวันที่บำรุงรักษาก่อนบันทึก')} />
          )}
          <SingleSelectField id="maintenancePeriod" label={t('maintenance_period')} value={[formData.maintenancePeriod]}
            onChange={v => handleInputChange('maintenancePeriod', v[0] || '')} options={maintenanceOptions}
            error={errors.maintenancePeriod} required={formData.requireMaintenance} />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <div>
              <DatePickerField id="maintenance1" label={t('round_1')} value={formData.maintenance1} onChange={d => handleInputChange('maintenance1', d)} />
              <FieldError name="maintenance1" />
            </div>
            <div>
              <DatePickerField id="maintenance2" label={t('round_2')} value={formData.maintenance2} onChange={d => handleInputChange('maintenance2', d)} />
              <FieldError name="maintenance2" />
            </div>
          </div>
          {formData.maintenancePeriod === '3 MONTH' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
              <div>
                <DatePickerField id="maintenance3" label={t('round_3')} value={formData.maintenance3} onChange={d => handleInputChange('maintenance3', d)} />
                <FieldError name="maintenance3" />
              </div>
              <div>
                <DatePickerField id="maintenance4" label={t('round_4')} value={formData.maintenance4} onChange={d => handleInputChange('maintenance4', d)} />
                <FieldError name="maintenance4" />
              </div>
            </div>
          )}
        </div>
      )

      case 'calibration': return (
        <div className="px-2 pt-2 space-y-4">
          {formData.requireCalibration && (
            <RequiredBanner text={tt('calibration_required_banner', 'ประเภทเครื่องจักรนี้ต้องระบุวันครบกำหนดสอบเทียบก่อนบันทึก')} />
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <DatePickerField id="calibrationDueDate" label={t('calibration_due_date')} value={formData.calibrationDueDate} onChange={d => handleInputChange('calibrationDueDate', d)} />
              <FieldError name="calibrationDueDate" />
            </div>
            <DatePickerField id="calibrationStartDate" label={tt('start_date', 'วันที่เริ่มสอบเทียบ')} value={formData.calibrationStartDate} onChange={d => handleInputChange('calibrationStartDate', d)} />
            <DatePickerField id="certificateDate" label={t('certificate_date')} value={formData.certificateDate} onChange={d => handleInputChange('certificateDate', d)} />
            <SingleSelectField id="result" label={tt('result', 'ผลการสอบเทียบ')} value={formData.result ? [formData.result] : []}
              onChange={v => handleInputChange('result', v[0] || '')} options={resultOptions} />
            <TextField id="calibrationBy"    label={tt('calibration_by', 'ผู้สอบเทียบ')}          value={formData.calibrationBy}    onChange={v => handleInputChange('calibrationBy', v)} />
            <TextField id="measurementRange" label={tt('measurement_range', 'ช่วงการวัด')}       value={formData.measurementRange} onChange={v => handleInputChange('measurementRange', v)} />
            <TextField id="minCapacity"      label={tt('min_capacity', 'พิกัดต่ำสุด')}            value={formData.minCapacity}      onChange={v => handleInputChange('minCapacity', v)} />
            <TextField id="maxCapacity"      label={tt('max_capacity', 'พิกัดสูงสุด')}            value={formData.maxCapacity}      onChange={v => handleInputChange('maxCapacity', v)} />
            <TextField id="resolution"       label={tt('resolution', 'ความละเอียด')}              value={formData.resolution}       onChange={v => handleInputChange('resolution', v)} />
            <TextField id="maxRepeatability" label={tt('max_repeatability', 'Max Repeatability')} value={formData.maxRepeatability} onChange={v => handleInputChange('maxRepeatability', v)} />
            <TextField id="mpe"              label={tt('mpe', 'MPE')}                             value={formData.mpe}              onChange={v => handleInputChange('mpe', v)} />
            <TextField id="internalMpe"      label={tt('internal_mpe', 'Internal MPE')}           value={formData.internalMpe}      onChange={v => handleInputChange('internalMpe', v)} />
            <TextField id="mpeRefer"         label={tt('mpe_refer', 'MPE อ้างอิง')}               value={formData.mpeRefer}         onChange={v => handleInputChange('mpeRefer', v)} />
            <TextField id="referStandard"    label={tt('refer_standard', 'มาตรฐานอ้างอิง')}       value={formData.referStandard}    onChange={v => handleInputChange('referStandard', v)} />
            <TextField id="correctionFactor" label={tt('correction_factor', 'Correction Factor')} value={formData.correctionFactor} onChange={v => handleInputChange('correctionFactor', v)} />
            <TextField id="calibrationRemark" label={tt('remark', 'หมายเหตุ')}                    value={formData.calibrationRemark} onChange={v => handleInputChange('calibrationRemark', v)} />
          </div>
        </div>
      )

      default: return null
    }
  }

  return (
    <FormLayout
      backLink={refId ? '/checklist/register' : '/checklist/machine'}
      title={refId ? t('add_machine_from_register') : t('add_new_machine')}
      subtitle={refId ? t('creating_machine_linked').replace('{id}', String(refId)) : t('create_new_machine_record')}
      onSubmit={handleSubmit} steps={formSteps} currentStep={currentStep}
      onStepChange={setCurrentStep} getStepStatus={getStepStatus}
      isSubmitting={isSubmitting} isFormValid={isFormValid()}
      submitText={data ? t('update') : t('submit')}
      cancelLink={refId ? '/checklist/register' : '/checklist/machine'}>
      {renderStepContent()}
    </FormLayout>
  )
}