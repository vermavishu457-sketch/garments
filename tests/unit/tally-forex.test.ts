import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import {
  defaultRate,
  forexAdjustmentVoucher,
  forexEditText,
  formatForexLine,
  isExportParty,
  ledgerForexBalance,
  parseForexInput,
  pendingForexBills,
  rateKindFor,
  rateOn,
  settleForex,
  unrealisedForex,
  upsertRate,
  type ForexParseContext,
} from '@/lib/tally/engine/forex';
import { newId } from '@/lib/tally/ids';
import { buildTallyXml, parseTallyXml } from '@/lib/tally/tallyxml';
import { fmtTallyForex, parseTallyAmount, parseTallyForex } from '@/lib/tally/tallyxml/values';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { Currency, Ledger, LedgerEntry, TallyRecord, Voucher } from '@/lib/tally/types';

const USD: Currency = {
  symbol: '$',
  formalName: 'US Dollar',
  isoCode: 'USD',
  decimals: 2,
  rates: [
    { date: '2026-04-01', standard: 83, selling: 83.25, buying: 82.75 },
    { date: '2026-06-01', standard: 84 },
  ],
};

async function setup() {
  const store = new TallyStore();
  await store.open('test', { db: memoryDb() });
  const company = defaultCompany({ name: 'Forex Exports', fyStart: '2026-04-01', state: 'Maharashtra' });
  company.features.multiCurrency = true;
  company.features.billWise = true;
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const books0 = getBooks(store, companyId);
  const gid = (name: string) => books0.groupByName(name)!.id;
  const vt = (name: string) => [...books0.voucherTypes.values()].find((v) => v.data.name === name)!.id;
  const usd: TallyRecord<'currency'> = {
    id: newId(),
    companyId,
    kind: 'currency',
    deleted: false,
    updatedAt: '',
    data: USD,
  };
  store.put(usd);
  const ledger = (name: string, group: string, extra: Partial<Ledger> = {}) => {
    const rec: TallyRecord<'ledger'> = {
      id: newId(),
      companyId,
      kind: 'ledger',
      deleted: false,
      updatedAt: '',
      data: {
        name,
        groupId: gid(group),
        openingBalance: 0,
        billWise: false,
        inventoryAffected: false,
        costCentresApplicable: false,
        ...extra,
      },
    };
    store.put(rec);
    return rec.id;
  };
  const voucher = (type: string, date: string, entries: LedgerEntry[], extra: Partial<Voucher> = {}) => {
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: {
        voucherTypeId: vt(type),
        number: '1',
        date,
        mode: 'double-entry',
        ledgerEntries: entries,
        inventoryEntries: [],
        ...extra,
      },
    });
    return id;
  };
  const books = () => getBooks(store, companyId);
  return { store, companyId, usd: usd.id, ledger, voucher, books, vt };
}

const ctx = (ledgerCurrencyId: string | null = null, rate = 83.25): ForexParseContext => ({
  currencies: [{ id: 'usd', data: USD }],
  baseSymbol: '₹',
  baseFormal: 'INR',
  ledgerCurrencyId,
  defaultRate: () => rate,
});

