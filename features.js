// Features layered on the core in app.js: vehicle card and health, due-date
// predictions, files, trips, documents, charts, guides, resale report, settings.

/* ---------- Files (receipts, documents, photos) in IndexedDB ---------- */

const FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
const MAX_PDF_BYTES = 10 * 1024 * 1024;
let fileDbPromise = null;

function fileDb() {
  fileDbPromise ||= new Promise((resolve, reject) => {
    const request = indexedDB.open("wahane-files", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { fileDbPromise = null; reject(request.error); };
  });
  return fileDbPromise;
}

async function fileStore(mode, run) {
  const db = await fileDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("files", mode);
    const request = run(transaction.objectStore("files"));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

const getFile = (fileId) => fileStore("readonly", (store) => store.get(fileId));
const putFile = (fileId, blob) => fileStore("readwrite", (store) => store.put(blob, fileId));

function referencedFileIds() {
  return new Set([
    ...state.vehicles.map((item) => item.photoId),
    ...[...state.maintenanceRecords, ...state.expenses, ...state.documents].map((item) => item.attachmentId)
  ].filter(Boolean));
}

// Deleted items keep their file until the next launch so Undo can restore it.
async function removeUnusedFiles() {
  if (stateLoadFailed) return;
  const used = referencedFileIds();
  const keys = await fileStore("readonly", (store) => store.getAllKeys());
  for (const key of keys) {
    if (!used.has(key)) await fileStore("readwrite", (store) => store.delete(key));
  }
}

async function shrinkImage(file, maxSide = 1600) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode"))), "image/jpeg", 0.82));
}

async function prepareFile(file) {
  if (file.type === "application/pdf") {
    if (file.size > MAX_PDF_BYTES) throw new Error("That PDF is over 10 MB. Try a smaller one.");
    return file.slice(0, file.size, file.type);
  }
  try {
    return await shrinkImage(file);
  } catch {
    throw new Error("Couldn't read that file. Use a photo or a PDF.");
  }
}

const fileUrls = new Map();

async function fileUrl(fileId) {
  if (fileUrls.has(fileId)) return fileUrls.get(fileId);
  const blob = await getFile(fileId);
  if (!blob || !FILE_TYPES.includes(blob.type)) return null;
  const entry = { url: URL.createObjectURL(blob), type: blob.type };
  fileUrls.set(fileId, entry);
  return entry;
}

function hydrateFiles(root) {
  root.querySelectorAll("img[data-file-src]").forEach(async (image) => {
    const entry = await fileUrl(image.dataset.fileSrc).catch(() => null);
    if (entry) image.src = entry.url;
    else image.remove();
  });
}

async function viewFile(fileId) {
  const entry = await fileUrl(fileId).catch(() => null);
  if (!entry) {
    showToast("That file isn't on this device.");
    return;
  }
  const isPdf = entry.type === "application/pdf";
  openPanel(isPdf ? "PDF" : "Photo", `
    ${isPdf ? `<p class="hint">Open the PDF to read it.</p>` : `<img class="full-photo" src="${entry.url}" alt="Attached photo">`}
    <a class="primary-button block-link" href="${entry.url}" ${isPdf ? `target="_blank" rel="noopener"` : `download="wahane-photo.jpg"`}>${isPdf ? "Open PDF" : "Save photo"}</a>`);
}

function openPanel(title, html) {
  openModal("quickAddModal", title);
  els.modalContent.innerHTML = html;
}

async function exportFiles() {
  const files = {};
  for (const fileId of referencedFileIds()) {
    const blob = await getFile(fileId).catch(() => null);
    if (!blob) continue;
    files[fileId] = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  return files;
}

async function importFiles(files) {
  if (!files || typeof files !== "object") return;
  for (const [fileId, dataUrl] of Object.entries(files)) {
    const match = /^data:([\w/+.-]+);base64,(.*)$/s.exec(String(dataUrl));
    if (!match || !FILE_TYPES.includes(match[1])) continue;
    const bytes = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
    await putFile(fileId, new Blob([bytes], { type: match[1] }));
    fileUrls.delete(fileId);
  }
}

/* ---------- What needs attention ---------- */

function documentStatus(entry) {
  const days = daysUntil(entry.expiryDate);
  if (days === null) return "healthy";
  if (days < 0) return "overdue";
  return days <= num(entry.leadTime) ? "due-soon" : "healthy";
}

function relativeDays(days) {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  const count = Math.abs(days);
  const text = count >= 60 ? `${Math.round(count / 30.44)} months` : `${count} ${count === 1 ? "day" : "days"}`;
  return days < 0 ? `${text} ago` : `in ${text}`;
}

function dueText(reminder) {
  const parts = [];
  const days = daysUntil(reminder.dueDate);
  if (days !== null) parts.push(days < 0 ? `Was due ${relativeDays(days)}` : `Due ${relativeDays(days)}`);
  const vehicle = getVehicle(reminder.vehicleId);
  if (num(reminder.dueMileage) && vehicle) {
    const gap = num(reminder.dueMileage) - num(vehicle.currentOdometer);
    const predicted = predictedDate(reminder);
    if (gap <= 0) parts.push(gap === 0 ? "Due now by distance" : `${distanceText(-gap)} over`);
    else parts.push(`${distanceText(gap)} to go${predicted ? `, about ${formatDate(predicted)} at your pace` : ""}`);
  }
  return parts.join(". ") || "No due date set";
}

// Reminders and expiring documents in one list, most urgent first.
function attentionItems(vehicleId = null) {
  const order = { overdue: 0, "due-soon": 1, healthy: 2 };
  const mine = (item) => (vehicleId ? item.vehicleId === vehicleId : getVehicle(item.vehicleId));
  return [
    ...state.reminders.filter(mine).map((item) => ({ kind: "reminder", id: item.id, vehicleId: item.vehicleId, title: item.title, status: computeReminderStatus(item), text: dueText(item), date: item.dueDate || predictedDate(item) || "9999" })),
    ...state.documents.filter((item) => item.expiryDate && mine(item)).map((item) => {
      const days = daysUntil(item.expiryDate);
      return { kind: "document", id: item.id, vehicleId: item.vehicleId, title: item.docType, status: documentStatus(item), text: `${days < 0 ? "Expired" : "Expires"} ${relativeDays(days)}`, date: item.expiryDate };
    })
  ].sort((a, b) => order[a.status] - order[b.status] || (a.date < b.date ? -1 : 1));
}

function attentionCard(item) {
  const vehicle = getVehicle(item.vehicleId);
  return `
    <article class="list-card">
      <div class="detail-row"><strong>${esc(item.title)}</strong>${statusPill(item.status, item.kind === "document" ? { overdue: "Expired", "due-soon": "Renew soon" } : {})}</div>
      <p>${item.text}</p>
      <div class="detail-row">
        <span class="hint">${state.vehicles.length > 1 && vehicle ? esc(vehicleName(vehicle)) : ""}</span>
        ${item.kind === "reminder"
          ? `<span><button class="text-button" type="button" data-complete-reminder="${esc(item.id)}">Mark done</button><button class="text-button" type="button" data-log-reminder="${esc(item.id)}">Log service</button></span>`
          : `<button class="text-button" type="button" data-edit-type="document" data-edit-id="${esc(item.id)}">Update expiry</button>`}
      </div>
    </article>`;
}

function updateAppBadge() {
  if (!navigator.setAppBadge) return;
  const overdue = attentionItems().filter((item) => item.status === "overdue").length;
  (overdue ? navigator.setAppBadge(overdue) : navigator.clearAppBadge()).catch(() => {});
}

/* ---------- Vehicle card ---------- */

// Reflects upkeep only. Every deduction is listed so the number is explainable.
function healthScore(vehicle) {
  const records = state.maintenanceRecords.filter((record) => record.vehicleId === vehicle.id);
  const items = attentionItems(vehicle.id);
  if (!records.length && !items.length) return null;

  const reasons = [];
  let score = 100;
  const deduct = (points, text) => { score -= points; reasons.push({ points, text }); };
  const count = (kind, status) => items.filter((item) => item.kind === kind && item.status === status).length;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  const overdue = count("reminder", "overdue");
  const soon = count("reminder", "due-soon");
  const expired = count("document", "overdue");
  if (overdue) deduct(Math.min(60, overdue * 20), `${plural(overdue, "service reminder")} overdue`);
  if (soon) deduct(Math.min(15, soon * 5), `${plural(soon, "service reminder")} due soon`);
  if (expired) deduct(Math.min(20, expired * 10), `${plural(expired, "document")} expired`);
  const latest = records.map((record) => record.performedAt).sort().pop();
  if (!latest) deduct(10, "No services logged yet");
  else if (latest < addDays(TODAY, -365)) deduct(15, "No service logged in the last 12 months");
  return { score: Math.max(0, score), reasons };
}

function healthLabel(score) {
  return score >= 80 ? "Good" : score >= 50 ? "Needs care" : "Poor";
}

function spendSince(vehicleId, start) {
  return [
    ...state.fuelLogs.filter((item) => item.vehicleId === vehicleId && item.date >= start),
    ...state.maintenanceRecords.filter((item) => item.vehicleId === vehicleId && item.performedAt >= start),
    ...state.expenses.filter((item) => item.vehicleId === vehicleId && item.date >= start)
  ].reduce((total, item) => total + num(item.totalCost), 0);
}

function renderVehicleHero() {
  const root = document.getElementById("vehicleHero");
  const vehicle = activeVehicle();
  document.getElementById("dashboardGrid").hidden = !vehicle;
  if (!vehicle) {
    root.innerHTML = `
      <section class="hero surface welcome">
        <h2>When was your last oil change?</h2>
        <p>Add your vehicle and Wahane will keep track of services, fuel, costs and renewals, and tell you what's due before it's late.</p>
        <button class="primary-button" type="button" data-open-modal="vehicleModal">Add my vehicle</button>
        <div class="welcome-alt">
          <button class="ghost-button" type="button" data-action="load-demo">Look around with sample data</button>
          <button class="ghost-button" type="button" data-action="import">Restore a backup</button>
        </div>
        <p class="hint">Free, works offline, and your data stays on this device.</p>
      </section>`;
    return;
  }

  const health = healthScore(vehicle);
  const stats = computeStats(vehicle.id, "all");
  const next = attentionItems(vehicle.id)[0];
  const tone = !health ? "none" : health.score >= 80 ? "good" : health.score >= 50 ? "warn" : "bad";
  root.innerHTML = `
    <section class="hero surface">
      ${vehicle.photoId ? `<img class="hero-photo" data-file-src="${esc(vehicle.photoId)}" alt="${esc(vehicleName(vehicle))}">` : ""}
      <div class="hero-top">
        <div>
          <h2>${esc(vehicleName(vehicle))}</h2>
          <p>${[vehicle.nickname ? esc(vehicleModel(vehicle)) : esc(vehicle.year || ""), esc(vehicle.plate)].filter(Boolean).join(", ")}</p>
        </div>
        <button class="health-ring" data-tone="${tone}" style="--score:${health ? health.score : 0}" type="button" data-action="health" aria-label="${health ? `Health ${health.score} out of 100, ${healthLabel(health.score)}. Show details` : "No health score yet. Show details"}">
          <span><strong>${health ? health.score : "-"}</strong><small>Health</small></span>
        </button>
      </div>
      <button class="odometer-button" type="button" data-open-modal="odometerModal">
        <span><strong>${distanceText(vehicle.currentOdometer)}</strong><small>Tap to update</small></span>${icon("edit")}
      </button>
      <div class="hero-data-strip">
        <button class="mini-stat" type="button" data-nav="stats"><strong>${currency(spendSince(vehicle.id, addDays(TODAY, -30)))}</strong><span>Last 30 days</span></button>
        <button class="mini-stat" type="button" data-nav="fuel"><strong>${stats.avgEff ? `${stats.avgEff.toFixed(1)} ${state.user.unitDistance}/L` : "-"}</strong><span>Fuel economy</span></button>
      </div>
      <button class="next-up" type="button" data-nav="${next?.kind === "document" ? "documents" : "reminders"}">
        ${icon(next ? "event_upcoming" : "notifications")}
        <span>${next ? `<strong>Next: ${esc(next.title)}</strong><small>${next.text}</small>` : `<strong>Nothing scheduled</strong><small>Set a reminder for the next service</small>`}</span>
        ${icon("chevron_right")}
      </button>
    </section>`;
}

function showHealth() {
  const vehicle = activeVehicle();
  const health = healthScore(vehicle);
  openPanel("Health score", !health
    ? `<p>Log a service or add a reminder and ${esc(vehicleName(vehicle))} will get a score.</p>`
    : `<p><strong class="big-number">${health.score}</strong> out of 100, ${healthLabel(health.score).toLowerCase()}</p>
       ${health.reasons.length ? health.reasons.map((reason) => statRow(reason.text, `-${reason.points}`)).join("") : "<p>Services and documents are all up to date.</p>"}
       <p class="hint">This only reflects what you've logged here. It isn't a mechanical inspection.</p>`);
}

/* ---------- Odometer and first setup ---------- */

function recordOdometer(vehicleId, odometer) {
  if (!num(odometer)) return;
  // Keep one reading a day; the latest wins.
  state.odometerReadings = state.odometerReadings.filter((entry) => !(entry.vehicleId === vehicleId && entry.date === TODAY));
  state.odometerReadings.push({ vehicleId, date: TODAY, odometer: num(odometer) });
}

function addFirstOilChange(vehicle, date, odometer) {
  if (!date && !num(odometer)) return;
  const { days, mileage } = vehicle.defaultServiceIntervals;
  if (date) {
    state.maintenanceRecords.unshift({ id: id("maint"), vehicleId: vehicle.id, serviceType: "Oil change", category: "Service", performedAt: date, odometer: num(odometer) || "", totalCost: "", notes: "", serviceCenterId: "", nextDueDate: "", nextDueMileage: "", attachmentId: "" });
  }
  const dueDate = date && days ? addDays(date, days) : "";
  const dueMileage = num(odometer) && mileage ? num(odometer) + mileage : "";
  if (!dueDate && !dueMileage) return;
  state.reminders.unshift({ id: id("rem"), vehicleId: vehicle.id, title: "Oil change", relatedServiceType: "Oil change", dueDate, dueMileage, status: "healthy", leadTime: 14, snoozedUntil: "", recurring: true, intervalDays: days, intervalMileage: mileage, lastDoneDate: date || "", lastDoneMileage: num(odometer) || "" });
}

/* ---------- Form helpers ---------- */

const SERVICE_PRESETS = ["Oil change", "Full service", "Brake pads", "Tyre rotation", "Air filter", "Battery", "Wheel alignment", "Coolant"];

function enhanceModal() {
  const form = els.modalContent.querySelector("form");
  els.modalContent.querySelectorAll("[data-unit]").forEach((element) => { element.textContent = state.user.unitDistance; });
  if (!form) return;
  const field = (name) => form.elements.namedItem(name);
  const context = modalContext;
  const isEdit = context?.mode === "edit";

  form.querySelectorAll("[data-attach]").forEach((box) => bindAttachment(box, form));

  // Odometer hint: show the last reading, and warn about a likely typo.
  const odometerHint = form.querySelector("[data-odometer-hint]");
  if (odometerHint && field("odometer")) {
    const refresh = () => {
      const last = num(getVehicle(field("vehicleId").value)?.currentOdometer);
      const value = num(field("odometer").value);
      const isLatest = !field("date") || field("date").value === TODAY;
      odometerHint.textContent = !isEdit && value && value < last && isLatest
        ? `Lower than the last reading (${distanceText(last)}). Check for a typo.`
        : `Last reading: ${distanceText(last)}`;
    };
    form.addEventListener("input", refresh);
    refresh();
  }

  if (form.id === "odometerForm") {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const vehicle = getVehicle(field("vehicleId").value);
      const value = num(field("odometer").value);
      if (value < num(vehicle.currentOdometer) && !window.confirm(`${distanceText(value)} is lower than the last reading of ${distanceText(vehicle.currentOdometer)}. Save it anyway?`)) return;
      vehicle.currentOdometer = value;
      recordOdometer(vehicle.id, value);
      finishForm("Odometer updated.");
    });
  }

  if (form.id === "fuelForm") {
    const priceHint = form.querySelector("[data-price-hint]");
    const stations = [...new Set(state.fuelLogs.map((log) => log.station).filter(Boolean))];
    form.querySelector("#stationList").innerHTML = stations.map((station) => `<option value="${esc(station)}">`).join("");
    const refresh = () => {
      const quantity = num(field("quantity").value);
      const cost = num(field("totalCost").value);
      priceHint.textContent = quantity && cost ? `${currency(cost / quantity)} per litre` : "";
    };
    form.addEventListener("input", refresh);
    refresh();
  }

  if (form.id === "maintenanceForm") bindServiceForm(form, field, isEdit);

  if (form.id === "reminderForm") {
    const validate = () => {
      const due = field("dueDate").value || num(field("dueMileage").value);
      const interval = num(field("intervalDays").value) || num(field("intervalMileage").value);
      field("dueDate").setCustomValidity(due ? "" : "Set a due date or a due odometer reading.");
      field("intervalDays").setCustomValidity(field("recurring").checked && !interval ? "Say how often it repeats, in days or distance." : "");
      [field("intervalDays"), field("intervalMileage")].forEach((input) => { input.closest("label").hidden = !field("recurring").checked; });
    };
    form.addEventListener("input", validate);
    validate();
  }

  if (form.id === "tripForm") {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const existing = isEdit ? state.trips.find((trip) => trip.id === context.itemId) : null;
      const trip = {
        source: "manual",
        ...existing,
        ...context?.trip,
        id: existing?.id || id("trip"),
        vehicleId: field("vehicleId").value,
        date: field("date").value,
        distance: num(field("distance").value),
        purpose: field("purpose").value,
        notes: field("notes").value
      };
      if (existing) state.trips = replaceById(state.trips, trip);
      else state.trips.unshift(trip);
      if (field("addToOdometer")?.checked) {
        const vehicle = getVehicle(trip.vehicleId);
        vehicle.currentOdometer = Math.round((num(vehicle.currentOdometer) + trip.distance) * 10) / 10;
        recordOdometer(vehicle.id, vehicle.currentOdometer);
      }
      if (context?.trip) clearActiveTrip();
      finishForm("Trip saved.");
    });
  }

  if (form.id === "documentForm") {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const existing = isEdit ? state.documents.find((entry) => entry.id === context.itemId) : null;
      const entry = { ...existing, ...Object.fromEntries(new FormData(form)), id: existing?.id || id("doc") };
      entry.leadTime = num(entry.leadTime);
      if (existing) state.documents = replaceById(state.documents, entry);
      else state.documents.unshift(entry);
      finishForm("Document saved.");
    });
  }
}

