'use client';

/**
 * TDS / TCS fields of Ledger Creation / Alteration (shown only when F11 TDS or TCS is on):
 *
 *   Party (Sundry Creditors / Debtors):  Is TDS Deductable → Deductee type, Nature of payment,
 *       Lower/Nil deduction certificate (No., rate, limit, from, to);  Is TCS Applicable →
 *       Collectee type, Nature of goods.
 *   Expense / purchase ledgers:         Is TDS Applicable → Nature of payment.
 *   Sales / income ledgers:             Nature of goods (TCS).
 *   Duties & Taxes (type TDS / TCS):    Nature of payment / goods (♦ Any).
 *
 * PAN is entered under Tax Registration Details (format checked there); without it TDS is
 * worked out at the s.206AA rate, which the form points out.
 */
import { useMemo } from 'react';
import { DEDUCTEE_TYPES, isValidPan } from '@/lib/tally/engine/tds';
import type { Ledger } from '@/lib/tally/types';
import { useBooks } from '../../core/app';
import {
  AmountInput,
  DateInput,
  FormSection,
  NumberInput,
  SelectInput,
  TextInput,
  withNone,
  YesNoInput,
} from '../../ui/Form';
import { ANY, natureOptions, NONE_ID, NOT_APPLICABLE } from './common';

const TYPE_OPTIONS = DEDUCTEE_TYPES.map((t) => ({ id: t.id, label: t.label }));

export interface LedgerStatProfile {
  party: boolean;
  duties: boolean;
  revenue: boolean;
  salesPurchase: boolean;
  nature?: string;
}

const real = (id: string | null) => (id && id !== NONE_ID ? id : undefined);