describe('forex: parsing amounts typed the Tally way', () => {
  it('"$1,000@83.25" → $1,000 at ₹83.25 = ₹83,250', () => {
    expect(parseForexInput('$1,000@83.25', ctx())).toEqual({
      currencyId: 'usd',
      forex: 1000,
      rate: 83.25,
      amount: 83250,
    });
  });
  it('"1000$ @ 83.25", "USD 1000 @ ₹83.25/$" and the display form parse the same', () => {
    for (const t of ['1000$ @ 83.25', 'USD 1000 @ ₹83.25/$', '$ 1,000.00 @ ₹ 83.25/$ = ₹ 83,250.00']) {
      expect(parseForexInput(t, ctx())).toMatchObject({
        currencyId: 'usd',
        forex: 1000,
        rate: 83.25,
        amount: 83250,
      });
    }
  });
  it('a bare number on a forex ledger is in the ledger currency at the default rate', () => {
    expect(parseForexInput('500', ctx('usd', 82))).toEqual({
      currencyId: 'usd',
      forex: 500,
      rate: 82,
      amount: 41000,
    });
  });
  it('"₹ 41,000" on a forex ledger gives the forex amount at the rate (41,000 ÷ 82 = $500)', () => {
    expect(parseForexInput('₹ 41,000', ctx('usd', 82))).toEqual({
      currencyId: 'usd',
      forex: 500,
      rate: 82,
      amount: 41000,
    });
  });
  it('plain numbers on a base-currency ledger and unknown symbols are not forex', () => {
    expect(parseForexInput('1000', ctx())).toBeNull();
    expect(parseForexInput('£100', ctx())).toBeNull();
    expect(parseForexInput('1000@80', ctx())).toBeNull();
  });
  it('arithmetic works inside the forex amount ("$250*4 @ 80" = $1,000 = ₹80,000)', () => {
    expect(parseForexInput('$250*4 @ 80', ctx())).toMatchObject({ forex: 1000, amount: 80000 });
  });
  it('formats the Tally amount line and the edit text', () => {
    expect(formatForexLine({ amount: -1000, rate: 83.25 }, USD, '₹')).toBe(
      '$ 1,000.00 @ ₹ 83.25/$ = ₹ 83,250.00',
    );
    expect(forexEditText({ amount: 1000, rate: 83.25 }, USD)).toBe('$ 1,000.00 @ 83.25');
  });
});

describe('forex: rates of exchange', () => {
  it('the latest row on/before the date applies; selling/buying fall back to standard', () => {
    expect(rateOn(USD, '2026-05-10', 'selling')).toBe(83.25);
    expect(rateOn(USD, '2026-05-10', 'buying')).toBe(82.75);
    expect(rateOn(USD, '2026-06-15', 'standard')).toBe(84);
    // 1-Jun row has only a standard rate; the selling rate of 1-Apr is still the latest selling rate.
    expect(rateOn(USD, '2026-06-15', 'selling')).toBe(83.25);
    expect(rateOn(USD, '2026-03-31', 'standard')).toBeNull();
  });
  it('rate kind by voucher type: selling for Sales, buying for Purchase / Receipt, standard otherwise', () => {
    expect(rateKindFor('Sales')).toBe('selling');
    expect(rateKindFor('Purchase')).toBe('buying');
    expect(rateKindFor('Receipt')).toBe('buying');
    expect(rateKindFor('Payment')).toBe('standard');
    expect(rateKindFor('Journal')).toBe('standard');
  });
  it('upsertRate replaces a date and drops emptied rows', () => {
    const r = upsertRate(USD.rates, '2026-06-01', { standard: 0 });
    expect(r).toEqual([{ date: '2026-04-01', standard: 83, selling: 83.25, buying: 82.75 }]);
    expect(upsertRate(r, '2026-05-01', { selling: 85 })).toHaveLength(2);
  });
});

