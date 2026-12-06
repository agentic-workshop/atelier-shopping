const endpoint = '/api/desk';

async function accepted(response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    const error = new Error(payload?.message || 'The desk is unavailable. Try again.');
    error.status = response.status;
    throw error;
  }
  return payload;
}

export async function openDesk({kind, seeds = [], onChange = () => {}}) {
  let current = {revision: -1, items: []};
  let tag;
  let refreshing;
  let closed = false;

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

  async function change(action, args) {
    let result;
    try {
      result = await send({action, operationId: crypto.randomUUID(), ...args});
    } catch (error) {
      if (error.status === 409 || error.status === 404) await refresh().catch(() => {});
      throw error;
    }
    if (refreshing) await refreshing.catch(() => {});
    await refresh().catch(() => {});
    return result.item;
  }

  const desk = {
    get items() {
      return current.items;
    },
    create(fields) {
      return change('create', {id: crypto.randomUUID(), fields});
    },
    update(id, fields, expectedVersion = current.items.find(item => item.id === id)?.version) {
      return change('update', {id, fields, expectedVersion});
    },
    comment(id, text) {
      return change('comment', {id, text});
    },
    remove(id, expectedVersion = current.items.find(item => item.id === id)?.version) {
      return change('remove', {id, expectedVersion});
    },
    refresh,
    close() {
      closed = true;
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
