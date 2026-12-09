import { useEffect, useMemo, useState } from "react"
import { api } from "@/core/interceptor/api.interceptor"
import { toast } from "sonner"
import { useTranslation } from "@/core/contexts/language-context"

// ─── Types ────────────────────────────────────────────────────────────────────

// ตรงกับ ChecklistStatsDTO (ดูความหมาย field ใน ChecklistService → STATS MAPPING)
interface ChecklistStatsData {
  department: string
  month: number
  year: number
  /** ต้องตรวจ (เป้า KPI) — backend รุ่นเก่าไม่มี field นี้ */
  checkAll?: number
  /** ตรวจนอกรอบ — backend รุ่นเก่าไม่มี field นี้ */
  offCycle?: number
  dailyUse: number
  weeklyCheckDone: number
  weeklyCheckWaitLeader: number
  weeklyCheckWaitManager: number
  weeklyCheckPercent: number | null
  weeklyApprovePercent: number | null
  notCheckDone: number
  notCheckDoneNotCheck: number
  notCheckWaitLeader: number
  notCheckWaitManager: number
  notCheckApprovePercent: number | null
  notCheckApprovePercentFinal: number | null
}

// ค่าที่แสดงในตาราง (คำนวณจาก DTO)
interface ReportRow {
  month: number
  /** ไม่มีเป้า KPI เดือนนั้น — ซ่อนเฉพาะแถวที่อิง KPI */
  noKpi: boolean
  dailyUse: number
  offCycle: number
  checkAll: number
  checked: number
  approved: number
  waitSupervisor: number
  waitManager: number
  missed: number
  autoNotPerformed: number
  checkPercent: number | null
  approvePercent: number | null
  missedPercent: number | null
}

type CountKey =
  | "offCycle" | "checkAll" | "checked" | "approved" | "waitSupervisor" | "waitManager"
  | "missed" | "autoNotPerformed"
type PercentKey = "checkPercent" | "approvePercent" | "missedPercent"

const ALL_KEY = "__ALL__"
const UNASSIGNED_KEY = "UNASSIGNED"
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
/** key แปลภาษาของชื่อเดือน (ชุดเดียวกับกราฟ dashboard) */
const MONTH_KEYS = ["jan", "feb", "mar", "apr", "may_short", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

// ─── Helpers ──────────────────────────────────────────────────────────────────

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0)

function toRow(d: ChecklistStatsData): ReportRow {
  const approved       = n(d.weeklyCheckDone)
  const waitSupervisor = n(d.weeklyCheckWaitLeader)
  const waitManager    = n(d.weeklyCheckWaitManager)
  const checked        = approved + waitSupervisor + waitManager
  const missed         = n(d.notCheckDone)
  const autoNot        = n(d.notCheckDoneNotCheck)
  const dailyUse       = n(d.dailyUse)

  return {
    month: n(d.month),
    noKpi: d.weeklyCheckPercent === null,
    dailyUse,
    // ใช้ค่าจาก backend ตรง ๆ; รุ่นเก่าที่ไม่ส่งมา → คำนวณย้อน (คลาดได้เมื่อตรวจเกินเป้า)
    offCycle: d.offCycle ?? Math.max(dailyUse - checked - autoNot, 0),
    checkAll: d.checkAll ?? checked + missed,
    checked,
    approved,
    waitSupervisor,
    waitManager,
    missed,
    autoNotPerformed: autoNot,
    checkPercent: d.weeklyCheckPercent,
    approvePercent: d.weeklyApprovePercent,
    missedPercent: d.notCheckApprovePercent,
  }
}

function parseResponse(res: any): ChecklistStatsData[] {
  if (Array.isArray(res)) return res
  if (Array.isArray(res?.data)) return res.data
  return []
}

