# University Technology Festival

A full-stack festival management application for a three-day university technology program. The React client provides role-based workspaces, while a Node.js/Express API enforces permissions and business rules against MongoDB.

## Live deployment

- **Website:** https://university-technology-festival-nu.vercel.app
- **API base:** https://university-technology-festival-nu.vercel.app/api
- **Health:** https://university-technology-festival-nu.vercel.app/api/health
- **Repository:** https://github.com/habibhan099/university-technology-festival

The current production deployment uses the Vercel application and MongoDB Atlas database. The API health endpoint is intentionally database-independent, while festival, event, account, and role operations use MongoDB.

## Task 3 / P36 functionality

Task 3 implements the complete festival lifecycle described in `CSC336_Task_3_P36.pdf`.

### Public visitors

- Browse published workshops and competitions.
- Filter by search text, format, state, festival day, venue, and sorting.
- Open event details, remaining places, session allocation, and public cancellation records.
- View published competition result versions.
- Use the festival clock for all time-sensitive behavior.

### Participant accounts

- Register and sign in with role-based access.
- Create workshop entries or competition teams.
- Invite, accept, decline, revoke, and leave team invitations.
- Submit a team entry and receive confirmation or waiting-list status.
- View confirmed sessions in time order.
- View waiting entries and unscheduled commitments separately.
- Submit simulated payments for the full outstanding invoice balance.
- Inspect original fee, discount, charge, verified amount, balance, refund entitlement, installments, and refund due.
- Withdraw entries and receive the applicable refund entitlement.
- Submit one timely appeal for a criterion in a competition.

### Organizer accounts

- Create, edit, publish, and unpublish owned events.
- Assign a published event to a venue and festival day.
- Allocate or move sessions within 09:00–18:00 Pakistan time.
- Use half-hour or hour boundaries with positive duration.
- Receive conflict details without exposure to another event's private roster.
- Assign exactly three distinct judges to each competition.
- Open fixed attendance after registration closes.
- Record attendance and finalize it.
- Publish competition results after the required evaluations exist.
- Cancel a published event until attendance opens.

### Administrator accounts

- Maintain unique venue codes, names, and positive seat counts.
- Configure festival dates and advance the festival clock.
- Create organizer and judge accounts.
- Verify or reject simulated payments and record rejection reasons.
- Inspect financial statements by entry ID or payment reference.
- Record refund installments with unique transaction IDs.
- Review pending appeals and rule once per appeal.
- Cancel published events and preserve public cancellation records.
- Filter reports by organizer and event.
- Trace allocations, payments, cancellations, refunds, and rulings through the audit trail.

### Judge accounts

- See only assigned competitions and session details.
- View eligible teams and personal evaluation progress.
- Save private drafts and submit whole scores for Design, Execution, and Impact.
- Revise submitted scores before publication.
- Preserve submitted score versions with author and festival time.

## Core rules and consistency

- **Invoices:** A 25% discount applies only when confirmation occurs strictly before the registration-window midpoint. Charges round to the nearest rupee with halves rounded up.
- **Venue capacity:** Workshops require one seat per advertised place. Competitions require five seats per admitted team, regardless of current enrollment.
- **Schedule conflicts:** A venue, confirmed participant, or assigned judge cannot be booked for overlapping sessions. Back-to-back sessions are allowed.
- **Optimistic allocation:** A stale session version is rejected. Successful moves notify affected confirmed participants.
- **Waiting claims:** A conflict prevents confirmation but not queueing. Vacancies are allocated by smallest entry capacity, then event code; within an event, division priority is C, B, A, followed by original queue order.
- **Allowance:** An award immediately counts against each member's allowance of five entries.
- **Attendance:** Attendance fixes the venue, session, and roster. Every confirmed member needs a decision, and only fully settled entries can be marked present.
- **Refunds:** Voluntary withdrawal grants 60% of verified payment; organizer withdrawal grants the full verified amount. Refunds are rounded and can be paid in distinct installments.
- **Cancellation:** Cancellation releases sessions, judges, and active entries, preserves the public record, and replaces earlier refund entitlement with full verified-payment entitlement.
- **Qualification:** A team qualifies when the captain and at least 75% of the submitted roster are present, with the required headcount rounded up.
- **Ranking:** Three judge averages are weighted 20% Design, 45% Execution, and 35% Impact. Ranking uses unrounded totals, then unrounded Execution, then original submission order.
- **Appeals:** One criterion appeal per team and competition. The appeal window begins at first publication and lasts exactly 24 festival hours.
- **Transactions:** MongoDB transactions, compare-and-set updates, idempotent retry keys, unique references, and unique transaction IDs prevent duplicate or conflicting effects.

