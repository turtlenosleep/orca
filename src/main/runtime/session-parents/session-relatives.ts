import {
  formatOrcaSessionAddress,
  isOrcaSessionId
} from '../../../shared/agent-session/identity/orca-session-address'
import { sessionAncestors } from '../../../shared/session-hierarchy/session-parents'
import { structuredSessionMailReach } from '../orchestration/mailbox/routing/structured-session-mail-address'
import { readAgentSessionRecordStore } from '../orchestration/addressing/session-lineage/structured-session-lineage'
import type { OrcaRuntimeService } from '../orca-runtime'
import { sessionParentsOf, type SessionParentsHost } from './runtime-session-parents'

export type SessionRelativesHost = SessionParentsHost &
  Pick<OrcaRuntimeService, 'getTerminalHandleForPaneKey'>

export type SessionRelatives = {
  /** The nearest open ancestor, as the sidebar shows it. */
  parent?: string
  children: string[]
}

/** The address mail reaches an open session at; null while it is closed, asleep or on another host. */
export function openSessionAddress(
  runtime: SessionRelativesHost,
  sessionId: string
): string | null {
  const chat = chatState(runtime, sessionId)
  if (chat) {
    return chat === 'open' && isOrcaSessionId(sessionId)
      ? formatOrcaSessionAddress(sessionId)
      : null
  }
  for (const paneKey of sessionParentsOf(runtime).panesOf(sessionId)) {
    const handle = runtime.getTerminalHandleForPaneKey(paneKey)
    if (handle) {
      return handle
    }
  }
  return null
}

/** Undefined for a session that is no chat of this host. */
export function chatState(
  runtime: SessionParentsHost,
  sessionId: string
): 'open' | 'closed' | 'unknown' | undefined {
  const store = readAgentSessionRecordStore()
  const record = store?.getRecord(sessionId)
  if (!store || !record) {
    return undefined
  }
  const reach = structuredSessionMailReach(store, record, runtime.parts.orchestration.openedDb)
  return reach.kind === 'reachable' ? 'open' : reach.kind === 'ended' ? 'closed' : 'unknown'
}

export function sessionRelatives(
  runtime: SessionRelativesHost,
  sessionId: string
): SessionRelatives {
  const parentOf = sessionParentsOf(runtime).store()?.links().parentOf
  if (!parentOf) {
    return { children: [] }
  }
  const addresses = new Map<string, string | null>()
  const isOpen = (id: string): boolean => {
    const known = addresses.get(id)
    const address = known === undefined ? openSessionAddress(runtime, id) : known
    addresses.set(id, address)
    return address !== null
  }
  const nearest = (id: string) => sessionAncestors(id, parentOf).find(isOpen)
  const parent = nearest(sessionId)
  return {
    ...(parent ? { parent } : {}),
    // A closed session between the two hands its children up, as in the sidebar.
    children: [...parentOf.keys()].filter((id) => isOpen(id) && nearest(id) === sessionId)
  }
}
