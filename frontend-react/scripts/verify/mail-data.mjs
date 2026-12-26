/**
 * What the `activities-emails` group makes besides its records, and how it is removed: emails
 * (Communications) whose subject starts `ZZ verify Mail` or `Re: ZZ verify Mail`, the files
 * attached to them or to the group's records, and email templates named `ZZ verify Mail …`.
 * Through the API as Administrator; the start-of-run sweep (`cleanup.mjs`) calls it too.
 */

export const MAIL_PREFIX = 'ZZ verify Mail'

const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

async function names(api, resource, filters) {
  const rows = (await api.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []
  return rows.map((row) => String(row.name))
}

/**
 * Remove the test emails, their files, the files attached to `records` (names of the group's
 * leads and deals) and the test templates. Answers how many of each.
 */
export async function removeTestMail(api, records = []) {
  const emails = [
    ...(await names(api, 'communications', { subject: ['like', `${MAIL_PREFIX}%`] })),
    ...(await names(api, 'communications', { subject: ['like', `Re: ${MAIL_PREFIX}%`] })),
  ]
  const owners = [...emails, ...records]
  const files = owners.length ? await names(api, 'files', { attached_to_name: ['in', owners] }) : []
  for (const name of files) await api.request('DELETE', `/api/v1/files/${encodeURIComponent(name)}/`)
  for (const name of emails) await api.request('DELETE', `/api/v1/communications/${encodeURIComponent(name)}/`)
  const templates = await names(api, 'email-templates', { name: ['like', `${MAIL_PREFIX}%`] })
  for (const name of templates) await api.request('DELETE', `/api/v1/email-templates/${encodeURIComponent(name)}/`)
  return { emails: emails.length, files: files.length, templates: templates.length }
}

/** The same, through backend_v2's shell, for the `exit` path (`cleanup.mjs`, `SWEEP_SHELL`). */
export const MAIL_SWEEP_SHELL = `
from activities.models import Communication, EmailTemplate, File
from django.db.models import Q
mails = [str(n) for n in Communication.objects.filter(Q(subject__startswith="${MAIL_PREFIX}") | Q(subject__startswith="Re: ${MAIL_PREFIX}")).values_list("name", flat=True)]
File.objects.filter(attached_to_doctype="Communication", attached_to_name__in=mails).delete()
Communication.objects.filter(name__in=mails).delete()
EmailTemplate.objects.filter(name__startswith="${MAIL_PREFIX}").delete()
`
