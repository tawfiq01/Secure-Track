# SecureTrack

Centralized Product, Client & Application Security Management System.
Full specification: `SecureTrack SRS IEEE 29148 Final.pdf` (298 pages, 209 functional
requirements, 67 tables, Section 37 gives the phased roadmap).

## Tech stack (confirmed, deviates from SRS Section 23 primary recommendation)

The SRS's primary recommendation is Java 21 + Spring Boot + PostgreSQL + React
(Section 23.3). It also evaluates Node.js + Express as a "viable, not preferred"
alternative (Section 23.2) when business rules/reporting get custom-built instead
of relying on JPA/JasperReports. The confirmed stack for this build is:

- **Backend**: Node.js, TypeScript, Express
- **ORM / migrations**: Prisma (fills the role of Flyway + Spring Data JPA — gives
  versioned, repeatable migrations per NFR-MNT-003, and end-to-end type safety)
- **Frontend**: React, TypeScript, Vite
- **Database**: PostgreSQL 16 (per OD-01 default)
- **Monorepo**: npm workspaces (`backend/`, `frontend/`)

Everything else in the SRS's architecture section still applies: modular
monolith (ADR-01), one deployable unit (CN-01), server-side session + CSRF
(API-02), scope enforced on the server for every endpoint (API-03, BR-040),
audit entry in the same transaction as the change (ADR-06), soft-archive never
hard-delete (BR-042, ADR-07).

## Build order (Section 37.2, Phase 1)

