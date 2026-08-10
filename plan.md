# LOCAL-DEV-BOOTSTRAP-AUTH-PLAN

## CLAIMS

- **C1 — This is a pure Next.js frontend task; no Python/FastAPI service, Pydantic model, `uv`, or backend dependency is required.** | **EVIDENCE / SOURCE:** `CLAUDE.md`, `frontend/package.json`, and `frontend/tsconfig.json`. | **CONFIDENCE:** high — the project is a filesystem-backed Next.js App Router application.
- **C2 — Existing runtime controls already provide the server-side fixed-runner proxy, signed operator-session validation, CSRF, same-origin checks, strict task/idempotency/request-ID validation, cancellation-only DELETE, timeout handling, and safe DTO projection.** | **EVIDENCE / SOURCE:** `frontend/src/lib/runtime/charterBuilder.ts`, runtime API routes, and tests under `frontend/tests/unit/api/`; implementation originates at `a6912d4`. | **CONFIDENCE:** high — these protections are present and must remain intact.
- **C3 — The smallest safe local-development change is an explicitly opted-in loopback-only dev session bootstrap, not a general authentication bypass.** | **EVIDENCE / SOURCE:** the task requires local operation without manual external identity provisioning while requiring strong separation for operator mode. | **CONFIDENCE:** high — a server-signed local cookie permits existing mutation routes to continue requiring a valid session.
- **C4 — Top-level navigation and capability-session provisioning require different browser proofs.** | **EVIDENCE / SOURCE:** normal browser document navigation may omit `Origin`, while a same-origin capability fetch can provide an exact `Referer`, `Sec-Fetch-Site: same-origin`, or an `Origin` header. | **CONFIDENCE:** high — treating navigation and API fetch as identical would make the localhost workflow unreachable.
- **C5 — The server gate must use the actual incoming host and request metadata, not synthesize its request URL from `HANGAR_PUBLIC_ORIGIN`.** | **EVIDENCE / SOURCE:** current `CharterBuilderLaunchGate.tsx` constructs a request using the configured public origin, which can incorrectly evaluate an unsafe incoming host as loopback. | **CONFIDENCE:** high — actual host/origin/referer/cookie values are required for correct gating.
- **C6 — The direct Compose workflow must use the actual `Host` and direct request protocol; untrusted `x-forwarded-host` and `x-forwarded-proto` must not override them.** | **EVIDENCE / SOURCE:** no trusted ingress configuration exists in hangar-web, and the requested workflow directly publishes the browser origin on localhost port 4000. | **CONFIDENCE:** high — accepting attacker-controlled forwarded headers would allow host/origin confusion.
- **C7 — The capability endpoint must not be universally unauthenticated.** | **EVIDENCE / SOURCE:** current capability route always requests `requireSession: false`; the required behavior is that anonymous operator and bootstrap-disabled dev requests do not probe. | **CONFIDENCE:** high — only a valid operator session or eligible explicit dev bootstrap may authorize probing.
- **C8 — Loopback matching must accept exactly `localhost`, `127.0.0.1`, and `::1`, including bracketed IPv6 URL syntax, while rejecting lookalikes such as `localhost.evil.example`.** | **EVIDENCE / SOURCE:** critic requirement and origin security boundary. | **CONFIDENCE:** high — normalized exact equality prevents suffix/prefix bypasses.
- **C9 — `RUNNER_CONTROL_TOKEN` remains server/container-only and must never appear in browser-safe types, client code, public JSON, cookies, or `NEXT_PUBLIC_*` variables.** | **EVIDENCE / SOURCE:** existing token-security tests and server-only runtime module. | **CONFIDENCE:** high — this is an explicit task requirement.
- **C10 — No compose file or repository other than hangar-web may be edited.** | **EVIDENCE / SOURCE:** task explicitly requires documenting the uber-hangar environment contract without compose edits. | **CONFIDENCE:** high — the implementation allowlist must exclude `docker-compose.yml`, uber-hangar, and all other repositories.
- **C11 — Completion requires a separate clean hangar-web-only commit gate with the final source SHA reported.** | **EVIDENCE / SOURCE:** critic requirement. | **CONFIDENCE:** high — this is an acceptance criterion, not an open question.
- **C12 — No real runner E2E claim is appropriate.** | **EVIDENCE / SOURCE:** coordinator task defers runner E2E to a later cross-repository gate. | **CONFIDENCE:** high — tests should mock runner responses and validate the proxy/security boundary only.

