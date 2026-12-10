/**
 * 受理台账：只记录「已经落盘成功」的登记与状态流转。
 *
 * 业务数据仍以 `build-trace-desk:entries` 为准（local-store）；本台账是
 * 追加式核对线索，用于资源失败/快速切换/刷新恢复后，各模块入口核对
 * 「哪些操作确实已受理、哪些只是停留在准备阶段」。
 * 写入失败（如隐私模式配额）不影响主业务流程。
 */

const ACCEPTANCE_KEY = 'build-trace-desk:acceptance'
const MAX_RECORDS_PER_MODULE = 200

export type AcceptanceKind = 'register' | 'action' | 'batch-confirm' | 'batch-rollback'

export interface AcceptanceRecord {
  seq: number
  moduleKey: string
  kind: AcceptanceKind
  /** 触发的动作名（登记/提交确认/撤回记录等）。 */
  action?: string
  /** 涉及的记录编号。 */
  rowId?: number
  /** 落盘后的状态。 */
  status?: string
  message: string
  at: string
}

function readAll(): AcceptanceRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  try {
    const raw = window.localStorage.getItem(ACCEPTANCE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as AcceptanceRecord[]) : []
  } catch {
    return []
  }
}

function writeAll(records: AcceptanceRecord[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    window.localStorage.setItem(ACCEPTANCE_KEY, JSON.stringify(records))
  } catch {
    // 台账不可写时静默降级：主数据的持久化不受影响。
  }
}

let seqCursor: number | null = null

function nextSeq(records: AcceptanceRecord[]): number {
  if (seqCursor === null) {
    seqCursor = records.reduce((max, item) => Math.max(max, Number(item.seq) || 0), 0)
  }
  seqCursor += 1
  return seqCursor
}

/** 追加一条已受理记录；返回写入的记录。 */
export function appendAcceptance(input: Omit<AcceptanceRecord, 'seq' | 'at'> & { at?: string }): AcceptanceRecord {
  const records = readAll()
  const record: AcceptanceRecord = {
    seq: nextSeq(records),
    at: input.at ?? new Date().toISOString(),
    moduleKey: input.moduleKey,
    kind: input.kind,
    action: input.action,
    rowId: input.rowId,
    status: input.status,
    message: input.message,
  }
  records.push(record)

  // 每个模块只保留最近若干条，避免台账无限增长。
  const byModule = new Map<string, AcceptanceRecord[]>()
  for (const item of records) {
    const list = byModule.get(item.moduleKey) ?? []
    list.push(item)
    byModule.set(item.moduleKey, list)
  }
  const trimmed: AcceptanceRecord[] = []
  for (const list of byModule.values()) {
    trimmed.push(...list.slice(-MAX_RECORDS_PER_MODULE))
  }
  trimmed.sort((a, b) => a.seq - b.seq)
  writeAll(trimmed)
  return record
}

/** 读取受理记录；可按模块过滤（较早模块与乙模块各自核对各自的台账）。 */
export function listAcceptance(moduleKey?: string): AcceptanceRecord[] {
  const records = readAll()
  return moduleKey ? records.filter((item) => item.moduleKey === moduleKey) : records
}

export function acceptanceStorageKey(): string {
  return ACCEPTANCE_KEY
}
