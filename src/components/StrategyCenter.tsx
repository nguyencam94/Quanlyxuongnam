import React, { useMemo, useState } from 'react';
import {
  Compass,
  TrendingUp,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  Circle,
  Calculator,
  Layers,
  Package,
  Flame,
  Building2,
  Wrench,
  Megaphone,
  ArrowRight,
  CalendarPlus,
  AlertTriangle,
  Sparkles,
  X,
  Check
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend
} from 'recharts';
import { addDays } from 'date-fns';
import {
  Campaign,
  LaborLog,
  StrategyActionStep,
  StrategyItem,
  StrategyPillar,
  StrategyStatus,
  Tab,
  Transaction
} from '../types';
import {
  addPlan,
  addStrategy,
  deleteStrategy,
  seedStrategiesBatch,
  updateStrategy
} from '../services/firestore';
import { cn, formatCurrency } from '../lib/utils';

interface StrategyCenterProps {
  strategies: StrategyItem[];
  transactions: Transaction[];
  campaigns: Campaign[];
  laborLogs: LaborLog[];
  onNavigateTab?: (tab: Tab) => void;
}

const PILLAR_META: Record<
  StrategyPillar,
  { label: string; shortLabel: string; icon: React.FC<{ className?: string }>; accentText: string; accentBg: string }
> = {
  product_expansion: {
    label: 'Phôi nấm & Sản phẩm mới',
    shortLabel: 'Phôi & SP mới',
    icon: Package,
    accentText: 'text-emerald-700',
    accentBg: 'bg-emerald-50 border-emerald-200'
  },
  deep_processing: {
    label: 'Chế biến sâu & Gia tăng giá trị',
    shortLabel: 'Chế biến sâu',
    icon: Flame,
    accentText: 'text-amber-700',
    accentBg: 'bg-amber-50 border-amber-200'
  },
  channel_b2b: {
    label: 'Kênh B2B & Hợp đồng bao tiêu',
    shortLabel: 'Kênh B2B',
    icon: Building2,
    accentText: 'text-indigo-700',
    accentBg: 'bg-indigo-50 border-indigo-200'
  },
  cost_optimization: {
    label: 'Tối ưu giá thành & Tuần hoàn',
    shortLabel: 'Tối ưu chi phí',
    icon: Wrench,
    accentText: 'text-teal-700',
    accentBg: 'bg-teal-50 border-teal-200'
  },
  brand_d2c: {
    label: 'Thương hiệu & Bán trực tiếp D2C',
    shortLabel: 'Thương hiệu D2C',
    icon: Megaphone,
    accentText: 'text-rose-700',
    accentBg: 'bg-rose-50 border-rose-200'
  }
};

