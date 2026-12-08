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

  async function change(action, args, operationId = crypto.randomUUID()) {
    let result;
    try {
      result = await send({action, operationId, ...args});
    } catch (error) {
      if (error.status === 409 || error.status === 404) await refresh().catch(() => {});
      throw error;
    }
    if (refreshing) await refreshing.catch(() => {});
    await refresh().catch(() => {});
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
    update(id, fields, expectedVersion = current.items.find(item => item.id === id)?.version) {
      return change('update', {id, fields, expectedVersion});
    },
    comment(id, text) {
      return retryableChange('comment', {id, text});
    },
    remove(id, expectedVersion = current.items.find(item => item.id === id)?.version) {
      return change('remove', {id, expectedVersion});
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
