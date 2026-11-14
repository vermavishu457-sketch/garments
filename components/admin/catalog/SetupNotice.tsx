import { Alert } from '@/components/ui/misc';

/** Shown instead of data when the service-role key is missing (demo / half-configured project). */
export function SetupNotice() {
  return (
    <Alert tone="warning" title="Supabase is not fully connected" className="mb-6">
      Add <code>SUPABASE_SERVICE_ROLE_KEY</code> to the environment (see README) to manage the catalog.
      Nothing can be saved until then.
    </Alert>
  );
}
