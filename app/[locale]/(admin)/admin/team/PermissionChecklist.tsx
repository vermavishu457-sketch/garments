import { PERMISSIONS, PERMISSION_LABELS, type Permission } from '@/lib/auth/permissions';
import { cn } from '@/lib/utils';

/**
 * Per-area permission checkboxes (`permissions[]`) for a staff member.
 * Plain inputs so the form posts without client state. `grantable` are the areas
 * the acting user may hand out; the rest are shown read-only (the server keeps
 * them as they are). The dashboard is always available to staff.
 */
export function PermissionChecklist({
  idPrefix,
  selected,
  grantable,
  readOnly = false,
}: {
  idPrefix: string;
  selected: readonly string[];
  grantable: readonly Permission[];
  readOnly?: boolean;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Areas this person can use</legend>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {PERMISSIONS.map((permission) => {
          const always = permission === 'dashboard';
          const locked = always || readOnly || !grantable.includes(permission);
          const id = `${idPrefix}-${permission}`;
          return (
            <label
              key={permission}
              htmlFor={id}
              className={cn(
                'flex min-h-11 items-start gap-2.5 rounded-md border border-border bg-card px-3 py-2.5 text-sm',
                locked ? 'text-muted-foreground' : 'cursor-pointer hover:border-foreground/40',
              )}
            >
              <input
                id={id}
                type="checkbox"
                // disabled boxes are not submitted; the action preserves what the actor cannot change
                name={locked ? undefined : 'permissions[]'}
                value={permission}
                defaultChecked={always || selected.includes(permission)}
                disabled={locked}
                className="mt-0.5 size-4 shrink-0 accent-ink"
              />
              <span>
                <span className="block font-medium capitalize text-foreground">{permission}</span>
                <span className="block text-xs text-muted-foreground">
                  {PERMISSION_LABELS[permission]}
                  {always ? ' · always on for staff' : ''}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
