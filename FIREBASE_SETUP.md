# Configure a Liftwork environment

Use separate Firebase and Supabase projects for staging and production. The existing `liftwork-auth-5912` Firebase project and `cystqyjssjmnhvgyjkxw` Supabase project contain staging fixtures. Do not give their tokens access to production.

## Firebase Authentication

1. Register a Web app in Firebase. Under Authentication enable Email/Password and Google only. Set the support address and brand. Use one account per email, email enumeration protection and a password policy enforcing 12–128 characters. Review request quotas and configure abuse monitoring. The staging providers were provisioned using Firebase CLI Auth deployment, followed by project-specific authorized domains and password policy.
2. Add exact hostnames to Authorized domains. Use `localhost` and `127.0.0.1` for staging development, plus the stable Vercel branch hostname displayed on the deployment. For production use `lift-force.vercel.app`. Do not authorize arbitrary preview hosts. Retain the project's default Firebase auth domain and its Google OAuth callback `https://<project>.firebaseapp.com/__/auth/handler`.
3. Review verification and password reset templates, sender, and language. Staging uses the default Firebase-hosted handlers with a continue URL at the current origin's `/sign-in`. To use the Liftwork forms, point the template action URL to `https://<host>/auth-action`. The app accepts `mode=verifyEmail` and `mode=resetPassword` with a Firebase action code. Keep the Firebase-hosted handler for other Firebase actions. Avoid logging action URLs. Validate delivery to real inboxes and expired or reused codes before release.
4. Create a dedicated service account for the Next.js server in that Firebase project. The tested custom role has only `firebaseauth.users.get` and `firebaseauth.users.update`. No user export, deletion, bulk creation or token-minting privilege is needed. Use separate credentials per environment. Keep the private key out of the repository and restrict access to Vercel environment settings. If a key is exposed, revoke it and rotate the session key.
5. The server handles the [custom claim](https://firebase.google.com/docs/auth/admin/custom-claims) on verified sign-in. Do not configure a second claim writer. An ID token issued before the claim is set will not have authenticated access. The endpoint exchanges the refresh token and verifies the updated ID token before creating the session.

## Supabase

1. Apply the reviewed migrations in order to an empty staging project. For an existing project reconcile the history before applying anything. Use [the release runbook](MIGRATION_AND_ROLLBACK.md). Never load the local seed on a hosted project.
2. In a trusted database session configure a single issuer pair after the identity migration. Replace the placeholders with that environment's identifiers. The Supabase issuer must match its signed access tokens exactly, including any custom domain.

```sql
insert into private.web_auth (firebase_project,supabase_issuer)
values ('<firebase-project-id>', 'https://<supabase-ref>.supabase.co/auth/v1');
```

3. In Authentication → Third-Party Auth add Firebase with the same Firebase project ID. Alternatively use the [management integration endpoint](https://supabase.com/docs/reference/api/v1-create-project-tpa-integration) with the OIDC issuer `https://securetoken.google.com/<firebase-project-id>`. Confirm the integration has resolved public signing keys. Leave Supabase Auth and its email settings available to existing mobile users. No Supabase signing secret, service key or management token belongs in the application.
4. Confirm that RLS covers all 35 public tables. Check that only `profile-media` is public, that the documents bucket is private and that ownership is expressed using the resolved account UUID. Keep the private schema outside the Data API. Review security and performance advisors.

## Environment and local testing

Install Node 24 and pnpm 11.19.0. Copy `.env.example` to the Git-ignored `.env.local`. Set the four public Firebase variables from Web app configuration, Supabase URL and publishable key, and the exact site origin. For local sign-in use `http://localhost:3000`. Use HTTPS outside loopback.

Set `GOOGLE_APPLICATION_CREDENTIALS` to a local absolute path to the service-account JSON or set `FIREBASE_SERVICE_ACCOUNT_JSON` to the server-only JSON object as a string. On Vercel store the latter as a sensitive variable. Set `SESSION_SECRET` to a unique random 32-byte base64url value per environment. Generate it with a password manager or a local secret generator. Never expose these settings through NEXT_PUBLIC variables. Restrict access to local files. Only public SDK configuration is allowed in browser bundles.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Without any configuration, public development pages use read-only examples. No Firebase sign-in is simulated. For local Supabase, the CLI stack can run the SQL migrations and legacy seed. Its development seed users are not Firebase logins. This app rejects `FIREBASE_AUTH_EMULATOR_HOST`. Unsigned emulator tokens cannot establish hosted Supabase sessions. Use PGlite for deterministic SQL tests and isolated real projects for end-to-end tests.

## Vercel preview

In the existing `lift-force` project scope every staging value to Preview and the exact Git branch `feature/firebase-auth-migration`. Set NEXT_PUBLIC_SITE_URL to the full HTTPS branch origin, without a trailing slash. Keep preview protection enabled. Open the branch alias, since the session endpoint rejects a different origin. Rebuild after any environment changes. See [Vercel environments](https://vercel.com/docs/environment-variables).

Run `pnpm test:browser` against the local server with Chrome. For optional `pnpm test:staging` create ignored `.env.staging-test` with STAGING_EMAIL and STAGING_PASSWORD for a verified, disposable staging WORKER at example.test. Only the isolated project pair named above is allowed. The test can provision that worker and checks concurrent login callbacks, invalid tokens, CSRF, role isolation, mobile logout and protected routing. It requires the configured server running locally.

A Firebase Admin verification success followed by PGRST301 means the Supabase gateway did not accept the JWT. Check the target project, issuer, resolved keys, verified email and refreshed transport claim. Never fix this by using a service key for ordinary reads or writes.
