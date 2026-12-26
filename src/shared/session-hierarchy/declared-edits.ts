/** `--edits none`: the task changes no files. */
export const NO_EDITS = 'none'

export type DeclaredEditsResult = { edits: string[] } | { invalid: string }

const WHOLE_WORKSPACE = '.'

/** Paths from `--edits a,b/c`, relative to the workspace root; a pattern counts as the folder it starts in. */
export function parseDeclaredEdits(value: string): DeclaredEditsResult {
  const given = value
    .split(',')
    .map((path) => path.trim())
    .filter(Boolean)
  if (given.length === 0) {
    return { invalid: value }
  }
  if (given.length === 1 && given[0] === NO_EDITS) {
    return { edits: [] }
  }
  const edits = new Set<string>()
  for (const path of given) {
    const segments = path.replaceAll('\\', '/').split('/')
    if (path === NO_EDITS || /^([a-z]:|~|\/)/i.test(path) || segments.includes('..')) {
      return { invalid: path }
    }
    const pattern = segments.findIndex((segment) => /[*?[{]/.test(segment))
    const plain = segments
      .slice(0, pattern === -1 ? undefined : pattern)
      .filter((segment) => segment !== '' && segment !== '.')
    edits.add(plain.join('/') || WHOLE_WORKSPACE)
  }
  return { edits: [...edits] }
}

/** The first of `edits` that is, holds or sits in one of `others`. Case is ignored, as some disks do. */
export function overlappingEdit(
  edits: readonly string[],
  others: readonly string[]
): string | undefined {
  const within = (inner: string, outer: string) =>
    outer === WHOLE_WORKSPACE || inner === outer || inner.startsWith(`${outer}/`)
  const folded = others.map((path) => path.toLowerCase())
  return edits.find((path) => {
    const own = path.toLowerCase()
    return folded.some((other) => within(own, other) || within(other, own))
  })
}
