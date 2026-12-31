import DOMPurify from 'dompurify'

/**
 * An email's body as the thread shows it (`Activities/EmailContent.vue`).
 *
 * The body is HTML that may have come from outside the organisation, so it is treated as
 * hostile. Vue writes it unsanitised into an iframe's `srcdoc` with no `sandbox`, where it
 * runs with the app's origin. Here it is made inert three times over:
 *
 * 1. **Sanitised** on every render by a DOMPurify instance of its own (so its hooks touch no
 *    other render): no script, no event handler, no `javascript:` address, no form or form
 *    control, no frame, object, embed, `base`, `link` or `meta`.
 * 2. **Framed with a sandbox that does not allow scripts** (`EMAIL_SANDBOX`), so nothing in
 *    the frame runs even if something got past the sanitiser.
 * 3. **Under a Content-Security-Policy** in the frame's own document (`EMAIL_CSP`) that
 *    allows no script and no remote stylesheet; images load, as they do in Vue.
 *
 * Links open in a new tab with no opener and no referrer: a link that navigated the frame
 * would show the target page inside the thread.
 */

export const EMAIL_SANDBOX = 'allow-same-origin allow-popups allow-popups-to-escape-sandbox'

export const EMAIL_CSP =
  "default-src 'none'; img-src * data: blob:; media-src * data: blob:; style-src 'unsafe-inline'; font-src data:"

const FORBID_TAGS = [
  'form',
  'input',
  'button',
  'select',
  'option',
  'textarea',
  'base',
  'link',
  'meta',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'portal',
]
// `xlink:href` is SVG 1.1's link address: the hook below opens links in a new tab by their
// `href`, so an SVG `<a xlink:href>` would navigate the frame itself. SVG 2's `href` stays.
const FORBID_ATTR = ['action', 'formaction', 'ping', 'target', 'xlink:href']

let purifier: ReturnType<typeof DOMPurify> | null = null

function emailPurifier() {
  if (purifier) return purifier
  purifier = DOMPurify(window)
  purifier.addHook('afterSanitizeAttributes', (node) => {
    if (node instanceof Element && node.hasAttribute('href')) {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
  })
  return purifier
}

/** The email body without anything that could run or reach out except images. */
export function sanitizeEmailHtml(html: unknown): string {
  if (typeof html !== 'string' || !html) return ''
  return emailPurifier().sanitize(html, {
    FORBID_TAGS,
    FORBID_ATTR,
    // A `<style>` at the start of an email would otherwise be parsed into the head and lost.
    FORCE_BODY: true,
  })
}

/**
 * `EmailContent.vue`'s quoted-reply folding: a Gmail quote (`div.gmail_quote`), what follows
 * Outlook's `div#appendonsend`, and what follows this app's own `p.reply-to-content` go behind
 * a "..." toggle (a label and a checkbox, CSS only: the frame runs no script). Each marker is
 * folded once; Vue's recursion never ends on a marker with nothing after it.
 */
export function foldQuotedReplies(safeHtml: string): string {
  const doc = new DOMParser().parseFromString(safeHtml, 'text/html')
  const folds: [string, boolean][] = [
    ['div.gmail_quote', true],
    ['div#appendonsend', false],
    ['p.reply-to-content', false],
  ]
  const found = folds.find(([selector]) => doc.querySelector(selector))
  if (!found) return safeHtml
  const [selector, gmail] = found
  for (const marker of Array.from(doc.querySelectorAll(selector))) fold(doc, marker, gmail)
  return doc.body.innerHTML
}

function fold(doc: Document, marker: Element, gmail: boolean) {
  const parent = marker.parentElement
  if (!parent) return
  const id = `fold-${Math.random().toString(36).slice(2, 7)}`
  const wrapper = doc.createElement('div')
  wrapper.classList.add('replied-content')
  const label = doc.createElement('label')
  label.classList.add('collapse')
  label.setAttribute('for', id)
  label.textContent = '...'
  const toggle = doc.createElement('input')
  toggle.id = id
  toggle.className = 'replyCollapser'
  toggle.type = 'checkbox'
  wrapper.append(label, toggle)

  if (gmail) {
    const before = marker.previousElementSibling
    if (before?.tagName === 'BR') before.remove()
    const quote = marker.cloneNode(true) as Element
    quote.classList.remove('gmail_quote')
    wrapper.appendChild(quote)
  } else {
    const siblings = Array.from(parent.children)
    const following = siblings.slice(siblings.indexOf(marker) + 1)
    if (!following.length) return
    const folded = doc.createElement('div')
    folded.append(...following)
    wrapper.appendChild(folded)
  }
  parent.replaceChild(wrapper, marker)
}

/** The email as the frame's whole document: its policy, its styles and the body. */
export function emailDocument(body: string): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${EMAIL_CSP}">
<style>${EMAIL_CSS}</style>
</head>
<body><div class="email-content">${body}</div></body>
</html>`
}

/** Everything the thread does to a body before it is framed: sanitised, then folded. */
export function emailFrameDocument(html: unknown): string {
  return emailDocument(foldQuotedReplies(sanitizeEmailHtml(html)))
}

/**
 * A cell of a table of data: one the editor wrote, told by the markup TipTap gives it, or one with no
 * attributes, as a template's is once sanitised. Any other table in an email is most often its
 * layout, and drawing lines around that would spoil it.
 */
const LAYOUT = '[style], [class], [width], [border], [cellpadding], [cellspacing], [role], [align], [bgcolor]'
const DATA_CELL = `table:is(:not(${LAYOUT}), :has(> colgroup > col[style])) > :is(thead, tbody, tfoot) > tr > :is(td, th)`

// Vue frames the app's whole stylesheet; this is the part of it an email's text uses, and the
// fold's rules from `EmailContent.vue`.
const EMAIL_CSS = `
html, body { margin: 0; padding: 0; background: transparent; }
body {
  font-family: 'Inter var', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 14px; line-height: 1.6; color: #383838; -webkit-font-smoothing: antialiased;
}
.email-content { word-break: break-word; }
.email-content p { margin: 0 0 0.75em; }
.email-content a { color: #171717; text-decoration: underline; }
.email-content img { max-width: 100%; height: auto; border: 0; margin: 0; }
.email-content blockquote { margin: 0.5em 0; padding-left: 1em; border-left: 2px solid #e2e2e2; color: #525252; }
.email-content pre { white-space: pre-wrap; }
.email-content table { table-layout: auto; border-collapse: collapse; }
.email-content td { padding: 0; vertical-align: revert; }
.email-content ${DATA_CELL} { border: 1px solid #e2e2e2; padding: 8px; text-align: left; vertical-align: top; }
.email-content ${DATA_CELL} > p { margin: 0; }
.email-content ${DATA_CELL}:is(th) { background: #f3f3f3; }
.replied-content .collapse {
  margin: 10px 0; cursor: pointer; display: flex; font-size: larger; font-weight: 700;
  height: 12px; line-height: 0.1; background: #ededed; width: 23px; justify-content: center;
  border-radius: 5px;
}
.replied-content .collapse:hover { background: #e2e2e2; }
.replied-content .collapse + input { display: none; }
.replied-content .collapse + input + div { display: none; }
.replied-content .collapse + input:checked + div { display: block; }
`