## General application functionality

### Frontend

- React 19 with React Router
- Responsive navigation and role-specific dashboards
- Protected routes for Participant, Organizer, Judge, and Admin roles
- Local token storage and server-side profile validation
- Public event catalog and competition result views
- Dashboard workflows for registrations, teams, payments, attendance, allocation, judging, appeals, reports, and account management

### Backend

- Node.js and Express API
- MongoDB/Mongoose persistence
- JWT authentication and role authorization
- Login throttling
- Server-side validation and authoritative calculations
- MongoDB transactions for registrations, allocations, payments, refunds, attendance, cancellation, appeals, and publication
- Festival-clock-based scheduling and settlement
- Audit records for actor, festival time, action, and before/after values

### Data and deployment

- MongoDB Atlas database
- Vercel production frontend/API deployment
- Express server mounted at `/api`
- `/api/health` health probe
- CORS and production runtime configuration
- Environment variables for database, JWT, frontend origin, and optional bootstrap account

## Repository structure

```text
api/                  Vercel server entry
client/               React/Vite frontend
server/
  controllers/        HTTP and business controllers
  middleware/         Authentication and login throttling
  models/             Mongoose schemas and store initialization
  routes/             Express route definitions
  scripts/            Seed and compatibility migration scripts
  services/           Registration settlement and workflow services
  test/               Unit and MongoDB integration tests
  utils/              Validation, date, ranking, invoice, and rule helpers
API.md                API operation reference
render.yaml           Render deployment configuration
vercel.json           Vercel build/rewrite configuration
```

## Local setup

Requirements:

- Node.js 22.12 or newer
- MongoDB Atlas or a MongoDB replica set
- A strong JWT secret

Create `server/.env` from `server/.env.example` and configure:

```env
MONGODB_URI=mongodb+srv://...
JWT_SECRET=<strong-random-secret>
FRONTEND_URL=http://localhost:5173
```

Install and run the API:

```bash
npm ci --prefix server
npm --prefix server start
```

Install and run the frontend:

```bash
npm ci --prefix client
npm --prefix client run dev
```

The frontend uses `http://localhost:5000/api` in development unless `VITE_API_URL` is set.

## Testing and verification

Run the server suite:

```bash
npm --prefix server test
```

Run frontend checks:

```bash
npm --prefix client run lint
npm --prefix client run build
```

The server suite includes dependency-free rule tests and MongoDB replica-set integration tests. MongoDB integration tests may download a test binary on the first run.

## Production configuration

Configure these Vercel production variables:

- `MONGODB_URI`
- `JWT_SECRET`
- `FRONTEND_URL`
- `VITE_API_URL`

The server accepts Vercel's built-in production URL as a fallback for CORS when `FRONTEND_URL` is absent. Never commit credentials or secrets.

## API documentation

The complete operation reference is in [API.md](./API.md). It includes public, participant, organizer, judge, and administrator endpoints, request examples, permission rules, and operational notes.

## Deployment notes

- MongoDB must support transactions; Atlas replica sets are suitable.
- Existing databases should run the compatibility backfill scripts during a no-write maintenance window before enabling registration.
- The seed script requires all three judge account pairs for the competition workflow.
- Production API and frontend requests must use the HTTPS deployment origin.
