'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../../supabase';

interface BillRow {
  id: string;
  total_amount: number;
  status: string;
  opened_at: string | null;
}

interface StaffDrinkRow {
  id: string;
  qty: number;
  staff_drink_fee: number;
  is_staff_drink: boolean;
  opened_at: string | null;
}

interface ExpenseRow {
  id: string;
  amount: number;
  expense_date: string | null;
  created_at: string | null;
}

type ViewMode = 'day' | 'month' | 'year';
type CompareMode = 'day-vs-day' | 'month-vs-month' | 'year-vs-year';
type TrendMode = 'daily-in-month' | 'monthly-in-year';

const STAFF_DRINK_RATE_PER_ITEM = 50;

function toLocalDateISO(dateInput?: string | Date | null): string | null {
  if (!dateInput) return null;
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return null;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function shiftDateISO(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return toLocalDateISO(dt) || isoDate;
}

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + deltaMonths, 1);
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
}

function getDaysInMonth(monthKey: string): number {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m || 1, 0).getDate();
}

function formatShortThaiDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
}

function formatThaiMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, 1);
  return dt.toLocaleDateString('th-TH', { month: 'short', year: '2-digit' });
}

export default function AdminSalesReportPage() {
  const router = useRouter();

  const todayISO = useMemo(() => toLocalDateISO(new Date()) || '2026-12-05', []);
  const currentMonthKey = useMemo(() => todayISO.slice(0, 7), [todayISO]);
  const currentYear = useMemo(() => todayISO.slice(0, 4), [todayISO]);

  // Session & Admin Name
  const [adminName, setAdminName] = useState<string>('Admin');

  // ตัวกรองช่วงเวลาหลัก
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [selectedDay, setSelectedDay] = useState<string>(todayISO);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);
  const [selectedYear, setSelectedYear] = useState<string>(currentYear);

  // ตัวเลือกโหมดเปรียบเทียบ & กราฟแนวโน้ม
  const [compareMode, setCompareMode] = useState<CompareMode>('month-vs-month');
  const [trendMode, setTrendMode] = useState<TrendMode>('daily-in-month');
  const [selectedTrendIndex, setSelectedTrendIndex] = useState<number | null>(null);

  // ข้อมูลจริงจาก Supabase
  const [bills, setBills] = useState<BillRow[]>([]);
  const [staffDrinks, setStaffDrinks] = useState<StaffDrinkRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [budgetMap, setBudgetMap] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modal ตั้งเป้า Budget รายเดือน
  const [showBudgetModal, setShowBudgetModal] = useState<boolean>(false);
  const [budgetInput, setBudgetInput] = useState<string>('');
  const [savingBudget, setSavingBudget] = useState<boolean>(false);

  // ซิงก์โหมดเปรียบเทียบอัตโนมัติเมื่อเปลี่ยนมุมมองหลัก
  const handleChangeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    if (mode === 'day') {
      setCompareMode('day-vs-day');
    } else if (mode === 'month') {
      setCompareMode('month-vs-month');
      setTrendMode('daily-in-month');
    } else {
      setCompareMode('year-vs-year');
      setTrendMode('monthly-in-year');
    }
    setSelectedTrendIndex(null);
  };

  useEffect(() => {
    const checkSession = async () => {
      try {
        const res = await fetch('/api/auth');
        const data = await res.json();
        if (data?.authenticated && data?.user) {
          setAdminName(data.user.display_name || data.user.username || 'Admin');
        }
      } catch {
        // ignore
      }
    };
    checkSession();
  }, []);

  const fetchAllAnalyticsData = async () => {
    try {
      setLoading(true);
      setErrorMsg(null);

      const [
        { data: billsData, error: billsErr },
        { data: drinkItemsData, error: drinkErr },
        { data: expensesData, error: expErr },
        { data: budgetsData, error: budErr },
      ] = await Promise.all([
        supabase
          .from('bills')
          .select('id, total_amount, status, opened_at')
          .neq('status', 'cancelled'),
        supabase
          .from('bill_items')
          .select(`
            id,
            qty,
            staff_drink_fee,
            is_staff_drink,
            bills!inner (
              status,
              opened_at
            )
          `)
          .eq('is_staff_drink', true)
          .neq('bills.status', 'cancelled'),
        supabase
          .from('expenses')
          .select('id, amount, expense_date, created_at'),
        supabase
          .from('monthly_budgets')
          .select('month_key, target_sales'),
      ]);

      if (billsErr) throw billsErr;
      if (drinkErr) throw drinkErr;
      if (expErr) throw expErr;

      const mappedBills: BillRow[] = (billsData || []).map((b: any) => ({
        id: String(b.id),
        total_amount: Number(b.total_amount || 0),
        status: String(b.status || 'active'),
        opened_at: b.opened_at || null,
      }));

      const mappedDrinks: StaffDrinkRow[] = (drinkItemsData || []).map((d: any) => {
        const billObj = Array.isArray(d.bills) ? d.bills[0] : d.bills;
        const qty = Number(d.qty || 0);
        const rawFee = Number(d.staff_drink_fee || 0);
        const effectiveFee = rawFee > 0 ? rawFee : qty * STAFF_DRINK_RATE_PER_ITEM;
        return {
          id: String(d.id),
          qty,
          staff_drink_fee: effectiveFee,
          is_staff_drink: true,
          opened_at: billObj?.opened_at || null,
        };
      });

      const mappedExpenses: ExpenseRow[] = (expensesData || []).map((e: any) => ({
        id: String(e.id),
        amount: Number(e.amount || 0),
        expense_date: e.expense_date || null,
        created_at: e.created_at || null,
      }));

      const nextBudgetMap: Record<string, number> = {};
      if (!budErr && budgetsData) {
        budgetsData.forEach((row: any) => {
          if (row.month_key) {
            nextBudgetMap[String(row.month_key)] = Number(row.target_sales || 0);
          }
        });
      }

      setBills(mappedBills);
      setStaffDrinks(mappedDrinks);
      setExpenses(mappedExpenses);
      setBudgetMap(nextBudgetMap);
    } catch (err: any) {
      console.error('Error loading dashboard analytics:', err);
      setErrorMsg(err?.message || 'ไม่สามารถโหลดข้อมูลรายงานได้');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAllAnalyticsData();
  }, []);

  // ช่วยคำนวณยอดขาย และค่าใช้จ่าย (expenses + ค่าดื่มพนักงาน) ตามเงื่อนไขวันที่/เดือน/ปี
  const calcPeriodMetrics = (predicateISO: (isoDate: string) => boolean) => {
    let sales = 0;
    bills.forEach((b) => {
      const iso = toLocalDateISO(b.opened_at);
      if (iso && predicateISO(iso)) {
        sales += Number(b.total_amount || 0);
      }
    });

    let generalExpense = 0;
    expenses.forEach((e) => {
      const iso = e.expense_date ? e.expense_date.slice(0, 10) : toLocalDateISO(e.created_at);
      if (iso && predicateISO(iso)) {
        generalExpense += Number(e.amount || 0);
      }
    });

    let staffDrinkExpense = 0;
    staffDrinks.forEach((d) => {
      const iso = toLocalDateISO(d.opened_at);
      if (iso && predicateISO(iso)) {
        staffDrinkExpense += Number(d.staff_drink_fee || 0);
      }
    });

    const totalExpense = generalExpense + staffDrinkExpense;
    const netBalance = sales - totalExpense;

    return {
      sales,
      generalExpense,
      staffDrinkExpense,
      totalExpense,
      netBalance,
    };
  };

  // ตัวกรองช่วงเวลาหลักตาม ViewMode
  const primaryPredicate = useMemo(() => {
    if (viewMode === 'day') {
      return (iso: string) => iso === selectedDay;
    }
    if (viewMode === 'month') {
      return (iso: string) => iso.startsWith(selectedMonth);
    }
    return (iso: string) => iso.startsWith(selectedYear);
  }, [viewMode, selectedDay, selectedMonth, selectedYear]);

  // ตัวกรองช่วงก่อนหน้า สำหรับการ์ดสรุป
  const prevPrimaryPredicate = useMemo(() => {
    if (viewMode === 'day') {
      const prevDay = shiftDateISO(selectedDay, -1);
      return (iso: string) => iso === prevDay;
    }
    if (viewMode === 'month') {
      const prevMonth = shiftMonthKey(selectedMonth, -1);
      return (iso: string) => iso.startsWith(prevMonth);
    }
    const prevYear = String(Number(selectedYear) - 1);
    return (iso: string) => iso.startsWith(prevYear);
  }, [viewMode, selectedDay, selectedMonth, selectedYear]);

  const currentSummary = useMemo(() => calcPeriodMetrics(primaryPredicate), [
    primaryPredicate,
    bills,
    expenses,
    staffDrinks,
  ]);

  const prevSummary = useMemo(() => calcPeriodMetrics(prevPrimaryPredicate), [
    prevPrimaryPredicate,
    bills,
    expenses,
    staffDrinks,
  ]);

  const salesDiff = currentSummary.sales - prevSummary.sales;
  const salesDiffPercent = useMemo(() => {
    if (prevSummary.sales === 0) {
      return currentSummary.sales > 0 ? 100 : 0;
    }
    return (salesDiff / prevSummary.sales) * 100;
  }, [currentSummary.sales, prevSummary.sales, salesDiff]);

  // ข้อมูลสำหรับโซนเปรียบเทียบแบบเลือกได้ (วันต่อวัน / เดือนต่อเดือน / ปีต่อปี)
  const comparisonData = useMemo(() => {
    let currentSales = 0;
    let previousSales = 0;
    let currentLabel = '';
    let previousLabel = '';

    if (compareMode === 'day-vs-day') {
      const prevDay = shiftDateISO(selectedDay, -1);
      currentSales = calcPeriodMetrics((iso) => iso === selectedDay).sales;
      previousSales = calcPeriodMetrics((iso) => iso === prevDay).sales;
      currentLabel = formatShortThaiDate(selectedDay);
      previousLabel = formatShortThaiDate(prevDay);
    } else if (compareMode === 'month-vs-month') {
      const prevMonth = shiftMonthKey(selectedMonth, -1);
      currentSales = calcPeriodMetrics((iso) => iso.startsWith(selectedMonth)).sales;
      previousSales = calcPeriodMetrics((iso) => iso.startsWith(prevMonth)).sales;
      currentLabel = formatThaiMonth(selectedMonth);
      previousLabel = formatThaiMonth(prevMonth);
    } else {
      const prevYear = String(Number(selectedYear) - 1);
      currentSales = calcPeriodMetrics((iso) => iso.startsWith(selectedYear)).sales;
      previousSales = calcPeriodMetrics((iso) => iso.startsWith(prevYear)).sales;
      currentLabel = `ปี ${selectedYear}`;
      previousLabel = `ปี ${prevYear}`;
    }

    const totalPair = currentSales + previousSales;
    const currentSharePct = totalPair > 0 ? (currentSales / totalPair) * 100 : 50;
    const previousSharePct = totalPair > 0 ? (previousSales / totalPair) * 100 : 50;
    const diff = currentSales - previousSales;
    const growthPct = previousSales > 0 ? (diff / previousSales) * 100 : currentSales > 0 ? 100 : 0;

    return {
      currentSales,
      previousSales,
      currentLabel,
      previousLabel,
      currentSharePct,
      previousSharePct,
      diff,
      growthPct,
    };
  }, [compareMode, selectedDay, selectedMonth, selectedYear, bills, expenses, staffDrinks]);

  // ข้อมูลวางแผน Budget รายเดือน (ผูกกับ selectedMonth และตาราง monthly_budgets ใน Supabase)
  const budgetProgress = useMemo(() => {
    const targetSales = Number(budgetMap[selectedMonth] || 0);
    const actualMonthSales = calcPeriodMetrics((iso) => iso.startsWith(selectedMonth)).sales;

    const totalDays = getDaysInMonth(selectedMonth);
    let elapsedDays = totalDays;
    if (selectedMonth === currentMonthKey) {
      const dayOfMonth = Number(todayISO.slice(8, 10));
      elapsedDays = Math.min(Math.max(dayOfMonth, 1), totalDays);
    } else if (selectedMonth > currentMonthKey) {
      elapsedDays = 0;
    }

    const achievedPct = targetSales > 0 ? (actualMonthSales / targetSales) * 100 : 0;
    const remainingAmount = Math.max(targetSales - actualMonthSales, 0);
    const exceededAmount = Math.max(actualMonthSales - targetSales, 0);
    const remainingPct = targetSales > 0 ? Math.max(((targetSales - actualMonthSales) / targetSales) * 100, 0) : 0;
    const exceededPct = targetSales > 0 ? Math.max(((actualMonthSales - targetSales) / targetSales) * 100, 0) : 0;

    return {
      targetSales,
      actualMonthSales,
      totalDays,
      elapsedDays,
      achievedPct,
      remainingAmount,
      exceededAmount,
      remainingPct,
      exceededPct,
    };
  }, [budgetMap, selectedMonth, currentMonthKey, todayISO, bills, expenses, staffDrinks]);

  // ข้อมูลกราฟแนวโน้ม (รายวันทั้งเดือน หรือ รายเดือนทั้งปี)
  const trendSeries = useMemo(() => {
    if (trendMode === 'daily-in-month') {
      const days = getDaysInMonth(selectedMonth);
      const points: { label: string; subLabel: string; sales: number }[] = [];
      for (let d = 1; d <= days; d += 1) {
        const dd = String(d).padStart(2, '0');
        const iso = `${selectedMonth}-${dd}`;
        const daySales = calcPeriodMetrics((k) => k === iso).sales;
        points.push({
          label: `${d}`,
          subLabel: `${dd}/${selectedMonth.slice(5, 7)}`,
          sales: daySales,
        });
      }
      const maxSales = Math.max(...points.map((p) => p.sales), 0);
      const bestPoint = points.reduce(
        (best, cur) => (cur.sales > best.sales ? cur : best),
        { label: '-', subLabel: '-', sales: 0 }
      );
      return { points, maxSales, bestPoint };
    }

    const points: { label: string; subLabel: string; sales: number }[] = [];
    for (let m = 1; m <= 12; m += 1) {
      const mm = String(m).padStart(2, '0');
      const mKey = `${selectedYear}-${mm}`;
      const mSales = calcPeriodMetrics((k) => k.startsWith(mKey)).sales;
      points.push({
        label: formatThaiMonth(mKey).split(' ')[0],
        subLabel: mKey,
        sales: mSales,
      });
    }
    const maxSales = Math.max(...points.map((p) => p.sales), 0);
    const bestPoint = points.reduce(
      (best, cur) => (cur.sales > best.sales ? cur : best),
      { label: '-', subLabel: '-', sales: 0 }
    );
    return { points, maxSales, bestPoint };
  }, [trendMode, selectedMonth, selectedYear, bills, expenses, staffDrinks]);

  // บันทึก Budget รายเดือนลงตาราง monthly_budgets ใน Supabase โดยตรง
  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericTarget = Number(budgetInput);
    if (Number.isNaN(numericTarget) || numericTarget < 0) return;

    try {
      setSavingBudget(true);
      const { error } = await supabase
        .from('monthly_budgets')
        .upsert(
          {
            month_key: selectedMonth,
            target_sales: numericTarget,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'month_key' }
        );

      if (error) throw error;

      setBudgetMap((prev) => ({
        ...prev,
        [selectedMonth]: numericTarget,
      }));
      setShowBudgetModal(false);
    } catch (err: any) {
      console.error('Error saving budget:', err);
      alert(err?.message || 'บันทึกเป้า Budget ไม่สำเร็จ');
    } finally {
      setSavingBudget(false);
    }
  };

  // คำนวณ SVG Donut Circle
  const donutRadius = 42;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const currentStrokeLength = (comparisonData.currentSharePct / 100) * donutCircumference;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans pb-12">
      {/* Sticky Mobile-First Header */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-4 py-3.5 shadow-lg">
        <div className="max-w-4xl mx-auto space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => router.push('/dashboard')}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                >
                  ← กลับ
                </button>
                <span className="text-xs text-slate-400 truncate">{adminName}</span>
              </div>
              <h1 className="text-base sm:text-xl font-black text-amber-400 truncate mt-1">
                📊 รายงานยอดขาย &amp; ค่าใช้จ่าย
              </h1>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={fetchAllAnalyticsData}
                className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
              >
                ↻
              </button>
              <button
                type="button"
                onClick={() => {
                  setBudgetInput(String(budgetMap[selectedMonth] || ''));
                  setShowBudgetModal(true);
                }}
                className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black shadow-md shadow-amber-500/20 cursor-pointer"
              >
                🎯 ตั้งเป้า
              </button>
            </div>
          </div>

          {/* สลับมุมมองหลัก: รายวัน / รายเดือน / รายปี */}
          <div className="grid grid-cols-3 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {[
              { id: 'day', label: 'รายวัน' },
              { id: 'month', label: 'รายเดือน' },
              { id: 'year', label: 'รายปี' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleChangeViewMode(tab.id as ViewMode)}
                className={`py-2 rounded-lg text-xs font-black transition cursor-pointer ${
                  viewMode === tab.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* ตัวเลือกวันที่ / เดือน / ปี */}
          <div className="flex items-center gap-2">
            {viewMode === 'day' && (
              <input
                type="date"
                value={selectedDay}
                onChange={(e) => {
                  setSelectedDay(e.target.value);
                  setSelectedMonth(e.target.value.slice(0, 7));
                  setSelectedYear(e.target.value.slice(0, 4));
                }}
                className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-mono outline-none focus:border-amber-500"
              />
            )}

            {viewMode === 'month' && (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  setSelectedMonth(e.target.value);
                  setSelectedYear(e.target.value.slice(0, 4));
                }}
                className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-mono outline-none focus:border-amber-500"
              />
            )}

            {viewMode === 'year' && (
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-mono outline-none focus:border-amber-500"
              >
                {[currentYear, String(Number(currentYear) - 1), String(Number(currentYear) - 2)].map(
                  (yr) => (
                    <option key={yr} value={yr}>
                      ปี ค.ศ. {yr}
                    </option>
                  )
                )}
              </select>
            )}

            <button
              type="button"
              onClick={() => {
                setSelectedDay(todayISO);
                setSelectedMonth(currentMonthKey);
                setSelectedYear(currentYear);
              }}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-bold shrink-0 cursor-pointer"
            >
              ปัจจุบัน
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-4 space-y-5">
        {loading ? (
          <div className="py-20 text-center text-sm font-bold text-slate-400">
            กำลังประมวลผลยอดขาย ค่าใช้จ่าย และค่าดื่มพนักงาน...
          </div>
        ) : errorMsg ? (
          <div className="bg-rose-950/30 border border-rose-500/30 rounded-2xl p-5 text-center text-sm font-bold text-rose-300">
            {errorMsg}
          </div>
        ) : (
          <>
            {/* 1. การ์ดสรุปยอดหลัก (2x2 บนมือถือ, 4 คอลัมน์บน iPad) */}
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <p className="text-[11px] text-slate-400 font-semibold">ยอดขายรวม</p>
                <p className="text-lg sm:text-xl font-black text-amber-400 font-mono mt-1">
                  ฿{currentSummary.sales.toLocaleString()}
                </p>
                <p className="text-[10px] text-slate-500 mt-1">บิลไม่ถูกยกเลิก</p>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <p className="text-[11px] text-rose-300 font-semibold">ค่าใช้จ่ายรวม</p>
                <p className="text-lg sm:text-xl font-black text-rose-400 font-mono mt-1">
                  ฿{currentSummary.totalExpense.toLocaleString()}
                </p>
                <p className="text-[10px] text-slate-400 mt-1 leading-tight">
                  จ่ายร้าน ฿{currentSummary.generalExpense.toLocaleString()} + ค่าดื่ม ฿
                  {currentSummary.staffDrinkExpense.toLocaleString()}
                </p>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <p className="text-[11px] text-slate-300 font-semibold">ยอดหักลบ (สุทธิ)</p>
                <p
                  className={`text-lg sm:text-xl font-black font-mono mt-1 ${
                    currentSummary.netBalance >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {currentSummary.netBalance >= 0 ? '' : '-'}฿
                  {Math.abs(currentSummary.netBalance).toLocaleString()}
                </p>
                <p className="text-[10px] text-slate-500 mt-1">ขาย − ค่าใช้จ่าย</p>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <p className="text-[11px] text-sky-300 font-semibold">เทียบช่วงก่อนหน้า</p>
                <p
                  className={`text-base sm:text-lg font-black font-mono mt-1 ${
                    salesDiff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {salesDiff >= 0 ? '+' : '-'}฿{Math.abs(salesDiff).toLocaleString()}
                </p>
                <p
                  className={`text-[11px] font-bold font-mono mt-0.5 ${
                    salesDiffPercent >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {salesDiffPercent >= 0 ? '▲ +' : '▼ '}
                  {salesDiffPercent.toFixed(1)}%
                </p>
              </div>
            </section>

            {/* หมายเหตุ Requirement ค่าแรงรายวัน */}
            <div className="bg-slate-900/70 border border-amber-500/20 rounded-2xl px-4 py-2.5 text-[11px] text-slate-300 flex items-start gap-2">
              <span className="text-amber-400 font-black shrink-0">NOTE:</span>
              <span>
                ค่าดื่มพนักงานคิดรวมในค่าใช้จ่ายแล้ว ส่วน <strong>ค่าแรงรายวันของพนักงาน</strong>{' '}
                (อิงตามวันมาทำงานจริง/วันหยุด) เก็บไว้เป็นเฟสถัดไปครับ
              </span>
            </div>

            {/* 2. โซนเปรียบเทียบยอดขาย: กราฟวงกลม (%) + กราฟแท่งเทียบ */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
              <div className="flex flex-col gap-2.5">
                <div>
                  <h2 className="text-sm sm:text-base font-black text-amber-400">
                    🥧 เทียบยอดขายย้อนหลัง (% และผลต่าง)
                  </h2>
                  <p className="text-xs text-slate-400">
                    เลือกเทียบวันต่อวัน เดือนต่อเดือน หรือปีต่อปี
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-[11px] font-bold">
                  {[
                    { id: 'day-vs-day', label: 'วันต่อวัน' },
                    { id: 'month-vs-month', label: 'เดือนต่อเดือน' },
                    { id: 'year-vs-year', label: 'ปีต่อปี' },
                  ].map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCompareMode(c.id as CompareMode)}
                      className={`py-2 rounded-lg transition cursor-pointer ${
                        compareMode === c.id
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                {/* กราฟวงกลมสัดส่วน % */}
                <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 flex items-center gap-4">
                  <div className="relative w-28 h-28 shrink-0">
                    <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                      <circle
                        cx="50"
                        cy="50"
                        r={donutRadius}
                        fill="transparent"
                        stroke="#334155"
                        strokeWidth="14"
                      />
                      <circle
                        cx="50"
                        cy="50"
                        r={donutRadius}
                        fill="transparent"
                        stroke="#f59e0b"
                        strokeWidth="14"
                        strokeDasharray={`${currentStrokeLength} ${donutCircumference}`}
                        strokeLinecap="round"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="text-sm font-black text-amber-400 font-mono">
                        {comparisonData.currentSharePct.toFixed(0)}%
                      </span>
                      <span className="text-[9px] text-slate-400">ช่วงปัจจุบัน</span>
                    </div>
                  </div>

                  <div className="space-y-2 flex-1 min-w-0 text-xs">
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-amber-400 font-bold truncate">
                          ● {comparisonData.currentLabel}
                        </span>
                        <span className="font-mono font-black text-amber-300">
                          {comparisonData.currentSharePct.toFixed(1)}%
                        </span>
                      </div>
                      <p className="font-mono text-sm font-black text-white">
                        ฿{comparisonData.currentSales.toLocaleString()}
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-slate-400 font-bold truncate">
                          ● {comparisonData.previousLabel}
                        </span>
                        <span className="font-mono font-bold text-slate-300">
                          {comparisonData.previousSharePct.toFixed(1)}%
                        </span>
                      </div>
                      <p className="font-mono text-xs font-bold text-slate-300">
                        ฿{comparisonData.previousSales.toLocaleString()}
                      </p>
                    </div>

                    <div className="pt-1.5 border-t border-slate-800 flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">ผลต่าง:</span>
                      <span
                        className={`font-mono font-black ${
                          comparisonData.diff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {comparisonData.diff >= 0 ? '+' : '-'}฿
                        {Math.abs(comparisonData.diff).toLocaleString()} (
                        {comparisonData.growthPct >= 0 ? '+' : ''}
                        {comparisonData.growthPct.toFixed(1)}%)
                      </span>
                    </div>
                  </div>
                </div>

                {/* กราฟแท่งเทียบ Current vs Previous */}
                <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <p className="text-xs font-bold text-slate-300">กราฟแท่งเทียบยอดขาย</p>
                  {(() => {
                    const maxVal = Math.max(
                      comparisonData.currentSales,
                      comparisonData.previousSales,
                      1
                    );
                    const curPct = Math.max(
                      (comparisonData.currentSales / maxVal) * 100,
                      comparisonData.currentSales > 0 ? 8 : 2
                    );
                    const prevPct = Math.max(
                      (comparisonData.previousSales / maxVal) * 100,
                      comparisonData.previousSales > 0 ? 8 : 2
                    );

                    return (
                      <div className="space-y-3">
                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-bold text-amber-400">
                              {comparisonData.currentLabel}
                            </span>
                            <span className="font-mono font-black text-white">
                              ฿{comparisonData.currentSales.toLocaleString()}
                            </span>
                          </div>
                          <div className="w-full h-5 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                            <div
                              className="h-full bg-gradient-to-r from-amber-500 to-amber-300 rounded-full transition-all duration-300"
                              style={{ width: `${curPct}%` }}
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-bold text-slate-400">
                              {comparisonData.previousLabel}
                            </span>
                            <span className="font-mono font-bold text-slate-300">
                              ฿{comparisonData.previousSales.toLocaleString()}
                            </span>
                          </div>
                          <div className="w-full h-5 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                            <div
                              className="h-full bg-slate-500 rounded-full transition-all duration-300"
                              style={{ width: `${prevPct}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </section>

            {/* 3. โซนวางแผน Budget รายเดือน & เปอร์เซ็นต์ความคืบหน้า */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm sm:text-base font-black text-amber-400">
                    🎯 เป้ายอดขายรายเดือน ({formatThaiMonth(selectedMonth)})
                  </h2>
                  <p className="text-xs text-slate-400">
                    ผ่านไปแล้ว {budgetProgress.elapsedDays} / {budgetProgress.totalDays} วันของเดือน
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBudgetInput(String(budgetProgress.targetSales || ''));
                    setShowBudgetModal(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-bold cursor-pointer"
                >
                  แก้ไขเป้า
                </button>
              </div>

              {budgetProgress.targetSales <= 0 ? (
                <div className="bg-slate-950 border border-dashed border-slate-700 rounded-2xl p-4 text-center space-y-2">
                  <p className="text-xs text-slate-300 font-bold">
                    ยังไม่ได้ตั้งเป้ายอดขายสำหรับเดือน {formatThaiMonth(selectedMonth)}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetInput('');
                      setShowBudgetModal(true);
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black cursor-pointer"
                  >
                    + ตั้งเป้ายอดขายเดือนนี้
                  </button>
                </div>
              ) : (
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="text-[11px] text-slate-400">ทำได้แล้ว</span>
                      <p className="text-lg font-black text-emerald-400 font-mono">
                        ฿{budgetProgress.actualMonthSales.toLocaleString()}
                      </p>
                    </div>
                    <div className="text-center">
                      <span className="text-xl font-black text-amber-400 font-mono">
                        {budgetProgress.achievedPct.toFixed(1)}%
                      </span>
                      <p className="text-[10px] text-slate-400">ของเป้า</p>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] text-slate-400">เป้า Budget</span>
                      <p className="text-base font-black text-slate-200 font-mono">
                        ฿{budgetProgress.targetSales.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="w-full h-3.5 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 via-amber-400 to-amber-300 rounded-full transition-all duration-300"
                      style={{ width: `${Math.min(budgetProgress.achievedPct, 100)}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1">
                    {budgetProgress.remainingAmount > 0 ? (
                      <>
                        <span className="text-slate-300">
                          ขาดอีก{' '}
                          <strong className="text-amber-300 font-mono">
                            ฿{budgetProgress.remainingAmount.toLocaleString()}
                          </strong>
                        </span>
                        <span className="text-amber-400 font-mono font-bold">
                          อีก {budgetProgress.remainingPct.toFixed(1)}% ถึงเป้า
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="text-emerald-400 font-bold">
                          ทะลุเป้า +฿{budgetProgress.exceededAmount.toLocaleString()}
                        </span>
                        <span className="text-emerald-300 font-mono font-bold">
                          เกินเป้า +{budgetProgress.exceededPct.toFixed(1)}%
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* 4. โซนกราฟแนวโน้ม (รายวันทั้งเดือน & รายเดือนทั้งปี) */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
              <div className="flex flex-col gap-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm sm:text-base font-black text-amber-400">
                      📈 แนวโน้มยอดขาย
                    </h2>
                    <p className="text-xs text-slate-400">
                      แตะที่แท่งเพื่อดูยอดละเอียดของวันหรือเดือนนั้น
                    </p>
                  </div>

                  {trendSeries.bestPoint.sales > 0 && (
                    <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-2.5 py-1.5 text-right shrink-0">
                      <span className="block text-[10px] text-amber-300 font-bold">
                        ยอดสูงสุด ({trendSeries.bestPoint.subLabel})
                      </span>
                      <span className="block text-xs font-black text-amber-400 font-mono">
                        ฿{trendSeries.bestPoint.sales.toLocaleString()}
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setTrendMode('daily-in-month');
                      setSelectedTrendIndex(null);
                    }}
                    className={`py-2 rounded-lg transition cursor-pointer ${
                      trendMode === 'daily-in-month'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    รายวันทั้งเดือน
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTrendMode('monthly-in-year');
                      setSelectedTrendIndex(null);
                    }}
                    className={`py-2 rounded-lg transition cursor-pointer ${
                      trendMode === 'monthly-in-year'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    รายเดือนทั้งปี
                  </button>
                </div>
              </div>

              {/* แถบแสดงค่าของจุดที่แตะเลือก */}
              {selectedTrendIndex !== null && trendSeries.points[selectedTrendIndex] && (
                <div className="bg-slate-950 border border-amber-500/30 rounded-xl px-3.5 py-2.5 flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-200">
                    ช่วง {trendSeries.points[selectedTrendIndex].subLabel}
                  </span>
                  <span className="font-mono font-black text-amber-400 text-sm">
                    ฿{trendSeries.points[selectedTrendIndex].sales.toLocaleString()}
                  </span>
                </div>
              )}

              {/* กราฟแท่งแนวนอนเลื่อนดูได้สบายบนมือถือ */}
              <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3 overflow-x-auto">
                <div
                  className="flex items-end gap-1.5 h-44 pt-6 pb-1"
                  style={{
                    minWidth:
                      trendMode === 'daily-in-month'
                        ? `${Math.max(trendSeries.points.length * 22, 320)}px`
                        : '100%',
                  }}
                >
                  {trendSeries.points.map((pt, idx) => {
                    const heightPct =
                      trendSeries.maxSales > 0
                        ? Math.max((pt.sales / trendSeries.maxSales) * 100, pt.sales > 0 ? 8 : 2)
                        : 2;
                    const isBest = pt.sales > 0 && pt.sales === trendSeries.bestPoint.sales;
                    const isSelected = selectedTrendIndex === idx;

                    return (
                      <button
                        key={pt.subLabel}
                        type="button"
                        onClick={() => setSelectedTrendIndex(idx)}
                        className="flex-1 h-full flex flex-col items-center justify-end gap-1 group cursor-pointer"
                      >
                        <div className="w-full flex-1 flex items-end justify-center">
                          <div
                            className={`w-full max-w-[24px] rounded-t-md transition-all ${
                              isSelected
                                ? 'bg-emerald-400'
                                : isBest
                                ? 'bg-amber-400'
                                : 'bg-amber-500/60 group-hover:bg-amber-400'
                            }`}
                            style={{ height: `${heightPct}%` }}
                            title={`${pt.subLabel}: ฿${pt.sales.toLocaleString()}`}
                          />
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 truncate w-full text-center">
                          {pt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Modal ตั้งเป้ายอดขายรายเดือน (บันทึกเข้า monthly_budgets ใน Supabase) */}
      {showBudgetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveBudget}
            className="bg-slate-900 border border-amber-500/30 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl"
          >
            <div>
              <p className="text-[10px] font-bold tracking-[0.2em] text-amber-400 uppercase">
                MONTHLY BUDGET TARGET
              </p>
              <h3 className="text-lg font-black text-white mt-0.5">
                ตั้งเป้ายอดขาย ({formatThaiMonth(selectedMonth)})
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                บันทึกเข้าฐานข้อมูลจริงเพื่อคำนวณ % เป้าหมายและวันที่ผ่านมาแล้ว
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">
                เป้ายอดขายรวมทั้งเดือน (บาท)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={budgetInput}
                onChange={(e) => setBudgetInput(e.target.value)}
                placeholder="เช่น 150000"
                className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-xl px-4 py-3 text-sm font-mono text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowBudgetModal(false)}
                className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={savingBudget}
                className="py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-xs font-black text-slate-950 cursor-pointer"
              >
                {savingBudget ? 'กำลังบันทึก...' : 'บันทึกเป้า'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}