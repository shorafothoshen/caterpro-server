# CaterPro Server - Catering Service Management API

![Express](https://img.shields.io/badge/Express-5-black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6)
![MongoDB](https://img.shields.io/badge/MongoDB-native_driver-47a248)
![Stripe](https://img.shields.io/badge/Stripe-verification-635bff)
![Gemini](https://img.shields.io/badge/Google_Gemini-AI_assistant-4285f4)

The backend API for CaterPro, a catering service management platform where
customers book fixed price-per-person catering packages, catering managers run
the events through a status workflow, and payment is taken online only after
the event is completed. This server owns all business data and every business
rule: booking totals, duplicate order prevention, role authorization, payment
verification, analytics and the AI assistant. The Next.js client is a separate
repository and contains no business data of its own.

## Responsibilities

- Serve categories, packages, home page data and testimonials to the public
  site, with backend search, filter, sort and pagination for packages.
- Run the booking lifecycle: Pending, Confirmed, Preparation, In Progress,
  Completed, plus cancellation and rejection paths.
- Calculate every booking total on the server as
  fixed price per person x guest count. Client-sent amounts are never trusted.
- Prevent duplicate active orders: the same customer cannot book the same
  package again while an earlier booking is still active.
- Verify Stripe payments directly with Stripe before a booking can become
  Paid, and store a transaction record for every successful payment.
- Authorize every private route by role using the BetterAuth JWT issued by
  the client, verified here through JWKS.
- Provide admin and manager analytics with MongoDB aggregation pipelines.
- Answer CaterPro Assistant questions with Google Gemini, grounded in the
  real packages stored in the database.

## Tech Stack

| Area | Technology |
| --- | --- |
| Runtime | Node.js 20+, TypeScript, native ES modules |
| Framework | Express 5 |
| Database | MongoDB native driver, database name `CaterPro` |
| Authentication | BetterAuth JWT from the client, verified with `jose` through JWKS |
| Payments | Stripe SDK - server-side Checkout session verification |
| AI | Google Gemini through `@google/genai` |
| Config | `dotenv`, CORS restricted to the client origin |

## Architecture

The server is modular: one folder per business area under `src/modules`, each
with a single route file holding its handlers, following a plain Express style
with collections as constants and a short comment above each route group.

```text
caterpro-server/
|-- scripts/
|   `-- seed.ts               Seed categories and packages
|-- src/
|   |-- app.ts                Express app and middleware setup
|   |-- config/               Server startup and database connection
|   |-- middlewares/          verifyToken (JWKS) and named role middlewares:
|   |                         verifyCustomer, verifyManager, verifyAdmin
|   |-- modules/
|   |   |-- admin/            Platform stats, users, bookings, transactions
|   |   |-- ai/               CaterPro Assistant chat (Gemini)
|   |   |-- booking/          Booking lifecycle and duplicate prevention
|   |   |-- category/         Category CRUD
|   |   |-- contact/          Contact messages
|   |   |-- home/             Home stats, featured packages, testimonials
|   |   |-- package/          Packages with embedded menu items
|   |   |-- payment/          Payment verification and history
|   |   |-- review/           Customer reviews
|   |   `-- user/             Current user profile
|   |-- routes/
|   |   `-- index.ts          Central router mounted under /api
|   |-- types/                Shared TypeScript types
|   `-- utils/                Validation, pagination and response helpers
|-- package.json
|-- tsconfig.json
`-- tsconfig.build.json
```

Every response uses one envelope so the client can rely on a single shape:

```json
{ "success": true, "message": "Packages fetched", "data": [] }
```

## Data Model

| Collection | Contents |
| --- | --- |
| `user`, `session`, `account`, `verification`, `jwks` | BetterAuth authentication data, including the user role |
| `categories` | Catering categories with image and description |
| `packages` | Fixed price-per-person packages with menu items embedded inside each package |
| `bookings` | Booking requests with status workflow, guest count and backend-calculated total |
| `payments` | Verified transaction records with unique transaction IDs |
| `reviews` | Star ratings and reviews from completed, paid bookings |
| `contactMessages` | Messages submitted from the contact page |

Menu items live inside the package document - there is no separate menu
collection or menu page, matching the fixed-package model.

## API Routes

Base URL: `http://localhost:5000/api` in development.

### Public

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Server status check |
| GET | `/home/stats` | Platform statistics for the home page |
| GET | `/home/featured-packages` | Featured packages |
| GET | `/home/testimonials` | Reviews from verified bookings |
| GET | `/categories` | All categories with package counts |
| GET | `/packages` | Packages with search, category, price and guest filters, sorting and pagination |
| GET | `/packages/:id` | Package details with full menu |
| GET | `/reviews` | Customer reviews |
| POST | `/contact` | Submit a contact message |
| POST | `/ai/chat` | CaterPro Assistant question |

### Customer

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/bookings` | Create a booking request |
| GET | `/bookings/my` | My bookings |
| GET | `/bookings/:id` | Booking details |
| PATCH | `/bookings/:id/cancel` | Cancel a pending booking |
| POST | `/payments` | Verify a Stripe session and record the payment |
| GET | `/payments/history/:userId` | My payment history |
| POST | `/reviews` | Review a completed, paid booking |
| GET | `/users/me` | My profile |
| PATCH | `/users/me` | Update my profile |

### Catering Manager

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/packages/manager/my` | My packages |
| POST | `/packages` | Create a package with menu items |
| PATCH | `/packages/:id` | Update my package |
| DELETE | `/packages/:id` | Delete my package |
| GET | `/bookings/manager/my` | Booking requests for my packages |
| PATCH | `/bookings/:id/status` | Accept, reject and advance booking status |
| GET | `/payments/manager/my` | My payments and revenue |

### Admin

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/admin/stats` | Platform overview and analytics |
| GET | `/admin/users` | Managers and customers with booking counts |
| PATCH | `/admin/users/:id` | Authorize manager, activate or deactivate, change role |
| GET | `/admin/bookings` | All bookings with filters |
| GET | `/admin/transactions` | All transactions and platform revenue |
| POST | `/categories` | Create a category |
| PATCH | `/categories/:id` | Update a category |
| DELETE | `/categories/:id` | Delete a category |
| PATCH | `/packages/:id/visibility` | Show or hide a package |
| GET | `/payments` | All payments |
| GET | `/contact` | Contact messages |
| PATCH | `/contact/:id` | Update a contact message |

## Booking and Payment Rules

- Booking status moves in order: Pending, Confirmed, Preparation,
  In Progress, Completed. Steps cannot be skipped, and only the catering
  manager changes the status.
- The platform minimum is 20 guests; a package with a higher minimum keeps
  its own minimum. Package validation also requires a minimum of at least 20.
- One active booking per customer per package. A second order for the same
  package while the first is active is rejected with HTTP 409 and an
  "already ordered" message.
- Payment is accepted only for Completed bookings, as one full payment.
  Duplicate payment for an already paid booking is rejected.
- Before saving anything, the server retrieves the Stripe Checkout session
  with its own secret key and checks that the session is paid, the amount
  equals the booking total, the currency is BDT and the session metadata
  points at this booking. Only then is the transaction stored and the booking
  marked Paid. Managers and admins have no manual Paid action.
- If the Stripe secret key is missing on the server, payment verification
  fails closed with a clear configuration error instead of trusting the
  client.

## Authentication and Authorization

Authentication itself lives in the client through BetterAuth. On sign-in the
client receives a JWT whose payload carries the user role, with audience
`caterpro-api`. This server verifies the token signature through the client's
JWKS endpoint and reads the role from the verified token. Named middlewares -
`verifyCustomer`, `verifyManager`, `verifyAdmin` - guard each route group, so
a customer token cannot reach manager or admin endpoints. Registration always
creates a Customer; manager and admin roles are granted by the admin, and
deactivated accounts are refused.

## AI Assistant

`POST /api/ai/chat` loads the real packages from MongoDB and asks Google
Gemini to recommend from that data only, so answers use real package names,
real per-person prices and correct totals for the requested guest count. If
the Gemini key is not configured or the call fails, the endpoint falls back to
a rule-based reply built from the same package data instead of erroring.

## Environment Variables

Create a `.env` file in the project root. Only the variable names are listed
here - never commit real values.

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string (the code also accepts `MONGODB_DATABASE_URI`) |
| `STRIPE_SECRET_KEY` | Yes | Stripe secret key for payment verification. Must be the same account key as the client |
| `GEMINI_API_KEY` | Yes | Google Gemini key for the CaterPro Assistant |
| `DB_NAME` | No | Database name, defaults to `CaterPro`. Must match the client exactly, including letter case |
| `CLIENT_URL` | No | Client origin for CORS and JWKS token verification, defaults to `http://localhost:3000` |
| `PORT` | No | Server port, defaults to `5000` |
| `GEMINI_MODEL` | No | Gemini model name, has a built-in default |
| `SEED_MANAGER_ID` | Seed only | Manager user ID that seeded packages belong to |

## Getting Started

```bash
git clone <server-repository-url>
cd caterpro-server
npm install
npm run dev
```

The API runs at `http://localhost:5000/api`. Check `GET /api/health` to
confirm the server is up.

Other scripts:

```bash
npm run build       # compile TypeScript to dist/
npm run start       # run the compiled server
npm run typecheck   # TypeScript check
npm run seed        # seed categories and packages (needs SEED_MANAGER_ID)
npm test            # logic tests
```

## Deployment Notes

- Deploy this server before the client, then set `CLIENT_URL` to the live
  client URL and redeploy. Without the correct `CLIENT_URL`, CORS and JWKS
  token verification fail and authenticated API calls return 401 even though
  sign-in works.
- Set `MONGODB_URI`, `STRIPE_SECRET_KEY` and `GEMINI_API_KEY` on the hosting
  platform. The Stripe key must belong to the same Stripe account as the
  client's key, or payment verification will reject every session.
- After changing any environment variable, restart the server so the new
  values are loaded.
- Keep the database name exactly `CaterPro` on both sides.

## Author

**SHORAFOT HOSHEN** - CaterPro, Assignment 10 (Category 0015).