export function LedgerStatFields({
  data,
  patch,
  ro,
  profile,
  labelWidth,
}: {
  data: Ledger;
  patch: (p: Partial<Ledger>) => void;
  ro: boolean;
  profile: LedgerStatProfile;
  labelWidth: string;
}) {
  const books = useBooks();
  const { tds, tcs } = books.data.features;
  const tdsOptions = useMemo(() => natureOptions(books, 'TDS', data.tdsNatureId), [books, data.tdsNatureId]);
  const tcsOptions = useMemo(() => natureOptions(books, 'TCS', data.tcsNatureId), [books, data.tcsNatureId]);
  if (!tds && !tcs) return null;
  // The master form CSS sets the label column (15em, 45% on a phone), like the fields around.
  void labelWidth;

  if (profile.duties) {
    if (tds && data.taxType === 'tds')
      return (
        <SelectInput
          label="Nature of Payment"
          title="List of TDS Nature of Payments"
          options={withNone(tdsOptions, ANY)}
          value={data.tdsNatureId ?? NONE_ID}
          onChange={(v) => patch({ tdsNatureId: real(v) })}
          emptyLabel={ANY}
          disabled={ro}
          testId="t-ledger-tds-nature"
        />
      );
    if (tcs && data.taxType === 'tcs')
      return (
        <SelectInput
          label="Nature of Goods"
          title="List of TCS Nature of Goods"
          options={withNone(tcsOptions, ANY)}
          value={data.tcsNatureId ?? NONE_ID}
          onChange={(v) => patch({ tcsNatureId: real(v) })}
          emptyLabel={ANY}
          disabled={ro}
          testId="t-ledger-tcs-nature"
        />
      );
    return null;
  }

  if (profile.party) {
    const cert = data.tdsLowerCert;
    const noPan = !isValidPan(data.pan);
    return (
      <FormSection title={tds && tcs ? 'TDS / TCS Details' : tds ? 'TDS Details' : 'TCS Details'}>
        {tds ? (
          <>
            <YesNoInput
              label="Is TDS Deductable"
              value={Boolean(data.tdsDeductible)}
              onChange={(v) =>
                patch(
                  v
                    ? { tdsDeductible: true, deducteeType: data.deducteeType ?? 'individual' }
                    : { tdsDeductible: false },
                )
              }
              disabled={ro}
              testId="t-ledger-tds-deductible"
            />
            {data.tdsDeductible ? (
              <>
                <SelectInput
                  label="Deductee type"
                  title="Deductee Types"
                  options={TYPE_OPTIONS}
                  value={data.deducteeType ?? 'individual'}
                  onChange={(v) => v && patch({ deducteeType: v })}
                  disabled={ro}
                  indent={1}
                  testId="t-ledger-deductee-type"
                />
                <SelectInput
                  label="Nature of Payment"
                  title="List of TDS Nature of Payments"
                  options={withNone(tdsOptions, NOT_APPLICABLE)}
                  value={data.tdsNatureId ?? NONE_ID}
                  onChange={(v) => patch({ tdsNatureId: real(v) })}
                  emptyLabel={NOT_APPLICABLE}
                  disabled={ro}
                  indent={1}
                  testId="t-ledger-party-tds-nature"
                />
                <YesNoInput
                  label="Lower/Nil deduction (s.197)"
                  value={Boolean(cert)}
                  onChange={(v) => patch({ tdsLowerCert: v ? (cert ?? { rate: 0 }) : undefined })}
                  disabled={ro}
                  indent={1}
                  testId="t-ledger-tds-cert"
                />
                {cert ? (
                  <>
                    <TextInput
                      label="Certificate No."
                      value={cert.certificateNo ?? ''}
                      onChange={(v) =>
                        patch({ tdsLowerCert: { ...cert, certificateNo: v.trim() || undefined } })
                      }
                      disabled={ro}
                      indent={2}
                      testId="t-ledger-tds-cert-no"
                    />
                    <NumberInput
                      label="Rate"
                      value={cert.rate}
                      onChange={(v) => patch({ tdsLowerCert: { ...cert, rate: v ?? 0 } })}
                      decimals={3}
                      min={0}
                      max={100}
                      suffix="%"
                      disabled={ro}
                      indent={2}
                      testId="t-ledger-tds-cert-rate"
                    />
                    <AmountInput
                      label="Amount limit"
                      value={cert.limit ?? null}
                      onChange={(v) =>
                        patch({ tdsLowerCert: { ...cert, limit: v ? Math.abs(v) : undefined } })
                      }
                      disabled={ro}
                      indent={2}
                      testId="t-ledger-tds-cert-limit"
                    />
                    <DateInput
                      label="Valid from"
                      value={cert.from ?? null}
                      onChange={(v) => patch({ tdsLowerCert: { ...cert, from: v } })}
                      required={false}
                      disabled={ro}
                      indent={2}
                      testId="t-ledger-tds-cert-from"
                    />
                    <DateInput
                      label="Valid to"
                      value={cert.to ?? null}
                      onChange={(v) => patch({ tdsLowerCert: { ...cert, to: v } })}
                      required={false}
                      min={cert.from}
                      disabled={ro}
                      indent={2}
                      testId="t-ledger-tds-cert-to"
                    />
                  </>
                ) : null}
                {noPan ? (
                  <span className="t-mform-hint" data-testid="t-ledger-tds-nopan">
                    PAN not entered: TDS at the higher rate (s.206AA)
                  </span>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
        {tcs ? (
          <>
            <YesNoInput
              label="Is TCS Applicable"
              value={Boolean(data.tcsApplicable)}
              onChange={(v) =>
                patch(
                  v
                    ? { tcsApplicable: true, collecteeType: data.collecteeType ?? 'individual' }
                    : { tcsApplicable: false },
                )
              }
              disabled={ro}
              testId="t-ledger-tcs-applicable"
            />
            {data.tcsApplicable ? (
              <>
                <SelectInput
                  label="Buyer/Lessee type"
                  title="Collectee Types"
                  options={TYPE_OPTIONS}
                  value={data.collecteeType ?? 'individual'}
                  onChange={(v) => v && patch({ collecteeType: v })}
                  disabled={ro}
                  indent={1}
                  testId="t-ledger-collectee-type"
                />
                <SelectInput
                  label="Nature of Goods"
                  title="List of TCS Nature of Goods"
                  options={withNone(tcsOptions, NOT_APPLICABLE)}
                  value={data.tcsNatureId ?? NONE_ID}
                  onChange={(v) => patch({ tcsNatureId: real(v) })}
                  emptyLabel={NOT_APPLICABLE}
                  disabled={ro}
                  indent={1}
                  testId="t-ledger-party-tcs-nature"
                />
              </>
            ) : null}
          </>
        ) : null}
      </FormSection>
    );
  }

  if (profile.revenue) {
    const expense = profile.nature === 'expenses';
    if (expense && tds)
      return (
        <FormSection title="TDS Details">
          <YesNoInput
            label="Is TDS Applicable"
            value={Boolean(data.tdsApplicable)}
            onChange={(v) => patch({ tdsApplicable: v || undefined })}
            disabled={ro}
            testId="t-ledger-tds-applicable"
          />
          {data.tdsApplicable ? (
            <SelectInput
              label="Nature of Payment"
              title="List of TDS Nature of Payments"
              options={tdsOptions}
              value={data.tdsNatureId ?? null}
              onChange={(v) => patch({ tdsNatureId: real(v) })}
              required="Nature of Payment cannot be empty"
              disabled={ro}
              indent={1}
              testId="t-ledger-expense-tds-nature"
            />
          ) : null}
        </FormSection>
      );
    if (!expense && tcs)
      return (
        <FormSection title="TCS Details">
          <SelectInput
            label="Nature of Goods (TCS)"
            title="List of TCS Nature of Goods"
            options={withNone(tcsOptions, NOT_APPLICABLE)}
            value={data.tcsNatureId ?? NONE_ID}
            onChange={(v) => patch({ tcsNatureId: real(v) })}
            emptyLabel={NOT_APPLICABLE}
            disabled={ro}
            testId="t-ledger-sales-tcs-nature"
          />
        </FormSection>
      );
  }
  return null;
}
