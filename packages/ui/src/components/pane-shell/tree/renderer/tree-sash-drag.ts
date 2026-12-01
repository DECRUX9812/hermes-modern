/**
 * Pointer drag implementation for tree split sashes.
 *
 * Kept separate from `tree-split.tsx`: the split renderer owns layout math and
 * child placement, while this module owns the gesture lifecycle — pointer
 * capture, cascade planning, frame-coalesced preview, collapse-on-release and
 * the single store commit at the end.
 */

import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

import { beginSashDrag, endSashDrag } from "@/components/pane-shell/geometry";
import { guardGuestPointers } from "@/lib/guest-pointer-guard";
import { rafCoalesce } from "@/lib/raf-coalesce";
import { setPaneHeightOverride, setPaneWidthOverride } from "@/store/panes";

import type { LayoutNode, SplitNode } from "../model";
import { allPaneIds } from "../model";
import {
  isCollapsePane,
  persistTree,
  setTreeGroupMinimized,
  setTreeSplitWeights,
} from "../store";

import {
  COLLAPSED_ZONE_PX,
  computedPx,
  edgeFixedZone,
  fixedTrackSize,
  MIN_PANE_PX,
  shownPaneIds,
  type TrackContext,
} from "./track-model";

/** The single group id a subtree resolves to, or null when it holds several
 *  zones — the sash can only collapse a boundary that IS exactly one zone. */
function groupIdOf(node: LayoutNode): null | string {
  if (node.type === "group") {
    return node.id;
  }

  const ids = new Set(node.children.map(groupIdOf));

  return ids.size === 1 ? [...ids][0] : null;
}

export interface TreeSashDragInput {
  aIndex: number;
  axis: SplitNode["orientation"];
  bIndex: number;
  containerRef: RefObject<HTMLDivElement | null>;
  event: ReactPointerEvent<HTMLDivElement>;
  horizontal: boolean;
  isCollapsed: (child: LayoutNode) => boolean;
  node: SplitNode;
  trackCtx: TrackContext;
}

