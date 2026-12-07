# Agui Operations Inventory and Staff Station

Status: active for the bounded Receive Stock slice approved on 2026-12-01. VVS HQ Inventory and Staff Station are workflow references for the Agui-native module.

## One inventory with two work views

- Inventory is the owner and manager view. Show what's on hand per branch, recent stock movements, and the records that need attention.
- Staff Station is the daily task view. Give staff large, clear controls on phone and tablet. Open to the tasks available to the signed-in person and branch.
- Both views use the same House-scoped movement records. One person can use both views with the same account. The business can assign responsibilities to other people or departments as it grows.

## First workflow

Open the workspace and select **Operations → Receive stock**. Owners and workspace managers can choose any branch in that House. Staff can receive at branches where they have an active employee assignment under their existing account. Staff choose the products, enter the amounts using each product's units, then review and save the whole delivery. If the save is unconfirmed, **Try saving again** reuses the same reference while the page stays open.

Owners and managers can see each branch's balance and the latest 50 deliveries and individual receipts. The ledger records the signed-in actor, branch, product name, amount, unit, and time. Balances start at zero and reflect confirmed Staff Station receipts. The existing catalog is the source for products. The receiving ledger is private to Operations.

Transfers, adjustments, processing, and pickup are candidates for later Operations slices. Sales and settlement connections follow their respective POS and Finance gates.

Owners and managers can add a product in **Operations → Inventory → Add product**. Enter the name and the unit used to count stock. The SKU is optional and unique within the House when provided. The product is immediately available when staff open or reload **Receive stock**. The first receipt establishes the balance.

Owners and managers can also add a missing product from **Receive stock**. The quick form asks for the name and stock unit. Saving selects the new product in the same delivery draft and preserves the branch and amount. Posting stock still requires reviewing and saving the receipt.

## Product picker and receiving units

Staff can add up to 50 distinct products to one delivery at a single branch. All selected items stay in the draft when staff edit a quantity, go back from review, or quick-add a missing product. The database saves the entire delivery together. An invalid product rolls back every line and a retry of the same save returns the existing delivery. Movement history groups new lines under one delivery reference and keeps historical individual receipts visible.

Choose **Supplier delivery** or **Sariling bili** once per delivery. Supplier deliveries require a supplier name, DR / Invoice / Resibo, and the document number. Staff see recent supplier names from the branches where they can receive and can enter a new name. Own purchases accept an optional seller and let staff choose **May resibo** or **Walang papel**. A receipt number is optional for own purchases, and the reference field is hidden for paperless entries. Notes are optional for both paths. The details stay with the delivery in review, confirmation, and owner history, alongside Agui's own delivery reference.

Receive stock uses reusable search, category filters, and product tiles. The local catalog groups Rice by 25 kg, 10 kg, and 5 kg sealed packs, plus Loose Rice. Hamleg stays in one group with brand and fixed-weight or variable-weight details on each tile. Grouping changes how products are presented. Each product keeps its own stock balance.

Egg accepts cases, trays, and pieces. One case is 12 trays, with 30 eggs per tray. Hansel accepts cases, bags, and retail packs. One case is 50 bags, with 10 retail packs per bag. A receipt can include multiple units of the same product. Movement history preserves the units entered and shows the converted total when it differs. Conversions count equivalents and do not establish which packages are still sealed.

In **Inventory → Groups & units**, workspace owners and managers can select any product, create or reuse category and group labels, choose where the group appears, and enter what one package contains in the existing stock unit. For example, with eggs counted in pieces, enter 360 pieces per case and 30 pieces per tray. Unconfigured products use their existing stock unit. A changed conversion applies to future receipts. Open drafts using a retired conversion must reload their choices, and previous movement totals keep their original values.

## Product Management

Inventory → Manage products lets owners and managers search by name, SKU, or group. Add and Edit use the same guide and live preview for the catalog hierarchy, exact variant, and counting units. Department is optional. The category and product group are reused by selecting an existing group. Brand, form or grade, pack format, and fixed pack size describe the variant. Loose formats and individually counted items can omit a fixed pack size. The preview shows the card, the variant choice beside the keypad, and package conversions before save.

