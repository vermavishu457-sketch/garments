/**
 * Shared, branded building blocks for every transactional e-mail (React Email).
 * Charcoal header, warm off-white page, one accent for the call to action — the same palette as the
 * site (app/globals.css). Everything is inline-styled tables, so it renders in Gmail, Outlook and on
 * phones; `render(…, { plainText: true })` produces the text alternative from the same tree.
 */
import {
  Body,
  Button,
  Column,
  Container,
  Head,
  Heading,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from '@react-email/components';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { formatINR } from '@/lib/utils';

export type Lang = 'en' | 'hi';

export type EmailContext = {
  locale: Lang;
  brand: {
    name: string;
    /** absolute URL of a PNG/JPG logo; SVG logos fall back to the wordmark (most mail clients block SVG) */
    logoUrl: string | null;
    siteUrl: string;
    email: string | null;
    phone: string | null;
    whatsappUrl: string | null;
    address: string;
  };
  /** footer link of every mail → e-mail preferences page (signed token, no login) */
  preferencesUrl: string | null;
  /** marketing mails only → one-click unsubscribe */
  unsubscribeUrl?: string | null;
};

/** A template component that also knows its subject line. */
export type EmailTemplate<P> = ((props: P) => ReactElement) & { subject: (props: P) => string };

export type EmailItem = {
  name: string;
  variant?: string | null;
  qty: number;
  /** taxable line value; omitted → only name and quantity are shown */
  amount?: number | null;
};

export type EmailTotals = {
  subtotal: number;
  discount?: number;
  shipping?: number;
  codFee?: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  total: number;
  paid?: number;
  balance?: number;
};

export type EmailAddress = {
  name?: string | null;
  business_name?: string | null;
  phone?: string | null;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  gst_number?: string | null;
};

export const color = {
  ink: '#14161a',
  inkSoft: '#5a606b',
  paper: '#f6f2ea',
  card: '#ffffff',
  line: '#e2dacb',
  brand: '#e8522a',
  brandStrong: '#b23216',
  panel: '#faf7f1',
} as const;

const fontFamily =
  "Inter, 'Noto Sans Devanagari', 'Kohinoor Devanagari', Mangal, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const common = {
  en: {
    item: 'Item',
    qty: 'Qty',
    amount: 'Amount',
    subtotal: 'Subtotal (before GST)',
    discount: 'Discount',
    shipping: 'Shipping',
    codFee: 'COD fee',
    total: 'Total (incl. GST)',
    paid: 'Paid',
    balance: 'Balance due',
    hello: (name?: string | null) => (name ? `Hi ${name},` : 'Hello,'),
    help: 'Need help? Just reply to this e-mail',
    call: 'call',
    whatsapp: 'message us on WhatsApp',
    or: 'or',
    preferences: 'E-mail preferences',
    unsubscribe: 'Unsubscribe',
    transactional: (brand: string) =>
      `You are receiving this e-mail because of your order, quote or enquiry with ${brand}.`,
    marketing: (brand: string) =>
      `You are receiving this e-mail because you opted in to updates from ${brand}.`,
    gstin: 'GSTIN',
    fallbackLink: 'If the button does not work, copy this link into your browser:',
  },
  hi: {
    item: 'आइटम',
    qty: 'मात्रा',
    amount: 'राशि',
    subtotal: 'उप-योग (GST से पहले)',
    discount: 'छूट',
    shipping: 'शिपिंग',
    codFee: 'COD शुल्क',
    total: 'कुल (GST सहित)',
    paid: 'भुगतान हुआ',
    balance: 'बकाया राशि',
    hello: (name?: string | null) => (name ? `नमस्ते ${name},` : 'नमस्ते,'),
    help: 'मदद चाहिए? इस ई-मेल का जवाब दें',
    call: 'कॉल करें',
    whatsapp: 'WhatsApp पर संदेश भेजें',
    or: 'या',
    preferences: 'ई-मेल सेटिंग',
    unsubscribe: 'अनसब्सक्राइब करें',
    transactional: (brand: string) =>
      `यह ई-मेल आपको ${brand} के साथ आपके ऑर्डर, कोटेशन या पूछताछ के कारण भेजा गया है।`,
    marketing: (brand: string) => `यह ई-मेल आपको इसलिए मिला क्योंकि आपने ${brand} से अपडेट पाने की सहमति दी थी।`,
    gstin: 'GSTIN',
    fallbackLink: 'अगर बटन काम न करे, तो यह लिंक अपने ब्राउज़र में खोलें:',
  },
} as const;

