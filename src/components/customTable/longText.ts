/**
 * ==========================================================================================
 *  LONG TEXT: which table columns hold long text, and how wide they get before wrapping
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link LONG_TEXT_COLUMNS}: columns named details, description, message, reason or notes hold long text
 *   2. {@link LONG_TEXT_CLASS}: their text is about 12 words wide, then wraps to the next line; customTable.tsx uses it
 *      for those columns, and pages with their own cell (e.g. Requests) use it too
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

// #region Long text

/** Columns whose text is long: they wrap after about 12 words instead of staying on one line. */
export const LONG_TEXT_COLUMNS = new Set(['details', 'description', 'message', 'reason', 'notes', 'note'])

/** The width of about 12 words; longer text wraps to the next line (the rule lives in src/index.css). */
export const LONG_TEXT_CLASS = 'long-text-cell'

// #endregion
