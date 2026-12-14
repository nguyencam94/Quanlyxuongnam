import { 
  collection, 
  onSnapshot, 
  query, 
  orderBy, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc, 
  Timestamp,
  where,
  writeBatch,
  runTransaction
} from 'firebase/firestore';
import { db, auth } from '../firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: any;
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Transactions
export const subscribeTransactions = (callback: (data: any[]) => void) => {
  const q = query(collection(db, 'transactions'), orderBy('date', 'desc'));
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  }, (error) => handleFirestoreError(error, OperationType.LIST, 'transactions'));
};

export const addTransaction = async (data: any) => {
  try {
    return await addDoc(collection(db, 'transactions'), {
      ...data,
      date: Timestamp.fromDate(new Date(data.date)),
      createdBy: auth.currentUser?.uid
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'transactions');
  }
};

export const updateTransaction = async (transactionId: string, data: any) => {
  try {
    const transRef = doc(db, 'transactions', transactionId);
    let dateVal: Timestamp;
    if (data.date?.toDate) {
      dateVal = data.date;
    } else if (data.date instanceof Date) {
      dateVal = Timestamp.fromDate(data.date);
    } else if (typeof data.date === 'string') {
      const parts = data.date.split('-');
      if (parts.length === 3) {
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 12, 0, 0);
        dateVal = Timestamp.fromDate(d);
      } else {
        dateVal = Timestamp.fromDate(new Date(data.date));
      }
    } else {
      dateVal = Timestamp.now();
    }

    const updatePayload: any = {
      type: data.type,
      amount: Number(data.amount),
      category: data.category || '',
      description: data.description || '',
      date: dateVal
    };

    if (data.type === 'expense' && data.planId) {
      updatePayload.planId = data.planId;
      updatePayload.planTitle = data.planTitle || '';
    } else {
      updatePayload.planId = null;
      updatePayload.planTitle = null;
    }

    if (data.campaignId) {
      updatePayload.campaignId = data.campaignId;
      updatePayload.campaignName = data.campaignName || '';
    } else if (data.campaignId === null || data.campaignId === '') {
      updatePayload.campaignId = null;
      updatePayload.campaignName = null;
    }

    if (data.budgetItemId) {
      updatePayload.budgetItemId = data.budgetItemId;
    }

    if (data.linkedLaborLogId) {
      await runTransaction(db, async (transaction) => {
        const logRef = doc(db, 'laborLogs', data.linkedLaborLogId);
        const logSnap = await transaction.get(logRef);
        transaction.update(transRef, updatePayload);
        if (logSnap.exists()) {
          const logData = logSnap.data();
          const workdays = Number(logData.workdays) || 1;
          const nextCost = Math.max(0, Math.round(Number(data.amount) || 0));
          transaction.update(logRef, {
            totalCost: nextCost,
            dailyRate: workdays > 0 ? Math.round(nextCost / workdays) : 0,
            date: dateVal,
            campaignId: updatePayload.campaignId ?? null,
            campaignName: updatePayload.campaignName ?? null,
          });
        }
      });
    } else {
      await updateDoc(transRef, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `transactions/${transactionId}`);
  }
};

export const deleteTransaction = async (transactionId: string) => {
  try {
    await deleteDoc(doc(db, 'transactions', transactionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `transactions/${transactionId}`);
  }
};

export const assignTransactionsToCampaign = async (
  transactionIds: string[],
  campaign: { id: string; name: string } | null
) => {
  if (!transactionIds || transactionIds.length === 0) return;
  try {
    const chunkSize = 400;
    for (let i = 0; i < transactionIds.length; i += chunkSize) {
      const chunk = transactionIds.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach((txId) => {
        const transRef = doc(db, 'transactions', txId);
        batch.update(transRef, {
          campaignId: campaign ? campaign.id : null,
          campaignName: campaign ? campaign.name : null
        });
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'transactions/assign-campaign');
  }
};

const toSafeDate = (val: any): Date => {
  if (!val) return new Date();
  if (val.toDate && typeof val.toDate === 'function') return val.toDate();
  if (val instanceof Date) return isNaN(val.getTime()) ? new Date() : val;
  if (typeof val === 'string') {
    const dateOnlyMatch = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnlyMatch) {
      return new Date(
        parseInt(dateOnlyMatch[1], 10),
        parseInt(dateOnlyMatch[2], 10) - 1,
        parseInt(dateOnlyMatch[3], 10),
        12, 0, 0
      );
    }
    const d = new Date(val);
    return isNaN(d.getTime()) ? new Date() : d;
  }
  return new Date();
};

export const mergeExpenseTransactions = async (params: {
  sourceTransactions: any[];
  category: string;
  description: string;
  date: string;
  campaign?: { id: string; name: string } | null;
}) => {
  const { sourceTransactions, category, description, date, campaign } = params;
  if (!sourceTransactions || sourceTransactions.length < 2) return;

  try {
    // Flatten any previously merged transactions so installment history remains clean
    const flattenedEntries: any[] = [];
    sourceTransactions.forEach((tx) => {
      if (Array.isArray(tx.mergedEntries) && tx.mergedEntries.length > 0) {
        tx.mergedEntries.forEach((entry: any) => {
          flattenedEntries.push({
            amount: Number(entry.amount) || 0,
            category: entry.category || tx.category || '',
            description: entry.description || '',
            date: entry.date || toSafeDate(tx.date).toISOString(),
            campaignId: entry.campaignId ?? tx.campaignId ?? null,
            campaignName: entry.campaignName ?? tx.campaignName ?? null,
            planId: entry.planId ?? tx.planId ?? null,
            planTitle: entry.planTitle ?? tx.planTitle ?? null,
            budgetItemId: entry.budgetItemId ?? tx.budgetItemId ?? null,
          });
        });
      } else {
        flattenedEntries.push({
          amount: Number(tx.amount) || 0,
          category: tx.category || '',
          description: tx.description || '',
          date: toSafeDate(tx.date).toISOString(),
          campaignId: tx.campaignId ?? null,
          campaignName: tx.campaignName ?? null,
          planId: tx.planId ?? null,
          planTitle: tx.planTitle ?? null,
          budgetItemId: tx.budgetItemId ?? null,
        });
      }
    });

    // Chronological order (Lần 1 -> Lần 2 -> ...)
    flattenedEntries.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const totalAmount = flattenedEntries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const mergedDate = toSafeDate(date);

    // Inherit planId/budgetItemId if all or single source had one
    const firstWithPlan = sourceTransactions.find(t => t.planId);
    const firstWithBudget = sourceTransactions.find(t => t.budgetItemId);

    const newTxPayload: any = {
      type: 'expense',
      amount: totalAmount,
      category: category.trim() || sourceTransactions[0]?.category || 'Khoản chi gộp',
      description: description.trim(),
      date: Timestamp.fromDate(mergedDate),
      mergedEntries: flattenedEntries,
      createdBy: auth.currentUser?.uid || sourceTransactions[0]?.createdBy || '',
    };

    if (campaign) {
      newTxPayload.campaignId = campaign.id;
      newTxPayload.campaignName = campaign.name;
    } else {
      newTxPayload.campaignId = null;
      newTxPayload.campaignName = null;
    }

    if (firstWithPlan) {
      newTxPayload.planId = firstWithPlan.planId;
      newTxPayload.planTitle = firstWithPlan.planTitle || '';
    }
    if (firstWithBudget) {
      newTxPayload.budgetItemId = firstWithBudget.budgetItemId;
    }

    const batch = writeBatch(db);
    const newDocRef = doc(collection(db, 'transactions'));
    batch.set(newDocRef, newTxPayload);

    sourceTransactions.forEach((tx) => {
      batch.delete(doc(db, 'transactions', tx.id));
    });

    await batch.commit();
    return newDocRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'transactions/merge-expenses');
  }
};

export const unmergeExpenseTransaction = async (mergedTx: any) => {
  if (!mergedTx || !Array.isArray(mergedTx.mergedEntries) || mergedTx.mergedEntries.length < 2) {
    return;
  }
  try {
    const batch = writeBatch(db);

    mergedTx.mergedEntries.forEach((entry: any) => {
      const restoredRef = doc(collection(db, 'transactions'));
      const payload: any = {
        type: 'expense',
        amount: Number(entry.amount) || 0,
        category: entry.category || mergedTx.category || 'Khoản chi',
        description: entry.description || '',
        date: Timestamp.fromDate(toSafeDate(entry.date)),
        campaignId: entry.campaignId !== undefined ? entry.campaignId : (mergedTx.campaignId ?? null),
        campaignName: entry.campaignName !== undefined ? entry.campaignName : (mergedTx.campaignName ?? null),
        createdBy: auth.currentUser?.uid || mergedTx.createdBy || '',
      };
      if (entry.planId) {
        payload.planId = entry.planId;
        payload.planTitle = entry.planTitle || '';
      }
      if (entry.budgetItemId) {
        payload.budgetItemId = entry.budgetItemId;
      }
      batch.set(restoredRef, payload);
    });

    batch.delete(doc(db, 'transactions', mergedTx.id));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `transactions/unmerge/${mergedTx.id}`);
  }
};

export const deductFromExpenseTransaction = async (params: {
  sourceTransactionId: string;
  deductAmount: number;
  category: string;
  description: string;
  date: string;
  campaign?: { id: string; name: string } | null;
}) => {
  const { sourceTransactionId, deductAmount, category, description, date, campaign } = params;
  const parsedAmount = Number(deductAmount);
  if (!sourceTransactionId || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    throw new Error('Số tiền khấu trừ phải lớn hơn 0.');
  }

  try {
    const newChildId = await runTransaction(db, async (transaction) => {
      const sourceRef = doc(db, 'transactions', sourceTransactionId);
      const sourceSnap = await transaction.get(sourceRef);
      if (!sourceSnap.exists()) {
        throw new Error('Không tìm thấy khoản chi gốc để khấu trừ.');
      }

      const sourceData = sourceSnap.data();
      if (sourceData.type !== 'expense') {
        throw new Error('Chỉ có thể khấu trừ từ một khoản chi.');
      }

      const currentRemaining = Number(sourceData.amount) || 0;
      if (parsedAmount > currentRemaining) {
        throw new Error('Số tiền khấu trừ vượt quá số dư còn lại của khoản chi gốc.');
      }

      const originalAmount =
        typeof sourceData.originalAmount === 'number' && sourceData.originalAmount > 0
          ? sourceData.originalAmount
          : currentRemaining;
      const nextRemaining = Math.max(0, currentRemaining - parsedAmount);
      const nextDeductedAmount = (Number(sourceData.deductedAmount) || 0) + parsedAmount;
      const existingDeductions = Array.isArray(sourceData.deductions) ? sourceData.deductions : [];

      const childRef = doc(collection(db, 'transactions'));
      const childDate = toSafeDate(date);
      const cleanCategory = category.trim() || sourceData.category || 'Khoản chi khấu trừ';
      const cleanDescription = description.trim();

      const deductionEntry = {
        childTransactionId: childRef.id,
        amount: parsedAmount,
        category: cleanCategory,
        description: cleanDescription,
        date: childDate.toISOString(),
        campaignId: campaign ? campaign.id : null,
        campaignName: campaign ? campaign.name : null,
      };

      const childPayload: any = {
        type: 'expense',
        amount: parsedAmount,
        category: cleanCategory,
        description: cleanDescription,
        date: Timestamp.fromDate(childDate),
        campaignId: campaign ? campaign.id : null,
        campaignName: campaign ? campaign.name : null,
        deductedFromId: sourceTransactionId,
        deductedFromCategory: sourceData.category || 'Khoản chi gốc',
        deductedFromOriginalAmount: originalAmount,
        createdBy: auth.currentUser?.uid || sourceData.createdBy || '',
      };

      transaction.update(sourceRef, {
        amount: nextRemaining,
        originalAmount,
        deductedAmount: nextDeductedAmount,
        deductions: [...existingDeductions, deductionEntry],
      });

      transaction.set(childRef, childPayload);
      return childRef.id;
    });

    return newChildId;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('khấu trừ') || error.message.includes('khoản chi'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `transactions/deduct/${sourceTransactionId}`);
  }
};

export const revertExpenseDeduction = async (params: {
  childTransactionId: string;
  deductedFromId?: string | null;
  fallbackAmount?: number;
}) => {
  const { childTransactionId, deductedFromId, fallbackAmount } = params;
  if (!childTransactionId) return;

  try {
    await runTransaction(db, async (transaction) => {
      const childRef = doc(db, 'transactions', childTransactionId);
      const childSnap = await transaction.get(childRef);
      const childData = childSnap.exists() ? childSnap.data() : null;

      const parentId = childData?.deductedFromId || deductedFromId;
      let parentRef: any = null;
      let parentSnap: any = null;

      if (parentId) {
        parentRef = doc(db, 'transactions', parentId);
        parentSnap = await transaction.get(parentRef);
      }

      if (parentSnap && parentSnap.exists()) {
        const parentData = parentSnap.data();
        const existingDeductions = Array.isArray(parentData.deductions) ? parentData.deductions : [];
        const matchedEntry = existingDeductions.find(
          (d: any) => d.childTransactionId === childTransactionId
        );

        const refundAmount = Number(
          childData?.amount ?? matchedEntry?.amount ?? fallbackAmount ?? 0
        );
        const deductedEntryAmount = Number(matchedEntry?.amount ?? refundAmount);
        const nextDeductions = existingDeductions.filter(
          (d: any) => d.childTransactionId !== childTransactionId
        );
        const nextAmount = (Number(parentData.amount) || 0) + refundAmount;
        const nextDeductedAmount = Math.max(
          0,
          (Number(parentData.deductedAmount) || 0) - deductedEntryAmount
        );

        transaction.update(parentRef, {
          amount: nextAmount,
          deductedAmount: nextDeductedAmount,
          deductions: nextDeductions,
        });
      }

      if (childSnap.exists()) {
        transaction.delete(childRef);
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `transactions/revert-deduct/${childTransactionId}`);
  }
};

// Orders
export const subscribeOrders = (callback: (data: any[]) => void) => {
  const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'));
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  }, (error) => handleFirestoreError(error, OperationType.LIST, 'orders'));
};

export const addOrder = async (data: any) => {
  try {
    const orderData = { ...data };
    if (data.orderTime && typeof data.orderTime === 'string') {
      orderData.orderTime = Timestamp.fromDate(new Date(data.orderTime));
    } else {
      orderData.orderTime = Timestamp.now();
    }
    return await addDoc(collection(db, 'orders'), {
      ...orderData,
      createdAt: Timestamp.now(),
      createdBy: auth.currentUser?.uid
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'orders');
  }
};

export const updateOrderStatus = async (orderId: string, status: string) => {
  try {
    const orderRef = doc(db, 'orders', orderId);
    await updateDoc(orderRef, { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
  }
};

// Workers
export const subscribeWorkers = (callback: (data: any[]) => void) => {
  const q = query(collection(db, 'workers'), orderBy('name', 'asc'));
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  }, (error) => handleFirestoreError(error, OperationType.LIST, 'workers'));
};

export const addWorker = async (data: any) => {
  try {
    const payload = {
      name: String(data.name || '').trim(),
      role: String(data.role || '').trim(),
      workerType: data.workerType === 'family' ? 'family' : 'hired',
      phone: String(data.phone || '').trim(),
      salary: Number(data.salary) || 0,
      dailyRate: Number(data.dailyRate) || 0,
      notes: String(data.notes || '').trim(),
      status: data.status === 'inactive' ? 'inactive' : 'active',
      createdBy: auth.currentUser?.uid || ''
    };
    return await addDoc(collection(db, 'workers'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'workers');
  }
};

export const updateWorker = async (workerId: string, data: any) => {
  try {
    const workerRef = doc(db, 'workers', workerId);
    const payload: any = {
      name: String(data.name || '').trim(),
      role: String(data.role || '').trim(),
      workerType: data.workerType === 'family' ? 'family' : 'hired',
      phone: String(data.phone || '').trim(),
      salary: Number(data.salary) || 0,
      dailyRate: Number(data.dailyRate) || 0,
      notes: String(data.notes || '').trim(),
      status: data.status === 'inactive' ? 'inactive' : 'active',
    };
    await updateDoc(workerRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workers/${workerId}`);
  }
};

export const deleteWorker = async (workerId: string) => {
  try {
    await deleteDoc(doc(db, 'workers', workerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workers/${workerId}`);
  }
};

// Labor Logs (Chấm công thuê ngoài & công gia đình)
export const subscribeLaborLogs = (callback: (data: any[]) => void) => {
  const q = query(collection(db, 'laborLogs'), orderBy('date', 'desc'));
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  }, (error) => handleFirestoreError(error, OperationType.LIST, 'laborLogs'));
};

export const addLaborLog = async (data: {
  workerId?: string | null;
  workerName: string;
  workerType: 'hired' | 'family';
  date: string | Date;
  workdays: number;
  hours?: number | null;
  dailyRate?: number;
  totalCost?: number;
  taskName: string;
  quantityDone?: number | null;
  quantityUnit?: string | null;
  campaignId?: string | null;
  campaignName?: string | null;
  planId?: string | null;
  planTitle?: string | null;
  recordExpense?: boolean;
  txCategory?: string | null;
  txDescription?: string | null;
  notes?: string | null;
}) => {
  try {
    const isHired = data.workerType === 'hired';
    const workdays = Math.max(0.1, Number(data.workdays) || 1);
    const dailyRate = isHired ? Math.max(0, Number(data.dailyRate) || 0) : 0;
    const computedCost = isHired
      ? Math.max(0, Math.round(data.totalCost !== undefined ? Number(data.totalCost) : workdays * dailyRate))
      : 0;
    const shouldRecordExpense = isHired && Boolean(data.recordExpense) && computedCost > 0;
    const logDate = toSafeDate(data.date);
    const uid = auth.currentUser?.uid || '';
    const cleanWorkerName = String(data.workerName || '').trim();
    const cleanTaskName = String(data.taskName || '').trim();

    const batch = writeBatch(db);
    const logRef = doc(collection(db, 'laborLogs'));
    let linkedTransactionId: string | null = null;

    if (shouldRecordExpense) {
      const txRef = doc(collection(db, 'transactions'));
      linkedTransactionId = txRef.id;
      const qtyPart = data.quantityDone && Number(data.quantityDone) > 0
        ? ` · ${Number(data.quantityDone).toLocaleString()} ${data.quantityUnit || 'bịch'}`
        : '';
      const defaultTxDesc = `Công thuê ngoài: ${cleanWorkerName} (${workdays} công · ${cleanTaskName}${qtyPart})`;

      const txPayload: any = {
        type: 'expense',
        amount: computedCost,
        category: data.txCategory?.trim() || 'Nhân công',
        description: data.txDescription !== undefined && data.txDescription !== null ? String(data.txDescription).trim() : defaultTxDesc,
        date: Timestamp.fromDate(logDate),
        campaignId: data.campaignId || null,
        campaignName: data.campaignName || null,
        linkedLaborLogId: logRef.id,
        workerId: data.workerId || null,
        workerName: cleanWorkerName,
        laborWorkdays: workdays,
        laborTaskName: cleanTaskName,
        createdBy: uid
      };

      if (data.planId) {
        txPayload.planId = data.planId;
        txPayload.planTitle = data.planTitle || '';
      }

      batch.set(txRef, txPayload);
    }

    const logPayload: any = {
      workerId: data.workerId || null,
      workerName: cleanWorkerName,
      workerType: isHired ? 'hired' : 'family',
      date: Timestamp.fromDate(logDate),
      workdays,
      hours: data.hours !== undefined && data.hours !== null && Number(data.hours) > 0 ? Number(data.hours) : null,
      dailyRate,
      totalCost: computedCost,
      taskName: cleanTaskName,
      quantityDone: data.quantityDone !== undefined && data.quantityDone !== null && Number(data.quantityDone) > 0 ? Number(data.quantityDone) : null,
      quantityUnit: data.quantityUnit ? String(data.quantityUnit).trim() : null,
      campaignId: data.campaignId || null,
      campaignName: data.campaignName || null,
      recordExpense: shouldRecordExpense,
      linkedTransactionId,
      notes: data.notes ? String(data.notes).trim() : null,
      createdBy: uid,
      createdAt: Timestamp.now()
    };

    batch.set(logRef, logPayload);
    await batch.commit();
    return logRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'laborLogs');
  }
};

