'use client';

/**
 * "Party Details" sub-screen of an invoice (TallyPrime: shown after the party is
 * selected; Ctrl+I "More Details" brings it back):
 *
 *   Dispatch Details  | Buyer (Bill to)
 *   Order Details     | Consignee (Ship to)
 *
 * Prefilled from the party ledger master (mailing name, address, state, country,
 * GST registration, GSTIN); the consignee defaults to the buyer. Enter on the
 * last field (or Ctrl+A) accepts; Esc cancels.
 */
import { useMemo, useState } from 'react';
import { GST_STATE_CODES, INDIAN_STATES } from '@/lib/tally/defaults';
import type { Books } from '@/lib/tally/engine/books';
import { stateFromGstin } from '@/lib/tally/engine/gst';
import type { GstRegistrationType, Voucher } from '@/lib/tally/types';
import { useTally } from '../../../core/app';
import { keyDispatcher } from '../../../core/keys';
import { FieldRow, FormSection, MultiLineInput, TextInput, TForm } from '../../../ui/Form';
import { PopupSelect, SubBar, SubScreen, type PopOption } from './cells';

export type PartyFields = Pick<Voucher, 'party' | 'dispatch'>;

export interface PartyDetailsInput {
  books: Books;
  voucher: Voucher;
}

export const REGISTRATION_LABEL: Record<GstRegistrationType, string> = {
  regular: 'Regular',
  composition: 'Composition',
  unregistered: 'Unregistered/Consumer',
  consumer: 'Consumer',
  sez: 'SEZ',
  overseas: 'Overseas',
};
const REGISTRATION_OPTIONS: PopOption[] = (Object.keys(REGISTRATION_LABEL) as GstRegistrationType[]).map(
  (k) => ({
    id: k,
    label: REGISTRATION_LABEL[k],
  }),
);
const STATE_OPTIONS: PopOption[] = INDIAN_STATES.map((s) => ({ id: s, label: s }));
const COUNTRY_OPTIONS: PopOption[] = [
  'India',
  'Bangladesh',
  'Bhutan',
  'Nepal',
  'Sri Lanka',
  'United Arab Emirates',
  'United Kingdom',
  'United States of America',
].map((c) => ({ id: c, label: c }));

const GSTIN_RE = /^[0-9]{2}[A-Z0-9]{13}$/;
const validateGstin = (v: string) =>
  !v.trim()
    ? null
    : !GSTIN_RE.test(v.trim())
      ? 'GSTIN/UIN must be 15 characters (e.g. 27ABCDE1234F1Z5)'
      : !GST_STATE_CODES[v.slice(0, 2)]
        ? 'GSTIN/UIN has an unknown state code'
        : null;

type Party = NonNullable<Voucher['party']>;
type Dispatch = NonNullable<Voucher['dispatch']>;

/** Party block prefilled from the ledger master, overlaid with what the voucher already has. */
export function defaultParty(books: Books, voucher: Voucher): Party {
  const l = voucher.partyLedgerId ? books.ledgers.get(voucher.partyLedgerId)?.data : undefined;
  const fromLedger: Party = {
    name: l ? l.mailingName || l.name : '',
    address: l?.address ?? '',
    state: l?.state || stateFromGstin(l?.gstin) || '',
    country: l?.country || 'India',
    gstin: l?.gstin ?? '',
    gstRegistrationType: l?.gstRegistrationType ?? (l?.gstin ? 'regular' : 'unregistered'),
  };
  fromLedger.placeOfSupply = fromLedger.state;
  const p = voucher.party ?? {};
  const merged: Party = { ...fromLedger };
  for (const [k, v] of Object.entries(p) as [keyof Party, string | undefined][]) {
    if (v !== undefined && v !== '') (merged as Record<string, unknown>)[k] = v;
  }
  merged.consigneeName ??= merged.name;
  merged.consigneeAddress ??= merged.address;
  merged.consigneeState ??= merged.state;
  merged.consigneeGstin ??= merged.gstin;
  return merged;
}

