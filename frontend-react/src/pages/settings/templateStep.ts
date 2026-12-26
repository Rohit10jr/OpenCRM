/**
 * `EmailTemplateSelectorModal.vue`'s Create sends `email_template_page` with `{ page:
 * 'new-template', reference_doctype }`, and `EmailTemplatePage.vue` opens its new-template form
 * for that record type. Here the picker leaves the record type in this one slot and goes to
 * the templates page, which opens on the form and empties the slot.
 */
let pending: string | null = null

export function requestNewTemplate(referenceDoctype: string) {
  pending = referenceDoctype
}

export function peekNewTemplate(): string | null {
  return pending
}

export function clearNewTemplate() {
  pending = null
}
