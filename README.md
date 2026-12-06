# Zafiro POS

**[English](README.md)** · [Español](README.es.md)

**Offline-first point of sale for small shops.** Sell, charge, give credit and print
tickets with no internet — the till keeps working when the network does not.

Android · React Native + Expo SDK 58 · TypeScript · Encrypted SQLite (SQLCipher)

![Sale](docs/screenshots/04-venta.png)

---

## What it solves

| Real business problem | How Zafiro handles it |
|---|---|
| "The internet went down and I can't charge" | Everything runs on the phone; a sale never waits for a server |
| "Prices are in dollars but I charge in bolívares" | Dual currency with editable BCV rate and conversion per sale |
| "A customer took goods on credit" | Customer ledger with payments and running balance |
| "I don't know what I sold today" | Reports per day, week, month or range, exportable to CSV and PDF |
| "Anyone can open the till" | PIN with Argon2id, biometrics and screenshot blocking |
| "My phone broke and I lost everything" | Manual and automatic backups |

---

## Features

- **Sale**: product grid with search by name or SKU, cart, quantities, sale by weight.
- **Payment**: cash, card, transfer, mobile payment, **split payment** and **credit** (fiado).
- **Change**: cash received field with automatic change calculation.
- **Ticket**: numbered, with tax, saved as PDF, printed, refunded or voided.
- **Catalog**: products with SKU, price, cost, stock, minimum stock, category and status.
- **Inventory**: stock entries, low-stock alerts and adjustments.
- **Customers**: current account, payments and statement.
- **Expenses**: suppliers and services, subtracted from the period net.
- **Returns**: partial or full, with stock restored.
- **Reports**: sold total, sales, cash, returns, expenses and net; CSV and PDF export.
- **Multi-currency**: USD prices, USD or Bs charge, BCV rate, whole-history conversion.
- **Security**: 6-digit PIN (Argon2id), lockout after failed attempts, optional biometrics,
  screenshots blocked.
- **Settings**: business, theme, currency and rate, tax, security, backups, printer, audit log.

---

## Screenshots

| Activation | Catalog | Sale |
|---|---|---|
| ![Activation](docs/screenshots/01-activacion.png) | ![Products](docs/screenshots/03-productos.png) | ![Sale](docs/screenshots/04-venta.png) |

| Payment | Payment complete | Ticket |
|---|---|---|
| ![Payment](docs/screenshots/05-cobro.png) | ![Confirmed](docs/screenshots/06-pago-confirmado.png) | ![Ticket](docs/screenshots/07-ticket.png) |

| Reports | Settings | Empty state |
|---|---|---|
| ![Reports](docs/screenshots/08-reportes.png) | ![Settings](docs/screenshots/09-ajustes.png) | ![Empty](docs/screenshots/02-productos-vacio.png) |

---

## Stack

| Part | Technology |
|---|---|
| App | React Native 0.88 + Expo SDK 58 + TypeScript |
| Routing | Expo Router |
| Data | On-device SQLite with **SQLCipher** |
| Database key | `expo-secure-store` |
| PIN | Argon2id (`@noble/hashes`), constant-time comparison |
| UI | Own token system (Material 3) + Reanimated |
| Files | `expo-print`, `expo-sharing`, `expo-file-system` |
| Security | `expo-screen-capture`, `expo-local-authentication` |
| Tests | `node:sqlite` in memory, no phone and no network |

**No backend.** No server, no account, no cloud: the shop owns its data.

---

## Architecture

```
src/
├── app/            Routes (Expo Router)
├── domain/         Pure rules: money, rates, totals, stock, credit
├── application/    Use cases: sell, return, adjust stock, expenses
├── data/           Schema, migrations and repositories on SQLite
├── features/       UI per domain: sales, catalog, customers, reports, auth
├── components/     Reusable visual system
├── theme/          Tokens: color, type, spacing, radius
└── lib/            Utilities: format, PDF, CSV, printing
```

`domain` does not know React Native exists; `data` is the only place that speaks SQL.

---

## Run it

```bash
npm install
npm run typecheck     # strict TypeScript
npm run lint
npm run test:local    # 45 tests, no network, no phone
npx expo start
```

APK builds are local and **not published in the repository**:

```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
```

---

## Tests

**45 tests** in Node against an in-memory SQLite database: sales, tax, change and
weight pricing; returns and stock restore; credit balance; expenses; currency
conversion; Argon2id PIN; a real v3 database migration; BCV rate parsing.

---

## Security

| Measure | Implementation |
|---|---|
| Database | SQLite encrypted with SQLCipher |
| Key | Generated on device, stored in `expo-secure-store` |
| PIN | Argon2id hash; the PIN itself is never stored |
| Failed attempts | Temporary lockout |
| Biometrics | Optional, via `expo-local-authentication` |
| Screenshots | Blocked with `expo-screen-capture` |
| Data | On the phone only; no server, no telemetry |
| Secrets | No `.env` or keys in the repository |

---

## License

Proprietary. Copyright © 2026 Segar Devs. All rights reserved.
Reading and evaluation allowed; use, copying, modification or distribution without
written permission is not. See [LICENSE](LICENSE).
