const endpoint = '/api/desk';

async function accepted(response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    const error = new Error(payload?.message || 'The desk is unavailable. Try again.');
    error.status = response.status;
    error.confirmedRejection = response.status >= 400 && response.status < 500
      && typeof payload?.message === 'string';
    throw error;
  }
  return payload;
}

function submissionKey(action, args) {
  return JSON.stringify([action, args], (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
}

export async function openDesk({kind, seeds = [], onChange = () => {}}) {
  let current = {revision: -1, items: []};
  let tag;
  let refreshing;
  let closed = false;
  const unconfirmed = new Map();

  async function read(notify = true) {
    const headers = tag ? {'If-None-Match': tag} : undefined;
    const response = await fetch(endpoint, {headers, cache: 'no-store'});
    if (response.status === 304) return;
    const payload = await accepted(response);
    if (payload.kind !== kind || !Array.isArray(payload.items)) {
      throw new Error('This is a different desk.');
    }
    if (!closed && payload.revision > current.revision) {
      tag = response.headers.get('etag');
      current = payload;
      if (notify) onChange(current.items);
    }
  }

  async function refresh() {
    if (!refreshing) {
      refreshing = read().finally(() => {
        refreshing = undefined;
      });
    }
    return refreshing;
  }

  async function send(operation) {
    const request = {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(operation)};
    let response = await fetch(endpoint, request).catch(() => fetch(endpoint, request));
    if (response.status >= 500) response = await fetch(endpoint, request);
    return accepted(response);
  }

  async function change(action, args, operationId) {
    let result;
    try {
      result = await send({action, operationId, ...args});
      if (!Number.isSafeInteger(result.revision) || !Object.hasOwn(result, 'item')
        || (action === 'update' && result.item !== null
          && (result.item?.id !== args.id || !Number.isSafeInteger(result.item.version)))) {
        throw new Error('The desk could not confirm the save. Try again to check.');
      }
    } catch (error) {
      if (error.status === 409 || error.status === 404) await refresh().catch(() => {});
      throw error;
    }
    if (refreshing) await refreshing.catch(() => {});
    await refresh().catch(() => {});
    // A contiguous acknowledgement can update the board when its follow-up read fails.
    if (!closed && action === 'update' && !result.replayed && result.item && result.revision === current.revision + 1) {
      const items = current.items.map(row => row.id === result.item.id ? result.item : row);
      current = {...current, revision: result.revision, items};
      tag = undefined;
      onChange(items);
    }
    return result.item;
  }

  async function retryableChange(action, args) {
    const key = submissionKey(action, args);
    const pending = unconfirmed.get(key) ?? [];
    const previous = pending.shift();
    if (!pending.length) unconfirmed.delete(key);

    // Claim one prior unconfirmed submission. Calls already in flight keep separate IDs.
    const id = previous?.id ?? (action === 'create' && args.id === undefined ? crypto.randomUUID() : args.id);
    const operationId = previous?.operationId ?? crypto.randomUUID();
    try {
      return await change(action, {...args, id}, operationId);
    } catch (error) {
      if (!closed && !error.confirmedRejection) {
        const remaining = unconfirmed.get(key) ?? [];
        remaining.push({id, operationId});
        unconfirmed.set(key, remaining);
      }
      throw error;
    }
  }

  const desk = {
    get items() {
      return current.items;
    },
    create(fields, {id, operationId} = {}) {
      if (operationId !== undefined) {
        return change('create', {id: id === undefined ? crypto.randomUUID() : id, fields}, operationId);
      }
      return retryableChange('create', {id, fields});
    },
    update(id, fields, expectedVersion = current.items.find(item => item.id === id)?.version, {operationId} = {}) {
      if (operationId !== undefined) return change('update', {id, fields, expectedVersion}, operationId);
      return retryableChange('update', {id, fields, expectedVersion});
    },
    comment(id, text) {
      return retryableChange('comment', {id, text});
    },
    remove(id, expectedVersion = current.items.find(item => item.id === id)?.version) {
      return retryableChange('remove', {id, expectedVersion});
    },
    refresh,
    close() {
      closed = true;
      unconfirmed.clear();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onVisibility);
    },
  };

  if (seeds.length && (location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
    await send({action: 'seed', operationId: 'demo-fixtures-v1', seeds});
  }
  // Apps render immediately from desk.items after openDesk resolves.
  await read(false);
  function onVisibility() {
    if (!document.hidden) void refresh().catch(() => {});
  }
  const timer = setInterval(onVisibility, 12_000);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onVisibility);
  return desk;
}

function sameField(left, right) {
  return left === right || (left !== null && typeof left === 'object'
    && right !== null && typeof right === 'object'
    && submissionKey('field', left) === submissionKey('field', right));
}

export function createAutosync({desk, item, onState = () => {}, delay = 450}) {
  const id = item.id;
  const draft = new Map();
  let latest = item;
  let lastItem = item;
  let timer;
  let draining;
  let submitted;
  let writing = false;
  let error = null;
  let closed = false;

  function matches(field, entry) {
    return entry.valid && sameField(entry.value, latest[field]);
  }

  function conflicts() {
    if (!latest) return [];
    return [...draft].filter(([field, entry]) => !submitted?.covered.has(field)
      && !matches(field, entry) && !sameField(entry.base, latest[field])).map(([field]) => field);
  }

  function snapshot() {
    const blocked = conflicts();
    let status = 'saved';
    if (!latest) status = 'deleted';
    else if (error) status = 'error';
    else if (blocked.length) status = 'conflict';
    else if (writing) status = 'saving';
    else if ([...draft].some(([field, entry]) => !validField(field, entry))) status = 'invalid';
    else if (draft.size) status = 'pending';
    return {
      status,
      item: {...lastItem, ...Object.fromEntries([...draft].map(([field, entry]) => [field, entry.value]))},
      authoritative: latest,
      dirty: [...draft.keys()],
      conflicts: blocked,
      error,
    };
  }

  function notify() {
    if (!closed) onState(snapshot());
  }

  function settleMatchingFields() {
    if (!latest) return;
    const activeGroups = new Set();
    for (const [field, entry] of draft) {
      if (entry.group && (!matches(field, entry) || submitted?.covered.has(field))) {
        activeGroups.add(entry.group);
      }
    }
    for (const [field, entry] of draft) {
      if (!submitted?.covered.has(field) && !activeGroups.has(entry.group) && matches(field, entry)) {
        draft.delete(field);
      }
    }
  }

  function observe(current) {
    if (!latest) return;
    if (!current) {
      latest = null;
      clearTimeout(timer);
    } else if (current.id === id && current.version > latest.version) {
      latest = lastItem = current;
    } else {
      return;
    }
    settleMatchingFields();
    schedule();
    notify();
  }

  function readyFields() {
    const blocked = new Set(conflicts());
    const blockedGroups = new Set();
    for (const [field, entry] of draft) {
      if (entry.group && (!validField(field, entry) || blocked.has(field))) blockedGroups.add(entry.group);
    }
    return [...draft].filter(([field, entry]) => validField(field, entry) && !matches(field, entry)
      && !blocked.has(field) && !blockedGroups.has(entry.group));
  }

  function validField(field, entry) {
    return entry.valid && (entry.value !== undefined || latest[field] === undefined);
  }

  function schedule() {
    clearTimeout(timer);
    if (!closed && !draining && latest && !error && readyFields().length) {
      timer = setTimeout(() => { void flush(); }, delay);
    }
  }

  function setFields(fields, {invalid = []} = {}) {
    if (closed || !latest) return;
    const invalidFields = new Set(invalid);
    const entries = Object.entries(fields);
    const group = entries.length > 1 ? Symbol() : undefined;
    let changed = false;
    for (const [field, value] of entries) {
      const entry = draft.get(field);
      const valid = !invalidFields.has(field) && (value !== undefined
        || (latest[field] === undefined && !submitted?.covered.has(field)));
      if (!group && entry && entry.valid === valid && sameField(entry.value, value)) continue;
      if (!group && !entry && valid && sameField(latest[field], value) && !submitted?.covered.has(field)) continue;
      draft.set(field, {value, valid, base: entry ? entry.base : latest[field], group: group ?? entry?.group});
      changed = true;
    }
    if (!changed) return;
    if (!submitted) error = null;
    settleMatchingFields();
    schedule();
    notify();
  }

  async function drain() {
    // Each patch uses a stable operation ID until its outcome is confirmed.
    let rebases = 0;
    while (!closed && latest && !error) {
      if (!submitted) {
        const ready = readyFields();
        const fields = new Map(ready.map(([field, entry]) => [field, entry.value]));
        if (!fields.size) break;
        // Unchanged members guard a coupled edit without entering the patch.
        const groups = new Set(ready.map(([, entry]) => entry.group).filter(Boolean));
        const covered = new Map([...draft].filter(([field, entry]) => fields.has(field) || groups.has(entry.group))
          .map(([field, entry]) => [field, entry.value]));
        submitted = {fields, covered, version: latest.version, operationId: crypto.randomUUID()};
      }
      const {fields, covered, version, operationId} = submitted;
      writing = true;
      notify();
      try {
        const saved = await desk.update(id, Object.fromEntries(fields), version, {operationId});
        observe(saved);
        if (latest) {
          for (const [field, value] of covered) {
            const entry = draft.get(field);
            if (matches(field, entry) && sameField(entry.value, value)) draft.delete(field);
            else entry.base = value;
          }
        }
        submitted = undefined;
        rebases = 0;
      } catch (failure) {
        if (failure.confirmedRejection) {
          submitted = undefined;
          // A newer version can be used only for fields whose bases still match it.
          if (failure.status === 404) observe(null);
          else if (latest && (failure.status !== 409 || latest.version <= version || rebases >= 2)) error = failure;
          else rebases++;
        } else {
          error = failure;
        }
      }
      writing = false;
      settleMatchingFields();
      notify();
    }
    return Boolean(latest && !draft.size && !error);
  }

  function flush() {
    clearTimeout(timer);
    if (!draining) {
      draining = Promise.resolve().then(drain).finally(() => { draining = undefined; });
    }
    return draining;
  }

  return {
    get state() { return snapshot(); },
    set(field, value, {valid = true} = {}) {
      setFields({[field]: value}, {invalid: valid ? [] : [field]});
    },
    setFields,
    observe,
    flush,
    retry() {
      if (error) {
        error = null;
        notify();
      }
      return flush();
    },
    resolve(choice) {
      if (choice !== 'keep' && choice !== 'discard') return Promise.resolve(false);
      const discardedGroups = new Set();
      for (const field of conflicts()) {
        const entry = draft.get(field);
        if (choice === 'keep') entry.base = latest[field];
        else {
          if (entry.group) discardedGroups.add(entry.group);
          draft.delete(field);
        }
      }
      for (const [field, entry] of draft) {
        if (discardedGroups.has(entry.group)) draft.delete(field);
      }
      notify();
      return flush();
    },
    close() {
      closed = true;
      clearTimeout(timer);
    },
  };
}
