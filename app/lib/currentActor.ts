import type { AuditActor } from './auditLogger'

export async function getCurrentAuditActor(): Promise<AuditActor> {
  try {
    const res = await fetch('/api/auth', { cache: 'no-store' })
    if (!res.ok) {
      return { name: 'ไม่ระบุผู้ทำรายการ' }
    }
    const data = await res.json()
    const u = data?.user
    if (!u) {
      return { name: 'ไม่ระบุผู้ทำรายการ' }
    }

    return {
      id: u.id ?? u.user_id ?? null,
      name: u.display_name || u.full_name || u.name || u.username || 'ไม่ระบุผู้ทำรายการ',
      role: u.role ?? null,
      sessionId: data?.session_id ?? u.session_id ?? null,
    }
  } catch {
    return { name: 'ไม่ระบุผู้ทำรายการ' }
  }
}