const STORAGE_KEY = "wahane-state-v1";

// Calendar dates are local. toISOString() would give yesterday's date in the
// early morning anywhere east of UTC (e.g. Sri Lanka).
function localDate(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDays(dateText, days) {
  const date = new Date(`${dateText}T00:00:00`);
  date.setDate(date.getDate() + days);
  return localDate(date);
}

let TODAY = localDate();

const defaultState = {
  user: {
    id: "guest-user",
    mode: "guest",
    name: "Guest Driver",
    unitDistance: "km",
    currency: "LKR",
    reminderPreference: "push-ready",
    lastSyncedAt: null,
    theme: "dark",
    textSize: "normal",
    accent: "emerald"
  },
  isDemo: false,
  activeView: "dashboard",
  activeVehicleId: null,
  vehicles: [],
  maintenanceRecords: [],
  fuelLogs: [],
  expenses: [],
  reminders: [],
  serviceCenters: [],
  trips: [],
  documents: [],
  odometerReadings: [],
  statsRange: "all",
  syncQueue: []
};

function id(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

let stateLoadFailed = false;

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return {
          ...structuredClone(defaultState),
          ...parsed,
          user: { ...defaultState.user, ...(parsed.user || {}) }
        };
      }
    } catch {
      stateLoadFailed = true;
      // Keep the unreadable copy so it isn't overwritten by the next save.
      localStorage.setItem(`${STORAGE_KEY}-unreadable`, raw);
      console.warn("Stored data was corrupted; starting fresh. Restore from an exported backup if you have one.");
    }
  }
  return structuredClone(defaultState);
}

// Sample garage, only loaded when the user asks for it. Dates are relative to
// today so it never looks stale.
function demoState() {
  const ago = (days) => addDays(TODAY, -days);
  const fuelLogs = [];
  let odometer = 34200;
  for (let index = 0; index < 13; index += 1) {
    const distance = 330 + (index * 37) % 90;
    odometer += distance;
    const quantity = Math.round((distance / (12.4 + ((index * 7) % 5) * 0.45)) * 100) / 100;
    fuelLogs.push({ id: `demo-fuel-${index}`, vehicleId: "demo-1", date: ago(312 - index * 25), odometer, quantity, totalCost: Math.round(quantity * 305), station: index % 2 ? "IOC Kandy Rd" : "Ceypetco Nugegoda", partial: false, missedFillUp: false, notes: "" });
  }
  const service = (key, days, serviceType, category, reading, totalCost, notes, vehicleId = "demo-1") => ({
    id: `demo-maint-${key}`, vehicleId, serviceType, category, performedAt: ago(days), odometer: reading, totalCost, notes, serviceCenterId: "demo-center", nextDueDate: "", nextDueMileage: ""
  });
  const currentOdometer = odometer + 120;
  return {
    ...structuredClone(defaultState),
    user: { ...state.user },
    isDemo: true,
    activeVehicleId: "demo-1",
    vehicles: [
      { id: "demo-1", nickname: "Daily driver", make: "Honda", model: "Civic", year: 2020, plate: "CAB-2020", fuelType: "Petrol", vehicleType: "Car", purchaseDate: "2022-03-12", currentOdometer, defaultServiceIntervals: { days: 180, mileage: 5000 } },
      { id: "demo-2", nickname: "Weekend bike", make: "Yamaha", model: "FZ", year: 2019, plate: "BFX-8810", fuelType: "Petrol", vehicleType: "Motorcycle", purchaseDate: "2021-08-09", currentOdometer: 21350, defaultServiceIntervals: { days: 120, mileage: 3000 } }
    ],
    fuelLogs,
    maintenanceRecords: [
      service(1, 170, "Oil change", "Service", 36350, 18500, "Synthetic oil and filter."),
      service(2, 96, "Brake pads", "Repair", 37500, 24000, "Front pads replaced."),
      service(3, 290, "Full service", "Service", 34900, 32500, "Plugs, filters and fluids."),
      service(4, 60, "Chain and sprocket", "Repair", 20800, 9500, "", "demo-2")
    ],
    expenses: [
      { id: "demo-exp-1", vehicleId: "demo-1", expenseType: "Insurance", date: ago(140), odometer: "", totalCost: 46000, vendor: "", notes: "" },
      { id: "demo-exp-2", vehicleId: "demo-1", expenseType: "Tyres", date: ago(40), odometer: currentOdometer - 500, totalCost: 58000, vendor: "Kusum Tyres", notes: "Two front tyres" }
    ],
    reminders: [
      { id: "demo-rem-1", vehicleId: "demo-1", title: "Oil change", relatedServiceType: "Oil change", dueDate: addDays(TODAY, 10), dueMileage: 41350, leadTime: 14, snoozedUntil: "", recurring: true, intervalDays: 180, intervalMileage: 5000, lastDoneDate: ago(170), lastDoneMileage: 36350 },
      { id: "demo-rem-2", vehicleId: "demo-2", title: "Chain lube", relatedServiceType: "Chain lube", dueDate: ago(4), dueMileage: "", leadTime: 7, snoozedUntil: "", recurring: true, intervalDays: 30, intervalMileage: 0, lastDoneDate: ago(34), lastDoneMileage: "" }
    ],
    documents: [
      { id: "demo-doc-1", vehicleId: "demo-1", docType: "Insurance", number: "", expiryDate: addDays(TODAY, 225), leadTime: 30, notes: "" },
      { id: "demo-doc-2", vehicleId: "demo-1", docType: "Revenue licence", number: "", expiryDate: addDays(TODAY, 21), leadTime: 30, notes: "" }
    ],
    serviceCenters: [
      { id: "demo-center", name: "Metro Auto Care", phone: "011 255 0101", addressText: "Nugegoda", notes: "" }
    ],
    trips: [
      { id: "demo-trip-1", vehicleId: "demo-1", date: ago(3), distance: 24.6, durationMinutes: 48, purpose: "Work", notes: "", source: "manual" }
    ]
  };
}

let state = loadState();
let modalContext = null;

const els = {
  fuelInsights: document.getElementById("fuelInsights"),
  fuelViewList: document.getElementById("fuelViewList"),
  expensesViewList: document.getElementById("expensesViewList"),
  statsContent: document.getElementById("statsContent"),
  statsRangeSelect: document.getElementById("statsRangeSelect"),
  statsRangeCaption: document.getElementById("statsRangeCaption"),
  unitSelect: document.getElementById("unitSelect"),
  vehicleSelect: document.getElementById("vehicleSelect"),
  attentionList: document.getElementById("attentionList"),
  recentMaintenanceList: document.getElementById("recentMaintenanceList"),
  vehicleStatusCards: document.getElementById("vehicleStatusCards"),
  vehiclesViewList: document.getElementById("vehiclesViewList"),
  maintenanceViewList: document.getElementById("maintenanceViewList"),
  maintenanceInsights: document.getElementById("maintenanceInsights"),
  maintenanceFilters: document.getElementById("maintenanceFilters"),
  currencySelect: document.getElementById("currencySelect"),
  remindersViewList: document.getElementById("remindersViewList"),
  serviceCentersViewList: document.getElementById("serviceCentersViewList"),
  modalRoot: document.getElementById("modalRoot"),
  modalTitle: document.getElementById("modalTitle"),
  modalContent: document.getElementById("modalContent"),
  exportDataButton: document.getElementById("exportDataButton"),
  importDataButton: document.getElementById("importDataButton"),
  importDataInput: document.getElementById("importDataInput"),
  toast: document.getElementById("toast")
};

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    showToast("Couldn't save: this browser's storage is full. Export a backup.");
  }
}

function enqueueSync(type, payload) {
  state.syncQueue.push({ id: id("sync"), type, payload, createdAt: new Date().toISOString() });
}

function getVehicle(vehicleId) {
  return state.vehicles.find((vehicle) => vehicle.id === vehicleId);
}

function getServiceCenter(centerId) {
  return state.serviceCenters.find((center) => center.id === centerId);
}

function getReminder(reminderId) {
  return state.reminders.find((reminder) => reminder.id === reminderId);
}

function getMaintenanceRecord(recordId) {
  return state.maintenanceRecords.find((record) => record.id === recordId);
}

function activeVehicle() {
  return getVehicle(state.activeVehicleId) || state.vehicles[0] || null;
}

function daysUntil(dateText) {
  if (!dateText) return null;
  const oneDay = 24 * 60 * 60 * 1000;
  return Math.ceil((new Date(dateText) - new Date(TODAY)) / oneDay);
}

// Average distance per day from the last ~180 days of odometer readings.
// Null until there are readings at least two weeks apart.
function averageDailyDistance(vehicleId) {
  const since = addDays(TODAY, -180);
  const readings = odometerTrail(vehicleId).filter((entry) => entry.date >= since && entry.date <= TODAY);
  if (readings.length < 2) return null;
  const first = readings[0];
  const last = readings[readings.length - 1];
  const days = daysUntil(last.date) - daysUntil(first.date);
  const distance = last.odometer - first.odometer;
  return days >= 14 && distance > 0 ? distance / days : null;
}

function odometerTrail(vehicleId) {
  const own = (items, dateKey) => items
    .filter((item) => item.vehicleId === vehicleId && item[dateKey] && num(item.odometer) > 0)
    .map((item) => ({ date: item[dateKey], odometer: num(item.odometer) }));
  return [
    ...own(state.fuelLogs, "date"),
    ...own(state.maintenanceRecords, "performedAt"),
    ...own(state.expenses, "date"),
    ...own(state.odometerReadings, "date")
  ].sort((a, b) => (a.date === b.date ? a.odometer - b.odometer : a.date < b.date ? -1 : 1));
}

