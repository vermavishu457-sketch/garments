'use client';

/**
 * Public entry for creating an inventory master on the fly (Alt+C in a
 * "List of Stock Items / Units / Godowns …" field, e.g. from voucher entry):
 *
 *   const id = await openInventoryMasterCreateDialog(app, 'stockItem', typedText);
 *
 * Opens "<Master> Creation (Secondary)" over the dimmed screen; Ctrl+A / Accept
 * saves and resolves with the new master's id, Esc resolves undefined.
 */
export { openInventoryMasterCreateDialog } from './forms';
