import { describe, expect, it } from 'vitest'
import type { SavedView } from '@/api/types'
import { rolesOf } from '@/permissions/roles'
import { canMakeViewPublic, currentViewLabel, listLanding, viewActions, viewGroups, type MenuView } from './viewMenu'

const view = (name: string, extra: Partial<SavedView> = {}): SavedView => ({
  name,
  label: `View ${name}`,
  dt: 'CRM Lead',
  type: 'list',
  route_name: 'Leads',
  ...extra,
})

describe('viewGroups', () => {
  const views = [
    view('1'),
    view('2', { pinned: true }),
    view('3', { public: true }),
    view('4', { is_standard: true, label: 'List' }),
    view('5', { type: 'group_by' }),
  ]

  it('lists the standard views in Vue’s order, then Saved, Public and Pinned Views', () => {
    const groups = viewGroups({
      views,
      allowed: ['list', 'group_by', 'kanban'],
      viewType: 'list',
    })
    expect(groups.map((group) => group.label)).toEqual([
      undefined,
      'Saved Views',
      'Public Views',
      'Pinned Views',
    ])
    expect(groups[0].views.map((v) => v.label)).toEqual(['List', 'Kanban', 'Group By'])
    // A standard row is never listed as a saved view.
    expect(groups[1].views.map((v) => v.key)).toEqual(['1', '5'])
    expect(groups[2].views.map((v) => v.key)).toEqual(['3'])
    expect(groups[3].views.map((v) => v.key)).toEqual(['2'])
  })

  it('marks the current view: the saved one named, else the standard one of the type', () => {
    const selected = (savedViewName?: string) =>
      viewGroups({ views, allowed: ['list', 'group_by'], viewType: 'group_by', savedViewName })
        .flatMap((group) => group.views)
        .filter((v) => v.selected)
        .map((v) => v.key)
    expect(selected()).toEqual(['group_by'])
    expect(selected('5')).toEqual(['5'])
  })

  it('names a page’s standard view by its default view name, and leaves out empty groups', () => {
    const groups = viewGroups({ views: [], allowed: ['list'], defaultViewName: 'Notes View', viewType: 'list' })
    expect(groups).toHaveLength(1)
    expect(groups[0].views[0].label).toBe('Notes View')
    expect(currentViewLabel(undefined, 'list', 'Notes View')).toBe('Notes View')
    expect(currentViewLabel(undefined, 'group_by')).toBe('Group By')
    expect(currentViewLabel(view('1'), 'list', 'Notes View')).toBe('View 1')
  })
})

describe('viewActions', () => {
  const saved = (extra: Partial<SavedView>): MenuView => ({
    kind: 'saved',
    key: '1',
    type: 'list',
    label: 'View 1',
    selected: false,
    view: view('1', extra),
  })
  const standard: MenuView = { kind: 'standard', key: 'list', type: 'list', label: 'List', selected: true }

  it('offers a standard view Set As Default until it is the default, and Duplicate', () => {
    const row = view('4', { is_standard: true })
    expect(viewActions(standard, { isManager: false, canMakePublic: false, stored: row })).toEqual(['set-default', 'duplicate'])
    expect(viewActions(standard, { isManager: false, canMakePublic: false })).toEqual(['set-default', 'duplicate'])
    expect(
      viewActions(standard, { isManager: false, canMakePublic: false, stored: row, defaultView: { ...row, is_default: true } }),
    ).toEqual(['duplicate'])
  })

  it('offers Make Public only to whom the backend lets make a view public', () => {
    expect(viewActions(saved({}), { isManager: false, canMakePublic: false })).toEqual([
      'duplicate',
      'edit',
      'pin',
      'delete',
    ])
    expect(viewActions(saved({ pinned: true }), { isManager: true, canMakePublic: true })).toEqual([
      'duplicate',
      'edit',
      'unpin',
      'make-public',
      'delete',
    ])
  })

  it('offers a public view only Duplicate to a user who is not a manager, and no pin to anyone', () => {
    expect(viewActions(saved({ public: true }), { isManager: false, canMakePublic: false })).toEqual(['duplicate'])
    expect(viewActions(saved({ public: true }), { isManager: true, canMakePublic: true })).toEqual([
      'duplicate',
      'edit',
      'make-private',
      'delete',
    ])
  })

  it('offers a manager who may not make views public everything else', () => {
    expect(viewActions(saved({}), { isManager: true, canMakePublic: false })).toEqual([
      'duplicate',
      'edit',
      'pin',
      'delete',
    ])
    expect(viewActions(saved({ public: true }), { isManager: true, canMakePublic: false })).toEqual([
      'duplicate',
      'edit',
      'delete',
    ])
  })
})