// When a mileage-based reminder will be reached at the current driving pace.
function predictedDate(reminder) {
  const vehicle = getVehicle(reminder.vehicleId);
  if (!vehicle || !num(reminder.dueMileage)) return null;
  const remaining = num(reminder.dueMileage) - num(vehicle.currentOdometer);
  if (remaining <= 0) return null;
  const perDay = averageDailyDistance(vehicle.id);
  if (!perDay) return null;
  const days = Math.round(remaining / perDay);
  return days > 3650 ? null : addDays(TODAY, days);
}

function computeReminderStatus(reminder) {
  const vehicle = getVehicle(reminder.vehicleId);
  const untilDate = daysUntil(reminder.dueDate);
  const mileageGap = reminder.dueMileage && vehicle ? Number(reminder.dueMileage) - Number(vehicle.currentOdometer) : null;
  const snoozed = reminder.snoozedUntil && reminder.snoozedUntil >= TODAY;

  if (snoozed) return "healthy";
  if ((untilDate !== null && untilDate < 0) || (mileageGap !== null && mileageGap < 0)) return "overdue";
  if ((untilDate !== null && untilDate <= Number(reminder.leadTime || 7)) || (mileageGap !== null && mileageGap <= 500)) return "due-soon";
  const predicted = predictedDate(reminder);
  if (predicted && daysUntil(predicted) <= Number(reminder.leadTime || 7)) return "due-soon";
  return "healthy";
}

function vehicleSummary(vehicle) {
  const reminders = state.reminders.filter((item) => item.vehicleId === vehicle.id);
  const records = state.maintenanceRecords.filter((item) => item.vehicleId === vehicle.id);
  const reminderCounts = reminders.reduce((acc, reminder) => {
    const status = computeReminderStatus(reminder);
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});

  const latestRecord = records.sort((a, b) => new Date(b.performedAt) - new Date(a.performedAt))[0];
  return {
    reminderCounts,
    latestRecord
  };
}

function getFuelLog(logId) {
  return state.fuelLogs.find((log) => log.id === logId);
}

function getExpense(expenseId) {
  return state.expenses.find((expense) => expense.id === expenseId);
}

function num(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

// Sorted oldest-first. Economy is measured full tank to full tank: fuel from
// partial fills in between is added up, and a missed fill-up breaks the chain.
function enrichedFuelLogs(vehicleId) {
  const logs = state.fuelLogs
    .filter((log) => log.vehicleId === vehicleId && num(log.odometer) > 0)
    .sort((a, b) => (a.date === b.date ? num(a.odometer) - num(b.odometer) : a.date < b.date ? -1 : 1));

  let previous = null;
  let lastFullOdometer = null;
  let quantitySinceFull = 0;
  return logs.map((log) => {
    const odometer = num(log.odometer);
    const distance = previous ? odometer - num(previous.odometer) : 0;
    let efficiency = null;
    let effDistance = 0;
    let effQuantity = 0;

    if (log.missedFillUp || !num(log.quantity)) lastFullOdometer = null;
    quantitySinceFull += num(log.quantity);
    if (!log.partial) {
      if (lastFullOdometer !== null && odometer > lastFullOdometer) {
        effDistance = odometer - lastFullOdometer;
        effQuantity = quantitySinceFull;
        efficiency = effDistance / effQuantity;
      }
      lastFullOdometer = num(log.quantity) ? odometer : null;
      quantitySinceFull = 0;
    }
    previous = log;
    return { ...log, distance, efficiency, effDistance, effQuantity };
  });
}

function rangeStartDate(range) {
  const now = new Date(`${TODAY}T00:00:00`);
  if (range === "ytd") return `${now.getFullYear()}-01-01`;
  if (range === "12m") { now.setFullYear(now.getFullYear() - 1); return localDate(now); }
  if (range === "90d") { now.setDate(now.getDate() - 90); return localDate(now); }
  if (range === "30d") { now.setDate(now.getDate() - 30); return localDate(now); }
  return null;
}

function inRange(dateText, start) {
  return !start || (dateText && dateText >= start);
}

function computeStats(vehicleId, range) {
  const start = rangeStartDate(range);
  const fuel = enrichedFuelLogs(vehicleId).filter((log) => inRange(log.date, start));
  const services = state.maintenanceRecords.filter((record) => record.vehicleId === vehicleId && inRange(record.performedAt, start));
  const expenses = state.expenses.filter((expense) => expense.vehicleId === vehicleId && inRange(expense.date, start));

  const dates = [
    ...fuel.map((log) => log.date),
    ...services.map((record) => record.performedAt),
    ...expenses.map((expense) => expense.date)
  ].filter(Boolean).sort();
  const firstDate = dates[0] || null;
  const lastDate = dates[dates.length - 1] || null;
  const spanDays = firstDate && lastDate ? Math.max(1, daysUntil(lastDate) - daysUntil(firstDate)) : 0;
  const spanMonths = spanDays ? Math.max(1, spanDays / 30.44) : 0;

  const odos = [
    ...fuel.map((log) => num(log.odometer)),
    ...services.map((record) => num(record.odometer)),
    ...expenses.map((expense) => num(expense.odometer))
  ].filter((odometer) => odometer > 0);
  const distance = odos.length > 1 ? Math.max(...odos) - Math.min(...odos) : 0;

  const fuelQty = fuel.reduce((total, log) => total + num(log.quantity), 0);
  const fuelCost = fuel.reduce((total, log) => total + num(log.totalCost), 0);
  const serviceCost = sumCosts(services);
  const otherCost = expenses.reduce((total, expense) => total + num(expense.totalCost), 0);
  const totalCost = fuelCost + serviceCost + otherCost;

  const effLogs = fuel.filter((log) => log.efficiency !== null);
  const effDistance = effLogs.reduce((total, log) => total + log.effDistance, 0);
  const effQty = effLogs.reduce((total, log) => total + log.effQuantity, 0);
  const gaps = fuel.map((log) => log.distance).filter((gap) => gap > 0);

  return {
    firstDate, lastDate, spanDays, spanMonths, distance,
    fillUps: fuel.length, fuelQty, fuelCost, services: services.length, serviceCost,
    expenseCount: expenses.length, otherCost, totalCost,
    costPerKm: distance ? totalCost / distance : 0,
    avgEff: effQty ? effDistance / effQty : 0,
    avgGap: gaps.length ? gaps.reduce((total, gap) => total + gap, 0) / gaps.length : 0,
    qtyPerFillUp: fuel.length ? fuelQty / fuel.length : 0,
    costPerFillUp: fuel.length ? fuelCost / fuel.length : 0,
    avgPricePerUnit: fuelQty ? fuelCost / fuelQty : 0,
    fillUpsPerMonth: spanMonths ? fuel.length / spanMonths : 0,
    fuelCostPerKm: distance ? fuelCost / distance : 0,
    fuelCostPerDay: spanDays ? fuelCost / spanDays : 0,
    fuelCostPerMonth: spanMonths ? fuelCost / spanMonths : 0,
    serviceCostPerKm: distance ? serviceCost / distance : 0,
    serviceCostPerDay: spanDays ? serviceCost / spanDays : 0,
    otherCostPerKm: distance ? otherCost / distance : 0,
    otherCostPerDay: spanDays ? otherCost / spanDays : 0
  };
}

function formatDate(dateText) {
  if (!dateText) return "";
  const date = new Date(`${dateText}T00:00:00`);
  if (Number.isNaN(date.getTime())) return esc(dateText);
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function currency(value) {
  if (value === "" || value === null || value === undefined) return "-";
  const code = state.user.currency || "LKR";
  const noCents = ["LKR", "JPY", "IDR", "KRW", "VND"].includes(code);
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: code,
    maximumFractionDigits: noCents ? 0 : 2
  }).format(Number(value));
}

function distanceText(value) {
  return `${num(value).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${state.user.unitDistance}`;
}

function icon(name) {
  return `<span class="material-symbols-outlined" aria-hidden="true">${name}</span>`;
}

function vehicleName(vehicle) {
  return vehicle.nickname || [vehicle.make, vehicle.model].filter(Boolean).join(" ") || "Vehicle";
}

function vehicleModel(vehicle) {
  return [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ");
}

const VEHICLE_ICONS = { Car: "directions_car", SUV: "directions_car", Van: "airport_shuttle", Motorcycle: "two_wheeler", "Three-wheeler": "electric_rickshaw", Truck: "local_shipping" };

function vehicleIcon(vehicle) {
  return icon(VEHICLE_ICONS[vehicle.vehicleType] || "directions_car");
}

function statusPill(status, labels = {}) {
  const map = { overdue: ["status-overdue", "Overdue"], "due-soon": ["status-soon", "Due soon"], healthy: ["status-healthy", "On track"] };
  const [className, label] = map[status] || map.healthy;
  return `<span class="status-pill ${className}">${labels[status] || label}</span>`;
}

function emptyState(text, buttonLabel = "", modalId = "") {
  return `<div class="empty-state"><p>${text}</p>${buttonLabel ? `<button class="ghost-button" type="button" data-open-modal="${modalId}">${buttonLabel}</button>` : ""}</div>`;
}

let toastTimer = null;

function hideToastAfter(delay) {
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    els.toast.classList.remove("visible");
    els.toast.classList.add("hidden");
  }, delay);
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove("hidden");
  els.toast.classList.add("visible");
  hideToastAfter(2600);
}

