# SPY Salon — Security Audit & Remediation Plan (Phase 0)

> **Scope**: Existing `backend/` (Node.js/Express/MongoDB/Socket.IO) and `mobile_app/` (Flutter).  
> **Roles in codebase**: `admin`, `manager`, `receptionist`, `employee`, `customer` (multi-branch via `branchId`).  
> **Status**: Phase 0 complete (read-only audit). No code changes have been made yet.

---

## 1. STEP 1 Foundation Checklist (Existing vs. Missing)

| # | Foundation Requirement | Status | Current State & Gaps |
|---|---|---|---|
| 1 | **Folder structure** (`backend/`, `mobile_app/`) | Exists | `backend/src/`, `backend/tests/`, `mobile_app/lib/` in place. Note: `next` (`^16.3.1`) is unexpectedly in `backend/package.json`. |
| 2 | **Env validation** (`MONGO_URI`, `JWT_SECRET`, `JWT_REFRESH_SECRET` >= 64 bytes, `.env.example`, `.gitignore`) | Partial | `backend/src/server.js:9-15` checks presence of `MONGO_URI`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `CORS_ORIGIN`. **Missing**: 64-byte minimum length check, identical-secret check, placeholder check. `.env.example` and `.gitignore` exist. |
| 3 | **Express hardening** (`helmet` strict CSP, `x-powered-by` off, exact CORS allowlist, `trust proxy`, `100kb` JSON limit, `hpp`, rate limit) | Partial | `helmet()` is used (`server.js:58-61`), **but** `contentSecurityPolicy: false`, CORS allows LAN/localhost IPs even in production (`server.js:70-85`), `trust proxy` is not set, `express.json({ limit: '50mb' })` is 500x too large (`server.js:89-90`), `hpp` is missing, and global rate limit is `50000` reqs/15m (`server.js:97`). |
| 4 | **Auth module** (bcrypt 12, min 8 chars, `select: false`, HS256 pinned 15m JWT with `id`+`tokenVersion`, hashed/rotated refresh tokens, `protect` + `requireRole` from DB, `changePassword` w/ current password) | Partial | `bcryptjs` cost is 10 (`User.js:161-172`), min password length is 6 (`User.js:23-28`), `resetPasswordToken`/`resetPasswordExpire` lack `select: false` (`User.js:46-47`), JWT has no `algorithms: ['HS256']` pin or `tokenVersion` (`authService.js:25-38`), `RefreshToken` stores **plaintext** `token` alongside `tokenHash` (`authService.js:98-99`), `changePassword` does not verify `currentPassword` (`authController.js:111-127`). |
| 5 | **Access control helpers** (`scopeToOwner`, `scopeToTenant` / `branchId`, 404 on cross-user/tenant) | Missing | No centralized `scopeToOwner` or `scopeToBranch` helpers. Several endpoints accept `req.query.userId`/`email`/`phone` (IDOR) or omit `branchId` scoping for `manager`/`receptionist`. |
| 6 | **Validation** (`zod` `.strict()` for body/params/query, ObjectId validation) | Missing | Uses custom regex/helper `validateRequest.js` (no `zod` `.strict()`). ObjectId validation is ad-hoc. |
| 7 | **Errors & structured logging** (`pino` w/ redaction, production error handler `{ success: false, message, requestId }`, audit log) | Partial | `ActivityLog` model exists. **Missing**: `pino` structured logger with secret/PII redaction (currently `morgan('dev')`), `requestId` in error responses (`errorHandler.js:7-42`). |
| 8 | **Security test harness** (Jest + Supertest + `mongodb-memory-server` + auto-route 401 test) | Partial | `mongodb-memory-server` and `supertest` are in `devDependencies`, and 6 standalone scripts exist in `backend/tests/`, **but** no Jest/Vitest runner, no `npm test` script, and no automated route-auth 401 test. |
| 9 | **CI** (lint, typecheck, tests, `npm audit --audit-level=high`, `gitleaks`) | Missing | `.github/workflows/` does not exist. |
| 10 | **Flutter base** (`flutter_secure_storage`, Bearer + 401 refresh, release config: no cleartext, no user CAs, obfuscation) | Partial | Bearer + 401 refresh exists in `api_service.dart:213-334`. **Missing**: `flutter_secure_storage` (tokens stored in plaintext `SharedPreferences`), `isMinifyEnabled = true` / `isShrinkResources = true` in `build.gradle.kts:52-58`, and `build.gradle.kts` falls back to debug signing if `key.properties` is missing. |

