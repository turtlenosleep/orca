import type { AgentStatusIpcPayload } from '#shared/agent-status/contracts/agent-status-ipc-payload'
import {
  agentMainAgentVerdict,
  agentTurnEndedUncleanly
} from '#shared/agent-status/lifecycle/agent-main-agent-verdict'
import {
  AGENT_DONE_QUIET_MS,
  hookRowAgentPhase
} from '#shared/agent-status/lifecycle/agent-transitions'
import { ORCA_SESSION_ADDRESS_PREFIX } from '#shared/agent-session/identity/orca-session-address-prefix'
import { ellipsizeCodeUnits } from '#shared/text/surrogate-safe-text-slice'
import { parsePaneKey } from '#shared/workspace-layout/stable-pane-id'
import { collectLeafIds } from '#shared/workspace-layout/terminal-topology/terminal-pane-layout-tree'
import { agentHookServer } from '../../agent-hooks/server/agent-hook-server'
import { resolveAgentConversation } from '../agent-conversations/agent-conversation-address'
import { agentConversationPlaces } from '../agent-conversations/agent-conversation-list'
import type { OrcaRuntimeService } from '../orca-runtime'
import type { SessionChildTask } from '../orchestration/db/session-parents/session-child-tasks'
import type { SessionParentStore } from '../orchestration/db/session-parents/session-parent-store'
import { sessionMailbox } from './relative-mail'
import { sessionParentsOf } from './runtime-session-parents'
import { chatState, openSessionAddress } from './session-relatives'

const REPLY_MAX_CHARS = 4_000
/** How often a pane whose agent vanished is asked for again before it counts as asleep, not closed. */
const MISSING_PANE_CHECKS = 20
/** A new terminal's tab gets its title a little after its agent starts. */
const NAME_CHECKS = 10

type Result = { ended: 'finished' | 'failed' | 'closed'; reply?: string }
type SeenTerminal = { paneKey: string; worktreeId?: string; missing: number }

/** Mails a parent session how the work it handed a child ended, once the child and its own children rest. */
export class ChildTaskReports {
  private timer: ReturnType<typeof setTimeout> | null = null
  private sweeping = false
  /** Where each terminal agent last ran, so a closed pane tells apart from one not restored yet. */
  private readonly seen = new Map<string, SeenTerminal>()
  private readonly names = new Map<string, string>()
  private readonly nameless = new Map<string, number>()

  constructor(private readonly runtime: OrcaRuntimeService) {}

  /** An agent, a link or a result owed changed. Judged after a pause, since a turn's end can resume. */
  changed(): void {
    if (!this.timer && !this.sweeping && this.store()?.tasks.list().length) {
      this.timer = setTimeout(() => {
        this.timer = null
        void this.sweep()
      }, AGENT_DONE_QUIET_MS)
      this.timer.unref?.()
    }
  }

  private store(): SessionParentStore | null {
    return sessionParentsOf(this.runtime).store()
  }

  private async sweep(): Promise<void> {
    this.sweeping = true
    let again = false
    try {
      for (const task of this.store()?.tasks.list() ?? []) {
        const name = await this.nameOf(task.childId)
        const store = this.store()
        const current = store?.tasks.of(task.childId)
        if (!store || !current) {
          continue
        }
        const result = this.resultOf(store, current)
        if (result === 'later' || (!result && this.awaitsName(current.childId))) {
          again = true
        } else if (result === 'unwanted') {
          store.tasks.settle(current.childId)
        } else if (result) {
          this.report(store, current, result, name)
        }
      }
    } catch (error) {
      console.warn('[session-parents] a child session result was not reported', error)
    } finally {
      this.sweeping = false
      if (again) {
        this.changed()
      }
    }
  }

  private resultOf(
    store: SessionParentStore,
    task: SessionChildTask
  ): Result | 'later' | 'unwanted' | null {
    const mail = store.tasks.mailState(task)
    if (mail === 'gone' || this.placeOf(task.parentSessionId) === 'closed') {
      return 'unwanted'
    }
    const { parentOf, pendingByPane } = store.links()
    const deleted = !parentOf.has(task.childId) && !pendingByPane.has(task.childId)
    const place = deleted ? 'closed' : this.placeOf(task.childId)
    if (place === 'closed') {
      return { ended: 'closed' }
    }
    const row = this.rowOf(task.childId)
    if (!row) {
      return place === 'missing' ? 'later' : null
    }
    if (
      mail === 'unread' ||
      hookRowAgentPhase(row) !== 'done' ||
      row.sessionBoundary ||
      row.restoredUnconfirmed ||
      // A chat rests before its first turn too; only a verdict proves one ended.
      (row.structuredHost && agentMainAgentVerdict(row) === null) ||
      store.tasks.list().some((other) => other.parentSessionId === task.childId)
    ) {
      return null
    }
    const endedAt = row.turnEndedAt ?? row.stateStartedAt
    if (endedAt < task.handedAt) {
      return null
    }
    return Date.now() - endedAt < AGENT_DONE_QUIET_MS
      ? 'later'
      : {
          ended: agentTurnEndedUncleanly(row) ? 'failed' : 'finished',
          reply: row.lastAssistantMessage
        }
  }