## PLAN

### Scope and implementation strategy

Implement a narrowly scoped local bootstrap in hangar-web only:

1. Add `HANGAR_DEV_OPERATOR_BOOTSTRAP`, defaulting to `false`.
2. Parse it as enabled only when its value is exactly `"true"`.
3. Fail closed in production when dev mode is requested.
4. Validate bootstrap configuration as loopback-only.
5. Use actual incoming request metadata in the server gate.
6. Keep top-level document navigation gating feasible when the browser omits `Origin`.
7. Require a browser-feasible same-origin proof for session bootstrap through the capability endpoint.
8. Permit capability probing without an existing session only for an eligible explicit local-dev bootstrap request.
9. For all other callers, require a valid signed operator session before probing.
10. Provision a signed HttpOnly operator cookie only for an eligible local-dev capability request.
11. Leave launch, status, and cancellation routes requiring `hasValidOperatorSession()`.
12. Preserve all current CSRF, origin, validation, DTO, token-isolation, and cancellation behavior.

### Browser-proof policy

The implementation must distinguish these request classes.

#### Top-level document navigation

A page navigation to `/` or `/runs` may omit `Origin`. The server gate may render a bootstrap-capable component when all of the following hold:

- the actual request URL/Host is an exact configured loopback origin;
- `Origin`, if supplied, exactly matches the configured public origin;
- `Referer`, if supplied, has the exact configured public origin;
- no unsafe/mismatched Referer is present;
- the request has navigation semantics:
  - `Sec-Fetch-Mode: navigate` and
  - `Sec-Fetch-Dest: document`;
- or the deployment’s direct navigation request has equivalent trusted navigation metadata.

A missing `Origin` alone must not make a safe direct localhost document navigation unreachable. The gate does not set cookies; it only performs server-side capability gating and emits the client component when the fixed runner is available.

#### Capability-session bootstrap fetch

The capability GET is a same-origin API fetch. Sessionless bootstrap requires:

- actual request Host/URL exactly matches the configured loopback public origin;
- no forwarded host/protocol override is accepted;
- if `Origin` is present, it exactly matches the configured public origin;
- if `Referer` is present, its origin exactly matches the configured public origin;
- an unsafe Referer always rejects bootstrap, even if another header appears favorable;
- when `Origin` is absent, the request must provide either:
  - an exact same-origin `Referer`; or
  - `Sec-Fetch-Site: same-origin` with a same-origin fetch mode;
- a request with neither Origin, exact Referer, nor same-origin fetch metadata is not eligible for sessionless bootstrap.

This is browser-feasible because a capability fetch from the rendered localhost page normally carries an exact Referer or same-origin fetch metadata. The tests must include a successful browser-like request with no `Origin` but exact `Referer`.

#### State-changing requests

- Launch POST requires an exact `Origin` header through the existing `sameOrigin(request, config, true)` behavior, plus CSRF.
- Cancellation DELETE requires an exact `Origin` header, plus CSRF.
- Status GET does not require an Origin when none is supplied, but rejects any supplied mismatched Origin or unsafe Referer under existing same-origin rules.

### Files to create

#### `docs/local-development.md`

Document the exact environment contract uber-hangar’s Compose configuration must pass to the hangar-web container:

```dotenv
RUNNER_CONTROL_MODE=dev
HANGAR_DEV_OPERATOR_BOOTSTRAP=true
CHARTER_BUILDER_RUNNER_URL=http://<runner-service>:<runner-port>
RUNNER_CONTROL_TOKEN=<canonical unpadded base64url token for at least 32 random bytes>
HANGAR_OPERATOR_SESSION_SECRET=<random local HMAC signing secret>
HANGAR_PUBLIC_ORIGIN=http://localhost:4000
HANGAR_RUNTIME_TIMEOUT_MS=1000
```

