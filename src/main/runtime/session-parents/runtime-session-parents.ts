import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { AgentLaunchOutcome } from '../../../shared/agent-launch/contracts/agent-launch-intent'
import type { AgentStatusIpcPayload } from '../../../shared/agent-status/contracts/agent-status-ipc-payload'
import {
  sessionAncestors,
  type SessionParentsReply
} from '../../../shared/session-hierarchy/session-parents'
import { agentHookServer } from '../../agent-hooks/server/agent-hook-server'
import {
  createCanonicalSessionPaneResolver,
  readAgentSessionRecordStore
} from '../orchestration/addressing/session-lineage/structured-session-lineage'
import type { OrchestrationDb } from '../orchestration/db/orchestration-db'
import { currentRunCoordinatorOrcaSessionId } from '../orchestration/db/runs/run-coordinator-orca-session'
import { orchestrationDbClassLoading } from '../orchestration/db/orchestration-db-class'
import type { SessionParentStore } from '../orchestration/db/session-parents/session-parent-store'
import { resolveOrchestrationParty } from '../orchestration/addressing/orchestration-party'
import { createChatOrcaSessionIdResolver } from '../orchestration/addressing/session-lineage/canonical-orca-session-id'
import { structuredAgentSessionIdFromTabId } from '../../../shared/agent-session/view/structured-agent-session-tab-id'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import type { RuntimeKey } from '../construction/runtime-key'
import type { RuntimeOrchestration } from '../orchestration/runtime-orchestration-contract'
import type { TerminalRecords } from '../terminal/records/terminal-records-contract'

type SessionParentsParts = {
  orchestration: Pick<
    RuntimeOrchestration,
    'openedDb' | 'getExistingOrchestrationDbForReceipts' | 'getOrchestrationDbForReceipts'
  >
  records: Pick<TerminalRecords, 'getLiveTerminalPaneKey'>
}

export type SessionParentsHost = RuntimeKey & { readonly parts: SessionParentsParts }

/** A chat is known by its ID, a terminal agent by its pane until it reports one. */
type SessionPlace = { sessionId?: string; paneKey?: string }
type Published = Required<Omit<SessionParentsReply, 'revision'>>
type NamedTerminalAgent = { id: string; agent: string | undefined; ended: boolean }

const OPEN_RETRY_MS = 1_000

/** Which open pane shows each nested session, whose child it is, and which are managers. */
export class RuntimeSessionParents {
  onChanged: () => void = () => {}
  /** A terminal manager started a new conversation, which has not read its instructions. */
  onManagerCleared: (sessionId: string) => void = () => {}
  // A restarted host counts from the start again, so its revisions must not match an old window's.
  private readonly epoch = randomUUID()
  private generation = 0
  private published: Published = { byPaneKey: {}, managers: [] }
  private builtFrom: readonly unknown[] = []
  /** Terminal agents by pane; null while no session is nested or has a role, so hook events cost nothing then. */
  private agents: Map<string, NamedTerminalAgent> | null = null
  private agentsRevision = 0
  private nextOpenAt = 0

  constructor(private readonly parts: SessionParentsParts) {}

  reply(base: string | undefined): SessionParentsReply | undefined {
    this.refresh()
    if (this.generation === 0) {
      return undefined
    }
    const revision = `${this.epoch}:${this.generation}`
    return base === revision ? { revision } : { revision, ...this.published }
  }

  /** The parent of an open pane's session, when it is nested. */
  parentPaneKeysOf(paneKey: string): readonly string[] | undefined {
    this.refresh()
    return this.published.byPaneKey[paneKey]
  }

  /** The saved links and owed results; null while no session was ever nested here. */
  store(): SessionParentStore | null {
    return this.openStore()
  }

  /** Every open pane showing the session: its chat, or each terminal its agent runs in. */
  panesOf(sessionId: string): string[] {
    const terminals = [...(this.agents ??= readTerminalAgents())].flatMap(([paneKey, { id }]) =>
      id === sessionId ? [paneKey] : []
    )
    return terminals.length > 0
      ? terminals
      : [createCanonicalSessionPaneResolver(readAgentSessionRecordStore())(sessionId)]
  }

  sessionOfPane(paneKey: string): string | undefined {
    const chat = structuredAgentSessionIdFromTabId(parsePaneKey(paneKey)?.tabId ?? paneKey)
    return chat ? createChatOrcaSessionIdResolver()(chat) : terminalAgentOf(paneKey)?.id
  }

