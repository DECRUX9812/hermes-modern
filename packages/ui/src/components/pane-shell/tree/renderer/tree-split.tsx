/**
 * Split node renderer — a flex row/column whose 1px seams double as resize
 * sashes (the seam IS the boundary — junction-owned, never doubled). Sizing
 * is the TRACK MODEL (track-model.ts): fixed tracks keep their declared size,
 * flex tracks share the leftover by weight, and an all-fixed run lets an
 * UNCAPPED last track absorb the slack (capped sidebars stay put).
 */

import { useStore } from "@nanostores/react";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useMemo,
  useRef,
} from "react";

import { useContributions } from "@/contrib/react/use-contributions";
import { cn } from "@/lib/utils";
import { setPaneHeightOverride, setPaneWidthOverride } from "@/store/panes";

import { $layoutEditMode, $layoutEditRevealsHidden } from "../../edit-mode";
import type { LayoutNode, SplitNode } from "../model";
import { allPaneIds } from "../model";
import {
  $collapsedTreeSides,
  $hiddenTreePanes,
  $narrowViewport,
  paneRootSide,
  presetSplitWeights,
  setTreeSplitWeights,
} from "../store";

import { Sash } from "./sash";
import { startTreeSashDrag } from "./tree-sash-drag";
import {
  allFixedAbsorberIndex,
  cssMax,
  edgeFixedZone,
  fixedTrackSize,
  MINIMIZED_TRACK,
  paneChrome,
  type PaneSizing,
  resolveCssPx,
  shownPaneIds,
  subtreeGone,
  type TrackContext,
} from "./track-model";
import { TreeNode } from "./tree-node";
import { useSubtreeOverrides } from "./use-subtree-overrides";