describe('canMakeViewPublic', () => {
  it('is Administrator and every holder of Sales Manager, as set_public', () => {
    expect(canMakeViewPublic(rolesOf({ name: 'Administrator', role: 'System Manager', roles: [] }))).toBe(true)
    expect(canMakeViewPublic(rolesOf({ name: 'g@x', role: 'Sales Manager', roles: ['Sales Manager'] }))).toBe(true)
    expect(
      canMakeViewPublic(
        rolesOf({ name: 's@x', role: 'System Manager', roles: ['System Manager', 'Sales Manager', 'Sales User'] }),
      ),
    ).toBe(true)
  })

  it('is not a System Manager without Sales Manager, nor a Sales User', () => {
    expect(canMakeViewPublic(rolesOf({ name: 's@x', role: 'System Manager', roles: ['System Manager'] }))).toBe(false)
    expect(canMakeViewPublic(rolesOf({ name: 'a@x', role: 'Sales User', roles: ['Sales User'] }))).toBe(false)
    expect(canMakeViewPublic(rolesOf(null))).toBe(false)
  })
})

describe('listLanding', () => {
  const base = { routeName: 'Leads', doctype: 'CRM Lead', basePath: '/leads/view' }

  it('opens the list when nothing is default', () => {
    expect(listLanding({ ...base, views: [], allViews: [], viewType: undefined })).toEqual({
      to: '/leads/view/list',
    })
  })

  it('opens the standard view marked default, and the user’s default saved view on its list', () => {
    const groupBy = view('4', { is_standard: true, type: 'group_by', is_default: true })
    expect(listLanding({ ...base, views: [groupBy], allViews: [groupBy], viewType: undefined })).toEqual({
      to: '/leads/view/group_by',
    })
    const mine = view('7', { type: 'kanban', is_default: true })
    expect(listLanding({ ...base, views: [mine], allViews: [mine], viewType: undefined })).toEqual({
      to: '/leads/view/kanban',
      view: '7',
    })
    // Another list's default does not move this one.
    const deals = view('8', { route_name: 'Deals', is_default: true })
    expect(listLanding({ ...base, views: [], allViews: [deals], viewType: undefined })).toEqual({
      to: '/leads/view/list',
    })
  })

  it('leaves a standard type alone, and reads any other as a view’s name or label', () => {
    expect(listLanding({ ...base, views: [], allViews: [], viewType: 'kanban' })).toBeNull()
    const mine = view('7', { label: 'Mine', type: 'group_by' })
    expect(listLanding({ ...base, views: [mine], allViews: [mine], viewType: 'Mine' })).toEqual({
      to: '/leads/view/group_by',
      view: '7',
    })
    expect(listLanding({ ...base, views: [], allViews: [], viewType: 'nothing' })).toEqual({
      to: '/leads/view/list',
    })
  })
})

describe('sameDialog', () => {
  /**
   * Save Changes builds the dialog's state from what is on screen on every render; compared by
   * object, each reload of the views or the list refilled the fields and lost a typed name.
   */
  it('is the same dialog when the state is rebuilt for the same view and mode', async () => {
    const { sameDialog } = await import('./viewMenu')
    const open = { mode: 'edit' as const, view: { name: 16, filters: { status: 'New' } } }
    const rebuilt = { mode: 'edit' as const, view: { name: 16, filters: { status: 'New' } } }
    expect(sameDialog(open, rebuilt)).toBe(true)
    expect(sameDialog(null, null)).toBe(true)
  })

  it('is another dialog when it opens, closes, or turns to another view or mode', async () => {
    const { sameDialog } = await import('./viewMenu')
    const edit = { mode: 'edit' as const, view: { name: 16 } }
    expect(sameDialog(null, edit)).toBe(false)
    expect(sameDialog(edit, null)).toBe(false)
    expect(sameDialog(edit, { mode: 'edit', view: { name: 17 } })).toBe(false)
    expect(sameDialog(edit, { mode: 'duplicate', view: { name: 16 } })).toBe(false)
  })
})
