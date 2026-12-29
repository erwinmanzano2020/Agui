# Inventory Release 3 · processing and stock history

## Operating flow

- In ICC Processing, save materials or a stage, then use **New batch** to start another process. Saved work stays under **Continue a batch**. A saved task with no pending amounts also offers **Park & start another**. A material hold reduces available stock immediately. Returning unused material restores it. Finishing consumes the remaining hold without a second deduction.
- After the first output posts, choose **Extra output only** or **Total so far** when entering more output. The choice applies to all entered products on that review. Enter total quantities per product. Omitting a product leaves it alone. The review shows posted quantity, addition and resulting total. Only positive additions enter the existing processing contract. The reviewed receipt lists the last addition. An unchanged total or blank output can close a batch with prior output. A smaller total needs review. Recorded input quantities are always additional.
- Example fixture with 10 packs per box. After 12 boxes post, entering a total of 34 boxes and 6 packs posts 226 more packs. Entering 22 boxes and 6 packs as extra produces the same result. A stale revision requires reopening the batch. A retry with the same payload uses the same save reference.
- Managers use **Inventory → History & Correction** to review stages, staff, original outputs, count references and net output. For a finished work session enter the corrected **batch total** in the stock unit, a reason and confirm the projected stock change. The database checks the existing corrected output and available stock, locks the work and item, and submits and approves a linked count atomically. A manager can make a subsequent correction from the new total. No one edits or deletes posted events here. The stock card contains the adjustment once on its actual posting date. Legacy batches and variable weight items route to Physical Count for verification.
- Historical recognition uses a posted, single-product count whose reason begins with the printed processing batch reference and mentions correcting output. The batch must be an unambiguous finished match within the same house and branch, with a matching product and stock unit. A matching legacy adjustment is labeled **Linked count**. Always inspect unlinked manual counts before adjusting. All new corrections use explicit IDs.
- **Stock Card** uses the same sources as available stock. It includes opening stock, receipts, releases, immediate and later restocks, processing events, and approved counts. Held or written-off returns do not increase available stock. Pre-opening imported history stays in Transactions. Use the current group, variant or item and inclusive Manila dates. Different stock units have separate balances. Only recorded net weights are shown. Hiding movements or searching a destination leaves opening, running and closing balances unchanged. A dispatch opens Transactions for receipt reprint.
- **Discrepancy Monitoring** flags repeat output for the same product in a finished batch without linked corrections, open batches idle at least 48 hours, no output, unusual same-unit yields, negative balance crossings, count changes of at least one unit and 10% of the previous quantity, and currently pending box weights. Flags prompt a review. They never post stock. Legitimate staggered output can trigger a review. No automatic correction or dismissal.
- **Production Performance** uses completion date in Manila. Product totals include linked corrections through the current date. Batch rows show operators, materials less returns, net output and elapsed time including parked periods. Count-based yield is net output divided by net material use when all stock units match. It is not weight recovery. Incompatible units and missing inputs show no yield. The provisional review thresholds are below 50% or above 110%. Print or export visible report tables to CSV.
- ICC touch input uses a shared keyboard for uncovered text fields and a keypad for numeric entries, including staff and supplier search, reference and notes, processing, template fields and physical count. Fields with dedicated search, PIN, weight or quantity pads retain them.

## Release control

