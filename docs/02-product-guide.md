# Product guide

PrintMonk has two faces:

- **PrintMonk Desk** is the app on the shop's counter PC: the queue, printing, the QR code and settings.
- **The customer portal** is the web page a customer reaches by scanning the shop's QR code. Nothing to install.

---

## For shop owners

### 1. Install
1. Download the installer from the website (**Download for Windows**) or from [GitHub Releases](https://github.com/amanxthink11/qr-print/releases).
2. Run it. It installs for your Windows user only, so no admin password is needed. SumatraPDF, which does the silent printing, is included.
3. If Windows shows **"Windows protected your PC"**, click **More info → Run anyway**. The installer isn't code-signed yet.

Requirements: Windows 10 or 11, an internet connection, and a printer installed in Windows. Any printer that prints from Word will work.

### 2. Create your shop
1. Open **PrintMonk Desk**, click **Create an account**, and enter your email and a password.
2. If asked, confirm your email from the link you receive, then sign in.
3. Enter your **shop name**. A shop link is suggested, for example `qr-print-omega.vercel.app/s/ravi-xerox`. **The link can't be changed later**, because it is printed on your QR poster.

### 3. Set up printing
In the **Settings** panel:
- **Black & white printer:** the printer for normal jobs.
- **Colour printer:** used for jobs where the customer picked Colour. If you leave it on "Same as black & white", everything goes to one printer.
- **Print new jobs automatically:** off by default, so you see every job before paper is used. Turn it on if you trust your queue.
- **Sound when a job arrives:** a chime for each new upload.
- **Price per page:** optional black-and-white and colour rates. Customers see an estimate before sending.

### 4. Put up your QR code
The **Your QR code** card shows your shop's code and link.
- **Print poster** prints an A4 poster ("Scan to print", your shop name, the QR code and three simple steps) on your black-and-white printer.
- **Copy link** copies your shop link to share on WhatsApp status, Google Maps or a visiting card.

### 5. Daily use
- New uploads appear in the **Queue** instantly. Each card shows the customer's name, the file, pages, copies, colour, sides, paper and the number of sheets.
- **Print** sends the job to the right printer with the customer's options. The file is then deleted from the cloud.
- **Reject** lets you add an optional reason, which the customer sees. The file is deleted.
- **Back to queue** appears if the app closed while a job was printing, so you can retry it.
- **Done today** lists what was printed or rejected.
- **Accepting uploads / Uploads paused** is the switch at the top. Pause it when you close, and customers see that you aren't taking jobs.
- The green **Online for customers** badge means customers see your counter as open. The app checks in every 20 seconds, even when minimised.

### 6. Plans and payments
The **Plan** card shows how many jobs you've received this month.

| | Free | Pro |
|---|---|---|
| Jobs per month | 100 | 10,000 (fair use) |
| Private, auto-deleted files, silent printing, Hindi/English portal | ✓ | ✓ |
| Prices shown to customers | ✓ | ✓ |
| **"Pay with UPI" button for customers, money straight to you** | | ✓ |
| Priority support | | ✓ |
| Price | ₹0 | ₹199 / month or ₹1,499 / year |

**UPI payments (Pro):** in **Settings → UPI payments**, enter your UPI ID (for example `shopname@okaxis`) and the name customers should see. After uploading, the customer's status page shows **Pay with UPI ₹X**, which opens their UPI app (GPay, PhonePe, Paytm, BHIM and others) with your UPI ID and the exact amount filled in. **The money goes directly to your bank account.** PrintMonk never touches it and takes no commission. Check the payment on your own phone, as you do today.

When the free plan's 100 jobs are used up in a month, new uploads pause until the 1st of next month, or until you upgrade. Jobs already in your queue still print.

---

## For customers

1. **Scan the QR code** at the counter with your phone camera.
2. **Enter your name**, so the shop can call you.
3. **Choose files:** one or more PDFs or photos.
   - Several photos are combined into one PDF, one photo per page.
   - Phone photos are rotated the right way up and resized automatically.
   - PDFs are never re-compressed; your original is sent as it is.
   - Up to 25 MB and 300 pages per job.
4. **Choose options:** copies, black and white or colour, one-sided or two-sided, portrait or landscape, and paper size (A4, Letter or Legal). If the shop has set prices, you see an estimate.
5. **Send to counter.** You get a **status page** that updates by itself: waiting, printing, printed, or not printed with the reason.
6. **Pay** (if the shop uses PrintMonk Pro): tap **Pay with UPI ₹X** and approve in your UPI app.

**Your privacy**
- Your file goes to a private storage area. **Only the shop you sent it to can open it.**
- It's deleted automatically after printing or rejection, and **at most 24 hours** after upload.
- The status link contains a secret code that only your phone has. The website remembers your recent prints on your phone only.
- No account, no app and no phone number are needed.

The portal is in **English and हिंदी**. Use the switch at the top right.

---

## Frequently asked questions

**Does it work without internet?**
No. The current version needs internet on both the phone and the shop PC. A local-network mode for shops without internet is on the [roadmap](04-business-model-and-roadmap.md).

**Can two PCs in one shop run PrintMonk Desk?**
Yes. Sign in with the same account on both. A job is "claimed" before printing, so it can never be printed twice.

**What file types are supported?**
PDF, JPG and PNG, plus other formats the phone can open as images (for example HEIC or WebP). Word and Excel files should be saved as PDF first.

**Is there a Mac or Linux version?**
The printing code supports CUPS (macOS and Linux) and the app is built with a cross-platform framework, but only the Windows installer is published and tested today.
