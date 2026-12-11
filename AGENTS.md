# AGENTS.md

## Purpose
This file defines the root operating rules for all work in this repository.

All local `AGENTS.md` files inherit from this file and may only sharpen behavior for their own subtree. They must not override the core rules here unless an approved higher-order document explicitly changes them.

---

## Hierarchy of Truth
When conflicts arise, follow this order:

1. Agui Development Operating Principles
2. Agui Roadmap
3. Master Plans (HR, POS, others)
4. Codex Tasks
5. Implementation details

If a lower layer conflicts with a higher layer, stop and surface the conflict instead of improvising.

---

## Active Delivery Rule
Agui is phase-based, and only one active phase may be worked on at a time.

Current phase status:
1. HR System (paused phase, Staff Enrollment released)
2. POS (paused phase)
3. Operations (sole active phase, Inventory Control Center slice)
4. Finance
5. Growth and advanced systems

Phase transition note:
- HR was the initial active phase.
- HR reached the required stability checkpoint (recorded on 2026-03-31 UTC).
- POS subsequently became active and progressed through merged PR #488.
- POS paused after PR #488 and HR resumed for end-to-end MVP hardening. On 2026-12-01, the owner paused HR, kept POS paused, and activated Operations.
- The preserved POS checkpoint is POS-F3 Slice 12 Tender Intent runtime. POS code and frozen contracts must remain untouched unless a future explicit Roadmap/phase decision reactivates POS.
- The documentation/read-only HR current-state audit was the first permitted task after the governance transition and is retained as historical transition evidence.
- On 2026-12-11, the owner paused Operations and activated HR for the bounded Staff Enrollment slice documented in the Roadmap. HR Foundation Security Correction remains at its recorded checkpoint.
- The owner subsequently paused HR and reactivated Operations for the Inventory Control Center rename, device opening animation, Physical Count, and browser receipt printing.

### Hard rules
- Only the active phase may be worked on.
- Only the bounded Inventory Control Center work approved in the Roadmap may proceed.
- No feature jumping.
- No future-scope implementation unless the task explicitly authorizes shared foundation work.
- No partial implementation “just to test” unless explicitly requested.

HR, other Operations work, POS, Finance, and later systems remain gated until an explicit future Roadmap decision authorizes their start or resumption.

---

## Tenancy Non-Negotiables
- House is the tenant boundary.
- All reads and writes must be correctly scoped to `house_id` unless an explicitly documented approved exception exists.
- Never expose cross-house data.
- Workspace is UI-only. Do not introduce `workspace_id` into the database model unless approved by governing docs.
- Branch is a location construct, not a replacement for tenant boundary.

When touching queries, handlers, services, repositories, policies, migrations, or RPCs, explicitly verify tenancy behavior.

---

## Identity Non-Negotiables
- Identity is foundational shared infrastructure, not owned by one module.
- Do not assume phone number or email uniquely identifies a person.
- Never auto-merge identities.
- Weak identifiers must not be treated as proof of uniqueness.
- Preserve explicit conflict handling.
- Preserve approved identity and authorization boundaries defined by current plans and architecture docs.

If a task appears to blur identity, membership, role, permission, or tenant scope boundaries, stop and surface the risk.

---

## Freeze and Contract Discipline
- Frozen contracts must not be changed unless the task explicitly authorizes the contract change.
- Do not silently change semantics of fields, APIs, RPCs, routes, or status labels.
- Additive change is preferred over repurposing existing contracts.
- Documentation changes must not imply unapproved scope expansion.

When changing active milestone behavior, verify the relevant plan and freeze context before editing code or docs.

---

## Required Checks Before Finalizing
All implementation work must aim to pass:
- lint
- typecheck
- build
- relevant automated tests

When applicable, also verify:
- migration added
- `db.types.ts` updated
- repository/test scaffolding updated
- RLS/policies/grants reviewed
- runtime-sensitive paths covered by server or integration-style tests
- manual smoke checklist included where needed

Do not claim completion while known required checks are missing.

---

## PR / Review Triggers
Call out these touches explicitly in the PR note or implementation summary:
- migrations
- RPC signature changes
- identity-related behavior
- authorization behavior
- tenancy-sensitive data access
- route guard changes
- environment-sensitive logic
- frozen contract changes

Each of these must include:
- what changed
- what did not change
- what risk was checked
- what tests or verification were added

---

## Documentation Rule
Documentation is part of the feature.

A change is not complete unless:
- behavior is documented where required
- assumptions are stated
- limitations are known
- phase alignment is preserved

---

## Local AGENTS Files
Use the closest applicable local `AGENTS.md` for sharper guidance in these areas:
- `/agui-starter/src/AGENTS.md`
- `/supabase/migrations/AGENTS.md`
- `/docs/hr/AGENTS.md`

Local files refine behavior for their subtree. They do not replace root policy.

## Work workflow adoption — owner-authorized 2026-10-15

Use `.ai-development/WORKFLOW_ENTRY.md` and the installed AI Development System.
Run `node project.mjs status` for the non-secret current evidence index; verify
its references against current source/services. Use local implementation and
relevant checks before publishing a coherent user outcome. Keep readiness as
implemented/automated/physical/released/operationally-enabled separately.
Preserve all existing phase, tenancy, identity, financial, review and activation
gates above. Workflow adoption does not reactivate paused product work or start
a live owner session. Do not replay retired launchers or weaken proof history.
