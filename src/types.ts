export type Tab = 'dashboard' | 'campaigns' | 'plans' | 'transactions' | 'orders' | 'workers' | 'strategy';

export interface Campaign {
  id: string;
  name: string;
  code?: string;
  variety?: string; // Giống nấm (Bào ngư xám, Linh chi, Mối đen, Nấm rơm...)
  location?: string; // Nhà nấm / Khu vực
  startDate: any;
  endDate?: any;
  status: 'active' | 'completed' | 'planned' | 'paused';
  totalBags?: number; // Tổng số bịch phôi nấm
  expectedYield?: number; // Sản lượng dự kiến (kg)
  actualYield?: number; // Sản lượng thực tế (kg)
  budgetItems?: BudgetItem[];
  estimatedCost?: number;
  description?: string;
  notes?: string;
  createdBy?: string;
  createdAt?: any;
}

export interface BudgetItem {
  id: string;
  title: string;
  amount: number;
  category: string;
  isPaid?: boolean;
  actualAmount?: number;
  paidDate?: string;
  notes?: string;
}

export interface PlanSubtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface PlanExtension {
  id: string;
  extensionNumber: number;
  extendedAt: string;
  previousDate: string;
  newDate: string;
  reason?: string;
}

export interface Plan {
  id: string;
  title: string;
  description?: string;
  startDate: any;
  endDate?: any;
  status: 'todo' | 'in-progress' | 'done';
  subtasks?: PlanSubtask[];
  budgetItems?: BudgetItem[];
  estimatedCost?: number;
  assignedTo?: string;
  createdBy?: string;
  extensionCount?: number;
  extensions?: PlanExtension[];
  originalStartDate?: any;
  originalEndDate?: any;
  campaignId?: string;
  campaignName?: string;
}

export interface MergedTransactionEntry {
  amount: number;
  category: string;
  description?: string;
  date: string; // ISO date string of original installment
  campaignId?: string | null;
  campaignName?: string | null;
  planId?: string | null;
  planTitle?: string | null;
  budgetItemId?: string | null;
}

export interface ExpenseDeductionEntry {
  childTransactionId: string;
  amount: number;
  category: string;
  description?: string;
  date: string; // ISO date string
  campaignId?: string | null;
  campaignName?: string | null;
}

export interface Transaction {
  id: string;
  type: 'income' | 'expense';
  amount: number;
  category: string;
  description?: string;
  date: any;
  planId?: string;
  planTitle?: string;
  budgetItemId?: string;
  campaignId?: string;
  campaignName?: string;
  mergedEntries?: MergedTransactionEntry[];
  originalAmount?: number;
  deductedAmount?: number;
  deductions?: ExpenseDeductionEntry[];
  deductedFromId?: string | null;
  deductedFromCategory?: string | null;
  deductedFromOriginalAmount?: number | null;
  linkedLaborLogId?: string | null;
  workerId?: string | null;
  workerName?: string | null;
  laborWorkdays?: number | null;
  laborTaskName?: string | null;
  createdBy?: string;
}

export interface Order {
  id: string;
  customerName: string;
  customerPhone?: string;
  totalAmount: number;
  status: 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled';
  items?: string;
  orderTime?: any;
  createdAt?: any;
  createdBy?: string;
}

export type WorkerType = 'hired' | 'family';

export interface Worker {
  id: string;
  name: string;
  role: string;
  workerType?: WorkerType;
  phone?: string;
  salary: number;
  dailyRate?: number;
  notes?: string;
  status: 'active' | 'inactive';
  createdBy?: string;
}

export interface LaborLog {
  id: string;
  workerId?: string | null;
  workerName: string;
  workerType: WorkerType;
  date: any;
  workdays: number;
  hours?: number | null;
  dailyRate?: number;
  totalCost: number;
  taskName: string;
  quantityDone?: number | null;
  quantityUnit?: string | null;
  campaignId?: string | null;
  campaignName?: string | null;
  recordExpense?: boolean;
  linkedTransactionId?: string | null;
  notes?: string | null;
  createdBy?: string;
  createdAt?: any;
}

export type StrategyPillar =
  | 'product_expansion'
  | 'deep_processing'
  | 'channel_b2b'
  | 'cost_optimization'
  | 'brand_d2c';

export type StrategyStatus = 'planned' | 'active' | 'achieved' | 'paused';

export interface StrategyActionStep {
  id: string;
  title: string;
  completed: boolean;
}

export interface StrategyItem {
  id: string;
  title: string;
  pillar: StrategyPillar;
  impactLevel: 'high' | 'medium' | 'low';
  timeframe?: string;
  status: StrategyStatus;
  expectedRevenueBoost: number;
  expectedProfitBoost: number;
  targetMarginPercent: number;
  whyItMatters: string;
  keyRisksAndMitigation?: string;
  actionSteps: StrategyActionStep[];
  notes?: string;
  sortOrder?: number;
  createdBy?: string;
  createdAt?: any;
  updatedAt?: any;
}

