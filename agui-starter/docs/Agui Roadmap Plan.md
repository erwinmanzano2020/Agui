# Agui Roadmap Plan

## Source of Truth
- Development Operating Principles: [agui-development-operating-principles.md](./agui-development-operating-principles.md)
- HR execution snapshot: [`docs/hr/hr-status.md`](../../docs/hr/hr-status.md)
- HR frozen contracts: [`docs/hr/hr-master-plan.md`](../../docs/hr/hr-master-plan.md)
- HR execution-aligned plan: [`docs/hr/hr-master-plan-expanded.md`](../../docs/hr/hr-master-plan-expanded.md)

## Current System Phase (Canonical)
- **Operations · Inventory Release 3, owner approved 2026-12-29 through production.** Keep the ICC and Business Workspace scope. Distinguish additional output from cumulative totals per product in staggered processing, support finishing with no further output and starting work while a saved batch is open, and restore touch input where missing. Add processing history, manager corrections with reason and batch reference, a running Stock Card, discrepancy monitoring and production performance reporting. Reconcile previously posted corrections without deducting twice. Preserve original movements, tenant and branch restrictions, stale-state and retry protections. Audit prior VVS staggered production on live read-only. The owner subsequently authorized the Release 3 migration and deployment after verification. No stock adjustments or changes to the pending historical tally are authorized. Pricing, valuation, batch colors, POS, HR and Finance remain out of scope. See [Release 3 evidence](../../docs/devlog/inventory-release-3.md).
- On 2026-12-28 the owner approved the Business Workspace Inventory navigation and combined Stocks view through production. Use a consistent top bar and contextual left panel for Inventory. Keep Summary, Planning, Movements, transaction history, product filters and count review within current house, branch and role access. Reserve the same navigation pattern for future authorized apps. No change to stock posting, identity, HR, POS or phase gates.
- The owner approved Inventory Release 2 through production. Preserve the Release 1 launcher and branch access. In Stock & Planning and Movements, show counting units first and compatible kg or pieces underneath. Expand groups and picker choices on demand. Support manager setup by exact product, fixed grams per box, gradual variable-weight tracking with unweighed opening boxes, actual weights on new receipts and dispatches, partial returns, physical count reconciliation and weight-aware 58 mm reprints. Do not infer historical kg or activate local test settings in production. HR, POS and other phase work remain paused.
- The owner approved Inventory Release 1 through production. One Inventory tile opens the branch Overview in the Business Workspace, with role-aware navigation, existing count and planning alerts, and links into current workflows. Paired ICC uses a green edge-to-edge header, borderless home icons and a left group index with the draft on the right at desktop sizes. The Inbox read handler receives promised route parameters. The box-weight pilot, product editor redesign, advanced reporting, HR and POS changes remain outside this release.
- The owner approved **View Stock** on the paired Inventory Control Center. It shows the paired branch's send catalog and available stock in familiar counting units, with held goods and the latest item-linked movement available on tap.
- The owner approved the first **Planning & Intelligence** view under signed-in ICC for HQ and P3-VVS. It estimates stock coverage, shows confirmed arrivals, and flags shortages. Planning introduces no automatic stock movements or changes to the POS contract. The owner approved an attention-first view, multi-product daily usage, received-delivery matching and a saved forecast source per branch.
- On 2026-12-13 the owner approved the local ICC Planning follow-up. Operations exposes Planning & Intelligence, the paired ICC shows read-only coverage for its own branch, and product groups can summarize compatible variants with separate shortage alerts. Planning adds reversible recommendations based on lead time and buffer days, and can use validated historical patterns. Product managers can link variants to templates and schedule batches; started batches retain their eligible products. No automatic purchases, production or stock posting are authorized.
- The owner approved Dec 13, 2026 as the VVS HQ dispatch-history start for Days Left in the local and live ICC. Estimates require at least seven completed Manila calendar days from the cutoff and retain the existing dispatch activity checks. Stock and Movement History still use all records.
- The owner approved using the Planning stock-summary breakdown in paired ICC View Stock. Configured product groups open on tap, show compatible branch totals, and identify the variant with the earliest expected shortage.
- The owner approved the paired View Stock readability update with one Available column, shorter brand and form rows, explicit stock-total states, and separate All Stock, In Stock, and Needs Attention views.
- On 2026-12-14, the owner approved local receipt recovery and View Stock changes. Paired ICC Home can reprint the latest release recorded on that device. Signed-in managers can reprint saved releases in Movement History. View Stock aligns availability and Days Left and explains forecast gaps without lowering the forecasting threshold.
- The owner approved the local paired ICC View Stock table. Product variants are always visible in Product, Brand, Form / Size, Available and Days Left columns. Staff can tap a row for stock details and keep the column header in view while scrolling.
- On 2026-12-14, the owner locked **Business Control Center** as the planned owner and manager home for the existing business workspace. The plan calls for a short Needs Attention list with links to the relevant work and equal-sized tiles for the operations most useful to that business. **Inventory Planning**, building on Planning & Intelligence, is one of its tools and uses the same House- and branch-scoped inventory records as the ICC. The plan is deferred while the Inventory Control Center remains the active delivery focus.
- The planned Inventory Planning view groups coverage by branch, product and form. It supports a seven-day view and a selected planning date, with confirmed arrivals and the earliest projected shortage. Coverage may combine compatible brands within a form when the business marks those variants as interchangeable. Whole-stock usage includes whole dispatches and materials consumed in processing. Count each material use once, account for unused material returned to stock, and record finished output as incoming stock for its own form.
- The next ICC View Stock design puts **Product → Form / Size → Brand** in reading order. Product and form provide group context, and brand names remain visible on individual variant rows. Staff can see each variant's available quantity and open its details. Compatible form totals appear only when the available quantities can be combined reliably. Date-based planning stays in the planned owner workspace.
- On 2026-12-15, the owner approved a local ICC follow-up. Every form shows its available stock and Days Left, including forms with a single variant. Staff can open stock and forecast issues for an explanation and a shortcut to the assigned branch count or Movement History. Combined coverage requires interchangeable variants, comparable stock and sufficient usage history.
- The owner approved **Count here** and **Recent movements** within the paired ICC. Staff can record a count from a View Stock issue with their existing personal PIN and independently granted Count stock access. The manager queue retains approval. The paired ICC shows the last ten native movements for the selected item at its branch. The full history and workspace management remain on the signed-in owner side. Fingerprint and badge work are deferred.
- The owner approved reusable workspace catalog choices, duplicate product settings, and an atomic group bulk edit to support the ICC catalog. The owner also confirmed that VVS Hamleg Aurora Sliced #3 is counted in boxes. The unit correction is limited to that empty variant and preserves its approved piece count and stock balances.
- On 2026-12-11, the owner paused HR and reactivated **Operations for the Inventory Control Center slice**. This covers the visible station rename, the paired-device opening animation, branch-scoped Physical Count with manager review and audited stock adjustments, and 58 mm browser receipt printing. The Send Stock follow-up adds staff handoff choices, a touch keyboard, PIN confirmation after review, and Print or Skip with the saved release time and destination on the 58 mm slip. Physical Count and the quantity picker show counting units largest first and use the existing product conversions.
- On 2026-12-12, the owner approved Return Stock and For Checking in the Inventory Control Center slice. The original release caps partial returns. Paired staff use independently assigned branch permissions and a personal PIN to receive returns or decide what to restock or write off. Movement History preserves receipt and decision attribution.
- On 2026-12-11 the owner paused Operations, activated HR for the bounded Staff Enrollment slice, and approved its live release. HR owners and managers can share a House-specific link, review signed-out submissions, and use them in the existing Add Employee flow. Identity lookup and reuse remain scoped to the current House.
- The owner also approved the release of the previously implemented shared business onboarding flow. A future owner may request access while signed out or receive a direct invitation. A verified email and acceptance are required to obtain the existing Create business permission. Business capacity remains a separate plan control.
- On 2026-12-01 the owner paused HR, kept POS paused, and activated Operations as the sole active delivery phase at that checkpoint.
- On 2026-12-04 the owner approved the verified private HQ Station pilot for production. Scope covers workspace entry, Inventory, Receive Stock, Processing, Send Stock, and online paired devices for record-only releases.
- The next Operations release covers business branding presets with a live preview and product CSV upload with a review before save. Branch Management and plan controls are a separate release dependency. The VVS opening balance and movement-history import remains outside this release.
- On 2026-12-07 the owner approved the VVS HQ cutover after December 6 closing and before December 7 movements. Verified closing stock becomes the opening balance. The 182 confirmed Staff Station transactions keep their original business dates and references and do not contribute to available stock.
- The 15-inch landscape Movement Station uses larger task cards, labels, and controls on Home, Receive Stock, Send Stock, and Processing. Receive and Send use compact stable product groups, pinned categories, Rice size shortcuts, and a fixed quantity keypad. The workspace launcher uses equal-size tiles. Paired devices use separate Send, Receive, and Processing permissions on their assigned branch. Workspace owners enable the new tasks for individual staff. Staff confirm stock changes with their personal PIN.
- The [Operations plan](../../docs/agui/operations-inventory-staff-station-future-scope.md) records the workspace and device limits and local and hosted checks.
- POS remains paused at **POS-F3 Slice 12 Tender Intent runtime** from merged PR #488. Finance and Growth remain gated.

