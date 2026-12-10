import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import { appendAcceptance } from '@/data/acceptance-log'
import type { ActionResult, EntryRow, ModuleMeta, OverviewResult, PageResult } from '@/data/types'
import type { ModuleCapability } from '@/domain/contract'

// 概览统计能力已拆到 overview-service，这里再转出，保持既有导入路径可用。
export { loadOverview, generateCrossModuleReport } from './overview-service'
export type { CrossModuleReport, CrossModuleModuleStat } from './overview-service'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

/**
 * 申请登记：校验规则来自本次入口已装载的模块处理能力（rules），
 * 落盘成功后才写入受理台账——与重构前的登记结果完全一致。
 */
export function createEntry(
  key: string,
  values: Record<string, string>,
  rules: ModuleCapability,
): ActionResult {
  const meta = moduleMeta(key)
  const missing = rules.validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  const message = `${meta.entity}已登记`
  appendAcceptance({
    moduleKey: key,
    kind: 'register',
    rowId: id,
    status: entry.status,
    message,
  })
  return { ok: true, message }
}

/**
 * 状态流转：动作目标规则同样由当前入口装载的模块能力提供。
 * 函数只针对显式传入的 key 读写，不存在全局当前模块，
 * 因此快速切换时迟到的其他模块资源不会把操作写到别的模块。
 */
export function runAction(
  key: string,
  id: number,
  action: string,
  rules: ModuleCapability,
): ActionResult {
  const meta = moduleMeta(key)
  const target = rules.actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  const message = `${meta.entity}已${action}，当前状态「${target}」`
  appendAcceptance({
    moduleKey: key,
    kind: 'action',
    action,
    rowId: id,
    status: target,
    message,
  })
  return { ok: true, message }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: '﻿' + lines.join('\n') }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

// ===== JSON 导出与导入 =====
export function exportAllToJSON(): string {
  return JSON.stringify(allRows(), null, 2)
}
export function downloadAllJSON(): void {
  const content = exportAllToJSON()
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = 'build-trace-desk-export.json'
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url)
}
export type ImportResult = { ok: boolean; message: string; imported: number; skipped: number }
export function importFromJSON(jsonString: string, overwrite = false): ImportResult {
  let parsed: unknown
  try { parsed = JSON.parse(jsonString) } catch { return { ok: false, message: 'JSON 解析失败', imported: 0, skipped: 0 } }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, message: '格式异常', imported: 0, skipped: 0 }
  const data = parsed as Record<string, unknown[]>; let imported = 0; let skipped = 0
  for (const [key, entries] of Object.entries(data)) {
    if (!MODULE_BY_KEY.has(key)) { skipped += (entries as unknown[]).length; continue }
    if (!Array.isArray(entries)) { skipped++; continue }
    const existing = overwrite ? [] : listRows(key); const valid: EntryRow[] = []
    for (const entry of entries) { if (entry && typeof entry === 'object' && 'id' in entry) { valid.push(entry as EntryRow); imported++ } else skipped++ }
    saveRows(key, overwrite ? valid : [...existing, ...valid])
  }
  return { ok: true, message: `导入成功${imported}条，跳过${skipped}条`, imported, skipped }
}
// ===== 批量操作 =====
export function batchConfirm(key: string, rules: ModuleCapability): { processed: number; failed: number; errors: string[] } {
  const rows = listRows(key).filter(r => r.status === '待确认'); let p = 0, f = 0; const errors: string[] = []
  for (const row of rows) { const r = runAction(key, Number(row.id), '提交确认', rules); r.ok ? p++ : (f++, errors.push(`ID ${row.id}: ${r.message}`)) }
  return { processed: p, failed: f, errors }
}
export function batchRollback(key: string, rules: ModuleCapability): { processed: number; failed: number; errors: string[] } {
  const rows = listRows(key).filter(r => r.status === '已确认'); let p = 0, f = 0; const errors: string[] = []
  for (const row of rows) { const r = runAction(key, Number(row.id), '撤回记录', rules); r.ok ? p++ : (f++, errors.push(`ID ${row.id}: ${r.message}`)) }
  return { processed: p, failed: f, errors }
}
export function cleanDrafts(key: string): { removed: number } {
  const r = listRows(key); saveRows(key, r.filter(row => row.status !== '草稿')); return { removed: r.filter(row => row.status === '草稿').length }
}
// ===== 跨模块安全关联操作 =====
export function confirmDepAndCheckVuln(depId: number, rules: ModuleCapability): ActionResult {
  const r = runAction('dep', depId, '确认清单', rules); if (!r.ok) return r
  const depRows = listRows('dep'); const d = depRows.find(dr => Number(dr.id) === depId)
  if (!d) return { ok: true, message: '依赖清单已确认' }
  const pkg = String(d['包名'] ?? ''); const vulnRows = listRows('vuln')
  const related = vulnRows.filter(v => String(v['受影响包'] ?? '') === pkg && v.status !== '已撤回')
  return { ok: true, message: `依赖清单已确认，发现${related.length}条关联漏洞记录` }
}
