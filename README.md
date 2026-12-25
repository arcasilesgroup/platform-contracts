# Platform contracts

> **Retired on 25 December 2026.** This repository stays readable and gets no
> further changes. Do not build anything new on these schemas.

JSON Schemas once planned as the shared data formats of the Arcasiles platform:
the CloudEvents 1.0.2 event envelope, 29 event types and the seven records, with
TypeScript and Rust types generated from the same files.

## Why it is retired

The schemas were meant to be one contract that every product loads. That did not
happen:

- The Arcasiles app describes its data in its own code, not with these schemas.
- No program uses the 29 event types.
- [AI Engineering](https://github.com/arcasilesgroup/ai-engineering) copied by
  hand the few formats it needed: the `check-result` record with its two shared
  types, and the event envelope as a test sample. It keeps those copies and
  needs nothing from this repository to build or test.
- The packages were never published to a registry.

Keeping a second description of the data up to date had a cost and no user. The
rest of this page describes the content as it was left.

## Layout

```
schemas/
  envelope.schema.json          CloudEvents 1.0.2 envelope (arcasiles.event/v1)
  events/<type>.schema.json     29 event types; the table is docs/events.md
  records/<name>.schema.json    task, lane, check-result, pipeline-run,
                                decision, artifact-feedback, evidence-pack
  common/<name>.schema.json     shared types (Target, LaneState, CheckOutcome, ...)
fixtures/
  events/<type>.json            one valid event fixture per event type
  records/<name>.json           one valid record fixture per record
  valid/, invalid/              CloudEvents and secret-value edge fixtures
generated/typescript/index.ts   generated TypeScript types (do not edit)
rust/                           Rust crate; src/generated.rs is generated
scripts/generate.mjs            schema -> TypeScript and Rust generator
tests/contracts.test.mjs        schema, count, CloudEvents and secret tests
docs/events.md                  the declared table of 29 event types
docs/layout.md                  layout and generation notes
```

## Envelope

Events follow CloudEvents 1.0.2. Required attributes are `id`, `source`,
`specversion` and `type`; this contract also requires `schema`, `time` (RFC 3339)
and `data`. The only admitted attribute names are the CloudEvents 1.0.2
attributes (`id`, `source`, `specversion`, `type`, `time`, `subject`,
`datacontenttype`, `dataschema`) plus the configured String extension `schema`
with value `arcasiles.event/v1`; the payload is `data`. Unknown extension
attributes are rejected by the envelope schema, so an event cannot carry a
secret value in an attribute outside `data`. The generated TypeScript and Rust
types are open shapes (an index signature and `serde(flatten)` extensions) and
do not enforce attribute closure: validate events with the envelope schema.
`subject` is a String, never an object: the lane or task id for project, task
and lane scoped events, the provider for `quota.low`, and the secret name for
`secret.expiring` and `secret.rotated`. The structured `target` and the evidence
paths live inside `data`; `data.target` is required on project, task and lane
scoped events and absent on `quota.low`, `secret.expiring` and
`secret.rotated`.

## Generate and verify

The JSON Schemas are the source of the generated types. These commands still
check the content as it was left:

```sh
npm install
npm run generate          # writes generated/typescript/index.ts and rust/src/generated.rs
npm run generate:check    # fails if generated files are stale
npm test                  # schema, count, CloudEvents and record tests
npm run typecheck         # tsc --noEmit over generated types and typecheck/
cargo test --locked --manifest-path rust/Cargo.toml
```

`npm run check` runs the generation check, schema tests and TypeScript
typecheck. The Rust crate compiles from `rust/Cargo.toml`.

## Rules

- **Event count.** `docs/events.md` declares 29 event types. A test compares
  that table, `schemas/events/` and `fixtures/events/`, so a new type cannot
  ship undeclared: add the schema, the fixture and the table row together.
- **Records.** Seven record schemas live in `schemas/records/`; each has a
  fixture in `fixtures/records/`. `check-result` carries the six outcomes
  (`pass`, `fail`, `fixed`, `unverified`, `skipped`, `not_applicable`). A
  `skipped` check-result or `check.finished` event requires a `reason`.
- **Secrets carry names only.** `secret.expiring` and `secret.rotated` have a
  `name` and dates, never a secret value (design 5.8). No schema declares a
  field that holds a password, token, key or secret value; a test enforces it.
  The envelope admits no attribute outside the declared set, so a secret value
  cannot travel in an extension attribute either (see Envelope above).
- **Versioning.** The last version is 1.0.0, with `v1` schema names. No new
  version follows.

## License

Apache-2.0. See [LICENSE](LICENSE).
