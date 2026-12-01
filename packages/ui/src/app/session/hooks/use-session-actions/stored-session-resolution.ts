import { resolveSessionRpcOwner } from '@/app/contrib/wiring-routing'
import { getSession } from '@/hermes'
import { isMessagingSource, normalizeSessionSource } from '@/lib/session-source'
import { $activeGatewayProfile, $profiles, normalizeProfileKey } from '@/store/profile'
import { $projectTree } from '@/store/projects'
import {
  $cronSessions,
  $currentCwd,
  $messagingSessions,
  $sessions,
  getSessionOwnerHint,
  knownSessionOwner,
  ownerLookupSessionRows,
  sessionMatchesStoredId,
  setCronSessions,
  setMessagingSessions,
  setSessionOwnerHint,
  setSessions,
  setUnlistedSessionOwnerRows
} from '@/store/session'
import {
  $removedSessionIds,
  captureSessionTombstoneGenerations,
  type SessionTombstoneGenerationSnapshot,
  tombstoneLifecycleChanged
} from '@/store/session-removal'
import {
  sessionOwnerRouteFromRow,
  type SessionOwnerScope,
  type SessionProfileRoute
} from '@/store/session-request-router'
import { runtimeSessionOwner, sessionTileOwnerRoute } from '@/store/session-states'
import type { SessionCreateResponse, SessionInfo } from '@/types/hermes'

export function upsertOptimisticSession(
  created: SessionCreateResponse,
  id: string,
  title: string | null = null,
  preview: string | null = null,
  parentSessionId: string | null = null,
  lastActive?: number,
  owner?: null | SessionProfileRoute
) {
  const session = buildOptimisticSession(created, id, title, preview, parentSessionId, lastActive, owner)

  if (owner) {
    setSessionOwnerHint(id, owner)
  }

  // A real row supersedes any unlisted-draft stub for the same id (first send
  // on a ⌘T tab lists it); drop the stub so the atom stays bounded. The
  // lookup shadow-filter covers any path that lists without passing here.
  setUnlistedSessionOwnerRows(prev => (prev.some(s => s.id === id) ? prev.filter(s => s.id !== id) : prev))

  setSessions(prev => [session, ...prev.filter(s => s.id !== id)])
}

/**
 * Record the owner of an UNLISTED draft tile without touching the visible
 * sidebar list (see `openNewSessionTile` with `listed: false`, #102792). The
 * stub carries the same stamps an optimistic row would — ambient profile for
 * an unrouted create, exact connection tag for a routed one — and rides only
 * the owner-lookup path, never the sidebar render path. A later real row for
 * the same id shadows it; the first send replaces it outright.
 */
export function upsertUnlistedSessionOwner(
  created: SessionCreateResponse,
  id: string,
  owner?: null | SessionProfileRoute
) {
  const stub = buildOptimisticSession(created, id, null, null, null, undefined, owner)
  setSessionOwnerHintForStub(id, owner)
  setUnlistedSessionOwnerRows(prev => [stub, ...prev.filter(s => s.id !== id)])
}

function setSessionOwnerHintForStub(id: string, owner?: null | SessionProfileRoute): void {
  if (owner) {
    setSessionOwnerHint(id, owner)
  }
}

function buildOptimisticSession(
  created: SessionCreateResponse,
  id: string,
  title: string | null = null,
  preview: string | null = null,
  parentSessionId: string | null = null,
  lastActive?: number,
  owner?: null | SessionProfileRoute
): SessionInfo {
  const now = lastActive ?? Date.now() / 1000
  // Stamp the profile the session was just created on so the scoped sidebar
  // shows the new row immediately instead of filtering it out as "default"
  // until the aggregator re-fetches. An explicitly routed create ($newChatRoute
  // / a tile's route) names its EXACT owner: the backend profile that route
  // serves, on that route's connection. The live gateway's profile is only the
  // owner for an unrouted create — in All-profiles / Bot routing the ambient
  // profile stays on `default` while the session lives on another backend (and
  // a concurrent source switch can move the active gateway before this row is
  // inserted), so a row stamped `default` then misroutes every session-scoped
  // RPC that resolves its owner off the row ("session not found" on turn two).
  const profileKey = normalizeProfileKey(owner ? owner.targetProfile || owner.profile : $activeGatewayProfile.get())
  const connectionId = owner?.connectionId.trim() || ''

  const session: SessionInfo = {
    // Seed cwd so the grouped sidebar can place the new row in its repo/worktree
    // lane immediately (the overlay groups by path); fall back to the workspace
    // the session was just started in when the create response omits it.
    cwd: created.info?.cwd ?? ($currentCwd.get().trim() || null),
    ended_at: null,
    id,
    input_tokens: 0,
    is_active: true,
    is_default_profile: profileKey === 'default',
    last_active: now,
    message_count: created.message_count ?? created.messages?.length ?? 0,
    model: created.info?.model ?? null,
    output_tokens: 0,
    parent_session_id: parentSessionId,
    ...(parentSessionId ? { _branched_from: parentSessionId } : {}),
    preview,
    profile: profileKey,
    source: 'tui',
    started_at: now,
    title,
    tool_call_count: 0,
    ...(connectionId ? { connection_id: connectionId } : {})
  }

  return session
}

