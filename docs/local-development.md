# Local development with uber-hangar

The uber-hangar Compose integration publishes hangar-web at the browser-visible
origin `http://localhost:4000`. It must pass the following environment contract
to the hangar-web container:

```dotenv
RUNNER_CONTROL_MODE=dev
HANGAR_DEV_OPERATOR_BOOTSTRAP=true
CHARTER_BUILDER_RUNNER_URL=http://<runner-service>:<runner-port>
RUNNER_CONTROL_TOKEN=<canonical unpadded base64url token for at least 32 random bytes>
HANGAR_OPERATOR_SESSION_SECRET=<random local HMAC signing secret>
HANGAR_PUBLIC_ORIGIN=http://localhost:4000
HANGAR_RUNTIME_TIMEOUT_MS=1000
```

`HANGAR_PUBLIC_ORIGIN` must exactly match `http://localhost:4000`, including its
port. The loopback bootstrap is an explicit local-only opt-in and is enabled
only by the exact value `HANGAR_DEV_OPERATOR_BOOTSTRAP=true` in dev mode. It is
ignored in operator mode and rejected by production processes.

`CHARTER_BUILDER_RUNNER_URL` is a container-reachable server URL and is never
sent to the browser. `RUNNER_CONTROL_TOKEN` is server/container-only; never
rename it to, or expose it through, a `NEXT_PUBLIC_*` variable. The token must
be an unpadded canonical base64url encoding of at least 32 random bytes.
`HANGAR_OPERATOR_SESSION_SECRET` is required to sign the local bootstrap
session and should be a random secret kept in the container environment.

With `RUNNER_CONTROL_MODE=operator`, a separately provisioned valid signed
`hangar_operator_session` is still required; operator mode never provisions a
dev bootstrap cookie. Direct Compose uses the actual `Host: localhost:4000` and
direct request protocol. Forwarded host/protocol headers are not part of the
trust contract and are ignored for bootstrap eligibility.

If configuration is missing or invalid, or if the fixed runner is unavailable,
runtime controls remain absent and the read-only dashboard is unchanged. The
capability endpoint and mutation routes continue to validate sessions, origin,
CSRF, task and request identifiers, idempotency, and cancellation semantics.

No Compose file is changed by this task; uber-hangar owns environment wiring.
This implementation does not claim real runner end-to-end testing.
