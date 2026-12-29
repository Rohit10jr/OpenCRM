import { formatDate, type DateSettings } from '@/lib/dates'

/**
 * The Attachments tab's and the upload dialog's rules, from `Activities/AttachmentArea.vue`,
 * `FilesUploader/FilesUploader.vue`, `FilesUploaderArea.vue` and `utils/index.js`.
 */

/** A file's extension, lower case; '' when its name has none. */
export function fileExtension(name: unknown): string {
  const text = typeof name === 'string' ? name : ''
  const dot = text.lastIndexOf('.')
  return dot > 0 && dot < text.length - 1 ? text.slice(dot + 1).toLowerCase() : ''
}

/** `utils.isImage`: an image by its extension. */
export function isImage(extension: string): boolean {
  return ['png', 'jpg', 'jpeg', 'gif', 'svg', 'bmp', 'webp'].includes(extension.toLowerCase())
}

/** `AttachmentArea.vue`'s `fileIcon`, by extension. */
export function attachmentIcon(extension: string): 'audio' | 'video' | 'text' {
  const type = extension.toLowerCase()
  if (['wav', 'mp3', 'ogg', 'flac', 'aac'].includes(type)) return 'audio'
  if (['mp4', 'avi', 'mkv', 'flv', 'mov'].includes(type)) return 'video'
  return 'text'
}

/** `FilesUploaderArea.vue`'s `fileIcon`, by the chosen file's MIME type. */
export function uploaderIcon(mime: string): 'audio' | 'video' | 'text' {
  if (mime.startsWith('audio')) return 'audio'
  if (mime.startsWith('video')) return 'video'
  return 'text'
}

/** `utils.convertSize`: `12.00 KB`. */
export function convertSize(value: unknown): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let size = Number(value) || 0
  let unit = 0
  while (size > 1024) {
    size /= 1024
    unit++
  }
  return `${size.toFixed(2)} ${units[unit]}`
}

/**
 * A stored file's address as something the browser may open: the app's own path or a web
 * address. Anything else (a `javascript:` address, say) is not opened.
 */
export function safeFileUrl(url: unknown): string | undefined {
  return typeof url === 'string' && /^(https?:\/\/|\/(?!\/))/i.test(url) ? url : undefined
}

/**
 * The address of an attachment's preview: an image by its name, and only a file the app serves
 * itself (`/files/…`, `/private/files/…`). A stored web link gets the icon, so drawing the tab
 * requests nothing from another host.
 */
export function previewUrl(fileName: unknown, fileUrl: unknown): string | undefined {
  if (!isImage(fileExtension(fileName))) return undefined
  return typeof fileUrl === 'string' && /^\/(private\/)?files\//.test(fileUrl) ? fileUrl : undefined
}

export type UploaderDefaults = {
  allowed_file_types?: string[] | string | null
  max_file_size?: number | null
  max_number_of_files?: number | null
  make_attachments_public?: boolean | number | null
}

export type Restrictions = { allowedFileTypes: string[]; maxFileSize?: number; maxNumberOfFiles?: number }

/**
 * `FilesUploaderArea.vue`'s `get_file_uploader_defaults` transform. Vue splits the types on
 * new lines (upstream sends a text field); backend_v2 sends the list itself, which is read as
 * it is.
 */
export function uploaderRestrictions(defaults: UploaderDefaults | undefined): {
  restrictions: Restrictions
  makeAttachmentsPublic: boolean
} {
  const types = defaults?.allowed_file_types
  const list = Array.isArray(types) ? types : typeof types === 'string' && types ? types.split('\n') : []
  return {
    restrictions: {
      allowedFileTypes: list.filter(Boolean).map((extension) => `.${extension}`),
      maxFileSize: defaults?.max_file_size || undefined,
      maxNumberOfFiles: defaults?.max_number_of_files || undefined,
    },
    makeAttachmentsPublic: Boolean(defaults?.make_attachments_public),
  }
}

/**
 * `checkRestrictions`: the warnings a chosen file is skipped with (none, it is kept). A type
 * with a slash is a MIME pattern, one with a dot an extension; the size must be under the
 * limit.
 */
export function restrictionWarnings(
  file: { name: string; type: string; size: number },
  { allowedFileTypes, maxFileSize }: Restrictions,
): string[] {
  let isCorrectType = true
  if (allowedFileTypes.length) {
    isCorrectType = allowedFileTypes.some((type) => {
      if (type.includes('/')) return Boolean(file.type) && new RegExp(type).test(file.type)
      if (type.startsWith('.')) return file.name.toLowerCase().endsWith(type.toLowerCase())
      return false
    })
  }
  const validFileSize = !maxFileSize || file.size < maxFileSize
  const warnings: string[] = []
  if (!isCorrectType) warnings.push(`File "${file.name}" was skipped because of invalid file type`)
  if (!validFileSize) {
    warnings.push(`File "${file.name}" was skipped because size exceeds ${(maxFileSize ?? 0) / (1024 * 1024)} MB`)
  }
  return warnings
}

/** `showMaxFilesNumberWarning`, for each file past the limit. */
export function maxFilesWarning(fileName: string, maxNumberOfFiles: number, doctype?: string): string {
  return doctype
    ? `File "${fileName}" was skipped because only ${maxNumberOfFiles} uploads are allowed for DocType "${doctype}"`
    : `File "${fileName}" was skipped because only ${maxNumberOfFiles} uploads are allowed`
}

/** `uploadPercent`. */
export function uploadPercent(uploaded: number, total: number): number {
  if (!total) return 0
  return Math.round((uploaded / total) * 100)
}

/** The camera's file name, `capture_YYYY_MM_DD_HH_mm_ss.png` (`uploadViaCamera`). */
export const captureFileName = (now: Date, dates: DateSettings) =>
  `capture_${formatDate(now, dates, 'YYYY_MM_DD_HH_mm_ss')}.png`

/** A text file's content, for its preview. An answer that is not the file is an error, not its text. */
export async function readTextFile(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`the file answered ${response.status}`)
  return response.text()
}
