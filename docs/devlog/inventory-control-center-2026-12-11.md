# Inventory Control Center

The owner reactivated Operations for the Inventory Control Center slice. The signed-in workspace and paired device use the new display name. Existing links and paired-device sessions continue using their existing routes. The paired device plays a short opening animation and honors reduced-motion settings.

## Physical Count

Open Physical Count from the signed-in Inventory Control Center or Inventory page. Staff can count stock at their assigned branches. Business owners and inventory managers can review counts for the business. The count form uses the stock unit of each product. Only the stock unit determines whether fractional counts are allowed. A blank quantity skips the product and zero counts an empty shelf.

Submitting a count records the branch, counted quantities, expected stock, and who counted it. Owners and managers review the difference and enter a reason before approving or rejecting it. Approval adds each difference to the inventory ledger and records the manager and reason in Movement history. Rejection leaves stock unchanged. A changed balance or stock unit requires a recount. The database checks those values under the same product locks used by receiving, sending, and processing. Retrying the same decision does not apply another adjustment.

The paired device continues to use its existing permissions for Receive Stock, Send Stock, and Processing. Physical Count uses the signed-in workspace.

## Receipt printing

The completed Receive Stock, Send Stock, and Processing screens provide Print receipt. The print view uses a narrow black-and-white layout for 58 mm receipt rolls. On the physical device, select GL Printer58 in the browser print dialog, use the driver's 58 mm roll paper setting if available, and turn off browser headers and footers. The printer selection and print confirmation are managed by Windows and the browser. Paper width and output still need a test print on the physical device.

## Send Stock handoff and receipt follow-up

Delivery uses staff choices and an Other person keyboard. Pickup opens the same keyboard for a name. On a paired device, Release stock opens a masked six-digit keypad after review. The existing release permission and PIN checks apply. On a wrong PIN, stock and the draft stay intact and the keypad clears.

The Send Stock confirmation displays the destination and original release time in Philippine time. Print receipt returns to Home after the browser print interaction, and Skip printing goes directly to Home. The 58 mm template removes repeated variant details and adds 15 mm of space after the last line. The new receipt RPCs return metadata from the existing saved release and preserve the existing RPC signatures. Kiosk printing uses the printer selected on the device. Test the actual GL Printer58 paper feed and tear-off before relying on silent printing.

Local checks covered unauthorized release, bad PIN with no deduction, a repeat request returning the original receipt metadata, and the paired 1920×1080 workflow through the touch keyboard, masked PIN, Print receipt, and Skip printing. The browser test captured the generated print view without sending it to a physical printer. The older HQ dispatch suite also reproduced a stock-history assertion failure with its unmodified main-branch test against this local database.

## Counting units

The quantity picker sorts by the number of stock units per counting unit, largest to smallest. The first field receives focus for a preselected product and when staff choose a variant. Physical Count displays the same ordering. Tap the product name or press Enter in search to move to its largest counting unit. Blank quantities skip the product and an explicit zero counts an empty shelf. The count service validates the current conversion before storing the total in the existing stock unit. For eggs, 1 Case plus 5 Trays plus 2 Pcs equals 512 Pcs. The local VVS egg catalog now mirrors the six live egg variants' Case, Tray, and Pcs conversions.

## Send Stock receipt layout

The release receipt puts the delivery or pickup name under the destination as Care of. The Qty, UOM, and Item Description table groups multiple counting units under one product description. Total items counts products. When the same staff member prepared and checked the stock, the receipt uses one attribution line. The print view adds a short dashed tear guide 15 mm below the footer so that the gap is followed by printed content. Verify that the full footer clears the tear edge on GL Printer58.

## Return to HQ

An owner or inventory manager opens a posted Send Stock release in signed-in Movement History and selects Return to HQ. Enter actual quantities in the original release units, split between restock and items kept for checking, enter a reason, and confirm that the stock arrived. The authenticated recorder is recorded as the receiver. Return history links back to the original release reference.

The return credits available stock at the original sending branch for the restock portion only. Items kept for checking count against the remaining quantity but stay outside available stock. Returns never alter the original release or add stock to a destination. The server locks the release during validation and keeps retries idempotent. Imported history entries cannot start a linked return. The initial version supported signed-in entry only. The paired-device follow-up below adds staff entry and dispositions.

### Local Project Control handoff

