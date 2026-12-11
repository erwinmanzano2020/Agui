# Inventory Control Center

The owner reactivated Operations for the Inventory Control Center slice. The signed-in workspace and paired device use the new display name. Existing links and paired-device sessions continue using their existing routes. The paired device plays a short opening animation and honors reduced-motion settings.

## Physical Count

Open Physical Count from the signed-in Inventory Control Center or Inventory page. Staff can count stock at their assigned branches. Business owners and inventory managers can review counts for the business. The count form uses the stock unit of each product. Only the stock unit determines whether fractional counts are allowed. A blank quantity skips the product and zero counts an empty shelf.

Submitting a count records the branch, counted quantities, expected stock, and who counted it. Owners and managers review the difference and enter a reason before approving or rejecting it. Approval adds each difference to the inventory ledger and records the manager and reason in Movement history. Rejection leaves stock unchanged. A changed balance or stock unit requires a recount. The database checks those values under the same product locks used by receiving, sending, and processing. Retrying the same decision does not apply another adjustment.

The paired device continues to use its existing permissions for Receive Stock, Send Stock, and Processing. Physical Count uses the signed-in workspace.

## Receipt printing

The completed Receive Stock, Send Stock, and Processing screens provide Print receipt. The print view uses a narrow black-and-white layout for 58 mm receipt rolls. On the physical device, select GL Printer58 in the browser print dialog, use the driver's 58 mm roll paper setting if available, and turn off browser headers and footers. The printer selection and print confirmation are managed by Windows and the browser. Paper width and output still need a test print on the physical device.
