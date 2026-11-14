import { Cta, Facts, Layout, P, Quote, defineEmail, greeting, type EmailContext } from './components';

/**
 * Small "someone wrote to you / something changed" mails that share one shape:
 *  - quote_message   new message from the sales team in the quote negotiation thread
 *  - enquiry_reply   our team's reply to a contact-form enquiry (the reply text is the mail)
 *  - sample_update   status change of a sample request
 */
export type MessageKind = 'quote_message' | 'enquiry_reply' | 'sample_update';

export type MessageProps = {
  ctx: EmailContext;
  name: string | null;
  kind: MessageKind;
  /** quote number / sample number; unused for enquiry replies */
  reference: string | null;
  /** localised status label (sample updates) */
  statusLabel: string | null;
  /** the message / reply text, or a courier + AWB line for a dispatched sample */
  body: string | null;
  /** overrides the default subject (staff may type one for an enquiry reply) */
  customSubject: string | null;
  actionUrl: string | null;
};

type Wording = {
  subject: (ref: string, brand: string) => string;
  title: string;
  intro: (ref: string) => string;
  cta: string;
};

const copy: Record<'en' | 'hi', { reference: string; status: string } & Record<MessageKind, Wording>> = {
  en: {
    reference: 'Reference',
    status: 'Status',
    quote_message: {
      subject: (ref) => `New message about your quote ${ref}`,
      title: 'New message from our sales team',
      intro: (ref) => `Our sales team has replied on your quote request ${ref}:`,
      cta: 'Reply in the quote thread',
    },
    enquiry_reply: {
      subject: (_ref, brand) => `Reply to your enquiry – ${brand}`,
      title: 'Reply to your enquiry',
      intro: () => 'Thank you for your patience. Here is our reply to your enquiry:',
      cta: 'Visit our website',
    },
    sample_update: {
      subject: (ref) => `Update on your sample request ${ref}`,
      title: 'Update on your sample request',
      intro: (ref) => `There is an update on your sample request ${ref}.`,
      cta: 'View details',
    },
  },
  hi: {
    reference: 'रेफ़रेंस',
    status: 'स्थिति',
    quote_message: {
      subject: (ref) => `आपके कोटेशन ${ref} पर नया संदेश`,
      title: 'हमारी सेल्स टीम का नया संदेश',
      intro: (ref) => `हमारी सेल्स टीम ने आपके कोटेशन अनुरोध ${ref} पर जवाब दिया है:`,
      cta: 'कोटेशन थ्रेड में जवाब दें',
    },
    enquiry_reply: {
      subject: (_ref, brand) => `आपकी पूछताछ का जवाब – ${brand}`,
      title: 'आपकी पूछताछ का जवाब',
      intro: () => 'इंतज़ार के लिए धन्यवाद। आपकी पूछताछ पर हमारा जवाब यह है:',
      cta: 'हमारी वेबसाइट देखें',
    },
    sample_update: {
      subject: (ref) => `आपके सैंपल अनुरोध ${ref} की जानकारी`,
      title: 'आपके सैंपल अनुरोध की जानकारी',
      intro: (ref) => `आपके सैंपल अनुरोध ${ref} में नई जानकारी है।`,
      cta: 'जानकारी देखें',
    },
  },
};

export const Message = defineEmail<MessageProps>(
  (p) => p.customSubject?.trim() || copy[p.ctx.locale][p.kind].subject(p.reference ?? '', p.ctx.brand.name),
  function Message(p) {
    const t = copy[p.ctx.locale];
    const wording = t[p.kind];
    const intro = wording.intro(p.reference ?? '');
    return (
      <Layout ctx={p.ctx} title={wording.title} preview={intro}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{intro}</P>
        {p.kind === 'sample_update' ? (
          <Facts
            rows={[
              [t.reference, p.reference],
              [t.status, p.statusLabel],
            ]}
          />
        ) : null}
        {p.body ? <Quote>{p.body}</Quote> : null}
        {p.actionUrl ? (
          <Cta ctx={p.ctx} href={p.actionUrl}>
            {wording.cta}
          </Cta>
        ) : null}
      </Layout>
    );
  },
);

export default Message;
