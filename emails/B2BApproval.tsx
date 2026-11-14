import { Cta, Facts, Layout, P, Quote, defineEmail, greeting, type EmailContext } from './components';

export type B2BApprovalProps = {
  ctx: EmailContext;
  name: string | null;
  businessName: string | null;
  gstNumber: string | null;
  /** approved → wholesale access; rejected → reason + how to re-apply */
  decision: 'approved' | 'rejected';
  reason: string | null;
  /** approved: bulk-order page · rejected: the business account page where they can re-apply */
  actionUrl: string;
};

const copy = {
  en: {
    subject: {
      approved: (brand: string) => `Your business account is approved – ${brand}`,
      rejected: (brand: string) => `Update on your business account application – ${brand}`,
    },
    title: {
      approved: 'Your business account is approved',
      rejected: 'We could not approve your business account yet',
    },
    approved:
      'Your business account has been verified. You can now see wholesale tier prices, place bulk orders, request quotes and download GST invoices from your account.',
    rejected:
      'Thank you for applying for a business account. We were not able to verify the details you submitted, so the application has not been approved for now.',
    reapply:
      'You can correct the details and apply again from your account, or reply to this e-mail and we will help.',
    business: 'Business',
    gst: 'GSTIN',
    reason: 'Reason',
    cta: { approved: 'Start a bulk order', rejected: 'Update and re-apply' },
  },
  hi: {
    subject: {
      approved: (brand: string) => `आपका बिज़नेस अकाउंट स्वीकृत हो गया – ${brand}`,
      rejected: (brand: string) => `आपके बिज़नेस अकाउंट आवेदन की जानकारी – ${brand}`,
    },
    title: {
      approved: 'आपका बिज़नेस अकाउंट स्वीकृत हो गया है',
      rejected: 'हम अभी आपका बिज़नेस अकाउंट स्वीकृत नहीं कर सके',
    },
    approved:
      'आपके बिज़नेस अकाउंट की जाँच पूरी हो गई है। अब आप अपने अकाउंट से होलसेल रेट देख सकते हैं, बल्क ऑर्डर दे सकते हैं, कोटेशन माँग सकते हैं और GST इनवॉइस डाउनलोड कर सकते हैं।',
    rejected:
      'बिज़नेस अकाउंट के लिए आवेदन करने का धन्यवाद। आपके द्वारा दी गई जानकारी की पुष्टि नहीं हो सकी, इसलिए आवेदन फ़िलहाल स्वीकृत नहीं हुआ है।',
    reapply: 'आप अपने अकाउंट से जानकारी ठीक करके दोबारा आवेदन कर सकते हैं, या इस ई-मेल का जवाब दें — हम मदद करेंगे।',
    business: 'व्यवसाय',
    gst: 'GSTIN',
    reason: 'कारण',
    cta: { approved: 'बल्क ऑर्डर शुरू करें', rejected: 'जानकारी सुधारें और दोबारा आवेदन करें' },
  },
} as const;

export const B2BApproval = defineEmail<B2BApprovalProps>(
  (p) => copy[p.ctx.locale].subject[p.decision](p.ctx.brand.name),
  function B2BApproval(p) {
    const t = copy[p.ctx.locale];
    const approved = p.decision === 'approved';
    return (
      <Layout ctx={p.ctx} title={t.title[p.decision]} preview={approved ? t.approved : t.rejected}>
        <P>{greeting(p.ctx, p.name)}</P>
        <P>{approved ? t.approved : t.rejected}</P>
        <Facts
          rows={[
            [t.business, p.businessName],
            [t.gst, p.gstNumber],
          ]}
        />
        {!approved && p.reason ? (
          <>
            <P muted>{t.reason}</P>
            <Quote>{p.reason}</Quote>
          </>
        ) : null}
        {!approved ? <P>{t.reapply}</P> : null}
        <Cta ctx={p.ctx} href={p.actionUrl}>
          {t.cta[p.decision]}
        </Cta>
      </Layout>
    );
  },
);

export default B2BApproval;