export function patchSessionWorkspace(sessionId: string, cwd: string | undefined) {
  if (!cwd) {
    return
  }

  setSessions(prev => prev.map(session => (session.id === sessionId ? { ...session, cwd } : session)))
}

export function sessionShouldHaveTranscript(session: SessionInfo | undefined): boolean {
  return (session?.message_count ?? 0) > 0
}

export type ListedSessionSlice = 'cron' | 'messaging' | 'sessions'

export function findListedSession(
  storedSessionId: string
): { session: SessionInfo; slice: ListedSessionSlice } | undefined {
  const match = (session: SessionInfo) => sessionMatchesStoredId(session, storedSessionId)
  const fromMessaging = $messagingSessions.get().find(match)

  if (fromMessaging) {
    return { session: fromMessaging, slice: 'messaging' }
  }

  const fromCron = $cronSessions.get().find(match)

  if (fromCron) {
    return { session: fromCron, slice: 'cron' }
  }

  const fromSessions = $sessions.get().find(match)

  if (fromSessions) {
    return { session: fromSessions, slice: 'sessions' }
  }

  return undefined
}

export function dropListedSession(storedSessionId: string): void {
  const keep = (session: SessionInfo) => !sessionMatchesStoredId(session, storedSessionId)

  setSessions(prev => prev.filter(keep))
  setMessagingSessions(prev => prev.filter(keep))
  setCronSessions(prev => prev.filter(keep))
  setUnlistedSessionOwnerRows(prev => prev.filter(keep))
}

export function listedSliceTarget(session: SessionInfo): ListedSessionSlice {
  return isMessagingSource(session.source)
    ? 'messaging'
    : normalizeSessionSource(session.source) === 'cron'
      ? 'cron'
      : 'sessions'
}

export function restoreListedSession(session: SessionInfo, slice?: ListedSessionSlice): void {
  const target: ListedSessionSlice = slice ?? listedSliceTarget(session)

  const prepend = (prev: SessionInfo[]) => [
    session,
    ...prev.filter(existing => !sessionMatchesStoredId(existing, session.id))
  ]

  if (target === 'messaging') {
    setMessagingSessions(prepend)

    return
  }

  if (target === 'cron') {
    setCronSessions(prepend)

    return
  }

  setSessions(prepend)
}

function upsertResolvedSession(
  session: SessionInfo,
  storedSessionId: string,
  tombstoneGenerationsAtRequestStart: SessionTombstoneGenerationSnapshot
) {
  // Exact-id lookup intentionally resolves internal delegate children so a
  // watch tile can open them. They are not ordinary user conversations,
  // though, and the authoritative list endpoints omit them; caching one here
  // would bypass that boundary and leak it into the Sessions sidebar.
  if (session.is_internal_child) {
    return
  }

  const removed = $removedSessionIds.get()
  const identities = [storedSessionId, session.id, session._lineage_root_id]

  // A direct by-id resolve may have started just before an archive/delete
  // (#85163: the archive row click's bubbled resume raced the tombstone).
  // A stale response must not undo the optimistic eviction while the mutation's
  // tombstone is active, after the tombstone was already present at request
  // start, or after an add → remove ABA cycle made membership look unchanged.
  // Check every identity lineage-aware lookups use. This suppresses only the
  // sidebar-cache upsert: the resolved row is still returned so an explicit
  // resume-by-id can open archived history, and a later request after a
  // settled rollback can publish normally.
  if (
    session.archived ||
    identities.some(id => (id ? removed.has(id) : false)) ||
    tombstoneLifecycleChanged(tombstoneGenerationsAtRequestStart, identities)
  ) {
    return
  }

  const lineage = session._lineage_root_id ?? session.id

  // A hidden row (canonical Bot Chat, room plumbing) is unlisted by design:
  // inserting it into $sessions paints a sidebar row until the next refresh,
  // and the keep-list then holds it there (#113273). Park it on the off-list
  // owner atom the draft stubs ride — owner resolution still finds it via
  // ownerLookupSessionRows, the sidebar never does.
  if (session.hidden) {
    setUnlistedSessionOwnerRows(prev => [
      session,
      ...prev.filter(existing => (existing._lineage_root_id ?? existing.id) !== lineage)
    ])

    return
  }

  const prepend = (prev: SessionInfo[]) => [
    session,
    ...prev.filter(existing => {
      if (sessionMatchesStoredId(existing, storedSessionId)) {
        return false
      }

      return (existing._lineage_root_id ?? existing.id) !== lineage
    })
  ]

  // A resolve can observe a source move (cross-room /resume rewrites the row to
  // source='matrix', #113827): the row belongs to its current slice, and the
  // stale copy in every other slice must go or the session shows twice.
  // Identity-stable when nothing matched — every sidebar memo keys on these
  // arrays, and a resolve runs on each row open.
  const evict = (prev: SessionInfo[]) =>
    prev.some(existing => sessionMatchesStoredId(existing, storedSessionId))
      ? prev.filter(existing => !sessionMatchesStoredId(existing, storedSessionId))
      : prev

  const target = listedSliceTarget(session)

  setSessions(target === 'sessions' ? prepend : evict)
  setMessagingSessions(target === 'messaging' ? prepend : evict)
  setCronSessions(target === 'cron' ? prepend : evict)
}

