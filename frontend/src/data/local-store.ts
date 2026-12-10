import { SEED_ROWS } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'build-trace-desk:entries'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStorage(): Record<string, EntryRow[]> {
  const fallback = clone(SEED_ROWS)
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    return { ...fallback, ...parsed }
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: Record<string, EntryRow[]> | null = null

// 跨页面（同一浏览器上下文的另一个标签页/窗口）写入时通知当前入口刷新，
// 并丢弃内存缓存，避免后写的旧快照把别的模块刚受理的登记覆盖掉。
type StoreListener = () => void
const storeListeners = new Set<StoreListener>()
let storageSyncInstalled = false

function installStorageSync(): void {
  if (storageSyncInstalled || typeof window === 'undefined') return
  storageSyncInstalled = true
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return
    cache = null
    for (const listener of storeListeners) {
      try {
        listener()
      } catch {
        // 单个订阅方失败不影响其他入口
      }
    }
  })
}

/** 订阅底层数据变化（目前用于其他页面写入后的跨页刷新）。返回取消订阅函数。 */
export function subscribeStore(listener: StoreListener): () => void {
  installStorageSync()
  storeListeners.add(listener)
  return () => {
    storeListeners.delete(listener)
  }
}

export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    cache = readStorage()
    installStorageSync()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  const next = { ...allRows(), [key]: rows }
  cache = next
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}