  private report(
    store: SessionParentStore,
    task: SessionChildTask,
    result: Result,
    name: string | undefined
  ): void {
    const db = this.runtime.getOrchestrationDb()
    const mailbox = sessionMailbox(this.runtime, task.parentSessionId)
    if (!mailbox) {
      return
    }
    const id = `${ORCA_SESSION_ADDRESS_PREFIX}${task.childId}`
    const message = store.settleWith(task, () =>
      db.messages.insertMessage({
        ...mailbox,
        from: openSessionAddress(this.runtime, task.childId) ?? id,
        ...describe(result, name, id)
      })
    )
    this.seen.delete(task.childId)
    this.names.delete(task.childId)
    this.nameless.delete(task.childId)
    this.runtime.notifyMessageArrived(message.to_handle, message.type)
  }

  /** The agent's own row; a child without a session ID yet is known by its pane. */
  private rowOf(sessionId: string): AgentStatusIpcPayload | undefined {
    const pending = parsePaneKey(sessionId) !== null
    const panes = pending ? [sessionId] : sessionParentsOf(this.runtime).panesOf(sessionId)
    const row = panes
      .flatMap((paneKey) => agentHookServer.getStatusSnapshotForPane(paneKey))
      .find((status) => pending || status.structuredHost || status.orcaSessionId === sessionId)
    if (row && !row.structuredHost) {
      const { paneKey, worktreeId } = row
      this.seen.set(sessionId, { paneKey, worktreeId, missing: 0 })
    }
    return row
  }

  /** `missing`: the terminal ran here and its agent is gone, but its pane may still be closing. */
  private placeOf(sessionId: string): 'open' | 'closed' | 'missing' | 'unknown' {
    const chat = chatState(this.runtime, sessionId)
    if (chat) {
      return chat
    }
    if (this.rowOf(sessionId)) {
      return 'open'
    }
    const last = this.seen.get(sessionId)
    if (!last) {
      return 'unknown'
    }
    if (!this.paneExists(last)) {
      return 'closed'
    }
    last.missing += 1
    return last.missing <= MISSING_PANE_CHECKS ? 'missing' : 'unknown'
  }

  private paneExists({ paneKey, worktreeId }: SeenTerminal): boolean {
    const pane = parsePaneKey(paneKey)
    const session =
      worktreeId && this.runtime.parts.sessions.getWorkspaceSessionForWorktree(worktreeId)
    if (!pane || !session) {
      return true
    }
    const root = session.terminalLayoutsByTabId?.[pane.tabId]?.root
    return (
      Object.values(session.tabsByWorktree).some((tabs) =>
        tabs.some((tab) => tab.id === pane.tabId)
      ) &&
      (!root || collectLeafIds(root).includes(pane.leafId))
    )
  }

  private awaitsName(sessionId: string): boolean {
    const checks = this.nameless.get(sessionId) ?? 0
    this.nameless.set(sessionId, checks + 1)
    return !this.names.has(sessionId) && checks < NAME_CHECKS
  }

  /** Remembered while the child is open, because a closed session names itself no more. */
  private async nameOf(sessionId: string): Promise<string | undefined> {
    if (!this.names.has(sessionId) && parsePaneKey(sessionId) === null) {
      try {
        const resolved = await resolveAgentConversation(this.runtime, sessionId)
        const [place] = await agentConversationPlaces(
          this.runtime,
          this.runtime.parts.sessions,
          resolved
        )
        if (place?.title) {
          this.names.set(sessionId, place.title)
        }
      } catch {
        // The report goes out without a name.
      }
    }
    return this.names.get(sessionId)
  }
}

function describe(
  { ended, reply }: Result,
  name: string | undefined,
  id: string
): { subject: string; body: string } {
  const child = name ? `Child session "${name}"` : 'Your child session'
  if (ended === 'closed') {
    return {
      subject: `${child} was closed before it finished`,
      body: `${child} (${id}) was closed before it finished the work you gave it.`
    }
  }
  const outcome = ended === 'failed' ? 'stopped on an error' : 'finished'
  return {
    subject: `${child} ${outcome}`,
    body: [
      `${child} (${id}) ${outcome}.`,
      reply
        ? `Its last reply:\n\n${ellipsizeCodeUnits(reply, REPLY_MAX_CHARS)}`
        : 'It left no reply.',
      `Read the whole conversation with \`orca agent read ${id}\`. Reply only to give it more work; Orca reports that result too.`
    ].join('\n\n')
  }
}
