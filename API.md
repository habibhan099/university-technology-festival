# University Technology Festival API

Base URL: `/api`. JSON request and response bodies. Protected endpoints require `Authorization: Bearer <JWT>`. Role enforcement is performed by the API; client-side route guards are not security boundaries. All times use the festival clock (Pakistan Standard Time, UTC+05:00).

## Public and account endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Health probe |
| GET | `/festival` | Festival dates and clock |
| GET | `/events` | Published catalog; supports `search`, `format`, `state`, `sort`, `page`, `day` (1–3), `venue` (venue ID/code) |
| GET | `/events/home` | Public home summary |
| GET | `/events/:code` | Event details, remaining places, registration status, and allocation state |
| GET | `/events/:code/results` | Public ranking versions; qualification/exclusion details are limited to the event owner/admin, assigned judges (qualified teams only), and each participant (their own team only) |
| POST | `/auth/register` | Participant account registration |
| POST | `/auth/sign-in` | Sign in |
| GET | `/auth/me` | Current user |
| POST | `/auth/logout` | Revoke current token |

## Organizer endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/events/mine` | Organizer's events and counts |
| POST | `/events` | Create event |
| PUT | `/events/:code` | Edit event |
| PUT | `/events/:code/publish` | Publish event |
| PUT | `/events/:code/unpublish` | Unpublish an upcoming event |
| GET | `/events/:code/allocation` | Retrieve current allocation/version |
| PUT | `/events/:code/allocation` | Allocate or move event |
| GET | `/users/judges` | List judge accounts for assignment |
| POST | `/events/:code/judges` | Assign exactly three distinct judges |
| POST | `/events/:code/attendance/open` | Open fixed attendance roster after registration closes |
| GET | `/registrations/events/:code/registrations` | Inspect own event entries |
| GET | `/registrations/events/:eventId/attendance` | Read attendance (owner/admin only) |
| PUT | `/registrations/attendance/:attendanceId/member` | Set one member Present/Absent |
| POST | `/registrations/attendance/:attendanceId/finalize` | Finalize complete attendance |
| POST | `/events/:code/results/publish` | Publish competition results |

Allocation body:

```json
{
  "version": 0,
  "venueId": "<venue-id>",
  "festivalDay": 1,
  "sessionStart": "09:00",
  "sessionEnd": "10:30"
}
```

The schedule version is optimistic concurrency control. A stale version returns `409` with the current allocation. Conflict responses identify event codes and conflict reasons, never another event's roster. Exact successful retries of the same previous-version allocation return an idempotent replay without repeating notifications or allocation effects.

## Participant endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/events/open` | Open published events |
| POST | `/registrations/workshops/:code/register` | Register for workshop; may confirm or queue |
| POST | `/registrations/competitions/:code/teams` | Create team |
| POST | `/registrations/teams/:teamId/invitations` | Invite a member |
| POST | `/registrations/invitations/:invitationId/respond` | Accept/decline invitation |
| POST | `/registrations/teams/:teamId/submit` | Submit team entry; may confirm or queue |
| GET | `/registrations/mine` | Entries, confirmed schedule order, waiting entries, unscheduled commitments, and history |
| GET | `/registrations/entries/:entryId/statement` | Member statement and payment/refund history |
| POST | `/registrations/entries/:entryId/payments` | Submit simulated payment for full outstanding amount |
| POST | `/registrations/entries/:entryId/withdraw` | Withdraw entry; calculate refund entitlement and void balance/pending payment |
| POST | `/registrations/events/:eventId/entries/:entryId/evaluations` | Save private draft or submit evaluation |
| POST | `/events/:code/appeals` | Captain submits one criterion appeal |

Payment submission body:

```json
{ "amount": 900, "reference": "unique-reference", "requestKey": "optional-client-retry-key" }
```

