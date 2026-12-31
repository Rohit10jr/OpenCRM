import { useEffect, useRef, useState } from 'react'
import { EditorContent, Extension, Node, mergeAttributes, useEditor, useEditorState, type Editor } from '@tiptap/react'
import { TableKit } from '@tiptap/extension-table'
import StarterKit from '@tiptap/starter-kit'
import { Bold, Italic, List, ListOrdered, Strikethrough, Table } from 'lucide-react'
import { toast } from 'sonner'
import { uploadErrorMessage } from '@/api/upload'
import { cn } from '@/lib/utils'
import { sanitizeRichText } from './richTextHtml'
import { matchMention, type MentionItem } from './mentions'
import { TableToolbar } from './TableToolbar'

/**
 * The TipTap editor itself, in its own module **so that TipTap is its own chunk**.
 *
 * TipTap and ProseMirror are about half the bundle. Every record screen imports the comment
 * box, so a plain import here would put the whole editor in the entry chunk and make it the
 * price of opening a deal. `RichText.tsx` loads this lazily; that file keeps the parts that
 * are cheap and always needed.
 *
 * Nothing but the editor belongs in here. `RichTextView` in particular must not — it is
 * needed to *render* a timeline that may contain no editor at all.
 */

/**
 * frappe-ui's mention node (`molecules/editor/extensions/mention`), written here on TipTap's
 * own `Node` because the package's mention extension is not a dependency of this app: an
 * inline atom stored as `<span class="mention" data-type="mention" data-id="<user>"
 * data-label="<name>">@<name></span>`, the markup the backend reads to notify the user
 * (`backend_v2/activities/comments.py`, `extract_mentions`).
 */
const Mention = Node.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  selectable: true,
  atom: true,
  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-id'),
        renderHTML: (attributes) => (attributes.id ? { 'data-id': attributes.id } : {}),
      },
      label: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-label'),
        renderHTML: (attributes) => (attributes.label ? { 'data-label': attributes.label } : {}),
      },
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-type="mention"]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { class: 'mention', 'data-type': 'mention' }),
      `@${HTMLAttributes['data-label'] || HTMLAttributes['data-id'] || ''}`,
    ]
  },
  renderText({ node }) {
    return `@${node.attrs.label || node.attrs.id || ''}`
  },
})

/**
 * A paragraph's `class`, kept (`EmailEditor.vue`'s `CustomParagraph`): a reply's quote follows an
 * empty `p.reply-to-content`, where the thread folds the quoted text away.
 */
const ParagraphClass = Extension.create({
  name: 'paragraphClass',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          class: {
            default: null,
            parseHTML: (element) => element.getAttribute('class'),
            renderHTML: (attributes) => (attributes.class ? { class: attributes.class } : {}),
          },
        },
      },
    ]
  },
})

/**
 * An image in the text (frappe-ui's `ImageExtension`, reduced to what is stored: `<img src alt>`),
 * for the editors that upload a pasted or dropped picture (`CommentBox.vue`, `EmailEditor.vue`).
 */
