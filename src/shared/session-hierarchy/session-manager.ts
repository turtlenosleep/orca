/** Roles a user can give a session. */
export const SESSION_ROLES = ['manager'] as const
export type SessionRole = (typeof SESSION_ROLES)[number]

export type SessionRoleRow = {
  orcaSessionId: string
  role: SessionRole
  /** Absent while the session is closed. */
  title?: string
  workspace?: string
}

export type SessionManagerSettings = {
  /** How many child sessions one manager may have running at once. Only the desktop app may write it, so a manager cannot raise its own limit. */
  managerMaxRunningChildren?: number
}

export const MANAGER_MAX_RUNNING_CHILDREN_DEFAULT = 4

export const MANAGER_EDITS_OVERLAP_CODE = 'manager_edits_overlap'
export const MANAGER_CHILDREN_LIMIT_CODE = 'manager_children_limit'

/** A malformed setting cannot lift the limit. */
export function resolveManagerMaxRunningChildren(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
    ? value
    : MANAGER_MAX_RUNNING_CHILDREN_DEFAULT
}
