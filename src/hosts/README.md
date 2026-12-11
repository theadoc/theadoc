# Hosts

theadoc is one app; a host runs it. Each build target (`src/targets.mjs`)
picks a host: the build copies `src/hosts/web/` to the output root, then the
target's own folder over it. Pages import the host's modules by name, never
from this folder.

| Target | Build | Host |
| --- | --- | --- |
| web | `npm run build` → `dist/` | the website and installable app (PWA) |
| desktop | `npm run build:desktop` → `dist-desktop/` | theadoc-desktop's Electron shell and local backend |
| dev | `npm run build:dev` → `dist-dev/` | the web host with every view and stubbed capabilities |

## The interface

- `storage.mjs`: the learner's records and session: `session`, `login`,
  `logout`, `listNotes`, `addNote`, `deleteNote`, `skipQueue`, `listCards`,
  `saveCard`, `deleteCard`, `readEvents`, `saveEvent`, `readOpened`,
  `markOpened`, `clearOpened`, `listDevices`, `signOutDevice`, `removeAccount`.
  The web host keeps them in the Olymp replica (IndexedDB) when signed in and
  in guest stores otherwise.
- `service.mjs`: where the host reaches Olymp (`origin` for sessions and the
  relay, `http` for the SDK's HTTP calls), `prepare()`, which runs before sync
  starts (desktop imports its earlier SQLite store once), and `mirror`, the
  plain-file copy where the host has local files.
- `capabilities.mjs`: `host` (the target's name) and `capabilities`, the
  optional powers a page may use: `localLLM` (a local model) and `fs` (local
  files). A page shows a flow that needs one only when it is `true`.

## Which views and pages a target builds

A view's `view.yml` may set `platforms` (from `web`, `desktop`; default both)
and `requires` (capabilities it cannot work without). A target builds a view
when it is on the target's platforms and the target provides every required
capability (`provided` in `src/targets.mjs`); dev builds everything.
