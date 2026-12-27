# CaterPro - Server

Express and TypeScript API for CaterPro, a catering service management
platform with Admin, Catering Manager and Customer roles. Packages have
a fixed price per person with menu items inside each package. Bookings
move Pending, Confirmed, Preparation, In Progress, Completed, and the
customer pays the full amount by Stripe only after completion, verified
on this server.

This version (2026-12-27) is written in a simple HireLoop-style structure: plain Express, collections as consts (`users`, `packages`, `bookings`, `payments`), comments like `// bookings related apis`, Stripe SDK for payment verification, no helmet or rate-limit. Earlier v3 fixes three audit gaps: (1) payment saving
now verifies the Checkout Session with Stripe itself - set
`STRIPE_SECRET_KEY` (same Stripe account as the client) in `.env`, or
`POST /api/payments` fails closed with 503 and saves nothing; a
made-up session id, an unpaid session, a wrong amount/currency, or a
session for another booking is rejected. (2) The seed no longer
resets `managerId`, `rating`, `totalBookings` or `totalReviews` on
re-run, and `SEED_MANAGER_ID` assigns seeded packages to a real
manager. (3) `GET /api/packages` accepts several comma-separated
categories plus a `featured` sort, used by the client v6 public
packages page backend search/filter/sort/pagination.

Server v2 (2026-12-24, `caterpro-server-v2.zip`) adds one module on top
of v1: contact messages (`POST /api/contact` public, admin
`GET /api/contact` and `PATCH /api/contact/:id`), used by the client v5
contact form and footer newsletter. No other endpoint changed, so v1
clients keep working; client v5 needs v2 only for the contact form.

The code follows the MentorLagbe server pattern: Express 5, TypeScript
ESM, native MongoDB driver, one file per module
(`src/modules/<name>/<name>.route.ts`), central router under `/api`,
`verifyToken` plus named role middleware (`verifyCustomer`, `verifyManager`, `verifyAdmin`) - role comes from the JWT token, `HttpError` plus
`asyncHandler`, and manual validation helpers. BetterAuth runs in the
client app, so this server only verifies the JWTs it issues through
the client JWKS endpoint.

## Tech

- Node.js, Express 5, TypeScript (ESM, NodeNext)
- MongoDB native driver (no Mongoose, no Prisma)
- jose for JWKS JWT verification
- helmet, cors, express-rate-limit
- Stripe payment verification on save (checkout runs in the client)
- Gemini API for the CaterPro Assistant, with a rule-based fallback

## Setup

```bash
npm install
cp .env.example .env
```

Fill in `.env`:

| Variable | Value |
| --- | --- |
| `PORT` | `5000` |
| `MONGODB_URI` | Your MongoDB Atlas connection string |
| `DB_NAME` | `CaterPro` |
| `CLIENT_URL` | `http://localhost:3000` locally, your live client URL in production |
| `GEMINI_API_KEY` | Optional. Without it the assistant answers from database results |
| `GEMINI_MODEL` | `gemini-2.0-flash` |
| `STRIPE_SECRET_KEY` | Required for payment saving. Same Stripe account secret key as the client. Missing = `POST /api/payments` returns 503 and saves nothing |
| `SEED_MANAGER_ID` | Optional, seed only. Real manager user id to assign seeded packages to |

Seed the database (5 categories, 18 packages, indexes). The seed is
idempotent, so running it again is safe: existing packages keep their
`managerId`, `rating`, `totalBookings` and `totalReviews` (the seed
values for those fields are only used on first insert). To give the
seeded packages to a real manager: register that account in the
client, promote its role to `manager` (admin dashboard or Atlas
`user` collection), copy the user id, set `SEED_MANAGER_ID=<id>` in
this `.env`, then run the seed. An explicitly set `SEED_MANAGER_ID`
is applied on every seed run, so it also fixes packages seeded
earlier with the placeholder:

```bash
npm run seed
```

Run the server:

```bash
npm run dev
```

Health check: `GET http://localhost:5000/api/health`

