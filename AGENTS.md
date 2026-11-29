# Hermes Modern — repository guide

This repository is the single active home for the Modern Bot Mode desktop rebuild.
The legacy `hermes-agent` fork, `hermes-desktop-plus`, and `hermes-tauri`
repositories are history references only unless the user explicitly says otherwise.

## Boundaries

- `backend/` is a pinned Hermes fork input, not the preferred place for new product behavior.
- `packages/hermes_plus/` and `packages/ui/` own the additive sidecar and browser UI architecture.
- `shell/` owns Tauri packaging, process supervision, payload installation, and shell configuration.
- Do not patch stock Hermes behavior into Desktop Plus; use the bridge/plugin boundary or the pinned backend deliberately.
- Do not commit generated payloads, virtualenvs, `node_modules`, `dist-webapp`, Rust `target/`, or installer artifacts.

Each imported tree keeps its own more specific `AGENTS.md` where present. Read the
nearest file before editing that subtree, especially `backend/AGENTS.md`.

## Validation expectations

- Rust shell: `cd shell && cargo fmt --all -- --check && cargo clippy --workspace --all-targets --locked -- -D warnings && cargo test --workspace --locked`
- UI: `npm ci && npm --prefix packages/ui run build:webapp`
- Python sidecar: use the repo's existing test tooling in `run-tests.sh` / `packages/hermes_plus` rather than mutating a Hermes installation with raw pip or uv.
- Backend: follow `backend/AGENTS.md`; use its test runner, never bare pytest.

## Consolidation rule

When moving behavior across trees, move the tests and documentation with it and
update the root README in the same change. Do not leave two active implementations
of the same product behavior without naming the canonical one.