  /** The session a mail address reaches now; undefined for a party that is no session. */
  readonly sessionOfAddress = (address: string, paneKey?: string): string | undefined => {
    try {
      const db = this.parts.orchestration.openedDb
      const run = address.startsWith('run:') ? db?.runs.getRun(address.slice(4)) : undefined
      const party = run
        ? {
            orcaSessionId: currentRunCoordinatorOrcaSessionId(run),
            terminalHandle: run.coordinator_handle,
            paneKey: run.coordinator_pane_key
          }
        : resolveOrchestrationParty(address, db)
      const pane =
        paneKey ??
        party.paneKey ??
        (party.terminalHandle && this.parts.records.getLiveTerminalPaneKey(party.terminalHandle))
      return party.orcaSessionId ?? (pane ? this.sessionOfPane(pane) : undefined)
    } catch {
      // A party this host can no longer resolve is nobody's parent or child.
      return undefined
    }
  }

  /** The saved links and roles, made now if this host has none yet. */
  async createStore(): Promise<SessionParentStore> {
    await orchestrationDbClassLoading()
    return this.parts.orchestration.getOrchestrationDbForReceipts().sessionParents
  }

  /** Records a launched session's parent; the returned undo is for a launch that then failed. */
  async linkLaunched(
    outcome: AgentLaunchOutcome,
    parentSessionId: string,
    owesResult = false
  ): Promise<() => void> {
    if (outcome.kind === 'terminal' && !outcome.paneKey) {
      throw new Error('The launched terminal has no pane to nest.')
    }
    return this.linkChild(
      outcome.kind === 'structured'
        ? { sessionId: outcome.sessionId }
        : { paneKey: outcome.paneKey },
      parentSessionId,
      owesResult
    )
  }

  /** Whether the session, or the terminal whose agent is still unnamed, already has a parent. */
  isChild(place: SessionPlace): boolean {
    const links = this.openStore()?.links()
    const sessionId = sessionAt(place)
    return Boolean(
      links &&
      ((sessionId && links.parentOf.has(sessionId)) ||
        (place.paneKey && links.pendingByPane.has(place.paneKey)))
    )
  }

  async linkChild(
    place: SessionPlace,
    parentSessionId: string,
    owesResult = false
  ): Promise<() => void> {
    const store = await this.createStore()
    const sessionId = sessionAt(place)
    // A named session is linked by its ID; its pane may show another one later.
    const paneKey = place.sessionId ? undefined : place.paneKey
    if (sessionId) {
      if (!store.link(sessionId, parentSessionId)) {
        throw new Error('That would make the session its own ancestor.')
      }
    } else if (paneKey) {
      store.linkPane(paneKey, parentSessionId)
    }
    const childId = sessionId ?? paneKey
    if (owesResult && childId) {
      store.tasks.handOver({ childId, parentSessionId, messageId: null, handedAt: Date.now() })
    }
    this.onChanged()
    return () => {
      if (paneKey) {
        store.unlinkPane(paneKey)
      }
      if (sessionId) {
        store.unlink(sessionId)
      }
      this.onChanged()
    }
  }

  /** The session was deleted: its role ends and its children move up to its own parent. */
  forget(sessionId: string): void {
    try {
      const store = this.openStore()
      const hadRole = store?.roles.remove(sessionId)
      if (store?.forget(sessionId) || hadRole) {
        this.onChanged()
      }
    } catch (error) {
      // A link left behind still resolves to the grandparent; the rest of the delete must run.
      console.warn('[session-parents] could not re-link children of a deleted session', error)
    }
  }

  /** A pane's status row changed: its agent may have got its ID, or a new one after a /clear. */
  paneChanged(paneKey: string): void {
    const store = this.usedStore()
    if (!store) {
      this.agents = null
      return
    }
    const agents = (this.agents ??= readTerminalAgents())
    const before = agents.get(paneKey)
    const now = terminalAgentOf(paneKey)
    if (!now) {
      // Between two conversations a row has no ID; the next one still continues this one.
      if (before && agentHookServer.getStatusSnapshotForPane(paneKey).length === 0) {
        agents.delete(paneKey)
        this.agentsRevision++
      } else if (before && hasEnded(paneKey)) {
        before.ended = true
      }
      return
    }
    agents.set(paneKey, now)
    if (before?.id === now.id) {
      return
    }
    this.agentsRevision++
    const continues =
      before !== undefined &&
      !before.ended &&
      before.agent === now.agent &&
      ![...agents.values()].some((agent) => agent.id === before.id)
    const settled = store.settlePane(paneKey, now.id)
    const moved = continues && store.continueAs(before.id, now.id)
    const keptRole = continues && store.roles.continueAs(before.id, now.id)
    if (keptRole && store.roles.isManager(now.id)) {
      this.onManagerCleared(now.id)
    }
    if (settled || moved || keptRole || store.isLinked(now.id) || store.roles.all().has(now.id)) {
      this.onChanged()
    }
  }

