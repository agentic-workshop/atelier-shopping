import {createAutosync, openDesk} from "./runtime/client.js";
import {seeds} from "./seeds.js";

const symbols = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  heart: '<path d="M20.8 5.8c-2.3-2.2-5.6-1.7-8.8 1.5C8.8 4.1 5.5 3.6 3.2 5.8s-2 5.6.4 8l8.4 8 8.4-8c2.4-2.4 2.7-5.8.4-8Z"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  reset: '<path d="M4 10a8 8 0 1 1 2 8M4 5v5h5"/>',
  more: '<path d="M5 12h.01m7 0h.01m7 0h.01"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  external: '<path d="M13 4h7v7m0-7-9 9m7 1v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  comment: '<path d="M20 11a7 7 0 0 1-7 7H9l-5 3v-6a7 7 0 0 1 6-11h3a7 7 0 0 1 7 7Z"/>',
};

function icon(name) {
  return `<svg class="icon icon-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${symbols[name]}</svg>`;
}

const byId = (id) => document.getElementById(id);
const tiles = byId("list-tiles");
const view = byId("shopping-view");
const editor = byId("editor");
const loadState = byId("load-state");
const message = byId("message");
const selected = {lists: "", wishlist: "", places: ""};
const tabs = document.querySelectorAll('[data-action="tab"]');
const addButton = document.querySelector('[data-action="add"]');

let activeTab = "lists";
let records = [];
let desk;
let model = null;
let pending = false;
let messageTimer;
let editorTrigger;

const editorActions = new Set(["add", "new-item", "new-container", "edit-item", "edit-container", "reset"]);

function escape(value = "") {
  const element = document.createElement("span");
  element.textContent = String(value ?? "");
  return element.innerHTML.replaceAll('"', "&quot;");
}

