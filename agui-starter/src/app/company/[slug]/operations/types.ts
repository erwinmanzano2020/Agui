import type { Database } from "@/lib/db.types";
export type { OperationsReceivingDetails as ReceivingDetails } from "@/lib/db.types";
export type { OperationsCardMode as CardMode, OperationsCatalogGroup as CatalogGroup } from "@/lib/db.types";

type OperationsFunctions = Database["public"]["Functions"];
export type ReceivingData = OperationsFunctions["operations_get_receiving"]["Returns"];
export type CatalogProduct = ReceivingData["products"][number];
export type PickerData = OperationsFunctions["operations_get_picker"]["Returns"];
export type PickerProduct = PickerData["products"][number];
export type PickerSettings = OperationsFunctions["operations_get_picker_settings"]["Returns"][number];
export type Delivery = OperationsFunctions["operations_receive_delivery"]["Returns"];
export type DeliveryLine = OperationsFunctions["operations_receive_delivery"]["Args"]["p_lines"][number];
export type HQDispatch = OperationsFunctions["operations_get_hq_dispatch"]["Returns"];