---

## 2. Complete Route Inventory

### Auth Routes (`/api/v1/auth`) — `backend/src/routes/authRoutes.js`
| Method | Path | Auth | Role | Ownership / Tenant Scoping |
|---|---|---|---|---|
| POST | `/api/v1/auth/register` | Public (`loginLimiter`) | None | Forces `role: 'customer'` |
| POST | `/api/v1/auth/login` | Public (`loginLimiter`) | None | Email/empCode lookup |
| POST | `/api/v1/auth/send-otp` | Public (`otpSendLimiter`) | None | Identifier lookup |
| POST | `/api/v1/auth/verify-otp` | Public (`otpVerifyLimiter`) | None | Identifier + OTP |
| POST | `/api/v1/auth/forgot-password` | Public (`otpSendLimiter`) | None | Email lookup |
| POST | `/api/v1/auth/reset-password` | Public (`otpVerifyLimiter`) | None | Email + OTP |
| POST | `/api/v1/auth/refresh` | Public | None | Refresh token hash |
| POST | `/api/v1/auth/logout` | Public | None | Refresh token |
| POST | `/api/v1/auth/change-password` | `protect` | Any | `req.user._id` |
| DELETE | `/api/v1/auth/account` | `protect` | Any | `req.user._id` |
| GET | `/api/v1/auth/me`, `/profile` | `protect` | Any | `req.user` |
| PUT | `/api/v1/auth/profile` | `protect` | Any | `req.user._id` |
| GET | `/api/v1/auth/sessions` | `protect` | Any | `req.user._id` |
| POST/DELETE | `/api/v1/auth/sessions/logout-all` | `protect` | Any | `req.user._id` |
| DELETE | `/api/v1/auth/sessions/:sessionId` | `protect` | Any | `req.user._id` |

### Public Routes (`/api/v1`) — `backend/src/routes/publicRoutes.js`
| Method | Path | Auth | Role | Ownership / Tenant Scoping |
|---|---|---|---|---|
| GET | `/api/v1/landing-settings`, `/public/landing-settings` | Public | None | Global |
| GET | `/api/v1/services`, `/services/:id`, `/specialists`, `/reviews`, `/branches`, `/offers` | Public | None | Global |
| POST | `/api/v1/reviews` | Public | None | None |
| GET | `/api/v1/appointments/booked-slots` | Public | None | Global |
| POST | `/api/v1/appointments/public-book` | Public | None | None |
| POST | `/api/v1/contact` | Public | None | None |

### User & Profile Routes (`/api/v1/user`, `/api/v1/user/profile`)
| Method | Path | Auth | Role | Ownership / Tenant Scoping |
|---|---|---|---|---|
| GET | `/api/v1/user/appointments` | `optionalAuth` | None | **BROKEN**: accepts `req.query.userId/id/email/phone/name` |
| GET | `/api/v1/user/history` | `protect` | Blocks `admin`/`employee` | **BROKEN**: accepts `req.query.userId/id/email/phone/name` |
| POST | `/api/v1/user/appointments/:id/reschedule` | `protect` | Any | Owner (`customerId`/email/phone) or `admin` |
| POST | `/api/v1/user/appointments/:id/cancel` | `protect` | Any | Owner (`customerId`/email/phone) or `admin` |
| GET | `/api/v1/user/membership` | `protect` | Any | `req.user` |
| GET/PUT | `/api/v1/user/notifications`, `/read`, `/clear` | `protect` | Any | `req.user` |
| POST/DELETE | `/api/v1/user/profile/avatar` | `protect` | Any | `req.user._id` |
| PUT | `/api/v1/user/profile/details`, `/change-password` | `protect` | Any | `req.user._id` |
| GET/POST | `/api/v1/user/profile/packages`, `/packages/book` | `protect` | Any | `req.user._id` |
| DELETE | `/api/v1/user/profile/account` | `protect` | Any | `req.user._id` |

