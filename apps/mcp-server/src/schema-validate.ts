/**
 * Dependency-free server-side validation of MCP tool-call arguments against
 * the inputSchema advertised in tools/list (AGENTS.md sec. 4/7: tool schemas
 * validated server-side before handlers run).
 *
 * Supported JSON Schema subset — exactly what TOOL_SCHEMAS in server.ts plus
 * OFFICE_AGENT_INPUT_SCHEMA (packages/office-agent) actually use:
 *   type (object/string/number/integer/boolean/array/null, or a list of them),
 *   properties, required, enum, items, additionalProperties,
 *   minimum/maximum, minLength/maxLength, pattern, minItems/maxItems.
 * Unknown keywords are ignored. This is input validation only; handlers keep
 * their own semantic validation (lengths of ids, handler-level defaults).
 *
 * Compatibility choices (deliberate, matching pre-validation handler behavior):
 * - null/undefined arguments where an object is expected are treated as {}
 *   so missing-required errors fire instead of a blanket type error, and
 *   optional-only tools keep accepting omitted arguments.
 * - A null field value counts as absent: optional fields are skipped (the
 *   read handlers already treat null limit/q/etc. as "not supplied"), and a
 *   required field set to null reports as missing.
 * - Extra fields are ALLOWed unless the schema declares
 *   additionalProperties:false (none of the current tool schemas do).
 *   Handlers ignore extras today; tightening could break existing clients.
 */

export interface JsonSchemaLike {
  type?: string | string[];
  properties?: Record<string, JsonSchemaLike>;
  required?: string[];
  enum?: unknown[];
  items?: JsonSchemaLike;
  additionalProperties?: boolean | JsonSchemaLike;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
  [keyword: string]: unknown;
}

function typeName(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    default:
      return true; // unknown type keyword: do not reject on it
  }
}

function joinPath(path: string, key: string): string {
  return path === '' ? key : `${path}.${key}`;
}

function validate(schema: JsonSchemaLike, value: unknown, path: string): string | null {
  const where = path === '' ? 'arguments' : `"${path}"`;

  if (schema.enum !== undefined && !schema.enum.some((allowed) => allowed === value)) {
    return `${where} must be one of ${JSON.stringify(schema.enum)} (got ${JSON.stringify(value)})`;
  }

  const types = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];
  if (types.length > 0 && !types.some((t) => matchesType(value, t))) {
    return `${where} expected ${types.join(' or ')} got ${typeName(value)}`;
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      return `${where} must be at least ${schema.minLength} characters (got ${value.length})`;
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      return `${where} must be at most ${schema.maxLength} characters (got ${value.length})`;
    }
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) {
      return `${where} must match pattern ${schema.pattern} (got ${JSON.stringify(value)})`;
    }
  }

  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) {
      return `${where} must be >= ${schema.minimum} (got ${value})`;
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      return `${where} must be <= ${schema.maximum} (got ${value})`;
    }
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      return `${where} must be > ${schema.exclusiveMinimum} (got ${value})`;
    }
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) {
      return `${where} must be < ${schema.exclusiveMaximum} (got ${value})`;
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      return `${where} must have at least ${schema.minItems} items (got ${value.length})`;
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      return `${where} must have at most ${schema.maxItems} items (got ${value.length})`;
    }
    if (schema.items !== undefined) {
      for (let i = 0; i < value.length; i += 1) {
        const err = validate(schema.items, value[i], `${path}[${i}]`);
        if (err !== null) return err;
      }
    }
    return null;
  }

  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    const properties = schema.properties ?? {};

    for (const field of schema.required ?? []) {
      if (record[field] === undefined || record[field] === null) {
        return `missing required field "${joinPath(path, field)}"`;
      }
    }

    for (const [field, fieldSchema] of Object.entries(properties)) {
      const fieldValue = record[field];
      if (fieldValue === undefined || fieldValue === null) continue; // absent (see header)
      const err = validate(fieldSchema, fieldValue, joinPath(path, field));
      if (err !== null) return err;
    }

    if (schema.additionalProperties !== undefined && schema.additionalProperties !== true) {
      for (const field of Object.keys(record)) {
        if (field in properties) continue;
        const fieldValue = record[field];
        if (fieldValue === undefined || fieldValue === null) continue;
        if (schema.additionalProperties === false) {
          return `unexpected field "${joinPath(path, field)}"`;
        }
        const err = validate(schema.additionalProperties, fieldValue, joinPath(path, field));
        if (err !== null) return err;
      }
    }
  }

  return null;
}

/**
 * Validate tool-call arguments against a tool inputSchema.
 * Returns a human-readable reason string for the first violation, or null
 * when the arguments are valid.
 */
export function validateArgs(schema: JsonSchemaLike, args: unknown): string | null {
  const effective = args === undefined || args === null ? {} : args;
  const types = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];
  const expectsObject = types.includes('object');
  if (expectsObject && (typeof effective !== 'object' || Array.isArray(effective))) {
    return `arguments expected object got ${typeName(effective)}`;
  }
  return validate(schema, effective, '');
}

/**
 * Fail-closed input check for dispatch: a tool with no registered input
 * schema is rejected, never silently passed through to the handler.
 */
export function validateToolArgs(schema: JsonSchemaLike | undefined, args: unknown): string | null {
  if (schema === undefined) return 'missing input schema';
  return validateArgs(schema, args);
}

/**
 * Validate a structured tool result payload against an output schema.
 * Unlike validateArgs, null/undefined is not coerced to {}: a missing or
 * wrongly-typed success payload must fail, not pass as an empty object.
 */
export function validateOutput(schema: JsonSchemaLike | undefined, value: unknown): string | null {
  if (schema === undefined) return 'missing output schema';
  const types = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];
  if (types.includes('object') && (typeof value !== 'object' || value === null || Array.isArray(value))) {
    return `output expected object got ${typeName(value)}`;
  }
  return validate(schema, value, '');
}

/**
 * Envelope sanity for tools without an output schema (debt: those tools
 * have no output contract beyond the handler envelope every handleTool
 * case returns today: {ok:true,data} or {ok:false,error:{code,message}}).
 * Typed ok:false errors are valid results, not exceptions, and pass here.
 */
export function outputEnvelopeReason(result: unknown): string | null {
  if (typeof result !== 'object' || result === null || Array.isArray(result)) {
    return 'result must be an object';
  }
  const record = result as Record<string, unknown>;
  if (record.ok === true) {
    return 'data' in record ? null : 'missing data';
  }
  if (record.ok === false) {
    const error = record.error;
    if (typeof error !== 'object' || error === null || Array.isArray(error)) {
      return 'error must be an object';
    }
    const e = error as Record<string, unknown>;
    return typeof e.code === 'string' && typeof e.message === 'string'
      ? null
      : 'error code/message must be strings';
  }
  return 'ok must be boolean';
}
