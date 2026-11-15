# Admin Security

Admin API routes require a database `role: "admin"`, a current session version, and a verified authenticator session. The role claim in a browser session only controls dashboard visibility; it is not sufficient authorization for API access.

## Configure

Set `ADMIN_EMAIL` to the normalized email allowed to bootstrap the first admin role. A successful credentials or Google sign-in for that account promotes its database role to `admin`; remove or change this variable after promoting administrators manually if bootstrap is no longer needed.

Generate a persistent 32-byte encryption key:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set the output as `ADMIN_MFA_SECRET` in local environment configuration and in Vercel for each intended deployment environment. It must remain a 64-character hexadecimal string. Do not commit the value or rotate it without re-enrolling every admin account.

For automated post publishing and related-topic tools, set `SYSTEM_USER_EMAIL` separately to the account that owns generated content. This value is not an authorization credential.

## API Origin And Rate-Limit Configuration

Unsafe API requests (`POST`, `PUT`, `PATCH`, and `DELETE`) must include an `Origin` matching an exact configured application origin. The production origins `https://spinpapa.com` and `https://www.spinpapa.com` are allowed by default. `NEXTAUTH_URL` is also allowed. Set `APP_ORIGINS` to a comma-separated list of exact origins for custom domains or Vercel preview deployments, for example `https://preview.example.com,https://spinpapa-git-feature-team.vercel.app`. Do not use wildcard origins. Missing and foreign origins are rejected; `/api/auth/**` is exempt because NextAuth applies its own CSRF and state checks.

Share metrics are limited to 30 requests per minute per IP, quiz completion to 20 per minute, and guest poll voting retains its existing per-IP limit. To share these counters across Vercel instances, configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` with an Upstash Redis REST database. The shared counter uses an atomic Redis script. Without valid credentials, these rules fall back to per-instance memory and therefore do not provide a globally consistent cap. Keep the token in deployment secrets; never commit it.

## Enroll And Use

After deploying the configuration, sign in and open `/dashboard/admin/security`. Add the displayed secret to an authenticator app and verify its current six-digit code. Subsequent admin sign-ins must complete the same checkpoint. Verification is bound to the current session and expires after eight hours.

Use **Revoke all admin sessions** after suspected credential exposure. It increments the account's session version, invalidating all admin API access for older sessions and requiring sign-in and MFA again.

## Recovery

If an authenticator is lost, an operator with secure database access must disable MFA and clear the encrypted secret for that admin account, then revoke its sessions and have the admin enroll again. If `ADMIN_MFA_SECRET` is lost, existing encrypted TOTP secrets cannot be decrypted; re-enroll all administrators after deploying a replacement key through the secure configuration channel.