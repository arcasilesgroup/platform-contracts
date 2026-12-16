# Layout and generation

## Source of truth

`schemas/` holds JSON Schema 2020-12 files. Nothing in `generated/` or
`rust/src/generated.rs` is edited by hand.

| Directory | Holds |
|---|---|
| `schemas/envelope.schema.json` | The CloudEvents 1.0.2 envelope: required attributes, subject and target scoping, and extension attribute rules are defined once in [the envelope contract](../README.md#envelope). |
| `schemas/events/` | One schema per event type, each an `allOf` of the envelope and its typed `data`. The declared table is `docs/events.md` (29 types). |
| `schemas/records/` | `task`, `lane`, `check-result`, `pipeline-run`, `decision`, `artifact-feedback`, `evidence-pack`. |
| `schemas/common/` | `Target`, `LaneState`, `CheckOutcome` and the shared enums referenced by events and records. |
| `fixtures/` | Valid fixtures per event and record, plus negative fixtures used by the CloudEvents and secret-value tests. |

## Generation command

```sh
npm install
npm run generate
```

`scripts/generate.mjs` reads every schema under `schemas/` and writes:

- `generated/typescript/index.ts`: named types, the generic `CloudEvent<TType, TData>`,
  one event alias per event type, `EVENT_TYPES`, `EventType` and
  `PlatformEvent`.
- `rust/src/generated.rs`: named structs and enums with serde derives, the
  generic `CloudEvent<T>`, `EVENT_TYPES` and one type alias per event type.

`npm run generate:check` regenerates in memory and exits non-zero when a
committed generated file is stale.

## Checks

| Check | Command |
|---|---|
| Generation is up to date | `npm run generate:check` |
| One test per event type and record, count table agreement, CloudEvents conformance, secret fields | `npm test` |
| TypeScript compiles against the generated types | `npm run typecheck` |
| Rust compiles and deserializes the fixtures | `cargo test --locked --manifest-path rust/Cargo.toml` |

## Secrets rule

`secret.expiring` and `secret.rotated` carry the secret `name` and dates only.
Design section 5.8 requires that events name a secret and never carry its value.
The schemas set `additionalProperties: false` on the secret event data, the
envelope schema admits no extension attribute beyond the CloudEvents attributes
and `schema` (generated types are open shapes, so validate events with the
schema), and a test fails if any schema declares a field named like a secret
value (password, token, key, credential or value) or if a `secret.*` event
accepts a secret value in an extension attribute.
