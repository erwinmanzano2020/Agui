# Inventory in Business Workspace

## Navigation decision

The owner approved a consistent slim app bar with a contextual left panel. Inventory is the first implementation. When another Business Workspace app is authorized, reuse `WorkspaceFrame` in `agui-starter/src/components/layout`. Provide the app name, icon, authorized main destinations, tools and durable shortcuts. Each screen supplies `WorkspacePanel` contents, keeping filter state in the screen that owns it. Scope data on the server. Navigation visibility is a convenience, never an access check.

Keep global actions in the bar. Put task-specific filters, queues and related links on the left. Keep primary decisions and search near the working content. The desktop panel can collapse, and narrow screens present navigation in a dialog. Maintain visible focus and an accessible name for every icon-only control.

## Inventory workflow

- Overview keeps daily tasks and review actions. Stock shortcuts use item-level attention rules. Recent receipts, dispatches and returns show up to five distinct transactions over seven Manila calendar days for managers.
- Stocks opens on Summary with current availability and recent movements. Planning and Movements reuse the same branch, category, stock status, product search and expansion state. Changing branches reloads the reporting context. Product groups start collapsed. Opening one level leaves the next level closed. The middle level follows the picker layout.
- Compare dates accepts two ranges of up to 31 days each. Today and the same weekday last week use the same Manila cutoff. Last week means the preceding Monday through Sunday. Movement totals use posted lines. Unavailable reports and missing weights must remain distinct from zero.
- Select availability to inspect matching items, open the existing planning actions or narrow Movements to those items. Select a movement amount to inspect the matching records. Search within those transactions or open the saved dispatch receipt. Full transaction details open in another tab to keep the stock table in place. History sources can be limited to recent records. Processing event references can differ from work IDs, so their posted lines are shown directly.
- Transactions keeps the stock balance and held materials sections alongside history, return and reprint routes for the selected branch. A branch without matching history shows an empty result. Count review provides a pending list and direct count access. Products keeps its lifecycle actions and adds packaging and category filters, tracking, pack size and the selected branch's availability.
- The existing stock planning path remains valid. The movement summary route forwards recognized report parameters to the combined screen. Daily usage, supply controls, forecast settings and receipt matching remain separate actions. This change performs no weight backfill.

## Verification checklist

1. Open the local Inventory tile. Check Overview, each top destination, the changing side panel, branch switching, folding and a narrow touch layout.
2. In Stocks, expand Hamleg, then Buo. Switch views. Check that children, filters, current stock and the fixed headers stay in context. Check Eggs in cases and pieces, and unknown box weights separately.
3. Open a nonzero day or week, inspect its dispatches, open a saved receipt and return. Compare custom dates. Check a branch with no transactions. Check the previous Movements URL.
4. Check the manager's Products filters and pending counts. Do not post stock, approve counts or print during read-only verification.

## Staged Project Control handoff

| Field | Release evidence |
| --- | --- |
| Project / Phase | Agui · Operations |
| Gate / Slice | Business Workspace Inventory, scoped to ICC workflows |
| Work Class | UI, navigation and read-only report composition |
| Status | Candidate for production verification against main |
| PR Number / URL | Pending — not yet independently verified |
| Base Branch | main |
| Expected Hosted Base SHA | 7b59a2aead248e70e2c7a7ffdddcce5865be0699 |
| Local Completion SHA | Pending — not yet independently verified |
| Hosted Head SHA | Pending — not yet independently verified |
| Canonical Documents Read | Agui operating principles, Roadmap, development guidelines and Project Control sync protocol |
| Canonical Documents Changed | Agui Roadmap Plan and this verification note |
| Runtime / Code Surfaces Changed | Workspace frame, Inventory navigation, Overview, stock summaries, transaction history, products and count review |
| Database / Migration Surfaces | Existing authenticated reads only. No schema, RPC signature, grant, policy or migration changes. |
| Authorization / Tenancy / Identity Impact | Preserve access checks. Intersect branch lists for balances. Pass house and selected branch to reports. Filter existing house history by branch name. No identity or session changes. |
| Owner Decisions Applied | Combined Stocks and shared navigation pattern |
| New Decisions Proposed | None |
| Risks / Gaps | Existing local account session bootstrap can report an entity permission error. Identity changes remain outside this slice. |
| Tests / Checks | See local checks below |
| Known Limitations | Local data freshness and existing history limits. No physical receipt printing or live writes. |
| Project Control Tabs To Update | Roadmap, Operations, verification evidence |
| Suggested Project Control Status | Pending deployment verification |
| Next Authorized Action | Verify release checks, merge and verify production |
| Scope Deviations | None |
| Stop Conditions Encountered | No authority to change identity behavior or activate paused apps. |

## Development checks before isolating the release

- Local Edge with touch enabled at 1920 × 1080 verified the top menu, stationary table header and panel, nested Hamleg expansion, product grouping, view switching, branch selection, filtered history, transaction detail, receipt preview, Count review and the variable-weight Products filter. At 390 × 844 the mobile drawer closed after a stock-view choice and the table stayed inside its viewport.
- HQ sample on December 28, 2026 showed 138 unweighed Hamleg boxes. December 21–27 reconciled to 4 boxes from 3 dispatches. December 14–20 showed 7 boxes, a difference of −3. Eggs showed 40 cases and 14,400 pieces. The previous movement link retained its search and movement type.
- All 15 focused inventory tests passed, including branch intersection, missing movement reports, date cutoffs, pending weights and archived products. The Windows npm test launcher exited without starting the suite. Running its TypeScript and Node steps directly produced 1,142 passes and 3 failures. Two were in HR GAP024 migration assertions and one was in POS shift time zones. Those modules remain paused.
- The existing browser session helper logged a local entity permission failure. The stock screens still completed their checks, including loading the saved receipt. This test used an authorized local manager session. Branch intersection was unit tested. A second house or live account was not used.
- The full local Webpack production build completed, including all 100 static pages, with cache and Supabase Edge runtime warnings. This build was on the development tree.
- The final independent type check and lint both exited successfully. Lint still reported warnings outside the changed Inventory and frame files. After the build, an unauthenticated request on port 3061 redirected to the local welcome screen.

## Release checks and limits

- Use the production base for the release branch. Check its type compilation, automated tests, lint and production build separately from the development tree. Use the hosted run on the reviewed commit for final evidence.
- Both local HR migration assertions depend on line endings. A read-only copy with LF passed 58 checks. Those assertions are absent on the production base. The existing POS shift test failed in Manila time and passed in UTC with all six shift checks. This is a separate host timezone risk in POS. No paused code or tests changed.
- The local tester has an authorized house role and only an auth UID identifier. The existing session lookup by email falls through to a denied entity creation. The two active VVS accounts checked have their own matching email identifiers. This does not establish compatibility for every account. Keep policies and identity records unchanged.
- The report uses existing authenticated picker, planning, weights, layout, count and movement reads. The old movement route checks the manager role and branch before forwarding allowed filters. Check denied access, transaction details and branch isolation on release. No new database permission, migration or stock adjustment is part of this UI release.
- Roll back by reverting the UI commit or restoring the prior production deployment. No data rollback is required.
