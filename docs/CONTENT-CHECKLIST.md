# Content checklist: confirm or replace before launch

The site ships with **default page content** (in `content/pages/*.ts`, English and Hindi) so that every page
looks complete on day one. That copy was written without knowing your factory. It is deliberately neutral, but
some sentences still describe how **you** work. A sentence that is not true for your business must be edited or
removed before the site goes live.

**How to use this list**

1. Go through it page by page with the business owner. Tick a box only when the statement is true as written,
   or after you have edited it.
2. Edit pages in **Admin → Pages → (page) → Edit**, in **both languages** (the Hindi version carries the same
   statements). Publishing a page replaces the built-in default.
3. Values marked **Settings** are not typed into pages. Change them in **Admin → Settings** and every page,
   invoice and schema tag follows.
4. Anything marked **Hidden until real** shows nothing on the live site until you add real data. Leave it
   hidden rather than filling it with invented content.

**Never publish:** invented statistics, client names or logos, testimonials, certifications you do not hold,
or prices you will not honour.

---

## 0. Site-wide (affects every page)

| Check                                                                                                  | Where                                                                                                                         |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| [ ] Brand name, legal name, city, state (fills `{brand}`, `{city}`, `{state}` everywhere)              | Settings → Brand                                                                                                              |
| [ ] Phone, WhatsApp, e-mail (fills `{phone}`, `{email}`), address, pincode, working hours (en + hi)    | Settings → Contact                                                                                                            |
| [ ] Google Maps embed URL and, if you want exact pins, latitude / longitude                            | Settings → Contact                                                                                                            |
| [ ] GSTIN, PAN, CIN, Udyam number                                                                      | Settings → Legal                                                                                                              |
| [ ] Factory stats (years, capacity, machines, team, states, pieces delivered): **real numbers only**   | Settings → Factory stats (**Hidden until real**; sample figures are shown and labelled only while Brand settings are unsaved) |
| [ ] Certifications: only certificates you hold today, with certificate numbers                         | Settings → Legal → Certifications (**Hidden until real**)                                                                     |
| [ ] Client logos and testimonials: real, with written permission                                       | Admin → Content (**Hidden until real**)                                                                                       |
| [ ] Every image whose caption says "placeholder image" replaced with your own photo and real alt text  | Admin → Pages / Media                                                                                                         |
| [ ] MOQ and lead time per category and product (shown in the MOQ tables on several pages)              | Admin → Catalog                                                                                                               |
| [ ] Advance %, quotation validity, sample charge, return window, COD on/off + limits, shipping charges | Settings → Commerce / Shipping                                                                                                |
| [ ] Customization charges and minimum quantity for customization                                       | Settings → Customization                                                                                                      |
| [ ] Social links, IndiaMART / TradeIndia / Google Business profile URLs                                | Settings → Social                                                                                                             |

The words "in our own factory / unit", "manufacturer, not a trader" and "factory-direct" appear on most pages.

- [ ] Confirm that cutting, stitching, finishing and packing are done in a unit you own or operate. If any
      stage is job work (commonly printing, embroidery, dyeing or washing), reword the sentences that imply it
      is in-house (see Home, About, Factory).

---

## 1. Home (`/`)

- [ ] Hero: "cut and stitched in our own factory and delivered across India". Both parts true?
- [ ] Hero points: "Factory-direct pricing", "Custom & private label", "GST invoice on every order",
      "All-India delivery".
- [ ] Product list in the hero, marquee and SEO description (t-shirts, hoodies, jackets, track suits, track
      pants, lowers, shorts, capris, pant-shirt, sweatshirts, uniforms): remove anything you do not make.
- [ ] Process section: "Every order follows the same seven steps inside our unit" and each step text
      (fabric checked before cutting, patterns and size set from a tech pack, marker cutting, printing /
      embroidery / labels added, measurement + stitching + finish check, pressing and packing by ratio,
      dispatch with GST invoice and tracking).