function showUndoToast(message) {
  els.toast.innerHTML = `${esc(message)} <button class="toast-undo" type="button" id="undoDeleteButton">Undo</button>`;
  els.toast.classList.remove("hidden");
  els.toast.classList.add("visible");
  document.getElementById("undoDeleteButton").addEventListener("click", () => {
    undoDelete();
  });
  hideToastAfter(6000);
}

function actionButtons(type, itemId, extra = "") {
  return `
    <div class="card-actions">
      ${extra}
      <button class="text-button" type="button" data-edit-type="${type}" data-edit-id="${esc(itemId)}">Edit</button>
      <button class="text-button danger-button" type="button" data-delete-type="${type}" data-delete-id="${esc(itemId)}">Delete</button>
    </div>
  `;
}

function syncEventName(type, mode) {
  return `${type}.${mode}`;
}

function replaceById(collection, nextItem) {
  return collection.map((item) => item.id === nextItem.id ? nextItem : item);
}

function normalizeImportedState(candidate) {
  if (!candidate || typeof candidate !== "object") {
    throw new Error("Imported file is not valid JSON data.");
  }

  return {
    ...structuredClone(defaultState),
    ...candidate,
    user: { ...defaultState.user, ...(candidate.user || {}) },
    vehicles: Array.isArray(candidate.vehicles) ? candidate.vehicles : [],
    maintenanceRecords: Array.isArray(candidate.maintenanceRecords) ? candidate.maintenanceRecords : [],
    fuelLogs: Array.isArray(candidate.fuelLogs) ? candidate.fuelLogs : [],
    expenses: Array.isArray(candidate.expenses) ? candidate.expenses : [],
    reminders: Array.isArray(candidate.reminders) ? candidate.reminders : [],
    serviceCenters: Array.isArray(candidate.serviceCenters) ? candidate.serviceCenters : [],
    trips: Array.isArray(candidate.trips) ? candidate.trips : [],
    documents: Array.isArray(candidate.documents) ? candidate.documents : [],
    odometerReadings: Array.isArray(candidate.odometerReadings) ? candidate.odometerReadings : [],
    syncQueue: Array.isArray(candidate.syncQueue) ? candidate.syncQueue : [],
    activeView: candidate.activeView || defaultState.activeView,
    activeVehicleId: candidate.activeVehicleId || (candidate.vehicles && candidate.vehicles[0] ? candidate.vehicles[0].id : null)
  };
}

function parseCsvRecords(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') inQuotes = false;
      else field += char;
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field); field = "";
    } else if (char === "\n" || char === "\r") {
      if (field !== "" || row.length) { row.push(field); rows.push(row); row = []; field = ""; }
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  if (rows.length < 2) return [];

  const headers = rows[0].map((header) => header.trim().toLowerCase());
  return rows.slice(1).map((cells) => {
    const entry = {};
    headers.forEach((header, index) => { entry[header] = (cells[index] || "").trim(); });
    return entry;
  });
}

function isSimpleRecordList(candidate) {
  return Array.isArray(candidate) && candidate.length > 0 && candidate.every((item) => (
    item && typeof item === "object" && (item.date || item.Date) && (item.description || item.Description)
  ));
}

function shortTitleFromDescription(description) {
  const firstPart = String(description).split(/[,:]/)[0].trim();
  return firstPart.length > 40 ? `${firstPart.slice(0, 40)}…` : firstPart || "Maintenance";
}

function mergeSimpleRecords(entries, vehicleId) {
  let added = 0;
  let skipped = 0;

  for (const entry of entries) {
    const date = String(entry.date || entry.Date || "").slice(0, 10);
    const description = String(entry.description || entry.Description || "").trim();
    if (!date || !description) { skipped += 1; continue; }

    const category = String(entry.category || entry.Category || "").trim();
    const odometerRaw = entry.odometer ?? entry.Odometer;
    const odometer = odometerRaw === null || odometerRaw === undefined || odometerRaw === "" ? "" : Number(odometerRaw);
    const costRaw = entry.cost ?? entry.Cost ?? entry.totalCost;
    const cost = costRaw === null || costRaw === undefined || costRaw === "" ? "" : Number(costRaw);

    const duplicate = state.maintenanceRecords.some((record) => (
      record.vehicleId === vehicleId && record.performedAt === date && record.notes === description
    ));
    if (duplicate) { skipped += 1; continue; }

    const record = {
      id: id("maint"),
      vehicleId,
      serviceType: shortTitleFromDescription(description),
      category,
      performedAt: date,
      odometer,
      totalCost: cost,
      notes: description,
      serviceCenterId: "",
      nextDueDate: "",
      nextDueMileage: ""
    };
    state.maintenanceRecords.push(record);
    enqueueSync(syncEventName("maintenance", "created"), record);
    added += 1;
  }

  const vehicle = getVehicle(vehicleId);
  if (vehicle) {
    const maxOdometer = state.maintenanceRecords
      .filter((record) => record.vehicleId === vehicleId && record.odometer !== "" && record.odometer !== null)
      .reduce((max, record) => Math.max(max, Number(record.odometer)), Number(vehicle.currentOdometer) || 0);
    vehicle.currentOdometer = maxOdometer;
  }

  return { added, skipped };
}

function isSimplyAutoFuelLog(entries) {
  return Array.isArray(entries) && entries.length > 0 && entries.every((entry) => (
    entry && typeof entry === "object" && "record type" in entry && "qty" in entry && "day" in entry && "year" in entry
  ));
}

// Imports a Simply Auto "Fuel_Log.csv" export: record type 0 = fill-up,
// 1 = service, 2 = repair or other expense (named in "record desc").
function mergeSimplyAutoRows(entries, vehicleId) {
  let added = 0;
  let skipped = 0;

  for (const entry of entries) {
    const day = String(entry.day || "").padStart(2, "0");
    const month = String(entry.month || "").padStart(2, "0");
    const year = entry.year;
    if (!year || !entry.month || !entry.day) { skipped += 1; continue; }
    const date = `${year}-${month}-${day}`;
    const odometer = num(entry.odometer) || "";
    const cost = num(entry["total cost"]) || "";
    const notes = String(entry.notes || "").trim();
    const type = String(entry["record type"] || "0").trim();
    const desc = String(entry["record desc"] || "").trim();

    if (type === "0" || type === "") {
      const duplicate = state.fuelLogs.some((log) => log.vehicleId === vehicleId && log.date === date && num(log.odometer) === num(odometer));
      if (duplicate) { skipped += 1; continue; }
      state.fuelLogs.push({
        id: id("fuel"),
        vehicleId,
        date,
        odometer,
        quantity: num(entry.qty),
        totalCost: cost,
        station: String(entry["filling station"] || "").trim(),
        partial: entry["partial tank"] === "1",
        missedFillUp: entry["missed fill up"] === "1",
        notes
      });
      added += 1;
    } else if (type === "1" || desc === "Service" || desc === "Repair") {
      const duplicate = state.maintenanceRecords.some((record) => record.vehicleId === vehicleId && record.performedAt === date && record.notes === notes);
      if (duplicate) { skipped += 1; continue; }
      state.maintenanceRecords.push({
        id: id("maint"),
        vehicleId,
        serviceType: shortTitleFromDescription(notes || desc),
        category: desc === "Repair" ? "Repair" : "Service",
        performedAt: date,
        odometer,
        totalCost: cost,
        notes,
        serviceCenterId: "",
        nextDueDate: "",
        nextDueMileage: ""
      });
      added += 1;
    } else {
      const duplicate = state.expenses.some((expense) => expense.vehicleId === vehicleId && expense.date === date && num(expense.totalCost) === num(cost));
      if (duplicate) { skipped += 1; continue; }
      state.expenses.push({
        id: id("exp"),
        vehicleId,
        expenseType: desc || "Other",
        date,
        odometer,
        totalCost: cost,
        vendor: "",
        notes
      });
      added += 1;
    }
  }

  const vehicle = getVehicle(vehicleId);
  if (vehicle) {
    const maxOdometer = [
      ...state.fuelLogs.filter((log) => log.vehicleId === vehicleId).map((log) => num(log.odometer)),
      ...state.maintenanceRecords.filter((record) => record.vehicleId === vehicleId).map((record) => num(record.odometer)),
      num(vehicle.currentOdometer)
    ];
    vehicle.currentOdometer = Math.max(...maxOdometer);
  }

  return { added, skipped };
}

function renderSelectOptions(select, includeBlank = false) {
  if (!select) return;
  const activeId = state.activeVehicleId || "";
  const options = [];
  if (includeBlank) options.push(`<option value="">None</option>`);
  for (const vehicle of state.vehicles) {
    options.push(`<option value="${esc(vehicle.id)}" ${vehicle.id === activeId ? "selected" : ""}>${esc(vehicleName(vehicle))}</option>`);
  }
  select.innerHTML = options.join("");
}

function renderVehicleSwitcher() {
  renderSelectOptions(els.vehicleSelect);
  els.vehicleSelect.hidden = state.vehicles.length === 0;
  els.vehicleSelect.disabled = state.vehicles.length < 2;
}