const Image = Node.create({
  name: 'image',
  group: 'inline',
  inline: true,
  draggable: true,
  atom: true,
  addAttributes() {
    return { src: { default: null }, alt: { default: null } }
  },
  parseHTML() {
    return [{ tag: 'img[src]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes)]
  },
})

/** The image files in a paste or a drop (`collectFiles`, with frappe-ui's image filter). */
function imageFiles(data: DataTransfer | null | undefined): File[] {
  return Array.from(data?.files ?? []).filter((file) => file.type.startsWith('image/'))
}

type Suggestion = { query: string; from: number; to: number; index: number }

export default function RichTextEditorImpl({
  value,
  placeholder,
  disabled,
  onChange,
  className,
  mentions,
  toolbarEnd,
  keepParagraphClass,
  focusKey,
  contentClassName,
  uploadImage,
  keepImages,
  tableControls,
}: {
  value: string
  placeholder?: string
  disabled?: boolean
  onChange: (html: string) => void
  className?: string
  /** Who `@` offers; no list, no mentions. */
  mentions?: MentionItem[]
  /** Controls drawn at the end of the toolbar (the comment box's attach button). */
  toolbarEnd?: React.ReactNode
  /** Keep a paragraph's `class` (the email composer's reply marker). */
  keepParagraphClass?: boolean
  /** Each new value puts the cursor at the start of the text. */
  focusKey?: number
  /** Classes on the editable area. */
  contentClassName?: string
  /** Uploads a pasted or dropped picture and answers its address; none, pictures are not taken. */
  uploadImage?: (file: File) => Promise<string>
  /** Keep pictures already in the text even when no upload is given. */
  keepImages?: boolean
  /** Offer to insert a table, and its commands while the cursor is in one. Every editor keeps tables. */
  tableControls?: boolean
}) {
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null)
  // The key handler is registered once with the editor; it reads the current state from here.
  const live = useRef<{ suggestion: Suggestion | null; options: MentionItem[]; pick: (item: MentionItem) => void }>({
    suggestion: null,
    options: [],
    pick: () => {},
  })

  // Read through a ref: the editor keeps the handlers it was made with, and the users arrive later.
  const mentionsRef = useRef(mentions)
  mentionsRef.current = mentions
  const uploadRef = useRef(uploadImage)
  uploadRef.current = uploadImage
  const editorRef = useRef<Editor | null>(null)

  /** Each picture uploaded, then put in the text where it was pasted or dropped. */
  const insertImages = (files: File[], at?: number) => {
    const upload = uploadRef.current
    if (!upload) return
    for (const file of files) {
      upload(file)
        .then((src) => {
          const instance = editorRef.current
          if (!src || !instance || instance.isDestroyed) return
          const node = { type: 'image', attrs: { src, alt: file.name } }
          if (at === undefined) instance.chain().focus().insertContent(node).run()
          else instance.chain().focus().insertContentAt(Math.min(at, instance.state.doc.content.size), node).run()
        })
        .catch((error) => toast.error(uploadErrorMessage(error)))
    }
  }

  const findSuggestion = (instance: Editor) => {
    if (!mentionsRef.current?.length) return setSuggestion(null)
    const { $from, empty } = instance.state.selection
    if (!empty) return setSuggestion(null)
    const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 60), $from.parentOffset, undefined, '￼')
    const query = matchMention(before)
    if (query === null) return setSuggestion(null)
    setSuggestion((current) => ({
      query,
      from: $from.pos - query.length - 1,
      to: $from.pos,
      index: current && current.query === query ? current.index : 0,
    }))
  }

  // What a caller hands over was stored by any user, or by the Vue app. What is typed here is not
  // changed: it comes back as `value` equal to the editor's own text.
  const entering = (html: string) => sanitizeRichText(html, { replyMarker: keepParagraphClass })

  const editor = useEditor({
    extensions: [
      StarterKit,
      TableKit,
      ...(mentions ? [Mention] : []),
      ...(keepParagraphClass ? [ParagraphClass] : []),
      ...(uploadImage || keepImages ? [Image] : []),
    ],
    content: entering(value),
    editable: !disabled,
    onUpdate: ({ editor: instance }) => {
      onChange(instance.getHTML())
      findSuggestion(instance)
    },
    onSelectionUpdate: ({ editor: instance }) => findSuggestion(instance),
    editorProps: {
      attributes: {
        class: cn(
          'prose prose-sm rich-text max-w-none min-h-24 px-2 py-1.5 focus:outline-none text-ink-gray-8',
          contentClassName,
        ),
      },
      handlePaste: (_view, event) => {
        if (!uploadRef.current) return false
        const files = imageFiles(event.clipboardData)
        if (!files.length) return false
        event.preventDefault()
        insertImages(files)
        return true
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved || !uploadRef.current) return false
        const files = imageFiles(event.dataTransfer)
        if (!files.length) return false
        event.preventDefault()
        insertImages(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos)
        return true
      },
      handleKeyDown: (_view, event) => {
        const { suggestion: open, options, pick } = live.current
        if (!open || !options.length) return false
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          const step = event.key === 'ArrowDown' ? 1 : -1
          setSuggestion({ ...open, index: (open.index + step + options.length) % options.length })
          return true
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          pick(options[open.index] ?? options[0])
          return true
        }
        if (event.key === 'Escape') {
          // Taken here: the Settings dialog closes on an Escape no field used.
          event.stopPropagation()
          setSuggestion(null)
          return true
        }
        return false
      },
    },
  })

  editorRef.current = editor
  // Read from the editor itself: a text set from outside (a template, a signature) draws nothing again here.
  const isEmpty = useEditorState({ editor, selector: ({ editor: instance }) => instance?.isEmpty ?? true })

  // The caller can reset the field — sending a comment clears it — and TipTap holds its own
  // document, so it has to be told. Guarded on inequality or every keystroke would reset
  // the selection to the end.
  // `useEditor` can hand back an instance it has already destroyed (seen in the browser script
  // with the email composer), and any use of one throws; it makes a new one on the next render.
  useEffect(() => {
    if (editor && !editor.isDestroyed && value !== editor.getHTML()) {
      editor.commands.setContent(entering(value), { emitUpdate: false })
    }
  }, [editor, value])

  // `editable` is read only when the editor is made; a form that turns read-only later (a
  // record's permissions answer arriving) has to tell it.
  useEffect(() => {
    if (editor && !editor.isDestroyed && editor.isEditable === Boolean(disabled)) editor.setEditable(!disabled, false)
  }, [editor, disabled])

  // Once per new key, not again when `useEditor` replaces its instance: that would take the
  // cursor from whatever field the user went on to.
  const focused = useRef(0)
  useEffect(() => {
    if (!editor || editor.isDestroyed || !focusKey || focused.current === focusKey) return
    focused.current = focusKey
    editor.commands.focus('start')
  }, [editor, focusKey])

  const options = suggestion
    ? (mentions ?? [])
        .filter((item) => `${item.label} ${item.value}`.toLowerCase().includes(suggestion.query.toLowerCase()))
        .slice(0, 10)
    : []
  const pick = (item: MentionItem) => {
    if (!editor || !suggestion) return
    editor
      .chain()
      .focus()
      .insertContentAt({ from: suggestion.from, to: suggestion.to }, [
        { type: 'mention', attrs: { id: item.value, label: item.label } },
        { type: 'text', text: ' ' },
      ])
      .run()
    setSuggestion(null)
  }
  live.current = { suggestion, options, pick }

  if (!editor || editor.isDestroyed) return null

  return (
    <div className={cn('relative rounded border border-outline-gray-2 bg-surface-white', className)}>
      {/* A read-only editor draws no toolbar: its commands would still change the text. */}
      {disabled ? null : (
        <div className="flex items-center gap-0.5 border-b border-outline-gray-1 px-1 py-1" data-testid="editor-toolbar">
          <ToolbarButton
            label="Bold"
            icon={Bold}
            active={editor.isActive('bold')}
            onClick={() => editor.chain().focus().toggleBold().run()}
          />
          <ToolbarButton
            label="Italic"
            icon={Italic}
            active={editor.isActive('italic')}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          />
          <ToolbarButton
            label="Strikethrough"
            icon={Strikethrough}
            active={editor.isActive('strike')}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          />
          <ToolbarButton
            label="Bullet list"
            icon={List}
            active={editor.isActive('bulletList')}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          />
          <ToolbarButton
            label="Numbered list"
            icon={ListOrdered}
            active={editor.isActive('orderedList')}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          />
          {tableControls ? (
            <ToolbarButton
              label="Table"
              icon={Table}
              active={false}
              onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
            />
          ) : null}
          {toolbarEnd}
        </div>
      )}
      {tableControls && !disabled ? <TableToolbar editor={editor} /> : null}

      {isEmpty && placeholder ? (
        <p className="pointer-events-none absolute px-2 py-1.5 text-base text-ink-gray-4">
          {placeholder}
        </p>
      ) : null}
      <EditorContent editor={editor} />
      {suggestion && options.length ? (
        <ul
          role="listbox"
          data-testid="mention-list"
          className="absolute bottom-full left-2 z-50 mb-1 max-h-60 w-64 overflow-y-auto rounded-lg border border-outline-gray-1 bg-surface-white p-1 shadow-lg"
        >
          {options.map((item, index) => (
            <li key={item.value}>
              <button
                type="button"
                role="option"
                aria-selected={index === suggestion.index}
                data-mention={item.value}
                onMouseDown={(event) => {
                  event.preventDefault()
                  pick(item)
                }}
                className={cn(
                  'flex w-full flex-col rounded px-2 py-1 text-left text-base text-ink-gray-8 hover:bg-surface-gray-2',
                  index === suggestion.index && 'bg-surface-gray-2',
                )}
              >
                <span className="truncate">{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function ToolbarButton({
  label,
  icon: Icon,
  active,
  onClick,
}: {
  label: string
  icon: typeof Bold
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'rounded p-1.5 text-ink-gray-6 hover:bg-surface-gray-2',
        active && 'bg-surface-gray-3 text-ink-gray-9',
      )}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  )
}