function finishForm(message) {
  saveState();
  render();
  closeModal();
  showToast(message);
}

function bindServiceForm(form, field, isEdit) {
  const presets = form.querySelector("[data-service-presets]");
  if (presets) {
    presets.innerHTML = SERVICE_PRESETS.map((name) => `<button class="chip" type="button" data-preset="${name}">${name}</button>`).join("");
    presets.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-preset]");
      if (!chip) return;
      field("serviceType").value = chip.dataset.preset;
      form.dispatchEvent(new Event("input"));
    });
  }
  if (isEdit) return;

  // Suggest the next due date for oil changes from the vehicle's own interval,
  // until the user types their own.
  const hint = form.querySelector("[data-next-hint]");
  const touched = new Set();
  let suggested = false;
  const refresh = (event) => {
    if (["nextDueDate", "nextDueMileage"].includes(event?.target?.name)) touched.add(event.target.name);
    const type = field("serviceType").value.trim().toLowerCase();
    presets.querySelectorAll("[data-preset]").forEach((chip) => chip.classList.toggle("active", chip.dataset.preset.toLowerCase() === type));
    const vehicle = getVehicle(field("vehicleId").value);
    field("odometer").placeholder = `Last: ${num(vehicle?.currentOdometer)}`;
    const usesInterval = ["oil change", "full service"].includes(type);
    const intervals = vehicle?.defaultServiceIntervals || {};
    const date = field("performedAt").value;
    const base = num(field("odometer").value) || (date === TODAY ? num(vehicle?.currentOdometer) : 0);
    if (usesInterval || suggested) {
      if (!touched.has("nextDueDate")) field("nextDueDate").value = usesInterval && date && num(intervals.days) ? addDays(date, num(intervals.days)) : "";
      if (!touched.has("nextDueMileage")) field("nextDueMileage").value = usesInterval && base && num(intervals.mileage) ? base + num(intervals.mileage) : "";
    }
    suggested = usesInterval;
    hint.hidden = !usesInterval;
    hint.textContent = "Next due is filled in from this vehicle's service interval. Change it if your manual says otherwise.";
  };
  form.addEventListener("input", refresh);
  refresh();
}