The document must state:

- The browser-visible hangar-web origin is `http://localhost:4000`.
- `HANGAR_PUBLIC_ORIGIN` must exactly match that origin, including port.
- `CHARTER_BUILDER_RUNNER_URL` is a container-reachable server URL and is never sent to the browser.
- `RUNNER_CONTROL_TOKEN` is server/container-only and must not use a `NEXT_PUBLIC_*` name.
- `HANGAR_OPERATOR_SESSION_SECRET` is required to sign the local bootstrap session.
- `HANGAR_DEV_OPERATOR_BOOTSTRAP=true` is explicit local-only opt-in.
- The flag is ignored in operator mode and rejected in production.
- `RUNNER_CONTROL_MODE=operator` still requires a separately provisioned valid signed `hangar_operator_session`.
- Direct Compose uses the actual Host `localhost:4000`; forwarded host/protocol headers are not part of the trust contract.
- Missing/invalid configuration or an unavailable runner leaves runtime controls absent and the read-only UI unchanged.
- No compose file is changed by this task; uber-hangar owns environment wiring.
- The implementation does not claim real runner E2E.

### Files to modify

#### `.env.example`

Add the new safe default:

```dotenv
# Explicit opt-in for loopback-only local operator-session bootstrap.
# Ignored outside dev mode and rejected by production processes.
HANGAR_DEV_OPERATOR_BOOTSTRAP=false
```

Update comments to distinguish standalone hangar-web’s usual port from the uber-hangar integration origin. Preserve disabled mode as the default.

Do not add any public token variable and do not modify a compose file.

#### `frontend/src/lib/runtime/charterBuilder.ts`

Extend the server-only `RuntimeConfig` interface:

```ts
export interface RuntimeConfig {
  state: RuntimeConfigState
  mode: string
  runnerUrl: string | null
  token: string | null
  sessionSecret: string | null
  publicOrigin: string | null
  timeoutMs: number
  devOperatorBootstrap: boolean
}
```

Add explicit server-only helpers:

```ts
export function canBootstrapDevOperatorSession(
  request: Request,
  config: RuntimeConfig,
): boolean

export function canRenderDevBootstrapNavigation(
  request: Request,
  config: RuntimeConfig,
): boolean

export function provisionDevOperatorSession(
  response: NextResponse,
  request: Request,
  config: RuntimeConfig,
): void
```

##### Configuration rules

- Parse `HANGAR_DEV_OPERATOR_BOOTSTRAP` with exact equality to `"true"`.
- Unknown modes remain disabled.
- `RUNNER_CONTROL_MODE=dev` with `NODE_ENV=production` returns disabled.
- Operator mode ignores the bootstrap flag completely.
- Bootstrap requires a valid absolute root `HANGAR_PUBLIC_ORIGIN`.
- When bootstrap is enabled, the public-origin hostname must normalize to exactly:
  - `localhost`;
  - `127.0.0.1`; or
  - `::1`.
- Accept `http://[::1]:4000` and equivalent bracketed IPv6 syntax.
- Reject `localhost.evil.example`, `127.0.0.1.evil.example`, `evil-localhost`, private LAN names, and all other lookalikes.
- Normalize hostnames using URL parsing, lowercase comparison, and bracket removal for IPv6 before comparing to `::1`.
- Do not use suffix or prefix matching.
- Preserve current URL, token, session-secret, public-origin, and timeout validation.
- Bootstrap-enabled dev configuration with missing, invalid, non-loopback, credential-bearing, query-bearing, fragment-bearing, or non-root public origin is unconfigured.

##### Direct request and forwarded-header policy

For the direct Compose workflow:

