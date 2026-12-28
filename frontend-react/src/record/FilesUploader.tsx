import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Camera, FileAudio, FileText, FileVideo, Link as LinkIcon, Monitor, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { callGet } from '@/api/client'
import { uploadErrorMessage, uploadFile, type UploadedFile } from '@/api/upload'
import { Button } from '@/components/ui/button'
import { ErrorMessage, Input } from '@/components/ui/input'
import { Checkbox, Dialog, DialogContent } from '@/components/ui/primitives'
import { useDateSettings } from '@/lib/useDateSettings'
import {
  captureFileName,
  convertSize,
  maxFilesWarning,
  restrictionWarnings,
  uploaderIcon,
  uploaderRestrictions,
  uploadPercent,
  type UploaderDefaults,
} from './attachments'

type Item = {
  key: number
  file: File
  /** A preview of a chosen image, as an object URL. */
  src: string | null
  private: boolean
  uploading: boolean
  uploaded: number
  total: number
  done: boolean
  errorMessage: string
}

const ICONS = { audio: FileAudio, video: FileVideo, text: FileText }

let nextKey = 1

/**
 * `FilesUploader.vue` and `FilesUploaderArea.vue`: "Attach" — files from the device (the picker
 * or dropped on the box), a web address (Link) or a picture from the camera; each file private
 * unless the defaults say attachments are public, with "Set all as public/private"; each
 * uploaded with its progress, and a refusal's sentence under the file. Library is not offered:
 * Vue's `disableFileBrowser` is always true.
 */