- Project and phase — Agui Operations. Gate and slice — Inventory Control Center, Return to HQ. Work class — inventory workflow, schema migration, and access control. Status — implemented and verified locally.
- Base branch — local `develop`, existing HEAD `99afb17c433d09b7c339fc0371a68767a1c22308`. Local completion SHA — pending commit. Expected hosted base, hosted head, and PR — pending independent hosted verification.
- Canonical references — the root and applicable nested AGENTS files, operating principles, development guidelines, Roadmap, Project Control sync protocol, database access guidelines, and this devlog. Canonical changes — the Operations entry in the Roadmap and this devlog.
- Runtime changes — original release action, return form and signed-in server action, and Movement History. Database migration — `20261212000000_operations_hq_returns.sql` adds return records, authenticated RPCs, and a restock-only ledger delta.
- Authorization, tenancy, and identity — reuses the existing manager guard and signed-in actor. The return and its lines must match the original house, branch, release, and product. Direct table access is revoked. The migration adds no identity or role contract changes.
- Owner decision — support returns from posted Send Stock. No new phase, contract change proposal, or scope deviation. Return entry uses base stock units and the signed-in workflow. Historical imports and future disposition of held returns are outside this slice.
- Tests — local database migration and rollback-only test for stock, held quantities, limits, replay, history and access. The scoped lint, app TypeScript check, station-route tests, signed-in 1920×1080 browser flow, and production build against local Supabase passed.
- Project Control tabs — phase and execution status, decisions, and PR tracking when hosted. Suggested status — locally verified, pending hosted delivery. Next authorized handoff — local review. No production writes.

## Paired Return Stock and For Checking

In signed-in ICC, an owner opens Device setup and grants **Return stock**, **Decide held returns**, or both to active staff assigned to the paired branch. Staff with an existing branch PIN can keep it when permissions change. Both new permissions default to off. Staff record returns and checking decisions at the paired ICC without a workspace sign-in.

In **Return Stock**, choose the original release or search by its reference or destination. Enter quantities under **Restock** and **Damaged / Needs checking** using the original stock unit, add a reason, and confirm with the receiver's PIN. The original release caps how much can be returned. Signed-in Return to HQ is still available to the existing inventory managers.

**For Checking** lists held return lines at the device's branch. The checker enters how much to restock or write off, adds a reason, and confirms with their personal PIN. Quantities left over stay pending. Only stock cleared to restock increases available inventory. A write-off removes the quantity from the queue without a second inventory movement. Movement History includes the receipt, checker, reason, quantities and original release reference. Use its **Return** filter to see both types of entry.

Migration `20261212000001_operations_paired_returns_and_checking.sql` adds private decision records and grants, and extends the ledger with cleared restocks. Existing RPC signatures stay callable. New device RPCs verify the current pairing under the original house and branch and require the applicable employee PIN for writes. Employee identity records and existing assignment rules stay as they were. Direct table access is revoked. The migration reloads the PostgREST schema cache. Pairing is online. Checking decisions are recorded through the device, and signed-in managers can review the audit history.

### Local Project Control handoff

- Agui Operations · Inventory Control Center · paired returns and held goods. Owner decision applied in the Roadmap. This is inventory workflow and migration work in the active phase.
- Base branch is local `develop`. Local completion SHA, expected hosted base, hosted head, and PR verification are pending. Local verification precedes hosted review.
- Canonical references are the operating principles, applicable AGENTS files, Roadmap, development guidelines, database access guidance, Project Control protocol, and this devlog. Canonical edits are the Roadmap and this devlog.
- Device home, Device setup, paired actions, signed-in Movement History, and typed database calls implement the approved flow. The additive migration safeguards house, device, branch, release, and item linkage. It preserves the current PIN and staff identity model.
- Project Control tabs for phase and execution status, decisions, and PR tracking can reflect local testing and pending host delivery. No production changes.

- Local checks passed for the existing signed-in return, independent permissions, cross-branch rejection, wrong PIN, repeat submissions, partial held decisions and audit. A 1920×1080 paired Chrome smoke test and a signed-in Movement History smoke test passed. The existing paired Receive and Processing suite passed when its fixture used a branch without pre-existing processor grants. The synthetic browser records were removed.
- Scoped lint and TypeScript checks passed. The production build passed with local Supabase. The physical touchscreen has not been tested in this pass.

## Paired View Stock

The ICC home opens a read-only stock viewer for the branch already assigned to the device. The viewer uses the active Send Stock catalog, existing section and variant ordering, and the category pins on that browser. All products are visible by default. Staff can search, jump to rice sizes, use the optional In stock only filter, and refresh the view to get a new online balance. The screen shows the time of the last successful refresh.

Available balances use the stock ledger and the product's configured counting units. The product detail shows For Checking and In Processing as separate quantities. It shows the latest Agui event that is linked to the selected product and branch. Imported movement history has no stable item link and is excluded from this detail. Processing-only and archived products stay outside this send-catalog view.

Migration `20261212000002_operations_paired_view_stock.sql` adds the read-only item detail RPC. It derives house and branch from the existing valid device pairing. An unpaired or revoked device receives no data. The RPC does not grant access to the ledger tables, expose staff identities, or change stock. The existing Send Stock read and movement permissions retain their behavior. The migration reloads the PostgREST schema cache.