The group sets what appears on its cards: the product group name, brand, form or grade, or pack size. Rice can show 25 kg and 10 kg, Hamleg can show brands with cuts in the quantity dialog, and Hotdogs can show brands with sizes in the dialog. Department filtering appears when structured items use a department. The same picker reads these settings in Receive Stock and Send Stock. Changes to a group setting affect all of its variants.

Counting conversions belong to an individual stock variant. The form can chain units, such as 1 Case containing 12 Trays with 30 pieces per Tray. The stored factor is 360 pieces, so existing conversions are prefilled as amounts in the stock unit. The existing Groups & units screen still edits counting factors and links to the shared card setting for structured products. Edit keeps the base stock unit fixed. Updated conversions apply to new movements. A draft using a changed unit must reload its choices before posting.

House-scoped groups and variant details are stored separately from legacy presentation rows. Edit can assign a legacy or quick-added product to a structured group without making a new stock record. Group, variant, SKU, and counting changes save together. Historical receipts and releases retain their posted names, units, and quantities. The shared catalog name is read-only, while an Operations-owned product name can be changed. Saving an outdated form gives a reload message.

Archive hides a product from Receive and Send and blocks posting from an already-open draft. Inventory keeps its stock balances and movement history. Restore makes the product available for new movements, including when there is remaining stock. The Archived tab keeps retired items available to managers. Delete requires confirmation and is available for Operations-owned products with no receipts, releases, or linked catalog records. A zero balance with prior activity still requires Archive. Archive of a shared catalog product applies only to the current House.

Opening balances, historical imports, and a switchover from VVS need their own decision.

### VVS HQ December 6 cutover

- The owner confirmed the December 6 closing count and the start of live movements on December 7. The opening count incorporates the owner-supplied December 5–6 summary, including eggs at 360 pieces per case and outbound stock to P3-VVS.
- Operations stores one House-and-branch opening snapshot and contributes its quantities to available stock. Archived Staff Station transactions enter searchable Movement history with their original business dates, references, and signed quantities. They are never added to available stock or destination inventory.
- Before applying the snapshot, verify the exact House and HQ branch, resolve every SKU in scope, and check that HQ has no live stock movements. Post the snapshot and the 182 source transactions in one transaction. Compare every stored quantity to the closing worksheet and check original source keys before treating the cutover as complete.

### Processing

HQ Station starts with template cards and a Custom processing card. A manager configures reusable templates with one finished product, eligible material variants, and optional stages. Custom batches can pick multiple materials and multiple output variants. The shared picker adds items to the materials or outputs panel. Staff tap each item's quantity to open the station keypad. Template management and history have their own views. Processors can come from the roster or be entered for temporary staff. Each save records the signed-in actor, processors, optional stage and note, and time.

The batch screen keeps Stage and Notes under **Dagdag na detalye**. **I-check** shows the quantities and asks whether the batch will continue. **May itutuloy pa** lets staff save materials or make completed quantities available. When both new materials and output were entered, the screen saves materials first and retains the output entry for a separate confirmation. **Tapos na** previews the new stock changes and lists already held material on its own before closing the batch.

For single-session work, one confirmation posts materials and all finished outputs together. For longer work, Save progress moves the actual materials from available stock into an ongoing batch. Inventory shows that stock separately under In processing. Mark output ready makes only the new finished quantities available to Send while keeping the same batch open. Finish batch posts any remaining finished output and closes the hold as consumed. Staff can return physically unused material, or cancel and return the full hold, before publishing any output. Once output is ready, consumption attribution for later returns needs its own workflow. Inputs and outputs use ordinary configured counting units. Replays return the saved revision, and stale edits are rejected.

The staged CaraBeef smoke uses 29 Pork Heart boxes set aside in Prep, 150 packs marked ready, and 125 more packs posted when the same batch closes. The VVS label weight and target mix are estimates. Actual-weight capture, per-stage material consumption, by-products, consumable-specific records, and the VVS picker category investigation remain separate work. Only confirmed actions survive leaving a batch; unsubmitted row amounts stay in the current screen.

## HQ Station and record-only dispatch

Workspace Settings → Branding offers Pine, Ocean, and Amber. The optional logo and palette can be previewed in Light and Dark on HQ Station and Inventory examples. Workspace owners and managers save the palette for the House. A paired device reads branding after its existing authorization check. Existing workspaces default to Pine.

