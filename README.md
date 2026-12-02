# Offline-First Voice-Controlled POS & Business Management ERP

A **100% offline**, voice-controlled **POS & Double-Entry Accounting ERP** built for Pakistani businesses (`PKR` currency, **English**, **Roman Urdu**, and **Urdu** voice & text commands).

Say the wake word **"SYSTEM"** anywhere in the software (Dashboard, Customers, Sales, Purchases, Expenses, Inventory, Reports) to navigate, fill forms, run reports, print receipts, and execute transactions safely with explicit confirmation.

---

## Offline Voice Architecture (Zero Internet Required)

| Component | Local Engine / Implementation | Size / Footprint | Notes |
|---|---|---|---|
| **Wake Word ("SYSTEM")** | Browser Web Audio Energy VAD (`src/lib/voice/offline-recorder.ts`) + Local Whisper matching (`detectWakeWord`) | 0 KB extra | Runs continuously in a single shared session across all pages via `VoiceAssistantProvider` |
| **Speech-to-Text (STT)** | **whisper.cpp (`whisper-server.exe` + `whisper-cli.exe` fallback, `b5907` Win64 AVX2/Alder Lake)** | Binary: ~25 MB extracted | 100% local C++ engine on `127.0.0.1:8178` with dynamic business vocabulary prompting |
| **Local STT Model** | **`ggml-base-q5_1.bin`** (`voice-engine/models/ggml-base-q5_1.bin`) | **59.7 MB** disk (~227 MB RAM) | Multilingual (English, Roman Urdu, Urdu), tested at ~1.4–1.7s per utterance on Intel i5-1235U |
| **Command & Intent Engine** | Local NLP Parser + Global Interpreter (`src/lib/voice/parser.ts`, `global-interpreter.ts`) | Pure TypeScript | Supports multi-step forms, ambiguity clarification, and Level 1/2/3 confirmation safety |
| **Text-to-Speech (TTS)** | Browser `SpeechSynthesis` + Local Windows SAPI fallback (`/api/voice/speak`) | OS Built-in | Uses installed local voices (`Microsoft David Desktop`, `Microsoft Zira Desktop` `en-US`) |
| **Manual / Browser Fallback** | Manual text command bar + optional Web Speech API toggle | Always active | Works even without a microphone or audio hardware |

### Minimum Hardware & System Requirements
- **OS:** Windows 10 / 11 (x64)
- **CPU:** 64-bit x86 CPU with AVX2 recommended (verified on 12th Gen Intel Core i5-1235U)
- **RAM:** 4 GB minimum, **8 GB recommended** (~227 MB used by `ggml-base-q5_1.bin` + ~150 MB for Node/Next.js)
- **Storage:** ~200 MB free space for application + `voice-engine/` binary & quantized model
- **Audio:** Standard Windows microphone (headset or array mic) + speakers

---

## Voice Control Workflows Across Modules

Say **"SYSTEM"** (or type directly into the bottom Assistant Bar):
- **Global Navigation & Control:** `"System, open customers"`, `"open vendors"`, `"open sales"`, `"open purchases"`, `"open expenses"`, `"open inventory"`, `"open cash book"`, `"open reports"`, `"go back"`, `"open dashboard"`, `"pause"`, `"resume"`, `"repeat"`, `"cancel current task"`, `"turn voice off"`.
- **Customers (`/customers`):** `"System, create a new customer"`, `"Ali Raza, phone 03001234567, address Hub, opening debit balance 20000"`, `"System, receive 5,000 advance from Ali Raza in cash"`, `"System, show Ali Raza's remaining balance"`.
- **Sales & POS (`/pos`, `/voice-pos`, `/sales`):** `"System, make a sale for Ali Raza"`, `"Add 3 cartons of engine oil at 12,000 each"`, `"Confirm sale"`, `"System, find invoice 105"`, `"System, print this invoice"`.
- **Purchases (`/purchases/new`):** `"System, purchase 20 cartons from ABC Traders"`, `"Confirm purchase"`.
- **Expenses (`/finance/expenses`):** `"System, add diesel expense of 3,000 in cash"`, `"Show today's expenses"`.
- **Cash & Bank (`/finance/cash`, `/finance/banks`, `/finance/transfers`):** `"Show current cash balance"`, `"Show bank balance"`, `"Deposit 50,000 into bank"`, `"Transfer 15,000 from cash to bank"`.
- **Inventory & Reports (`/items`, `/stock`, `/reports`):** `"Show stock of engine oil"`, `"Show low-stock products"`, `"Show today's total sales"`, `"Show total profit this month"`, `"Print this report"`.

---

## Installation & Startup (Windows)

1. Install Node.js dependencies:
   ```powershell
   npm install
   ```
2. Start the ERP server (double-click `start-erp.bat` or run):
   ```powershell
   npm run dev
   ```
3. Open **http://localhost:3000** in Google Chrome, Microsoft Edge, or Firefox.
4. Default login:
   - **Username:** `admin`
   - **Password:** `admin123`

> The `voice-engine/` directory (`whisper-server.exe` + `ggml-base-q5_1.bin`) is excluded from Git in `.gitignore` due to binary size. Ensure `voice-engine/whisper/Release/` and `voice-engine/models/ggml-base-q5_1.bin` are present on offline target PCs.

---

## Known Limitations
- **Urdu Script Speech Recognition & TTS:** Windows desktop installations without the Urdu Language Pack only include English SAPI voices (`en-US`). `ggml-base-q5_1.bin` transcribes English and Roman Urdu well (~1.4s latency), while pure Urdu script (`ur`) accuracy with quantized `base` is lower than `large-v3` and offline Urdu TTS requires installing the Windows Urdu Speech pack.
- **Browser Printing Dialog:** Web apps cannot silently bypass the browser/OS print dialog without kiosk-mode flags (`--kiosk-printing`); `"System, print this invoice"` opens the formatted thermal/A4 print view using the existing printing workflow.

---

## Verification & Tests

```powershell
# TypeScript check
npm run typecheck

# Unit, mocked recognition, global voice, local whisper.cpp & isolated SQLite E2E tests
$env:NODE_OPTIONS="--experimental-require-module"; npm test

# Production build & start
npm run build
npm run start
```
