import { Cta, Facts, Layout, P, Quote, defineEmail, type EmailContext } from './components';

/** Internal alert to the team (English only, like the admin panel). */
export type StaffAlertProps = {
  ctx: EmailContext;
  /** also the subject line, e.g. "New order ORD-2026-00012 – ₹4,560" */
  title: string;
  intro: string | null;
  facts: Array<[label: string, value: string | null | undefined]>;
  /** free text from the customer (enquiry message, quote note, return reason …) */
  body: string | null;
  /** absolute admin URL */
  actionUrl: string;
  actionLabel: string;
};

export const StaffAlert = defineEmail<StaffAlertProps>(
  (p) => `[${p.ctx.brand.name}] ${p.title}`,
  function StaffAlert(p) {
    return (
      <Layout ctx={p.ctx} title={p.title} preview={p.intro ?? p.title}>
        {p.intro ? <P>{p.intro}</P> : null}
        <Facts rows={p.facts} />
        {p.body ? <Quote>{p.body}</Quote> : null}
        <Cta ctx={p.ctx} href={p.actionUrl}>
          {p.actionLabel}
        </Cta>
        <P muted>
          You receive staff alerts because your address is listed in Admin → Settings → Notifications.
        </P>
      </Layout>
    );
  },
);

export default StaffAlert;
