#!/usr/bin/env node
// Generates TypeScript and Rust types from the JSON Schemas in schemas/.
//
// Usage:
//   node scripts/generate.mjs            write generated files
//   node scripts/generate.mjs --check    fail if generated files are stale
//
// The schemas are the single source of truth. Both languages are emitted from
// the same JSON Schema files; nothing in generated/ or rust/src/generated.rs is
// edited by hand.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMAS_DIR = path.join(ROOT, "schemas");
const TS_OUT = path.join(ROOT, "generated", "typescript", "index.ts");
const RS_OUT = path.join(ROOT, "rust", "src", "generated.rs");

const listFiles = (dir) => {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else if (entry.name.endsWith(".schema.json")) out.push(full);
  }
  return out;
};

const relPosix = (file) => path.relative(SCHEMAS_DIR, file).split(path.sep).join("/");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

const docs = new Map(); // relative path -> { rel, schema }
for (const file of listFiles(SCHEMAS_DIR).sort()) {
  const rel = relPosix(file);
  docs.set(rel, { rel, schema: readJson(file) });
}

const envelopeDoc = docs.get("envelope.schema.json");
if (!envelopeDoc) throw new Error("schemas/envelope.schema.json is missing");

const namedTypes = new Map(); // type name -> { name, kind, schema, doc }
const events = []; // { type, dataTypeName }

const registerType = (name, schema, doc) => {
  if (!name) throw new Error(`schema in ${doc.rel} has no title`);
  if (namedTypes.has(name)) {
    throw new Error(`duplicate type name ${name} in ${doc.rel}`);
  }
  if (schema.enum) {
    namedTypes.set(name, { name, kind: "enum", schema, doc });
  } else if (schema.type === "object" || schema.properties) {
    namedTypes.set(name, { name, kind: "object", schema, doc });
  } else {
    throw new Error(`unsupported top-level schema kind for ${name} in ${doc.rel}`);
  }
};

const resolveRef = (ref, doc) => {
  if (ref.startsWith("#/$defs/")) {
    const key = ref.slice("#/$defs/".length);
    const node = doc.schema.$defs?.[key];
    if (!node) throw new Error(`${doc.rel}: missing local ref ${ref}`);
    return { name: node.title, schema: node, doc };
  }
  const targetRel = path.posix.normalize(path.posix.join(path.posix.dirname(doc.rel), ref));
  const target = docs.get(targetRel);
  if (!target) throw new Error(`${doc.rel}: unresolved ref ${ref} -> ${targetRel}`);
  return { name: target.schema.title, schema: target.schema, doc: target };
};

// Register named types.
for (const doc of docs.values()) {
  if (doc.rel === "envelope.schema.json") continue;
  const isEvent = doc.rel.startsWith("events/");
  const isRecord = doc.rel.startsWith("records/");
  const isCommon = doc.rel.startsWith("common/");

  if (isEvent) {
    const eventBranch = doc.schema.allOf?.find(
      (part) => part.properties?.data && part.properties?.type,
    );
    if (!eventBranch) throw new Error(`${doc.rel}: missing event data branch`);
    const typeName = eventBranch.properties.type.const;
    const dataRef = eventBranch.properties.data.$ref;
    const data = resolveRef(dataRef, doc);
    events.push({ type: typeName, dataTypeName: data.name, doc });
  } else if (isCommon || isRecord) {
    registerType(doc.schema.title, doc.schema, doc);
  } else {
    throw new Error(`unexpected schema directory: ${doc.rel}`);
  }

  if (doc.schema.$defs) {
    for (const def of Object.values(doc.schema.$defs)) {
      if (!def.title) throw new Error(`${doc.rel}: $defs entry is missing a title`);
      registerType(def.title, def, doc);
    }
  }
}

const assertRefTargets = () => {
  for (const type of namedTypes.values()) {
    const refs = [];
    const walk = (node) => {
      if (!node || typeof node !== "object") return;
      if (typeof node.$ref === "string") refs.push(node.$ref);
      for (const v of Object.values(node)) {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") walk(v);
      }
    };
    walk(type.schema);
    for (const ref of refs) {
      if (ref.startsWith("#")) continue;
      const resolved = resolveRef(ref, type.doc);
      if (!namedTypes.has(resolved.name)) {
        throw new Error(`${type.name}: ref ${ref} targets unregistered type ${resolved.name}`);
      }
    }
  }
};
assertRefTargets();

const tsLiteral = (value) => JSON.stringify(value);