## HR Track Status
- HR-0 to HR-3.5: **implemented baseline, hardening paused**
- Historical checkpoint claim: HR was assessed as functionally complete at the then-approved MVP implementation baseline; the reactivated phase's required current-state audit must verify whether the intended lifecycle is complete end to end
- Remaining work is focused on:
  - regression depth
  - parity enforcement
  - UX consistency
  - runtime confidence
- Historical posture: HR was treated as undergoing stabilization rather than awaiting feature completion; this is evidence for the audit, not a current completeness determination

## Current Execution Focus
- Release the owner-approved Operations HQ Station slice with the verified catalog, inventory and device migrations.
- Preserve the existing HR and POS checkpoints and their frozen contracts.
- Keep Finance, Growth, offline device sync, and connected destination receiving outside this release.

## HR Stability Gate (Satisfied; POS Unlock Recorded)
HR can be considered stable enough to move forward **only** when:
- no known tenancy or cross-house leakage risks
- branch-limited behavior is consistent across all read paths
- metadata and row payload parity is enforced system-wide
- payroll run and payslip behavior is stable and predictable
- kiosk flows are operationally reliable
- regression coverage exists for all high-risk boundaries

Gate verdict (as of **2026-03-31 UTC**): **STABLE ENOUGH TO UNLOCK BOUNDED POS FOUNDATIONS**.
Checkpoint rationale: blocker-class HR streams for tenancy/access consistency, branch-scope parity, and no-leak parity are documented closed with no known blocker regressions remaining in repository evidence.
Transition record: this checkpoint is the sequencing unlock condition that moved active-phase focus from HR to POS; it is not a relaxation of phase controls.

