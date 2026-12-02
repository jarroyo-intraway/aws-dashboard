// Copia de server/src/sources/types.ts + formas de respuesta de la API.
export type Money = number;
export interface Point { date: string; amount: Money }
export interface Slice { key: string; amount: Money }
export interface Section<T> { data?: T; error?: string }
export interface GroupedPoint { date: string; groups: Slice[] }
export interface Ec2Item { id: string; name: string; type: string; state?: string; finding: string; cpuMax?: number; memMax?: number; recommendedType?: string; monthlySavings?: Money }
export interface EbsItem { id: string; type: string; sizeGiB: number; finding: string; monthlySavings?: Money }
export interface IdleItem { id: string; resourceType: string; finding: string; description: string; monthlySavings: Money }

export interface Meta { demo: boolean; fetchedAt: number | null; budgetUsed: number; budgetLimit: number; budgetExceeded: boolean; canRefreshAt: number }
export interface Kpis { mtd: Money; prevMonth: Money; projected: Money; deltaPct: number | null; spSavings: Money | null; idleSavings: Money | null }
export interface OverviewResponse { kpis: Section<Kpis>; monthly: Section<Point[]>; daily: Section<Point[]>; topServices: Section<Slice[]>; envMtd: Section<Slice[]> }
export interface EnvironmentsResponse { month: string; trend: Section<GroupedPoint[]>; byProject: Section<Slice[]>; byOwner: Section<Slice[]>; servicesByEnv: Section<Record<string, Slice[]>> }
export interface InventoryResponse { ec2: Section<Ec2Item[]>; ebs: Section<EbsItem[]>; instanceTypes: Section<Slice[]> }
export interface OptimizationResponse {
  idle: Section<IdleItem[]>;
  rightsizing: Section<{ count: number; monthlySavings: Money }>;
  savingsPlans: Section<{ utilizationPct: number; netSavings: Money; coveragePct: number }>;
  tagging: Section<{ untaggedPct: number; untagged: Money; total: Money }>;
}
export interface ExplorerResponse { series: GroupedPoint[]; totals: Slice[] }

export type WasteKind = 'eip' | 'volume' | 'instance' | 'snapshot' | 'loadBalancer' | 'idle';
export interface WasteFinding { kind: WasteKind; resourceId: string; name: string; reason: string; monthlyCost: Money; command: string }
export interface CleanupResponse { findings: Section<WasteFinding[]>; totalMonthly: Money; script: string; prompt: string; warnings: string[] }
export interface ForecastPoint { date: string; mean: Money; low: Money; high: Money }
export interface Riser { service: string; first: Money; last: Money; delta: Money; deltaPct: number | null }
export interface Opportunity { id: string; title: string; detail: string; monthly: Money; effort: 'baja' | 'media' | 'alta' }
export interface InsightsResponse {
  forecast: Section<{ source: 'aws' | 'propia'; months: ForecastPoint[] }>;
  history: Section<Point[]>;
  risers: Section<Riser[]>;
  opportunities: Section<Opportunity[]>;
  mtd: Money;
}
