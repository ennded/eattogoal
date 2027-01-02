# Hosting Eat2Goal

Every value the host needs. Never put a real value in this file or in git.

## Before you start

- Login is with Google only. Phone login needs a real SMS provider, which is not built yet, so `PHONE_LOGIN_ENABLED=true` stops the API in production.
- Use a new, empty database. An account that only has a phone number cannot log in or be deleted while phone login is off.
- The web app calls `/api/v1` on its own address. So the web app and the API need one public address: the host sends `/api` to the API and everything else to the web files, with `index.html` for unknown pages.
- Set the real owner name in `OWNER_NAME` (`packages/shared/src/legal/legal.ts`). The web build fails while it is `[OWNER NAME]`. Never set `ALLOW_OWNER_PLACEHOLDER` on a host: it is for CI only.

## Build and start

```bash
npm ci
npm run build
npm run start --workspace=@eat2goal/api
```

- Node 22. The web files are in `apps/web/dist`.
- Health check: `GET /api/v1/health` answers 200. `db` in the answer must be `connected`.
- The API does not start with a missing or unsafe value. The error names the value, never what is in it.

## API: required

| Name | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `MONGODB_URI` | The address of the production database, with the database name in it |
| `WEB_ORIGIN` | The public `https://` address of the web app, without a path |
| `GOOGLE_CLIENT_ID` | The WEB client ID from Google Cloud |
| `JWT_SECRET` | Random, 32 or more characters |
| `JWT_REFRESH_SECRET` | Random, 32 or more characters, different |
| `OTP_SECRET` | Random, 32 or more characters, different. Needed also when phone login is off |
| `HEALTH_ENCRYPTION_KEY` | 64 hex characters: `openssl rand -hex 32`. It encrypts the body and health answers. Keep a safe copy outside the host: without it these answers are lost, and with another one nobody can open their profile |
| `TRUST_PROXY_HOPS` | How many proxies stand in front of the API, often `1`. Ask the host. Too low: all visitors share one limit. Too high: the limits can be passed |

## API: optional

| Name | Value |
| --- | --- |
| `PORT` | Most hosts set it. Default `4000` |
| `LOG_LEVEL` | Default `info` |
| `PHONE_LOGIN_ENABLED` | Leave out, or `false` |
| `DEV_OTP_IN_RESPONSE` | Leave out. `true` stops the API in production |
| `GOOGLE_ANDROID_CLIENT_ID` | Usually leave out: the Android app uses the web client ID |
| `INSTAMART_ENABLED` | `true` turns on the Swiggy cart. Then the next three are needed |
| `INSTAMART_CLIENT` | `swiggy` |
| `INSTAMART_TOKEN_KEY` | 64 hex characters, its own: `openssl rand -hex 32` |
| `SWIGGY_REDIRECT_URI` | `https://<your address>/api/v1/instamart/callback`, exactly as registered with Swiggy |
| `INSTAMART_CHECKOUT_ENABLED` | `true` lets users place real orders. Leave out until you want that |
| `SWIGGY_BASE_URL` | Leave out |

## Web and Android: set before the build

These are built into the app and visible to everyone. No secrets.

| Name | Where | Value |
| --- | --- | --- |
| `VITE_GOOGLE_CLIENT_ID` | web | The same as `GOOGLE_CLIENT_ID` |
| `EXPO_PUBLIC_API_URL` | Android | The public `https://` address, without `/api/v1` |
| `EXPO_PUBLIC_WEB_URL` | Android | The public `https://` address of the web app, the same as `WEB_ORIGIN`. The app opens `/privacy` and `/terms` there |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | Android | The same as `GOOGLE_CLIENT_ID` |

## Google Cloud

- Web client: add the public `https://` address under "Authorized JavaScript origins".
- Android client: the package name and the SHA-1 of the key that signs the release. With Play App Signing that is the key shown in the Play Console.
- Publish the consent screen, or only test users can log in.

## Encrypted answers

- Body and health answers are encrypted before they go into the database. The start log of the API shows a short `Health key fingerprint`. It is a one-way hash, not a part of the key.
- A database with answers from before the encryption: stop the old API version, start the new one, and run this with the same `MONGODB_URI` and `HEALTH_ENCRYPTION_KEY`. Without `--apply` it only shows the counts. The fingerprint must be the same as in the log.

  ```bash
  npm run encrypt-profiles --workspace=@eat2goal/api
  npm run encrypt-profiles --workspace=@eat2goal/api -- --apply
  ```

  On a host without the development packages: `node apps/api/dist/scripts/encryptProfiles.js`.
- Never go back to an API version from before the encryption. It would read an encrypted profile as one without allergies.
- Snapshots the database host made before still hold the old values until they expire.

## The first admin

1. Open `/admin` on the web app and sign in with Google. The page shows your account ID with a copy button.
2. Run this where `MONGODB_URI` is the production database:

   ```bash
   npm run make-admin --workspace=@eat2goal/api -- <account ID>
   ```

   On a host without the development packages: `node apps/api/dist/scripts/makeAdmin.js <account ID>`.
3. Check the database name, the account date and the login method, then type `yes`.
4. Load `/admin` again.