export function PartyDetailsDialog({
  input,
  onDone,
}: {
  input: PartyDetailsInput;
  onDone: (result: PartyFields | undefined) => void;
}) {
  const app = useTally();
  const { books, voucher } = input;
  const [initial] = useState(() => ({
    party: defaultParty(books, voucher),
    dispatch: { ...(voucher.dispatch ?? {}) } as Dispatch,
  }));
  const [party, setParty] = useState<Party>(initial.party);
  const [dispatch, setDispatch] = useState<Dispatch>(initial.dispatch);
  const dirty =
    JSON.stringify(party) !== JSON.stringify(initial.party) ||
    JSON.stringify(dispatch) !== JSON.stringify(initial.dispatch);
  const ledgerName = voucher.partyLedgerId ? books.ledgers.get(voucher.partyLedgerId)?.data.name : undefined;

  const setP = (patch: Partial<Party>) => setParty((p) => ({ ...p, ...patch }));
  const setD = (patch: Partial<Dispatch>) => setDispatch((d) => ({ ...d, ...patch }));
  const stateOptions = useMemo(() => STATE_OPTIONS, []);

  const clean = <T extends object>(o: T): T => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) {
      const t = typeof v === 'string' ? v.trim() : v;
      if (t !== '' && t !== undefined && t !== null) out[k] = t;
    }
    return out as T;
  };

  const accept = () => {
    onDone({ party: clean(party), dispatch: clean(dispatch) });
  };
  const quit = async () => {
    if (dirty && !(await app.confirm('Quit?'))) return;
    onDone(undefined);
  };

  const LW = 150;
  const text = (
    label: string,
    value: string | undefined,
    onChange: (v: string) => void,
    testId: string,
    upper = false,
  ) => (
    <TextInput
      label={label}
      labelWidth={LW}
      value={value ?? ''}
      onChange={onChange}
      testId={testId}
      uppercase={upper}
    />
  );

  return (
    <SubScreen
      title="Party Details"
      width={980}
      onClose={() => void quit()}
      testId="t-party-details"
      className="t-x-party"
    >
      <TForm
        onAccept={accept}
        onQuit={() => onDone(undefined)}
        dirty={dirty}
        confirmAccept={false}
        className="t-x-form"
      >
        <div className="t-x-party-cols">
          <div className="t-x-party-col">
            <FormSection title="Dispatch Details">
              {text(
                'Delivery Note No(s)',
                dispatch.deliveryNoteNos,
                (v) => setD({ deliveryNoteNos: v }),
                't-pd-dn',
              )}
              {text(
                'Dispatch Doc No.',
                dispatch.dispatchDocNo,
                (v) => setD({ dispatchDocNo: v }),
                't-pd-docno',
              )}
              {text(
                'Dispatched through',
                dispatch.dispatchedThrough,
                (v) => setD({ dispatchedThrough: v }),
                't-pd-through',
              )}
              {text('Destination', dispatch.destination, (v) => setD({ destination: v }), 't-pd-dest')}
              {text(
                'Carrier Name/Agent',
                dispatch.carrierName,
                (v) => setD({ carrierName: v }),
                't-pd-carrier',
              )}
              {text(
                'Bill of Lading/LR-RR No.',
                dispatch.billOfLading,
                (v) => setD({ billOfLading: v }),
                't-pd-lr',
              )}
              {text(
                'Motor Vehicle No.',
                dispatch.vehicleNo,
                (v) => setD({ vehicleNo: v }),
                't-pd-vehicle',
                true,
              )}
            </FormSection>
            <FormSection title="Order Details">
              {text('Order No(s)', dispatch.orderNos, (v) => setD({ orderNos: v }), 't-pd-order')}
              {text(
                'Mode/Terms of Payment',
                dispatch.modeOfPayment,
                (v) => setD({ modeOfPayment: v }),
                't-pd-mode',
              )}
              {text(
                'Other References',
                dispatch.otherReferences,
                (v) => setD({ otherReferences: v }),
                't-pd-other',
              )}
              {text(
                'Terms of Delivery',
                dispatch.termsOfDelivery,
                (v) => setD({ termsOfDelivery: v }),
                't-pd-terms',
              )}
            </FormSection>
          </div>
          <div className="t-x-party-col">
            <FormSection title="Buyer (Bill to)">
              {ledgerName ? (
                <FieldRow label="Party A/c" labelWidth={LW}>
                  <span className="t-x-static">{ledgerName}</span>
                </FieldRow>
              ) : null}
              {text('Buyer', party.name, (v) => setP({ name: v }), 't-pd-buyer')}
              <MultiLineInput
                label="Address"
                labelWidth={LW}
                value={party.address ?? ''}
                onChange={(v) => setP({ address: v })}
                testId="t-pd-address"
              />
              <FieldRow label="State" labelWidth={LW}>
                <PopupSelect
                  label="State"
                  title="List of States"
                  value={party.state || null}
                  options={stateOptions}
                  allowFreeText
                  testId="t-pd-state"
                  onChange={(v) =>
                    setP({
                      state: v ?? '',
                      placeOfSupply:
                        !party.placeOfSupply || party.placeOfSupply === party.state
                          ? (v ?? '')
                          : party.placeOfSupply,
                    })
                  }
                />
              </FieldRow>
              <FieldRow label="Country" labelWidth={LW}>
                <PopupSelect
                  label="Country"
                  title="List of Countries"
                  value={party.country || null}
                  options={COUNTRY_OPTIONS}
                  allowFreeText
                  testId="t-pd-country"
                  onChange={(v) => setP({ country: v ?? '' })}
                />
              </FieldRow>
              <FieldRow label="GST Registration Type" labelWidth={LW}>
                <PopupSelect
                  label="GST Registration Type"
                  title="Registration Types"
                  value={party.gstRegistrationType ?? null}
                  options={REGISTRATION_OPTIONS}
                  testId="t-pd-regtype"
                  onChange={(v) =>
                    setP({ gstRegistrationType: (v as GstRegistrationType | null) ?? undefined })
                  }
                />
              </FieldRow>
              <TextInput
                label="GSTIN/UIN"
                labelWidth={LW}
                value={party.gstin ?? ''}
                uppercase
                maxLength={15}
                validate={validateGstin}
                testId="t-pd-gstin"
                onChange={(v) => {
                  const st = stateFromGstin(v);
                  setP({
                    gstin: v,
                    ...(st && !party.state ? { state: st, placeOfSupply: party.placeOfSupply || st } : {}),
                  });
                }}
              />
              <FieldRow label="Place of Supply" labelWidth={LW}>
                <PopupSelect
                  label="Place of Supply"
                  title="List of States"
                  value={party.placeOfSupply || null}
                  options={stateOptions}
                  allowFreeText
                  testId="t-pd-pos"
                  onChange={(v) => setP({ placeOfSupply: v ?? '' })}
                />
              </FieldRow>
            </FormSection>
            <FormSection title="Consignee (Ship to)">
              {text('Consignee', party.consigneeName, (v) => setP({ consigneeName: v }), 't-pd-cname')}
              <MultiLineInput
                label="Address"
                labelWidth={LW}
                value={party.consigneeAddress ?? ''}
                onChange={(v) => setP({ consigneeAddress: v })}
                testId="t-pd-caddress"
              />
              <FieldRow label="State" labelWidth={LW}>
                <PopupSelect
                  label="Consignee State"
                  title="List of States"
                  value={party.consigneeState || null}
                  options={stateOptions}
                  allowFreeText
                  testId="t-pd-cstate"
                  onChange={(v) => setP({ consigneeState: v ?? '' })}
                />
              </FieldRow>
              <TextInput
                label="GSTIN/UIN"
                labelWidth={LW}
                value={party.consigneeGstin ?? ''}
                uppercase
                maxLength={15}
                validate={validateGstin}
                testId="t-pd-cgstin"
                onChange={(v) => setP({ consigneeGstin: v })}
              />
            </FormSection>
          </div>
        </div>
        <SubBar
          items={[
            { keyLabel: 'Q', label: 'Quit', onClick: () => void quit() },
            { keyLabel: 'A', label: 'Accept', onClick: () => keyDispatcher.press('Ctrl+A') },
          ]}
        />
      </TForm>
    </SubScreen>
  );
}
