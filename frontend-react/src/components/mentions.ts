/** A user `@` offers: `value` is stored as the mention's `data-id`, `label` is shown. */
export type MentionItem = { value: string; label: string }

/**
 * The `@` query the text before the cursor ends with, or `null` when it does not end with one:
 * an `@` at the start or after a space or an opening bracket or quote (frappe-ui's mention
 * `allowedPrefixes`), followed by anything but a space.
 */
export function matchMention(before: string): string | null {
  const match = /(?:^|[\s([{"'“‘ ])@([^\s@]*)$/.exec(before)
  return match ? match[1] : null
}

/**
 * `CommentBox.vue`'s `users`: the enabled CRM users, by address, shown by their full name.
 */
export function mentionableUsers(
  users: { name: string; full_name?: string | null; enabled?: unknown }[],
): MentionItem[] {
  return users
    .filter((user) => user.enabled === undefined || Boolean(user.enabled))
    .map((user) => ({ value: user.name, label: user.full_name?.trim() || user.name }))
}