export const linkExistingTransactionToLabor = async (params: {
  transactionId: string;
  workerId?: string | null;
  workerName: string;
  workdays: number;
  hours?: number | null;
  taskName: string;
  quantityDone?: number | null;
  quantityUnit?: string | null;
  notes?: string | null;
  createNewWorker?: boolean;
  newWorkerRole?: string;
  newWorkerDailyRate?: number;
}) => {
  const {
    transactionId,
    workerId,
    workerName,
    workdays,
    hours,
    taskName,
    quantityDone,
    quantityUnit,
    notes,
    createNewWorker,
    newWorkerRole,
    newWorkerDailyRate
  } = params;

  const cleanWorkerName = String(workerName || '').trim();
  const cleanTaskName = String(taskName || '').trim();
  if (!transactionId || !cleanWorkerName || !cleanTaskName) {
    throw new Error('Thiếu thông tin khoản chi, nhân công hoặc công việc.');
  }

  const parsedWorkdays = Math.max(0.1, Number(workdays) || 1);
  const uid = auth.currentUser?.uid || '';

  try {
    const newLogId = await runTransaction(db, async (transaction) => {
      const txRef = doc(db, 'transactions', transactionId);
      const txSnap = await transaction.get(txRef);
      if (!txSnap.exists()) {
        throw new Error('Không tìm thấy khoản chi trong Sổ Thu Chi.');
      }

      const txData = txSnap.data();
      if (txData.type !== 'expense') {
        throw new Error('Chỉ có thể gán khoản chi tiền cho nhân công.');
      }

      const amount = Math.max(0, Math.round(Number(txData.amount) || 0));
      const dailyRate = parsedWorkdays > 0 ? Math.round(amount / parsedWorkdays) : 0;

      let resolvedWorkerId: string | null = workerId || null;
      if (!resolvedWorkerId && createNewWorker) {
        const workerRef = doc(collection(db, 'workers'));
        resolvedWorkerId = workerRef.id;
        transaction.set(workerRef, {
          name: cleanWorkerName,
          role: (newWorkerRole || 'Nhân công thuê ngoài').trim(),
          workerType: 'hired',
          phone: '',
          salary: 0,
          dailyRate: Math.max(0, Math.round(Number(newWorkerDailyRate ?? dailyRate) || 0)),
          notes: '',
          status: 'active',
          createdBy: uid
        });
      }

      const logRef = doc(collection(db, 'laborLogs'));
      const txDate = txData.date?.toDate ? txData.date : Timestamp.fromDate(toSafeDate(txData.date));

      transaction.set(logRef, {
        workerId: resolvedWorkerId,
        workerName: cleanWorkerName,
        workerType: 'hired',
        date: txDate,
        workdays: parsedWorkdays,
        hours: hours !== undefined && hours !== null && Number(hours) > 0 ? Number(hours) : null,
        dailyRate,
        totalCost: amount,
        taskName: cleanTaskName,
        quantityDone: quantityDone !== undefined && quantityDone !== null && Number(quantityDone) > 0 ? Number(quantityDone) : null,
        quantityUnit: quantityUnit ? String(quantityUnit).trim() : null,
        campaignId: txData.campaignId || null,
        campaignName: txData.campaignName || null,
        recordExpense: true,
        linkedTransactionId: transactionId,
        notes: notes ? String(notes).trim() : (txData.description || null),
        createdBy: uid,
        createdAt: Timestamp.now()
      });

      transaction.update(txRef, {
        linkedLaborLogId: logRef.id,
        workerId: resolvedWorkerId,
        workerName: cleanWorkerName,
        laborWorkdays: parsedWorkdays,
        laborTaskName: cleanTaskName
      });

      return logRef.id;
    });

    return newLogId;
  } catch (error) {
    if (error instanceof Error && (error.message.includes('khoản chi') || error.message.includes('nhân công'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `transactions/link-labor/${transactionId}`);
  }
};

export const unlinkTransactionFromLabor = async (params: {
  transactionId: string;
  laborLogId?: string | null;
  deleteLaborLogEntry?: boolean;
}) => {
  const { transactionId, laborLogId, deleteLaborLogEntry } = params;
  if (!transactionId) return;

  try {
    await runTransaction(db, async (transaction) => {
      const txRef = doc(db, 'transactions', transactionId);
      const txSnap = await transaction.get(txRef);
      const txData = txSnap.exists() ? txSnap.data() : null;
      const targetLogId = laborLogId || txData?.linkedLaborLogId || null;

      let logRef: any = null;
      let logSnap: any = null;
      if (targetLogId) {
        logRef = doc(db, 'laborLogs', targetLogId);
        logSnap = await transaction.get(logRef);
      }

      if (txSnap.exists()) {
        transaction.update(txRef, {
          linkedLaborLogId: null,
          workerId: null,
          workerName: null,
          laborWorkdays: null,
          laborTaskName: null
        });
      }

      if (logSnap && logSnap.exists()) {
        if (deleteLaborLogEntry) {
          transaction.delete(logRef);
        } else {
          transaction.update(logRef, {
            linkedTransactionId: null,
            recordExpense: false
          });
        }
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `transactions/unlink-labor/${transactionId}`);
  }
};

export const deleteTransactionWithLabor = async (params: {
  transactionId: string;
  linkedLaborLogId?: string | null;
  alsoDeleteLaborLog?: boolean;
}) => {
  const { transactionId, linkedLaborLogId, alsoDeleteLaborLog } = params;
  if (!transactionId) return;

  try {
    await runTransaction(db, async (transaction) => {
      const txRef = doc(db, 'transactions', transactionId);
      const txSnap = await transaction.get(txRef);
      const txData = txSnap.exists() ? txSnap.data() : null;
      const targetLogId = linkedLaborLogId || txData?.linkedLaborLogId || null;

      let logRef: any = null;
      let logSnap: any = null;
      if (targetLogId) {
        logRef = doc(db, 'laborLogs', targetLogId);
        logSnap = await transaction.get(logRef);
      }

      if (txSnap.exists()) {
        transaction.delete(txRef);
      }

      if (logSnap && logSnap.exists()) {
        if (alsoDeleteLaborLog) {
          transaction.delete(logRef);
        } else {
          transaction.update(logRef, {
            linkedTransactionId: null,
            recordExpense: false
          });
        }
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `transactions/${transactionId}`);
  }
};

export const updateLaborLog = async (data: {
  logId: string;
  workerId?: string | null;
  workerName: string;
  workerType: 'hired' | 'family';
  date: string | Date;
  workdays: number;
  hours?: number | null;
  dailyRate?: number;
  totalCost?: number;
  taskName: string;
  quantityDone?: number | null;
  quantityUnit?: string | null;
  campaignId?: string | null;
  campaignName?: string | null;
  recordExpense?: boolean;
  notes?: string | null;
}) => {
  const { logId } = data;
  if (!logId) throw new Error('Thiếu mã bản ghi chấm công.');

  try {
    const isHired = data.workerType === 'hired';
    const workdays = Math.min(31, Math.max(0.1, Number(data.workdays) || 1));
    const dailyRate = isHired ? Math.max(0, Number(data.dailyRate) || 0) : 0;
    const computedCost = isHired
      ? Math.max(0, Math.round(data.totalCost !== undefined ? Number(data.totalCost) : workdays * dailyRate))
      : 0;
    const logDate = toSafeDate(data.date);
    const uid = auth.currentUser?.uid || '';
    const cleanWorkerName = String(data.workerName || '').trim().slice(0, 100);
    const cleanTaskName = String(data.taskName || '').trim().slice(0, 200);
    if (!cleanWorkerName || !cleanTaskName) {
      throw new Error('Vui lòng nhập đầy đủ tên người thực hiện và công việc.');
    }

    const wantExpense = isHired && Boolean(data.recordExpense) && computedCost > 0;

    await runTransaction(db, async (transaction) => {
      const logRef = doc(db, 'laborLogs', logId);
      const logSnap = await transaction.get(logRef);
      if (!logSnap.exists()) {
        throw new Error('Không tìm thấy bản ghi chấm công.');
      }

      const existingLog = logSnap.data();
      const existingTxId: string | null = existingLog.linkedTransactionId || null;

      let existingTxRef: any = null;
      let existingTxSnap: any = null;
      if (existingTxId) {
        existingTxRef = doc(db, 'transactions', existingTxId);
        existingTxSnap = await transaction.get(existingTxRef);
      }

      let nextLinkedTxId: string | null = null;
      let nextRecordExpense = false;
      const dateTs = Timestamp.fromDate(logDate);
      const qtyPart = data.quantityDone && Number(data.quantityDone) > 0
        ? ` · ${Number(data.quantityDone).toLocaleString()} ${data.quantityUnit || 'bịch'}`
        : '';
      const autoTxDesc = `Công thuê ngoài: ${cleanWorkerName} (${workdays} công · ${cleanTaskName}${qtyPart})`;

      if (existingTxSnap && existingTxSnap.exists()) {
        const txData = existingTxSnap.data();
        if (wantExpense) {
          nextLinkedTxId = existingTxId;
          nextRecordExpense = true;
          const txUpdate: any = {
            amount: computedCost,
            date: dateTs,
            campaignId: data.campaignId || null,
            campaignName: data.campaignName || null,
            linkedLaborLogId: logId,
            workerId: data.workerId || null,
            workerName: cleanWorkerName,
            laborWorkdays: workdays,
            laborTaskName: cleanTaskName
          };
          if (typeof txData.description === 'string' && txData.description.startsWith('Công thuê ngoài:')) {
            txUpdate.description = autoTxDesc;
          }
          transaction.update(existingTxRef, txUpdate);
        } else {
          nextLinkedTxId = null;
          nextRecordExpense = false;
          transaction.update(existingTxRef, {
            linkedLaborLogId: null,
            workerId: null,
            workerName: null,
            laborWorkdays: null,
            laborTaskName: null
          });
        }
      } else if (wantExpense) {
        const newTxRef = doc(collection(db, 'transactions'));
        nextLinkedTxId = newTxRef.id;
        nextRecordExpense = true;
        transaction.set(newTxRef, {
          type: 'expense',
          amount: computedCost,
          category: 'Nhân công',
          description: autoTxDesc,
          date: dateTs,
          campaignId: data.campaignId || null,
          campaignName: data.campaignName || null,
          linkedLaborLogId: logId,
          workerId: data.workerId || null,
          workerName: cleanWorkerName,
          laborWorkdays: workdays,
          laborTaskName: cleanTaskName,
          createdBy: uid
        });
      }

      transaction.update(logRef, {
        workerId: data.workerId || null,
        workerName: cleanWorkerName,
        workerType: isHired ? 'hired' : 'family',
        date: dateTs,
        workdays,
        hours: data.hours !== undefined && data.hours !== null && Number(data.hours) > 0 ? Number(data.hours) : null,
        dailyRate,
        totalCost: computedCost,
        taskName: cleanTaskName,
        quantityDone: data.quantityDone !== undefined && data.quantityDone !== null && Number(data.quantityDone) > 0 ? Number(data.quantityDone) : null,
        quantityUnit: data.quantityUnit ? String(data.quantityUnit).trim() : null,
        campaignId: data.campaignId || null,
        campaignName: data.campaignName || null,
        recordExpense: nextRecordExpense,
        linkedTransactionId: nextLinkedTxId,
        notes: data.notes ? String(data.notes).trim() : null
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('chấm công') || error.message.includes('người thực hiện'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `laborLogs/${logId}`);
  }
};

export const deleteLaborLog = async (params: {
  logId: string;
  linkedTransactionId?: string | null;
  alsoDeleteTransaction?: boolean;
}) => {
  const { logId, linkedTransactionId, alsoDeleteTransaction } = params;
  if (!logId) return;
  try {
    await runTransaction(db, async (transaction) => {
      const logRef = doc(db, 'laborLogs', logId);
      const logSnap = await transaction.get(logRef);
      const logData = logSnap.exists() ? logSnap.data() : null;
      const targetTxId = linkedTransactionId || logData?.linkedTransactionId || null;

      let txRef: any = null;
      let txSnap: any = null;
      if (targetTxId) {
        txRef = doc(db, 'transactions', targetTxId);
        txSnap = await transaction.get(txRef);
      }

      if (logSnap.exists()) {
        transaction.delete(logRef);
      }

      if (txSnap && txSnap.exists()) {
        if (alsoDeleteTransaction) {
          transaction.delete(txRef);
        } else {
          transaction.update(txRef, {
            linkedLaborLogId: null,
            workerId: null,
            workerName: null,
            laborWorkdays: null,
            laborTaskName: null
          });
        }
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `laborLogs/${logId}`);
  }
};

// Plans
export const subscribePlans = (callback: (data: any[]) => void) => {
  const q = query(collection(db, 'plans'), orderBy('startDate', 'asc'));
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  }, (error) => handleFirestoreError(error, OperationType.LIST, 'plans'));
};

export const addPlan = async (data: any) => {
  try {
    const sDate = data.startDate ? new Date(data.startDate) : new Date();
    const eDate = data.endDate ? new Date(data.endDate) : sDate;
    return await addDoc(collection(db, 'plans'), {
      ...data,
      startDate: Timestamp.fromDate(sDate),
      endDate: Timestamp.fromDate(eDate),
      subtasks: data.subtasks || []
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'plans');
  }
};

export const updatePlan = async (planId: string, data: any) => {
  try {
    const planRef = doc(db, 'plans', planId);
    const updateData = { ...data };
    if (data.startDate && typeof data.startDate === 'string') {
      updateData.startDate = Timestamp.fromDate(new Date(data.startDate));
    }
    if (data.endDate && typeof data.endDate === 'string') {
      updateData.endDate = Timestamp.fromDate(new Date(data.endDate));
    }
    if (data.originalStartDate && typeof data.originalStartDate === 'string') {
      updateData.originalStartDate = Timestamp.fromDate(new Date(data.originalStartDate));
    }
    if (data.originalEndDate && typeof data.originalEndDate === 'string') {
      updateData.originalEndDate = Timestamp.fromDate(new Date(data.originalEndDate));
    }
    await updateDoc(planRef, updateData);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `plans/${planId}`);
  }
};

export const extendPlan = async (
  planId: string,
  currentPlan: any,
  newDateStr: string,
  reason?: string
) => {
  try {
    const planRef = doc(db, 'plans', planId);
    const prevDeadline = currentPlan.endDate?.toDate 
      ? currentPlan.endDate.toDate() 
      : (currentPlan.endDate 
          ? new Date(currentPlan.endDate) 
          : (currentPlan.startDate?.toDate ? currentPlan.startDate.toDate() : new Date(currentPlan.startDate)));
    const newDate = new Date(newDateStr);
    const prevCount = currentPlan.extensionCount || (currentPlan.extensions?.length || 0);
    const newCount = prevCount + 1;

    const extensionEntry = {
      id: Math.random().toString(36).substring(2, 9),
      extensionNumber: newCount,
      extendedAt: new Date().toISOString(),
      previousDate: prevDeadline.toISOString(),
      newDate: newDate.toISOString(),
      reason: reason?.trim() || 'Gia hạn thời hạn hoàn thành mục tiêu'
    };

    const existingExtensions = currentPlan.extensions || [];
    const updatedExtensions = [...existingExtensions, extensionEntry];

    const updateData: any = {
      endDate: Timestamp.fromDate(newDate),
      extensionCount: newCount,
      extensions: updatedExtensions,
    };

    // If originalEndDate is not set yet, preserve the first deadline
    if (!currentPlan.originalEndDate) {
      updateData.originalEndDate = Timestamp.fromDate(prevDeadline);
    }

    await updateDoc(planRef, updateData);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `plans/${planId}`);
    return false;
  }
};

export const deletePlan = async (planId: string) => {
  try {
    await deleteDoc(doc(db, 'plans', planId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `plans/${planId}`);
  }
};

// Campaigns (Chiến dịch / Đợt vào nấm)
export const subscribeCampaigns = (callback: (data: any[]) => void) => {
  const q = query(collection(db, 'campaigns'), orderBy('startDate', 'desc'));
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  }, (error) => handleFirestoreError(error, OperationType.LIST, 'campaigns'));
};

export const addCampaign = async (data: any) => {
  try {
    const sDate = data.startDate ? new Date(data.startDate) : new Date();
    const payload: any = {
      ...data,
      name: data.name?.trim() || 'Chiến dịch mới',
      status: data.status || 'active',
      startDate: Timestamp.fromDate(sDate),
      createdAt: Timestamp.now(),
      createdBy: auth.currentUser?.uid
    };
    if (data.endDate) {
      payload.endDate = Timestamp.fromDate(new Date(data.endDate));
    }
    if (data.totalBags !== undefined && data.totalBags !== '') {
      payload.totalBags = Number(data.totalBags);
    }
    if (data.expectedYield !== undefined && data.expectedYield !== '') {
      payload.expectedYield = Number(data.expectedYield);
    }
    if (data.actualYield !== undefined && data.actualYield !== '') {
      payload.actualYield = Number(data.actualYield);
    }
    return await addDoc(collection(db, 'campaigns'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'campaigns');
  }
};

export const updateCampaign = async (campaignId: string, data: any) => {
  try {
    const campaignRef = doc(db, 'campaigns', campaignId);
    const updateData: any = { ...data };
    if (data.startDate) {
      if (typeof data.startDate === 'string') {
        updateData.startDate = Timestamp.fromDate(new Date(data.startDate));
      } else if (data.startDate instanceof Date) {
        updateData.startDate = Timestamp.fromDate(data.startDate);
      }
    }
    if (data.endDate) {
      if (typeof data.endDate === 'string') {
        updateData.endDate = Timestamp.fromDate(new Date(data.endDate));
      } else if (data.endDate instanceof Date) {
        updateData.endDate = Timestamp.fromDate(data.endDate);
      }
    } else if (data.endDate === null || data.endDate === '') {
      updateData.endDate = null;
    }
    if (data.totalBags !== undefined && data.totalBags !== '') {
      updateData.totalBags = Number(data.totalBags);
    }
    if (data.expectedYield !== undefined && data.expectedYield !== '') {
      updateData.expectedYield = Number(data.expectedYield);
    }
    if (data.actualYield !== undefined && data.actualYield !== '') {
      updateData.actualYield = Number(data.actualYield);
    }
    await updateDoc(campaignRef, updateData);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `campaigns/${campaignId}`);
    return false;
  }
};

export const deleteCampaign = async (campaignId: string) => {
  try {
    await deleteDoc(doc(db, 'campaigns', campaignId));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `campaigns/${campaignId}`);
    return false;
  }
};

// Strategies (Định hướng chiến lược tăng doanh thu & lợi nhuận ròng)
export const subscribeStrategies = (callback: (data: any[]) => void) => {
  const q = query(collection(db, 'strategies'), orderBy('sortOrder', 'asc'));
  return onSnapshot(
    q,
    (snapshot) => {
      callback(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'strategies')
  );
};

const sanitizeStrategyPayload = (data: any) => {
  const validPillars = ['product_expansion', 'deep_processing', 'channel_b2b', 'cost_optimization', 'brand_d2c'];
  const validStatuses = ['planned', 'active', 'achieved', 'paused'];
  const validImpacts = ['high', 'medium', 'low'];

  const steps = Array.isArray(data.actionSteps)
    ? data.actionSteps.slice(0, 30).map((s: any) => ({
        id: String(s.id || Math.random().toString(36).slice(2, 10)),
        title: String(s.title || '').trim().slice(0, 200),
        completed: Boolean(s.completed)
      })).filter((s: any) => s.title.length > 0)
    : [];

  return {
    title: String(data.title || 'Chiến lược mới').trim().slice(0, 200),
    pillar: validPillars.includes(data.pillar) ? data.pillar : 'product_expansion',
    impactLevel: validImpacts.includes(data.impactLevel) ? data.impactLevel : 'high',
    timeframe: data.timeframe ? String(data.timeframe).trim().slice(0, 100) : 'Ngắn hạn (1-3 tháng)',
    status: validStatuses.includes(data.status) ? data.status : 'planned',
    expectedRevenueBoost: Math.max(0, Math.round(Number(data.expectedRevenueBoost) || 0)),
    expectedProfitBoost: Math.max(0, Math.round(Number(data.expectedProfitBoost) || 0)),
    targetMarginPercent: Math.min(100, Math.max(0, Number(data.targetMarginPercent) || 0)),
    whyItMatters: data.whyItMatters ? String(data.whyItMatters).trim().slice(0, 2000) : '',
    keyRisksAndMitigation: data.keyRisksAndMitigation ? String(data.keyRisksAndMitigation).trim().slice(0, 2000) : '',
    actionSteps: steps,
    notes: data.notes ? String(data.notes).trim().slice(0, 2000) : '',
    sortOrder: Number.isFinite(Number(data.sortOrder)) ? Number(data.sortOrder) : 99
  };
};

export const addStrategy = async (data: any) => {
  try {
    const clean = sanitizeStrategyPayload(data);
    return await addDoc(collection(db, 'strategies'), {
      ...clean,
      createdBy: auth.currentUser?.uid || '',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'strategies');
  }
};

export const updateStrategy = async (strategyId: string, data: any) => {
  try {
    const strategyRef = doc(db, 'strategies', strategyId);
    const clean = sanitizeStrategyPayload(data);
    await updateDoc(strategyRef, {
      ...clean,
      updatedAt: Timestamp.now()
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `strategies/${strategyId}`);
    return false;
  }
};

export const deleteStrategy = async (strategyId: string) => {
  try {
    await deleteDoc(doc(db, 'strategies', strategyId));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `strategies/${strategyId}`);
    return false;
  }
};

export const seedStrategiesBatch = async (items: any[]) => {
  if (!Array.isArray(items) || items.length === 0) return;
  try {
    const batch = writeBatch(db);
    const uid = auth.currentUser?.uid || '';
    items.slice(0, 10).forEach((item, index) => {
      const ref = doc(collection(db, 'strategies'));
      const clean = sanitizeStrategyPayload({ ...item, sortOrder: item.sortOrder ?? index + 1 });
      batch.set(ref, {
        ...clean,
        createdBy: uid,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now()
      });
    });
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'strategies/seed');
    return false;
  }
};

