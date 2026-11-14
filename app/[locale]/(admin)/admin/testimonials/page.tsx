import { TestimonialsTabs } from '@/components/admin/content/TestimonialsManager';
import { PageHeader } from '@/components/admin/ui';
import { Alert } from '@/components/ui/misc';
import { requirePermission } from '@/lib/auth/session';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Tables } from '@/types/database';

export const metadata = { title: 'Testimonials & client logos' };

export default async function TestimonialsPage() {
  await requirePermission('marketing');
  const configured = isAdminClientConfigured();
  let testimonials: Tables<'testimonials'>[] = [];
  let logos: Tables<'client_logos'>[] = [];
  if (configured) {
    const supabase = createAdminClient();
    const [t, l] = await Promise.all([
      supabase.from('testimonials').select('*').order('sort_order').order('created_at'),
      supabase.from('client_logos').select('*').order('sort_order').order('created_at'),
    ]);
    testimonials = t.data ?? [];
    logos = l.data ?? [];
  }

  return (
    <>
      <PageHeader
        title="Testimonials & client logos"
        description="Social proof shown on the home page and landing pages. Real customers and real clients only, each with their permission."
      />
      {!configured ? (
        <Alert tone="warning" title="Demo mode" className="mb-4">
          Connect Supabase to manage testimonials and client logos.
        </Alert>
      ) : null}
      <TestimonialsTabs testimonials={testimonials} logos={logos} />
    </>
  );
}