function PercentBar({ value, color }: { value: number | null; color: "green" | "red" }) {
  if (value === null) return <span className="block text-center text-muted-foreground/50">-</span>
  const bar = color === "green" ? "bg-emerald-500" : "bg-rose-400"
  return (
    <div className="flex items-center gap-1.5 w-full">
      <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.min(Math.max(value, 0), 100)}%` }} />
      </div>
      {/* เกิน 100% ได้ถ้าตรวจเกินเป้า — แสดงค่าจริง แต่แถบเต็มแค่ 100 */}
      <span className="text-xs font-semibold tabular-nums w-10 text-right">{value}%</span>
    </div>
  )
}

function SectionDivider({ label, tone, colSpan }: { label: string; tone: "blue" | "green" | "red"; colSpan: number }) {
  // ใช้ class เต็ม เพื่อให้ Tailwind สร้าง CSS ได้ (ห้ามต่อ string)
  const fromL = tone === "green" ? "from-emerald-300/60" : tone === "red" ? "from-rose-300/60" : "from-blue-300/60"
  const text  = tone === "green" ? "text-emerald-600 dark:text-emerald-400"
              : tone === "red"   ? "text-rose-500 dark:text-rose-400"
              :                    "text-blue-600 dark:text-blue-400"
  return (
    <tr>
      <td colSpan={colSpan} className="pt-4 pb-0">
        <div className="flex items-center gap-2 px-3 mb-1">
          <div className={`h-px flex-1 bg-gradient-to-r ${fromL} to-transparent`} />
          <span className={`text-[11px] font-bold ${text}`}>{label}</span>
          <div className={`h-px flex-1 bg-gradient-to-l ${fromL} to-transparent`} />
        </div>
      </td>
    </tr>
  )
}

// ─── ReportTable ──────────────────────────────────────────────────────────────

function ReportTable({ rows, currentMonth }: { rows: ReportRow[]; currentMonth: number | null }) {
  const { t } = useTranslation("checklist")
  const months = [...rows].sort((a, b) => a.month - b.month)
  const colSpan = months.length + 1

  const monthBg = (m: number) => (m === currentMonth ? "bg-blue-50/60 dark:bg-blue-950/30" : "")
  const monthLabel = (m: number) => {
    const key = MONTH_KEYS[m - 1]
    const v = key ? t(key) : ""
    return v && v !== key ? v : MONTH_NAMES[m - 1] ?? String(m)
  }

  const dash = <span className="text-muted-foreground/50">-</span>

  const countRow = (
    key: CountKey,
    label: string,
    opts: {
      sub?: boolean; strong?: boolean; alert?: boolean
      /** อิงเป้า KPI → เดือนที่ไม่มี KPI แสดง "-" */
      kpi?: boolean
    } = {},
  ) => (
    <tr key={key} className="group">
      <td
        className={`sticky left-0 z-10 bg-card py-2 px-3 border-b border-border/60 group-hover:bg-muted ${
          opts.sub ? "pl-8 text-muted-foreground" : opts.strong ? "font-semibold text-foreground" : "text-foreground/80"
        }`}
      >
        {label}
      </td>
      {months.map((item) => {
        const value = item[key]
        const hidden = opts.kpi && item.noKpi
        return (
          <td
            key={item.month}
            className={`py-2 px-2 text-center border-b border-border/60 group-hover:bg-muted/50 tabular-nums ${monthBg(item.month)} ${
              opts.alert && !hidden && value > 0
                ? "font-semibold text-rose-600 dark:text-rose-400"
                : opts.strong ? "font-semibold text-foreground" : "font-medium text-foreground/80"
            }`}
          >
            {hidden ? dash : value}
          </td>
        )
      })}
    </tr>
  )

  const percentRow = (key: PercentKey, label: string, tone: "green" | "red") => {
    const rowBg = tone === "green" ? "bg-emerald-50/50 dark:bg-emerald-950/20" : "bg-rose-50/50 dark:bg-rose-950/20"
    // sticky cell ต้องทึบ ไม่งั้นตัวเลขที่เลื่อนผ่านจะโผล่ทะลุ
    const labelCls = tone === "green"
      ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900"
      : "bg-rose-50 text-rose-600 border-rose-100 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-900"
    const border = tone === "green" ? "border-emerald-100 dark:border-emerald-900/60" : "border-rose-100 dark:border-rose-900/60"
    return (
      <tr key={key} className={rowBg}>
        <td className={`sticky left-0 z-10 py-2 px-3 font-semibold border-b ${labelCls}`}>{label}</td>
        {months.map((item) => (
          <td key={item.month} className={`py-2 px-3 border-b ${border}`}>
            <PercentBar value={item.noKpi ? null : item[key]} color={tone} />
          </td>
        ))}
      </tr>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[980px] text-xs border-separate border-spacing-0">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 bg-card w-48 text-left py-2 px-3 text-[11px] font-semibold text-muted-foreground border-b border-border">
              {t("metric")}
            </th>
            {months.map((m) => (
              <th
                key={m.month}
                className={`py-2 px-2 text-center font-semibold text-foreground/80 border-b border-border min-w-[72px] ${monthBg(m.month)}`}
              >
                <span className="block text-[11px] text-muted-foreground font-normal">{monthLabel(m.month)}</span>
                <span className="text-sm">{m.month}</span>
                {m.month === currentMonth && (
                  <span className="block text-[10px] font-normal text-blue-600 dark:text-blue-400">{t("current_month")}</span>
                )}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {/* ── การใช้งาน (ไม่ขึ้นกับเป้า KPI → แสดงทุกเดือน) ── */}
          <tr className="group">
            <td className="sticky left-0 z-10 bg-card py-2.5 px-3 font-semibold text-foreground border-b border-border/60">
              {t("daily_use")}
            </td>
            {months.map((item) => (
              <td key={item.month} className={`py-2.5 px-2 text-center border-b border-border/60 ${monthBg(item.month)}`}>
                {item.dailyUse === 0 && item.noKpi ? dash : (
                  <span className="inline-flex items-center justify-center min-w-8 h-8 px-1.5 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 font-bold text-sm">
                    {item.dailyUse}
                  </span>
                )}
              </td>
            ))}
          </tr>
          {/* ตรวจนอกรอบ = ตรวจจริงแต่ไม่นับ KPI → อยู่กับการใช้งาน ไม่ใช่หมวด "ไม่ได้ตรวจ" */}
          {countRow("offCycle", t("off_cycle"), { sub: true })}

          {/* ── ตรวจตามรอบ (อิงเป้า KPI) ── */}
          <SectionDivider label={t("weekly_check")} tone="green" colSpan={colSpan} />
          {countRow("checkAll", t("target_checks"), { kpi: true })}
          {countRow("checked", t("checked_total"), { kpi: true, strong: true })}
          {countRow("approved", t("approved"), { kpi: true, sub: true })}
          {countRow("waitSupervisor", t("wait_leader"), { kpi: true, sub: true })}
          {countRow("waitManager", t("wait_manager"), { kpi: true, sub: true })}
          {percentRow("checkPercent", t("percent_check"), "green")}
          {percentRow("approvePercent", t("percent_approve"), "green")}

          {/* ── ไม่ได้ตรวจ ── */}
          <SectionDivider label={t("not_check")} tone="red" colSpan={colSpan} />
          {countRow("missed", t("missed_checks"), { kpi: true, strong: true, alert: true })}
          {/* บันทึกอัตโนมัติเกิดได้แม้เดือนไม่มี KPI → แสดงเสมอ */}
          {countRow("autoNotPerformed", t("auto_not_performed"), { sub: true })}
          {percentRow("missedPercent", t("percent_missed"), "red")}
        </tbody>
      </table>

      {/* Legend */}
      <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-muted-foreground">
        {[
          { label: t("daily_use"),       note: t("note_daily_use"),       dot: "bg-blue-400" },
          { label: t("off_cycle"),       note: t("note_off_cycle"),       dot: "bg-blue-300" },
          { label: t("weekly_check"),    note: t("note_weekly_check"),    dot: "bg-emerald-400" },
          { label: t("percent_check"),   note: t("note_percent_check"),   dot: "bg-emerald-600" },
          { label: t("percent_approve"), note: t("note_percent_approve"), dot: "bg-emerald-600" },
          { label: t("missed_checks"),   note: t("note_missed_checks"),   dot: "bg-rose-400" },
        ].map(({ label, note, dot }) => (
          <div key={label} className="flex items-start gap-2">
            <span className={`mt-1 w-2 h-2 rounded-full flex-shrink-0 ${dot}`} />
            <span>
              <span className="font-semibold text-foreground/80">{label}:</span> {note}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Skeleton ─────────────────────────────────────────────────────────────────

function TableSkeleton() {
  return (
    <div className="space-y-2 animate-pulse">
      <div className="h-8 bg-muted rounded-lg w-3/4" />
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex gap-2">
          <div className="h-6 bg-muted rounded w-36 flex-shrink-0" />
          {Array.from({ length: 6 }).map((_, j) => (
            <div key={j} className="h-6 bg-muted/60 rounded flex-1" />
          ))}
        </div>
      ))}
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function ChecklistStats() {
  const { t } = useTranslation("checklist")
  const now = new Date()
  const currentYear = now.getFullYear()

  const [year, setYear] = useState(currentYear)
  const [data, setData] = useState<ChecklistStatsData[]>([])
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<string>(ALL_KEY)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        setLoading(true)
        const res = await api.get("/api/checklist/stats", { params: { year } })
        if (!cancelled) setData(parseResponse(res))
      } catch {
        if (!cancelled) {
          toast.error(t("error_fetching_checklist_stats"))
          setData([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [year])

  const grouped = useMemo(
    () =>
      data.reduce((acc, d) => {
        const key = d.department || UNASSIGNED_KEY
        ;(acc[key] ??= []).push(toRow(d))
        return acc
      }, {} as Record<string, ReportRow[]>),
    [data],
  )

  const departments = Object.keys(grouped)
    .filter((d) => d !== ALL_KEY)
    .sort((a, b) => (a === UNASSIGNED_KEY ? 1 : b === UNASSIGNED_KEY ? -1 : a.localeCompare(b, "th")))

  const tabLabel = (key: string) =>
    key === ALL_KEY ? t("all") : key === UNASSIGNED_KEY ? t("unassigned_department") : key

  const tabs = [ALL_KEY, ...departments]
  const selected = grouped[activeTab] ? activeTab : ALL_KEY
  // มีข้อมูล = มีเป้า KPI หรือมีการใช้งานจริงอย่างน้อย 1 เดือน
  const hasData = (grouped[ALL_KEY] ?? []).some((r) => !r.noKpi || r.dailyUse > 0)
  const yearOptions = [currentYear - 2, currentYear - 1, currentYear]

  return (
    <div className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm overflow-hidden">
      {/* ── Header ── */}
      <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">{t("checklist_stats")}</h2>
          <p className="text-xs text-muted-foreground mt-0.5">{t("checklist_stats_subtitle")}</p>
        </div>
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          aria-label={t("years")}
          className="h-9 rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {yearOptions.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>

      {/* ── Body ── */}
      <div className="p-6">
        {loading ? (
          <TableSkeleton />
        ) : !hasData ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <p className="text-sm text-muted-foreground">{t("no_data_available")}</p>
          </div>
        ) : (
          <>
            <div className="flex gap-1.5 flex-wrap mb-6">
              {tabs.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={[
                    "px-3.5 py-1.5 rounded-lg text-xs font-semibold",
                    selected === key
                      ? "bg-foreground text-background shadow-sm"
                      : "bg-muted text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                  ].join(" ")}
                >
                  {tabLabel(key)}
                </button>
              ))}
            </div>

            <ReportTable
              rows={grouped[selected] ?? []}
              currentMonth={year === currentYear ? now.getMonth() + 1 : null}
            />
          </>
        )}
      </div>
    </div>
  )
}