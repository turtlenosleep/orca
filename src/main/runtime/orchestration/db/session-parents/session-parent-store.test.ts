import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from '../orchestration-db'

describe('SessionParentStore', () => {
  let db: OrchestrationDb
  const parentOf = () => Object.fromEntries(db.sessionParents.links().parentOf)
  const pendingByPane = () => Object.fromEntries(db.sessionParents.links().pendingByPane)

  beforeEach(() => {
    db = new OrchestrationDb(':memory:')
    db.sessionParents.link('child', 'root')
    db.sessionParents.link('grandchild', 'child')
  })

  afterEach(() => db.close())

  it('refuses a session as its own ancestor and keeps the saved links', () => {
    expect(db.sessionParents.link('root', 'root')).toBe(false)
    expect(db.sessionParents.link('root', 'grandchild')).toBe(false)
    expect(parentOf()).toEqual({ child: 'root', grandchild: 'child' })
  })

  it('moves the children of a deleted session up, then to the top level', () => {
    db.sessionParents.linkPane('pane', 'child')

    db.sessionParents.forget('child')
    expect(parentOf()).toEqual({ grandchild: 'root' })
    expect(pendingByPane()).toEqual({ pane: 'root' })

    db.sessionParents.forget('root')
    expect(parentOf()).toEqual({})
    expect(pendingByPane()).toEqual({})
  })

  it('carries both sides of a link to the ID a terminal gets after /clear', () => {
    expect(db.sessionParents.continueAs('child', 'cleared')).toBe(true)
    expect(parentOf()).toEqual({ cleared: 'root', grandchild: 'cleared' })
  })

  it('drops a pending parent when the pane resumes one of its own ancestors', () => {
    db.sessionParents.linkPane('pane', 'grandchild')

    db.sessionParents.settlePane('pane', 'root')
    expect(parentOf()).toEqual({ child: 'root', grandchild: 'child' })
    expect(pendingByPane()).toEqual({})
  })

  it("keeps a result owed for a parent's mail through /clear, and drops it with the parent", () => {
    const handles: Record<string, string> = {
      term_root: 'root',
      'orca_session_id:child': 'child'
    }
    db.sessionParents.sessionOfAddress = (address) => handles[address]
    const owed = () =>
      db.sessionParents.tasks
        .list()
        .map(({ childId, parentSessionId, messageId }) => ({ childId, parentSessionId, messageId }))

    db.messages.insertMessage({
      from: 'orca_session_id:child',
      to: 'term_root',
      subject: 'up'
    })
    expect(owed()).toEqual([])
    const work = db.messages.insertMessage({
      from: 'term_root',
      to: 'run:run_child',
      addressedSession: 'child',
      subject: 'down'
    })
    db.sessionParents.continueAs('child', 'cleared')
    db.sessionParents.continueAs('root', 'root-cleared')
    expect(owed()).toEqual([
      { childId: 'cleared', parentSessionId: 'root-cleared', messageId: work.id }
    ])

    db.sessionParents.forget('root-cleared')
    expect(owed()).toEqual([])
  })
})
