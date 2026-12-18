# Buyer Connect

Customer mobile app for registered buyers (invoices, orders, enquiries, complaints, catalog, sales, and offers) plus a staff admin console in the same Ionic application.

## Stack

Angular 22 + Ionic 9 + Capacitor 8 (Android) with an Express API and SQLite (`node:sqlite`).

## Run locally

```bash
npm install
npm run start:all
```

- App: http://localhost:8100
- API: http://127.0.0.1:3000/api/health

Or two terminals:

```bash
npm run start:api
npm start
```

Open the app at http://localhost:8100 (hash routes, for example `#/login`).

## Demo credentials

For testing only: a live server (`NODE_ENV=production`) starts without these accounts and demo records (see [Live server](#live-server-production)).

| Role | Email | Password |
| --- | --- | --- |
| Super Admin | superadmin@buyerconnect.local | SuperAdmin@123 |
| Admin | admin@buyerconnect.local | Admin@123 |
| Accounts | accounts@buyerconnect.local | Accounts@123 |
| Sales | sales@buyerconnect.local | Sales@123 |
| Support | support@buyerconnect.local | Support@123 |
| Buyer | priya.sharma@acme-retail.example (or Buyer ID `BC-1001`, User ID `APP-00001`) | Buyer@123 |

Buyers can sign in with their Buyer ID (Buyer Code), app User ID or email.

Registration buyer codes (verified with a code sent to the registered email):

- `BC-2001` — valid, unused (Rahul Mehta / Northwind)
- `BC-2004` to `BC-2013` — valid, unused QA buyers. Email `buyer.registration.<number>@example.com`, for example `buyer.registration.2004@example.com` for `BC-2004`. Added at startup to any database that lacks them.
- `BC-2002` — inactive
- `BC-2003` — expired
- `BC-1001` — already linked to the demo buyer

On startup, the API adds demo records for any active, non-expired buyers whose customer sections are empty. Existing buyer records are preserved, and the sample data is not duplicated on later starts.

## First-time registration

A buyer who already exists in `buyers` creates their login in five steps: Buyer Code, buyer details, email verification, password, completed. They then log in with their registered email and password.

- The server keeps the progress in `registration_challenges`. The app holds only a random token for it (the table stores its hash), and every step is checked on the server, so a step can't be skipped. The buyer and the email address always come from that row, never from the app.
- Codes expire after 5 minutes and allow 5 wrong tries. A new code can be requested after 60 seconds, up to 5 an hour, and cancels the previous one. Only a keyed hash is stored. The `otp...` settings in the database change these limits.
- Passwords need 12 to 72 characters with uppercase, lowercase, a number and a symbol, and are stored as bcrypt hashes.
- The buyer details step shows the email with the second half of its name hidden, the mobile number with only its last 4 digits, and the buyer's sales person. The server hides them before sending: the full mobile number never reaches the app, and the full email only after the buyer confirms their details. Sales person names are sample names for now: replace `salesPersonFor` in `server/index.js` with the call to the sales person API.
- Each buyer can have one account (unique index `users_one_account_per_buyer`). Entering a registered code leads to the login screen. `buyers.registration_status` is `pending` or `completed`.

### Email and secrets

Copy `.env.example` to `.env` in the project folder, fill in the SMTP account, and restart the API. `.env` is not committed.

Without SMTP settings the API runs in test mode: it can't send email, so it shows the code on screen and prints it in the API's console. Anyone can then pass the email step, so never run it that way with real buyers. With `NODE_ENV=production`, the API refuses to send codes until SMTP is set up. The offline APK has no mail server and is always in test mode.

Escalations from Support > Escalate to MD are emailed to `ESCALATION_EMAIL` (several addresses: separate them with commas) through the same SMTP account. The email has the ticket, the buyer's details, the sales person, the problem and what happened, and replies go to the buyer. It is sent after the escalation is saved as a complaint; whether it went out is in the activity log (`escalation email` or `escalation email failed`). Without SMTP or `ESCALATION_EMAIL`, escalations are only saved, and the app doesn't tell buyers they are emailed.

Sign-in tokens are signed with `JWT_SECRET`, or with a random key the API creates in `server/data/jwt.secret`. Changing or deleting the key signs everyone out.

## Analytics: credit notes and container shipments

Analytics shows container shipments (with what is paid on each), payment outstanding by age (as of today, over all invoices), credit notes and the most bought products. Staff add the data through the API (roles with the invoices or orders permission):

- `POST /api/admin/credit-notes` `{ buyerId, creditNoteNumber, amount, reason, invoiceId?, issuedAt?, adjustedAmount? }`; `PATCH /api/admin/credit-notes/:id` `{ adjustedAmount }` records how much has been set off.
- `PUT /api/admin/orders/:id/container` `{ containerNumber, containerSize?, vessel?, blNumber?, portOfLoading?, portOfDischarge?, shippedAt?, eta?, status? }` sets the container on the order's shipment. Statuses such as Booked, Sailed, Arrived and Delivered group the containers.

Each active buyer gets demo records once (`DEMO-CN-…` credit notes, and a `DEMO-ORD-…-C1` sea-freight order with its container, invoice and advance payment), like the other demo data.

## Container tracking

Home › Quick Access › Total Containers opens `#/containers`: six summary cards (Total, On Water, Delivered, Cancelled, In Transit, ETA) that filter the list, and a searchable, sortable, paged list. Each container opens `#/containers/:id`, with its details and an 8-stage timeline (Booking Confirmed to Delivered).

- Containers are the shipments that have a container number; there is no separate table. A container's stage comes from its tracking events (`tracking_events.stage`) and its status, and all counts are worked out from these records on each request.
- On Water = departed or at sea. In Transit = every other container still on its way (at origin, at the destination port, in customs or out for delivery). ETA = containers still to arrive; a past ETA marks the container as delayed.
- `GET /api/containers?q=&status=&dateField=&from=&to=&sort=&page=&pageSize=` (buyer only) returns `{ items, total, page, pageSize, pages, summary }`. `status`: all, on_water, in_transit, delivered, cancelled, upcoming, delayed. `dateField`: booking, departure, eta. `sort`: booking_desc, booking_asc, eta_asc, eta_desc. `pageSize` up to 50.
- `GET /api/containers/:id` returns one container with its timeline, or 404 if it isn't the buyer's.
- `PUT /api/admin/orders/:id/container` also takes `containerType, bookingNumber, shippingLine, voyageNumber, currentLocation, supplierName, grossWeightKg, packages, poNumber`, and `stage` (booked, stuffed, departed, in_transit, arrived, customs, out_for_delivery, delivered, cancelled) with optional `stageAt, location, note`. A stage adds a tracking event, which the buyer also sees in Order Updates.

Each active buyer gets 11 demo containers once (`DEMO-ORD-…-C2` to `C12`), one or more at every stage, including a delayed one, one delivered late and one cancelled.

## Admin Panel: app content

Buyers, guests and staff use the same app. Staff tap **Admin Login** on the Welcome or Login screen (below Continue as Guest) and sign in with their email and password. The app then remembers Admin Login on that device (`bc_login_as` in local storage): it opens on Admin Login, and Sign out returns there. **Buyer? Log in with your Buyer ID**, Continue as Guest, or a buyer signing in switches it back.

Sign in with a staff account (for example `admin@buyerconnect.local` / `Admin@123`) to open `#/admin/dashboard`. The dashboard shows a card for each content section. Each card has its counts and a link to the section's own page: Categories (`#/admin/catalog`), Brands, About Us, Promotions, Featured Products and Exclusive Offers.

- Each page lists its items in the order buyers see them. A row can be switched on or off, moved up or down, edited or deleted. A delete is confirmed first.
- The editor checks each field as you type and shows a preview beside the form, made with the same card styles as Home. Nothing changes for buyers until **Save & publish**.
- Pictures (JPEG, PNG or WebP, up to 5 MB, checked by their bytes) are kept in `uploads/content`. A picture is deleted once nothing uses it.
- Promotions and Exclusive Offers show only while they are switched on and between their start and end dates. Admin Panel › Categories lists the main categories only, as the app shows them (no subcategories); a switched-off category hides its products. Admin Panel › Brands has a tab per category, as the catalog does: a brand shows in each category its products are in. Editing a featured product edits the product itself. Its price shows on Home only when *Show the price on Home* is on.
- Buttons and offer cards open a page of the app (`/offers`, `/tabs/catalog`, …) or a web address (`https://…`, in a new tab).
- Who may manage what follows `ROLE_PERMS` in `server/auth.js`: `catalog` for Categories, Brands and Featured Products; `content` for About Us; `sales` for Promotions; `offers` for Exclusive Offers.
- Content lives in the `brands`, `content_blocks` and `featured_products` tables, the `aboutHeading` setting, and the `categories`, `campaigns` and `offers` tables. The first start fills them with what Home showed before.
- Buyers: `GET /api/content/home` returns about, brands, live promotions, featured products and live offers. `GET /api/catalog/brands` returns the brands, and `GET /api/catalog/products?brandId=` filters products by brand.
- Staff: `GET /api/admin/content/summary`; `GET|POST /api/admin/content/:section`, `PATCH|DELETE /api/admin/content/:section/:id`, `PUT /api/admin/content/:section/order {ids}`, `POST /api/admin/content/upload` (field `image`), `PUT /api/admin/content/about/settings {heading}` and `GET /api/admin/content/featured/products?q=`. Sections: categories, brands, about, promotions, featured, offers. Invalid input returns 400 with `{ error, errors: { field: message } }`.

## Guest access

**Continue as Guest** on the Login and Welcome screens opens `#/guest/home` without an account. Nothing is created on the server, and guest mode is remembered on the device (`bc_guest` in local storage), so the app reopens on the guest home. Signing in, or **Exit guest mode** on the guest Profile, ends it.

- Pages: Home (`#/guest/home`: catalog categories, About us, featured products). Its categories are the buyer Home's round tiles (`home-tiles.scss`) and work the same way: a tile, or All, shows its products in the products section, and tapping it again goes back to the featured ones. Catalog (`#/guest/catalog`, `?category=<id>` opens a category), product details (`#/guest/product/:id`), About Us, Featured Products, Support and Profile. The guest top bar has **Login as Buyer** and a menu; on screens 1024 px wide and up, the pages are links in the bar and the bottom bar is hidden.
- Catalog and product details reuse the buyer pages with route data `guest: true`, so they have no Send enquiry, quantity or photo enquiry. Prices are never shown.
- Everything comes from the Admin Panel, so changes show for guests at once.
- Guests can't reach buyer pages: `buyerGuard` sends them to Login with a note, and the server still needs a sign-in for every buyer endpoint. Signed-in buyers and staff who open a `/guest` page go to their own home instead (`guestModeGuard`).
- Read-only endpoints that need no sign-in: `GET /api/public/home` (`about` and `featured`, with category names and no prices), `GET /api/public/products/:id` (a product in a switched-on category, with its specs and no prices), and the existing `GET /api/catalog/categories`, `/api/catalog/products` and `/api/catalog/brands`.

## Fingerprint sign-in

In the Android app, a signed-in user can turn this on in Profile > Fingerprint (it asks for the account password). After that, the sign-in screen asks for the fingerprint. It needs a phone with a fingerprint added in its settings. In the browser the option is listed, but it can't be turned on.

- The server issues a random secret for the phone (`POST /api/auth/fingerprint`) and keeps only its hash, in `fingerprint_devices`. Android encrypts the secret with a Keystore key that works only right after a fingerprint check. The account password is never stored on the phone.
- Adding a new fingerprint in the phone's settings destroys that key, so the user signs in with the password and turns it on again.
- Signing out keeps it on. A password reset turns it off on every phone. Changing the password, or signing out other devices in Active sessions, turns it off on those devices.

To try it on an emulator, add a screen lock and a fingerprint in the emulator's settings, then touch the sensor with `adb emu finger touch 1`.

## Live server (production)

Set `NODE_ENV=production` in `.env` on the live server (see `.env.example`). Then:

- **No demo data.** A new database gets the settings, the catalog's departments, the brands and About us, and one account: the first Super Admin, from `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD`. The API won't start a new database without them. It creates no demo buyers, staff accounts, orders, invoices, containers, promotions or offers, and doesn't add demo records to real buyers. The Super Admin adds staff, buyers and products in the Admin Panel. `SAMPLE_PRODUCTS=true` also adds the sample catalog products, which have made-up prices. After the first start, remove `SUPER_ADMIN_PASSWORD` from `.env`.
- **Codes by email only.** Codes are never shown on screen (see [Email and secrets](#email-and-secrets)).
- **Browser access.** Only the app (`https://localhost`), `PUBLIC_URL` and `CORS_ORIGINS` may call the API from a browser.

In every mode:

- **Limits on wrong tries** (kept in memory for 15 minutes; a restart clears them):
  - sign-in: 5 wrong passwords or PINs for one account from one address, 30 from one address, 20 for one account;
  - Forgot password: 10 requests from one address;
  - the "Don't know your code?" form: 5 from one address.
  
  Behind nginx the address comes from `X-Forwarded-For`, which the API trusts only from the same machine.
- **Private uploads.** Enquiry and complaint attachments and profile photos open only through links the API signs, which last about a week. Product, category, brand and content pictures stay public.
- **Allowed attachments:** photos, PDF, Word, Excel, plain text and CSV. Files other than pictures and PDFs are downloaded, not opened in the browser.

### Privacy Policy, Terms and account deletion

The text is in `server/legal.js`. Krishna Overseas should review it before launch; change `UPDATED` there when it changes. The contact details come from the support email and phone in the Admin Panel settings.

- The app shows it under Profile > Legal and policies, on the guest Profile, and on Welcome (`#/privacy`, `#/terms`, open to everyone).
- The API also serves public web pages for Google Play and for people without the app: `/privacy`, `/terms` and `/delete-account`.

**Deleting an account.** Buyers delete their own account in the app (Profile > Delete account) or on the `/delete-account` web page, with their password.
- **Deleted:** the app account, sign-ins, PIN and fingerprint sign-in, profile photo, preferences, notifications, recently viewed products and pending codes.
- **Kept:** the buyer record and trade records (orders, invoices, payments, enquiries, complaints, containers), which are business records. The Buyer Code can be registered again, and the activity log records the deletion.
- **Staff accounts** are removed by a Super Admin.

### nginx

nginx forwards these addresses to the API:

```nginx
location /api/          { proxy_pass http://127.0.0.1:3100; include proxy_params; client_max_body_size 50m; }
location /uploads/      { proxy_pass http://127.0.0.1:3100; include proxy_params; }
location = /privacy        { proxy_pass http://127.0.0.1:3100; include proxy_params; }
location = /terms          { proxy_pass http://127.0.0.1:3100; include proxy_params; }
location = /delete-account { proxy_pass http://127.0.0.1:3100; include proxy_params; }
```

`proxy_params` sends `X-Forwarded-For`. Everything else serves the web build (`npm run build:prod`, `dist/buyer-tracker-mobile/browser`).

## Android

### Offline APK (no server, no Wi-Fi)

`npm run apk` builds an APK that runs the API inside the app, so it works with no server, Wi-Fi or internet. Anyone can install it and sign in with the demo credentials above.

```bash
npm install
npm run apk
```

The APK is written to `dist/apk/BuyerConnect-offline.apk`. Building needs the Android SDK and a JDK. `android/local.properties` must point at the SDK, for example `sdk.dir=C:/Users/<you>/AppData/Local/Android/Sdk` (use forward slashes), or set `ANDROID_HOME`.

How it works:

- `npm run build:offline-api` bundles `server/index.js` (the same API code) with browser versions of Express, `node:sqlite`, multer and the other Node-only modules (`offline-api/shims`). It writes `src/app/offline/offline-api.js`, plus `src/app/offline/seed.sqlite`, the demo database a fresh install starts from. Both files are generated. Run it again after you change server code (`npm run apk` does this for you).
- The `offline` build configuration (`ng build --configuration production,offline`) swaps in `src/app/core/local-backend.offline.ts`. That file starts the API at launch on SQLite in WebAssembly (sql.js) and answers `/api` calls in the app.
- Data is saved in the phone's app storage and survives restarts. Uploaded photos are stored in the same database. Each phone has its own data, and nothing is synced to the PC or to other phones. Uninstalling the app or clearing its storage resets it to the demo data.

To try the offline build in a browser without the API server, run `npm run start:offline` and open http://localhost:8100.

### Online APK (shared server)

The online build uses the live server at `NATIVE_API_BASE_URL` in `src/app/core/api-base.interceptor.ts` (`https://buyerconnect.automationbysj.site`). Build it with:

```bash
npm run apk:online
```

Install `dist/apk/BuyerConnect-online.apk`. It works once the live server answers at that address over `https`. The app allows no plain `http` traffic, so a test server on the office Wi-Fi (`http://...:3000`) won't work with it: use the offline APK for testing instead.

To open the project in Android Studio, run `npm run cap:sync` (offline) or `npm run cap:sync:online`, then `npm run cap:open`.

The version is `1.0.0`. Keep it the same in `package.json`, `src/app/core/app-info.ts` and `versionName` in `android/app/build.gradle`. Raise `versionCode` there for every release uploaded to Google Play.
