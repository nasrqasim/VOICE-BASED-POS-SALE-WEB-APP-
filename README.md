# Offline-First Voice-Enabled POS & Business Management ERP

A production-ready, offline-first **Voice-Based Point of Sale (POS)** and **Double-Entry Accounting ERP** built for Pakistani businesses (`PKR` currency, supporting **English**, **Roman Urdu**, and **Urdu** voice and text commands).

---

## Key Features

### 1. Voice-Based POS & Manual POS (`/voice-pos`, `/pos`)
- **Voice Recognition Engine:** Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) with continuous listening (`continuous = true`, `interimResults = true`, `maxAlternatives = 3`), live interim + finalized transcript accumulation, Pause/Resume/Stop/Retry/Clear controls, and automatic session recovery.
- **Multilingual Local Command Parser:** 100% offline JavaScript NLP parser (`src/lib/voice/parser.ts`) supporting English, Roman Urdu, and Urdu script/digits (`۰-۹`, *paanch*, *pachees hazar*, *udhar*, *kiraya*, *riayat*, *receive karo*, etc.).
- **Two Interaction Modes:**
  - **Mode A (Single Command):** Speak an entire sale/purchase/receipt order, inspect the editable invoice preview, resolve any customer/item ambiguities, and confirm.
  - **Mode B (Continuous Conversation):** Guided multi-turn workflow with optional local Text-to-Speech (`SpeechSynthesis`) prompts.
- **Financial Safety:** Speech recognition never commits a transaction automatically — every invoice or voucher requires explicit user confirmation and uses the exact same server-side transaction engine and idempotency protection as Manual POS.
- **Manual POS (`/pos`):** Fast item grid, split payments (Cash, Bank Transfer, Customer Advance, Credit/Udhar), extra charges (freight, rent, diesel, other charges), and instant 58mm/80mm thermal receipt prompting.

### 2. Double-Entry Accounting & Business ERP
- **Sales & Purchases:** Sales invoices (`/sales`), sales returns, purchases (`/purchases`), vendor bills, and automatic invoice sequencing (`invoice_sequences`).
- **Party Ledgers (Khata):** Customers (`/customers`, `/customers/ledgers`) and Vendors (`/vendors`, `/vendors/ledgers`) with running balances, opening balances, and date filters.
- **Inventory & Weighted Average Cost:** Products/items (`/items`) with editable voice synonyms/aliases, categories (`/items/categories`), stock ledger (`/stock`), stock adjustments (`/stock/adjustments`), and low-stock alerts.
- **Cash, Bank & Expenses:** Cash management (`/finance/cash`), bank accounts (`/finance/banks`), cash/bank receipts & payments, inter-account transfers (`/finance/transfers`), and operating expenses (`/finance/expenses`).
- **Staff & Payroll:** Staff directory (`/staff`), daily attendance (`/staff/attendance`), salary advances, and payroll (`/staff/payroll`).
- **Reports, Audit & Backup:** Profit & Loss, Sales, Purchases, Stock, Receivables, Payables, Cash Flow, and Journal reports (`/reports`), immutable audit logs (`/audit`), role-based access control (`/settings`), and local SQLite backup & restore (`/backup`).
- **Printing & Exports:** 58mm / 80mm thermal receipts, A4 print layouts, PDF export (`jspdf`), Excel export (`exceljs`), PNG generation, and WhatsApp sharing (`92XXXXXXXXXX` PK formatting).

---

## Architecture & Tech Stack

- **Framework:** Next.js 15 App Router, React 19, TypeScript
- **Styling & Icons:** Tailwind CSS v4, Lucide React, locally bundled `@fontsource/inter` (zero CDN font dependency)
- **Database:** Local SQLite via `better-sqlite3` (WAL mode, foreign keys enforced, versioned migrations in `src/lib/db/migrations.ts`)
- **Precision Rules:**
  - All monetary values stored as integer **paisa** (`1 PKR = 100 paisa`).
  - All stock quantities stored as integer **milli-units** (`1 unit = 1000 milli`).
  - Every financial operation posts balanced double-entry journal lines (`src/lib/accounting/engine.ts`).
- **PWA Support:** Local `manifest.json`, `/offline` fallback page, and `public/sw.js` (caches app shell while excluding `/api/` and `/backup`).

---

## Getting Started (Windows)

### Prerequisites
- **Node.js** `v20+` (verified on `v22.11.0`)
- **Google Chrome** or **Microsoft Edge** (recommended for Web Speech API voice capture)

### Installation & Startup

1. Install dependencies:
   ```powershell
   npm install
   ```

2. Start the local server (either double-click `start-erp.bat` or run):
   ```powershell
   npm run dev
   ```
   *(Uses `scripts/run-next.js` to pass `--experimental-require-module` for Node 22.11 Tailwind CSS compatibility.)*

3. Open **http://localhost:3000** in your browser.

4. Default admin credentials (seeded on first run):
   - **Username:** `admin`
   - **Password:** `admin123`

> Change the default password immediately in **Settings** before using in production.

---

## Voice POS Usage & Limitations

### Example Voice / Text Command
```text
Ahmed ko paanch ton cement 25000 rupay per ton ke hisaab se sell karo, 50000 cash receive karo.
```
- **Extracted Preview:** Customer = `Ahmed`, Item = `Cement`, Qty = `5 Ton`, Rate = `PKR 25,000`, Total = `PKR 125,000`, Received = `PKR 50,000 (Cash)`, Remaining Due = `PKR 75,000`.
- Click **Process Command** to preview, edit any fields if needed, and click **Confirm & Save Sale** to post atomically to SQLite.

### Language Tips
- **`en-PK` / `en-IN` / `en-US`:** Best for English and **Roman Urdu** speech (transcribes Latin script cleanly for the local parser).
- **`ur-PK`:** For **Urdu script** recognition where supported by your browser/OS.

### Browser Compatibility & Microphone Permissions
- **Chrome / Edge (Windows & Android):** Web Speech API (`webkitSpeechRecognition`) and `SpeechSynthesis` supported.
- **Firefox / Other Browsers:** Speech recognition is unavailable; the **Manual Text Input fallback** remains 100% functional.
- **If Microphone Permission is Denied:** Click the site-info/lock icon next to `http://localhost:3000` in the address bar, set **Microphone → Allow**, reload, and click **Retry**.

### Offline Behavior & Honest Limitations
- **Works 100% Offline:** Local SQLite database, command parsing, product/customer alias matching, manual text commands in Voice POS, Manual POS, ledgers, inventory, reports, and PDF/Excel/PNG exports.
- **Speech-to-Text Requires Browser Engine:** Browser Web Speech API relies on the browser vendor's speech service and **may require internet access** depending on your browser/OS. When offline, type or paste commands directly into the transcript box and click **Process Command**.

---

## Scripts & Verification

```powershell
# TypeScript check
npm run typecheck

# Run automated unit, mocked speech recognition, and isolated SQLite E2E tests
$env:NODE_OPTIONS="--experimental-require-module"; npm test

# Production build & start
npm run build
npm run start
```