## Historical POS Unlock (Superseded by Current Pause Decision)
- Next system: POS
- Historical status: POS was eligible to start in bounded foundation scope (conservatively unlocked by HR blocker-closeout checkpoint)
- Unlock condition: HR stability gate satisfied (**met on 2026-03-31 UTC**)
- Bounded POS foundations were permitted to proceed after the recorded HR stability checkpoint, within explicit POS scope limits
- Inventory-coupled and finance-coupled POS behaviors remain separately gated
- Historical note: HR remained hardening-active while POS proceeded. The current phase decision above now pauses POS and reactivates HR; this section records the earlier sequencing unlock and does not authorize current POS work.

## Historical POS Dependency Boundaries (Preserved)
The canonical module order remains unchanged: **HR → POS → Operations → Finance → Growth/advanced systems**.

POS continuation is split into explicit dependency-bounded layers:

1. **POS Foundations / Early POS (allowed after HR stability checkpoint)**
   - device/session/operator accountability
   - scoped draft-order behavior
   - bounded order-line foundations
   - no-leak + scope-first operational rules

2. **Inventory-Coupled POS (gated on Operations foundation)**
   - stock deduction
   - UOM inventory behavior
   - bundles, repacking, or raw-material-linked selling
   - supplier/inventory source-of-truth coupling

3. **Finance-Coupled POS (gated on Finance foundation)**
   - settlement/accounting entries
   - credit or payroll-deduction integrations
   - finance-ledger consequences

Historical roadmap interpretation: bounded POS foundation continuation was authorized after HR stability. The current phase decision supersedes that authorization while POS is paused; no POS layer may continue until a future explicit Roadmap/phase decision.

## Operations and Finance Role Clarification
- Operations owns inventory, purchasing, and stock-flow foundations.
- Any deeper POS behavior that mutates, reconciles, or depends on stock state must wait for Operations foundation readiness.
- Finance owns settlement, accounting, and ledger-facing foundations.
- Any POS behavior with finance-ledger or settlement consequences must wait for Finance foundation readiness.

## Tenancy and Identity Invariants Across Phases
- House remains the tenant boundary.
- Branch remains a location limiter, not a tenant replacement.
- Identity remains shared platform infrastructure across modules.
- Lookup-first behavior remains canonical across module boundaries.

## Notes
- This roadmap update is alignment-only and does not introduce new implementation scope.
- No module reordering is authorized.
- Any work that changes frozen contracts, tenancy boundaries, identity boundaries, or phase gates must be explicitly approved in governing docs.