- Use the actual `Host` header and actual request protocol.
- Do not allow `x-forwarded-host` or `x-forwarded-proto` to replace the actual host/protocol.
- If the server-side gate cannot obtain a trustworthy actual host/protocol, fail closed.
- A forwarded header may be ignored, but it must never cause an evil actual Host to become eligible.
- No trusted proxy configuration is introduced for this task.
- Route handlers should continue using their actual `Request.url`; they must not construct runner or public URLs from browser-controlled values.

##### Eligibility helpers

`canRenderDevBootstrapNavigation()` is for the server gate only. It must:

- require configured dev mode and explicit bootstrap;
- reject production;
- require actual Host/protocol to match the configured loopback public origin;
- reject mismatched supplied Origin;
- reject unsafe supplied Referer;
- accept missing Origin for top-level navigation when navigation metadata is present;
- accept an exact same-origin Referer when present;
- reject non-loopback actual hosts even if forged forwarded headers claim localhost.

`canBootstrapDevOperatorSession()` is for the capability API. It must:

- require configured dev mode and explicit bootstrap;
- reject production;
- require actual Host/protocol to match the configured loopback public origin;
- reject mismatched supplied Origin;
- reject unsafe supplied Referer;
- accept exact Origin with same-origin fetch semantics;
- accept missing Origin with exact same-origin Referer;
- accept missing Origin and Referer only with `Sec-Fetch-Site: same-origin` and valid same-origin fetch metadata;
- reject missing all same-origin proof;
- reject forged forwarded headers;
- never use the configured public origin as a substitute for actual request Host.

##### Session provisioning

- Sign a fixed identity such as `local-dev` using the existing HMAC-SHA256 session format and `HANGAR_OPERATOR_SESSION_SECRET`.
- Do not accept identity, signature, or session values from browser input.
- Set `hangar_operator_session` as:
  - `HttpOnly`;
  - `SameSite=Lax`;
  - `Path=/`;
  - `Secure` when the actual request is HTTPS;
  - bounded short lifetime, such as `Max-Age=3600`.
- Preserve an existing valid session instead of replacing it.
- Never provision in operator mode, production, disabled/unconfigured mode, bootstrap-disabled dev mode, non-loopback mode, missing same-origin fetch proof, unsafe-Referer mode, or mismatched-origin mode.
- Keep `hangar_runtime_csrf` separate and browser-readable.
- Do not return identity, signature, token, secret, or runtime config in JSON or non-cookie response fields.

##### Existing security behavior to preserve

Keep unchanged:

- `hasValidOperatorSession`;
- `sameOrigin`;
- `csrfValid`;
- exact JSON task parsing;
- NUL and UTF-8 byte-size limits;
- idempotency-key grammar;
- request-ID grammar and path construction;
- fixed runner URL;
- server-side bearer authorization;
- timeout and failure mapping;
- strict public DTO projection;
- cancellation-only DELETE.

#### `frontend/src/app/api/v0/runtime/charter-builder/capability/route.ts`

Refactor the route to compute complete caller eligibility before probing:

1. Read `config = getRuntimeConfig()`.
2. Evaluate `hasValidOperatorSession(request, config)`.
3. Evaluate `canBootstrapDevOperatorSession(request, config)`.
4. Permit probing only when:
   - a valid operator session exists; or
   - the request is an eligible explicit local-dev bootstrap request.
5. If neither condition holds, return a safe non-probing capability response, such as `{ available: false, state: "unconfigured" }`, and do not set a bootstrap session cookie.
6. For a valid operator session, probe with session-required semantics.
7. For an eligible dev bootstrap request, probe without an existing session.
8. Set the bootstrap session cookie only for the eligible dev bootstrap path, preferably only when capability is available.
9. Continue setting the CSRF cookie according to the existing contract.
10. Continue returning only the safe capability DTO and `Cache-Control: no-store`.

Required behavior:

