// The key figures of a list page, shown on the same row as its tabs (they replace the old stat cards).
// Each figure is a small label over a bold value, split by thin vertical lines. Money gets a tiny "TZS".
// A figure's tone colours its value: bad (rejected, overdue...) light red, good (approved, collected...) green,
// pending (waiting, in review...) amber. The colour shows even at zero; a figure with no tone stays grey.

export type TableTotal = {
  label: string
  /** a number of shillings (money: true), a plain count, or a short text such as "Balanced" */
  value: number | string
  /** shows the value as money: a tiny "TZS" before the full amount */
  money?: boolean
  /** what the figure means: bad = light red, good = green, pending = amber; none = plain grey */
  tone?: 'bad' | 'good' | 'pending'
}

const TONE_CLASS = { bad: 'text-red-500', good: 'text-green-600', pending: 'text-amber-500' } as const

const valueClass = (t: TableTotal) => (t.tone ? TONE_CLASS[t.tone] : 'text-gray-800')

export function TableTotals({ items }: { items: TableTotal[] }) {
  if (items.length === 0) return null
  return (
    // Every figure has a line on its left; the inner row is pulled left by that line plus its padding and the
    // outer box clips it, so whichever figure starts a row (also after wrapping) shows no line and no indent
    <div className="overflow-hidden">
      <div className="-ml-[17px] -mr-4 flex flex-wrap items-center gap-y-2">
        {items.map((t) => (
          <div key={t.label} className="whitespace-nowrap border-l border-gray-200 px-4 leading-tight">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className={`text-xl font-semibold ${valueClass(t)}`}>
              {t.money && <span className="mr-1 text-[10px] font-medium text-gray-400">TZS</span>}
              {typeof t.value === 'number'
                ? t.value.toLocaleString('en-US', { maximumFractionDigits: t.money ? 0 : 1 })
                : t.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
