import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Heart } from 'lucide-react'
import { toast } from 'sonner'
import { call, errorMessage } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { Button } from '@/components/ui/button'
import { parseAssignees } from '@/lib/format'
import { cn } from '@/lib/utils'

/**
 * Like a record.
 *
 * `_liked_by` is a denormalised cache written with a bare `update()` so a like does **not**
 * bump `modified` (`client.py:290`) — otherwise liking something would reorder every list
 * sorted by last-modified, which is the default sort. So this invalidates the document but
 * deliberately does not invalidate the lists: nothing about their order changed.
 */
export function LikeButton({
  doctype,
  name,
  likedBy,
  currentUser,
}: {
  doctype: string
  name: string
  likedBy: unknown
  currentUser: string | null
}) {
  const queryClient = useQueryClient()
  const likers = parseAssignees(likedBy)
  const liked = Boolean(currentUser && likers.includes(currentUser))

  const toggle = useMutation({
    mutationFn: () =>
      call('frappe.desk.like.toggle_like', { doctype, name, add: liked ? 'No' : 'Yes' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.doc.one(doctype, name) }),
    onError: (error) => toast.error(errorMessage(error, 'Could not update')),
  })

  return (
    <Button
      variant="ghost"
      size="icon"
      title={liked ? 'Unlike' : 'Like'}
      aria-label={liked ? 'Unlike' : 'Like'}
      aria-pressed={liked}
      onClick={() => toggle.mutate()}
    >
      <Heart className={cn('h-4 w-4', liked && 'fill-red-500 text-red-500')} />
    </Button>
  )
}