Inventory → Manage products → Upload products accepts a CSV with one SKU per variant. The preview identifies existing SKUs and unit mismatches. A valid upload adds products in one transaction. Existing same-unit SKUs are skipped. An upload does not create stock or movement history.

The touchscreen uses a shared light and dark theme for Home, daily tasks, receipts, Inventory, and owner device setup. The Home cards show the tasks available in the current session. Receive Stock asks first where the stock came from, then shows the matching document choices in the same popup. Supplier deliveries require the supplier and document number. A purchase with no paperwork can go directly to item selection. The keypad reserves the same area for keys in Receive, Send, and Processing while displaying the appropriate units and variants.

The review highlights the branch or destination and lists each item beside its quantity. Confirmed receipts show a reference and a Home action. Owners and managers can filter the recent movement history by task, branch, product, destination, or reference. The history uses the existing House-scoped receiving, dispatch, and processing records.

Local browser verification covered the light and dark Home, supplier document cards, paperless receiving, and the stock-effect reviews. The quantity keypad and OK button had identical bounds across Receive, Send, and Processing at 1366 × 768 and again at 390 × 844. Production-preview history requests returned the expected matching receipt and the empty result for an unmatched Send search.

HQ Station is a direct Operations screen with Receive Stock and Send Stock. It uses the existing signed-in House identity, catalog, units, and branches. Sending and destination setup use owner/manager access. Receivers still use their existing assigned-branch workflow.

Station routes use a dedicated touchscreen header with a home link, theme toggle, and sign-out. Inventory keeps separate catalog controls and links directly from Receiving history to Release history. Send Stock distinguishes an empty source branch from a product search with no matches and offers Receive Stock when the source has no available stock.

Receive and Send use a compact workspace header and a single screen at touchscreen sizes (at least 960 × 520 CSS pixels). Selected items stay on the left and product search and tiles are on the right. The lists scroll independently, while the header and bottom-right Review action remain visible. The confirmation screen keeps Save or Release in the same action area. Smaller viewports use one page scroll.

Product group buttons filter the same catalog in both station tasks. Tapping a product opens a quantity dialog. Its left side lists brand options and its right side holds the quantity fields and keypad. When several brands share a tile, entry starts after a brand is selected. A tile with just one choice preselects it when eligible, including products with no brand. A touchscreen keyboard appears when staff open Search. Phones use their regular search keyboard. A selected tile shows its quantity or the number of brands added. In Send Stock, an empty single source branch offers Receive Stock before destination setup. With several source branches, staff can choose another branch in setup.

Selected items and confirmation show the catalog caption or group detail under the product name, so staff can distinguish pack sizes with identical product names. Quantity buttons and their accessible labels identify the specific variant; the selected product tile pairs its checkmark with the entered amount.

Before opening the picker, Receive Stock asks for branch and source with the applicable supplier and document information. A single allowed branch is preselected. The receiving record keeps the authenticated receiver. Incoming delivery uses the supplier name without a driver field. Send Stock setup asks for a source branch, destination, and preparer, with the current manager preselected. Setup details remain visible above the picker and can be edited during the draft.

The same product picker and quantity dialog serve receiving and sending. The keypad supports the configured whole and decimal units, and the dialog shows conversion hints. Matching category, group, form caption, and stock unit allow catalog items with distinct configured brands to share a tile. Each brand still resolves to its own House catalog item. Send Stock shows branch availability and prevents choosing an out-of-stock variant. Quantities are added to a compact list after confirmation in the dialog. Setup edits and cancelled quantity edits preserve the saved draft lines.

Final dispatch confirmation records **Checked by**, **Ihahatid** or **Pickup**, and the recipient's name. The preparer and checker may be the same person. The manager may select themself or an active employee in the current House. These names describe the recorded work. Release authorization still uses the signed-in manager account. Release history shows the saved names and handoff, while historical releases without handoff details remain visible.

The handoff migration extends the private release record and adds a new release RPC. The original RPC signature still supports earlier callers. A retry compares the branch, destination, account, lines, and handoff together before returning an existing release. Inventory and Release history remain House-scoped, and the Inventory history link opens the history directly.