const tsType = (schema, doc) => {
  if (schema.$ref) {
    const resolved = resolveRef(schema.$ref, doc);
    if (!namedTypes.has(resolved.name)) {
      throw new Error(`${doc.rel}: ref ${schema.$ref} is not a generated named type`);
    }
    return resolved.name;
  }
  if (Object.prototype.hasOwnProperty.call(schema, "const")) {
    return tsLiteral(schema.const);
  }
  if (schema.enum) {
    throw new Error(`${doc.rel}: inline enum without a named type`);
  }
  switch (schema.type) {
    case "string":
      return "string";
    case "integer":
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "array": {
      const item = tsType(schema.items, doc);
      return item.includes(" ") ? `Array<${item}>` : `${item}[]`;
    }
    case "object":
      if (schema.properties) {
        throw new Error(`${doc.rel}: inline object without a named $defs type`);
      }
      return "Record<string, unknown>";
    default:
      throw new Error(`${doc.rel}: unsupported schema type ${JSON.stringify(schema.type)}`);
  }
};

const toSnake = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9_]/g, "_")
    .toLowerCase();

const toPascal = (value) =>
  value
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");

const rsType = (schema, doc) => {
  if (schema.$ref) {
    const resolved = resolveRef(schema.$ref, doc);
    if (!namedTypes.has(resolved.name)) {
      throw new Error(`${doc.rel}: ref ${schema.$ref} is not a generated named type`);
    }
    return resolved.name;
  }
  if (Object.prototype.hasOwnProperty.call(schema, "const")) return "String";
  if (schema.enum) throw new Error(`${doc.rel}: inline enum without a named type`);
  switch (schema.type) {
    case "string":
      return "String";
    case "integer":
      return "i64";
    case "number":
      return "f64";
    case "boolean":
      return "bool";
    case "array":
      return `Vec<${rsType(schema.items, doc)}>`;
    case "object":
      if (schema.properties) {
        throw new Error(`${doc.rel}: inline object without a named $defs type`);
      }
      return "serde_json::Value";
    default:
      throw new Error(`${doc.rel}: unsupported schema type ${JSON.stringify(schema.type)}`);
  }
};

const isRequired = (schema, name) => (schema.required ?? []).includes(name);

const jsDoc = (text, indent = "") => {
  if (!text) return "";
  const lines = String(text).split("\n");
  if (lines.length === 1) return `${indent}/** ${lines[0]} */\n`;
  return `${indent}/**\n${lines.map((l) => `${indent} * ${l}`).join("\n")}\n${indent} */\n`;
};

const rsDoc = (text, indent = "") => {
  if (!text) return "";
  return (
    String(text)
      .split("\n")
      .map((l) => `${indent}/// ${l}`)
      .join("\n") + "\n"
  );
};

// ------------------------------------------------------------------ TypeScript
const tsLines = [];
tsLines.push("// Code generated by scripts/generate.mjs from schemas/**. DO NOT EDIT.");
tsLines.push("// Regenerate with: npm run generate");
tsLines.push("");

for (const type of [...namedTypes.values()].sort((a, b) => a.name.localeCompare(b.name))) {
  const typeDoc = jsDoc(type.schema.description).trimEnd();
  if (type.kind === "enum") {
    if (typeDoc) tsLines.push(typeDoc);
    const union = type.schema.enum.map((v) => tsLiteral(v)).join(" | ");
    tsLines.push(`export type ${type.name} = ${union};`);
    tsLines.push("");
  } else {
    if (typeDoc) tsLines.push(typeDoc);
    tsLines.push(`export interface ${type.name} {`);
    for (const [field, propSchema] of Object.entries(type.schema.properties ?? {})) {
      const optional = !isRequired(type.schema, field);
      if (propSchema.description) {
        tsLines.push(jsDoc(propSchema.description, "  ").trimEnd());
      }
      tsLines.push(`  ${field}${optional ? "?" : ""}: ${tsType(propSchema, type.doc)};`);
    }
    tsLines.push("}");
    tsLines.push("");
  }
}

// Generic CloudEvent envelope derived from schemas/envelope.schema.json.
const envelopeDocText = [
  envelopeDoc.schema.description,
  "Generated TypeScript and Rust types are open shapes: they admit arbitrary extension attributes and do not enforce attribute closure; validate events with schemas/envelope.schema.json.",
].join("\n");
tsLines.push(jsDoc(envelopeDocText).trimEnd());
tsLines.push("export interface CloudEvent<TType extends string, TData> {");
for (const [field, propSchema] of Object.entries(envelopeDoc.schema.properties)) {
  const optional = !isRequired(envelopeDoc.schema, field);
  if (field === "type") {
    tsLines.push(`  type: TType;`);
  } else if (field === "data") {
    tsLines.push(`  data: TData;`);
  } else {
    tsLines.push(`  ${field}${optional ? "?" : ""}: ${tsType(propSchema, envelopeDoc)};`);
  }
}
tsLines.push("  // The JSON Schema rejects unknown extension attributes; this open shape does not enforce that closure.");
tsLines.push("  [extension: string]: unknown;");
tsLines.push("}");
tsLines.push("");

tsLines.push("export const EVENT_TYPES = [");
for (const ev of events) tsLines.push(`  ${tsLiteral(ev.type)},`);
tsLines.push("] as const;");
tsLines.push("");
tsLines.push("export type EventType = (typeof EVENT_TYPES)[number];");
tsLines.push("");

