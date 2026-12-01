
const COLLECTIONS = [
  { id: "biblioteca", name: "Biblioteca" },
  { id: "musica", name: "Archivo musical" },
  { id: "pinacoteca", name: "Pinacoteca" },
  { id: "filosofia", name: "Filosofía" },
  { id: "cuaderno", name: "Cuaderno intelectual" },
  { id: "atlas", name: "Atlas histórico" },
  { id: "linguistica", name: "Gabinete lingüístico" },
  { id: "documentos", name: "Archivo documental" },
  { id: "conexiones", name: "Conexiones" }
];

const VAULT_KEY = "wendy_encrypted_archive_v1";
const ITERATIONS = 310000;

let records = [];
let currentCollection = null;
let currentFilter = "all";
let encryptionKey = null;

const $ = (selector) => document.querySelector(selector);

const authScreen = $("#authScreen");
const appScreen = $("#appScreen");
const pinForm = $("#pinForm");
const pinInput = $("#pinInput");
const pinButton = $("#pinButton");
const authTitle = $("#authTitle");
const authMessage = $("#authMessage");
const authError = $("#authError");

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function bytesToBase64(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0));
}

async function deriveKey(pin, salt) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: ITERATIONS,
      hash: "SHA-256"
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptRecords() {
  if (!encryptionKey) return;

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(records));

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    encryptionKey,
    data
  );

  const existing = JSON.parse(localStorage.getItem(VAULT_KEY));

  localStorage.setItem(VAULT_KEY, JSON.stringify({
    salt: existing.salt,
    iv: bytesToBase64(iv),
    data: bytesToBase64(encrypted)
  }));
}

async function setupVault(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  encryptionKey = await deriveKey(pin, salt);
  records = [];

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(records));

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    encryptionKey,
    data
  );

  localStorage.setItem(VAULT_KEY, JSON.stringify({
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(encrypted)
  }));
}

async function unlockVault(pin) {
  const vault = JSON.parse(localStorage.getItem(VAULT_KEY));
  const salt = base64ToBytes(vault.salt);
  const iv = base64ToBytes(vault.iv);
  const encrypted = base64ToBytes(vault.data);

  const key = await deriveKey(pin, salt);

  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    encrypted
  );

  encryptionKey = key;
  records = JSON.parse(new TextDecoder().decode(decrypted));
}

function showAuth() {
  appScreen.hidden = true;
  authScreen.hidden = false;
  pinInput.value = "";
  pinInput.focus();
}

function showApp() {
  authScreen.hidden = true;
  appScreen.hidden = false;
  currentCollection = null;
  renderHome();
}

function lockApp() {
  encryptionKey = null;
  records = [];
  currentCollection = null;
  showAuth();
  configureAuth();
}

function configureAuth() {
  const exists = Boolean(localStorage.getItem(VAULT_KEY));

  authTitle.textContent = exists ? "Acceso privado" : "Crear acceso";
  authMessage.textContent = exists
    ? "Introduce tu PIN de seis dígitos."
    : "Crea un PIN de seis dígitos para proteger tu archivo.";

  pinButton.textContent = exists ? "ENTRAR" : "CREAR PIN";
}

function renderHome() {
  currentCollection = null;

  $("#workspace").innerHTML = "";
  $("#collections").hidden = false;

  $("#totalRecords").textContent =
    records.filter(record => !record.deleted).length;

  $("#collections").innerHTML = COLLECTIONS.map((collection, index) => {
    const count = records.filter(record =>
      record.collection === collection.id && !record.deleted
    ).length;

    return `
      <article class="collection-card" data-collection="${collection.id}">
        <div class="collection-number">${String(index + 1).padStart(2, "0")}</div>
        <div class="collection-name">${collection.name}</div>
        <div class="record-count">${count} registros</div>
      </article>
    `;
  }).join("");

  document.querySelectorAll(".collection-card").forEach(card => {
    card.addEventListener("click", () => openCollection(card.dataset.collection));
  });
}