Other scripts: `npm run build`, `npm start`, `npm run typecheck`,
`npm test`.

## Run order with the client

1. Fill this `.env`, including `STRIPE_SECRET_KEY` (same Stripe
   account as the client). Start this server on port 5000. For seeded
   packages owned by a real manager, create and promote that manager
   account first, set `SEED_MANAGER_ID`, then run the seed.
2. In the client (caterpro-client v6), set
   `NEXT_PUBLIC_API_URL=http://localhost:5000/api`,
   `NEXT_PUBLIC_DEMO_MODE=false`, plus its own `MONGODB_URI`,
   `BETTER_AUTH_SECRET` and Stripe keys. The client and this server
   must use the same MongoDB database, because BetterAuth user
   documents live there.
3. Start the client on port 3000. `CLIENT_URL` here must match the
   client origin, because JWTs are verified against
   `CLIENT_URL/api/auth/jwks` and CORS only allows that origin.
4. Register a customer in the client, book a package, then make one
   account a manager from the admin dashboard (or set `role` to
   `manager` on the user document in Atlas) to accept and advance the
   booking. Pay from the customer dashboard after Completed with the
   Stripe test card `4242 4242 4242 4242`.

Seeded packages use the placeholder `managerId` value `seed-manager`
only when `SEED_MANAGER_ID` is not set and they are first inserted. A
real manager will not see bookings for placeholder-owned packages, so
set `SEED_MANAGER_ID` as above, or create a package as the manager
for a full manager test.

## Response shape

Every response uses one envelope:

```json
{ "success": true, "message": "Packages fetched successfully", "data": [], "meta": { "page": 1, "limit": 10, "total": 18, "totalPages": 2 } }
```

Errors return `{ "success": false, "message": "..." }` with a proper
HTTP status code.

## Endpoints

Base path: `/api`

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | Public | Server health |
| GET | `/categories` | Public | Categories with aggregation packageCount |
| POST | `/categories` | Admin | Create category |
| PATCH | `/categories/:id` | Admin | Update category |
| DELETE | `/categories/:id` | Admin | Delete empty category |
| GET | `/packages` | Public | Search, category, price range, guests filter, sort, pagination |
| GET | `/packages/:id` | Public | Package details with embedded menu |
| GET | `/packages/manager/my` | Manager, Admin | Own packages including hidden |
| POST | `/packages` | Manager | Create package, managerId from token |
| PATCH | `/packages/:id` | Owner manager, Admin | Update package |
| PATCH | `/packages/:id/visibility` | Admin | Toggle visible, featured, available |
| DELETE | `/packages/:id` | Owner manager, Admin | Delete package |
| POST | `/bookings` | Customer | Create booking, total calculated on server |
| GET | `/bookings/my` | Customer | My bookings |
| GET | `/bookings/manager/my` | Manager | Bookings for my packages |
| GET | `/bookings/admin/all` | Admin | All bookings, paginated |
| GET | `/bookings/:id` | Owner, manager, admin | Booking details |
| PATCH | `/bookings/:id/status` | Owning manager | Strict status flow, reject from pending |
| PATCH | `/bookings/:id/cancel` | Customer | Cancel a pending booking |
| POST | `/payments` | Customer | Save verified Stripe transaction |
| GET | `/payments/history/:userId` | Self, Admin | Customer payment history |
| GET | `/payments/manager/my` | Manager | Manager payments and revenue list |
| GET | `/payments` | Admin | All transactions |
| GET | `/payments/:id` | Owner, manager, admin | One transaction |
| POST | `/reviews` | Customer | Review after completed and paid booking |
| GET | `/reviews` | Public | Reviews, optional packageId filter |
| GET | `/users/me` | Logged in | My profile |
| PATCH | `/users/me` | Logged in | Update profile, never role |
| GET | `/admin/stats` | Admin | Aggregation analytics |
| GET | `/admin/users` | Admin | Users, optional role and search |
| PATCH | `/admin/users/:id` | Admin | Role change, activate or deactivate |
| GET | `/admin/bookings` | Admin | All bookings |
| GET | `/admin/transactions` | Admin | All transactions |
| GET | `/home/stats` | Public | Platform numbers |
| GET | `/home/featured-packages` | Public | Featured packages |
| GET | `/home/testimonials` | Public | Top rated reviews |
| POST | `/ai/chat` | Public | CaterPro Assistant recommendations |
| POST | `/contact` | Public | Save a contact or newsletter message |
| GET | `/contact` | Admin | Contact messages, optional status filter |
| PATCH | `/contact/:id` | Admin | Mark message new, read or replied |

