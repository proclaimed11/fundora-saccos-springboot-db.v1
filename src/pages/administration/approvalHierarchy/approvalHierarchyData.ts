/**
 * ==========================================================================================
 *  APPROVAL HIERARCHY DATA: the shapes of an approval chain and its levels, shared by the page and its dialogs
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link ApprovalHierarchy}: one chain (name, default, active)
 *   2. {@link ApprovalLevel}: one step of a chain and the role that approves it
 *   3. {@link SAMPLE_HIERARCHIES} / {@link SAMPLE_LEVELS}: empty starting lists; the real ones come from the API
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

// #region Starting lists

/** Empty on purpose: the page lists the real hierarchies from the API. */
export const SAMPLE_HIERARCHIES: ApprovalHierarchy[] = []

/** Empty on purpose: the page lists the real levels from the API. */
export const SAMPLE_LEVELS: ApprovalLevel[] = []

// #endregion
