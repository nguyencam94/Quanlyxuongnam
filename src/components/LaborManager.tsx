import React, { useState, useMemo, useEffect } from 'react';
import {
  Plus,
  Users,
  UserCheck,
  Home,
  Calculator,
  ClipboardList,
  Trash2,
  Edit2,
  Calendar,
  Sprout,
  Search,
  Receipt,
  CheckCircle2,
  X,
  Phone,
  SlidersHorizontal,
  ArrowUpRight,
  Clock
} from 'lucide-react';
import { format } from 'date-fns';
import { vi } from 'date-fns/locale';
import { Campaign, LaborLog, Transaction, Worker, WorkerType } from '../types';
import {
  addWorker,
  updateWorker,
  deleteWorker,
  addLaborLog,
  updateLaborLog,
  deleteLaborLog
} from '../services/firestore';
import { cn, formatCurrency } from '../lib/utils';
import { formatLunarShort, formatLunarFull, parseLocalInputDate } from '../lib/lunar';
import { LinkTransactionToLaborModal } from './LinkTransactionToLaborModal';

interface LaborManagerProps {
  workers: Worker[];
  laborLogs: LaborLog[];
  campaigns: Campaign[];
  transactions: Transaction[];
  onNavigateTab?: (tab: any) => void;
}

const COMMON_TASKS = [
  'Đóng bịch phôi',
  'Hấp thanh trùng',
  'Cấy meo giống',
  'Vào phôi nhà nấm',
  'Rạch bịch phôi',
  'Tưới ẩm & chăm sóc',
  'Thu hái & đóng gói',
  'Vệ sinh & dọn trại'
];

const QUANTITY_UNITS = ['bịch', 'kg', 'giờ', 'm²', 'lần'];

const NORM_STORAGE_KEY = 'michfarm_labor_norm_config_v1';

interface NormConfig {
  targetDaysPer1000Bags: number;
  referenceDailyRate: number;
  estimatorBags: number;
  estimatorHiredPercent: number;
}

const DEFAULT_NORM_CONFIG: NormConfig = {
  targetDaysPer1000Bags: 6,
  referenceDailyRate: 250000,
  estimatorBags: 5000,
  estimatorHiredPercent: 40
};

const toDateObj = (val: any): Date => {
  if (!val) return new Date();
  if (val.toDate && typeof val.toDate === 'function') return val.toDate();
  if (val instanceof Date) return isNaN(val.getTime()) ? new Date() : val;
  const d = new Date(val);
  return isNaN(d.getTime()) ? new Date() : d;
};

const getWorkerType = (worker?: Partial<Worker> | null): WorkerType => {
  return worker?.workerType === 'family' ? 'family' : 'hired';
};

