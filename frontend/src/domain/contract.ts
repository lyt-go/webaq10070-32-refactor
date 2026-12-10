/**
 * 业务处理能力契约：
 * 每个业务模块只对外暴露「字段校验」与「动作目标」两条规则，
 * 共享工作台与本地服务只依赖这个最小接口，不静态引用任何具体模块。
 */
export interface ModuleCapability {
  /** 返回缺失或不合法的字段说明；空数组表示校验通过。 */
  validate(values: Record<string, string>): string[]
  /** 返回动作对应的目标状态；不支持的动作返回 undefined。 */
  actionTarget(action: string): string | undefined
}

export type CapabilityPhase = 'idle' | 'loading' | 'ready' | 'error'

export interface CapabilitySnapshot {
  key: string
  phase: CapabilityPhase
  /** 累计装载尝试次数（含重试）。 */
  attempts: number
  /** 最近一次失败的可读信息。 */
  errorMessage: string | null
  /** 最近一次装载成功的时间戳。 */
  readyAt: number | null
}

/** 资源装载失败时抛出，携带模块键，便于各入口各自核对。 */
export class CapabilityLoadError extends Error {
  readonly moduleKey: string
  readonly cause?: unknown

  constructor(moduleKey: string, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause ?? '未知错误')
    super(`「${moduleKey}」业务处理能力资源加载失败：${reason}`)
    this.name = 'CapabilityLoadError'
    this.moduleKey = moduleKey
    this.cause = cause
  }
}
