# QR Print documentation

QR Print is an open-source print counter for print shops, cyber cafés and Common Service Centres. Customers scan a QR code and upload documents from their phone. The shop prints them with one click from its PC, and the files are deleted automatically. There's no WhatsApp number, no pen drive and no commission.

| # | Document | What's in it |
|---|---|---|
| 1 | [The problem and the market](01-problem-and-market.md) | Why WhatsApp-to-print is broken, who it hurts, market size, competitors and pricing, and how QR Print is different |
| 2 | [Product guide](02-product-guide.md) | Installing and using QR Print Desk, plans, UPI payments, the customer flow, FAQ |
| 3 | [Architecture and security](03-architecture-and-security.md) | System design, the life of a print job, the security model, payments, testing |
| 4 | [Business model and roadmap](04-business-model-and-roadmap.md) | Open core and hosted pricing, no commission, running costs, go-to-market, roadmap, metrics |

**Running and deploying**
- [Deploy with Vercel + Supabase](deploy-vercel.md) (recommended)
- [Deploy with Hostinger + Supabase](deploy-hostinger.md)
- [Local development](../README.md#quick-start-local-development) and [releasing the desktop app](../README.md#releasing-the-desktop-app)

**Background**
- [Review of NearbyPrint](nearbyprint-review.md): the earlier open-source project whose security problems led to this design.

**Live**
- Website and portal: https://qr-print-omega.vercel.app
- Downloads: https://github.com/amanxthink11/qr-print/releases
- Source: https://github.com/amanxthink11/qr-print (MIT)
