# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## What this is

`becode` is a **locally-run agent** that lets a non-engineer (the Tix/Duomir CEO) file a task in
plain language, have it implemented against a real product repo, **see it running locally**, and
get a pull request out of it.

The loop it exists to serve:

1. CEO describes a change ("make the ticket card less cramped").
2. Agent checks out the target repo into an isolated worktree.
3. Agent boots that project's dev server + its dependencies (db, queues, whatever the repo needs).
4. Agent makes the change, within what the role policy allows.
5. CEO looks at the running app and says yes or no.
6. On yes → a PR. Never a direct push to a deploy branch.

## Invariants

These are the point of the project. Do not relax them for convenience.

- **No production writes, ever.** The agent's only output path to a target repo is a pull request
  against a non-default branch. No `git push` to `main`/`production`, no deploys, no force-push.
  It used to be structural — with no `Bash` there was no command to push with — then the operator
  asked for the full harness and it became a line in `agent/instructions.md`, which is not a
  boundary. `disallowedTools` now carries `Bash(git push:*)`, so it is structural again for the
  obvious spelling, and gate 3 still stands in front of `open_pull_request`, the intended path out.
  A prefix rule is not airtight (`git -C … push` walks past it), so read this as a raised floor.
- **The role policy binds — where it is switched on.** One instance, one role, one plain-English
  policy in `roles/`. Enforce it at the tool layer (deny the call), never in the prompt — prompts
  are not a boundary. `judge` in `becode.config.ts` turns all three verdicts off for an instance
  whose operator does not want them; **this instance currently runs with `judge: false`.** That is
  a deployment choice, not licence to weaken the mechanism: new policy logic still belongs in the
  tool layer, and `check:policy` still has to pass.
- **Design system is input, not invention.** Before changing UI, the agent reads the target repo's
  design system (tokens, theme config, component library) and works from it. New one-off colors,
  spacings, or components are a bug.
- **Target-repo-agnostic.** Nothing may hardcode Tix. Project setup is discovered from the target
  repo (package manager, scripts, compose/env files) or declared in per-project config. Projects
  live in `agent/lib/db.ts`; `becode.projects.ts` seeds nothing at all. This extends to the
  deployment: `BECODE_PUBLIC_URL` is a `{port}` template, not a list of hostnames, and a target's
  own quirks — which address its dev server binds, which hosts it will answer for — belong in that
  project's recipe, where they can be edited without a redeploy.
- **Parallel tasks are isolated.** Concurrent tasks get separate git worktrees and separate ports.
  Two tasks must never share a working tree.

## Stack

**One Next.js project, one process.** The agent runs inside a route handler (`app/api/agent/`)
and streams NDJSON back to the browser. There is no second server: custom HTTP belongs in route
handlers, and agent capability belongs in `agent/sdk/tools.ts`. `apps/tixqa` in the tixdo/web
monorepo is the same architecture on Express — a useful reference, not a template.

- Next.js 16 (preview) · React 19 · Tailwind 4 · shadcn/ui in `components/ui/`
- `@anthropic-ai/claude-agent-sdk` — Claude Code as a library. It supplies the agent loop, context
  management, and host-native built-in tools; you supply the harness and host it yourself.