### Admin Routes (`/api/v1/admin`) — `backend/src/routes/adminRoutes.js`
All routes use `protect` + `authorize('admin', 'manager', 'receptionist')`:
- Landing settings, analytics, activity-logs, notifications, export (`GET /export/:module`)
- CRUD: offers, employees, customers, services, memberships, appointments, leaves, attendance, reviews, payrolls, transactions, enquiries.
- **Gap**: `manager` and `receptionist` are not consistently scoped to `req.user.branchId`.

### Employee Routes (`/api/v1/employee`) — `backend/src/routes/employeeRoutes.js`
All routes use `protect` + `authorize('employee', 'admin', 'manager', 'receptionist')`:
- Appointments (`GET /appointments`, `POST /appointments/walkin`, `POST /walk-in`, `PUT /appointments/:id/status`, `reschedule-respond`, `reschedule`)
- Customers (`GET/POST /customers`), Attendance (`clock-in`, `start-break`, `end-break`, `clock-out`, `GET /attendance*`), Leaves (`POST/GET /leaves*`), Payrolls (`GET /payrolls`), Bank details (`PUT /bank-details`), Calendar (`GET /calendar`).

### Membership, Invoice, Upload, Notification, WhatsApp, EnquiryTemplate Routes
- **Membership (`/api/v1/membership`)**: `GET /plans`, `GET /plan/:tier` (Public); `GET /my-membership` (`protect`, **BROKEN**: accepts `req.query.email`/`phone`); `POST /purchase` (`optionalAuth`, **no payment verification**); `POST /cancel` (`protect`); `GET /admin/analytics`, `PATCH /admin/status` (`protect` + `authorize('admin', 'manager')`).
- **Invoices (`/api/v1/invoices/:id`)**: `GET` (`protect`, role/owner/branch checked in `invoiceController.js`).
- **Upload (`/api/v1/upload`)**: `POST /single`, `POST /multiple` — **NO AUTH**.
- **Notifications (`/api/v1/notifications`)**: `GET /`, `GET /unread`, `PATCH /read-all` (`protect`); `POST /`, `POST /device-token`, `DELETE /device-token`, `PATCH /read/:id`, `DELETE /clear-all`, `DELETE /:id` — **NO AUTH**.
- **WhatsApp (`/api/v1/whatsapp`)**: `GET /status/:enquiryId`, `GET /logs`, `GET /webhook`, `POST /webhook`, `POST /send-test` — **NO AUTH**.
- **Enquiry Templates (`/api/v1/enquiry-templates`)**: `GET /` (Public); `GET/POST/PUT/DELETE /admin*` — **NO AUTH**.

---

## 3. Vulnerabilities & Planned Fixes

### Critical
1. **Unauthenticated Admin CRUD on Enquiry Templates**
   - **Location**: `backend/src/routes/enquiryTemplateRoutes.js:14-17`
   - **Exploit**: Anyone can read, create, modify, or delete admin enquiry templates without logging in.
   - **Fix**: Add `protect` and `authorize('admin', 'manager')` to all `/admin*` routes.