export function startTreeSashDrag({
  aIndex,
  axis,
  bIndex,
  containerRef,
  event: e,
  horizontal,
  isCollapsed,
  node,
  trackCtx,
}: TreeSashDragInput) {
  const container = containerRef.current;

  if (!container || e.button !== 0) {
    return;
  }

  e.preventDefault();

  const handle = e.currentTarget;
  const { pointerId } = e;
  const rect = container.getBoundingClientRect();
  const totalPx = horizontal ? rect.width : rect.height;
  const totalWeight = node.weights.reduce((a, b) => a + b, 0) || 1;
  const pxPerWeight = totalPx / totalWeight;
  const start = horizontal ? e.clientX : e.clientY;
  const restoreCursor = document.body.style.cursor;
  const restoreSelect = document.body.style.userSelect;

  // Each side of the seam resolves to a RESIZE TARGET: a fixed zone (the
  // sash writes its px override — sidebar semantics) or the flex run
  // (the sash writes weights). Sizes/clamps read from the live DOM of
  // whichever element actually owns the boundary.
  const sizeOf = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();

    return horizontal ? r.width : r.height;
  };

  const sideFor = (
    child: LayoutNode,
    wrapper: HTMLElement,
    edge: "start" | "end",
  ) => {
    const fixed = fixedTrackSize(child, axis, trackCtx) !== null;
    const zone = fixed ? edgeFixedZone(child, edge, axis, trackCtx) : null;
    const zoneEl = zone
      ? container.querySelector<HTMLElement>(`[data-tree-group="${zone.id}"]`)
      : null;
    // Clamps live on the zone's split-child WRAPPER (where we render them).
    // For a nested section this is the INNER flex item, not the seam partner.
    const zoneItem = zoneEl?.parentElement ?? wrapper;
    const cs = window.getComputedStyle(zoneItem);
    // A tool panel (terminal / logs) may be dragged down to its collapsed
    // header — the generic 80px floor is not its floor. Below that the
    // release minimizes the zone instead of leaving a useless sliver.
    const toolZone =
      allPaneIds(child).length > 0 && allPaneIds(child).every(isCollapsePane);
    const floor = toolZone ? COLLAPSED_ZONE_PX : MIN_PANE_PX;

    return {
      // EVERY shown pane of the zone: the zone's track is the max() of its
      // panes' sizes, so the sash writes the same px to all of them —
      // writing only the active pane would leave the zone pinned at a
      // larger sibling's width.
      paneIds: zone ? shownPaneIds(zone, trackCtx) : [],
      fixed: Boolean(zone),
      size: sizeOf(zoneEl ?? wrapper),
      min: toolZone
        ? floor
        : Math.max(
            floor,
            computedPx(horizontal ? cs.minWidth : cs.minHeight, 0),
          ),
      max: computedPx(
        horizontal ? cs.maxWidth : cs.maxHeight,
        Number.POSITIVE_INFINITY,
      ),
      collapseId: toolZone ? (zone?.id ?? groupIdOf(child)) : null,
      floor,
      // The flex item the release commit resizes: the seam partner itself
      // for a direct group, the inner zone wrapper for a nested section.
      zoneItem,
    };
  };

  const kidA = container.children[aIndex] as HTMLElement | undefined;
  const kidB = container.children[bIndex] as HTMLElement | undefined;

  if (!kidA || !kidB) {
    return;
  }

  const tracks = node.children.map((child, index) => {
    const element = container.children[index] as HTMLElement | undefined;

    if (!element) {
      return null;
    }

    const side = sideFor(child, element, index <= aIndex ? "end" : "start");

    return {
      ...side,
      element,
      index,
      initial: side.fixed ? side.size : sizeOf(element),
      // Seam-partner width at pointerdown. A nested section is wider than
      // its edge zone, so the preview grows the wrapper from this width.
      wrapperSize: sizeOf(element),
      // A minimized rail is its 28px strip: it neither donates nor takes,
      // and its remembered weight must survive the gesture so restoring
      // it brings back the size it had before it was folded.
      minimized: child.type === "group" && Boolean(child.minimized),
      visible: !isCollapsed(child),
    };
  });

  if (tracks.some((track) => !track)) {
    return;
  }

  const sashTracks = tracks as Array<NonNullable<(typeof tracks)[number]>>;
  const setOverride = horizontal ? setPaneWidthOverride : setPaneHeightOverride;

  // The seam is ONE boundary of a whole run: the side the pointer moves
  // toward gives up space, its seam partner first. When the partner hits
  // its floor the drag keeps going and takes from the partner's next
  // visible sibling, and so on — a row behaves like one workspace instead
  // of a set of unrelated boxes. Plans are absolute (from the sizes at
  // pointerdown), so every frame is a pure function of the pointer.
  const planFor = (requestedShift: number, allowCascade: boolean) => {
    const toward = requestedShift >= 0 ? 1 : -1;
    const targetIndex = toward > 0 ? aIndex : bIndex;
    // The partner is the nearest VISIBLE sibling (`aIndex`/`bIndex`), not
    // `target ± 1` — a hidden zone parked between them (the closed preview
    // pane) is display:none and must neither donate nor block.
    const partnerIndex = toward > 0 ? bIndex : aIndex;
    const target = sashTracks[targetIndex];
    const next = sashTracks.map((track) => track.initial);
    let remaining = Math.min(
      Math.abs(requestedShift),
      Math.max(0, target.max - target.initial),
    );
    let transferred = 0;
    let cascaded = false;
    // A tool rail is locally resizable at its own seam, but must not make
    // every unrelated seam in the row local-only. It also remains the
    // terminal donor when reached only after another regular track.
    const cascade = allowCascade && !target.collapseId;

    for (
      let donorIndex = partnerIndex;
      donorIndex >= 0 && donorIndex < sashTracks.length;
      donorIndex += toward
    ) {
      const donor = sashTracks[donorIndex];

      if (!donor.visible) {
        continue;
      }

      if (donor.collapseId && donorIndex !== partnerIndex) {
        break;
      }

      const take = Math.min(remaining, Math.max(0, donor.initial - donor.min));
      next[donorIndex] -= take;
      transferred += take;
      remaining -= take;

      if (take > 0 && donorIndex !== partnerIndex) {
        cascaded = true;
      }

      if (remaining === 0 || !cascade) {
        break;
      }
    }

    next[targetIndex] += transferred;

    return {
      cascaded,
      moved: Math.sign(requestedShift) * transferred,
      sizes: next,
    };
  };

  // One store commit on release: fixed zones get their px override
  // (sidebar semantics), the flex run gets weights. Clamped px → weights
  // so persisted weights match what's on screen.
  const commitPlan = (plan: ReturnType<typeof planFor>) => {
    const weights = [...node.weights];
    let weightsChanged = false;

    sashTracks.forEach((track, index) => {
      if (!track.visible || track.minimized) {
        return;
      }

      const px = Math.round(plan.sizes[index]);

      if (track.fixed) {
        if (px !== Math.round(track.initial)) {
          track.paneIds.forEach((id) => setOverride(id, px));
        }
      } else {
        weights[index] = Math.max(0.01, plan.sizes[index] / pxPerWeight);
        weightsChanged = true;
      }
    });

    if (weightsChanged) {
      setTreeSplitWeights(node.id, weights);
    }
  };

  // Nested sections also preview their inner zone wrapper, so snapshot it too.
  const styleSnapshots = [
    ...new Set(sashTracks.flatMap((track) => [track.element, track.zoneItem])),
  ].map((el) => [el, el.getAttribute("style")] as const);

  const restoreStyles = () => {
    styleSnapshots.forEach(([el, style]) => {
      if (style === null) {
        el.removeAttribute("style");
      } else {
        el.setAttribute("style", style);
      }
    });
  };

  // During the gesture the store is NOT written. setTreeSplitWeights /
  // setPaneWidthOverride each mint a new tree/pane-state object, and the
  // resulting commit walks every mounted pane — measured live on a real
  // 2-session layout: 31 commits across a 58-frame drag, 20.7fps, with
  // TreeNode at 490ms and Block/Ct re-parsing markdown for 620ms. The
  // store is written ONCE on release; during the drag the run is
  // previewed with inline styles on the same wrappers React sizes.
  //
  // Preview rules (learned the hard way — a wrong shape here left a
  // phantom gap where a hidden sidebar lived):
  //  - a FIXED track gets ONLY a flex-basis override. Its wrapper renders
  //    as `flex: 0 1 <track>`, so basis is the whole difference; grow and
  //    shrink stay React's.
  //  - every visible flex track is pinned to `0 1 <px>`. The plan keeps
  //    the run's total px constant, so no leftover gap can open.
  //  - hidden (display:none) and minimized tracks are left untouched.
  //  - cleanup: release restores the captured style attributes, then a
  //    real drag commits the store once and React re-renders from it.
  const previewPlan = (plan: ReturnType<typeof planFor>) => {
    sashTracks.forEach((track, index) => {
      if (!track.visible || track.minimized) {
        return;
      }

      const px = plan.sizes[index];

      if (track.fixed) {
        // Fixed tracks plan in zone space. A nested section's wrapper moves
        // by the zone's delta from its own width. For a direct group both
        // are one element, and the second write leaves it at `px`.
        track.element.style.flexBasis = `${track.wrapperSize + px - track.initial}px`;
        track.zoneItem.style.flexBasis = `${px}px`;
      } else {
        track.element.style.flex = `0 1 ${px}px`;
      }
    });
  };

  try {
    handle.setPointerCapture?.(pointerId);
  } catch {
    // Synthetic events.
  }

  document.body.style.cursor = horizontal ? "col-resize" : "row-resize";
  document.body.style.userSelect = "none";
  // Webview/iframe guests must not swallow the gesture — without this the
  // drag froze the moment the pointer entered the in-app browser, so the
  // seam could only shrink it a few px per press.
  const releaseGuests = guardGuestPointers();
  // Suppress :root geometry-var writes for the gesture (see geometry.ts —
  // each one restyles the whole document; they republish on release).
  beginSashDrag();

  // pointermove outpaces 60fps and each write relayouts the whole pane tree,
  // so coalesce to one apply per frame (rafCoalesce commits on cleanup).
  const resize = rafCoalesce(previewPlan);
  // A return drag stays local only after this gesture has actually crossed
  // a second donor. A one-pixel opposite wobble must not poison the real
  // forward movement that follows.
  let cascadeDirection: -1 | 1 | null = null;
  let lastPlan: null | ReturnType<typeof planFor> = null;
  let done = false;

  const onMove = (ev: PointerEvent) => {
    const shift = (horizontal ? ev.clientX : ev.clientY) - start;
    const direction = Math.sign(shift) as -1 | 0 | 1;

    const allowCascade =
      cascadeDirection === null || direction === cascadeDirection;
    lastPlan = planFor(shift, allowCascade);

    if (cascadeDirection === null && direction !== 0 && lastPlan.cascaded) {
      cascadeDirection = direction;
    }

    resize.push(lastPlan);
  };

  // Ends through several racing paths (pointerup, pointercancel, window
  // blur, lostpointercapture — releasePointerCapture below fires the
  // latter re-entrantly), so it must run exactly once.
  const cleanup = () => {
    if (done) {
      return;
    }

    done = true;

    try {
      try {
        resize.finish();
      } finally {
        restoreStyles();
      }

      if (lastPlan && lastPlan.moved !== 0) {
        // Dragged a tool panel down to its collapsed header? Fold the zone
        // to its rail instead of persisting a sliver — and DON'T write the
        // sliver size, so restoring brings back the size it had before.
        // Only a track THIS gesture took to its floor counts: an unrelated
        // rail already resting there must not cancel the commit.
        const collapsedSide = sashTracks.find(
          (track, index) =>
            track.collapseId &&
            track.initial > track.floor &&
            lastPlan!.sizes[index] <= track.floor,
        )?.collapseId;

        if (collapsedSide) {
          setTreeGroupMinimized(collapsedSide, true);
        } else {
          commitPlan(lastPlan);
        }
      }
    } finally {
      // Geometry vars re-enable AFTER the final store commit above, so the
      // release publishes exactly one fresh measurement.
      endSashDrag();
      releaseGuests();
      document.body.style.cursor = restoreCursor;
      document.body.style.userSelect = restoreSelect;

      try {
        handle.releasePointerCapture?.(pointerId);
      } catch {
        // Mirror.
      }

      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", cleanup, true);
      window.removeEventListener("pointercancel", cleanup, true);
      window.removeEventListener("blur", cleanup);
      handle.removeEventListener("lostpointercapture", cleanup);
      persistTree();
    }
  };

  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", cleanup, true);
  window.addEventListener("pointercancel", cleanup, true);
  window.addEventListener("blur", cleanup);
  handle.addEventListener("lostpointercapture", cleanup);
}