### Local Project Control handoff

- Agui Operations · Inventory Control Center · paired View Stock. The owner approved the read-only view in the active Roadmap slice. Planning & Intelligence is a separately discussed follow-up.
- Local base is `develop`. Local completion SHA, expected hosted base, hosted head, and PR evidence are pending. The staged scope is paired station home and viewer, catalog display helpers, typed RPC, local migration, and verification.
- Canonical references are the operating principles, applicable AGENTS files, Roadmap, development guidelines, database access guidance, Project Control protocol, and this devlog. The Roadmap and this devlog describe the new work.
- Project Control tabs for phase and execution status and decisions can reflect local verification. The new RPC reuses paired device authentication, enforces house and branch, and does not change data access for stock writes or staff identities.
- Local verification passed for lint, TypeScript, the production build using local Supabase, and a rollback-only SQL test for branch and house isolation, revoked pairing, available balance, held quantities, and latest movement. The 1920x1080 browser test covered saved category pins, Rice shortcuts, empty balances, egg quantities, item details and refresh. Synthetic browser data was removed.

## Planning & Intelligence

Open Planning & Intelligence from signed-in ICC or Inventory, then choose a branch. Inventory product names link to the corresponding planning detail. The list shows stock on hand, dynamic days of coverage, the next confirmed supply date, and a Needs Attention filter.

The first slice uses a trailing 28-day window of completed Manila business dates. The branch named HQ calculates its dispatch rate over calendar days from the first recent item-linked native dispatch, with at least seven days of coverage, at least three dispatch days and at least one dispatch in the last seven days. Other branches use manager-recorded daily sales or usage. Missing days are omitted, an explicit zero is a recorded day, and forecasts require seven recorded days, a recent entry, and either three nonzero days or a fully zero sample. A recorded zero rate, unknown balance, ambiguous stock unit or thin history can leave Days Left unavailable. This first estimate can understate demand during past stockouts. It excludes historical imports without stable product IDs and does not read or alter the paused POS contract.

Managers confirm a delivery date and remaining quantity, or link an existing open processing batch. Only confirmed, compatible quantities with current or future dates enter the projection. Overdue arrivals are flagged separately. Already-posted partial output reduces the batch quantity still expected, and finished or cancelled batches stop contributing. Close delivery confirmations after arrival, cancellation or rescheduling. Receive Stock and Processing continue to post inventory separately. The projection checks for shortages over the next seven days or through the next confirmed arrival when it falls later. It assumes arrivals on the stated date and uses the recent usage rate. No stock movements or purchasing actions are triggered.

Migration `20261212000003_operations_stock_planning.sql` adds private planning inputs and authenticated manager-only RPCs. It checks house, branch, product, batch scope and stock units. It reuses the existing identity and ledger contracts, revokes direct table access, and reloads the PostgREST schema cache.

### Local Project Control handoff

- Agui Operations · Inventory Control Center · coverage and confirmed supply. Owner decision recorded in the Roadmap. Local base branch is `develop`. Local completion SHA, hosted base, head and PR are pending.
- Canonical references are operating principles, applicable AGENTS files, Roadmap, development guidelines, database guidance, Project Control protocol and this devlog. Canonical edits are the Roadmap and this devlog.
- Runtime surfaces are signed-in ICC and Inventory entry points, branch planning view, server actions and stock projections. Database scope is the additive planning migration. Tenant and authorization checks use the existing stock manager access guard. Existing stock and identity contracts are unchanged.
- Known limitations include manual coverage input at P3-VVS, manual delivery confirmation close, and estimates that exclude legacy records without item links. Project Control tabs for phase status, decisions and local verification can reflect the new slice. Next handoff is local review.
- Local verification passed for scoped lint, TypeScript, forecast and shell tests, and rollback-only SQL tests against VVS HQ and P3-VVS. A signed-in 1920x1080 browser test exercised HQ batch confirmation, P3-VVS daily usage and delivery confirmation, Needs Attention, and closing a commitment without changing stock. Synthetic records were removed. The existing local data currently has no items with a reliable coverage estimate or confirmed arrival at either branch.
- The production build passed against local Supabase. The planning migration and feature remain local.

## Planning decisions and received delivery matching

Planning opens on **Needs Attention**. Each alert shows the expected shortage date or the issue with its supply. **Needs data** shows tracked items with insufficient history. It explains missing recorded days or recent activity. Days on hand use stock already available. A separate coverage status says when the forecast also depends on confirmed supply.

On a branch that uses recorded sales or usage, select **Record daily usage** to save changes for multiple products and one completed day. A blank field leaves any existing record alone. An entered zero records a confirmed zero. The save validates the whole submission before updating any rows. A manager can change the forecast source under **Forecast source**. The value belongs to the branch identity. The migration preserves the existing HQ dispatch source and recorded usage defaults, and new branches start with recorded usage.

