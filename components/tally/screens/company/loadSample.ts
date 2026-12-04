'use client';

/**
 * "Load Sample Company": adds the sample garment manufacturer (masters and ~300
 * vouchers up to today, see lib/tally/sample.ts) as a new company and opens it.
 * Used by Select Company (Alt+S) and the Gateway's no-company menu.
 */
import { financialYearStart } from '@/lib/tally/defaults';
import { addDays, todayISO } from '@/lib/tally/format';
import { createSampleCompany, SAMPLE_COMPANY_NAME, SAMPLE_VOUCHER_COUNT } from '@/lib/tally/sample';
import type { Nav, TallyApp } from '../../core/app';

/** First free name: "Sample Garments Pvt. Ltd.", "Sample Garments Pvt. Ltd. (2)", … */
export function sampleCompanyName(app: TallyApp): string {
  const taken = new Set(app.store.companies().map((c) => c.data.name.toLowerCase()));
  if (!taken.has(SAMPLE_COMPANY_NAME.toLowerCase())) return SAMPLE_COMPANY_NAME;
  for (let i = 2; ; i++) {
    const name = `${SAMPLE_COMPANY_NAME} (${i})`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

export function loadSampleCompany(app: TallyApp, nav: Nav): string {
  const name = sampleCompanyName(app);
  // Entries up to today (a whole year when the year has only just begun).
  const today = todayISO();
  const until = today >= addDays(financialYearStart(today), 30) ? today : undefined;
  const records = createSampleCompany({ name, until });
  app.store.putMany(records);
  const id = records[0]!.id;
  app.selectCompany(id);
  nav.home();
  app.notify(
    app.mode === 'cloud'
      ? `Sample company "${name}" loaded (${SAMPLE_VOUCHER_COUNT} vouchers). Press Save to share it with your other devices.`
      : `Sample company "${name}" loaded with ${SAMPLE_VOUCHER_COUNT} vouchers.`,
    'success',
  );
  return id;
}