const STATUS_META: Record<StrategyStatus, { label: string; tone: string }> = {
  active: { label: 'Đang triển khai', tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  planned: { label: 'Dự kiến', tone: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
  achieved: { label: 'Đạt mục tiêu', tone: 'text-teal-700 bg-teal-50 border-teal-200' },
  paused: { label: 'Tạm dừng', tone: 'text-slate-600 bg-slate-100 border-slate-200' }
};

const DEFAULT_STRATEGIES: Omit<StrategyItem, 'id'>[] = [
  {
    title: 'Thương mại hóa Phôi nấm trồng sẵn & Bộ Kit trồng tại nhà',
    pillar: 'product_expansion',
    impactLevel: 'high',
    timeframe: 'Ngắn hạn (1–3 tháng)',
    status: 'active',
    expectedRevenueBoost: 18000000,
    expectedProfitBoost: 8500000,
    targetMarginPercent: 45,
    whyItMatters:
      'Xuất bán bịch phôi đã ươm kín tơ giúp quay vòng vốn trong 18–22 ngày thay vì chờ 75–90 ngày thu hái 3–4 lứa, cắt giảm 60–70% nhân công tưới hái và loại bỏ rủi ro nấm hỏng hoặc rớt giá chợ đầu mối.',
    keyRisksAndMitigation:
      'Phôi vận chuyển xa dễ sốc nhiệt hoặc khô mặt tơ → Đóng thùng thoáng có lót giấy ẩm, chỉ xuất bịch tơ đạt chuẩn 90–100%, kèm QR hướng dẫn rạch bịch và hỗ trợ khách qua Zalo.',
    actionSteps: [
      { id: 'st-1', title: 'Đóng gói Combo Kit 2–3 bịch (Bào ngư xám / Hoàng kim) kèm bình xịt sương', completed: false },
      { id: 'st-2', title: 'In tem nhãn & tạo QR video ngắn hướng dẫn rạch bịch, tưới ẩm 3 phút/ngày', completed: false },
      { id: 'st-3', title: 'Chạy bán thử 200 combo đầu tiên cho khách gia đình thành thị & trường học', completed: false },
      { id: 'st-4', title: 'Mở bảng giá sỉ theo lô 100–500 bịch cho trang trại vệ tinh & đại lý cây giống', completed: false }
    ],
    notes: 'Ưu tiên giống dễ ra quả thể ở nhiệt độ phòng như Bào ngư xám, Nấm Hoàng kim, Linh chi mini.',
    sortOrder: 1
  },
  {
    title: 'Đẩy mạnh Chế biến sâu (Nấm sấy giòn, Chà bông chân nấm, Bột nêm nấm)',
    pillar: 'deep_processing',
    impactLevel: 'high',
    timeframe: 'Ngắn – Trung hạn (2–4 tháng)',
    status: 'active',
    expectedRevenueBoost: 24000000,
    expectedProfitBoost: 10500000,
    targetMarginPercent: 42,
    whyItMatters:
      'Chuyển hóa nấm thu rộ, nấm quá lứa hoặc hàng loại 2 (bán tươi giá chỉ 35.000–45.000đ/kg) thành thành phẩm bảo quản 6–12 tháng, nâng giá trị quy đổi mỗi kg nấm tươi lên 85.000–130.000đ.',
    keyRisksAndMitigation:
      'Chi phí đầu tư máy sấy & kiểm nghiệm an toàn thực phẩm → Bắt đầu bằng tủ sấy 10–12 khay hoặc gia công theo mẻ 50kg, tập trung sản phẩm ít vốn như chà bông chân nấm và nấm sấy khô trước.',
    actionSteps: [
      { id: 'dp-1', title: 'Hoàn thiện 2 công thức chủ lực: Chà bông nấm & Nấm bào ngư sấy giòn', completed: false },
      { id: 'dp-2', title: 'Đo lường chính xác định mức hao hụt (kg tươi → kg thành phẩm) và giá thành bao bì', completed: false },
      { id: 'dp-3', title: 'Chuẩn hóa túi zip/hũ PET hút ẩm có nhãn thành phần & hạn sử dụng rõ ràng', completed: false },
      { id: 'dp-4', title: 'Chào hàng vào cửa hàng thực phẩm chay, thực dưỡng và làm set quà biếu dịp lễ', completed: false }
    ],
    notes: 'Tận dụng triệt để chân nấm và nấm nứt tai để không bỏ phí bất kỳ kg thu hoạch nào.',
    sortOrder: 2
  },
  {
    title: 'Ký hợp đồng cung ứng định kỳ B2B (Nhà hàng chay, Lẩu nấm, Bếp ăn sạch)',
    pillar: 'channel_b2b',
    impactLevel: 'high',
    timeframe: 'Ngắn hạn (1–3 tháng)',
    status: 'planned',
    expectedRevenueBoost: 22000000,
    expectedProfitBoost: 6800000,
    targetMarginPercent: 30,
    whyItMatters:
      'Khóa đầu ra ổn định cho 50–70% sản lượng nấm tươi ở mức giá thỏa thuận trước theo tháng, tránh bị thương lái ép giá khi vào mùa rộ và giúp lập kế hoạch vào phôi chính xác.',
    keyRisksAndMitigation:
      'Nguy cơ hụt hàng khi giao mùa → Gối đầu 2–3 đợt nhà nấm lệch nhau 15–20 ngày trong tab Chiến dịch để duy trì sản lượng thu hái đều quanh năm.',
    actionSteps: [
      { id: 'b2b-1', title: 'Khảo sát & lập danh sách 20 nhà hàng chay, quán lẩu và siêu thị mini trong bán kính 30km', completed: false },
      { id: 'b2b-2', title: 'Chuẩn bị hộp mẫu dùng thử (2–3 loại nấm) kèm bảng giá cố định theo tuần', completed: false },
      { id: 'b2b-3', title: 'Thiết lập lịch giao sáng sớm 2–3 chuyến/tuần giữ nấm tươi giòn 100%', completed: false }
    ],
    notes: '',
    sortOrder: 3
  },
  {
    title: 'Tối ưu giá thành phôi & Tự chủ meo giống, giảm tỷ lệ nhiễm hỏng dưới 3%',
    pillar: 'cost_optimization',
    impactLevel: 'high',
    timeframe: 'Trung hạn (3–6 tháng)',
    status: 'planned',
    expectedRevenueBoost: 4000000,
    expectedProfitBoost: 7200000,
    targetMarginPercent: 35,
    whyItMatters:
      'Nguyên liệu phối trộn, túi PE, điện/củi hấp và meo giống chiếm 55–65% giá vốn. Giảm được 800–1.200đ chi phí mỗi bịch phôi trên quy mô 5.000–10.000 bịch sẽ cộng thẳng vào lợi nhuận ròng.',
    keyRisksAndMitigation:
      'Tự nhân meo nếu phòng cấy chưa vô trùng dễ làm hỏng cả lô → Thử nghiệm đối chứng 500 bịch trước khi áp dụng đại trà, luôn giữ nhà cung cấp meo dự phòng.',
    actionSteps: [
      { id: 'opt-1', title: 'Theo dõi sát giá vốn/bịch và định mức công/1.000 bịch qua từng Chiến dịch', completed: false },
      { id: 'opt-2', title: 'Đặt mua sỉ mùn cưa, cám bắp, túi bóng theo lô quý để giảm 10–15% đơn giá', completed: false },
      { id: 'opt-3', title: 'Chuẩn hóa quy trình hấp thanh trùng & vệ sinh nhà cấy giảm tỷ lệ mốc xanh', completed: false }
    ],
    notes: '',
    sortOrder: 4
  },
  {
    title: 'Kinh tế tuần hoàn: Tái chế bã phôi sau thu hoạch thành phân hữu cơ / trồng nấm rơm',
    pillar: 'cost_optimization',
    impactLevel: 'medium',
    timeframe: 'Trung hạn (3–6 tháng)',
    status: 'planned',
    expectedRevenueBoost: 5500000,
    expectedProfitBoost: 4200000,
    targetMarginPercent: 75,
    whyItMatters:
      'Biến hàng nghìn bịch bã thải sau vụ thu hoạch thành nguồn thu phụ (bán cho nhà vườn cây ăn trái, hoa kiểng hoặc ủ phân hữu cơ vi sinh) đồng thời dọn nhà nấm nhanh để vào vụ mới.',
    keyRisksAndMitigation:
      'Bịch mốc bệnh không được trộn chung → Phân loại ngay khi dọn nhà nấm, loại bỏ và xử lý riêng các bịch nhiễm nặng.',
    actionSteps: [
      { id: 'cir-1', title: 'Liên kết 3–5 nhà vườn, vựa hoa kiểng địa phương thu mua bã phôi đã bóc túi', completed: false },
      { id: 'cir-2', title: 'Thử nghiệm ủ phân hữu cơ từ bã nấm + men Trichoderma bán đóng bao 10–20kg', completed: false }
    ],
    notes: '',
    sortOrder: 5
  },
  {
    title: 'Xây dựng kênh D2C "Nấm Sạch Michfarm" & Bán chéo Combo gia đình',
    pillar: 'brand_d2c',
    impactLevel: 'medium',
    timeframe: 'Ngắn – Trung hạn (2–4 tháng)',
    status: 'planned',
    expectedRevenueBoost: 14000000,
    expectedProfitBoost: 5600000,
    targetMarginPercent: 40,
    whyItMatters:
      'Bán trực tiếp tới hộ gia đình giúp giữ lại 25–35% phần chiết khấu trung gian và dễ bán chéo cùng lúc 3 dòng: Nấm tươi hằng tuần + Phôi trồng thử + Chà bông/Nấm sấy.',
    keyRisksAndMitigation:
      'Chi phí giao lẻ từng đơn nhỏ làm mòn lợi nhuận → Gom đơn theo khu vực và chốt lịch giao cố định 2 ngày/tuần (ví dụ Thứ 4 & Thứ 7) để tối ưu phí ship.',
    actionSteps: [
      { id: 'd2c-1', title: 'Tạo nhóm Zalo khách hàng thân thiết cập nhật lịch hái nấm tươi mỗi tuần', completed: false },
      { id: 'd2c-2', title: 'Thiết kế 2 Combo gia đình (Nấm tươi + Chà bông nấm / Phôi trồng tại nhà)', completed: false },
      { id: 'd2c-3', title: 'Quay video nhật ký trại nấm sạch hằng ngày đăng Facebook/TikTok tạo niềm tin', completed: false }
    ],
    notes: '',
    sortOrder: 6
  }
];

const DEEP_PROCESSING_PRESETS = [
  { id: 'floss', label: 'Chà bông / Ruốc nấm', ratio: 2.5, sellPrice: 380000, procCost: 55000 },
  { id: 'dried', label: 'Nấm sấy khô / giòn', ratio: 8, sellPrice: 480000, procCost: 65000 },
  { id: 'powder', label: 'Bột nêm nấm tự nhiên', ratio: 6, sellPrice: 420000, procCost: 60000 }
];

const PRODUCT_MATRIX = [
  {
    model: 'Nấm tươi chợ đầu mối / thương lái',
    marginRange: '12% – 18%',
    cashCycle: '75 – 90 ngày',
    laborLoad: 'Cao (hái & đóng hàng mỗi ngày)',
    priceRisk: 'Cao (dễ rớt giá khi thu rộ)',
    role: 'Xả sản lượng nhanh nhưng biên lợi nhuận mỏng'
  },
  {
    model: 'Nấm tươi B2B nhà hàng & D2C gia đình',
    marginRange: '25% – 35%',
    cashCycle: '75 – 90 ngày',
    laborLoad: 'Cao (yêu cầu phân loại kỹ)',
    priceRisk: 'Trung bình – Thấp (giá khóa theo tuần/tháng)',
    role: 'Dòng tiền trụ cột ổn định cho trại'
  },
  {
    model: 'Phôi nấm trồng sẵn & Mini Kit tại nhà',
    marginRange: '38% – 48%',
    cashCycle: '18 – 25 ngày',
    laborLoad: 'Thấp (không mất công tưới hái)',
    priceRisk: 'Rất thấp (chủ động giá bán & lịch xuất)',
    role: 'Tăng tốc vòng quay vốn & nhân rộng quy mô'
  },
  {
    model: 'Chế biến sâu (Sấy, Chà bông, Bột nấm)',
    marginRange: '35% – 50%',
    cashCycle: 'Bán quanh năm (HSD 6–12 tháng)',
    laborLoad: 'Trung bình (làm theo mẻ)',
    priceRisk: 'Rất thấp (giải cứu toàn bộ nấm rộ/loại 2)',
    role: 'Đẩy giá trị mỗi kg nấm tươi lên gấp 2–3 lần'
  }
];

export const StrategyCenter: React.FC<StrategyCenterProps> = ({
  strategies = [],
  transactions = [],
  campaigns = [],
  laborLogs = [],
  onNavigateTab
}) => {
  const [viewMode, setViewMode] = useState<'roadmap' | 'simulator' | 'matrix'>('roadmap');
  const [pillarFilter, setPillarFilter] = useState<'all' | StrategyPillar>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | StrategyStatus>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Modal state for Add / Edit Strategy
  const [showModal, setShowModal] = useState(false);
  const [editingStrategy, setEditingStrategy] = useState<StrategyItem | null>(null);
  const [deletingStrategy, setDeletingStrategy] = useState<StrategyItem | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [creatingPlanId, setCreatingPlanId] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    title: '',
    pillar: 'product_expansion' as StrategyPillar,
    impactLevel: 'high' as 'high' | 'medium' | 'low',
    timeframe: 'Ngắn hạn (1–3 tháng)',
    status: 'planned' as StrategyStatus,
    expectedRevenueBoost: '15000000',
    expectedProfitBoost: '6000000',
    targetMarginPercent: '35',
    whyItMatters: '',
    keyRisksAndMitigation: '',
    actionStepsText: '',
    notes: ''
  });

  // Profit Uplift Simulator State
  const [simSpawn, setSimSpawn] = useState({
    bagsPerMonth: 1200,
    sellPricePerBag: 16000,
    productionCostPerBag: 6000,
    packAndMarketingPerBag: 2500
  });

  const [simProcessing, setSimProcessing] = useState({
    presetId: 'floss',
    freshKgPerMonth: 350,
    freshWholesalePrice: 40000,
    conversionRatio: 2.5,
    processedSellPrice: 380000,
    processingCostPerKg: 55000
  });

  const showNotice = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  // Whether we are displaying persisted Firestore strategies or the curated starter templates
  const isUsingStarterPreview = strategies.length === 0;
  const displayStrategies: StrategyItem[] = useMemo(() => {
    if (strategies.length > 0) return strategies;
    return DEFAULT_STRATEGIES.map((item, idx) => ({
      ...item,
      id: `starter-${idx + 1}`
    }));
  }, [strategies]);

  // Real financial baseline from Transactions + Campaigns + Labor
  const financialBaseline = useMemo(() => {
    const totalIncome = transactions
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const totalExpense = transactions
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const netProfit = totalIncome - totalExpense;
    const netMargin = totalIncome > 0 ? Math.round((netProfit / totalIncome) * 1000) / 10 : 0;

    // Distinct active months in transactions to derive monthly average baseline
    const monthKeys = new Set<string>();
    transactions.forEach((t) => {
      const d = t.date?.toDate ? t.date.toDate() : t.date ? new Date(t.date) : null;
      if (d && !isNaN(d.getTime())) {
        monthKeys.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      }
    });
    const monthsCount = Math.max(1, monthKeys.size);
    const avgMonthlyIncome = Math.round(totalIncome / monthsCount);
    const avgMonthlyNet = Math.round(netProfit / monthsCount);

    const activeCampaignsCount = campaigns.filter((c) => c.status === 'active').length;
    const totalBagsManaged = campaigns.reduce((s, c) => s + (Number(c.totalBags) || 0), 0);
    const totalLaborCost = laborLogs
      .filter((l) => l.workerType === 'hired')
      .reduce((s, l) => s + (Number(l.totalCost) || 0), 0);

    return {
      totalIncome,
      totalExpense,
      netProfit,
      netMargin,
      monthsCount,
      avgMonthlyIncome,
      avgMonthlyNet,
      activeCampaignsCount,
      totalBagsManaged,
      totalLaborCost
    };
  }, [transactions, campaigns, laborLogs]);

  // Strategic uplift sums
  const strategySummary = useMemo(() => {
    const activeOrPlanned = displayStrategies.filter(
      (s) => s.status === 'active' || s.status === 'planned'
    );
    const activeOnly = displayStrategies.filter((s) => s.status === 'active');

    const totalPotentialRevenue = activeOrPlanned.reduce(
      (s, item) => s + (Number(item.expectedRevenueBoost) || 0),
      0
    );
    const totalPotentialProfit = activeOrPlanned.reduce(
      (s, item) => s + (Number(item.expectedProfitBoost) || 0),
      0
    );
    const activeProfit = activeOnly.reduce(
      (s, item) => s + (Number(item.expectedProfitBoost) || 0),
      0
    );

    const totalSteps = displayStrategies.reduce((s, item) => s + (item.actionSteps?.length || 0), 0);
    const doneSteps = displayStrategies.reduce(
      (s, item) => s + (item.actionSteps?.filter((st) => st.completed).length || 0),
      0
    );

    return {
      totalPotentialRevenue,
      totalPotentialProfit,
      activeProfit,
      activeCount: activeOnly.length,
      totalCount: displayStrategies.length,
      totalSteps,
      doneSteps
    };
  }, [displayStrategies]);

  // Filtered list for Roadmap tab
  const filteredStrategies = useMemo(() => {
    return displayStrategies.filter((s) => {
      if (pillarFilter !== 'all' && s.pillar !== pillarFilter) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      return true;
    });
  }, [displayStrategies, pillarFilter, statusFilter]);

  // Simulator calculations
  const simCalculations = useMemo(() => {
    const spawnRevenue = simSpawn.bagsPerMonth * simSpawn.sellPricePerBag;
    const spawnCost =
      simSpawn.bagsPerMonth * (simSpawn.productionCostPerBag + simSpawn.packAndMarketingPerBag);
    const spawnNet = spawnRevenue - spawnCost;
    const spawnMargin = spawnRevenue > 0 ? Math.round((spawnNet / spawnRevenue) * 1000) / 10 : 0;

    const ratio = Math.max(1, Number(simProcessing.conversionRatio) || 1);
    const finishedKg = simProcessing.freshKgPerMonth / ratio;
    const rawFreshRevenue = simProcessing.freshKgPerMonth * simProcessing.freshWholesalePrice;
    const processedRevenue = Math.round(finishedKg * simProcessing.processedSellPrice);
    const processingAddedCost = Math.round(finishedKg * simProcessing.processingCostPerKg);
    const processedNetGain = processedRevenue - rawFreshRevenue - processingAddedCost;
    const effectiveFreshPricePerKg =
      simProcessing.freshKgPerMonth > 0
        ? Math.round((processedRevenue - processingAddedCost) / simProcessing.freshKgPerMonth)
        : 0;
    const valueMultiplier =
      simProcessing.freshWholesalePrice > 0
        ? Math.round((effectiveFreshPricePerKg / simProcessing.freshWholesalePrice) * 10) / 10
        : 0;

    const totalUpliftRevenue = spawnRevenue + Math.max(0, processedRevenue - rawFreshRevenue);
    const totalUpliftNet = spawnNet + processedNetGain;

    const chartData = [
      {
        name: 'Hiện tại (TB/tháng)',
        'Doanh thu': Math.max(0, financialBaseline.avgMonthlyIncome),
        'Lợi nhuận ròng': Math.max(0, financialBaseline.avgMonthlyNet)
      },
      {
        name: 'Thêm Phôi trồng sẵn',
        'Doanh thu': Math.max(0, spawnRevenue),
        'Lợi nhuận ròng': Math.max(0, spawnNet)
      },
      {
        name: 'Thêm Chế biến sâu',
        'Doanh thu': Math.max(0, processedRevenue - rawFreshRevenue),
        'Lợi nhuận ròng': Math.max(0, processedNetGain)
      },
      {
        name: 'Mục tiêu sau tối ưu',
        'Doanh thu': Math.max(
          0,
          financialBaseline.avgMonthlyIncome + totalUpliftRevenue
        ),
        'Lợi nhuận ròng': Math.max(0, financialBaseline.avgMonthlyNet + totalUpliftNet)
      }
    ];

    return {
      spawnRevenue,
      spawnNet,
      spawnMargin,
      finishedKg: Math.round(finishedKg * 10) / 10,
      rawFreshRevenue,
      processedRevenue,
      processingAddedCost,
      processedNetGain,
      effectiveFreshPricePerKg,
      valueMultiplier,
      totalUpliftRevenue,
      totalUpliftNet,
      chartData
    };
  }, [simSpawn, simProcessing, financialBaseline]);

  // Handlers
  const handleSeedStarterStrategies = async () => {
    if (isSeeding) return;
    setIsSeeding(true);
    try {
      await seedStrategiesBatch(DEFAULT_STRATEGIES);
      showNotice('Đã lưu bộ 6 chiến lược mẫu vào tài khoản để bạn tùy chỉnh & theo dõi.');
    } finally {
      setIsSeeding(false);
    }
  };

  const openAddModal = () => {
    setEditingStrategy(null);
    setFormData({
      title: '',
      pillar: 'product_expansion',
      impactLevel: 'high',
      timeframe: 'Ngắn hạn (1–3 tháng)',
      status: 'planned',
      expectedRevenueBoost: '15000000',
      expectedProfitBoost: '6000000',
      targetMarginPercent: '35',
      whyItMatters: '',
      keyRisksAndMitigation: '',
      actionStepsText: '',
      notes: ''
    });
    setShowModal(true);
  };

  const openEditModal = (item: StrategyItem) => {
    setEditingStrategy(item);
    setFormData({
      title: item.title,
      pillar: item.pillar,
      impactLevel: item.impactLevel || 'high',
      timeframe: item.timeframe || 'Ngắn hạn (1–3 tháng)',
      status: item.status,
      expectedRevenueBoost: String(item.expectedRevenueBoost ?? 0),
      expectedProfitBoost: String(item.expectedProfitBoost ?? 0),
      targetMarginPercent: String(item.targetMarginPercent ?? 0),
      whyItMatters: item.whyItMatters || '',
      keyRisksAndMitigation: item.keyRisksAndMitigation || '',
      actionStepsText: (item.actionSteps || []).map((s) => s.title).join('\n'),
      notes: item.notes || ''
    });
    setShowModal(true);
  };

  const handleSaveStrategy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim() || isSaving) return;
    setIsSaving(true);
    try {
      const existingStepsMap = new Map<string, boolean>();
      (editingStrategy?.actionSteps || []).forEach((s) => {
        existingStepsMap.set(s.title.trim().toLowerCase(), s.completed);
      });

      const parsedSteps: StrategyActionStep[] = formData.actionStepsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 30)
        .map((line, idx) => ({
          id: `step-${Date.now()}-${idx}`,
          title: line,
          completed: existingStepsMap.get(line.toLowerCase()) || false
        }));

      const payload = {
        title: formData.title.trim(),
        pillar: formData.pillar,
        impactLevel: formData.impactLevel,
        timeframe: formData.timeframe.trim(),
        status: formData.status,
        expectedRevenueBoost: Math.max(0, Math.round(Number(formData.expectedRevenueBoost) || 0)),
        expectedProfitBoost: Math.max(0, Math.round(Number(formData.expectedProfitBoost) || 0)),
        targetMarginPercent: Math.min(100, Math.max(0, Number(formData.targetMarginPercent) || 0)),
        whyItMatters: formData.whyItMatters.trim(),
        keyRisksAndMitigation: formData.keyRisksAndMitigation.trim(),
        actionSteps: parsedSteps,
        notes: formData.notes.trim(),
        sortOrder: editingStrategy?.sortOrder ?? displayStrategies.length + 1
      };

      if (editingStrategy && !editingStrategy.id.startsWith('starter-')) {
        await updateStrategy(editingStrategy.id, payload);
        showNotice('Đã cập nhật chiến lược.');
      } else {
        await addStrategy(payload);
        showNotice('Đã lưu chiến lược mới.');
      }
      setShowModal(false);
      setEditingStrategy(null);
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickStatusChange = async (item: StrategyItem, nextStatus: StrategyStatus) => {
    if (item.id.startsWith('starter-')) {
      const idx = Number(item.id.replace('starter-', '')) - 1;
      const modified = DEFAULT_STRATEGIES.map((d, i) =>
        i === idx ? { ...d, status: nextStatus } : d
      );
      await seedStrategiesBatch(modified);
      showNotice('Đã lưu bộ chiến lược và cập nhật trạng thái.');
      return;
    }
    await updateStrategy(item.id, { ...item, status: nextStatus });
  };

  const handleToggleStep = async (item: StrategyItem, stepId: string) => {
    const nextSteps = (item.actionSteps || []).map((s) =>
      s.id === stepId ? { ...s, completed: !s.completed } : s
    );

    if (item.id.startsWith('starter-')) {
      const idx = Number(item.id.replace('starter-', '')) - 1;
      const modified = DEFAULT_STRATEGIES.map((d, i) =>
        i === idx ? { ...d, actionSteps: nextSteps } : d
      );
      await seedStrategiesBatch(modified);
      showNotice('Đã lưu tiến độ chiến lược vào tài khoản.');
      return;
    }

    await updateStrategy(item.id, { ...item, actionSteps: nextSteps });
  };

  const handleConvertToPlan = async (item: StrategyItem) => {
    if (creatingPlanId) return;
    setCreatingPlanId(item.id);
    try {
      const start = new Date();
      const end = addDays(start, 30);
      await addPlan({
        title: `[Chiến lược] ${item.title}`,
        description: `${item.whyItMatters}${item.keyRisksAndMitigation ? `\n\nLưu ý rủi ro: ${item.keyRisksAndMitigation}` : ''}`,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        status: 'todo',
        subtasks: (item.actionSteps || []).map((st) => ({
          id: Math.random().toString(36).slice(2, 10),
          title: st.title,
          completed: Boolean(st.completed)
        }))
      });
      showNotice('Đã tạo Mục tiêu hành động trong tab Kế hoạch!');
    } finally {
      setCreatingPlanId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingStrategy || isSaving) return;
    if (deletingStrategy.id.startsWith('starter-')) {
      setDeletingStrategy(null);
      return;
    }
    setIsSaving(true);
    try {
      await deleteStrategy(deletingStrategy.id);
      setDeletingStrategy(null);
      showNotice('Đã xóa chiến lược.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-6 right-4 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg text-xs sm:text-sm font-medium flex items-center gap-2.5 max-w-sm">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <Compass className="w-6 h-6 text-emerald-600 shrink-0" />
            <span>Định hướng chiến lược</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Lộ trình tăng trưởng doanh thu, nâng biên lợi nhuận ròng & rút ngắn vòng quay vốn cho trại nấm
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isUsingStarterPreview && (
            <button
              type="button"
              disabled={isSeeding}
              onClick={handleSeedStarterStrategies}
              className="px-3.5 py-2.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap min-h-[44px] flex items-center gap-1.5"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{isSeeding ? 'Đang lưu...' : 'Lưu lộ trình mẫu vào tài khoản'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={openAddModal}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap min-h-[44px] flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Thêm chiến lược</span>
          </button>
        </div>
      </div>

      {/* 4 Financial Baseline & Uplift KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Doanh thu thực tế (Sổ Thu Chi)</div>
          <div className="text-lg sm:text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {formatCurrency(financialBaseline.totalIncome)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            TB {formatCurrency(financialBaseline.avgMonthlyIncome)}/tháng · {financialBaseline.activeCampaignsCount} đợt đang chạy
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Lợi nhuận ròng hiện tại</div>
          <div
            className={cn(
              'text-lg sm:text-2xl font-bold mt-1 tabular-nums',
              financialBaseline.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
            )}
          >
            {formatCurrency(financialBaseline.netProfit)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Biên ròng hiện tại: <strong className="text-slate-700">{financialBaseline.netMargin}%</strong>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Tiềm năng tăng Doanh thu / tháng</div>
          <div className="text-lg sm:text-2xl font-bold text-indigo-700 mt-1 tabular-nums">
            +{formatCurrency(strategySummary.totalPotentialRevenue)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Từ {strategySummary.activeCount} đang chạy & {displayStrategies.filter((s) => s.status === 'planned').length} dự kiến
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Tiềm năng Lợi nhuận ròng / tháng</div>
          <div className="text-lg sm:text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
            +{formatCurrency(strategySummary.totalPotentialProfit)}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Tiến độ hành động: {strategySummary.doneSteps}/{strategySummary.totalSteps} bước
          </div>
        </div>
      </div>

      {/* View Mode Switcher */}
      <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-xl w-full sm:w-fit overflow-x-auto">
        <button
          type="button"
          onClick={() => setViewMode('roadmap')}
          className={cn(
            'flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap min-h-[40px]',
            viewMode === 'roadmap'
              ? 'bg-white text-slate-900 shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          )}
        >
          <TrendingUp className="w-4 h-4 shrink-0" />
          <span>Lộ trình chiến lược ({displayStrategies.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setViewMode('simulator')}
          className={cn(
            'flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap min-h-[40px]',
            viewMode === 'simulator'
              ? 'bg-white text-slate-900 shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          )}
        >
          <Calculator className="w-4 h-4 shrink-0" />
          <span>Mô phỏng Phôi & Chế biến sâu</span>
        </button>

        <button
          type="button"
          onClick={() => setViewMode('matrix')}
          className={cn(
            'flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap min-h-[40px]',
            viewMode === 'matrix'
              ? 'bg-white text-slate-900 shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          )}
        >
          <Layers className="w-4 h-4 shrink-0" />
          <span>So sánh biên lợi nhuận</span>
        </button>
      </div>

      {/* VIEW 1: STRATEGIC ROADMAP */}
      {viewMode === 'roadmap' && (
        <div className="space-y-4">
          {isUsingStarterPreview && (
            <div className="bg-white border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                <strong className="text-emerald-800">Gợi ý bộ 6 chiến lược trọng tâm cho Trại Nấm:</strong>{' '}
                Bạn có thể tick tiến độ, đổi trạng thái hoặc thêm/sửa bất kỳ chiến lược nào — hệ thống sẽ tự lưu lên đám mây khi bạn thao tác.
              </div>
              <button
                type="button"
                onClick={handleSeedStarterStrategies}
                disabled={isSeeding}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px]"
              >
                {isSeeding ? 'Đang lưu...' : 'Lưu toàn bộ ngay'}
              </button>
            </div>
          )}

          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
              <button
                type="button"
                onClick={() => setPillarFilter('all')}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors min-h-[36px]',
                  pillarFilter === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                )}
              >
                Tất cả trụ cột
              </button>
              {(Object.keys(PILLAR_META) as StrategyPillar[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPillarFilter(key)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors min-h-[36px]',
                    pillarFilter === key
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                  )}
                >
                  {PILLAR_META[key].shortLabel}
                </button>
              ))}
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | StrategyStatus)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-700 min-h-[40px] focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">Mọi trạng thái</option>
              <option value="active">Đang triển khai</option>
              <option value="planned">Dự kiến</option>
              <option value="achieved">Đạt mục tiêu</option>
              <option value="paused">Tạm dừng</option>
            </select>
          </div>

          {/* Strategy Cards */}
          {filteredStrategies.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-700">
                Chưa có chiến lược nào trong bộ lọc này.
              </p>
              <button
                type="button"
                onClick={() => {
                  setPillarFilter('all');
                  setStatusFilter('all');
                }}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Xem tất cả chiến lược
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredStrategies.map((item) => {
                const pillar = PILLAR_META[item.pillar] || PILLAR_META.product_expansion;
                const PillarIcon = pillar.icon;
                const totalSteps = item.actionSteps?.length || 0;
                const doneSteps = item.actionSteps?.filter((s) => s.completed).length || 0;
                const progressPct = totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0;
                const isExpanded = expandedIds[item.id] !== false; // default expanded for scannability

                return (
                  <div
                    key={item.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3.5">
                      {/* Top Header & Controls */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 text-xs text-slate-500 flex-wrap">
                            <span className={cn('inline-flex items-center gap-1 font-semibold', pillar.accentText)}>
                              <PillarIcon className="w-3.5 h-3.5 shrink-0" />
                              {pillar.label}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.timeframe || 'Ngắn hạn'}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={cn(
                                'font-semibold',
                                item.impactLevel === 'high' ? 'text-rose-600' : 'text-slate-600'
                              )}
                            >
                              {item.impactLevel === 'high' ? 'Tác động cao' : 'Tác động vừa'}
                            </span>
                          </div>
                          <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                            {item.title}
                          </h3>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <select
                            value={item.status}
                            onChange={(e) =>
                              handleQuickStatusChange(item, e.target.value as StrategyStatus)
                            }
                            aria-label="Trạng thái chiến lược"
                            className={cn(
                              'px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer focus:outline-none min-h-[36px]',
                              STATUS_META[item.status]?.tone || STATUS_META.planned.tone
                            )}
                          >
                            <option value="planned">Dự kiến</option>
                            <option value="active">Đang triển khai</option>
                            <option value="achieved">Đạt mục tiêu</option>
                            <option value="paused">Tạm dừng</option>
                          </select>
                        </div>
                      </div>

                      {/* Financial Impact Row (Clean unboxed hairline divider grid) */}
                      <div className="grid grid-cols-3 gap-2 py-2.5 border-y border-slate-100 text-xs">
                        <div>
                          <span className="text-slate-500 block">Tăng doanh thu</span>
                          <span className="text-sm sm:text-base font-bold text-indigo-700 tabular-nums">
                            +{formatCurrency(item.expectedRevenueBoost)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Tăng lợi nhuận ròng</span>
                          <span className="text-sm sm:text-base font-bold text-emerald-700 tabular-nums">
                            +{formatCurrency(item.expectedProfitBoost)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Biên ròng mục tiêu</span>
                          <span className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                            {item.targetMarginPercent}%
                          </span>
                        </div>
                      </div>

                      {/* Rationale & Risks */}
                      {item.whyItMatters && (
                        <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                          <strong className="text-slate-900">Động lực tăng lợi nhuận: </strong>
                          {item.whyItMatters}
                        </p>
                      )}

                      {item.keyRisksAndMitigation && (
                        <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50/70 rounded-xl p-3">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <span>
                            <strong>Kiểm soát rủi ro: </strong>
                            {item.keyRisksAndMitigation}
                          </span>
                        </div>
                      )}

                      {/* Action Steps Checklist */}
                      {totalSteps > 0 && (
                        <div className="space-y-2 pt-1">
                          <div className="flex items-center justify-between text-xs">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedIds((prev) => ({ ...prev, [item.id]: !isExpanded }))
                              }
                              className="font-semibold text-slate-700 hover:text-slate-900"
                            >
                              Các bước triển khai ({doneSteps}/{totalSteps})
                            </button>
                            <span className="font-bold text-emerald-700 tabular-nums">{progressPct}%</span>
                          </div>
                          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 transition-all duration-300"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>

                          {isExpanded && (
                            <ul className="space-y-1.5 pt-1">
                              {item.actionSteps.map((step) => (
                                <li key={step.id}>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleStep(item, step.id)}
                                    className="w-full text-left flex items-start gap-2.5 py-1.5 px-2 rounded-lg hover:bg-slate-50 transition-colors"
                                  >
                                    {step.completed ? (
                                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                    ) : (
                                      <Circle className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                                    )}
                                    <span
                                      className={cn(
                                        'text-xs sm:text-sm leading-snug',
                                        step.completed ? 'line-through text-slate-400' : 'text-slate-700'
                                      )}
                                    >
                                      {step.title}
                                    </span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      {item.notes && (
                        <p className="text-xs text-slate-500 italic">Ghi chú: {item.notes}</p>
                      )}
                    </div>

                    {/* Footer Actions */}
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={creatingPlanId === item.id}
                        onClick={() => handleConvertToPlan(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold transition-colors min-h-[38px]"
                      >
                        <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {creatingPlanId === item.id
                            ? 'Đang tạo...'
                            : 'Đưa sang tab Kế hoạch'}
                        </span>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="p-2 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors min-w-[38px] min-h-[38px] flex items-center justify-center"
                          title="Chỉnh sửa chiến lược"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        {!item.id.startsWith('starter-') && (
                          <button
                            type="button"
                            onClick={() => setDeletingStrategy(item)}
                            className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors min-w-[38px] min-h-[38px] flex items-center justify-center"
                            title="Xóa chiến lược"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: PROFIT UPLIFT SIMULATOR */}
      {viewMode === 'simulator' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Simulator A: Phôi nấm trồng sẵn */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                    <Package className="w-4 h-4" />
                    <span>Kịch bản 1 · Bán phôi nấm trồng sẵn / Kit tại nhà</span>
                  </span>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 mt-1">
                    Mô phỏng tăng vòng quay vốn & giảm công hái
                  </h3>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Số bịch phôi bán / tháng
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={simSpawn.bagsPerMonth}
                    onChange={(e) =>
                      setSimSpawn((p) => ({ ...p, bagsPerMonth: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold tabular-nums min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Giá bán TB / bịch (VNĐ)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={simSpawn.sellPricePerBag}
                    onChange={(e) =>
                      setSimSpawn((p) => ({ ...p, sellPricePerBag: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold tabular-nums min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Giá vốn SX / bịch (VNĐ)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={simSpawn.productionCostPerBag}
                    onChange={(e) =>
                      setSimSpawn((p) => ({
                        ...p,
                        productionCostPerBag: Math.max(0, Number(e.target.value) || 0)
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Đóng gói + Ship + QC / bịch
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={simSpawn.packAndMarketingPerBag}
                    onChange={(e) =>
                      setSimSpawn((p) => ({
                        ...p,
                        packAndMarketingPerBag: Math.max(0, Number(e.target.value) || 0)
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums min-h-[42px]"
                  />
                </div>
              </div>

              <div className="bg-slate-50 rounded-xl p-3.5 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="text-slate-500 block">Doanh thu phôi</span>
                  <span className="text-sm sm:text-base font-bold text-indigo-700 tabular-nums">
                    {formatCurrency(simCalculations.spawnRevenue)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Lợi nhuận ròng</span>
                  <span
                    className={cn(
                      'text-sm sm:text-base font-bold tabular-nums',
                      simCalculations.spawnNet >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    )}
                  >
                    {formatCurrency(simCalculations.spawnNet)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Biên ròng</span>
                  <span className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                    {simCalculations.spawnMargin}%
                  </span>
                </div>
              </div>
            </div>

            {/* Simulator B: Chế biến sâu */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div>
                <span className="text-xs font-semibold text-amber-700 flex items-center gap-1.5">
                  <Flame className="w-4 h-4" />
                  <span>Kịch bản 2 · Chế biến sâu nấm tươi (Chà bông, Sấy khô, Bột nấm)</span>
                </span>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 mt-1">
                  Mô phỏng nâng giá trị mỗi kg nấm thu hoạch
                </h3>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {DEEP_PROCESSING_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      setSimProcessing((p) => ({
                        ...p,
                        presetId: preset.id,
                        conversionRatio: preset.ratio,
                        processedSellPrice: preset.sellPrice,
                        processingCostPerKg: preset.procCost
                      }))
                    }
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors min-h-[34px]',
                      simProcessing.presetId === preset.id
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Nấm tươi đưa chế biến (kg)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={simProcessing.freshKgPerMonth}
                    onChange={(e) =>
                      setSimProcessing((p) => ({
                        ...p,
                        freshKgPerMonth: Math.max(0, Number(e.target.value) || 0)
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold tabular-nums min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Giá bán tươi nếu bán thô
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={simProcessing.freshWholesalePrice}
                    onChange={(e) =>
                      setSimProcessing((p) => ({
                        ...p,
                        freshWholesalePrice: Math.max(0, Number(e.target.value) || 0)
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Định mức (kg tươi / 1kg TP)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={simProcessing.conversionRatio}
                    onChange={(e) =>
                      setSimProcessing((p) => ({
                        ...p,
                        conversionRatio: Math.max(1, Number(e.target.value) || 1)
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold tabular-nums min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Giá bán TP / kg (VNĐ)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={simProcessing.processedSellPrice}
                    onChange={(e) =>
                      setSimProcessing((p) => ({
                        ...p,
                        processedSellPrice: Math.max(0, Number(e.target.value) || 0)
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold tabular-nums min-h-[42px]"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Chi phí sấy + gia vị + bao bì / 1kg TP (VNĐ)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={simProcessing.processingCostPerKg}
                    onChange={(e) =>
                      setSimProcessing((p) => ({
                        ...p,
                        processingCostPerKg: Math.max(0, Number(e.target.value) || 0)
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums min-h-[42px]"
                  />
                </div>
              </div>

              <div className="bg-slate-50 rounded-xl p-3.5 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="text-slate-500 block">Thành phẩm ({simCalculations.finishedKg} kg)</span>
                  <span className="text-sm sm:text-base font-bold text-indigo-700 tabular-nums">
                    {formatCurrency(simCalculations.processedRevenue)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Lãi ròng tăng thêm</span>
                  <span
                    className={cn(
                      'text-sm sm:text-base font-bold tabular-nums',
                      simCalculations.processedNetGain >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    )}
                  >
                    {simCalculations.processedNetGain >= 0 ? '+' : ''}
                    {formatCurrency(simCalculations.processedNetGain)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Giá trị quy đổi / kg tươi</span>
                  <span className="text-sm sm:text-base font-bold text-amber-700 tabular-nums">
                    {formatCurrency(simCalculations.effectiveFreshPricePerKg)} (x{simCalculations.valueMultiplier})
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Comparison Chart */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  Biểu đồ tác động Doanh thu & Lợi nhuận ròng (theo tháng)
                </h3>
                <p className="text-xs text-slate-500">
                  So sánh mức trung bình hiện tại từ Sổ Thu Chi với kịch bản cộng thêm từ Phôi trồng sẵn & Chế biến sâu
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-500 block">Tổng lãi ròng tăng thêm dự kiến</span>
                <span className="text-lg font-bold text-emerald-700 tabular-nums">
                  +{formatCurrency(simCalculations.totalUpliftNet)} / tháng
                </span>
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={simCalculations.chartData} margin={{ top: 10, right: 16, left: 4, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                  <YAxis
                    tickFormatter={(v) =>
                      v >= 1000000 ? `${Math.round(v / 1000000)}tr` : `${Math.round(v / 1000)}k`
                    }
                    tick={{ fontSize: 11, fill: '#64748b' }}
                  />
                  <Tooltip
                    formatter={(value: any) => formatCurrency(Number(value) || 0)}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px'
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="Doanh thu" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Lợi nhuận ròng" fill="#16a34a" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: PRODUCT MIX & MARGIN MATRIX */}
      {viewMode === 'matrix' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  Ma trận so sánh các dòng doanh thu Trại Nấm
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cơ cấu tối ưu nên phân bổ đa trụ cột: 45% Nấm tươi B2B/D2C · 30% Phôi trồng sẵn · 25% Chế biến sâu
                </p>
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('campaigns')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                >
                  <span>Đối chiếu hiệu quả từng Chiến dịch</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Mô hình / Dòng sản phẩm</th>
                    <th className="px-4 py-3">Biên lợi nhuận ròng</th>
                    <th className="px-4 py-3">Vòng quay vốn</th>
                    <th className="px-4 py-3">Áp lực nhân công</th>
                    <th className="px-4 py-3">Rủi ro rớt giá</th>
                    <th className="px-4 py-3">Vai trò chiến lược</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {PRODUCT_MATRIX.map((row) => (
                    <tr key={row.model} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-3.5 font-semibold text-slate-900">{row.model}</td>
                      <td className="px-4 py-3.5 font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                        {row.marginRange}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700 tabular-nums whitespace-nowrap">
                        {row.cashCycle}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">{row.laborLoad}</td>
                      <td className="px-4 py-3.5 text-slate-600">{row.priceRisk}</td>
                      <td className="px-4 py-3.5 text-slate-700 font-medium">{row.role}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT STRATEGY */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-xl p-5 sm:p-6 shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900">
                {editingStrategy ? 'Chỉnh sửa định hướng chiến lược' : 'Thêm định hướng chiến lược mới'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-700 min-w-[40px] min-h-[40px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStrategy} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tên chiến lược *
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder="VD: Bán phôi nấm trồng sẵn qua đại lý hoa kiểng..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium min-h-[44px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Trụ cột</label>
                  <select
                    value={formData.pillar}
                    onChange={(e) =>
                      setFormData({ ...formData, pillar: e.target.value as StrategyPillar })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white min-h-[44px]"
                  >
                    {(Object.keys(PILLAR_META) as StrategyPillar[]).map((k) => (
                      <option key={k} value={k}>
                        {PILLAR_META[k].shortLabel}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Mức tác động</label>
                  <select
                    value={formData.impactLevel}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        impactLevel: e.target.value as 'high' | 'medium' | 'low'
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white min-h-[44px]"
                  >
                    <option value="high">Tác động cao</option>
                    <option value="medium">Tác động vừa</option>
                    <option value="low">Thử nghiệm</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Trạng thái</label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({ ...formData, status: e.target.value as StrategyStatus })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white min-h-[44px]"
                  >
                    <option value="planned">Dự kiến</option>
                    <option value="active">Đang triển khai</option>
                    <option value="achieved">Đạt mục tiêu</option>
                    <option value="paused">Tạm dừng</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-1">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Khung thời gian</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={formData.timeframe}
                    onChange={(e) => setFormData({ ...formData, timeframe: e.target.value })}
                    placeholder="1–3 tháng"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    +Doanh thu/tháng
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={formData.expectedRevenueBoost}
                    onChange={(e) =>
                      setFormData({ ...formData, expectedRevenueBoost: e.target.value })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    +Lãi ròng/tháng
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={formData.expectedProfitBoost}
                    onChange={(e) =>
                      setFormData({ ...formData, expectedProfitBoost: e.target.value })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Biên ròng (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={formData.targetMarginPercent}
                    onChange={(e) =>
                      setFormData({ ...formData, targetMarginPercent: e.target.value })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums min-h-[44px]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Cơ sở tăng doanh thu & lợi nhuận ròng
                </label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={formData.whyItMatters}
                  onChange={(e) => setFormData({ ...formData, whyItMatters: e.target.value })}
                  placeholder="Giải thích chiến lược này giúp giảm chi phí nào hoặc tăng giá bán ra sao..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Rủi ro cần lưu ý & Cách kiểm soát
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={formData.keyRisksAndMitigation}
                  onChange={(e) =>
                    setFormData({ ...formData, keyRisksAndMitigation: e.target.value })
                  }
                  placeholder="VD: Kiểm soát độ ẩm khi ship xa, thử nghiệm lô nhỏ trước..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Các bước triển khai (mỗi dòng 1 bước)
                </label>
                <textarea
                  rows={4}
                  value={formData.actionStepsText}
                  onChange={(e) => setFormData({ ...formData, actionStepsText: e.target.value })}
                  placeholder={'Bước 1: Đóng gói combo mẫu\nBước 2: Chào 10 khách hàng đầu tiên\nBước 3: Đánh giá biên lợi nhuận thực tế'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Ghi chú thêm</label>
                <input
                  type="text"
                  maxLength={2000}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Ghi chú nội bộ..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm min-h-[44px]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold hover:bg-slate-200 min-h-[44px]"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 min-h-[44px] inline-flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSaving ? 'Đang lưu...' : editingStrategy ? 'Cập nhật' : 'Lưu chiến lược'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DELETE CONFIRMATION */}
      {deletingStrategy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl w-full max-w-sm p-6 shadow-2xl border border-slate-200 text-center space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Xóa chiến lược này?</h3>
            <p className="text-xs sm:text-sm text-slate-600">
              Bạn chắc chắn muốn xóa <strong>{deletingStrategy.title}</strong> khỏi lộ trình?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeletingStrategy(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleConfirmDelete}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
              >
                {isSaving ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