  private refresh(): void {
    const store = this.openStore()
    const records = readAgentSessionRecordStore()
    const inputs = [
      store?.links(),
      store?.roles.all(),
      records?.lineageRevision?.(),
      this.agentsRevision
    ]
    if (inputs.every((input, index) => Object.is(input, this.builtFrom[index]))) {
      return
    }
    this.builtFrom = inputs
    const next = this.usedStore() ? this.build(store!) : { byPaneKey: {}, managers: [] }
    if (!isDeepStrictEqual(next, this.published)) {
      this.published = next
      this.generation++
    }
  }

  private build(store: SessionParentStore): Published {
    const { parentOf, pendingByPane } = store.links()
    const chatPane = createCanonicalSessionPaneResolver(readAgentSessionRecordStore())
    const terminalPanes = new Map<string, string[]>()
    for (const [paneKey, { id }] of (this.agents ??= readTerminalAgents())) {
      terminalPanes.set(id, [...(terminalPanes.get(id) ?? []), paneKey])
    }
    const panesOf = (id: string) => terminalPanes.get(id) ?? [chatPane(id)]
    const nested: Record<string, readonly string[]> = {}
    for (const sessionId of parentOf.keys()) {
      const ancestors = sessionAncestors(sessionId, parentOf).flatMap(panesOf)
      for (const paneKey of panesOf(sessionId)) {
        nested[paneKey] = ancestors
      }
    }
    for (const [paneKey, parent] of pendingByPane) {
      nested[paneKey] = [parent, ...sessionAncestors(parent, parentOf)].flatMap(panesOf)
    }
    return { byPaneKey: nested, managers: store.roles.managers().flatMap(panesOf) }
  }

  /** Null while no session is nested or has a role. */
  private usedStore(): SessionParentStore | null {
    const store = this.openStore()
    const links = store?.links()
    return store &&
      links &&
      (links.parentOf.size > 0 || links.pendingByPane.size > 0 || store.roles.all().size > 0)
      ? store
      : null
  }

  private openStore(): SessionParentStore | null {
    const store = this.openDb()?.sessionParents ?? null
    if (store) {
      store.sessionOfAddress = this.sessionOfAddress
    }
    return store
  }

  private openDb(): OrchestrationDb | null {
    const opened = this.parts.orchestration.openedDb
    if (opened || Date.now() < this.nextOpenAt) {
      return opened
    }
    this.nextOpenAt = Date.now() + OPEN_RETRY_MS
    try {
      return this.parts.orchestration.getExistingOrchestrationDbForReceipts()
    } catch (error) {
      console.warn('[session-parents] nested sessions are unavailable', error)
      return null
    }
  }
}

function hasEnded(paneKey: string): boolean {
  return agentHookServer.paneAgentIdentity(paneKey, null)?.ended === true
}

function namedAgent(row: AgentStatusIpcPayload): NamedTerminalAgent | null {
  return row.orcaSessionId && !row.structuredHost
    ? { id: row.orcaSessionId, agent: row.agentType, ended: hasEnded(row.paneKey) }
    : null
}

function terminalAgentOf(paneKey: string): NamedTerminalAgent | null {
  for (const row of agentHookServer.getStatusSnapshotForPane(paneKey)) {
    const agent = namedAgent(row)
    if (agent) {
      return agent
    }
  }
  return null
}

const sessionAt = ({ sessionId, paneKey }: SessionPlace): string | undefined =>
  sessionId ?? (paneKey ? terminalAgentOf(paneKey)?.id : undefined)

function readTerminalAgents(): Map<string, NamedTerminalAgent> {
  return new Map(
    agentHookServer.getStatusSnapshot().flatMap((row): [string, NamedTerminalAgent][] => {
      const agent = namedAgent(row)
      return agent ? [[row.paneKey, agent]] : []
    })
  )
}

const byRuntime = new WeakMap<RuntimeKey, RuntimeSessionParents>()

export function sessionParentsFor(
  runtime: RuntimeKey,
  parts: SessionParentsParts
): RuntimeSessionParents {
  let parents = byRuntime.get(runtime)
  if (!parents) {
    parents = new RuntimeSessionParents(parts)
    byRuntime.set(runtime, parents)
  }
  return parents
}

export const sessionParentsOf = (runtime: SessionParentsHost): RuntimeSessionParents =>
  sessionParentsFor(runtime, runtime.parts)
