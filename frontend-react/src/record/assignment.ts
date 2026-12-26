/**
 * What `AssignTo.vue`'s `saveAssignees` does to a lead's or deal's owner once the assignees
 * have changed: when the owner was removed, the next assignee becomes the owner (or nobody),
 * saved, with a message; when there was no owner and someone was added, a message that the
 * owner is now that person (Vue only sets it on screen; the server has already made the new
 * assignee the owner, `backend_v2/sales/signals.py`).
 */
export function ownerAfterAssignment({
  ownerField,
  owner,
  removed,
  assignees,
  nameOf,
}: {
  ownerField: string
  owner: string | null | undefined
  removed: string[]
  /** Everyone assigned once the change is made, in the dialog's order. */
  assignees: string[]
  nameOf: (user: string) => string
}): { save?: string; message?: string } {
  const next = assignees.find((name) => name !== owner)
  const word = ownerField.replace('_', ' ')
  if (owner && removed.includes(owner)) {
    return {
      save: next ?? '',
      message: next
        ? `Since you removed ${word} from the assignee, the ${word} has been changed to the next available assignee ${nameOf(next)}.`
        : `Since you removed ${word} from the assignee, the ${word} has also been removed.`,
    }
  }
  if (!owner && next) {
    return { message: `Since you added a new assignee, the ${word} has been set to ${nameOf(next)}.` }
  }
  return {}
}

/** Who was added and who removed between two lists of assignees (`updateAssignees`). */
export function assignmentDiff(before: string[], after: string[]) {
  return {
    added: after.filter((name) => !before.includes(name)),
    removed: before.filter((name) => !after.includes(name)),
  }
}