- [ ] "Why buy from us": no trader margin; MOQ shown per product and price drops with quantity; logo, labels,
      hang tags and packaging offered; **"Checks at fabric, in-line and final stage"**; **"A lead time is
      committed on every quotation and tracked in your account"**; courier and transport with tracking; tax
      invoice with HSN codes on every order.
- [ ] Private label bullets: logo printing, logo embroidery, woven neck labels, hang tags, custom packaging,
      size and wash-care labels. Remove any you do not offer.
- [ ] Bulk order steps: quotation includes price per piece, GST, shipping, lead time and payment terms;
      advance payable by UPI, card or bank transfer; production visible in the buyer's account.
- [ ] Fabrics: the **GSM ranges** (jersey 160–220, polyfleece 280–340, terry 220–300, dri-fit 130–180) are
      typical trade ranges. Replace them with the weights you really stock. "Combed and bio-washed" only if true.
- [ ] Quality checks named as things you do: **GSM check, shrinkage wash test, colour-fastness rub and wash
      test, final inspection**. Keep only the tests you actually run.
- [ ] "Ask for swatches with your sample": do you send swatches?
- [ ] "Trusted by" logos and "What our buyers say": **Hidden until real**.
- [ ] Featured products: demo products are replaced by your own catalog.

## 2. About (`/about`)

- [ ] Hero: "{brand} is a garment manufacturing unit in {city}" and the product list.
- [ ] Hero: "sell selected styles directly to customers". Remove if you will not sell retail on day one.
- [ ] "We are a manufacturer, not a trading company. Orders are cut, stitched, finished and packed in our own
      unit in {city}."
- [ ] "Both come off the same production floor and both are billed with a GST invoice."
- [ ] Buyer types listed (retailers and wholesalers, brands, schools, companies and event organisers,
      resellers, individual customers): remove any segment you do not serve.
- [ ] "A written quotation first": price, GST, shipping, lead time and payment terms confirmed in writing
      before production.
- [ ] "Your approval before bulk": approvals taken; **"Samples are available on request"**.
- [ ] "Checks before packing": measurements, stitching and finish.
- [ ] "Clear paperwork": HSN codes on every invoice; tracking details at dispatch.
- [ ] "Direct contact with the factory": buyers talk to **your own team**, not an agent.
- [ ] "Delivery across India": courier and transport.
- [ ] Closing banner: **"You are welcome to visit the unit before you order."** Are visits allowed?
- [ ] Stats, certifications, client logos, testimonials: **Hidden until real**.
- [ ] Not on the page, worth adding: founding year, founder / management names, your own story and photos.

## 3. Our factory (`/factory`)

- [ ] Hero: "You are welcome to visit before you place a bulk order."
- [ ] **Gallery: all six photos are placeholders.** Captions name six sections (fabric store, cutting,
      stitching lines, printing and embroidery, checking and finishing, packing and dispatch). Upload real
      photos of **your** unit and delete any section you do not have.
- [ ] **Video: Hidden until real.** Add a walkthrough video (file or YouTube link), a poster image, a
      transcript and, ideally, English and Hindi caption files.
- [ ] Section descriptions, each a statement about your process:
  - [ ] Fabric store: fabric "checked against the order for GSM and shade, and stored by lot".
  - [ ] Cutting: fabric "relaxed, layered and cut to the marker".
  - [ ] Stitching: "checks along the line".
  - [ ] Printing and embroidery: worded so it does not claim to be in-house. Say so if it is, or name your
        arrangement.
  - [ ] Finishing: threads trimmed, pressed, measured, checked.
  - [ ] Packing: by size and colour ratio; cartons marked.
- [ ] "Checked at three stages": fabric (GSM and shade), in-line (stitching and measurements), final
      (measurements and finish), packing (ratio).
- [ ] Not on the page on purpose: **machine names, machine counts, floor area, capacity**. Add your real
      figures; buyers look for them.
- [ ] Certifications: read **only** from Settings → Legal. **Hidden until real.**
- [ ] Map intro: "Buyers are welcome to visit during working hours. Please call or WhatsApp before you come."

