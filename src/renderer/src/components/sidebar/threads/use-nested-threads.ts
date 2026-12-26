import { useCallback, useMemo, useState } from 'react'
import { sessionParentsForRows } from '@/runtime/agent-orchestration/session-parent-rows'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { lineageFields } from '../workspace-card/activity/worktree-agent-rows-projection'
import { nestThreads } from './thread-nesting'
import type { SidebarThread } from './thread-record'

// Folds outlive the list, which unmounts with its section; a restart opens every group again.
const kept: { folded: ReadonlySet<string> } = { folded: new Set() }

function toggleFolded(key: string): ReadonlySet<string> {
  const next = new Set(kept.folded)
  if (!next.delete(key)) {
    next.add(key)
  }
  kept.folded = next
  return next
}

/** Nests open threads under their parent sessions; Done threads nest among themselves. */
export function useNestedThreads(
  threads: readonly SidebarThread[],
  doneThreads: readonly SidebarThread[],
  selectedKey: string | undefined
) {
  const parents = useAppStoreFields(lineageFields, sessionParentsForRows)
  const [folded, setFolded] = useState(kept.folded)
  const toggle = useCallback((key: string) => setFolded(toggleFolded(key)), [])
  const open = useMemo(
    () => nestThreads(threads, parents, folded, selectedKey),
    [threads, parents, folded, selectedKey]
  )
  const done = useMemo(
    () => nestThreads(doneThreads, parents, folded, selectedKey),
    [doneThreads, parents, folded, selectedKey]
  )
  return { open, done, toggle }
}
