import { useState } from 'react'
import { Mail, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LeadCreateModal } from '@/record/LeadCreateModal'

/**
 * `pages/Welcome.vue` at `/welcome`, which nothing in the app links to: a fixed greeting, two
 * cards whose buttons do nothing in Vue (no handler), and "Or create leads manually", which
 * opens Create Lead. The checklist itself is the getting-started panel (`src/onboarding/`).
 */
export function WelcomePage() {
  const [creating, setCreating] = useState(false)
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5" data-testid="welcome-page">
      <div className="mb-3 text-3xl font-semibold text-ink-gray-8">
        Welcome John Doe, lets add your first lead
      </div>
      <div className="flex gap-3">
        <Card
          icon={
            <div className="flex -space-x-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-full bg-surface-gray-3 p-2.5 ring-2 ring-surface-white">
                  <UserRound className="h-4 w-4 text-ink-gray-5" />
                </div>
              ))}
            </div>
          }
          text="Start with sample 10 leads"
          button="Add Sample Data"
        />
        <Card
          icon={
            <div className="grid size-10 place-items-center rounded-full bg-surface-white">
              <Mail className="h-5 w-5 text-ink-gray-7" />
            </div>
          }
          text="Sync your Contacts, Email and Calendars"
          button="Connect your Email"
        />
      </div>
      <Button variant="ghost" onClick={() => setCreating(true)}>
        Or create leads manually
      </Button>
      <LeadCreateModal open={creating} onOpenChange={setCreating} />
    </div>
  )
}

function Card({ icon, text, button }: { icon: React.ReactNode; text: string; button: string }) {
  return (
    <div className="flex size-56 flex-col items-center justify-between space-y-2 rounded-xl bg-surface-gray-1 px-6 pb-7 pt-[52px]">
      <div className="flex flex-col items-center gap-2.5">
        {icon}
        <div className="text-center text-base text-ink-gray-8">{text}</div>
      </div>
      <Button variant="outline">{button}</Button>
    </div>
  )
}
