/**
 * `LeadModal.vue`'s rules, kept out of the component so they are tested: what a new lead
 * starts with, what is checked before it is sent (the messages are Vue's, verbatim), and what
 * is changed on the way out.
 */

export type LeadDraft = Record<string, unknown>

/**
 * `onMounted`: 1-10 employees, the signed-in user as owner, the first status; then the
 * caller's defaults (a kanban column's status, say) over them, as `Object.assign` does before
 * the owner and status are filled only where still empty.
 */
export function initialLead(
  user: string,
  firstStatus: string | undefined,
  defaults: LeadDraft = {},
): LeadDraft {
  const doc: LeadDraft = { no_of_employees: '1-10', ...defaults }
  if (!doc.lead_owner) doc.lead_owner = user
  if (!doc.status && firstStatus) doc.status = firstStatus
  return doc
}

/** `createNewLead`'s `validate`: the first problem, or `null`. */
export function validateLead(doc: LeadDraft): string | null {
  if (!doc.first_name) return 'First Name is mandatory'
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

/** What is sent: a website without a scheme gets `https://`; a typed revenue loses its commas. */
export function prepareLead(doc: LeadDraft): LeadDraft {
  const out = { ...doc }
  if (typeof out.website === 'string' && out.website && !out.website.startsWith('http')) {
    out.website = `https://${out.website}`
  }
  if (typeof out.annual_revenue === 'string') {
    out.annual_revenue = out.annual_revenue.replace(/,/g, '')
  }
  return out
}
