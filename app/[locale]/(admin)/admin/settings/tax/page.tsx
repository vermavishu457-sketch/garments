import Link from 'next/link';
import { PageHeader, Panel } from '@/components/admin/ui';
import { TaxSettingsForm } from '@/components/admin/settings/TaxSettingsForm';
import { Alert } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { loadAdminSettings } from '@/lib/admin/settings/load';
import { requirePermission } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Tables } from '@/types/database';

export const metadata = { title: 'Tax & invoices' };

const link = 'font-medium text-brand-strong underline-offset-4 hover:underline';

export default async function TaxSettingsPage() {
  await requirePermission('settings');
  const { settings, savedKeys, configured } = await loadAdminSettings();
  const { brand, legal, commerce } = settings;
  const brandSaved = savedKeys.includes('brand');
  // document numbers are issued per calendar year in IST (see public.next_number)
  const year = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 4));

  let series: Tables<'number_series'>[] = [];
  if (configured) {
    const { data } = await createAdminClient()
      .from('number_series')
      .select('*')
      .order('year', { ascending: false })
      .order('series');
    series = data ?? [];
  }
  const SERIES: Record<string, { label: string; prefix: string | null }> = {
    invoice: { label: 'Tax invoices', prefix: commerce.invoice_prefix },
    proforma: { label: 'Proforma invoices', prefix: commerce.proforma_prefix },
    credit_note: { label: 'Credit notes', prefix: commerce.credit_note_prefix },
    order: { label: 'Orders', prefix: 'ORD' },
    quote: { label: 'Quotes', prefix: 'QT' },
    sample: { label: 'Sample requests', prefix: 'SMP' },
  };
  const pad = (value: number) => String(value).padStart(5, '0');

  return (
    <>
      <PageHeader
        title="Tax & invoices"
        description="Your GST identity as printed on invoices, and the numbering of tax documents."
        back={{ href: '/admin/settings', label: 'Site settings' }}
      />
      {!configured ? (
        <Alert tone="warning" title="Demo mode" className="mb-5">
          Connect Supabase to save tax settings.
        </Alert>
      ) : !brandSaved ? (
        <Alert tone="warning" title="Save your brand details first" className="mb-5">
          The legal name and state are part of the Brand section. Fill in and save{' '}
          <Link href="/admin/settings#brand" className={link}>
            Site settings → Brand
          </Link>{' '}
          once, then return here.
        </Alert>
      ) : !legal.gstin ? (
        <Alert tone="warning" title="No GSTIN yet" className="mb-5">
          Invoices are generated without a GSTIN and business buyers cannot claim input tax credit until you
          add it.
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="min-w-0 space-y-6">
          <Panel title="GST registration & document numbers">
            <TaxSettingsForm
              values={{
                legal_name: brand.legal_name,
                state: brand.state,
                gstin: legal.gstin,
                pan: legal.pan,
                invoice_prefix: commerce.invoice_prefix,
                proforma_prefix: commerce.proforma_prefix,
                credit_note_prefix: commerce.credit_note_prefix,
              }}
              year={year}
              disabled={configured && !brandSaved}
            />
          </Panel>

          <Panel
            title="Current number series"
            description="Read-only. The last number issued in each series; the database hands out the next one."
            padded={false}
          >
            {series.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-muted-foreground">
                No documents have been numbered yet. The first invoice will be {commerce.invoice_prefix}-
                {year}-{pad(1)}.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Series</TableHead>
                    <TableHead>Year</TableHead>
                    <TableHead className="text-right">Last number issued</TableHead>
                    <TableHead>Next</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {series.map((row) => {
                    const meta = SERIES[row.series];
                    return (
                      <TableRow key={`${row.series}-${row.year}`}>
                        <TableCell className="font-medium">{meta?.label ?? row.series}</TableCell>
                        <TableCell>{row.year}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {pad(row.last_value)}
                        </TableCell>
                        <TableCell className="font-mono text-muted-foreground">
                          {row.year !== year
                            ? 'Closed'
                            : meta?.prefix
                              ? `${meta.prefix}-${row.year}-${pad(row.last_value + 1)}`
                              : pad(row.last_value + 1)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="How GST is applied">
            <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
              <p>
                The <strong className="text-foreground">state of registration</strong> decides the type of tax
                on every order:
              </p>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  Delivery inside {brand.state || 'your state'}:{' '}
                  <strong className="text-foreground">CGST + SGST</strong> (the rate split in half).
                </li>
                <li>
                  Delivery to any other state or union territory:{' '}
                  <strong className="text-foreground">IGST</strong> (the full rate).
                </li>
              </ul>
              <p>
                The rate and HSN code come from each product (
                <Link href="/admin/products" className={link}>
                  Products
                </Link>
                ). Retail prices on the site include GST; wholesale tier prices are shown before GST.
              </p>
              {!brand.state ? (
                <p className="font-medium text-amber-800">
                  No state is set yet, so orders cannot be split into CGST / SGST correctly.
                </p>
              ) : null}
            </div>
          </Panel>

          <Alert tone="warning" title="Confirm with your CA before launch">
            <ul className="mt-1 list-disc space-y-1.5 pl-5">
              <li>
                The <strong>HSN code and GST rate of every product</strong>. For garments the rate depends on
                the HSN chapter and the sale value per piece, and the slabs are revised from time to time.
              </li>
              <li>
                Whether <strong>e-invoicing</strong> (IRN / QR code from the invoice registration portal)
                applies to your turnover. This site issues regular GST invoices and does not register them on
                the portal.
              </li>
              <li>
                When an <strong>e-way bill</strong> is needed for your consignments. The number can be
                recorded on a shipment, but it is generated on the e-way bill portal, not here.
              </li>
              <li>
                The invoice format, numbering series and any composition-scheme or export (LUT) specifics.
              </li>
            </ul>
          </Alert>
        </div>
      </div>
    </>
  );
}