From a signed-in manager's Receive Stock confirmation, **Match to confirmed delivery** opens the planning view for that posted receipt. Managers can also open a delivery in Planning and choose **Match posted receipt**, including receipts posted from another station. Select the eligible receipt and the quantity to apply. Matching is an explicit review step. A receipt from another branch, product, unit or before the confirmation is ineligible. Partial matches reduce the remaining incoming quantity, and concurrent or repeated matches cannot allocate the same units twice. Matching never posts or deducts inventory. A confirmation can be rescheduled with an audit record or cancelled. If a batch has an active confirmation, Planning links directly to its Processing screen.

Migration `20261213000000_operations_planning_actions.sql` adds branch source, receipt match and reschedule records, with direct table access revoked and RLS enabled. The new manager-only RPCs enforce house and branch. The existing single-item usage and planning read signatures remain callable. Identity, Receive Stock posting and POS behavior are unchanged. The migration reloads the PostgREST schema cache.

### Local Project Control handoff

- Agui Operations · Inventory Control Center · Planning usability and confirmed-supply accuracy. This is a bounded owner-approved follow-up in the Roadmap. Local base is `develop`. Hosted base, hosted head, local completion SHA and PR are pending.
- Canonical references are operating principles, applicable AGENTS files, Roadmap, developer guidance, database access guidance, Project Control protocol and this devlog. Canonical edits record the approval and workflow.
- Runtime surfaces are signed-in planning, the signed-in receipt completion action, and typed authenticated server calls. The migration changes the calculation of pending supply only. It preserves receipt write signatures and staff permissions.
- The paired receipt screen has no planning access. Managers can still match its posted receipts through signed-in Planning. Matching is explicit, and local work is ready for review before any hosted release. Project Control phase, decisions and verification tabs can record the result.
- The local production build, scoped lint, forecast tests, and rollback-only planning regression tests passed. SQL verification covered source persistence across rename, atomic multi-product usage, partial matches, quantity caps, idempotency, rescheduling, cancellation, and cross-branch access.

## 2026-12-13 Planning, catalog, and processing follow-up

- Planning is visible in the workspace Operations launcher for inventory managers. The paired ICC receives branch-only coverage metadata through its validated device session.
- The stock summary uses the configured product group, display breakdown, and explicit substitutability. Mixed stock units and differing pack sizes do not produce a combined quantity. Variant shortages stay visible.
- Group lead time and extra stock days drive advisory targets. Confirmed dated supply reduces the shortfall. No orders or stock movements are generated.
- Forecasting uses recent data until the observed history supports a more accurate weekly, four-week, or 52-week pattern. We retain recent estimates for sparse data. A 52-week comparison preserves the weekday and does not model holidays separately.
- Variant links can be saved with a product, and template rules can include new variants that match a catalog group and form. A new batch captures the eligible products and optional brand rule when it first saves. Existing batches retain the choices they had when the migration applied.
- A scheduled batch has a branch, output, start date and expected ready date. Ready stock posts only through Processing and reduces the pending quantity on the schedule. Schedule cancellation is limited to entries that have not started. Existing processing verification and PIN permissions still govern stock writes.
- The migrations are local and additive. New manager RPCs validate the house; the paired RPC validates the device session and derives the branch from that device. No HR or POS contract changes.

### Local verification and handoff

- Forecast and counting-unit tests passed. An isolated PostgreSQL fixture exercised weekly pattern selection, stock-unit aliases, different HQ and P3-VVS balances, paired-session rejection, and the pending quantity after output becomes ready. The fixture used synthetic stock and a simulated ready event.
- After Docker recovered, all follow-up migrations applied to the existing local database. The HQ and P3-VVS planning regressions, paired task permissions, scheduled processing, historical usage and paired forecast scope passed there. The full production build is blocked by the existing Alliances route parameter type. Browser checks opened the Operations planning tile, HQ and P3-VVS coverage, and the Product Creation stock summary and template preview. The paired browser opened View Stock and toggled Needs Attention at 1920 × 1080 with touch input.
- The owner approved local implementation. The workspace is on the development branch, with hosted PR, hosted commits, CI and review pending. The new read/write surfaces are limited to the Inventory Control Center slice and use House-scoped managers or the device's own branch.

### Paired stock group display

View Stock uses the configured brand, form or variant breakdown for organized product groups. The group header shows compatible branch totals and identifies a matching variant needing attention. Opening the group retains the other matching variants for comparison. Rice keeps its pack-size shortcuts. The paired forecast now exposes the first dated stock gap for the validated device branch and accounts for confirmed supply before that gap.

Local verification passed for a shortage before a later batch, an earlier delivery covering the gap, and valid paired-branch scope. The 1920 × 1080 touch browser opened Eggs, showed Small and Medium, opened Belly BISO by brand, and toggled Needs Attention.