// Every session row reachable through the profile-scoped project tree —
// preview rows on a collapsed project plus the drill-in lane rows. These are
// the only rows guaranteed to name their owning profile (the gateway stamps
// the request scope onto them), so owner resolution has to see them.
function projectTreeSessions(): SessionInfo[] {
  return $projectTree
    .get()
    .flatMap(project => [
      ...(project.previewSessions ?? []),
      ...project.repos.flatMap(repo => repo.groups.flatMap(group => group.sessions))
    ])
}

// The best cached row for a stored id, across every list that can hold one.
// "Best" means self-describing: the same conversation can appear both as an
// ownerless legacy Recents copy and as a profile-stamped project-tree row, and
// picking the ownerless one throws away the only routing information we have.
export function cachedSessionRow(storedSessionId: string): SessionInfo | undefined {
  const candidates = [
    ...$sessions.get(),
    ...$cronSessions.get(),
    ...$messagingSessions.get(),
    ...projectTreeSessions()
  ].filter(session => sessionMatchesStoredId(session, storedSessionId))

  return (
    candidates.find(session => session.connection_id?.trim()) ??
    candidates.find(session => session.profile?.trim()) ??
    candidates[0]
  )
}

export type StoredSessionProbe = { status: 'found'; session: SessionInfo } | { status: 'gone' | 'inconclusive' }

export async function resolveStoredSession(
  storedSessionId: string,
  ownerRoute?: SessionProfileRoute
): Promise<SessionInfo | undefined> {
  const result = await probeStoredSession(storedSessionId, ownerRoute)

  return result.status === 'found' ? result.session : undefined
}

/** `resolveStoredSession` with the ladder's evidence kept: `gone` only when
 *  every rung answered an explicit session 404 (a 5xx, a network failure or a
 *  bare 404 from a proxy is `inconclusive`), and — without an owner — only once
 *  the profile inventory is known, or a single-profile sweep would vouch for
 *  ids that live on a profile not yet listed (#125678). */
