/**
 * 业务处理能力装载边界的公共出口。
 *
 * 这里不再静态聚合所有模块的领域实现：具体模块一律通过
 * `loadCapability('<moduleKey>')` 按需动态装载，保证概览页与其他模块的
 * 入口不会被无关业务能力拖慢。
 */
export {
  MODULE_KEYS,
  isModuleKey,
  loadCapability,
  reloadCapability,
  getCapabilitySnapshot,
  subscribeCapabilities,
} from './capability-loader'
export type { ModuleKey } from './capability-loader'
export { CapabilityLoadError } from './contract'
export type {
  ModuleCapability,
  CapabilityPhase,
  CapabilitySnapshot,
} from './contract'
