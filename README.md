# Vintage shop inventory

One inventory shared by a laptop and a phone, with QR price labels and a spreadsheet download.

**[Try the live demo](https://vintage-inventory-demo.steven-cc4.workers.dev)** (a two-minute narrated video is at the top of the page)

[![The demo's main screen](screenshots/desktop.png)](https://vintage-inventory-demo.steven-cc4.workers.dev)

## The problem

You know you have it. You just can't remember which box it's in.

## What it does

- Finds any item with its shelf, price and status
- Works from the same list on a laptop and a phone, and changes on one show on the other
- Marks items listed or sold, with the place and date
- Prints price labels with QR codes that open that item
- Keeps what you typed if the signal drops, and downloads a spreadsheet

## What is real and what is simulated

The business is made up. Each visitor gets a private copy of the data, erased after about a day.

| Part | State |
|---|---|
| Inventory, phone sharing, labels, QR codes, spreadsheet | Real |
| Etsy, eBay and Instagram | Not connected. Where an item is listed or sold is recorded by hand |

## How it is built

- `src/inventory.js`: the rules
- `src/worker.js`: the requests and the access checks
- `src/cloud.js`: one Cloudflare Durable Object per inventory, which erases itself after a day
- `public/app.js`: the page, in plain JavaScript

The "Open on your phone" link carries a random code that gives full access. A price tag's QR code does not: a stranger who scans it sees only the item's public details. A real build would add a private login and backups.

## Run it

Needs [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm start
```

Then open http://localhost:4420.

## Test it

The browser tests use Microsoft Edge. Stop the running copy first.

```
npm test
```

## More

[See my other demos](https://stevenjirjisportfolio-d30rdy6d3p.live-website.com/) or [find me on Upwork](https://www.upwork.com/freelancers/~01fefd062f114e8558).
