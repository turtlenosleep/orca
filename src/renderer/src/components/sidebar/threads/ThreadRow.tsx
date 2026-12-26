import { memo } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { ThreadCard, ThreadDoneButton } from './ThreadCard'
import { ThreadMenu } from './ThreadMenu'
import type { SidebarThread } from './thread-history'
import type { ThreadNesting } from './thread-nesting'

/** Takes only primitives and stable callbacks, so one agent's update redraws one row. */
export const ThreadRow = memo(function ThreadRow({
  thread,
  home,
  selected,
  nesting,
  onToggleChildren,
  done,
  editable,
  canToggle,
  deleteDisabled,
  open,
  setDone,
  deleteThread,
  onKeyboardMove
}: {
  thread: SidebarThread
  home: boolean
  selected: boolean
  nesting?: ThreadNesting
  onToggleChildren?: (paneKey: string) => void
  done: boolean
  editable: boolean
  canToggle: boolean
  deleteDisabled: boolean
  open: (thread: SidebarThread) => void
  setDone: (paneKey: string, done: boolean) => Promise<void>
  deleteThread: (thread: SidebarThread) => Promise<void>
  onKeyboardMove: (button: HTMLButtonElement) => void
}) {
  const t = useTranslate()
  const action = done
    ? t('threads.reopen', 'Reopen thread')
    : t('threads.moveToDone', 'Move to Done')
  const toggleDone = async () => {
    try {
      await setDone(thread.paneKey, !done)
    } catch {
      toast.error(t('threads.doneError', 'Could not save the thread status.'))
    }
  }
  const card = (
    <ThreadCard
      thread={thread}
      home={home}
      selected={selected}
      nesting={nesting}
      onToggleChildren={onToggleChildren}
      open={open}
      action={
        canToggle ? (
          <ThreadDoneButton
            done={done}
            label={action}
            title={thread.paneTitle.trim()}
            onClick={(event) => {
              if (event.detail === 0 && document.activeElement === event.currentTarget) {
                onKeyboardMove(event.currentTarget)
              }
              void toggleDone()
            }}
          />
        ) : null
      }
    />
  )
  return editable ? (
    <ThreadMenu
      paneKey={thread.paneKey}
      done={done}
      action={action}
      onToggle={canToggle ? toggleDone : undefined}
      disabled={deleteDisabled}
      onDelete={() => void deleteThread(thread)}
    >
      {card}
    </ThreadMenu>
  ) : (
    card
  )
})