/** `defineEmail(subject, Component)` → a component that carries its own (bilingual) subject line. */
export function defineEmail<P>(
  subject: (props: P) => string,
  component: (props: P) => ReactElement,
): EmailTemplate<P> {
  return Object.assign(component, { subject });
}

export function greeting(ctx: EmailContext, name?: string | null): string {
  return common[ctx.locale].hello(name?.trim().split(/\s+/)[0] ?? null);
}

/* ---- layout ------------------------------------------------------------------- */

export function Layout({
  ctx,
  preview,
  title,
  children,
}: {
  ctx: EmailContext;
  /** inbox preview line */
  preview: string;
  title: string;
  children: ReactNode;
}) {
  const t = common[ctx.locale];
  const { brand } = ctx;
  const showLogo = Boolean(
    brand.logoUrl && /^https:\/\/.+\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(brand.logoUrl),
  );
  return (
    <Html lang={ctx.locale === 'hi' ? 'hi-IN' : 'en-IN'}>
      <Head>
        <meta name="color-scheme" content="light" />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ margin: 0, backgroundColor: color.paper, fontFamily, color: color.ink }}>
        <Container style={{ width: '100%', maxWidth: 600, margin: '0 auto', padding: '24px 12px' }}>
          <Section
            style={{ backgroundColor: color.ink, borderRadius: '12px 12px 0 0', padding: '20px 28px' }}
          >
            <Link href={brand.siteUrl} style={{ textDecoration: 'none' }}>
              {showLogo ? (
                <Img src={brand.logoUrl ?? ''} alt={brand.name} height={36} style={{ display: 'block' }} />
              ) : (
                <Text
                  style={{
                    margin: 0,
                    fontSize: 20,
                    fontWeight: 700,
                    letterSpacing: '-0.01em',
                    color: color.paper,
                  }}
                >
                  {brand.name}
                </Text>
              )}
            </Link>
          </Section>
          <Section style={{ height: 4, backgroundColor: color.brand, lineHeight: '4px', fontSize: 0 }}>
            &nbsp;
          </Section>
          <Section
            style={{
              backgroundColor: color.card,
              borderRadius: '0 0 12px 12px',
              border: `1px solid ${color.line}`,
              borderTop: 'none',
              padding: '28px 28px 24px',
            }}
          >
            <Heading
              as="h1"
              style={{ margin: '0 0 16px', fontSize: 22, lineHeight: '30px', fontWeight: 700 }}
            >
              {title}
            </Heading>
            {children}
          </Section>
          <Section style={{ padding: '20px 16px 0' }}>
            <Text style={footerText}>
              {t.help}
              {brand.phone ? (
                <>
                  , {t.call} {brand.phone}
                </>
              ) : null}
              {brand.whatsappUrl ? (
                <>
                  {' '}
                  {t.or}{' '}
                  <Link href={brand.whatsappUrl} style={footerLink}>
                    {t.whatsapp}
                  </Link>
                </>
              ) : null}
              .
            </Text>
            <Text style={footerText}>
              {brand.name}
              {brand.address ? ` · ${brand.address}` : ''}
            </Text>
            <Text style={footerText}>
              {ctx.unsubscribeUrl ? t.marketing(brand.name) : t.transactional(brand.name)}{' '}
              {ctx.preferencesUrl ? (
                <Link href={ctx.preferencesUrl} style={footerLink}>
                  {t.preferences}
                </Link>
              ) : null}
              {ctx.unsubscribeUrl ? (
                <>
                  {' · '}
                  <Link href={ctx.unsubscribeUrl} style={footerLink}>
                    {t.unsubscribe}
                  </Link>
                </>
              ) : null}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

const footerText: CSSProperties = {
  margin: '0 0 6px',
  fontSize: 12,
  lineHeight: '18px',
  color: color.inkSoft,
};
const footerLink: CSSProperties = { color: color.inkSoft, textDecoration: 'underline' };

/* ---- text & actions ------------------------------------------------------------ */