- Anonymous operator capability does not probe.
- Anonymous dev with bootstrap disabled does not probe.
- A valid operator session receives capability probing.
- Only eligible explicit dev bootstrap probes without a session and can receive a bootstrap cookie.
- Missing Origin with no exact Referer/fetch proof does not probe or set a bootstrap cookie.
- Missing Origin with an exact same-origin Referer is a valid browser-like bootstrap request.
- Unsafe Referer, mismatched origin, non-loopback URL, disabled bootstrap, production, and operator mode do not receive a bootstrap cookie.
- Rejected anonymous cases do not probe the runner.

#### `frontend/src/components/runtime/CharterBuilderLaunchGate.tsx`

Keep this as a Server Component and remove construction from `HANGAR_PUBLIC_ORIGIN`.

Use `headers()` from `next/headers` to obtain actual incoming metadata:

- `host`;
- actual protocol metadata available to the direct request;
- `origin`;
- `referer`;
- `cookie`;
- navigation metadata such as `sec-fetch-mode` and `sec-fetch-dest`;
- same-origin fetch metadata such as `sec-fetch-site`.

Construct the internal gate request only from the actual Host/protocol and copied incoming headers. Do not use `HANGAR_PUBLIC_ORIGIN` as the request URL. Do not let `x-forwarded-host` or `x-forwarded-proto` override the actual Host/protocol. If a trustworthy direct host/protocol cannot be built, return `null`.

Gate behavior:

- Disabled/unconfigured configuration returns `null`.
- Actual non-loopback host returns `null`.
- `localhost.evil.example` and other lookalikes return `null`.
- Mismatched supplied Origin returns `null`.
- Unsafe Referer returns `null`.
- Safe top-level localhost navigation without Origin may render a bootstrap-capable client boundary.
- Operator mode requires a valid session.
- Dev mode with bootstrap disabled requires a valid session.
- Explicit eligible dev navigation may perform a sessionless server capability probe.
- Only available fixed-runner capability emits `<CharterBuilderLaunch capabilityAvailable />`.
- No runtime config or secrets are passed to the client.

Existing Suspense and skeleton behavior in `frontend/src/app/page.tsx` and `frontend/src/app/runs/page.tsx` remains unchanged.

#### `frontend/tests/unit/data/charter-builder-runtime.test.ts`

Extend environment save/restore helpers to include:

- `HANGAR_DEV_OPERATOR_BOOTSTRAP`;
- `NODE_ENV`.

Add configuration, normalization, and eligibility tests below.

#### `frontend/tests/unit/api/charter-builder-runtime-routes.test.ts`

Add capability authentication, browser-like bootstrap success, bootstrap rejection, cookie, and no-probe tests below.

#### `frontend/tests/unit/api/charter-builder-token-security.test.ts`

Add bootstrap-cookie non-exposure and source-inspection assertions while preserving fixed-runner bearer-token tests.

#### `frontend/tests/unit/components/CharterBuilderLaunchGate.test.tsx`

Mock `next/headers.headers()` and test actual Host/protocol/Origin/Referer/navigation metadata construction and gating. Retain cookie and capability mocks.

No new client component is required. `CharterBuilderLaunch` retains:

```ts
interface CharterBuilderLaunchProps {
  capabilityAvailable: boolean
}
```

### Dependency changes

None. Use Yarn/Corepack. Do not add packages.

## Component/API design and boundaries

### Server-only runtime configuration

`RuntimeConfig` remains private to `frontend/src/lib/runtime/charterBuilder.ts` and may contain URL, token, secret, origin, timeout, and bootstrap fields.

It must not be imported by:

- `frontend/src/lib/api.ts`;
- client components;
- browser-safe type modules.

### Browser-safe runtime types

`frontend/src/lib/types/runtime.ts` remains limited to:

```ts
export interface RuntimeCapability {
  available: boolean
  state: RuntimeCapabilityState
}

export interface CharterBuilderRequest {
  request_id: string
  charter: 'charter-builder'
  state: RuntimeRequestState
  runner_ready: boolean
}
```

No environment names, URLs, secrets, identity, cookie signatures, or bootstrap configuration may be added.

### Client flow

