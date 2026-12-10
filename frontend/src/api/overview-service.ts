import { MODULE_BY_KEY } from '@/data/modules'
import { allRows } from '@/data/local-store'
import type { OverviewResult } from '@/data/types'

/**
 * 概览统计服务：只依赖模块元数据与本地数据层，不装载任何模块的业务处理
 * 能力（领域校验/动作规则）。首页打开概览时的脚本边界因此保持最轻。
 */

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      key: meta.key,
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}

export type CrossModuleModuleStat = {
  key: string
  name: string
  total: number
  confirmed: number
  pending: number
  abnormal: number
}

export type CrossModuleReport = {
  moduleStats: CrossModuleModuleStat[]
  totalEntries: number
  totalConfirmed: number
  totalPending: number
  totalAbnormal: number
  overallHealth: string
}

export function generateCrossModuleReport(): CrossModuleReport {
  const rows = allRows()
  const ms: CrossModuleReport['moduleStats'] = []
  let te = 0
  let tc = 0
  let tp = 0
  let ta = 0
  for (const [, meta] of MODULE_BY_KEY) {
    const e = rows[meta.key] ?? []
    const c = e.filter((r) => r.status === '已确认').length
    te += e.length
    tc += c
    tp += e.filter((r) => r.pending).length
    ta += e.filter((r) => r.abnormal).length
    ms.push({
      key: meta.key,
      name: meta.name,
      total: e.length,
      confirmed: c,
      pending: e.filter((r) => r.pending).length,
      abnormal: e.filter((r) => r.abnormal).length,
    })
  }
  const ar = te > 0 ? ta / te : 0
  const cr = te > 0 ? tc / te : 0
  let oh = '良好'
  if (ar > 0.2) oh = '严重异常'
  else if (ar > 0.1 || cr < 0.5) oh = '需关注'
  else if (cr < 0.8) oh = '一般'
  return { moduleStats: ms, totalEntries: te, totalConfirmed: tc, totalPending: tp, totalAbnormal: ta, overallHealth: oh }
}
