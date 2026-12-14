/**
 * `DealModal.vue`'s rules, kept out of the component so they are tested: what a new deal
 * starts with, which sections the two "Choose Existing" switches show, what is checked before
 * it is sent (the messages are Vue's, verbatim) and what is changed on the way out.
 */

export type DealDraft = Record<string, unknown>
export type DealChoices = { existingOrganization: boolean; existingContact: boolean }

/**
 * `onMounted`: 1-10 employees, then the caller's defaults (a kanban column's status), then the
 * signed-in user as owner and the first status where still empty.
 */
export function initialDeal(user: string, firstStatus: string | undefined, defaults: DealDraft = {}): DealDraft {
  const doc: DealDraft = { no_of_employees: '1-10', ...defaults }
  if (!doc.deal_owner) doc.deal_owner = user
  if (!doc.status && firstStatus) doc.status = firstStatus
  return doc
}

/**
 * The switches' `watch`: an existing organization (contact) shows the picker section and hides
 * the details; off, the reverse. Other sections keep the layout's own `hidden`. Until a switch
 * is first moved Vue leaves the layout as stored, which hides the pickers; both switches start
 * off, so the two readings agree.
 */
export function dealSectionHidden(name: string, choices: DealChoices, stored?: boolean): boolean | undefined {
  if (name === 'organization_section') return !choices.existingOrganization
  if (name === 'organization_details_section') return choices.existingOrganization
  if (name === 'contact_section') return !choices.existingContact
  if (name === 'contact_details_section') return choices.existingContact
  return stored
}

/** `createDeal`'s `validate`: the first problem, or `null`. */
export function validateDeal(doc: DealDraft): string | null {
  if (doc.annual_revenue && typeof doc.annual_revenue !== 'string' && Number.isNaN(Number(doc.annual_revenue))) {
    return 'Annual Revenue should be a number'
  }
  if (doc.mobile_no && Number.isNaN(Number(String(doc.mobile_no).replace(/[-+() ]/g, '')))) {
    return 'Mobile number should be a number'
  }
  if (doc.email && !String(doc.email).includes('@')) return 'Invalid email address'
  if (!doc.status) return 'Status is required'
  return null
}

/**
 * What is sent (`createDeal`): a website without a scheme gets `https://`; with an existing
 * contact the typed name, email and mobile are dropped, otherwise the picked contact is; with
 * no existing organization the picked one is dropped (UPSTREAM_BUGS.md 45, as the Vue port
 * fixed it); a typed revenue loses its commas.
 */
export function prepareDeal(doc: DealDraft, choices: DealChoices): DealDraft {
  const out = { ...doc }
  if (typeof out.website === 'string' && out.website && !out.website.startsWith('http')) {
    out.website = `https://${out.website}`
  }
  if (choices.existingContact) {
    out.first_name = null
    out.last_name = null
    out.email = null
    out.mobile_no = null
  } else {
    out.contact = null
  }
  if (!choices.existingOrganization) out.organization = null
  if (typeof out.annual_revenue === 'string') out.annual_revenue = out.annual_revenue.replace(/,/g, '')
  return out
}