function openCollection(id) {
  currentCollection = id;
  currentFilter = "all";

  const collection = COLLECTIONS.find(item => item.id === id);
  if (!collection) return;

  $("#collections").hidden = true;

  $("#workspace").innerHTML = `
    <section class="collection-view">
      <button class="back-button" id="backHome">← VOLVER A COLECCIONES</button>
      <h2 class="collection-title">${collection.name}</h2>

      <div class="toolbar">
        <input id="searchRecords" type="search" placeholder="Buscar en esta colección">
        <select id="recordFilter">
          <option value="all">Todos</option>
          <option value="favorites">Favoritos</option>
          <option value="trash">Papelera</option>
        </select>
        <button class="small-button" id="addRecord">+ NUEVO REGISTRO</button>
      </div>

      <div class="record-list" id="recordList"></div>
    </section>
  `;

  $("#backHome").addEventListener("click", renderHome);
  $("#addRecord").addEventListener("click", () => openEditor());
  $("#searchRecords").addEventListener("input", renderRecords);
  $("#recordFilter").addEventListener("change", event => {
    currentFilter = event.target.value;
    renderRecords();
  });

  renderRecords();
}

function getVisibleRecords() {
  let visible = records.filter(record =>
    record.collection === currentCollection
  );

  if (currentFilter === "all") {
    visible = visible.filter(record => !record.deleted);
  } else if (currentFilter === "favorites") {
    visible = visible.filter(record => record.favorite && !record.deleted);
  } else if (currentFilter === "trash") {
    visible = visible.filter(record => record.deleted);
  }

  const search = ($("#searchRecords")?.value || "").toLowerCase().trim();

  if (search) {
    visible = visible.filter(record =>
      [record.title, record.author, record.year, record.notes]
        .join(" ")
        .toLowerCase()
        .includes(search)
    );
  }

  return visible;
}

function renderRecords() {
  const list = $("#recordList");
  if (!list) return;

  const visible = getVisibleRecords();

  if (!visible.length) {
    list.innerHTML = `<p>No hay registros en esta sección.</p>`;
    return;
  }

  list.innerHTML = visible.map(record => `
    <article class="record-card">
      <h3>${escapeHTML(record.title)}</h3>
      ${record.author ? `<p>${escapeHTML(record.author)}</p>` : ""}
      ${record.year ? `<p>${escapeHTML(record.year)}</p>` : ""}
      ${record.notes ? `<p>${escapeHTML(record.notes)}</p>` : ""}
      <div class="record-actions">
        ${!record.deleted ? `
          <button data-action="favorite" data-id="${record.id}">
            ${record.favorite ? "★ FAVORITO" : "☆ FAVORITO"}
          </button>
          <button data-action="edit" data-id="${record.id}">EDITAR</button>
          <button data-action="trash" data-id="${record.id}">PAPELERA</button>
        ` : `
          <button data-action="restore" data-id="${record.id}">RESTAURAR</button>
          <button data-action="delete" data-id="${record.id}">ELIMINAR</button>
        `}
      </div>
    </article>
  `).join("");

  list.querySelectorAll("button[data-action]").forEach(button => {
    button.addEventListener("click", () => {
      const id = button.dataset.id;
      const action = button.dataset.action;

      if (action === "favorite") toggleFavorite(id);
      if (action === "edit") openEditor(id);
      if (action === "trash") moveToTrash(id);
      if (action === "restore") restoreRecord(id);
      if (action === "delete") deleteRecord(id);
    });
  });
}

