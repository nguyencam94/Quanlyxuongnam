import React, { useState, useMemo } from 'react';
import {
  Plus,
  Calendar,
  Trash2,
  Edit2,
  CheckCircle2,
  Clock,
  Search,
  ArrowUpRight,
  TrendingDown,
  Wallet,
  Receipt,
  Layers,
  X,
  Check,
  ChevronDown,
  ChevronUp,
  Sprout,
  Link2,
  Unlink,
  MapPin,
  Tag,
  CheckSquare,
  Square,
  AlertCircle,
  GitMerge,
  Split,
  Scissors
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { format } from 'date-fns';
import { cn, formatCurrency } from '../lib/utils';
import { Campaign, BudgetItem, Transaction } from '../types';
import {
  addTransaction,
  updateCampaign,
  addCampaign,
  assignTransactionsToCampaign,
  unmergeExpenseTransaction,
  revertExpenseDeduction
} from '../services/firestore';
import { MergeExpensesModal } from './MergeExpensesModal';
import { DeductExpenseModal } from './DeductExpenseModal';

interface CampaignBudgetManagerProps {
  campaigns: Campaign[];
  transactions: Transaction[];
}

export const CAMPAIGN_BUDGET_CATEGORIES = [
  { id: 'packaging', label: 'Túi bóng & Bao bì', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  { id: 'labor', label: 'Nhân công', color: 'bg-orange-50 text-orange-700 border-orange-200' },
  { id: 'material', label: 'Nguyên vật liệu & Giá thể', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  { id: 'seed', label: 'Phôi giống & Meo nấm', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { id: 'equipment', label: 'Thiết bị & Điện nước', color: 'bg-purple-50 text-purple-700 border-purple-200' },
  { id: 'transport', label: 'Vận chuyển & Giao hàng', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  { id: 'other', label: 'Chi phí khác', color: 'bg-slate-50 text-slate-700 border-slate-200' },
];

const QUICK_ITEM_PRESETS = [
  { title: 'Mua túi bóng đóng nấm', category: 'Túi bóng & Bao bì' },
  { title: 'Tiền nhân công đóng bịch / thu hái', category: 'Nhân công' },
  { title: 'Nguyên vật liệu (mùn cưa, cám, vôi)', category: 'Nguyên vật liệu & Giá thể' },
  { title: 'Nhập phôi giống nấm', category: 'Phôi giống & Meo nấm' },
  { title: 'Tiền điện, nước tưới nhà nấm', category: 'Thiết bị & Điện nước' },
];

const statusLabelMap: Record<string, { label: string; badgeClass: string }> = {
  active: { label: 'Đang vào nấm', badgeClass: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
  planned: { label: 'Lên kế hoạch', badgeClass: 'bg-blue-100 text-blue-700 border-blue-200' },
  completed: { label: 'Đã kết thúc', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
  paused: { label: 'Tạm ngưng', badgeClass: 'bg-amber-100 text-amber-700 border-amber-200' },
};

const parseDateSafe = (val: any): Date | null => {
  if (!val) return null;
  if (val.toDate && typeof val.toDate === 'function') return val.toDate();
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
};

export const CampaignBudgetManager: React.FC<CampaignBudgetManagerProps> = ({
  campaigns,
  transactions
}) => {
  const [selectedCampaignFilter, setSelectedCampaignFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'has_actual' | 'overbudget'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedCampaignIds, setExpandedCampaignIds] = useState<Record<string, boolean>>({});

  // Add/Edit Estimated Budget Item Modal
  const [showAddBudgetModal, setShowAddBudgetModal] = useState<boolean>(false);
  const [selectedCampaignForBudget, setSelectedCampaignForBudget] = useState<string>('');
  const [isCreatingNewCampaign, setIsCreatingNewCampaign] = useState<boolean>(false);
  const [newCampaignForm, setNewCampaignForm] = useState({
    name: '',
    variety: 'Nấm Bào ngư xám',
    location: 'Nhà nấm số 1',
  });
  const [editingItem, setEditingItem] = useState<{ campaignId: string; item: BudgetItem } | null>(null);
  const [budgetFormData, setBudgetFormData] = useState({
    title: '',
    amount: 0,
    category: CAMPAIGN_BUDGET_CATEGORIES[0].label,
    notes: '',
  });
  const [isSavingBudget, setIsSavingBudget] = useState(false);

  // Confirm Payment Modal (Dự toán -> Chi thực tế)
  const [payingItem, setPayingItem] = useState<{ campaign: Campaign; item: BudgetItem } | null>(null);
  const [payFormData, setPayFormData] = useState({
    amount: 0,
    date: format(new Date(), 'yyyy-MM-dd'),
    notes: ''
  });
  const [isPaying, setIsPaying] = useState(false);

  // Assign Existing Expense Transactions Modal ("Gán khoản đã chi")
  const [showAssignModal, setShowAssignModal] = useState<boolean>(false);
  const [assignTargetCampaignId, setAssignTargetCampaignId] = useState<string>('');
  const [assignScope, setAssignScope] = useState<'unassigned' | 'all'>('unassigned');
  const [assignSearch, setAssignSearch] = useState<string>('');
  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [isAssigning, setIsAssigning] = useState(false);
  const [unlinkingTxId, setUnlinkingTxId] = useState<string | null>(null);

  // Merge & Unmerge Expenses state
  const [mergeTargetCampaignId, setMergeTargetCampaignId] = useState<string | null>(null);
  const [expandedMergedTxIds, setExpandedMergedTxIds] = useState<Record<string, boolean>>({});
  const [confirmUnmergeTxId, setConfirmUnmergeTxId] = useState<string | null>(null);
  const [unmergingTxId, setUnmergingTxId] = useState<string | null>(null);

  // Deduct / Revert Expense Deduction state
  const [deductTargetCampaignId, setDeductTargetCampaignId] = useState<string | null>(null);
  const [expandedDeductionTxIds, setExpandedDeductionTxIds] = useState<Record<string, boolean>>({});
  const [confirmRevertChildId, setConfirmRevertChildId] = useState<string | null>(null);
  const [revertingChildId, setRevertingChildId] = useState<string | null>(null);

  const toggleExpandCampaign = (campaignId: string) => {
    setExpandedCampaignIds(prev => ({
      ...prev,
      [campaignId]: prev[campaignId] === undefined ? false : !prev[campaignId]
    }));
  };

  // All expense transactions in the ledger
  const allExpenseTransactions = useMemo(() => {
    return transactions.filter(t => t.type === 'expense');
  }, [transactions]);

  // Expense transactions NOT assigned to any valid campaign
  const unassignedExpenseTransactions = useMemo(() => {
    const campaignIdSet = new Set(campaigns.map(c => c.id));
    return allExpenseTransactions.filter(t => !t.campaignId || !campaignIdSet.has(t.campaignId));
  }, [allExpenseTransactions, campaigns]);

  const unassignedTotalAmount = useMemo(() => {
    return unassignedExpenseTransactions.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [unassignedExpenseTransactions]);

  // Calculate budget & actual expenses for a single campaign
  const getCampaignStats = (campaign: Campaign) => {
    const items = campaign.budgetItems || [];
    const totalEstimated = items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

    // Every real expense transaction assigned/linked to this campaign
    const campaignExpenses = allExpenseTransactions.filter(t => t.campaignId === campaign.id);
    const linkedTxAmount = campaignExpenses.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

    // Budget items marked paid without a matching linked transaction (prevent double-counting)
    const directPaidBudgetAmount = items
      .filter(i => i.isPaid && !campaignExpenses.some(t => t.budgetItemId === i.id))
      .reduce((sum, i) => sum + (Number(i.actualAmount || i.amount) || 0), 0);

    const totalActual = linkedTxAmount + directPaidBudgetAmount;
    const remaining = totalEstimated - totalActual;
    const percent = totalEstimated > 0 ? Math.min(Math.round((totalActual / totalEstimated) * 100), 999) : 0;

    // Split actual expenses between directly assigned vs disbursed from budget
    const directAssignedExpenses = campaignExpenses.filter(
      t => !t.budgetItemId || !items.some(i => i.id === t.budgetItemId)
    );

    return {
      totalEstimated,
      totalActual,
      remaining,
      percent,
      itemCount: items.length,
      paidBudgetCount: items.filter(i => i.isPaid).length,
      campaignExpenses,
      directAssignedCount: directAssignedExpenses.length,
      directAssignedAmount: directAssignedExpenses.reduce((s, t) => s + (Number(t.amount) || 0), 0),
      isOver: totalEstimated > 0 && totalActual > totalEstimated
    };
  };

  // Overall summary stats across all campaigns
  const overallStats = useMemo(() => {
    return campaigns.reduce((acc, c) => {
      const stats = getCampaignStats(c);
      return {
        totalEstimated: acc.totalEstimated + stats.totalEstimated,
        totalActual: acc.totalActual + stats.totalActual,
        campaignsWithActivity: acc.campaignsWithActivity + (stats.itemCount > 0 || stats.campaignExpenses.length > 0 ? 1 : 0),
        totalItems: acc.totalItems + stats.itemCount,
        totalPaidItems: acc.totalPaidItems + stats.paidBudgetCount,
        totalAssignedTx: acc.totalAssignedTx + stats.campaignExpenses.length
      };
    }, {
      totalEstimated: 0,
      totalActual: 0,
      campaignsWithActivity: 0,
      totalItems: 0,
      totalPaidItems: 0,
      totalAssignedTx: 0
    });
  }, [campaigns, allExpenseTransactions]);

  const overallRemaining = overallStats.totalEstimated - overallStats.totalActual;

  // Filter displayed campaigns
  const filteredCampaigns = useMemo(() => {
    return campaigns.filter(c => {
      if (selectedCampaignFilter !== 'all' && c.id !== selectedCampaignFilter) {
        return false;
      }

      const items = c.budgetItems || [];
      const stats = getCampaignStats(c);

      if (statusFilter === 'unpaid') {
        if (!items.some(i => !i.isPaid)) return false;
      } else if (statusFilter === 'has_actual') {
        if (stats.campaignExpenses.length === 0) return false;
      } else if (statusFilter === 'overbudget') {
        if (!stats.isOver) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchCampaign =
          c.name.toLowerCase().includes(q) ||
          (c.code && c.code.toLowerCase().includes(q)) ||
          (c.variety && c.variety.toLowerCase().includes(q)) ||
          (c.location && c.location.toLowerCase().includes(q));
        const matchItems = items.some(i =>
          i.title.toLowerCase().includes(q) ||
          i.category.toLowerCase().includes(q) ||
          (i.notes && i.notes.toLowerCase().includes(q))
        );
        const matchExpenses = stats.campaignExpenses.some(t =>
          (t.category && t.category.toLowerCase().includes(q)) ||
          (t.description && t.description.toLowerCase().includes(q))
        );
        if (!matchCampaign && !matchItems && !matchExpenses) return false;
      }

      return true;
    });
  }, [campaigns, selectedCampaignFilter, statusFilter, searchQuery, allExpenseTransactions]);

  // Open Add Budget Modal
  const handleOpenAddBudget = (campaignId?: string) => {
    if (campaignId) {
      setSelectedCampaignForBudget(campaignId);
      setIsCreatingNewCampaign(false);
    } else if (campaigns.length > 0) {
      setSelectedCampaignForBudget(campaigns[0].id);
      setIsCreatingNewCampaign(false);
    } else {
      setIsCreatingNewCampaign(true);
      setSelectedCampaignForBudget('');
    }
    setEditingItem(null);
    setBudgetFormData({
      title: '',
      amount: 0,
      category: CAMPAIGN_BUDGET_CATEGORIES[0].label,
      notes: '',
    });
    setShowAddBudgetModal(true);
  };

  // Open Edit Budget Modal
  const handleOpenEditItem = (campaignId: string, item: BudgetItem) => {
    setEditingItem({ campaignId, item });
    setSelectedCampaignForBudget(campaignId);
    setIsCreatingNewCampaign(false);
    setBudgetFormData({
      title: item.title,
      amount: item.amount,
      category: item.category || CAMPAIGN_BUDGET_CATEGORIES[0].label,
      notes: item.notes || '',
    });
    setShowAddBudgetModal(true);
  };

  // Save Budget Item (Add / Edit)
  const handleSaveBudgetItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!budgetFormData.title.trim() || budgetFormData.amount <= 0 || isSavingBudget) return;

    setIsSavingBudget(true);
    try {
      let targetCampaignId = selectedCampaignForBudget;
      let existingItems: BudgetItem[] = [];

      if (isCreatingNewCampaign) {
        if (!newCampaignForm.name.trim()) return;
        const newRef = await addCampaign({
          name: newCampaignForm.name.trim(),
          variety: newCampaignForm.variety.trim(),
          location: newCampaignForm.location.trim(),
          startDate: new Date().toISOString(),
          status: 'active',
          budgetItems: []
        });
        if (newRef?.id) {
          targetCampaignId = newRef.id;
        }
      } else {
        const currentCampaign = campaigns.find(c => c.id === targetCampaignId);
        if (!currentCampaign) return;
        existingItems = currentCampaign.budgetItems || [];
      }

      if (!targetCampaignId) return;

      if (editingItem) {
        const updatedItems = existingItems.map(item => {
          if (item.id === editingItem.item.id) {
            return {
              ...item,
              title: budgetFormData.title.trim(),
              amount: Number(budgetFormData.amount),
              category: budgetFormData.category,
              notes: budgetFormData.notes.trim()
            };
          }
          return item;
        });
        await updateCampaign(targetCampaignId, { budgetItems: updatedItems });
      } else {
        const newItem: BudgetItem = {
          id: `cb_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          title: budgetFormData.title.trim(),
          amount: Number(budgetFormData.amount),
          category: budgetFormData.category,
          notes: budgetFormData.notes.trim(),
          isPaid: false
        };
        await updateCampaign(targetCampaignId, { budgetItems: [...existingItems, newItem] });
      }

      setShowAddBudgetModal(false);
      setEditingItem(null);
      setNewCampaignForm({ name: '', variety: 'Nấm Bào ngư xám', location: 'Nhà nấm số 1' });
    } catch (err) {
      console.error('Lỗi khi lưu khoản dự toán chiến dịch:', err);
    } finally {
      setIsSavingBudget(false);
    }
  };

  // Delete Budget Item
  const handleDeleteBudgetItem = async (campaignId: string, itemId: string) => {
    const campaign = campaigns.find(c => c.id === campaignId);
    if (!campaign) return;
    const updatedItems = (campaign.budgetItems || []).filter(item => item.id !== itemId);
    await updateCampaign(campaignId, { budgetItems: updatedItems });
  };

  // Open Pay Modal (Ghi nhận chi thực tế từ khoản dự toán)
  const handleOpenPayModal = (campaign: Campaign, item: BudgetItem) => {
    setPayingItem({ campaign, item });
    setPayFormData({
      amount: item.amount,
      date: format(new Date(), 'yyyy-MM-dd'),
      notes: `Chi chiến dịch ${campaign.name}: ${item.title}`
    });
  };

  // Confirm Payment -> creates real Transaction linked to campaignId + marks budget item paid
  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingItem || isPaying) return;

    setIsPaying(true);
    try {
      const { campaign, item } = payingItem;
      const amountToPay = Number(payFormData.amount);

      await addTransaction({
        type: 'expense',
        amount: amountToPay,
        category: item.category || 'Chi phí chiến dịch',
        description: payFormData.notes.trim() || `${campaign.name} - ${item.title}`,
        date: payFormData.date,
        campaignId: campaign.id,
        campaignName: campaign.name,
        budgetItemId: item.id
      });

      const updatedItems = (campaign.budgetItems || []).map(i => {
        if (i.id === item.id) {
          return {
            ...i,
            isPaid: true,
            actualAmount: amountToPay,
            paidDate: payFormData.date
          };
        }
        return i;
      });

      await updateCampaign(campaign.id, { budgetItems: updatedItems });
      setPayingItem(null);
    } catch (err) {
      console.error('Lỗi khi ghi nhận chi thực tế cho chiến dịch:', err);
    } finally {
      setIsPaying(false);
    }
  };

  // Open Assign Existing Expenses Modal
  const handleOpenAssignModal = (campaignId?: string, forceScope?: 'unassigned' | 'all') => {
    const fallbackCampaignId = campaignId || (campaigns[0]?.id ?? '');
    setAssignTargetCampaignId(fallbackCampaignId);
    setAssignScope(
      forceScope || (unassignedExpenseTransactions.length > 0 ? 'unassigned' : 'all')
    );
    setAssignSearch('');
    setSelectedTxIds([]);
    setShowAssignModal(true);
  };

  // Candidates shown in Assign Modal
  const assignModalCandidates = useMemo(() => {
    const campaignIdSet = new Set(campaigns.map(c => c.id));
    const base =
      assignScope === 'unassigned'
        ? allExpenseTransactions.filter(t => !t.campaignId || !campaignIdSet.has(t.campaignId))
        : allExpenseTransactions.filter(t => t.campaignId !== assignTargetCampaignId);

    if (!assignSearch.trim()) return base;
    const q = assignSearch.toLowerCase().trim();
    return base.filter(t => {
      const matchCat = t.category?.toLowerCase().includes(q);
      const matchDesc = t.description?.toLowerCase().includes(q);
      const matchCamp = t.campaignName?.toLowerCase().includes(q);
      const matchAmount = String(t.amount || '').includes(q);
      return matchCat || matchDesc || matchCamp || matchAmount;
    });
  }, [assignScope, allExpenseTransactions, campaigns, assignTargetCampaignId, assignSearch]);

  const selectedAssignTotal = useMemo(() => {
    const selectedSet = new Set(selectedTxIds);
    return allExpenseTransactions
      .filter(t => selectedSet.has(t.id))
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [selectedTxIds, allExpenseTransactions]);

  const toggleTxSelection = (txId: string) => {
    setSelectedTxIds(prev =>
      prev.includes(txId) ? prev.filter(id => id !== txId) : [...prev, txId]
    );
  };

  const toggleSelectAllCandidates = () => {
    const visibleIds = assignModalCandidates.map(t => t.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every(id => selectedTxIds.includes(id));
    if (allSelected) {
      setSelectedTxIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedTxIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleConfirmAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTargetCampaignId || selectedTxIds.length === 0 || isAssigning) return;
    const targetCampaign = campaigns.find(c => c.id === assignTargetCampaignId);
    if (!targetCampaign) return;

    setIsAssigning(true);
    try {
      await assignTransactionsToCampaign(selectedTxIds, {
        id: targetCampaign.id,
        name: targetCampaign.name
      });
      setShowAssignModal(false);
      setSelectedTxIds([]);
    } catch (err) {
      console.error('Lỗi khi gán khoản đã chi vào chiến dịch:', err);
    } finally {
      setIsAssigning(false);
    }
  };

  const handleUnlinkTransaction = async (txId: string) => {
    if (unlinkingTxId) return;
    setUnlinkingTxId(txId);
    try {
      await assignTransactionsToCampaign([txId], null);
    } catch (err) {
      console.error('Lỗi khi gỡ khoản chi khỏi chiến dịch:', err);
    } finally {
      setUnlinkingTxId(null);
    }
  };

  const handleUnmergeTransaction = async (tx: Transaction) => {
    if (unmergingTxId) return;
    setUnmergingTxId(tx.id);
    try {
      await unmergeExpenseTransaction(tx);
      setConfirmUnmergeTxId(null);
    } catch (err) {
      console.error('Lỗi khi tách khoản chi đã gộp:', err);
    } finally {
      setUnmergingTxId(null);
    }
  };

  const handleRevertDeduction = async (
    childTransactionId: string,
    deductedFromId?: string | null,
    fallbackAmount?: number
  ) => {
    if (revertingChildId) return;
    setRevertingChildId(childTransactionId);
    try {
      await revertExpenseDeduction({
        childTransactionId,
        deductedFromId,
        fallbackAmount,
      });
      setConfirmRevertChildId(null);
    } catch (err) {
      console.error('Lỗi khi hoàn tác khoản khấu trừ:', err);
    } finally {
      setRevertingChildId(null);
    }
  };

  return (
    <div className="space-y-5 md:space-y-6">
      {/* 1. Header & Primary Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-lg md:text-xl font-black text-slate-900">
              Dự toán & Chi phí theo Chiến dịch
            </h3>
            <span className="px-2.5 py-0.5 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-full border border-emerald-200 flex items-center gap-1">
              <Sprout className="w-3.5 h-3.5" />
              <span>Đợt vào nấm</span>
            </span>
          </div>
          <p className="text-slate-500 text-xs md:text-sm mt-0.5">
            Dự trù các khoản sắp chi và gán trực tiếp các khoản đã chi (túi bóng, nhân công, nguyên vật liệu...) vào từng chiến dịch
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleOpenAssignModal()}
            disabled={campaigns.length === 0 || allExpenseTransactions.length === 0}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs md:text-sm font-bold shadow-md shadow-emerald-100 transition-all active:scale-95 min-h-[42px]"
          >
            <Link2 className="w-4 h-4" />
            <span>Gán khoản đã chi</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenAddBudget()}
            className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs md:text-sm font-bold shadow-md shadow-indigo-100 transition-all active:scale-95 min-h-[42px]"
          >
            <Plus className="w-4 h-4" />
            <span>Lập dự toán mới</span>
          </button>
        </div>
      </div>

      {/* 2. Overview KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {/* Total Estimated */}
        <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] md:text-xs font-bold text-slate-500 uppercase tracking-wider">
              Dự toán sắp chi
            </span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-base md:text-xl font-black text-slate-900 break-words leading-tight">
              {formatCurrency(overallStats.totalEstimated)}
            </p>
            <p className="text-[10px] text-slate-400 mt-1 font-medium">
              {overallStats.totalItems} khoản dự kiến trên {campaigns.length} chiến dịch
            </p>
          </div>
        </div>

        {/* Total Actual Campaign Expenses */}
        <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] md:text-xs font-bold text-slate-500 uppercase tracking-wider">
              Đã chi vào chiến dịch
            </span>
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <Receipt className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-base md:text-xl font-black text-rose-600 break-words leading-tight">
              {formatCurrency(overallStats.totalActual)}
            </p>
            <p className="text-[10px] text-slate-400 mt-1 font-medium">
              {overallStats.totalAssignedTx} phiếu chi đã gắn chiến dịch
            </p>
          </div>
        </div>

        {/* Remaining Budget */}
        <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] md:text-xs font-bold text-slate-500 uppercase tracking-wider">
              Chênh lệch dự toán
            </span>
            <div className={cn(
              "w-8 h-8 rounded-xl flex items-center justify-center",
              overallRemaining >= 0 ? "bg-emerald-50 text-emerald-600" : "bg-red-50 text-red-600"
            )}>
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className={cn(
              "text-base md:text-xl font-black break-words leading-tight",
              overallRemaining >= 0 ? "text-emerald-600" : "text-red-600"
            )}>
              {formatCurrency(overallRemaining)}
            </p>
            <p className="text-[10px] text-slate-400 mt-1 font-medium">
              {overallStats.totalEstimated === 0
                ? 'Chưa đặt hạn mức dự toán'
                : overallRemaining >= 0
                  ? 'Còn lại trong hạn mức dự trù'
                  : 'Thực chi vượt mức dự toán'}
            </p>
          </div>
        </div>

        {/* Unassigned Expense Transactions Callout */}
        <button
          type="button"
          onClick={() => {
            if (campaigns.length > 0 && allExpenseTransactions.length > 0) {
              handleOpenAssignModal(campaigns[0].id, 'unassigned');
            }
          }}
          className="text-left bg-amber-50/70 hover:bg-amber-50 p-4 rounded-2xl border border-amber-200/80 shadow-xs flex flex-col justify-between transition-all active:scale-[0.99] group"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] md:text-xs font-bold text-amber-800 uppercase tracking-wider">
              Khoản chi chưa gán
            </span>
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Tag className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-base md:text-xl font-black text-amber-900 break-words leading-tight">
              {unassignedExpenseTransactions.length} khoản ({formatCurrency(unassignedTotalAmount)})
            </p>
            <p className="text-[10px] text-amber-700 mt-1 font-bold flex items-center gap-1">
              <span>Bấm để gán vào chiến dịch</span>
              <ArrowUpRight className="w-3 h-3" />
            </p>
          </div>
        </button>
      </div>

      {/* 3. Filter Bar */}
      <div className="bg-white p-3 md:p-4 rounded-2xl border border-slate-100 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Tìm chiến dịch, túi bóng, nhân công, nguyên vật liệu..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all min-h-[44px]"
          />
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2">
          <select
            value={selectedCampaignFilter}
            onChange={(e) => setSelectedCampaignFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2.5 rounded-xl border border-slate-200 text-base sm:text-xs font-semibold text-slate-700 bg-white focus:ring-2 focus:ring-indigo-500 outline-none shrink-0 min-h-[44px]"
          >
            <option value="all">Tất cả chiến dịch ({campaigns.length})</option>
            {campaigns.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="w-full sm:w-auto px-3 py-2.5 rounded-xl border border-slate-200 text-base sm:text-xs font-semibold text-slate-700 bg-white focus:ring-2 focus:ring-indigo-500 outline-none shrink-0 min-h-[44px]"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="unpaid">Còn khoản dự toán chưa chi</option>
            <option value="has_actual">Đã có khoản chi thực tế</option>
            <option value="overbudget">Vượt dự toán</option>
          </select>
        </div>
      </div>

      {/* 4. Campaign Budget & Expense Cards */}
      <div className="space-y-4">
        {filteredCampaigns.map((campaign) => {
          const stats = getCampaignStats(campaign);
          const items = campaign.budgetItems || [];
          const sDate = parseDateSafe(campaign.startDate);
          const eDate = parseDateSafe(campaign.endDate);
          const isExpanded = expandedCampaignIds[campaign.id] !== false;
          const stInfo = statusLabelMap[campaign.status] || statusLabelMap.active;

          return (
            <motion.div
              layout
              key={campaign.id}
              className="bg-white rounded-2xl border border-slate-100 shadow-xs overflow-hidden hover:border-slate-200 hover:shadow-sm transition-all"
            >
              {/* Card Header */}
              <div
                className="p-4 md:p-5 bg-slate-50/60 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4 cursor-pointer select-none"
                onClick={() => toggleExpandCampaign(campaign.id)}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5 border border-emerald-100">
                    <Sprout className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-black text-slate-900 text-sm md:text-base truncate">
                        {campaign.name}
                      </h4>
                      <span className={cn(
                        "px-2 py-0.5 rounded-full text-[9px] md:text-[10px] font-bold uppercase tracking-wider border",
                        stInfo.badgeClass
                      )}>
                        {stInfo.label}
                      </span>
                      {campaign.code && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600">
                          #{campaign.code}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5 text-xs text-slate-500 mt-1 flex-wrap">
                      {campaign.variety && (
                        <span className="font-semibold text-emerald-700">{campaign.variety}</span>
                      )}
                      {campaign.location && (
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-400" />
                          {campaign.location}
                        </span>
                      )}
                      {sDate && (
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-slate-400" />
                          {format(sDate, 'dd/MM/yyyy')}
                          {eDate ? ` → ${format(eDate, 'dd/MM/yyyy')}` : ''}
                        </span>
                      )}
                      <span>•</span>
                      <span className="font-semibold text-slate-700">
                        {items.length} dự toán · {stats.campaignExpenses.length} khoản đã chi
                      </span>
                      {stats.isOver && (
                        <span className="px-2 py-0.5 bg-red-50 text-red-600 border border-red-100 rounded-full font-bold text-[10px]">
                          Vượt dự toán {formatCurrency(Math.abs(stats.remaining))}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right Totals & Quick Buttons */}
                <div
                  className="flex flex-wrap items-center justify-between lg:justify-end gap-3 sm:gap-4 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="text-left lg:text-right">
                    <div className="flex items-center gap-1.5 lg:justify-end">
                      <span className="text-xs text-slate-400">Dự toán:</span>
                      <span className="text-sm font-black text-slate-900">
                        {formatCurrency(stats.totalEstimated)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 lg:justify-end text-xs">
                      <span className="text-slate-400">Đã chi thực tế:</span>
                      <span className={cn(
                        "font-extrabold",
                        stats.isOver ? "text-red-600" : "text-rose-600"
                      )}>
                        {formatCurrency(stats.totalActual)}
                        {stats.totalEstimated > 0 ? ` (${stats.percent}%)` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenAssignModal(campaign.id)}
                      className="px-2.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl transition-all font-bold text-xs flex items-center gap-1 min-h-[36px] active:scale-95"
                      title="Gán khoản đã chi có sẵn từ Sổ Thu Chi vào chiến dịch này"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Gán đã chi</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAddBudget(campaign.id)}
                      className="px-2.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl transition-all font-bold text-xs flex items-center gap-1 min-h-[36px] active:scale-95"
                      title="Thêm khoản dự toán sắp chi cho chiến dịch này"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Dự toán</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleExpandCampaign(campaign.id)}
                      className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-all min-w-[36px] min-h-[36px] flex items-center justify-center"
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Progress Bar */}
              {stats.totalEstimated > 0 && (
                <div className="w-full bg-slate-100 h-1.5 overflow-hidden">
                  <div
                    className={cn(
                      "h-full transition-all duration-300",
                      stats.isOver ? "bg-red-500" : stats.percent >= 80 ? "bg-amber-500" : "bg-emerald-600"
                    )}
                    style={{ width: `${Math.min(stats.percent, 100)}%` }}
                  />
                </div>
              )}

              {/* Expanded Body: Section 1 (Estimated Budget Items) + Section 2 (Assigned Actual Expenses) */}
              {isExpanded && (
                <div className="p-3 md:p-5 space-y-5">
                  {/* SECTION A: CÁC KHOẢN ĐÃ CHI THỰC TẾ TRONG CHIẾN DỊCH */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                        <h5 className="text-xs md:text-sm font-black text-slate-800 uppercase tracking-wide">
                          Các khoản đã chi thực tế ({stats.campaignExpenses.length})
                        </h5>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {allExpenseTransactions.some(t => (Number(t.amount) || 0) > 0) && (
                          <button
                            type="button"
                            onClick={() => setDeductTargetCampaignId(campaign.id)}
                            className="text-xs font-bold text-violet-700 hover:text-violet-800 bg-violet-50 hover:bg-violet-100 px-2.5 py-1 rounded-lg border border-violet-200 flex items-center gap-1 transition-all"
                            title="Trích một phần từ khoản chi lớn trước đó vào chiến dịch này mà không làm tăng tổng chi"
                          >
                            <Scissors className="w-3.5 h-3.5" />
                            <span>Khấu trừ từ khoản trước</span>
                          </button>
                        )}
                        {stats.campaignExpenses.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => setMergeTargetCampaignId(campaign.id)}
                            className="text-xs font-bold text-indigo-700 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg border border-indigo-200 flex items-center gap-1 transition-all"
                            title="Gộp nhiều khoản chi trong đợt này (VD: đặt cọc + thanh toán nốt) thành 1"
                          >
                            <GitMerge className="w-3.5 h-3.5" />
                            <span>Gộp khoản chi</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenAssignModal(campaign.id)}
                          className="text-xs font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-200 flex items-center gap-1 transition-all"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>+ Gán thêm khoản đã chi</span>
                        </button>
                      </div>
                    </div>

                    {stats.campaignExpenses.length > 0 ? (
                      <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden bg-white">
                        {stats.campaignExpenses.map((tx) => {
                          const txDate = parseDateSafe(tx.date);
                          const isFromBudget = Boolean(tx.budgetItemId && items.some(i => i.id === tx.budgetItemId));
                          const isMerged = Array.isArray(tx.mergedEntries) && tx.mergedEntries.length > 1;
                          const isExpandedMerged = Boolean(expandedMergedTxIds[tx.id]);
                          const hasDeductions = Array.isArray(tx.deductions) && tx.deductions.length > 0;
                          const isExpandedDeductions = Boolean(expandedDeductionTxIds[tx.id]);
                          const isDeductedChild = Boolean(tx.deductedFromId);

                          return (
                            <div key={tx.id} className="hover:bg-slate-50/70 transition-colors">
                              <div className="p-3 md:px-4 flex items-center justify-between gap-3">
                                <div className="flex items-start gap-3 min-w-0">
                                  <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                                    <Receipt className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-bold text-xs md:text-sm text-slate-900">
                                        {tx.category || 'Khoản chi'}
                                      </span>
                                      <span className="text-[11px] text-slate-400">
                                        {txDate ? format(txDate, 'dd/MM/yyyy') : '—'}
                                      </span>
                                      <span className={cn(
                                        "px-2 py-0.5 rounded-full text-[9px] font-bold uppercase",
                                        isDeductedChild
                                          ? "bg-violet-50 text-violet-700 border border-violet-200"
                                          : isFromBudget
                                            ? "bg-indigo-50 text-indigo-700 border border-indigo-100"
                                            : "bg-emerald-50 text-emerald-700 border border-emerald-100"
                                      )}>
                                        {isDeductedChild ? 'Khấu trừ từ khoản trước' : isFromBudget ? 'Từ dự toán' : 'Đã gán vào đợt'}
                                      </span>
                                      {isMerged && (
                                        <button
                                          type="button"
                                          onClick={() => setExpandedMergedTxIds(prev => ({ ...prev, [tx.id]: !prev[tx.id] }))}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors"
                                        >
                                          <GitMerge className="w-3 h-3" />
                                          <span>Gộp {tx.mergedEntries!.length} lần chi</span>
                                          {isExpandedMerged ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                        </button>
                                      )}
                                      {hasDeductions && (
                                        <button
                                          type="button"
                                          onClick={() => setExpandedDeductionTxIds(prev => ({ ...prev, [tx.id]: !prev[tx.id] }))}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 transition-colors"
                                        >
                                          <Scissors className="w-3 h-3" />
                                          <span>
                                            Gốc {formatCurrency(tx.originalAmount ?? (tx.amount + (tx.deductedAmount || 0)))} • Đã khấu trừ {formatCurrency(tx.deductedAmount || 0)} ({tx.deductions!.length})
                                          </span>
                                          {isExpandedDeductions ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                        </button>
                                      )}
                                    </div>
                                    {isDeductedChild && (
                                      <p className="text-[11px] text-violet-700 font-medium mt-0.5 flex items-center gap-1.5 flex-wrap">
                                        <span>
                                          Trích từ: <strong className="font-bold">{tx.deductedFromCategory || 'Khoản chi trước'}</strong>
                                          {tx.deductedFromOriginalAmount ? ` (gốc ${formatCurrency(tx.deductedFromOriginalAmount)})` : ''}
                                        </span>
                                        {confirmRevertChildId === tx.id ? (
                                          <span className="inline-flex items-center gap-1">
                                            <button
                                              type="button"
                                              disabled={revertingChildId === tx.id}
                                              onClick={() => handleRevertDeduction(tx.id, tx.deductedFromId, tx.amount)}
                                              className="px-1.5 py-0.5 bg-amber-600 text-white rounded text-[10px] font-bold"
                                            >
                                              {revertingChildId === tx.id ? 'Đang hoàn...' : 'Xác nhận hoàn'}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setConfirmRevertChildId(null)}
                                              className="px-1.5 py-0.5 bg-white text-slate-600 border border-slate-200 rounded text-[10px] font-bold"
                                            >
                                              Hủy
                                            </button>
                                          </span>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => setConfirmRevertChildId(tx.id)}
                                            className="underline hover:text-violet-900 font-bold"
                                          >
                                            Hoàn tác khấu trừ
                                          </button>
                                        )}
                                      </p>
                                    )}
                                    {tx.description && (
                                      <p className="text-xs text-slate-500 mt-0.5 break-words">
                                        {tx.description}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <div className="text-right">
                                    <span className="text-xs md:text-sm font-black text-rose-600">
                                      -{formatCurrency(tx.amount)}
                                    </span>
                                    {hasDeductions && tx.amount === 0 && (
                                      <p className="text-[10px] font-bold text-slate-400">Đã khấu trừ hết</p>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={unlinkingTxId === tx.id}
                                    onClick={() => handleUnlinkTransaction(tx.id)}
                                    className="p-1.5 text-slate-400 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition-all flex items-center gap-1 text-[11px] font-semibold"
                                    title="Gỡ khoản này khỏi chiến dịch (vẫn giữ nguyên trong Sổ Thu Chi)"
                                  >
                                    <Unlink className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">Bỏ gán</span>
                                  </button>
                                </div>
                              </div>

                              {isMerged && isExpandedMerged && (
                                <div className="mx-3 mb-3 md:mx-4 bg-indigo-50/50 border border-indigo-100 rounded-xl p-2.5 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-indigo-900">
                                      Chi tiết {tx.mergedEntries!.length} lần chi đã gộp:
                                    </span>
                                    {hasDeductions ? (
                                      <span className="text-[10px] font-semibold text-slate-500">Hoàn tác các khoản khấu trừ trước khi tách</span>
                                    ) : confirmUnmergeTxId === tx.id ? (
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          disabled={unmergingTxId === tx.id}
                                          onClick={() => handleUnmergeTransaction(tx)}
                                          className="px-2 py-0.5 bg-amber-600 text-white rounded text-[10px] font-bold"
                                        >
                                          {unmergingTxId === tx.id ? 'Đang tách...' : 'Xác nhận tách'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmUnmergeTxId(null)}
                                          className="px-2 py-0.5 bg-white text-slate-600 border border-slate-200 rounded text-[10px] font-bold"
                                        >
                                          Hủy
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmUnmergeTxId(tx.id)}
                                        className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 px-2 py-0.5 rounded border border-amber-200"
                                      >
                                        <Split className="w-2.5 h-2.5" />
                                        <span>Tách lại</span>
                                      </button>
                                    )}
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {tx.mergedEntries!.map((entry, idx) => {
                                      const ed = parseDateSafe(entry.date);
                                      return (
                                        <div key={idx} className="flex items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-indigo-100/70 text-[11px]">
                                          <div className="min-w-0">
                                            <span className="font-bold text-slate-800">Lần {idx + 1}</span>
                                            <span className="text-slate-400 mx-1">•</span>
                                            <span className="text-slate-500">{ed ? format(ed, 'dd/MM/yyyy') : '—'}</span>
                                            <p className="text-slate-600 truncate">{entry.description || entry.category || 'Khoản chi'}</p>
                                          </div>
                                          <span className="font-bold text-rose-600 shrink-0">-{formatCurrency(entry.amount)}</span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}

                              {hasDeductions && isExpandedDeductions && (
                                <div className="mx-3 mb-3 md:mx-4 bg-violet-50/50 border border-violet-100 rounded-xl p-2.5 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-violet-900">
                                      Lịch sử trích khấu trừ từ khoản này ({tx.deductions!.length}):
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {tx.deductions!.map((d, idx) => {
                                      const dd = parseDateSafe(d.date);
                                      return (
                                        <div key={d.childTransactionId || idx} className="flex items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-violet-100 text-[11px]">
                                          <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span className="font-bold text-violet-800 truncate">{d.campaignName || 'Chi chung'}</span>
                                              <span className="text-slate-400">•</span>
                                              <span className="text-slate-500">{dd ? format(dd, 'dd/MM/yyyy') : '—'}</span>
                                            </div>
                                            {d.description && (
                                              <p className="text-slate-600 truncate">{d.description}</p>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            <span className="font-bold text-rose-600">-{formatCurrency(d.amount)}</span>
                                            {confirmRevertChildId === d.childTransactionId ? (
                                              <div className="flex items-center gap-1">
                                                <button
                                                  type="button"
                                                  disabled={revertingChildId === d.childTransactionId}
                                                  onClick={() => handleRevertDeduction(d.childTransactionId, tx.id, d.amount)}
                                                  className="px-1.5 py-0.5 bg-amber-600 text-white rounded text-[10px] font-bold"
                                                >
                                                  {revertingChildId === d.childTransactionId ? '...' : 'Hoàn'}
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => setConfirmRevertChildId(null)}
                                                  className="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded text-[10px] font-bold"
                                                >
                                                  Hủy
                                                </button>
                                              </div>
                                            ) : (
                                              <button
                                                type="button"
                                                onClick={() => setConfirmRevertChildId(d.childTransactionId)}
                                                className="px-1.5 py-0.5 text-[10px] font-bold text-amber-700 hover:bg-amber-50 rounded border border-amber-200"
                                              >
                                                Hoàn tác
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-4 px-4 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50">
                        <p className="text-xs text-slate-500">
                          Chưa có khoản đã chi nào được gán vào chiến dịch này (VD: túi bóng, nhân công, nguyên vật liệu...).
                        </p>
                        <div className="mt-2 flex flex-wrap justify-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleOpenAssignModal(campaign.id)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:text-emerald-800"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>Chọn khoản đã chi từ Sổ Thu Chi để gán vào</span>
                          </button>
                          {allExpenseTransactions.some(t => (Number(t.amount) || 0) > 0) && (
                            <button
                              type="button"
                              onClick={() => setDeductTargetCampaignId(campaign.id)}
                              className="inline-flex items-center gap-1 text-xs font-bold text-violet-700 hover:text-violet-800"
                            >
                              <Scissors className="w-3.5 h-3.5" />
                              <span>Hoặc trích khấu trừ từ khoản chi lớn trước đó</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* SECTION B: KHOẢN DỰ TOÁN SẮP CHI */}
                  <div className="space-y-2.5 pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-indigo-500"></span>
                        <h5 className="text-xs md:text-sm font-black text-slate-800 uppercase tracking-wide">
                          Khoản dự toán sắp chi ({items.length})
                        </h5>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenAddBudget(campaign.id)}
                        className="text-xs font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg border border-indigo-200 flex items-center gap-1 transition-all"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>+ Thêm dự toán</span>
                      </button>
                    </div>

                    {items.length > 0 ? (
                      <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
                        {items.map((item) => {
                          const isPaid = item.isPaid;
                          return (
                            <div
                              key={item.id}
                              className="p-3 md:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/50 transition-colors"
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <div className={cn(
                                  "w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5",
                                  isPaid ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-400"
                                )}>
                                  {isPaid ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <p className={cn(
                                      "font-bold text-xs md:text-sm truncate",
                                      isPaid ? "text-slate-600" : "text-slate-900"
                                    )}>
                                      {item.title}
                                    </p>
                                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200/60">
                                      {item.category}
                                    </span>
                                    <span className={cn(
                                      "px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider",
                                      isPaid
                                        ? "bg-emerald-100 text-emerald-700"
                                        : "bg-indigo-50 text-indigo-700 border border-indigo-100"
                                    )}>
                                      {isPaid ? 'Đã chi thực tế' : 'Dự kiến sắp chi'}
                                    </span>
                                  </div>
                                  {item.notes && (
                                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">{item.notes}</p>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center justify-between sm:justify-end gap-3 pl-10 sm:pl-0">
                                <div className="text-right">
                                  <p className="text-xs md:text-sm font-black text-slate-900">
                                    {formatCurrency(item.amount)}
                                  </p>
                                  {isPaid && item.actualAmount !== undefined && item.actualAmount !== item.amount && (
                                    <p className="text-[10px] font-semibold text-rose-500">
                                      Thực chi: {formatCurrency(item.actualAmount)}
                                    </p>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5">
                                  {!isPaid ? (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenPayModal(campaign, item)}
                                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1 min-h-[36px] active:scale-95 touch-manipulation"
                                      title="Ghi nhận chi thực tế vào Sổ Thu Chi"
                                    >
                                      <ArrowUpRight className="w-3.5 h-3.5" />
                                      <span>Chi thực tế</span>
                                    </button>
                                  ) : (
                                    <span className="px-2.5 py-1.5 text-xs font-bold text-emerald-600 bg-emerald-50 rounded-xl flex items-center gap-1 min-h-[36px]">
                                      <Check className="w-3.5 h-3.5" /> Đã chi
                                    </span>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditItem(campaign.id, item)}
                                    className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all min-w-[36px] min-h-[36px] flex items-center justify-center active:scale-95"
                                    title="Chỉnh sửa"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteBudgetItem(campaign.id, item.id)}
                                    className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all min-w-[36px] min-h-[36px] flex items-center justify-center active:scale-95"
                                    title="Xóa"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-4 px-4 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50">
                        <p className="text-xs text-slate-500">Chiến dịch này chưa có khoản dự toán sắp chi nào.</p>
                        <button
                          type="button"
                          onClick={() => handleOpenAddBudget(campaign.id)}
                          className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-800"
                        >
                          <Plus className="w-3.5 h-3.5" /> Lập khoản dự toán sắp chi cho đợt này
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </motion.div>
          );
        })}

        {filteredCampaigns.length === 0 && (
          <div className="bg-white p-8 md:p-12 rounded-2xl border border-dashed border-slate-200 text-center">
            <Sprout className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h4 className="text-base font-bold text-slate-700">
              {campaigns.length === 0 ? 'Chưa có chiến dịch / đợt vào nấm nào' : 'Không tìm thấy chiến dịch phù hợp'}
            </h4>
            <p className="text-xs md:text-sm text-slate-400 mt-1 max-w-md mx-auto">
              Hãy tạo chiến dịch (VD: Làm nấm đợt 1) để vừa dự toán chi phí sắp tới, vừa gán các khoản đã chi như túi bóng, nhân công, nguyên vật liệu.
            </p>
            <button
              onClick={() => handleOpenAddBudget()}
              className="mt-4 inline-flex items-center gap-1.5 px-5 py-2.5 bg-indigo-600 text-white rounded-xl text-xs md:text-sm font-bold hover:bg-indigo-700 transition-all shadow-md shadow-indigo-100"
            >
              <Plus className="w-4 h-4" />
              <span>Lập dự toán chiến dịch</span>
            </button>
          </div>
        )}
      </div>

      {/* 5. Modal: Gán các khoản đã chi có sẵn vào Chiến dịch */}
      <AnimatePresence>
        {showAssignModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-5 sm:p-7 w-full max-w-2xl shadow-2xl max-h-[90vh] flex flex-col"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
                <div>
                  <h3 className="text-lg md:text-xl font-black text-slate-900 flex items-center gap-2">
                    <Link2 className="w-5 h-5 text-emerald-600" />
                    <span>Gán khoản đã chi vào chiến dịch</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Chọn 1 hoặc nhiều khoản đã chi từ Sổ Thu Chi (túi bóng, nhân công, nguyên vật liệu...) để hạch toán vào đợt nấm
                  </p>
                </div>
                <button
                  onClick={() => setShowAssignModal(false)}
                  className="p-2 hover:bg-slate-100 rounded-full transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-slate-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleConfirmAssign} className="flex flex-col flex-1 min-h-0 pt-4 space-y-3.5">
                {/* Target Campaign */}
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">
                    Gán vào Chiến dịch <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={assignTargetCampaignId}
                    onChange={(e) => {
                      setAssignTargetCampaignId(e.target.value);
                      setSelectedTxIds([]);
                    }}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm font-bold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-500 outline-none min-h-[44px]"
                  >
                    {campaigns.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.variety ? `(${c.variety})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Scope & Search */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="flex p-1 bg-slate-100 rounded-xl shrink-0">
                    <button
                      type="button"
                      onClick={() => { setAssignScope('unassigned'); setSelectedTxIds([]); }}
                      className={cn(
                        "px-3 py-1.5 rounded-lg text-xs font-bold transition-all",
                        assignScope === 'unassigned' ? "bg-white text-emerald-700 shadow-xs" : "text-slate-500 hover:text-slate-800"
                      )}
                    >
                      Chưa gắn chiến dịch ({unassignedExpenseTransactions.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setAssignScope('all'); setSelectedTxIds([]); }}
                      className={cn(
                        "px-3 py-1.5 rounded-lg text-xs font-bold transition-all",
                        assignScope === 'all' ? "bg-white text-indigo-700 shadow-xs" : "text-slate-500 hover:text-slate-800"
                      )}
                    >
                      Tất cả khoản chi khác
                    </button>
                  </div>

                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={assignSearch}
                      onChange={(e) => setAssignSearch(e.target.value)}
                      placeholder="Tìm túi bóng, nhân công, số tiền..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-base sm:text-xs focus:ring-2 focus:ring-emerald-500 outline-none min-h-[40px]"
                    />
                  </div>
                </div>

                {/* Select All Row */}
                {assignModalCandidates.length > 0 && (
                  <div className="flex items-center justify-between px-2 py-1 text-xs text-slate-600">
                    <button
                      type="button"
                      onClick={toggleSelectAllCandidates}
                      className="flex items-center gap-1.5 font-bold text-indigo-600 hover:text-indigo-800"
                    >
                      {assignModalCandidates.every(t => selectedTxIds.includes(t.id)) ? (
                        <CheckSquare className="w-4 h-4" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                      <span>Chọn tất cả ({assignModalCandidates.length} khoản đang hiện)</span>
                    </button>
                    {selectedTxIds.length > 0 && (
                      <span className="font-bold text-emerald-700">
                        Đã chọn {selectedTxIds.length} khoản · {formatCurrency(selectedAssignTotal)}
                      </span>
                    )}
                  </div>
                )}

                {/* Transaction Picker List */}
                <div className="flex-1 overflow-y-auto border border-slate-200 rounded-2xl divide-y divide-slate-100 min-h-[200px] max-h-[340px]">
                  {assignModalCandidates.length > 0 ? (
                    assignModalCandidates.map((tx) => {
                      const isSelected = selectedTxIds.includes(tx.id);
                      const txDate = parseDateSafe(tx.date);
                      return (
                        <div
                          key={tx.id}
                          onClick={() => toggleTxSelection(tx.id)}
                          className={cn(
                            "p-3 flex items-center justify-between gap-3 cursor-pointer transition-colors select-none",
                            isSelected ? "bg-emerald-50/70" : "hover:bg-slate-50"
                          )}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div className={cn(
                              "mt-0.5 shrink-0",
                              isSelected ? "text-emerald-600" : "text-slate-300"
                            )}>
                              {isSelected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5" />}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-xs sm:text-sm text-slate-900">
                                  {tx.category || 'Khoản chi'}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  {txDate ? format(txDate, 'dd/MM/yyyy') : '—'}
                                </span>
                                {tx.campaignName && (
                                  <span className="px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-md text-[10px] font-bold">
                                    Đang thuộc: {tx.campaignName}
                                  </span>
                                )}
                              </div>
                              {tx.description && (
                                <p className="text-xs text-slate-500 mt-0.5 truncate max-w-[360px]">
                                  {tx.description}
                                </p>
                              )}
                            </div>
                          </div>

                          <span className="text-xs sm:text-sm font-black text-rose-600 shrink-0">
                            -{formatCurrency(tx.amount)}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-8 text-center text-slate-400 text-xs space-y-2">
                      <AlertCircle className="w-8 h-8 text-slate-300 mx-auto" />
                      <p className="font-semibold text-slate-600">
                        {assignScope === 'unassigned'
                          ? 'Không còn khoản chi nào chưa gắn chiến dịch.'
                          : 'Không tìm thấy khoản chi nào phù hợp.'}
                      </p>
                      {assignScope === 'unassigned' && allExpenseTransactions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setAssignScope('all')}
                          className="text-indigo-600 hover:underline font-bold"
                        >
                          Xem tất cả khoản chi khác để chuyển chiến dịch
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer Actions */}
                <div className="flex gap-3 pt-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowAssignModal(false)}
                    className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-xs md:text-sm transition-all min-h-[46px]"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={selectedTxIds.length === 0 || !assignTargetCampaignId || isAssigning}
                    className="flex-[1.5] py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-bold text-xs md:text-sm transition-all shadow-md shadow-emerald-100 min-h-[46px] flex items-center justify-center gap-1.5"
                  >
                    <Link2 className="w-4 h-4" />
                    <span>
                      {isAssigning
                        ? 'Đang gán...'
                        : `Gán ${selectedTxIds.length > 0 ? `${selectedTxIds.length} khoản ` : ''}vào chiến dịch`}
                    </span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 6. Modal: Thêm / Sửa khoản dự toán cho Chiến dịch */}
      <AnimatePresence>
        {showAddBudgetModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-6 md:p-8 w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-5 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-lg md:text-xl font-black text-slate-900">
                    {editingItem ? 'Chỉnh sửa khoản dự toán' : 'Lập dự toán cho chiến dịch'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Dự trù các khoản sắp chi như phôi giống, túi bóng, nhân công, nguyên vật liệu
                  </p>
                </div>
                <button
                  onClick={() => setShowAddBudgetModal(false)}
                  className="p-2 hover:bg-slate-100 rounded-full transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-slate-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveBudgetItem} className="space-y-4">
                {!editingItem && (
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">
                      Áp dụng cho Chiến dịch
                    </label>

                    <div className="grid grid-cols-2 gap-2 mb-2">
                      <button
                        type="button"
                        onClick={() => setIsCreatingNewCampaign(false)}
                        disabled={campaigns.length === 0}
                        className={cn(
                          "py-2.5 text-xs font-bold rounded-xl border transition-all min-h-[42px]",
                          !isCreatingNewCampaign ? "bg-indigo-50 border-indigo-300 text-indigo-700 font-extrabold" : "border-slate-200 text-slate-500"
                        )}
                      >
                        Chọn chiến dịch có sẵn
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsCreatingNewCampaign(true)}
                        className={cn(
                          "py-2.5 text-xs font-bold rounded-xl border transition-all min-h-[42px]",
                          isCreatingNewCampaign ? "bg-emerald-50 border-emerald-300 text-emerald-700 font-extrabold" : "border-slate-200 text-slate-500"
                        )}
                      >
                        + Tạo chiến dịch mới
                      </button>
                    </div>

                    {!isCreatingNewCampaign ? (
                      <select
                        value={selectedCampaignForBudget}
                        onChange={(e) => setSelectedCampaignForBudget(e.target.value)}
                        required
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white font-medium min-h-[44px]"
                      >
                        {campaigns.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name} {c.variety ? `(${c.variety})` : ''}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="space-y-2 p-3 bg-emerald-50/50 rounded-xl border border-emerald-100">
                        <input
                          type="text"
                          placeholder="VD: Làm nấm đợt 1 - Bào ngư xám..."
                          value={newCampaignForm.name}
                          onChange={(e) => setNewCampaignForm({ ...newCampaignForm, name: e.target.value })}
                          required
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:ring-2 focus:ring-emerald-500 outline-none bg-white min-h-[42px]"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            placeholder="Giống nấm..."
                            value={newCampaignForm.variety}
                            onChange={(e) => setNewCampaignForm({ ...newCampaignForm, variety: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white outline-none"
                          />
                          <input
                            type="text"
                            placeholder="Nhà nấm..."
                            value={newCampaignForm.location}
                            onChange={(e) => setNewCampaignForm({ ...newCampaignForm, location: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Quick Presets */}
                {!editingItem && (
                  <div>
                    <span className="block text-[11px] font-bold text-slate-400 uppercase mb-1.5">
                      Gợi ý nhanh
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_ITEM_PRESETS.map((preset) => (
                        <button
                          key={preset.title}
                          type="button"
                          onClick={() =>
                            setBudgetFormData(prev => ({
                              ...prev,
                              title: preset.title,
                              category: preset.category
                            }))
                          }
                          className="px-2.5 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 rounded-lg border border-slate-200/70 transition-colors"
                        >
                          {preset.title}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Item Title */}
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">
                    Tên khoản chi dự kiến <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="VD: Mua 50kg túi bóng, thuê nhân công đóng bịch..."
                    value={budgetFormData.title}
                    onChange={(e) => setBudgetFormData({ ...budgetFormData, title: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:ring-2 focus:ring-indigo-500 outline-none min-h-[44px]"
                  />
                </div>

                {/* Amount */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-slate-500 uppercase">
                      Số tiền dự toán (VNĐ) <span className="text-red-500">*</span>
                    </label>
                    <span className="text-xs font-black text-indigo-600">
                      {formatCurrency(budgetFormData.amount || 0)}
                    </span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    inputMode="numeric"
                    required
                    value={budgetFormData.amount || ''}
                    onChange={(e) => setBudgetFormData({ ...budgetFormData, amount: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm font-bold focus:ring-2 focus:ring-indigo-500 outline-none min-h-[44px]"
                    placeholder="Nhập số tiền..."
                  />
                </div>

                {/* Category */}
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">
                    Phân loại chi phí
                  </label>
                  <select
                    value={budgetFormData.category}
                    onChange={(e) => setBudgetFormData({ ...budgetFormData, category: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white font-medium min-h-[44px]"
                  >
                    {CAMPAIGN_BUDGET_CATEGORIES.map(cat => (
                      <option key={cat.id} value={cat.label}>{cat.label}</option>
                    ))}
                  </select>
                </div>

                {/* Notes */}
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">
                    Ghi chú / Nhà cung cấp
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Ghi chú thêm về số lượng, đơn giá, người phụ trách..."
                    value={budgetFormData.notes}
                    onChange={(e) => setBudgetFormData({ ...budgetFormData, notes: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddBudgetModal(false)}
                    className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-xs md:text-sm transition-all min-h-[48px]"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingBudget}
                    className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl font-bold text-xs md:text-sm transition-all shadow-md shadow-indigo-100 min-h-[48px]"
                  >
                    {isSavingBudget ? 'Đang lưu...' : editingItem ? 'Cập nhật' : 'Lưu dự toán'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 7. Modal: Xác nhận Chi thực tế từ khoản dự toán */}
      <AnimatePresence>
        {payingItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-5 sm:p-8 w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-lg font-black text-slate-900">Ghi nhận chi thực tế</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tạo phiếu Chi vào Sổ Thu Chi & hạch toán vào chiến dịch
                  </p>
                </div>
                <button
                  onClick={() => setPayingItem(null)}
                  className="p-2 hover:bg-slate-100 rounded-full transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-slate-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="bg-emerald-50/60 border border-emerald-100 p-3.5 rounded-2xl mb-4 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Chiến dịch:</span>
                  <span className="font-bold text-slate-800 truncate max-w-[210px]">{payingItem.campaign.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Khoản chi:</span>
                  <span className="font-bold text-slate-800">{payingItem.item.title}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Mức dự toán:</span>
                  <span className="font-bold text-indigo-700">{formatCurrency(payingItem.item.amount)}</span>
                </div>
              </div>

              <form onSubmit={handleConfirmPayment} className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-slate-500 uppercase">
                      Số tiền chi thực tế (VNĐ) <span className="text-red-500">*</span>
                    </label>
                    <span className="text-xs font-black text-emerald-600">
                      {formatCurrency(payFormData.amount || 0)}
                    </span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    inputMode="numeric"
                    required
                    value={payFormData.amount || ''}
                    onChange={(e) => setPayFormData({ ...payFormData, amount: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm font-bold focus:ring-2 focus:ring-emerald-500 outline-none min-h-[44px]"
                  />
                  {payFormData.amount !== payingItem.item.amount && (
                    <p className={cn(
                      "text-[10px] font-semibold mt-1",
                      payFormData.amount > payingItem.item.amount ? "text-red-500" : "text-emerald-600"
                    )}>
                      {payFormData.amount > payingItem.item.amount
                        ? `Vượt dự toán ${formatCurrency(payFormData.amount - payingItem.item.amount)}`
                        : `Tiết kiệm ${formatCurrency(payingItem.item.amount - payFormData.amount)} so với dự toán`}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">
                    Ngày chi tiền <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={payFormData.date}
                    onChange={(e) => setPayFormData({ ...payFormData, date: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">
                    Ghi chú giao dịch
                  </label>
                  <textarea
                    rows={2}
                    value={payFormData.notes}
                    onChange={(e) => setPayFormData({ ...payFormData, notes: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                    placeholder="Ghi chú thêm cho phiếu chi..."
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setPayingItem(null)}
                    className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-xs md:text-sm transition-all min-h-[48px]"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={isPaying}
                    className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl font-bold text-xs md:text-sm transition-all shadow-md shadow-emerald-100 min-h-[48px]"
                  >
                    {isPaying ? 'Đang lưu...' : 'Xác nhận đã chi'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 8. Modal: Gộp nhiều khoản chi thành 1 */}
      <MergeExpensesModal
        isOpen={Boolean(mergeTargetCampaignId)}
        onClose={() => setMergeTargetCampaignId(null)}
        expenses={allExpenseTransactions}
        campaigns={campaigns}
        defaultCampaignId={mergeTargetCampaignId || ''}
      />

      {/* 9. Modal: Khấu trừ từ khoản chi trước đó */}
      <DeductExpenseModal
        isOpen={Boolean(deductTargetCampaignId)}
        onClose={() => setDeductTargetCampaignId(null)}
        expenses={allExpenseTransactions}
        campaigns={campaigns}
        defaultCampaignId={deductTargetCampaignId || ''}
      />
    </div>
  );
};