for (const ev of events) {
  const name = toPascal(ev.type);
  tsLines.push(
    `export type ${name}Event = CloudEvent<${tsLiteral(ev.type)}, ${ev.dataTypeName}>;`,
  );
}
tsLines.push("");
tsLines.push("export type PlatformEvent =");
events.forEach((ev, index) => {
  const name = `${toPascal(ev.type)}Event`;
  tsLines.push(`  | ${name}${index === events.length - 1 ? ";" : ""}`);
});
tsLines.push("");

const tsOutput = tsLines.join("\n");

// ------------------------------------------------------------------ Rust
const rsLines = [];
rsLines.push("// Code generated by scripts/generate.mjs from schemas/**. DO NOT EDIT.");
rsLines.push("// Regenerate with: npm run generate");
rsLines.push("");
rsLines.push("use serde::{Deserialize, Serialize};");
rsLines.push("");

for (const type of [...namedTypes.values()].sort((a, b) => a.name.localeCompare(b.name))) {
  const typeDoc = rsDoc(type.schema.description).trimEnd();
  if (type.kind === "enum") {
    if (typeDoc) rsLines.push(typeDoc);
    rsLines.push("#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]");
    rsLines.push('#[serde(rename_all = "snake_case")]');
    rsLines.push(`pub enum ${type.name} {`);
    for (const value of type.schema.enum) {
      rsLines.push(`    ${toPascal(value)},`);
    }
    rsLines.push("}");
    rsLines.push("");
  } else {
    if (typeDoc) rsLines.push(typeDoc);
    rsLines.push("#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]");
    rsLines.push('#[serde(rename_all = "camelCase")]');
    rsLines.push(`pub struct ${type.name} {`);
    for (const [field, propSchema] of Object.entries(type.schema.properties ?? {})) {
      const optional = !isRequired(type.schema, field);
      if (propSchema.description) {
        rsLines.push(rsDoc(propSchema.description, "    ").trimEnd());
      }
      if (optional) {
        rsLines.push(
          '    #[serde(default, skip_serializing_if = "Option::is_none")]',
        );
        rsLines.push(`    pub ${toSnake(field)}: Option<${rsType(propSchema, type.doc)}>,`);
      } else {
        rsLines.push(`    pub ${toSnake(field)}: ${rsType(propSchema, type.doc)},`);
      }
    }
    rsLines.push("}");
    rsLines.push("");
  }
}

// Generic CloudEvent envelope derived from schemas/envelope.schema.json.
rsLines.push(rsDoc(envelopeDocText).trimEnd());
rsLines.push("#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]");
rsLines.push('#[serde(rename_all = "camelCase")]');
rsLines.push("pub struct CloudEvent<T> {");
for (const [field, propSchema] of Object.entries(envelopeDoc.schema.properties)) {
  const optional = !isRequired(envelopeDoc.schema, field);
  if (field === "type") {
    rsLines.push('    #[serde(rename = "type")]');
    rsLines.push("    pub event_type: String,");
  } else if (field === "data") {
    rsLines.push("    pub data: T,");
  } else if (optional) {
    rsLines.push('    #[serde(default, skip_serializing_if = "Option::is_none")]');
    rsLines.push(`    pub ${toSnake(field)}: Option<${rsType(propSchema, envelopeDoc)}>,`);
  } else {
    rsLines.push(`    pub ${toSnake(field)}: ${rsType(propSchema, envelopeDoc)},`);
  }
}
rsLines.push("    /// Unknown attributes captured by serde flatten; the JSON Schema rejects names outside the declared attributes.");
rsLines.push("    #[serde(flatten)]");
rsLines.push("    pub extensions: std::collections::BTreeMap<String, serde_json::Value>,");
rsLines.push("}");
rsLines.push("");

rsLines.push(`pub const EVENT_TYPES: [&str; ${events.length}] = [`);
for (const ev of events) rsLines.push(`    ${tsLiteral(ev.type)},`);
rsLines.push("];");
rsLines.push("");

for (const ev of events) {
  const name = toPascal(ev.type);
  rsLines.push(`pub type ${name}Event = CloudEvent<${ev.dataTypeName}>;`);
}
rsLines.push("");

const rsOutput = rsLines.join("\n");

// ------------------------------------------------------------------ compare/write
const check = process.argv.includes("--check");
const outputs = [
  { file: TS_OUT, content: tsOutput },
  { file: RS_OUT, content: rsOutput },
];

if (check) {
  const stale = [];
  for (const { file, content } of outputs) {
    const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (current !== content) stale.push(path.relative(ROOT, file));
  }
  if (stale.length) {
    console.error(`generated files are stale: ${stale.join(", ")}`);
    console.error("run: npm run generate");
    process.exit(1);
  }
  console.log("generated files are up to date");
} else {
  for (const { file, content } of outputs) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  console.log(`wrote ${outputs.map((o) => path.relative(ROOT, o.file)).join(", ")}`);
}
