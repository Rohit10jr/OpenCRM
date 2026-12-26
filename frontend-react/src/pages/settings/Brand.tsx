import { Image as ImageIcon } from 'lucide-react'
import { ImageUploader } from '@/components/ImageUploader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SettingsPage } from './SettingsLayout'
import { useCrmSettingsForm } from './useCrmSettingsForm'

/**
 * `BrandSettings.vue`: the brand name, logo and favicon, each image with its preview, Upload or
 * Change, and Remove; saved by Update. The sidebar's brand reads the same query, so it shows
 * the change once it is saved, as Vue's `setupBrand`.
 */
export function BrandSettingsPage() {
  const form = useCrmSettingsForm()
  const doc = form.draft

  return (
    <SettingsPage
      title="Brand Settings"
      description="Configure your brand name, logo and favicon"
      actions={
        form.isDirty ? (
          <Button variant="solid" loading={form.save.isPending} onClick={() => form.save.mutate(form.changes)}>
            Update
          </Button>
        ) : null
      }
    >
      {!doc ? (
        <p className="px-2 text-base text-ink-gray-4">{form.loadError || 'Loading…'}</p>
      ) : (
        <div className="flex flex-col gap-4 p-2" data-testid="brand-settings">
          <div className="flex flex-wrap items-center justify-between gap-4 sm:gap-8">
            <div className="flex flex-col">
              <div className="text-base font-medium text-ink-gray-7">Brand Name</div>
              <div className="text-sm text-ink-gray-5">Set the name of your brand. Appears in the left sidebar.</div>
            </div>
            <Input
              aria-label="Brand Name"
              className="h-9 w-56"
              placeholder="Enter Brand Name"
              value={doc.brand_name ?? ''}
              onChange={(event) => form.change({ brand_name: event.target.value })}
            />
          </div>
          <div className="h-px border-t border-outline-gray-1" />
          <ImageRow
            label="Brand Logo"
            alt="Logo"
            description="Appears in the left sidebar. Recommended size is 32x32 px in PNG or SVG"
            url={doc.brand_logo}
            testId="brand-logo"
            onChange={(url) => form.change({ brand_logo: url })}
          />
          <ImageRow
            label="Favicon"
            alt="Favicon"
            description="Appears next to the title in your browser tab. Recommended size is 32x32 px in PNG or ICO"
            url={doc.favicon}
            testId="brand-favicon"
            onChange={(url) => form.change({ favicon: url })}
          />
        </div>
      )}
    </SettingsPage>
  )
}

function ImageRow({
  label,
  alt,
  description,
  url,
  testId,
  onChange,
}: {
  label: string
  alt: string
  description: string
  url?: string
  testId: string
  onChange: (url: string) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-5" data-testid={testId}>
      <div className="flex size-20 shrink-0 items-center justify-center rounded border border-outline-gray-1">
        {url ? (
          <img src={url} alt={alt} className="size-8 rounded" data-testid={`${testId}-preview`} />
        ) : (
          <ImageIcon className="size-5 text-ink-gray-4" />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-base font-medium">{label}</span>
        <span className="text-base text-ink-gray-6">{description}</span>
      </div>
      {/* `image_type="image/ico"`, as both of Vue's uploaders here are given. */}
      <ImageUploader imageType="image/ico" imageUrl={url} onUpload={onChange} onRemove={() => onChange('')} />
    </div>
  )
}
