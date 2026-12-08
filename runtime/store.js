export class DeskError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const itemLimit = 400;
const stateLimitBytes = 900_000;
const reserved = new Set([
  'id', 'version', 'createdAt', 'updatedAt', 'comments', 'actor',
  'constructor', 'prototype', '__proto__',
]);

export function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!object(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

function validId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9._:-]{1,160}$/.test(value);
}

function validate(fields, metadata, previous) {
  if (!object(fields)) throw new DeskError(400, 'Provide an object with record fields.');
  if (!previous) {
    for (const name of metadata.createRequired ?? []) {
      if (!Object.hasOwn(fields, name)) throw new DeskError(400, 'Provide the required ' + name + ' field.');
    }
  }
  for (const [name, value] of Object.entries(fields)) {
    const descriptors = metadata.fields;
    if (reserved.has(name) || !Object.hasOwn(descriptors, name)) {
      throw new DeskError(400, 'Unknown or read-only field: ' + name + '.');
    }
    const allowed = ['string', 'number', 'boolean', 'object', 'array', 'null'];
    const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
    const descriptor = descriptors[name];
    const expected = object(descriptor) ? descriptor.type : undefined;
    if (!allowed.includes(type) || (typeof expected === 'string' && expected !== type)) {
      throw new DeskError(400, 'Invalid value for ' + name + '.');
    }
    if (object(descriptor) && Array.isArray(descriptor.enum) && !descriptor.enum.includes(value)) {
      throw new DeskError(400, 'Unsupported value for ' + name + '.');
    }
    if (object(descriptor)) {
      if (previous && descriptor.immutable && previous[name] !== value) {
        throw new DeskError(400, 'The record’s ' + name + ' field stays fixed after creation.');
      }
      if (type === 'string' && (value.length < descriptor.minLength || value.length > descriptor.maxLength)) {
        throw new DeskError(400, 'The ' + name + ' field is outside its length range.');
      }
      if (type === 'number' && (value < descriptor.minimum || value > descriptor.maximum)) {
        throw new DeskError(400, 'The ' + name + ' field is outside its numeric range.');
      }
    }
    if (JSON.stringify(value).length > 18_000) {
      throw new DeskError(400, 'Field exceeds its size limit: ' + name + '.');
    }
  }
  if (!previous || Object.hasOwn(fields, 'title')) {
    if (typeof fields.title !== 'string' || !fields.title.trim() || fields.title.length > 200) {
      throw new DeskError(400, 'Give the record a title of 1 to 200 characters.');
    }
  }
}

function freshItem(id, fields, timestamp) {
  return {...fields, id, version: 1, createdAt: timestamp, updatedAt: timestamp, comments: []};
}

function validateReferences(items, references = []) {
  if (!references.length) return;
  const byId = new Map(items.map(item => [item.id, item]));
  for (const {field, source, target, required} of references) {
    const matches = (item, fields) => item && Object.entries(fields).every(([key, value]) => item[key] === value);
    for (const item of items) {
      if (!matches(item, source)) continue;
      const value = item[field];
      if (!required && (value === undefined || value === '')) continue;
      if (!matches(byId.get(value), target)) {
        throw new DeskError(409, 'Keep every record’s ' + field + ' reference valid before saving.');
      }
    }
  }
}

