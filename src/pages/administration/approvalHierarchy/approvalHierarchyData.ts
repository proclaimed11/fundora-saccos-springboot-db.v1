/**
 * ==========================================================================================
 *  APPROVAL HIERARCHY DATA: the shapes of an approval chain and its levels, shared by the page and its dialogs
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link ApprovalHierarchy}: one chain (name, default, active)
 *   2. {@link ApprovalLevel}: one step of a chain and the role that approves it
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

// #region Types

/** One approval chain (field names follow GET /api/approval-hierarchys). */
export type ApprovalHierarchy = {
  id: number
  name: string
  isDefault: boolean
  isActive: boolean
  created: string // ISO date, not in the API yet
}

/** One step of a chain: the role that must approve at that level. */
export type ApprovalLevel = {
  id: number
  hierarchyId: number
  levelNo: number
  levelName: string
  requiredRole: string // must match Role.name exactly
  isActive: boolean
}

// #endregion