1. **Foundations** — auth, MFA, roles, scopes, audit, settings, lookups (done:
   login/lockout/session work; MFA flag exists but isn't enforced yet)
2. **Product, client, installation, technology, dependency registers** (done:
   FR-PRD, FR-CLT, FR-TEC, FR-DEP backend + minimal UI; see "Deferred" below
   for what Step 2 deliberately left out — bulk import chief among them)
3. **Vulnerability master + affected instances, duplicate checks,
   severity/SLA** (done: FR-VUL-001 through 012 backend + minimal UI; see
   "Deferred within Step 3" below)
4. **Remediation, release, deployment, verification** (done: FR-REM, FR-REL,
   FR-DPL, FR-VER backend + minimal UI; see "Deferred within Step 4" below)
5. **Risk acceptance, expiry, overdue logic** (done: FR-NFX backend + minimal
   UI; see "Deferred within Step 5" below)
6. **Ownership, daily status, reminders, Management board (CR-01, Appendix A)**
   (done: FR-OWN, FR-DST, FR-RMD, FR-MGB backend + minimal UI; see "Deferred
   within Step 6" below)
7. **VAPT tests, coverage, client findings** (done: FR-VAPT, FR-CRV backend +
   minimal UI; see "Deferred within Step 7" below)
8. **Database permission register, certificates** (done: FR-DB, FR-INT
   backend + minimal UI; see "Deferred within Step 8" below)
9. **Actions, notifications, dashboard, reports, exports** (done: FR-ACT,
   FR-NTF, FR-DSH, FR-RPT backend + minimal UI; see "Deferred within Step 9"
   below)
10. Hardening, performance, security test, UAT

Do not attempt to implement all 209 requirements in one pass. Work one step
at a time; each step has its own requirement group (FR-xxx), tables, and UAT
scenarios cross-referenced in Section 35 (Requirements Traceability Matrix).

**Bulk import (FR-IMP) was built once, cross-cutting, outside this numbered
sequence** — every step above originally deferred it ("every record is
created one at a time through the API"); see "Employee Import (FR-IMP)"
below for the one module it was actually built for (Employees) and what
still isn't covered for any other register.

## Deferred within Step 2 (so the next session doesn't assume these exist)

- **Bulk import (FR-IMP)** — not built; every Step 2 record is created one at
  a time through the API.
- **Full RBAC scope enforcement (BR-040)** — every Step 2 endpoint only
  requires *being logged in* (`requireAuth`), not a specific permission or
  product/client scope. The role/permission/scope tables exist (Step 1) but
  nothing checks them yet on these routes.
- ~~Real version comparison (BR-010)~~ — resolved in Step 3, see
  `backend/src/lib/versionCompare.ts` and the Step 3 deferred list below.
- **Multi-select "assign product + several environments at once" (FR-CLT-002's
  UI description)** — the API creates one installation per call; the SRS's
  own UC-03 multi-select is a UI convenience over that same atomic operation,
  not a different business rule, so a future UI can loop without a backend change.
- Administrators adding new environments beyond the seeded six (FR-CLT-008,
  Should priority) — read-only `GET /environments` only.
- ~~`Technology.category` as a free-typed string~~ — resolved: `TechnologyCategory`
  is now a real admin-managed lookup table (`GET`/`POST /technology-categories`,
  managed from the Configuration page), seeded with Tool/Language/OS.
  `createTechnology` rejects any category not in this lookup (not-archived),
  closing the SRS's own "TECH_CATEGORY lookup" gap noted in `schema.prisma`'s
  original comment. `Technology.category` itself is still a plain string
  column (not an FK) — the lookup only constrains what can be written to it.
  Still missing: no edit/archive UI for a category once added (only add is
  exposed), and `ApplicationTechnology.role` (Runtime/Framework/Database/
  Server/OperatingSystem/Other) remains a separate, fixed Prisma enum — it
  was not folded into the same lookup since it describes how a technology is
  used in one application's stack, not what kind of technology it is.
- **No UI to attach a `Dependency` baseline to an application** — the
  `attachApplicationDependency` API/service existed since Step 2 but, like
  `attachApplicationTechnology` before this round, nothing in the frontend
  calls it; `ProductDetailPage`'s new "Technology stack" card only covers
  `ApplicationTechnology` (Tool/Language/OS/etc.), not dependencies.
- **`ApplicationTechnology` can be scoped to one `ProductVersion`** —
  `productVersionId` (nullable FK) lets a Tool/Language/OS entry apply only
  to one application version instead of being an application-wide baseline;
  `createInstallation`'s clone step only copies a version-scoped row onto a
  new installation whose `deployedVersionId` matches it (plus every
  null-scoped baseline row, always). The old 2-column unique constraint
  (`applicationId`, `technologyVersionId`) was dropped — Postgres treats
  NULL as distinct in a unique index, so it could not also cover
  `productVersionId` — and replaced with two service-layer checks in
  `attachApplicationTechnology` (`technologies.service.ts`): an exact-match
  duplicate check, and a guard against a null-scoped row and a
  specific-scoped row coexisting for the same `(applicationId,
  technologyVersionId)`, since both would make `createInstallation` try to
  insert two `InstallationTechnology` rows for the same technology version
  on one installation — which *does* have a real unique constraint and
  would crash.
- **FR-PRD-003's "exactly one Current Stable version" rule was dropped,
  confirmed by the business** — different clients are routinely in
  production on different versions of the same product/application at the
  same time (e.g. one client still on v1 while another is already on v2),
  so `isCurrentStable` is not exclusive: `createProductVersion` and
  `publishRelease` (`products.service.ts`, `releases.service.ts`) no longer
  unset a product+application's other current-stable versions when marking
  a new one. Any number of a product+application's versions can carry the
  flag at once; it now means "this version is a supported, current-
  production release," not "the one and only current version." No DB
  constraint ever enforced the old exclusivity (it was service-layer only),
  so this needed no migration.

## Deferred within Step 3 (so the next session doesn't assume these exist)

- **`Vulnerability.fixationDocumentLink`** — a plain `VARCHAR(500)` reference
  (URL/ticket, not a file upload — same pattern as `AffectedClientInstallation.
  verificationEvidence` and `ProductVersion.releaseNotesReference`), settable
  via `PUT /vulnerabilities/:id/fixation-status`'s optional
  `fixationDocumentLink` body field. The frontend's "Fixation status" card
  (`VulnerabilityDetailPage.tsx`) only enables that input when "Move to" is
  `ReadyForRelease`; the backend itself doesn't require it there or at any
  other status — once set it is preserved through later transitions (e.g.
  `ReadyForRelease → Released`), not cleared or re-validated.
- **BR-010 real version comparison** — now implemented (`backend/src/lib/versionCompare.ts`),
  used by `identifyAffectedInstallations` (FR-VUL-005) and by Step 2's
  `overrideClientDependencyVersion`, closing the gap Step 2 left open. It
  compares dot/hyphen/plus-separated segments, numeric-aware; it is not a
  full semver parser (no pre-release precedence rules).
- **Full "merge two existing masters" admin operation (FR-VUL-002)** — not
  built. Duplicate detection only blocks/flags at create time; there is no
  endpoint to retroactively merge two vulnerabilities that turned out to be
  the same issue.
- **True fuzzy title similarity (FR-VUL-002)** — the CWE+title duplicate
  check is an exact case-insensitive match on the same product, not a real
  similarity score. A near-miss title (typo, reordering) will not be caught.
- **"Lowering Critical/High severity needs Security Manager approval"
  (BR-011)** — not gated. Full RBAC scope enforcement (BR-040) still isn't
  wired to any route (carried over from Step 2), so there is no role to
  check against yet; any authenticated user can override severity in either
  direction with a reason.
- **Bulk/saved-views on the vulnerability list (FR-VUL-007)** — basic filters
  only (product, severity, fixation/closure status, owner, free-text search).
- **CVE id auto-validates and auto-normalizes its format server-side, but is
  no longer exposed on the Vulnerabilities page itself** — closes a gap the
  SRS specifies (Section 26 data dictionary, `cve_id`: "Pattern
  CVE-yyyy-nnnn+"; VR-16) but the original implementation never enforced:
  `createVulnerabilitySchema` (`vulnerabilities.routes.ts`) rejects a
  `cveId` that doesn't match `/^CVE-\d{4}-\d{4,}$/i`, and `createVulnerability`
  (`vulnerabilities.service.ts`) upper-cases it before the duplicate check
  and the save, so `cve-2026-0001` and `CVE-2026-0001` are treated as the
  same identifier (matters for `DB-I01`'s unique index). This backend
  validation stays in place and is exercised by `findExactCveMatch`'s
  duplicate check whenever `cveId` is set — by direct API call, or by
  whatever later picks this field back up in the UI — but the Quick Add
  form's own CVE id input (and the list's CVE column) were removed from
  `VulnerabilitiesPage.tsx` at the user's request; `cveId` is no longer
  collected anywhere in this UI at vulnerability-creation time. Scoped to
  the vulnerability master's own `cveId` only — `ClientFinding.cveId` and
  the VAPT module's equivalent field are untouched either way.
- **The vulnerability list (and CSV export, which shares the same
  `listVulnerabilities` query) now sorts by Code, newest first (LIFO)** —
  `orderBy` changed from `[{ internalSeverity: "asc" }, { discoveredOn: "desc" }]`
  to `{ vulnerabilityCode: "desc" }`. This relies on `vulnerabilityCode`
  being a zero-padded, strictly-increasing per-year sequence
  (`lib/codeSequence.ts`), so sorting the string descending is equivalent to
  newest-created-first without a separate `createdAt` sort — there is no
  independent "sort by" control on the list, this is now its only order.
- ~~`Vulnerability.category` as a free-typed string~~ — resolved:
  `VulnerabilityCategory` is now a real admin-managed lookup table
  (`GET`/`POST /vulnerability-categories`, managed from the Configuration
  page's new "Vulnerability categories" submenu entry), seeded with 11
  starter values (`backend/prisma/seed.ts`): the pre-existing free-typed
  values already in the dev DB (Injection, Cryptography, Unsupported
  Technology, Configuration) plus the rest of an OWASP Top 10-style set
  (Broken Access Control, Broken Authentication, Cross-Site Scripting (XSS),
  Insecure Deserialization, Security Logging and Monitoring Failures,
  Server-Side Request Forgery (SSRF), XML External Entities (XXE)).
  `createVulnerability` (`vulnerabilities.service.ts`) rejects any
  `category` not in this lookup (not-archived) and stores the matched
  lookup row's own `name` rather than the raw input, closing the exact gap
  `schema.prisma`'s own comment flagged (`// VULN_CATEGORY lookup value`),
  the same `BR-009` pattern as `Technology.category`/`TechnologyCategory`
  and `DatabaseInstance.databaseType`/`DatabaseTypeOption`.
  `Vulnerability.category` itself is still a plain `VARCHAR(40)` column
  (not an FK) — the lookup only constrains what can be written to it, so a
  handful of pre-existing rows (e.g. one literally categorized `"Test"`)
  keep whatever free-text value they already had. The Quick Add form's
  Category input is now a `<select>` sourced from this lookup, same pattern
  as `ConfigTechnologiesPage`'s Category select. Still missing: no
  edit/archive UI for a category once added (only add is exposed), same
  honest deferral as the other two lookups.
- **"Affected installations" table shows Product and Component columns** —
  `VulnerabilityDetailPage.tsx`'s table now has a "Product" column (the
  vulnerability's own `product.name`, same value every row — a vulnerability
  belongs to exactly one product, so this isn't per-installation data) and a
  "Component" column, read as the installation's Application name (there is
  no direct per-installation link to one specific `AffectedComponent` — a
  vulnerability's `components` list and its `instances` list are both
  separate top-level arrays with no FK between a given instance and the
  component that caused it to be identified — so "Component" here means
  which Application within the product is affected, from
  `AffectedClientInstallation.installation.applicationId`, not a link to
  the `components` table). Backend: `getVulnerability`
  (`vulnerabilities.service.ts`) now includes `application: true` on
  `instances.installation`, alongside the existing `client`/`environment`.
- **create-from-other-record (FR-VUL-010)** — only the dependency-row source
  is built (`POST /vulnerabilities/:id/instances/from-dependency`).
  Checklist/VAPT-test/client-finding sources don't exist as modules yet
  (Steps 6-7), so those source types can't originate an instance this way.
- **Nightly overdue batch job (BR-016)** — `affected_client_installations.is_overdue`
  exists as a column but nothing refreshes it. `GET /vulnerabilities/overdue`
  computes overdue live from `due_date` instead of trusting that column.
- ~~The BR-006 closure workflow itself (FR-DPL, Step 4)~~ — resolved in
  Step 4: `updateDeploymentStatus`/`updateVerificationStatus`/
  `updateConfirmationStatus` (`backend/src/lib/deployment.ts`) replace
  Step 3's ungated generic setter with validated per-dimension transitions.
- **SLA policy admin UI** — `SlaPolicy` rows are seeded with BR-015 defaults
  (Critical 7d / High 30d / Medium 90d / Low 180d, same for Production and
  NonProduction) but there is no CRUD endpoint to add a product-specific or
  differentiated non-production policy; that would currently need a direct
  insert.

## Deferred within Step 4 (so the next session doesn't assume these exist)

- **FR-REL as its own entity** — there is no separate `Release` table.
  Publishing a release (`POST /product-versions/:id/publish`) reuses Step 2's
  `ProductVersion` (it already carries a release date and release-notes
  reference) rather than a second, parallel concept. A vulnerability's fix is
  tied to a release via `RemediationRecord.fixVersionId`, not a many-to-many
  join — a fix ships in exactly one version in this model.
- ~~Risk acceptance (`acceptanceStatus`) setting~~ — resolved in Step 5, see
  `backend/src/modules/risk-acceptance/` and the Step 5 deferred list below.
- **FR-REM as a full workflow** — `RemediationRecord` is assignee + dates +
  fix version + root cause, upserted directly; there is no sub-state machine
  of its own (no "remediation in progress / blocked / needs more info"
  beyond what `vulnerabilities.fixationStatus` already tracks) and no
  notification when a `plannedFixDate` passes unmet — overdue remediation
  surfacing is Step 6's "reminders" job, not this one's.
- **Deployment scheduling/calendar** — `scheduledDeploymentDate` and
  `deploymentNotes` are plain columns on the instance, set by whoever moves
  its deployment status; there is no scheduling UI, conflict check, or
  client-approval workflow behind `WaitingClientApproval` (it's just a
  status value a human sets manually for now).
- **Verification evidence storage** — `verificationEvidence` is a single
  free-text reference (a ticket id, a URL), not a file upload or structured
  evidence record; FR-VAPT's own evidence handling (Step 7) is a separate,
  richer concern.
- A deployment **cannot regress past `RolledBack`/`DeploymentFailed` back to
  `NotPlanned`** — both only transition forward to `Scheduled`. If a release
  is abandoned entirely rather than retried, there is no "cancel" terminal
  state; it just stays at `RolledBack`/`DeploymentFailed` until rescheduled.

## Deferred within Step 5 (so the next session doesn't assume these exist)

- **`RiskAcceptance` is one row per instance, reused across requests** — a
  re-request after `Expired`/`Revoked` updates the same row (clearing the
  prior approval/revocation fields) rather than creating a new one each
  time; the full timeline of past decisions lives in `status_history`
  instead, not in separate `RiskAcceptance` rows.
- **No nightly job for `expireAcceptances`** — same honest deferral as
  Step 3's `is_overdue` column: `POST /risk-acceptances/expire-check` is a
  manually-triggered bulk job, not a scheduled one. `listOverdueInstances()`
  does not depend on it being run promptly — it already treats an `Active`
  acceptance whose `expires_on` has passed as not protecting the instance,
  live, the same way it already handled `due_date` — so a late batch run
  only leaves `acceptance_status` stale, not the overdue computation itself.
- **Risk acceptance is a single save, not a two-step request-then-approve
  workflow — changed by business decision, deviating from FR-NFX's original
  request/approve design.** `acceptRisk` (`riskAcceptance.service.ts`,
  `PUT /instances/:id/risk-acceptance/accept`) moves `acceptanceStatus`
  straight to `Active` in one call, recording the same actor as both
  `requestedByUserId` and `approvedByUserId`. `requestAcceptance` and
  `approveAcceptance` (and their `/request`/`/approve` routes) were removed
  outright, not kept as unused code. The `Requested` enum value and the
  `Requested → Active`/`None` transitions stay legal in
  `backend/src/lib/acceptance.ts` only so any row a pre-existing install
  left in `Requested` can still be resolved through the same Accept
  action — no new code path writes `Requested` going forward. This also
  removes the segregation-of-duties check (approver ≠ requester) and any
  notion of an approval chain, since there is no longer a second step for
  either to apply to.

## Deferred within Step 6 (so the next session doesn't assume these exist)

- ~~No `GET /users` endpoint~~ — resolved: `backend/src/modules/users/`
  (`GET /users?search=`) is a read-only employee directory over the
  existing `User` table (there is no separate "Employee" entity), matching
  numeric id exactly or username/display name/email as a substring. Backs
  `frontend/src/pages/EmployeesPage.tsx` (nav: "Employees") and the shared
  `EmployeePicker` component in `VulnerabilityDetailPage.tsx`, used by both
  `OwnerControl` (vulnerability/instance owner reassignment) and the
  Remediation (FR-REM) assignee field — both search by employee id or name
  instead of requiring a raw numeric id; `getRemediation`'s existing
  `assignedTo` include (unchanged — it already resolved the name, the gap
  was only the picker/display on the frontend) now renders as a name there
  too. ~~Still missing: no create/edit/archive UI for a user~~ — create and
  edit resolved later (see "Employees: Add/Edit/Activate-Deactivate" below);
  archive is still genuinely missing — the Employees page has no "archive
  this employee" action (BR-042's permanent soft-delete), only the
  reversible Active/Inactive toggle that section describes. The *other* user
  references in the codebase
  with the same old raw-id pattern — risk-acceptance approver (now moot,
  see Step 5's "single save" note above), database-account/integration
  owners, action `responsiblePerson`/`assignedBy` — were not switched to
  this picker, since only the vulnerability/instance owner and remediation
  assignee fields were asked for.
- **No `product_security_owners` table** — the SRS Appendix A design (named
  Owners/Associates per product) was not built as its own table. FR-OWN
  instead reassigns the `ownerUserId` column that already existed on
  `Vulnerability` and `AffectedClientInstallation` (Step 2/3), one owner at a
  time, with a `status_history` row + audit entry per reassignment
  (`backend/src/modules/ownership/`). There is no multi-person
  owner/associate list per product, and no separate ownership record for
  `Product`/`Application` beyond their own pre-existing `ownerUserId`.
  **`Product.ownerUserId` itself gained the same reassignment path** —
  `createProduct` (Step 2) already required it as one of its 4 mandatory
  Quick Add fields, but there was no way to view or hand it off afterward.
  `reassignProductOwner` (`ownership.service.ts`) mirrors
  `reassignVulnerabilityOwner`/`assignInstanceOwner` exactly (find-by-id,
  reject an archived product or an inactive/nonexistent new owner, no-op if
  unchanged, else a `$transaction` writing the updated row + a
  `StatusHistory` row + an audit entry), exposed as `PUT /products/:id/owner`
  (`ownership.routes.ts`). `StatusHistory.entityType` is a closed Prisma enum
  (`StatusHistoryEntityType`) — adding `Product` to it needed a real
  migration (`ALTER TYPE ... ADD VALUE`, migration
  `20261221250000_product_status_history_entity`), not just a code change.
  `getProduct` (`products.service.ts`) now includes `owner: { select: { id,
  displayName } }`. The `OwnerControl` component
  (`VulnerabilityDetailPage.tsx`'s owner-badge-plus-reassign-button, used for
  both a vulnerability's and an instance's owner) was extracted to
  `frontend/src/components/OwnerControl.tsx` so `ProductDetailPage.tsx`'s new
  "Security owner" card could reuse it rather than copy it — same pattern as
  `EmployeePicker`'s own earlier extraction. Verified directly against the
  real service function (not just the HTTP layer, since no login credential
  for the live dev DB's admin account was on hand this session): reassignment,
  the no-op-if-unchanged path, exactly one `StatusHistory` row and one audit
  log entry per real change, and the inactive/nonexistent-user guard all
  behaved correctly against a real product row, then the test change was
  reverted and the test `StatusHistory`/audit rows deleted. `tsc --noEmit`
  clean on both backend and frontend. **Still scoped to `Product.ownerUserId`
  only, per the request's own wording** — `Product.technicalLeadId` has no
  reassignment endpoint of its own, `Application`-level ownership still
  doesn't exist, and there is still no multi-person owner/associate list.
- **`DailyStatusUpdate` is scoped to one instance, not a product×client
  pair** — the SRS's `product_client_status_updates` concept (one daily
  note per product+client relationship) became a note against a single
  `AffectedClientInstallation` row instead (`backend/src/modules/daily-status/`).
  A client with several affected instances for the same product gets one
  note per instance, not one combined note for the pair.
- **No notification channel** — `FR-RMD`'s reminders (`GET /reminders`) and
  the Management Board (`GET /management-board`) are both computed live on
  request, the same way BR-016 overdue and Step 5's acceptance-expiry checks
  are; there is no email/in-app push, no digest, and no nightly job that
  pre-computes or caches either response. That's Step 9's "notifications"
  piece.
- **No "reject"/escalate action on a reminder** — the reminders feed is
  read-only: surfacing a stale instance, an overdue remediation, or an
  expiring acceptance doesn't let you act on it from that screen; you still
  go to the vulnerability detail page to do anything about it.
- **Management Board has no drill-down or saved filters** — `GET
  /management-board` returns one fixed rollup row per product (open counts
  by severity, overdue, accepted, stale); there's no per-client breakdown,
  trend-over-time, or the general dashboard/report/export builder that's
  Step 9's job.

## Deferred within Step 7 (so the next session doesn't assume these exist)

- **The SRS's own prose and data-dictionary enums disagree, twice over** —
  Section 14.8's common-attribute table lists 11 testing types; the
  Section 26.9 data dictionary's `TEST_TYPE` constraint lists 7
  (`InternalVapt`/`ExternalVapt`/`CodeReview`/`ClientVapt`/`Scanner`/
  `ChecklistBased`/`Retest`). Section 14.9's FR-CRV-005 prose lists 12
  client-finding statuses; the dictionary's `client_findings.status`
  constraint lists 8 (`Received`/`UnderReview`/`Disputed`/`InRemediation`/
  `FixDelivered`/`RetestPending`/`Closed`/`Rejected`). Both enums
  (`TestType`, `ClientFindingStatus` in schema.prisma) follow the dictionary,
  not the prose, since Section 26 is what the SRS itself calls the
  table-level spec — a near-miss prose status/type with no dictionary
  equivalent simply isn't representable.
- **FR-CHK (Security Testing Checklists, M12) is not built at all** — it
  isn't one of CLAUDE.md's 10 roadmap steps, so it's not just deferred
  within Step 7, it's unscheduled. BR-025's checklist-duplicate-check clause
  and the `ChecklistBased` test type exist as an enum value only; nothing
  creates or links an actual checklist.
- **BR-026 (Critical/High fixes need a retest before closure) is not a hard
  gate** — `requestRetest`/`updateTestStatus` in `vapt.service.ts` record
  that a retest happened (and cascade the original test to
  `RetestingCompleted` when its retest completes) but nothing in Step 4's
  `deployment.ts` closure path checks for one. Wiring it in was judged too
  likely to regress already-shipped Step 4 behavior for a Step 7 change;
  revisit once a role exists to anchor "unless Security Manager exemption"
  to (same blocker as BR-040 below).
- **No `client_reports` entity** — Section 26's dictionary only defines
  `client_findings`; FR-CRV-001's "register a report with many findings" is
  `POST /client-findings/bulk` (`registerClientFindingsBulk`), a bulk create
  over `client_findings` sharing one `clientId`/`reportedOn`, processed row
  by row so one bad reference doesn't block the rest — not a second table.
- **FR-CRV-006 (communication history) is not implemented** — no table for
  it exists anywhere in the provided Section 24/26 dictionary, so there is
  nowhere to log it; a finding's only record of back-and-forth is its
  `dispute_reason` and `status_history` entries.
- **No automatic instance-creation from a client finding** — `instanceId` on
  `client_findings` is settable but nothing calls Step 3's
  `identifyAffectedInstallations`-style matching from it; link an existing
  `AffectedClientInstallation` manually if one exists.
- **Coverage/never-tested/gap computation is live, not cached** — `GET
  /security-tests/never-tested` and `/security-tests/coverage-gaps` compute
  on every request (N+1 queries per installation for the latter), the same
  honest deferral as Step 3/5/6's overdue checks; there is no nightly job
  and no materialized rollup. `listCoverageGaps` only evaluates
  `ClientInstallation` rows that already have a `deployedVersionId` set —
  one with no known deployed version is skipped rather than reported as a
  gap, since there is nothing to match against.
- **No RBAC on BR-011/BR-026/BR-040's "needs a Security Manager" clauses** —
  same carried-over gap as every prior step: full scope/permission
  enforcement still isn't wired to any route, so `updateTestStatus`,
  `requestRetest`, and the client-finding transitions only require being
  logged in, not a specific role.
- **No bulk/saved-views on the security-test or client-finding lists** —
  `listTests`/`listClientFindings` take simple filters
  (application/client/status/type/search) only, matching Step 3's identical
  deferral for the vulnerability list.

## Deferred within Step 8 (so the next session doesn't assume these exist)

- **BR-035's risk formula's "known-vuln linked" factor is a free-text
  approximation** — `ThirdPartyIntegration.knownVulnerabilities` is a plain
  text field; there is no structured link to a `Vulnerability` row, so the
  3-point factor is "is this field non-empty", not a real relationship.
- **No structured link from an integration to the `Vulnerability` register
  at all** — following on from the above, nothing can query "which
  integrations are exposed by vulnerability X" or vice versa.
- **AR-10 dedups per account, not per individual privilege source** — a
  runtime account with two separate prohibited-privilege sources (say, a
  direct `Create` grant and an inherited one from a role) still gets exactly
  one open AR-10 action, keyed on the account, not one per source. This is a
  deliberate scope reduction (matching how `evaluateCompliance`'s immediate
  wiring and `runAr10`'s sweep must agree on one key to dedupe against each
  other), not a bug — fixing the account-level violation clears all its
  sources at once, so a finer-grained action per source would just mean more
  rows to close for the same underlying fix.
- ~~`DatabaseInstance.databaseType` as a fixed `DatabaseType` enum~~ —
  resolved: `DatabaseTypeOption` is now a real admin-managed lookup table
  (`GET`/`POST /database-types`, managed from the Configuration page's
  "Database types" submenu entry), seeded with the old enum's 6 values
  (Oracle/PostgreSql/MySql/SqlServer/MongoDb/Other). `registerInstance`
  rejects any `databaseType` not in this lookup (not-archived), the same
  BR-009 pattern as `Technology.category`/`TechnologyCategory`.
  `DatabaseInstance.databaseType` itself is a plain `VARCHAR(40)` column
  (not an FK) — the lookup only constrains what can be written to it.
- **"Register database instance" is a cascading Client → Product →
  Application → Version chain, same as Client Detail's "Assign a product"
  form** — Product is scoped to the selected client's licensed products
  (`ClientProduct`), Application to the selected product, and the new
  optional "Version" field to the selected application's `ProductVersion`s.
  `DatabaseInstance` itself gained no new column for this — Version only
  narrows which application/version-scoped "Database"-role Technology stack
  entries feed the "Database version" field's suggestions (see next bullet).
- **`DatabaseInstance.instanceReference` is now optional, not required** —
  `instance_reference` is a nullable, still-unique column (migration
  `20261221210000_database_instance_optional_reference`); the "Register
  database instance" form no longer asks for it at all. Every place that
  displayed it (`DatabasePermissionsPage`'s instance table, the account
  register's instance picker, `DatabaseAccountDetailPage`'s subtitle, the
  overdue-reviews list) now goes through `databaseInstanceLabel()`
  (`frontend/src/lib/ui.ts`), which falls back to "Application
  (Environment)" or "Instance #id" when it's null.
- **"Database type" and "Database version" both auto-fill together from
  the selected Version's Database-role tech stack entry** — one `useEffect`
  in `DatabasePermissionsPage` reads this application+version's
  `ApplicationTechnology` rows with `role === "Database"` (same source as
  Step 2's `productVersionId` scoping) and, on a match, sets both fields
  directly from that one entry: Database type to the matched
  `DatabaseTypeOption` (case-insensitive name match against
  `Technology.name` — no FK enforces this, so a spelling/case mismatch just
  falls back silently, never errors) and Database version to that entry's
  `TechnologyVersion.versionLabel`. (An earlier pass only auto-filled
  Database type and left Database version as a passive `<datalist>`
  suggestion the user had to pick by hand — easy to miss, and read as "not
  loading" at all; both fields now update together.) Database version
  still exposes every matching entry as a `<datalist>` suggestion (same
  pattern as the vulnerability "Affected up to" field) for the rare case
  where more than one is attached; neither field blocks the form when
  nothing is attached yet, which is still the common case since nothing
  seeds one.
- **No admin UI to add database account types, instances or roles beyond
  what the register already models** — the 6 `DatabaseAccountType` values
  and the privilege-type enum are still fixed in the schema/enum (only
  `databaseType` itself, above, was converted to a lookup), matching Step
  2's identical deferral for environments (FR-CLT-008).
- **"Register account" got two more pickers, same pattern as "Register
  database instance"** — the Instance select's labels now lead with
  engine + schema (`${databaseType} · ${schemaName} — ${databaseInstanceLabel}`,
  `DatabasePermissionsPage.tsx`'s `accountInstancePickerLabel`), since
  `instanceReference` is often null now and several instances can share
  the same application/environment; and "Owner (user id)" is now the
  shared `EmployeePicker` (extracted to `frontend/src/components/
  EmployeePicker.tsx` so `VulnerabilityDetailPage` and this page both use
  the same component, instead of a second copy).
- **"Register account" also has a "Permission" (Read/Write) quick-pick,
  additive to Account type, not a replacement for it** — Account type
  still drives BR-029's prohibited-CREATE check and BR-032's
  one-type-per-account rule, so it stayed required and unchanged;
  Permission is a convenience that, right after the account is created,
  grants a starter set of `DatabasePrivilege` rows through the existing
  mechanism (`PERMISSION_PRIVILEGES` in `DatabasePermissionsPage.tsx`):
  Read → `Select`; Write → `Select`/`Insert`/`Update`/`Delete`. Neither
  set includes `Create`, so it never trips BR-029 regardless of which
  Account type is chosen. If the privilege grants fail after the account
  itself was created successfully, the account still exists — the error
  says so and points at the account's own detail page to add them by
  hand instead of silently losing the account.
- **No RBAC on "who may register a database account/instance or review
  privileges"** — same carried-over gap as every prior step: `requireAuth`
  only, no role or scope check (BR-040 is globally deferred since Step 2).
- **No bulk import of database privilege grants** — every role/privilege
  row is created one API call at a time, matching Step 2's bulk-import
  deferral (FR-IMP) for the registers.
- **No nightly job for the 90-day review cycle (BR-034)** — `nextReviewDate`
  is set on registration/review and `GET /database-permission-reviews/overdue`
  computes "is it past due" live, the same honest deferral as every prior
  step's overdue/expiry logic (BR-016, Step 3; `expireAcceptances`, Step 5).
- **Certificate-expiry tracking is a single date field per integration, not
  a certificate registry** — `ThirdPartyIntegration.certificateExpiryDate`
  is one column; an integration with multiple certificates (e.g. separate
  mTLS client/server certs) can only represent the nearest one.

## Deferred within Step 9 (so the next session doesn't assume these exist)

- **AR-05 (Oracle patch level) cannot be implemented** — no field anywhere
  in the schema records a database/platform patch level for any record this
  rule could apply to; this is a genuine specification gap, not a deferral
  choice, so `ActionTriggerRule` has no `Ar05` value at all rather than an
  unused placeholder.
- **Every automatic-action rule resolves its owner via existing FK
  fallbacks, not a role lookup** — e.g. `product.technicalLeadId ??
  product.ownerUserId ?? vulnerability.reportedBy`. There is still no RBAC
  (BR-040 deferred since Step 2), so "assign to whoever holds role X" isn't
  possible yet; every rule's owner resolution is a best-effort chain over
  columns that already existed before Step 9.
- **No nightly job anywhere in Steps 8/9** — `POST /actions/recompute` is a
  manually-triggered sweep, not a scheduled one, matching every prior step's
  identical deferral (BR-016, Step 3; `expireAcceptances`, Step 5;
  reminders/Management Board, Step 6).
- **FR-ACT-009 (configurable SLA/escalation policy) is Phase 2** — BR-039's
  default due-date offsets (P1=3d/P2=7d/P3=30d/P4=90d) are hardcoded
  constants (`lib/actionPriority.ts`), not an admin-editable policy.
- **FR-NTF is only its Phase-1 Must slice (FR-NTF-001, in-app only)** — no
  email channel, no per-user notification preferences, no configurable
  reminder offsets, no escalation chain. `Notification` rows are created
  inline wherever an action is created/resolved; there is no separate
  notification-dispatch service to later add channels to.
- **FR-DSH is a small honest subset, not the SRS's full 24-card/11-KPI
  dashboard (Section 28)** — implemented: C01, C02, C03, C04, C06, C09,
  C18, C20, C21, C22 and KPI-01, KPI-02, KPI-09, plus an "Immediate actions
  (P1)" panel. Not implemented: the heatmap, trend-over-time charts, daily
  snapshots, drill-down from a card to its underlying records, and the full
  risk-rating engine (Section 28.4). `GET /dashboard` computes everything
  live on every request — no caching, no pre-computed daily snapshot.
- **FR-RPT is CSV export only, over four existing list endpoints** —
  `GET /reports/vulnerabilities.csv`, `/reports/actions.csv`,
  `/reports/integrations.csv`, `/reports/client-findings.csv`
  (`backend/src/modules/reports/reports.routes.ts`) reuse each module's own
  `list*` filters and stream a CSV. There is no report catalogue, no custom
  report builder, no PDF/Excel export, no saved report definitions, and no
  scheduled/emailed report delivery — the SRS's much larger reporting
  surface (Section 29) is almost entirely out of scope for this pass.
- **No frontend UI for linking an integration to a client
  (`IntegrationClient`)** — `POST /integrations/:id/clients` exists and the
  integrations list shows linked clients read-only, but there is no form to
  create or remove a link from the UI; that has to be done via the API
  directly for now.

## Employee Import (FR-IMP) — the first bulk import built in this project

Every step above originally deferred FR-IMP entirely ("every record is
created one at a time through the API"). This is the first bulk-import
module: it covers the `User` directory only, via `backend/src/modules/
employee-import/` and the "Migration" nav item's Employees tab
(`frontend/src/pages/MigrationPage.tsx` — this page originally held only
this one import type, as `EmployeeImportPage.tsx`; renamed and given a tab
switcher once Technology Import, below, was added as a second type on the
same page). It reuses the `ImportJob`/`ImportJobError` schema scaffolding
that had existed unused since Step 1, and the `AuditAction.Import` enum
value that had also existed unused — both line up exactly with FR-IMP-001
through 006's two-phase "validate+preview, commit only after confirmation"
design, confirmed against the SRS (Section 14.21). A second bulk-import
module (Technology Import) was added later the same way — see its own
section below — but every other register (products, clients,
vulnerabilities, etc.) is still one-at-a-time.

- **CSV and Excel (`.xlsx`/`.xls`/`.xlsm`) are both accepted** —
  `employeeImport.service.ts`'s `parseUploadedWorkbook` dispatches on file
  extension: `.csv` still goes through the dependency-free `parseCsv`
  (`backend/src/lib/csv.ts`; the file's pre-existing `toCsv`, used by the
  Step 9 CSV report exports, is unchanged); anything else goes through
  SheetJS (`XLSX.read` + `sheet_to_json({ header: 1, raw: false })` on the
  workbook's first sheet only — a second sheet is ignored, with no warning
  that it was). **This superseded an earlier CSV-only decision in this same
  module**: every xlsx-parsing npm package evaluated at first had an
  unpatched high-severity CVE — the npm-registry-published `xlsx` build has
  known Prototype Pollution/ReDoS issues SheetJS stopped patching there, and
  `exceljs` pulls in `unzipper`, which has an unpatched Zip Slip CVE, plus 7
  more moderate CVEs across its 174 transitive packages. The fix, once Excel
  support was actually requested, was neither of those: SheetJS still
  publishes **patched** builds, just not to the npm registry — only via
  their own CDN (`cdn.sheetjs.com`). `backend/package.json`'s `"xlsx"`
  dependency is pinned straight to that tarball URL
  (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, with its integrity
  hash recorded in the root `package-lock.json`, same as any other
  dependency), confirmed via `npm audit` → 0 vulnerabilities. `multer`
  still handles the multipart upload itself (also 0 vulnerabilities).
  Known Excel-import caveat, inherent to the format and not specific to
  this implementation: a numeric-looking column (e.g. an Employee ID like
  `009`) reads back as Excel's own displayed text for that cell, so a cell
  Excel auto-converted to a number and stripped the leading zero from will
  import as `9`, not `009` — formatting the column as Text in Excel before
  typing avoids this; CSV has no such ambiguity.
- **Two-phase: upload validates and previews, nothing is written until an
  explicit commit** — `POST /employee-imports` (`employeeImport.service.ts`'s
  `startEmployeeImport`) parses and validates every row, creating an
  `ImportJob` with status `Preview` (or `Rejected`, if `mode` is
  `AllOrNothing` and any row has an error) plus one `ImportJobError` row per
  invalid row — no `User` row is touched yet. `POST
  /employee-imports/:id/commit` (`commitEmployeeImport`) is the only thing
  that actually writes `User`/`UserRole`/`reportingManagerId` rows, in one
  transaction; a `Preview` job can instead be abandoned via `POST
  /employee-imports/:id/discard` (→ `Rejected`, payload cleared).
  `ImportMode` (`ValidRowsOnly` imports what's valid and skips the rest;
  `AllOrNothing` imports nothing if any row errors) and the full
  `ImportStatus` enum are both used exactly as originally modeled in Step 1.
- **`ImportJob.payload` (new nullable `Json` column) holds the validated,
  not-yet-committed rows between preview and commit** — including each
  row's password, but already argon2-hashed by validation time
  (`hashPassword`, reused from `modules/auth/password.ts`), never plaintext
  (BR-033). It's cleared (`Prisma.DbNull`) once the job reaches a terminal
  status. Every service function that returns a job
  (`start`/`get`/`commit`/`discardEmployeeImport`) strips this field before
  returning (`omitPayload()`), so a hash is never sent over the API even
  while a job is still in `Preview` — caught during live testing, not by
  type-checking.
- **Employee ID is the natural key, not an internal id** — a row whose
  Employee ID matches a non-archived `User.employeeId` updates that user
  (name/email/team/department/division/grade/jobTitle a.k.a. Designation,
  and password+`mustChangePassword` only if a new password was given); a new
  Employee ID creates a new `User` (password required in this case).
  `username` is derived from the email's local-part, lowercased, **only at
  `User` creation** — never touched on update, so a routine HR refresh can't
  silently change an existing employee's login username.
- **Role must already exist — no auto-create** — the Role column is matched
  case-insensitively against `Role.name` or `Role.code` (not archived); no
  match fails that row (`BADROLE`). A match grants the role via `UserRole`
  (idempotent, additive — existing roles on that user are untouched).
- **Reporting Manager Employee ID resolves in a second pass after every row
  is created/updated**, so a manager's row can appear later in the file than
  their report's row (a forward reference) and still resolve correctly;
  checks the in-batch employeeId→id map first, then the DB.
- **New `User` columns**: `employeeId` (unique, nullable), `team`,
  `division`, `grade`, `reportingManagerId` (self-FK, `onDelete: Restrict`).
  `jobTitle` (pre-existing) doubles as "Designation" on the import — no new
  column was added for it.
- **`MAX_ROWS = 5000`, not the SRS's 20,000** — commit runs synchronously
  inside one HTTP request (no async job runner exists), so this cap is
  deliberately conservative rather than matching the SRS figure.
- **Two real bugs found and fixed against an actual 193-row HR file** (not
  synthetic test data), both of which made commit silently fail on a real
  import while Preview-time validation reported no errors:
  1. **`users.grade` was `VARCHAR(20)`, too short for real values** like
     "Executive Vice President" (24 chars) or "Chief Executive Officer" —
     `validateRows` never checked its length, so these rows were marked
     valid, then `tx.user.create()`/`update()` inside the commit
     transaction threw Postgres error P2000 ("value too long for the
     column's type"), which rolled back *every* row in the batch, not just
     the offending ones. Fixed two ways: migration
     `20261221240000_widen_user_grade` widens the column to `VARCHAR(100)`
     (matching its HR-field siblings `team`/`department`/`division`), and
     `validateRows` gained a `checkLength()` helper now applied to every
     DB-bound string field that lacked one — `Email` (255),
     `Team`/`Department`/`Division`/`Designation`/`Grade` (100 after the
     widen) and the username derived from the email's local part (60) — so
     an out-of-range value becomes a clean per-row preview error instead of
     a transaction-ending DB exception.
  2. **Prisma's interactive-transaction default timeout (5s) was far too
     short for a real batch.** `commitEmployeeImport`'s transaction does
     several sequential round trips per row (user lookup, create/update,
     role-grant check, a hash-chained audit entry whose `writeAuditLog`
     itself does a `findFirst` to read the previous link) plus a second
     pass per row with a reporting manager — on a 188-row file this
     exceeded 5s, and Prisma's own transaction-expiry closed the
     transaction out from under the code (error P2028, "transaction not
     found"), again losing the whole batch. Fixed by passing an explicit,
     row-count-scaled `timeout` to `prisma.$transaction`
     (`Math.min(600_000, Math.max(30_000, rows.length * 500))`, i.e. 30s
     floor, 10 minute ceiling) and a 10s `maxWait`. The real 188-row file
     then committed successfully in ~7s. This is a mitigation sized to
     `MAX_ROWS`'s existing 5,000-row ceiling, not a fix for the underlying
     "commit runs synchronously in one request" design noted above — a
     file anywhere near that ceiling would still mean a multi-minute HTTP
     request.
- ~~Not built: FR-IMP-001's downloadable template file~~ — resolved:
  `GET /employee-imports/template.csv` and `/template.xlsx`
  (`employeeImport.service.ts`'s `buildImportTemplate`, registered in
  `employeeImport.routes.ts` *before* the `/:id` route, since both filenames
  would otherwise be swallowed by that route's `:id` segment) serve the
  exact 11 columns, correctly cased, plus two demo data rows (added later,
  at the user's request — the template originally shipped header-only, on
  the reasoning that a sample row risked being mistaken for a real employee
  if left in by accident; superseded once demo rows were explicitly asked
  for). The two rows (`DEMO_ROWS` in `employeeImport.service.ts`) use an
  unmistakably fake Employee ID/Name (`EMP-DEMO-001` "Jane Demo",
  `EMP-DEMO-002` "John Sample") so they still read as placeholders, and the
  second row's Reporting Manager Employee ID points at the first row's
  Employee ID to demonstrate that same-file forward reference. Both rows
  still have to pass real validation (a valid email, a password meeting the
  12-character policy) — confirmed live by uploading the generated template
  itself and getting 2/2 valid rows, 0 errors, then discarding that preview
  job without committing it. The Migration page's upload card has "Download
  Excel template" / "Download CSV template" links (plain `<a href=...
  target="_blank">`, same pattern as the Step 9 CSV report-export links
  elsewhere in the app — the session cookie rides along on that
  same-origin navigation, no fetch needed). The `.xlsx` template is
  generated by the same `XLSX` build used to parse `.xlsx` uploads, and was
  round-tripped back through that same parser to confirm it reads back
  exactly as written.
- **The `.xlsx` template's mandatory-column headers (Employee ID, Name,
  Email, Password, Role) render in red** — added at the user's request,
  after confirming the project's SheetJS build genuinely can't do this the
  obvious way: setting a cell's `.s` (font/fill style) is silently a no-op
  on write in SheetJS's community edition (style *writing* — not reading —
  is a Pro-only feature; confirmed by inspecting the written file's raw
  `styles.xml`, which carried none of the font-color info that had been
  set). The fix that does work, with no new dependency: a cell's custom
  number format (`.z`) is a separate, older OOXML mechanism, and a bracketed
  color directive in one — `"[Red]@"`, `@` being the text placeholder — *is*
  written and respected. `MANDATORY_COLUMNS` in `employeeImport.service.ts`
  sets `.z = "[Red]@"` on exactly those header cells after building the
  sheet. Confirmed genuinely red, not just plausible from the XML: opened
  the generated file in the machine's actual installed Excel via COM
  automation and exported it to PDF, which showed the mandatory headers in
  red and every other header in black — `Range.Font.Color` itself still
  reports default/black via automation either way, since the color is a
  render-time effect of the number format, not a font property, which is
  why checking the rendered PDF (not the object model) was the real test.
  CSV has no equivalent — it's plain text, so its template's headers are
  unstyled regardless of which columns are mandatory.
- **The `.xlsx` template's Role column is an Excel dropdown (data
  validation list)**, added at the user's request for every lookup-backed
  column across both import templates — see
  `backend/src/lib/xlsxDataValidation.ts` for the shared mechanism (used by
  Technology Import's own template too, below). SheetJS's community build
  can't write `<dataValidations>` either (same Pro-only gap as cell
  styles — confirmed empirically: setting an undocumented
  `ws['!dataValidation']`/`['!dataValidations']` property and writing
  produced no such element at all), and there's no alternate OOXML
  mechanism to lean on the way `[Red]@` covered the color case. Instead,
  `addXlsxDropdowns` post-processes the already-valid zip SheetJS wrote:
  unzips it with `fflate` (new dependency — zero transitive dependencies,
  `npm audit` clean, vetted the same way the project vetted SheetJS's own
  CDN build before adding it), splices a `<dataValidations>` element into
  the one worksheet's XML (positioned before `<ignoredErrors>`, since
  OOXML's `CT_Worksheet` schema fixes `dataValidations`' position in the
  element sequence — inserting it after `</sheetData>` unconditionally
  would make Excel silently "repair" the file by dropping it), re-zips
  with `fflate`. Every other part of the file passes through unmodified.
  The Role list itself is a live snapshot of the `Role` table at the
  moment the template is downloaded (same caveat as the Technology
  template's Category dropdown below: a role added afterwards needs the
  template re-downloaded to appear in the dropdown, but the real upload
  still validates Role against the live table regardless, same as always).
  Confirmed via real Excel COM automation (not just inspecting the XML):
  `Range.Validation.Type` came back `3` (`xlValidateList`) with the exact
  expected `Formula1`, and the file opened with no repair prompt.
- **Not built**: FR-IMP-005's "Should" priority import-history
  rollback/undo (a committed job can't be undone; only a still-`Preview`
  job can be discarded). Checklist/VAPT/client-finding bulk import also
  don't exist — only Employees and Technologies (below) have one.

## Technology Import (FR-IMP) — the second bulk-import module

Built the same way as Employee Import above, for the `Technology`/
`TechnologyVersion` catalog (FR-TEC) instead of the `User` directory:
`backend/src/modules/technology-import/` (`technologyImport.service.ts` +
`.routes.ts`, registered in `app.ts`) and the "Migration" nav item's new
Technologies tab, on the same `MigrationPage.tsx` the Employees tab moved to
(a small `MigrationConfig` record per tab supplies the headers, help text,
template links and the four API calls — list/upload/commit/discard/get —
the shared page body calls; the two tabs otherwise don't share state).
Same two-phase preview/commit mechanics, same CSV-or-Excel upload (reuses
the identical `parseUploadedWorkbook` dispatch and SheetJS CDN build), same
`ImportJob`/`ImportJobError` scaffolding (`importType: "Technology"`), same
`GET /technology-imports/template.csv`/`.xlsx` pattern (registered before
the `/:id` route for the same collision reason).

- **One row is a Technology, optionally carrying one of its Versions** — a
  row with no "Version Label" only creates/updates the Technology itself
  (Name/Category/Vendor/Description); a row with a Version Label also
  creates/updates that one `TechnologyVersion`. Several rows can share the
  same Name+Category to add more than one version for the same technology
  in a single file (e.g. one row per Tomcat version) — this is why
  Technology Import, unlike Employee Import, cannot simply trust an
  isNew/isExisting flag computed at preview time: `commitTechnologyImport`
  decides create-vs-update live, against the DB and against a
  same-transaction `technologyIdByKey` map, so a second row for a
  brand-new-this-batch Technology reuses the first row's id instead of
  trying (and failing, on the `[name, category]` unique constraint) to
  create it twice.
- **Natural keys, both matched case-insensitively** — a Technology's is
  `(name, category)` (same columns as the schema's own `@@unique([name,
  category])`); a TechnologyVersion's is `(technology, versionLabel)` (same
  as `@@unique([technologyId, versionLabel])`). Within one file, the
  duplicate-row check keys on `name|category|versionLabel` together (blank
  versionLabel included), so two rows adding two different versions of the
  same technology are not flagged as duplicates, but two identical rows
  are.
- **"First row for a given Name+Category wins" for Vendor/Description** —
  only the first time a Technology's key is seen in the batch does
  `commitTechnologyImport` touch its Vendor/Description (and only fields
  actually given in that row — a blank Vendor/Description never overwrites
  an existing value, on this first-seen row or any other); every later row
  sharing that key only touches its own Version. This was a deliberate
  design choice over "every row re-applies its own Vendor/Description",
  which would let a later, blank-Vendor version-only row silently erase a
  Vendor set by an earlier row in the same file — the realistic shape of
  this sheet is one Vendor/Description-bearing row per technology followed
  by version-only rows, so this is both simpler and safer than re-applying
  on every row.
- **Category validates against the same `TechnologyCategory` lookup
  `createTechnology` already enforces (BR-009)** — a category added in
  Configuration → Technologies is immediately usable in the next Technology
  Import, same as Employee Import's own Role-lookup validation.
- **Support Status/Release Date/End Of Support Date/Is Recommended/Notes
  are all TechnologyVersion-only fields** — giving any of them on a row
  with no Version Label is a validation error (`NOVERSION`) rather than a
  silently-discarded value. Support Status, when given, is matched against
  the four `SupportStatus` enum values case- and space-insensitively (so
  "End Of Support" and "endofsupport" both match `EndOfSupport`); Is
  Recommended accepts Yes/No/True/False/1/0 case-insensitively; Release
  Date/End Of Support Date accept anything `Date` parses.
- **Column headers**: Name, Category, Vendor, Description, Version Label,
  Support Status, Release Date, End Of Support Date, Is Recommended, Notes
  — all required as header-row columns (same convention as Employee
  Import: every column must be present in the header even though most cell
  values are optional).
- **The template carries two demo data rows**, same as Employee Import's
  (added at the same request): `DEMO_ROWS` in `technologyImport.service.ts`
  is "Example Technology"/"Tool" twice — the second row leaves
  Vendor/Description blank, demonstrating the "first row for a Name+Category
  sets them, later rows only add a Version" rule documented above. Verified
  live the same way: uploading the generated template gave 2/2 valid rows,
  0 errors, discarded without committing.
- **The `.xlsx` template's mandatory headers (Name, Category) render in
  red**, same `[Red]@` number-format technique as Employee Import's template
  — see that section's own bullet for why (SheetJS community edition can't
  write cell styles) and how it was confirmed (opened in actual Excel via
  COM automation, exported to PDF).
- **The `.xlsx` template has three Excel dropdowns**: Category (a live
  snapshot of the `TechnologyCategory` lookup, same caveat as Employee
  Import's Role dropdown — re-download the template to pick up a category
  added since), Support Status (static: the four `SupportStatus` enum
  values), and Is Recommended (static: Yes/No). Same shared mechanism as
  Employee Import's Role dropdown — see that section's bullet on
  `addXlsxDropdowns`/`fflate` for how, since SheetJS can't write
  `<dataValidations>` either. All three confirmed via real Excel COM
  automation, including a far-down cell in the range (row 500) to confirm
  the dropdown isn't just on the first data row.
- **Verified live** (curl + a hand-built `.xlsx` via the same SheetJS
  build): a new Technology with its first Version; a second Version added
  to that same Technology in the same file; an existing Technology
  (`Java`/`Language`) matched case-insensitively and vendor-updated without
  creating a duplicate row or disturbing its existing versions; every
  validation error (`BADCATEGORY`, missing Name, in-file `DUPFILE`,
  `NOVERSION` + `BADSTATUS` together on one cell); commit, discard, and the
  `.xlsx` template round-tripped back through the same parser used for
  uploads. All test fixtures (technologies, versions, import jobs) were
  removed again afterwards via a throwaway script — none of it is real
  catalog data.
- **Not built**: same deferrals as Employee Import — no import-history
  rollback/undo, and no RBAC gate on who may run this import.

## Roles (RBAC master data) — the first Role CRUD/mapping UI

`Role`/`Permission`/`RolePermission`/`UserRole` have existed in the schema
since Step 1, but until now nothing exposed `Role` itself through the API or
UI — only `UserRole` was ever written, one row at a time, by
`employeeImport.service.ts`'s role grant during a commit. This added the
missing piece: `backend/src/modules/roles/` (`roles.service.ts` +
`roles.routes.ts`, registered in `app.ts`) and a new "Roles" entry in
Configuration's submenu (`ConfigRolesPage` in `ConfigurationPage.tsx`).

- **`GET`/`POST /roles`** create a role (code, name, optional description);
  `POST` upper-cases the code and rejects a code or name that collides with
  an existing role (archived or not — both are covered by the DB's unique
  index on each column), via the generic `Errors.duplicate()`.
- **`GET /roles/:id`, `POST /roles/:id/users`, `DELETE /roles/:id/users/:userId`**
  map/unmap a role to a user directly — the Configuration page's "Map a role
  to a user" card uses the shared `EmployeePicker` to pick someone. Mapping
  is idempotent (a repeat assignment is a no-op, same convention as
  `employeeImport.service.ts`'s own role grant); unmapping soft-archives the
  `UserRole` row (BR-042) rather than deleting it.
- **This is also what FR-IMP's Role column validates against** — Migration's
  Employees tab (`MigrationPage.tsx`) fetches and displays the live role list as a
  hint under the upload form, with a link back to Configuration → Roles, so
  a role added there is visibly and immediately usable in the very next
  CSV/Excel import; no copy of the role list exists anywhere to keep in
  sync, and this was confirmed live (a role created via the API was matched
  and accepted by an import in the same test run).
- **Still no RBAC enforcement** — this is master-data management for the
  `Role` table itself, not the "full scope/permission enforcement on every
  endpoint" that BR-040 calls for and every step since Step 2 has deferred.
  Creating a role or mapping it to a user here only requires
  `requireAuth` (being logged in), same as everywhere else in the app;
  nothing reads `RolePermission` to gate any action yet, and `Permission`
  itself still has no admin UI of its own (only seed data).

## Employees: Add/Edit/Activate-Deactivate

`EmployeesPage.tsx` was read-only (`GET /users?search=` only) until this —
`backend/src/modules/users/users.service.ts`/`users.routes.ts` gained
`POST /users`, `PUT /users/:id` and `PUT /users/:id/status`, and the page
gained an "Add employee" card, an "Edit employee" card (populated by an
Edit button per row), and an Activate/Deactivate button per row.

- **`createUser`/`updateUser` are a single-employee equivalent of FR-IMP's
  bulk import** — same rules as `employeeImport.service.ts`'s per-row
  validation (email format/uniqueness, password policy via
  `validatePasswordPolicy`, `username` derived from the email's local part
  **only at creation**, never touched on edit), reusing `roles.service.ts`'s
  `assignUserToRole` for the optional Role field on create rather than
  duplicating that logic. Unlike the bulk importer, Role is optional here —
  an employee can be added and have a role mapped later from Configuration →
  Roles.
- **Every DB-bound string field is length-checked before the write**
  (`checkLength()`, the same pattern and limits as
  `employeeImport.service.ts` gained after the `users.grade` VARCHAR(20)
  incident above) — this path could otherwise hit the identical Postgres
  P2000 error for a single manually-typed employee, not just a bulk import.
- **Active/Inactive is a reversible operational toggle, not BR-042's
  archive** — `setUserStatus` only ever sets `Active` or `Inactive` (never
  `Locked`/`Pending`, which stay system-managed: lockout and MFA-pending
  respectively); `auth.service.ts` already rejects sign-in for any
  non-Active status, confirmed live by deactivating a test account and
  watching its own login attempt fail with ST-1003, then reactivating and
  confirming the status flips back. Reactivating also clears
  `failedLoginCount`/`lockedUntil`, since there is still no separate
  "unlock" action anywhere in the app. **Guard**: an actor cannot deactivate
  their own account (`Errors.invalidValue`), the one hard safety check this
  has, given BR-040's RBAC is still globally unenforced and there is no
  second administrator role to fall back on.
- **Edit's "Reporting manager" field** shows the current manager's name as
  text plus the shared `EmployeePicker` to replace it (a "clear" link unsets
  it to null) — staged in local form state until the form's own Save
  button submits everything together, the same pattern
  `VulnerabilityDetailPage.tsx`'s `OwnerControl` already established for
  this component, not an immediate-on-pick write.
- **Still missing**: no archive/soft-delete action on this page (BR-042) —
  Active/Inactive is the only account-level control exposed; and, same
  carried-over gap as everywhere else, no RBAC (`requireAuth` only — any
  logged-in user can add, edit or deactivate any employee, including
  reactivating a locked-out account).

## Conventions carried over from the SRS (Section 24.1)

- Every table: surrogate `id` PK, plus `created_at`, `created_by`, `updated_at`,
  `updated_by`, `row_version` (optimistic locking), `is_archived` — except
  append-only tables (`audit_logs`, `status_history`, `import_job_errors`,
  `deployment_verifications`), which only get `created_at`/`created_by`.
- No physical deletes on business records (BR-042). Archive, never drop a row.
- No secrets stored anywhere (BR-033) — only vault/credential references.
- Timestamps in UTC; date-only fields have no time zone (BR-054).
- Status fields with a transition table are validated in the service layer,
  not just by a DB check constraint.

## Repo layout

```
backend/   Express API, Prisma schema, migrations
frontend/  React app (Vite)
```

## Local setup

```
npm install
npm run db:up            # starts Postgres via docker-compose
cp backend/.env.example backend/.env
npm run prisma:migrate   # applies the schema
npm run dev:backend
npm run dev:frontend
```
