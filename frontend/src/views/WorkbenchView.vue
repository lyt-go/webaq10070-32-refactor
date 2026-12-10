<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export-csv" type="button" @click="exportRows">
          导出CSV清单
        </button>
        <button class="btn" data-testid="export-json" type="button" @click="exportJSON">
          导出JSON
        </button>
        <button class="btn" data-testid="batch-confirm" type="button" :disabled="batchPending === 0 || batchBusy" @click="batchConfirmAll">
          批量确认({{ batchPending }})
        </button>
        <button class="btn ghost" data-testid="batch-rollback" type="button" :disabled="confirmedCount === 0 || batchBusy" @click="batchRollbackAll">
          批量撤回({{ confirmedCount }})
        </button>
      </div>
    </header>

    <!-- 业务处理能力装载边界状态：每个模块入口只装载自己的领域能力。 -->
    <div
      class="cap-bar"
      :class="`cap-bar--${capPhase}`"
      data-testid="capability-state"
      :data-state="capPhase"
      :data-module-key="meta.key"
      role="status"
      aria-live="polite"
    >
      <template v-if="capPhase === 'loading'">
        <span class="cap-spinner" aria-hidden="true"></span>
        <span>正在装载「{{ meta.name }}」业务处理能力…</span>
      </template>
      <template v-else-if="capPhase === 'ready'">
        <span class="cap-ok" aria-hidden="true">✓</span>
        <span>「{{ meta.name }}」处理能力已就绪，登记与确认结果保存在本机。</span>
      </template>
      <template v-else>
        <span class="cap-error-body" role="alert" data-testid="capability-error">
          <strong>「{{ meta.name }}」处理能力资源准备失败</strong>
          <span class="cap-error-detail">{{ capError }}</span>
        </span>
        <button class="btn cap-retry" data-testid="capability-retry" type="button" aria-label="重新加载当前模块入口与处理能力" @click="retryCapability">
          重新加载
        </button>
        <span class="cap-hint">已实际受理的登记仍在本机，浏览器/网络恢复后可重新加载并继续核对与确认。</span>
      </template>
    </div>

    <details class="cross-module-panel" v-if="crossModuleData.length">
      <summary>跨模块关联数据</summary>
      <ul class="cross-list">
        <li v-for="item in crossModuleData" :key="item.label">
          <strong>{{ item.label }}</strong>：{{ item.value }}
        </li>
      </ul>
    </details>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              :disabled="actionBusy === `${row.id}:${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text" data-testid="workbench-error">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  downloadAllJSON,
  listEntries,
  moduleMeta,
  runAction as applyAction,
  batchConfirm,
  batchRollback,
} from '@/api/local-service'
import { listRows, subscribeStore } from '@/data/local-store'
import { loadCapability } from '@/domain/capability-loader'
import type { ModuleCapability } from '@/domain/contract'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)
const confirmedCount = computed(() => rows.value.filter(r => r.status === '已确认').length)
const batchPending = computed(() => rows.value.filter(r => r.status === '待确认').length)

// 跨模块关联数据展示
const crossModuleData = computed(() => {
  const items: { label: string; value: string }[] = []
  try {
    if (meta.key === 'dep') {
      const vulnRows = listRows('vuln')
      const relatedCount = rows.value.filter(r => vulnRows.some(v => String(v['受影响包'] ?? '') === String(r['包名'] ?? ''))).length
      items.push({ label: '关联漏洞包数', value: String(relatedCount) })
      items.push({ label: '漏洞记录总数', value: String(vulnRows.length) })
    }
    if (meta.key === 'vuln') {
      const depRows = listRows('dep')
      items.push({ label: '依赖清单数', value: String(depRows.length) })
    }
    if (meta.key === 'artifact') {
      const signRows = listRows('sign')
      const relatedSigns = rows.value.filter(r => signRows.some(s => String(s['签名对象'] ?? '') === String(r['产物路径'] ?? ''))).length
      items.push({ label: '关联签名验证数', value: String(relatedSigns) })
    }
    if (meta.key === 'sign') {
      const artifactRows = listRows('artifact')
      items.push({ label: '构建产物数', value: String(artifactRows.length) })
    }
    if (meta.key === 'config') {
      const envRows = listRows('env_var')
      items.push({ label: '环境变量数', value: String(envRows.length) })
    }
    if (meta.key === 'license') {
      const depRows = listRows('dep')
      items.push({ label: '依赖清单数', value: String(depRows.length) })
    }
    if (meta.key === 'monitor') {
      const alertCount = rows.value.filter(r => (Number(r['当前值']) || 0) > (Number(r['阈值']) || Infinity)).length
      items.push({ label: '告警项数', value: String(alertCount) })
    }
  } catch { /* ignore */ }
  return items
})

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function exportJSON() {
  errorMessage.value = ''
  try { downloadAllJSON() } catch (error) { errorMessage.value = error instanceof Error ? error.message : 'JSON导出失败' }
}

