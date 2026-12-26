import { useCallback } from 'react'
import { useAgentPresentation } from './useWorktreeAgentRows'

/** Whether the focused pane is this row or below it, so a folded parent can stand in for it. */
export function useHoldsFocusedPane(paneKey: string, focusedPaneKey: string | null): boolean {
  return useAgentPresentation(
    `children\0${paneKey}`,
    useCallback(
      (p) => {
        const seen = new Set<string>()
        for (
          let key = focusedPaneKey;
          key && !seen.has(key);
          key = p.row(key)?.lineage?.parentPaneKey ?? null
        ) {
          if (key === paneKey) {
            return true
          }
          seen.add(key)
        }
        return false
      },
      [focusedPaneKey, paneKey]
    )
  )
}