function safeUrl(raw) {
  try {
    const text = String(raw ?? "").trim();
    if (!/^https:\/\//i.test(text)) return "";
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password && url.hostname.includes(".") ? url.href : "";
  } catch {
    return "";
  }
}

function sorted(type) {
  return records.filter((record) => record.type === type).sort((first, second) =>
    (first.order ?? Number.MAX_SAFE_INTEGER) - (second.order ?? Number.MAX_SAFE_INTEGER)
    || (second.createdAt ?? "").localeCompare(first.createdAt ?? "")
    || first.title.localeCompare(second.title)
  );
}

const get = (id, type) => records.find((record) => record.id === id && record.type === type);
const getItems = () => sorted("item");
const forList = (id) => getItems().filter((item) => item.listId === id);
const forPlace = (id) => getItems().filter((item) => item.placeId === id);
const unfiled = () => getItems().filter((item) => !get(item.listId, "list"));
const current = () => get(selected[activeTab], activeTab === "places" ? "place" : "list");
const checked = (item, list) => list?.mode === "wish" ? item.acquired === true
  : Boolean(list?.tripId && list.tripId === item.checkedTripId);

function selections() {
  if (activeTab === "places") return sorted("place");
  return sorted("list").filter((list) => list.mode === (activeTab === "wishlist" ? "wish" : "trip"));
}

function tell(text, error = false) {
  clearTimeout(messageTimer);
  message.textContent = text;
  message.classList.toggle("error", error);
  if (!error) messageTimer = setTimeout(() => { message.textContent = ""; }, 3200);
}

function external(raw, label, withText = false) {
  const url = safeUrl(raw);
  if (!url) return "";
  return `<a class="${withText ? "text-button" : "icon-button"} external-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer" aria-label="${escape(label)} (opens in a new tab)">${icon("external")}${withText ? "Website" : ""}</a>`;
}

function itemRow(item, list, showList = false) {
  const place = get(item.placeId, "place");
  const done = checked(item, list);
  const commentCount = Array.isArray(item.comments) ? item.comments.length : 0;
  const description = [
    showList ? list?.title : place?.title,
    item.placeId && !place ? "Place unavailable" : "",
    [item.quantity ?? 1, item.unit].filter(Boolean).join(" "),
  ].filter(Boolean).join(" · ");
  const checkLabel = list?.mode === "wish" ? "Mark acquired" : "Check off";
  return `<li class="item-row${done ? " is-checked" : ""}">
    <button type="button" class="icon-button check-button" data-action="check" data-id="${escape(item.id)}" role="checkbox" aria-checked="${done}" aria-label="${checkLabel} ${escape(item.title)}"${list ? "" : " disabled"}><span>${icon("check")}</span></button>
    <button type="button" class="item-copy" data-action="edit-item" data-id="${escape(item.id)}">
      <span class="item-name">${escape(item.title)}</span>
      <span class="item-meta">${escape(description)}${commentCount > 0 ? `<span class="item-comment" aria-label="${commentCount} comments">${icon("comment")}${commentCount}</span>` : ""}</span>
    </button>
    ${external(item.url, `Open product page for ${item.title}`)}
    <button type="button" class="icon-button item-menu" data-action="edit-item" data-id="${escape(item.id)}" aria-label="Edit ${escape(item.title)}">${icon("more")}</button>
  </li>`;
}

function renderTiles(collection) {
  if (collection.length === 0) {
    tiles.replaceChildren();
    return;
  }
  tiles.innerHTML = `<div class="rail" role="group" aria-label="${activeTab === "places" ? "Places" : "Choose a list"}">
    ${collection.map((entry) => {
      const isPlace = entry.type === "place";
      const items = isPlace ? forPlace(entry.id) : forList(entry.id);
      const count = items.length;
      const unit = count === 1 ? "item" : "items";
      const summary = isPlace || entry.mode === "wish"
        ? `${count} ${unit}`
        : `${items.filter((item) => checked(item, entry)).length} of ${count} ${unit}`;
      return `<button class="tile" type="button" data-action="select" data-id="${escape(entry.id)}" aria-pressed="${entry.id === selected[activeTab]}">
        <span class="tile-name">${escape(entry.title)}</span>
        <span class="tile-summary">${summary}</span>
        ${icon("right")}
      </button>`;
    }).join("")}
  </div>`;
  const rail = tiles.firstElementChild;
  const cards = Array.from(rail.children);
  const start = cards[0].offsetLeft;
  const card = cards.find((button) => button.dataset.id === selected[activeTab]);
  rail.scrollLeft = card.offsetLeft - start;
  let scrollTimer;
  rail.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (!rail.isConnected) return;
      const closest = cards.reduce((nearest, next) =>
        Math.abs(next.offsetLeft - start - rail.scrollLeft) < Math.abs(nearest.offsetLeft - start - rail.scrollLeft) ? next : nearest
      );
      if (closest.dataset.id !== selected[activeTab]) {
        select(closest.dataset.id, rail.contains(document.activeElement));
      }
    }, 120);
  }, {passive: true});
  rail.addEventListener("keydown", (event) => {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key) || !event.target.matches(".tile")) return;
    event.preventDefault();
    const position = cards.indexOf(event.target);
    const target = event.key === "Home" ? 0 : event.key === "End" ? cards.length - 1
      : Math.max(0, Math.min(cards.length - 1, position + (event.key === "ArrowLeft" ? -1 : 1)));
    select(cards[target].dataset.id, true);
  });
}