describe('forex: bills, realised and unrealised gain/loss', () => {
  async function exportInvoice() {
    const env = await setup();
    const party = env.ledger('Acme Inc', 'Sundry Debtors', {
      currencyId: env.usd,
      billWise: true,
      country: 'United States',
      gstRegistrationType: 'overseas',
    });
    const sales = env.ledger('Export Sales', 'Sales Accounts');
    const bank = env.ledger('HDFC Bank', 'Bank Accounts');
    // Export invoice INV-1: $1,000 @ ₹80 = ₹80,000.
    env.voucher('Sales', '2026-04-10', [
      {
        id: 'p',
        ledgerId: party,
        amount: 80000,
        forex: { currencyId: env.usd, amount: 1000, rate: 80 },
        billAllocations: [
          {
            type: 'new',
            name: 'INV-1',
            amount: 80000,
            forex: { currencyId: env.usd, amount: 1000, rate: 80 },
          },
        ],
      },
      { id: 's', ledgerId: sales, amount: -80000 },
    ]);
    return { ...env, party, sales, bank };
  }

  it('pending forex bill: $1,000 at book value ₹80,000 (rate 80)', async () => {
    const { books, party } = await exportInvoice();
    const b = books();
    expect(isExportParty(b, party)).toBe(true);
    expect(pendingForexBills(b, party, '2026-04-30')).toEqual([
      expect.objectContaining({ name: 'INV-1', forex: 1000, rupees: 80000, rate: 80 }),
    ]);
    expect(ledgerForexBalance(b, party, '2026-04-30')).toEqual({
      currencyId: expect.any(String),
      forex: 1000,
      rupees: 80000,
    });
  });

  it('realised gain on a part payment: $400 received @ 82 against a bill @ 80 → party ₹32,000, gain ₹800 Cr', async () => {
    const { books, party, usd } = await exportInvoice();
    const s = settleForex(books(), {
      ledgerId: party,
      currencyId: usd,
      rate: 82,
      date: '2026-05-05',
      allocations: [{ type: 'agst', name: 'INV-1', forex: -400 }],
    });
    // $400 × 82 = ₹32,800 at the voucher rate; $400 × 80 = ₹32,000 at the bill's book rate.
    expect(s.atVoucherRate).toBe(-32800);
    expect(s.rupees).toBe(-32000);
    expect(s.gain).toBe(-800);
    expect(s.allocations[0]).toMatchObject({ type: 'agst', name: 'INV-1', amount: -32000 });
  });

  it('settling the rest at another rate takes the remaining book value exactly ($600 @ 79 → ₹48,000, loss ₹600)', async () => {
    const env = await exportInvoice();
    const { party, usd, bank } = env;
    const s1 = settleForex(env.books(), {
      ledgerId: party,
      currencyId: usd,
      rate: 82,
      date: '2026-05-05',
      allocations: [{ type: 'agst', name: 'INV-1', forex: -400 }],
    });
    env.voucher('Receipt', '2026-05-05', [
      {
        id: 'p',
        ledgerId: party,
        amount: s1.rupees,
        forex: { currencyId: usd, amount: -400, rate: 82 },
        billAllocations: s1.allocations,
      },
      { id: 'b', ledgerId: bank, amount: 32800 },
      {
        id: 'g',
        ledgerId: env.ledger('Forex Gain/Loss', 'Indirect Incomes'),
        amount: s1.gain,
        isForexGain: true,
      },
    ]);
    const b = env.books();
    expect(pendingForexBills(b, party, '2026-05-31')).toEqual([
      expect.objectContaining({ name: 'INV-1', forex: 600, rupees: 48000, rate: 80 }),
    ]);
    const s2 = settleForex(b, {
      ledgerId: party,
      currencyId: usd,
      rate: 79,
      date: '2026-05-20',
      allocations: [{ type: 'agst', name: 'INV-1', forex: -600 }],
    });
    // $600 × 79 = ₹47,400 received; the bill's book value ₹48,000 is cleared → loss ₹600 Dr.
    expect(s2.rupees).toBe(-48000);
    expect(s2.atVoucherRate).toBe(-47400);
    expect(s2.gain).toBe(600);
  });

  it('unrealised gain: $1,000 debtor booked @ 80 revalued at the 1-Jun standard rate 84 → ₹4,000 gain', async () => {
    const env = await exportInvoice();
    const b = env.books();
    const rows = unrealisedForex(b, '2026-06-30');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      forex: 1000,
      bookValue: 80000,
      rate: 84,
      revalued: 84000,
      difference: 4000,
    });
    expect(rows[0]!.bills).toEqual([
      expect.objectContaining({
        name: 'INV-1',
        forex: 1000,
        bookValue: 80000,
        revalued: 84000,
        difference: 4000,
      }),
    ]);
    const gainId = env.ledger('Forex Gain/Loss', 'Indirect Incomes');
    const jv = forexAdjustmentVoucher(rows, {
      date: '2026-06-30',
      voucherTypeId: env.vt('Journal'),
      gainLedgerId: gainId,
      number: '1',
    })!;
    expect(jv.ledgerEntries.map((e) => [e.ledgerId, e.amount])).toEqual([
      [env.party, 4000],
      [gainId, -4000],
    ]);
    expect(jv.ledgerEntries[0]!.billAllocations).toEqual([
      expect.objectContaining({ type: 'agst', name: 'INV-1', amount: 4000 }),
    ]);
    // After the journal the debtor's book value equals its revalued amount: nothing left to adjust.
    env.voucher('Journal', '2026-06-30', jv.ledgerEntries);
    const after = unrealisedForex(env.books(), '2026-06-30');
    expect(after[0]).toMatchObject({ bookValue: 84000, difference: 0 });
    expect(pendingForexBills(env.books(), env.party, '2026-06-30')[0]).toMatchObject({
      forex: 1000,
      rupees: 84000,
      rate: 84,
    });
  });

  it('default rate comes from Rates of Exchange by voucher kind', async () => {
    const env = await setup();
    const b = env.books();
    expect(defaultRate(b, env.usd, '2026-04-15', 'Sales')).toBe(83.25);
    expect(defaultRate(b, env.usd, '2026-04-15', 'Receipt')).toBe(82.75);
    expect(defaultRate(b, env.usd, '2026-04-15', 'Journal')).toBe(83);
  });
});

