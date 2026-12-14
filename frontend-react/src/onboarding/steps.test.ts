import { describe, expect, it } from 'vitest'
import {
  HELP_ARTICLES,
  STATUS_KEY,
  applyAll,
  applyStep,
  completedPercentage,
  filterArticles,
  finishedKey,
  lockedTooltip,
  prerequisite,
  setUpSteps,
  storedFinished,
  storedSteps,
  withState,
} from './steps'

const ALL = [
  'setup_your_password',
  'create_first_lead',
  'invite_your_team',
  'convert_lead_to_deal',
  'create_first_task',
  'create_first_note',
  'add_first_comment',
  'send_first_email',
  'change_deal_status',
]

describe('setUpSteps (AppSidebar.vue, steps filtered by condition)', () => {
  it('gives a manager all nine steps, in order', () => {
    expect(setUpSteps('Sales Manager').map((s) => s.name)).toEqual(ALL)
    expect(setUpSteps('System Manager').map((s) => s.name)).toEqual(ALL)
  })

  it('leaves Invite your team out for a Sales User', () => {
    expect(setUpSteps('Sales User').map((s) => s.name)).toEqual(ALL.filter((n) => n !== 'invite_your_team'))
  })

  it("has Vue's titles", () => {
    expect(setUpSteps('Sales Manager').map((s) => s.title)).toEqual([
      'Setup your password',
      'Create your first lead',
      'Invite your team',
      'Convert lead to deal',
      'Create your first task',
      'Create your first note',
      'Add your first comment',
      'Send email',
      'Change deal status',
    ])
  })
})

describe('storedSteps', () => {
  it('reads the list under frappecrm_onboarding_status', () => {
    expect(storedSteps({ [STATUS_KEY]: [{ name: 'a', completed: true }, { name: 'b' }] })).toEqual([
      { name: 'a', completed: true },
      { name: 'b', completed: false },
    ])
  })

  it('is empty when nothing is stored', () => {
    expect(storedSteps({})).toEqual([])
    expect(storedSteps(undefined)).toEqual([])
    expect(storedSteps({ [STATUS_KEY]: 'x' })).toEqual([])
  })
})

describe('storedFinished (syncStatus)', () => {
  it('is false with nothing stored', () => {
    expect(storedFinished([])).toBe(false)
  })

  it('is true once every stored step is completed, whatever the set-up steps are', () => {
    expect(storedFinished([{ name: 'a', completed: true }])).toBe(true)
    expect(storedFinished([{ name: 'a', completed: true }, { name: 'b', completed: false }])).toBe(false)
  })
})

describe('applyStep (updateOnboardingStep)', () => {
  const defs = setUpSteps('Sales User')

  it('starts from the set-up steps, all open, when nothing is stored', () => {
    const next = applyStep([], defs, 'create_first_lead', true)
    expect(next).toHaveLength(8)
    expect(next?.filter((s) => s.completed).map((s) => s.name)).toEqual(['create_first_lead'])
  })

  it('changes only the named step of a stored list', () => {
    const stored = [
      { name: 'setup_your_password', completed: true },
      { name: 'create_first_lead', completed: false },
    ]
    expect(applyStep(stored, defs, 'create_first_lead', true)).toEqual([
      { name: 'setup_your_password', completed: true },
      { name: 'create_first_lead', completed: true },
    ])
    expect(applyStep(stored, defs, 'setup_your_password', false)?.[0].completed).toBe(false)
    expect(stored[1].completed).toBe(false)
  })

  it('changes nothing for a step the list does not hold', () => {
    expect(applyStep([{ name: 'a', completed: false }], defs, 'create_first_call_log', true)).toBeNull()
    expect(applyStep([], defs, 'invite_your_team', true)).toBeNull()
  })
})

describe('applyAll (updateAll)', () => {
  it('sets every stored step', () => {
    expect(applyAll([{ name: 'a', completed: false }, { name: 'b', completed: true }], [], true)).toEqual([
      { name: 'a', completed: true },
      { name: 'b', completed: true },
    ])
  })

  it('starts from the set-up steps when nothing is stored', () => {
    const next = applyAll([], setUpSteps('Sales Manager'), false)
    expect(next.map((s) => s.name)).toEqual(ALL)
    expect(next.every((s) => !s.completed)).toBe(true)
  })
})

describe('withState, prerequisite and the locked tooltip', () => {
  const steps = withState(setUpSteps('Sales User'), [{ name: 'create_first_lead', completed: false }])
  const find = (name: string, list = steps) => list.find((s) => s.name === name)!

  it('locks the steps that depend on an open one', () => {
    expect(prerequisite(find('convert_lead_to_deal'), steps)?.name).toBe('create_first_lead')
    expect(prerequisite(find('add_first_comment'), steps)?.name).toBe('create_first_lead')
    expect(prerequisite(find('create_first_task'), steps)).toBeNull()
    expect(lockedTooltip(find('send_first_email'), steps)).toBe(
      'You need to complete "Create your first lead" first.',
    )
    expect(lockedTooltip(find('create_first_note'), steps)).toBe('')
  })

  it('unlocks them once the prerequisite is completed, and never locks a completed step', () => {
    const after = withState(setUpSteps('Sales User'), [
      { name: 'create_first_lead', completed: true },
      { name: 'change_deal_status', completed: true },
    ])
    expect(prerequisite(find('convert_lead_to_deal', after), after)).toBeNull()
    expect(prerequisite(find('change_deal_status', after), after)).toBeNull()
    expect(prerequisite(find('convert_lead_to_deal', after), after)).toBeNull()
  })
})

describe('the rest', () => {
  it('rounds the percentage down', () => {
    expect(completedPercentage(1, 8)).toBe(12)
    expect(completedPercentage(8, 8)).toBe(100)
    expect(completedPercentage(0, 0)).toBe(0)
  })

  it("keys the flag as Vue's useStorage does", () => {
    expect(finishedKey('ada@example.com')).toBe('isOnboardingStepsCompletedfrappecrmada@example.com')
  })

  it('filters help groups by their title or an article title, keeping the whole group', () => {
    expect(filterArticles(HELP_ARTICLES, '').length).toBe(5)
    const found = filterArticles(HELP_ARTICLES, 'call')
    expect(found.map((a) => a.title)).toEqual(['Activities'])
    expect(found[0].subArticles).toHaveLength(3)
    expect(filterArticles(HELP_ARTICLES, 'SALES').map((a) => a.title)).toEqual(['Sales'])
  })
})