Record-only destinations are House-scoped names managed in Send Stock. A destination can be recorded without an Agui account or inventory connection. The dispatch draft contains one source branch, one destination, and up to 50 products. Preparing and reviewing create no stock movement. Release checks available stock under product locks and commits all deductions together. A retry with the same reference and content returns the same release. The record preserves the receiving mode and the destination name at release. Release history records **Released** and the units entered by staff.

This dispatch flow uses an online station and keeps unposted drafts in the current page. Connected destinations, persistent offline drafts, sync, and stock reservations remain future scope. Local checks cover authorization, source balances, retries, rollback, and release history.

### Shared-device pilot for Send Stock

The initial staff workflow is **name + personal PIN**. The owner pairs one HQ touchscreen to a specific House and source branch. The station opens directly to its task screen after pairing. The device session only permits the station operations assigned to it. The owner manages approved dispatchers, PIN resets, and device revocation from the signed-in workspace.

Staff choose the dispatcher, destination, preparer, products, quantities, and handoff. The review names the dispatcher and shows the stock change. The dispatcher enters their PIN once, at release. A successful confirmation shows the release reference and clears the dispatcher's selection when staff return to Home. The record links the release to the verified employee and the device. The preparer and handoff entries retain their existing meanings.

The pilot is limited to online, record-only Send Stock. Before posting, the database verifies the paired device and its branch, the dispatcher's active assignment and permission, and the PIN. A failed check leaves stock unchanged. The device uses a one-time 15-minute pairing code and a revocable 30-day session. PINs are stored as hashes. Five failed attempts pause PIN entry for that dispatcher for five minutes. Release uses the same stock transaction and duplicate-request protection as signed-in Send Stock. QR, NFC, and offline drafts can follow the pilot.

Open **HQ Station → Set up a shared device** as the workspace owner. Set release permission and a six-digit PIN for each approved employee assigned to the HQ branch, then create a pairing code for the touchscreen. Open the station link on that device and enter the code. The station session is separate from the owner's workspace session. Release History shows the verified dispatcher on shared-station releases. The owner can revoke either the device or an employee's permission.

The local database regression covers wrong PIN, missing permission, cross-House and cross-branch access, revoked devices and dispatchers, and repeat submission. Wrong PIN and missing permission leave the test balance at ten boxes and create no release record. A correct PIN posts a single two-box release with the employee and device recorded. The existing signed-in dispatch, staged Processing, and product lifecycle regression suites also passed.

The local production build and browser check passed. Edge paired in a fresh browser profile without a workspace session, rejected a wrong PIN, rejected a revoked dispatcher in an open draft, and kept the balance at ten boxes after both attempts. A new dispatch with restored permission used the correct PIN and left eight boxes. Release History identified the verified dispatcher, and returning Home reset the operator chooser. The temporary browser fixtures were removed.

## Local verification

- HQ Station browser check: with 12 boxes on hand, create a record-only destination, prepare a dispatch, then attempt to release 13. The draft is retained and balances stay at 12. Release 10 and verify a single release reference marked **Released** and a balance of two. An ordinary receiving staff account still has the Receive Stock tile. The SQL checks cover House isolation, converted units, atomic rollback, and replay. A two-session test verified that concurrent releases cannot exceed available stock.

- Seed a sample product in the local workspace catalog and sign in as a staff member assigned to Main Branch. Check field feedback, review a receipt, and save it.
- Sign in separately as the workspace owner and compare the branch balance and history to the confirmed receipt.
- Run the SQL regression for repeat saves, branch access, and isolation between Houses.
- From Receive stock, open Add product, save a name and unit, and confirm that the branch and quantity are kept and the new product is selected. Check that regular staff can receive the product and that adding it alone creates no stock movement.
- Use Groups & units to add a category, group, and package conversion for a new product. Check the picker as staff and verify the converted receipt and entered units in the owner's movement history.
- Receive Rice, Egg, and Hansel at Main Branch in one delivery. Confirm the review preserves each entered unit, the history uses one delivery reference, and the stock balances use each product's base unit. Exercise invalid lines and replay with the delivery SQL regression.
- Save a supplier delivery with a document number and note, then save a paperless own purchase with blank notes. Confirm both entries show the right details in Movement history. Try an official delivery without a document number and check that review points to that field without clearing the stock lines.