export function FilesUploader({
  open,
  onOpenChange,
  doctype,
  docname,
  folder = 'Home/Attachments',
  onAfter,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  doctype: string
  docname: string
  folder?: string
  /** The files attached (`after`). */
  onAfter: (uploaded: UploadedFile[]) => void
}) {
  const dates = useDateSettings()
  const [files, setFiles] = useState<Item[]>([])
  const [mode, setMode] = useState<'files' | 'link' | 'camera'>('files')
  const [webLink, setWebLink] = useState('')
  const [linkError, setLinkError] = useState('')
  const [cameraImage, setCameraImage] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [started, setStarted] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment')

  const defaults = useQuery({
    queryKey: ['file-uploader-defaults', doctype],
    queryFn: () => callGet<UploaderDefaults>('crm.api.get_file_uploader_defaults', { doctype }),
    enabled: open,
    staleTime: Infinity,
  })
  const { restrictions, makeAttachmentsPublic } = uploaderRestrictions(defaults.data)
  const allowTakePhoto = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices)

  /** Goes up when the camera is stopped, so one still being asked for knows it is no longer wanted. */
  const cameraRequest = useRef(0)
  const stopStream = () => {
    cameraRequest.current += 1
    stream.current?.getTracks().forEach((track) => track.stop())
    stream.current = null
  }

  async function startCamera(facing = facingMode) {
    setMode('camera')
    setCameraImage(null)
    const request = cameraRequest.current
    try {
      const started = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false })
      if (request !== cameraRequest.current) return started.getTracks().forEach((track) => track.stop())
      stream.current = started
      if (video.current) video.current.srcObject = stream.current
    } catch (error) {
      if (request !== cameraRequest.current) return
      toast.error(error instanceof Error ? error.message : String(error))
    }
  }

  // The camera stops as soon as the camera view is left or the dialog closes.
  useEffect(() => {
    if (mode !== 'camera' || !open) stopStream()
  }, [mode, open])
  useEffect(() => stopStream, [])

  function close(next: boolean) {
    if (!next) {
      // `FilesUploaderArea` is drawn inside the dialog: closing it leaves Link and Camera.
      setMode('files')
      setWebLink('')
      setLinkError('')
      setCameraImage(null)
    }
    onOpenChange(next)
  }

  function addFiles(list: FileList | File[]) {
    let added = Array.from(list).filter((file) => {
      const warnings = restrictionWarnings(file, restrictions)
      warnings.forEach((warning) => toast.warning(warning))
      return warnings.length === 0
    })
    const max = restrictions.maxNumberOfFiles
    if (max && added.length > max) {
      added.slice(max).forEach((file) => toast.warning(maxFilesWarning(file.name, max, doctype)))
      added = added.slice(0, max)
    }
    setFiles((current) => [
      ...current,
      ...added.map((file) => ({
        key: nextKey++,
        file,
        src: file.type?.startsWith('image') ? URL.createObjectURL(file) : null,
        private: !makeAttachmentsPublic,
        uploading: false,
        uploaded: 0,
        total: 0,
        done: false,
        errorMessage: '',
      })),
    ])
  }

  const update = (key: number, patch: Partial<Item>) =>
    setFiles((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)))

  function removeFiles(keep: (item: Item) => boolean) {
    setFiles((current) => {
      current.filter((item) => !keep(item)).forEach((item) => item.src && URL.revokeObjectURL(item.src))
      return current.filter(keep)
    })
  }

  async function attachFiles() {
    if (mode === 'link') return uploadViaWebLink()
    setStarted(true)
    const results = await Promise.all(
      files.map(async (item) => {
        update(item.key, { uploading: true, errorMessage: '' })
        try {
          const uploaded = await uploadFile(item.file, {
            doctype,
            docname,
            isPrivate: item.private,
            folder,
            onProgress: (sent, total) => update(item.key, { uploaded: sent, total }),
          })
          update(item.key, { uploading: false, done: true })
          return { key: item.key, uploaded }
        } catch (error) {
          update(item.key, { uploading: false, done: false, errorMessage: uploadErrorMessage(error) })
          return { key: item.key, uploaded: null }
        }
      }),
    )
    setStarted(false)
    const attached = results.filter((result) => result.uploaded)
    const keys = new Set(attached.map((result) => result.key))
    // A refused file stays, with its sentence; the attached ones leave the list.
    removeFiles((item) => !keys.has(item.key))
    if (attached.length === results.length) close(false)
    if (attached.length) onAfter(attached.map((result) => result.uploaded as UploadedFile))
  }

  async function uploadViaWebLink() {
    let fileUrl = webLink
    if (!fileUrl) {
      toast.error('Please enter a valid URL')
      return
    }
    try {
      fileUrl = decodeURI(fileUrl)
    } catch {
      toast.error('Please enter a valid URL')
      return
    }
    setStarted(true)
    setLinkError('')
    try {
      const uploaded = await uploadFile(null, { doctype, docname, fileUrl, isPrivate: false, folder })
      close(false)
      onAfter([uploaded])
    } catch (error) {
      setLinkError(uploadErrorMessage(error))
    } finally {
      setStarted(false)
    }
  }

  function captureImage() {
    const source = video.current
    const target = canvas.current
    if (!source || !target) return
    target.width = source.videoWidth
    target.height = source.videoHeight
    target.getContext('2d')?.drawImage(source, 0, 0, source.videoWidth, source.videoHeight)
    setCameraImage(target.toDataURL('image/png'))
  }

  async function uploadViaCamera() {
    if (!cameraImage) return
    const buffer = await (await fetch(cameraImage)).arrayBuffer()
    addFiles([new File([buffer], captureFileName(new Date(), dates), { type: 'image/png' })])
    setMode('files')
    setCameraImage(null)
  }

  function switchCamera() {
    const facing = facingMode === 'environment' ? 'user' : 'environment'
    setFacingMode(facing)
    stopStream()
    void startCamera(facing)
  }

  const isAllPrivate = files.every((item) => item.private)
  const disableAttach = mode === 'link' ? !webLink : !files.length

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent title="Attach" className="max-w-xl" aria-describedby={undefined} data-testid="files-uploader">
        {mode === 'link' ? (
          <div className="flex flex-col gap-2">
            <Input
              value={webLink}
              placeholder="https://example.com"
              onChange={(event) => setWebLink(event.target.value)}
              data-testid="uploader-web-link"
            />
            <ErrorMessage message={linkError} />
          </div>
        ) : mode === 'camera' ? (
          <div>
            <video ref={video} autoPlay playsInline className={cameraImage ? 'hidden' : 'w-full rounded'} />
            <canvas ref={canvas} className={cameraImage ? 'w-full rounded' : 'hidden'} />
          </div>
        ) : (
          <div>
            <input
              ref={fileInput}
              type="file"
              className="hidden"
              multiple
              accept={restrictions.allowedFileTypes.join(', ')}
              data-testid="uploader-input"
              onChange={(event) => {
                if (event.target.files) addFiles(event.target.files)
                event.target.value = ''
              }}
            />
            {files.length === 0 ? (
              <div
                className="flex min-h-64 flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-outline-gray-2 text-ink-gray-5"
                data-testid="uploader-drop"
                onDragOver={(event) => {
                  event.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={(event) => {
                  event.preventDefault()
                  setDragging(false)
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  setDragging(false)
                  addFiles(event.dataTransfer.files)
                }}
              >
                {dragging ? (
                  <div>Drop files here</div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <div className="text-center text-ink-gray-5">Drag &amp; Drop files here or upload from</div>
                    <div className="grid grid-flow-col justify-center gap-4 text-center text-base">
                      <UploadSource label="Device" icon={Monitor} onClick={() => fileInput.current?.click()} />
                      <UploadSource label="Link" icon={LinkIcon} onClick={() => setMode('link')} />
                      {allowTakePhoto ? (
                        <UploadSource label="Camera" icon={Camera} onClick={() => void startCamera()} />
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-outline-gray-1">
                {files.map((item) => {
                  const Icon = ICONS[uploaderIcon(item.file.type ?? '')]
                  return (
                    <div key={item.key} className="flex items-center justify-between gap-2 py-3" data-upload-file={item.file.name}>
                      <div className="flex min-w-0 items-center gap-4">
                        <div
                          className={`flex size-11 shrink-0 items-center justify-center overflow-hidden rounded ${item.src ? '' : 'border border-outline-gray-2'}`}
                        >
                          {item.src ? (
                            <img className="size-full object-cover" src={item.src} alt={item.file.name} />
                          ) : (
                            <Icon className="size-4" />
                          )}
                        </div>
                        <div className="flex min-w-0 flex-col gap-1 text-sm text-ink-gray-5">
                          <div className="truncate text-base text-ink-gray-8">{item.file.name}</div>
                          <div className="mb-1">{convertSize(item.file.size)}</div>
                          <label className="flex items-center gap-2 text-sm text-ink-gray-5">
                            <Checkbox
                              checked={item.private}
                              onCheckedChange={(checked) => update(item.key, { private: checked === true })}
                              data-testid="upload-private"
                            />
                            Private
                          </label>
                          {item.errorMessage ? (
                            <div className="mt-2" data-testid="upload-error">
                              <ErrorMessage message={item.errorMessage} />
                            </div>
                          ) : null}
                        </div>
                      </div>
                      <div>
                        {item.uploading || item.done ? (
                          <div className="flex w-24 flex-col gap-1" data-testid="upload-progress">
                            {item.uploading ? (
                              <span className="self-end text-base font-medium text-ink-gray-4">
                                {uploadPercent(item.uploaded, item.total)}%
                              </span>
                            ) : null}
                            <div className="h-1.5 overflow-hidden rounded-full bg-surface-gray-3">
                              <div
                                className="h-full bg-ink-gray-8 transition-[width]"
                                style={{ width: `${uploadPercent(item.uploaded, item.total)}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Remove"
                            onClick={() => removeFiles((other) => other.key !== item.key)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        <div className="mt-5 flex justify-between">
          <div className="flex gap-2">
            {files.length ? (
              <Button variant="subtle" disabled={started} onClick={() => removeFiles(() => false)}>
                Remove All
              </Button>
            ) : null}
            {mode !== 'files' ? (
              <Button
                onClick={() => {
                  setMode('files')
                  setWebLink('')
                  setLinkError('')
                  setCameraImage(null)
                }}
              >
                <ArrowLeft className="h-4 w-4" />
                Back to File Upload
              </Button>
            ) : null}
            {mode === 'camera' && !cameraImage ? <Button onClick={switchCamera}>Switch Camera</Button> : null}
            {cameraImage ? <Button onClick={() => setCameraImage(null)}>Retake</Button> : null}
          </div>
          <div className="flex gap-2">
            {isAllPrivate && files.length ? (
              <Button
                variant="subtle"
                disabled={started}
                onClick={() => setFiles((current) => current.map((item) => ({ ...item, private: false })))}
              >
                Set all as public
              </Button>
            ) : files.length ? (
              <Button
                variant="subtle"
                disabled={started}
                onClick={() => setFiles((current) => current.map((item) => ({ ...item, private: true })))}
              >
                Set all as private
              </Button>
            ) : null}
            {mode !== 'camera' ? (
              <Button
                variant="solid"
                loading={started}
                disabled={disableAttach}
                onClick={() => void attachFiles()}
                data-testid="uploader-attach"
              >
                Attach
              </Button>
            ) : cameraImage ? (
              <Button variant="solid" onClick={() => void uploadViaCamera()}>
                Upload
              </Button>
            ) : (
              <Button variant="solid" onClick={captureImage}>
                Capture
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function UploadSource({ label, icon: Icon, onClick }: { label: string; icon: typeof Monitor; onClick: () => void }) {
  return (
    <div>
      <Button size="lg" className="w-10 px-0" aria-label={label} onClick={onClick} data-testid={`uploader-${label.toLowerCase()}`}>
        <Icon className="h-4 w-4" />
      </Button>
      <div className="mt-1">{label}</div>
    </div>
  )
}
