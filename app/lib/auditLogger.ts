import { supabase } from '../supabase'

export type AuditSeverity = 'normal' | 'alert'

export interface AuditActor {
  id?: string | null
  name?: string | null
  role?: string | null
  sessionId?: string | null
}

export interface LogAuditInput {
  severity: AuditSeverity
  action: string
  description: string
  actor?: AuditActor
  entityType?: string | null
  entityId?: string | null
  targetName?: string | null
  oldValue?: unknown
  newValue?: unknown
  ipAddress?: string | null
  deviceInfo?: string | null
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function toNullableUuid(val?: string | null): string | null {
  if (!val) return null
  const trimmed = String(val).trim()
  return UUID_REGEX.test(trimmed) ? trimmed : null
}

function toNullableText(val: unknown): string | null {
  if (val === undefined || val === null) return null
  if (typeof val === 'string') return val
  try {
    return JSON.stringify(val, null, 2)
  } catch {
    return String(val)
  }
}

export async function logAuditEvent(input: LogAuditInput) {
  try {
    const resolvedDevice =
      input.deviceInfo ??
      (typeof navigator !== 'undefined' ? navigator.userAgent : null)

    const { error } = await supabase.from('audit_logs').insert([
      {
        severity: input.severity,
        action: input.action,
        entity_type: input.entityType ?? null,
        entity_id: toNullableUuid(input.entityId),
        target_name: input.targetName ?? null,
        description: input.description,
        old_value: toNullableText(input.oldValue),
        new_value: toNullableText(input.newValue),
        user_id: toNullableUuid(input.actor?.id),
        user_name: input.actor?.name?.trim() || 'ไม่ระบุผู้ทำรายการ',
        user_role: input.actor?.role ?? null,
        session_id: toNullableUuid(input.actor?.sessionId),
        ip_address: input.ipAddress ?? null,
        device_info: resolvedDevice,
      },
    ])

    if (error) {
      console.error('Failed to insert audit_logs:', error.message)
    }
  } catch (err) {
    console.error('Unexpected error inserting audit_logs:', err)
  }
}