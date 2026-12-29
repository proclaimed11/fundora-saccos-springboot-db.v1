/**
 * ==========================================================================================
 *  CUSTOM TABS: a segmented control above a table (e.g. "All ⑫ · Active ⑩"): a grey track, the selected tab raised
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. A page passes its tabs ({@link CustomTabItem}), the selected value and onChange. Icons are optional (none by
 *      default); a count is a small round pill: theme colour on the selected tab; on the others grey, or red when the
 *      tab sets alert (needs attention)
 *   2. {@link CustomTabs}: a light grey rounded track; the selected tab sits on a white pill with a soft shadow and dark
 *      text, the others plain grey text
 *   3. {@link useSlidingPill}: the white pill slides smoothly to the newly picked tab (and follows size changes); it
 *      stays still for people who ask their system for less motion
 *   4. On narrow screens the row scrolls sideways (mouse wheel too) instead of wrapping
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useLayoutEffect, useRef } from 'react'
import { AppIcon } from './appIcon'

// #region Tabs

/** One tab: its value, label, and an optional count or icon. */
export type CustomTabItem = {
  value: string
  label: string
  count?: number
  /** an icon before the label; none by default */
  icon?: string
  /** draws the count in red (e.g. requests waiting); a plain grey count otherwise */
  alert?: boolean
}

/** What a page passes to the tabs. */
type CustomTabsProps = {
  tabs: CustomTabItem[]
  value: string
  onChange: (value: string) => void
  ariaLabel?: string
  className?: string
  /** stretch the tabs to share the full width equally (e.g. inside a card) */
  fill?: boolean
}

/**
 * Moves the white pill under the selected tab: measures the tab and sets the pill's width and position directly (no
 * re-render). The first placement does not animate; every move after that slides. Re-measures when sizes change.
 */
function useSlidingPill(watch: string) {
  const listRef = useRef<HTMLDivElement>(null)
  const pillRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const list = listRef.current
    const pill = pillRef.current
    if (!list || !pill) return
    const place = () => {
      const active = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
      pill.style.opacity = active ? '1' : '0'
      if (!active) return
      pill.style.width = `${active.offsetWidth}px`
      pill.style.transform = `translateX(${active.offsetLeft}px)`
    }
    place()
    // turn the slide on only after the first placement, so the pill never flies in from the left on page load
    const frame = requestAnimationFrame(() => {
      pill.dataset.ready = 'true'
    })
    const sizes = new ResizeObserver(place)
    sizes.observe(list)
    list.querySelectorAll('[role="tab"]').forEach((tab) => sizes.observe(tab))
    return () => {
      cancelAnimationFrame(frame)
      sizes.disconnect()
    }
  }, [watch])

  return { listRef, pillRef }
}

/** The tab row. */
export function CustomTabs({
  tabs,
  value,
  onChange,
  ariaLabel = 'Tabs',
  className = 'px-3 pb-1 pt-3',
  fill = false,
}: CustomTabsProps) {
  // the pill moves when the selection or any tab's text (label, count) changes
  const { listRef, pillRef } = useSlidingPill(`${value}|${tabs.map((t) => `${t.value}:${t.label}:${t.count ?? ''}`).join(',')}`)

  return (
    <div
      className={`scrollbar-hidden max-w-full overflow-x-auto overscroll-x-contain ${className}`}
      onWheel={(event) => {
        const scroller = event.currentTarget
        const maxScroll = scroller.scrollWidth - scroller.clientWidth
        if (maxScroll <= 0) return

        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
        const nextScroll = Math.max(0, Math.min(maxScroll, scroller.scrollLeft + delta))
        if (nextScroll !== scroller.scrollLeft) {
          scroller.scrollLeft = nextScroll
          event.preventDefault()
        }
      }}
    >
      {/* the grey track holding the tabs */}
      <div
        ref={listRef}
        role="tablist"
        aria-label={ariaLabel}
        className={`relative flex min-w-full items-center gap-[3px] rounded-lg bg-gray-100 p-[3px] ${fill ? 'w-full' : 'w-max'}`}
      >
        {/* the white pill behind the selected tab: it glides between tabs (a soft ease-out, 300ms) */}
        <span
          ref={pillRef}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[3px] left-0 top-[3px] rounded-md bg-white opacity-0 shadow-sm data-[ready=true]:transition-[transform,width] data-[ready=true]:duration-300 data-[ready=true]:ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:!transition-none"
        />
        {tabs.map((tab) => {
          const selected = tab.value === value
          const countMatch = tab.count === undefined ? tab.label.match(/^(.*) \((\d+)\)$/) : null
          const label = countMatch?.[1] ?? tab.label
          const count = tab.count ?? (countMatch ? Number(countMatch[2]) : undefined)

          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onChange(tab.value)}
              // above the sliding pill; selected = dark text, the others = grey text that darkens on hover (colours fade)
              className={`relative z-[1] flex cursor-pointer ${fill ? 'min-w-0 flex-1' : 'w-max flex-none'} items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-[3px] text-center text-[12.5px] font-medium leading-tight transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                selected ? 'text-gray-900' : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              {tab.icon && <AppIcon name={tab.icon} size={14} strokeWidth={1.75} className="shrink-0" />}
              <span>{label}</span>
              {count !== undefined && (
                <span
                  // a small round pill: theme colour on the selected tab; on the others red when the tab needs
                  // attention, otherwise a quiet grey
                  className={`inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none transition-colors duration-200 ${
                    selected ? 'bg-brand text-white' : tab.alert ? 'bg-red-600 text-white' : 'bg-gray-200/80 text-gray-600'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// #endregion