### Paired View Stock readability

Group totals and variant balances align under Available. Groups without a reliable total show the reason. Repeated product group names show their catalog context, and expanded brand rows show comparable subtotals and shorter variant labels. The stock view buttons are mutually exclusive so Needs Attention includes out-of-stock products. The paired forecast adds display states and known quantities for the same validated device branch. Existing balance and movement records are used as stored.

Local SQL checks passed for unknown stock, incompatible pack sizes, and a complete compatible total. The 1920 × 1080 touch browser verified the aligned Available column, the compact Boneless breakdown, and switching between all three stock views.

### Processing release review

Saved custom batches keep both product pickers open to eligible inventory items. Planning validates batch confirmations against the output choices captured when the batch started. Catalog edits preserve the effective output eligibility of unstarted schedules, including when a manual link replaces a group and form match in the same save.

### Receipt recovery and clearer stock coverage

ICC Home reopens the latest saved dispatch from the paired device. Movement History reopens each native saved dispatch for permitted managers. Reprints use the persisted reference, release time, destination, handoff names, original product labels and counting-unit displays. New dispatches capture the source branch label at posting. Older dispatches use the current source branch label when there is no original snapshot. Legacy imported movements without a native release have no receipt. Reprint reads are scoped by House and manager role, or House, branch and paired device. The reprint action only prepares a browser print job. The 58 mm layout retains the 15 mm tear allowance.

The paired Stock screen aligns Product, Available and Days Left. It shows where usage history is still building, where usage is stale or zero, and where staff should open variants for their separate coverage estimates. This uses the current forecast calculation and branch scope.

Local smoke checklist. Open the paired ICC Home and reprint a saved dispatch. Match the reference, timestamp, destination, handoff and counting units with the release. Repeat from a signed-in Movement History entry and verify stock and release counts are unchanged. Try a new paired device and confirm that it has no receipt to print. On View Stock, expand a product group and check availability, individual coverage and the Needs Attention filter at landscape touchscreen size.

### Paired View Stock table

The default stock view shows every matching variant in a five-column table. Shaded product cells retain group context while scrolling, and the header stays visible inside the stock list. A full row opens the existing item details. Compatible totals are shown only when the full group is visible. Individual forecast states, confirmed arrivals, existing stock filters and Rice shortcuts use the same branch snapshot as before.

The Product column uses a single merged label for each group. The label stays just below the sticky column header until its group scrolls out. Alternate shading and two-pixel dividers run across the full group. Each variant row still opens its own details, and the merged label shows the stock total only for a complete compatible group.

Brand names appear once within each product and stick only across their own rows. The stock table keeps variants of that brand adjacent. Groups with unknown balances explain why a complete total is missing. Form / Size keeps identifying pack sizes and omits pack words repeated in a displayed balance.

### Form / Size in ICC and the stock picker

ICC View Stock puts Form / Size before Brand. A complete form can show a subtotal when quantities and packages match. Brand and each variant estimate appear on the tappable variant row. The product-group picker setting uses the same Form / Size label in the product preview and in the stock picker. Branch stock posting and forecast calculations retain their existing contracts.

The local VVS refresh preserves local operational entries. Copied live movements are historical records and do not add or subtract stock. The local balance baseline is reconciled to the same read-only live snapshot, with the existing local ledger deltas accounted for separately.

### Form stock summaries and issue links

The stock table shows availability and coverage inside every form cell. Confirmed balances are labeled when a variant still needs checking. Compatible totals use the full form, including variants hidden by table filters. Different pack sizes or units keep their own balances. For interchangeable forms with known balances and usable rates, Days Left divides combined available stock by combined daily usage. The paired branch forecast adds the existing rate to its response. The forecasting rules, branch scope, production schedules, and stock posting contracts are unchanged.

Tap a stock issue to see the affected variants and open Physical Count with the branch and exact variant selected. Tap a usage issue to review Movement History for the branch and product. Links open a separate tab and require the existing business sign-in and permissions. Closing the issue leaves the stock list in place.

Smoke checks cover the 1920 × 1080 stock table, a single-variant form, a partially known form, the two issue actions, and the sign-in boundary without creating any stock movements.

The touchscreen refinement gives the form summary more space, identifies the stock unit beside the form, and separates forms with a full-width divider. A single variant uses one availability figure in the form summary. Multi-variant forms retain the individual brand balances. Brand details carry the variant forecast and incoming supply. Form coverage details show the average when there is an estimate, and the count shortcut names the number of affected brands when each has one affected variant.

### Count here and Recent movements

