/**
 * ==========================================================================================
 *  SECURITY DATA: the shape of the security rules the server holds
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link SecuritySettings}: the rules, as GET /api/security/settings sends them (read in src/api/security.ts)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

// #region Security rules

/** The password, session and code rules (field names follow the API). */
export type SecuritySettings = {
  minPasswordLength: number
  idleTimeoutMinutes: number
  absoluteTimeoutHours: number
  otpExpiryMinutes: number
}

// #endregion
