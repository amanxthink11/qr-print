# The problem and the market

> Research date: December 2026. Competitor prices are taken from the vendors' own websites and were not independently verified. Check them before relying on them.

## 1. The problem

### How a print job reaches the counter today
Walk into almost any xerox shop, cyber café or Common Service Centre (CSC) in India with a document on your phone, and this usually happens:

1. The shopkeeper reads out a **personal WhatsApp number** (or an email address).
2. You send the file to a stranger's phone.
3. The shopkeeper opens WhatsApp Web on the counter PC, scrolls through dozens of chats to find yours, downloads it, opens it, and prints it.
4. Your document, often an Aadhaar card, PAN card, marksheet, bank statement or job application, **stays** on that phone, in that WhatsApp account, and in the PC's Downloads folder, indefinitely.

The alternatives are no better. Pen drives spread malware and get lost. Email means typing an address at a busy counter. Some shops log in to customers' own email or Google Drive on the shop PC.

### Who it hurts

**Customers**
- **Privacy.** Identity documents stay on strangers' phones and PCs. UIDAI has repeatedly warned that copies of Aadhaar sitting unsecured in files, phones or WhatsApp chats create a real risk of misuse. It advises people to share masked Aadhaar instead, and a December 2025 report describes a move to restrict Aadhaar photocopying altogether ([Biometric Update](https://www.biometricupdate.com/202512/india-to-ban-aadhaar-photocopying-as-uidai-moves-to-regulate-private-sector-verification), [ThePrint](https://theprint.in/india/citing-misuse-uidai-suggests-sharing-masked-aadhaar-instead-of-photocopies/975407)).
- **Spam.** Your number is now in the shopkeeper's contacts, and theirs in yours.
- **Mistakes.** Wrong copies, colour instead of black and white, the wrong pages printed, because the options were shouted over the counter.

**Shop owners**
- **Time.** Finding, downloading and opening each file takes minutes when there's a queue.
- **A personal phone used as a business tool,** with a WhatsApp account full of strangers' documents, which is a liability if it's ever lost or inspected.
- **Errors and disputes** about copies, colour and price.
- **Payments by hand.** The shopkeeper reads out a UPI ID, the customer types the amount, and mismatches happen.

### Why now
- **Phones are where the documents are:** DigiLocker, email and WhatsApp. Almost every customer who walks in has the file on their phone.
- **UPI is everywhere,** so a "Pay ₹12" button that opens the customer's UPI app with the amount filled in is now normal.
- **Privacy is becoming law.** India's Digital Personal Data Protection Act, 2023 makes businesses accountable for the personal data they handle, and identity documents are the most sensitive data a print shop touches.

## 2. What PrintMonk does about it
One QR code on the counter replaces the WhatsApp number:

| Before | With PrintMonk |
|---|---|
| Customer sends files to the shopkeeper's personal WhatsApp | Customer scans the QR code and uploads in the phone browser, with no app and no login |
| Options shouted at the counter | Customer picks copies, colour, sides, paper and orientation; the page count is detected |
| Shopkeeper searches chats and downloads | The job appears instantly in a queue on the counter PC |
| Open the file, print dialog, settings | One click, or auto-print; printed silently to the right printer |
| The file stays on the phone and PC forever | The file is in a private bucket, only that shop can open it, and it's deleted after printing or within 24 hours |
| UPI ID read out, amount typed by hand | A "Pay with UPI ₹X" button opens the customer's UPI app with the shop and amount filled in (Pro) |

## 3. Market

### Who would use it
- **Common Service Centres (CSCs):** about **4.07 lakh** functioning at Gram Panchayat level as of 30 June 2026, according to government figures. Headline figures of "5 lakh+" are also used, with less clear definitions ([Digital India](https://www.digitalindia.gov.in/9-pillars/public-internet-access-programme/), [CSC](https://www.csc.gov.in/index.php)). CSCs print government forms, certificates and ID documents every day.
- **Xerox and photocopy shops, and cyber cafés:** there is **no official count**. They are at every college gate, court, railway station and market across India. The broader Indian printing industry is valued at roughly **USD 36.5 billion (2025)** ([Ken Research](https://www.kenresearch.com/industry-reports/india-printing-industry-market), [IMARC](https://www.imarcgroup.com/india-commercial-printing-market)), but most of that is commercial and industrial printing, not counter printing.
- **Later:** college libraries, offices, co-working spaces and stationery shops, anywhere a shared printer serves walk-in people.

Even a conservative reading (CSCs alone, plus some fraction of xerox shops) gives several lakh potential shops in India. Each prints every day, and each currently uses WhatsApp for it.

### Competitors
Several Indian products already sell QR-based printing to these shops. That validates the problem and shows shops are willing to pay.

| Product | Model and price (vendor's site) | Notable |
|---|---|---|
| [QrToPrint](https://qrtoprint.co.in/) | ₹99 to ₹999 per year, tiered by number of orders | Files auto-deleted after printing |
| [Printoraa](https://printoraa.in/) | ₹1,500 per year | Direct UPI to the shop, 0% commission |
| [SmartQRPrint](https://smartqrprint.com/) | ₹599 per year per printer | UPI, Razorpay or PayPal at the counter |
| [CopyMitra](https://copymitra.com/) | ₹199 per month, or ₹999 per 6 months | ID-card printing add-on, 30 days free |
| [InkMate](https://www.inkmate.in/) | Free (25 uploads a day), ₹499 or ₹999 per month | WhatsApp and NFC ordering |
| [XeroBot](https://www.xerobot.in/xerox) | ₹3,999 lifetime | WhatsApp print ATM |
| [XeroxCopy](https://xeroxcopy.com/) | from ₹99 per month | Queue and billing; upload-to-print automation not clearly described |
| NearbyPrint (open source, [reviewed here](nearbyprint-review.md)) | Free | The project that inspired this one. Its public database rules exposed every customer's documents |

**What the market has settled on**
- Prices run from **₹99 to ₹999 a month**, or **₹99 to ₹1,500 a year**, with free trials or free tiers.
- **"0% commission, UPI straight to the shop"** is a selling point several vendors advertise.
- **Automatic deletion** of files is starting to appear as a feature.

### Where PrintMonk is different
1. **Open source (MIT) and self-hostable.** It's the only one in the list that is, so shops, auditors and governments can check exactly what happens to customers' documents. No lock-in.
2. **Privacy is enforced, not promised.** The database denies customers any direct access. Files are private, reached only through short-lived links, and deleted automatically. A customer's status link carries its own secret. The details are in [Architecture and security](03-architecture-and-security.md).
3. **Proper silent printing.** It prints to any installed printer with copies, colour, duplex and paper size applied, with no PDF viewer and no dialogs. It runs on Windows (the macOS/Linux CUPS path exists but is untested). The installer is small and needs no admin rights.
4. **Built for a real counter.** A live queue with sound, a claim step so two PCs never print the same job, a page count before printing, and a portal in Hindi and English.
5. **No commission, ever.** Money goes from the customer to the shop by UPI. PrintMonk charges only an optional subscription.

### Risks
- **Price competition.** Competitors sell at ₹99 a year. PrintMonk competes on trust and quality, and keeps a generous free tier.
- **WhatsApp habit.** Shopkeepers are used to WhatsApp. The answer is a printed poster, and a flow that's faster than WhatsApp from the very first job.
- **Distribution.** Shops are offline, fragmented businesses. Likely channels are CSC operator communities, YouTube tutorials in Hindi, and word of mouth between shops.
- **Dependence on Windows.** Most counters run Windows, but the app's printing layer is built so other systems can be supported.