`frontend/src/lib/api.ts` remains same-origin only:

- SWR fetches the capability route.
- The capability route provisions CSRF and an eligible dev session cookie.
- Launch sends only `{ task }`, CSRF, idempotency key, and same-origin credentials.
- Status polling uses a validated request ID.
- Cancellation uses DELETE with no body and CSRF.
- The client never contacts the runner directly.

## Data flow

1. The dashboard or runs page invokes the server-side launch gate.
2. The gate reads actual incoming Host/protocol/Origin/Referer/navigation headers and cookies.
3. It normalizes the actual request host, including bracketed IPv6 syntax.
4. It rejects unsafe hosts, origins, referers, and forged forwarded-header claims.
5. A safe top-level direct localhost navigation may render the bootstrap-capable component even when the navigation omitted Origin.
6. The gate performs fixed-runner capability gating server-side.
7. The browser calls the capability endpoint as a same-origin fetch.
8. The capability route independently computes valid-session versus eligible-bootstrap authorization.
9. A successful browser-like dev bootstrap request receives the signed HttpOnly session cookie and CSRF cookie.
10. Launch/status/cancellation routes independently revalidate configuration, session, Origin/Referer, CSRF, task, idempotency, and request ID.
11. The server adds the bearer token only to the fixed configured runner URL.
12. Runner responses are projected to the safe public DTO.
13. Disabled, unauthenticated, unconfigured, unavailable, and invalid paths remain generic and diagnostic-free.

## Security requirements

- Default mode remains disabled.
- Dev bootstrap is exact opt-in.
- Dev bootstrap is rejected under `NODE_ENV=production`.
- Operator mode never honors or provisions the dev bootstrap cookie.
- Bootstrap is exact loopback-only with normalized host matching.
- Bracketed `[::1]` is normalized to `::1`.
- `localhost.evil.example`, `127.0.0.1.evil.example`, and other lookalikes are rejected.
- The server gate uses actual incoming Host/protocol and never substitutes configured origin for actual host.
- Untrusted forwarded headers cannot override actual Host/protocol.
- Top-level navigation may omit Origin only when exact loopback host and safe navigation metadata are present.
- Capability bootstrap requires exact Origin, exact Referer, or browser same-origin fetch metadata when Origin is absent.
- Missing all browser same-origin proof rejects anonymous bootstrap.
- Launch remains POST-only with strict task and idempotency validation.
- Status remains GET-only.
- Cancellation remains the only DELETE operation and forwards no body.
- CSRF remains required for POST and DELETE.
- Capability route does not probe anonymously except for eligible explicit dev bootstrap.
- No runner token, secret, path, manifest, task metadata beyond the safe DTO, or diagnostics reach the browser.
- Invalid configuration must not cause runner network access.
- Browser-controlled URLs cannot redirect bearer authorization.

## TDD: failing tests to write before implementation

### Runtime configuration and hostname normalization

1. `dev mode with bootstrap disabled remains configured but requires an operator session`.
2. `bootstrap is enabled only when HANGAR_DEV_OPERATOR_BOOTSTRAP is exactly true`.
3. `dev bootstrap is disabled under NODE_ENV production`.
4. `operator mode ignores HANGAR_DEV_OPERATOR_BOOTSTRAP=true`.
5. `bootstrap requires HANGAR_PUBLIC_ORIGIN`.
6. `bootstrap accepts localhost as a normalized loopback hostname`.
7. `bootstrap accepts 127.0.0.1 as a normalized loopback hostname`.
8. `bootstrap accepts IPv6 ::1 as a normalized loopback hostname`.
9. `bootstrap accepts http://[::1]:4000 as a bracketed IPv6 public origin`.
10. `bootstrap rejects localhost.evil.example`.
11. `bootstrap rejects 127.0.0.1.evil.example`.
12. `bootstrap rejects other hostname lookalikes and LAN hosts`.
13. `bootstrap rejects credentials, query strings, fragments, and non-root paths`.
14. `navigation eligibility accepts a top-level localhost request with no Origin`.
15. `navigation eligibility rejects a top-level non-loopback request with no Origin`.
16. `navigation eligibility rejects a mismatched supplied Origin`.
17. `navigation eligibility rejects an unsafe Referer`.
18. `capability bootstrap accepts exact Origin with same-origin fetch metadata`.
19. `capability bootstrap accepts missing Origin with an exact same-origin Referer`.
20. `capability bootstrap accepts missing Origin and Referer only with same-origin fetch metadata`.
21. `capability bootstrap rejects missing Origin and all other same-origin proof`.
22. `capability bootstrap rejects an unsafe Referer even when same-origin fetch metadata is present`.
23. `bootstrap signs the fixed local-dev identity`.
24. `bootstrap does not consume browser-provided identity or signature values`.
25. `bootstrap preserves an existing valid session`.
26. `bootstrap is a no-op for operator mode`.
27. `bootstrap is a no-op in production`.
28. `bootstrap is a no-op when disabled`.

