# Eat2Goal

Eat2Goal turns a health goal into an exact 7-day Indian meal plan and a grocery list, then
fills the user's grocery app cart after approval. It is a mobile-first PWA for Indian users.

This repository currently contains **project setup only** (Feature 1): the monorepo, the API
skeleton, the web app shell with 5 placeholder tabs, and shared types. No login, food data, AI,
payments, Swiggy integration or deployment yet.

## Requirements

- Node.js 22 (see `.nvmrc`)
- npm 10+
- A MongoDB Atlas free cluster (see below) — the API will still start without one, but
  `GET /api/v1/health` will report `db: "disconnected"`.

## MongoDB Atlas free cluster setup

1. Go to <https://www.mongodb.com/cloud/atlas/register> and create a free account.
2. Create a new project, then click **Build a Database** and choose the **M0 Free** tier.
3. Pick a cloud provider/region and create the cluster (this takes a few minutes).
4. Under **Database Access**, add a new database user with a username and password.
5. Under **Network Access**, add your current IP address (or `0.0.0.0/0` for local development
   only — never use this in production).
6. Once the cluster is ready, click **Connect** → **Drivers**, copy the connection string, and
   replace `<user>`, `<password>` and the database name as needed.
7. Paste that connection string into `MONGODB_URI` in your local `.env` file (copy it from
   `.env.example` first).

## Install

```bash
npm install
```

## Run (development)

```bash
npm run dev          # starts the web app and the API together
npm run dev:web      # web app only (Vite, default http://localhost:5173)
npm run dev:api      # API only (default http://localhost:4000)
```

The web app proxies `/api` requests to the API in development.

## Test

```bash
npm run test
```

## Build

```bash
npm run build
```

## Other scripts

```bash
npm run lint        # ESLint across the whole repo
npm run format      # Prettier, writes changes
npm run typecheck   # TypeScript, no emit, across all workspaces
```

## Project structure

```
apps/web        React + Vite PWA (frontend)
apps/api        Express + Mongoose API
packages/shared Shared Zod schemas, types and (later) the nutrition engine
```