| Field | Candidate record |
| --- | --- |
| Project / Phase | Agui / Operations, Inventory Control Center |
| Gate / Slice | Release 3, owner approved 2026-12-29 |
| Work Class | CONTROLLED |
| Status | Migration live, application checks in progress |
| PR Number / URL | [#547](https://github.com/erwinmanzano2020/Agui/pull/547) |
| Base Branch | main |
| Expected Hosted Base SHA | b280f3166731a1942d02581d79e87617aafc1269 |
| Local Completion SHA | To be recorded with the verified PR head |
| Hosted Head SHA | Pending — not yet independently verified |
| Canonical Documents Read | Agui Development Operating Principles, Agui Roadmap Plan, contributor guidelines and Project Control sync protocol |
| Canonical Documents Changed | Agui Roadmap Plan and this evidence note |
| Runtime / Code Surfaces Changed | ICC processing and touch controls, Inventory navigation, stock summary, count entry, history, stock card, monitoring and reporting |
| Database / Migration Surfaces | 20261229104543_operations_trace.sql, private output_corrections and output_links, authenticated operations_inventory_trace and operations_correct_output, DB types and rollback SQL |
| Authorization / Tenancy / Identity Impact | Existing manager checks in server and database. Branch checked within house. Explicit grants, private table RLS, no direct client access. No identity, route guard, frozen contract or service credential changes |
| Owner Decisions Applied | Owner approved reconciliation, migration and production rollout on 2026-12-29. Leave disputed output and existing stock unchanged |
| New Decisions Proposed | Initial discrepancy thresholds subject to pilot feedback |
| Risks / Gaps | One branch ledger per request. Measure volume before rollout. Use the current catalog for grouping. The original tally and choice cannot be recovered from historical positive deltas alone |
| Known Limitations | Manual count matching requires the documented reference format. No invented weights, labor hours or cost allocations. No change to receiving, sending or stock valuation calculations |
| Project Control Tabs To Update | Roadmap, active slice, verification and risks at the next authorized sync |
| Suggested Project Control Status | Production candidate, verify before activation |
| Next Authorized Action | Verify the final candidate against main and release the app. Check live balances read-only. |
| Scope Deviations | None. POS, HR, Finance, pricing and color coding remain outside this slice |
| Stop Conditions Encountered | No live stock corrections authorized |

## Tests / Checks

Run the operations test directory, the rollback fixture in `supabase/tests/operations_inventory_trace.sql`, lint, typecheck and the full Webpack build. Use isolated local data for posting tests. Verify that a staff or foreign-house identity cannot correct a batch. Compare each stock unit against the existing balance view. Test stale requests, double submissions, historical links, and completing with no extra stock. On the local touch screen open a parked process, start another, inspect a staggered tally through review only, then inspect a batch, a product card and the performance report.

### Local evidence

- The rollback SQL fixture passed using two simultaneous work sessions of the same recipe. It covered manager access, wrong branch, foreign tenant, duplicate save, stale stock and stale output, reason validation, a pre-existing manual correction, a zero-increment finish and prevention of negative stock. Test stock changes were rolled back.
- The local HQ ledger reconciled with the existing available stock view for every product and stock unit. A separate transaction resumed an open batch, delivered the intended increment twice with the same request ID, verified one posting and rolled back.
- The Inventory directory passed all 18 tests using Node's test runner with TypeScript transpilation. The project's Windows runner could not launch its bare compiler command. The separate static and production checks cover compilation.
- The previous staggered batches were audited read-only. The detailed audit is stored separately from source control. One pre-existing adjustment was identified. An ambiguous earlier tally requires confirmation before any stock change.
- Standalone typecheck and the local Webpack production build passed including page type validation and 100 static pages. Lint passed with existing warnings outside Inventory. Next emitted configuration, cache and Supabase Edge compatibility warnings.
- Edge with touch emulation at 1920 × 1080 on loopback port 3061 verified alerts to history, correction preview without posting, item Stock Card, date filter and CSV download, production report, parking and starting another process, a cumulative finish preview, temporary staff keyboard and physical count keypad. No physical touchscreen, paired device PIN, printer or live posting was exercised.

### Local account verification · 2026-12-29

The local owner already had an entity, a primary `auth_uid` matching the authenticated user ID and an owner role in the test house. The session lookup expected an `EMAIL` identifier. Its absence led to repeated attempts to insert an entity from the browser. The database rejected those inserts with HTTP 403.

Only the local test fixture changed. The verified sign-in ID, primary identifier, existing entity ID, confirmed local auth provider and house-scoped role were checked before adding one secondary identifier to that same entity. Conflicting mappings stop the repair. A second pass made no changes. No entity was created or merged. The primary identifier, memberships, roles, grants, policies, session code, route guards and stock records were unchanged. Do not deploy this fixture or apply it to real accounts. The shared login still expects the identifier for this sign-in path.

After any local data refresh, verify the test owner can resolve its own existing identity under the authenticated role. Repeat the signed-in touch flow on port 3061 and check for denied requests, attempted entity creation and session errors. The 1920 × 1080 rerun had 13 successful identifier reads, zero 403 responses, zero entity inserts attempted and zero session errors. The separate local `tenant_theme` request returned 404 and the default theme rendered. The Inventory rollback fixture passed again.

### Reconciliation on main

The candidate takes the Release 3 files only. Preserve the production restriction of template-specific material and output lists to batches with a template. In particular, resuming a custom batch must still allow the operator to pick products. No local account changes or development-only route changes ship with it.

A separate local database rehearsed the migration and all 31 Operations SQL fixtures with rollback. Nine older fixtures expect the original Main Branch name. The tests provided that name only inside their own transactions. The local database had older paired dispatch and processing routines. The rehearsal used the definitions from the deployed migrations, with matching production function bodies. The 184 referenced column and function signatures matched. The local copy omitted unrelated hosted extensions and ownership settings. No application changes to those components are included.

### Release evidence · 2026-12-29

- PR #547 at 0fae69a17eb96b7f662d185fc94999f2835b8c37 passed GitHub lint, typecheck, production build, 1,054 tests and Vercel preview. Windows also passed all 1,054 tests with the process timezone set to UTC. One unchanged POS timezone test failed under local time. No POS code changed.
- This branch uses the production Turbopack build. The separate Windows Webpack check still fails on the pre-existing Alliances route parameter type inherited from main. The unrelated local adapters were excluded.
- The additive migration was applied once and recorded under the hosted timestamp. Immediately after the migration the scoped production ledger reconciled 501 rows across 98 HQ product balances. All balances matched the pre-migration snapshot. One earlier count was linked, no new corrections were present and the disputed batch was left alone. No inventory backfill ran.
- The application rollback target is the previous production deployment of b280f316. Keep the additive tables and correction links intact during an application rollback.

### Deployment checks

1. Production was serving PR #546 at `b280f316` when checked on 2026-12-29. Reconfirm the deployed revision and prepare a clean candidate based on it. Keep only Release 3 changes. Exclude unrelated route changes, previous migrations, local fixtures and garbled text in older copies of device files. The shared session file matched the deployed version.
2. Rehearse the new migration once on an isolated copy matching the production schema. Verify the existing Release 2 migration history, backup and rollback path, manager and staff boundaries, branch and house isolation, ledger reconciliation and historical correction links. Check full-branch report latency. Keep ambiguous historical tallies for manual review.
3. Run lint, typecheck, the production Webpack build, Inventory tests and transaction rollback checks on the clean candidate. Verify a manager login, paired ICC device and staff PIN, the staggered output review, a parked batch plus another process, and touch entry. Check the existing receipt path on a printer if available.
4. With deployment authorization, apply the additive database changes before the app. Verify read-only history, stock balances, report access and the absence of unexpected 403s. If the app needs reverting, retain posted corrections and their links.