2. **Unauthenticated Notification Manipulation & Device Token Hijack**
   - **Location**: `backend/src/routes/notificationRoutes.js:9-15`
   - **Exploit**: Anyone can create notifications, register/delete arbitrary `device-token`s, or clear/mark-read any notification.
   - **Fix**: Add `protect` to all routes and scope queries/mutations to `userId: req.user._id` in `notificationController.js`.
3. **Unauthenticated File Upload + SVG XSS**
   - **Location**: `backend/src/routes/uploadRoutes.js:10-13`, `backend/src/middlewares/uploadMiddleware.js:12-18,24`
   - **Exploit**: Unauthenticated attackers can upload arbitrary files up to 50MB; `image/*` allows `image/svg+xml` (stored XSS) and spoofed MIME types.
   - **Fix**: Require `protect`, validate magic bytes (`file-type`), reject SVG/HTML, re-encode raster images with `sharp`, and lower size limit to 5–10MB.
4. **Public Appointment & History IDOR**
   - **Location**: `backend/src/controllers/userController.js:25-69,77-120`
   - **Exploit**: `GET /api/v1/user/appointments` (`optionalAuth`) and `GET /api/v1/user/history` (`protect`) accept `req.query.userId/id/email/phone/name`, letting anyone dump other customers' appointments.
   - **Fix**: Require `protect` on `/appointments` and derive query filters strictly from `req.user._id`, `req.user.email`, `req.user.phone`.
5. **Client-Trusted Price in Public Booking**
   - **Location**: `backend/src/controllers/publicController.js:381`
   - **Exploit**: Client can send `price: 1` (or `0`) in `POST /api/v1/appointments/public-book` and override the service price.
   - **Fix**: Always compute price server-side from `serviceDoc.discountPrice || serviceDoc.price`; ignore `req.body.price`.
6. **Unverified Membership Purchase (Payment Bypass)**
   - **Location**: `backend/src/routes/membershipRoutes.js:13`, `backend/src/controllers/membershipController.js:53-88`
   - **Exploit**: `POST /api/v1/membership/purchase` (`optionalAuth`) activates VIP membership immediately without verifying any payment.
   - **Fix**: Require `protect` and verify payment gateway signature/order status server-side before activating.

### High
7. **Unauthenticated WhatsApp Logs/Test & Unsigned Webhook**
   - **Location**: `backend/src/routes/whatsappRoutes.js:10-18`, `backend/src/controllers/whatsappController.js:36,53-62`
   - **Exploit**: Anyone can read WhatsApp logs, send test messages, or forge `POST /webhook` events; `verifyWebhook` has a hardcoded fallback token.
   - **Fix**: Protect `/status`, `/logs`, `/send-test` with `protect` + `authorize('admin', 'manager')`; verify `X-Hub-Signature-256` with `crypto.timingSafeEqual` on `POST /webhook`; remove hardcoded fallback token.
8. **Membership IDOR via Query Parameters**
   - **Location**: `backend/src/controllers/membershipController.js:92-110`
   - **Exploit**: `GET /api/v1/membership/my-membership` accepts `req.query.email`/`phone`, exposing other customers' memberships.
   - **Fix**: Query strictly by `req.user._id` / `req.user.email` / `req.user.phone`.
9. **Concurrent Double-Booking Race Condition**
   - **Location**: `backend/src/controllers/publicController.js:387-408` (and admin/employee booking)
   - **Exploit**: Non-atomic read-then-write slot check allows concurrent requests to double-book the same specialist and time slot.
   - **Fix**: Use MongoDB transactions and/or a unique partial index on `(specialistName, appointmentDate, appointmentTime)` for active statuses.
10. **OTP Weak RNG, Plaintext Logging, User Enumeration & No Attempt Limit**
    - **Location**: `backend/src/services/authService.js:139,145,249-251,254,276,301-315,458,490`
    - **Exploit**: `Math.random()` OTPs, OTPs logged to `console.log`, distinct error messages enumerate users, and unlimited OTP guesses allowed.
    - **Fix**: Use `crypto.randomInt(100000, 1000000)`, remove OTP logs, return generic messages, enforce max 5 attempts.
