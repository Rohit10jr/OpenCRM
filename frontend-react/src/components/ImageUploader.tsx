import { useRef, useState } from 'react'
import { CloudUpload, ImageUp } from 'lucide-react'
import { toast } from 'sonner'
import { uploadErrorMessage, uploadFile } from '@/api/upload'
import { Button } from '@/components/ui/button'

/**
 * `Controls/ImageUploader.vue`: Upload (Change once there is an image, "Uploading n%" while it
 * goes) and Remove. It is frappe-ui's `FileUploader` with no record, so the file is private and
 * attached to nothing (`files/upload/`), and only the types given are offered.
 *
 * A refused upload shows the backend's sentence; Vue's uploader drops it.
 */
export function ImageUploader({
  imageUrl,
  imageType = 'image/*',
  onUpload,
  onRemove,
  testId,
}: {
  imageUrl?: string
  imageType?: string
  onUpload: (fileUrl: string) => void
  onRemove: () => void
  testId?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<number | null>(null)

  async function upload(file: File) {
    setProgress(0)
    try {
      const uploaded = await uploadFile(file, {
        isPrivate: true,
        onProgress: (done, total) => setProgress(total ? Math.floor((done / total) * 100) : 0),
      })
      onUpload(uploaded.file_url)
    } catch (error) {
      toast.error(uploadErrorMessage(error))
    } finally {
      setProgress(null)
      if (input.current) input.current.value = ''
    }
  }

  const uploading = progress !== null
  return (
    <div className="flex items-end gap-1" data-testid={testId}>
      <input
        ref={input}
        type="file"
        accept={imageType}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void upload(file)
        }}
      />
      <Button disabled={uploading} onClick={() => input.current?.click()}>
        {uploading ? <CloudUpload className="h-4 w-4" /> : <ImageUp className="h-4 w-4" />}
        {uploading ? `Uploading ${progress}%` : imageUrl ? 'Change' : 'Upload'}
      </Button>
      {imageUrl ? <Button onClick={onRemove}>Remove</Button> : null}
    </div>
  )
}