On 2026-12-01, a local Chrome test confirmed that a staff receipt of 12.5 units at Main Branch produced a 12.5-unit balance and one dated movement in the owner's view. The temporary receipt and staff account were removed. Agui Local HR retains **Sample Receiving Product** for manual testing.

A separate Chrome check confirmed that quick add preserves the Main Branch draft and its amount, selects the new product, and leaves movements at zero until the receipt is saved. A separate staff session could select the new product upon reloading Receive stock. Test products, receipts, and staff accounts were removed.

The picker check verified Rice pack-weight groups, one Hamleg group, and staff receipts totaling 754 Egg pieces and 521 Hansel retail packs. A new Granola product was created and configured in the Inventory UI with a new group and 12 packs per case. A staff receipt of two cases and three packs posted 27 packs. The demo catalog remains available locally for manual testing.

The multi-product browser check saved one Main Branch delivery with three sacks of Rice, 750 Egg pieces from two cases and a tray, and 42 Hansel retail packs from four bags and two packs. The owner's history showed all three lines under the confirmation reference. The database regression verified full rollback on an invalid last line, and a separate two-session test confirmed that simultaneous saves of the same request post only one delivery.

On 2026-12-02, a local Chrome check saved a supplier delivery with DR 00024 and a note, then a paperless purchase with blank notes. The owner's history showed both sources, the supplier note, and the converted stock amounts. The database regression also covered invoice and receipt references, supplier suggestions scoped to receiving branches, and retry behavior.

The HQ setup and picker browser check used a 390 px mobile viewport for a staff receipt and desktop Chrome for dispatch. A mixed receipt saved one case plus two trays as 420 Egg pieces and two Hansel bags as 20 retail packs. The draft survived editing setup and cancelling a quantity edit. The dispatch test chose a brand with 8 boxes, blocked an entry of 9, released 3 to a named pickup, and showed the preparer, checker, and recipient in Release history. Inventory showed the remaining 5 boxes. The compiled preview also opened Release history directly and kept the paperless setup when an edit was cancelled.

The touchscreen layout check used 15 selected lines. At 1366 × 768 the two lists scrolled independently in both workflows, the header and action area stayed in place, and confirmation saved a receipt and released a dispatch. Receive also fit at 960 × 520. At 390 × 844 both workflows used the page scroll.

The docked-input check used those viewport sizes again, verified category shortcuts, typed letters and digits into search, selected products without opening a quantity dialog on touchscreen sizes, and cancelled a quantity edit without changing the saved line. Both confirmation actions completed locally. On the phone, the quantity dialog and page scrolling remained available.

The subsequent two-panel popup check verified a preselected single option on mobile, mixed Egg units, desktop brand selection with the keypad disabled until an eligible choice, out-of-stock handling, and preservation of search, category, brand, and amount when closing or reopening the editor. A clean browser run passed receiving, release, Release history, and the resulting stock balance.

On 2026-12-02, a local browser check created all four structured groups through Product Creation. Receive and Send showed Rice by pack size, Hamleg and Hotdogs by brand with their exact variants, and Eggs by grade. The check changed Hamleg to form cards and back through the group setting. The Egg preview showed 1 case = 360 pieces, and saving 1 case, 2 trays, and 3 pieces posted 423 pieces. The database regressions verified House isolation, staff permissions, rollback, duplicate detection, and retries. The browser removed its temporary products and transactions after the run.

On 2026-12-03, the local edit regression moved a legacy product into a structured group while retaining its product ID and old 300-piece receipt. Its revised one-case conversion posted 360 pieces on the next receipt. It also checked stale product edits and unit codes, invalid-unit rollback, unauthorized edits, and independent settings for a shared product linked to two Houses. A signed-in Chrome run followed Manage products through Edit, live preview, save, stale edit rejection, and a 360-piece receipt from the active picker. The old 300-piece movement was still present.

The local lifecycle regression retained the balance, receipt, and release after Archive. Restore reopened the product for stock movement. Permanent deletion removed an unused product and rejected a product with prior movement, a product with a barcode, and a shared product. Concurrent checks serialized stock changes with Archive and Delete. They rejected a new receipt after Archive and rejected Delete after a receipt acquired the product lock first. Signed-in Chrome verified the Archive confirmation, the Archived tab, preserved stock and receiving history, removal from both pickers, Restore, and Delete for an unused product.