11. **Password Change Without Current Password**
    - **Location**: `backend/src/controllers/authController.js:111-127`
    - **Exploit**: An attacker with a stolen/unlocked session can change the password without knowing `currentPassword`.
    - **Fix**: Require and verify `currentPassword` via `user.matchPassword(currentPassword)`.
12. **Mass Assignment in Enquiry Template Update**
    - **Location**: `backend/src/controllers/enquiryTemplateController.js:68`
    - **Exploit**: Raw `req.body` passed to `findOneAndUpdate`.
    - **Fix**: Whitelist allowed fields.
13. **Mobile App Plaintext Token Storage & Debug Signing Fallback**
    - **Location**: `mobile_app/lib/services/api_service.dart:202-203,296-297,538-544`, `mobile_app/android/app/build.gradle.kts:53-57`
    - **Exploit**: Tokens stored in plaintext `SharedPreferences`; release build silently falls back to debug signing if `key.properties` is missing.
    - **Fix**: Migrate tokens to `flutter_secure_storage`; fail release builds if `key.properties` is missing; enable `isMinifyEnabled = true` and `isShrinkResources = true`.

### Medium
14. **Disabled Global/Auth Rate Limiters** (`server.js:97`, `rateLimiter.js:17-26`, `authRoutes.js:24-26`) — `50000` max, localhost/URL bypasses. **Fix**: Use `express-rate-limit` with strict limits (e.g. 5–10/15m on auth/OTP).
15. **Unescaped `new RegExp()` (ReDoS / Regex Injection)** (`authService.js:123`, `publicController.js:415-416`, `adminController.js:641,1095,1234`, `employeeController.js:39-44,893-898`). **Fix**: Escape regex metacharacters.
16. **Missing Branch Scoping for `manager`/`receptionist`** (`adminRoutes.js:9`, `adminController.js`). **Fix**: Enforce `branchId: req.user.branchId` when `req.user.role !== 'admin'`.
17. **Socket.IO Unauthenticated Handshake & Open CORS** (`utils/socket.js:10-32,53-86`). **Fix**: Reject unauthenticated handshakes (`next(new Error('Unauthorized'))`) and restrict CORS origins.
18. **RefreshToken Plaintext Storage & Unpinned JWT** (`authService.js:25-38,98-99`). **Fix**: Store only `tokenHash`, pin `algorithms: ['HS256']`, add `tokenVersion`.
19. **Express Hardening Gaps** (`server.js:58-91`): `contentSecurityPolicy: false`, LAN CORS in prod, `50mb` JSON limit, no `trust proxy`, no `hpp`, `morgan('dev')` instead of `pino` with redaction.

---

## 4. Salon-Specific Checks Summary

- **Customer booking isolation**: **FAIL** (`GET /api/v1/user/appointments` & `/history` allow querying other users via `req.query`).
- **Staff/branch isolation**: **PARTIAL** (`manager`/`receptionist` not consistently scoped to `req.user.branchId`).
- **Server-side pricing/discounts/payment status**: **FAIL** (`public-book` trusts `req.body.price`; `membership/purchase` activates without payment verification).
- **Concurrent double-booking**: **FAIL** (non-atomic read-then-write slot check).
- **OTP/reset leaks**: **FAIL** (`Math.random()`, `console.log` of OTPs, user enumeration, no attempt limit).
- **Image upload validation/re-encoding**: **FAIL** (unauthenticated, allows SVG, no magic-byte check, no `sharp` re-encoding).

---

## 5. Recommended Remediation Order

