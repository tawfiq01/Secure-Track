# SecureTrack

Centralized Product, Client & Application Security Management System — one
master record per vulnerability, one record per affected client installation,
four independent status dimensions (fixation, deployment, verification, risk
acceptance). Full specification in `SecureTrack SRS IEEE 29148 Final.pdf`.

Stack: **Node.js + Express + TypeScript** (API), **Prisma** (ORM/migrations),
**PostgreSQL 16** (database), **React + TypeScript + Vite** (web app). See
`CLAUDE.md` for how this maps onto the SRS's architecture section and for the
build order this project follows.

## Getting started

```bash
npm install
npm run db:up                        # starts Postgres in Docker
cp backend/.env.example backend/.env # edit SESSION_SECRET before anything real
npm run prisma:migrate -w backend    # creates the schema
npm run seed -w backend              # creates the bootstrap admin account
npm run dev:backend                  # API on http://localhost:4000
npm run dev:frontend                 # web app on http://localhost:5173
```

Sign in with `admin` / the password the seed script prints, then change it —
`mustChangePassword` is set on the bootstrap account but the UI flow for that
isn't built yet.

## Status

Phase 1, Step 1 (Foundations) only: user accounts, roles, permissions, scopes,
session-based login with lockout, audit log with hash chaining, settings and
lookup-value tables. Everything else in the SRS (products, clients, the
vulnerability register, deployments, reports, dashboards, …) is still to come,
in the order given in `CLAUDE.md`.
