/**
 * What a change that carries a status does next, wherever it was made: the header's status
 * menu, the side panel or the Data tab. `Lead.vue` and `Deal.vue` route all three through
 * `beforeStatusChange` and `setLostReason`: a status of the Lost type asks for a lost reason
 * first, unless the record (with this change) already has one other than "Other", or "Other"
 * with notes; anything else is saved.
 */
export function statusChangeStep(
  changes: Record<string, unknown>,
  statusType: (status: string) => string | undefined,
  doc: Record<string, unknown>,
): 'save' | 'ask-lost-reason' {
  if (!Object.hasOwn(changes, 'status') || statusType(String(changes.status ?? '')) !== 'Lost') return 'save'
  const { lost_reason: reason, lost_notes: notes } = { ...doc, ...changes }
  const explained = (reason && reason !== 'Other') || (reason === 'Other' && notes)
  return explained ? 'save' : 'ask-lost-reason'
}