function renderDashboard() {
  const attention = attentionItems().filter((item) => item.status !== "healthy");
  els.attentionList.innerHTML = attention.length
    ? attention.slice(0, 5).map(attentionCard).join("") + (attention.length > 5 ? `<p class="hint">and ${attention.length - 5} more</p>` : "")
    : emptyState(state.reminders.length ? "Nothing is due. You're all caught up." : "No reminders yet. Add one so nothing slips.", state.reminders.length ? "" : "Add reminder", "reminderModal");

  const current = activeVehicle();
  const recent = state.maintenanceRecords
    .filter((record) => !current || record.vehicleId === current.id)
    .sort((a, b) => new Date(b.performedAt) - new Date(a.performedAt))
    .slice(0, 4);
  els.recentMaintenanceList.innerHTML = recent.length ? recent.map((record) => `
      <button class="list-row" type="button" data-edit-type="maintenance" data-edit-id="${esc(record.id)}">
        <span><strong>${esc(record.serviceType)}</strong><small>${formatDate(record.performedAt)}${num(record.odometer) ? `, ${distanceText(record.odometer)}` : ""}</small></span>
        <span class="amount">${currency(record.totalCost)}</span>
      </button>`).join("") : emptyState("No services logged for this vehicle.", "Log service", "maintenanceModal");

  document.getElementById("garageCard").hidden = state.vehicles.length < 2;
  els.vehicleStatusCards.innerHTML = state.vehicles.map((vehicle) => {
    const items = attentionItems(vehicle.id);
    const status = items.some((item) => item.status === "overdue") ? "overdue" : items.some((item) => item.status === "due-soon") ? "due-soon" : "healthy";
    return `
      <button class="list-row" type="button" data-activate-vehicle="${esc(vehicle.id)}" ${current && vehicle.id === current.id ? 'aria-current="true"' : ""}>
        ${vehicleIcon(vehicle)}
        <span><strong>${esc(vehicleName(vehicle))}</strong><small>${distanceText(vehicle.currentOdometer)}</small></span>
        ${statusPill(status, { healthy: "All clear" })}
      </button>`;
  }).join("");
}

function renderVehicles() {
  const current = activeVehicle();
  els.vehiclesViewList.innerHTML = state.vehicles.length ? state.vehicles.map((vehicle) => {
    const summary = vehicleSummary(vehicle);
    const isActive = current && current.id === vehicle.id;
    return `
      <article class="status-card">
        ${vehicle.photoId ? `<img class="card-photo" data-file-src="${esc(vehicle.photoId)}" alt="">` : ""}
        <div class="detail-row">
          <strong>${esc(vehicleName(vehicle))}</strong>
          ${isActive ? `<span class="status-pill status-healthy">Active</span>` : ""}
        </div>
        <p>${esc(vehicleModel(vehicle))}</p>
        <div class="meta-row">
          <span>${esc(vehicle.plate) || "No plate saved"}</span>
          <span>${distanceText(vehicle.currentOdometer)}</span>
        </div>
        <div class="meta-row">
          <span>${summary.latestRecord ? `Last service ${formatDate(summary.latestRecord.performedAt)}` : "No service logged"}</span>
        </div>
        ${actionButtons("vehicle", vehicle.id, isActive ? "" : `<button class="text-button" type="button" data-activate-vehicle="${esc(vehicle.id)}">Make active</button>`)}
      </article>`;
  }).join("") : emptyState("Your garage is empty.", "Add vehicle", "vehicleModal");
}

let maintenanceFilter = "all";
let maintenanceQuery = "";
let fuelTab = "fuel";

function sumCosts(records) {
  return records.reduce((total, record) => {
    const cost = Number(record.totalCost);
    return Number.isFinite(cost) ? total + cost : total;
  }, 0);
}

function renderMaintenanceInsights(records) {
  if (!els.maintenanceInsights) return;
  if (!records.length) {
    els.maintenanceInsights.innerHTML = "";
    return;
  }
  const serviceRecords = records.filter((record) => record.category === "Service");
  const repairRecords = records.filter((record) => record.category === "Repair");
  els.maintenanceInsights.innerHTML = `
    <div class="insight-card">
      <span>Total spent</span>
      <strong>${currency(sumCosts(records))}</strong>
      <small>${records.length} ${records.length === 1 ? "record" : "records"}</small>
    </div>
    <div class="insight-card">
      <span>Service</span>
      <strong>${currency(sumCosts(serviceRecords))}</strong>
      <small>${serviceRecords.length} ${serviceRecords.length === 1 ? "record" : "records"}</small>
    </div>
    <div class="insight-card">
      <span>Repairs</span>
      <strong>${currency(sumCosts(repairRecords))}</strong>
      <small>${repairRecords.length} ${repairRecords.length === 1 ? "record" : "records"}</small>
    </div>
  `;
}

function receiptButton(item, label = "Receipt") {
  return item.attachmentId ? `<button class="text-button" type="button" data-view-file="${esc(item.attachmentId)}">${label}</button>` : "";
}

function maintenanceCard(record) {
  const center = getServiceCenter(record.serviceCenterId);
  const next = [record.nextDueDate && formatDate(record.nextDueDate), num(record.nextDueMileage) && distanceText(record.nextDueMileage)].filter(Boolean).join(" or ");
  // Imported records reuse the start of the note as the title; don't say it twice.
  const showNotes = record.notes && record.notes !== record.serviceType;
  return `
    <article class="list-card">
      <div class="detail-row">
        <strong>${esc(record.serviceType)}</strong>
        <span class="amount">${currency(record.totalCost)}</span>
      </div>
      <div class="meta-row">
        <span>${[formatDate(record.performedAt), num(record.odometer) ? distanceText(record.odometer) : "", center ? esc(center.name) : ""].filter(Boolean).join(", ")}</span>
        ${record.category === "Repair" ? `<span class="status-pill status-soon">Repair</span>` : ""}
      </div>
      ${showNotes ? `<p>${esc(record.notes)}</p>` : ""}
      ${next ? `<p class="hint">Next due ${next}</p>` : ""}
      ${actionButtons("maintenance", record.id, receiptButton(record))}
    </article>`;
}

function renderMaintenance() {
  const current = activeVehicle();
  const records = [...state.maintenanceRecords]
    .filter((record) => !current || record.vehicleId === current.id)
    .sort((a, b) => new Date(b.performedAt) - new Date(a.performedAt));

  renderMaintenanceInsights(records);

  if (els.maintenanceFilters) {
    const counts = {
      all: records.length,
      Service: records.filter((record) => record.category === "Service").length,
      Repair: records.filter((record) => record.category === "Repair").length
    };
    els.maintenanceFilters.innerHTML = [
      { key: "all", label: "All" },
      { key: "Service", label: "Service" },
      { key: "Repair", label: "Repair" }
    ].map(({ key, label }) => `
      <button class="chip ${maintenanceFilter === key ? "active" : ""}" type="button" data-maintenance-filter="${key}">
        ${label} <span class="chip-count">${counts[key]}</span>
      </button>
    `).join("");
  }

  const query = maintenanceQuery.trim().toLowerCase();
  const filtered = records.filter((record) => (
    (maintenanceFilter === "all" || record.category === maintenanceFilter)
    && (!query || [record.serviceType, record.notes, getServiceCenter(record.serviceCenterId)?.name].join(" ").toLowerCase().includes(query))
  ));

  if (!filtered.length) {
    els.maintenanceViewList.innerHTML = records.length
      ? emptyState("No records match.")
      : emptyState("No services logged for this vehicle.", "Log service", "maintenanceModal");
    return;
  }

  const groups = [];
  for (const record of filtered) {
    const year = (record.performedAt || "").slice(0, 4) || "Undated";
    const group = groups[groups.length - 1];
    if (group && group.year === year) {
      group.records.push(record);
    } else {
      groups.push({ year, records: [record] });
    }
  }

  els.maintenanceViewList.innerHTML = groups.map((group) => `
    <div class="year-group">
      <div class="year-header">
        <h4>${esc(group.year)}</h4>
        <span>${group.records.length} ${group.records.length === 1 ? "record" : "records"}, ${currency(sumCosts(group.records))}</span>
      </div>
      ${group.records.map(maintenanceCard).join("")}
    </div>
  `).join("");
}

function renderReminders() {
  const current = activeVehicle();
  const reminders = [...state.reminders]
    .filter((reminder) => !current || reminder.vehicleId === current.id)
    .map((reminder) => ({ ...reminder, computedStatus: computeReminderStatus(reminder) }))
    .sort((a, b) => {
      const order = { overdue: 0, "due-soon": 1, healthy: 2 };
      return order[a.computedStatus] - order[b.computedStatus];
    });

  els.remindersViewList.innerHTML = reminders.length ? reminders.map((reminder) => {
    const progress = reminderProgress(reminder);
    const repeats = reminder.recurring
      ? [num(reminder.intervalDays) && `${num(reminder.intervalDays)} days`, num(reminder.intervalMileage) && distanceText(reminder.intervalMileage)].filter(Boolean).join(" or ")
      : "";
    return `
    <article class="list-card">
      <div class="detail-row">
        <strong>${esc(reminder.title)}</strong>
        ${statusPill(reminder.computedStatus)}
      </div>
      <p>${dueText(reminder)}</p>
      <div class="meta-row">
        <span>${[
          reminder.dueDate && formatDate(reminder.dueDate),
          num(reminder.dueMileage) && `at ${distanceText(reminder.dueMileage)}`,
          repeats && `repeats every ${repeats}`,
          reminder.snoozedUntil && reminder.snoozedUntil >= TODAY && `snoozed until ${formatDate(reminder.snoozedUntil)}`
        ].filter(Boolean).join(", ")}</span>
      </div>
      ${progress === null ? "" : `<div class="progress-track"><div class="progress-fill ${reminder.computedStatus === "overdue" ? "progress-overdue" : reminder.computedStatus === "due-soon" ? "progress-warn" : ""}" style="width:${Math.round(progress * 100)}%"></div></div>`}
      ${actionButtons("reminder", reminder.id, `
        <button class="text-button" type="button" data-log-reminder="${esc(reminder.id)}">Log service</button>
        <button class="text-button" type="button" data-complete-reminder="${esc(reminder.id)}">Mark done</button>
        ${reminder.computedStatus === "healthy" ? "" : `<button class="text-button" type="button" data-snooze-reminder="${esc(reminder.id)}">Snooze a week</button>`}`)}
    </article>`;
  }).join("") : emptyState("No reminders for this vehicle.", "Add reminder", "reminderModal");
}