Tailwind now scans the app source directory. The Windows production build completed after this change, including generated type checks and static page generation. Both the Edit and lifecycle Chrome runs passed against that build.

The local Processing regression posted the CaraBeef scenario with 30 starting boxes, 29 boxes consumed, and 275 packs produced. It verified the remaining box and finished stock, dispatch from processed stock, retry and rollback, workspace and branch access, and a stale dispatch of a processing-only product. A two-session test confirmed that Processing and Send serialize against the same product balance. Signed-in Chrome verified template creation, the Processing only toggle, material and output quantity prompts, processor selection, batch confirmation, history, and the final Inventory balance on the production build. The test fixtures rolled back or were removed.

The staggered regression and signed-in browser check verified template cards, inline quantities, 29 boxes set aside, resuming through the Inventory batch link, 150 packs becoming available, and finishing with 125 more packs under the same reference. Custom processing posted two outputs together. Chrome verified the stacked phone layout at 390 px. A separate two-session check blocked Send from drawing on held materials. The latest production build and type checks passed.

The Processing touchscreen refresh was verified in signed-in Edge at 1366 × 768 and 390 × 844. The test used the shared keypad, checked both stock quantities in the finish preview, set aside 29 boxes, kept the entered 150 packs through the progress save, posted them as available, reopened the batch, and finished with 125 more. The final result was 6 available boxes and 275 packs produced. The browser's temporary fixtures were removed. The staged database regression also passed.

## Project Control handoff

| Field | Local evidence |
| --- | --- |
| Project, phase, slice | Agui Operations, HQ Station setup, quantity picker and dispatch handoff |
| Work class and status | Controlled. Implemented and verified locally on 2026-12-02 |
| PR and hosted verification | Pending, with no PR opened. Expected hosted base and head are unverified |
| Local baseline and completion | `develop` at `99afb17c433d09b7c339fc0371a68767a1c22308`. Changes in the working tree |
| Documents | Read root and nested repository guidance, operating principles, Roadmap, Operations plan, and database access guidance. Updated Roadmap and Operations plan |
| Runtime and database | Receive and Send setup, shared quantity picker, Inventory history link, release attribution, private release columns and the additive handoff RPC |
| Authorization, tenancy, identity | Existing receiving branch and owner/manager checks. House-scoped employee choices. The recorded picker, checker, and handoff recipient do not grant permission. The release retains the signed-in actor |
| Owner decision applied | Source and branch on Receive, destination and preparer on Send, shared quantity entry, checker and handoff at release |
| Checks | Lint, type check, production build, SQL receiving, picker and dispatch regressions, mobile and desktop browser flows |
| Limitations and scope | Online record-only release; catalog grouping uses existing brand and group settings. No other phase opened |
| Mirror status and next action | The Project Control Center still lists the older HR checkpoint, so phase alignment needs reconciliation against the canonical Roadmap. Stage Dashboard, Roadmap, Decisions, and Change Log updates when hosted evidence is available. Local station is ready for owner testing |

### Structured catalog handoff

| Field | Local evidence |
| --- | --- |
| Project, phase, and slice | Agui Operations, guided Product Creation and shared station picker grouping |
| Work class and status | Controlled. Implemented and verified locally on 2026-12-02 |
| PR and hosted verification | PR URL, expected hosted base SHA, and hosted head SHA are pending independent verification |
| Base branch and local completion | `develop` at `99afb17c433d09b7c339fc0371a68767a1c22308`. The changes are in the working tree |
| Documents | Read the repository guidance, operating principles, Roadmap, Operations plan, and Project Control sync protocol. Updated the Roadmap and Operations plan |
| Runtime and database | Guided Product Creation, Groups & units, shared Receive and Send picker, private product groups and variants, and three additive catalog RPCs |
| Authorization, tenancy, and identity | Catalog authoring requires the existing HQ manager permissions. Groups and variants are House-scoped. Existing receiving and dispatch permissions apply |
| Owner decisions applied | Optional department, category, product group, variant, one card setting per group, and configurable counting units per variant |
| Proposed decisions, scope deviations, and stops | None |
| Checks | Production build, type check, lint, SQL catalog and stock regressions, and a browser run across all four product groups |
| Risks and limitations | Legacy products retain their picker settings. The new hierarchy is created through the guided form. Hosted verification is pending |
| Project Control tabs and next authorized action | Dashboard, Roadmap, Decisions, and Change Log. Suggested status is verified locally. The local preview is ready for owner testing |

