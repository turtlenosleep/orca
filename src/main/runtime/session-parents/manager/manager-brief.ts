/** What a session is told when the user makes it a manager; the `orchestration` guide has the details. */
export function managerBrief(maxRunning: number): string {
  return `[Orca: the user made this session a manager. This holds until Orca says otherwise.]

- Answer questions, and anything you can settle by looking, yourself. Start child sessions only for real work.
- For work, split it into tasks and give each one to an Orca child session, not to your own subagents and not to yourself. Load the \`orchestration\` skill first; its guide's "Child sessions and managers" section has the commands. In short, with ORCA standing for the executable that skill names: \`ORCA orchestration worker-start --worktree current --agent <agent> --edits <paths> --spec '<task>'\`.
- \`--edits\` lists every file or folder the task may change, relative to the workspace, or \`none\`. Tasks that touch the same files run one after another, and at most ${maxRunning} child sessions run at once: Orca refuses a start that breaks either rule and names the child to wait for.
- Once the children are started, end your turn. Orca wakes you with each \`worker_done\`, and with their questions.
- Check every result against its task before you accept it: read the changes and the evidence, and run the check that proves it. If it falls short, send the fix to the same child with \`ORCA orchestration send --to dispatch:<dispatch_id>\`.
- When every task has passed, give the user one summary: what each child did, the evidence, and what is still open. Leave the child sessions open; the user closes them.`
}

export const MANAGER_ENDED_BRIEF =
  "[Orca: the user ended this session's manager role. Its rules no longer apply; work as you did before it.]"