### Actual Host and forwarded-header protection

29. `server gate uses the actual Host rather than HANGAR_PUBLIC_ORIGIN to construct its request`.
30. `server gate ignores or rejects x-forwarded-host instead of allowing it to replace an evil actual Host`.
31. `server gate ignores or rejects x-forwarded-proto instead of allowing it to replace the actual direct protocol`.
32. `forged forwarded headers cannot make localhost.evil.example eligible`.
33. `forged forwarded headers cannot make a non-loopback Host eligible`.
34. `route bootstrap eligibility rejects an actual non-loopback URL even when forwarded headers claim localhost`.

### Capability route authentication and bootstrap

35. `anonymous operator capability returns a safe non-probing response`.
36. `anonymous dev capability with bootstrap disabled returns a safe non-probing response`.
37. `valid operator sessions receive capability probing`.
38. `eligible explicit dev bootstrap requests probe without an incoming session`.
39. `browser-like missing-Origin capability request with exact Referer probes and sets bootstrap cookie`.
40. `browser-like same-origin fetch metadata without Origin or Referer probes and sets bootstrap cookie`.
41. `only eligible dev bootstrap requests receive a bootstrap Set-Cookie`.
42. `missing-Origin capability with no Referer or same-origin metadata receives no bootstrap cookie and does not probe`.
43. `unsafe-Referer bootstrap receives no bootstrap cookie and does not probe`.
44. `mismatched-Origin bootstrap receives no bootstrap cookie and does not probe`.
45. `non-loopback URL bootstrap receives no bootstrap cookie and does not probe`.
46. `bootstrap-disabled dev capability receives no bootstrap cookie and does not probe`.
47. `production dev capability receives no bootstrap cookie and does not probe`.
48. `operator capability receives no dev bootstrap cookie`.
49. `eligible localhost bootstrap sets the CSRF cookie and HttpOnly session cookie`.
50. `eligible 127.0.0.1 bootstrap sets the HttpOnly session cookie`.
51. `eligible bracketed IPv6 bootstrap sets the HttpOnly session cookie`.
52. `bootstrap cookie has HttpOnly, SameSite=Lax, Path=/, Secure behavior, and bounded Max-Age`.
53. `capability response contains only available and state`.
54. `capability response remains Cache-Control no-store`.
55. `capability response and cookies do not expose token or session secret`.

### Server gate and UI

56. `gate accepts a safe direct localhost top-level navigation without Origin`.
57. `gate accepts a safe direct 127.0.0.1 top-level navigation`.
58. `gate accepts a safe direct bracketed IPv6 top-level navigation`.
59. `gate returns null for an actual non-loopback Host`.
60. `gate returns null for localhost.evil.example`.
61. `gate returns null when actual Origin mismatches HANGAR_PUBLIC_ORIGIN`.
62. `gate returns null for an unsafe actual Referer`.
63. `gate does not replace actual Host/Origin/Referer with configured-origin values`.
64. `gate requires a valid session for operator mode`.
65. `gate requires a valid session for dev mode when bootstrap is disabled`.
66. `gate permits explicit dev navigation capability gating without an incoming session`.
67. `gate returns null for unavailable fixed-runner capability`.
68. `gate emits the client launch component only for available capability`.