Open an affected variant in View Stock and tap **Count here**. The station loads the saved counting units and verifies the employee's personal PIN when submitting. Zero is an explicit count. The owner grants **Count stock** in Device setup for an employee's current branch. The permission starts disabled and is independent of the existing station tasks. A moved employee needs the new branch permission granted again.

The paired submission records the employee name and ID, device, and paired branch in the existing pending Physical Count queue. A manager reviews the count through the existing signed-in page. The balance changes only on approval. The device action has no approval capability. It uses the existing PIN lockout and checks identifiers, enabled catalog status, stock and counting conversions at submit. A repeated submission of the same draft is idempotent.

**Recent movements** opens in the station and lists up to ten native records for the selected catalog item at the paired branch. The existing latest result remains available and the RPC adds a recent list. Archive imports and cross-branch history remain in signed-in full history. This work uses the existing manager permissions and is local to ICC.

Rollback SQL verification covers branch and tenant isolation, permission, PIN, revoked devices, stale amounts, zero and compound counts, pending review, idempotence, and the existing signed-in count flow.

### Manage Products catalog standardization

Owners and inventory managers can add reusable Units, Departments, Categories, Brands, and Forms / Sizes in Product options. Current labels remain available. Categories follow the selected department. Add and Edit share the dropdowns. Counting conversions remain on the individual product. Duplicate settings prefills a new product draft with its catalog and counting configuration. A new SKU, stock history, and explicit processing-template links are managed independently.

Bulk edit lets managers filter by group and review changed fields before submitting one atomic save of up to 100 rows. The existing product editor validates the saved version and enforces duplicate and unit rules. Any invalid row cancels the entire batch. Base units stay locked in ordinary edits.

VVS Aurora Sliced #3 is a separately approved zero-stock unit correction. The original physical count remains 0 pieces, and the audited catalog now uses Box. If an approved zero count exists, planning carries that zero forward under the corrected label. The private correction rejects existing stock movements, opening records, pending counts, supply plans, or active processing references that require a separate migration.

### Official HQ forecast start

Dec 13, 2026 is the owner-confirmed start of regular dispatch recording for VVS HQ. Usage counts completed Manila calendar days from the cutoff within the existing lookback windows, including days with zero dispatches. The existing minimum of seven completed days and three dispatch days still applies. Stock balances, earlier Movement History, and forecasts for other branches retain their existing logic. The migration sets the cutoff for live VVS HQ and the local VVS fixture when the branch uses dispatch history.

### Receive and Send picker layout

The Receive and Send pickers use a white surface in light mode with clearly tappable product tiles. Each group occupies its own section in a single vertical sequence. Wide landscape layouts show up to three tiles per row. Tiles display the form or product label, availability where applicable, and the next action. All categories share one horizontally scrollable row, with pinned categories near the start. On wide landscape displays, the narrow Jump to group index jumps to the corresponding heading and follows the same search, department, category and stock filters as the list. The selected items panel and quantity entry use the existing station controls.

The Jump to group buttons place the target heading about one quarter down the scroll area when space allows. A highlight identifies the latest jump. Categories and group shortcuts have visible button surfaces. The left Draft receipt shows selected product details, counting units and quantity, with the existing edit and remove actions available before Review.

### Picker appearances and stock states

Product setup saves an optional short label and a palette color with the catalog variant. The same setting appears in both Receive and Send, and the preview shows available, out-of-stock, and draft states. Shared tiles use a common appearance when their variants agree. Egg sizes show short labels in a fixed large-to-small order. Send uses gray for disabled out-of-stock tiles. Receive accepts new inventory for those same products. The draft shows explicit quantities and the Review button counts selected lines. The migration uses the existing manager-checked catalog save and scoped picker projections. No stock history or receipts are changed.

### Editing the shared picker layout

Signed-in inventory managers can turn on Edit layout from the Receive or Send picker. Tapping a card opens its group editor with touch controls to move it earlier or later and set a shared title and color. Saving updates the House-wide layout used by both pickers. Paired devices read it through the validated station session. Editing on the paired device also requires a manager session for that workspace. Product-level appearance remains the fallback, egg sizes retain their default order until a manager saves a layout, and new cards in a customized group go to the end. Group saves reject stale revisions. Layout settings leave draft quantities and the stock ledger intact.

### Touchscreen picker and group ordering

Receive and Send share a three-column grid on wide landscape displays. The group index sits on the left and jumps to the selected heading about one quarter down the picker where space allows. The draft receipt sits on the right. In-stock tiles use a white surface in light mode, with a centered label in the configured color. Send out-of-stock tiles use a gray surface.

Managers can drag group and card handles in Edit layout or use the move buttons. Group order is saved for the House and applies to both Receive and Send. Card order is saved within each group. Each save checks its revision, and the device uses its existing House-scoped session to read the layout. Saving the layout only writes presentation settings.

### Picker readability and touch feedback

