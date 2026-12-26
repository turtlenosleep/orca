import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import {
  openSessionRelatives,
  type OpenSessionRelatives
} from '@/lib/agent-session/relatives/open-session-relatives'
import { passOnToRelatives, rowSessionId } from '@/lib/agent-session/relatives/pass-on-to-relatives'
import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { errorMessage } from '../../../../../shared/errors/error-message'
import { useSessionName } from '../workspace-card/activity/use-session-name'
import { readPassOnModalData, type PassOnDirection } from './pass-on-modal-data'

const ALL_CHILDREN = 'all'

export default function PassOnSessionDialog(): React.JSX.Element {
  const [opened] = useState(() => {
    const state = useAppStore.getState()
    const data = readPassOnModalData(state.modalData)
    const relatives = data && openSessionRelatives(state, data.paneKey)
    return data && relatives ? { direction: data.direction, relatives } : null
  })
  const isOpen = useAppStoreKey('activeModal') === 'pass-on-session'
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && appStoreActions.closeModal()}>
      {opened ? (
        <DialogContent className="sm:max-w-lg">
          <PassOnForm {...opened} />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

function SessionName({ row }: { row: DashboardAgentRow }): React.JSX.Element {
  return <span className="truncate">{useSessionName(row)}</span>
}

function PassOnForm({
  direction,
  relatives
}: {
  direction: PassOnDirection
  relatives: OpenSessionRelatives
}): React.JSX.Element {
  const t = useTranslate()
  const fieldId = useId()
  const { row, parent, children, worktreeId } = relatives
  const name = useSessionName(row)
  const relatedSessions = (direction === 'parent' ? (parent ? [parent] : []) : children).flatMap(
    (session) => {
      const id = rowSessionId(session)
      return id === null ? [] : [{ id, row: session }]
    }
  )
  const [text, setText] = useState(row.entry.lastAssistantMessage ?? '')
  const [chosen, setChosen] = useState(relatedSessions.length === 1 ? relatedSessions[0].id : '')
  const [sending, setSending] = useState(false)
  const id = rowSessionId(row)
  const to =
    chosen === ALL_CHILDREN ? relatedSessions.map((session) => session.id) : chosen ? [chosen] : []
  const ready = id !== null && to.length > 0 && text.trim() !== '' && !sending

  const send = async (): Promise<void> => {
    if (id === null || !ready) {
      return
    }
    setSending(true)
    try {
      const { held } = await passOnToRelatives(worktreeId, { id, to, text })
      appStoreActions.closeModal()
      if (held > 0) {
        toast.info(
          t(
            'components.sidebar.passOn.held',
            "Message queued. A session that can't take it right now gets it later."
          )
        )
      } else {
        toast.success(t('components.sidebar.passOn.sent', 'Message sent'))
      }
    } catch (error) {
      setSending(false)
      toast.error(t('components.sidebar.passOn.failed', "Couldn't send the message."), {
        description: errorMessage(error)
      })
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {direction === 'parent'
            ? t('components.sidebar.passOn.parentTitle', 'Send to Parent Session')
            : t('components.sidebar.passOn.childTitle', 'Send to Child Session')}
        </DialogTitle>
        <DialogDescription className="break-words">
          {direction === 'parent'
            ? t(
                'components.sidebar.passOn.parentDescription',
                'From {{name}}. The parent starts on it once it is free.',
                { name }
              )
            : t(
                'components.sidebar.passOn.childDescription',
                'From {{name}}. The child starts on it once it is free and reports back when done.',
                { name }
              )}
        </DialogDescription>
      </DialogHeader>
      <div className="min-w-0 space-y-3">
        {relatedSessions.length > 1 ? (
          <div className="space-y-2">
            <Label htmlFor={`${fieldId}-to`}>
              {t('components.sidebar.passOn.child', 'Child session')}
            </Label>
            <Select value={chosen} onValueChange={setChosen}>
              <SelectTrigger id={`${fieldId}-to`} className="w-full min-w-0">
                <SelectValue
                  placeholder={t('components.sidebar.passOn.choose', 'Choose a child session')}
                />
              </SelectTrigger>
              <SelectContent>
                {relatedSessions.map((session) => (
                  <SelectItem key={session.id} value={session.id}>
                    <SessionName row={session.row} />
                  </SelectItem>
                ))}
                <SelectSeparator />
                <SelectItem value={ALL_CHILDREN}>
                  {t('components.sidebar.passOn.all', 'All child sessions')}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="space-y-2">
          <Label htmlFor={`${fieldId}-text`}>
            {t('components.sidebar.passOn.message', 'Message')}
          </Label>
          <Textarea
            id={`${fieldId}-text`}
            autoFocus
            className="max-h-[50vh] min-h-32"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => appStoreActions.closeModal()}>
          {t('components.sidebar.passOn.cancel', 'Cancel')}
        </Button>
        <Button type="button" disabled={!ready} onClick={() => void send()}>
          {t('components.sidebar.passOn.send', 'Send')}
        </Button>
      </DialogFooter>
    </>
  )
}