function apply(items, actor, operation, metadata, timestamp) {
  const {action, id, fields, expectedVersion, seeds, text} = operation;
  if (action === 'seed') {
    if (!Array.isArray(seeds) || seeds.length > itemLimit) {
      throw new DeskError(400, 'Invalid demo fixtures.');
    }
    const newIds = new Set();
    const fixtures = seeds.map(seed => {
      if (!object(seed)) throw new DeskError(400, 'Invalid demo record.');
      const {id: seedId, ...seedFields} = seed;
      if (!validId(seedId) || newIds.has(seedId)) {
        throw new DeskError(400, 'Invalid or repeated demo record ID.');
      }
      newIds.add(seedId);
      validate(seedFields, metadata);
      return freshItem(seedId, seedFields, timestamp);
    });
    return {items: fixtures, result: null};
  }
  if (!validId(id)) throw new DeskError(400, 'Provide a valid record ID.');
  const index = items.findIndex(item => item.id === id);
  if (action === 'create') {
    if (index >= 0) throw new DeskError(409, 'A record already has this ID.');
    if (items.length >= itemLimit) throw new DeskError(409, 'This desk has reached its active record limit.');
    validate(fields, metadata);
    const item = freshItem(id, fields, timestamp);
    return {items: [item, ...items], result: item};
  }
  const current = items[index];
  if (!current) throw new DeskError(404, 'Record not found.');
  if (action === 'update' || action === 'remove') {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
      throw new DeskError(400, 'Provide the record version from your last read.');
    }
    if (current.version !== expectedVersion) {
      throw new DeskError(409, 'This record changed. Review the latest version and try again.');
    }
  }
  if (action === 'remove') {
    return {items: items.filter((_, i) => i !== index), result: current};
  }
  const next = {...current, version: current.version + 1, updatedAt: timestamp};
  if (action === 'update') {
    validate(fields, metadata, current);
    Object.assign(next, fields);
  } else if (action === 'comment') {
    if (typeof text !== 'string' || !text.trim() || text.length > 6000) {
      throw new DeskError(400, 'Provide a comment of 1 to 6000 characters.');
    }
    next.comments = [...current.comments, {
      id: operation.operationId,
      actor,
      text: text.trim(),
      createdAt: timestamp,
    }];
  } else {
    throw new DeskError(400, 'Unknown operation.');
  }
  const updated = items.slice();
  updated[index] = next;
  return {items: updated, result: next};
}

const selectState = 'SELECT revision, CASE WHEN revision = ? THEN NULL ELSE items END AS items FROM desk_state WHERE scope = ?';
const selectReceipt = 'SELECT signature, response FROM desk_receipts WHERE scope = ? AND operation_id = ?';
const initialize = "INSERT INTO desk_state (scope, revision, items, write_id) VALUES (?, 0, '[]', '') ON CONFLICT DO NOTHING";
const updateState = `
  UPDATE desk_state SET revision = ?, items = ?, write_id = ?
  WHERE scope = ? AND revision = ?
  AND NOT EXISTS (SELECT 1 FROM desk_receipts WHERE scope = ? AND operation_id = ?)
`;
const recordReceipt = `
  INSERT INTO desk_receipts (scope, operation_id, signature, response)
  SELECT scope, ?, ?, ? FROM desk_state WHERE scope = ? AND write_id = ?
`;

export function openStore(db, metadata, scope) {
  async function read(knownRevision = -1) {
    const row = await db.prepare(selectState).bind(knownRevision, scope).first();
    if (!row) return {revision: 0, items: knownRevision === 0 ? null : []};
    return {revision: row.revision, items: row.items === null ? null : JSON.parse(row.items)};
  }

  async function mutate(actor, operation) {
    const {action, operationId} = operation;
    if (!validId(operationId)) throw new DeskError(400, 'Provide a stable operation ID.');
    const bytes = new TextEncoder().encode(JSON.stringify(canonical({actor, ...operation})));
    const signature = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    for (let attempt = 0; attempt < 8; attempt++) {
      const previous = await read();
      // Read receipts after the state so a concurrent duplicate can be acknowledged before version validation.
      const receipt = action === 'seed' ? null : await db.prepare(selectReceipt).bind(scope, operationId).first();
      if (receipt) {
        if (receipt.signature !== signature) {
          throw new DeskError(409, 'This operation ID has already been used for different details.');
        }
        const {revision, itemId} = JSON.parse(receipt.response);
        const current = await read();
        return {revision, item: current.items.find(item => item.id === itemId) ?? null, replayed: true};
      }
      if (action === 'seed' && previous.revision !== 0) {
        return {revision: previous.revision, item: null};
      }
      const {items, result} = apply(previous.items, actor, operation, metadata, new Date().toISOString());
      validateReferences(items, metadata.references);
      const serialized = JSON.stringify(items);
      if (new TextEncoder().encode(serialized).length > stateLimitBytes) {
        throw new DeskError(409, 'This desk has reached its storage limit.');
      }
      const revision = previous.revision + 1;
      const response = {revision, item: result};
      const writeId = crypto.randomUUID();
      const changes = await db.batch([
        db.prepare(initialize).bind(scope),
        db.prepare(updateState).bind(revision, serialized, writeId, scope, previous.revision, scope, operationId),
        db.prepare(recordReceipt).bind(operationId, signature, JSON.stringify({revision, itemId: result?.id ?? null}), scope, writeId),
      ]);
      if (changes[1].meta.changes === 1) return response;
    }
    throw new DeskError(409, 'The desk is busy. Check the latest records and retry with the same operation ID.');
  }

  return {read, mutate};
}
