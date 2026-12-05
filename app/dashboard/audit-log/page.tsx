'use client'

import { useState, useEffect, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  ShieldAlert,
  Activity,
  Search,
  Radio,
  Loader2,
  Eye,
  X,
  Clock,
  User,
  Monitor,
} from 'lucide-react'
import { supabase } from '../../supabase'

interface AuditLogRecord {
  id: string
  user_id: string | null
  user_name: string | null
  user_role: string | null
  severity: 'normal' | 'alert'
  action: string
  entity_type: string | null
  entity_id: string | null
  target_name: string | null
  description: string
  old_value: string | null
  new_value: string | null
  ip_address: string | null
  device_info: string | null
  session_id: string | null
  created_at: string
}

const ACTION_LABELS: Record<string, string> = {
  LOGIN: 'เข้าสู่ระบบ',
  LOGOUT: 'ออกจากระบบ',
  FAILED_PIN_LOGIN: 'ใส่ PIN ผิดซ้ำ',
  OPEN_BILL: 'เปิดบิลใหม่',
  ADD_BILL_ITEM: 'เพิ่มสินค้าลงบิล',
  REMOVE_BILL_ITEM: 'ลบสินค้าออกจากบิล',
  DECREASE_ITEM_QTY: 'ลดจำนวนสินค้าในบิล',
  VOID_BILL: 'ยกเลิกบิล',
  CHECKOUT_BILL: 'ปิดบิล / ชำระเงิน',
  STOCK_IN: 'รับสินค้าเข้าสต็อก',
  STOCK_ADJUST: 'ปรับยอดสต็อกตรง',
  PRICE_CHANGE: 'แก้ไขราคาสินค้า',
  DELETE_PRODUCT: 'ลบสินค้า',
  DELETE_CATEGORY: 'ลบหมวดหมู่',
  ROLE_CHANGE: 'เปลี่ยนสิทธิ์พนักงาน',
}

