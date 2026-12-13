import React, { useState, useMemo, useEffect } from 'react';
import { X, UserCheck, Search, Receipt, CheckCircle2, Sprout } from 'lucide-react';
import { format } from 'date-fns';
import { LaborLog, Transaction, Worker } from '../types';
import { linkExistingTransactionToLabor } from '../services/firestore';
import { cn, formatCurrency } from '../lib/utils';
import { formatLunarShort } from '../lib/lunar';

interface LinkTransactionToLaborModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTransaction?: Transaction | null;
  transactions: Transaction[];
  workers: Worker[];
  laborLogs: LaborLog[];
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

const toDateObj = (val: any): Date => {
  if (!val) return new Date();
  if (val.toDate && typeof val.toDate === 'function') return val.toDate();
  if (val instanceof Date) return isNaN(val.getTime()) ? new Date() : val;
  const d = new Date(val);
  return isNaN(d.getTime()) ? new Date() : d;
};

const isLaborCategory = (cat?: string) => {
  const c = (cat || '').toLowerCase();
  return c.includes('nhân công') || c.includes('lương') || c.includes('thuê công') || c.includes('trả công');
};

export const LinkTransactionToLaborModal: React.FC<LinkTransactionToLaborModalProps> = ({
  isOpen,
  onClose,
  initialTransaction = null,
  transactions = [],
  workers = [],
  laborLogs = []
}) => {
  const hiredWorkers = useMemo(
    () => workers.filter((w) => w.workerType !== 'family'),
    [workers]
  );

  const linkedTxIdSet = useMemo(() => {
    const set = new Set<string>();
    laborLogs.forEach((l) => {
      if (l.linkedTransactionId) set.add(l.linkedTransactionId);
    });
    transactions.forEach((t) => {
      if (t.linkedLaborLogId) set.add(t.id);
    });
    return set;
  }, [laborLogs, transactions]);

  const unlinkedExpenses = useMemo(() => {
    return transactions
      .filter((t) => t.type === 'expense' && (Number(t.amount) || 0) > 0 && !linkedTxIdSet.has(t.id))
      .sort((a, b) => {
        const aLabor = isLaborCategory(a.category) ? 1 : 0;
        const bLabor = isLaborCategory(b.category) ? 1 : 0;
        if (aLabor !== bLabor) return bLabor - aLabor;
        return toDateObj(b.date).getTime() - toDateObj(a.date).getTime();
      });
  }, [transactions, linkedTxIdSet]);

  const [selectedTxId, setSelectedTxId] = useState<string>('');
  const [onlyLaborCat, setOnlyLaborCat] = useState<boolean>(true);
  const [txSearch, setTxSearch] = useState<string>('');
  const [workerId, setWorkerId] = useState<string>('');
  const [customWorkerName, setCustomWorkerName] = useState<string>('');
  const [saveNewWorker, setSaveNewWorker] = useState<boolean>(true);
  const [workdays, setWorkdays] = useState<string>('1');
  const [hours, setHours] = useState<string>('8');
  const [taskName, setTaskName] = useState<string>('Đóng bịch phôi');
  const [quantityDone, setQuantityDone] = useState<string>('');
  const [quantityUnit, setQuantityUnit] = useState<string>('bịch');
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeTransaction = useMemo(() => {
    if (initialTransaction) return initialTransaction;
    return unlinkedExpenses.find((t) => t.id === selectedTxId) || null;
  }, [initialTransaction, unlinkedExpenses, selectedTxId]);

  const filteredUnlinkedExpenses = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    const hasLaborOnly = unlinkedExpenses.some((t) => isLaborCategory(t.category));
    const useOnlyLabor = onlyLaborCat && hasLaborOnly;

    return unlinkedExpenses.filter((t) => {
      if (useOnlyLabor && !isLaborCategory(t.category)) return false;
      if (q) {
        const hay = `${t.category || ''} ${t.description || ''} ${t.campaignName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unlinkedExpenses, onlyLaborCat, txSearch]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const firstActive = hiredWorkers.find((w) => w.status === 'active') || hiredWorkers[0];
    const targetTx = initialTransaction || unlinkedExpenses[0] || null;
    setSelectedTxId(targetTx ? targetTx.id : '');
    setOnlyLaborCat(unlinkedExpenses.some((t) => isLaborCategory(t.category)));
    setTxSearch('');
    setWorkerId(firstActive ? firstActive.id : '');
    setCustomWorkerName('');
    setSaveNewWorker(true);

    const amount = targetTx ? Number(targetTx.amount) || 0 : 0;
    const rate = firstActive?.dailyRate && Number(firstActive.dailyRate) > 0 ? Number(firstActive.dailyRate) : 0;
    const suggestedDays =
      rate > 0 && amount > 0 ? Math.max(0.5, Math.round((amount / rate) * 2) / 2) : 1;

    setWorkdays(String(suggestedDays));
    setHours(String(Math.round(suggestedDays * 8 * 10) / 10));
    setTaskName(targetTx?.description ? targetTx.description.slice(0, 80) : 'Đóng bịch phôi');
    setQuantityDone('');
    setQuantityUnit('bịch');
    setNotes(targetTx?.description || '');
  }, [isOpen, initialTransaction]);

  if (!isOpen) return null;

  const handleWorkerChange = (nextWorkerId: string) => {
    setWorkerId(nextWorkerId);
    const found = hiredWorkers.find((w) => w.id === nextWorkerId);
    if (found && activeTransaction) {
      const rate = Number(found.dailyRate) || 0;
      const amount = Number(activeTransaction.amount) || 0;
      if (rate > 0 && amount > 0) {
        const suggestedDays = Math.max(0.5, Math.round((amount / rate) * 2) / 2);
        setWorkdays(String(suggestedDays));
        setHours(String(Math.round(suggestedDays * 8 * 10) / 10));
      }
    }
  };

  const handleSelectTxFromList = (tx: Transaction) => {
    setSelectedTxId(tx.id);
    setNotes(tx.description || '');
    if (tx.description) {
      setTaskName(tx.description.slice(0, 80));
    }
    const found = hiredWorkers.find((w) => w.id === workerId);
    const rate = found ? Number(found.dailyRate) || 0 : 0;
    const amount = Number(tx.amount) || 0;
    if (rate > 0 && amount > 0) {
      const suggestedDays = Math.max(0.5, Math.round((amount / rate) * 2) / 2);
      setWorkdays(String(suggestedDays));
      setHours(String(Math.round(suggestedDays * 8 * 10) / 10));
    }
  };

  const parsedDays = Math.max(0.1, Number(workdays) || 1);
  const txAmount = activeTransaction ? Number(activeTransaction.amount) || 0 : 0;
  const impliedDailyRate = parsedDays > 0 ? Math.round(txAmount / parsedDays) : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!activeTransaction) {
      setErrorMsg('Vui lòng chọn một khoản chi trong Sổ Thu Chi.');
      return;
    }

    const pickedWorker = hiredWorkers.find((w) => w.id === workerId);
    const resolvedName = pickedWorker ? pickedWorker.name : customWorkerName.trim();
    if (!resolvedName) {
      setErrorMsg('Vui lòng chọn nhân công hoặc nhập tên nhân công.');
      return;
    }

    if (!taskName.trim()) {
      setErrorMsg('Vui lòng nhập công việc đã thực hiện.');
      return;
    }

    setIsSubmitting(true);
    try {
      await linkExistingTransactionToLabor({
        transactionId: activeTransaction.id,
        workerId: pickedWorker ? pickedWorker.id : null,
        workerName: resolvedName,
        workdays: parsedDays,
        hours: hours ? Number(hours) : null,
        taskName: taskName.trim(),
        quantityDone: quantityDone ? Number(quantityDone) : null,
        quantityUnit: quantityDone ? quantityUnit : null,
        notes: notes.trim() || null,
        createNewWorker: !pickedWorker && saveNewWorker,
        newWorkerDailyRate: impliedDailyRate
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Không thể gán khoản chi vào nhân công.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-xl p-5 sm:p-6 shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-emerald-600" />
              Gán khoản chi Thu Chi vào Nhân công
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Lấy dữ liệu đã trả tiền trong Sổ Thu Chi gán cho nhân công thuê ngoài (không tạo trùng khoản chi)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-700 min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Step 1: Transaction Picker (when not preselected) or Summary */}
          {!initialTransaction ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-700">
                  1. Chọn khoản chi đã trả từ Sổ Thu Chi *
                </label>
                {unlinkedExpenses.some((t) => isLaborCategory(t.category)) && (
                  <button
                    type="button"
                    onClick={() => setOnlyLaborCat((v) => !v)}
                    className="text-[11px] font-semibold text-emerald-700 hover:underline"
                  >
                    {onlyLaborCat ? 'Xem tất cả khoản chi chưa gán' : 'Chỉ hiện mục Nhân công'}
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Tìm theo hạng mục, mô tả, chiến dịch..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm min-h-[40px]"
                />
              </div>

              <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {filteredUnlinkedExpenses.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-400">
                    Không còn khoản chi nào chưa gán vào nhân công.
                  </div>
                ) : (
                  filteredUnlinkedExpenses.map((tx) => {
                    const isSelected = activeTransaction?.id === tx.id;
                    const txDate = toDateObj(tx.date);
                    return (
                      <button
                        key={tx.id}
                        type="button"
                        onClick={() => handleSelectTxFromList(tx)}
                        className={cn(
                          'w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors',
                          isSelected ? 'bg-emerald-50/90' : 'hover:bg-slate-50'
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-xs text-slate-900">{tx.category}</span>
                            <span className="text-slate-300">·</span>
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {format(txDate, 'dd/MM/yyyy')} ({formatLunarShort(txDate)})
                            </span>
                            {tx.campaignName && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="text-[11px] font-medium text-emerald-700">{tx.campaignName}</span>
                              </>
                            )}
                          </div>
                          {tx.description && (
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">{tx.description}</p>
                          )}
                        </div>
                        <div className="text-right shrink-0 flex items-center gap-2">
                          <span className="font-bold text-xs sm:text-sm text-rose-600 tabular-nums">
                            {formatCurrency(tx.amount)}
                          </span>
                          {isSelected && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-rose-600" />
                  Khoản chi đang gán
                </span>
                <span className="text-base font-bold text-rose-600 tabular-nums">
                  {formatCurrency(activeTransaction?.amount || 0)}
                </span>
              </div>
              <div className="text-xs text-slate-700 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-bold text-slate-900">{activeTransaction?.category}</span>
                <span className="text-slate-300">·</span>
                <span className="tabular-nums">
                  {format(toDateObj(activeTransaction?.date), 'dd/MM/yyyy')} (
                  {formatLunarShort(toDateObj(activeTransaction?.date))})
                </span>
                {activeTransaction?.campaignName && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                      <Sprout className="w-3 h-3" />
                      {activeTransaction.campaignName}
                    </span>
                  </>
                )}
              </div>
              {activeTransaction?.description && (
                <p className="text-xs text-slate-500">{activeTransaction.description}</p>
              )}
            </div>
          )}

          {/* Step 2: Select Hired Worker */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700">
              Trỏ tới Nhân công thuê ngoài *
            </label>
            {hiredWorkers.length > 0 && (
              <select
                value={workerId}
                onChange={(e) => handleWorkerChange(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium bg-white min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">-- Nhập tên nhân công mới --</option>
                {hiredWorkers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                    {Number(w.dailyRate) > 0 ? ` (${formatCurrency(w.dailyRate)}/công)` : ''}
                  </option>
                ))}
              </select>
            )}

            {!workerId && (
              <div className="space-y-2">
                <input
                  type="text"
                  required={!workerId}
                  value={customWorkerName}
                  onChange={(e) => setCustomWorkerName(e.target.value)}
                  placeholder="VD: Anh Tám, Chú Bảy..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveNewWorker}
                    onChange={(e) => setSaveNewWorker(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600"
                  />
                  <span>Lưu thành nhân công thuê ngoài mới trong Danh sách nhân sự</span>
                </label>
              </div>
            )}
          </div>

          {/* Step 3: Task & Workdays */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Công việc thực hiện *</label>
            <input
              type="text"
              required
              value={taskName}
              onChange={(e) => setTaskName(e.target.value)}
              placeholder="VD: Đóng bịch phôi, Cấy meo, Thu hái..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {COMMON_TASKS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTaskName(t)}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors',
                    taskName === t
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  )}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Số công *</label>
              <input
                type="number"
                step="any"
                min="0.1"
                max="31"
                required
                value={workdays}
                onChange={(e) => {
                  setWorkdays(e.target.value);
                  const d = Number(e.target.value);
                  if (d > 0) setHours(String(Math.round(d * 8 * 10) / 10));
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Số giờ</label>
              <input
                type="number"
                step="any"
                min="0"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Khối lượng xong</label>
              <input
                type="number"
                step="any"
                min="0"
                value={quantityDone}
                onChange={(e) => setQuantityDone(e.target.value)}
                placeholder="VD: 2000"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Đơn vị</label>
              <select
                value={quantityUnit}
                onChange={(e) => setQuantityUnit(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white min-h-[44px]"
              >
                {QUANTITY_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {activeTransaction && (
            <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs text-emerald-900 flex items-center justify-between gap-2 tabular-nums">
              <span>Đơn giá quy đổi theo khoản chi này:</span>
              <strong className="text-emerald-800">{formatCurrency(impliedDailyRate)} / công</strong>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Ghi chú</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ghi chú thêm cho nhật ký công..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px]"
            />
          </div>

          {errorMsg && (
            <p className="text-xs font-semibold text-rose-600 bg-rose-50 p-2.5 rounded-xl border border-rose-200">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 min-h-[44px]"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !activeTransaction}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 min-h-[44px]"
            >
              {isSubmitting ? 'Đang gán...' : 'Gán vào Nhân công'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
