# Table rules

Rules for every table built with `CustomTable` ([src/components/customTable/customTable.tsx](src/components/customTable/customTable.tsx)).
Follow them when you add a table or change one.

## 1. One value per cell

- A cell shows one fact. Do not stack a second line under a value (no "name + number", no "amount + tenure").
- If a cell needs a second fact, give that fact its own column.
- **Exception: progress bars.** A bar may carry a small caption under it, because the caption describes the bar.
  - Examples: Approvals → **Level**, Contracts → **Progress**, Loans → **Repaid**.
  - Caption style: `mt-1 text-[11px] text-gray-500`, which draws at 12.5px inside tables.
  - Bar width: `w-28`.

## 2. Most important columns first

Order the columns so the key facts are in view without scrolling sideways:

1. The record's number (Loan No., Application No., Contract No., Applicant No.)
2. The person (Applicant, Borrower)
3. Status, and its progress bar if there is one
4. Money and arrears (Amount, Outstanding, Overdue)
5. The other details (tenure, rate, method, dates, references)
6. **Actions** last. It stays pinned to the right edge.

## 3. Never squeeze, scroll instead

- Every column takes the width its content needs. A table wider than its card scrolls sideways.
  - This comes from `.custom-table table { width: max-content; min-width: 100% }` in [src/index.css](src/index.css).
- Cells and headers stay on one line. Badges are never cut to "…".
- Nothing inside a cell is cut short: `truncate` and `max-w-*` inside table cells are cancelled in `src/index.css`, so the column grows instead.
- Do not give columns a fixed narrow `width`. A fixed width cut the **Actions** header to "Acti…". Leave `width` out.
- Never shrink text or padding to make a table fit.

## 4. Text size

- Cell text is one fixed size for every table: `TABLE_TEXT` in `customTable.tsx` (currently **14px**).
- The `text-sm` override in `src/index.css` must hold the same value. Change both together.
- Do not set a font size on a single table.
- Use pixel sizes, not Mantine's `size` prop, for cell text.
  - The root font is 15.1px, so a Mantine size of "15.5px" really draws at about 14.6px.
  - Plain cells use `style={{ fontSize: s.text }}` for this reason.
- Small captions use `text-[11px]` (12.5px in tables).

**Current sizes inside tables:**

| What | Class / setting | Size |
|---|---|---|
| Cell text (plain cells and `text-sm` values) | `TABLE_TEXT` + `text-sm` override | **14px** |
| Header labels (`md` tables) | `head` in `SIZES` | 14px |
| Smaller secondary text | `text-xs` | 13.5px |
| Captions under bars | `text-[11px]` | 12.5px |
| Tiny text | `text-[10px]` | 11.5px |

## 5. Plain values vs. rendered cells

- **Plain value:** give the column only `exportValue` and no `render`. The table shows the text in the standard cell style.
  - Example: `exportValue: (r) => formatTzs(r.amount)`.
- **Use `render` only for:** badges, progress bars, and coloured text such as late or overdue values.
  - Coloured text uses `<Text size="sm" ...>`, which `src/index.css` sets to the table size.
- Every column needs its own unique `accessor`.
  - A column built from other data borrows an unused field as its accessor and sets `sortable: false`.
  - Add a comment saying so.

## 6. Badges

- Status badges: `variant="light" radius="sm" size="sm"`.
- Interest method: **Flat** in blue, **Reducing balance** in violet. It is the same on every loan table.
- Outline badges (like "New" / "Returning") keep their outline. No extra border is added to light or filled badges.

## 7. Colours for late values

- **Late waits** (Waiting, Timeline): `orange.7` and medium weight.
- **Overdue days** (Loans): `red.6` and medium weight. Show the number of days only, with no icon.

## 8. Spacing and toolbar

- Side padding in cells is set by `px` in `SIZES` (`lg` for the usual `md` size), so columns have room.
- Row height comes from the `padding-top` / `padding-bottom` rule on `.custom-table` cells in `src/index.css`.
- The **Export** button is the compact size (`compact-sm`, 14px / 12px icons).
- Keep a title line above a table only when it adds something the table does not already show. The row count is already under the table.
