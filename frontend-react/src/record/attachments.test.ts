import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  attachmentIcon,
  captureFileName,
  convertSize,
  fileExtension,
  isImage,
  maxFilesWarning,
  previewUrl,
  readTextFile,
  restrictionWarnings,
  safeFileUrl,
  uploaderIcon,
  uploaderRestrictions,
  uploadPercent,
} from './attachments'

describe('the attachment list', () => {
  it('reads the extension from the name, lower case', () => {
    expect(fileExtension('Report.Final.PDF')).toBe('pdf')
    expect(fileExtension('README')).toBe('')
    expect(fileExtension('.env')).toBe('')
    expect(fileExtension('trailing.')).toBe('')
    expect(fileExtension(undefined)).toBe('')
  })

  it('previews the image extensions utils.isImage lists', () => {
    for (const ext of ['png', 'JPG', 'jpeg', 'gif', 'svg', 'bmp', 'webp']) expect(isImage(ext)).toBe(true)
    for (const ext of ['pdf', 'txt', 'ico', '']) expect(isImage(ext)).toBe(false)
  })

  it('previews only an image the app serves itself; a web link gets the icon', () => {
    expect(previewUrl('photo.png', '/files/photo.png')).toBe('/files/photo.png')
    expect(previewUrl('photo.PNG', '/private/files/photo.png')).toBe('/private/files/photo.png')
    expect(previewUrl('x.png', 'https://example.com/x.png')).toBeUndefined()
    expect(previewUrl('x.png', 'http://example.com/x.png')).toBeUndefined()
    expect(previewUrl('x.png', '//example.com/files/x.png')).toBeUndefined()
    expect(previewUrl('x.png', '/api/v1/x.png')).toBeUndefined()
    expect(previewUrl('report.pdf', '/files/report.pdf')).toBeUndefined()
    expect(previewUrl('x.png', undefined)).toBeUndefined()
  })

  it('draws audio, video or text as AttachmentArea.vue picks the icon', () => {
    expect(attachmentIcon('MP3')).toBe('audio')
    expect(attachmentIcon('mov')).toBe('video')
    expect(attachmentIcon('pdf')).toBe('text')
    expect(attachmentIcon('')).toBe('text')
    expect(uploaderIcon('audio/wav')).toBe('audio')
    expect(uploaderIcon('video/mp4')).toBe('video')
    expect(uploaderIcon('')).toBe('text')
  })

  it('writes sizes as utils.convertSize', () => {
    expect(convertSize(0)).toBe('0.00 B')
    expect(convertSize(1024)).toBe('1024.00 B')
    expect(convertSize(1536)).toBe('1.50 KB')
    expect(convertSize(1048577)).toBe('1.00 MB')
    expect(convertSize(undefined)).toBe('0.00 B')
  })

  it('opens only the app\'s own paths and web addresses', () => {
    expect(safeFileUrl('/private/files/a.png')).toBe('/private/files/a.png')
    expect(safeFileUrl('https://example.com/a.pdf')).toBe('https://example.com/a.pdf')
    expect(safeFileUrl('//evil.example/a')).toBeUndefined()
    expect(safeFileUrl('javascript:alert(1)')).toBeUndefined()
    expect(safeFileUrl('data:text/html,x')).toBeUndefined()
    expect(safeFileUrl(null)).toBeUndefined()
  })
})

describe('the upload dialog', () => {
  const { restrictions, makeAttachmentsPublic } = uploaderRestrictions({
    allowed_file_types: ['PNG', 'TXT'],
    max_file_size: 25 * 1024 * 1024,
    max_number_of_files: null,
    make_attachments_public: false,
  })

  it('reads backend_v2\'s uploader defaults, and upstream\'s new-line list', () => {
    expect(restrictions).toEqual({ allowedFileTypes: ['.PNG', '.TXT'], maxFileSize: 26214400, maxNumberOfFiles: undefined })
    expect(makeAttachmentsPublic).toBe(false)
    expect(uploaderRestrictions({ allowed_file_types: 'PNG\nPDF' }).restrictions.allowedFileTypes).toEqual(['.PNG', '.PDF'])
    expect(uploaderRestrictions(undefined).restrictions.allowedFileTypes).toEqual([])
  })

  it('skips a file of another type, or at or over the size limit, with Vue\'s words', () => {
    expect(restrictionWarnings({ name: 'a.png', type: 'image/png', size: 10 }, restrictions)).toEqual([])
    expect(restrictionWarnings({ name: 'a.exe', type: '', size: 10 }, restrictions)).toEqual([
      'File "a.exe" was skipped because of invalid file type',
    ])
    expect(restrictionWarnings({ name: 'big.txt', type: 'text/plain', size: 26214400 }, restrictions)).toEqual([
      'File "big.txt" was skipped because size exceeds 25 MB',
    ])
    expect(restrictionWarnings({ name: 'a.gif', type: 'image/gif', size: 1 }, { allowedFileTypes: ['image/*'] })).toEqual([])
    expect(restrictionWarnings({ name: 'a.gif', type: '', size: 1 }, { allowedFileTypes: [] })).toEqual([])
  })

  it('words the file-count limit with and without the record type', () => {
    expect(maxFilesWarning('c.png', 2, 'CRM Lead')).toBe('File "c.png" was skipped because only 2 uploads are allowed for DocType "CRM Lead"')
    expect(maxFilesWarning('c.png', 2)).toBe('File "c.png" was skipped because only 2 uploads are allowed')
  })

  it('counts progress in whole percent', () => {
    expect(uploadPercent(0, 0)).toBe(0)
    expect(uploadPercent(1, 3)).toBe(33)
    expect(uploadPercent(5, 5)).toBe(100)
  })

  it('names a camera picture by the time it was taken', () => {
    expect(captureFileName(new Date('2026-12-04T03:35:07Z'), { dateFormat: 'DD/MM/YYYY', timeFormat: 'HH:mm', zone: 'Asia/Kolkata', systemZone: 'UTC' })).toBe('capture_2026_12_04_09_05_07.png')
  })
})

describe('readTextFile', () => {
  afterEach(() => vi.unstubAllGlobals())
  const answer = (response: Promise<Response>) => vi.stubGlobal('fetch', () => response)

  it("is the file's text", async () => {
    answer(Promise.resolve(new Response('words')))
    expect(await readTextFile('/private/files/a.txt')).toBe('words')
  })

  it('is an error, and never the text of a refusal, when the file is not given', async () => {
    answer(Promise.resolve(new Response('{"exc_type":"PermissionError"}', { status: 403 })))
    await expect(readTextFile('/private/files/a.txt')).rejects.toThrow('403')
    answer(Promise.reject(new TypeError('Failed to fetch')))
    await expect(readTextFile('/private/files/a.txt')).rejects.toThrow('Failed to fetch')
  })
})