function renderView(entry) {
  const isPlace = activeTab === "places";
  const isWish = activeTab === "wishlist";
  const entity = isPlace ? "place" : isWish ? "wishlist" : "list";
  let content;
  if (!entry) {
    const heading = {lists: "Lists", wishlist: "Wishlist", places: "Places"}[activeTab];
    content = `<h2>${heading}</h2><div class="empty"><p>${isPlace ? "Save somewhere you shop." : `Add a ${entity} to get started.`}</p>
      <button type="button" class="primary" data-action="new-container">${icon("plus")}New ${entity}</button></div>`;
  } else {
    const items = isPlace ? forPlace(entry.id) : forList(entry.id);
    const related = items.map((item) => itemRow(item, isPlace ? get(item.listId, "list") : entry, isPlace));
    const trip = entry.mode === "trip";
    content = `<section aria-labelledby="selection-title">
      <div class="selection-header">
        <h2 id="selection-title">${escape(entry.title)}</h2>
        <div class="selection-actions">
          ${trip ? `<button class="text-button reset" type="button" data-action="reset" data-id="${escape(entry.id)}">${icon("reset")}New trip</button>` : ""}
          <button type="button" class="icon-button" data-action="edit-container" data-id="${escape(entry.id)}" aria-label="Edit ${escape(entry.title)}">${icon("more")}</button>
        </div>
      </div>
      ${isPlace && (entry.location || entry.notes || safeUrl(entry.url)) ? `<div class="place-details">
        ${entry.location ? `<p>${icon("pin")}${escape(entry.location)}</p>` : ""}
        ${entry.notes ? `<p>${escape(entry.notes)}</p>` : ""}
        ${external(entry.url, `Open ${entry.title} website`, true)}
      </div>` : ""}
      ${related.length ? `<ul class="item-list">${related.join("")}</ul>`
        : `<p class="empty compact">${isPlace ? "No items assigned here yet." : "This list is empty."}</p>`}
      ${isPlace ? "" : `<button type="button" class="inline-add" data-action="new-item">${icon("plus")}Add item</button>`}
    </section>`;
  }
  const loose = activeTab === "lists" ? unfiled() : [];
  view.innerHTML = content + (loose.length ? `<section class="unfiled" aria-labelledby="unfiled-title">
    <h2 id="unfiled-title">Unfiled</h2><p>Open an item to move it to a list.</p>
    <ul class="item-list">${loose.map((item) => itemRow(item)).join("")}</ul>
  </section>` : "");
}

function focusReference(control) {
  return {
    action: control.dataset.action,
    id: control.dataset.id,
    isItemMenu: control.classList.contains("item-menu"),
  };
}

function findControl(reference) {
  if (!reference) return null;
  return [...document.querySelectorAll(".shell button[data-action]:not([disabled])")].find((control) =>
    control.dataset.action === reference.action && control.dataset.id === reference.id
    && control.classList.contains("item-menu") === reference.isItemMenu
  );
}

