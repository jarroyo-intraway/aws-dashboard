export type Money = number;
export interface Point { date: string; amount: Money }
export interface Slice { key: string; amount: Money }
export interface Section<T> { data?: T; error?: string }
export interface DateRange { start: string; end: string }
export interface GroupedPoint { date: string; groups: Slice[] }
export type Granularity = 'MONTHLY' | 'DAILY';
export interface GroupKey { type: 'DIMENSION' | 'TAG'; key: string }

export interface Ec2Item {
  id: string; name: string; type: string; state?: string; finding: string;
  cpuMax?: number; memMax?: number; recommendedType?: string; monthlySavings?: Money;
}
export interface EbsItem { id: string; type: string; sizeGiB: number; finding: string; monthlySavings?: Money }
export interface IdleItem { id: string; resourceType: string; finding: string; description: string; monthlySavings: Money }
export interface SavingsPlansInfo { utilizationPct: number; netSavings: Money; coveragePct: number }
export interface RightsizingInfo { count: number; monthlySavings: Money }

export interface DataSource {
  readonly demo: boolean;
  monthly(range: DateRange): Promise<Point[]>;
  daily(range: DateRange): Promise<Point[]>;
  groupBy(range: DateRange, by: GroupKey, granularity?: Granularity): Promise<GroupedPoint[]>;
  environmentCosts(range: DateRange, granularity: Granularity): Promise<GroupedPoint[]>;
  /** Top servicios por ambiente normalizado, sumando todo el rango. */
  environmentServices(range: DateRange): Promise<Record<string, Slice[]>>;
  savingsPlans(range: DateRange): Promise<SavingsPlansInfo>;
  rightsizing(): Promise<RightsizingInfo>;
  ec2(): Promise<Ec2Item[]>;
  ebs(): Promise<EbsItem[]>;
  idle(): Promise<IdleItem[]>;
}