export function TreeSplit({
  node,
  root,
  rootRow,
  topEdge = false,
  leftEdge = false,
  rightEdge = false,
}: {
  node: SplitNode;
  root?: boolean;
  rootRow?: boolean;
  topEdge?: boolean;
  leftEdge?: boolean;
  rightEdge?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const panes = useContributions("panes");
  const hiddenPanes = useStore($hiddenTreePanes);
  const narrow = useStore($narrowViewport);
  // Scoped to THIS subtree's panes: a sash drag writes size overrides on every
  // pointermove, but only the splits whose subtree actually resized should
  // re-render — not every split in the tree.
  const overrides = useSubtreeOverrides(
    useMemo(() => allPaneIds(node), [node]),
  );
  const editMode = useStore($layoutEditMode);
  const revealsHidden = useStore($layoutEditRevealsHidden);
  const collapsedSides = useStore($collapsedTreeSides);
  const horizontal = node.orientation === "row";
  const axis = node.orientation;

  // When the root is a column (Terminal deck, Quad), the root ROW — the one
  // the side-collapse system operates on — is a row child containing main.
  // Propagate `rootRow` to that child so its `semanticSides` fires.
  const childRootRow = (child: LayoutNode): boolean => {
    if (!root || horizontal) {
      return false;
    }

    if (child.type !== "split" || child.orientation !== "row") {
      return false;
    }

    return allPaneIds(child).some(
      (id) => paneChrome(paneFor(id)).placement === "main",
    );
  };

  // A pane leaves the grid when its contribution isn't registered (yet) — a
  // runtime plugin's pane collapses until the plugin loads, then appears; no
  // placeholder flash — when a chrome toggle hides it, or when the viewport
  // is narrow and the pane is collapsible (edge overlay instead).
  const paneFor = (id: string) => panes.find((p) => p.id === id);

  // Layout-edit mode (in Advanced) forces toggle-hidden panes (terminal off,
  // review/preview closed) visible so they're rearrangeable — only truly-absent
  // (unregistered) or narrow-collapsed panes stay gone. Restores itself on exit
  // (render-only).
  const paneGone = (id: string) =>
    !paneFor(id) ||
    (!revealsHidden && hiddenPanes.has(id)) ||
    (narrow && Boolean(paneChrome(paneFor(id)).collapsible));

  const trackCtx: TrackContext = { paneFor, paneGone, overrides };

  // Chrome-toggle collapse: a subtree whose every pane is gone renders
  // display:none (content stays MOUNTED — toggling back is instant), and its
  // siblings absorb the space. Narrow-collapse UNMOUNTS instead, so the edge
  // overlay owns the single live instance of the pane's content.
  // EMPTY zones only exist in editor-authored trees (normalize prunes them on
  // every structural op) — they take space in edit mode as drop targets.
  const isEmptyZone = (child: LayoutNode) =>
    child.type === "group" && child.panes.length === 0;
  const isCollapsed = (child: LayoutNode) =>
    subtreeGone(child, trackCtx) || (isEmptyZone(child) && !editMode);

  // Min/max clamps come from a direct GROUP child's panes (the same clamps
  // the app's Pane props express). Floors apply to every zone; caps only when
  // they can speak for the whole zone: a fixed track (pure sidebar stack) or a
  // single-pane zone — a sidebar pane fronted in a mixed flex stack must not
  // cap it. Stacks aggregate clamps (largest-tenant semantics, mirroring the
  // max() track basis) — the active tab's caps must never resize the zone.
  const sizingFor = (
    child: LayoutNode,
    track: string | null,
  ): PaneSizing | null => {
    if (child.type !== "group" || child.panes.length === 0) {
      return null;
    }

    const shownIds = shownPaneIds(child, trackCtx);

    if (shownIds.length <= 1) {
      return (paneFor(shownIds[0])?.data as PaneSizing | undefined) ?? null;
    }

    // STACKS aggregate floors with largest-tenant semantics (the zone's track
    // is the max() of its panes' sizes, so its floor is the max() of their
    // mins) — flex stacks included: the chat zone with session tabs stacked in
    // must keep the workspace's min width, or a browser sash can crush the
    // conversation down to the generic 80px floor. Caps only speak for a FIXED
    // zone; a sidebar pane fronted in a mixed flex stack must not cap it. In a
    // fixed stack caps stay unbounded unless EVERY pane declares one (a single
    // uncapped tenant uncaps the zone).
    const all = shownIds.map((id) => (paneFor(id)?.data ?? {}) as PaneSizing);

    const cap = (pick: (s: PaneSizing) => string | undefined) =>
      track !== null && all.every(pick) ? cssMax(all.map(pick)) : undefined;

    return {
      minWidth: cssMax(all.map((s) => s.minWidth)),
      maxWidth: cap((s) => s.maxWidth),
      minHeight: cssMax(all.map((s) => s.minHeight)),
      maxHeight: cap((s) => s.maxHeight),
    };
  };

  // Sashes pair each visible child with its nearest visible PREVIOUS sibling
  // (`aIndex`/`bIndex`), not blindly `i-1`/`i` — a collapsed zone in between
  // (e.g. the closed preview pane parked between main and the right rail)
  // must not swallow the seam its visible neighbors share.
  const startSash = useCallback(
    (aIndex: number, bIndex: number, e: ReactPointerEvent<HTMLDivElement>) =>
      startTreeSashDrag({
        aIndex,
        axis,
        bIndex,
        containerRef,
        event: e,
        horizontal,
        isCollapsed,
        node,
        trackCtx,
      }),
    // trackCtx is derived state rebuilt per render; the drag captures it once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      axis,
      editMode,
      revealsHidden,
      horizontal,
      node.children,
      node.id,
      node.weights,
      hiddenPanes,
      narrow,
      overrides,
      panes,
    ],
  );

  // Double-click a sash: every neighbor returns to its DEFAULT size.
  //  - fixed zones (sidebar stacks): clear the drag override -> the declared
  //    width (237px etc.) comes back;
  //  - flex zones fronted by a size-declaring pane (a sidebar in a mixed
  //    stack): pin the weight so the zone lands EXACTLY on that size;
  //  - everything else: the preset's weights for this split (rearranging
  //    panes keeps the applied preset's split ids), else even distribution.
  const resetBoundary = useCallback(
    (aIndex: number, bIndex: number) => {
      const container = containerRef.current;

      if (!container) {
        return;
      }

      const setOverride = horizontal
        ? setPaneWidthOverride
        : setPaneHeightOverride;

      for (const [child, edge] of [
        [node.children[aIndex], "end"],
        [node.children[bIndex], "start"],
      ] as const) {
        const zone = edgeFixedZone(child, edge, axis, trackCtx);

        for (const paneId of zone ? shownPaneIds(zone, trackCtx) : []) {
          setOverride(paneId, undefined);
        }
      }

      const preset = presetSplitWeights(node.id, node.weights.length);
      const weights = preset ?? [...node.weights];

      const rect = container.getBoundingClientRect();
      const totalPx = horizontal ? rect.width : rect.height;
      let pinned = false;

      for (const i of [aIndex, bIndex]) {
        const child = node.children[i];

        // Fixed tracks size themselves from the declared width (override
        // cleared above) — weights only matter for FLEX zones.
        if (
          child.type !== "group" ||
          fixedTrackSize(child, axis, trackCtx) !== null
        ) {
          continue;
        }

        // The zone's natural default = the largest size any of its panes
        // declares along this axis (a sessions+terminal stack is still a
        // 237px sidebar at heart, whichever chip is fronted).
        let px: number | null = null;

        for (const paneId of shownPaneIds(child, trackCtx)) {
          const sizing = (paneFor(paneId)?.data ?? {}) as PaneSizing;
          const css = horizontal ? sizing.width : sizing.height;
          const resolved = css
            ? resolveCssPx(container, css, horizontal)
            : null;

          if (resolved !== null) {
            px = Math.max(px ?? 0, resolved);
          }
        }

        if (px === null || px <= 0 || px >= totalPx) {
          continue;
        }

        const others = weights.reduce(
          (sum, w, j) => (j === i ? sum : sum + w),
          0,
        );

        if (others > 0) {
          weights[i] = (px * others) / (totalPx - px);
          pinned = true;
        }
      }

      setTreeSplitWeights(
        node.id,
        !preset && !pinned ? weights.map(() => 1) : weights,
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      axis,
      editMode,
      revealsHidden,
      horizontal,
      node.children,
      node.id,
      node.weights,
      hiddenPanes,
      narrow,
      overrides,
      panes,
    ],
  );

  // A run of ONLY fixed tracks can't fill the container (grow-0 all around
  // leaves dead space — e.g. terminal + logs split into two 38vh zones with
  // the rail above them collapsed). An UNCAPPED last track absorbs the
  // leftover; capped sidebars (review/files) keep their max and stay put.
  const isMinimized = (child: LayoutNode) =>
    child.type === "group" && Boolean(child.minimized);

  // Side toggles own physical sides of the root row, including after a flip.
  // In edit mode sides stay visible.
  // `rootRow` covers both a row root (Default, Focus) and a row nested inside
  // a column root (Terminal deck, Quad) — wherever the side columns live.
  const semanticSides =
    rootRow && horizontal && collapsedSides.size > 0 && !editMode;

  const sideGone = (i: number) => {
    if (!semanticSides) {
      return false;
    }

    const side = paneRootSide(allPaneIds(node.children[i])[0]);

    return side !== null && collapsedSides.has(side);
  };

  // One pass per child: collapse/minimize state, resolved fixed track, clamps,
  // and narrow-unmount flag. fixedTrackSize + subtreeGone each re-walk the
  // subtree, so resolve them ONCE here instead of per read below.
  const tracks = node.children.map((child, i) => {
    const minimized = isMinimized(child);
    const collapsed = isCollapsed(child) || sideGone(i);
    const track =
      minimized || collapsed ? null : fixedTrackSize(child, axis, trackCtx);
    const sizing = minimized || collapsed ? null : sizingFor(child, track);
    // Narrow-collapse UNMOUNTS (the edge overlay owns the live instance) — but
    // only for panes the breakpoint collapsed, not ones a chrome toggle hid.
    const narrowCollapsed =
      narrow &&
      collapsed &&
      allPaneIds(child).some((id) => !hiddenPanes.has(id));

    return { child, collapsed, minimized, narrowCollapsed, sizing, track };
  });

  const growable = tracks
    .map((_, i) => i)
    .filter((i) => !tracks[i].collapsed && !tracks[i].minimized);
  const allFixed =
    growable.length > 0 && growable.every((i) => tracks[i].track !== null);

  // Only an uncapped fixed track may absorb leftover. A maxWidth/maxHeight
  // sidebar (review, files, sessions) must keep that clamp — otherwise ⌘G
  // balloons the rail and sash-remembered sizes become a flex-basis that
  // grow still expands past.
  const absorberIndex = allFixed
    ? allFixedAbsorberIndex(growable, (i) =>
        horizontal ? tracks[i].sizing?.maxWidth : tracks[i].sizing?.maxHeight,
      )
    : -1;

  // A capped all-fixed run leaves slack. When every track left standing is
  // END-placed chrome (a bottom terminal whose column-mates ⌘J folded away),
  // the slack goes BEFORE it so the zone keeps hugging its edge — a terminal
  // deck belongs at the bottom of its column, not floating at the top.
  const endPlacement = horizontal ? "right" : "bottom";

  const anchorsEnd =
    allFixed &&
    absorberIndex < 0 &&
    growable.every((i) =>
      allPaneIds(tracks[i].child).every(
        (id) => paneChrome(paneFor(id)).placement === endPlacement,
      ),
    );

  // Weights are RATIOS, but CSS flex-grow is absolute: a run whose grows sum
  // below 1 fills only that fraction of the leftover (normalize's flatten
  // scales weights into the parent slot — a dock-split nested into an
  // existing column can leave grow 0.5, i.e. dead space). Renormalize the
  // flex run so its grows always sum to 1.
  const flexTotal = growable.reduce(
    (sum, i) => sum + (tracks[i].track === null ? node.weights[i] : 0),
    0,
  );
  const grow = (i: number) => node.weights[i] / (flexTotal || 1);

  // The seam partner for a visible child: the nearest VISIBLE previous
  // sibling. Collapsed zones (a hidden pane parked mid-row) are skipped, so
  // their visible neighbors keep a shared, draggable boundary.
  const seamPartner = (i: number): number => {
    for (let j = i - 1; j >= 0; j--) {
      if (!tracks[j].collapsed) {
        return j;
      }
    }

    return -1;
  };

  // Which half of this row a visible child sits in — a minimized zone's rail
  // hugs the app edge it collapsed toward, so its divider stroke must face
  // the content side (left rail → stroke right, right rail → stroke left).
  const visibleOrder = tracks
    .map((t, j) => (t.collapsed ? -1 : j))
    .filter((j) => j >= 0);

  const railSideFor = (i: number): "left" | "right" => {
    const pos = visibleOrder.indexOf(i);

    return pos >= 0 && (pos + 0.5) / visibleOrder.length > 0.5
      ? "right"
      : "left";
  };

  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1",
        horizontal ? "flex-row" : "flex-col",
        anchorsEnd && "justify-end",
      )}
      data-tree-split={node.id}
      ref={containerRef}
    >
      {tracks.map(
        (
          { child, collapsed, minimized, narrowCollapsed, sizing, track },
          i,
        ) => {
          const partner = collapsed ? -1 : seamPartner(i);
          const absorbs = i === absorberIndex;

          return (
            <div
              className="relative flex min-h-0 min-w-0"
              key={child.id}
              style={
                collapsed
                  ? { display: "none" }
                  : minimized
                    ? { flex: `0 0 ${horizontal ? MINIMIZED_TRACK : "auto"}` }
                    : {
                        // One flexbox formula for everything: a sized zone is
                        // grow-0 shrink-1 from its preferred basis (it yields
                        // gracefully on tight windows, floored by min-width);
                        // everything else splits the leftover by weight. In an
                        // all-fixed run an UNCAPPED last track grows into the
                        // leftover; capped sidebars stay at their declared size.
                        flex: track
                          ? `${absorbs ? 1 : 0} 1 ${track}`
                          : `${grow(i)} ${grow(i)} 0px`,
                        // Pane-declared clamps apply along THIS split's axis only
                        // (a rail's width clamp shouldn't constrain its height).
                        // The absorber is uncapped by selection, so dropping its
                        // max is a no-op; capped tracks always keep theirs.
                        minWidth: (horizontal && sizing?.minWidth) || 0,
                        maxWidth:
                          horizontal && !absorbs ? sizing?.maxWidth : undefined,
                        minHeight: (!horizontal && sizing?.minHeight) || 0,
                        maxHeight:
                          horizontal || absorbs ? undefined : sizing?.maxHeight,
                      }
              }
            >
              {partner >= 0 && (
                <Sash
                  disabled={minimized || tracks[partner].minimized}
                  horizontal={horizontal}
                  onDoubleClick={() => resetBoundary(partner, i)}
                  onPointerDown={(e) => startSash(partner, i, e)}
                />
              )}
              {!narrowCollapsed && (
                <TreeNode
                  leftEdge={leftEdge && (!horizontal || i === visibleOrder[0])}
                  node={child}
                  parentAxis={axis}
                  railSide={horizontal ? railSideFor(i) : undefined}
                  rightEdge={
                    rightEdge &&
                    (!horizontal || i === visibleOrder[visibleOrder.length - 1])
                  }
                  rootRow={rootRow || childRootRow(child)}
                  topEdge={topEdge && (horizontal || i === visibleOrder[0])}
                />
              )}
            </div>
          );
        },
      )}
    </div>
  );
}