### Existing product edit handoff

| Field | Local evidence |
| --- | --- |
| Project, phase, and slice | Agui Operations, guided Edit Product and searchable Product Management |
| Work class and status | Controlled. Implemented on 2026-12-03. Database regression and isolated Chrome checks passed |
| PR and hosted verification | PR number and URL, expected hosted base SHA, and hosted head SHA are pending independent verification |
| Base branch and local completion | `develop` at `99afb17c433d09b7c339fc0371a68767a1c22308`. Changes are in the working tree |
| Documents | Read repository guidance, operating principles, Roadmap, Operations plan, database access guidelines, and Project Control sync protocol. Updated the Roadmap and Operations plan |
| Runtime and database | Manage products list, Edit Product route, shared Add and Edit form, one additive edit RPC, and additive fields on the existing settings RPC |
| Authorization, tenancy, and identity | Existing manager authorization checks scope to the current House. A shared item can receive local settings without changes to its global record. No change to identity checks |
| Owner decisions applied | Reuse the Add Product guide and preview. Edit existing product groups and counting units in place |
| Proposed decisions | Archive and permanent deletion were approved as a follow-on lifecycle slice |
| Risks and limitations | Base stock unit is fixed. Existing units prefill as factors of that unit. Old drafts using revised conversions require reload |
| Tests and checks | Lint, source type check, diff check, SQL regressions, and signed-in Chrome flow passed. The local Webpack preview finished generating from compiled assets. Its strict generated route types still flag pre-existing legacy page signatures in the full workspace |
| Project Control tabs and next authorized action | Dashboard, Roadmap, Decisions, and Change Log. Suggested status is verified locally. Continue the approved product lifecycle slice |
| Scope deviations and stops | No scope deviations |

### Product lifecycle handoff

| Field | Local evidence |
| --- | --- |
| Project, phase, and slice | Agui Operations, product lifecycle and inventory history preservation |
| Work class and status | Controlled. Implemented and verified locally on 2026-12-03 |
| PR and hosted verification | PR number and URL, expected hosted base SHA, and hosted head SHA are pending independent verification |
| Base branch and local completion | `develop` at `99afb17c433d09b7c339fc0371a68767a1c22308`. Changes are in the working tree |
| Documents | Read repository guidance, operating principles, Roadmap, Operations plan, database access guidelines and Project Control sync protocol. Updated the Roadmap and Operations plan |
| Runtime and database | Active and Archived views, confirmation dialogs, two additive lifecycle RPCs, private archive table, stock guards for receiving and releases, and app-scoped Tailwind detection for the local build |
| Authorization, tenancy, and identity | Only existing Operations managers and owners can write lifecycle state. Archive is scoped to a House item. Permanent deletion checks Operations ownership and references. The archive records the existing signed-in actor |
| Owner decisions applied | Preserve stock and history on Archive. Delete only unused products |
| Proposed decisions | Same-branch rice repacking as the first Processing slice |
| Risks and limitations | Archived stock remains visible in Inventory. Restore is required before a new movement. Shared catalog products may be archived per House |
| Tests and checks | Lint, type check, production build, diff check, SQL lifecycle and stock regressions, two-session race checks, and signed-in Chrome Edit and lifecycle flows passed |
| Project Control tabs and next authorized action | Dashboard, Roadmap, Decisions, and Change Log. Operations remains active. Owner review of the local lifecycle and separate agreement on the Processing slice |
| Scope deviations and stops | None |

### VVS HQ December 6 cutover

