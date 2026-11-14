import { Column, Row, Section } from '@react-email/components';
import { formatDate } from '@/lib/utils';
import { Cta, Facts, Layout, P, Quote, color, defineEmail, greeting, type EmailContext } from './components';

export type ProductionUpdateProps = {
  ctx: EmailContext;
  name: string | null;
  orderNumber: string;
  /** localised stage name, e.g. "Stitching" / "सिलाई" */
  stageLabel: string;
  /** 0–100 */
  progress: number;
  /** all stages in order, to show where the order is */
  stages: Array<{ label: string; state: 'done' | 'current' | 'upcoming' }>;
  /** customer-visible note from the production team */
  note: string | null;
  expectedDispatch: string | null;
  orderUrl: string;
};

const copy = {
  en: {
    subject: (n: string, stage: string) => `Production update: order ${n} is at ${stage}`,
    title: 'Production update',
    intro: (n: string, stage: string) =>
      `Your order ${n} has moved to the next stage in our factory: ${stage}.`,
    ready: (n: string) => `Production of your order ${n} is complete. It is ready to dispatch.`,
    stage: 'Current stage',
    progress: 'Progress',
    dispatch: 'Expected dispatch',
    note: 'Note from our production team',
    cta: 'View production timeline',
  },
  hi: {
    subject: (n: string, stage: string) => `प्रोडक्शन अपडेट: ऑर्डर ${n} अब ${stage} में है`,
    title: 'प्रोडक्शन अपडेट',
    intro: (n: string, stage: string) => `आपका ऑर्डर ${n} हमारी फ़ैक्टरी में अगले चरण में पहुँच गया है: ${stage}।`,
    ready: (n: string) => `आपके ऑर्डर ${n} का प्रोडक्शन पूरा हो गया है। यह भेजने के लिए तैयार है।`,
    stage: 'मौजूदा चरण',
    progress: 'प्रगति',
    dispatch: 'अनुमानित डिस्पैच',
    note: 'हमारी प्रोडक्शन टीम का संदेश',
    cta: 'प्रोडक्शन टाइमलाइन देखें',
  },
} as const;

export const ProductionUpdate = defineEmail<ProductionUpdateProps>(
  (p) => copy[p.ctx.locale].subject(p.orderNumber, p.stageLabel),
  function ProductionUpdate(p) {
    const t = copy[p.ctx.locale];
    const percent = Math.max(0, Math.min(100, Math.round(p.progress)));
    const intro = percent >= 100 ? t.ready(p.orderNumber) : t.intro(p.orderNumber, p.stageLabel);
    return (
      <Layout ctx={p.ctx} title={t.title} preview={intro}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{intro}</P>
        {/* progress bar: two table cells, so it also works in Outlook */}
        <Section style={{ margin: '4px 0 6px' }}>
          <Row>
            {percent > 0 ? (
              <Column
                style={{
                  width: `${percent}%`,
                  height: 10,
                  backgroundColor: color.brand,
                  borderRadius: 5,
                  fontSize: 0,
                }}
              >
                &nbsp;
              </Column>
            ) : null}
            {percent < 100 ? (
              <Column style={{ height: 10, backgroundColor: color.line, borderRadius: 5, fontSize: 0 }}>
                &nbsp;
              </Column>
            ) : null}
          </Row>
        </Section>
        <P muted>
          {p.stages.map((stage, index) => (
            <span
              key={stage.label}
              style={{
                fontWeight: stage.state === 'current' ? 700 : 400,
                color: stage.state === 'upcoming' ? color.inkSoft : color.ink,
              }}
            >
              {index > 0 ? ' › ' : ''}
              {stage.state === 'done' ? '✓ ' : ''}
              {stage.label}
            </span>
          ))}
        </P>
        <Facts
          rows={[
            [t.stage, p.stageLabel],
            [t.progress, `${percent}%`],
            [t.dispatch, p.expectedDispatch ? formatDate(p.expectedDispatch, p.ctx.locale, 'long') : null],
          ]}
        />
        {p.note ? (
          <>
            <P muted>{t.note}</P>
            <Quote>{p.note}</Quote>
          </>
        ) : null}
        <Cta ctx={p.ctx} href={p.orderUrl}>
          {t.cta}
        </Cta>
      </Layout>
    );
  },
);

export default ProductionUpdate;