### Route/security regressions

69. `dev launch succeeds after a successful browser-like capability bootstrap provisions the signed session`.
70. `dev launch without a bootstrap or valid operator session remains 401`.
71. `dev launch still requires exact Origin and CSRF`.
72. `operator POST without a valid external session remains 401`.
73. `operator GET without a valid external session remains 401`.
74. `operator DELETE without a valid external session remains 401`.
75. `disabled and unconfigured routes do not contact the runner`.
76. `unavailable capability prevents launch/status forwarding`.
77. `invalid task bodies remain 400 before network access`.
78. `unsafe or missing idempotency keys remain 400 before network access`.
79. `unsafe request IDs remain 400 before network access`.
80. `DELETE forwards no body`.
81. `runner bearer authorization is sent only to the fixed runner URL`.
82. `strict DTO projection strips token, path, manifest, task, error, and unknown fields`.
83. `runner failures remain generic without private diagnostics`.

### Token non-exposure and client UI

84. `frontend/src/lib/api.ts contains no runtime token, URL, secret, or process.env access`.
85. `frontend/src/lib/types/runtime.ts contains no runtime token, URL, secret, process.env, or server-only import`.
86. `capability JSON does not serialize RuntimeConfig`.
87. `bootstrap Set-Cookie does not contain RUNNER_CONTROL_TOKEN or HANGAR_OPERATOR_SESSION_SECRET`.
88. `public DTO output does not contain runner internals or bootstrap identity details`.
89. `CharterBuilderLaunch renders nothing when the server gate says capability is unavailable`.
90. `CharterBuilderLaunch remains disabled while capability or CSRF provisioning is pending`.
91. `CharterBuilderLaunch does not expose runner URL, token, secret, or bootstrap identity`.

## Validation and mandatory clean commit gate

After implementation:

1. Write and run the listed tests red-first before implementing behavior.
2. Run focused runtime, route, security, and gate tests.
3. Run all Vitest tests.
4. Run strict TypeScript typecheck.
5. Run lint.
6. Run production build.
7. Confirm no runner E2E claim is made.
8. Confirm the uber-hangar environment contract is documented exactly, including host port `4000`.
9. Create a separate implementation commit after tests and review; do not combine unrelated changes.
10. Verify the changed-file allowlist against the base source:
    - inspect `git diff --name-only 33e5aec...HEAD`;
    - allow only hangar-web source, tests, `.env.example`, and `docs/local-development.md`;
    - reject any `docker-compose.yml` change;
    - reject any path belonging to uber-hangar, hangar, pi_agents, agent-teams, or another repository.
11. Verify no untracked or unstaged unintended files:
    - run `git status --short`;
    - the working tree must be clean after the intended commit.
12. Verify the separate commit:
    - run `git show --stat --oneline <final-sha>`;
    - confirm its parent is the intended hangar-web base;
    - report the exact final commit SHA.
13. A dirty worktree, unexpected file, compose modification, missing test/build result, or unreported final SHA fails acceptance.

## Dependencies

- No dependency additions.
- Use Yarn/Corepack.
- Keep strict TypeScript and explicit interfaces; do not introduce `any`.
- Do not modify compose files.

## OPEN QUESTIONS

- The exact runner service hostname and port must be supplied by the uber-hangar Compose integrator; documentation uses `http://<runner-service>:<runner-port>`.
- If uber-hangar later inserts a trusted reverse proxy rather than directly publishing hangar-web on `localhost:4000`, that is a separate integration change requiring an explicit trusted-ingress design; this task must not silently begin trusting forwarded headers.
- The bootstrap cookie lifetime may be tightened during review; the plan uses a bounded one-hour lifetime.
- The final commit SHA is not an open question: reporting a clean, separate hangar-web-only commit SHA is a mandatory acceptance criterion.
