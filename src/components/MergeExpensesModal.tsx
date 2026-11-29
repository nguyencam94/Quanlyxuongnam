import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Search,
  CheckSquare,
  Square,
  GitMerge,
  Calendar,
  Sprout,
  AlertCircle,
  Clock,
  Receipt
} from 'lucide-react';
import { format } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import { Campaign, Transaction } from '../types';
import { mergeExpenseTransactions } from '../services/firestore';
import { cn, formatCurrency } from '../lib/utils';

interface MergeExpensesModalProps {
  isOpen: boolean;
  onClose: () => void;
  expenses: Transaction[];
  campaigns?: Campaign[];
  initialSelectedIds?: string[];
  defaultCampaignId?: string;
  availableCategories?: string[];
  onSuccess?: () => void;
}

const parseDateSafe = (val: any): Date | null => {
  if (!val) return null;
  if (val.toDate && typeof val.toDate === 'function') return val.toDate();
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val === 'string') {
    const dateOnlyMatch = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnlyMatch) {
      return new Date(
        parseInt(dateOnlyMatch[1], 10),
        parseInt(dateOnlyMatch[2], 10) - 1,
        parseInt(dateOnlyMatch[3], 10),
        12,
        0,
        0
      );
    }
  }
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
};

export const MergeExpensesModal: React.FC<MergeExpensesModalProps> = ({
  isOpen,
  onClose,
  expenses,
  campaigns = [],
  initialSelectedIds = [],
  defaultCampaignId = '',
  availableCategories = [],
  onSuccess,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [campaignFilter, setCampaignFilter] = useState<string>('all');

  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [campaignId, setCampaignId] = useState('');
  const [editedFlags, setEditedFlags] = useState({
    category: false,
    description: false,
    date: false,
    campaignId: false,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Reset modal state whenever opened
  useEffect(() => {
    if (isOpen) {
      const validIds = initialSelectedIds.filter(id => expenses.some(e => e.id === id));
      setSelectedIds(validIds);
      setSearchQuery('');
      setCampaignFilter(defaultCampaignId || 'all');
      setCategory('');
      setDescription('');
      setDate(format(new Date(), 'yyyy-MM-dd'));
      setCampaignId(defaultCampaignId || '');
      setEditedFlags({
        category: false,
        description: false,
        date: false,
        campaignId: Boolean(defaultCampaignId),
      });
      setErrorMsg(null);
      setIsSubmitting(false);
    }
  }, [isOpen, initialSelectedIds, defaultCampaignId, expenses]);

  // Only expense transactions without active child deductions, sorted newest first
  const sortedExpenses = useMemo(() => {
    return expenses
      .filter(t => t.type === 'expense' && (!Array.isArray(t.deductions) || t.deductions.length === 0))
      .slice()
      .sort((a, b) => {
        const da = parseDateSafe(a.date)?.getTime() || 0;
        const db = parseDateSafe(b.date)?.getTime() || 0;
        return db - da;
      });
  }, [expenses]);

  const filteredExpenses = useMemo(() => {
    return sortedExpenses.filter(t => {
      if (campaignFilter === 'none' && t.campaignId) return false;
      if (campaignFilter !== 'all' && campaignFilter !== 'none' && t.campaignId !== campaignFilter) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        (t.category && t.category.toLowerCase().includes(q)) ||
        (t.description && t.description.toLowerCase().includes(q)) ||
        (t.campaignName && t.campaignName.toLowerCase().includes(q)) ||
        String(t.amount || '').includes(q)
      );
    });
  }, [sortedExpenses, campaignFilter, searchQuery]);

  const selectedTransactions = useMemo(() => {
    const idSet = new Set(selectedIds);
    return sortedExpenses
      .filter(t => idSet.has(t.id))
      .sort((a, b) => {
        const da = parseDateSafe(a.date)?.getTime() || 0;
        const db = parseDateSafe(b.date)?.getTime() || 0;
        return da - db; // chronological for installment preview
      });
  }, [sortedExpenses, selectedIds]);

  // Flatten installments for preview (Lần 1, Lần 2, ...)
  const previewInstallments = useMemo(() => {
    const list: Array<{
      amount: number;
      category: string;
      description: string;
      dateMs: number;
      dateLabel: string;
    }> = [];

    selectedTransactions.forEach(tx => {
      if (Array.isArray(tx.mergedEntries) && tx.mergedEntries.length > 0) {
        tx.mergedEntries.forEach(entry => {
          const d = parseDateSafe(entry.date) || parseDateSafe(tx.date);
          list.push({
            amount: Number(entry.amount) || 0,
            category: entry.category || tx.category || '',
            description: entry.description || '',
            dateMs: d ? d.getTime() : 0,
            dateLabel: d ? format(d, 'dd/MM/yyyy') : '—',
          });
        });
      } else {
        const d = parseDateSafe(tx.date);
        list.push({
          amount: Number(tx.amount) || 0,
          category: tx.category || '',
          description: tx.description || '',
          dateMs: d ? d.getTime() : 0,
          dateLabel: d ? format(d, 'dd/MM/yyyy') : '—',
        });
      }
    });

    return list.sort((a, b) => a.dateMs - b.dateMs);
  }, [selectedTransactions]);

  const totalAmount = useMemo(() => {
    return selectedTransactions.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [selectedTransactions]);

  const mergedCategoryOptions = useMemo(() => {
    const set = new Set<string>();
    selectedTransactions.forEach(t => {
      if (t.category?.trim()) set.add(t.category.trim());
    });
    availableCategories.forEach(c => {
      if (c?.trim()) set.add(c.trim());
    });
    expenses.forEach(e => {
      if (e.category?.trim()) set.add(e.category.trim());
    });
    return Array.from(set);
  }, [selectedTransactions, availableCategories, expenses]);

  // Auto-populate consolidated fields from selection unless user manually edited them
  useEffect(() => {
    if (!isOpen || selectedTransactions.length === 0) return;

    if (!editedFlags.category) {
      const firstCat = selectedTransactions.find(t => t.category?.trim())?.category?.trim() || '';
      setCategory(firstCat);
    }

    if (!editedFlags.date) {
      const latestMs = Math.max(
        ...selectedTransactions.map(t => parseDateSafe(t.date)?.getTime() || 0)
      );
      if (latestMs > 0) {
        setDate(format(new Date(latestMs), 'yyyy-MM-dd'));
      }
    }

    if (!editedFlags.campaignId) {
      const withCamp = selectedTransactions.find(t => t.campaignId);
      setCampaignId(withCamp?.campaignId || '');
    }

    if (!editedFlags.description) {
      const parts = previewInstallments.map((item, idx) => {
        const label = item.description?.trim() || item.category?.trim() || `Lần ${idx + 1}`;
        return `Lần ${idx + 1}: ${label} (${formatCurrency(item.amount)})`;
      });
      const autoDesc = `Gộp ${previewInstallments.length} lần chi — ${parts.join(' + ')}`;
      setDescription(autoDesc.slice(0, 450));
    }
  }, [isOpen, selectedTransactions, previewInstallments, editedFlags]);

  const toggleSelect = (id: string) => {
    setErrorMsg(null);
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedTransactions.length < 2) {
      setErrorMsg('Vui lòng chọn ít nhất 2 khoản chi để gộp.');
      return;
    }
    if (!category.trim()) {
      setErrorMsg('Vui lòng nhập hạng mục cho khoản chi sau khi gộp.');
      return;
    }
    if (isSubmitting) return;

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const targetCampaign = campaigns.find(c => c.id === campaignId);
      await mergeExpenseTransactions({
        sourceTransactions: selectedTransactions,
        category: category.trim(),
        description: description.trim(),
        date,
        campaign: targetCampaign ? { id: targetCampaign.id, name: targetCampaign.name } : null,
      });
      onSuccess?.();
      onClose();
    } catch (err) {
      console.error('Lỗi khi gộp khoản chi:', err);
      setErrorMsg('Không thể gộp các khoản chi này. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/60 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          className="bg-white rounded-3xl w-full max-w-4xl shadow-2xl border border-slate-100 max-h-[92vh] flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-slate-100 flex items-start justify-between gap-3 shrink-0 bg-slate-50/70">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0 mt-0.5">
                <GitMerge className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black text-slate-900">
                  Gộp nhiều khoản chi thành 1
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ví dụ: gộp lần 1 đặt cọc + lần 2 thanh toán nốt thành 1 khoản duy nhất mà vẫn lưu đủ chi tiết từng lần trả.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 hover:bg-slate-200/70 rounded-full transition-colors text-slate-400 hover:text-slate-600 min-w-[38px] min-h-[38px] flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
            {/* Left Panel: Expense Picker */}
            <div className="lg:col-span-7 flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-slate-100 p-4 sm:p-5 space-y-3 overflow-hidden">
              <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm túi bóng, đặt cọc, số tiền..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-slate-50/70 focus:bg-white"
                  />
                </div>
                {campaigns.length > 0 && (
                  <select
                    value={campaignFilter}
                    onChange={(e) => setCampaignFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white focus:ring-2 focus:ring-indigo-500 outline-none sm:max-w-[190px]"
                  >
                    <option value="all">Mọi chiến dịch</option>
                    <option value="none">Chưa gắn chiến dịch</option>
                    {campaigns.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 px-1 shrink-0">
                <span className="font-semibold">
                  Chọn ít nhất 2 khoản chi ({filteredExpenses.length} khoản đang hiện)
                </span>
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="text-indigo-600 hover:underline font-bold"
                  >
                    Bỏ chọn ({selectedIds.length})
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto border border-slate-200 rounded-2xl divide-y divide-slate-100 min-h-[180px] max-h-[280px] lg:max-h-none">
                {filteredExpenses.length > 0 ? (
                  filteredExpenses.map(tx => {
                    const isSelected = selectedIds.includes(tx.id);
                    const d = parseDateSafe(tx.date);
                    const mergedCount = tx.mergedEntries?.length || 0;

                    return (
                      <div
                        key={tx.id}
                        onClick={() => toggleSelect(tx.id)}
                        className={cn(
                          "p-3 flex items-start justify-between gap-3 cursor-pointer transition-colors select-none",
                          isSelected ? "bg-indigo-50/80" : "hover:bg-slate-50"
                        )}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className={cn("mt-0.5 shrink-0", isSelected ? "text-indigo-600" : "text-slate-300")}>
                            {isSelected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5" />}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-xs sm:text-sm text-slate-900">
                                {tx.category || 'Khoản chi'}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                {d ? format(d, 'dd/MM/yyyy') : '—'}
                              </span>
                              {mergedCount > 1 && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold">
                                  Đã gộp {mergedCount} lần
                                </span>
                              )}
                              {tx.campaignName && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                                  {tx.campaignName}
                                </span>
                              )}
                            </div>
                            {tx.description && (
                              <p className="text-xs text-slate-500 mt-0.5 line-clamp-2 break-words">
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
                  <div className="p-8 text-center text-slate-400 text-xs space-y-1.5">
                    <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="font-semibold text-slate-600">Không có khoản chi nào phù hợp</p>
                  </div>
                )}
              </div>
            </div>

            {/* Right Panel: Consolidated Summary & Metadata */}
            <div className="lg:col-span-5 flex flex-col min-h-0 p-4 sm:p-5 space-y-3.5 overflow-y-auto bg-slate-50/40">
              {/* Totals & Installment Preview */}
              <div className="bg-white rounded-2xl border border-indigo-100 p-3.5 shadow-xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase">
                    Tổng sau khi gộp ({previewInstallments.length} lần chi)
                  </span>
                  <span className="text-base sm:text-lg font-black text-rose-600">
                    -{formatCurrency(totalAmount)}
                  </span>
                </div>

                {previewInstallments.length > 0 ? (
                  <div className="space-y-1.5 pt-2 border-t border-slate-100 max-h-36 overflow-y-auto pr-1">
                    {previewInstallments.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex items-start justify-between gap-2 text-[11px] bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-bold text-slate-700">
                            <Clock className="w-3 h-3 text-indigo-500 shrink-0" />
                            <span>Lần {idx + 1}</span>
                            <span className="text-slate-400 font-medium">({item.dateLabel})</span>
                          </div>
                          <p className="text-slate-500 truncate mt-0.5">
                            {item.description || item.category || 'Khoản chi'}
                          </p>
                        </div>
                        <span className="font-bold text-rose-600 shrink-0">
                          {formatCurrency(item.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400 italic">
                    Tick chọn ít nhất 2 khoản chi bên cạnh để xem trước lịch sử gộp.
                  </p>
                )}
              </div>

              {/* Consolidated Metadata Form */}
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Hạng mục sau khi gộp <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    list="merge-category-suggestions"
                    value={category}
                    onChange={(e) => {
                      setEditedFlags(prev => ({ ...prev, category: true }));
                      setCategory(e.target.value);
                    }}
                    placeholder="VD: Túi bóng đóng nấm"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-semibold bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                  <datalist id="merge-category-suggestions">
                    {mergedCategoryOptions.map(cat => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      <span>Ngày ghi nhận chính *</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={date}
                      onChange={(e) => {
                        setEditedFlags(prev => ({ ...prev, date: true }));
                        setDate(e.target.value);
                      }}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-medium bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>

                  {campaigns.length > 0 && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
                        <Sprout className="w-3 h-3 text-emerald-600" />
                        <span>Thuộc chiến dịch</span>
                      </label>
                      <select
                        value={campaignId}
                        onChange={(e) => {
                          setEditedFlags(prev => ({ ...prev, campaignId: true }));
                          setCampaignId(e.target.value);
                        }}
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-medium bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                      >
                        <option value="">-- Không gắn chiến dịch --</option>
                        {campaigns.map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Mô tả tổng hợp
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => {
                      setEditedFlags(prev => ({ ...prev, description: true }));
                      setDescription(e.target.value);
                    }}
                    placeholder="VD: Gộp 2 lần chi túi bóng (đặt cọc + thanh toán nốt)"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Footer Buttons */}
              <div className="flex gap-2.5 pt-2 mt-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-xs sm:text-sm transition-all min-h-[44px]"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={selectedTransactions.length < 2 || isSubmitting}
                  className="flex-[1.6] py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-bold text-xs sm:text-sm transition-all shadow-md shadow-indigo-100 min-h-[44px] flex items-center justify-center gap-1.5"
                >
                  <GitMerge className="w-4 h-4" />
                  <span>
                    {isSubmitting
                      ? 'Đang gộp...'
                      : selectedTransactions.length >= 2
                        ? `Gộp ${selectedTransactions.length} khoản (${formatCurrency(totalAmount)})`
                        : 'Chọn ít nhất 2 khoản'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