- The owner confirmed the December 6 closing count and the start of live movements on December 7. The opening count incorporates the owner-supplied December 5–6 summary, including eggs at 360 pieces per case and outbound stock to P3-VVS.
- Operations stores one House-and-branch opening snapshot and contributes its quantities to available stock. Archived Staff Station transactions enter searchable Movement history with their original business dates, references, and signed quantities. They are never added to available stock or destination inventory.
- Before applying the snapshot, verify the exact House and HQ branch, resolve every SKU in scope, and check that HQ has no live stock movements. Post the snapshot and the 182 source transactions in one transaction. Compare every stored quantity to the closing worksheet and check original source keys before treating the cutover as complete.

### Processing handoff

| Field | Local evidence |
| --- | --- |
| Project, phase, and slice | Agui Operations, output-first single-session Processing |
| Work class and status | Controlled. Implemented and verified locally on 2026-12-03 |
| PR and hosted verification | PR number and URL, expected hosted base SHA, and hosted head SHA are pending independent verification |
| Base branch and local completion | `develop` at `99afb17c433d09b7c339fc0371a68767a1c22308`. Implementation is in the working tree |
| Documents | Read repository guidance, operating principles, Roadmap, Operations plan, database access guidelines, and Project Control sync protocol. Updated the Roadmap and Operations plan |
| Runtime and database | HQ Station Processing, configurable templates, shared picker and quantity controls, batch review and history, Processing only flag, private batch tables and stock balance view, additive processing RPCs |
| Authorization, tenancy, and identity | House scopes all templates, products, batches and references. Owners and managers configure. Existing receiving branch access gates posting. Processor names and signed-in submitter are recorded separately |
| Owner decision applied | Output-first CaraBeef pilot with exact materials, actual quantities, multiple processors, one branch and one confirmation |
| Tests and checks | SQL Processing, dispatch, lifecycle, receiving, and Edit Product regressions. Two-session Processing and Send check. Station shell test, lint, type check, production build, and signed-in Chrome CaraBeef flow |
| Proposed decisions, risks, and limitations | Multi-day stock availability and partial completion need a separate decision. First slice uses one finished product and standard counting units. Actual-weight capture, measured yield, by-product disposition, and consumable-specific records are later slices |
| Project Control tabs and next authorized action | Dashboard, Roadmap, Decisions, and Change Log. Owner trial of an output-first template in local Processing |
| Scope deviations and stops | None |

### Staggered Processing handoff

| Field | Local evidence |
| --- | --- |
| Project, phase, and slice | Agui Operations, template cards, Custom processing, and staggered work |
| Work class and status | Controlled. Implemented and verified locally on 2026-12-03 |
| PR and hosted verification | PR number and URL, expected hosted base SHA, and hosted head SHA are pending independent verification |
| Base branch and local completion | `develop` at `99afb17c433d09b7c339fc0371a68767a1c22308`. Changes are in the working tree |
| Documents | Read repository guidance, operating principles, Roadmap, Operations plan, database access guidelines, and Project Control sync protocol. Updated the Roadmap and Operations plan |
| Runtime and database | Cards, grouped material and output pickers, inline counts, ongoing and history views, private batch and event tables, held inventory, and additive work RPCs. Existing stock routes share the augmented balance view |
| Authorization, tenancy, and identity | House and assigned branch scope apply to reads and writes. Existing managers configure templates and see held inventory. Each event snapshots processors and records the signed-in actor separately |
| Owner decisions applied | Custom inputs and multiple finished outputs. Open a batch across work sessions. Publish each partial quantity only after marking it ready |
| Proposed decisions and known limits | The first ready posting locks returns and cancellation until a separate consumption and correction workflow exists. By-products, consumables, and actual-weight capture remain separate |
| Checks | Lint, type check, production build, SQL staged and Custom batch regressions, old stock and history regressions, concurrent Send against a new material hold, and signed-in Chrome for template, Custom, Inventory resume, and phone layout |
| Project Control tabs and next authorized action | Dashboard, Roadmap, Decisions, and Change Log. Owner trial of the verified staged workflow in the local station |
| Scope deviations and stops | None |

HQ Station uses plain English for staff prompts, actions, errors, and movement history. Product, branch, and staff names are displayed as entered.

In Movement History, Clear filters resets the search text, task, and branch together and restores the full list.

On 2026-12-04, the local Turbopack production build passed after the shared 403 page was updated for async query parameters. On that build, browser checks covered Receive and Send through review, Processing quantity entry, and movement history filters. No inventory movements were posted during verification.