const batchBusy = ref(false)
async function batchConfirmAll() {
  errorMessage.value = ''
  batchBusy.value = true
  try {
    const rules = await ensureCapability()
    const result = batchConfirm(meta.key, rules)
    errorMessage.value = result.errors.length ? `批量确认：成功${result.processed}条，失败${result.failed}条` : `批量确认完成：处理${result.processed}条`
    await reload()
  } catch (error) { errorMessage.value = error instanceof Error ? error.message : '批量确认失败' }
  finally { batchBusy.value = false }
}

async function batchRollbackAll() {
  errorMessage.value = ''
  batchBusy.value = true
  try {
    const rules = await ensureCapability()
    const result = batchRollback(meta.key, rules)
    errorMessage.value = result.errors.length ? `批量撤回：成功${result.processed}条，失败${result.failed}条` : `批量撤回完成：处理${result.processed}条`
    await reload()
  } catch (error) { errorMessage.value = error instanceof Error ? error.message : '批量撤回失败' }
  finally { batchBusy.value = false }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const rules = await ensureCapability()
    const result = createEntry(meta.key, createValues.value, rules)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

const actionBusy = ref('')
async function runAction(action: string, row: EntryRow) {
  const busyKey = `${row.id}:${action}`
  if (actionBusy.value) return
  actionBusy.value = busyKey
  errorMessage.value = ''
  try {
    const rules = await ensureCapability()
    const result = applyAction(meta.key, Number(row.id), action, rules)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  } finally {
    actionBusy.value = ''
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

// ===== 模块处理能力的装载与导航代际防护 =====
// 路由使用 :key="$route.path"，切换模块时本组件实例会卸载；
// 下面的 epoch/disposed 保证：较早模块迟到的资源结算后，不会再触碰
// 当前（乙）模块的任何状态，更不会替乙提交操作。
type CapabilityPhase = 'loading' | 'ready' | 'error'
const capPhase = ref<CapabilityPhase>('loading')
const capError = ref('')
const capability = ref<ModuleCapability | null>(null)
let disposed = false
let prepareEpoch = 0
let prepareTask: Promise<void> | null = null

async function prepareCapability(): Promise<void> {
  const epoch = ++prepareEpoch
  capPhase.value = 'loading'
  capError.value = ''
  try {
    const rules = await loadCapability(meta.key)
    // 资源迟到时若已切换/重试，旧代际结果一律丢弃。
    if (disposed || epoch !== prepareEpoch) return
    capability.value = rules
    capPhase.value = 'ready'
  } catch (error) {
    if (disposed || epoch !== prepareEpoch) return
    capability.value = null
    capPhase.value = 'error'
    capError.value = error instanceof Error ? error.message : '业务处理能力资源加载失败'
  }
}

function retryCapability() {
  // 浏览器会按 URL 记住失败的动态导入记录：同一文档内对同一资源再次
  // import 仍会直接失败（甚至不会重新发起请求）。资源恢复后的可靠恢复
  // 方式是重新加载本入口——与需求中「重新加载后按实际已受理登记继续」
  // 的路径一致；localStorage 中的受理数据不受影响。
  window.location.reload()
}

/** 操作前等待本入口自己的能力就绪；失败时给出可核对的错误，且绝不写数据。 */
function ensureCapability(): Promise<ModuleCapability> {
  if (capability.value) return Promise.resolve(capability.value)
  return (prepareTask ?? Promise.resolve()).then(() => {
    if (capability.value) return capability.value
    throw new Error(capError.value || '模块处理能力尚未就绪，请重新加载后再操作')
  })
}

prepareTask = prepareCapability()

// 另一个页面/标签页受理了同一数据时，刷新本入口列表用于各自核对。
const unsubscribeStore = subscribeStore(() => {
  void reload()
})

onMounted(reload)

onBeforeUnmount(() => {
  disposed = true
  prepareEpoch += 1
  unsubscribeStore()
})
</script>

<style scoped>
.cap-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin: 0 0 12px;
  padding: 8px 12px;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 8px;
  background: #fff;
  font-size: 13px;
  color: var(--muted, #50665e);
}
.cap-bar--loading {
  border-color: #c9d8f2;
  background: #f5f8ff;
  color: #274690;
}
.cap-bar--ready {
  border-color: #cde7d6;
  background: #f3faf5;
  color: #1d6b3a;
}
.cap-bar--error {
  border-color: #f0c4bf;
  background: #fdf3f2;
  color: #8a2b20;
}
.cap-spinner {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-top-color: transparent;
  display: inline-block;
  animation: cap-spin 0.8s linear infinite;
  flex: 0 0 auto;
}
@keyframes cap-spin {
  to { transform: rotate(360deg); }
}
.cap-ok {
  font-weight: 700;
}
.cap-error-body {
  display: inline-flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.cap-error-detail {
  font-size: 12px;
  color: #b42318;
  word-break: break-all;
}
.cap-retry {
  padding: 4px 12px;
  font-size: 13px;
  flex: 0 0 auto;
}
.cap-hint {
  flex-basis: 100%;
  font-size: 12px;
  color: var(--muted, #50665e);
}
@media (prefers-reduced-motion: reduce) {
  .cap-spinner { animation: none; }
}
</style>