function render() {
  const focused = document.activeElement;
  const focusKey = focused?.dataset.action && (tiles.contains(focused) || view.contains(focused))
    ? focusReference(focused) : null;
  const collection = selections();
  if (!collection.some((entry) => entry.id === selected[activeTab])) {
    selected[activeTab] = collection[0]?.id ?? "";
  }
  for (const tab of tabs) {
    if (tab.dataset.tab === activeTab) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  renderTiles(collection);
  renderView(current());
  findControl(focusKey)?.focus({preventScroll: true});
}

function select(id, focus = false) {
  if (selected[activeTab] !== id) {
    selected[activeTab] = id;
    render();
  }
  if (focus) {
    [...tiles.querySelectorAll(".tile")].find((button) => button.dataset.id === id)?.focus({preventScroll: true});
  }
}

function chooseTab(tab) {
  if (tab !== activeTab) tell("");
  activeTab = tab;
  render();
}

function showSheet(title, body, discussion = false) {
  editor.innerHTML = `<div class="sheet-header"><h2 id="editor-title">${escape(title)}</h2>
    <div class="sheet-actions">
      ${discussion ? `<button type="button" class="text-button" data-action="show-comments">${icon("comment")}Comments</button>` : ""}
      <button type="button" class="icon-button" data-action="close" aria-label="Close">${icon("close")}</button>
    </div></div>
    <p class="sheet-error" role="alert" hidden></p>${body}`;
  if (!editor.open) editor.showModal();
  editor.scrollTop = 0;
  editor.querySelector('[autofocus], .sheet-header [data-action="close"]')?.focus();
}

function openAdd() {
  const entry = current();
  const options = [
    [entry && activeTab !== "places", "new-item", "plus", "Add item"],
    [activeTab === "lists", "new-container", "list", "New list"],
    [activeTab === "wishlist", "new-container", "heart", "New wishlist"],
    [activeTab === "places", "new-container", "pin", "New place"],
  ];
  const valid = options.filter(([visible]) => visible);
  if (valid.length === 1) {
    openContainer();
    return;
  }
  model = {kind: "add"};
  showSheet("Add to Shopping", `<div class="add-options">
    ${valid.map(([, action, glyph, label]) => `<button type="button" data-action="${action}">${icon(glyph)}<span>${label}</span>${icon("right")}</button>`).join("")}
  </div>`);
}

function input(label, name, value, attrs = "") {
  return `<div class="field"><label for="field-${name}">${label}</label><input id="field-${name}" name="${name}" value="${escape(value)}" ${attrs}></div>`;
}

function textarea(label, name, value, attrs = "") {
  return `<div class="field"><label for="field-${name}">${label}</label><textarea id="field-${name}" name="${name}" ${attrs}>${escape(value)}</textarea></div>`;
}

function selectField(label, name, value, options, placeholder, attrs = "") {
  return `<div class="field"><label for="field-${name}">${label}</label><select id="field-${name}" name="${name}" ${attrs}>
    <option value="">${placeholder}</option>
    ${options.map((option) => `<option value="${escape(option.id)}"${option.id === value ? " selected" : ""}>${escape(option.title)}</option>`).join("")}
  </select></div>`;
}

function commentRows(item) {
  const comments = Array.isArray(item?.comments) ? item.comments : [];
  return comments.length ? comments.map((comment) => {
    const source = typeof comment.author === "object" ? comment.author?.name : comment.author;
    const actor = comment.authorRole ?? comment.actorType ?? comment.actor ?? source;
    const name = /^dot$/i.test(String(actor)) ? "Dot" : (/^(owner|guest|human)$/i.test(String(actor)) ? "Guest" : source || "Comment");
    return `<li><strong>${escape(name)}</strong><p>${escape(comment.text ?? comment.body)}</p></li>`;
  }).join("") : `<li class="no-comments">${icon("comment")}No comments yet.</li>`;
}

const editFeedback = `
  <div class="edit-feedback">
    <p class="edit-status" role="status"></p>
    <ul class="edit-conflicts" aria-label="Latest values" hidden></ul>
    <div class="edit-recovery">
      <button type="button" class="secondary" data-action="retry-edit" hidden>Retry</button>
      <button type="button" class="secondary" data-action="discard-edit" hidden>Discard draft</button>
      <button type="button" class="primary" data-action="keep-edit" hidden>Keep my changes</button>
    </div>
  </div>`;

function openItem(item) {
  const list = get(item?.listId, "list") ?? (!item && current()?.type === "list" ? current() : null);
  if (!list && !item) return;
  model = {kind: "item", record: item};
  const lists = sorted("list");
  const places = sorted("place");
  showSheet(item ? "Edit item" : "Add item", `
    <form data-form="${item ? "edit" : "add"}" class="editing-form">
      ${input("Item", "title", item?.title, 'required maxlength="100"')}
      <div class="field-pair">
        ${input("Quantity", "quantity", item?.quantity ?? 1, 'type="number" inputmode="decimal" min="0.001" max="9999" step="any" required')}
        ${input("Units", "unit", item?.unit, 'placeholder="e.g. bottles" maxlength="40"')}
      </div>
      ${selectField("Place", "placeId", item?.placeId, places, "No place")}
      ${selectField("List", "listId", list?.id, lists, "Choose a list", "required")}
      ${input("Product link", "url", item?.url, 'type="url" inputmode="url" placeholder="https://" maxlength="2000"')}
      ${textarea("Notes", "notes", item?.notes, 'rows="2" maxlength="1200"')}
      ${item ? editFeedback : '<button type="submit" class="primary wide">Add</button>'}
    </form>
    ${item ? `<section class="comments" aria-labelledby="comment-title">
      <h3 id="comment-title" tabindex="-1">Comments</h3>
      <ul id="comments-list" class="comment-list">${commentRows(item)}</ul>
      <form data-form="comment" class="comment-form">
        <label class="visually-hidden" for="comment-input">Write a comment</label>
        <input id="comment-input" name="comment" required maxlength="1200" placeholder="Write a comment">
        <button type="submit" class="primary">Post</button>
      </form>
    </section><button type="button" class="danger-link" data-action="remove" data-id="${escape(item.id)}">Delete item</button>` : ""}`, Boolean(item));
  if (item) startEditing(model);
}

function openContainer(record) {
  const isPlace = record ? record.type === "place" : activeTab === "places";
  const mode = record?.mode ?? (activeTab === "wishlist" ? "wish" : "trip");
  const type = isPlace ? "place" : "list";
  const name = isPlace ? "place" : mode === "wish" ? "wishlist" : "list";
  model = {kind: "container", record, type, mode};
  if (!record && !isPlace && mode === "trip") model.tripId = crypto.randomUUID();
  showSheet(`${record ? "Edit" : "New"} ${name}`, `
    <form data-form="${record ? "edit" : "add"}" class="editing-form">
      ${input("Name", "title", record?.title, 'required maxlength="100"')}
      ${isPlace ? `
        ${input("Location", "location", record?.location, 'maxlength="160"')}
        ${input("Website", "url", record?.url, 'type="url" inputmode="url" placeholder="https://" maxlength="2000"')}
        ${textarea("Notes", "notes", record?.notes, 'rows="2" maxlength="1200"')}` : ""}
      ${record ? editFeedback : '<button type="submit" class="primary wide">Add</button>'}
    </form>
    ${record ? `<button type="button" class="danger-link" data-action="remove" data-id="${escape(record.id)}">Delete ${name}</button>` : ""}`);
  if (record) startEditing(model);
}

function applyChange(next) {
  if (!Array.isArray(next)) return;
  records = next;
  if (!desk) return;
  render();
  if (model?.sync) model.sync.observe(get(model.record.id, model.record.type));
  const commentList = byId("comments-list");
  if (commentList && model?.record) {
    commentList.innerHTML = commentRows(get(model.record.id, "item"));
  }
}

function showError(error) {
  const text = error?.message || "Try again.";
  const alert = editor.open && editor.querySelector(".sheet-error");
  if (alert) {
    alert.textContent = text;
    alert.hidden = false;
    alert.scrollIntoView({block: "nearest"});
  } else {
    tell(text, true);
  }
}

async function change(operation, successMessage) {
  if (pending) return false;
  pending = true;
  const alert = editor.querySelector(".sheet-error");
  if (alert) alert.hidden = true;
  editor.setAttribute("aria-busy", "true");
  try {
    await operation();
    applyChange(desk.items);
    if (successMessage) tell(successMessage);
    return true;
  } catch (error) {
    applyChange(desk.items);
    showError(error);
    return false;
  } finally {
    pending = false;
    editor.removeAttribute("aria-busy");
  }
}

function readInput(form, name) {
  return String(new FormData(form).get(name) ?? "").trim();
}

function fieldValue(control) {
  const raw = control.value.trim();
  const invalid = (error) => ({value: raw, error});
  switch (control.name) {
    case "title":
      if (!raw) return invalid("Enter a name.");
      break;
    case "listId":
      if (!get(raw, "list")) return invalid("Choose an available list.");
      break;
    case "placeId":
      if (raw && !get(raw, "place")) return invalid("Choose an available place.");
      break;
    case "quantity": {
      const quantity = Number(raw);
      if (control.validity.badInput || !Number.isFinite(quantity) || quantity < 0.001 || quantity > 9999) {
        return invalid("Enter a quantity from 0.001 to 9999.");
      }
      return {value: quantity};
    }
    case "url": {
      const url = safeUrl(raw);
      if (raw && !url) return invalid("Enter an HTTPS web address without sign-in details.");
      return {value: url};
    }
  }
  return {value: raw};
}

function creationFields(form, snapshot) {
  const fields = {type: snapshot.type ?? "item"};
  for (const control of form.querySelectorAll("[name]")) {
    const {value, error} = fieldValue(control);
    if (error) throw new Error(error);
    fields[control.name] = value;
  }
  if (fields.type === "list") {
    fields.mode = snapshot.mode;
    if (snapshot.mode === "trip") fields.tripId = snapshot.tripId;
  }
  return fields;
}

function startEditing(snapshot) {
  snapshot.sync = createAutosync({
    desk,
    item: snapshot.record,
    onState: (state) => renderEdit(snapshot, state),
  });
}

function refreshOptions(control, value, options, placeholder) {
  const choices = [["", placeholder], ...options.map((record) => [record.id, record.title])];
  if (value && !options.some((record) => record.id === value)) {
    choices.push([value, control.name === "listId" ? "List unavailable" : "Place unavailable"]);
  }
  if (choices.length === control.options.length && choices.every(([id, label], i) =>
    id === control.options[i].value && label === control.options[i].textContent)) return;
  control.replaceChildren(...choices.map(([id, label]) => new Option(label, id)));
  control.value = value;
}

function renderEdit(snapshot, state) {
  if (model !== snapshot || !editor.open) return;
  const {status, item, authoritative, dirty, conflicts, error} = state;
  const form = editor.querySelector('[data-form="edit"]');
  const controls = [...form.querySelectorAll("[name]")];
  for (const control of controls) {
    const field = control.name;
    const hasDraft = dirty.includes(field);
    control.disabled = status === "deleted" || (field === "listId" && status === "saving" && hasDraft);
    const value = item?.[field] ?? (field === "quantity" ? 1 : "");
    if (field === "listId") refreshOptions(control, value, sorted("list"), "Choose a list");
    if (field === "placeId") refreshOptions(control, value, sorted("place"), "No place");
    if (hasDraft || snapshot.composing === control) continue;
    if (String(value) !== control.value && fieldValue(control).value !== value) control.value = value;
  }
  for (const control of editor.querySelectorAll('[data-form="comment"] button, [data-action="remove"]')) {
    control.disabled = status === "deleted";
  }
  const validation = status === "invalid"
    ? controls.filter((control) => dirty.includes(control.name)).map(fieldValue).find((field) => field.error)?.error
    : "";
  if (status !== snapshot.lastStatus) {
    snapshot.saved = status === "saved" && snapshot.lastStatus === "saving";
    snapshot.lastStatus = status;
  }
  const statusText = {
    saved: snapshot.saved ? "Saved." : "",
    pending: "Changes pending.",
    saving: "Saving…",
    invalid: snapshot.composing ? "Finish typing to sync." : validation || "Correct the draft before it can sync.",
    error: `Changes unconfirmed. ${error?.message || "Try again."}`,
    conflict: "These details changed elsewhere. Choose which version to keep.",
    deleted: "This record was deleted elsewhere.",
  };
  const notice = form.querySelector(".edit-status");
  notice.classList.toggle("error", ["invalid", "error", "conflict", "deleted"].includes(status));
  if (notice.textContent !== statusText[status]) notice.textContent = statusText[status];
  const latest = form.querySelector(".edit-conflicts");
  latest.hidden = status !== "conflict";
  if (!latest.hidden) {
    latest.replaceChildren(...conflicts.map((field) => {
      const line = document.createElement("li");
      const control = controls.find((control) => control.name === field);
      if (control) {
        const value = authoritative[field];
        const record = field === "listId" ? get(value, "list") : field === "placeId" ? get(value, "place") : null;
        line.textContent = `Latest ${control.labels[0].textContent.toLowerCase()}: ${record?.title ?? (value || "Empty")}`;
      } else {
        line.textContent = "The item’s check-off state changed.";
      }
      return line;
    }));
  }
  form.querySelector('[data-action="retry-edit"]').hidden = status !== "error";
  form.querySelector('[data-action="keep-edit"]').hidden = status !== "conflict";
  const discard = form.querySelector('[data-action="discard-edit"]');
  discard.hidden = !dirty.length || !["invalid", "error", "conflict", "deleted"].includes(status);
  discard.textContent = status === "conflict" ? "Use latest" : "Discard draft";

  if (status === "saved" && snapshot.moveTo && item.listId === snapshot.moveTo) {
    const destination = get(snapshot.moveTo, "list");
    snapshot.moveTo = undefined;
    if (destination && activeTab !== "places") {
      activeTab = destination.mode === "wish" ? "wishlist" : "lists";
      selected[activeTab] = destination.id;
      render();
    }
  }
}

function updateField(event) {
  const control = event.target;
  if (!model?.sync || control.form?.dataset.form !== "edit" || event.isComposing) return;
  model.composing = undefined;
  const {name} = control;
  const {value, error} = fieldValue(control);
  const {sync} = model;
  if (name !== "listId" || error) {
    sync.set(name, value, {valid: !error});
    return;
  }
  const item = sync.state.authoritative;
  const moved = value !== item.listId;
  model.moveTo = moved ? value : undefined;
  sync.setFields({
    listId: value,
    checkedTripId: moved ? "" : item.checkedTripId,
    acquired: moved ? false : item.acquired,
  });
}

async function closeEditor() {
  const snapshot = model;
  const sync = snapshot?.sync;
  if (sync && !(sync.state.status === "deleted" && !sync.state.dirty.length) && !await sync.flush()) {
    if (model === snapshot) editor.querySelector(".edit-feedback").scrollIntoView({block: "nearest"});
    return;
  }
  if (model === snapshot && editor.open) editor.close();
}

function confirmAction(action, id) {
  const record = records.find((candidate) => candidate.id === id);
  if (!record) return;
  if (action === "reset") {
    model = {kind: "confirm", action, record, tripId: crypto.randomUUID()};
    showSheet("Start a new trip?", `<p class="confirm-copy">This clears checkmarks in ${escape(record.title)}. Your items, places and comments stay.</p>
      <div class="confirm-actions">
        <button type="button" class="secondary" data-action="close">Cancel</button>
        <button type="button" class="primary" data-action="confirm">Start new trip</button>
      </div>`);
    return;
  }
  const related = record.type === "place" ? forPlace(id) : record.type === "list" ? forList(id) : [];
  if (related.length) {
    showError(new Error(record.type === "place" ? "Unassign its items before deleting this place." : "Move or delete its items before deleting this list."));
    return;
  }
  model = {kind: "confirm", action, record};
  showSheet(`Delete ${record.title}?`, `<div class="confirm-actions">
    <button type="button" class="secondary" data-action="close">Cancel</button>
    <button type="button" class="primary danger" data-action="confirm">Delete</button>
  </div>`);
}

async function confirm() {
  const snapshot = model;
  const {record, action, tripId} = snapshot;
  if (action === "remove" && ((record.type === "list" && forList(record.id).length) ||
    (record.type === "place" && forPlace(record.id).length))) {
    showError(new Error("This record now has assigned items. Move or unassign them first."));
    return;
  }
  const success = await change(() => action === "reset" ? desk.update(record.id, {tripId}, record.version)
    : desk.remove(record.id, record.version), action === "reset" ? "New trip started." : "Deleted.");
  if (success) editor.close();
}

async function checkItem(id) {
  const item = get(id, "item");
  const list = get(item?.listId, "list");
  if (!list) return;
  const done = checked(item, list);
  const patch = list.mode === "wish" ? {acquired: !done}
    : {checkedTripId: done ? "" : list.tripId};
  await change(() => desk.update(id, patch, item.version));
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button || !desk) return;
  const {action, id, tab} = button.dataset;
  if (pending && action !== "tab" && action !== "select") return;
  if (!editor.open && editorActions.has(action)) editorTrigger = focusReference(button);
  switch (action) {
    case "tab": chooseTab(tab); break;
    case "select": select(id, true); break;
    case "add": openAdd(); break;
    case "new-item": openItem(); break;
    case "new-container": openContainer(); break;
    case "edit-item": if (get(id, "item")) openItem(get(id, "item")); break;
    case "edit-container": if (current()?.id === id) openContainer(current()); break;
    case "show-comments": {
      const heading = byId("comment-title");
      heading.focus({preventScroll: true});
      heading.scrollIntoView({block: "start"});
      break;
    }
    case "check": await checkItem(id); break;
    case "reset": confirmAction(action, id); break;
    case "remove": {
      const snapshot = model;
      if (await snapshot.sync.flush() && model === snapshot) {
        confirmAction(action, id);
        if (model !== snapshot) snapshot.sync.close();
      }
      break;
    }
    case "confirm": await confirm(); break;
    case "retry-edit": await model.sync.retry(); break;
    case "keep-edit": await model.sync.resolve("keep"); break;
    case "discard-edit":
      model.moveTo = undefined;
      if (model.sync.state.status === "conflict") await model.sync.resolve("discard");
      else editor.close();
      break;
    case "close": await closeEditor(); break;
  }
});