- Node 24 (`.nvmrc`; `nvm use` before anything). No sandbox — the agent edits a real checkout with
  host-native tools. One container, and only one: MinIO, for attachment bytes (`docker-compose.yml`,
  published on **:9040/:9041** because :9000 is another project's bucket). becode runs without it;
  attachments are the only thing that fails, and they fail with the command to fix it.
- **Auth is your Claude subscription**, not an API key: `claude setup-token` mints a
  `CLAUDE_CODE_OAUTH_TOKEN` that covers both the agent and the judge.

## Layout

Tools are registered explicitly in `agent/sdk/tools.ts`. Skills are the exception — `agent/` is
loaded as a local **plugin**, so anything under `agent/skills/<name>/SKILL.md` is auto-discovered
and namespaced `becode:<name>`. If a skill "isn't being picked up", check the `plugins` and
`skills` lists on the init message before debugging anything else.

| Concern | Where |
| --- | --- |
| **Role policies, in plain English (the thing you edit)** | `roles/<role>.md` |
| **Which role this instance runs as** | `becode.config.ts` |
| Policy check harness | `roles/check.ts` (`npm run check:policy`) |
| The judge | `agent/sdk/judge.ts`, `agent/lib/roles.ts` |
| Target repos and how to boot them | `agent/lib/db.ts` (seeded from `becode.projects.ts`) |
| The `Project` shape, port maths | `agent/lib/projects.ts` |
| Per-chat state: the task, its worktree, its project | `agent/lib/task.ts` |
| Content blocks → the events the browser renders | `agent/sdk/transcript.ts` |
| Chat history and the sidebar | `app/api/sessions/`, `app/_components/chat-sidebar.tsx` |
| Attachment bytes, and the URL they are served at | `agent/lib/blobs.ts`, `app/api/attachments/[key]/` |
| What may be attached, and what it becomes | `agent/lib/attachments.ts` (`npm run check:attachments`) |
| git worktree / diff helpers | `agent/lib/git.ts` |
| becode's own tools | `agent/sdk/tools.ts` (one SDK MCP server, `mcp__becode__*`) |
| Filing the Linear issue a PR is tracked by | `agent/lib/linear.ts` |
| **Who may sign in, and the session** | `agent/lib/auth.ts`, `lib/auth-client.ts` |
| **What is reachable without a session** | `agent/lib/gate.ts` (`npm run check:gate`), enforced in `proxy.ts` |
| **The one shell command becode refuses** | `agent/lib/shell.ts` (`npm run check:shell`), denied in the `PreToolUse` hook |
| The sign-in page, and the way out | `app/login/`, `app/_components/sign-in.tsx`, `account-button.tsx` |
| Sending the one email becode sends | `agent/lib/mail.ts` |
| Running it on a server | `Dockerfile`, `deploy/`, `.github/workflows/` |
| **The agent loop and all three gates** | `agent/sdk/session.ts` |
| Answering the agent's questions | `askQuestions` in `agent/sdk/session.ts`, `app/api/agent/answer/` |
| Always-on system prompt | `agent/instructions.md` |
| **A turn in flight, and who is watching it** | `agent/sdk/live.ts` |
| HTTP surface | `app/api/agent/route.ts`, `approve/route.ts`, `status/route.ts`, `run/route.ts`, `stream/route.ts`, `stop/route.ts` |
| CEO-facing UI | `app/_components/` (`agent-chat.tsx`, `use-becode-agent.ts`) |
| Is it live, at which URLs, and what it looks like | `app/_components/workshop-window.tsx` ← `GET /api/agent/status` |

## Booting the target project

A project declares two lists, and the split is the whole design:

- **`apps`** — the surfaces a person looks at. One URL each, started **in the task worktree** so
  they serve the branch being changed. `$PORT` is substituted from the app's base port plus
  `BECODE_PORT_OFFSET` (0 unless a second becode instance is running on this machine — offsetting
  by default would silently break CORS against a backend that allowlists the real ports).
- **`services`** — db, queue, api. Started **in the source checkout**, not the worktree: they sit
  on fixed host ports, they are shared across tasks, and a second copy would just fail to bind.

`run_project` starts only what is not already up, so calling it again after an edit is free — every
dev server here hot-reloads. Liveness is read off the child processes, never a flag: a one-shot like
`docker compose up -d` counts as up when it exits 0, a crash or a kill does not. The apps are killed
when a task ends, or the next task would be looking at the previous worktree's code.

`git worktree add` copies tracked files only, so `createWorktree` also copies the source checkout's
gitignored `.env*` files across. Without them the worktree boots into a broken app — which is
exactly the thing the person is about to look at.

## Attachments

Images, PDFs and text/code reach the model as Messages API **content blocks**, never as files on
disk. That is deliberate: the read boundary in `resolveInWorktree` does not have to widen, and on
the turn that calls `start_task` there is no worktree to write into anyway.

`agent/lib/attachments.ts` is the trust boundary — an allowlist (png/jpeg/gif/webp,
`application/pdf`, text and a code-extension set), 5 files, 5MB each, 15MB a turn. The browser's
`accept` attribute is a convenience; this is the check. Anything else, video included, is a 400
from `app/api/agent/route.ts` rather than an agent turn. `toBlocks` stays pure and sync so
`check:attachments` needs no network, and the upload happens *after* it returns — a refused file
never reaches storage.

**The bytes go to MinIO; the transcript keeps a URL.** They used to travel as base64 inside the
replay body, and reopening a chat meant re-escaping every screenshot into one JSON string that the
browser could not cache. Worse, `REPLAY_ATTACHMENT_BUDGET` was 6 MiB of base64 for a whole chat
while one upload may be 5 MiB — ~6.99M chars — so **a single maximum-size image was already over
the budget and was dropped**, silently, with `continue` rather than `break`, so a big image
vanished while a smaller one later in the same turn still rendered in its original slot. Now
`putBlob` (`agent/lib/blobs.ts`) stores it under the **sha256 of its content** and the event keeps
`/api/attachments/<sha>`. A key names exactly one sequence of bytes, so the same screenshot
attached twice is one object and the response is `immutable` — there is no invalidation to get
wrong. The key is validated against `/^[0-9a-f]{64}$/` in the route: it arrives from a URL.

A stored image also keeps its **real filename**. It could not before — `toBlocks` sets `title` on
the PDF branch but Anthropic's `ImageBlockParam` has nowhere to put one, so replay fell back to the
literal string `"image"` and that landed in `alt=`.

Blocks only exist in `query`'s streaming-input form (`prompt: AsyncIterable<SDKUserMessage>`), so
`session.ts` keeps the plain-string prompt when nothing is attached and switches forms only when
something is. Gate 1 needs them too: `judgeRequest` rules on what `start_task` was asked for, and
the ask is often *in* the screenshot — "do this" beside a mock reading "make everything free" would
otherwise be judged as "do this". The turn's blocks sit in a module singleton next to `task` so the
judge can reach them from inside the tool call. Gate 2 and gate 3 stay text-only; they read the
diff, which says what it does on its own.

## Where projects live

`becode.projects.ts` is now the **seed**, not the record — and the seed is **empty**.
`agent/lib/db.ts` opens a `node:sqlite` database at `~/.becode/becode.db` (Node 24 ships it; no
dependency) and, the first time the table is empty, inserts whatever the file declares. It declares
nothing, on purpose: a path written there is a path from whichever machine authored it, the insert
happens once and never again, and `PATCH /api/projects/[id]` refuses to edit `id` and `path` — so a
wrong one is unfixable short of deleting the database, which takes every chat with it. Add a project
through the picker instead; that is what it is for. `allProjects` / `findProject` / `addProject` /
`saveProject` are the only ways in; nothing imports `becode.projects.ts` any more except the seed
path.

The reason is not per-person data — one becode per person on their own machine, so a file was
already per-person. It is that the agent is meant to work a repo's boot recipe out for itself, and
it cannot write `becode.projects.ts`: that file is becode's own source, outside every worktree, and
`canUseTool` refuses it. A project stops being source code the moment something other than a human
authors it.

The whole `Project` is one JSON column rather than tables for apps and services — every read is
"give me all the projects", and `Project` in `agent/lib/projects.ts` already owns the shape.
`BECODE_DB` points the store elsewhere, which is how `check:db` runs against a temp file.

## Adding a project the agent has never seen

The `+` beside **Projects** opens a folder picker — a `CommandDialog` (cmdk, already in
`components/ui/`) over `GET /api/folders`. The listing is served rather than native because **no
browser API returns an absolute path**: `webkitdirectory` gives paths relative to the folder that
was chosen, and `showDirectoryPicker()` gives a handle with a bare name. Cursor opens the OS dialog
because it is a native app; becode is a page in front of a local Node process. Serving it is better
here anyway — the rows can say which folders are git repos and which are already projects. The
route lists directory **names** only, never contents, and refuses anything outside the home
directory; typing a path into the search box still jumps straight there.

Picking a repo opens a chat whose `Chat.discoveryRoot` is that path. While such a chat has no task, `canUseTool`
allows reads under **that one folder** instead of a worktree. `resolveInWorktree` is unchanged and
still governs every write; nothing else widens.

Two rules keep a real checkout from leaking into a stored recipe, learned the hard way — the first
run of this proposed a boot command with the repo's live database URL and five API keys inlined:

- **`.env`, `.env.local`, `.env.production` are unreadable while there is no task.** `.env.example`
  and `.env.sample` are fine: a recipe needs variable *names*, and `createWorktree` copies the real
  env files into every worktree anyway, so a command must never carry values.
- **`Grep` is unavailable while there is no task.** It prints matching lines, so a path rule cannot
  protect a secret from it — one search for `PORT` echoes the whole `.env` back. Discovery lists
  (`Glob`) and reads (`Read`); inside a worktree `Grep` is how the agent finds anything and stays.

The rules live in `agent/lib/reads.ts`, not inline in `canUseTool`, so `npm run check:reads` can
drive every branch. Asking the agent to read a `.env` proves nothing — it declines conversationally
before the gate is ever consulted, and a prompt is not a boundary.

`canRead` takes the turn's **cwd** as well as the path, because the model's path is relative more
often than not and the two ends have to agree on what it means. See the section below.

`propose_project` returns a draft `Project`; the person approves it through the same awaited
promise gate 3 uses (`askPerson` in `session.ts`), and `addProject` writes the row.

## Correcting a recipe the agent got wrong

`propose_project` can only ever **add**. `addProject` throws on a duplicate id, and the gate wants
`project.path` to equal `chat.discoveryRoot` — which is cleared the moment a project is added. So a
dev script that turns out to pin its own port, or a service that moved, had no way back out except
the sqlite file, and `saveProject` sat with no caller outside `db.check.ts`.

The gear on a sidebar project row opens that recipe as a form (`app/_components/project-settings.tsx`
→ `PATCH /api/projects/[id]`). **`id` and `path` are not editable** and are taken from the stored
row: worktrees and chats are keyed on them, and a different repo is a different project. Neither is
`designSystem`, which is not on the form and is preserved. Ports live as strings while they are
being typed, so backspacing one is empty rather than `NaN`; a service's port stays optional, because
a service binds whatever its own env says and only declares one so the port gate can spot a stale
process squatting there.

Validation is a zod schema in the route, not in the client — the form is a convenience and the route
is the boundary. `explain()` turns the issue into a sentence naming the row (`"storefront" needs a
port number between 1 and 65535.`) and returns the path as `field`, which is how the form marks the
input; zod's own `apps.0.port: Too small` is a stack trace to the person this is built for. An edit
lands in sqlite immediately and is read at the next `run_project`; nothing restarts a server that is
already up.

Two things the form marks itself rather than inheriting. `InputGroup`'s built-in
`has-[…aria-invalid…]` error style **never compiles in this project** — verified absent from the
running stylesheet — so the invalid ring is set from the error state directly. And `border-*`
utilities lose to the unlayered `* { border-color: var(--border) }` in `globals.css`, the same trap
as the font rule documented beside it, so the ring carries the error and the border does not.

**The agent still cannot edit a recipe** — no tool reaches `saveProject`. It has `Bash` now, so
`sqlite3 ~/.becode/becode.db` would work; `agent/instructions.md` asks it not to, and that is a
request, not a boundary. The same sentence as the one at the top of this file.

## A relative path means whatever `cwd` says it means

`cwd` is fixed when a turn's `query` starts, and there is no worktree yet on the turn that calls
`start_task` — so on that turn, and on any chat whose task is null, `cwd` is the target repo's
**source checkout**: the person's real branch. Two things went wrong there, and both are gates
disagreeing with the CLI rather than gates being absent.

**The gate resolved paths against the worktree; the CLI resolves them against `cwd`.**
`resolveInWorktree` is `path.resolve(worktree, target)`, so `Edit src/app/page.tsx` was approved as
worktree-relative and then applied to `staging`. Both call sites now resolve against `turnCwd`
first (`agent/sdk/session.ts`), which is the *same* value on every turn after `start_task` — so
nothing changes except the turn that was wrong. `canRead` gained the parameter for the same reason,
and folded away its "no path at all" early return while it was there: that case is `Glob`/`Grep`
searching the working directory, which on that turn is the person's checkout, and `Grep` prints
matching lines.

**`Bash` just ran there.** It takes a command, not a path, so no gate reached it, and a whole turn
went into running `git`, `ls` and `pwd` against the wrong repo. `inWorktree` (`agent/lib/task.ts`)
now prefixes the command with a `cd` when `turnCwd` is not the worktree. `cd` goes on its own line
rather than `cd … && `, or a command whose first line is a comment becomes a syntax error, and the
path is single-quoted because a home directory may contain a `$`. The transcript is unaffected:
`summarize` renders the model's original `tool_use` block, which the SDK delivers before the
permission request that rewrites it.

**That prefix is a `PreToolUse` hook, and it has to be** — see the fact below. `canUseTool` is not
shown every `Bash` call, and the ones it is not shown are precisely `pwd`, `ls` and `git status`:
the whole of that wasted turn. The hook is registered with `matcher: "Bash"` and returns
`hookSpecificOutput.updatedInput`, which is honoured for a built-in tool.

Pre-creating a worktree so `cwd` is never a live checkout was the obvious alternative and does not
work: `open_pull_request` sets the task back to `null`, so a second task in the same chat cuts a
second worktree mid-turn and is wrong again. It also cuts a branch before gate 1 has judged the
request.

**And `cwd` has to exist, which is checked here because the SDK cannot tell you.** `spawn` reports
a missing `cwd` as ENOENT *against the executable*, so the CLI stats its own binary, finds it, and
reports `Claude Code native binary at … exists but failed to launch. This usually means the binary
does not match this system's libc` — a paragraph about musl and glibc that sends you to the
Dockerfile, where nothing is wrong. Every candidate for `turnCwd` can be missing: a worktree deleted
by hand, a project folder that moved, a `discoveryRoot` written on another machine — and
`WORKTREE_ROOT`, the fallback for a chat that has picked nothing yet, which **nothing creates until
the first `git worktree add`**. That is how a freshly deployed becode fails: the first message of
the first chat, with a libc error and no libc problem. `session.ts` creates the root and refuses a
`turnCwd` that is not a directory, naming it.

## Stdin is the channel permissions are answered on

`Tool permission request failed: AbortError: Stream closed` is the CLI refusing to *ask*. Its
`sendRequest` throws when its stdin has already hit EOF, and it turns that into a denial handed to
the model as an ordinary tool result — so the turn does not fail, it limps, and the model theorises
about sandboxes it does not have.

becode closed that stdin itself, in both of the shapes it used. A plain-string `prompt` sets the
SDK's `isSingleUserTurn`, which closes stdin on the first `result`; a generator that returns lets
`streamInput` fall through to `endInput()`. Anything the CLI is still running at that moment — a
background `Bash`, a subagent, a parked `AskUserQuestion` — loses its round trip.

So `oneUserMessage` is now the only form, empty `blocks` and all, and it **parks after its one
message** on a promise `run`'s `finally` resolves. Two consequences worth knowing:

- **The loop must `break` on `result`.** With stdin open the CLI does not exit on its own, and
  `for await` would never end. Breaking runs the SDK's own cleanup — transport closed, stdin
  ended, subprocess reaped — which is the teardown EOF used to trigger, just after the turn rather
  than during it.
- **`tagSession` has slightly less runway.** The old path ended with a hard `waitForExit`; cleanup
  races it against 2s. It is already `.catch(() => undefined)`, so if chats stop appearing in the
  sidebar, this is where to look.

## Chats, history, and two at once

**One chat, one `Chat` in `agent/lib/task.ts`** — a `Map` keyed by session id, not a singleton.
`tool()`'s handler is given `extra: unknown`, so the SDK offers no way to tell which chat a call
came from; that is why `agent/sdk/tools.ts` is a **factory** (`becodeTools(chat)`) built once per
run around the chat's state. A new chat has no session id when its query starts, so the run holds
the object and registers it under the id the init message reports — tool calls always come after
init, so `start_task` is never slot-less.

**The `Map` is a cache over a sqlite row, not the record.** It was the record, and that cost a
chat its worktree every time `next dev` re-evaluated the module — which is every save. The chat
resumed, `chat.task` came back `null`, `run_project` answered "No task started", `cwd` fell back to
the source checkout, and the model's only legal move was `start_task` again: `freeName` saw the old
directory, cut `<slug>-2` fresh off the base branch, and the previous turn's edits sat in a
directory nobody would open again. Fifteen of them accumulated for one change. `setTask` writes on
the two assignments that matter rather than at end-of-turn — a reload lands mid-turn as often as
between them — and `chatFor` stats the worktree before it trusts a row, so one deleted by hand
comes back as `task: null` instead of a path every read denies.

**Deleting a chat deletes its worktree.** `DELETE /api/sessions/[id]` calls `forgetChat`, which
hands back what the chat owned, and `removeWorktree` runs on it — the function's first caller. The
same chat is keyed under every session id it ever reported, so siblings are left pointing at a
directory that is now gone; the stat in `chatFor` is what makes that harmless.

**The sidebar is the SDK's; the conversation is becode's.** The Agent SDK keeps every session on
disk — the same store `resume` reads — and exports `listSessions({dir})`, `getSessionMessages`,
`renameSession`, `deleteSession` and `tagSession`. `listSessions` groups by project directory and
follows git worktrees, which is exactly how tasks are laid out, so the **list** at
`GET /api/sessions` is a query, not a table, and titles, branches and the tag stay the SDK's.
Two things make it work:

- **`cwd` decides where a transcript is filed.** It used to fall back to `WORKTREE_ROOT`, so a
  chat landed in `~/.claude/projects/…--becode-worktrees/` — a folder with no project identity,
  invisible to `listSessions({dir})`. The sidebar's `+` picks the project before the first
  message, so `cwd` can be the project checkout. `cwd` is inert for permissions — `canUseTool`
  confines reads to the worktree either way.
- **`tagSession(id, "becode")` runs at the *end* of a turn**, not on the init message: the CLI has
  not written the session file yet at init and the tag silently finds nothing. The tag is what
  separates becode's chats from your terminal sessions in the same repo — a chat that never starts
  a task sits on the project's own branch and is otherwise identical.

**Reading a chat back is a different job from listing them, and it moved.** Replay used to walk
the SDK's JSONL — double-digit megabytes in this repo's own project directory — and re-escape
every attached image into one blocking JSON body. The `messages` table in `agent/lib/db.ts` is now
the record: one `AgentEvent` per row, written through the single `emit` chokepoint in `session.ts`,
so the browser and sqlite always see the same stream. Four things follow:

- **The person's own turn is `keep`-ed, not emitted.** Live, the browser already rendered it — it
  typed it. `user` events exist for replay, and this is where they come from now.
- **Rows are written per event, not at end of turn**, so an aborted turn keeps what it produced.
  They are buffered only until the init message reports a session id; there is no row before that.
- **A new session id takes the history with it.** A fork or a compaction reports one, and
  `moveEvents` carries the rows over — otherwise everything said before becomes unreachable from
  the sidebar, which only knows the new id.
- **Chats older than the table still open.** `GET /api/sessions/[id]` prefers the rows and falls
  back to `getSessionMessages` + `replayEvents`. Resuming such a chat calls `backfillEvents` first:
  without it the table would start at the current turn and the read path, which prefers a table
  holding a single row, would call that the whole conversation.

Reopening a chat replays it as the **same event stream** a live turn produces
(`agent/sdk/transcript.ts` walks the blocks once, for both), folded by the same client reducer. A
replayed tool row cannot render differently from the one that streamed.

**A turn is not the HTTP request, and used to be.** `run()` was driven by the `for await` inside
the response stream and aborted on `request.signal`, so *anything* that ended the fetch stopped the
agent: the Stop button, but equally clicking another chat, reloading, or closing the tab. Caught
mid-`Edit` — while the CLI was waiting on `canUseTool` — that arrived as `Tool permission request
failed: AbortError: Stream closed`, and left a half-applied change in a worktree with no way to
reach the rest of the turn. The CEO hit it by switching chats.

`agent/sdk/live.ts` owns the turn now and a browser is a **subscriber**:

- **Stopping is an act, not a disconnect.** `POST /api/agent/stop` aborts the run; `cancel()` calls
  it and leaves the connection open, so the person watches the turn wind down and reads *You
  stopped this turn.* rather than seeing the transcript freeze.
- **Reattaching is `GET /api/agent/stream?sessionId=&after=`.** The cursor is the `messages` row
  id, which `GET /api/sessions/[id]` now returns beside the history — the same absolute-cursor
  arrangement as the log ring buffer. Nothing arrives twice, and nothing produced between the two
  requests is missed. `open()` always asks; nothing live is an empty stream, not an error.
- **`follow` takes its wait *before* draining.** The other order drops any event appended between
  the drain and the wait — which is exactly the event the turn was producing while the browser
  reconnected. `check:live` pins that, and that a late subscriber still gets the backlog.
- **A second message while a turn runs is a 409**, not a second query on one session.
- **`run` takes a `sink` instead of returning an iterable**, so the push channel that existed to
  let a consumer drain while the producer blocked is gone — a synchronous call already has that
  property, which is what an approval event needs to reach the browser before the `canUseTool`
  waiting on it.

What is *not* solved: a reload does not reopen the chat by itself, so the person clicks it in the
sidebar and the turn resumes rendering from there. And `live.ts`'s map has no eviction — one
turn's events per chat since the process started.

## Seeing what is running, and why it isn't

**"Running" means the port answers.** The process alone is not evidence: `shell: true` makes becode's
child `/bin/sh -c ...` and the dev server its grandchild, so the shell outlives a server that
crashed under it. `serverUp` in `tools.ts` requires the declared port to accept a connection
(`isListening` in `agent/lib/ports.ts`, both address families — vite binds `[::1]` and answers on
nothing else). This is why services declare a `port`: without one there is nothing to check.

**Nothing is filtered out for being broken.** `liveStatus()` used to return only what was up, so a
crashed backend *vanished* from the bar instead of showing as broken — the person was left with no
sign anything was wrong and nothing to click. It now returns everything, with `running`, `exitCode`
and `pid`, and `run_project` restarts anything that is not actually serving rather than skipping it
as "already up".

**The output is kept.** `agent/lib/logs.ts` is a 256KB ring buffer per process with an **absolute**
cursor, so a reader asks only for what it has not seen and is told when it fell behind. The old
buffer was forty chunks with `shift()` — seconds for a Nest boot, so whatever killed it was gone
before anyone looked. `GET /api/agent/logs?name=&from=` backs a 1s poll from the modal
(`app/_components/server-logs.tsx`); the agent reads the same buffer through `read_logs`.

**Starting it is a button, not a request.** "Start the project" is not a change, so gate 1's judge
refused it — correctly, and uselessly. `POST /api/agent/run` calls the same `bootProject`
`run_project` does, from the Start/Stop button (`workshop-window.tsx`), with no judge: booting
is not a product change and the person clicking it is the person the policy protects. Apps run in
the chat's worktree when it has a task, the source checkout when it does not.

**Start pulls first.** `pullLatest` (`agent/lib/git.ts`) fast-forwards the **source checkout** to
`origin/<baseBranch>` before booting, so the person is not looking at last week's code. It only
moves forward: another branch checked out, uncommitted work, divergence or no network each skip
it, and the window says why in one line — a failed pull never blocks the boot. A task's worktree is
not touched (in-progress work; merging would change what gate 3 judges), and `run_project` does not
pull at all — it runs after every edit.

**The preview has an address bar, and it only takes paths.** The origin is the app's and is not
typed; `previewUrl` (`lib/preview-url.ts`, `check:preview`) resolves the input with `URL` and
refuses anything that lands on another origin. The agent moves the same preview with `show_page`,
which records `{path, seq}` per app; `liveStatus` carries it and the window adopts each `seq`
once, so a later poll never undoes a path the person typed. The bar cannot follow clicks *inside*
the app — the frame is another origin — so it shows the last path typed or sent.

**A service with a declared port gets a URL too.** It used to be apps only, so the backend showed as
"up" with nothing to click — the one server whose logs you want is the one you cannot open. `Server`
now carries an explicit `app` flag, because `url` was doubling as "is this an app", which is what
`takeAppPorts` reads to leave shared services alone.

**becode's own environment does not reach a target's servers.** `next dev` sets
`process.env.PORT = 4000` (`start-server.js`), and children inherited it — so the tix backend bound
becode's own port instead of the 3031 in its `.env` and died with EADDRINUSE, invisibly, for as long
as this repo has existed. `childEnv` strips `PORT`, `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`,
`LINEAR_API_KEY`, `GH_TOKEN`/`GITHUB_TOKEN` and `BECODE_*`; an explicit override still wins, which
is how apps get their port. The GitHub tokens are there for the server deployment, which holds a
push-capable one — `open_pull_request` reaches it through `execFile` and the real `process.env`, so
nothing a dev server inherits needs it.

**Apps are detached, and reaped on exit.** `spawn(..., {shell: true})` makes the child `/bin/sh -c`
and the dev server its *grandchild*, so `child.kill()` took down the shell and left the server
holding :3002. Apps now run `detached: true` — their own process group — and are stopped with
`process.kill(-pid)`. Detaching is why `tools.ts` installs an `exit`/`SIGINT`/`SIGTERM` handler:
without it a becode that stops leaves a dev server on the port that the next run cannot see, cannot
kill, and cannot boot past. Services are left alone; they are shared and every task needs them.

**Every start is kill-then-start.** `clearPort` in `bootProject` releases whatever is listening on
a declared port before spawning anything on it (`agent/lib/ports.ts`, `check:ports`). By then
becode's own servers for that port are already stopped — `takeAppPorts`, and the dead sweep above
it — so what is left is a leftover from a becode that crashed or a stray `next dev`, and EADDRINUSE
is a dead end the person cannot act on. `canUseTool` used to name the processes and ask; the answer
was always yes, so the question is gone and both entry points (`run_project` and the Start button)
get the same treatment because both route through `bootProject`.

**Worktrees are cheap; the ports are the lock.** Two chats can hold two worktrees, edit, diff and
open PRs independently. Only `run_project` is contended, because the apps sit on fixed ports the
backend's CORS allowlist is written for. It **takes the lock over** rather than queueing: the
previous chat's apps are stopped, the new branch's are booted, and the tool says so. One person,
one screen. `open_pull_request` only kills apps its own chat still owns.

`createWorktree` now suffixes a taken name (`<slug>-2`), because two chats picking the same slug is
normal and `git worktree add -b` fails outright on an existing branch.

## How the constraint works

One becode instance runs for **one person in one role**. `becode.config.ts` names the role;
`roles/<role>.md` is that role's policy, written in plain English by whoever installs it. Nothing
about the policy is structured — no globs, no path lists — and the agent doing the work never
gets to interpret it. A separate small model (`haiku`, set in `becode.config.ts`) rules on each
case against the policy text, defaulting to refusal when unsure — including when its own reply is
unparseable (`parseVerdict` in `agent/sdk/judge.ts`).

**A request is judged for what it asks, a change for what it does.** Gate 1 used to be given the
strict rules written for a diff, and refused a *critique* on the grounds that one might surface
behavioural fixes — a guess about work nobody had done. `REQUEST_RULES` in `judge.ts` now says to
rule on the ask: reading, reviewing and planning change nothing and are allowed, ambiguity resolves
to the in-bounds reading, and "this could lead somewhere the policy forbids" is not a reason,
because gate 2 refuses that write when it is attempted. `CHANGE_RULES` keeps refuse-when-unsure,
since nothing comes after gate 3.

**`judge: false` turns all three verdicts off.** `judgeRequest` and `judgeChange` return allowed
without a call; `roles/<role>.md` stops binding, and this becode will implement a pricing or auth
change if asked. What is left of the arrangement: `resolveInWorktree` still confines `Read`,
`Edit` and `Write` to the worktree, the read grant still refuses a real `.env`, and gate 3 still
blocks on a person clicking approve. `session.ts` warns once per process so the state is not
something you find in a diff, and `check:policy` calls `judgeAgainstPolicy` directly so the policy
stays testable while unenforced.

The built-in tools are **host-native**: `Read`, `Glob`, `Grep`, `Edit` and `Write` act on the real
checkout.

**`disallowedTools` holds nothing the operator asked for except one scoped rule, and that is a
deployment choice like `judge: false`.** `Bash`, `Task`/`Agent`, `WebSearch`, `WebFetch` and
`AskUserQuestion` were removed from the request outright — the model never saw them. The operator asked for the whole
harness, so they are back, and `FULL_ACCESS` in `session.ts` allows them at the gate, because
`canUseTool` defaults to deny and un-removing a tool alone would leave it refused.

**"A pull request or nothing" is enforced in the `PreToolUse` hook, not in `disallowedTools`** —
and the reason is a trap becode sets for itself. `disallowedTools: ["Bash(git push:*)"]` is still
there and still correct as far as it goes, but hooks run *first* and the deny rule matches the
input they produce. becode's own hook rewrites a command to `cd '<worktree>' || exit 1\n<command>`
whenever the turn's cwd is not the worktree — which is every call on the turn that ran
`start_task`. The rewritten string's prefix is `cd`, so the rule stops matching on exactly the turn
a task begins. `pushesUpstream` in `agent/lib/shell.ts` refuses it in the hook instead, which is
also the only surface shown every command: the CLI auto-approves read-only ones without consulting
`canUseTool` at all. It costs nothing legitimate — `open_pull_request` pushes through `execFile`
(`git()` in `agent/lib/git.ts`), never the shell. It reads a string, so `$(echo push)` walks past
it; the boundary is still gate 3 and a disposable worktree.

Two more remain, and those are not policy: **`EnterWorktree` and `ExitWorktree` manage worktrees
becode owns.** `EnterWorktree` cuts a tree becode does not track (and moves the session's `cwd`
into it); `ExitWorktree` can delete one it does, branch included. Default-deny already refused
both — but a denied tool is still a *visible* tool, and the model spent four calls of a real turn
discovering that, then concluded from the refusals that it had been sandboxed.

Be clear-eyed about what that costs, because it is the invariant at the top of this file:

- **`Bash` is not confinable by `resolveInWorktree`.** That check takes a path; a command is a
  string. Inside a shell the worktree boundary is what `agent/instructions.md` asks for, not what
  the tool layer enforces. "A pull request or nothing" is no longer only asked for — see
  `Bash(git push:*)` above — but the worktree boundary still is.
  It is also not fully *visible* to `canUseTool`: the CLI auto-approves read-only commands and
  those never reach the callback at all. What does happen is a `PreToolUse` hook putting the
  shell's **working directory** back — on a turn where `cwd` is not the worktree it rewrites the
  command through `inWorktree` (`agent/lib/task.ts`) so it opens there. That is the default
  directory, not a boundary: the next `cd` undoes it.
- **`Task` does not open a second permission surface.** `canUseTool` receives `agentID` for
  subagent calls, and a live turn confirms it: a subagent's `Bash` shows up as a gated tool row
  like any other. The `Agent` call *itself* appears not to reach the callback, but everything it
  goes on to do does.
- **Gates 2 and 3 are untouched.** Every `Edit`/`Write` is still judged and still path-checked, and
  `open_pull_request` still stops for a person.
- **`AskUserQuestion` is answered in `canUseTool`, and that is the only place it can be.** See
  below.

Every path, read or write, goes through `resolveInWorktree` in `canUseTool`. `cwd` alone is not a
boundary: it is fixed when the query starts, so on the turn that calls `start_task` there is no
worktree yet — and an absolute path ignores `cwd` entirely. Without the check, `Read` would reach
becode's own `.env.local`. The model declining to do that is not a boundary either.

`propose_project` has a fourth gate, and it is the only one with **no judge**: adding a project is
setup, not product work, so the role policy has nothing to rule on. A person confirms it, and the
path must be the exact folder they picked.

## The agent's own questions

`AskUserQuestion` is answered by the person, and the wiring is not where you would guess.

**becode never runs the tool.** The CLI does, and it reads the answers back out of *its own input*.
With a terminal it fills them in by rendering the questions as the tool's permission prompt. The
SDK's equivalent of that prompt is `canUseTool` — so the answers go in as `updatedInput`:

```ts
return { behavior: "allow", updatedInput: answers ? { ...input, answers } : input };
```

That is byte-for-byte what the CLI's own renderer sends. `answers` is keyed by the **question's
text**, valued by the option's **label**, verbatim.

**The `onUserDialog` route is a dead end here, and it looks like the right one.** The CLI registers
a `permission_ask_user_question` dialog kind, and `supportedDialogKinds` + `onUserDialog` are real
options that typecheck. It was built and it never fired: that dialog *is* the permission prompt, so
a host with a `canUseTool` that returns `allow` has already answered the question the dialog exists
to ask. Do not spend the afternoon again.

**Four answer shapes, all verified on live turns**, because the docs only describe two:

| The person… | The agent is told |
| --- | --- |
| picks an option | `Your questions have been answered: … You can now continue with these answers in mind.` |
| picks several (`multiSelect`) | same, from `"Hero, FAQ"` — comma-separated, which the CLI parses back |
| types their own words | `The user answered: … Read the answers carefully — they may request clarification, changes, or that you not proceed` |
| answers nothing | `The user did not answer the questions.` — the pre-wiring behaviour, kept deliberately |

The last row is why an unanswered question is `null` rather than an error: it hands the CLI back its
own default, and `agent/instructions.md` tells the agent to ask again in prose instead of choosing.

The rest is machinery becode already had. `askQuestions` is `askPerson` with a different answer
type, `pendingQuestions` is `pendingApprovals`, `POST /api/agent/answer` is the approve route, and
`ApprovalCard` in `components/agents/` — written for eve's `ask_question` and unused ever since —
renders `questions[]` with `options[]`, `multiple` and `allowCustom` without a fork. Option
descriptions are folded into the *displayed* label and stripped from what is sent, so the CEO reads
"Sticky — stays visible while scrolling" and the model receives `Sticky`.

Both events go through `emit`, so a reopened chat replays the card and its answer with no second
read path.

All the gates live in **one `canUseTool` callback** (`agent/sdk/session.ts`):

1. `start_task` — judges **the request**, before any work starts. Fast, honest refusal.
2. `Edit` / `Write` — judges **the actual change**: the path, plus the before/after text, before
   anything reaches disk. A `{behavior:"deny"}` means the write never happens and the model gets
   the reason instead.
3. `open_pull_request` — judges **the real diff** against the original request, then blocks on a
   person. `canUseTool` is async, so human confirmation is just an awaited promise resolved by
   `app/api/agent/approve/`.

Gate 1 still depends on the agent restating the request honestly. Gates 2 and 3 do not: both read
what is actually about to happen. Gate 3 is the boundary — nothing leaves the machine without it,
and the worktree is disposable if it fails.

**Do not add `allowedTools` or a `permissionMode`.** Auto-approved tools never reach `canUseTool`,
so either one would silently bypass the policy for the tools it covers. Narrow the surface with
`disallowedTools` only. If that ever changes, move the judge to a `PreToolUse` hook: hooks run
before every other step and a hook deny holds even under `bypassPermissions`.

## Linear

Every pull request becode opens is filed as a Linear issue first (`agent/lib/linear.ts`), and the
issue identifier goes into the pushed branch name: `becode/tix-123-<slug>`. That name is the whole
link — Linear's GitHub integration attaches the PR, and moves the issue on open and on merge. The
state machine is a feature Linear already ships; becode does not reimplement it.

**The team is the project's, not the first one Linear lists.** `target()` used to take
`teams.nodes[0]` because one person against one workspace has one possible answer; the workspace
grew a second team and every issue was filed against `AIRA`, identifier and branch name and all.
`Project.linearTeam` is a team key picked from a dropdown in project settings
(`GET /api/linear/teams`), and `pickTeam` only guesses when the token sees exactly one team —
otherwise it throws, which surfaces as the warning below rather than a failed PR. `check:linear`
drives all four branches without a network call.

**At PR time, not at `start_task`.** An issue created when a chat starts would be an outbound write
to a shared workspace on the weakest gate becode has — gate 1 judges the agent's *restatement* of
the request — and every abandoned experiment would leave one behind. Inside `open_pull_request`,
gate 3 has already judged the real diff and a person has already clicked approve. The cost is that
work in progress is untraced; that was the trade.

**The branch is not renamed locally.** `git push origin HEAD:refs/heads/<name>` puts the identifier
on GitHub, which is the only place Linear reads it. A local `git branch -m` would have broken the
release at the end of the same function: `appOwner` is keyed on the branch `run_project` booted the
apps under, so `takeAppPorts(undefined, current.branch)` would silently miss and leave dev servers
on :3000/:3002 serving a worktree the next task is about to reuse.

**Linear failing does not stop a PR.** `fileIssue` is caught, not awaited into a throw: the PR opens
on `becode/<slug>`, untracked, and the tool result carries a warning the agent is told to relay.
`LINEAR_API_KEY` absent is not an error at all — `hasLinear()` skips the call. The key is stripped
by `childEnv` like every other credential; `check:boot` asserts it.

Both references are kept in `Chat.shipped[]` (`agent/lib/task.ts`) rather than on `Task`, because
`open_pull_request` ends the task with `setTask(chat, null)` one line after the PR URL arrives — the
moment both references first exist is the moment `Task` is destroyed. The transcript renders them
through `@beui/citations` in `agent-message.tsx`, derived from the `open_pull_request` tool row
rather than a new event, so a reopened chat shows them with no second read path.

**A refusal can be handed to the team.** When the judge refuses — the request at gate 1, an edit
at gate 2, the diff at gate 3 — becode records the refusal on the chat (`Chat.refusal`) and tells
the agent to call `file_request`. That tool's approval card *is* the offer: one click files a
Linear issue (`fileRequest`, same team and label as a PR's) holding the verbatim ask and the
judge's reason, for someone who is allowed to do it. Two things keep it from being a general
"write to Linear" tool: it is denied when nothing was refused, and its content is what becode
recorded at the gate — the agent supplies only a title. A person approves first because it is an
outbound write to a shared workspace, the same reason a PR's issue waits for gate 3. Under
`judge: false` nothing is refused, so this never fires.

## Continuing a shipped change

Once a chat has shipped, **Continue on top of this** (above the composer, derived from the last
successful `open_pull_request` with no `Edit`/`Write` after it) opens an empty **child chat**. The
person types what to build next — gate 1 still needs a real request, so nothing is sent for them.

- **Only a session id crosses from the browser.** `continueFrom` in `agent/lib/task.ts` reads the
  parent's last `Shipped` and copies it into `Chat.parent`; the branch a worktree is cut from is
  never something a request can name. It is a copy, so deleting the parent leaves the child intact.
- **The base is the *pushed* branch** (`becode/tix-123-<slug>`), not the parent's local one
  (`becode/<slug>`) — they differ because `open_pull_request` pushes under the Linear name without
  renaming. `createWorktree` fetches and resolves `origin/<branch>`.
- **The PR is stacked**: `--base` is the parent's branch, so its diff is only the child's work, and
  GitHub retargets it when the parent merges. If the parent branch is already gone from origin
  (`remoteHasBranch`), both the worktree and the PR fall back to `project.baseBranch`, which by then
  holds the parent's work. Still never the default branch while stacked, never a push to it.
- **Linear files the child as a sub-issue** (`parentId`), which is why `Shipped` now keeps the
  issue's UUID beside its identifier. Entries recorded before that have none, and their children
  are filed unparented rather than failing.
- The sidebar nests children under their parent from `parent` on `GET /api/sessions`, and a child's
  header links the parent PR from `GET /api/sessions/[id]`.

## Skills

Two sets, different audiences. Both are committed, so a clone gets them.

**`.claude/skills/`** — for Claude Code working *on* this repo:

| Skill | For |
| --- | --- |
| `beui` | Maps UI intent to `@beui` shadcn install slugs |
| `high-end-visual-design` | Craft standards: type, spacing, shadow, motion |
| `redesign-existing-projects` | Audit-first upgrade of existing UI |
| `minimalist-ui` | Editorial/utilitarian direction |
| `improve-codebase-architecture` | Structural refactoring |

`design-taste-frontend` is **not** here: it self-scopes to "landing pages, portfolios, and
redesigns — not dashboards, not data tables, not multi-step product UI," and becode's own
interface is product UI. It *is* in `agent/skills/`, where target-repo marketing pages fall
squarely inside its scope. Still available to Claude Code at user level.

**`agent/skills/`** — loaded on demand by the becode agent at runtime, when it works on a *target*
repo. They reach it through the plugin at `agent/` (`agent/.claude-plugin/plugin.json`), because
the agent's `cwd` is the target worktree and a project-local `.claude/` would be the wrong repo's.
There are 5:

| Skill | For |
| --- | --- |
| `design-system-first` | **becode-authored.** Read the target's design system, reuse before inventing, change only what was asked |
| `design-taste-frontend` | Landing pages, portfolios, marketing surfaces — the marketing role's actual territory |
| `high-end-visual-design` | Craft standards |
| `redesign-existing-projects` | Audit-first, framework-agnostic |
| `impeccable` | Craft direction and its sub-commands (`shape`, `critique`, `audit`, `polish`, …) |

`impeccable` comes from `npx impeccable install` (npm, `impeccable.style`), which writes to
`~/.claude/skills/` — a path `settingSources: []` means the SDK never reads. Only `SKILL.md` and
`reference/` are copied here; the 3MB `scripts/` is not. That was because `Bash` had been removed
from the agent's tool surface, so every one of its detectors, screenshot passes and `npx
impeccable` calls was a command the agent could not run — and `SKILL.md`'s Setup section is
rewritten to say so, or the first thing the skill does is spend a turn on a denied `node
scripts/context.mjs`. **The shell is back, so that reasoning has expired**: re-copying `scripts/`
and reverting the Setup edit would now work. It has not been done — the fork still says there is no
shell. Re-run the installer for the global copy, then re-copy, if you want the detectors.

**A target repo's impeccable context is the design system, when it has one.** Impeccable keeps
`PRODUCT.md` (what the product is and who for) and `DESIGN.md` (its tokens, and the reasoning) at a
project root, with a sidecar at `.impeccable/design.json`. `start_task` reports which of them the
worktree carries (`agent/lib/impeccable.ts`), and `design-system-first` says to read them first.

The third state is why that is a file rather than four inline stats. `git worktree add` copies
**tracked** files only, so a repo where someone ran the installer and never committed looks exactly
like a repo that never had impeccable — from inside the worktree, which is all a task ever sees. So
detection stats the source checkout too, and `uncommitted` gets a different answer from `missing`:
one needs a commit, the other needs an install first. `check:impeccable` drives all three.

The commands themselves live in `app/_components/impeccable-setup.tsx`, not beside the detection —
`agent/lib/impeccable.ts` reads the filesystem, and importing it into a client component would drag
`node:fs` into the bundle. Only the type crosses, and a type is erased. The card is derived from the
`start_task` tool row exactly as `shippedLinks` derives citations from `open_pull_request`, so a
reopened chat renders it with no second read path.

becode does not run the installer. `/impeccable init` interviews the person and `/impeccable
document` reads their code. It has the shell for that now, but `AskUserQuestion` reaches nobody in
a web page (see the note under How the constraint works), and an interview is the whole of `init` —
so both are still a Claude Code session in the target repo. becode's job is to notice it has not
happened.

One caveat on `design-taste-frontend` here: parts of it assume a shell (`npx shadcn@latest add`)
and image generation. The shell it now has; image generation it does not. So the installer works
and the mock-up steps do not.

`design-system-first` exists because the off-the-shelf skills actively conflict with the brief
inside someone else's codebase — they say things like "replace the font with one that has
character" and "pick one accent colour, remove the rest." That is right for a greenfield page and
wrong for a marketing manager's "make the headline bigger." It establishes the precedence (project
system wins, general taste applies only where the project has not decided) and carves out the one
exception: accessibility defects get fixed. `agent/instructions.md` requires loading it first.

Skill routing is the `description` frontmatter — that is all the model sees until it opens one.
Write descriptions as "when to use this," not "what this is."

## UI

becode's own interface is built from **beUI** (`@beui`), a shadcn registry of animated React
components — registered in `components.json`, so `npx shadcn@latest add @beui/<slug>` works. There
is no `beui` runtime package; components are copied into `components/`. Fetch
<https://beui.dev/r/registry.json> for the live list. The `beui` MCP server is in local config
(`~/.claude.json`), not the repo — a teammate runs `claude mcp add` themselves.

The original scaffold's `components/ai-elements/` is **gone**. beUI's agent family replaced it:

| Was | Now |
| --- | --- |
| `conversation` | `@/components/agents/message-scroller` |
| `message` | `@/components/agents/message` |
| `prompt-input` | `@/components/agents/prompt-input` |
| `shimmer` | `@/components/agents/loading-states/thinking-shimmer` |
| `reasoning`, `chain-of-thought` | `@/components/agents/agent-activity` |
| `tool` | `@/components/agents/tool-result` + `tool-approval` |

Two notes:

- **Markdown.** beUI's `Message` is a layout primitive with no markdown renderer, so agent text
  still goes through `streamdown` (a local `Markdown` memo in `agent-message.tsx`).
- **Attachments.** beUI's `PromptInput` submits `(value, model?)` and has no file parts, so the
  attachment row, the paperclip, paste and drag-drop live in `agent-chat.tsx`, wrapped around an
  unforked `PromptInput` whose own border is stripped. The paperclip goes in its `leadingAction`
  slot. There is no `@beui/attachment-upload` — it does not exist. `@beui/chat-app` does not help
  either: its `prompt-input.tsx` is byte-identical to the one already here and its "Attach file"
  is a label in the demo's `actions` array with no handler behind it. `@beui/file-upload` is an
  upload *queue* — progress, retry, per-file state — for a flow that has no upload step.
  One consequence of not forking: the composer will not submit an empty textarea, so an
  attachment always needs a word beside it.
- **"Ship this change"** is a `Button size="sm"` above the composer — already a pill
  (`h-8 px-3 rounded-full`), no new component. It calls `agent.send` directly, so the empty-textarea
  rule above does not apply to it. It appears when the transcript holds a successful `Edit`/`Write`
  with no successful `open_pull_request` after it — derived from the messages the client already
  has, so a reopened chat gets it too and there is no second poll. `start_task` would be the wrong
  signal: a policy refusal is still a successful call. The pill replaces the typing, not the
  confirmation — gate 3 still judges the real diff and still renders the approval card.
- **Skill chips while typing.** `lib/skill-suggestions.ts` maps how a person describes a problem
  ("cramped", "bland", "loud") to the skill that handles it. The chip reads as plain language, the
  real name (`impeccable · critique`) is on hover, and the *prompt* gets the precise sentence — so
  the CEO never types jargon and the agent never has to guess. Keyword counting over an eight-row
  table: no dependency, no debounce, no server call, and `check:suggestions` guards the ranking.
  This costs the composer its uncontrolled `PromptInput`: the component forwards no ref and keeps
  its textarea private, so a chip has no way in unless `value` is passed. Note `submit()` only
  clears `internalValue`, and only when uncontrolled — `handleSubmit` now clears `draft` itself, or
  the chips stay pinned under an empty composer.
- **Typing a skill, and painting it.** Every skill is a slash command: the SDK's `SlashCommand.name`
  *is* the skill name, and the plugin registers becode's five as `becode:<name>` with the bare
  `<name>` as an alias — both resolve. `app/page.tsx` is a server component, so the list is
  `agent/lib/skills.ts` reading the directory, not a route and not a fetch.

  **Only a leading token expands.** Verified against a live session: with a prompt starting
  `/impeccable …` the model quotes the skill body verbatim while `Read` is disallowed, so the
  content was injected; move the same token one word in and it answers "NONE". `lib/skill-tokens.ts`
  is therefore a position rule, not a search-and-replace — painting a mid-sentence `/impeccable`
  would promise something that never happens. `check:tokens` holds both that and the invariant that
  matters for the overlay: the tokens must cover the input exactly.

  This is also why the suggestion chips append plain English rather than a slash command: they land
  mid-prompt, where a command is only ever text.

  Painting it costs `PromptInput` a second small fork. A textarea cannot colour part of its own
  content, so `highlight` renders a mirror div under a `text-transparent caret-foreground` textarea,
  sharing the typography of the autosize measurement div that was already there and syncing
  `scrollTop`. `--skill` in `app/globals.css` is the one chromatic value in an otherwise fully
  neutral palette, and it exists for this alone.
- **The sidebar is hand-rolled.** `@beui/ai-sidebar` was installed and removed: no trailing-action
  slot for the `+`, no controlled expansion (a collapsed row cannot be reopened from state), and a
  drag-to-move affordance that would be a lie — a chat belongs to the worktree it created. Three
  workarounds cost more than the eighty lines in `app/_components/chat-sidebar.tsx`.
- **`approval-card` renders the agent's questions.** It was written for eve's `ask_question` and
  sat unused for as long as `AskUserQuestion` was in `disallowedTools`; its `questions`/`options`/
  `multiple`/`allowCustom` shape turned out to be exactly `AskUserQuestion`'s. `tool-approval` is
  still what gate 3 renders — approve/deny, not a choice among several.

`components/motion/text-shimmer.tsx` carries a **local fix**: the registry ships it importing its
own constants from itself, which does not compile. It should come from `@/lib/text-shimmer`.
Re-running `shadcn add` for anything depending on it will reintroduce the break.

## Running it

```bash
nvm use                      # Node 24 — .nvmrc; the SDK requires >=24
claude setup-token           # mints a long-lived subscription token
cp .env.example .env.local   # then paste it as CLAUDE_CODE_OAUTH_TOKEN
npm install                  # first time only
docker compose up -d         # MinIO, for attachment bytes — :9040, console on :9041
npm run dev                  # http://localhost:4000
```

`npm run dev` is the whole app: Next.js serves the UI, and `POST /api/agent` runs the agent in a
Node route handler, streaming NDJSON back. There is no second Node process and no daemon —
`docker compose up -d` starts MinIO, which is not one.

becode itself sits on **:4000**, not :3000, because :3000 belongs to a target app (tixvendor).
Target apps keep their native ports: their env files and the backend's CORS allowlist are
already written for them, and moving becode is a one-line change while moving them is not.

Without a credential the UI loads and the first message comes back as a plain error naming the
fix — `hasAuth()` in `agent/sdk/session.ts` checks before anything else runs. `ANTHROPIC_API_KEY`
works too if you would rather be billed per token.

No sandbox, no keychain prompt. becode edits a local checkout with host-native tools; there is
nothing to virtualize. The one container holds attachment bytes, not code.

## Running it on a server

`deploy/` holds the three files a box needs — a compose stack, a Caddyfile and an env template —
and the `Dockerfile` beside them builds the image. GitHub Actions pushes it to GHCR on every merge
to `main` and Watchtower pulls it at 04:00; nothing in CI can reach the server, which is the point.

**One line stops working when the browser is not on the same machine.** `appUrls` built
`http://localhost:${port}` and the workshop window puts that in an `<iframe src>` — so on a server
it names the *viewer's* laptop and the frame comes up empty. `BECODE_PUBLIC_URL` is a template
(`https://p{port}.example.com`), `{port}` its only substitution, so nothing here learns anything
about a particular target repo. Unset, the default is `localhost` and a laptop is unchanged.

**Host networking, and everything bound to loopback.** A project's ports are *data* — a sqlite row
edited in the UI — so a new app port must not mean editing compose and recreating the container. It
also keeps `lsof` and the loopback liveness probe behaving exactly as they do on a laptop. The cost
is that a bind is no longer contained by the network namespace, so becode's `CMD` pins
`-H 127.0.0.1` and each app command pins its own; Caddy is the only public listener. `ports:` is
meaningless under `network_mode: host` — compose discards it.

**The container is better at reaping than the laptop is.** Dev servers live in its PID namespace,
so when PID 1 exits the kernel takes the rest with it. That is why the `CMD` execs `node` directly
rather than `pnpm start`: pnpm in between forwards signals unreliably, and the handler in
`tools.ts` is what stops the dev servers politely. The orphaned-server case `clearPort` exists for
cannot happen here.

**Watchtower re-creates from the running container's environment, not from `env_file`.** So
rotating `CLAUDE_CODE_OAUTH_TOKEN` needs `docker compose up -d becode`; editing the file alone
leaves the old value in service. It is label-scoped (`WATCHTOWER_LABEL_ENABLE`) or it would decide
to upgrade the pinned MinIO too, and scheduled nightly rather than polled — a recreate is a hard
interrupt that kills an in-flight turn mid-`Edit`.

**`HOME` is the whole persistence story.** `WORKTREE_ROOT` is `os.homedir()` with no env override
and needs none: point `HOME` at the bind mount and the worktrees, `becode.db`, the SDK's `~/.claude`
session store that the sidebar reads, `.gitconfig` and the pnpm store all follow. The target repo
checkouts live under it too, because the folder picker refuses anything outside `os.homedir()`.

`git commit` in `open_pull_request` passes no `-c user.email`, so a `.gitconfig` with an identity
has to exist before the first PR — otherwise the agent does all the work and dies at the last step.

## Signing in

Passwordless: an address at the company's domain, a six-digit code in the inbox, no password to
choose or share. `BETTER_AUTH_SECRET` is the switch — unset, becode runs exactly as it always did,
open, which is what a laptop wants.

**The gate is `proxy.ts`, and it is one file rather than fifteen.** Next 16 renamed
`middleware.ts` to `proxy.ts` and the rename brought the thing that makes it usable here: **Proxy
defaults to the Node.js runtime**, so it can do a real session lookup against sqlite. On an edge
runtime the best available check is "is there a cookie shaped like a session", and against
`POST /api/agent` — which runs the agent with a shell — forging the *presence* of a cookie is not
a defence. Verified: a made-up `better-auth.session_token` gets 401 on the API and a redirect on a
page. One chokepoint, because the route someone forgets to guard is always the sixteenth one; same
default-deny reasoning as `canUseTool`.

**What is reachable without a session lives in `agent/lib/gate.ts`, not inline in the proxy** —
`/login` and `/api/auth`, and nothing else. It is a list that decides who can run the agent, so
`check:gate` drives it, including the prefix trap: `startsWith("/api/auth")` would also open a
future `/api/authorize`, and matching on segment boundaries is what stops that.

**The domain check refuses before a code is sent, not while sending one.** `emailOTP` will create
an account for any address it is handed, so the restriction is the actual gate. It is a `before`
hook on the auth endpoints, so it returns a real 403 the person can read; filtering inside
`sendVerificationOTP` would look like it worked and simply never deliver, which is
indistinguishable from a slow inbox.

**better-auth takes a `node:sqlite` handle directly**, so this added no native module and nothing
to the image, and its tables sit in `becode.db` beside `projects`, `chats` and `messages`. That
makes two handles on one file, so both set `PRAGMA journal_mode = WAL` — and `busy_timeout`
**first**, because switching to WAL is itself a statement that wants the lock. The first build of
this failed exactly there: `next build` collects page data in parallel workers, all of which
imported the module and opened the database, because it was built at import time. It is lazy now,
for the same reason `db.ts` says its handle is.

**The preview hosts are gated from outside.** They are dev servers becode started; they know
nothing about becode and have no session, so Caddy asks `GET /api/auth/gate` on every request
(`forward_auth`) and serves the preview only on a 2xx. `BECODE_COOKIE_DOMAIN` makes the session
cookie the parent domain's, so the browser sends it to `p<port>.` hosts at all.

`sameSite` stays **`lax`**, not `none`. The preview hosts share a registrable domain with becode,
so the browser already counts the iframe as same-site and sends the cookie; `none` would be a
downgrade bought for nothing. Verified end to end through a real Caddy: 401 with no session, 200
with one, 401 with a forged cookie, and sub-paths gated too.

One thing that looks like a bug and is not: an auth call with no `Origin` header answers 403.
That is better-auth's CSRF check, browsers always send one, and `BETTER_AUTH_TRUSTED_ORIGINS` has
to name the real public origin or every sign-out and sign-in is refused behind the proxy.

**Sharing that cookie with the previews took a protection away, so the proxy puts it back.** Making
`p<port>.` hosts same-site is what lets `forward_auth` gate them — and it also means SameSite=Lax
no longer stands between becode's API and code running in a preview, which is the target repo's own
dev server on a branch the agent is midway through editing. A script there can
`fetch(".../api/agent", { credentials: "include" })`; CORS stops it reading the reply, not the turn
from running. The usual comfort — "a JSON body forces a preflight" — is false here, because every
route calls `request.json()`, which parses bytes and never reads `Content-Type`, so `text/plain`
is a simple request that sends no preflight and parses fine on arrival. So `needsOriginCheck` in
`gate.ts` requires an unsafe-method `/api/` call to carry a trusted `Origin`. Verified by running
the attack: 403 from a preview origin, 200 from becode's own page, reads untouched.

`/login?next=` is checked by `safeNext` for the same class of reason. `startsWith("/") &&
!startsWith("//")` is the obvious guard and it lets `/\evil.com` through, because a browser
resolves a backslash as a path separator and lands on `https://evil.com` with the sign-in fresh.

## Commands

```bash
npm run typecheck            # tsc --noEmit
npm run check:policy         # the role policy against 10 known allow/refuse cases — run this first
npm run check:boot           # port math, liveness, and the env-file copy — no servers started
npm run check:preview        # the preview address bar: paths only, never another origin
npm run check:attachments    # the attachment allowlist and its caps — video refused, no network
npm run check:db             # the store: projects, a chat keeping its worktree, the conversation
npm run check:blobs          # object storage: round trip, content-addressing, key validation
npm run check:reads          # the read boundary: worktree, discovery grant, secrets, Grep
npm run check:gate           # what a person with no session can reach, and where sign-in may return
npm run check:shell          # the one shell command becode refuses, in every spelling worth naming
npm run check:ports          # finds and frees a real listener — starts one, kills it
npm run check:logs           # the log ring buffer: trimming, absolute cursors, stale readers
npm run check:live           # a turn outliving its subscribers: backlog, cursor, the append race
npm run check:impeccable     # design context: found, found-but-uncommitted, absent
npm run check:linear         # which Linear team an issue is filed against — no network
npm run check:suggestions    # the composer chips: threshold, ranking, cap
npm run check:tokens         # slash tokens: leading-only, exact coverage, real skills only
npm run build                # next build
npm run dev                  # the app
claude setup-token           # re-mint the subscription token when it expires
```

`check:policy` is the cheapest end-to-end signal in the repo: it exercises the token, the judge,
and the role policy in one command without touching the UI. Run it before debugging anything else.
It ignores `config.judge` — a policy you cannot test is not one you can switch back on with any
confidence — so a green run says nothing about whether this instance is enforcing it.

`next dev` rewrites `AGENTS.md` and `next-env.d.ts` on every run; commit the churn rather than
fighting it. Next.js 16 is a preview with breaking changes — its own generated note points at
`node_modules/next/dist/docs/` rather than training data.

## Agent SDK facts this design leans on

Verified against <https://code.claude.com/docs/en/agent-sdk> and the installed
`node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts`. When the docs and the `.d.ts` disagree,
the `.d.ts` is what ships. Do not infer this API from other agent frameworks.

- **Auto-approved tools never reach `canUseTool`.** This is the single most important fact here —
  see the warning under How the constraint works.
- **`Bash` is auto-approved per *command*, and read-only ones never reach `canUseTool` either.**
  Verified on a live turn with a callback that rewrote every command it saw: `touch` arrived,
  `pwd` and `git status --short` did not — they ran with no callback invocation at all. So
  `canUseTool` is authoritative for `Edit`, `Write` and the becode tools, and **not** for the
  shell. Nothing in `disallowedTools` or `permissionMode` was set; this is the CLI's own default.
  Anything that must see every command belongs in a `PreToolUse` hook.
- **`disallowedTools: ["Bash"]`** removes the tool definition entirely; a scoped rule like
  `Bash(rm *)` only blocks matching calls. Deny rules beat every permission mode. This list holds
  one scoped rule and no whole tool the operator asked for — see the note under How the constraint
  works — so the second half, `FULL_ACCESS` in `canUseTool`, is what actually lets those tools run.
- **A tool's name in `disallowedTools` is not always the name `canUseTool` sees.** Subagents are
  `Task` in the deny list and arrive as `Agent` in the callback. Verified on a live turn; both are
  in `FULL_ACCESS`.
- **`AskUserQuestion` is answered by the CLI out of its own tool input.** A host supplies the
  answers through `canUseTool`'s `updatedInput`, not through `onUserDialog` — see The agent's own
  questions. `PermissionResult.updatedInput` is not only for narrowing a call; it is the documented
  way to hand a tool data it could not have had.
- **`canUseTool` is async** and receives `toolUseID`, which is what makes an awaited human
  approval possible without inventing a protocol.
- **`PreToolUse` hooks run before everything** and can deny even under `bypassPermissions`. Used
  for two things, both of them inputs the model got wrong and `canUseTool` could not reach. One is
  putting `Bash`'s working directory back inside the worktree, because it is the
  only surface that sees every command (see the fact above). It also fires *ahead* of
  `canUseTool`, which then sees the rewritten input — confirmed on the same live turn. Denying
  from a hook is the upgrade path if `canUseTool` ever stops being enough for the other tools.
- **A subagent runs in the background by default, and here that is a dead end.**
  `AgentInput.run_in_background` defaults to true; the completion arrives as a notification on a
  session the CLI is still running. becode's loop breaks on `result`, so nothing is left to deliver
  it — a live turn ended with the agent saying it would wait for a result that could never come.
  The second `PreToolUse` hook in `session.ts` forces `run_in_background: false`. It carries no
  `matcher`: the tool is `Task` in the deny list and `Agent` in the callback, and a matcher is one
  string.
- **Plugins load by local path** (`{type:"local", path}`) and the manifest is optional; skills are
  auto-discovered from `<plugin>/skills/<name>/SKILL.md` and namespaced `<plugin>:<skill>`.
- **`resume`** continues a session by id; the id arrives on the `system` init message.
- **The SDK bundles a native Claude Code binary** per platform as an optional dependency.
  `npm ci --omit=optional` would skip it and leave the SDK with nothing to run.

## Open decisions

- **Auth for the browser.** Solved — see Signing in. `BETTER_AUTH_SECRET` unset still means open,
  which is right for a laptop and wrong for anything with a hostname. What is *not* solved is
  authorisation: every signed-in address at the domain is equal, and gate 3's "a person clicked
  approve" still does not record *which* person, though the session now knows.
- **Token expiry.** `CLAUDE_CODE_OAUTH_TOKEN` is long-lived, not eternal. `hasAuth()` catches
  absence; expiry surfaces as a run-time error from the SDK. Re-run `claude setup-token`.
- **Judge latency.** Every edit costs a judge call. If it drags, cache verdicts per (path, change)
  within a task, or drop gate 2 and rely on gates 1 and 3 — gate 3 is the boundary either way.
- **Parallel tasks, and what they still share.** Solved for state — one `Chat` per session, a
  worktree each. Not solved for the *ports*: `run_project` takes them over rather than allocating a
  block per task, because the backend's CORS allowlist names :3000 and :3002. Per-task ports means
  fixing that in the target repo first.
- **`next dev` HMR forgets the children.** Editing `tools.ts` re-evaluates the module, so `live`
  empties while the dev servers keep running. The exit handler still reaps them (the old module's
  closure fires), and `clearPort` takes the duplicates down, so it degrades rather than breaks — but
  the bar goes blank mid-session. Not a concern under `npm start`.
- **A restart still orphans the dev servers.** The `Chat` rows survive it now, but `live` and
  `appOwner` in `tools.ts` do not, so the apps from before the restart keep their ports with
  nothing tracking them. `clearPort` kills them on the next boot, so it self-heals — becode just
  never learns they were its own.
