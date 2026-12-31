/**
 * OpenCRM's logo: the mark, and its name as text in the page's font. The mark is the same
 * drawing as `public/opencrm-mark.svg` and `public/opencrm-logo.svg`; a new logo replaces
 * those two files and this path.
 */
export function OpenCrmLogo() {
  return (
    <span className="flex shrink-0 items-center gap-2" data-testid="opencrm-logo">
      <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0" aria-hidden="true">
        <path
          fill="#059669"
          fillRule="evenodd"
          d="M13.7 1.73A4.6 4.6 0 0 1 18.3 1.73L27.21 6.87A4.6 4.6 0 0 1 29.51 10.86L29.51 21.14A4.6 4.6 0 0 1 27.21 25.13L18.3 30.27A4.6 4.6 0 0 1 13.7 30.27L4.79 25.13A4.6 4.6 0 0 1 2.49 21.14L2.49 10.86A4.6 4.6 0 0 1 4.79 6.87ZM24.79 15.69A8.8 8.8 0 1 1 16.31 7.21A1.95 1.95 0 0 1 16.17 11.1A4.9 4.9 0 1 0 20.9 15.83A1.95 1.95 0 0 1 24.79 15.69Z"
        />
      </svg>
      <span className="text-lg font-bold leading-7 tracking-tight text-ink-gray-8 sm:text-xl sm:leading-7">OpenCRM</span>
    </span>
  )
}
