import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMAS_DIR = path.join(ROOT, "schemas");
const BASE_ID = "https://contracts.arcasiles.dev/v1";
const ENVELOPE_ID = `${BASE_ID}/envelope.schema.json`;

const EVENT_TYPES_EXPECTED = [
  "task.created",
  "task.started",
  "task.held",
  "task.released",
  "task.done",
  "task.forwarded",
  "lane.opened",
  "lane.state_changed",
  "lane.needs_input",
  "lane.closed",
  "agent.turn_finished",
  "guardrail.denied",
  "check.finished",
  "pipeline.stage_finished",
  "pipeline.finished",
  "pr.opened",
  "pr.checks_changed",
  "pr.merged",
  "decision.requested",
  "decision.answered",
  "artifact.published",
  "artifact.feedback",
  "artifact.replied",
  "artifact.version_picked",
  "artifact.closed",
  "model.selected",
  "quota.low",
  "secret.expiring",
  "secret.rotated",
];

const RECORD_NAMES = [
  "task",
  "lane",
  "check-result",
  "pipeline-run",
  "decision",
  "artifact-feedback",
  "evidence-pack",
];

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

const listFiles = (dir, suffix) => {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, suffix));
    else if (entry.name.endsWith(suffix)) out.push(full);
  }
  return out.sort();
};

const allSchemas = listFiles(SCHEMAS_DIR, ".schema.json").map(readJson);
const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
addFormats(ajv);
for (const schema of allSchemas) ajv.addSchema(schema);

const validate = (id) => {
  const fn = ajv.getSchema(id);
  assert.ok(fn, `schema ${id} is registered`);
  return fn;
};

const errorText = (fn) => ajv.errorsText(fn.errors, { separator: "; " });

// Names of the top-level attributes the envelope's propertyNames rejected.
const rejectedAttributeNames = (fn) => [
  ...new Set(
    (fn.errors ?? [])
      .filter((error) => error.keyword === "propertyNames" && error.params?.propertyName)
      .map((error) => error.params.propertyName),
  ),
];

const eventSchemaId = (type) => `${BASE_ID}/events/${type}.schema.json`;
const eventFixturePath = (type) => path.join(ROOT, "fixtures", "events", `${type}.json`);
const recordSchemaId = (name) => `${BASE_ID}/records/${name}.schema.json`;
const recordFixturePath = (name) => path.join(ROOT, "fixtures", "records", `${name}.json`);

