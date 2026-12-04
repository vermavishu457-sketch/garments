/**
 * Fast test harness for /admin/tally: the same TallyApp + CSS as
 * app/[locale]/(tally)/admin/tally/{layout,page}.tsx, bundled by esbuild
 * instead of compiled on demand by `next dev`. Local mode only (no Supabase).
 * See ./serve.mjs.
 */
import { createRoot } from 'react-dom/client';
import '@/components/tally/styles/base.css';
import '@/components/tally/styles/forms.css';
import '@/components/tally/styles/reports.css';
import '@/components/tally/styles/vouchers.css';
import { TallyApp } from '@/components/tally/TallyApp';

createRoot(document.getElementById('root')!).render(
  <div className="tally-root">
    <TallyApp userKey="local" mode="local" brand="Harness Garments" user={{ name: 'Guest', email: '' }} />
  </div>,
);