## Administrator endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/festival/venues` | Create venue (`code`, `name`, positive `seats`) |
| PUT | `/festival/venues/:id` | Change venue details; refuses reductions that invalidate allocations |
| GET | `/festival/venues` | Public venue list |
| GET | `/registrations/payments/pending` | Pending simulated payments |
| POST | `/registrations/payments/:paymentId/decision` | Verify or reject (rejection requires reason) |
| GET | `/registrations/appeals/pending` | Pending appeals |
| POST | `/registrations/appeals/:appealId/decision` | Accept/reject appeal with reasons; acceptance requires a different certified whole score |
| POST | `/events/:code/cancel` | Cancel published event before attendance opens |
| POST | `/registrations/entries/:entryId/refunds` | Record refund installment (`amount`, unique `transactionId`) |
| GET | `/registrations/admin-statement?entryId=...` | Entry financial history |
| GET | `/registrations/admin-statement?reference=...` | Financial history by payment reference |
| GET | `/festival/reports` | Jointly filterable status/receipt/refund/net report (`organizerId`, `eventCode`) |
| GET | `/festival/audit` | Audit history (`eventCode`, `entryId`, `action`) |
| PUT | `/festival/config` | Configure festival |
| PUT | `/festival/clock` | Advance festival clock |

## Judge endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/events/judged` | Assigned active competitions and session details |
| GET | `/events/:code/judge-progress` | Eligible teams and judge's own evaluations |
| POST | `/registrations/events/:eventId/entries/:entryId/evaluations` | Save draft or submit Design/Execution/Impact whole scores (0–100) |

## Operational notes

- Registration, schedule allocation, payment verification, refunds, attendance and cancellation use MongoDB transactions where multiple records must remain consistent. MongoDB deployment must support transactions (Atlas replica set is suitable).
- Payment references and refund transaction IDs are normalized by trimming and lowercasing and are globally unique. Payments are simulated; no payment gateway is connected.
- The application uses the festival clock for allocation/attendance/results/appeals. Configure it as Pakistan time in the Admin workspace.
- The API performs all authoritative calculations and authorization. Do not store secrets in the repository or frontend build variables.

## Additional operations used by the role dashboards

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/events/all` | Admin | All event records and status counts |
| GET | `/users` | Admin | User directory |
| GET | `/users/totals` | Admin | Account counts by role |
| POST | `/users` | Admin | Create organizer/judge account |
| PUT | `/users/profile` | Participant | Update participant profile |
| GET | `/registrations/notifications` | Any signed-in role | Notification feed |
| PUT | `/registrations/notifications/:notificationId/read` | Recipient | Mark notification read |
| GET | `/registrations/invitations/mine` | Participant | Received/sent team invitations |
| GET | `/registrations/teams/mine` | Participant | Team list and invitation status |
| GET | `/registrations/teams/:teamId` | Authorized team member/captain | Team roster/details |
| POST | `/registrations/teams/:teamId/leave` | Participant | Leave team before submission |
| POST | `/registrations/teams/:teamId/transfer-captain` | Participant | Transfer captain role |
| POST | `/registrations/invitations/:invitationId/revoke` | Captain | Revoke pending invitation |
| GET | `/registrations/events/:code/registrations` | Event owner/Admin | Entry roster and status inspection |

### Request examples

Verify or reject a simulated payment:

```json
{ "decision": "Verify" }
```

```json
{ "decision": "Reject", "reason": "Reference could not be matched" }
```

Record attendance for one roster member:

```json
{ "userId": "<member-id>", "decision": "Present" }
```

Save a judge draft or submit the complete score:

```json
{ "scores": { "design": 80, "execution": 90, "impact": 75 }, "submit": false }
```

```json
{ "scores": { "design": 80, "execution": 90, "impact": 75 }, "submit": true }
```

Submit a criterion appeal:

```json
{ "entryId": "<entry-id>", "criterion": "Execution", "grounds": "Written appeal grounds" }
```

Rule an appeal:

```json
{ "decision": "Accept", "reasons": "Administrator review grounds", "certifiedScore": 88, "reviewedCurrentVersion": 2 }
```

Cancel a published event:

```json
{ "reason": "Venue closure" }
```

Record a refund installment:

```json
{ "amount": 250, "transactionId": "refund-tx-unique-001" }
```
