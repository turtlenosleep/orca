import { describe, expect, it } from 'vitest'
import { overlappingEdit, parseDeclaredEdits } from './declared-edits'

// Two child sessions in one folder overwrite each other's work when an overlap goes unseen.
describe('declared edits', () => {
  it('sees one file behind Windows separators, case and glob patterns', () => {
    expect(parseDeclaredEdits('src\\Shop\\cart.ts, ./docs/**/*.md, *.json')).toEqual({
      edits: ['src/Shop/cart.ts', 'docs', '.']
    })
    expect(overlappingEdit(['src/shop'], ['src/Shop/cart.ts'])).toBe('src/shop')
    expect(overlappingEdit(['README.md'], ['.'])).toBe('README.md')
    expect(overlappingEdit(['src/shop'], ['src/shop-admin', 'src/sho'])).toBeUndefined()
  })

  it('refuses a path that leaves the workspace', () => {
    for (const path of ['../other/a.ts', 'src/../../a.ts', '/etc/hosts', 'C:\\Users\\a', '~/a']) {
      expect(parseDeclaredEdits(path)).toEqual({ invalid: path })
    }
  })
})
