import { Download, Receipt } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AccountPageHeader } from '@/components/account/ui';
import { EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { listInvoiceOrders } from '@/lib/account/data';
import { requireUser } from '@/lib/auth/session';
import { invoiceUrl, type InvoiceKind } from '@/lib/documents/urls';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { formatDate, formatINR } from '@/lib/utils';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: 'account' });
  return { title: t('invoices.title') };
}

/** /account/invoices — every proforma and GST tax invoice across the customer's orders, as PDF downloads. */
export default async function InvoicesPage({ params }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [user, t] = await Promise.all([requireUser(), getTranslations('account')]);
  const orders = await listInvoiceOrders(user.id);

  // one row per document: an order can have a proforma (advance stage) and a tax invoice (dispatch)
  const documents = orders.flatMap((order) => {
    const rows: Array<{
      key: string;
      kind: InvoiceKind;
      number: string;
      date: string;
      orderId: string;
      orderNumber: string;
      total: number;
    }> = [];
    const base = { orderId: order.id, orderNumber: order.order_number, total: Number(order.total) };
    if (order.gst_invoice_number) {
      rows.push({
        ...base,
        key: `${order.id}-tax`,
        kind: 'tax',
        number: order.gst_invoice_number,
        date: order.invoice_date ?? order.created_at,
      });
    }
    if (order.proforma_number) {
      rows.push({
        ...base,
        key: `${order.id}-proforma`,
        kind: 'proforma',
        number: order.proforma_number,
        date: order.created_at,
      });
    }
    return rows;
  });

  return (
    <>
      <AccountPageHeader title={t('invoices.title')} description={t('invoices.intro')} />
      {documents.length === 0 ? (
        <EmptyState
          icon={<Receipt aria-hidden="true" />}
          title={t('invoices.emptyTitle')}
          description={t('invoices.emptyText')}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('invoices.document')}</TableHead>
                <TableHead>{t('invoices.date')}</TableHead>
                <TableHead>{t('invoices.order')}</TableHead>
                <TableHead className="text-right">{t('invoices.amount')}</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">{t('invoices.download')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {documents.map((doc) => (
                <TableRow key={doc.key}>
                  <TableCell>
                    <p className="font-semibold">{doc.number}</p>
                    <p className="text-xs text-muted-foreground">{t(`invoices.${doc.kind}`)}</p>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(doc.date, locale)}</TableCell>
                  <TableCell>
                    <Link
                      href={`/account/orders/${doc.orderId}`}
                      className="font-medium text-brand-strong underline-offset-4 hover:underline"
                    >
                      {doc.orderNumber}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatINR(doc.total, { paise: true })}
                  </TableCell>
                  <TableCell className="text-right">
                    <a
                      href={invoiceUrl(doc.orderId, doc.kind)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap font-semibold text-brand-strong underline-offset-4 hover:underline"
                      aria-label={t('invoices.downloadLabel', { number: doc.number })}
                    >
                      <Download className="size-4" aria-hidden="true" />
                      {t('invoices.pdf')}
                    </a>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