export default function AuditLogPage() {
  const router = useRouter()

  const [logs, setLogs] = useState<AuditLogRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [realtimeLive, setRealtimeLive] = useState(false)

  const [severityFilter, setSeverityFilter] = useState<'all' | 'alert' | 'normal'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [selectedLog, setSelectedLog] = useState<AuditLogRecord | null>(null)

  const fetchLogs = async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const { data, error } = await supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(300)

      if (error) {
        console.error('Error fetching audit_logs:', error.message)
      } else if (data) {
        const normalized: AuditLogRecord[] = data.map((d: any) => ({
          id: String(d.id),
          user_id: d.user_id ?? null,
          user_name: d.user_name ?? null,
          user_role: d.user_role ?? null,
          severity: d.severity === 'alert' ? 'alert' : 'normal',
          action: String(d.action || ''),
          entity_type: d.entity_type ?? null,
          entity_id: d.entity_id ?? null,
          target_name: d.target_name ?? null,
          description: String(d.description || ''),
          old_value: d.old_value ?? null,
          new_value: d.new_value ?? null,
          ip_address: d.ip_address ?? null,
          device_info: d.device_info ?? null,
          session_id: d.session_id ?? null,
          created_at: String(d.created_at || ''),
        }))
        setLogs(normalized)
      }
    } catch (err) {
      console.error('Unexpected error fetching audit_logs:', err)
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    fetchLogs()

    const channel = supabase
      .channel(`audit-logs-realtime-${Date.now()}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'audit_logs' },
        (payload) => {
          const d: any = payload.new
          const newRow: AuditLogRecord = {
            id: String(d.id),
            user_id: d.user_id ?? null,
            user_name: d.user_name ?? null,
            user_role: d.user_role ?? null,
            severity: d.severity === 'alert' ? 'alert' : 'normal',
            action: String(d.action || ''),
            entity_type: d.entity_type ?? null,
            entity_id: d.entity_id ?? null,
            target_name: d.target_name ?? null,
            description: String(d.description || ''),
            old_value: d.old_value ?? null,
            new_value: d.new_value ?? null,
            ip_address: d.ip_address ?? null,
            device_info: d.device_info ?? null,
            session_id: d.session_id ?? null,
            created_at: String(d.created_at || ''),
          }
          setLogs((prev) => [newRow, ...prev])
        }
      )
      .subscribe((status) => {
        setRealtimeLive(status === 'SUBSCRIBED')
      })

    return () => {
      setRealtimeLive(false)
      supabase.removeChannel(channel)
    }
  }, [])

  const alertCount = useMemo(
    () => logs.filter((l) => l.severity === 'alert').length,
    [logs]
  )
  const normalCount = useMemo(
    () => logs.filter((l) => l.severity === 'normal').length,
    [logs]
  )

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return logs.filter((row) => {
      if (severityFilter !== 'all' && row.severity !== severityFilter) return false

      if (dateFilter) {
        const rowDate = new Date(row.created_at).toISOString().slice(0, 10)
        if (rowDate !== dateFilter) return false
      }

      if (!q) return true
      const actionLabel = (ACTION_LABELS[row.action] || row.action).toLowerCase()
      return (
        row.description.toLowerCase().includes(q) ||
        (row.user_name || '').toLowerCase().includes(q) ||
        (row.target_name || '').toLowerCase().includes(q) ||
        actionLabel.includes(q)
      )
    })
  }, [logs, severityFilter, searchQuery, dateFilter])

  const formatThaiDateTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('th-TH', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    } catch {
      return iso
    }
  }

  return (
    <div className="min-h-screen w-full bg-slate-950 text-white">
      <div className="w-full max-w-7xl mx-auto space-y-5 pb-12 pt-4 px-4 sm:px-6 lg:px-8">
        {/* ส่วนหัว */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xl space-y-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <button
                type="button"
                onClick={() => router.push('/dashboard')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft size={14} className="shrink-0" />
                <span>กลับหน้าหลัก Admin</span>
              </button>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap ${
                  realtimeLive
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                <Radio size={12} className={realtimeLive ? 'animate-pulse' : ''} />
                <span>{realtimeLive ? 'Realtime Audit Live' : 'กำลังเชื่อม Realtime'}</span>
              </span>
            </div>
            <h1 className="text-lg sm:text-2xl font-bold bg-gradient-to-r from-amber-400 to-orange-500 bg-clip-text text-transparent">
              Audit Log — ประวัติการทำงานและแจ้งเตือนความเสี่ยง
            </h1>
            <p className="text-slate-400 text-xs sm:text-sm">
              แยก Log แจ้งเตือนสำคัญ (สีแดง) ออกจาก Log การทำงานทั่วไปชัดเจน พร้อมหลักฐานค่าก่อน-หลังและข้อมูลเครื่อง
            </p>
          </div>

          {/* การ์ดสรุป 2 ระดับ */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <button
              type="button"
              onClick={() => setSeverityFilter('all')}
              className={`text-left rounded-xl p-4 border transition cursor-pointer ${
                severityFilter === 'all'
                  ? 'bg-slate-800/90 border-amber-500/60'
                  : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="text-xs text-slate-400">รายการบันทึกทั้งหมด</div>
              <div className="text-2xl font-mono font-bold text-white mt-1">{logs.length}</div>
            </button>

            <button
              type="button"
              onClick={() => setSeverityFilter('alert')}
              className={`text-left rounded-xl p-4 border transition cursor-pointer ${
                severityFilter === 'alert'
                  ? 'bg-red-950/60 border-red-500'
                  : 'bg-red-950/25 border-red-900/50 hover:border-red-700/70'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold text-red-400">
                <span>แจ้งเตือนสำคัญ / เสี่ยงทุจริต</span>
                <ShieldAlert size={16} />
              </div>
              <div className="text-2xl font-mono font-bold text-red-300 mt-1">{alertCount}</div>
            </button>

            <button
              type="button"
              onClick={() => setSeverityFilter('normal')}
              className={`text-left rounded-xl p-4 border transition cursor-pointer ${
                severityFilter === 'normal'
                  ? 'bg-sky-950/50 border-sky-500'
                  : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold text-sky-400">
                <span>การทำงานทั่วไป (Normal)</span>
                <Activity size={16} />
              </div>
              <div className="text-2xl font-mono font-bold text-sky-200 mt-1">{normalCount}</div>
            </button>
          </div>
        </div>

        {/* ตัวกรองและค้นหา */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="p-4 border-b border-slate-800 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSeverityFilter('all')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  severityFilter === 'all'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                ทั้งหมด ({logs.length})
              </button>
              <button
                type="button"
                onClick={() => setSeverityFilter('alert')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  severityFilter === 'alert'
                    ? 'bg-red-600 text-white shadow-lg shadow-red-600/20'
                    : 'bg-red-500/15 text-red-300 border border-red-500/30 hover:bg-red-500/25'
                }`}
              >
                <ShieldAlert size={14} />
                <span>แจ้งเตือนพิเศษ ({alertCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setSeverityFilter('normal')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  severityFilter === 'normal'
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-sky-500/10 text-sky-300 border border-sky-500/30 hover:bg-sky-500/20'
                }`}
              >
                <Activity size={14} />
                <span>ทั่วไป ({normalCount})</span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-200 focus:outline-none focus:border-amber-500"
              />
              <div className="relative w-full sm:w-64">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาพนักงาน, การกระทำ, เป้าหมาย..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead>
                <tr className="bg-slate-950/70 text-slate-400 text-[11px] sm:text-xs border-b border-slate-800 uppercase tracking-wider">
                  <th className="px-4 py-3 whitespace-nowrap">ระดับ</th>
                  <th className="px-4 py-3 whitespace-nowrap">วัน-เวลา</th>
                  <th className="px-4 py-3 whitespace-nowrap">ผู้ทำรายการ</th>
                  <th className="px-4 py-3 whitespace-nowrap">เหตุการณ์</th>
                  <th className="px-4 py-3">รายละเอียด</th>
                  <th className="px-4 py-3 text-center whitespace-nowrap">หลักฐาน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-xs sm:text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-400">
                      <div className="inline-flex items-center gap-2">
                        <Loader2 size={18} className="animate-spin text-amber-400" />
                        <span>กำลังโหลดประวัติการทำงาน...</span>
                      </div>
                    </td>
                  </tr>
                ) : filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-500">
                      ไม่พบประวัติการทำงานตามเงื่อนไขที่เลือก
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((row) => {
                    const isAlert = row.severity === 'alert'
                    return (
                      <tr
                        key={row.id}
                        className={`transition ${
                          isAlert
                            ? 'bg-red-950/35 hover:bg-red-950/50 border-l-4 border-l-red-500'
                            : 'hover:bg-slate-800/40 border-l-4 border-l-sky-500/50'
                        }`}
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          {isAlert ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-red-500/20 text-red-300 border border-red-500/40">
                              <ShieldAlert size={13} />
                              <span>แจ้งเตือนสำคัญ</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                              <Activity size={13} />
                              <span>ทั่วไป</span>
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-300 whitespace-nowrap">
                          {formatThaiDateTime(row.created_at)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-100">
                            {row.user_name || 'ไม่ระบุชื่อ'}
                          </div>
                          <div className="text-[11px] text-slate-400 uppercase">
                            {row.user_role || (row.user_id ? `ID: ${row.user_id.slice(0, 8)}...` : '-')}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border inline-block ${
                              isAlert
                                ? 'bg-red-950/80 text-red-200 border-red-800/70'
                                : 'bg-slate-800 text-slate-200 border-slate-700'
                            }`}
                          >
                            {ACTION_LABELS[row.action] || row.action}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-200">
                          <div>{row.description}</div>
                          {(row.target_name || row.entity_type) && (
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              เป้าหมาย: {row.entity_type ? `[${row.entity_type}] ` : ''}
                              <strong className="text-slate-300">{row.target_name || '-'}</strong>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedLog(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-xs font-bold transition cursor-pointer"
                          >
                            <Eye size={13} />
                            <span>ดูข้อมูล</span>
                          </button>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Modal รายละเอียดหลักฐาน */}
        {selectedLog && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm overflow-y-auto">
            <div className="bg-slate-900 border border-slate-700 rounded-2xl p-5 sm:p-6 max-w-2xl w-full space-y-4 shadow-2xl my-auto">
              <div className="flex items-start justify-between border-b border-slate-800 pb-3 gap-3">
                <div>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border mb-1.5 ${
                      selectedLog.severity === 'alert'
                        ? 'bg-red-500/20 text-red-300 border-red-500/40'
                        : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                    }`}
                  >
                    {selectedLog.severity === 'alert' ? 'LOG แจ้งเตือนสำคัญ (สีแดง)' : 'LOG การทำงานทั่วไป'}
                  </span>
                  <h3 className="text-base sm:text-lg font-bold text-white">{selectedLog.description}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedLog(null)}
                  className="text-slate-400 hover:text-white p-1 cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-950 border border-slate-800 rounded-xl p-3.5">
                <div className="flex items-center gap-2 text-slate-300">
                  <User size={14} className="text-amber-400 shrink-0" />
                  <span>
                    ผู้ทำรายการ: <strong className="text-white">{selectedLog.user_name || '-'}</strong>{' '}
                    {selectedLog.user_role ? `(${selectedLog.user_role})` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-slate-300">
                  <Clock size={14} className="text-amber-400 shrink-0" />
                  <span className="font-mono">{formatThaiDateTime(selectedLog.created_at)}</span>
                </div>
                <div className="flex items-center gap-2 text-slate-300 sm:col-span-2">
                  <Monitor size={14} className="text-amber-400 shrink-0" />
                  <span className="truncate">
                    IP: <span className="font-mono text-slate-200">{selectedLog.ip_address || '-'}</span> | Device:{' '}
                    <span className="text-slate-400">{selectedLog.device_info || '-'}</span>
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                  <div className="font-bold text-slate-400 mb-1.5">ค่าเดิม (old_value)</div>
                  <pre className="text-[11px] text-slate-300 overflow-x-auto whitespace-pre-wrap font-mono">
                    {selectedLog.old_value || 'ไม่มีข้อมูลเดิม'}
                  </pre>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                  <div className="font-bold text-amber-400 mb-1.5">ค่าใหม่ (new_value)</div>
                  <pre className="text-[11px] text-slate-200 overflow-x-auto whitespace-pre-wrap font-mono">
                    {selectedLog.new_value || 'ไม่มีข้อมูลใหม่'}
                  </pre>
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedLog(null)}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs sm:text-sm font-bold cursor-pointer"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}