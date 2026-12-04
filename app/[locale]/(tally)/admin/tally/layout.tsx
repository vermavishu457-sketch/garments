import type { ReactNode } from 'react';
import '@/components/tally/styles/base.css';
import '@/components/tally/styles/forms.css';
import '@/components/tally/styles/reports.css';
import '@/components/tally/styles/vouchers.css';

/** Full-screen Tally window: no site header/footer and no admin sidebar. */
export default function TallyLayout({ children }: { children: ReactNode }) {
  return <div className="tally-root">{children}</div>;
}
