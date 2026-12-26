import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { searchKeywords } from '../search/settings-search-keywords'

export function getManagerChildrenTitle(t: Translate = translate): string {
  return t(
    'components.settings.orchestration.managerChildrenTitle',
    'Child sessions a manager can run at once'
  )
}

export function getManagerChildrenDescription(t: Translate = translate): string {
  return t(
    'components.settings.orchestration.managerChildrenDescription',
    'A manager waits for one to finish before it starts another. Make a session a manager from its right-click menu.'
  )
}

export function getManagerChildrenSearchKeywords(): string[] {
  return searchKeywords([
    ['components.settings.orchestration.managerChildrenKeyword', 'manager'],
    ['auto.components.settings.orchestration.search.741dfc03fa', 'worker'],
    ['auto.components.settings.orchestration.search.f5d39af41e', 'child agents']
  ])
}