## 4. Private label / OEM (`/private-label`)

- [ ] Hero: you produce under the buyer's label with their choice of fabric, fit, logo, labels, tags and packaging.
- [ ] Eight customization options. Tick only what you offer: logo printing; logo embroidery ("one-time
      digitising step"); woven neck labels; hang tags; custom packaging (polybags, stickers, carton marking);
      size / fibre / wash-care labels; **fabric sourced to the buyer's specification**; **custom patterns from
      a tech pack or reference sample**.
- [ ] Process steps: quotation lists setup charges and the minimum quantity for the customization; **a mock-up
      is sent for approval**; **a physical sample can be made before bulk**; production is scheduled after the
      advance; goods are checked before packing; dispatched with the buyer's labels and tags.
- [ ] MOQ table: live from the catalog. Check the categories, MOQ and lead times shown.
- [ ] "Customization has its own minimum per design". Set the real figure in Settings → Customization
      (`min_qty`); the page intentionally shows no number.
- [ ] Footnote: setup charges (print screens, embroidery digitising, label and tag minimums) are quoted separately.
- [ ] Artwork approval: accepted file types (AI, EPS, PDF, SVG, high-resolution image); written approval
      before bulk; "changes after approval can affect cost and delivery date".
- [ ] **Designs and ownership: a business / legal decision.** Confirm each line or rewrite it:
  - [ ] "Artwork you supply remains your property … used only to produce your order."
  - [ ] **"Garments carrying your branding are not sold to other buyers."**
  - [ ] Pattern ownership, exclusivity of a style or colour, and confidentiality are "agreed on the quotation".
        Decide your standard position (for example: who owns a pattern you develop).
  - [ ] The buyer confirms the right to use their artwork.
- [ ] FAQ answers: sample before bulk is possible and sample charges are on the quotation; setup charges
      exist; you can develop a completely new style from a tech pack.

## 5. Uniforms (`/uniforms`)

- [ ] Hero: garments offered as uniforms (t-shirts, track suits, shirts and trousers, sweatshirts, jackets).
- [ ] The "View uniform products" button points to the `uniforms` category. Keep that category active or
      change the link.
- [ ] Schools tab: you make daily uniforms, house t-shirts, sports kits, track suits and winter wear;
      **a size set can be sent for trials**; **a sample is made in the school's fabric, colour and logo**;
      repeat orders can be matched to an earlier order number.
- [ ] Companies tab: polo and round-neck t-shirts, hoodies, jackets with logo; mock-up before production;
      invoice in the company's name with GSTIN.
- [ ] Teams and events tab: dri-fit and cotton options; **names and numbers printing**; you will say plainly
      when a date cannot be met.
- [ ] "Consistent colour: shade is checked against the approved sample before cutting."
- [ ] "A full size range": check the sizes listed on your products.
- [ ] "Repeat orders", "Prices by quantity … GST shown separately", "Cartons are packed size-wise".
- [ ] MOQ and lead-time table: live from the catalog.
- [ ] FAQ: **"Bulk uniform orders are placed by the school or company"** (edit if you sell to parents
      directly); "Every order is billed with a GST tax invoice in the name of the school or company".

## 6. Dealership (`/dealership`)

- [ ] You accept resellers "anywhere in India" (retail shops, wholesalers, distributors, online sellers).
- [ ] Benefits. Each is a promise:
  - [ ] "No trader in between."
  - [ ] "The price per piece reduces as quantity goes up. **Dealer terms are shared after we review your
        application.**" Do you have dealer terms to share?
  - [ ] Product range listed.
  - [ ] Tax invoice with HSN codes on every order.
  - [ ] **"Reorder from your account and follow production and dispatch online."** True once B2B accounts
        are in use.
  - [ ] Own-label option for resellers.
- [ ] Steps: your team **calls every applicant**; prices, minimum quantities and payment terms are sent in writing.
- [ ] "Terms we confirm in writing": **no fixed dealer scheme is published; territory / exclusivity is not
      automatic; credit only by separate written agreement; returns follow the returns policy.** These are
      business decisions. Replace them with your real dealer policy (margin, deposit, territory, credit).
- [ ] The application form makes business name and city compulsory; GST number optional. Change the wording
      if you only accept GST-registered dealers.
- [ ] Closing banner mentions a "dealership team". Use a name or number that will be answered.

## 7. Contact (`/contact`)

- [ ] Everything shown (phone, WhatsApp, e-mail, address, hours, map) comes from **Settings → Contact**.
- [ ] Form intro: "For general questions, order help, visits and feedback".
- [ ] Map intro: "Visitors are welcome during working hours. Please call before you come."
- [ ] The FAQ block shows the first five "General" FAQs from Admin → Content → FAQs. Review those answers.
- [ ] Someone checks **Admin → Enquiries** every working day; staff alert e-mails are set in Settings → Notifications.

## 8. Catalog download (`/catalog`)

- [ ] **There is no catalog file yet.** Upload your PDF and paste its URL into the form block ("File to
      download after sending"). Until then, visitors are told: **"We will send the catalog to your WhatsApp
      number or e-mail."** Someone must do that for every catalog enquiry.
- [ ] "What you will find in it": six items (product range, fabrics and GSM, colours **with a note on custom
      dyeing**, size charts, customization options, MOQ and how to order). Make the list match your real PDF.
- [ ] Intro: "We use them only to follow up on your enquiry." Do not add these numbers to marketing lists
      unless the visitor ticked the updates box.

## 9. Size guide (`/size-guide`)

- [ ] "Our size charts give garment measurements, taken with the garment laid flat." If your charts use body
      measurements or half-chest, change the wording and the "Chest" step.
- [ ] **The table is a SAMPLE** (S 38/26/16.5 … XXL 46/30/20.5 inches) and is labelled as an example, not a
      product chart. Replace it with a real chart or delete it, and add a real size chart to every product.
- [ ] "Each product page shows the chart for that style." True only after you add charts to products.
- [ ] Tolerance: **"Around half an inch either way is common in knitwear. The tolerance for a bulk order is
      stated on the quotation."** Decide your tolerance and print it on quotations.
- [ ] "Ask for a size set (one piece of each size)": do you supply size sets, and at what charge?
- [ ] "Private label and uniform orders can be made to your measurements."
- [ ] Shrinkage and colour-variation notes are general disclaimers. Keep them, and add your own figures if
      you test for them.

## 10. Fabric guide (`/fabric-guide`)

General textile knowledge, not claims about your stock. Still check:

- [ ] GSM bands and the "typical GSM" for each fabric and garment are trade norms. Adjust them to the weights
      you supply, and remove fabrics you never use (cotton jersey, pique, fleece, French terry, dri-fit
      polyester, lycra blends).
- [ ] "The fabrics and weights available for a particular product are listed on its product page." Fill in
      fabric and GSM on your products.
- [ ] "Ask for swatches … The fabric, GSM and colour agreed are written on your quotation."
- [ ] FAQ: "Tell us your design and we will suggest a fabric and method." Printing advice is offered.
- [ ] Replace the three fabric placeholder images with close-ups of your own fabric.

## 11. Terms and conditions (`/terms`)

**Starter draft. A lawyer must review it.** The amber "Draft – have this reviewed by a lawyer" strip is a
separate block; delete it only after the review.

- [ ] §1 Registered name / address / GSTIN "appear on our invoices and in the footer": fill Settings → Legal.
- [ ] §2 Order confirmation rules; your right to decline or cancel and refund.
- [ ] §3 **Retail prices include GST; bulk and tier prices exclude GST.** Matches the site's price logic;
      confirm with your CA.
- [ ] §4 Advance to confirm; balance before dispatch; credit only in writing; goods may be held and the
      order treated as cancelled if the balance is unpaid.
- [ ] §5 Lead time counted from order confirmation or final approval, whichever is later; **delivered quantity
      per size or colour may differ slightly and is billed as delivered** (set your tolerance, e.g. a
      percentage, or remove the line).
- [ ] §6 **Cancellation before production: advance refunded less costs incurred. After production starts
      (fabric cut, or printing / embroidery begun): no cancellation and the advance is forfeited.** Retail
      orders can be cancelled before dispatch for a full refund. This is your key commercial clause.
- [ ] §7 Buyer warrants rights in artwork; your right to show work as a sample only with permission.
- [ ] §8 Tolerance and shade variation are not defects.
- [ ] §9 Risk passes on delivery for retail orders, and on handover to the transporter for bulk orders.
- [ ] §10 **Custom, private label and bulk goods are non-returnable except for manufacturing defects**; the
      claim window is "the period stated in our returns policy"; remedy is repair, replace or refund, limited
      to the price of the defective pieces.
- [ ] §11 Liability exclusions and force majeure.
- [ ] §14 **Jurisdiction: courts at {city}.** Confirm the city, or name the right one.
- [ ] §15 **Grievance officer: "[name to be added]"** is a visible placeholder. Enter a real name (required
      for e-commerce sellers under the Consumer Protection (E-Commerce) Rules, 2020).
- [ ] The "Last updated" date appears after the page is first published from the admin.

## 12. Privacy policy (`/privacy`)

**Starter draft around the Digital Personal Data Protection Act, 2023. A lawyer must review it.** Same amber
draft strip as the Terms.

- [ ] §1 You are the Data Fiduciary; contact e-mail and phone come from Settings.
- [ ] §2 Data collected. Make the list match what you really collect (for example, if you record calls, say so).
- [ ] §2 "Card numbers, UPI PINs and banking passwords … are never seen or stored by us": true with a hosted
      payment gateway; keep it that way.
- [ ] §3 Marketing messages only to people who opted in. The enquiry form's WhatsApp / e-mail updates box
      is **unticked by default**; respect it in every campaign.
- [ ] §5 Recipients are listed by category (payment providers, couriers, hosting / database / e-mail / SMS /
      WhatsApp providers, analytics and advertising, advisers, authorities). **Your lawyer may want the
      providers named.**
- [ ] §5 "Some of these providers may process data on servers outside India": check where your hosting,
      database, e-mail and analytics providers store data.
- [ ] §6 Cookie behaviour: analytics and advertising only after consent; withdrawing by clearing cookies.
- [ ] §7 **Retention: no periods are stated.** Decide them (invoices as tax law requires; unconverted
      enquiries; inactive accounts) and write them in.
- [ ] §8 Rights process: someone must answer access, correction, erasure and withdrawal requests sent to {email}.
- [ ] §9 Under-18 statement. Review if you take uniform orders directly from students.
- [ ] §10 Breach notification commitment.
- [ ] §11 **Grievance officer: "[name to be added]"** placeholder. Enter the name and check the response time
      you can commit to.

---

Pages below were written with the ordering and payment flows. They carry their own "Draft policy – review
before launch" note at the top; remove it after review.

## 13. Bulk order (`/bulk-order`)

- [ ] The 10 steps: business accounts are **approved by your team "after a short check"**; quotation sent as
      a **PDF** with validity date; **paid sample** with the charge shown before payment; proforma invoice
      generated on acceptance; advance by UPI, card, net banking or bank transfer; production stage visible in
      the buyer's account; **"Approved repeat buyers can request credit terms"**; e-way bill where required;
      reorder from the account.
- [ ] MOQ table: live from the catalog. Footnote offers smaller trial runs and faster delivery "if possible".
- [ ] **Tier pricing table contains EXAMPLE rows only.** Replace with your real slabs and prices, or delete
      the block. "Tier prices apply to the total quantity of one style across all sizes and colours, and
      exclude GST": confirm the rule.
- [ ] Customization cards: same options as Private label, plus "we develop the style for you".
- [ ] Payment terms cards: advance % on the quotation; balance before dispatch; credit terms; **lead time
      "starts when the advance is received"**; CGST + SGST or IGST by delivery state.
- [ ] FAQ answers come from Admin → Content → FAQs (group "Bulk order").

## 14. How to order and pay (`/how-to-order`)

- [ ] Retail steps: prices shown include GST; pincode check and shipping charge at checkout; payment by UPI,
      card, netbanking, wallet; COD only where available; confirmation message sent; made-to-order lead time
      on the product page; tracking on the Track Order page.
- [ ] Bulk steps: same statements as the Bulk order page.
- [ ] Payment methods list (UPI apps named as examples, cards, netbanking, wallets, NEFT / RTGS / IMPS, COD):
      keep only the methods switched on in your payment gateway.
- [ ] Failed / pending payment advice: "the time shown on your order page" comes from Settings → Commerce
      (payment reconcile hours).
- [ ] "Ready-stock retail items can be returned or exchanged within the return window …": Settings → Commerce.
- [ ] **Explainer video: Hidden until real.** Add the video, captions (en + hi) and transcript.

## 15. Payments (`/payments`)

- [ ] Online payments are handled by a gateway; card and UPI details are not stored by you.
- [ ] Bank transfer steps: account details shown at checkout and on the proforma (**fill Settings → Bank**);
      UTR submitted by the buyer; verified by your accounts team.
- [ ] Advance and balance wording; bulk prices quoted without GST.
- [ ] COD: retail only, where available, with any COD fee shown at checkout.
- [ ] Refunds go to the original payment method; COD refunds need the buyer's bank or UPI details.

## 16. Shipping and delivery (`/shipping`)

- [ ] "We deliver to addresses across India"; unserviceable pincodes are flagged at checkout.
- [ ] Charges calculated at checkout; free-shipping rule shown in the cart (Settings → Shipping).
- [ ] Dispatch rules for ready stock, made-to-order and bulk orders.
- [ ] Bulk by transport: LR number shared; e-way bill generated; **paid or "to pay" freight and door or godown
      delivery agreed on the quotation**; buyer must note shortage or damage on the receipt and tell you the
      same day.
- [ ] Failed delivery / RTO: you contact the buyer; re-shipping charge or deduction "explained before we go
      ahead". Decide the actual charge.
- [ ] Courier or transport partner (Shiprocket / Delhivery / manual) chosen and configured.

## 17. Returns, exchange and refunds (`/returns`)

- [ ] Return window: Settings → Commerce (`return_window_days`); starts on the day of delivery.
- [ ] Conditions: unused, unwashed, unaltered, with tags and original packing.
- [ ] Exchange depends on stock, otherwise refund; reverse pickup where the courier offers it; **who pays
      return shipping is "confirmed when your request is approved"**; free if defective or wrong item.
- [ ] Custom, made-to-order and bulk: no return, exchange or cancellation once production has started,
      except manufacturing defects. Check the lists of what is and is not a defect.
- [ ] Defect reports "within the period written on your quotation": print that period on quotations.
- [ ] Refund routes (same UPI / card / account; bank details for COD).

## 18. Forms, blog and other built-in text

- [ ] Enquiry form: consent line "Send me order updates and offers on WhatsApp and e-mail. I can stop these
      at any time." You need a working way to stop them.
- [ ] Enquiry success message: **"Our team will call or WhatsApp you during working hours."** Make sure that
      happens.
- [ ] Blog: empty until you publish posts. The Blog page shows a "No articles yet" message and is kept out of
      search engines until the first post exists. Publish only articles you wrote or checked, with a real
      author name.
- [ ] FAQ library (Admin → Content → FAQs): the seeded answers repeat statements from this list (manufacturer
      not trader, MOQ, logo and labels, GST invoice, all-India delivery, paid sample, advance and balance).
      Review each one.
- [ ] Global announcement bar text, if you switch it on (Settings → Announcement).