export function P({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return (
    <Text
      style={{
        margin: '0 0 14px',
        fontSize: 15,
        lineHeight: '24px',
        color: muted ? color.inkSoft : color.ink,
      }}
    >
      {children}
    </Text>
  );
}

/** Primary call to action. `href` must be absolute. The plain link underneath keeps it usable everywhere. */
export function Cta({ ctx, href, children }: { ctx: EmailContext; href: string; children: ReactNode }) {
  return (
    <Section style={{ margin: '22px 0 18px' }}>
      <Button
        href={href}
        style={{
          backgroundColor: color.brand,
          color: color.ink,
          fontSize: 15,
          fontWeight: 700,
          textDecoration: 'none',
          borderRadius: 8,
          padding: '13px 26px',
        }}
      >
        {children}
      </Button>
      <Text style={{ margin: '12px 0 0', fontSize: 12, lineHeight: '18px', color: color.inkSoft }}>
        {common[ctx.locale].fallbackLink}{' '}
        <Link href={href} style={{ color: color.brandStrong, wordBreak: 'break-all' }}>
          {href}
        </Link>
      </Text>
    </Section>
  );
}

/** Tinted box for the one thing the reader must not miss (amount due, tracking number, code …). */
export function Panel({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'accent' }) {
  return (
    <Section
      style={{
        margin: '4px 0 18px',
        // children are paragraphs / fact rows that bring their own 14px bottom margin
        padding: '14px 18px 0',
        backgroundColor: color.panel,
        border: `1px solid ${color.line}`,
        borderLeft: `4px solid ${tone === 'accent' ? color.brand : color.ink}`,
        borderRadius: 8,
      }}
    >
      {children}
    </Section>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Text
      style={{
        margin: '22px 0 8px',
        fontSize: 12,
        lineHeight: '16px',
        fontWeight: 700,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: color.inkSoft,
      }}
    >
      {children}
    </Text>
  );
}

/* ---- data blocks ---------------------------------------------------------------- */

/**
 * Text that exists only for the plain-text alternative. Table cells are glued together when the
 * mail is converted to text ("Order numberORD-1"), so labels carry an invisible ": " etc.
 * Hidden the same way React Email hides its <Preview> line. `\u00a0` survives whitespace trimming.
 */
function TextOnly({ children }: { children: string }) {
  return <span style={textOnlyStyle}>{children}</span>;
}
// `mso-hide` (Outlook desktop) is not in React's CSSProperties, hence the cast.
const textOnlyStyle = {
  display: 'none',
  overflow: 'hidden',
  fontSize: 0,
  lineHeight: 0,
  maxHeight: 0,
  maxWidth: 0,
  opacity: 0,
  msoHide: 'all',
} as CSSProperties;
const COLON = ':\u00a0';
const BAR = '\u00a0|\u00a0';

const cell: CSSProperties = { padding: '9px 0', fontSize: 14, lineHeight: '20px', verticalAlign: 'top' };
const rowLine: CSSProperties = { borderBottom: `1px solid ${color.line}` };

/** Label / value list (order number, date, payment method …). Empty values are dropped. */
export function Facts({
  rows,
}: {
  rows: Array<[label: string, value: ReactNode | null | undefined | false]>;
}) {
  const visible = rows.filter(
    ([, value]) => value !== null && value !== undefined && value !== false && value !== '',
  );
  if (visible.length === 0) return null;
  return (
    <Section style={{ margin: '0 0 6px' }}>
      {visible.map(([label, value]) => (
        <Row key={label} style={rowLine}>
          <Column style={{ ...cell, width: '42%', color: color.inkSoft }}>
            {label}
            <TextOnly>{COLON}</TextOnly>
          </Column>
          <Column style={{ ...cell, fontWeight: 600 }}>{value}</Column>
        </Row>
      ))}
    </Section>
  );
}

export function ItemsTable({ ctx, items }: { ctx: EmailContext; items: EmailItem[] }) {
  const t = common[ctx.locale];
  if (items.length === 0) return null;
  const withAmounts = items.some((item) => item.amount !== null && item.amount !== undefined);
  const head: CSSProperties = {
    ...cell,
    fontSize: 12,
    fontWeight: 700,
    color: color.inkSoft,
    padding: '6px 0',
  };
  return (
    <Section>
      <Row style={{ borderBottom: `2px solid ${color.ink}` }}>
        <Column style={head}>
          {t.item}
          <TextOnly>{BAR}</TextOnly>
        </Column>
        <Column style={{ ...head, width: 56, textAlign: 'right' }}>
          {t.qty}
          {withAmounts ? <TextOnly>{BAR}</TextOnly> : null}
        </Column>
        {withAmounts ? <Column style={{ ...head, width: 104, textAlign: 'right' }}>{t.amount}</Column> : null}
      </Row>
      {items.map((item, index) => (
        <Row key={`${item.name}-${index}`} style={rowLine}>
          <Column style={cell}>
            <span style={{ fontWeight: 600 }}>{item.name}</span>
            {item.variant ? <span style={{ color: color.inkSoft }}>{` · ${item.variant}`}</span> : null}
            <TextOnly>{BAR}</TextOnly>
          </Column>
          <Column style={{ ...cell, width: 56, textAlign: 'right' }}>
            {item.qty}
            {withAmounts ? <TextOnly>{BAR}</TextOnly> : null}
          </Column>
          {withAmounts ? (
            <Column style={{ ...cell, width: 104, textAlign: 'right' }}>
              {formatINR(item.amount, { paise: true })}
            </Column>
          ) : null}
        </Row>
      ))}
    </Section>
  );
}

/** Totals with the tax break-up (CGST + SGST within the state, IGST otherwise). Zero rows are hidden. */
export function Totals({ ctx, totals }: { ctx: EmailContext; totals: EmailTotals }) {
  const t = common[ctx.locale];
  const money = (value: number) => formatINR(value, { paise: true });
  const rows: Array<[string, string, boolean?]> = [[t.subtotal, money(totals.subtotal)]];
  if (totals.discount) rows.push([t.discount, `− ${money(totals.discount)}`]);
  if (totals.shipping) rows.push([t.shipping, money(totals.shipping)]);
  if (totals.codFee) rows.push([t.codFee, money(totals.codFee)]);
  if (totals.cgst) rows.push(['CGST', money(totals.cgst)]);
  if (totals.sgst) rows.push(['SGST', money(totals.sgst)]);
  if (totals.igst) rows.push(['IGST', money(totals.igst)]);
  rows.push([t.total, money(totals.total), true]);
  if (totals.paid) rows.push([t.paid, money(totals.paid)]);
  if (totals.balance) rows.push([t.balance, money(totals.balance), true]);
  return (
    <Section style={{ margin: '6px 0 4px' }}>
      {rows.map(([label, value, strong]) => (
        <Row key={label}>
          <Column
            style={{
              ...cell,
              padding: '5px 0',
              color: strong ? color.ink : color.inkSoft,
              fontWeight: strong ? 700 : 400,
            }}
          >
            {label}
            <TextOnly>{COLON}</TextOnly>
          </Column>
          <Column
            style={{
              ...cell,
              padding: '5px 0',
              width: 140,
              textAlign: 'right',
              fontWeight: strong ? 700 : 500,
            }}
          >
            {value}
          </Column>
        </Row>
      ))}
    </Section>
  );
}

export function AddressBlock({
  ctx,
  title,
  address,
}: {
  ctx: EmailContext;
  title: string;
  address: EmailAddress | null;
}) {
  if (!address || !address.line1) return null;
  const lines = [
    address.name,
    address.business_name,
    address.line1,
    address.line2,
    [address.city, address.state, address.pincode].filter(Boolean).join(', '),
    address.phone,
    address.gst_number ? `${common[ctx.locale].gstin}: ${address.gst_number}` : null,
  ].filter((line): line is string => Boolean(line && line.trim()));
  return (
    <>
      <SectionTitle>{title}</SectionTitle>
      <Text style={{ margin: 0, fontSize: 14, lineHeight: '22px' }}>
        {lines.map((line, index) => (
          <span key={index}>
            {line}
            <br />
          </span>
        ))}
      </Text>
    </>
  );
}

/** A customer's or staff member's own words (enquiry message, reply, note). New lines are kept. */
export function Quote({ children }: { children: string }) {
  return (
    <Text
      style={{
        margin: '4px 0 18px',
        padding: '12px 16px',
        borderLeft: `3px solid ${color.line}`,
        backgroundColor: color.panel,
        fontSize: 14,
        lineHeight: '22px',
        whiteSpace: 'pre-wrap',
      }}
    >
      {children}
    </Text>
  );
}
