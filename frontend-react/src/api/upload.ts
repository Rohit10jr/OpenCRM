import axios from 'axios'
import { refusalMessage } from '@/permissions/refusal'
import { callUpload } from './client'

/** A File row as `upload/` answers it. */
export type UploadedFile = {
  name: string
  file_name: string
  file_url: string
  is_private?: boolean | number
  file_size?: number
  [key: string]: unknown
}

export type UploadOptions = {
  /** The record the file is attached to; none, a file attached to nothing (`files/upload/`). */
  doctype?: string
  docname?: string
  fieldname?: string
  /**
   * `is_private`. Not given, the file is public ('0'), as `FilesUploadHandler` sends it;
   * frappe-ui's `FileUploader` defaults to private, so each caller says which it stands for.
   */
  isPrivate?: boolean
  folder?: string
  /** A web address stored as the file, with no bytes sent ("Link" in the upload dialog). */
  fileUrl?: string
  onProgress?: (uploaded: number, total: number) => void
}

/**
 * Every upload in the app, as `FilesUploadHandler.upload` (and frappe-ui's `FileUploader`,
 * which sends the same form) builds it: the file, `is_private` as '1' or '0', the folder
 * (Home unless given), and the web address, record type, record and field when there are
 * any. The record type goes into the address (`<resource>/upload/`), the record stays in the
 * form (PORT_MAP `upload_file`).
 */
export function uploadFile(file: File | null, options: UploadOptions = {}): Promise<UploadedFile> {
  const form = new FormData()
  if (file) form.append('file', file, file.name)
  form.append('is_private', options.isPrivate ? '1' : '0')
  form.append('folder', options.folder || 'Home')
  if (options.fileUrl) form.append('file_url', options.fileUrl)
  if (options.doctype) form.append('doctype', options.doctype)
  if (options.docname) form.append('docname', options.docname)
  if (options.fieldname) form.append('fieldname', options.fieldname)
  return callUpload<UploadedFile>(options.doctype ? 'upload_file' : 'upload_file/unattached', form, options.onProgress)
}

/**
 * `FilesUploader.vue`'s message for a refused upload: a 413 is the handler's own sentence,
 * anything else the backend's first message (`_server_messages`, double-encoded), else
 * "Error Uploading File".
 */
export function uploadErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error) && error.response?.status === 413) {
    return 'Size exceeds the maximum allowed file size.'
  }
  return refusalMessage(error, 'Error Uploading File')
}
