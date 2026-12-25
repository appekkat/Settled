# Settled

Settled is a mobile-first web app for splitting group costs in Indian rupees and settling them fairly. The web app uses React, Vite, and TypeScript. The API uses Node.js, Express, and TypeScript. Data is stored in PostgreSQL.

**Current status:** Step 6 (mobile and desktop layout, empty/loading/error states, accessibility checks) is ready. Deployment steps and README screenshots come next.

## Requirements

- Node.js 22.12 or newer (Node 24 is recommended) and npm.
- PostgreSQL 14 or newer.

## Run locally

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create a PostgreSQL role and database. You can use any username and password. This example matches `server/.env.example`:

   ```sql
   CREATE ROLE settled WITH LOGIN PASSWORD 'settled';
   CREATE DATABASE settled OWNER settled;
   ```

3. Create your local environment file and edit `DATABASE_URL` if needed:

   ```bash
   cp server/.env.example server/.env
   ```

   URL-encode special characters in the password.

   `APP_ORIGIN` is optional. Use it when a proxy changes the `Host` header, for example in a hosted deployment or a preview link. List the public web origins with commas, like `APP_ORIGIN=https://settled.example.com`. Local development at <http://localhost:3000> does not need it.

   `TRUST_PROXY` tells Express which proxy may set the client IP address. `server/.env.example` sets `TRUST_PROXY=loopback` for the local Vite proxy. See [Proxy and client IP](#proxy-and-client-ip) below.

4. Apply the database migrations:

   ```bash
   npm run db:migrate
   ```

   The migration runner applies each file in `server/migrations/` once, in filename order. It records each applied file in `schema_migrations`. Running it again prints `No pending migrations. 1 already applied.`

5. Start the API and web app together:

   ```bash
   npm run dev
   ```

   - Web app: <http://localhost:3000>
   - API health check: <http://localhost:3001/api/health> (the web app calls it through <http://localhost:3000/api/health>)

## Proxy and client IP

Rate limits use the client IP address. Express reads this address from the network connection. When a reverse proxy sits in front of the API, the proxy adds the client address in the `X-Forwarded-For` header. Express reads that header only from proxies it trusts. Without this setting, every client behind the proxy looks like the proxy, and they all share one rate-limit bucket.

`TRUST_PROXY` lists only the proxy that is really in front of the API. The API refuses to start if the value is not valid. It also rejects ranges like `0.0.0.0/0` that would trust every address.

| Value | Effect |
| --- | --- |
| not set or `false` | Trust no proxy. The API ignores `X-Forwarded-For`. This is the default. |
| `loopback` | Trust only proxies on this machine. Local development uses this because the Vite dev proxy runs on the same machine and forwards `/api`. The Vite proxy adds the browser address to `X-Forwarded-For`. |
| `10.0.0.5` or `10.0.0.0/24` | Trust only the listed proxy IP addresses or ranges. Use a comma between entries. Use this when the host gives fixed proxy addresses. |
| `linklocal` or `uniquelocal` | Trust the named private address groups. Use this only when the proxy is inside that network. |
| `1` (a hop count) | Trust that many proxies from the right of the request chain. Use this only when the API port is private and can be reached only through the host's proxy. |

Do not use `true` or a wide range. If a client can reach the API directly, it could then fake its IP and get around the rate limit. Keep the API port private in hosted deployments.

Local setup:

- `server/.env.example` sets `TRUST_PROXY=loopback`.
- `client/vite.config.ts` sets `xfwd: true` on the `/api` proxy. The Vite proxy then adds the browser address to `X-Forwarded-For` and puts it after any value the client sent. With `loopback`, the API reads the address Vite added, so a fake value on the left does not change the client IP.
- Requests to port 3001 from other machines do not come from loopback. The API ignores their `X-Forwarded-For` header.

Hosted deployment: set `TRUST_PROXY` to the hosting provider's proxy address or range. If the provider uses changing proxy addresses and the app listens on a private port, use the hop count instead. Keep the API port private. Do not set it to a value that trusts every address. The deployment section below gives the value for the recommended host.

Note for the shared workspace preview: the preview proxy reaches Vite from one internal address and does not pass the browser address. Preview visitors therefore share one rate-limit bucket. Local runs and the final hosted deployment use the real client IP.

## Check Step 6

Step 6 makes the app easy to use on a phone and on a desktop, adds clear empty, loading, and error states, and checks accessibility. These changes are in the browser UI and CSS. `npm test` still runs 88 server tests in total (10 test files).

Layout:

- On a phone (narrow screen), the group page is one column. Cards stack in this order: group name, balances, add an expense, expenses, settle up, payments, active invite links, members. There is no horizontal scroll at 390 px wide.
- On a wide screen (960 px or more), the group page uses two columns. The group name, back link, and error or loading cards span the full width. The top bar aligns with the wider two-column content.
- Main reading width is 46 rem on other pages. Buttons and links have a target of at least 44 px in height on touch screens.

Empty, loading, and error states:

- A group with no expenses shows **"No expenses yet. Add one to see who owes what."** in **Balances**, **"No expenses yet."** in **Expenses**, **"All settled up."** in **Settle up**, and **"No payments recorded yet."** under **Payment history**.
- While data loads, the page shows **"Checking your session…"**, then **"Loading expenses and balances…"**, **"Loading the settle-up list…"**, and **"Loading payments…"** with a status role.
- If the server cannot be reached, **Balances** shows an error message with a **Try again** button. **Expenses** and **Settle up** say they could not load and point to **Try again**. Clicking **Try again** loads the data again.
- A missing or private group shows a **Group not found** card with a link back to your groups. A missing page shows a **Page not found** card.

Accessibility checks (done with browser inspection and keyboard tests):

- Every page has one `<h1>`, a `main` landmark with `id="main-content"`, and heading levels that do not skip (for example `h1`, then `h2`, then `h3` under **Payments**).
- A **Skip to main content** link is the first focusable item. When focused, it is visible at the top left. Pressing Enter moves focus to `<main>`.
- Every input, select, and checkbox has a visible label. Every button has text or an `aria-label` that says what it does (for example **Edit Beach shack dinner**, **Delete Beach shack dinner**, **Use payment from Chitra Nair to Asha Rao**). The **Revoke** buttons name the link they revoke.
- Form errors use `aria-invalid="true"` and `aria-describedby` to link the field to its error text. Error messages use `role="alert"`.
- Focus outlines stay visible, and text uses dark colours on light backgrounds for contrast.
- The browser tab title is **Settled**.

Default date check:

- The **Date** box in **Add an expense** starts with the user's local calendar date, not the UTC date. `todayAsInput()` in `client/src/components/ExpensesPanel.tsx` uses the local `getFullYear()`, `getMonth()`, and `getDate()` methods. A browser test with an emulated UTC+14 timezone (`Pacific/Kiritimati`, 11:00 UTC) and a UTC-11 timezone (`Pacific/Pago_Pago`) confirmed the box shows the local date when it differs from UTC.

With `npm run dev` running:

1. Open a group page at 390 px wide in the browser's device toolbar. Scroll through the page: it is one column and does not scroll sideways.
2. Widen the window to 1280 px. The group page shows two columns, and the top bar lines up with the cards.
3. Reload the page with the network slowed in developer tools to see the loading messages. Stop the API process and reload to see the error message and **Try again**. Start the API and click **Try again**.
4. Press Tab once after a page load. **Skip to main content** appears. Press Enter and check that focus moves to the main content.
5. Open **Add an expense** and click **Add expense** with empty fields. The fields show errors and the fields point to their error text for screen readers.

## Check Step 5

Step 5 adds a simplified settle-up list, recorded payments, and payment history. Balances now include payments: `net = paid - owed + payments sent - payments received`.

- `npm test` runs 88 server tests in total. Step 5 adds:
  - 5 settle-up tests: no transfers when all balances are zero; largest debtor pays largest creditor; several people settled in a few payments; ties by join order; every balance clears with at most one payment fewer than the number of people.
  - 8 payment tests: sign-in required; empty settle-up list; recording payments updates balances and shortens the settle-up list; payments stay when expenses change later; any amount between two members allowed; input checks save nothing; non-members get 404 and cannot record; Origin check on recording a payment.
- With `npm run dev` running, open a group with expenses and at least two members:
  1. The **Settle up** card lists who pays whom to clear all balances with the fewest payments. For three people who each owe ₹30 to Asha, it shows **Ben pays Asha ₹30.00** and **Chitra pays Asha ₹30.00**.
  2. Click **Use this payment** on a suggestion. The **Payments** form fills with that payer, receiver, and amount. Click **Record payment**. The balances update, the settle-up list gets shorter, and the payment appears under **Payment history**.
  3. Record the next suggested payment. When all balances are zero, **Balances** shows **Settled** for everyone and **Settle up** says **"All settled up."**
  4. You can also record any other payment between two different members by choosing **From**, **To**, and an amount. The amount must be more than zero. A payment from a person to themself is rejected.
  5. Record a payment, then edit or delete an expense. The payment stays in history and in the balances. The settle-up list recalculates.
  6. A signed-in person who is not in the group gets `404` with code `group_not_found` for the settle-up list, the payment history, and recording a payment.

Settle-up and payment rules:

- The settle-up list is made on read from the current balances. Each round matches the largest debtor (most negative balance) with the largest creditor (most positive balance) and moves the smaller of the two amounts. It repeats until every balance is zero. Ties go to the first person in join order, then user id.
- Any member can record a payment between any two different group members. Any amount from 1 paise to ₹1,00,00,000 is allowed. The session user is saved as `recordedBy`.
- Recorded payments are stored in the `settlements` table and stay even if expenses change later.
- Payment history is newest first. Each row shows who paid, who received, the amount, who recorded it, and when.
- API routes: `GET /api/groups/:groupId/settle-up`, `GET/POST /api/groups/:groupId/payments`. A missing session gets `401`. Non-members get `404` with code `group_not_found`. Bad payment input gets `400` with code `validation_error` and field messages.

## Check Step 4

Step 4 adds two more split methods to the expense form: exact amounts and percentages. The API accepts them through `splitMethod` and `splits`.

- `npm test` runs 88 server tests in total. Step 4 adds:
  - 5 expense tests: exact split whose shares add up to the total; bad exact splits rejected; percentage split where leftover paise go to the largest remainder; bad percentages rejected; changing the split method while editing.
  - 6 split tests: exact shares kept in join order; percentage floors with leftover paise to the largest remainder (ties by join order); shares always add up to the total for many amounts and percentages; bad percentages rejected.
- With `npm run dev` running, open a group and try the **Split method** box:
  1. **Exact amounts**: tick the people who share the cost and type a rupee amount for each. The form shows **Left to assign** or **Over by** as you type. If the shares do not add up to the total, the form says so and does not save. Click **Add expense**. The list shows **Exact amounts** and each share. Balances update.
  2. **Percentages**: type a percentage for each ticked person, with up to 2 decimals, for example `33.33`, `33.33`, `33.34`. The form shows what is left to assign. Percentages must add up to `100.00%`. Click **Add expense**. For ₹10 (1000 paise) and `33.33`, `33.33`, `33.34`, the shares are `₹3.33`, `₹3.33`, `₹3.34`. The last one gets the extra paise because it has the largest remainder.
  3. Edit an expense and switch its split method. The form fills with the current shares for that method. Save and check that the list and balances update.

Split rules:

- **Exact amounts:** each chosen person gets the rupee amount you type, in whole paise. Each share must be more than zero. The shares must add up to the total.
- **Percentages:** the form reads your percent text into whole basis points (`33.33%` = `3333`). The server stores `percentBp`, from `1` to `10000`, and the percentages must add up to `10000`. Each share starts at `floor(total × percentBp / 10000)`, using integer maths only. Leftover paise go one each to the largest fractional remainders. Ties go to the first person in join order. Each share must be at least 1 paise.
- Editing replaces the split method and all its splits. The API body for exact and percentage splits uses `splits` instead of `participantIds`. The response always includes `sharePaise` and `percentBp` (`null` for equal and exact splits).

## Check Step 3

- `npm test` runs 88 server tests in total. Step 3 adds:
  - 11 expense tests from Step 3: add, edit, and delete an expense; date field; payer choice, including a payer outside the split; participant choice; equal split shares that add up to the total; balances in paise; input checks; unknown expense gets 404; non-members cannot read or change expenses or balances and get 404; Origin check on expense changes.
  - 3 transaction tests: work is committed or rolled back on one connection; an expense and its splits save in one transaction; a failed split insert rolls back the expense.

With `npm run dev` running, sign in and open a group with at least two members (see [Check Step 2](#check-step-2) to make a group and add members):

1. The group page shows **Balances** with **"No expenses yet. Add one to see who owes what."**, an **Add an expense** form, and **Expenses** with **"No expenses yet."**
2. In **Add an expense**, type a description and an amount, for example `1000` or `1000.50`. The date box starts with today. Choose who paid. Untick people to change who shares the cost. Click **Add expense**.
3. **Expenses** lists the new expense with its date, who paid, the amount, and each person's share. **Balances** shows **"Gets back"** in green for people who paid more than their share, and **"Owes"** in red for people who paid less. The amounts add up to zero.
4. Equal split with leftover paise: add `100` split between three people. The shares are `₹33.34`, `₹33.33`, and `₹33.33`, in member join order. The first person who joined gets the extra paise.
5. Payer outside the split: choose Asha as **Paid by**, untick Asha, and keep Ben and Chitra ticked. Asha gets back the full amount and Ben and Chitra owe half each.
6. Click **Edit** on an expense. The form fills with its values and the heading changes to **Edit expense**. Change the amount, date, payer, or people, then click **Save changes**. The list and balances update. Any member can edit or delete any expense in the group.
7. Click **Delete** and confirm. The expense disappears and the balances update.
8. Checks on the form: a bad amount like `12.345` or `abc` shows **"Enter an amount like 1250 or 1250.50, up to ₹1,00,00,000."** An empty description or no chosen people shows an error under that field. The server repeats these checks and returns `400` with code `validation_error`.
9. Non-members cannot see or change expenses. A signed-in person who is not in the group gets `404` with code `group_not_found` for the expense list, adding an expense, editing, deleting, and balances. The tests cover this.

Expense and money rules:

- Money is integer paise everywhere in the app and database. The browser reads rupee text like `1250.50` into paise with integer string maths. It never uses floating-point maths for money.
- The API accepts `amountPaise` as a whole number. The limit is `1000000000` paise (₹1,00,00,000) for one expense.
- The server always calculates the shares. The browser cannot send its own share amounts.
- Equal split: `base = total // people` and the leftover paise go one each to the first people in member join order. Each share is at least 1 paise, so the amount must be at least 1 paise per person.
- The payer must be a group member and can be outside the split. Every chosen participant must be a group member. The same person cannot be chosen twice.
- `expenseDate` is a calendar date in `YYYY-MM-DD` form, from 1900 to 2100. It stays the same in every time zone. `createdAt` and `updatedAt` record when the row was entered or changed.
- Saving an expense and its splits happens in one database transaction. Editing replaces the expense row and all its splits in one transaction. If a split fails, the whole change rolls back.
- Balances are calculated on read as paid minus owed for each member, in paise. Positive means the member gets money back. The balances of all members add up to zero. The formula will add recorded payments in Step 5.
- Any member can add, edit, and delete any expense in their group.
- API routes: `GET/POST /api/groups/:groupId/expenses`, `PUT/DELETE /api/groups/:groupId/expenses/:expenseId`, and `GET /api/groups/:groupId/balances`. A missing session gets `401`. An unknown or malformed expense gets `404` with code `expense_not_found`.

## Check Step 2

- `npm test` runs 64 server tests in total. Step 2 adds:
  - 13 group and invite tests: create and list groups, group name checks, reusable links, several members joining with one link, any member can see and revoke active links, expired and revoked links rejected, non-member access gets 404, invite preview needs sign-in and shows only the group name, Origin check on group changes.
  - 4 trust proxy tests: spoofed `X-Forwarded-For` is ignored when no proxy is trusted, the address added by the trusted loopback proxy is used, an unlisted proxy is not trusted, and a hop count works.

With `npm run dev` running, use private windows or two browsers so each person has their own session:

1. Open <http://localhost:3000/signup> and create an account as Asha. The app opens `/groups` and shows **"No groups yet."**
2. Click **Create a group**, type `Goa Trip`, and click **Create group**. The group page shows **"Goa Trip"**, **1 member**, and **"No active invite links."**
3. Click **Create invite link**. The page shows the full link once in a box with a **Copy link** button. The **Active invite links** card shows when the link was created, when it expires (7 days later), and a **Revoke** button.
4. In a private window, create an account as Ben and open the invite link. Because you are signed out, the app asks you to sign in or create an account. After sign-in, the invite page shows only the group name: **"Join Goa Trip"**. Click **Join group**. Ben now sees the group page with Asha and Ben in **Members**, and `/groups` lists **Goa Trip** with **2 members**.
5. Reusable link: in a third private window, create an account as Chitra and open the same link (before it is revoked). Chitra can join too. **Members** then shows three people.
6. Any member can see and revoke active links. As Ben or Chitra, open the group page and click **Revoke** in **Active invite links**. The list shows **"No active invite links."** Open the old link again: the page says **"Invite link not valid"**.
7. Non-member access: sign in as a person who is not in the group and open `/groups/<group-id>`. The page says **"Group not found"**. The API also returns `404` with code `group_not_found` for group details, the active invite list, creating an invite, and revoking an invite.
8. Expired link: this is covered by `npm test`. To see it locally without waiting 7 days, run this against your local database and then open an active invite link:

   ```sql
   UPDATE group_invites
   SET created_at = now() - interval '8 days', expires_at = now() - interval '1 day'
   WHERE revoked_at IS NULL;
   ```

   The link then shows **"Invite link not valid"** and drops off the active invite list. This changes local data only. Revoke is the normal way to stop a link early.

Invite rules:

- A link is reusable. One valid link adds any number of new members until it expires (7 days after creation) or any member revokes it.
- The raw token appears only in the link and in the response that creates it. The server stores only a SHA-256 hash. So the full link shows once when it is created. The active list shows each active link's creation and expiry times so any member can revoke it. To share a link again, create a new one.
- The invite preview needs a signed-in account and shows only the group name before joining.
- All members have equal rights: view members, create links, view active links, and revoke links.
- Joining through a link for a group you are already in is safe. It does not add you twice.
- Non-members get `404` for group data. The API does not reveal that the group exists.

## Check accounts (Step 1)

The account tests are part of `npm test`. They cover:

- sign-up, password hashing with Argon2id, and the session cookie flags
- duplicate emails (including capital letters)
- wrong passwords and unknown emails
- input validation and logout
- rate limits on sign-up and login, with the client IP taken from the trusted proxy only
- rejection of a missing or different `Origin` header
- acceptance of an `APP_ORIGIN` entry when a proxy changes the `Host` header

With `npm run dev` running:

1. Open <http://localhost:3000>. With no session, the app opens `/login`.
2. Create an account on `/signup`. The app signs you in.
3. Reload the page. You stay signed in.
4. Open the browser developer tools, then **Application → Cookies**. The cookie `settled_session` has `HttpOnly` and `SameSite=Lax`. It has no `Secure` flag in local development. Set `NODE_ENV=production` to add `Secure`.
5. Click **Log out**. The app returns to `/login`. A reload does not sign you in again.
6. On `/login`, type the same email with a wrong password. The page says **"Email or password is not correct."**
7. On `/signup`, type the same email again. The email field says **"This email is already registered."**
8. To see the `Origin` check, send a request that changes data from another origin:

   ```bash
   curl -i -X POST http://localhost:3001/api/auth/login \
     -H 'Content-Type: application/json' \
     -H 'Origin: https://evil.example' \
     -d '{"email":"you@example.com","password":"your password"}'
   ```

   The API answers `403` with code `invalid_origin`. A request with no `Origin` header also gets `403`. A browser sends the correct `Origin` header by itself. Command-line tools must send it, for example `-H 'Origin: http://localhost:3001'`. The API also accepts an `Origin` that matches `Host`, or one listed in `APP_ORIGIN`.
9. Rate limits: one client IP can make 10 sign-ups per hour and 10 login attempts per 15 minutes. More attempts get `429` with code `rate_limited`. The counters live in the API process memory, so a restart clears them.

Account rules:

- A password must have 8 to 128 characters. The server stores only an Argon2id hash.
- A session lasts 30 days. The cookie holds a random token. The database stores only a SHA-256 hash of that token.
- Sessions, emails, and passwords are checked on the server. The server never trusts the browser.

## Project layout

```text
client/                         React + Vite web app
  src/                          App code and styles
  src/components/               App header, group cards, expenses panel
  src/pages/                    Sign-up, login, groups, group, join screens
  src/money.ts                  Rupee text to paise and back, integer maths only
server/                         Express API
  migrations/                   SQL migrations, applied in filename order
  src/app.ts                    Express app, health route, JSON fallbacks
  src/index.ts                  Server entry point
  src/config.ts                 Environment validation (APP_ORIGIN, TRUST_PROXY)
  src/auth/                     Accounts, sessions, validation, Origin check
  src/groups/                   Groups, invite links, validation, membership guard
  src/expenses/                 Expenses, splits, validation, balances, payments
  src/settlements/              Settle-up list, payment validation and routes
  src/db/pool.ts                PostgreSQL connection pool
  src/db/migrate.ts             Migration runner
  tests/                        Vitest tests
```

## Schema notes

- Money is stored as integer paise in `bigint` columns. Rupee values never use floating-point maths.
- `expenses.expense_date` is the calendar date the expense was paid. `created_at` is the time the row was entered.
- Invite links are reusable: one valid link can add more than one new member. A link is valid until it expires (or is revoked). The database stores only a hash of each link token. Step 2 uses the `groups`, `group_members`, and `group_invites` tables already created in Step 0.
- Group members have equal rights. The app uses the `expenses`, `expense_splits`, and `settlements` tables from Step 0. Balances are calculated on read as paid minus owed plus payments sent minus payments received; no balance is stored.
- Expense shares are stored as integer paise. Each split row links to its expense and to a group member, so a split cannot point to a person outside the group. Deleting an expense deletes its splits.
- Database constraints check positive amounts, the per-expense cap of 1,000,000,000 paise (₹1 crore), valid split methods, distinct payment parties, and that people on an expense or payment belong to the group.

## Approved plan changes

- **Expense date:** added `expenses.expense_date` and a matching form field will come with the expense form.
- **Reusable invite links:** changed the invite flow so one link can invite several people until it expires. Members can see active invite links and revoke them. Because only a hash is stored, the full link shows once at creation, and the active list shows its dates with a Revoke button.
- **Step 1:** add rate limits for sign-up and login. Set the session cookie to `HttpOnly`, `Secure` in production, and `SameSite=Lax`. Check the `Origin` header on requests that change data.
- **Step 2:** add `TRUST_PROXY` so rate limits read the real client IP behind the proxy in use. Only the configured proxy is trusted, so clients cannot fake their IP. See [Proxy and client IP](#proxy-and-client-ip).
- **Final step:** deploy with a hosted PostgreSQL database and complete this README with setup steps and screenshots.

## Build steps

- [x] Step 0: workspace, database migration runner, health route, test runner
- [x] Step 1: accounts, sessions, validation, rate limits, Origin check, cookie flags, sign-up and login screens
- [x] Step 2: groups, reusable invite links (members can see and revoke active links), join flow, membership guards, trusted client IP for rate limits
- [x] Step 3: expenses (add, edit, delete, date, payer, participants), equal split, balances in ₹, transaction for expense and splits, split tests
- [x] Step 4: exact and percentage splits, split tests
- [x] Step 5: settle-up list and recorded payments, payment history, settlement tests
- [ ] Step 6: responsive and state polish, deployment with hosted PostgreSQL, README with screenshots