## Payment flow

1. Customer clicks Pay Now on a Completed booking in the client.
2. The client creates a Stripe Checkout session with the amount taken
   from this server's booking total, never from the browser.
3. After Stripe confirms payment, the client posts
   `{ bookingId, stripeSessionId, amount, currency, status, method, managerId }`
   to `POST /api/payments` with the customer JWT.
4. This server re-verifies: booking belongs to the customer, status is
   Completed, amount equals the booking total in the database,
   currency is BDT, and no successful payment exists yet. A duplicate
   returns 409 and the client treats it as already paid. It then
   retrieves the Checkout Session from Stripe with
   `STRIPE_SECRET_KEY` and requires `payment_status` paid, currency
   `bdt`, `amount_total` equal to the booking total in poisha
   (BDT x 100), and a matching `metadata.bookingId` when present.
   Missing key = 503, nothing saved. Unknown session = 400.
5. The transaction is saved and the booking is marked paid. Managers
   can never mark a booking paid by hand.

## Contact messages (v2)

`POST /api/contact` accepts `{ name, email, subject, message }` from
anyone (contact page and footer newsletter, subject `Newsletter`).
Validation: name required (max 100 chars), valid email, subject max 120
chars, message 5 to 2000 chars. Messages are saved in the
`contactMessages` collection with status `new`. The admin lists them
with `GET /api/contact?status=new` and updates status with
`PATCH /api/contact/:id` (`new`, `read` or `replied`). There is no
admin inbox page in the client yet, so read them through the API or
directly in Atlas for now.

## Booking rules

- Total is always `pricePerPerson x guestCount`, calculated here.
- Guest count must meet the package minimum, event date must be today
  or later, and the package must be visible and available.
- Status moves one step at a time. Reject only from Pending. Cancel
  only while Pending, by the customer.
- A package snapshot is stored on the booking, so later package edits
  never change booking history.
- Payment fields cannot be set through booking endpoints.

## Suggested server commits (12 or more)

1. `chore: set up express typescript esm server base`
2. `feat: add mongodb connection and health route`
3. `feat: add jwt verify token and role middleware`
4. `feat: add category api with aggregation package count`
5. `feat: add package api with search filter sort pagination`
6. `feat: add manager package create update delete with ownership`
7. `feat: add booking create with server side total calculation`
8. `feat: add booking status flow and cancel rules`
9. `feat: add stripe payment save with backend verification`
10. `feat: add payment history manager and admin transaction lists`
11. `feat: add admin analytics with aggregation pipelines`
12. `feat: add review api after completed paid booking`
13. `feat: add caterpro assistant ai chat endpoint`
14. `feat: add seed data and database indexes`
15. `docs: add server readme with endpoint table`
16. `feat: add contact message api with admin inbox`
17. `test: add contact payload validation tests`
18. `docs: document contact endpoints and client v5 pairing`
19. `fix: verify stripe checkout session on the server before saving payment`
20. `fix: seed preserves manager ownership and counters, add SEED_MANAGER_ID`
21. `feat: multi category filter and featured sort for packages`
22. `test: stripe session verification checks`

## Deployment notes

- Deploy the server before the client, then set `CLIENT_URL` to the
  live client origin and redeploy. `vercel.json` is included and the
  app is exported for serverless use.
- Set every `.env` value in the hosting dashboard. Never commit `.env`.
- Refreshing a client route and private dashboard routes must keep
  working, so the client auth and this server CORS origin must match
  the live domains exactly.
