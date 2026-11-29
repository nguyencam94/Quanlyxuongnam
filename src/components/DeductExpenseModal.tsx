import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Search,
  Scissors,
  Calendar,
  Sprout,
  AlertCircle,
  ArrowRight,
  Receipt,
  CheckCircle2
} from 'lucide-react';
import { format } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import { Campaign, Transaction } from '../types';
import { deductFromExpenseTransaction } from '../services/firestore';
import { cn, formatCurrency } from '../lib/utils';

interface DeductExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  expenses: Transaction[];
  campaigns?: Campaign[];
  initialSourceTransactionId?: string;
  defaultCampaignId?: string;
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

export const DeductExpenseModal: React.FC<DeductExpenseModalProps> = ({
  isOpen,
  onClose,
  expenses,
  campaigns = [],
  initialSourceTransactionId = '',
  defaultCampaignId = '',
  onSuccess,
}) => {
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [deductAmount, setDeductAmount] = useState<number>(0);
  const [category, setCategory] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [date, setDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
  const [campaignId, setCampaignId] = useState<string>('');
  const [editedFlags, setEditedFlags] = useState({
    category: false,
    description: false,
    date: false,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Eligible source expenses (remaining amount > 0)
  const eligibleSources = useMemo(() => {
    return expenses
      .filter(t => t.type === 'expense' && (Number(t.amount) || 0) > 0)
      .slice()
      .sort((a, b) => {
        const da = parseDateSafe(a.date)?.getTime() || 0;
        const db = parseDateSafe(b.date)?.getTime() || 0;
        return db - da;
      });
  }, [expenses]);

  const filteredSources = useMemo(() => {
    if (!searchQuery.trim()) return eligibleSources;
    const q = searchQuery.toLowerCase().trim();
    return eligibleSources.filter(t =>
      (t.category && t.category.toLowerCase().includes(q)) ||
      (t.description && t.description.toLowerCase().includes(q)) ||
      (t.campaignName && t.campaignName.toLowerCase().includes(q)) ||
      String(t.amount || '').includes(q)
    );
  }, [eligibleSources, searchQuery]);

  const selectedSource = useMemo(() => {
    return eligibleSources.find(t => t.id === selectedSourceId) || null;
  }, [eligibleSources, selectedSourceId]);

  // Reset when modal opens
  useEffect(() => {
    if (isOpen) {
      const initialValid = initialSourceTransactionId &&
        eligibleSources.some(e => e.id === initialSourceTransactionId)
        ? initialSourceTransactionId
        : (eligibleSources[0]?.id || '');

      setSelectedSourceId(initialValid);
      setSearchQuery('');
      setDeductAmount(0);
      setCampaignId(defaultCampaignId || '');
      setEditedFlags({ category: false, description: false, date: false });
      setErrorMsg(null);
      setIsSubmitting(false);
    }
  }, [isOpen, initialSourceTransactionId, defaultCampaignId, eligibleSources]);

  // Sync defaults when source transaction or campaign changes
  useEffect(() => {
    if (!isOpen || !selectedSource) return;

    if (!editedFlags.category) {
      setCategory(selectedSource.category || '');
    }

    if (!editedFlags.date) {
      const srcDate = parseDateSafe(selectedSource.date);
      if (srcDate) {
        setDate(format(srcDate, 'yyyy-MM-dd'));
      }
    }

    if (!editedFlags.description) {
      const targetCamp = campaigns.find(c => c.id === campaignId);
      const srcLabel = selectedSource.category || 'khoản trước';
      const origTotal = selectedSource.originalAmount || selectedSource.amount;
      setDescription(
        targetCamp
          ? `Khấu trừ từ "${srcLabel}" (${formatCurrency(origTotal)}) cho ${targetCamp.name}`
          : `Khấu trừ từ "${srcLabel}" (${formatCurrency(origTotal)})`
      );
    }
  }, [isOpen, selectedSource, campaignId, campaigns, editedFlags]);

  const remainingBefore = Number(selectedSource?.amount || 0);
  const originalSourceAmount = Number(selectedSource?.originalAmount || selectedSource?.amount || 0);
  const numericDeduct = Number(deductAmount) || 0;
  const remainingAfter = Math.max(0, remainingBefore - numericDeduct);
  const isOverBalance = numericDeduct > remainingBefore;

  const handleSelectSource = (tx: Transaction) => {
    setSelectedSourceId(tx.id);
    setErrorMsg(null);
    setEditedFlags({ category: false, description: false, date: false });
    if ((Number(deductAmount) || 0) > (Number(tx.amount) || 0)) {
      setDeductAmount(0);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSource) {
      setErrorMsg('Vui lòng chọn khoản chi gốc để khấu trừ.');
      return;
    }
    if (numericDeduct <= 0) {
      setErrorMsg('Vui lòng nhập số tiền cần khấu trừ lớn hơn 0.');
      return;
    }
    if (numericDeduct > remainingBefore) {
      setErrorMsg(`Số tiền khấu trừ không được vượt quá số dư còn lại (${formatCurrency(remainingBefore)}).`);
      return;
    }
    if (!category.trim()) {
      setErrorMsg('Vui lòng nhập hạng mục cho khoản khấu trừ.');
      return;
    }
    if (isSubmitting) return;

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const targetCampaign = campaigns.find(c => c.id === campaignId);
      await deductFromExpenseTransaction({
        sourceTransactionId: selectedSource.id,
        deductAmount: numericDeduct,
        category: category.trim(),
        description: description.trim(),
        date,
        campaign: targetCampaign ? { id: targetCampaign.id, name: targetCampaign.name } : null,
      });
      onSuccess?.();
      onClose();
    } catch (err: any) {
      console.error('Lỗi khi khấu trừ khoản chi:', err);
      setErrorMsg(err?.message || 'Không thể thực hiện khấu trừ. Vui lòng thử lại.');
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
          <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-slate-100 flex items-start justify-between gap-3 shrink-0 bg-amber-50/50">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                <Scissors className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black text-slate-900">
                  Khấu trừ từ khoản chi trước đó
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Trích một phần từ khoản đã chi (VD: 1 triệu từ tổng 4,4 triệu túi bóng) để hạch toán cho chiến dịch riêng mà <strong>không làm tăng tổng chi chung</strong>.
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
            {/* Left Panel: Pick Source Expense */}
            <div className="lg:col-span-6 flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-slate-100 p-4 sm:p-5 space-y-3 overflow-hidden">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-slate-700 uppercase tracking-wide">
                  1. Chọn khoản chi gốc ({filteredSources.length})
                </span>
              </div>

              <div className="relative shrink-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm túi bóng, nguyên vật liệu, số tiền..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:ring-2 focus:ring-amber-500 outline-none bg-slate-50/70 focus:bg-white"
                />
              </div>

              <div className="flex-1 overflow-y-auto border border-slate-200 rounded-2xl divide-y divide-slate-100 min-h-[160px] max-h-[240px] lg:max-h-none">
                {filteredSources.length > 0 ? (
                  filteredSources.map((tx) => {
                    const isSelected = tx.id === selectedSourceId;
                    const d = parseDateSafe(tx.date);
                    const hasPriorDeductions = (Number(tx.deductedAmount) || 0) > 0;
                    const origAmt = Number(tx.originalAmount || tx.amount);

                    return (
                      <div
                        key={tx.id}
                        onClick={() => handleSelectSource(tx)}
                        className={cn(
                          "p-3 flex items-start justify-between gap-3 cursor-pointer transition-colors select-none",
                          isSelected ? "bg-amber-50/80 ring-1 ring-inset ring-amber-300" : "hover:bg-slate-50"
                        )}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className={cn(
                            "w-4 h-4 rounded-full border-2 mt-0.5 shrink-0 flex items-center justify-center",
                            isSelected ? "border-amber-600 bg-amber-600" : "border-slate-300"
                          )}>
                            {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-xs sm:text-sm text-slate-900">
                                {tx.category || 'Khoản chi'}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                {d ? format(d, 'dd/MM/yyyy') : '—'}
                              </span>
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
                            {hasPriorDeductions && (
                              <p className="text-[10px] font-bold text-amber-700 mt-1">
                                Gốc: {formatCurrency(origAmt)} • Đã trích: {formatCurrency(tx.deductedAmount || 0)}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="text-xs sm:text-sm font-black text-rose-600 block">
                            -{formatCurrency(tx.amount)}
                          </span>
                          <span className="text-[10px] text-slate-400">còn lại</span>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="p-8 text-center text-slate-400 text-xs space-y-1.5">
                    <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="font-semibold text-slate-600">Không có khoản chi nào còn số dư để khấu trừ</p>
                  </div>
                )}
              </div>
            </div>

            {/* Right Panel: Deduction Details & Live Balance Preview */}
            <div className="lg:col-span-6 flex flex-col min-h-0 p-4 sm:p-5 space-y-3.5 overflow-y-auto bg-slate-50/40">
              <span className="text-xs font-black text-slate-700 uppercase tracking-wide">
                2. Thông tin khoản trích khấu trừ
              </span>

              {/* Balance Breakdown Preview Card */}
              {selectedSource && (
                <div className="bg-white rounded-2xl border border-amber-200/80 p-3.5 shadow-xs space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Khoản gốc đang chọn:</span>
                    <span className="font-bold text-slate-900 truncate max-w-[200px]">
                      {selectedSource.category} ({formatCurrency(originalSourceAmount)})
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-center">
                    <div className="bg-slate-50 rounded-xl p-2">
                      <span className="text-[10px] text-slate-500 block font-semibold">Còn lại trước trích</span>
                      <span className="text-xs sm:text-sm font-black text-slate-800">
                        {formatCurrency(remainingBefore)}
                      </span>
                    </div>
                    <div className="bg-amber-50 rounded-xl p-2 border border-amber-200/70">
                      <span className="text-[10px] text-amber-800 block font-semibold">Trích khấu trừ</span>
                      <span className="text-xs sm:text-sm font-black text-amber-700">
                        {formatCurrency(numericDeduct)}
                      </span>
                    </div>
                    <div className="bg-emerald-50 rounded-xl p-2 border border-emerald-200/70">
                      <span className="text-[10px] text-emerald-800 block font-semibold">Khoản gốc sau trích</span>
                      <span className={cn(
                        "text-xs sm:text-sm font-black",
                        isOverBalance ? "text-red-600" : "text-emerald-700"
                      )}>
                        {isOverBalance ? 'Vượt mức!' : formatCurrency(remainingAfter)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-semibold pt-1">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Tổng chi toàn trại giữ nguyên không đổi ({formatCurrency(remainingAfter + numericDeduct)} = {formatCurrency(remainingBefore)}).
                    </span>
                  </div>
                </div>
              )}

              {/* Deduction Amount */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-500 uppercase">
                    Số tiền khấu trừ (VNĐ) <span className="text-red-500">*</span>
                  </label>
                  <span className="text-xs font-black text-amber-700">
                    {formatCurrency(numericDeduct)}
                  </span>
                </div>
                <input
                  type="number"
                  required
                  min="1"
                  max={remainingBefore > 0 ? remainingBefore : undefined}
                  step="1000"
                  inputMode="numeric"
                  value={deductAmount || ''}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setDeductAmount(Number(e.target.value));
                  }}
                  placeholder="VD: 1000000"
                  className={cn(
                    "w-full px-3.5 py-2.5 rounded-xl border text-sm font-bold bg-white outline-none focus:ring-2",
                    isOverBalance
                      ? "border-red-400 focus:ring-red-500 text-red-700"
                      : "border-slate-200 focus:ring-amber-500"
                  )}
                />
                {selectedSource && remainingBefore > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {[
                      { label: '25%', val: Math.round(remainingBefore * 0.25) },
                      { label: '50%', val: Math.round(remainingBefore * 0.5) },
                      { label: '100% còn lại', val: remainingBefore },
                    ].map(chip => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => {
                          setErrorMsg(null);
                          setDeductAmount(chip.val);
                        }}
                        className="px-2 py-0.5 text-[11px] font-bold rounded-lg bg-white hover:bg-amber-50 text-slate-700 hover:text-amber-800 border border-slate-200 transition-colors"
                      >
                        {chip.label} ({formatCurrency(chip.val)})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Target Campaign */}
              {campaigns.length > 0 && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
                    <Sprout className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Tính vào Chiến dịch / Đợt vào nấm</span>
                  </label>
                  <select
                    value={campaignId}
                    onChange={(e) => setCampaignId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
                  >
                    <option value="">-- Không gắn chiến dịch cụ thể --</option>
                    {campaigns.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.location ? `— ${c.location}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Hạng mục khoản trích <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={category}
                    onChange={(e) => {
                      setEditedFlags(prev => ({ ...prev, category: true }));
                      setCategory(e.target.value);
                    }}
                    placeholder="VD: Túi bóng"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-semibold bg-white focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      <span>Ngày hạch toán *</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setEditedFlags(prev => ({ ...prev, date: true }));
                        setDate(format(new Date(), 'yyyy-MM-dd'));
                      }}
                      className="text-[10px] font-bold text-indigo-600 hover:underline"
                    >
                      Hôm nay
                    </button>
                  </div>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => {
                      setEditedFlags(prev => ({ ...prev, date: true }));
                      setDate(e.target.value);
                    }}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-medium bg-white focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>
              </div>
              <p className="text-[10px] text-slate-400 -mt-1.5">
                Mặc định giữ cùng ngày với khoản chi gốc để tổng chi theo tuần/tháng không bị chênh lệch.
              </p>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Ghi chú chi tiết
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => {
                    setEditedFlags(prev => ({ ...prev, description: true }));
                    setDescription(e.target.value);
                  }}
                  placeholder="VD: Khấu trừ 1 triệu túi bóng dùng cho Nhà nấm 1"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:ring-2 focus:ring-amber-500 outline-none resize-none"
                />
              </div>

              {errorMsg && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Footer */}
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
                  disabled={!selectedSource || numericDeduct <= 0 || isOverBalance || isSubmitting}
                  className="flex-[1.6] py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-bold text-xs sm:text-sm transition-all shadow-md shadow-amber-100 min-h-[44px] flex items-center justify-center gap-1.5"
                >
                  <Scissors className="w-4 h-4" />
                  <span>
                    {isSubmitting
                      ? 'Đang khấu trừ...'
                      : numericDeduct > 0 && !isOverBalance
                        ? `Khấu trừ ${formatCurrency(numericDeduct)}`
                        : 'Xác nhận khấu trừ'}
                    {!isSubmitting && numericDeduct > 0 && !isOverBalance && campaignId && (
                      <ArrowRight className="w-3.5 h-3.5 inline ml-1" />
                    )}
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
