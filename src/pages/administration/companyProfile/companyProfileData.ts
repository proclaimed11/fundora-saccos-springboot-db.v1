/**
 * ==========================================================================================
 *  COMPANY PROFILE DATA: the choices and checks used by the Company Profile form
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link CURRENCIES} / {@link LANGUAGES}: the options in the Regional settings dropdowns
 *   2. {@link EMAIL} / {@link isPhone}: check the email and phone before saving
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

// #region Choices and checks

/** The currencies the profile can use. */
export const CURRENCIES = [
  { value: 'TZS', label: 'TZS · Tanzanian shilling' },
  { value: 'USD', label: 'USD · US dollar' },
  { value: 'KES', label: 'KES · Kenyan shilling' },
]

/** The languages the profile can use. */
export const LANGUAGES = ['English', 'Swahili']

/** A simple email shape check. */
export const EMAIL = /^\S+@\S+\.\S+$/

/** True for +255 700 000 000 or 0700000000 (spaces are ignored). */
export const isPhone = (value: string) => /^(\+255|0)\d{9}$/.test(value.replace(/\s+/g, ''))

// #endregion
