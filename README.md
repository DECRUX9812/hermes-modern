# Hermes Modern

Modern Bot Mode as one buildable product repository: coworkers you can watch,
steer, and hand work to, packaged as a Tauri desktop app.

This repository consolidates the three Hermes rebuild workstreams that were
previously split across separate repositories:

| Path | Source snapshot | Role |
| --- | --- | --- |
| `backend/` | `DECRUX9812/hermes-agent` at `f1a2d7dfa75f00a758d539bce93e8620444989e4` | current Modern Bot Mode Hermes fork, pinned as the backend input |
| `packages/`, `proof/`, `install.sh`, `docs/` | `DECRUX9812/hermes-desktop-plus` at `ccae687a24c52235502deec259be7f6f81e360f7` | additive desktop UI and Python sidecar architecture |
| `shell/` | `DECRUX9812/hermes-tauri` at `280adaa1168a056c7eed3a229d8be59697afb6f3` | Tauri shell, payload resolver, installer, and packaging workflow |

The source snapshots are exact `git archive` imports of those commits, without
build artifacts. The original repositories remain useful as history references,
but new product work should happen here.

## Direction

1. Ship the current Modern Bot Mode product first.
2. Keep `backend/` as a pinned input until the upstream-sync lane is planned;
   do not casually fork-patch new behavior there.
3. Prefer the additive sidecar/UI architecture in `packages/hermes_plus` and
   `packages/ui` for new desktop behavior.
4. Use `shell/` for desktop packaging and process ownership.
5. Consolidate duplicate UI behavior deliberately; do not assume the fork UI
   and Desktop Plus UI are interchangeable yet.

## Repository layout

- `backend/` — pinned Modern Bot Mode fork of Hermes Agent.
- `packages/hermes_plus/` — Python sidecar, Hermes bridge adapter, RPC surface.
- `packages/ui/` — browser/desktop web UI workspace.
- `shell/` — Rust/Tauri workspace and payload packaging scripts.
- `proof/` — architecture and behavior proofs inherited from Desktop Plus.
- `docs/` — product and setup documentation inherited from Desktop Plus.

## Initial development commands

Desktop Plus UI and sidecar:

```sh
npm ci
npm --prefix packages/ui run build:webapp
```

Tauri shell checks on a Unix-like Rust environment:

```sh
cd shell
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
```

The payload builder is still Unix-oriented and currently lives at
`shell/scripts/build-python-payload.sh`. It discovers the monorepo inputs at
`backend/`, `packages/hermes_plus/`, and the canonical prebuilt renderer at
`packages/ui/dist-webapp/`; external inputs can still be selected with
`HERMES_PIN`, `HERMES_PLUS_SRC`, and `HERMES_UI_DIST`.

After building the renderer, the Linux payload slice is:

```sh
npm ci
npm --prefix packages/ui run build:webapp
shell/scripts/build-python-payload.sh --slim
shell/scripts/pack-payload.sh --level 3
```

The archive lands in `shell/src-tauri/payload/` and is intentionally ignored by
git. The Shell workflow validates this path from a clean checkout and then uses
the archive to compile the bundled Linux Tauri desktop app. `pack-payload.sh`
requires a Python 3.14+ interpreter with `compression.zstd`; for local builds,
put the payload interpreter's `bin/` directory on `PATH` before packing.

## Status

The canonical product lane is now monorepo-native:
UI → Python payload → payload archive → Linux desktop bundle. The payload and
archive portions have been proven locally; the Shell workflow is the clean-room
gate for both them and the bundled Linux compile. Windows and macOS release
bundles, updater signing/metadata, installer identity migration, and the
remaining feature-parity extraction are still open product work.
