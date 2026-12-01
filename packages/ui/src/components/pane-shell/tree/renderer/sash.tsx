/**
 * Presentational resize sash for a tree split boundary.
 */

import type { PointerEvent as ReactPointerEvent } from "react";

import { cn } from "@/lib/utils";

export function Sash({
  disabled,
  horizontal,
  onDoubleClick,
  onPointerDown,
}: {
  disabled?: boolean;
  horizontal: boolean;
  onDoubleClick?: () => void;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      className={cn(
        "group absolute z-20 [-webkit-app-region:no-drag]",
        // Grab band lives entirely in the trailing pane. A 1px overlap into
        // the leading pane (the previous asymmetric band) still stole the
        // Windows overlay-scrollbar hit target on the chat — only ~3px of
        // thumb remained clickable (#99867). The sash stays 8px wide, all
        // on the sidebar/tool side of the seam.
        horizontal ? "inset-y-0 left-0 w-[8px]" : "inset-x-0 top-0 h-[8px]",
        disabled
          ? "pointer-events-none"
          : horizontal
            ? "cursor-col-resize"
            : "cursor-row-resize",
      )}
      data-sash-overlap="trailing"
      onDoubleClick={disabled ? undefined : onDoubleClick}
      onPointerDown={disabled ? undefined : onPointerDown}
      role="separator"
    >
      {/* Persistent hairline: same token as PaneShell's divider sash
          (--ui-stroke-secondary) so every seam — vertical or horizontal —
          reads identically. Sits at 0.1 so seams recede into the surface,
          and comes up to full on hover alongside the thicker grab band. */}
      <span
        className={cn(
          "absolute bg-(--ui-stroke-secondary) opacity-10 transition-opacity duration-100 group-hover:opacity-100",
          horizontal
            ? "inset-y-0 left-[1px] w-px -translate-x-1/2"
            : "inset-x-0 top-[1px] h-px -translate-y-1/2",
        )}
      />
      {!disabled && (
        <span
          className={cn(
            "absolute bg-(--ui-sash-hover-border) opacity-0 transition-opacity duration-100 group-hover:opacity-100",
            horizontal
              ? "inset-y-0 left-[1px] w-(--vscode-sash-hover-size,0.25rem) -translate-x-1/2"
              : "inset-x-0 top-[1px] h-(--vscode-sash-hover-size,0.25rem) -translate-y-1/2",
          )}
        />
      )}
    </div>
  );
}
