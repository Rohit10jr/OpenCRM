/**
 * The `activities-attachments` group's files: every one it uploads is named `zz-verify-att-…`,
 * and a profile photo it sets is one of them. Removed through the API as Administrator: the
 * File rows by name, and a seed user's photo cleared when it is one of these files.
 */

export const FILE_PREFIX = 'zz-verify-att-'

const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

/** The File rows the group made, as `{name, file_name, file_url, attached_to_doctype, attached_to_name}`. */
export function listTestFiles(api, prefix = FILE_PREFIX) {
  return api.request(
    'GET',
    `/api/v1/files/?filters=${q({ file_name: ['like', `${prefix}%`] })}&fields=${q([
      'name',
      'file_name',
      'file_url',
      'is_private',
      'attached_to_doctype',
      'attached_to_name',
    ])}&limit_page_length=0`,
  )
}

/** Every seed user whose photo is one of the group's files gets no photo; then the files go. Answers how many files. */
export async function removeTestFiles(api, prefix = FILE_PREFIX) {
  for (const user of ['Administrator', 'grace@example.com', 'ada@example.com']) {
    const row = await api.request('GET', `/api/v1/users/${encodeURIComponent(user)}/`).catch(() => null)
    if (row?.user_image && String(row.user_image).includes(prefix)) {
      await api.request('PATCH', `/api/v1/users/${encodeURIComponent(user)}/`, { user_image: '' })
    }
  }
  const files = (await listTestFiles(api, prefix)) ?? []
  for (const file of files) await api.request('DELETE', `/api/v1/files/${encodeURIComponent(file.name)}/`)
  return files.length
}

export const FILES_SWEEP_SHELL = `
from accounts.models import User
from activities.models import File
User.objects.filter(user_image__contains="${FILE_PREFIX}").update(user_image="")
for row in File.objects.filter(file_name__startswith="${FILE_PREFIX}"):
    row.delete()
`
