/**
 * 业务处理能力的装载边界（唯一入口）。
 *
 * 设计要点：
 * 1. 每个模块的领域规则都是独立的动态 import 块——概览页不会请求任何
 *    domain 资源；直达或从概览跳入某个模块时，只装载该模块自己的能力。
 * 2. 同一模块的并发装载去重；成功结果按模块键缓存，回到该模块时可立即
 *    继续处理既有记录。
 * 3. 失败不缓存为「永久不可用」：错误会广播给当前入口，调用方可以显式
 *    重试（force 重新发起动态 import）；整页刷新后同样会重新装载。
 * 4. 装载结果只按模块键存放，不存在全局「当前模块」变量，因此甲模块迟到
 *    的资源不可能把操作投递到乙模块。
 */
import type { CapabilitySnapshot, ModuleCapability } from './contract'
import { CapabilityLoadError } from './contract'

export const MODULE_KEYS = [
  'artifact',
  'dep',
  'lock',
  'license',
  'vuln',
  'patch',
  'config',
  'pipeline',
  'sign',
  'env_var',
  'docker',
  'cache2',
  'rollback',
  'tag',
  'monitor',
  'audit',
  'secrets',
  'deploy',
] as const

export type ModuleKey = (typeof MODULE_KEYS)[number]

const MODULE_KEY_SET: ReadonlySet<string> = new Set(MODULE_KEYS)

export function isModuleKey(key: string): key is ModuleKey {
  return MODULE_KEY_SET.has(key)
}

function assertModuleKey(key: string): ModuleKey {
  if (!isModuleKey(key)) {
    throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  }
  return key
}

/**
 * 显式映射 + 动态导入：每个 loader 都是 Rollup/Vite 可静态分析的分包点，
 * 开发环境下对应独立的 /src/domain/<key>.ts 请求，生产环境对应独立 chunk。
 * 这里只截取共享流程真正需要的两条规则，避免把模块的分析函数带进边界。
 */
const CAPABILITY_LOADERS: Record<ModuleKey, () => Promise<ModuleCapability>> = {
  artifact: async () => {
    const m = await import('./artifact')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  dep: async () => {
    const m = await import('./dep')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  lock: async () => {
    const m = await import('./lock')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  license: async () => {
    const m = await import('./license')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  vuln: async () => {
    const m = await import('./vuln')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  patch: async () => {
    const m = await import('./patch')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  config: async () => {
    const m = await import('./config')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  pipeline: async () => {
    const m = await import('./pipeline')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  sign: async () => {
    const m = await import('./sign')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  env_var: async () => {
    const m = await import('./env_var')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  docker: async () => {
    const m = await import('./docker')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  cache2: async () => {
    const m = await import('./cache2')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  rollback: async () => {
    const m = await import('./rollback')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  tag: async () => {
    const m = await import('./tag')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  monitor: async () => {
    const m = await import('./monitor')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  audit: async () => {
    const m = await import('./audit')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  secrets: async () => {
    const m = await import('./secrets')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
  deploy: async () => {
    const m = await import('./deploy')
    return { validate: m.validate, actionTarget: m.actionTarget }
  },
}

const readyCapabilities = new Map<ModuleKey, ModuleCapability>()
const inflightLoads = new Map<ModuleKey, Promise<ModuleCapability>>()
const snapshots = new Map<ModuleKey, CapabilitySnapshot>()
const listeners = new Set<(snapshot: CapabilitySnapshot) => void>()

function initialSnapshot(key: ModuleKey): CapabilitySnapshot {
  return { key, phase: 'idle', attempts: 0, errorMessage: null, readyAt: null }
}

function getSnapshot(key: ModuleKey): CapabilitySnapshot {
  let snapshot = snapshots.get(key)
  if (!snapshot) {
    snapshot = initialSnapshot(key)
    snapshots.set(key, snapshot)
  }
  return snapshot
}

function publish(key: ModuleKey): void {
  const snapshot = { ...getSnapshot(key) }
  for (const listener of listeners) {
    try {
      listener(snapshot)
    } catch {
      // 订阅方异常不能影响装载流程
    }
  }
}

/** 订阅任意模块的能力装载状态（调试与跨入口核对使用）。 */
export function subscribeCapabilities(listener: (snapshot: CapabilitySnapshot) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getCapabilitySnapshot(key: string): CapabilitySnapshot {
  return getSnapshot(assertModuleKey(key))
}

export function isCapabilityReady(key: string): boolean {
  return readyCapabilities.has(assertModuleKey(key))
}

/**
 * 装载指定模块的处理能力。
 * - 已成功装载过：直接返回缓存（回到旧模块时可继续办旧记录）。
 * - 同模块已有进行中的装载：复用同一个 Promise（快速切换/重复点击不重复请求）。
 * - force=true（手动重试）：丢弃成功缓存之外的旧状态，重新发起资源请求。
 */
export function loadCapability(key: string, options: { force?: boolean } = {}): Promise<ModuleCapability> {
  const moduleKey = assertModuleKey(key)

  if (!options.force) {
    const cached = readyCapabilities.get(moduleKey)
    if (cached) {
      const snapshot = getSnapshot(moduleKey)
      if (snapshot.phase !== 'ready') {
        snapshots.set(moduleKey, { ...snapshot, phase: 'ready', errorMessage: null, readyAt: Date.now() })
        publish(moduleKey)
      }
      return Promise.resolve(cached)
    }
    const pending = inflightLoads.get(moduleKey)
    if (pending) return pending
  } else {
    readyCapabilities.delete(moduleKey)
    inflightLoads.delete(moduleKey)
  }

  const previous = getSnapshot(moduleKey)
  const loadingSnapshot: CapabilitySnapshot = {
    ...previous,
    phase: 'loading',
    attempts: previous.attempts + 1,
    errorMessage: null,
  }
  snapshots.set(moduleKey, loadingSnapshot)
  publish(moduleKey)

  const task = CAPABILITY_LOADERS[moduleKey]()
    .then((capability) => {
      readyCapabilities.set(moduleKey, capability)
      inflightLoads.delete(moduleKey)
      snapshots.set(moduleKey, {
        ...getSnapshot(moduleKey),
        phase: 'ready',
        errorMessage: null,
        readyAt: Date.now(),
      })
      publish(moduleKey)
      return capability
    })
    .catch((cause: unknown) => {
      inflightLoads.delete(moduleKey)
      const error = cause instanceof CapabilityLoadError ? cause : new CapabilityLoadError(moduleKey, cause)
      snapshots.set(moduleKey, {
        ...getSnapshot(moduleKey),
        phase: 'error',
        errorMessage: error.message,
      })
      publish(moduleKey)
      throw error
    })

  inflightLoads.set(moduleKey, task)
  return task
}

/** 失败后手动重试：浏览器/网络恢复后重新装载该模块能力。 */
export function reloadCapability(key: string): Promise<ModuleCapability> {
  return loadCapability(key, { force: true })
}