function renderServiceCenters() {
  els.serviceCentersViewList.innerHTML = state.serviceCenters.length ? state.serviceCenters.map((center) => {
    const dial = String(center.phone || "").replace(/[^\d+]/g, "");
    return `
    <article class="list-card">
      <strong>${esc(center.name)}</strong>
      <div class="meta-row">
        <span>${[esc(center.phone), esc(center.addressText)].filter(Boolean).join(", ") || "No contact details saved"}</span>
      </div>
      ${center.notes ? `<p>${esc(center.notes)}</p>` : ""}
      ${actionButtons("serviceCenter", center.id, `
        ${dial ? `<a class="text-button" href="tel:${dial}">Call</a>` : ""}
        ${center.addressText ? `<a class="text-button" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${center.name} ${center.addressText}`)}" target="_blank" rel="noopener">Directions</a>` : ""}`)}
    </article>`;
  }).join("") : emptyState("Save a shop you trust so it's quicker to log a service.", "Add center", "serviceCenterModal");
}

function renderFuel() {
  if (!els.fuelViewList) return;
  const current = activeVehicle();
  const logs = current ? enrichedFuelLogs(current.id).slice().reverse() : [];

  if (els.fuelInsights) {
    const stats = current ? computeStats(current.id, "all") : null;
    els.fuelInsights.innerHTML = stats && stats.fillUps ? `
      <div class="insight-card">
        <span>Economy</span>
        <strong>${stats.avgEff ? `${stats.avgEff.toFixed(1)} ${state.user.unitDistance}/L` : "-"}</strong>
        <small>${stats.fillUps} fill-ups</small>
      </div>
      <div class="insight-card">
        <span>Avg price</span>
        <strong>${currency(stats.avgPricePerUnit)}</strong>
        <small>per litre</small>
      </div>
      <div class="insight-card">
        <span>Fuel spend</span>
        <strong>${currency(stats.fuelCost)}</strong>
        <small>${stats.fuelQty.toFixed(1)} L total</small>
      </div>
    ` : "";
  }

  const expenseCount = current ? state.expenses.filter((expense) => expense.vehicleId === current.id).length : 0;
  document.getElementById("fuelTabs").innerHTML = [["fuel", "Fill-ups", logs.length], ["expenses", "Other expenses", expenseCount]].map(([key, label, count]) => `
    <button class="chip ${fuelTab === key ? "active" : ""}" type="button" aria-pressed="${fuelTab === key}" data-fuel-tab="${key}">${label} <span class="chip-count">${count}</span></button>`).join("");
  els.fuelViewList.hidden = fuelTab !== "fuel";
  els.expensesViewList.hidden = fuelTab !== "expenses";
  els.fuelInsights.hidden = fuelTab !== "fuel";
  const addButton = document.getElementById("fuelAddButton");
  addButton.textContent = fuelTab === "fuel" ? "Add fill-up" : "Add expense";
  addButton.dataset.openModal = fuelTab === "fuel" ? "fuelModal" : "expenseModal";

  els.fuelViewList.innerHTML = logs.length ? logs.map((log) => `
    <article class="list-card">
      <div class="detail-row">
        <strong>${num(log.quantity).toFixed(2)} L${log.partial ? ` <span class="status-pill status-soon">Partial</span>` : ""}</strong>
        <span>${currency(log.totalCost)}</span>
      </div>
      <div class="meta-row">
        <span>${formatDate(log.date)}, ${distanceText(log.odometer)}</span>
        <span>${log.efficiency !== null ? `${log.efficiency.toFixed(2)} ${state.user.unitDistance}/L` : log.distance > 0 ? `+${distanceText(log.distance)}` : ""}</span>
      </div>
      <div class="meta-row">
        <span>${esc(log.station)}</span>
        <span>${num(log.quantity) ? `${currency(num(log.totalCost) / num(log.quantity))}/L` : ""}</span>
      </div>
      ${log.notes ? `<p>${esc(log.notes)}</p>` : ""}
      ${actionButtons("fuel", log.id)}
    </article>
  `).join("") : emptyState("No fill-ups yet. Two full tanks are enough to see your fuel economy.", "Add fill-up", "fuelModal");

  if (els.expensesViewList) {
    const expenses = state.expenses
      .filter((expense) => !current || expense.vehicleId === current.id)
      .sort((a, b) => (a.date < b.date ? 1 : -1));
    els.expensesViewList.innerHTML = expenses.length ? expenses.map((expense) => `
      <article class="list-card">
        <div class="detail-row">
          <strong>${esc(expense.expenseType || "Expense")}</strong>
          <span>${currency(expense.totalCost)}</span>
        </div>
        <div class="meta-row">
          <span>${formatDate(expense.date)}${num(expense.odometer) ? `, ${distanceText(expense.odometer)}` : ""}</span>
          <span>${esc(expense.vendor) || ""}</span>
        </div>
        ${expense.notes ? `<p>${esc(expense.notes)}</p>` : ""}
        ${actionButtons("expense", expense.id, receiptButton(expense))}
      </article>
    `).join("") : emptyState("Track tyres, insurance, tax, tolls, parking and fines here.", "Add expense", "expenseModal");
  }
}

function statRow(label, value) {
  return `<div class="stat-row"><span>${label}</span><strong>${value}</strong></div>`;
}

function renderStats() {
  if (!els.statsContent) return;
  const current = activeVehicle();
  if (els.statsRangeSelect) els.statsRangeSelect.value = state.statsRange || "all";

  if (!current) {
    els.statsRangeCaption.textContent = "";
    document.getElementById("statsCharts").innerHTML = "";
    els.statsContent.innerHTML = emptyState("Add a vehicle to see statistics.", "Add vehicle", "vehicleModal");
    return;
  }

  const stats = computeStats(current.id, state.statsRange || "all");
  els.statsRangeCaption.textContent = stats.firstDate
    ? `${vehicleName(current)}, ${formatDate(stats.firstDate)} to ${formatDate(stats.lastDate)}`
    : `${vehicleName(current)}, no records in this period`;
  renderCharts(current, state.statsRange || "all", stats);

  const unit = state.user.unitDistance;
  // Per-distance costs are small, so keep decimals even for LKR.
  const perUnit = (value) => new Intl.NumberFormat(undefined, { style: "currency", currency: state.user.currency || "LKR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num(value));
  const fixed = (value, digits = 2) => Number(value || 0).toFixed(digits);
  els.statsContent.innerHTML = `
    <article class="surface section-card stats-group">
      <h3>Totals</h3>
      ${statRow("Distance", distanceText(stats.distance))}
      ${statRow("Fill-ups", stats.fillUps)}
      ${statRow("Fuel", `${fixed(stats.fuelQty, 1)} L`)}
      ${statRow("Fuel cost", currency(stats.fuelCost))}
      ${statRow("Services", stats.services)}
      ${statRow("Service cost", currency(stats.serviceCost))}
      ${statRow("Other expenses", currency(stats.otherCost))}
      ${statRow("Total cost", currency(stats.totalCost))}
      ${statRow(`Cost per ${unit}`, perUnit(stats.costPerKm))}
    </article>
    <article class="surface section-card stats-group">
      <h3>Fuel</h3>
      ${statRow("Average economy", `${fixed(stats.avgEff)} ${unit}/L`)}
      ${statRow("Distance between fill-ups", distanceText(Math.round(stats.avgGap)))}
      ${statRow("Litres per fill-up", `${fixed(stats.qtyPerFillUp, 1)} L`)}
      ${statRow("Cost per fill-up", currency(stats.costPerFillUp))}
      ${statRow("Average price per litre", currency(stats.avgPricePerUnit))}
      ${statRow("Fill-ups per month", fixed(stats.fillUpsPerMonth, 1))}
      ${statRow(`Fuel cost per ${unit}`, perUnit(stats.fuelCostPerKm))}
      ${statRow("Fuel cost per day", currency(stats.fuelCostPerDay))}
      ${statRow("Fuel cost per month", currency(stats.fuelCostPerMonth))}
    </article>
    <article class="surface section-card stats-group">
      <h3>Service</h3>
      ${statRow(`Service cost per ${unit}`, perUnit(stats.serviceCostPerKm))}
      ${statRow("Service cost per day", currency(stats.serviceCostPerDay))}
    </article>
    <article class="surface section-card stats-group">
      <h3>Other expenses</h3>
      ${statRow(`Other cost per ${unit}`, perUnit(stats.otherCostPerKm))}
      ${statRow("Other cost per day", currency(stats.otherCostPerDay))}
    </article>
  `;
}

function render() {
  if (els.currencySelect) els.currencySelect.value = state.user.currency || "LKR";
  if (els.unitSelect) els.unitSelect.value = state.user.unitDistance || "km";
  renderVehicleHero();
  renderVehicleSwitcher();
  renderDashboard();
  renderVehicles();
  renderMaintenance();
  renderFuel();
  renderStats();
  renderReminders();
  renderServiceCenters();
  renderTrips();
  renderDocuments();
  renderResale();
  applyAppearance();
  document.getElementById("demoBanner").hidden = !state.isDemo;
  hydrateFiles(document);
  updateAppBadge();

  document.querySelectorAll(".view").forEach((view) => {
    view.classList.toggle("active", view.dataset.view === state.activeView);
  });
  for (const selector of [".nav-item", ".tab-item"]) {
    const items = [...document.querySelectorAll(selector)];
    // Views reached through the More menu light up "More".
    const target = items.some((item) => item.dataset.nav === state.activeView) ? state.activeView : "more";
    items.forEach((item) => {
      const active = item.dataset.nav === target;
      item.classList.toggle("active", active);
      if (active) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });
  }
}

function showView(view) {
  const exists = document.querySelector(`.view[data-view="${CSS.escape(view)}"]`);
  state.activeView = exists ? view : "dashboard";
  saveState();
  render();
  window.scrollTo(0, 0);
}

function modalIsOpen() {
  return !els.modalRoot.classList.contains("hidden");
}

// Views and modals get history entries so the phone's back button works.
function navigate(view) {
  if (modalIsOpen()) {
    hideModal();
    history.replaceState({ view }, "");
  } else if (view !== state.activeView) {
    history.pushState({ view }, "");
  }
  showView(view);
}

let modalReturnFocus = null;

function openModal(templateId, title, context = null) {
  const template = document.getElementById(templateId);
  if (!template) return;
  if (!modalIsOpen()) {
    modalReturnFocus = document.activeElement;
    history.pushState({ view: state.activeView, modal: true }, "");
  }
  modalContext = context;
  hideToastAfter(0);
  els.modalTitle.textContent = title;
  els.modalContent.innerHTML = "";
  els.modalContent.appendChild(template.content.cloneNode(true));
  els.modalRoot.classList.remove("hidden");
  document.body.classList.add("modal-open");

  els.modalContent.querySelectorAll('select[name="vehicleId"]').forEach((select) => renderSelectOptions(select));

  const centerSelect = els.modalContent.querySelector('select[name="serviceCenterId"]');
  if (centerSelect) {
    centerSelect.innerHTML = `<option value="">None</option>${state.serviceCenters.map((center) => `<option value="${esc(center.id)}">${esc(center.name)}</option>`).join("")}`;
  }

  const dateInput = els.modalContent.querySelector('input[name="performedAt"], input[name="date"]');
  if (dateInput) dateInput.value = TODAY;

  populateModalForm(context);
  if (context?.mode === "edit") {
    els.modalContent.querySelectorAll("[data-create-only]").forEach((element) => element.remove());
    els.modalContent.querySelectorAll("details").forEach((element) => { element.open = true; });
  }

  bindModalForms();
  enhanceModal();
  const panel = els.modalRoot.querySelector(".modal-panel");
  panel.scrollTop = 0;
  panel.focus({ preventScroll: true });
}

function hideModal() {
  els.modalRoot.classList.add("hidden");
  els.modalContent.innerHTML = "";
  document.body.classList.remove("modal-open");
  modalContext = null;
  if (modalReturnFocus?.isConnected) modalReturnFocus.focus({ preventScroll: true });
}

function closeModal() {
  if (!modalIsOpen()) return;
  hideModal();
  if (history.state?.modal) history.back();
}

function populateModalForm(context) {
  if (!context) return;
  const form = els.modalContent.querySelector("form");
  if (!form || !context.values) return;

  Object.entries(context.values).forEach(([key, value]) => {
    const field = form.elements.namedItem(key);
    if (!field) return;
    if (field.type === "checkbox") field.checked = Boolean(value);
    else field.value = value ?? "";
  });

  const submitButton = form.querySelector('button[type="submit"]');
  if (submitButton && context.submitLabel) submitButton.textContent = context.submitLabel;
}

function requireVehicles() {
  if (state.vehicles.length) return true;
  openModal("vehicleModal", "Add vehicle");
  showToast("Add a vehicle first.");
  return false;
}

function upsertVehicle(vehicle) {
  const existing = getVehicle(vehicle.id);
  if (existing) {
    state.vehicles = replaceById(state.vehicles, vehicle);
    enqueueSync(syncEventName("vehicle", "updated"), vehicle);
  } else {
    state.vehicles.unshift(vehicle);
    state.activeVehicleId = vehicle.id;
    enqueueSync(syncEventName("vehicle", "created"), vehicle);
  }
}

function upsertMaintenanceRecord(record) {
  const existing = getMaintenanceRecord(record.id);
  if (existing) {
    state.maintenanceRecords = replaceById(state.maintenanceRecords, record);
    enqueueSync(syncEventName("maintenance", "updated"), record);
  } else {
    state.maintenanceRecords.unshift(record);
    enqueueSync(syncEventName("maintenance", "created"), record);
  }

  const vehicle = getVehicle(record.vehicleId);
  if (vehicle && record.odometer !== "" && record.odometer !== null) {
    vehicle.currentOdometer = Math.max(Number(vehicle.currentOdometer), Number(record.odometer));
  }
}

function updateVehicleOdometer(vehicleId, odometer) {
  const vehicle = getVehicle(vehicleId);
  if (vehicle && num(odometer) > 0) {
    vehicle.currentOdometer = Math.max(num(vehicle.currentOdometer), num(odometer));
  }
}

function upsertFuelLog(log) {
  const existing = getFuelLog(log.id);
  if (existing) {
    state.fuelLogs = replaceById(state.fuelLogs, log);
    enqueueSync(syncEventName("fuel", "updated"), log);
  } else {
    state.fuelLogs.unshift(log);
    enqueueSync(syncEventName("fuel", "created"), log);
  }
  updateVehicleOdometer(log.vehicleId, log.odometer);
}

function upsertExpense(expense) {
  const existing = getExpense(expense.id);
  if (existing) {
    state.expenses = replaceById(state.expenses, expense);
    enqueueSync(syncEventName("expense", "updated"), expense);
  } else {
    state.expenses.unshift(expense);
    enqueueSync(syncEventName("expense", "created"), expense);
  }
  updateVehicleOdometer(expense.vehicleId, expense.odometer);
}

function upsertReminder(reminder) {
  const existing = getReminder(reminder.id);
  if (existing) {
    state.reminders = replaceById(state.reminders, reminder);
    enqueueSync(syncEventName("reminder", "updated"), reminder);
  } else {
    state.reminders.unshift(reminder);
    enqueueSync(syncEventName("reminder", "created"), reminder);
  }
}

function upsertServiceCenter(center) {
  const existing = getServiceCenter(center.id);
  if (existing) {
    state.serviceCenters = replaceById(state.serviceCenters, center);
    enqueueSync(syncEventName("serviceCenter", "updated"), center);
  } else {
    state.serviceCenters.unshift(center);
    enqueueSync(syncEventName("serviceCenter", "created"), center);
  }
}

function editItem(type, itemId) {
  const config = {
    vehicle: {
      templateId: "vehicleModal",
      title: "Edit vehicle",
      item: getVehicle(itemId),
      submitLabel: "Save changes",
      values: (vehicle) => ({
        vehicleType: vehicle.vehicleType || "Car",
        photoId: vehicle.photoId,
        nickname: vehicle.nickname,
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        plate: vehicle.plate,
        fuelType: vehicle.fuelType,
        purchaseDate: vehicle.purchaseDate,
        currentOdometer: vehicle.currentOdometer,
        defaultIntervalDays: vehicle.defaultServiceIntervals?.days,
        defaultIntervalMileage: vehicle.defaultServiceIntervals?.mileage
      })
    },
    maintenance: {
      templateId: "maintenanceModal",
      title: "Edit maintenance",
      item: getMaintenanceRecord(itemId),
      submitLabel: "Save changes",
      values: (record) => ({ ...record })
    },
    fuel: {
      templateId: "fuelModal",
      title: "Edit fill-up",
      item: getFuelLog(itemId),
      submitLabel: "Save changes",
      values: (log) => ({ ...log })
    },
    expense: {
      templateId: "expenseModal",
      title: "Edit expense",
      item: getExpense(itemId),
      submitLabel: "Save changes",
      values: (expense) => ({ ...expense })
    },
    trip: {
      templateId: "tripModal",
      title: "Edit trip",
      item: state.trips.find((trip) => trip.id === itemId),
      submitLabel: "Save changes",
      values: (trip) => ({ ...trip })
    },
    document: {
      templateId: "documentModal",
      title: "Edit document",
      item: state.documents.find((entry) => entry.id === itemId),
      submitLabel: "Save changes",
      values: (entry) => ({ ...entry })
    },
    reminder: {
      templateId: "reminderModal",
      title: "Edit reminder",
      item: getReminder(itemId),
      submitLabel: "Save changes",
      values: (reminder) => ({ ...reminder })
    },
    serviceCenter: {
      templateId: "serviceCenterModal",
      title: "Edit service center",
      item: getServiceCenter(itemId),
      submitLabel: "Save changes",
      values: (center) => ({ ...center })
    }
  }[type];

  if (!config || !config.item) return;
  openModal(config.templateId, config.title, {
    mode: "edit",
    type,
    itemId,
    submitLabel: config.submitLabel,
    values: config.values(config.item)
  });
}

let pendingUndo = null;

function deleteItem(type, itemId) {
  const labelMap = {
    vehicle: "vehicle",
    maintenance: "maintenance record",
    fuel: "fill-up",
    expense: "expense",
    reminder: "reminder",
    trip: "trip",
    document: "document",
    serviceCenter: "service center"
  };

  const snapshot = {
    vehicles: state.vehicles,
    maintenanceRecords: state.maintenanceRecords,
    fuelLogs: state.fuelLogs,
    expenses: state.expenses,
    reminders: state.reminders,
    serviceCenters: state.serviceCenters,
    trips: state.trips,
    documents: state.documents,
    odometerReadings: state.odometerReadings,
    activeVehicleId: state.activeVehicleId
  };

  if (type === "vehicle") {
    if (!window.confirm("Delete this vehicle and all of its records and reminders?")) return;
    state.vehicles = state.vehicles.filter((vehicle) => vehicle.id !== itemId);
    state.maintenanceRecords = state.maintenanceRecords.filter((record) => record.vehicleId !== itemId);
    state.reminders = state.reminders.filter((reminder) => reminder.vehicleId !== itemId);
    state.fuelLogs = state.fuelLogs.filter((log) => log.vehicleId !== itemId);
    state.expenses = state.expenses.filter((expense) => expense.vehicleId !== itemId);
    state.trips = state.trips.filter((trip) => trip.vehicleId !== itemId);
    state.documents = state.documents.filter((entry) => entry.vehicleId !== itemId);
    state.odometerReadings = state.odometerReadings.filter((entry) => entry.vehicleId !== itemId);
    if (state.activeVehicleId === itemId) {
      state.activeVehicleId = state.vehicles[0]?.id || null;
    }
  }

  if (type === "maintenance") {
    state.maintenanceRecords = state.maintenanceRecords.filter((record) => record.id !== itemId);
  }

  if (type === "trip") {
    state.trips = state.trips.filter((trip) => trip.id !== itemId);
  }

  if (type === "document") {
    state.documents = state.documents.filter((entry) => entry.id !== itemId);
  }

  if (type === "fuel") {
    state.fuelLogs = state.fuelLogs.filter((log) => log.id !== itemId);
  }

  if (type === "expense") {
    state.expenses = state.expenses.filter((expense) => expense.id !== itemId);
  }

  if (type === "reminder") {
    state.reminders = state.reminders.filter((reminder) => reminder.id !== itemId);
  }

  if (type === "serviceCenter") {
    state.serviceCenters = state.serviceCenters.filter((center) => center.id !== itemId);
    state.maintenanceRecords = state.maintenanceRecords.map((record) => (
      record.serviceCenterId === itemId ? { ...record, serviceCenterId: "" } : record
    ));
  }

  pendingUndo = snapshot;
  enqueueSync(syncEventName(type, "deleted"), { id: itemId });
  saveState();
  render();
  showUndoToast(`${labelMap[type][0].toUpperCase()}${labelMap[type].slice(1)} deleted.`);
}

function undoDelete() {
  if (!pendingUndo) return;
  Object.assign(state, pendingUndo);
  pendingUndo = null;
  saveState();
  render();
  showToast("Undone.");
}

async function exportData() {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: "Wahane",
    version: 2,
    data: state,
    files: await exportFiles()
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `wahane-export-${TODAY}.json`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("Backup exported.");
}

function importData(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.addEventListener("load", async () => {
    try {
      let parsed = null;
      try {
        parsed = JSON.parse(reader.result);
      } catch {
        parsed = parseCsvRecords(String(reader.result));
      }

      if (isSimplyAutoFuelLog(parsed)) {
        const vehicle = activeVehicle();
        if (!vehicle) {
          showToast("Add a vehicle first, then import its records.");
          return;
        }
        if (!window.confirm(`Import ${parsed.length} Simply Auto records into "${vehicleName(vehicle)}"? Existing data is kept.`)) return;
        const { added, skipped } = mergeSimplyAutoRows(parsed, vehicle.id);
        saveState();
        render();
        showToast(`${added} records imported${skipped ? `, ${skipped} skipped (duplicates or incomplete)` : ""}.`);
        return;
      }

      if (isSimpleRecordList(parsed)) {
        const vehicle = activeVehicle();
        if (!vehicle) {
          showToast("Add a vehicle first, then import its records.");
          return;
        }
        if (!window.confirm(`Add ${parsed.length} maintenance records to "${vehicleName(vehicle)}"? Existing data is kept.`)) return;
        const { added, skipped } = mergeSimpleRecords(parsed, vehicle.id);
        saveState();
        render();
        showToast(`${added} records imported${skipped ? `, ${skipped} skipped (duplicates or incomplete)` : ""}.`);
        return;
      }

      if (!window.confirm("This looks like a full backup. Importing will replace the current local data on this device. Continue?")) return;
      const nextState = normalizeImportedState(parsed.data || parsed);
      await importFiles(parsed.files);
      state = { ...nextState, activeView: state.activeView };
      saveState();
      render();
      showToast("Backup restored.");
    } catch (error) {
      showToast(error.message || "Could not import that file.");
    } finally {
      els.importDataInput.value = "";
    }
  });
  reader.readAsText(file);
}

function bindModalForms() {
  const vehicleForm = document.getElementById("vehicleForm");
  if (vehicleForm) {
    vehicleForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(vehicleForm);
      const isEdit = modalContext?.mode === "edit";
      const previous = getVehicle(modalContext?.itemId);
      const vehicle = {
        ...previous,
        id: modalContext?.itemId || id("vehicle"),
        ownerId: state.user.id,
        vehicleType: data.get("vehicleType"),
        photoId: data.get("photoId"),
        nickname: data.get("nickname").trim(),
        make: data.get("make").trim(),
        model: data.get("model").trim(),
        year: Number(data.get("year")) || "",
        plate: data.get("plate"),
        fuelType: data.get("fuelType"),
        purchaseDate: data.get("purchaseDate"),
        currentOdometer: Number(data.get("currentOdometer")),
        defaultServiceIntervals: {
          days: Number(data.get("defaultIntervalDays") || 0),
          mileage: Number(data.get("defaultIntervalMileage") || 0)
        },
        status: "healthy"
      };
      if (!isEdit || num(previous?.currentOdometer) !== vehicle.currentOdometer) recordOdometer(vehicle.id, vehicle.currentOdometer);
      upsertVehicle(vehicle);
      if (!isEdit) addFirstOilChange(vehicle, data.get("lastServiceDate"), data.get("lastServiceOdometer"));
      saveState();
      render();
      closeModal();
      showToast(isEdit ? "Vehicle updated." : "Vehicle added.");
    });
  }

  const maintenanceForm = document.getElementById("maintenanceForm");
  if (maintenanceForm) {
    maintenanceForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(maintenanceForm);
      const isEdit = modalContext?.mode === "edit";
      const record = {
        ...getMaintenanceRecord(modalContext?.itemId),
        id: modalContext?.itemId || id("maint"),
        vehicleId: data.get("vehicleId"),
        serviceType: data.get("serviceType"),
        category: data.get("category") || "",
        performedAt: data.get("performedAt"),
        odometer: data.get("odometer") === "" ? "" : Number(data.get("odometer")),
        totalCost: data.get("totalCost"),
        notes: data.get("notes"),
        serviceCenterId: data.get("serviceCenterId"),
        nextDueDate: data.get("nextDueDate"),
        nextDueMileage: data.get("nextDueMileage"),
        attachmentId: data.get("attachmentId")
      };
      upsertMaintenanceRecord(record);
      if (!isEdit) updateRemindersFromService(record, modalContext?.reminderId);
      saveState();
      render();
      closeModal();
      showToast(isEdit ? "Service updated." : "Service saved.");
    });
  }

  const fuelForm = document.getElementById("fuelForm");
  if (fuelForm) {
    fuelForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(fuelForm);
      const isEdit = modalContext?.mode === "edit";
      const log = {
        ...getFuelLog(modalContext?.itemId),
        id: modalContext?.itemId || id("fuel"),
        vehicleId: data.get("vehicleId"),
        date: data.get("date"),
        odometer: Number(data.get("odometer")),
        quantity: Number(data.get("quantity")),
        totalCost: data.get("totalCost") === "" ? "" : Number(data.get("totalCost")),
        station: data.get("station"),
        partial: data.get("partial") === "on",
        missedFillUp: data.get("missedFillUp") === "on",
        notes: data.get("notes")
      };
      upsertFuelLog(log);
      saveState();
      render();
      closeModal();
      showToast(isEdit ? "Fill-up updated." : "Fill-up added.");
    });
  }

  const expenseForm = document.getElementById("expenseForm");
  if (expenseForm) {
    expenseForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(expenseForm);
      const isEdit = modalContext?.mode === "edit";
      const expense = {
        ...getExpense(modalContext?.itemId),
        id: modalContext?.itemId || id("exp"),
        vehicleId: data.get("vehicleId"),
        expenseType: data.get("expenseType"),
        date: data.get("date"),
        odometer: data.get("odometer") === "" ? "" : Number(data.get("odometer")),
        totalCost: Number(data.get("totalCost")),
        vendor: data.get("vendor"),
        attachmentId: data.get("attachmentId"),
        notes: data.get("notes")
      };
      upsertExpense(expense);
      saveState();
      render();
      closeModal();
      showToast(isEdit ? "Expense updated." : "Expense added.");
    });
  }

  const reminderForm = document.getElementById("reminderForm");
  if (reminderForm) {
    reminderForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(reminderForm);
      const isEdit = modalContext?.mode === "edit";
      const reminder = {
        ...getReminder(modalContext?.itemId),
        id: modalContext?.itemId || id("rem"),
        vehicleId: data.get("vehicleId"),
        title: data.get("title"),
        relatedServiceType: data.get("relatedServiceType"),
        dueDate: data.get("dueDate"),
        dueMileage: data.get("dueMileage"),
        status: "healthy",
        leadTime: data.get("leadTime") === "" ? 7 : Number(data.get("leadTime")),
        snoozedUntil: data.get("snoozedUntil"),
        recurring: data.get("recurring") === "on",
        intervalDays: Number(data.get("intervalDays") || 0),
        intervalMileage: Number(data.get("intervalMileage") || 0),
        lastDoneDate: getReminder(modalContext?.itemId)?.lastDoneDate || "",
        lastDoneMileage: getReminder(modalContext?.itemId)?.lastDoneMileage || ""
      };
      upsertReminder(reminder);
      saveState();
      render();
      closeModal();
      showToast(isEdit ? "Reminder updated." : "Reminder added.");
    });
  }

  const serviceCenterForm = document.getElementById("serviceCenterForm");
  if (serviceCenterForm) {
    serviceCenterForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(serviceCenterForm);
      const isEdit = modalContext?.mode === "edit";
      const center = {
        ...getServiceCenter(modalContext?.itemId),
        id: modalContext?.itemId || id("center"),
        ownerId: state.user.id,
        name: data.get("name"),
        phone: data.get("phone"),
        addressText: data.get("addressText"),
        notes: data.get("notes")
      };
      upsertServiceCenter(center);
      saveState();
      render();
      closeModal();
      showToast(isEdit ? "Service center updated." : "Service center added.");
    });
  }
}

// Moves a repeating reminder on to its next cycle, counted from when the work
// was actually done.
function rollReminder(reminder, doneDate, doneOdometer) {
  reminder.lastDoneDate = doneDate;
  reminder.lastDoneMileage = num(doneOdometer) || "";
  reminder.dueDate = num(reminder.intervalDays) ? addDays(doneDate, num(reminder.intervalDays)) : "";
  reminder.dueMileage = num(reminder.intervalMileage) && num(doneOdometer) ? num(doneOdometer) + num(reminder.intervalMileage) : "";
  reminder.snoozedUntil = "";
}

function isRepeating(reminder) {
  return Boolean(reminder.recurring && (num(reminder.intervalDays) || num(reminder.intervalMileage)));
}

// Keeps reminders in step with logged work: one reminder per kind of service,
// instead of a new follow-up each time.
function updateRemindersFromService(record, reminderId = "") {
  const type = record.serviceType.trim().toLowerCase();
  const reminder = getReminder(reminderId) || state.reminders.find((item) => (
    item.vehicleId === record.vehicleId
    && [item.relatedServiceType, item.title].some((name) => String(name || "").trim().toLowerCase() === type)
  ));
  const hasNext = record.nextDueDate || record.nextDueMileage;

  if (!reminder) {
    if (!hasNext) return;
    state.reminders.unshift({
      id: id("rem"),
      vehicleId: record.vehicleId,
      title: record.serviceType,
      relatedServiceType: record.serviceType,
      dueDate: record.nextDueDate,
      dueMileage: record.nextDueMileage,
      status: "healthy",
      leadTime: 14,
      snoozedUntil: "",
      lastDoneDate: record.performedAt,
      lastDoneMileage: record.odometer
    });
    return;
  }

  // Back-filling an older service must not undo a newer one.
  if (reminder.lastDoneDate && record.performedAt < reminder.lastDoneDate) return;
  const odometer = record.odometer || (record.performedAt === TODAY ? getVehicle(record.vehicleId)?.currentOdometer : "");
  if (hasNext) {
    rollReminder(reminder, record.performedAt, odometer);
    reminder.dueDate = record.nextDueDate;
    reminder.dueMileage = record.nextDueMileage;
  } else if (isRepeating(reminder)) {
    rollReminder(reminder, record.performedAt, odometer);
  } else if (reminderId) {
    state.reminders = state.reminders.filter((item) => item.id !== reminderId);
  }
}

function completeReminder(reminderId) {
  const reminder = getReminder(reminderId);
  if (!reminder) return;
  pendingUndo = { reminders: structuredClone(state.reminders) };
  let message = "Reminder done.";
  if (isRepeating(reminder)) {
    rollReminder(reminder, TODAY, getVehicle(reminder.vehicleId)?.currentOdometer);
    message = `Done. Next due ${reminder.dueDate ? formatDate(reminder.dueDate) : `at ${distanceText(reminder.dueMileage)}`}.`;
  } else {
    state.reminders = state.reminders.filter((item) => item.id !== reminderId);
  }
  enqueueSync("reminder.completed", { reminderId });
  saveState();
  render();
  showUndoToast(message);
}

// Fraction of the interval (date or mileage, whichever is further along)
// already consumed, for the reminder progress bar. Null when unknowable.
function reminderProgress(reminder) {
  const vehicle = getVehicle(reminder.vehicleId);
  const fractions = [];

  if (reminder.dueDate) {
    const remaining = daysUntil(reminder.dueDate);
    const span = num(reminder.intervalDays) || (reminder.lastDoneDate ? daysUntil(reminder.dueDate) - daysUntil(reminder.lastDoneDate) : 0) || num(reminder.leadTime) * 4 || 60;
    if (span > 0 && remaining !== null) fractions.push(1 - remaining / span);
  }
  if (reminder.dueMileage && vehicle) {
    const remaining = num(reminder.dueMileage) - num(vehicle.currentOdometer);
    const span = num(reminder.intervalMileage) || (reminder.lastDoneMileage ? num(reminder.dueMileage) - num(reminder.lastDoneMileage) : 0) || 5000;
    if (span > 0) fractions.push(1 - remaining / span);
  }
  if (!fractions.length) return null;
  return Math.min(1, Math.max(0, Math.max(...fractions)));
}

const MODAL_TITLES = {
  quickAddModal: "What do you want to add?",
  vehicleModal: "Add vehicle",
  maintenanceModal: "Log service",
  fuelModal: "Add fill-up",
  expenseModal: "Add expense",
  reminderModal: "Add reminder",
  serviceCenterModal: "Add service center",
  odometerModal: "Update odometer",
  tripModal: "Add trip",
  documentModal: "Add document"
};

document.addEventListener("click", (event) => {
  const nav = event.target.closest("[data-nav]");
  if (nav) {
    navigate(nav.dataset.nav);
    return;
  }

  const modalTrigger = event.target.closest("[data-open-modal]");
  if (modalTrigger) {
    const templateId = modalTrigger.dataset.openModal;
    if (!["quickAddModal", "vehicleModal", "serviceCenterModal"].includes(templateId) && !requireVehicles()) return;
    openModal(templateId, MODAL_TITLES[templateId] || "Add");
    return;
  }

  const filterChip = event.target.closest("[data-maintenance-filter]");
  if (filterChip) {
    maintenanceFilter = filterChip.dataset.maintenanceFilter;
    renderMaintenance();
    return;
  }

  const tabChip = event.target.closest("[data-fuel-tab]");
  if (tabChip) {
    fuelTab = tabChip.dataset.fuelTab;
    renderFuel();
    return;
  }

  const activateVehicle = event.target.closest("[data-activate-vehicle]");
  if (activateVehicle) {
    state.activeVehicleId = activateVehicle.dataset.activateVehicle;
    saveState();
    render();
    return;
  }

  const complete = event.target.closest("[data-complete-reminder]");
  if (complete) {
    completeReminder(complete.dataset.completeReminder);
    return;
  }

  const editAction = event.target.closest("[data-edit-type]");
  if (editAction) {
    editItem(editAction.dataset.editType, editAction.dataset.editId);
    return;
  }

  const deleteAction = event.target.closest("[data-delete-type]");
  if (deleteAction) {
    deleteItem(deleteAction.dataset.deleteType, deleteAction.dataset.deleteId);
  }
});

document.getElementById("closeModal").addEventListener("click", closeModal);
els.exportDataButton.addEventListener("click", exportData);
els.importDataButton.addEventListener("click", () => els.importDataInput.click());
els.importDataInput.addEventListener("change", (event) => importData(event.target.files[0]));
document.getElementById("maintenanceSearch").addEventListener("input", (event) => {
  maintenanceQuery = event.target.value;
  renderMaintenance();
});

els.vehicleSelect.addEventListener("change", (event) => {
  state.activeVehicleId = event.target.value;
  saveState();
  render();
});

if (els.unitSelect) {
  els.unitSelect.addEventListener("change", (event) => {
    state.user.unitDistance = event.target.value;
    saveState();
    render();
    showToast(`Unit set to ${state.user.unitDistance}. Saved numbers are not converted.`);
  });
}

if (els.statsRangeSelect) {
  els.statsRangeSelect.addEventListener("change", (event) => {
    state.statsRange = event.target.value;
    saveState();
    renderStats();
  });
}

if (els.currencySelect) {
  els.currencySelect.addEventListener("change", (event) => {
    state.user.currency = event.target.value;
    saveState();
    render();
    showToast(`Currency set to ${state.user.currency}. Saved amounts are not converted.`);
  });
}

els.modalRoot.addEventListener("click", (event) => {
  if (event.target === els.modalRoot) closeModal();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeModal();
  }
});

window.addEventListener("popstate", (event) => {
  if (modalIsOpen()) hideModal();
  const view = event.state?.view || "dashboard";
  if (view !== state.activeView) showView(view);
});

// The app can stay open for days; refresh "today" when it comes back.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || TODAY === localDate()) return;
  TODAY = localDate();
  render();
});

window.addEventListener("online", () => {
  if (state.user.mode === "authenticated") {
    state.syncQueue = [];
    state.user.lastSyncedAt = new Date().toISOString();
    saveState();
    render();
  }
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

// features.js loads after this file, so wait until every script has run.
document.addEventListener("DOMContentLoaded", () => boot());