function openEditor(id = null) {
  const record = id ? records.find(item => item.id === id) : null;

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "editorOverlay";

  overlay.innerHTML = `
    <form class="modal" id="recordForm">
      <h2>${record ? "Editar registro" : "Nuevo registro"}</h2>

      <div class="editor-field">
        <label for="recordTitle">TÍTULO</label>
        <input id="recordTitle" required maxlength="160"
          value="${escapeHTML(record?.title || "")}">
      </div>

      <div class="editor-field">
        <label for="recordAuthor">AUTOR / REFERENCIA</label>
        <input id="recordAuthor" maxlength="160"
          value="${escapeHTML(record?.author || "")}">
      </div>

      <div class="editor-field">
        <label for="recordYear">AÑO / FECHA</label>
        <input id="recordYear" maxlength="40"
          value="${escapeHTML(record?.year || "")}">
      </div>

      <div class="editor-field">
        <label for="recordNotes">NOTAS</label>
        <textarea id="recordNotes">${escapeHTML(record?.notes || "")}</textarea>
      </div>

      <div class="modal-actions">
        <button type="button" class="small-button" id="cancelEditor">CANCELAR</button>
        <button type="submit" class="primary-button">GUARDAR</button>
      </div>
    </form>
  `;

  document.body.appendChild(overlay);

  $("#cancelEditor").addEventListener("click", closeEditor);

  overlay.addEventListener("click", event => {
    if (event.target === overlay) closeEditor();
  });

  $("#recordForm").addEventListener("submit", async event => {
    event.preventDefault();

    const data = {
      title: $("#recordTitle").value.trim(),
      author: $("#recordAuthor").value.trim(),
      year: $("#recordYear").value.trim(),
      notes: $("#recordNotes").value.trim()
    };

    if (!data.title) return;

    if (record) {
      Object.assign(record, data);
    } else {
      records.push({
        id: crypto.randomUUID(),
        collection: currentCollection,
        ...data,
        favorite: false,
        deleted: false,
        createdAt: new Date().toISOString()
      });
    }

    await encryptRecords();
    closeEditor();
    renderRecords();
    renderCollectionCounts();
  });
}

function closeEditor() {
  $("#editorOverlay")?.remove();
}

async function toggleFavorite(id) {
  const record = records.find(item => item.id === id);
  if (!record) return;

  record.favorite = !record.favorite;
  await encryptRecords();
  renderRecords();
}

async function moveToTrash(id) {
  const record = records.find(item => item.id === id);
  if (!record) return;

  record.deleted = true;
  await encryptRecords();
  renderRecords();
  renderCollectionCounts();
}

async function restoreRecord(id) {
  const record = records.find(item => item.id === id);
  if (!record) return;

  record.deleted = false;
  await encryptRecords();
  renderRecords();
  renderCollectionCounts();
}

async function deleteRecord(id) {
  if (!confirm("¿Eliminar definitivamente este registro?")) return;

  records = records.filter(item => item.id !== id);
  await encryptRecords();
  renderRecords();
  renderCollectionCounts();
}

function renderCollectionCounts() {
  if (currentCollection) {
    const count = records.filter(record =>
      record.collection === currentCollection && !record.deleted
    ).length;

    const heading = $("#workspace .collection-title");
    if (heading) heading.dataset.count = count;
  }

  $("#totalRecords").textContent =
    records.filter(record => !record.deleted).length;
}

pinForm.addEventListener("submit", async event => {
  event.preventDefault();
  authError.textContent = "";

  const pin = pinInput.value.trim();

  if (!/^\d{6}$/.test(pin)) {
    authError.textContent = "El PIN debe tener exactamente seis dígitos.";
    return;
  }

  if (!crypto?.subtle) {
    authError.textContent =
      "El navegador necesita abrir WENDY desde una dirección local segura. Lo configuraremos en el siguiente paso.";
    return;
  }

  pinButton.disabled = true;

  try {
    if (localStorage.getItem(VAULT_KEY)) {
      await unlockVault(pin);
    } else {
      await setupVault(pin);
    }

    showApp();
  } catch (error) {
    authError.textContent =
      "PIN incorrecto o archivo no disponible. Inténtalo de nuevo.";
    pinInput.value = "";
    pinInput.focus();
  } finally {
    pinButton.disabled = false;
  }
});

$("#lockButton")?.addEventListener("click", lockApp);
$("#settingsButton")?.addEventListener("click", lockApp);

configureAuth();
showAuth();
