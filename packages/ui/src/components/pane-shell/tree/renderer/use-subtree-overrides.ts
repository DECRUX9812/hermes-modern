/**
 * Narrow subscription to pane-size overrides for one split subtree.
 */

import { useCallback, useRef, useSyncExternalStore } from "react";

import { $paneStates, type PaneStateSnapshot } from "@/store/panes";

import type { TrackContext } from "./track-model";

/**
 * The size overrides for a fixed set of panes, referentially stable until one
 * of THEM changes. Sash drags churn `$paneStates` every frame; subscribing the
 * whole map would re-render every split — this narrows each split to its own
 * subtree via a signature-gated snapshot.
 */
export function useSubtreeOverrides(
  paneIds: readonly string[],
): TrackContext["overrides"] {
  const key = paneIds.join(",");
  const cache = useRef<{
    sig: string;
    value: Record<string, PaneStateSnapshot>;
  }>({ sig: "\0", value: {} });

  const snapshot = useCallback(() => {
    const all = $paneStates.get();

    const sig = paneIds
      .map(
        (id) =>
          `${id}:${all[id]?.widthOverride ?? ""}:${all[id]?.heightOverride ?? ""}`,
      )
      .join("|");

    if (cache.current.sig !== sig) {
      cache.current = {
        sig,
        value: Object.fromEntries(
          paneIds.flatMap((id) => (all[id] ? [[id, all[id]]] : [])),
        ),
      };
    }

    return cache.current.value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return useSyncExternalStore(
    (cb) => $paneStates.listen(cb),
    snapshot,
    snapshot,
  );
}
