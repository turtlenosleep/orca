import {
  NO_SESSION_PARENTS,
  sameSessionParents
} from '@/runtime/agent-orchestration/session-parent-rows'
import type { AgentStatusSlice } from '../contracts/agent-status-slice-contract'
import type { AgentStatusRuntime } from '../status-ownership/agent-status-runtime'

export function createSessionParentActions({
  set
}: AgentStatusRuntime): Pick<AgentStatusSlice, 'setSessionParents'> {
  return {
    setSessionParents: (host, parents) =>
      set((s) => {
        if (sameSessionParents(s.sessionParentsByHost[host] ?? NO_SESSION_PARENTS, parents)) {
          return s
        }
        const { [host]: _replaced, ...others } = s.sessionParentsByHost
        return {
          sessionParentsByHost:
            Object.keys(parents).length > 0 ? { ...others, [host]: parents } : others
        }
      })
  }
}
