import { useEditorState, type Editor } from '@tiptap/react'
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  PanelTop,
  SquareX,
  TableCellsMerge,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'

type Command = { label: string; icon: LucideIcon; run: (editor: Editor) => void; last?: boolean }

/** frappe-ui's `tableToolbar` (`molecules/editor/menu.ts`) without the cell colour; `last` ends a group. */
const COMMANDS: Command[] = [
  { label: 'Insert column left', icon: ArrowLeftToLine, run: (e) => e.chain().focus().addColumnBefore().run() },
  { label: 'Insert column right', icon: ArrowRightToLine, run: (e) => e.chain().focus().addColumnAfter().run() },
  { label: 'Delete column', icon: SquareX, run: (e) => e.chain().focus().deleteColumn().run(), last: true },
  { label: 'Insert row above', icon: ArrowUpToLine, run: (e) => e.chain().focus().addRowBefore().run() },
  { label: 'Insert row below', icon: ArrowDownToLine, run: (e) => e.chain().focus().addRowAfter().run() },
  { label: 'Delete row', icon: SquareX, run: (e) => e.chain().focus().deleteRow().run(), last: true },
  { label: 'Toggle header row', icon: PanelTop, run: (e) => e.chain().focus().toggleHeaderRow().run() },
  { label: 'Merge or split cells', icon: TableCellsMerge, run: (e) => e.chain().focus().mergeOrSplit().run(), last: true },
  { label: 'Delete table', icon: Trash2, run: (e) => e.chain().focus().deleteTable().run() },
]

const MERGE = 'Merge or split cells'

/** The row of table commands, while the cursor is in a table (`EditorTableMenu.vue`). */
export function TableToolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: instance }) => {
      if (instance.isDestroyed || !instance.isActive('table')) return null
      const can = instance.can()
      return { header: instance.isActive('tableHeader'), merge: can.mergeCells(), split: can.splitCell() }
    },
  })
  if (!state) return null
  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-outline-gray-1 px-1 py-1" data-testid="table-toolbar">
      {COMMANDS.map(({ label, icon: Icon, run, last }) => {
        const merging = label === MERGE
        const name = merging && state.merge ? 'Merge cells' : merging && state.split ? 'Split cell' : label
        return (
          <button
            key={label}
            type="button"
            title={name}
            aria-label={name}
            aria-pressed={label === 'Toggle header row' ? state.header : undefined}
            disabled={merging && !state.merge && !state.split}
            // The press would take the selected cells from the editor before the click is acted on.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => run(editor)}
            className={cn(
              'rounded p-1.5 text-ink-gray-6 hover:bg-surface-gray-2 disabled:opacity-40',
              last && 'mr-2',
              label === 'Toggle header row' && state.header && 'bg-surface-gray-3 text-ink-gray-9',
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        )
      })}
    </div>
  )
}
