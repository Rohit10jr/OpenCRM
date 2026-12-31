import DOMPurify from 'dompurify'

/**
 * What stored rich text (a comment, a note, a task's description, a template) may draw inside
 * the app's own page, in the read-only view and in the editors alike.
 *
 * `backend_v2` stores this HTML as it is sent, so what is kept is a list of what may pass, not
 * of what may not: the text structure the app's editors make (React's TipTap, and the Vue app's,
 * which adds tables and sized images), and per element only the attributes that structure needs.
 * Nothing kept can carry a style, a class of the app's, an id, a form or a request to another
 * host. An email body is a different case, framed in a document of its own (`emailHtml.ts`).
 */

/** Per allowed element, the attributes it keeps. `div` is not the editors', but joins lines if dropped. */
export const RICH_TEXT_TAGS: Record<string, readonly string[]> = {
  p: [],
  br: [],
  hr: [],
  div: [],
  h1: [],
  h2: [],
  h3: [],
  h4: [],
  h5: [],
  h6: [],
  b: [],
  strong: [],
  i: [],
  em: [],
  u: [],
  s: [],
  strike: [],
  del: [],
  code: [],
  pre: [],
  blockquote: [],
  ul: [],
  ol: ['start'],
  li: [],
  a: ['href', 'title'],
  img: ['src', 'alt', 'title', 'width', 'height'],
  table: [],
  colgroup: ['span'],
  col: ['span'],
  thead: [],
  tbody: [],
  tfoot: [],
  tr: [],
  th: ['colspan', 'rowspan'],
  td: ['colspan', 'rowspan'],
  // Kept only on a mention: see `keptAttribute`.
  span: ['class', 'data-type', 'data-id', 'data-label'],
}

export const RICH_TEXT_CONFIG = {
  ALLOWED_TAGS: Object.keys(RICH_TEXT_TAGS),
  ALLOWED_ATTR: [...new Set(Object.values(RICH_TEXT_TAGS).flat())],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  // Not addresses: without this a mention labelled "Sales: Ada" loses its label to the URL check.
  ADD_URI_SAFE_ATTR: ['data-type', 'data-id', 'data-label'],
}

const LINK_PROTOCOLS = ['http:', 'https:', 'mailto:', 'tel:']

/** Whether a link's address is one a click may open: web, mail, phone, or a path in the app. */
export function isAllowedLink(href: string): boolean {
  const address = href.trim()
  if (!/^(\/|[a-z][a-z0-9+.-]*:)/i.test(address)) return false
  try {
    return LINK_PROTOCOLS.includes(new URL(address, 'https://app.invalid').protocol)
  } catch {
    return false
  }
}

/**
 * Whether an image may load: a file this app serves, by its path or by its whole address on
 * `origin` (Vue's editor stores the whole address of an image copied within it), or one written
 * into the text itself (what an editor stores for an image pasted inside other HTML). Any other
 * address would tell another host who opened the record and when.
 */
export function isAllowedImage(src: string, origin: string): boolean {
  const address = src.trim()
  if (/^data:image\//i.test(address)) return true
  if (!/^(\/|https?:)/i.test(address)) return false
  try {
    const url = new URL(address, origin)
    return url.origin === origin && /^\/(private\/)?files\/./.test(url.pathname)
  } catch {
    return false
  }
}

/** The class of the empty paragraph before a reply's quote, where the thread folds it (`emailHtml.ts`). */
const REPLY_MARKER = 'reply-to-content'

const SPANS = ['colspan', 'rowspan', 'span']

/** How many columns or rows a cell covers, or null. The editor makes a column for each, so an email's number is bounded. */
function keptSpan(value: string): string | null {
  const count = /^\s*\d{1,4}\s*$/.test(value) ? Number(value) : 0
  return count >= 1 && count <= 1000 ? String(count) : null
}

/** The value an attribute is drawn with, or null when it is dropped. */
export function keptAttribute(
  tag: string,
  name: string,
  value: string,
  { mention, origin, replyMarker }: { mention: boolean; origin: string; replyMarker?: boolean },
): string | null {
  if (replyMarker && tag === 'p' && name === 'class') return value.split(/\s+/).includes(REPLY_MARKER) ? REPLY_MARKER : null
  if (!RICH_TEXT_TAGS[tag]?.includes(name)) return null
  if (tag === 'span') return mention ? (name === 'class' ? 'mention' : value) : null
  if (SPANS.includes(name)) return keptSpan(value)
  if (name === 'href') return isAllowedLink(value) ? value : null
  if (name === 'src') return isAllowedImage(value, origin) ? value : null
  return value
}

let purifier: ReturnType<typeof DOMPurify> | null = null
let keepReplyMarker = false

function richTextPurifier() {
  if (purifier) return purifier
  purifier = DOMPurify(window)
  purifier.addHook('afterSanitizeAttributes', (node) => {
    if (!(node instanceof Element)) return
    const tag = node.nodeName.toLowerCase()
    const context = { mention: node.getAttribute('data-type') === 'mention', origin: window.location.origin, replyMarker: keepReplyMarker }
    for (const { name, value } of Array.from(node.attributes)) {
      const kept = keptAttribute(tag, name, value, context)
      if (kept === null) node.removeAttribute(name)
      else if (kept !== value) node.setAttribute(name, kept)
    }
    if (tag === 'img' && !node.hasAttribute('src')) node.remove()
    if (tag === 'a' && node.hasAttribute('href')) {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
  })
  return purifier
}

/**
 * Stored rich text as it may be drawn, and as it may enter an editor: run on every render, and on
 * every text put into the editor (`RichTextEditorImpl`). `replyMarker`, for the email composer
 * alone, also keeps the class that marks where a reply's quote begins.
 */
export function sanitizeRichText(html: unknown, { replyMarker = false }: { replyMarker?: boolean } = {}): string {
  if (typeof html !== 'string' || !html) return ''
  keepReplyMarker = replyMarker
  return richTextPurifier().sanitize(html, RICH_TEXT_CONFIG)
}
