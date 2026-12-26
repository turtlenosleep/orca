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
    setSessionParents: (host, parents, managers = NO_MANAGERS) =>
      set((s) => {
        const sameParents = sameSessionParents(
          s.sessionParentsByHost[host] ?? NO_SESSION_PARENTS,
          parents
        )
        const sameManagers =
          (s.sessionManagersByHost[host] ?? NO_MANAGERS).join('\n') === managers.join('\n')
        return sameParents && sameManagers
          ? s
          : {
              ...(!sameParents && {
                sessionParentsByHost: withHost(
                  s.sessionParentsByHost,
                  host,
                  Object.keys(parents).length > 0 ? parents : undefined
                )
              }),
              ...(!sameManagers && {
                sessionManagersByHost: withHost(
                  s.sessionManagersByHost,
                  host,
                  managers.length > 0 ? managers : undefined
                )
              })
            }
      })
  }
}

const NO_MANAGERS: readonly string[] = []

function withHost<T>(
  byHost: Record<string, T>,
  host: string,
  value: T | undefined
): Record<string, T> {
  const { [host]: _replaced, ...others } = byHost
  return value === undefined ? others : { ...others, [host]: value }
}
