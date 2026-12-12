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

## Paired Return Stock and For Checking

In signed-in ICC, an owner opens Device setup and grants **Return stock**, **Decide held returns**, or both to active staff assigned to the paired branch. Staff with an existing branch PIN can keep it when permissions change. Both new permissions default to off. Staff record returns and checking decisions at the paired ICC without a workspace sign-in.

In **Return Stock**, choose the original release or search by its reference or destination. Enter quantities under **Restock** and **Damaged / Needs checking** using the original stock unit, add a reason, and confirm with the receiver's PIN. The original release caps how much can be returned. Signed-in Return to HQ is still available to the existing inventory managers.

**For Checking** lists held return lines at the device's branch. The checker enters how much to restock or write off, adds a reason, and confirms with their personal PIN. Quantities left over stay pending. Only stock cleared to restock increases available inventory. A write-off removes the quantity from the queue without a second inventory movement. Movement History includes the receipt, checker, reason, quantities and original release reference. Use its **Return** filter to see both types of entry.

Migration `20261212000001_operations_paired_returns_and_checking.sql` adds private decision records and grants, and extends the ledger with cleared restocks. Existing RPC signatures stay callable. New device RPCs verify the current pairing under the original house and branch and require the applicable employee PIN for writes. Employee identity records and existing assignment rules stay as they were. Direct table access is revoked. The migration reloads the PostgREST schema cache. Pairing is online. Checking decisions are recorded through the device, and signed-in managers can review the audit history.
