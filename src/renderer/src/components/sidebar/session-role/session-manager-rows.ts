import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { lineageFields } from '../workspace-card/activity/worktree-agent-rows-projection'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import type { AppState } from '@/store/types'
import { rowIdentities } from '@/runtime/agent-orchestration/orchestration-row-identities'
import { rowOnHost } from '@/runtime/agent-orchestration/remote-row-orchestration'
import { terminalProvenance } from '@/runtime/agent-orchestration/terminal-provenance'

const fields = [...lineageFields, 'sessionManagersByHost'] as const

/** Whether the user made the row's session a manager; another host names its panes by its own keys. */
export function isManagerRow(
  state: Pick<AppState, (typeof fields)[number]>,
  paneKey: string
): boolean {
  return Object.entries(state.sessionManagersByHost).some(([host, managers]) =>
    host === LOCAL_EXECUTION_HOST_ID
      ? managers.includes(paneKey)
      : managers.some(
          (key) => rowOnHost(host, key, rowIdentities(state), terminalProvenance(state)) === paneKey
        )
  )
}

export function useIsManagerRow(paneKey: string): boolean {
  return useAppStoreFields(fields, (state) => isManagerRow(state, paneKey))
}
