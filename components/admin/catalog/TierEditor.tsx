'use client';

import { Plus, Trash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { tierListErrors } from '@/lib/admin/catalog/schemas';
import type { ProductEditorData } from '@/lib/admin/catalog/types';
import { formatINR, uid } from '@/lib/utils';
import { ErrorList } from './fields';

type Tier = ProductEditorData['tiers'][number];

/** Complete, numeric rows only (half-typed rows are ignored by the live checks). */
function parsedTiers(tiers: Tier[]) {
  return tiers.flatMap((tier) => {
    const min = Number(tier.min_qty);
    const price = Number(tier.price_per_piece);
    if (!tier.min_qty || !tier.price_per_piece || !Number.isFinite(min) || !Number.isFinite(price)) return [];
    return [{ min_qty: min, max_qty: tier.max_qty ? Number(tier.max_qty) : null, price_per_piece: price }];
  });
}

/**
 * B2B tier prices: per piece, GST-exclusive, applied to the TOTAL quantity of the
 * product across colours and sizes. Validated live with the same rules the server uses.
 */
export function TierEditor({
  tiers,
  onChange,
  moq,
  errors,
}: {
  tiers: Tier[];
  onChange: (tiers: Tier[]) => void;
  moq: number | null;
  errors?: string[];
}) {
  const update = (key: string, patch: Partial<Tier>) =>
    onChange(tiers.map((tier) => (tier.key === key ? { ...tier, ...patch } : tier)));
  const complete = parsedTiers(tiers);
  const problems = complete.length === tiers.length ? tierListErrors(complete) : [];
  const firstMin = complete.length ? Math.min(...complete.map((t) => t.min_qty)) : null;
  const belowMoq = moq !== null && firstMin !== null && firstMin < moq;
  const aboveMoq = moq !== null && firstMin !== null && firstMin > moq;

  const add = () => {
    // continue from the previous tier: its max + 1 (and close it if it was open-ended)
    const last = tiers[tiers.length - 1];
    const lastMax = last?.max_qty ? Number(last.max_qty) : null;
    const lastMin = last?.min_qty ? Number(last.min_qty) : null;
    const nextMin = lastMax ? lastMax + 1 : lastMin ? lastMin * 2 : (moq ?? '');
    const closed =
      last && !last.max_qty && lastMin
        ? tiers.map((tier) => (tier.key === last.key ? { ...tier, max_qty: String(lastMin * 2 - 1) } : tier))
        : tiers;
    onChange([...closed, { key: uid('tier'), min_qty: String(nextMin), max_qty: '', price_per_piece: '' }]);
  };

  return (
    <div className="space-y-4">
      <ErrorList errors={errors} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="py-2 pr-3">
                From (pieces)
              </th>
              <th scope="col" className="py-2 pr-3">
                To (pieces)
              </th>
              <th scope="col" className="py-2 pr-3">
                Price per piece (₹, ex-GST)
              </th>
              <th scope="col" className="py-2">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {tiers.map((tier, index) => (
              <tr key={tier.key} className="border-b border-border last:border-0">
                <td className="py-2 pr-3">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={tier.min_qty}
                    onChange={(event) => update(tier.key, { min_qty: event.target.value })}
                    aria-label={`Tier ${index + 1} minimum quantity`}
                    className="h-10"
                  />
                </td>
                <td className="py-2 pr-3">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={tier.max_qty}
                    onChange={(event) => update(tier.key, { max_qty: event.target.value })}
                    placeholder={index === tiers.length - 1 ? 'and above' : ''}
                    aria-label={`Tier ${index + 1} maximum quantity (blank = and above)`}
                    className="h-10"
                  />
                </td>
                <td className="py-2 pr-3">
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    value={tier.price_per_piece}
                    onChange={(event) => update(tier.key, { price_per_piece: event.target.value })}
                    aria-label={`Tier ${index + 1} price per piece`}
                    className="h-10"
                  />
                </td>
                <td className="py-2 text-right">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onChange(tiers.filter((t) => t.key !== tier.key))}
                    aria-label={`Remove tier ${index + 1}`}
                  >
                    <Trash aria-hidden="true" />
                  </Button>
                </td>
              </tr>
            ))}
            {tiers.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-muted-foreground">
                  No tier prices. Bulk buyers will be asked to request a quote instead.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={add} disabled={tiers.length >= 12}>
        <Plus aria-hidden="true" />
        Add tier
      </Button>

      {problems.length ? (
        <Alert tone="danger" role="alert" title="Fix the tier table">
          <ul className="list-disc pl-5">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {belowMoq ? (
        <Alert tone="warning" title={`The first tier starts below the MOQ (${moq} pieces)`}>
          Buyers cannot order fewer than the MOQ, so quantities below {moq} are never used.{' '}
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            onClick={() => {
              const lowest = [...tiers].sort((a, b) => Number(a.min_qty) - Number(b.min_qty))[0];
              if (lowest) update(lowest.key, { min_qty: String(moq) });
            }}
          >
            Start the first tier at {moq}
          </button>
        </Alert>
      ) : null}
      {aboveMoq ? (
        <Alert tone="info" title={`No price between the MOQ (${moq}) and ${firstMin} pieces`}>
          Orders of {moq}–{(firstMin ?? 0) - 1} pieces will have no tier price and go to a manual quote.
        </Alert>
      ) : null}
      {complete.length > 0 && problems.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Buyers see:{' '}
          {[...complete]
            .sort((a, b) => a.min_qty - b.min_qty)
            .map(
              (t) => `${t.min_qty}${t.max_qty ? `–${t.max_qty}` : '+'} pcs → ${formatINR(t.price_per_piece)}`,
            )
            .join(' · ')}{' '}
          (+ GST). Who can see these prices is set by “B2B price visibility” in Tax &amp; order rules.
        </p>
      ) : null}
    </div>
  );
}