/* ------------------------------------------------------------ Tally XML --- */

const FOREX_XML = `<ENVELOPE>
 <HEADER>
  <TALLYREQUEST>Import Data</TALLYREQUEST>
 </HEADER>
 <BODY>
  <IMPORTDATA>
   <REQUESTDESC>
    <REPORTNAME>All Masters</REPORTNAME>
    <STATICVARIABLES>
     <SVCURRENTCOMPANY>Forex Exports</SVCURRENTCOMPANY>
    </STATICVARIABLES>
   </REQUESTDESC>
   <REQUESTDATA>
    <TALLYMESSAGE xmlns:UDF="TallyUDF">
     <CURRENCY NAME="$" RESERVEDNAME="">
      <MAILINGNAME>US Dollar</MAILINGNAME>
      <ORIGINALNAME>$</ORIGINALNAME>
      <DECIMALSYMBOL>Cent</DECIMALSYMBOL>
      <ISSUFFIX>No</ISSUFFIX>
      <DECIMALPLACES> 2</DECIMALPLACES>
     </CURRENCY>
    </TALLYMESSAGE>
    <TALLYMESSAGE xmlns:UDF="TallyUDF">
     <LEDGER NAME="Acme Inc" RESERVEDNAME="">
      <PARENT>Sundry Debtors</PARENT>
      <CURRENCYNAME>$</CURRENCYNAME>
      <ISBILLWISEON>Yes</ISBILLWISEON>
      <OPENINGBALANCE>0.00</OPENINGBALANCE>
     </LEDGER>
    </TALLYMESSAGE>
    <TALLYMESSAGE xmlns:UDF="TallyUDF">
     <LEDGER NAME="Export Sales" RESERVEDNAME="">
      <PARENT>Sales Accounts</PARENT>
      <CURRENCYNAME>&#8377;</CURRENCYNAME>
      <OPENINGBALANCE>0.00</OPENINGBALANCE>
     </LEDGER>
    </TALLYMESSAGE>
    <TALLYMESSAGE xmlns:UDF="TallyUDF">
     <VOUCHER REMOTEID="fx-1" VCHTYPE="Sales" ACTION="Create">
      <DATE>20260410</DATE>
      <GUID>fx-1</GUID>
      <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
      <VOUCHERNUMBER>EXP-1</VOUCHERNUMBER>
      <PARTYLEDGERNAME>Acme Inc</PARTYLEDGERNAME>
      <ALLLEDGERENTRIES.LIST>
       <LEDGERNAME>Acme Inc</LEDGERNAME>
       <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
       <ISPARTYLEDGER>Yes</ISPARTYLEDGER>
       <AMOUNT>-$1000.00 @ &#8377; 80.00/$ = -&#8377; 80000.00</AMOUNT>
       <BILLALLOCATIONS.LIST>
        <NAME>EXP-1</NAME>
        <BILLTYPE>New Ref</BILLTYPE>
        <AMOUNT>-$1000.00 @ &#8377; 80.00/$ = -&#8377; 80000.00</AMOUNT>
       </BILLALLOCATIONS.LIST>
      </ALLLEDGERENTRIES.LIST>
      <ALLLEDGERENTRIES.LIST>
       <LEDGERNAME>Export Sales</LEDGERNAME>
       <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
       <AMOUNT>80000.00</AMOUNT>
      </ALLLEDGERENTRIES.LIST>
     </VOUCHER>
    </TALLYMESSAGE>
   </REQUESTDATA>
  </IMPORTDATA>
 </BODY>
</ENVELOPE>
`;

