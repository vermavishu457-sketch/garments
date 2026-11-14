import { defineEmail } from './components';
import { PaymentReceived, type PaymentReceivedProps } from './PaymentReceived';

/**
 * "Advance received" (B2B): the same receipt as PaymentReceived with the advance wording —
 * order confirmed for production, balance payable before dispatch, proforma attached.
 */
export type AdvanceReceivedProps = Omit<PaymentReceivedProps, 'variant'>;

export const AdvanceReceived = defineEmail<AdvanceReceivedProps>(
  (p) => PaymentReceived.subject({ ...p, variant: 'advance' }),
  function AdvanceReceived(p) {
    return <PaymentReceived {...p} variant="advance" />;
  },
);

export default AdvanceReceived;