function bindAttachment(box, form) {
  const hidden = box.querySelector('input[type="hidden"]');
  const input = box.querySelector("[data-attach-input]");
  const status = box.querySelector(".attach-status");
  const remove = box.querySelector("[data-attach-remove]");
  const submit = form.querySelector('button[type="submit"]');
  const refresh = () => {
    status.textContent = hidden.value ? "Attached" : "";
    remove.hidden = !hidden.value;
  };
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    submit.disabled = true;
    status.textContent = "Saving file...";
    try {
      const blob = await prepareFile(file);
      const fileId = id("file");
      await putFile(fileId, blob);
      hidden.value = fileId;
      refresh();
    } catch (error) {
      status.textContent = error?.message || "Couldn't save that file.";
    } finally {
      submit.disabled = false;
      input.value = "";
    }
  });
  remove.addEventListener("click", () => { hidden.value = ""; refresh(); });
  refresh();
}

/* ---------- Trips ---------- */

const ACTIVE_TRIP_KEY = "wahane-active-trip";
const METERS_PER_UNIT = { km: 1000, mi: 1609.344 };
let activeTrip = null;
let tripWatchId = null;
let tripTimer = null;
let tripWakeLock = null;
let tripMessage = "";

function haversineMeters(a, b) {
  const rad = (degrees) => (degrees * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

function onTripPosition({ coords, timestamp }) {
  if (!activeTrip) return;
  if (coords.accuracy > 50) {
    tripMessage = "Waiting for a better GPS signal...";
    updateTripReadout();
    return;
  }
  tripMessage = "Recording. Keep this screen on.";
  const point = { lat: coords.latitude, lon: coords.longitude, time: timestamp };
  if (!activeTrip.last) {
    activeTrip.last = point;
  } else {
    const meters = haversineMeters(activeTrip.last, point);
    const seconds = Math.max(1, (timestamp - activeTrip.last.time) / 1000);
    // Skip jitter while parked, and impossible jumps (over 250 km/h).
    if (meters >= Math.max(15, coords.accuracy)) {
      if (meters / seconds < 70) activeTrip.meters += meters;
      activeTrip.last = point;
    }
  }
  localStorage.setItem(ACTIVE_TRIP_KEY, JSON.stringify(activeTrip));
  updateTripReadout();
}

async function keepScreenOn() {
  try {
    tripWakeLock = await navigator.wakeLock?.request("screen");
  } catch { /* Not essential; the trip still records while the screen is on. */ }
}

function watchTrip() {
  if (tripWatchId !== null) return;
  tripMessage = "Finding your location...";
  tripWatchId = navigator.geolocation.watchPosition(onTripPosition, (error) => {
    tripMessage = error.code === error.PERMISSION_DENIED ? "Location is blocked. Allow it for this site, or add the trip by hand." : "No GPS signal yet. Still trying...";
    updateTripReadout();
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
  tripTimer = window.setInterval(updateTripReadout, 1000);
  keepScreenOn();
}

function startTrip() {
  if (!requireVehicles()) return;
  if (!navigator.geolocation) {
    showToast("This device doesn't share its location. Add the trip by hand.");
    return;
  }
  activeTrip = { vehicleId: activeVehicle().id, startedAt: Date.now(), meters: 0, last: null };
  localStorage.setItem(ACTIVE_TRIP_KEY, JSON.stringify(activeTrip));
  watchTrip();
  renderTrips();
}

function stopTripWatch() {
  if (tripWatchId !== null) navigator.geolocation.clearWatch(tripWatchId);
  tripWatchId = null;
  window.clearInterval(tripTimer);
  tripWakeLock?.release().catch(() => {});
  tripWakeLock = null;
}

function clearActiveTrip() {
  stopTripWatch();
  activeTrip = null;
  localStorage.removeItem(ACTIVE_TRIP_KEY);
}

function tripDistance() {
  return Math.round((activeTrip.meters / METERS_PER_UNIT[state.user.unitDistance]) * 10) / 10;
}

// The trip is only cleared once the form is saved, so closing it loses nothing.
function finishTrip() {
  const durationMinutes = Math.max(1, Math.round((Date.now() - activeTrip.startedAt) / 60000));
  openModal("tripModal", "Save trip", {
    values: { vehicleId: activeTrip.vehicleId, date: localDate(new Date(activeTrip.startedAt)), distance: tripDistance() || "", purpose: "Personal" },
    trip: { source: "gps", durationMinutes }
  });
}

function updateTripReadout() {
  if (!activeTrip) return;
  const minutes = Math.floor((Date.now() - activeTrip.startedAt) / 60000);
  const set = (key, text) => { const element = document.getElementById(key); if (element) element.textContent = text; };
  set("tripDistance", distanceText(tripDistance()));
  set("tripMinutes", `${minutes} min`);
  set("tripMessage", tripMessage);
}

function renderTrips() {
  const vehicle = activeVehicle();
  const tracked = activeTrip && getVehicle(activeTrip.vehicleId);
  document.getElementById("tripRecorder").innerHTML = activeTrip ? `
      <h3>${tracked ? `Driving ${esc(vehicleName(tracked))}` : "Trip in progress"}</h3>
      <p class="trip-live"><strong id="tripDistance"></strong><span id="tripMinutes"></span></p>
      <p class="hint" id="tripMessage" role="status"></p>
      <div class="data-actions">
        <button class="primary-button" type="button" data-action="finish-trip">Finish trip</button>
        <button class="ghost-button danger-button" type="button" data-action="discard-trip">Discard</button>
      </div>` : `
      <h3>Record a drive</h3>
      <p class="hint">Uses GPS while Wahane is open and the screen is on. Only the distance is kept, not your route.</p>
      <button class="primary-button" type="button" data-action="start-trip">Start trip</button>`;
  updateTripReadout();

  const trips = state.trips.filter((trip) => vehicle && trip.vehicleId === vehicle.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  const month = TODAY.slice(0, 7);
  const sum = (items) => items.reduce((total, trip) => total + num(trip.distance), 0);
  document.getElementById("tripInsights").innerHTML = trips.length ? `
    <div class="insight-card"><span>This month</span><strong>${distanceText(sum(trips.filter((trip) => trip.date.startsWith(month))))}</strong></div>
    <div class="insight-card"><span>Work</span><strong>${distanceText(sum(trips.filter((trip) => trip.purpose === "Work")))}</strong></div>
    <div class="insight-card"><span>All trips</span><strong>${distanceText(sum(trips))}</strong></div>` : "";
  document.getElementById("tripsViewList").innerHTML = trips.length ? trips.map((trip) => `
    <article class="list-card">
      <div class="detail-row"><strong>${distanceText(trip.distance)}</strong><span>${esc(trip.purpose)}</span></div>
      <div class="meta-row"><span>${formatDate(trip.date)}${num(trip.durationMinutes) ? `, ${num(trip.durationMinutes)} min` : ""}</span></div>
      ${trip.notes ? `<p>${esc(trip.notes)}</p>` : ""}
      ${actionButtons("trip", trip.id)}
    </article>`).join("") : emptyState("No trips for this vehicle yet.");
}

/* ---------- Documents ---------- */

function renderDocuments() {
  const vehicle = activeVehicle();
  const entries = state.documents.filter((entry) => vehicle && entry.vehicleId === vehicle.id)
    .sort((a, b) => ((a.expiryDate || "9999") < (b.expiryDate || "9999") ? -1 : 1));
  document.getElementById("documentsViewList").innerHTML = entries.length ? entries.map((entry) => {
    const days = daysUntil(entry.expiryDate);
    return `
    <article class="list-card">
      <div class="detail-row"><strong>${esc(entry.docType)}</strong>${days === null ? "" : statusPill(documentStatus(entry), { overdue: "Expired", "due-soon": "Renew soon", healthy: "Valid" })}</div>
      <div class="meta-row"><span>${days === null ? "No expiry date" : `${days < 0 ? "Expired" : "Expires"} ${formatDate(entry.expiryDate)} (${relativeDays(days)})`}</span><span>${esc(entry.number)}</span></div>
      ${entry.notes ? `<p>${esc(entry.notes)}</p>` : ""}
      ${actionButtons("document", entry.id, receiptButton(entry, "View"))}
    </article>`;
  }).join("") : emptyState("Keep your insurance, revenue licence and emission test here and get a warning before they expire.", "Add document", "documentModal");
}

/* ---------- Calendar export ---------- */

// Browsers can't alert while a web app is closed; the phone's calendar can.
function exportCalendar() {
  const events = attentionItems().filter((item) => item.date !== "9999");
  if (!events.length) {
    showToast("No due dates to add yet.");
    return;
  }
  const clean = (text) => String(text).replace(/([\\;,])/g, "\\$1").replace(/\r?\n/g, "\\n");
  const fold = (line) => line.match(/.{1,60}/gu).join("\r\n ");
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Wahane//EN"];
  for (const item of events) {
    const date = item.date < TODAY ? TODAY : item.date;
    lines.push("BEGIN:VEVENT", `UID:${item.id}@wahane`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${date.replaceAll("-", "")}`, `DTEND;VALUE=DATE:${addDays(date, 1).replaceAll("-", "")}`,
      `SUMMARY:${clean(`${item.title}: ${vehicleName(getVehicle(item.vehicleId))}`)}`, `DESCRIPTION:${clean(item.kind === "document" ? "Expires on this date." : "Service reminder. Mileage-based dates are estimates.")}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${clean(item.title)}`, "TRIGGER:-P3D", "END:VALARM", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  downloadBlob(new Blob([`${lines.map(fold).join("\r\n")}\r\n`], { type: "text/calendar" }), "wahane-due-dates.ics");
  showToast("Open the downloaded file to add it to your calendar.");
}

function downloadBlob(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

/* ---------- Charts ---------- */

const SPEND_SERIES = [["fuel", "Fuel"], ["service", "Service and repairs"], ["other", "Other"]];

function monthlySpend(vehicleId, range) {
  const start = rangeStartDate(range) || "";
  const months = new Map();
  const cursor = new Date(`${TODAY.slice(0, 7)}-01T00:00:00`);
  for (let index = 0; index < 12; index += 1) {
    const key = localDate(cursor).slice(0, 7);
    if (start && key < start.slice(0, 7)) break;
    months.set(key, { key, fuel: 0, service: 0, other: 0 });
    cursor.setMonth(cursor.getMonth() - 1);
  }
  const add = (items, dateKey, series) => items.forEach((item) => {
    const bucket = item.vehicleId === vehicleId && inRange(item[dateKey], start) && months.get((item[dateKey] || "").slice(0, 7));
    if (bucket) bucket[series] += num(item.totalCost);
  });
  add(state.fuelLogs, "date", "fuel");
  add(state.maintenanceRecords, "performedAt", "service");
  add(state.expenses, "date", "other");
  return [...months.values()].reverse().map((month) => ({ ...month, total: month.fuel + month.service + month.other }));
}

function monthLabel(key, style = "short") {
  return new Date(`${key}-01T00:00:00`).toLocaleDateString(undefined, style === "short" ? { month: "short" } : { month: "long", year: "numeric" });
}

function niceMax(value) {
  const step = 10 ** Math.floor(Math.log10(value || 1));
  return [1, 2, 5, 10].map((factor) => factor * step).find((candidate) => candidate >= value);
}

function compact(value) {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function renderCharts(vehicle, range, stats) {
  const root = document.getElementById("statsCharts");
  const months = monthlySpend(vehicle.id, range);
  const max = niceMax(Math.max(...months.map((month) => month.total)));
  const hasSpend = months.some((month) => month.total);
  const spendReadout = (month) => `<strong>${currency(month.total)}</strong> <span>${monthLabel(month.key, "long")}</span><small>${SPEND_SERIES.filter(([key]) => month[key]).map(([key, label]) => `${label} ${currency(month[key])}`).join(", ") || "Nothing spent"}</small>`;

  const spendChart = hasSpend ? `
    <article class="surface section-card chart-card">
      <h3>Spending by month</h3>
      <div class="chart-readout" id="spendReadout">${spendReadout(months[months.length - 1])}</div>
      <div class="chart-legend">${SPEND_SERIES.map(([key, label]) => `<span><i class="series-${key}"></i>${label}</span>`).join("")}</div>
      <div class="bar-chart">
        <span class="grid-line" style="bottom:100%">${compact(max)}</span><span class="grid-line" style="bottom:50%">${compact(max / 2)}</span>
        ${months.map((month, index) => `
          <button class="bar-column ${index === months.length - 1 ? "selected" : ""}" type="button" data-spend-month="${index}" aria-label="${monthLabel(month.key, "long")}: ${currency(month.total)}">
            <span class="bar-stack" style="height:${(month.total / max) * 100}%">${SPEND_SERIES.filter(([key]) => month[key]).reverse().map(([key]) => `<i class="series-${key}" style="flex-grow:${month[key]}"></i>`).join("")}</span>
          </button>`).join("")}
      </div>
      <div class="chart-axis">${months.map((month) => `<span>${monthLabel(month.key).slice(0, months.length > 8 ? 1 : 3)}</span>`).join("")}</div>
      <details><summary>Show as table</summary>
        <div class="table-scroll"><table><thead><tr><th>Month</th>${SPEND_SERIES.map(([, label]) => `<th>${label}</th>`).join("")}</tr></thead>
        <tbody>${months.map((month) => `<tr><th>${monthLabel(month.key)}</th>${SPEND_SERIES.map(([key]) => `<td>${currency(month[key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      </details>
    </article>` : "";

  const fills = enrichedFuelLogs(vehicle.id).filter((log) => log.efficiency !== null && inRange(log.date, rangeStartDate(range))).slice(-12);
  const values = fills.map((log) => log.efficiency);
  const low = Math.floor(Math.min(...values) - 0.5);
  const high = Math.ceil(Math.max(...values) + 0.5);
  const position = (value) => ((value - low) / (high - low)) * 100;
  const left = (index) => ((index + 0.5) / fills.length) * 100;
  const unit = `${state.user.unitDistance}/L`;
  const fuelReadout = (log) => `<strong>${log.efficiency.toFixed(1)} ${unit}</strong> <span>${formatDate(log.date)}</span><small>${distanceText(log.effDistance)} on ${log.effQuantity.toFixed(1)} L</small>`;
  const fuelChart = fills.length > 1 ? `
    <article class="surface section-card chart-card">
      <h3>Fuel economy, tank by tank</h3>
      <div class="chart-readout" id="fuelReadout">${fuelReadout(fills[fills.length - 1])}</div>
      <div class="line-chart">
        <span class="grid-line" style="bottom:100%">${high}</span><span class="grid-line base" style="bottom:0">${low}</span>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${fills.map((log, index) => `${left(index)},${100 - position(log.efficiency)}`).join(" ")}"/></svg>
        ${fills.map((log, index) => `<button class="line-point ${index === fills.length - 1 ? "selected" : ""}" type="button" data-fuel-point="${index}" style="left:${(index / fills.length) * 100}%;width:${100 / fills.length}%" aria-label="${formatDate(log.date)}: ${log.efficiency.toFixed(1)} ${unit}"><i style="bottom:${position(log.efficiency)}%"></i></button>`).join("")}
      </div>
      <div class="chart-axis ends"><span>${formatDate(fills[0].date)}</span><span>${formatDate(fills[fills.length - 1].date)}</span></div>
    </article>` : "";

  const start = rangeStartDate(range);
  const categories = new Map([["Fuel", stats.fuelCost]]);
  const addTo = (name, cost) => categories.set(name, (categories.get(name) || 0) + num(cost));
  state.maintenanceRecords.filter((item) => item.vehicleId === vehicle.id && inRange(item.performedAt, start)).forEach((item) => addTo(item.category === "Repair" ? "Repairs" : "Service", item.totalCost));
  state.expenses.filter((item) => item.vehicleId === vehicle.id && inRange(item.date, start)).forEach((item) => addTo(item.expenseType || "Other", item.totalCost));
  const ranked = [...categories].filter(([, cost]) => cost > 0).sort((a, b) => b[1] - a[1]);
  const total = ranked.reduce((sum, [, cost]) => sum + cost, 0);
  const breakdown = ranked.length ? `
    <article class="surface section-card chart-card">
      <h3>Where the money goes</h3>
      ${ranked.map(([name, cost]) => `
        <div class="breakdown-row"><span>${esc(name)}</span><span><strong>${currency(cost)}</strong> <small>${Math.round((cost / total) * 100)}%</small></span>
          <div class="breakdown-track"><i style="width:${(cost / ranked[0][1]) * 100}%"></i></div></div>`).join("")}
    </article>` : "";

  root.innerHTML = spendChart + fuelChart + breakdown;

  const bind = (selector, readoutId, items, html) => {
    const marks = [...root.querySelectorAll(selector)];
    marks.forEach((mark, index) => ["pointerenter", "focus", "click"].forEach((type) => mark.addEventListener(type, () => {
      marks.forEach((other) => other.classList.toggle("selected", other === mark));
      document.getElementById(readoutId).innerHTML = html(items[index]);
    })));
  };
  bind("[data-spend-month]", "spendReadout", months, spendReadout);
  bind("[data-fuel-point]", "fuelReadout", fills, fuelReadout);
}

/* ---------- Guides ---------- */

const URGENCY = { stop: ["status-overdue", "Stop driving"], soon: ["status-soon", "Check within days"], watch: ["status-healthy", "Next service"] };
const LIGHT_LEVELS = { red: ["status-overdue", "Stop or act now"], amber: ["status-soon", "Check soon"], info: ["status-info", "Just information"] };
let lightLevel = "all";

// Ranks symptoms by how many typed words they match (prefix match, so
// "squeaks" finds "squeak").
function findSymptoms(query) {
  const ignore = new Set(["the", "and", "when", "from", "with", "car", "bike", "my", "is", "a", "it", "in", "on", "of", "i", "there"]);
  const words = query.toLowerCase().split(/[^a-z]+/).filter((word) => word.length > 1 && !ignore.has(word));
  if (!words.length) return SYMPTOMS;
  return SYMPTOMS.map((symptom) => {
    const known = `${symptom.words} ${symptom.title.toLowerCase()}`.split(/[^a-z]+/).filter(Boolean);
    const hits = words.filter((word) => known.some((item) => item === word || (word.length > 3 && item.length > 3 && (item.startsWith(word) || word.startsWith(item)))));
    return { symptom, hits: hits.length };
  }).filter((entry) => entry.hits >= Math.max(1, Math.ceil(words.length / 3))).sort((a, b) => b.hits - a.hits).slice(0, 6).map((entry) => entry.symptom);
}

function renderDiagnose() {
  const query = document.getElementById("diagnoseSearch").value;
  const found = findSymptoms(query);
  document.getElementById("diagnoseList").innerHTML = found.length ? found.map((symptom) => `
    <details class="list-card guide-card">
      <summary><strong>${symptom.title}</strong><span class="status-pill ${URGENCY[symptom.urgency][0]}">${URGENCY[symptom.urgency][1]}</span></summary>
      <h4>Likely causes</h4>
      <ul>${symptom.causes.map((cause) => `<li>${cause}</li>`).join("")}</ul>
      <h4>What to do</h4>
      <p>${symptom.check}</p>
      <button class="ghost-button" type="button" data-symptom-remind="${SYMPTOMS.indexOf(symptom)}">Remind me to get this checked</button>
    </details>`).join("") : emptyState("Nothing matches that. Try simpler words, like \"brake noise\" or \"white smoke\". If you're worried, ask a mechanic.");
}

function renderLights() {
  const query = document.getElementById("lightSearch").value.trim().toLowerCase();
  document.getElementById("lightFilters").innerHTML = [["all", "All"], ["red", "Red"], ["amber", "Amber"], ["info", "Green, blue, white"]].map(([key, label]) => `<button class="chip ${lightLevel === key ? "active" : ""}" type="button" aria-pressed="${lightLevel === key}" data-light-level="${key}">${label}</button>`).join("");
  const found = WARNING_LIGHTS.filter((light) => (lightLevel === "all" || light.level === lightLevel) && `${light.name} ${light.means}`.toLowerCase().includes(query));
  document.getElementById("lightList").innerHTML = found.length ? found.map((light) => `
    <article class="list-card light-card">
      <span class="light-icon light-${light.level}">${icon(light.icon)}</span>
      <div><div class="detail-row"><strong>${light.name}</strong><span class="status-pill ${LIGHT_LEVELS[light.level][0]}">${LIGHT_LEVELS[light.level][1]}</span></div>
      <p>${light.means}</p><p><strong>Do this:</strong> ${light.action}</p></div>
    </article>`).join("") : emptyState("No light matches that search.");
}

/* ---------- Resale readiness and shareable history ---------- */

function resaleChecks(vehicle) {
  const records = state.maintenanceRecords.filter((record) => record.vehicleId === vehicle.id);
  const receipts = records.filter((record) => record.attachmentId).length;
  const documents = state.documents.filter((entry) => entry.vehicleId === vehicle.id).length;
  const readings = new Set(odometerTrail(vehicle.id).map((entry) => entry.date)).size;
  const overdue = attentionItems(vehicle.id).filter((item) => item.status === "overdue").length;
  const recent = records.some((record) => record.performedAt >= addDays(TODAY, -365));
  const part = (value, target, points) => Math.round(Math.min(1, value / target) * points);
  return [
    { label: "Service records", points: part(records.length, 5, 25), max: 25, tip: `${records.length} logged. Aim for at least 5.` },
    { label: "Serviced in the last year", points: recent ? 15 : 0, max: 15, tip: recent ? "Yes." : "Log your latest service." },
    { label: "Nothing overdue", points: overdue ? 0 : 15, max: 15, tip: overdue ? `${overdue} overdue.` : "All up to date." },
    { label: "Odometer trail", points: part(readings, 6, 15), max: 15, tip: `Readings on ${readings} ${readings === 1 ? "day" : "days"}. Aim for 6 or more.` },
    { label: "Receipts attached", points: records.length ? part(receipts, Math.ceil(records.length / 2), 15) : 0, max: 15, tip: `${receipts} of ${records.length} services. Aim for half.` },
    { label: "Documents on file", points: part(documents, 2, 10), max: 10, tip: `${documents} saved. Aim for 2.` },
    { label: "Vehicle photo", points: vehicle.photoId ? 5 : 0, max: 5, tip: vehicle.photoId ? "Added." : "Add one under Vehicles." }
  ];
}

function renderResale() {
  const root = document.getElementById("resaleContent");
  const vehicle = activeVehicle();
  if (!vehicle) {
    root.innerHTML = emptyState("Add a vehicle to check its records.", "Add vehicle", "vehicleModal");
    return;
  }
  const checks = resaleChecks(vehicle);
  const score = checks.reduce((total, check) => total + check.points, 0);
  root.innerHTML = `
    <article class="surface section-card resale-card">
      <p><strong class="big-number">${score}</strong> out of 100 for ${esc(vehicleName(vehicle))}</p>
      <p class="hint">How well your records back up the vehicle's condition to a buyer. This is not a price estimate.</p>
      ${checks.map((check) => `<div class="check-row">${icon(check.points === check.max ? "check_circle" : "radio_button_unchecked")}<span><strong>${check.label}</strong><small>${check.tip}</small></span><span class="amount">${check.points}/${check.max}</span></div>`).join("")}
    </article>
    <article class="surface section-card resale-card">
      <h3>Share the service history</h3>
      <p class="hint">A clean report of services, repairs and odometer readings. Document numbers and fuel logs are left out.</p>
      <label class="checkbox-label"><input type="checkbox" id="reportCosts"> Include what I paid</label>
      <div class="data-actions">
        <button class="primary-button" type="button" data-action="print-report">Print or save as PDF</button>
        <button class="ghost-button" type="button" data-action="share-report">Share file</button>
      </div>
    </article>`;
}

function reportHtml(vehicle, includeCosts) {
  const records = state.maintenanceRecords.filter((record) => record.vehicleId === vehicle.id).sort((a, b) => (a.performedAt < b.performedAt ? 1 : -1));
  const detail = (label, value) => (value ? `<tr><th>${label}</th><td>${value}</td></tr>` : "");
  return `
    <h1>${esc(vehicleModel(vehicle)) || esc(vehicleName(vehicle))}</h1>
    <p>Service history, ${formatDate(TODAY)}</p>
    <table class="report-details">
      ${detail("Plate", esc(vehicle.plate))}${detail("Odometer", distanceText(vehicle.currentOdometer))}${detail("Fuel", esc(vehicle.fuelType))}${detail("Owned since", formatDate(vehicle.purchaseDate))}${detail("Records", records.length)}
    </table>
    <table>
      <thead><tr><th>Date</th><th>Odometer</th><th>Work done</th><th>Workshop</th>${includeCosts ? "<th>Cost</th>" : ""}</tr></thead>
      <tbody>${records.map((record) => `<tr><td>${formatDate(record.performedAt)}</td><td>${num(record.odometer) ? distanceText(record.odometer) : "-"}</td><td>${esc(record.serviceType)}${record.category === "Repair" ? " (repair)" : ""}${record.notes && record.notes !== record.serviceType ? `<br><small>${esc(record.notes)}</small>` : ""}</td><td>${esc(getServiceCenter(record.serviceCenterId)?.name || "-")}</td>${includeCosts ? `<td>${currency(record.totalCost)}</td>` : ""}</tr>`).join("") || `<tr><td colspan="5">No services logged.</td></tr>`}</tbody>
    </table>
    <p><small>Entered by the owner in Wahane. Not independently verified.</small></p>`;
}

async function shareReport(vehicle, includeCosts) {
  const title = `${vehicleModel(vehicle) || vehicleName(vehicle)} service history`;
  const html = `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:800px;margin:auto;padding:16px;color:#1a211d}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{text-align:left;vertical-align:top;padding:8px;border-bottom:1px solid #ccd5cf}</style><body>${reportHtml(vehicle, includeCosts)}</body></html>`;
  const name = `${title.replace(/[^\w]+/g, "-").toLowerCase()}.html`;
  const file = new File([html], name, { type: "text/html" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  downloadBlob(file, name);
  showToast("Report downloaded.");
}

/* ---------- Appearance ---------- */

const systemLight = window.matchMedia("(prefers-color-scheme: light)");

function applyAppearance() {
  const { theme, textSize, accent } = state.user;
  const root = document.documentElement;
  root.dataset.theme = theme === "system" ? (systemLight.matches ? "light" : "dark") : theme;
  root.dataset.text = textSize;
  root.dataset.accent = accent;
  document.querySelector('meta[name="theme-color"]').content = root.dataset.theme === "light" ? "#f3f6f4" : "#0e1511";
  document.querySelectorAll("[data-pref]").forEach((button) => {
    button.setAttribute("aria-pressed", String(state.user[button.dataset.pref] === button.dataset.value));
  });
}

systemLight.addEventListener("change", applyAppearance);

/* ---------- Actions and startup ---------- */

function resetState() {
  clearActiveTrip();
  const { theme, textSize, accent, unitDistance, currency: code } = state.user;
  state = structuredClone(defaultState);
  Object.assign(state.user, { theme, textSize, accent, unitDistance, currency: code });
  pendingUndo = null;
}

const ACTIONS = {
  health: showHealth,
  import: () => els.importDataInput.click(),
  "start-trip": startTrip,
  "finish-trip": finishTrip,
  "discard-trip": () => {
    if (!window.confirm("Discard this trip?")) return;
    clearActiveTrip();
    renderTrips();
  },
  "export-calendar": exportCalendar,
  "load-demo": () => {
    state = demoState();
    saveState();
    showView("dashboard");
  },
  "clear-demo": () => {
    if (!window.confirm("Remove the sample data, and anything you added to it?")) return;
    resetState();
    saveState();
    navigate("dashboard");
    openModal("vehicleModal", "Add vehicle");
  },
  erase: () => {
    if (!window.confirm("Erase every vehicle, record, receipt and document on this device? This can't be undone.")) return;
    resetState();
    saveState();
    removeUnusedFiles().catch(() => {});
    navigate("dashboard");
    showToast("Everything was erased.");
  },
  "print-report": () => {
    document.getElementById("printReport").innerHTML = reportHtml(activeVehicle(), document.getElementById("reportCosts").checked);
    window.print();
  },
  "share-report": () => shareReport(activeVehicle(), document.getElementById("reportCosts").checked)
};

document.addEventListener("click", (event) => {
  const find = (attribute) => event.target.closest(`[data-${attribute}]`);

  const action = find("action");
  if (action) ACTIONS[action.dataset.action]?.();

  const pref = find("pref");
  if (pref) {
    state.user[pref.dataset.pref] = pref.dataset.value;
    saveState();
    applyAppearance();
  }

  const file = find("view-file");
  if (file) viewFile(file.dataset.viewFile);

  const log = find("log-reminder");
  if (log) {
    const reminder = getReminder(log.dataset.logReminder);
    openModal("maintenanceModal", "Log service", { reminderId: reminder.id, values: { vehicleId: reminder.vehicleId, serviceType: reminder.relatedServiceType || reminder.title } });
  }

  const snooze = find("snooze-reminder");
  if (snooze) {
    pendingUndo = { reminders: structuredClone(state.reminders) };
    getReminder(snooze.dataset.snoozeReminder).snoozedUntil = addDays(TODAY, 7);
    saveState();
    render();
    showUndoToast("Snoozed for a week.");
  }

  const symptom = find("symptom-remind");
  if (symptom && requireVehicles()) {
    const entry = SYMPTOMS[symptom.dataset.symptomRemind];
    openModal("reminderModal", "Add reminder", { values: { title: `Check: ${entry.title}`, relatedServiceType: entry.service, dueDate: addDays(TODAY, entry.urgency === "watch" ? 30 : entry.urgency === "soon" ? 3 : 0) } });
  }

  const level = find("light-level");
  if (level) {
    lightLevel = level.dataset.lightLevel;
    renderLights();
  }
});

document.getElementById("diagnoseSearch").addEventListener("input", renderDiagnose);
document.getElementById("lightSearch").addEventListener("input", renderLights);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && activeTrip && tripWatchId !== null) keepScreenOn();
});

function boot() {
  const params = new URLSearchParams(location.search);
  state.activeView = history.state?.view || "dashboard";
  history.replaceState({ view: state.activeView }, "", location.pathname);

  try {
    activeTrip = JSON.parse(localStorage.getItem(ACTIVE_TRIP_KEY));
  } catch { /* Unreadable trip: ignore it. */ }
  if (activeTrip && !getVehicle(activeTrip.vehicleId)) clearActiveTrip();

  renderLights();
  renderDiagnose();
  showView(state.activeView);
  if (activeTrip && navigator.geolocation) watchTrip();
  if (stateLoadFailed) showToast("Your saved data couldn't be read. Restore a backup from Settings.");
  removeUnusedFiles().catch(() => {});

  // Home-screen shortcuts from manifest.json.
  const shortcut = { fuel: "fuelModal", service: "maintenanceModal", odometer: "odometerModal" }[params.get("add")];
  if (shortcut && requireVehicles()) openModal(shortcut, MODAL_TITLES[shortcut]);
}
