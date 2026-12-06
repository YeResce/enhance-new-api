<div align="center">

![New API](./web/public/logo.png)

# New API

**An AI gateway built as a secondary development of New API, with a set of extension features added on top of the original project**

[简体中文](./README.zh_CN.md) | **English** | [Upstream project](https://github.com/QuantumNous/new-api)

[![License: AGPL v3](https://img.shields.io/badge/license-AGPL%20v3-blue.svg)](./LICENSE)
[![Based on New API](https://img.shields.io/badge/based%20on-QuantumNous%2Fnew--api-brightgreen)](https://github.com/QuantumNous/new-api)

</div>

---

## What this repository is

This repository (`YeResce/enhance-new-api`) is a **secondary development of [New API](https://github.com/QuantumNous/new-api)**: the upstream gateway is kept intact and **extension features are developed on top of the original base**.

It is not a rewrite and not a replacement:

- The complete upstream gateway is still here — relay adapters for the supported providers and protocols, channel and model management, quota and billing, users and groups, API keys, authentication, the admin console, and the JavaScript task-plugin runtime.
- Every feature described under [Extensions](#extensions) is built **alongside** that base, mostly as new models, controllers, services, routes, settings, and web-console features.
- Upstream files are touched only where a feature has to hook into the original flow: billing funding sources, token authentication, `AutoMigrate` registration, route registration, and the shared i18n catalogues.
- No upstream capability is removed or renamed. Credit for the original project belongs to [QuantumNous and the New API contributors](https://github.com/QuantumNous/new-api).

| Layer | Origin |
| --- | --- |
| Gateway core: relay, channels, models, quotas, billing engine, auth, task plugins, console primitives | Upstream New API |
| Teams, subscriptions and bills, real-name verification, account restrictions, support tickets, notifications, registration rules, service catalog, documentation center, console refresh | This fork |

> [!IMPORTANT]
> This project is intended solely for lawful and authorized AI API gateway, organization-level authentication, multi-model management, usage analytics, cost accounting, and private deployment scenarios.
> - Users must lawfully obtain upstream API keys, accounts, model services, and interface permissions, and must comply with upstream terms of service and applicable laws and regulations.
> - When providing generative AI services to the public, complete the filing, licensing, content safety, real-name verification, log retention, tax, and upstream authorization obligations required by your jurisdiction.

---

## Extensions

The features below are developed by this fork and are **not part of upstream New API**. They share one design rule: a team or a subscription is an independent billing subject with its own quota account and its own API keys, and personal wallet balance is never spent on its behalf.

| Extension | Summary |
| --- | --- |
| [Team workspaces](#team-workspaces-and-team-subscriptions) | Seats, team subscriptions, shared or per-seat quota, invitations, team keys, usage views, platform administration |
| [Subscriptions and bills](#subscriptions-and-bills) | Subscription plans with quota periods, a unified bill list, payment and expiry handling, per-subscription API keys |
| [Real-name verification](#real-name-verification) | Personal and enterprise verification through an admin-configured verifier, gating sensitive actions |
| [Account restrictions](#account-restrictions-and-appeals) | Account-level bans recorded as data, with an appeal path through the ticket center |
| [Support ticket center](#support-ticket-center) | User and admin ticket queues, replies, internal notes, assignees, reply templates |
| [Targeted notifications](#targeted-notifications) | Console announcements addressed to all users, a group, or named accounts, in multiple languages |
| [Custom registration rules](#custom-registration-rules) | A visual rule builder and a JSON policy mode over registration facts, in monitor or enforce mode |
| [Registration abuse protection](#registration-abuse-protection-and-invite-rewards) | Rate limits, honeypot, disposable-mail blocking, risk scoring, and qualified invite rewards |
| [Service catalog](#service-catalog) | One public catalogue endpoint and page for personal and team offerings, with display configuration |
| [Documentation center](#documentation-center) | In-app documentation served by the gateway, covering quick start, API reference, billing, limits, subscriptions, and teams |
| [Console refresh](#console-refresh) | Arco-style enterprise theme and a redesigned overview |

### Team workspaces and team subscriptions

A team is a first-class billing subject: it owns its quota account, its plans, its seats, its keys, and its usage, fully separate from personal wallets and personal subscriptions.

- **Plans and seats** — a platform administrator defines team plans (price per seat, quota per seat, duration, seat bounds, group and model access, shared-pool switch). A team owner or an administrator with `manage_billing` buys seats, renews, and buys quota packs; purchases create bills and go through the normal payment flow.
- **Quota modes** — *independent* mode gives every seat its own base quota and lets administrators move quota between seats without changing the total; *shared-pool* mode merges all seat quotas into one pool with per-member caps. Base quota resets monthly, packs stay valid until used, and charges draw from base quota before packs.
- **Membership** — invitations by username or e-mail, invitation links that require administrator approval, join requests, seat assignment and release, member removal, leave, and a capability model (`manage_members`, `manage_billing`, `manage_keys`, `view_usage`, `manage_models`) so an administrator cannot exceed the owner.
- **Lifecycle** — `active → grace (14 days) → frozen` on expiry, with renewal restoring service; unused seats are refunded by a maintenance task, and remaining team quota is handled according to the plan mode.
- **Team keys** — created by an administrator on behalf of a member, listed masked, revealed only inside a browser session, and revocable. Team keys authenticate through the normal token path, carry a team funding source, and use the team plan's snapshot multiplier instead of the group multiplier. Asynchronous task endpoints reject team keys in this phase.
- **Usage and administration** — team usage is available as a summary, a per-member view, and a request-level view; platform administrators manage plans, packs, teams, and quota adjustments with a mandatory reason recorded in the team audit log.

### Subscriptions and bills

- **Subscriptions** carry a quota total, a used counter, and a reset period. Period archives keep historical consumption, and a background task advances the period and expires stale bills.
- **Bills** are one read model over wallet top-ups, subscription orders, redemption credits, and team purchases, so users and administrators see one list and one detail page instead of four. A pending subscription bill has a short payment window and is cancelled automatically when it lapses.
- **Per-subscription billing (independent mode)** — when the administrator enables independent subscription billing and `CRYPTO_SECRET` is configured, each subscription can own a dedicated API key (`sub_` prefix, stored as a digest plus an encrypted copy). Requests made with that key spend only that subscription's quota for the current period, personal API keys are suspended while the mode is active, and every charge is recorded per request and settled exactly once.
- **My subscriptions** — users see their active plans, remaining quota, period progress, reset time, payment status, and the subscription key actions in one place.

### Real-name verification

- Two verification types: **personal** (name plus mainland China ID number) and **enterprise** (company name, unified social credit code, legal representative details).
- The gateway calls an **administrator-configured verification endpoint** (JSON or form encoded, optional HMAC-SHA256 request signing, configurable timeout and attempt limits). The plaintext ID number or credit code is never stored: the record keeps a keyed hash for duplicate detection, masked display values, and the verification outcome.
- Verification can gate `register`, `api_call`, `token_create`, `topup`, `checkin`, and `aff_transfer` independently, and an administrator can additionally require verification from a specific account.
- The console shows a verification card, a gate, and a notice so a user understands exactly which action is blocked and how to complete verification; administrators can reset a verification when a re-check is needed.

### Account restrictions and appeals

- A restriction is a stored record with a reason, an optional linked ticket, a decision, and a decision note — not an ad-hoc flag on the user row.
- Access changes bump an account-access version, so cached sessions and authorization snapshots are invalidated instead of silently outliving the ban.
- A restricted account sees a boundary page instead of the console, and can open an appeal that reuses the support-ticket conversation and admin decision flow; the release is audited.

### Support ticket center

- **Users** create tickets, follow the conversation, reply, mark read, and update status; account appeals reuse the same channel.
- **Administrators** get a queue with assignees, statuses, internal notes that users never see, reply templates for recurring answers, and unread counters.
- Ticket access is covered by dedicated authorization scopes (`support_ticket:read` / `:write` / `:operate`), so a support role can be granted without full administrator rights.

### Targeted notifications

- Administrators compose console notifications with a type, a publish date, a localized title and body, and an audience: all users, selected groups, or named accounts (audiences combine as a union).
- The gateway resolves the audience per request, so a notification never leaks to an unrelated account; recipients see a popup and a notification list entry in their own language.
- The same channel carries compliance notices to restricted accounts and identity-verification reminders.

### Custom registration rules

- A **visual rule builder** (drag-and-drop blocks, undo/redo, auto layout) under *System settings → Security → Custom rules*, plus a **JSON code mode** that stays in sync with the canvas. Rules are stored as a validated policy document; no script is generated or executed.
- Facts include IP and network prefix, user agent, e-mail domain, device fingerprint, same-subnet registrations in the last hour, seconds since the verification code was sent, honeypot state, disposable-mail status, and the built-in risk score.
- Actions include denying the request, requiring security verification, denying invitation-reward eligibility, and adding to the risk score. Combination blocks cover *all*, *any*, and *not*.
- Rules run in **monitor** mode (record only) or **enforce** mode, are bounded (rule count, condition nodes, nesting depth, actions per rule), and use Go RE2 for regular expressions. Built-in protection continues to apply; a custom rule can never make protection more permissive.

### Registration abuse protection and invite rewards

- **Registration protection** — per-IP hourly and daily limits, per-subnet and per-device limits, per-e-mail-domain limits, honeypot fields, disposable-mail blocking, e-mail alias normalization, fingerprint reuse detection, a configurable risk score with medium/high thresholds, blacklist candidates with alerts, and a retention policy.
- **Invite rewards** — an invited account qualifies through a real action (a first top-up), the reward is released after a hold window, and it can be revoked when the risk rules reject the invitation. Rewards are idempotent per invitee and recorded with the registration facts used to decide them.

### Service catalog

- One public catalogue endpoint (`GET /api/service-catalog`) exposes personal subscription plans and team services together with marketing display configuration, so the pricing page and the purchase flow read the same source.
- Administrators control ordering, visibility, and presentation per plan without editing frontend code.

### Documentation center

- The console ships a documentation center (`/docs`) covering the overview, quick start, API reference (chat, responses, messages, Gemini, embeddings and rerank, images, audio, tasks and video, Midjourney, errors, streaming), models, billing, limits, subscriptions, teams, and FAQ.
- The base URL is resolved from the running instance, so the examples a user copies point at the deployment they are reading from.
- The gateway also exposes `GET /api/docs`, which serves administrator-configured documentation content for an instance-specific site.

### Console refresh

The console keeps its upstream structure and adds an Arco-style enterprise theme, together with a redesigned overview that shows a setup guide, a usage trend, account health, and quick access to common tasks.

---

## Inherited capabilities

Everything below comes from upstream New API and remains available:

| Area | What you can do |
| --- | --- |
| Model access | OpenAI Chat Completions, Responses, Anthropic Messages, and Gemini APIs; streaming, tools, reasoning, and multimodal input where the upstream channel supports them |
| Routing | Model mappings, channel priorities and weights, retries, channel affinity, multiple upstream keys |
| Usage and costs | Quotas, usage logs, cache accounting, expression-based and tiered pricing |
| Access control | Users, groups, fine-grained permissions, API-key restrictions, OAuth/OIDC, passkeys, TOTP, session management |
| Asynchronous tasks | Image, video, and other task APIs through JavaScript plugins, including status and output retrieval |
| Console | Channel and model configuration, usage and audit logs, playground, seven console languages |
| Interfaces | `/v1/chat/completions`, `/v1/responses`, `/v1/messages`, `/v1beta/models/...`, `/v1/images/*`, `/v1/audio/*`, `/v1/embeddings`, `/v1/rerank`, `/v1/tasks/{pluginKey}` |

---

## Architecture

The fork keeps the upstream layout and adds its own packages next to it.

| Location | Responsibility |
| --- | --- |
| `router/`, `middleware/`, `controller/` | HTTP routes, access checks, handlers — including `team_*`, `support_ticket.go`, `identity_verification.go`, `account_restriction.go`, `notifications.go`, `service_catalog.go`, and `ticket_router.go` |
| `relay/` | Upstream adapters and request routing; `relay/common/team_plan_info.go` carries team pricing into billing |
| `model/` | Persistence, including the `team_*`, `bill`, `support_ticket`, `identity_*`, `account_restriction`, `invite_reward`, `subscription_*`, and `custom_rules` models |
| `service/` | Business logic, including the team quota engine, team maintenance tasks, billing sessions, identity verification, registration abuse, and custom rules |
| `setting/` | Configuration, including `registrationrule` (rule policy), `operation_setting` (identity, invite rewards, registration abuse), and console notification definitions |
| `web/` | React 19 console, with `features/team*`, `features/subscriptions`, `features/bills`, `features/support-tickets`, `features/notifications`, `features/custom-rules`, `features/docs`, and `features/security` |
| `relaykit/`, `tokenkit/`, `pluginkit/` | Independent Go modules, unchanged in their public contracts |

The backend is Go with Gin and GORM; the console is React, TypeScript, Rsbuild, TanStack, and Tailwind CSS 4; Bun is the preferred frontend package manager.

---

## Quick start

### Docker Compose

The repository's [Compose configuration](./docker-compose.yml) starts this build with PostgreSQL and Redis. Edit the example passwords and set a persistent random `SESSION_SECRET` before starting:

```bash
git clone https://github.com/YeResce/enhance-new-api.git
cd enhance-new-api
docker compose up -d
docker compose logs -f new-api
```

Open <http://localhost:3000> and complete the setup wizard.

### Build from source

The backend embeds `web/dist`, so build the console first:

```bash
cd web
bun install --frozen-lockfile
bun run build
cd ..
go build -o new-api .
./new-api
```

For frontend development, run `bun run dev -- --port 5173` in `web/`; the dev server proxies API requests to the backend on port 3000.

### First request

1. Add a channel with your upstream key, its models, and a group; run a channel test.
2. Configure model pricing and give the account quota, a subscription, or a team seat.
3. Create an API key in the console (or use the subscription key when independent billing is enabled).
4. Point a client at `http://localhost:3000/v1`:

```bash
curl --fail-with-body http://localhost:3000/v1/models \
  -H "Authorization: Bearer ${NEW_API_KEY}"
```

---

## Configuration

| Variable | Purpose |
| --- | --- |
| `SQL_DSN` | Main database connection; SQLite is used when unset |
| `LOG_SQL_DSN` | Optional separate log database (also supports ClickHouse) |
| `REDIS_CONN_STRING` | Redis connection string |
| `SESSION_SECRET` | Persistent authentication secret; all nodes must share it |
| `CRYPTO_SECRET` | Required to enable independent subscription billing and to share encrypted cache keys between nodes; defaults to `SESSION_SECRET` |
| `SESSION_COOKIE_SECURE` | Set to `true` for an HTTPS console |
| `SESSION_COOKIE_TRUSTED_URL` | Exact HTTPS origins allowed in secure-cookie mode |
| `TRUSTED_PROXIES` | Trusted reverse-proxy IPs or CIDRs, or `none` |

Supported databases: SQLite, MySQL ≥ 5.7.8, and PostgreSQL ≥ 9.6, all three for the main database and for the optional log database. See [.env.example](./.env.example) and the [authentication and session guide](./docs/authentication.md) for the full set.

The fork adds tables for teams, subscriptions, bills, tickets, identity verification, account restrictions, invite rewards, and custom rules. Migrations are additive `AutoMigrate` steps; run a fresh install and an upgrade of an existing installation against your database, back up first, and review the result before production.

---

## Development and tests

```bash
make test                                      # backend tests
(cd relaykit  && GOWORK=off go build ./...)    # module independence
(cd tokenkit  && GOWORK=off go build ./...)
(cd pluginkit && GOWORK=off go build ./...)
```

```bash
cd web
bun run typecheck
bun run lint
bun run test
bun run build
```

Extension features live in new files wherever possible. When a feature has to touch an upstream file — funding sources in `service/`, token authentication in `middleware/auth.go`, table registration in `model/main.go`, routes in `router/api-router.go`, or the web route tree — keep the change small and local so upstream merges stay tractable.

---

## Keeping in sync with upstream

This build tracks [upstream `main`](https://github.com/QuantumNous/new-api). To update:

```bash
git remote add upstream https://github.com/QuantumNous/new-api.git
git fetch upstream
git merge upstream/main
```

Conflicts are expected in the files listed above and in the i18n catalogues. After a merge, rerun the Go tests, the web checks, and a database upgrade test on SQLite, MySQL, and PostgreSQL before deploying.

---

## Documentation

| Resource | Link |
| --- | --- |
| In-app documentation | `/docs` on a running instance |
| Custom registration rules | [CUSTOM_RULES.md](./CUSTOM_RULES.md) |
| Team subscription design | [TEAM_SUBSCRIPTION_PLAN.md](./TEAM_SUBSCRIPTION_PLAN.md) |
| Authentication and sessions | [docs/authentication.md](./docs/authentication.md) |
| Upstream documentation | <https://docs.newapi.ai> |

The other `README.*.md` files in this repository are upstream translations and do not yet describe this fork's extensions; `README.md` is authoritative.

---

## License and attribution

This project is licensed under the [GNU Affero General Public License v3.0](./LICENSE), inherited from New API.

Additional terms under AGPLv3 Section 7 apply. Modified versions must preserve the author attribution notice `Frontend design and development by New API contributors.` in the appropriate legal notices and in any prominent about, legal, footer, or attribution location presented by the user interface, and must preserve a visible link to the original project: <https://github.com/QuantumNous/new-api>. This fork keeps both.

New API itself is developed by [QuantumNous](https://github.com/QuantumNous) and its contributors, and is based on [One API](https://github.com/songquanpeng/one-api) (MIT License). See [NOTICE](./NOTICE) and [THIRD-PARTY-LICENSES.md](./THIRD-PARTY-LICENSES.md) for the full attribution and dependency notices.

For commercial licensing questions about the upstream project, contact [support@quantumnous.com](mailto:support@quantumnous.com).

---

<div align="center">

**Upstream:** [New API](https://github.com/QuantumNous/new-api) · [Documentation](https://docs.newapi.ai) · [Issues](https://github.com/QuantumNous/new-api/issues)

<sub>Gateway core by QuantumNous and the New API contributors; extensions by the enhance-new-api maintainers.</sub>

</div>