export async function probeStoredSession(
  storedSessionId: string,
  ownerRoute?: SessionProfileRoute
): Promise<StoredSessionProbe> {
  let allGone = true

  const recordFailure = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error ?? '')
    allGone &&= /\b404\b/.test(message) && /session not found/i.test(message)
  }

  // Snapshot BEFORE any await: a resolve that started before an archive/delete
  // must reject its own stale response (see upsertResolvedSession).
  const tombstoneGenerationsAtRequestStart = captureSessionTombstoneGenerations()

  const cached = cachedSessionRow(storedSessionId)

  if (ownerRoute) {
    const scope = {
      connectionId: ownerRoute.connectionId,
      profile: ownerRoute.targetProfile || ownerRoute.profile
    }

    const cachedOwnerMatches =
      cached &&
      cached.connection_id === ownerRoute.connectionId &&
      (!cached.profile || normalizeProfileKey(cached.profile) === normalizeProfileKey(ownerRoute.profile))

    if (cached && cachedOwnerMatches) {
      return { status: 'found', session: cached }
    }

    try {
      const session = await getSession(storedSessionId, scope)
      session.profile = normalizeProfileKey(ownerRoute.profile)
      session.connection_id = ownerRoute.connectionId
      upsertResolvedSession(session, storedSessionId, tombstoneGenerationsAtRequestStart)

      return { status: 'found', session }
    } catch (error) {
      // An explicit owner is fail-closed. Probing the ambient or another
      // profile would turn a stale route into a cross-connection open.
      recordFailure(error)

      return { status: allGone ? 'gone' : 'inconclusive' }
    }
  }

  // A row with no owning profile can't route a resume when more than one
  // profile exists — a resume without a profile lands on whichever gateway is
  // active (#67603 family, cross-profile open asymmetry). Treat such a hit as
  // unresolved and fall through to the by-id lookups, which stamp ownership.
  const multiProfile = $profiles.get().length > 1

  if (cached && (cached.profile?.trim() || !multiProfile)) {
    return { status: 'found', session: cached }
  }

  // Direct by-id on the active profile — one row lookup, no list scan. Electron
  // routes an unscoped GET to the primary backend, which may not own the
  // active profile. A 404 there used to skip that profile in the probes below,
  // so the session was never found.
  const activeKey = normalizeProfileKey($activeGatewayProfile.get())

  try {
    const session = await getSession(storedSessionId, activeKey)

    // Older backends can omit `profile`; this request targeted the active
    // profile, so back-fill that rather than caching an unowned row. A present
    // stamp is preserved for backend compatibility.
    session.profile ||= activeKey

    upsertResolvedSession(session, storedSessionId, tombstoneGenerationsAtRequestStart)

    return { status: 'found', session }
  } catch (error) {
    // Not on the active profile — fall through to the cross-profile probe.
    recordFailure(error)
  }

  // Multi-profile only: probe each remaining profile by id (still one cheap
  // lookup each) rather than pulling every profile's recent sessions. The
  // first hit carries its owning `profile`, which routes the resume to the
  // right backend. The active profile was already tried above.
  const otherProfiles = $profiles
    .get()
    .map(profile => normalizeProfileKey(profile.name))
    .filter(key => key !== activeKey)

  for (const profile of otherProfiles) {
    try {
      const session = await getSession(storedSessionId, profile)

      // Same ownership contract: the DESKTOP profile we explicitly probed is
      // authoritative, whatever the scoped backend stamped (older backends
      // omit the field; a per-profile remote override strips the alias before
      // forwarding, so that backend answers as its own "default").
      session.profile = profile

      upsertResolvedSession(session, storedSessionId, tombstoneGenerationsAtRequestStart)

      return { status: 'found', session }
    } catch (error) {
      // Not on this profile; try the next.
      recordFailure(error)
    }
  }

  return { status: allGone && $profiles.get().length > 0 ? 'gone' : 'inconclusive' }
}

/**
 * The profile that owns a stored session, resolved through the same
 * cache → active-backend → cross-profile ladder as `resolveStoredSession`.
 *
 * Recovery `session.resume` calls (stale runtime id, session-not-found, wedged
 * loop) must re-register the conversation on ITS backend, not on whichever
 * profile happens to be live. Omitting the profile lets the gateway fall back to
 * the launch-profile DB (tui_gateway/server.py), which is how a session bleeds
 * from one profile into another (#67603, second symptom). A cache-only lookup
 * misses any session outside the paginated sidebar window, so route through the
 * resolver, which probes uncached ids across profiles.
 */
export async function resolveSessionProfile(storedSessionId: null | string): Promise<string | undefined> {
  if (!storedSessionId) {
    return undefined
  }

  const profile = (await resolveStoredSession(storedSessionId))?.profile?.trim()

  return profile || undefined
}

/**
 * The OWNER of a stored session through the same cache → active-backend →
 * cross-profile ladder, preferring the EXACT route when the resolved row is
 * connection-tagged (unified-list splice, optimistic create row, a carried
 * tag) over its bare profile. Session-scoped RPC dispatch uses this as the
 * async rung after the sync ladder (tile route → hint → row) misses, so a
 * registry-owned session never degrades to a profile-only route that dials a
 * different socket than the one holding its runtime.
 */
export async function resolveSessionOwner(storedSessionId: null | string): Promise<SessionOwnerScope> {
  if (!storedSessionId) {
    return undefined
  }

  const owner = resolveSessionRpcOwner({
    routingSessionId: storedSessionId,
    tileOwnerRoute: sessionTileOwnerRoute,
    sessionOwnerHint: getSessionOwnerHint,
    sessionRowOwner: id => knownSessionOwner(ownerLookupSessionRows(), id),
    eventOwner: runtimeSessionOwner
  })

  if (owner) {
    return owner
  }

  const row = await resolveStoredSession(storedSessionId)

  return sessionOwnerRouteFromRow(row) ?? (row?.profile?.trim() || undefined)
}
