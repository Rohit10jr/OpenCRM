import { cn } from '@/lib/utils'

/** `components/Icons/CRMLogo.vue`, the mark shown when no brand logo is set. */
export function CRMLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 300 300"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('shrink-0', className)}
      aria-hidden="true"
    >
      <path
        d="M214.286 0H85.7143C38.3756 0 0 38.3756 0 85.7143V214.286C0 261.624 38.3756 300 85.7143 300H214.286C261.624 300 300 261.624 300 214.286V85.7143C300 38.3756 261.624 0 214.286 0Z"
        fill="#EF0BF5"
      />
      <path
        d="M64.2141 90.301V111.862H214.339V140.214L160.187 193.146V208.993L139.705 208.885V193.146L85.6605 140.214H64.2141V149.269L118.259 202.202V230.23L181.634 230.769V202.202L235.786 149.269V90.301H64.2141Z"
        fill="white"
      />
    </svg>
  )
}

/**
 * `components/BrandLogo.vue`: the brand logo from `FCRM Settings`, or the CRM mark. The logo
 * is a stored file URL (`/files/...` or `/private/files/...`), fetched by the browser; a private
 * one goes with the file cookie (`src/auth/tokens.ts`).
 */
export function BrandLogo({ logo, className }: { logo?: string; className?: string }) {
  if (logo) {
    return (
      <div className={className}>
        <img src={logo} alt="" className="h-full w-full object-cover" />
      </div>
    )
  }
  return <CRMLogo className="size-8 rounded" />
}