The product group highlight follows the picker scroll position. Group shortcuts still target the quarter-height reading line. The category row provides the All products filter. Cards keep their saved positions and emphasize brand and quantity under the centered label. A grouped stock card states how many choices are available. Review is inside the draft footer, and the editor indicates when changes are unsaved.

The draft lists mixed-unit amounts on separate lines in counting order. For a touchscreen smoke check, jump to Hamleg, select the exact brand and enter 2 boxes. Then pick Medium Eggs in case, tray and piece units, edit the quantity from the draft and open Review.

### Picker header and draft context

The Receive and Send picker top bar contains station navigation, the picker title and product search with its touch keyboard. The draft header displays the dispatch route and preparer or the receiving location and receiving details. Change opens the existing setup dialog from the draft. Review stays at the bottom of the draft.

### Standalone group navigation

The wide Receive and Send pickers place Jump to group, the product picker and the draft in separate panels. Categories stay in one row with scroll buttons when needed. Department and stock filters sit directly below the category row. Pin categories opens from Station options and continues to save on this device.

### Send stock defaults

The wide picker places the draft on the left, product tiles in the center and Jump to group on the right. Send starts with In stock. All stock shows unavailable tiles, and the empty filter state offers Show all stock without clearing the search. Receive displays all catalog items.

### Picker card and group list polish

Product headings have a gap above their tiles and a larger gap between groups. Normal tiles show stock or the number of choices and preserve the in-draft status. Tapping anywhere on an available tile opens the existing choice or quantity dialog. Edit layout retains its Edit card label. Jump to group uses full-width text rows and a thin scroll thumb on a transparent track.

### Send dispatch review

Send Review places the dispatch route, preparer, items and quantities in the left panel. Release details and the release action share the right panel. The action indicates the next required field and unlocks after the checker, handoff method and handoff name are present. On a paired station, Release stock opens the existing PIN confirmation. Editing items and canceling PIN entry preserve the draft.

### Pick before dispatch details

Send starts in the picker when the source branch is fixed. When more than one source is available, the operator chooses a source before picking from its stock. Review requires an explicit destination, preparer and checker before handoff and release. Paired stations use the permitted releaser list and that person's existing PIN confirmation. The review route updates with the chosen destination. The details and draft survive edits to the item list. A short review sits below the toolbar with room for handoff choices to expand downward.

### Review field icons and staff pickers

Dispatch Review pairs the field labels with distinct SVG icons. Prepared by and Checked and released by open separate staff pickers. A tap selects the name and returns to Review, and longer lists offer search with the station keyboard. Small destination lists and the Delivery and Pickup options stay inline. The releaser choices and PIN confirmation continue to use the station's existing permissions.

The Send picker omits the source and destination reminder on fixed-source stations. Review shows and collects the destination. The source control remains available when the signed-in sender can choose among multiple source branches.

### Paired ICC Home polish

The paired Home uses the station green toolbar and shows the branch beside the business name. The six tasks keep their fixed positions and use larger warehouse icons and labels. For Checking shows a highlighted count when work is pending. Reprint last receipt stays one tap away in the utility row below the grid.

The paired Home uses a white canvas in light mode, a slim business and branch header, and a compact grid of large icons with centered labels. The full icon-and-label area opens the task. For Checking adds a count badge when work is pending. The labeled reprint shortcut sits beneath the grid at its right edge.

The paired and signed-in station screens use white canvases and panels in light mode. The Home launcher uses white icon tiles with green press feedback, and the picker and review toolbars use a thin divider. Shared dialogs keep a dimmed backdrop and touch feedback. The stock viewer uses alternating neutral group surfaces and a stronger divider between products. Availability, draft, selection, and warning styles remain distinct. Dark mode uses dark surfaces.

### Product lines and counting-unit codes

Add and Edit Product accept an optional Product Line and a Variant such as Pork, Sliced #3, or Medium. Variant uses the existing form field for picker grouping and processing rules. Product Line participates in catalog variant uniqueness within its House and group. When a line is present, a blank Display Name generates the brand, variant, line, and pack size, for example Gemma Pork Siomai · 1 kg. Existing names remain editable overrides. For automatically named records, the form generates an updated name when the manager saves revised details.

The base counting unit and each additional unit can store an optional SKU and barcode. Each unit SKU and barcode must be unique within its House, and barcodes are stored as text to preserve leading zeroes. The product SKU remains a separate catalog field. Unit codes are catalog configuration. Scanner integration can use them in a later release. For Gemma Pork Siomai, a Case containing 12 Packs belongs to the same product balance as a Pack.

Copy product setup and Save & add another variant open the same Add Product form with the source's group, brand, product line, packaging, and counting conversions. The new draft clears the variant, custom display name, picker label, product SKU, and unit codes. A new save creates its own product record. Existing stock history and template links stay with the source.

### Catalog setup and contextual previews

