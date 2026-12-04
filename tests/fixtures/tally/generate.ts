/**
 * Builds a large, realistic TallyPrime day-book export (masters + N vouchers) for
 * performance tests: item sales invoices with GST and bill-wise details, receipts
 * with bank allocations, and journals.
 */
export function bigTallyFile(vouchers: number): {
  text: string;
  sales: number;
  receipts: number;
  journals: number;
} {
  const nl = '\r\n';
  const out: string[] = [];
  const msg = (body: string) =>
    out.push(`    <TALLYMESSAGE xmlns:UDF="TallyUDF">${nl}${body}${nl}    </TALLYMESSAGE>`);
  const ledger = (name: string, parent: string, extra = '') =>
    msg(
      [
        `     <LEDGER NAME="${name}" RESERVEDNAME="">`,
        `      <PARENT>${parent}</PARENT>`,
        extra,
        `      <LANGUAGENAME.LIST>`,
        `       <NAME.LIST TYPE="String">`,
        `        <NAME>${name}</NAME>`,
        `       </NAME.LIST>`,
        `       <LANGUAGEID> 1033</LANGUAGEID>`,
        `      </LANGUAGENAME.LIST>`,
        `     </LEDGER>`,
      ]
        .filter(Boolean)
        .join(nl),
    );
  ledger('Sales', 'Sales Accounts', '      <AFFECTSSTOCK>Yes</AFFECTSSTOCK>');
  ledger(
    'Output CGST',
    'Duties &amp; Taxes',
    '      <TAXTYPE>GST</TAXTYPE>' + nl + '      <GSTDUTYHEAD>Central Tax</GSTDUTYHEAD>',
  );
  ledger(
    'Output SGST',
    'Duties &amp; Taxes',
    '      <TAXTYPE>GST</TAXTYPE>' + nl + '      <GSTDUTYHEAD>State Tax</GSTDUTYHEAD>',
  );
  ledger('ICICI Bank', 'Bank Accounts', '      <OPENINGBALANCE>-100000.00</OPENINGBALANCE>');
  ledger('Capital', 'Capital Account', '      <OPENINGBALANCE>100000.00</OPENINGBALANCE>');
  ledger('Salary', 'Indirect Expenses');
  for (let p = 0; p < 50; p++)
    ledger(`Customer ${p + 1}`, 'Sundry Debtors', '      <ISBILLWISEON>Yes</ISBILLWISEON>');
  msg(
    [
      `     <UNIT NAME="Nos" RESERVEDNAME="">`,
      `      <NAME>Nos</NAME>`,
      `      <ISSIMPLEUNIT>Yes</ISSIMPLEUNIT>`,
      `      <DECIMALPLACES> 0</DECIMALPLACES>`,
      `     </UNIT>`,
    ].join(nl),
  );
  msg(
    [
      `     <STOCKITEM NAME="Shirt" RESERVEDNAME="">`,
      `      <PARENT>&#4; Primary</PARENT>`,
      `      <BASEUNITS>Nos</BASEUNITS>`,
      `      <OPENINGBALANCE> 1000000 Nos</OPENINGBALANCE>`,
      `      <OPENINGVALUE>0.00</OPENINGVALUE>`,
      `     </STOCKITEM>`,
    ].join(nl),
  );
  let sales = 0;
  let receipts = 0;
  let journals = 0;
  for (let i = 0; i < vouchers; i++) {
    const day = 1 + (i % 28);
    const month = 4 + (Math.floor(i / 28) % 9);
    const date = `2026${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
    const party = `Customer ${(i % 50) + 1}`;
    const guid = `c0ffee00-0000-0000-0000-000000000000-${String(i).padStart(8, '0')}`;
    const kind = i % 3;
    if (kind === 0) {
      sales++;
      const qty = 1 + (i % 9);
      const amt = qty * 500;
      const tax = (amt * 2.5) / 100;
      msg(
        [
          `     <VOUCHER REMOTEID="${guid}" VCHKEY="${guid}:00000008" VCHTYPE="Sales" ACTION="Create" OBJVIEW="Invoice Voucher View">`,
          `      <OLDAUDITENTRYIDS.LIST TYPE="Number">`,
          `       <OLDAUDITENTRYIDS>-1</OLDAUDITENTRYIDS>`,
          `      </OLDAUDITENTRYIDS.LIST>`,
          `      <DATE>${date}</DATE>`,
          `      <GUID>${guid}</GUID>`,
          `      <STATENAME>Maharashtra</STATENAME>`,
          `      <NARRATION>Invoice ${sales} to ${party}</NARRATION>`,
          `      <PARTYNAME>${party}</PARTYNAME>`,
          `      <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>`,
          `      <PARTYLEDGERNAME>${party}</PARTYLEDGERNAME>`,
          `      <VOUCHERNUMBER>${sales}</VOUCHERNUMBER>`,
          `      <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>`,
          `      <VCHENTRYMODE>Item Invoice</VCHENTRYMODE>`,
          `      <ISINVOICE>Yes</ISINVOICE>`,
          `      <ALLINVENTORYENTRIES.LIST>`,
          `       <STOCKITEMNAME>Shirt</STOCKITEMNAME>`,
          `       <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
          `       <RATE>500.00/Nos</RATE>`,
          `       <AMOUNT>${amt.toFixed(2)}</AMOUNT>`,
          `       <ACTUALQTY> ${qty} Nos</ACTUALQTY>`,
          `       <BILLEDQTY> ${qty} Nos</BILLEDQTY>`,
          `       <BATCHALLOCATIONS.LIST>`,
          `        <GODOWNNAME>Main Location</GODOWNNAME>`,
          `        <BATCHNAME>Primary Batch</BATCHNAME>`,
          `        <AMOUNT>${amt.toFixed(2)}</AMOUNT>`,
          `        <ACTUALQTY> ${qty} Nos</ACTUALQTY>`,
          `        <BILLEDQTY> ${qty} Nos</BILLEDQTY>`,
          `       </BATCHALLOCATIONS.LIST>`,
          `       <ACCOUNTINGALLOCATIONS.LIST>`,
          `        <LEDGERNAME>Sales</LEDGERNAME>`,
          `        <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
          `        <AMOUNT>${amt.toFixed(2)}</AMOUNT>`,
          `       </ACCOUNTINGALLOCATIONS.LIST>`,
          `      </ALLINVENTORYENTRIES.LIST>`,
          `      <LEDGERENTRIES.LIST>`,
          `       <LEDGERNAME>${party}</LEDGERNAME>`,
          `       <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>`,
          `       <ISPARTYLEDGER>Yes</ISPARTYLEDGER>`,
          `       <AMOUNT>-${(amt + 2 * tax).toFixed(2)}</AMOUNT>`,
          `       <BILLALLOCATIONS.LIST>`,
          `        <NAME>${sales}</NAME>`,
          `        <BILLTYPE>New Ref</BILLTYPE>`,
          `        <AMOUNT>-${(amt + 2 * tax).toFixed(2)}</AMOUNT>`,
          `       </BILLALLOCATIONS.LIST>`,
          `      </LEDGERENTRIES.LIST>`,
          `      <LEDGERENTRIES.LIST>`,
          `       <LEDGERNAME>Output CGST</LEDGERNAME>`,
          `       <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
          `       <AMOUNT>${tax.toFixed(2)}</AMOUNT>`,
          `      </LEDGERENTRIES.LIST>`,
          `      <LEDGERENTRIES.LIST>`,
          `       <LEDGERNAME>Output SGST</LEDGERNAME>`,
          `       <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
          `       <AMOUNT>${tax.toFixed(2)}</AMOUNT>`,
          `      </LEDGERENTRIES.LIST>`,
          `     </VOUCHER>`,
        ].join(nl),
      );
    } else if (kind === 1) {
      receipts++;
      msg(
        [
          `     <VOUCHER REMOTEID="${guid}" VCHTYPE="Receipt" ACTION="Create" OBJVIEW="Accounting Voucher View">`,
          `      <DATE>${date}</DATE>`,
          `      <GUID>${guid}</GUID>`,
          `      <VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME>`,
          `      <PARTYLEDGERNAME>${party}</PARTYLEDGERNAME>`,
          `      <VOUCHERNUMBER>${receipts}</VOUCHERNUMBER>`,
          `      <ALLLEDGERENTRIES.LIST>`,
          `       <LEDGERNAME>${party}</LEDGERNAME>`,
          `       <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
          `       <AMOUNT>100.00</AMOUNT>`,
          `       <BILLALLOCATIONS.LIST>`,
          `        <NAME>On Account</NAME>`,
          `        <BILLTYPE>On Account</BILLTYPE>`,
          `        <AMOUNT>100.00</AMOUNT>`,
          `       </BILLALLOCATIONS.LIST>`,
          `      </ALLLEDGERENTRIES.LIST>`,
          `      <ALLLEDGERENTRIES.LIST>`,
          `       <LEDGERNAME>ICICI Bank</LEDGERNAME>`,
          `       <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>`,
          `       <AMOUNT>-100.00</AMOUNT>`,
          `       <BANKALLOCATIONS.LIST>`,
          `        <TRANSACTIONTYPE>Cheque</TRANSACTIONTYPE>`,
          `        <INSTRUMENTNUMBER>${100000 + i}</INSTRUMENTNUMBER>`,
          `        <AMOUNT>-100.00</AMOUNT>`,
          `       </BANKALLOCATIONS.LIST>`,
          `      </ALLLEDGERENTRIES.LIST>`,
          `     </VOUCHER>`,
        ].join(nl),
      );
    } else {
      journals++;
      msg(
        [
          `     <VOUCHER REMOTEID="${guid}" VCHTYPE="Journal" ACTION="Create" OBJVIEW="Accounting Voucher View">`,
          `      <DATE>${date}</DATE>`,
          `      <GUID>${guid}</GUID>`,
          `      <NARRATION>Salary accrual &amp; adjustments</NARRATION>`,
          `      <VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>`,
          `      <VOUCHERNUMBER>${journals}</VOUCHERNUMBER>`,
          `      <ALLLEDGERENTRIES.LIST>`,
          `       <LEDGERNAME>Salary</LEDGERNAME>`,
          `       <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>`,
          `       <AMOUNT>-50.00</AMOUNT>`,
          `      </ALLLEDGERENTRIES.LIST>`,
          `      <ALLLEDGERENTRIES.LIST>`,
          `       <LEDGERNAME>ICICI Bank</LEDGERNAME>`,
          `       <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>`,
          `       <AMOUNT>50.00</AMOUNT>`,
          `      </ALLLEDGERENTRIES.LIST>`,
          `     </VOUCHER>`,
        ].join(nl),
      );
    }
  }
  const head = [
    '<ENVELOPE>',
    ' <HEADER>',
    '  <TALLYREQUEST>Import Data</TALLYREQUEST>',
    ' </HEADER>',
    ' <BODY>',
    '  <IMPORTDATA>',
    '   <REQUESTDESC>',
    '    <REPORTNAME>Vouchers</REPORTNAME>',
    '    <STATICVARIABLES>',
    '     <SVCURRENTCOMPANY>Big Garments</SVCURRENTCOMPANY>',
    '    </STATICVARIABLES>',
    '   </REQUESTDESC>',
    '   <REQUESTDATA>',
  ].join(nl);
  const tail = ['   </REQUESTDATA>', '  </IMPORTDATA>', ' </BODY>', '</ENVELOPE>', ''].join(nl);
  return { text: `${head}${nl}${out.join(nl)}${nl}${tail}`, sales, receipts, journals };
}
