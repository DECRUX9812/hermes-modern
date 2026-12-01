// Compatibility facade for the former session-actions utility grab-bag. New
// callers should import the focused module that owns the behavior; keep this
// surface stable while the remaining call sites move incrementally.
export { sessionMatchesStoredId } from '@/store/session'
export { goneSessionVerdict, isSessionGoneError, resolveResumedBusy } from './resume-verdicts'
export * from './transcript-reconciliation'
export { selectBranchMessages, toBranchMessages } from './branch-messages'
export type { BranchMessage } from './branch-messages'
export {
  cachedSessionRow,
  dropListedSession,
  findListedSession,
  listedSliceTarget,
  patchSessionWorkspace,
  probeStoredSession,
  resolveSessionOwner,
  resolveSessionProfile,
  resolveStoredSession,
  restoreListedSession,
  sessionShouldHaveTranscript,
  upsertOptimisticSession,
  upsertUnlistedSessionOwner
} from './stored-session-resolution'
export type { ListedSessionSlice, StoredSessionProbe } from './stored-session-resolution'
export { applyRuntimeInfo, applyStoredSessionPreviewRuntimeInfo } from './runtime-info'