Managers can add Departments, Categories, Brands, Product Lines, Variants, and Units inline from Add/Edit Product. The saved option is selected in the current draft. A category belongs to the selected department. Product groups can be created within product setup or managed from Manage Product Groups. Saving a new product opens Manage Products for its group and highlights the saved row. Save & add another variant opens the copied setup with focus on Variant.

The location, identity, appearance, and counting previews sit beside their fields on wide screens and below the fields on narrow screens. Picker previews use the existing picker grouping rules with active catalog products plus the unsaved variant. The appearance preview uses sample availability. Shared tiles read the saved card appearance or group default color. The colored area is the tile header, and unavailable Send tiles use gray. Editing cards in Manage Product Groups writes the same layout as editing cards in ICC.

Catalog Settings displays option usage and supports rename, explicit merge, archive, and restore. Rename and merge stay within the House and category department. Conflicting catalog changes roll back instead of combining stock items. Unit maintenance changes future catalog choices while saved stock and conversion units stay attached to their product. Archiving a group hides it from new setup and preserves its existing products. The migration adds these states and manager-only updates to the existing catalog and picker contracts.

## Inventory Release 1

The owner authorized the scoped release from the deployed #542 baseline. One Inventory tile opens Overview. Other authorized apps retain their links. The launcher shows branch notices in the bell and Inventory badge, with amber for pending work and red for urgent shortages. A known zero balance counts once even when the product has no usage history. Settings and appearance are available from the gear.

Overview defaults to an assigned HQ or the first authorized branch. Managers can select another permitted branch. The daily cards open existing Receive, Send and sent records for returns. Processing counts distinct open batch IDs, Count Review opens pending submissions, and Stock & Planning shows one primary reason per flagged item. An unavailable count is omitted. Staff see Receive and Physical Count with Open ICC available in navigation. The Movements link goes to the existing movement history. Desktop navigation stays fixed while content scrolls. The company launcher and Inventory pages supply their own navigation, so the outer dashboard and station bars are omitted there. Existing station pages keep their navigation. This display rule does not change access checks.

The paired touchscreen home and pickers use the green header. At 1920 × 1080 the picker shows Jump to group on the left, products in the middle and the draft receipt on the right. Existing quantities, posting, review, and receipt flows remain in place.

### Release checks and scope

- Compare role and branch access with #542. Check the launcher, alert links, Overview, count review, movement filters, and both ICC pickers. Confirm no stock write is needed to inspect the UI.
- The new summary reads use existing House and authorized branch parameters. No new policies, identities, permissions, database changes, device pairing changes or posting contracts. The Inbox parameter annotation changes only the route type.
- Verify the hosted head, diff, checks and preview before merging. Confirm the production alias serves that release. For rollback, restore the previous production deployment. No database rollback is needed.

## Inventory Release 2 · 2026-12-27

The owner approved reconciliation against production release #544. The release keeps the existing launcher, catalog and branch gates, dispatch checker and processing guards. It combines the local Inventory migrations into one transaction after catalog setup, avoiding a version collision with the published processing guards. Keep the separate development Webpack work outside this production change.

- Managers use Products → Set up box weights to review compatible whole boxes. Fixed settings calculate current stock from confirmed grams per box. Variable settings keep opening quantities unweighed until identified, counted or depleted. No live product is opted in by this migration. Conversions for cases, trays and pieces come from each product's configured units.
- Staff record individual variable weights when receiving and sending. Review partial returns, count corrections and saved reprints against the recorded movement. Missing historical weights remain unknown. Historical records keep their original quantities.
- Use branch-scoped Stock & Planning and Movements for summary, expandable choices, comparison and record detail. The stock balance and held processing inventory remain accessible in Movement records.
- Deployment order is additive database migration, schema and permission verification, then application promotion. Verify Overview, Products, box setup, Movements, Stock & Planning and paired-device access. Use rollback-only test fixtures outside production. Physical printer and staff acceptance are separate checks.
- Before enabling tracking, the previous app can be restored while leaving the additive schema in place. After activation, keep weight-aware posting available, pause affected writes if necessary and roll forward. Never remove recorded weights to recover the UI.

Database verification on 2026-12-27 matched all 198 Operations functions against the rehearsal, including 177 pre-existing signatures. The hosted migration is 20261227054503_operations_inventory_release_two. Both new internal tables use row-level security and deny direct client access. No VVS weight mode was enabled automatically. Five rollback-only database checks, 24 focused tests and the PR preflight passed before the migration.

Release review aligned Planning, Overview and launcher alerts with the product-level weight basis and lead time. Supply units remain in their original form. Unmeasured incoming boxes are never credited as verified kg. Search and category filters now narrow records before forming groups, comparison totals and drilldowns. The focused suite passed 26 tests, including both review scenarios.