editor.addEventListener("cancel", (event) => {
  if (pending || model?.sync) event.preventDefault();
  if (!pending && model?.sync) void closeEditor();
});

editor.addEventListener("close", () => {
  model?.sync?.close();
  model = null;
  const fallback = tiles.querySelector(".tile[aria-pressed='true']") ?? addButton;
  (findControl(editorTrigger) ?? fallback).focus({preventScroll: true});
  editorTrigger = undefined;
});

editor.addEventListener("input", updateField);
editor.addEventListener("compositionstart", (event) => {
  const control = event.target;
  if (!model?.sync || control.form?.dataset.form !== "edit") return;
  model.composing = control;
  model.sync.set(control.name, control.value, {valid: false});
});
editor.addEventListener("compositionend", updateField);

editor.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (pending || !model || event.target.dataset.form === "edit") return;
  const form = event.target;
  const snapshot = model;
  const record = snapshot.record;
  if (form.dataset.form === "comment") {
    const comment = readInput(form, "comment");
    if (!comment) { showError(new Error("Enter a comment.")); return; }
    if (await change(() => desk.comment(record.id, comment), "Comment posted.")) form.reset();
    return;
  }
  try {
    const fields = creationFields(form, snapshot);
    let created;
    const success = await change(async () => { created = await desk.create(fields); }, "Added.");
    if (success) {
      if (snapshot.kind === "container" && created?.id) select(created.id);
      if (snapshot.kind === "item" && activeTab !== "places") {
        const destination = get(fields.listId, "list");
        if (destination) {
          activeTab = destination.mode === "wish" ? "wishlist" : "lists";
          selected[activeTab] = destination.id;
          render();
        }
      }
      editor.close();
    }
  } catch (error) {
    showError(error);
  }
});

for (const element of document.querySelectorAll("[data-icon]")) element.innerHTML = icon(element.dataset.icon);

async function open() {
  try {
    desk = await openDesk({kind: "shopping", seeds, onChange: applyChange});
    if (!desk) return;
    loadState.hidden = true;
    byId("shopping-workspace").hidden = false;
    for (const button of [...tabs, addButton]) button.disabled = false;
    applyChange(desk.items);
  } catch (error) {
    loadState.textContent = error?.message || "Unable to open Shopping.";
  }
}

open();
