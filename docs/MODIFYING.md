# Modifying Hermes Modern

A short, plain-language guide to changing the desktop product.

## The big picture

This repository is one product with four ownership lanes. Keep behavior in the
lane that owns it instead of patching across the lanes:

| Part | Where | What it owns |
|---|---|---|
| Backend input | `backend/` | Pinned Hermes fork and upstream compatibility surface |
| Web UI | `packages/ui/` | The canonical React renderer you see in browser and desktop shell |
| Sidecar | `packages/hermes_plus/` | `hermes-plus serve`, bridge adaptation, plus-only RPC/HTTP and storage |
| Desktop shell | `shell/` | Tauri window/process ownership, payload installation and packaging |

The sidecar still talks to Hermes through a narrow adapter/bridge boundary.
That boundary is intentional: it keeps fork compatibility testable and stops
product behavior from scattering through the backend input.

**Rule of thumb:** put new desktop behaviour in `packages/ui`, the sidecar/plugin boundary in `packages/hermes_plus`, or the pinned backend only when the behavior genuinely belongs upstream of the desktop shell.

## Changing the UI

1. Edit files under `packages/ui/src/` directly; it is the canonical renderer in this monorepo.
2. Run the checks:
   ```sh
   cd packages/ui
   npm run typecheck
   npm test            # vitest, the "ui" project
   ```
3. Build the static site:
   ```sh
   npm --prefix packages/ui run build:webapp      # output: packages/ui/dist-webapp
   ```

`packages/ui/src` is no longer refreshed from another checkout. The former
fork-sync overlay has been folded into the source tree, so there is only one
place to change renderer behavior.

## Previewing on a test port (never on the live port)

Use a throwaway home, so your real sessions and settings are untouched:

```sh
cp -a ~/.hermes ~/.hermes-preview          # once; or start from an empty dir
HERMES_HOME=~/.hermes-preview hermes-plus serve \
    --host 127.0.0.1 --port 9140 --auth token \
    --ui-dir packages/ui/dist-webapp
```

Open the printed URL. Stop it with Ctrl-C. Delete `~/.hermes-preview` when you are done.

For a hot-reloading dev server while you edit: `npm --prefix packages/ui run dev` (port 5174).

## Shipping a change

```sh
scripts/check-no-personal-data.sh            # must pass before every push
uv build --wheel packages/hermes_plus --out-dir dist
HERMES_PLUS_SOURCE=dist/hermes_plus-*.whl ./install.sh   # reinstall locally
hermes-plus doctor
```

Then restart whatever runs `hermes-plus serve` (for example its systemd unit), and reload the page.

## Updating stock Hermes

Use the normal updater: `hermes update`, or the update chip in the app. Afterwards:

```sh
hermes-plus doctor        # confirms the bridge plugin and sidecar still fit the new version
```

To try a new Nous release before updating a real install, run
`scripts/check-nous-release.sh <tag>`. It installs the add-on on that release in a temporary
home and smoke-tests `serve`. This step is optional.
