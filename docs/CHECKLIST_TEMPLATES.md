# Checklist templates (Phase 8)

The manager's standard list of operations (Passenger disembarking, Refuelling, ...). Code: `src/services/templateService.js`, schemas in `src/lib/validators/template.js`, routes under `src/app/api/checklist-templates/**`.

## Endpoints (manager only; supervisors and staff get 403)

| Endpoint | Notes |
| --- | --- |
| `GET /api/checklist-templates` | All items in checklist order; `?active=true\|false` narrows to one group -> `{ templates }` |
| `POST /api/checklist-templates` | `{ label, description? }` -> `201 { template }`, appended to the end |
| `PATCH /api/checklist-templates/[id]` | any of `label`, `description`, `isActive` |
| `PATCH /api/checklist-templates/reorder` | `{ ids: [...] }` = every ACTIVE item in the new order |
| `DELETE /api/checklist-templates/[id]` | Soft delete: only disables the item (repeat calls are harmless) |

## Rules

- **Snapshot rule:** a room copies the active items when it is created (Phase 6). Nothing here changes existing rooms: not new items, renames, disabling, nor reordering.
- Label 1-120 characters, description up to 500. Two ACTIVE items cannot share a label (case-insensitive, 409). Unknown fields (`sortOrder`, ...) are rejected with 400.
- **Order** only changes through `/reorder`, which renumbers 1..n. If the list you send is not exactly the current active set (someone added or disabled an item meanwhile), nothing changes and you get 409 "refresh and try again".
- **Enabling** an item puts it at the end of the list and re-checks the label is not already used.
- **The last active item cannot be disabled** (409): every new room needs a checklist.
- **Audit:** `TEMPLATE_CREATED`, `TEMPLATE_UPDATED` (from/to), `TEMPLATE_DISABLED`, `TEMPLATE_REORDERED`. No-op edits are not audited.

## UI

`/checklist-templates` (manager; **Checklist** in the top bar): a banner explaining "future rooms only", the active items with drag-and-drop plus up/down buttons, Edit and Disable (with confirmation), a Disabled section with Enable, and a live **Preview** of how a new room starts (`0/n done`, all grey).
