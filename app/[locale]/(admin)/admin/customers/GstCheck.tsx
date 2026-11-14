import { CircleAlert, CircleCheck, CircleHelp, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { GST_PORTAL_SEARCH_URL, type GstReview } from '@/lib/admin/customers';

const REASONS = {
  format: 'The number is not in the 15-character GSTIN format.',
  state: 'The first two digits are not a valid GST state code.',
  checksum: 'The check digit does not match: the number is mistyped or made up.',
} as const;

function Row({ tone, children }: { tone: 'ok' | 'bad' | 'unknown'; children: ReactNode }) {
  const Icon = tone === 'ok' ? CircleCheck : tone === 'bad' ? CircleAlert : CircleHelp;
  const color =
    tone === 'ok' ? 'text-emerald-700' : tone === 'bad' ? 'text-red-700' : 'text-muted-foreground';
  return (
    <li className="flex items-start gap-2">
      <Icon className={`mt-0.5 size-4 shrink-0 ${color}`} aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}

/**
 * GSTIN review for approvals: what we can verify offline (format, checksum,
 * state, PAN) plus a link to the GST portal, where staff confirm the
 * registration is active and the legal name matches.
 */
export function GstCheck({ review, profileState }: { review: GstReview; profileState: string | null }) {
  if (!review.gstin || !review.check) {
    return (
      <p className="text-sm text-muted-foreground">
        No GSTIN was provided. Approve only if you are happy to sell to an unregistered buyer.
      </p>
    );
  }
  const { check } = review;
  return (
    <div className="text-sm">
      <p className="font-mono text-base font-semibold tracking-wide">{review.gstin}</p>
      <ul className="mt-2 space-y-1.5">
        {check.valid ? (
          <>
            <Row tone="ok">Format and check digit are valid.</Row>
            <Row tone={review.stateMatches === null ? 'unknown' : review.stateMatches ? 'ok' : 'bad'}>
              Registered in <strong>{check.stateName ?? `state code ${check.stateCode}`}</strong>
              {review.stateMatches === null
                ? profileState
                  ? '.'
                  : ' (the applicant gave no state to compare).'
                : review.stateMatches
                  ? ', which matches the state on the application.'
                  : `, but the application says ${profileState}.`}
            </Row>
            <Row tone={review.panMatches === null ? 'unknown' : review.panMatches ? 'ok' : 'bad'}>
              PAN in the GSTIN: <span className="font-mono">{check.pan}</span>
              {review.panMatches === null
                ? ''
                : review.panMatches
                  ? ' (matches the PAN provided).'
                  : ' (does not match the PAN provided).'}
            </Row>
          </>
        ) : (
          <Row tone="bad">{REASONS[check.reason]}</Row>
        )}
      </ul>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        These checks catch typos, not cancelled registrations. Confirm the status and legal name on the GST
        portal before approving.
      </p>
      <a
        href={GST_PORTAL_SEARCH_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-strong hover:underline"
      >
        Search this GSTIN on the GST portal
        <ExternalLink className="size-3.5" aria-hidden="true" />
      </a>
    </div>
  );
}