describe('forex: Tally XML amounts', () => {
  it('parses "-$1000.00 @ ₹ 83.25/$ = -₹ 83250.00" and formats it back', () => {
    expect(parseTallyForex('-$1000.00 @ ₹ 83.25/$ = -₹ 83250.00')).toEqual({
      symbol: '$',
      forex: -1000,
      rate: 83.25,
    });
    expect(parseTallyForex('USD 250.50 @ 82/USD = 20541.00')).toEqual({
      symbol: 'USD',
      forex: 250.5,
      rate: 82,
    });
    expect(parseTallyForex('-1180.00')).toBeNull();
    expect(fmtTallyForex({ symbol: '$', forex: -1000, rate: 83.25 }, -83250)).toBe(
      '-$1000.00 @ ₹ 83.25/$ = -₹ 83250.00',
    );
    // The rupee part still parses as the plain amount.
    expect(parseTallyAmount('-$1000.00 @ ₹ 83.25/$ = -₹ 83250.00')).toBe(-83250);
  });

  it('imports forex vouchers (entry + bill forex, ledger currency) and writes them back unchanged / altered', async () => {
    const store = new TallyStore();
    await store.open(`fx-${Math.random()}`, { db: memoryDb() });
    const res = parseTallyXml(FOREX_XML, { books: null, fileName: 'forex.xml' });
    store.putMany(res.records);
    const companyId = res.records.find((r) => r.kind === 'company')!.id;
    const books = getBooks(store, companyId);
    const usd = [...books.currencies.values()][0]!;
    expect(usd.data).toMatchObject({ symbol: '$', formalName: 'US Dollar', decimalWord: 'Cent' });
    const acme = books.ledgerByName('Acme Inc')!;
    expect(acme.data.currencyId).toBe(usd.id);
    expect(books.ledgerByName('Export Sales')!.data.currencyId).toBeUndefined();
    const v = books.vouchers[0]!;
    const party = v.data.ledgerEntries.find((e) => e.ledgerId === acme.id)!;
    expect(party).toMatchObject({
      amount: 80000,
      forex: { currencyId: usd.id, amount: 1000, rate: 80 },
      billAllocations: [
        { type: 'new', name: 'EXP-1', amount: 80000, forex: { currencyId: usd.id, amount: 1000, rate: 80 } },
      ],
    });
    expect(pendingForexBills(books, acme.id, '2026-04-30')[0]).toMatchObject({ forex: 1000, rupees: 80000 });

    // Untouched → the voucher is written back byte for byte.
    const same = buildTallyXml(books, { scope: 'vouchers' }).text;
    expect(same).toContain('<AMOUNT>-$1000.00 @ &#8377; 80.00/$ = -&#8377; 80000.00</AMOUNT>');

    // Altered rate (82) → AMOUNT rewritten in Tally's forex form.
    const altered: Voucher = {
      ...v.data,
      ledgerEntries: v.data.ledgerEntries.map((e) =>
        e.ledgerId === acme.id
          ? {
              ...e,
              amount: 82000,
              forex: { currencyId: usd.id, amount: 1000, rate: 82 },
              billAllocations: [
                {
                  type: 'new',
                  name: 'EXP-1',
                  amount: 82000,
                  forex: { currencyId: usd.id, amount: 1000, rate: 82 },
                },
              ],
            }
          : { ...e, amount: -82000 },
      ),
    };
    store.put({ ...v, data: altered });
    const out = buildTallyXml(getBooks(store, companyId), { scope: 'all' }).text;
    expect(out).toContain('-$1000.00 @ ₹ 82.00/$ = -₹ 82000.00');
    // …and it imports again with the same forex.
    const again = parseTallyXml(out, { books: null, fileName: 'again.xml' });
    const v2 = again.records.find((r) => r.kind === 'voucher')!.data as Voucher;
    expect(v2.ledgerEntries.find((e) => e.amount === 82000)?.forex).toMatchObject({ amount: 1000, rate: 82 });
  });
});