const formatWorkdays = (days: number): string => {
  if (!Number.isFinite(days)) return '0';
  const rounded = Math.round(days * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};

export const LaborManager: React.FC<LaborManagerProps> = ({
  workers = [],
  laborLogs = [],
  campaigns = [],
  transactions = [],
  onNavigateTab
}) => {
  const [subTab, setSubTab] = useState<'logs' | 'norms' | 'workers'>('logs');
  const [typeFilter, setTypeFilter] = useState<'all' | WorkerType>('all');
  const [campaignFilter, setCampaignFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Norm config persisted locally
  const [normConfig, setNormConfig] = useState<NormConfig>(() => {
    try {
      const saved = localStorage.getItem(NORM_STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_NORM_CONFIG, ...JSON.parse(saved) };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_NORM_CONFIG;
  });

  useEffect(() => {
    try {
      localStorage.setItem(NORM_STORAGE_KEY, JSON.stringify(normConfig));
    } catch {
      // ignore storage errors
    }
  }, [normConfig]);

  // Modals
  const [showLogModal, setShowLogModal] = useState(false);
  const [editingLog, setEditingLog] = useState<LaborLog | null>(null);
  const [showLinkTxModal, setShowLinkTxModal] = useState(false);
  const [showWorkerModal, setShowWorkerModal] = useState(false);
  const [editingWorker, setEditingWorker] = useState<Worker | null>(null);
  const [deletingLog, setDeletingLog] = useState<LaborLog | null>(null);
  const [alsoDeleteLinkedTx, setAlsoDeleteLinkedTx] = useState(true);
  const [deletingWorkerTarget, setDeletingWorkerTarget] = useState<Worker | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const unlinkedLaborExpensesCount = useMemo(() => {
    const linkedIds = new Set<string>();
    laborLogs.forEach((l) => {
      if (l.linkedTransactionId) linkedIds.add(l.linkedTransactionId);
    });
    return transactions.filter((t) => {
      if (t.type !== 'expense' || (Number(t.amount) || 0) <= 0) return false;
      if (t.linkedLaborLogId || linkedIds.has(t.id)) return false;
      const cat = (t.category || '').toLowerCase();
      return cat.includes('nhân công') || cat.includes('lương') || cat.includes('thuê công') || cat.includes('trả công');
    }).length;
  }, [transactions, laborLogs]);

  // Worker Form
  const [workerForm, setWorkerForm] = useState({
    name: '',
    role: '',
    workerType: 'hired' as WorkerType,
    phone: '',
    dailyRate: '250000',
    salary: '0',
    notes: '',
    status: 'active' as 'active' | 'inactive'
  });

  // Labor Log Form
  const [logForm, setLogForm] = useState({
    workerType: 'hired' as WorkerType,
    workerId: '',
    customWorkerName: '',
    date: format(new Date(), 'yyyy-MM-dd'),
    workdays: '1',
    hours: '8',
    dailyRate: '250000',
    totalCost: '250000',
    isCustomCost: false,
    taskName: 'Đóng bịch phôi',
    quantityDone: '',
    quantityUnit: 'bịch',
    campaignId: '',
    recordExpense: true,
    notes: ''
  });

  const normalizedWorkers = useMemo(
    () =>
      workers.map((w) => ({
        ...w,
        workerType: getWorkerType(w),
        dailyRate: Number(w.dailyRate) || 0
      })),
    [workers]
  );

  const hiredWorkers = useMemo(
    () => normalizedWorkers.filter((w) => w.workerType === 'hired'),
    [normalizedWorkers]
  );

  const familyWorkers = useMemo(
    () => normalizedWorkers.filter((w) => w.workerType === 'family'),
    [normalizedWorkers]
  );

  // Aggregate KPI metrics
  const summaryStats = useMemo(() => {
    let hiredDays = 0;
    let hiredCost = 0;
    let hiredExpenseLinkedCost = 0;
    let familyDays = 0;
    let totalBagsWorked = 0;

    laborLogs.forEach((log) => {
      const days = Number(log.workdays) || 0;
      if (log.workerType === 'family') {
        familyDays += days;
      } else {
        hiredDays += days;
        const cost = Number(log.totalCost) || 0;
        hiredCost += cost;
        if (log.linkedTransactionId || log.recordExpense) {
          hiredExpenseLinkedCost += cost;
        }
      }
      if (log.quantityDone && log.quantityUnit === 'bịch') {
        totalBagsWorked += Number(log.quantityDone) || 0;
      }
    });

    const totalDays = hiredDays + familyDays;
    const familyRatio = totalDays > 0 ? Math.round((familyDays / totalDays) * 100) : 0;
    const estimatedFamilySavedValue = Math.round(familyDays * (Number(normConfig.referenceDailyRate) || 0));

    // Overall campaign norm across campaigns that have totalBags > 0 and laborLogs
    const campaignBagsWithLogs = campaigns
      .filter((c) => Number(c.totalBags) > 0 && laborLogs.some((l) => l.campaignId === c.id))
      .reduce((sum, c) => sum + (Number(c.totalBags) || 0), 0);
    const campaignDaysWithBags = laborLogs
      .filter((l) => l.campaignId && campaigns.some((c) => c.id === l.campaignId && Number(c.totalBags) > 0))
      .reduce((sum, l) => sum + (Number(l.workdays) || 0), 0);

    const avgDaysPer1000Bags =
      campaignBagsWithLogs > 0
        ? (campaignDaysWithBags / campaignBagsWithLogs) * 1000
        : totalBagsWorked > 0
          ? (totalDays / totalBagsWorked) * 1000
          : null;

    return {
      hiredDays,
      hiredCost,
      hiredExpenseLinkedCost,
      familyDays,
      totalDays,
      familyRatio,
      estimatedFamilySavedValue,
      avgDaysPer1000Bags
    };
  }, [laborLogs, campaigns, normConfig.referenceDailyRate]);

  // Filtered logs
  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return laborLogs.filter((log) => {
      if (typeFilter !== 'all' && log.workerType !== typeFilter) return false;
      if (campaignFilter === 'unassigned' && log.campaignId) return false;
      if (campaignFilter !== 'all' && campaignFilter !== 'unassigned' && log.campaignId !== campaignFilter) {
        return false;
      }
      if (q) {
        const hay = `${log.workerName} ${log.taskName} ${log.campaignName || ''} ${log.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [laborLogs, typeFilter, campaignFilter, searchQuery]);

  // Per-worker totals
  const workerTotals = useMemo(() => {
    const map: Record<string, { days: number; cost: number; logsCount: number }> = {};
    laborLogs.forEach((log) => {
      const key = log.workerId || `name:${log.workerName}`;
      if (!map[key]) {
        map[key] = { days: 0, cost: 0, logsCount: 0 };
      }
      map[key].days += Number(log.workdays) || 0;
      map[key].cost += log.workerType === 'hired' ? Number(log.totalCost) || 0 : 0;
      map[key].logsCount += 1;
    });
    return map;
  }, [laborLogs]);

  // Per-Campaign Labor Norms
  const campaignNorms = useMemo(() => {
    return campaigns
      .map((c) => {
        const logs = laborLogs.filter((l) => l.campaignId === c.id);
        const hiredDays = logs
          .filter((l) => l.workerType === 'hired')
          .reduce((s, l) => s + (Number(l.workdays) || 0), 0);
        const familyDays = logs
          .filter((l) => l.workerType === 'family')
          .reduce((s, l) => s + (Number(l.workdays) || 0), 0);
        const hiredCost = logs
          .filter((l) => l.workerType === 'hired')
          .reduce((s, l) => s + (Number(l.totalCost) || 0), 0);
        const totalDays = hiredDays + familyDays;
        const bags = Number(c.totalBags) || 0;
        const actualYield = Number(c.actualYield) || 0;
        const daysPer1000Bags = bags > 0 && totalDays > 0 ? (totalDays / bags) * 1000 : null;
        const daysPer100Kg = actualYield > 0 && totalDays > 0 ? (totalDays / actualYield) * 100 : null;
        const hiredCostPerBag = bags > 0 && hiredCost > 0 ? Math.round(hiredCost / bags) : null;
        const familyRatio = totalDays > 0 ? Math.round((familyDays / totalDays) * 100) : 0;

        return {
          campaign: c,
          logsCount: logs.length,
          hiredDays,
          familyDays,
          totalDays,
          hiredCost,
          bags,
          actualYield,
          daysPer1000Bags,
          daysPer100Kg,
          hiredCostPerBag,
          familyRatio
        };
      })
      .filter((row) => row.logsCount > 0 || row.bags > 0);
  }, [campaigns, laborLogs]);

  // Per-Task Productivity Norms
  const taskNorms = useMemo(() => {
    const groups: Record<
      string,
      {
        taskName: string;
        unit: string;
        hiredDays: number;
        familyDays: number;
        totalDays: number;
        totalQuantity: number;
        hiredCost: number;
        logsCount: number;
      }
    > = {};

    laborLogs.forEach((log) => {
      const taskName = (log.taskName || 'Công việc khác').trim();
      const unit = (log.quantityUnit || 'bịch').trim();
      const qty = Number(log.quantityDone) || 0;
      const key = `${taskName}__${qty > 0 ? unit : 'no-qty'}`;

      if (!groups[key]) {
        groups[key] = {
          taskName,
          unit: qty > 0 ? unit : '',
          hiredDays: 0,
          familyDays: 0,
          totalDays: 0,
          totalQuantity: 0,
          hiredCost: 0,
          logsCount: 0
        };
      }

      const days = Number(log.workdays) || 0;
      if (log.workerType === 'family') {
        groups[key].familyDays += days;
      } else {
        groups[key].hiredDays += days;
        groups[key].hiredCost += Number(log.totalCost) || 0;
      }
      groups[key].totalDays += days;
      groups[key].totalQuantity += qty;
      groups[key].logsCount += 1;
    });

    return Object.values(groups).sort((a, b) => b.totalDays - a.totalDays);
  }, [laborLogs]);

  // Open Log Modal helpers
  const openLogModal = (defaultType: WorkerType = 'hired') => {
    setFormError(null);
    setEditingLog(null);
    const matchingWorkers = defaultType === 'family' ? familyWorkers : hiredWorkers;
    const firstActive = matchingWorkers.find((w) => w.status === 'active') || matchingWorkers[0];
    const defaultRate = firstActive?.dailyRate && firstActive.dailyRate > 0 ? firstActive.dailyRate : 250000;
    const activeCampaign = campaigns.find((c) => c.status === 'active');

    setLogForm({
      workerType: defaultType,
      workerId: firstActive ? firstActive.id : '',
      customWorkerName: defaultType === 'family' && !firstActive ? 'Tôi (Chủ trại)' : '',
      date: format(new Date(), 'yyyy-MM-dd'),
      workdays: '1',
      hours: '8',
      dailyRate: defaultType === 'hired' ? String(defaultRate) : '0',
      totalCost: defaultType === 'hired' ? String(defaultRate) : '0',
      isCustomCost: false,
      taskName: 'Đóng bịch phôi',
      quantityDone: '',
      quantityUnit: 'bịch',
      campaignId: activeCampaign ? activeCampaign.id : '',
      recordExpense: defaultType === 'hired',
      notes: ''
    });
    setShowLogModal(true);
  };

  const openEditLogModal = (log: LaborLog) => {
    setFormError(null);
    setEditingLog(log);

    const logType: WorkerType = log.workerType === 'family' ? 'family' : 'hired';
    const d = toDateObj(log.date);
    const matchedWorker = log.workerId
      ? normalizedWorkers.find((w) => w.id === log.workerId && w.workerType === logType)
      : normalizedWorkers.find(
          (w) =>
            w.workerType === logType &&
            w.name.trim().toLowerCase() === (log.workerName || '').trim().toLowerCase()
        );
    const useWorkerId =
      matchedWorker && matchedWorker.name.trim().toLowerCase() === (log.workerName || '').trim().toLowerCase()
        ? matchedWorker.id
        : '';

    const days = Number(log.workdays) || 1;
    const rate = logType === 'hired' ? Number(log.dailyRate) || (days > 0 ? Math.round((Number(log.totalCost) || 0) / days) : 0) : 0;
    const cost = logType === 'hired' ? Number(log.totalCost) || 0 : 0;
    const isCustom =
      logType === 'hired' &&
      (Boolean(log.linkedTransactionId) || Math.round(days * rate) !== Math.round(cost));

    setLogForm({
      workerType: logType,
      workerId: useWorkerId,
      customWorkerName: useWorkerId ? '' : log.workerName || '',
      date: format(d, 'yyyy-MM-dd'),
      workdays: String(days),
      hours: log.hours !== undefined && log.hours !== null ? String(log.hours) : String(Math.round(days * 8 * 10) / 10),
      dailyRate: String(rate),
      totalCost: String(cost),
      isCustomCost: isCustom,
      taskName: log.taskName || '',
      quantityDone: log.quantityDone !== undefined && log.quantityDone !== null ? String(log.quantityDone) : '',
      quantityUnit: log.quantityUnit || 'bịch',
      campaignId: log.campaignId || '',
      recordExpense: logType === 'hired' ? Boolean(log.linkedTransactionId || log.recordExpense) : false,
      notes: log.notes || ''
    });
    setShowLogModal(true);
  };

  const handleSwitchLogType = (nextType: WorkerType) => {
    const matchingWorkers = nextType === 'family' ? familyWorkers : hiredWorkers;
    const firstActive = matchingWorkers.find((w) => w.status === 'active') || matchingWorkers[0];
    const rate =
      nextType === 'hired'
        ? firstActive?.dailyRate && firstActive.dailyRate > 0
          ? firstActive.dailyRate
          : Number(logForm.dailyRate) || 250000
        : 0;
    const days = Number(logForm.workdays) || 1;

    setLogForm((prev) => ({
      ...prev,
      workerType: nextType,
      workerId: editingLog && !prev.workerId ? '' : firstActive ? firstActive.id : '',
      customWorkerName:
        editingLog && prev.customWorkerName
          ? prev.customWorkerName
          : nextType === 'family' && !firstActive
            ? 'Tôi (Chủ trại)'
            : '',
      dailyRate: String(rate),
      totalCost: nextType === 'hired' ? (prev.isCustomCost ? prev.totalCost : String(Math.round(days * rate))) : '0',
      recordExpense: nextType === 'hired'
    }));
  };

  const handleSelectLogWorker = (workerId: string) => {
    const found = normalizedWorkers.find((w) => w.id === workerId);
    if (!found) {
      const prevWorker = normalizedWorkers.find((w) => w.id === logForm.workerId);
      setLogForm((prev) => ({
        ...prev,
        workerId: '',
        customWorkerName: prev.customWorkerName || prevWorker?.name || ''
      }));
      return;
    }
    const rate = found.workerType === 'hired' ? Number(found.dailyRate) || Number(logForm.dailyRate) || 250000 : 0;
    const days = Number(logForm.workdays) || 1;
    setLogForm((prev) => ({
      ...prev,
      workerId: found.id,
      customWorkerName: '',
      dailyRate: String(rate),
      totalCost:
        found.workerType === 'hired'
          ? prev.isCustomCost
            ? prev.totalCost
            : String(Math.round(days * rate))
          : '0'
    }));
  };

  const handleWorkdaysOrRateChange = (nextDaysStr: string, nextRateStr: string) => {
    const days = Number(nextDaysStr) || 0;
    const rate = Number(nextRateStr) || 0;
    setLogForm((prev) => ({
      ...prev,
      workdays: nextDaysStr,
      hours: days > 0 ? String(Math.round(days * 8 * 10) / 10) : prev.hours,
      dailyRate: nextRateStr,
      totalCost:
        prev.workerType === 'hired' && !prev.isCustomCost
          ? String(Math.max(0, Math.round(days * rate)))
          : prev.totalCost
    }));
  };

  const handleSubmitLog = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const selectedWorker = normalizedWorkers.find((w) => w.id === logForm.workerId);
    const workerName = selectedWorker ? selectedWorker.name : logForm.customWorkerName.trim();
    if (!workerName) {
      setFormError('Vui lòng chọn nhân sự hoặc nhập tên người làm.');
      return;
    }

    const workdays = Number(logForm.workdays);
    if (!Number.isFinite(workdays) || workdays <= 0 || workdays > 31) {
      setFormError('Số ngày công phải lớn hơn 0 và tối đa 31 công.');
      return;
    }

    if (!logForm.taskName.trim()) {
      setFormError('Vui lòng nhập công việc đã làm.');
      return;
    }

    const selectedCampaign = campaigns.find((c) => c.id === logForm.campaignId);
    const isHired = logForm.workerType === 'hired';
    const dailyRate = isHired ? Math.max(0, Number(logForm.dailyRate) || 0) : 0;
    const totalCost = isHired ? Math.max(0, Math.round(Number(logForm.totalCost) || 0)) : 0;

    setIsSubmitting(true);
    try {
      const payload = {
        workerId: selectedWorker ? selectedWorker.id : null,
        workerName,
        workerType: logForm.workerType,
        date: logForm.date,
        workdays,
        hours: logForm.hours ? Number(logForm.hours) : null,
        dailyRate,
        totalCost,
        taskName: logForm.taskName.trim(),
        quantityDone: logForm.quantityDone ? Number(logForm.quantityDone) : null,
        quantityUnit: logForm.quantityDone ? logForm.quantityUnit : null,
        campaignId: selectedCampaign ? selectedCampaign.id : null,
        campaignName: selectedCampaign ? selectedCampaign.name : null,
        recordExpense: isHired && logForm.recordExpense && totalCost > 0,
        notes: logForm.notes.trim() || null
      };

      if (editingLog) {
        await updateLaborLog({
          logId: editingLog.id,
          ...payload
        });
      } else {
        await addLaborLog(payload);
      }
      setEditingLog(null);
      setShowLogModal(false);
    } catch (err: any) {
      setFormError(err?.message || 'Không thể lưu chấm công. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Worker Modal helpers
  const openAddWorkerModal = (defaultType: WorkerType = 'hired') => {
    setFormError(null);
    setEditingWorker(null);
    setWorkerForm({
      name: '',
      role: defaultType === 'family' ? 'Chủ trại / Thành viên gia đình' : 'Nhân công thời vụ',
      workerType: defaultType,
      phone: '',
      dailyRate: defaultType === 'hired' ? '250000' : '0',
      salary: '0',
      notes: '',
      status: 'active'
    });
    setShowWorkerModal(true);
  };

  const openEditWorkerModal = (worker: Worker) => {
    setFormError(null);
    const wType = getWorkerType(worker);
    setEditingWorker(worker);
    setWorkerForm({
      name: worker.name || '',
      role: worker.role || '',
      workerType: wType,
      phone: worker.phone || '',
      dailyRate: String(worker.dailyRate ?? 0),
      salary: String(worker.salary ?? 0),
      notes: worker.notes || '',
      status: worker.status || 'active'
    });
    setShowWorkerModal(true);
  };

  const handleQuickAddSelf = async () => {
    setIsSubmitting(true);
    try {
      await addWorker({
        name: 'Tôi (Chủ trại)',
        role: 'Quản lý & trực tiếp làm trại',
        workerType: 'family',
        phone: '',
        dailyRate: 0,
        salary: 0,
        notes: 'Công chủ trại tự làm - tính vào định mức công nội bộ',
        status: 'active'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!workerForm.name.trim()) {
      setFormError('Vui lòng nhập họ và tên.');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        name: workerForm.name.trim(),
        role: workerForm.role.trim() || (workerForm.workerType === 'family' ? 'Thành viên gia đình' : 'Nhân công'),
        workerType: workerForm.workerType,
        phone: workerForm.phone.trim(),
        dailyRate: workerForm.workerType === 'hired' ? Math.max(0, Number(workerForm.dailyRate) || 0) : 0,
        salary: workerForm.workerType === 'hired' ? Math.max(0, Number(workerForm.salary) || 0) : 0,
        notes: workerForm.notes.trim(),
        status: workerForm.status
      };

      if (editingWorker) {
        await updateWorker(editingWorker.id, payload);
      } else {
        await addWorker(payload);
      }
      setShowWorkerModal(false);
    } catch (err: any) {
      setFormError(err?.message || 'Không thể lưu thông tin nhân sự.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDeleteLog = async () => {
    if (!deletingLog) return;
    setIsSubmitting(true);
    try {
      await deleteLaborLog({
        logId: deletingLog.id,
        linkedTransactionId: deletingLog.linkedTransactionId,
        alsoDeleteTransaction: alsoDeleteLinkedTx
      });
      setDeletingLog(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDeleteWorker = async () => {
    if (!deletingWorkerTarget) return;
    setIsSubmitting(true);
    try {
      await deleteWorker(deletingWorkerTarget.id);
      setDeletingWorkerTarget(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Estimator calculations
  const estimatedTotalDays = useMemo(() => {
    const bags = Math.max(0, Number(normConfig.estimatorBags) || 0);
    const ratePer1000 = Math.max(0, Number(normConfig.targetDaysPer1000Bags) || 0);
    return Math.round((bags / 1000) * ratePer1000 * 10) / 10;
  }, [normConfig.estimatorBags, normConfig.targetDaysPer1000Bags]);

  const estimatedHiredDays = useMemo(() => {
    return Math.round(estimatedTotalDays * (normConfig.estimatorHiredPercent / 100) * 10) / 10;
  }, [estimatedTotalDays, normConfig.estimatorHiredPercent]);

  const estimatedFamilyDays = useMemo(() => {
    return Math.max(0, Math.round((estimatedTotalDays - estimatedHiredDays) * 10) / 10);
  }, [estimatedTotalDays, estimatedHiredDays]);

  const estimatedHiredBudget = useMemo(() => {
    return Math.round(estimatedHiredDays * (Number(normConfig.referenceDailyRate) || 0));
  }, [estimatedHiredDays, normConfig.referenceDailyRate]);

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-slate-900">Nhân công & Định mức công</h2>
          <p className="text-slate-500 text-xs md:text-sm mt-0.5">
            Tách riêng công thuê ngoài (tính chi phí) và công tôi & gia đình (theo dõi nội bộ, tính định mức)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowLinkTxModal(true)}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs md:text-sm font-semibold hover:bg-slate-50 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
          >
            <Receipt className="w-4 h-4 text-rose-600" />
            <span>
              Lấy từ Thu Chi{unlinkedLaborExpensesCount > 0 ? ` (${unlinkedLaborExpensesCount})` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => openAddWorkerModal('hired')}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs md:text-sm font-semibold hover:bg-slate-50 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
          >
            <Users className="w-4 h-4 text-slate-600" />
            <span>Thêm nhân sự</span>
          </button>
          <button
            type="button"
            onClick={() => openLogModal('hired')}
            className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-emerald-600 text-white rounded-xl text-xs md:text-sm font-semibold hover:bg-emerald-700 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Chấm công</span>
          </button>
        </div>
      </div>

      {/* 4-column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1.5">
            <span>Công thuê ngoài</span>
            <UserCheck className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-lg md:text-2xl font-bold text-slate-900 tabular-nums">
            {formatWorkdays(summaryStats.hiredDays)} <span className="text-xs font-medium text-slate-500">công</span>
          </div>
          <p className="text-xs font-semibold text-rose-600 mt-1 tabular-nums">
            Chi phí: {formatCurrency(summaryStats.hiredCost)}
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1.5">
            <span>Công gia đình (Nội bộ)</span>
            <Home className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-lg md:text-2xl font-bold text-emerald-700 tabular-nums">
            {formatWorkdays(summaryStats.familyDays)} <span className="text-xs font-medium text-emerald-600">công</span>
          </div>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Chiếm {summaryStats.familyRatio}% tổng công · Không tính chi
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1.5">
            <span>Định mức thực tế</span>
            <Calculator className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-lg md:text-2xl font-bold text-slate-900 tabular-nums">
            {summaryStats.avgDaysPer1000Bags !== null
              ? summaryStats.avgDaysPer1000Bags.toFixed(1)
              : '—'}{' '}
            <span className="text-xs font-medium text-slate-500">công / 1.000 bịch</span>
          </div>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Mục tiêu: {normConfig.targetDaysPer1000Bags} công / 1.000 bịch
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1.5">
            <span>Công nhà quy đổi (Tham khảo)</span>
            <Sprout className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-lg md:text-2xl font-bold text-slate-900 tabular-nums">
            {formatCurrency(summaryStats.estimatedFamilySavedValue)}
          </div>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Theo {formatCurrency(normConfig.referenceDailyRate)}/công · Không vào sổ chi
          </p>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        <button
          type="button"
          onClick={() => setSubTab('logs')}
          className={cn(
            'flex items-center gap-2 px-4 py-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap min-h-[44px]',
            subTab === 'logs'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          )}
        >
          <ClipboardList className="w-4 h-4" />
          <span>Nhật ký chấm công ({laborLogs.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('norms')}
          className={cn(
            'flex items-center gap-2 px-4 py-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap min-h-[44px]',
            subTab === 'norms'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          )}
        >
          <Calculator className="w-4 h-4" />
          <span>Định mức công</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('workers')}
          className={cn(
            'flex items-center gap-2 px-4 py-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap min-h-[44px]',
            subTab === 'workers'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          )}
        >
          <Users className="w-4 h-4" />
          <span>Danh sách nhân sự ({normalizedWorkers.length})</span>
        </button>
      </div>

      {/* SUB-TAB 1: NHẬT KÝ CHẤM CÔNG */}
      {subTab === 'logs' && (
        <div className="space-y-4">
          {/* Quick action bar & filters */}
          <div className="bg-white p-3.5 md:p-4 rounded-2xl border border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-slate-100 p-1">
                {(
                  [
                    { id: 'all', label: 'Tất cả' },
                    { id: 'hired', label: 'Công thuê ngoài' },
                    { id: 'family', label: 'Công gia đình' }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTypeFilter(opt.id)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-[36px]',
                      typeFilter === opt.id
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <select
                value={campaignFilter}
                onChange={(e) => setCampaignFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 bg-white min-h-[40px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="all">Tất cả chiến dịch</option>
                <option value="unassigned">Công chung (Chưa gắn đợt)</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm tên, công việc..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs md:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 min-h-[40px]"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openLogModal('family')}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold hover:bg-emerald-100 transition-colors min-h-[40px] whitespace-nowrap"
                >
                  <Home className="w-3.5 h-3.5" />
                  <span>+ Công nhà</span>
                </button>
                <button
                  type="button"
                  onClick={() => openLogModal('hired')}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100 transition-colors min-h-[40px] whitespace-nowrap"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>+ Thuê ngoài</span>
                </button>
              </div>
            </div>
          </div>

          {/* Logs List */}
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            {filteredLogs.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-3">
                <p className="text-sm font-medium text-slate-600">
                  Chưa có bản ghi chấm công nào phù hợp.
                </p>
                <p className="text-xs text-slate-400">
                  Ghi lại công thuê ngoài để tự động hạch toán vào Chi phí, hoặc ghi công gia đình để theo dõi định mức công.
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openLogModal('hired')}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 min-h-[40px]"
                  >
                    Chấm công thuê ngoài
                  </button>
                  <button
                    type="button"
                    onClick={() => openLogModal('family')}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 min-h-[40px]"
                  >
                    Chấm công gia đình
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredLogs.map((log) => {
                  const d = toDateObj(log.date);
                  const isFamily = log.workerType === 'family';
                  const hasQty = Boolean(log.quantityDone && Number(log.quantityDone) > 0);
                  const ratePerDay =
                    hasQty && Number(log.workdays) > 0
                      ? Math.round(Number(log.quantityDone) / Number(log.workdays))
                      : null;

                  return (
                    <div
                      key={log.id}
                      className="p-3.5 md:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm md:text-base text-slate-900">
                            {log.workerName}
                          </span>
                          <span
                            className={cn(
                              'text-[11px] font-semibold',
                              isFamily ? 'text-emerald-700' : 'text-rose-700'
                            )}
                          >
                            {isFamily ? 'Gia đình (Nội bộ)' : 'Thuê ngoài'}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="text-xs font-semibold text-slate-800">{log.taskName}</span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                          <span className="tabular-nums">
                            {format(d, 'dd/MM/yyyy', { locale: vi })} ({formatLunarShort(d)})
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-semibold text-slate-700 tabular-nums">
                            {formatWorkdays(Number(log.workdays))} công
                            {log.hours ? ` (${log.hours} giờ)` : ''}
                          </span>
                          {hasQty && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="font-medium text-indigo-700 tabular-nums">
                                {Number(log.quantityDone).toLocaleString()} {log.quantityUnit || 'bịch'}
                                {ratePerDay ? ` (~${ratePerDay.toLocaleString()} ${log.quantityUnit || 'bịch'}/công)` : ''}
                              </span>
                            </>
                          )}
                          {log.campaignName && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="text-emerald-700 font-medium">{log.campaignName}</span>
                            </>
                          )}
                        </div>

                        {log.notes && (
                          <p className="text-xs text-slate-500 italic line-clamp-1">{log.notes}</p>
                        )}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                        <div className="text-left sm:text-right">
                          {isFamily ? (
                            <>
                              <div className="text-sm font-bold text-emerald-700 tabular-nums">
                                0đ (Nội bộ)
                              </div>
                              <div className="text-[11px] text-slate-400">
                                Không tính vào chi phí
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="text-sm md:text-base font-bold text-rose-600 tabular-nums">
                                {formatCurrency(Number(log.totalCost) || 0)}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center sm:justify-end gap-1">
                                {log.linkedTransactionId ? (
                                  <button
                                    type="button"
                                    onClick={() => onNavigateTab?.('transactions')}
                                    className="text-emerald-700 hover:underline inline-flex items-center gap-0.5 font-medium"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    Đã ghi Sổ Thu Chi
                                  </button>
                                ) : (
                                  <span>Chưa ghi vào Sổ Thu Chi</span>
                                )}
                              </div>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditLogModal(log)}
                            className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center"
                            title="Chỉnh sửa bản ghi chấm công"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAlsoDeleteLinkedTx(Boolean(log.linkedTransactionId));
                              setDeletingLog(log);
                            }}
                            className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center"
                            title="Xóa bản ghi chấm công"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: ĐỊNH MỨC CÔNG */}
      {subTab === 'norms' && (
        <div className="space-y-4 md:space-y-6">
          {/* Standard Config & Estimator */}
          <div className="bg-white p-4 md:p-5 rounded-2xl border border-slate-200/80 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-emerald-600" />
                  Định mức chuẩn & Dự tính công cho đợt mới
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Điều chỉnh định mức mục tiêu để so sánh hiệu quả các đợt nấm và ước tính số công trước khi vào phôi
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Định mức mục tiêu (công / 1.000 bịch)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.1"
                  value={normConfig.targetDaysPer1000Bags}
                  onChange={(e) =>
                    setNormConfig((prev) => ({
                      ...prev,
                      targetDaysPer1000Bags: Math.max(0.5, Number(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Đơn giá tham khảo (đ / công)
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={normConfig.referenceDailyRate}
                  onChange={(e) =>
                    setNormConfig((prev) => ({
                      ...prev,
                      referenceDailyRate: Math.max(0, Number(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Dự tính quy mô đợt tới (bịch phôi)
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={normConfig.estimatorBags}
                  onChange={(e) =>
                    setNormConfig((prev) => ({
                      ...prev,
                      estimatorBags: Math.max(0, Number(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Tỷ lệ thuê ngoài dự kiến ({normConfig.estimatorHiredPercent}%)
                </label>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={normConfig.estimatorHiredPercent}
                  onChange={(e) =>
                    setNormConfig((prev) => ({
                      ...prev,
                      estimatorHiredPercent: Number(e.target.value)
                    }))
                  }
                  className="w-full accent-emerald-600 mt-3"
                />
              </div>
            </div>

            <div className="bg-slate-50 rounded-xl p-3.5 grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-slate-500 block">Tổng công dự kiến</span>
                <span className="text-base font-bold text-slate-900 tabular-nums">
                  {formatWorkdays(estimatedTotalDays)} công
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Công gia đình đảm nhận</span>
                <span className="text-base font-bold text-emerald-700 tabular-nums">
                  {formatWorkdays(estimatedFamilyDays)} công
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Công thuê ngoài dự kiến</span>
                <span className="text-base font-bold text-rose-600 tabular-nums">
                  {formatWorkdays(estimatedHiredDays)} công
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Dự trù chi phí nhân công</span>
                <span className="text-base font-bold text-slate-900 tabular-nums">
                  {formatCurrency(estimatedHiredBudget)}
                </span>
              </div>
            </div>
          </div>

          {/* Per-Campaign Norms */}
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Định mức công theo Chiến dịch / Đợt nấm</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tổng hợp số công thuê ngoài, công nhà và định mức thực tế trên 1.000 bịch phôi / 100 kg nấm
                </p>
              </div>
            </div>

            {campaignNorms.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Chưa có chiến dịch nào có số bịch phôi hoặc nhật ký chấm công.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[720px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-100 text-[11px] font-bold text-slate-500 uppercase">
                      <th className="py-3 px-4">Chiến dịch / Đợt nấm</th>
                      <th className="py-3 px-3 text-right">Quy mô</th>
                      <th className="py-3 px-3 text-right">Thuê ngoài</th>
                      <th className="py-3 px-3 text-right">Gia đình</th>
                      <th className="py-3 px-3 text-right">Tổng công</th>
                      <th className="py-3 px-3 text-right">Định mức / 1.000 bịch</th>
                      <th className="py-3 px-3 text-right">Định mức / 100kg</th>
                      <th className="py-3 px-4 text-right">Chi thuê / bịch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs md:text-sm">
                    {campaignNorms.map((row) => {
                      const isOverNorm =
                        row.daysPer1000Bags !== null &&
                        row.daysPer1000Bags > normConfig.targetDaysPer1000Bags;

                      return (
                        <tr key={row.campaign.id} className="hover:bg-slate-50/60">
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">{row.campaign.name}</div>
                            <div className="text-[11px] text-slate-500">
                              {row.campaign.variety || 'Nấm'} · {row.logsCount} lượt chấm công
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums text-slate-700">
                            <div>{row.bags > 0 ? `${row.bags.toLocaleString()} bịch` : '—'}</div>
                            {row.actualYield > 0 && (
                              <div className="text-[11px] text-emerald-700">{row.actualYield} kg</div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">
                            <div className="font-semibold text-rose-600">{formatWorkdays(row.hiredDays)} công</div>
                            <div className="text-[11px] text-slate-500">{formatCurrency(row.hiredCost)}</div>
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">
                            <div className="font-semibold text-emerald-700">{formatWorkdays(row.familyDays)} công</div>
                            <div className="text-[11px] text-slate-400">{row.familyRatio}% nội bộ</div>
                          </td>
                          <td className="py-3 px-3 text-right font-bold text-slate-900 tabular-nums">
                            {formatWorkdays(row.totalDays)} công
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">
                            {row.daysPer1000Bags !== null ? (
                              <span
                                className={cn(
                                  'font-bold',
                                  isOverNorm ? 'text-amber-700' : 'text-emerald-700'
                                )}
                              >
                                {row.daysPer1000Bags.toFixed(1)} công
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums text-slate-700">
                            {row.daysPer100Kg !== null ? `${row.daysPer100Kg.toFixed(1)} công` : '—'}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums font-medium text-slate-700">
                            {row.hiredCostPerBag !== null ? `${formatCurrency(row.hiredCostPerBag)}/bịch` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Per-Task Productivity Norms */}
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="p-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">Năng suất & Định mức theo từng công đoạn</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tự động tính từ sản lượng thực tế bạn nhập khi chấm công (VD: số bịch/công, kg nấm thu hái/công)
              </p>
            </div>

            {taskNorms.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Chưa có dữ liệu chấm công để tính năng suất từng công đoạn.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {taskNorms.map((t, idx) => {
                  const qtyPerDay =
                    t.totalQuantity > 0 && t.totalDays > 0 ? t.totalQuantity / t.totalDays : null;
                  const daysPer1000Units =
                    t.totalQuantity > 0 && t.unit === 'bịch'
                      ? (t.totalDays / t.totalQuantity) * 1000
                      : null;

                  return (
                    <div
                      key={`${t.taskName}-${idx}`}
                      className="p-3.5 md:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-bold text-sm text-slate-900">{t.taskName}</div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {t.logsCount} lượt · Thuê {formatWorkdays(t.hiredDays)} công · Gia đình{' '}
                          {formatWorkdays(t.familyDays)} công
                          {t.hiredCost > 0 ? ` · Chi thuê ${formatCurrency(t.hiredCost)}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-4 text-xs sm:text-right tabular-nums">
                        {t.totalQuantity > 0 ? (
                          <>
                            <div>
                              <span className="text-slate-400 block">Tổng khối lượng</span>
                              <span className="font-semibold text-slate-800">
                                {t.totalQuantity.toLocaleString()} {t.unit}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400 block">Năng suất TB</span>
                              <span className="font-bold text-indigo-700">
                                {qtyPerDay !== null ? `${Math.round(qtyPerDay).toLocaleString()} ${t.unit}/công` : '—'}
                              </span>
                            </div>
                            {daysPer1000Units !== null && (
                              <div>
                                <span className="text-slate-400 block">Định mức</span>
                                <span className="font-bold text-emerald-700">
                                  {daysPer1000Units.toFixed(1)} công / 1.000 bịch
                                </span>
                              </div>
                            )}
                          </>
                        ) : (
                          <div>
                            <span className="text-slate-400 block">Tổng công</span>
                            <span className="font-bold text-slate-800">{formatWorkdays(t.totalDays)} công</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: DANH SÁCH NHÂN SỰ (TÁCH 2 NHÓM RÕ RÀNG) */}
      {subTab === 'workers' && (
        <div className="space-y-6">
          {/* Group 1: Gia đình (Tôi & Người nhà) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 md:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Home className="w-4 h-4 text-emerald-600" />
                  Tôi & Gia đình (Theo dõi nội bộ — Không tính chi phí)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chấm công cho bản thân và người nhà để tính đúng tổng công lao động & định mức mỗi đợt nấm
                </p>
              </div>
              <div className="flex items-center gap-2">
                {familyWorkers.length === 0 && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleQuickAddSelf}
                    className="px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold hover:bg-emerald-100 min-h-[40px] whitespace-nowrap"
                  >
                    + Thêm nhanh "Tôi (Chủ trại)"
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openAddWorkerModal('family')}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 min-h-[40px] whitespace-nowrap"
                >
                  + Thêm người nhà
                </button>
              </div>
            </div>

            {familyWorkers.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Chưa có thành viên gia đình nào. Nhấn "+ Thêm nhanh Tôi (Chủ trại)" để bắt đầu theo dõi công tự làm.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {familyWorkers.map((worker) => {
                  const totals = workerTotals[worker.id] || workerTotals[`name:${worker.name}`] || { days: 0, logsCount: 0 };
                  return (
                    <div
                      key={worker.id}
                      className="p-4 rounded-xl border border-emerald-100 bg-emerald-50/30 flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-slate-900 truncate">{worker.name}</div>
                          <div className="text-xs text-emerald-700 font-medium truncate">{worker.role}</div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditWorkerModal(worker)}
                            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-white"
                            title="Sửa"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingWorkerTarget(worker)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-white"
                            title="Xóa"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-2 border-t border-emerald-100/80 tabular-nums">
                        <span className="text-slate-600">
                          Đã ghi: <strong className="text-emerald-800">{formatWorkdays(totals.days)} công</strong>
                        </span>
                        <span className="text-slate-500">
                          {worker.status === 'active' ? 'Đang tham gia' : 'Tạm nghỉ'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Group 2: Công nhân thuê ngoài */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 md:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-rose-600" />
                  Nhân công thuê ngoài (Tính vào chi phí trang trại)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Lưu đơn giá công ngày để khi chấm công tự tính tiền và đẩy sang Sổ Thu Chi
                </p>
              </div>
              <button
                type="button"
                onClick={() => openAddWorkerModal('hired')}
                className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 min-h-[40px] whitespace-nowrap self-start sm:self-auto"
              >
                + Thêm công thuê ngoài
              </button>
            </div>

            {hiredWorkers.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Chưa có nhân công thuê ngoài nào.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {hiredWorkers.map((worker) => {
                  const totals = workerTotals[worker.id] || workerTotals[`name:${worker.name}`] || { days: 0, cost: 0 };
                  return (
                    <div
                      key={worker.id}
                      className="p-4 rounded-xl border border-slate-200/80 bg-white flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-slate-900 truncate">{worker.name}</div>
                          <div className="text-xs text-slate-600 truncate">{worker.role}</div>
                          {worker.phone && (
                            <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                              <Phone className="w-3 h-3" />
                              {worker.phone}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditWorkerModal(worker)}
                            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
                            title="Sửa"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingWorkerTarget(worker)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                            title="Xóa"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1 text-xs pt-2 border-t border-slate-100 tabular-nums">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Đơn giá công:</span>
                          <span className="font-semibold text-slate-800">
                            {worker.dailyRate > 0 ? `${formatCurrency(worker.dailyRate)}/công` : 'Nhập theo buổi'}
                          </span>
                        </div>
                        {Number(worker.salary) > 0 && (
                          <div className="flex justify-between">
                            <span className="text-slate-500">Lương tháng:</span>
                            <span className="font-medium text-slate-700">{formatCurrency(worker.salary)}</span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-slate-500">Tổng công đã ghi:</span>
                          <span className="font-bold text-rose-600">
                            {formatWorkdays(totals.days)} công · {formatCurrency(totals.cost)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: CHẤM CÔNG */}
      {showLogModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-lg p-5 sm:p-6 shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900">
                {editingLog ? 'Chỉnh sửa bản ghi chấm công' : 'Chấm công & Ghi định mức'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditingLog(null);
                  setShowLogModal(false);
                }}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-700 min-w-[40px] min-h-[40px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitLog} className="space-y-4">
              {/* Type Switcher */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => handleSwitchLogType('hired')}
                  className={cn(
                    'py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors',
                    logForm.workerType === 'hired'
                      ? 'bg-white text-rose-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  <UserCheck className="w-4 h-4" />
                  <span>Công thuê ngoài</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchLogType('family')}
                  className={cn(
                    'py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors',
                    logForm.workerType === 'family'
                      ? 'bg-white text-emerald-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  <Home className="w-4 h-4" />
                  <span>Tôi & Gia đình</span>
                </button>
              </div>

              {logForm.workerType === 'family' ? (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  Công của tôi & gia đình chỉ theo dõi nội bộ và tính định mức công — <strong>không cộng vào chi phí</strong> trong Sổ Thu Chi.
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  Công thuê ngoài có thể tự động tạo một khoản chi <strong>"Nhân công"</strong> trong Sổ Thu Chi và gắn vào chiến dịch đã chọn.
                </div>
              )}

              {/* Worker Select or Custom Name */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">Người thực hiện *</label>
                {(logForm.workerType === 'family' ? familyWorkers : hiredWorkers).length > 0 && (
                  <select
                    value={logForm.workerId}
                    onChange={(e) => handleSelectLogWorker(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium bg-white min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="">-- Nhập tên khác --</option>
                    {(logForm.workerType === 'family' ? familyWorkers : hiredWorkers).map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                        {w.workerType === 'hired' && w.dailyRate > 0 ? ` (${formatCurrency(w.dailyRate)}/công)` : ''}
                      </option>
                    ))}
                  </select>
                )}

                {!logForm.workerId && (
                  <input
                    type="text"
                    required
                    value={logForm.customWorkerName}
                    onChange={(e) => setLogForm({ ...logForm, customWorkerName: e.target.value })}
                    placeholder={
                      logForm.workerType === 'family' ? 'VD: Tôi (Chủ trại), Vợ, Bố...' : 'VD: Anh Tám, Chị Lan...'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                )}
              </div>

              {/* Date & Campaign */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Ngày làm *</label>
                  <input
                    type="date"
                    required
                    value={logForm.date}
                    onChange={(e) => setLogForm({ ...logForm, date: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  {logForm.date && (
                    <p className="text-[11px] font-semibold text-amber-700 mt-1">
                      Âm lịch: {formatLunarFull(parseLocalInputDate(logForm.date))}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Gắn vào Chiến dịch / Đợt nấm</label>
                  <select
                    value={logForm.campaignId}
                    onChange={(e) => setLogForm({ ...logForm, campaignId: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="">Không gắn chiến dịch</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Task */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Công việc thực hiện *</label>
                <input
                  type="text"
                  required
                  value={logForm.taskName}
                  onChange={(e) => setLogForm({ ...logForm, taskName: e.target.value })}
                  placeholder="VD: Đóng bịch phôi, Cấy meo, Rạch bịch..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {COMMON_TASKS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setLogForm({ ...logForm, taskName: t })}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors',
                        logForm.taskName === t
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      )}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Workdays, Hours & Output */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Số công *</label>
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    max="31"
                    required
                    value={logForm.workdays}
                    onChange={(e) => handleWorkdaysOrRateChange(e.target.value, logForm.dailyRate)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Số giờ</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={logForm.hours}
                    onChange={(e) => setLogForm({ ...logForm, hours: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Khối lượng xong</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={logForm.quantityDone}
                    onChange={(e) => setLogForm({ ...logForm, quantityDone: e.target.value })}
                    placeholder="VD: 1200"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Đơn vị</label>
                  <select
                    value={logForm.quantityUnit}
                    onChange={(e) => setLogForm({ ...logForm, quantityUnit: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {QUANTITY_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Hired Cost Section */}
              {logForm.workerType === 'hired' && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Đơn giá / công (VNĐ)</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={logForm.dailyRate}
                        onChange={(e) => handleWorkdaysOrRateChange(logForm.workdays, e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums bg-white min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Thành tiền trả công (VNĐ)</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={logForm.totalCost}
                        onChange={(e) =>
                          setLogForm({ ...logForm, totalCost: e.target.value, isCustomCost: true })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold text-rose-700 tabular-nums bg-white min-h-[44px]"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={logForm.recordExpense}
                      onChange={(e) => setLogForm({ ...logForm, recordExpense: e.target.checked })}
                      className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>
                      {editingLog?.linkedTransactionId
                        ? 'Đồng bộ với khoản chi đang gắn trong Sổ Thu Chi (tắt nếu muốn gỡ liên kết)'
                        : 'Tự động ghi vào Chi phí (Sổ Thu Chi · Hạng mục Nhân công)'}
                    </span>
                  </label>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Ghi chú thêm</label>
                <input
                  type="text"
                  value={logForm.notes}
                  onChange={(e) => setLogForm({ ...logForm, notes: e.target.value })}
                  placeholder="VD: Làm tăng ca tối, trời mưa..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {formError && (
                <p className="text-xs font-semibold text-rose-600 bg-rose-50 p-2.5 rounded-xl border border-rose-200">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingLog(null);
                    setShowLogModal(false);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 min-h-[44px]"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 min-h-[44px]"
                >
                  {isSubmitting ? 'Đang lưu...' : editingLog ? 'Cập nhật chấm công' : 'Lưu chấm công'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: THÊM / SỬA NHÂN SỰ */}
      {showWorkerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-md p-5 sm:p-6 shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900">
                {editingWorker ? 'Chỉnh sửa nhân sự' : 'Thêm nhân sự mới'}
              </h3>
              <button
                type="button"
                onClick={() => setShowWorkerModal(false)}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-700 min-w-[40px] min-h-[40px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitWorker} className="space-y-4">
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setWorkerForm((prev) => ({ ...prev, workerType: 'hired' }))}
                  className={cn(
                    'py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5',
                    workerForm.workerType === 'hired'
                      ? 'bg-white text-rose-700 shadow-2xs'
                      : 'text-slate-600'
                  )}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Thuê ngoài</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWorkerForm((prev) => ({ ...prev, workerType: 'family', dailyRate: '0', salary: '0' }))}
                  className={cn(
                    'py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5',
                    workerForm.workerType === 'family'
                      ? 'bg-white text-emerald-700 shadow-2xs'
                      : 'text-slate-600'
                  )}
                >
                  <Home className="w-3.5 h-3.5" />
                  <span>Tôi & Gia đình</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Họ và tên *</label>
                <input
                  type="text"
                  required
                  value={workerForm.name}
                  onChange={(e) => setWorkerForm({ ...workerForm, name: e.target.value })}
                  placeholder={workerForm.workerType === 'family' ? 'VD: Tôi (Chủ trại)' : 'VD: Anh Bảy'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Vai trò / Công việc chính</label>
                <input
                  type="text"
                  value={workerForm.role}
                  onChange={(e) => setWorkerForm({ ...workerForm, role: e.target.value })}
                  placeholder="VD: Đóng bịch, Cấy meo, Thu hái..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {workerForm.workerType === 'hired' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Đơn giá / công (VNĐ)</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={workerForm.dailyRate}
                        onChange={(e) => setWorkerForm({ ...workerForm, dailyRate: e.target.value })}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Lương cố định (nếu có)</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={workerForm.salary}
                        onChange={(e) => setWorkerForm({ ...workerForm, salary: e.target.value })}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums min-h-[44px]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Số điện thoại</label>
                    <input
                      type="tel"
                      value={workerForm.phone}
                      onChange={(e) => setWorkerForm({ ...workerForm, phone: e.target.value })}
                      placeholder="VD: 0912345678"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px]"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Trạng thái</label>
                <select
                  value={workerForm.status}
                  onChange={(e) => setWorkerForm({ ...workerForm, status: e.target.value as 'active' | 'inactive' })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white min-h-[44px]"
                >
                  <option value="active">Đang làm việc</option>
                  <option value="inactive">Tạm nghỉ</option>
                </select>
              </div>

              {formError && (
                <p className="text-xs font-semibold text-rose-600 bg-rose-50 p-2.5 rounded-xl border border-rose-200">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowWorkerModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 min-h-[44px]"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 min-h-[44px]"
                >
                  {isSubmitting ? 'Đang lưu...' : editingWorker ? 'Cập nhật' : 'Thêm nhân sự'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: XÁC NHẬN XÓA CHẤM CÔNG */}
      {deletingLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Xác nhận xóa bản ghi chấm công</h3>
            <p className="text-xs sm:text-sm text-slate-600">
              Bạn muốn xóa bản ghi <strong>{deletingLog.workerName}</strong> ({formatWorkdays(Number(deletingLog.workdays))} công · {deletingLog.taskName})?
            </p>
            {deletingLog.linkedTransactionId && (
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alsoDeleteLinkedTx}
                  onChange={(e) => setAlsoDeleteLinkedTx(e.target.checked)}
                  className="w-4 h-4 rounded border-rose-300 text-rose-600"
                />
                <span>Xóa luôn khoản chi liên kết ({formatCurrency(Number(deletingLog.totalCost) || 0)}) trong Sổ Thu Chi</span>
              </label>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletingLog(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold min-h-[40px]"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirmDeleteLog}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs sm:text-sm font-bold hover:bg-rose-700 min-h-[40px]"
              >
                {isSubmitting ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: XÁC NHẬN XÓA NHÂN SỰ */}
      {deletingWorkerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Xác nhận xóa nhân sự</h3>
            <p className="text-xs sm:text-sm text-slate-600">
              Bạn có chắc chắn muốn xóa <strong>{deletingWorkerTarget.name}</strong> khỏi danh sách? Nhật ký chấm công trước đây vẫn được giữ lại.
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletingWorkerTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold min-h-[40px]"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirmDeleteWorker}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs sm:text-sm font-bold hover:bg-rose-700 min-h-[40px]"
              >
                {isSubmitting ? 'Đang xóa...' : 'Xóa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: GÁN KHOẢN CHI TỪ THU CHI VÀO NHÂN CÔNG */}
      <LinkTransactionToLaborModal
        isOpen={showLinkTxModal}
        onClose={() => setShowLinkTxModal(false)}
        transactions={transactions}
        workers={workers}
        laborLogs={laborLogs}
      />
    </div>
  );
};