1. **Immediate (Critical)**: Lock down unauthenticated routes (`upload`, `notifications`, `enquiry-templates/admin`, `whatsapp`), fix `user/appointments` & `user/history` IDORs, enforce server-side pricing in `public-book`, and require payment verification in `membership/purchase`.
2. **Auth & Foundation (High)**: Harden `server.js` (CSP, CORS, `100kb` limit, `hpp`, `trust proxy`, `express-rate-limit`), fix OTP (`crypto.randomInt`, no logs, 5-attempt limit, generic errors), require `currentPassword` in `change-password`, pin `HS256` + `tokenVersion`, remove plaintext `RefreshToken`.
3. **Concurrency & Scoping (High/Medium)**: Add atomic double-booking protection, `branchId` scoping for `manager`/`receptionist`, `zod` `.strict()` validation, regex escaping, and Socket.IO auth.
4. **Mobile & Tests**: Migrate `mobile_app` tokens to `flutter_secure_storage`, enable R8 minification, and set up Jest + Supertest + `mongodb-memory-server` with the auto-route 401 test.

---

## 6. Permission Matrix (`Role x Action x Resource`) — Phase 1B (Updated)

> **Roles in codebase**: `admin` (platform/owner), `manager` (branch manager), `receptionist` (front-desk branch staff), `employee` (stylist/specialist), `customer` (client).

| Resource | Action | `admin` | `manager` | `receptionist` | `employee` | `customer` |
|---|---|---|---|---|---|---|
| **Appointments** (`/admin/appointments`) | Create / Reschedule / Cancel / Check-in | All branches | Own `branchId` only (404 cross-branch) | Own `branchId` only (404 cross-branch) | — (403) | — (403) |
| **Appointments** (`/employee/appointments`) | View / Mark Complete | All branches | Own `branchId` | Own `branchId` | **Own assigned only** (no revenue fields, 404 others) | — (403) |
| **Appointments** (`/user/appointments`, `/user/history`) | View own / Cancel / Reschedule | Own / Admin | — | — | — | **Own only; >= 2h before start** (configurable) |
| **Staff / Employees** (`/admin/employees`) | View / Create / Update / Delete | All branches | Own `branchId` only (404 cross-branch) | **No (403)** | — (403) | — (403) |
| **Services & Prices** (`/admin/services`) | Create / Update / Delete Prices | All branches | Own `branchId` / Global | **No (403)** (read-only `GET`) | — (403) | Read public only |
| **Offers & Coupons** (`/admin/offers`) | View / Create / Update / Delete | All branches | Own `branchId` / Global | **No (403)** | — (403) | Read public only |
| **Reports & Analytics** (`/admin/analytics`, `/export`, `/activity-logs`, `/payrolls`) | View / Export | All branches | Own `branchId` only | **No (403)** | Own payrolls only (`/employee/payrolls`) | — (403) |
| **Payments / Transactions** (`/admin/transactions`) | Record / View | All branches | Own `branchId` only | Own `branchId` only (take payments) | **No revenue (403)** | Own checkout only |
| **Customer Lists** (`/admin/customers`, `/employee/customers`) | List / Create | All branches | Own `branchId` only | Own `branchId` only | **No (403)** | — (403) |
| **Enquiry Templates** (`/enquiry-templates/admin`) | CRUD | Yes | Yes | — (403) | — (403) | Read public only (403 admin) |
| **Uploads** (`/upload/single`, `/multiple`) | Upload JPEG/PNG/WebP | Yes | Yes | Yes | Yes | — (403) |
| **Notifications & Device Tokens** (`/notifications/*`) | Read / Mark / Delete / Register | Own + Admin/All | Own + Admin/All | Own | Own | Own only (404 cross-user) |
| **Memberships** (`/membership/*`) | Create Order / Purchase / Cancel / View Own | Own + Admin analytics | Own + Admin analytics | Own only | Own only | Own only (404 cross-user) |
| **Own Profile & Password** (`/user/profile/*`, `/auth/change-password`) | Update / Change Password (requires `currentPassword`) | Own | Own | Own | Own | Own |