test("event table, schema directory and fixture directory agree on 29 event types", () => {
  const schemaTypes = listFiles(path.join(SCHEMAS_DIR, "events"), ".schema.json")
    .map((file) => path.basename(file, ".schema.json"))
    .sort();
  const fixtureTypes = listFiles(path.join(ROOT, "fixtures", "events"), ".json")
    .map((file) => path.basename(file, ".json"))
    .sort();

  const docs = fs.readFileSync(path.join(ROOT, "docs", "events.md"), "utf8");
  const tableTypes = [...docs.matchAll(/^\|\s*`([^`]+)`\s*\|/gm)]
    .map((match) => match[1])
    .sort();

  assert.equal(schemaTypes.length, 29, "schema directory holds 29 event types");
  assert.equal(fixtureTypes.length, 29, "fixture directory holds 29 event types");
  assert.equal(tableTypes.length, 29, "docs/events.md table holds 29 event types");
  assert.deepEqual(schemaTypes, [...EVENT_TYPES_EXPECTED].sort());
  assert.deepEqual(fixtureTypes, schemaTypes);
  assert.deepEqual(tableTypes, schemaTypes);
});

test("record schemas and fixtures agree on seven records", () => {
  const schemaNames = listFiles(path.join(SCHEMAS_DIR, "records"), ".schema.json")
    .map((file) => path.basename(file, ".schema.json"))
    .sort();
  const fixtureNames = listFiles(path.join(ROOT, "fixtures", "records"), ".json")
    .map((file) => path.basename(file, ".json"))
    .sort();

  assert.equal(schemaNames.length, 7, "record schema directory holds seven records");
  assert.deepEqual(schemaNames, [...RECORD_NAMES].sort());
  assert.deepEqual(fixtureNames, schemaNames);
});

for (const type of EVENT_TYPES_EXPECTED) {
  test(`event schema accepts fixture and envelope: ${type}`, () => {
    const schema = readJson(path.join(SCHEMAS_DIR, "events", `${type}.schema.json`));
    assert.equal(schema.title, type);
    const fixture = readJson(eventFixturePath(type));
    assert.equal(fixture.type, type);

    const validateEvent = validate(eventSchemaId(type));
    assert.equal(validateEvent(fixture), true, errorText(validateEvent));

    const validateEnvelope = validate(ENVELOPE_ID);
    assert.equal(validateEnvelope(fixture), true, errorText(validateEnvelope));

    const otherType = type === "task.created" ? "task.done" : "task.created";
    const mismatched = { ...fixture, type: otherType };
    assert.equal(validateEvent(mismatched), false, "schema rejects a different event type");
  });
}

for (const name of RECORD_NAMES) {
  test(`record schema accepts fixture: ${name}`, () => {
    const fixture = readJson(recordFixturePath(name));
    const validateRecord = validate(recordSchemaId(name));
    assert.equal(validateRecord(fixture), true, errorText(validateRecord));
    assert.equal(fixture.schema, `arcasiles.${name}/v1`);
  });
}

test("CloudEvents envelope accepts a valid event with the declared optional attributes", () => {
  const validateEnvelope = validate(ENVELOPE_ID);
  const valid = readJson(path.join(ROOT, "fixtures", "valid", "optional-attributes.json"));
  assert.equal(validateEnvelope(valid), true, errorText(validateEnvelope));

  const fixture = readJson(eventFixturePath("task.created"));
  const withDeclared = { ...fixture, datacontenttype: "application/json" };
  assert.equal(validateEnvelope(withDeclared), true, errorText(validateEnvelope));
});

test("CloudEvents conformance: the envelope admits only the declared attributes", () => {
  const validateEnvelope = validate(ENVELOPE_ID);
  const envelope = readJson(path.join(SCHEMAS_DIR, "envelope.schema.json"));
  const admitted = [...envelope.propertyNames.enum].sort();
  assert.deepEqual(admitted, [
    "data",
    "datacontenttype",
    "dataschema",
    "id",
    "schema",
    "source",
    "specversion",
    "subject",
    "time",
    "type",
  ]);
  assert.deepEqual(
    admitted,
    Object.keys(envelope.properties).sort(),
    "every admitted attribute is declared in properties",
  );

  const fixture = readJson(eventFixturePath("task.created"));
  const unknownAttributes = {
    xextension9: "value",
    xinteger: 7,
    xboolean: true,
    traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
    "x-hyphen": "value",
    x_underscore: "value",
    xUppercase: "value",
  };
  for (const [name, value] of Object.entries(unknownAttributes)) {
    assert.equal(validateEnvelope({ ...fixture, [name]: value }), false, `${name} is rejected`);
  }
});

test("CloudEvents conformance: subject must be a String, never an object", () => {
  const invalid = readJson(path.join(ROOT, "fixtures", "invalid", "subject-object.json"));
  const validateEnvelope = validate(ENVELOPE_ID);
  assert.equal(validateEnvelope(invalid), false);
  const errors = errorText(validateEnvelope);
  assert.match(errors, /subject/);

  const validateEvent = validate(eventSchemaId("lane.state_changed"));
  assert.equal(validateEvent(invalid), false, "event schema also rejects subject as an object");
});

test("CloudEvents conformance: extension attributes reject arrays and objects", () => {
  const validateEnvelope = validate(ENVELOPE_ID);

  const arrayExtension = readJson(path.join(ROOT, "fixtures", "invalid", "extension-array.json"));
  assert.equal(validateEnvelope(arrayExtension), false, "array extension attribute is rejected");

  const objectExtension = readJson(path.join(ROOT, "fixtures", "invalid", "extension-object.json"));
  assert.equal(validateEnvelope(objectExtension), false, "object extension attribute is rejected");

  const fixture = readJson(eventFixturePath("task.created"));
  assert.equal(validateEnvelope({ ...fixture, xnull: null }), false, "null extension is rejected");
});

test("project, task and lane scoped events carry a required target while global events do not", () => {
  const unscopedTypes = new Set(["quota.low", "secret.expiring", "secret.rotated"]);
  for (const type of EVENT_TYPES_EXPECTED) {
    const fixture = readJson(eventFixturePath(type));
    const schema = readJson(path.join(SCHEMAS_DIR, "events", `${type}.schema.json`));
    const dataSchema = schema.$defs.data;
    const validateEvent = validate(eventSchemaId(type));

    if (unscopedTypes.has(type)) {
      assert.equal(
        Object.hasOwn(dataSchema.properties, "target"),
        false,
        `${type}: global event declares no target`,
      );
      assert.equal(fixture.data.target, undefined, `${type}: fixture carries no target`);
      const subjectSource = type === "quota.low" ? fixture.data.provider : fixture.data.name;
      assert.equal(fixture.subject, subjectSource, `${type}: subject names the provider or secret`);
      const withTarget = {
        ...fixture,
        data: { ...fixture.data, target: { project: "ai-engineering" } },
      };
      assert.equal(validateEvent(withTarget), false, `${type}: rejects a target`);
    } else {
      assert.equal(
        dataSchema.required.includes("target"),
        true,
        `${type}: target is required in data`,
      );
      assert.equal(
        dataSchema.properties.target.$ref,
        "../common/target.schema.json",
        `${type}: data.target references Target`,
      );
      assert.ok(fixture.data.target?.project, `${type}: fixture carries target.project`);
      assert.equal(
        fixture.subject,
        fixture.data.target.lane ?? fixture.data.target.task ?? fixture.data.target.project,
        `${type}: subject is the lane or task id`,
      );
      const { target, ...dataWithoutTarget } = fixture.data;
      assert.equal(
        validateEvent({ ...fixture, data: dataWithoutTarget }),
        false,
        `${type}: rejects data without target`,
      );
      const { project, ...targetWithoutProject } = fixture.data.target;
      assert.equal(
        validateEvent({ ...fixture, data: { ...fixture.data, target: targetWithoutProject } }),
        false,
        `${type}: rejects target without project`,
      );
    }
  }
});

test("skipped checks require a reason in check-result and check.finished", () => {
  const checkResult = readJson(recordFixturePath("check-result"));
  const validateRecord = validate(recordSchemaId("check-result"));
  const skippedRecord = { ...checkResult, outcome: "skipped" };
  assert.equal(validateRecord(skippedRecord), false, "skipped check-result without reason is rejected");
  assert.equal(
    validateRecord({ ...skippedRecord, reason: "no network access" }),
    true,
    errorText(validateRecord),
  );
  assert.equal(
    validateRecord({ ...skippedRecord, reason: "" }),
    false,
    "skipped check-result with empty reason is rejected",
  );
  assert.equal(validateRecord(checkResult), true, errorText(validateRecord));

  const eventFixture = readJson(eventFixturePath("check.finished"));
  const validateEvent = validate(eventSchemaId("check.finished"));
  const skippedEvent = { ...eventFixture, data: { ...eventFixture.data, outcome: "skipped" } };
  assert.equal(validateEvent(skippedEvent), false, "skipped check.finished without reason is rejected");
  assert.equal(
    validateEvent({ ...skippedEvent, data: { ...skippedEvent.data, reason: "no network access" } }),
    true,
    errorText(validateEvent),
  );
  assert.equal(
    validateEvent({ ...skippedEvent, data: { ...skippedEvent.data, reason: "" } }),
    false,
    "skipped check.finished with empty reason is rejected",
  );
  assert.equal(validateEvent(eventFixture), true, errorText(validateEvent));
});

test("decisions carry optional tradeoffs and recommended, and the old shape still passes", () => {
  const validateRecord = validate(recordSchemaId("decision"));
  const decision = readJson(recordFixturePath("decision"));
  assert.equal(validateRecord(decision), true, errorText(validateRecord));
  assert.equal(decision.tradeoffs.length, decision.options.length, "one tradeoff sentence per option");
  assert.ok(decision.options.includes(decision.recommended), "recommended equals one option");

  const oldDecision = { ...decision };
  delete oldDecision.tradeoffs;
  delete oldDecision.recommended;
  assert.equal(validateRecord(oldDecision), true, errorText(validateRecord));
  assert.equal(
    validateRecord({ ...decision, tradeoffs: ["", "a cost"] }),
    false,
    "an empty tradeoff sentence is rejected",
  );
  assert.equal(
    validateRecord({ ...decision, recommended: "" }),
    false,
    "an empty recommended option is rejected",
  );

  const validateEvent = validate(eventSchemaId("decision.requested"));
  const event = readJson(eventFixturePath("decision.requested"));
  assert.equal(validateEvent(event), true, errorText(validateEvent));
  assert.equal(event.data.tradeoffs.length, event.data.options.length);
  assert.ok(event.data.options.includes(event.data.recommended));

  const oldEvent = { ...event, data: { ...event.data } };
  delete oldEvent.data.tradeoffs;
  delete oldEvent.data.recommended;
  assert.equal(validateEvent(oldEvent), true, errorText(validateEvent));
  assert.equal(
    validateEvent({ ...event, data: { ...event.data, tradeoffs: ["", "a cost"] } }),
    false,
    "an empty tradeoff sentence is rejected in the event",
  );
  assert.equal(
    validateEvent({ ...event, data: { ...event.data, recommended: "" } }),
    false,
    "an empty recommended option is rejected in the event",
  );

  const withoutOptions = { ...event, data: { ...event.data } };
  delete withoutOptions.data.options;
  assert.equal(
    validateEvent(withoutOptions),
    false,
    "tradeoffs and recommended require options in the event",
  );
  assert.equal(
    validateEvent({
      ...event,
      data: { ...withoutOptions.data, tradeoffs: undefined, recommended: "yes" },
    }),
    false,
    "recommended without options is rejected in the event",
  );
  assert.equal(
    validateEvent({
      ...event,
      data: { ...withoutOptions.data, tradeoffs: ["a cost"], recommended: undefined },
    }),
    false,
    "tradeoffs without options is rejected in the event",
  );
  assert.equal(
    validateEvent({
      ...event,
      data: { ...withoutOptions.data, tradeoffs: undefined, recommended: undefined },
    }),
    true,
    "an event without options, tradeoffs or recommended still passes",
  );
});

test("task.done carries an optional full lower-case commit id, and the old shape still passes", () => {
  const validateEvent = validate(eventSchemaId("task.done"));
  const event = readJson(eventFixturePath("task.done"));
  assert.equal(validateEvent(event), true, errorText(validateEvent));
  assert.match(event.data.commit, /^([0-9a-f]{40}|[0-9a-f]{64})$/);

  const oldEvent = { ...event, data: { ...event.data } };
  delete oldEvent.data.commit;
  assert.equal(validateEvent(oldEvent), true, errorText(validateEvent));

  const invalid = readJson(path.join(ROOT, "fixtures", "invalid", "bad-commit.json"));
  assert.equal(validateEvent(invalid), false, "an abbreviated commit is rejected");

  const withCommit = (commit) => ({ ...event, data: { ...event.data, commit } });
  const commitSha1 = "0123456789abcdef0123456789abcdef01234567";
  const commitSha256 = `${commitSha1}${commitSha1.slice(0, 24)}`;
  assert.equal(validateEvent(withCommit(commitSha1)), true, errorText(validateEvent));
  assert.equal(
    validateEvent(withCommit(commitSha256)),
    true,
    "a 64-character commit id is accepted",
  );
  assert.equal(
    validateEvent(withCommit("A1B2C3D4E5F60718293A4B5C6D7E8F901A2B3C4D")),
    false,
    "an upper-case commit id is rejected",
  );
  assert.equal(
    validateEvent(withCommit("a1b2c3d4e5f60718293a4b5c6d7e8f901a2b3c4d0")),
    false,
    "a 41-character commit id is rejected",
  );
  assert.equal(
    validateEvent(withCommit("g1b2c3d4e5f60718293a4b5c6d7e8f901a2b3c4d")),
    false,
    "a non-hexadecimal commit id is rejected",
  );
});

test("CloudEvents conformance: evidence stays inside data, not as a top-level array", () => {
  const invalid = readJson(path.join(ROOT, "fixtures", "invalid", "top-level-evidence.json"));
  const validateEnvelope = validate(ENVELOPE_ID);
  assert.equal(validateEnvelope(invalid), false);
  assert.deepEqual(rejectedAttributeNames(validateEnvelope), ["evidence"]);
});

test("CloudEvents conformance: required attributes and RFC 3339 time", () => {
  const validateEnvelope = validate(ENVELOPE_ID);
  const fixture = readJson(eventFixturePath("task.created"));

  for (const attribute of ["specversion", "schema", "id", "time", "source", "type", "data"]) {
    const missing = { ...fixture };
    delete missing[attribute];
    assert.equal(
      validateEnvelope(missing),
      false,
      `missing required attribute ${attribute} is rejected`,
    );
  }

  const badTime = readJson(path.join(ROOT, "fixtures", "invalid", "bad-time.json"));
  assert.equal(validateEnvelope(badTime), false, "time must be RFC 3339");
  assert.match(errorText(validateEnvelope), /time/);
});

test("secret events carry names only and reject an extra value field (design 5.8)", () => {
  for (const type of ["secret.expiring", "secret.rotated"]) {
    const schema = readJson(path.join(SCHEMAS_DIR, "events", `${type}.schema.json`));
    const data = schema.$defs.data;
    assert.equal(data.additionalProperties, false, `${type}: data forbids unknown fields`);
    assert.deepEqual(
      Object.keys(data.properties).includes("name"),
      true,
      `${type}: the secret is named, never valued`,
    );
    for (const field of Object.keys(data.properties)) {
      assert.doesNotMatch(
        field,
        /value|secret|token|password|key|credential/i,
        `${type}: field ${field} must not name a secret value`,
      );
    }
  }

  const invalid = readJson(path.join(ROOT, "fixtures", "invalid", "secret-value.json"));
  const validateSecretRotated = validate(eventSchemaId("secret.rotated"));
  assert.equal(validateSecretRotated(invalid), false, "extra value field is rejected");
});

test("CloudEvents conformance: a secret.* event rejects a secret value in an extension attribute", () => {
  const validateEnvelope = validate(ENVELOPE_ID);

  const invalid = readJson(
    path.join(ROOT, "fixtures", "invalid", "secret-extension-attribute.json"),
  );
  assert.equal(
    validateEnvelope(invalid),
    false,
    "the envelope rejects a secretvalue extension attribute on secret.rotated",
  );
  assert.deepEqual(rejectedAttributeNames(validateEnvelope), ["secretvalue"]);
  const validateRotated = validate(eventSchemaId("secret.rotated"));
  assert.equal(
    validateRotated(invalid),
    false,
    "the secret.rotated event schema rejects a secretvalue extension attribute",
  );
  assert.deepEqual(rejectedAttributeNames(validateRotated), ["secretvalue"]);

  for (const type of ["secret.expiring", "secret.rotated"]) {
    const fixture = readJson(eventFixturePath(type));
    const validateEvent = validate(eventSchemaId(type));
    const withSecret = { ...fixture, secretvalue: "hunter2" };
    assert.equal(
      validateEnvelope(withSecret),
      false,
      `${type}: the envelope rejects secretvalue: \"hunter2\"`,
    );
    assert.equal(
      validateEvent(withSecret),
      false,
      `${type}: the event schema rejects secretvalue: \"hunter2\"`,
    );
  }
});

test("no schema declares a field that carries a secret value", () => {
  const forbidden = /(password|passwd|api[_-]?key|private[_-]?key|access[_-]?token|refresh[_-]?token|secret[_-]?value|credential[_-]?value|^value$|^secret$|^token$|^credential$)/i;
  const findings = [];

  const walk = (node, trail) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, `${trail}[${index}]`));
      return;
    }
    if (node.properties && typeof node.properties === "object") {
      for (const [field, propSchema] of Object.entries(node.properties)) {
        if (forbidden.test(field)) findings.push(`${trail}.${field}`);
        walk(propSchema, `${trail}.properties.${field}`);
      }
    }
    if (node.items) walk(node.items, `${trail}.items`);
    if (node.$defs) {
      for (const [key, def] of Object.entries(node.$defs)) {
        walk(def, `${trail}.$defs.${key}`);
      }
    }
  };

  for (const schema of allSchemas) walk(schema, schema.$id ?? schema.title);
  assert.deepEqual(findings, [], "no schema property names a secret value");
});
