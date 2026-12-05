'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../supabase';
import { logAuditEvent, type AuditActor } from '../lib/auditLogger';
import { getCurrentAuditActor } from '../lib/currentActor';

interface StaffMenuItem {
  id: string;
  name: string;
  normal_price: number;
  tournament_price: number;
  category: string;
  stockQty: number;
  minStock: number;
}

interface StaffDrinkRecord {
  id: string;
  productName: string;
  qty: number;
  drinkFee: number;
  lineTotal: number;
  recipientName: string;
  billNumber: string;
  customerName: string;
  openedAt: string | null;
  billStatus: string;
}

interface ActiveBlockInfo {
  id: number;
  name: string;
  status: string;
  customer: string;
  bill_code: string;
  time: string;
}

interface ActiveBillDetail {
  billNumber: string;
  customerName: string;
  openedAt: string | null;
  totalAmount: number;
  items: {
    id: string;
    name: string;
    qty: number;
    unitPrice: number;
    lineTotal: number;
  }[];
}

export default function StaffPortalPage() {
  const router = useRouter();

  const todayISO = useMemo(() => {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }, []);

  const currentMonthISO = useMemo(() => todayISO.slice(0, 7), [todayISO]);

  // Active Tab: 'menu' | 'drinks' | 'blocks'
  const [activeTab, setActiveTab] = useState<'menu' | 'drinks' | 'blocks'>('menu');

  // Staff Session Info
  const [staffName, setStaffName] = useState<string>('กำลังโหลด...');
  const [staffActor, setStaffActor] = useState<AuditActor | null>(null);
  const [loggingOut, setLoggingOut] = useState<boolean>(false);

  // Tab 1: Menu + Stock + Customer QR Modal
  const [menuItems, setMenuItems] = useState<StaffMenuItem[]>([]);
  const [categories, setCategories] = useState<string[]>(['ทั้งหมด']);
  const [selectedCategory, setSelectedCategory] = useState<string>('ทั้งหมด');
  const [menuSearch, setMenuSearch] = useState<string>('');
  const [loadingMenu, setLoadingMenu] = useState<boolean>(true);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [showQrModal, setShowQrModal] = useState<boolean>(false);
  const [publicMenuUrl, setPublicMenuUrl] = useState<string>('');

  // Tab 2: My Staff Drinks & Income
  const [drinkRecords, setDrinkRecords] = useState<StaffDrinkRecord[]>([]);
  const [loadingDrinks, setLoadingDrinks] = useState<boolean>(true);
  const [drinkFilterMode, setDrinkFilterMode] = useState<'day' | 'range' | 'month' | 'year' | 'all'>('day');
  const [drinkSelectedDay, setDrinkSelectedDay] = useState<string>(todayISO);
  const [drinkStartDate, setDrinkStartDate] = useState<string>(todayISO);
  const [drinkEndDate, setDrinkEndDate] = useState<string>(todayISO);
  const [drinkSelectedMonth, setDrinkSelectedMonth] = useState<string>(currentMonthISO);
  const [drinkSelectedYear, setDrinkSelectedYear] = useState<string>(todayISO.slice(0, 4));

  // Tab 3: Read-only Active Block Bills
  const [activeBlocks, setActiveBlocks] = useState<ActiveBlockInfo[]>([]);
  const [loadingBlocks, setLoadingBlocks] = useState<boolean>(true);
  const [selectedBlockDetail, setSelectedBlockDetail] = useState<ActiveBillDetail | null>(null);
  const [loadingBlockDetail, setLoadingBlockDetail] = useState<boolean>(false);

  // ตั้งค่า URL สำหรับหน้า QR เมนูลูกค้า (/menu)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      setPublicMenuUrl(`${window.location.origin}/menu`);
    }
  }, []);

  // 1. ดึงข้อมูลพนักงานที่ล็อกอินอยู่
  useEffect(() => {
    const fetchSession = async () => {
      try {
        const res = await fetch('/api/auth', { cache: 'no-store' });
        const data = await res.json();
        if (data.authenticated && data.user) {
          const displayName =
            data.user.display_name ||
            data.user.full_name ||
            data.user.name ||
            data.user.username ||
            'พนักงาน';
          setStaffName(displayName);
          setStaffActor({
            id: data.user.id ?? data.user.user_id ?? null,
            name: displayName,
            role: data.user.role ?? 'staff',
            sessionId: data.session_id ?? data.user.session_id ?? null,
          });
        } else {
          router.push('/');
        }
      } catch {
        setStaffName('พนักงาน');
      }
    };
    fetchSession();
  }, [router]);

  // 2. โหลดข้อมูลเมนู + สต็อกคงเหลือ
  const fetchStaffMenu = async () => {
    try {
      setLoadingMenu(true);
      setMenuError(null);

      const [{ data: catData, error: catErr }, { data: prodData, error: prodErr }, { data: stockData }] =
        await Promise.all([
          supabase
            .from('categories')
            .select('id, name, is_active, sort_order')
            .order('sort_order', { ascending: true }),
          supabase
            .from('products')
            .select('id, name, normal_price, tournament_price, category_id, is_active')
            .order('name', { ascending: true }),
          supabase
            .from('stocks')
            .select('product_id, current_qty, minimum_qty'),
        ]);

      if (catErr) throw catErr;
      if (prodErr) throw prodErr;

      const activeCats = (catData || []).filter((c: any) => c.is_active !== false);
      const catMap: Record<string, string> = {};
      activeCats.forEach((c: any) => {
        catMap[c.id] = c.name;
      });
      setCategories(['ทั้งหมด', ...activeCats.map((c: any) => c.name)]);

      const stockMap: Record<string, { qty: number; min: number }> = {};
      (stockData || []).forEach((s: any) => {
        if (s.product_id) {
          stockMap[s.product_id] = {
            qty: Number(s.current_qty ?? 0),
            min: Number(s.minimum_qty ?? 5),
          };
        }
      });

      const activeProds = (prodData || []).filter((p: any) => p.is_active !== false);
      const formatted: StaffMenuItem[] = activeProds.map((p: any) => {
        const st = stockMap[p.id];
        return {
          id: p.id,
          name: p.name,
          normal_price: Number(p.normal_price || 0),
          tournament_price: Number(p.tournament_price ?? p.normal_price ?? 0),
          category: catMap[p.category_id] || 'อื่นๆ',
          stockQty: st ? st.qty : 0,
          minStock: st ? st.min : 5,
        };
      });

      setMenuItems(formatted);
    } catch (err: any) {
      console.error('Error loading staff menu:', err);
      setMenuError(err?.message || 'โหลดรายการสินค้าไม่สำเร็จ');
    } finally {
      setLoadingMenu(false);
    }
  };

  // 3. โหลดรายการดื่มของพนักงานคนนี้ (กรองเฉพาะบิลที่ status !== 'cancelled' เสมอ)
  const fetchMyDrinks = async (currentName: string) => {
    if (!currentName || currentName === 'กำลังโหลด...') return;
    try {
      setLoadingDrinks(true);
      const { data, error } = await supabase
        .from('bill_items')
        .select(`
          id,
          product_name,
          qty,
          staff_drink_fee,
          line_total,
          is_staff_drink,
          staff_drink_recipient,
          bills!inner (
            id,
            bill_number,
            bill_name,
            status,
            opened_at
          )
        `)
        .eq('is_staff_drink', true)
        .neq('bills.status', 'cancelled');

      if (error) throw error;

      const normalizedSelf = currentName.trim().toLowerCase();

      const mine: StaffDrinkRecord[] = (data || [])
        .filter((row: any) => {
          const recipient = String(row.staff_drink_recipient || '').trim().toLowerCase();
          return recipient === normalizedSelf || recipient.includes(normalizedSelf);
        })
        .map((row: any) => {
          const billObj = Array.isArray(row.bills) ? row.bills[0] : row.bills;
          const rawBillName = String(billObj?.bill_name || '');
          const parts = rawBillName.split(' - ');
          const customer = parts.length > 1 ? parts.slice(1).join(' - ').trim() : rawBillName || 'ไม่ระบุลูกค้า';

          return {
            id: row.id,
            productName: row.product_name,
            qty: Number(row.qty || 0),
            drinkFee: Number(row.staff_drink_fee || 0),
            lineTotal: Number(row.line_total || 0),
            recipientName: row.staff_drink_recipient || currentName,
            billNumber: billObj?.bill_number || '-',
            customerName: customer,
            openedAt: billObj?.opened_at || null,
            billStatus: billObj?.status || 'active',
          };
        })
        .sort((a, b) => {
          const ta = a.openedAt ? new Date(a.openedAt).getTime() : 0;
          const tb = b.openedAt ? new Date(b.openedAt).getTime() : 0;
          return tb - ta;
        });

      setDrinkRecords(mine);
    } catch (err) {
      console.error('Error loading staff drinks:', err);
    } finally {
      setLoadingDrinks(false);
    }
  };

  // 4. โหลด Block ที่กำลังเปิดบิลอยู่ (Read-only)
  const fetchOpenBlocks = async () => {
    try {
      setLoadingBlocks(true);
      const { data, error } = await supabase
        .from('pos_blocks')
        .select('id, name, status, customer, bill_code, time')
        .neq('status', 'available')
        .order('id', { ascending: true });

      if (error) throw error;
      setActiveBlocks(data || []);
    } catch (err) {
      console.error('Error loading active blocks:', err);
    } finally {
      setLoadingBlocks(false);
    }
  };

  useEffect(() => {
    fetchStaffMenu();
    fetchOpenBlocks();
  }, []);

  useEffect(() => {
    if (staffName && staffName !== 'กำลังโหลด...') {
      fetchMyDrinks(staffName);
    }
  }, [staffName]);

  const handleInspectBlockBill = async (block: ActiveBlockInfo) => {
    if (!block.bill_code) return;
    try {
      setLoadingBlockDetail(true);
      const { data: billData, error: billErr } = await supabase
        .from('bills')
        .select('id, bill_number, bill_name, opened_at, total_amount')
        .eq('bill_number', block.bill_code)
        .single();

      if (billErr || !billData) {
        setLoadingBlockDetail(false);
        return;
      }

      const { data: itemsData } = await supabase
        .from('bill_items')
        .select('id, product_name, qty, unit_price, line_total')
        .eq('bill_id', billData.id);

      const mappedItems = (itemsData || []).map((it: any) => ({
        id: it.id,
        name: it.product_name,
        qty: Number(it.qty || 0),
        unitPrice: Number(it.unit_price || 0),
        lineTotal: Number(it.line_total || 0),
      }));

      const calcTotal = mappedItems.reduce((sum, i) => sum + i.lineTotal, 0);

      setSelectedBlockDetail({
        billNumber: billData.bill_number,
        customerName: block.customer || 'ไม่ระบุชื่อลูกค้า',
        openedAt: billData.opened_at,
        totalAmount: Number(billData.total_amount) > 0 ? Number(billData.total_amount) : calcTotal,
        items: mappedItems,
      });
    } catch (err) {
      console.error('Error inspecting block bill:', err);
    } finally {
      setLoadingBlockDetail(false);
    }
  };

  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return menuItems.filter((m) => {
      const matchCat = selectedCategory === 'ทั้งหมด' || m.category === selectedCategory;
      const matchSearch = !q || m.name.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [menuItems, selectedCategory, menuSearch]);

  const getLocalDateISO = (isoStr?: string | null): string | null => {
    if (!isoStr) return null;
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return null;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const availableDrinkYears = useMemo(() => {
    const yrs = new Set<string>([todayISO.slice(0, 4)]);
    drinkRecords.forEach((r) => {
      const iso = getLocalDateISO(r.openedAt);
      if (iso) yrs.add(iso.slice(0, 4));
    });
    return Array.from(yrs).sort((a, b) => Number(b) - Number(a));
  }, [drinkRecords, todayISO]);

  const filteredDrinks = useMemo(() => {
    return drinkRecords.filter((rec) => {
      const localDate = getLocalDateISO(rec.openedAt);
      if (!localDate) return drinkFilterMode === 'all';

      if (drinkFilterMode === 'day') {
        return localDate === drinkSelectedDay;
      }
      if (drinkFilterMode === 'range') {
        if (drinkStartDate && localDate < drinkStartDate) return false;
        if (drinkEndDate && localDate > drinkEndDate) return false;
        return true;
      }
      if (drinkFilterMode === 'month') {
        return localDate.startsWith(drinkSelectedMonth);
      }
      if (drinkFilterMode === 'year') {
        return localDate.startsWith(drinkSelectedYear);
      }
      return true;
    });
  }, [
    drinkRecords,
    drinkFilterMode,
    drinkSelectedDay,
    drinkStartDate,
    drinkEndDate,
    drinkSelectedMonth,
    drinkSelectedYear,
  ]);

  const totalDrinkQty = useMemo(
    () => filteredDrinks.reduce((sum, r) => sum + r.qty, 0),
    [filteredDrinks]
  );

  const totalDrinkIncome = useMemo(
    () => filteredDrinks.reduce((sum, r) => sum + r.drinkFee, 0),
    [filteredDrinks]
  );

  const formatThaiDateTime = (isoStr?: string | null) => {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    return d.toLocaleString('th-TH', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);

    try {
      const fetchedActor = await getCurrentAuditActor();
      const actor: AuditActor = {
        id: fetchedActor.id ?? staffActor?.id ?? null,
        name:
          fetchedActor.name && fetchedActor.name !== 'ไม่ระบุผู้ทำรายการ'
            ? fetchedActor.name
            : staffActor?.name || staffName || 'พนักงาน',
        role: fetchedActor.role ?? staffActor?.role ?? 'staff',
        sessionId: fetchedActor.sessionId ?? staffActor?.sessionId ?? null,
      };

      await logAuditEvent({
        severity: 'normal',
        action: 'LOGOUT',
        actor,
        entityType: 'user_session',
        entityId: actor.sessionId ?? actor.id ?? null,
        targetName: actor.name ?? null,
        description: `ออกจากระบบหน้า Staff (${actor.role || 'staff'})`,
        oldValue: {
          user_id: actor.id ?? null,
          session_id: actor.sessionId ?? null,
          source_path: '/staff',
          logged_out_at: new Date().toISOString(),
        },
      });

      await fetch('/api/auth', { method: 'DELETE' });
    } catch {
      // ignore
    } finally {
      setLoggingOut(false);
      router.push('/');
    }
  };

  // URL สร้างรูป QR Code ชี้ไปที่ /menu เพื่อให้ลูกค้าสแกนดูเมนู
  const qrImageSrc = publicMenuUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=${encodeURIComponent(
        publicMenuUrl
      )}`
    : '';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans pb-24 md:pb-10">
      {/* Top Header */}
      <header className="bg-slate-900 border-b border-slate-800 px-4 py-4 sticky top-0 z-30 shadow-lg">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-black uppercase">
                STAFF MODE
              </span>
              <h1 className="text-base sm:text-xl font-black text-amber-400">
                สวัสดี, {staffName}
              </h1>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              ดูเมนูและสต็อก • เช็กยอดดื่มของฉัน • ดูบิลลูกค้าที่เปิดอยู่
            </p>
          </div>

          <button
            type="button"
            disabled={loggingOut}
            onClick={handleLogout}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-rose-500/20 disabled:opacity-60 text-slate-200 hover:text-rose-300 border border-slate-700 text-xs font-bold transition cursor-pointer"
          >
            {loggingOut ? 'กำลังออก...' : 'ออกจากระบบ'}
          </button>
        </div>

        {/* Desktop / Tablet Tab Bar */}
        <div className="hidden md:grid max-w-5xl mx-auto grid-cols-3 gap-2 mt-4 bg-slate-950 p-1.5 rounded-2xl border border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('menu')}
            className={`py-2.5 rounded-xl text-xs font-black transition cursor-pointer ${
              activeTab === 'menu' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            📋 เมนูสินค้า &amp; สต็อก
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('drinks')}
            className={`py-2.5 rounded-xl text-xs font-black transition cursor-pointer ${
              activeTab === 'drinks' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            🍹 รายได้ &amp; ยอดดื่มของฉัน
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('blocks');
              fetchOpenBlocks();
            }}
            className={`py-2.5 rounded-xl text-xs font-black transition cursor-pointer ${
              activeTab === 'blocks' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            🧾 เช็กบิลที่เปิดอยู่ ({activeBlocks.length})
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto px-4 pt-5 space-y-5">
        {/* ==================== TAB 1: เมนู & สต็อก + QR ลูกค้า ==================== */}
        {activeTab === 'menu' && (
          <div className="space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-amber-400">
                  📋 ใบเมนูรายการสินค้า &amp; สต็อกคงเหลือ
                </h2>
                <p className="text-xs text-slate-400">
                  เช็กจำนวนคงเหลือจริงก่อนรับออเดอร์ หรือเปิด QR ให้ลูกค้าสแกนดูหน้าเมนู (/menu)
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={fetchStaffMenu}
                  className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs transition cursor-pointer"
                >
                  ↻ รีเฟรช
                </button>
                <button
                  type="button"
                  onClick={() => setShowQrModal(true)}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 transition cursor-pointer"
                >
                  📱 เปิด QR เมนูให้ลูกค้าสแกน
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <input
                type="text"
                value={menuSearch}
                onChange={(e) => setMenuSearch(e.target.value)}
                placeholder="ค้นหาชื่อสินค้า / เครื่องดื่ม..."
                className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500 rounded-2xl px-4 py-3 text-sm text-white placeholder-slate-500 outline-none"
              />

              <div className="flex gap-2 overflow-x-auto pb-1">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-900 text-slate-300 border border-slate-800'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {loadingMenu ? (
              <div className="py-14 text-center text-slate-400 text-sm font-bold">
                กำลังโหลดรายการสินค้าและสต็อก...
              </div>
            ) : menuError ? (
              <div className="bg-rose-950/30 border border-rose-500/30 rounded-2xl p-6 text-center text-rose-300 text-sm font-bold">
                {menuError}
              </div>
            ) : filteredMenu.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl py-12 text-center text-slate-400 text-sm font-bold">
                ไม่พบรายการสินค้าในหมวดหมู่หรือคำค้นหานี้
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredMenu.map((item) => {
                  const isOut = item.stockQty <= 0;
                  const isLow = item.stockQty > 0 && item.stockQty <= item.minStock;
                  return (
                    <div
                      key={item.id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-bold text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                            {item.category}
                          </span>
                          <h3 className="font-bold text-slate-100 text-base mt-1">{item.name}</h3>
                        </div>

                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-black shrink-0 ${
                            isOut
                              ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                              : isLow
                              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                              : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          }`}
                        >
                          {isOut ? 'หมด (0)' : `เหลือ ${item.stockQty}`}
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
                        <div>
                          <span className="text-slate-400">ปกติ: </span>
                          <strong className="text-amber-400 font-mono text-sm">
                            ฿{item.normal_price.toLocaleString()}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400">วันแข่ง: </span>
                          <strong className="text-orange-400 font-mono text-sm">
                            ฿{item.tournament_price.toLocaleString()}
                          </strong>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 2: รายได้ & ยอดดื่มของฉัน ==================== */}
        {activeTab === 'drinks' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-slate-400 font-semibold">จำนวนดื่มที่ได้</p>
                <p className="text-2xl sm:text-3xl font-black text-amber-400 mt-1 font-mono">
                  {totalDrinkQty} <span className="text-sm font-bold text-slate-300">ดื่ม</span>
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-emerald-400 font-semibold">รายได้ค่าดื่มรวม</p>
                <p className="text-2xl sm:text-3xl font-black text-emerald-400 mt-1 font-mono">
                  ฿{totalDrinkIncome.toLocaleString()}
                </p>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="grid grid-cols-5 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-[11px] font-bold">
                {[
                  { key: 'day', label: 'รายวัน' },
                  { key: 'range', label: 'ช่วงวันที่' },
                  { key: 'month', label: 'รายเดือน' },
                  { key: 'year', label: 'รายปี' },
                  { key: 'all', label: 'ทั้งหมด' },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setDrinkFilterMode(tab.key as any)}
                    className={`py-2 rounded-lg transition cursor-pointer ${
                      drinkFilterMode === tab.key
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {drinkFilterMode === 'day' && (
                <div>
                  <label className="block text-[11px] text-slate-400 font-bold mb-1">เลือกวันที่</label>
                  <input
                    type="date"
                    value={drinkSelectedDay}
                    onChange={(e) => setDrinkSelectedDay(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white outline-none"
                  />
                </div>
              )}

              {drinkFilterMode === 'range' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 font-bold mb-1">
                      ตั้งแต่วันที่
                    </label>
                    <input
                      type="date"
                      value={drinkStartDate}
                      onChange={(e) => setDrinkStartDate(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 font-bold mb-1">ถึงวันที่</label>
                    <input
                      type="date"
                      value={drinkEndDate}
                      onChange={(e) => setDrinkEndDate(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none"
                    />
                  </div>
                </div>
              )}

              {drinkFilterMode === 'month' && (
                <div>
                  <label className="block text-[11px] text-slate-400 font-bold mb-1">เลือกเดือน</label>
                  <input
                    type="month"
                    value={drinkSelectedMonth}
                    onChange={(e) => setDrinkSelectedMonth(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white outline-none"
                  />
                </div>
              )}

              {drinkFilterMode === 'year' && (
                <div>
                  <label className="block text-[11px] text-slate-400 font-bold mb-1">เลือกปี (ค.ศ.)</label>
                  <select
                    value={drinkSelectedYear}
                    onChange={(e) => setDrinkSelectedYear(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white outline-none"
                  >
                    {availableDrinkYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {loadingDrinks ? (
              <div className="py-12 text-center text-slate-400 text-sm font-bold">
                กำลังโหลดรายการดื่มของ {staffName}...
              </div>
            ) : filteredDrinks.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl py-12 text-center space-y-1">
                <p className="text-sm font-bold text-slate-300">ไม่พบรายการดื่มในช่วงเวลาที่เลือก</p>
                <p className="text-xs text-slate-500">ระบบนับเฉพาะบิลที่ใช้งานจริง (ตัดบิลที่ยกเลิกออกแล้ว)</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredDrinks.map((rec) => (
                  <div
                    key={rec.id}
                    className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-mono text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                          บิล {rec.billNumber}
                        </span>
                        <span className="text-xs font-bold text-slate-200">
                          ลูกค้า: {rec.customerName}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-100 truncate">{rec.productName}</p>
                      <p className="text-[11px] text-slate-400 font-mono">
                        {formatThaiDateTime(rec.openedAt)}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="block text-xs font-bold text-amber-300">
                        {rec.qty} ดื่ม
                      </span>
                      <span className="block text-lg font-black text-emerald-400 font-mono">
                        +฿{rec.drinkFee.toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 3: เช็กบิลที่เปิดอยู่ (Read-Only) ==================== */}
        {activeTab === 'blocks' && (
          <div className="space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-black text-amber-400">
                  🧾 บิลลูกค้าที่กำลังเปิดอยู่ (ดูได้อย่างเดียว)
                </h2>
                <p className="text-xs text-slate-400">
                  แตะที่โต๊ะ/บล็อกเพื่อดูรายการที่สั่งและยอดรวมปัจจุบันสำหรับแจ้งลูกค้า
                </p>
              </div>
              <button
                type="button"
                onClick={fetchOpenBlocks}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-amber-300 cursor-pointer"
              >
                ↻ รีเฟรช
              </button>
            </div>

            {loadingBlocks ? (
              <div className="py-12 text-center text-slate-400 text-sm font-bold">
                กำลังโหลดบิลที่เปิดอยู่...
              </div>
            ) : activeBlocks.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl py-12 text-center text-slate-400 text-sm font-bold">
                ขณะนี้ยังไม่มีโต๊ะ/บล็อกที่เปิดบิลอยู่ครับ
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeBlocks.map((blk) => (
                  <button
                    key={blk.id}
                    type="button"
                    onClick={() => handleInspectBlockBill(blk)}
                    className="text-left bg-slate-900 hover:bg-slate-850 border border-slate-800 hover:border-amber-500/50 rounded-2xl p-4 space-y-2 transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-base font-black text-amber-400">
                        {blk.name || `Block ${blk.id}`}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                        ● กำลังเปิดบิล
                      </span>
                    </div>
                    <p className="text-sm font-bold text-slate-100">
                      ลูกค้า: {blk.customer || 'ไม่ระบุชื่อ'}
                    </p>
                    <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
                      <span>บิล #{blk.bill_code || '-'}</span>
                      <span>เปิด {blk.time || '-'}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-slate-900/95 backdrop-blur-md border-t border-slate-800 grid grid-cols-3 z-40">
        <button
          type="button"
          onClick={() => setActiveTab('menu')}
          className={`py-3 flex flex-col items-center justify-center text-[11px] font-bold cursor-pointer ${
            activeTab === 'menu' ? 'text-amber-400' : 'text-slate-400'
          }`}
        >
          <span>📋</span>
          <span>เมนู &amp; สต็อก</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('drinks')}
          className={`py-3 flex flex-col items-center justify-center text-[11px] font-bold cursor-pointer ${
            activeTab === 'drinks' ? 'text-amber-400' : 'text-slate-400'
          }`}
        >
          <span>🍹</span>
          <span>ดื่มของฉัน</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('blocks');
            fetchOpenBlocks();
          }}
          className={`py-3 flex flex-col items-center justify-center text-[11px] font-bold cursor-pointer ${
            activeTab === 'blocks' ? 'text-amber-400' : 'text-slate-400'
          }`}
        >
          <span>🧾</span>
          <span>บิลเปิดอยู่ ({activeBlocks.length})</span>
        </button>
      </nav>

      {/* Modal: QR Code เมนูสำหรับลูกค้า (/menu) */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-sm w-full p-6 text-center space-y-4 shadow-2xl">
            <div>
              <h3 className="text-lg font-black text-amber-400">QR Code เมนูสำหรับลูกค้า</h3>
              <p className="text-xs text-slate-400 mt-1">
                ให้ลูกค้าสแกนเพื่อเปิดหน้าเมนูดูรายการและราคา
              </p>
            </div>

            {qrImageSrc ? (
              <div className="bg-white p-4 rounded-2xl inline-block mx-auto">
                <img
                  src={qrImageSrc}
                  alt="Customer Menu QR Code"
                  className="w-52 h-52 object-contain"
                />
              </div>
            ) : (
              <div className="py-10 text-xs text-slate-400">กำลังสร้าง QR Code...</div>
            )}

            <p className="text-[11px] font-mono text-slate-400 break-all bg-slate-950 px-3 py-2 rounded-xl border border-slate-800">
              {publicMenuUrl || '/menu'}
            </p>

            <button
              type="button"
              onClick={() => setShowQrModal(false)}
              className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm transition cursor-pointer"
            >
              ปิดหน้าต่าง
            </button>
          </div>
        </div>
      )}

      {/* Modal: รายละเอียดบิลที่เปิดอยู่ (Read-only) */}
      {(selectedBlockDetail || loadingBlockDetail) && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto">
            {loadingBlockDetail || !selectedBlockDetail ? (
              <div className="py-10 text-center text-sm font-bold text-slate-400">
                กำลังโหลดรายการในบิล...
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
                  <div>
                    <span className="text-[11px] font-mono text-amber-400">
                      บิล #{selectedBlockDetail.billNumber}
                    </span>
                    <h3 className="text-lg font-black text-white">
                      ลูกค้า: {selectedBlockDetail.customerName}
                    </h3>
                    <p className="text-[11px] text-slate-400 font-mono">
                      เปิดเมื่อ: {formatThaiDateTime(selectedBlockDetail.openedAt)}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300">
                    ดูได้อย่างเดียว
                  </span>
                </div>

                {selectedBlockDetail.items.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400 font-bold">
                    ยังไม่มีรายการสินค้าในบิลนี้
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedBlockDetail.items.map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between text-xs bg-slate-950/80 border border-slate-800/80 rounded-xl px-3.5 py-2.5"
                      >
                        <div>
                          <p className="font-bold text-slate-100">{it.name}</p>
                          <p className="text-[11px] text-slate-400 font-mono">
                            ฿{it.unitPrice.toLocaleString()} × {it.qty}
                          </p>
                        </div>
                        <span className="font-mono font-black text-amber-300">
                          ฿{it.lineTotal.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between pt-3 border-t border-slate-800">
                  <span className="text-sm font-bold text-slate-300">ยอดรวมปัจจุบัน</span>
                  <span className="text-xl font-black text-emerald-400 font-mono">
                    ฿{selectedBlockDetail.totalAmount.toLocaleString()}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedBlockDetail(null)}
                  className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm transition cursor-pointer"
                >
                  ปิดหน้าต่าง
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}