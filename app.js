import {
  LOCK_AFTER_MS, createVault, decryptWithDataKey, expiryWarning,
  formatMDACDate, isMdacUrl, loadBestEnvelope, newId,
  normalizeRecords, parseRecoveryKey, persistEnvelope, recoveryKeyText,
  reencrypt, rotateRecoveryKey, unlockWithPassphrase, unlockWithRecoveryKey,
  validateProfile, validateTrip,
} from "./core.js";
import { ACCOMMODATION_CITIES, ACCOMMODATION_STATES } from "./accommodation-options.js";

const app = document.querySelector("#app");
let envelope = null;
let records = null;
let vaultKey = null;
let route = { page: "dashboard" };
let notice = "";
let noticeKind = "success";
let pendingRecoveryKey = "";
let previewCheck = null;
let previewFillResult = null;
let mdacDropdownOptions = null;
let lastActivity = Date.now();
let lockTimeout = null;

const PROFILE_FIELDS = [
  ["displayName", "Traveller display name", "text", "Trip-list name; not submitted to MDAC."],
  ["passportName", "Passport name", "text", "Name as the traveller intends to enter it."],
  ["passportNumber", "Passport number", "text", "Type the value manually; the extension does not verify it against a document."],
  ["nationality", "Nationality / citizenship", "select", "Choose the matching option from the current MDAC list."],
  ["placeOfBirth", "Place of birth", "select", "Choose the matching option from the current MDAC list."],
  ["sex", "Sex", "select", "", [["1", "Male"], ["2", "Female"]]],
  ["dateOfBirth", "Date of birth", "date"],
  ["passportExpiry", "Passport expiry date", "date"],
  ["email", "Email", "email"],
  ["phoneCode", "Phone country / region code", "select", "Choose the matching country code from the current MDAC list."],
  ["mobile", "Mobile number", "tel"],
];

const TRIP_FIELDS = [
  ["mode", "Mode of travel", "select", "Choose the value matching MDAC.", [["1", "Air"], ["2", "Land"], ["3", "Sea"]]],
  ["lastPort", "Last port of embarkation", "text", "Choose the exact option from MDAC’s fixed list when available."],
  ["transportNo", "Flight / Vessel / Transportation No.", "text", "Enter the value requested by MDAC for this trip. Do not assume a car plate is appropriate."],
  ["accommodationType", "Accommodation type", "select", "Choose the value matching MDAC.", [["01", "Hotel / motel / rest house"], ["02", "Residence of friends / relatives"], ["99", "Others"]]],
  ["address1", "Malaysian address line 1", "text"],
  ["address2", "Malaysian address line 2", "text"],
  ["state", "State", "select", "Choose the matching MDAC state."],
  ["city", "City", "select", "Choose a city from the selected state’s MDAC options."],
  ["postcode", "Postcode", "text"],
];

const OVERRIDE_FIELDS = ["arrivalDate", "departureDate", "mode", "lastPort", "transportNo", "accommodationType", "address1", "address2", "state", "city", "postcode"];
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function selected(value, option) { return String(value ?? "") === String(option) ? " selected" : ""; }
function checked(value) { return value ? " checked" : ""; }
function field(name, label, value = "", type = "text", help = "", options = null, extra = "") {
  const required = extra.split(/\s+/).includes("required");
  const labelText = `${escapeHtml(label)}${required ? ` <span aria-hidden="true" style="color:#a33d35">*</span>` : ""}`;
  const control = options
    ? `<select name="${escapeHtml(name)}" id="${escapeHtml(name)}" ${extra}><option value="">Choose…</option>${options.map(([v, text]) => `<option value="${escapeHtml(v)}"${selected(value, v)}>${escapeHtml(text)}</option>`).join("")}</select>`
    : `<input name="${escapeHtml(name)}" id="${escapeHtml(name)}" type="${escapeHtml(type)}" value="${escapeHtml(value)}" ${extra}>`;
  return `<div class="field"><label for="${escapeHtml(name)}">${labelText}</label>${control}${help ? `<small>${escapeHtml(help)}</small>` : ""}</div>`;
}

function brand() {
  return `<div class="brand"><div class="brand-mark">M.</div><div><div class="brand-name">MDAC family</div><div class="brand-caption">Private trip workspace</div></div></div>`;
}

function alertBox(text, kind = "error") {
  return text ? `<div class="notice ${kind}">${escapeHtml(text)}</div>` : "";
}

function lockedPage() {
  if (!envelope) {
    return `<section class="locked-wrap"><div class="locked-card">${brand()}<div class="eyebrow">Private-use extension</div><h1>Create your encrypted vault</h1><p class="lede">Traveller profiles and trip details are encrypted before they are saved or synced. Choose a separate passphrase you can remember.</p>${alertBox(notice, noticeKind)}<form id="create-vault"><div class="field"><label for="new-passphrase">Vault passphrase</label><input id="new-passphrase" name="passphrase" type="password" minlength="12" autocomplete="new-password" required><small>At least 12 characters. This passphrase is never saved or synced.</small></div><div class="field" style="margin-top:12px"><label for="confirm-passphrase">Confirm passphrase</label><input id="confirm-passphrase" name="confirm" type="password" autocomplete="new-password" required></div><div class="actions"><button class="button primary" type="submit">Create encrypted vault</button></div></form><div class="sync-line">Encrypted records use Chrome Sync. A recovery key is provided after setup; there is no account-based reset.</div></div></section>`;
  }
  return `<section class="locked-wrap"><div class="locked-card">${brand()}<div class="eyebrow">Vault locked</div><h1>Unlock your family details</h1><p class="lede">Enter the passphrase you created for this vault. Chrome Sync stores only encrypted records.</p>${alertBox(notice, noticeKind)}<form id="unlock-vault"><div class="field"><label for="unlock-passphrase">Vault passphrase</label><input id="unlock-passphrase" name="passphrase" type="password" autocomplete="current-password" required></div><div class="actions"><button class="button primary" type="submit">Unlock vault</button></div></form><div class="divider"></div><form id="recovery-unlock"><div class="field"><label for="recovery-input">Import recovery key</label><textarea id="recovery-input" name="recoveryKey" autocomplete="off" placeholder="Paste the recovery key you exported" required></textarea></div><div class="actions"><button class="button" type="submit">Unlock with recovery key</button></div></form><div class="sync-line">If both the passphrase and recovery key are lost, the encrypted vault cannot be recovered.</div></div></section>`;
}

function nav() {
  const items = [["dashboard", "Trips"], ["profiles", "Travellers"]];
  return `<nav class="nav">${items.map(([page, label]) => `<button data-action="navigate" data-page="${page}" class="${route.page === page ? "active" : ""}">${label}</button>`).join("")}<span style="flex:1"></span><button data-action="lock" title="Lock vault">Lock vault</button></nav>`;
}

function shell(content) {
  return `<div class="shell"><header class="masthead">${brand()}<div class="vault-status">Vault unlocked</div></header>${nav()}${alertBox(notice, noticeKind)}${content}<p class="footnote">MDAC Family Autofill is a typing aid. Review the government form, handle CAPTCHA yourself, and submit on MDAC. Expiry notices are reminders, not immigration decisions.</p></div>`;
}

function startRecoveryBanner() {
  if (!pendingRecoveryKey) return "";
  const shown = recoveryKeyText(pendingRecoveryKey);
  return `<div class="recovery-banner"><strong>Save your recovery key now</strong><p class="row-sub" style="margin-top:5px">It is shown once and is not stored in the vault. Keep it somewhere separate from your passphrase.</p><div class="recovery-value" id="recovery-value">${escapeHtml(shown)}</div><div class="actions"><button class="button small" data-action="download-recovery">Download recovery key</button><button class="button primary small" data-action="ack-recovery">I saved it</button></div></div>`;
}

function dashboard() {
  const trips = [...records.trips].sort((a, b) => (a.arrivalDate ?? "").localeCompare(b.arrivalDate ?? ""));
  const cards = trips.map((trip) => {
    const passengers = trip.passengerIds.map((id) => records.profiles.find((profile) => profile.id === id)).filter(Boolean);
    const warnings = passengers.map((profile) => expiryWarning(profile, mergedTrip(trip, profile.id))).filter(Boolean);
    return `<article class="card"><div class="trip-row"><div class="avatar">↗</div><div class="row-copy"><div class="row-title">${escapeHtml(trip.label)}</div><div class="row-sub">${escapeHtml(formatMDACDate(trip.arrivalDate))} – ${escapeHtml(formatMDACDate(trip.departureDate))} · ${passengers.length} ${passengers.length === 1 ? "traveller" : "travellers"}</div></div><button class="button small" data-action="edit-trip" data-id="${escapeHtml(trip.id)}">Edit trip</button></div>${warnings.map((warning) => `<div class="notice warning" style="margin-top:12px"><strong>${escapeHtml(warning.name)}</strong> — passport expiry ${escapeHtml(formatMDACDate(warning.expiryDate))} is before the six-month comparison date ${escapeHtml(formatMDACDate(warning.thresholdDate))}.</div>`).join("")}<div class="divider"></div><div class="passengers">${passengers.length ? passengers.map((profile) => `<div class="row spread"><div class="row-copy"><div class="row-title">${escapeHtml(profile.displayName)}</div><div class="row-sub">${escapeHtml(profile.passportNumber)} · expires ${escapeHtml(formatMDACDate(profile.passportExpiry))}</div></div><button class="button primary small" data-action="prepare-form" data-trip="${escapeHtml(trip.id)}" data-profile="${escapeHtml(profile.id)}">Prepare form</button></div>`).join("") : `<div class="row-sub">No passengers yet. Edit the trip to choose travellers.</div>`}</div></article>`;
  }).join("");
  const content = `<section class="page">${startRecoveryBanner()}<div class="eyebrow">Trip board</div><div class="row spread"><div><h1>Family trips</h1><p class="lede">Prepare one MDAC registration at a time. Each traveller reviews and submits their own form.</p></div><div class="row"><button class="button" data-action="export-recovery" ${pendingRecoveryKey ? "disabled" : ""}>Create new recovery key</button><button class="button primary" data-action="new-trip">＋ New trip</button></div></div><div class="section-head"><h2>Saved trips</h2><span class="tag">${trips.length} ${trips.length === 1 ? "trip" : "trips"}</span></div>${cards || `<div class="card empty"><div class="empty-icon">↗</div><h3>No trips saved</h3><p>Create a trip, enter the shared itinerary once, then select the family members travelling.</p><div class="actions" style="justify-content:center"><button class="button primary" data-action="new-trip">Create a trip</button></div></div>`}</section>`;
  return shell(content);
}

function profilesPage() {
  const cards = records.profiles.map((profile) => `<article class="card"><div class="person-row"><div class="avatar">${escapeHtml((profile.displayName || "?").trim().slice(0, 1).toUpperCase())}</div><div class="row-copy"><div class="row-title">${escapeHtml(profile.displayName)}</div><div class="row-sub">${escapeHtml(profile.passportName)} · ${escapeHtml(profile.passportNumber)}<br>Passport expiry ${escapeHtml(formatMDACDate(profile.passportExpiry))}</div></div><button class="button small" data-action="edit-profile" data-id="${escapeHtml(profile.id)}">Edit</button><button class="button danger small" data-action="delete-profile" data-id="${escapeHtml(profile.id)}">Delete</button></div></article>`).join("");
  return shell(`<section class="page"><div class="eyebrow">Reusable details</div><div class="row spread"><div><h1>Travellers</h1><p class="lede">Typed details stay encrypted in your vault. Passport values are not verified against a document.</p></div><button class="button primary" data-action="new-profile">＋ Add traveller</button></div>${cards || `<div class="card empty"><div class="empty-icon">＋</div><h3>No traveller profiles yet</h3><p>Add each family member once, then choose them on any trip.</p><div class="actions" style="justify-content:center"><button class="button primary" data-action="new-profile">Add a traveller</button></div></div>`}</section>`);
}

function profileEditor(profile = {}) {
  const isEdit = Boolean(profile.id);
  const countryOptions = (key) => (mdacDropdownOptions?.[key] ?? []).map(({ value, label }) => [value, label]);
  const regionOptions = (mdacDropdownOptions?.phoneRegion ?? []).map(({ value, label }) => [JSON.stringify([value, label]), `${label} · ${value}`]);
  const savedRegion = profile.phoneCodeLabel
    ? JSON.stringify([profile.phoneCode, profile.phoneCodeLabel])
    : regionOptions.find(([choice]) => JSON.parse(choice)[0] === profile.phoneCode)?.[0] ?? "";
  const fields = PROFILE_FIELDS.map(([name, label, type, help, options]) => {
    if (name === "nationality") return field(name, label, profile[name] ?? "", type, help, countryOptions("nationality"), "required");
    if (name === "placeOfBirth") return field(name, label, profile[name] ?? "", type, help, countryOptions("placeOfBirth"), "required");
    if (name === "phoneCode") return field(name, label, savedRegion, type, help, regionOptions, "required");
    return field(name, label, profile[name] ?? "", type, help, options, "required");
  }).join("");
  return shell(`<section class="page"><div class="eyebrow">${isEdit ? "Traveller profile" : "New profile"}</div><h1>${isEdit ? `Edit ${escapeHtml(profile.displayName)}` : "Add a traveller"}</h1><p class="lede">Enter the details exactly as the traveller intends to provide them. Dates use the local date picker and are converted to MDAC’s DD/MM/YYYY format when filling.</p><form id="profile-form" data-id="${escapeHtml(profile.id ?? "")}"><div class="card"><div class="grid">${fields}</div></div><div class="actions"><button class="button primary" type="submit">Save traveller</button><button class="button" type="button" data-action="navigate" data-page="profiles">Cancel</button></div></form><p class="footnote">Validation checks required entries and date formats. It does not establish passport validity or eligibility to enter Malaysia.</p></section>`);
}

function overrideInput(passengerId, fieldName, override, shared, overrideState = "", sharedState = "") {
  const id = `ov-${passengerId}-${fieldName}`;
  if (fieldName === "arrivalDate" || fieldName === "departureDate") {
    const label = fieldName === "arrivalDate" ? "Arrival date in Malaysia" : "Departure date / return date";
    return `<div class="field"><label for="${id}">${label} <span class="origin override">Passenger-specific change</span></label><input id="${id}" name="${id}" type="date" value="${escapeHtml(override ?? "")}"><small>Leave blank to use the shared date${shared ? ` (${escapeHtml(formatMDACDate(shared))})` : ""}.</small></div>`;
  }
  const fieldDef = TRIP_FIELDS.find(([name]) => name === fieldName);
  if (!fieldDef) return "";
  const [, label, type, extra, options] = fieldDef;
  const help = fieldName === "mode" ? "Leave blank to use the shared trip answer." : fieldName === "transportNo" ? "A different value for this traveller; leave blank to inherit." : "Blank uses the shared value. Exact MDAC option matching is required for dropdowns.";
  const fieldOptions = fieldName === "state"
    ? accommodationStateOptions()
    : fieldName === "city"
      ? accommodationCityOptions(overrideState || sharedState)
      : options?.map(([value, optionLabel]) => ({ value, label: optionLabel }));
  const control = fieldOptions
    ? `<select id="${id}" name="${id}"><option value="">Use shared answer${shared ? ` (${escapeHtml(shared)})` : ""}</option>${fieldOptions.map(({ value, label: optionLabel }) => `<option value="${escapeHtml(value)}"${selected(override, value)}>${escapeHtml(optionLabel)}</option>`).join("")}</select>`
    : `<input id="${id}" name="${id}" type="${type === "select" ? "text" : type}" value="${escapeHtml(override ?? "")}" placeholder="${escapeHtml(shared ? `Shared: ${shared}` : "Use shared trip answer")}">`;
  return `<div class="field"><label for="${id}">${escapeHtml(label)} <span class="origin override">Passenger-specific change</span></label>${control}<small>${escapeHtml(help)}</small></div>`;
}

function accommodationStateOptions() {
  return mdacDropdownOptions?.accommodationState?.length
    ? mdacDropdownOptions.accommodationState
    : ACCOMMODATION_STATES;
}

function resolveOption(options, value) {
  const wanted = String(value ?? "").trim().toLocaleUpperCase();
  if (!wanted) return null;
  const byValue = options.filter((option) => String(option.value).trim().toLocaleUpperCase() === wanted);
  if (byValue.length === 1) return byValue[0];
  const byLabel = options.filter((option) => String(option.label).trim().toLocaleUpperCase() === wanted);
  return byLabel.length === 1 ? byLabel[0] : null;
}

function accommodationCityOptions(stateValue) {
  const state = resolveOption(accommodationStateOptions(), stateValue);
  return state ? ACCOMMODATION_CITIES[state.value] ?? [] : [];
}

function setSelectOptions(select, options, value, placeholder) {
  if (!(select instanceof HTMLSelectElement)) return;
  const match = resolveOption(options, value);
  select.innerHTML = `<option value="">${escapeHtml(placeholder)}</option>${options.map(({ value: optionValue, label }) => `<option value="${escapeHtml(optionValue)}">${escapeHtml(label)}</option>`).join("")}`;
  select.value = match?.value ?? "";
}

function tripEditor(trip = {}) {
  const isEdit = Boolean(trip.id);
  const selectedIds = new Set(trip.passengerIds ?? []);
  const passengers = records.profiles.map((profile) => {
    const isSelected = selectedIds.has(profile.id);
    const override = trip.overrides?.[profile.id] ?? {};
    const overrideFields = OVERRIDE_FIELDS.map((name) => overrideInput(profile.id, name, override[name], trip[name], override.state, trip.state)).join("");
    return `<div class="passenger"><div class="passenger-top"><input type="checkbox" name="passengers" value="${escapeHtml(profile.id)}" id="passenger-${escapeHtml(profile.id)}"${checked(isSelected)}><div class="avatar">${escapeHtml((profile.displayName || "?").trim().slice(0, 1).toUpperCase())}</div><label class="row-copy" for="passenger-${escapeHtml(profile.id)}"><div class="row-title">${escapeHtml(profile.displayName)}</div><div class="row-sub">Passport expires ${escapeHtml(formatMDACDate(profile.passportExpiry))}</div></label><span class="origin">Saved traveller</span></div><div class="override-box${isSelected ? "" : " hidden"}"><div class="override-label"><span>Passenger-specific changes</span><span class="origin trip">Blank inherits This trip</span></div><div class="grid">${overrideFields}</div></div></div>`;
  }).join("");
  const shared = TRIP_FIELDS.map(([name, label, type, help, options]) => {
    const resolvedOptions = name === "state"
      ? accommodationStateOptions().map(({ value, label: optionLabel }) => [value, optionLabel])
      : name === "city"
        ? accommodationCityOptions(trip.state).map(({ value, label: optionLabel }) => [value, optionLabel])
        : name === "lastPort" && mdacDropdownOptions?.embark?.length
          ? mdacDropdownOptions.embark.map(({ value, label: optionLabel }) => [value, optionLabel])
          : options;
    return field(name, label, trip[name] ?? "", type, help, resolvedOptions, ["mode", "lastPort", "transportNo"].includes(name) ? "required" : "");
  }).join("");
  const warnings = (trip.passengerIds ?? []).map((id) => {
    const profile = records.profiles.find((person) => person.id === id);
    const warning = profile && expiryWarning(profile, mergedTrip(trip, profile.id));
    return warning ? `<div class="notice warning"><strong>${escapeHtml(warning.name)}</strong> — passport expiry ${escapeHtml(formatMDACDate(warning.expiryDate))} is before ${escapeHtml(formatMDACDate(warning.thresholdDate))} (six months after arrival).</div>` : "";
  }).join("");
  return shell(`<section class="page"><div class="eyebrow">${isEdit ? "Trip details" : "New trip"}</div><h1>${isEdit ? `Edit ${escapeHtml(trip.label)}` : "Plan a family trip"}</h1><p class="lede">Enter shared itinerary details once. Leave optional accommodation blank unless it applies; the current MDAC form determines whether those controls are required.</p>${warnings}<form id="trip-form" data-id="${escapeHtml(trip.id ?? "")}"><div class="card"><div class="grid">${field("label", "Trip name", trip.label ?? "", "text", "A private label to help organize trips.", null, "required")}${field("arrivalDate", "Arrival date in Malaysia", trip.arrivalDate ?? "", "date", "", null, "required")}${field("departureDate", "Departure date / return date", trip.departureDate ?? "", "date", "", null, "required")}</div></div><div class="section-head"><h2>Shared trip answers</h2><span class="origin trip">This trip</span></div><div class="card"><div class="grid">${shared}</div><p class="hint" style="margin:14px 0 0">Accommodation fields are used only when shown by the MDAC form. For land travel, enter the value requested under “Flight / Vessel / Transportation No.”; the extension does not infer a vehicle plate.</p></div><div class="section-head"><h2>Travellers</h2><span class="tag">${records.profiles.length} saved</span></div><div class="passengers">${passengers || `<div class="card empty"><h3>Add profiles before choosing passengers</h3><p>Save a traveller profile, then return to this trip.</p></div>`}</div><div class="actions"><button class="button primary" type="submit">Save trip</button><button class="button" type="button" data-action="navigate" data-page="dashboard">Cancel</button>${isEdit ? `<button class="button danger" type="button" data-action="delete-trip" data-id="${escapeHtml(trip.id)}">Delete trip</button>` : ""}</div></form></section>`);
}

function activeTabInfo() {
  return chrome.tabs.query({ active: true, lastFocusedWindow: true }).then((tabs) => tabs[0] ?? null).catch(() => null);
}

async function inspectActiveTab() {
  const tab = await activeTabInfo();
  if (!tab?.id || !isMdacUrl(tab.url)) return { ok: false, reason: "Open the MDAC registration page on the active tab before filling. No page values have been changed." };
  try {
    const profile = records.profiles.find((person) => person.id === route.profileId);
    const trip = records.trips.find((item) => item.id === route.tripId);
    if (!profile || !trip) return { ok: false, reason: "This passenger or trip is no longer available." };
    return await chrome.tabs.sendMessage(tab.id, { type: "mdac-validate", profile, trip: mergedTrip(trip, profile.id) });
  } catch {
    return { ok: false, reason: "The MDAC form connector is not ready. Reload the official MDAC page after installing the extension, then try again." };
  }
}

async function loadDropdownOptions() {
  const tab = await activeTabInfo();
  if (!tab?.id || !isMdacUrl(tab.url)) return;
  try {
    const result = await chrome.tabs.sendMessage(tab.id, { type: "mdac-get-dropdown-options" });
    if (!result?.ok) return;
    await chrome.storage.local.set({ mdacDropdownOptions: result.options });
    mdacDropdownOptions = result.options;
    if (route.page === "profile-editor") updateProfileDropdowns();
    if (route.page === "trip-editor") updateTripDropdowns();
  } catch { /* Keep cached options and keep the profile form uninterrupted. */ }
}

function updateProfileDropdowns() {
  const form = app.querySelector("#profile-form");
  if (!form) return;
  const profile = records.profiles.find((person) => person.id === route.id) ?? {};
  const configs = [
    ["nationality", mdacDropdownOptions?.nationality ?? [], profile.nationality ?? ""],
    ["placeOfBirth", mdacDropdownOptions?.placeOfBirth ?? [], profile.placeOfBirth ?? ""],
  ];
  const regions = mdacDropdownOptions?.phoneRegion ?? [];
  const savedRegionOption = regions.find(({ value }) => String(value) === String(profile.phoneCode));
  const savedRegion = profile.phoneCodeLabel
    ? JSON.stringify([profile.phoneCode, profile.phoneCodeLabel])
    : savedRegionOption
      ? JSON.stringify([savedRegionOption.value, savedRegionOption.label])
      : "";
  configs.push(["phoneCode", regions.map(({ value, label }) => ({ value: JSON.stringify([value, label]), label: `${label} · ${value}` })), savedRegion]);

  for (const [name, options, savedValue] of configs) {
    const select = form.elements.namedItem(name);
    if (!(select instanceof HTMLSelectElement)) continue;
    const currentValue = select.value;
    const wanted = select.dataset.userEdited === "true" ? currentValue : (savedValue || currentValue);
    select.innerHTML = `<option value="">Choose…</option>${options.map(({ value, label }) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("")}`;
    select.value = options.some(({ value }) => String(value) === String(wanted)) ? wanted : "";
  }
}

function updateTripDropdowns() {
  const form = app.querySelector("#trip-form");
  if (!form) return;
  const lastPort = form.elements.namedItem("lastPort");
  if (mdacDropdownOptions?.embark?.length) {
    if (lastPort instanceof HTMLInputElement) {
      const select = document.createElement("select");
      select.name = "lastPort";
      select.id = "lastPort";
      select.required = lastPort.required;
      select.dataset.userEdited = lastPort.dataset.userEdited === "true" ? "true" : "false";
      lastPort.replaceWith(select);
    }
    setSelectOptions(form.elements.namedItem("lastPort"), mdacDropdownOptions.embark, lastPort.value, "Choose…");
  }

  const states = accommodationStateOptions();
  const sharedState = form.elements.namedItem("state");
  const sharedCity = form.elements.namedItem("city");
  setSelectOptions(sharedState, states, sharedState?.value, "Choose…");
  setSelectOptions(sharedCity, accommodationCityOptions(sharedState?.value), sharedCity?.value, sharedState?.value ? "Choose…" : "Choose a state first…");

  for (const overrideState of form.querySelectorAll('select[name^="ov-"][name$="-state"]')) {
    const overrideCityName = overrideState.name.replace(/state$/, "city");
    const overrideCity = form.elements.namedItem(overrideCityName);
    setSelectOptions(overrideState, states, overrideState.value, "Use shared answer");
    const effectiveState = overrideState.value || sharedState?.value;
    setSelectOptions(overrideCity, accommodationCityOptions(effectiveState), overrideCity?.value, "Use shared answer");
  }
}

function mergedTrip(trip, profileId) {
  const result = { ...trip };
  for (const [name, value] of Object.entries(trip.overrides?.[profileId] ?? {})) if (String(value ?? "").trim()) result[name] = value;
  return result;
}

function previewRows(profile, trip) {
  const rows = [
    ["Name", profile.passportName, "Saved traveller"], ["Passport No.", profile.passportNumber, "Saved traveller"],
    ["Nationality / Citizenship", profile.nationality, "Saved traveller"], ["Place of Birth", profile.placeOfBirth, "Saved traveller"],
    ["Sex", profile.sex === "1" ? "Male" : profile.sex === "2" ? "Female" : profile.sex, "Saved traveller"],
    ["Date of Birth", formatMDACDate(profile.dateOfBirth), "Saved traveller"], ["Passport expiry", formatMDACDate(profile.passportExpiry), "Saved traveller"],
    ["Email + Confirm Email", profile.email, "Saved traveller · fills both fields"],
    ["Country / Region Code", `${profile.phoneCodeLabel ? `${profile.phoneCodeLabel} · ` : ""}${profile.phoneCode}`, "Saved traveller"],
    ["Mobile No.", profile.mobile, "Saved traveller"], ["Date of Arrival", formatMDACDate(trip.arrivalDate), trip.overrides?.arrivalDate ? "Passenger-specific change" : "This trip"],
    ["Date of Departure", formatMDACDate(trip.departureDate), trip.overrides?.departureDate ? "Passenger-specific change" : "This trip"], ["Mode of Travel", trip.mode, trip.overrides?.mode ? "Passenger-specific change" : "This trip"],
    ["Last Port of Embarkation", trip.lastPort, trip.overrides?.lastPort ? "Passenger-specific change" : "This trip"],
    ["Flight / Vessel / Transportation No.", trip.transportNo, trip.overrides?.transportNo ? "Passenger-specific change" : "This trip"],
    ["Accommodation type", trip.accommodationType, trip.overrides?.accommodationType ? "Passenger-specific change" : "This trip"],
    ["Address in Malaysia · line 1", trip.address1, trip.overrides?.address1 ? "Passenger-specific change" : "This trip"],
    ["Address in Malaysia · line 2", trip.address2, trip.overrides?.address2 ? "Passenger-specific change" : "This trip"],
    ["State", trip.state, trip.overrides?.state ? "Passenger-specific change" : "This trip"],
    ["City", trip.city, trip.overrides?.city ? "Passenger-specific change" : "This trip"],
    ["Postcode", trip.postcode, trip.overrides?.postcode ? "Passenger-specific change" : "This trip"],
  ];
  return rows;
}

function previewPage() {
  const trip = records.trips.find((item) => item.id === route.tripId);
  const profile = records.profiles.find((item) => item.id === route.profileId);
  if (!trip || !profile) return shell(`<section class="page"><div class="notice error">This passenger or trip is no longer available.</div><div class="actions"><button class="button" data-action="navigate" data-page="dashboard">Return to trips</button></div></section>`);
  const effectiveTrip = mergedTrip(trip, profile.id);
  const warning = expiryWarning(profile, effectiveTrip);
  const missing = [...validateProfile(profile), ...validateTrip(effectiveTrip)];
  if (previewCheck?.accommodationRequired) {
    for (const [key, label] of [["accommodationType", "accommodation type"], ["state", "accommodation state"], ["city", "accommodation city"], ["postcode", "accommodation postcode"]]) if (!String(effectiveTrip[key] ?? "").trim()) missing.push(`${label} (required by the current MDAC form)`);
  }
  const rows = previewRows(profile, effectiveTrip).map(([label, value, origin]) => `<div class="preview-item"><div class="preview-label">${escapeHtml(label)}</div><div class="preview-value">${escapeHtml(value || "Not entered")}</div><span class="origin ${origin.includes("Passenger") ? "override" : origin === "This trip" ? "trip" : ""}">${escapeHtml(origin)}</span></div>`).join("");
  const pageStatus = previewCheck === null ? `<div class="notice">Checking the active tab and the current MDAC form mapping…</div>` : alertBox(previewCheck.reason, previewCheck.ok ? "success" : "error");
  const accommodationStatus = previewCheck?.accommodationRequired === null ? `<div class="notice warning">MDAC’s current accommodation requirement could not be determined. Wait for the registration form to finish loading before filling.</div>` : "";
  const formRulesUnknown = previewCheck?.ok && previewCheck.accommodationRequired === null;
  const warningCard = warning ? `<div class="notice warning"><strong>Passport expiry reminder — ${escapeHtml(warning.name)}</strong><br>Expiry: ${escapeHtml(formatMDACDate(warning.expiryDate))} · six-month comparison date: ${escapeHtml(formatMDACDate(warning.thresholdDate))}.${warning.expiredAtArrival ? " This passport expires before arrival." : ""}<div class="hint" style="margin-top:6px">This is a reminder based on trip arrival, not an official immigration determination or a guarantee of entry.</div><label class="checkline"><input type="checkbox" id="ack-expiry">I have read this reminder and want to continue to preview / fill.</label></div>` : "";
  const content = `<section class="page"><div class="eyebrow">One passenger · ${escapeHtml(trip.label)}</div><h1>Review before filling</h1><p class="lede">Confirm the traveller and trip values before anything is written to the active MDAC page.</p>${pageStatus}${accommodationStatus}${missing.length ? `<div class="notice error" style="margin-top:10px"><strong>Missing or invalid values</strong><br>${missing.map((entry) => `• ${escapeHtml(entry)}`).join("<br>")}</div>` : ""}${warningCard}<div class="section-head"><h2>${escapeHtml(profile.displayName)}</h2><span class="tag">One registration</span></div><div class="preview-list">${rows}</div><div class="actions"><button class="button primary" data-action="fill-form" ${!previewCheck?.ok || missing.length || formRulesUnknown ? "disabled" : ""}>Fill this form</button><button class="button" data-action="edit-trip" data-id="${escapeHtml(trip.id)}">Edit trip answers</button><button class="button" data-action="navigate" data-page="dashboard">Back to trip board</button></div>${previewFillResult ? alertBox(previewFillResult.reason, previewFillResult.ok ? "success" : "error") : ""}${previewFillResult?.ok ? `<div class="card" style="margin-top:12px"><h3>Now review the official page</h3><p class="row-sub">Check every value, complete CAPTCHA yourself, and submit on MDAC when ready. The extension does not submit or record acceptance.</p><button class="button primary" data-action="next-passenger">Next passenger</button></div>` : ""}</section>`;
  return shell(content);
}

function render() {
  if (!vaultKey || !records) {
    app.innerHTML = lockedPage();
    return;
  }
  let html;
  if (route.page === "profiles") html = profilesPage();
  else if (route.page === "profile-editor") html = profileEditor(records.profiles.find((person) => person.id === route.id) ?? {});
  else if (route.page === "trip-editor") html = tripEditor(records.trips.find((trip) => trip.id === route.id) ?? {});
  else if (route.page === "preview") html = previewPage();
  else html = dashboard();
  app.innerHTML = html;
  if (route.page === "trip-editor") updateTripDropdowns();
}

function notify(message, kind = "success") {
  notice = message;
  noticeKind = kind;
  render();
}

function formError(form, message) {
  app.querySelector("[data-form-notice]")?.remove();
  const banner = document.createElement("div");
  banner.className = "notice error";
  banner.dataset.formNotice = "true";
  banner.textContent = message;
  form.before(banner);
}

async function saveRecords(nextRecords) {
  records = normalizeRecords(nextRecords);
  envelope = await reencrypt(envelope, vaultKey, records);
  const result = await persistEnvelope(envelope);
  notice = result.message;
  noticeKind = result.synced ? "success" : "warning";
  render();
}

async function openPreview(tripId, profileId) {
  route = { page: "preview", tripId, profileId };
  previewCheck = null;
  previewFillResult = null;
  render();
  const result = await inspectActiveTab();
  previewCheck = result;
  render();
}

async function fillCurrentForm() {
  const trip = records.trips.find((item) => item.id === route.tripId);
  const profile = records.profiles.find((item) => item.id === route.profileId);
  if (!trip || !profile) return;
  const effectiveTrip = mergedTrip(trip, profile.id);
  const warning = expiryWarning(profile, effectiveTrip);
  if (warning && !document.querySelector("#ack-expiry")?.checked) {
    previewFillResult = { ok: false, reason: "Acknowledge the passport-expiry reminder to continue." };
    render();
    return;
  }
  const missing = [...validateProfile(profile), ...validateTrip(effectiveTrip)];
  if (missing.length) {
    previewFillResult = { ok: false, reason: `Update missing or invalid values first: ${missing.join(", ")}.` };
    render();
    return;
  }
  const tab = await activeTabInfo();
  if (!tab?.id || !isMdacUrl(tab.url)) {
    previewFillResult = { ok: false, reason: "The active tab is no longer the official MDAC page. No values were filled." };
    render();
    return;
  }
  try {
    const inspection = await chrome.tabs.sendMessage(tab.id, { type: "mdac-inspect", nationality: profile.nationality });
    if (!inspection?.ok) {
      previewFillResult = { ok: false, reason: inspection?.reason ?? "MDAC mapping could not be verified; no values were filled." };
      render();
      return;
    }
    if (inspection.accommodationRequired && ["accommodationType", "state", "city", "postcode"].some((name) => !String(effectiveTrip[name] ?? "").trim())) {
      previewFillResult = { ok: false, reason: "The current MDAC form requires accommodation details. Return to the trip editor and complete all required accommodation answers." };
      render();
      return;
    }
    const result = await chrome.tabs.sendMessage(tab.id, { type: "mdac-fill", payload: { profile, trip: effectiveTrip } });
    previewFillResult = result;
  } catch {
    previewFillResult = { ok: false, reason: "The MDAC form connector is unavailable. Reload the MDAC page, review the form, and try again." };
  }
  render();
}

function downloadRecoveryKey() {
  if (!pendingRecoveryKey) return;
  const contents = `MDAC Family Autofill recovery key\n\n${recoveryKeyText(pendingRecoveryKey)}\n\nKeep this key separate from your vault passphrase. Anyone with access to this key can unlock your encrypted vault.\n`;
  const url = URL.createObjectURL(new Blob([contents], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "mdac-vault-recovery-key.txt";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function tickLock() {
  clearTimeout(lockTimeout);
  if (!vaultKey) return;
  const remaining = Math.max(0, LOCK_AFTER_MS - (Date.now() - lastActivity));
  lockTimeout = setTimeout(() => {
    if (Date.now() - lastActivity >= LOCK_AFTER_MS) lockVault("Vault locked after 15 minutes without extension activity.");
    else tickLock();
  }, remaining);
}

function lockVault(message = "Vault locked.") {
  vaultKey = null;
  records = null;
  pendingRecoveryKey = "";
  route = { page: "dashboard" };
  notice = message;
  noticeKind = "success";
  clearTimeout(lockTimeout);
  render();
}

for (const eventName of ["pointerdown", "keydown", "input", "change"]) {
  window.addEventListener(eventName, () => {
    if (!vaultKey) return;
    lastActivity = Date.now();
    tickLock();
  }, { passive: true });
}

app.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const values = new FormData(form);
  if (form.id === "create-vault") {
    if (envelope) {
      notice = "An encrypted vault arrived from Chrome Sync. Unlock that vault instead of creating a replacement.";
      noticeKind = "warning";
      render();
      return;
    }
    const passphrase = String(values.get("passphrase") ?? "");
    if (passphrase !== String(values.get("confirm") ?? "")) return formError(form, "Passphrases do not match.");
    try {
      const created = await createVault(passphrase);
      envelope = created.envelope;
      vaultKey = created.key;
      records = created.records;
      pendingRecoveryKey = created.recoveryKey;
      lastActivity = Date.now();
      const saved = await persistEnvelope(envelope);
      notice = saved.message;
      noticeKind = saved.synced ? "success" : "warning";
      route = { page: "dashboard" };
      tickLock();
      render();
    } catch (error) { notify(error?.message ?? "Could not create encrypted vault.", "error"); }
    return;
  }
  if (form.id === "unlock-vault") {
    try {
      const unlocked = await unlockWithPassphrase(envelope, String(values.get("passphrase") ?? ""));
      vaultKey = unlocked.key;
      records = unlocked.records;
      lastActivity = Date.now();
      notice = "Vault unlocked. Your records remain encrypted while stored and synced.";
      noticeKind = "success";
      tickLock();
      render();
    } catch { notify("Could not unlock with that passphrase. Check it or use your recovery key.", "error"); }
    return;
  }
  if (form.id === "recovery-unlock") {
    try {
      const unlocked = await unlockWithRecoveryKey(envelope, parseRecoveryKey(String(values.get("recoveryKey") ?? "")));
      vaultKey = unlocked.key;
      records = unlocked.records;
      lastActivity = Date.now();
      notice = "Vault unlocked with the recovery key. Create a new recovery key from the trip board and store it safely.";
      noticeKind = "warning";
      tickLock();
      render();
    } catch { notify("That recovery key could not unlock this vault.", "error"); }
    return;
  }
  if (form.id === "profile-form") {
    const profile = Object.fromEntries(PROFILE_FIELDS.map(([name]) => [name, String(values.get(name) ?? "").trim()]));
    try {
      const [phoneCode, phoneCodeLabel] = JSON.parse(profile.phoneCode);
      if (!phoneCode || !phoneCodeLabel) throw new Error("Missing phone-code option");
      profile.phoneCode = String(phoneCode);
      profile.phoneCodeLabel = String(phoneCodeLabel);
    } catch {
      return formError(form, "Choose a phone country / region code from the dropdown.");
    }
    const id = form.dataset.id || newId();
    profile.id = id;
    const invalid = validateProfile(profile);
    if (invalid.length) return formError(form, `Check these fields: ${invalid.join(", ")}.`);
    const index = records.profiles.findIndex((person) => person.id === id);
    const profiles = [...records.profiles];
    if (index < 0) profiles.push(profile); else profiles[index] = profile;
    route = { page: "profiles" };
    await saveRecords({ ...records, profiles });
    return;
  }
  if (form.id === "trip-form") {
    const trip = Object.fromEntries(TRIP_FIELDS.map(([name]) => [name, String(values.get(name) ?? "").trim()]));
    trip.label = String(values.get("label") ?? "").trim();
    trip.arrivalDate = String(values.get("arrivalDate") ?? "");
    trip.departureDate = String(values.get("departureDate") ?? "");
    trip.id = form.dataset.id || newId();
    trip.passengerIds = values.getAll("passengers").map(String);
    if (!trip.passengerIds.length) return formError(form, "Select at least one traveller for this trip.");
    const invalid = validateTrip(trip);
    if (invalid.length) return formError(form, `Check these fields: ${invalid.join(", ")}.`);
    trip.overrides = {};
    for (const profileId of trip.passengerIds) {
      const override = {};
      for (const name of OVERRIDE_FIELDS) {
        const value = String(values.get(`ov-${profileId}-${name}`) ?? "").trim();
        if (value) override[name] = value;
      }
      if (Object.keys(override).length) trip.overrides[profileId] = override;
    }
    for (const profileId of trip.passengerIds) {
      const effective = { ...trip, ...trip.overrides[profileId] };
      const invalidOverride = validateTrip(effective);
      if (invalidOverride.length) {
        const passenger = records.profiles.find((person) => person.id === profileId);
        return formError(form, `${passenger?.displayName ?? "Passenger"}: ${invalidOverride.join(", ")}.`);
      }
    }
    const index = records.trips.findIndex((item) => item.id === trip.id);
    const trips = [...records.trips];
    if (index < 0) trips.push(trip); else trips[index] = trip;
    route = { page: "dashboard" };
    await saveRecords({ ...records, trips });
  }
});

app.addEventListener("change", (event) => {
  if (event.target.matches("#profile-form select")) event.target.dataset.userEdited = "true";
  if (event.target.matches("#trip-form select")) {
    event.target.dataset.userEdited = "true";
    if (event.target.name === "state" || event.target.name.endsWith("-state")) updateTripDropdowns();
  }
  if (event.target.matches('input[name="passengers"]')) {
    const box = event.target.closest(".passenger")?.querySelector(".override-box");
    box?.classList.toggle("hidden", !event.target.checked);
  }
});

app.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  if (action === "navigate") { route = { page: button.dataset.page }; notice = ""; render(); }
  else if (action === "new-profile") {
    route = { page: "profile-editor" };
    render();
    await loadDropdownOptions();
  }
  else if (action === "edit-profile") {
    route = { page: "profile-editor", id: button.dataset.id };
    render();
    await loadDropdownOptions();
  }
  else if (action === "delete-profile") {
    const profile = records.profiles.find((person) => person.id === button.dataset.id);
    if (!profile || !confirm(`Delete ${profile.displayName}? Their references and passenger-specific values will also be removed from saved trips.`)) return;
    const profiles = records.profiles.filter((person) => person.id !== profile.id);
    const trips = records.trips.map((trip) => {
      const overrides = { ...trip.overrides };
      delete overrides[profile.id];
      return { ...trip, passengerIds: trip.passengerIds.filter((id) => id !== profile.id), overrides };
    });
    route = { page: "profiles" };
    await saveRecords({ profiles, trips });
  } else if (action === "new-trip") { route = { page: "trip-editor" }; render(); await loadDropdownOptions(); }
  else if (action === "edit-trip") { route = { page: "trip-editor", id: button.dataset.id }; render(); await loadDropdownOptions(); }
  else if (action === "delete-trip") {
    const trip = records.trips.find((item) => item.id === button.dataset.id);
    if (!trip || !confirm(`Delete the trip “${trip.label}”? Traveller profiles will remain.`)) return;
    route = { page: "dashboard" };
    await saveRecords({ ...records, trips: records.trips.filter((item) => item.id !== trip.id) });
  } else if (action === "prepare-form") await openPreview(button.dataset.trip, button.dataset.profile);
  else if (action === "fill-form") await fillCurrentForm();
  else if (action === "next-passenger") { route = { page: "dashboard" }; previewCheck = null; previewFillResult = null; render(); }
  else if (action === "lock") lockVault("Vault locked.");
  else if (action === "download-recovery") downloadRecoveryKey();
  else if (action === "ack-recovery") { pendingRecoveryKey = ""; render(); }
  else if (action === "export-recovery") {
    try {
      const changed = await rotateRecoveryKey(envelope, vaultKey, records);
      envelope = changed.envelope;
      pendingRecoveryKey = changed.recoveryKey;
      const result = await persistEnvelope(envelope);
      route = { page: "dashboard" };
      notice = result.message;
      noticeKind = result.synced ? "success" : "warning";
      render();
    } catch { notify("Could not create a new recovery key.", "error"); }
  }
});

async function boot() {
  try {
    const cachedOptions = await chrome.storage.local.get("mdacDropdownOptions");
    mdacDropdownOptions = cachedOptions.mdacDropdownOptions ?? null;
  } catch { /* The dropdowns can be loaded directly from the active MDAC form. */ }
  try {
    const loaded = await loadBestEnvelope();
    envelope = loaded.envelope;
    if (envelope) {
      notice = loaded.syncAvailable ? "" : loaded.hasLocal ? "Encrypted local vault loaded. Chrome Sync may still be updating." : "Looking for encrypted records in Chrome Sync…";
      noticeKind = "warning";
    }
  } catch {
    notice = "Could not read encrypted vault storage. Check Chrome storage permissions and reopen the side panel.";
    noticeKind = "error";
  }
  render();
  // A second lookup covers the short delay before Chrome Sync delivers its
  // encrypted manifest to a newly installed copy of the extension.
  setTimeout(async () => {
    if (vaultKey) return;
    try {
      const loaded = await loadBestEnvelope();
      if (loaded.envelope && loaded.envelope.updatedAt > (envelope?.updatedAt ?? 0)) {
        envelope = loaded.envelope;
        notice = "Encrypted vault received from Chrome Sync. Unlock to continue.";
        noticeKind = "success";
        if (!document.activeElement?.matches("input,textarea")) render();
      }
    } catch { /* Keep the locked screen; it never exposes record data. */ }
  }, 2500);
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.mdacDropdownOptions?.newValue) {
    mdacDropdownOptions = changes.mdacDropdownOptions.newValue;
    if (route.page === "profile-editor") updateProfileDropdowns();
    if (route.page === "trip-editor") updateTripDropdowns();
    return;
  }
  const vaultSyncChanged = changes.mdacEncryptedVaultManifest?.newValue || Object.keys(changes).some((key) => key.startsWith("mdacVaultChunk_"));
  if (areaName !== "sync" || !vaultSyncChanged) return;
  loadBestEnvelope().then(async (loaded) => {
    if (loaded.envelope && loaded.envelope.updatedAt > (envelope?.updatedAt ?? 0)) {
      if (vaultKey) {
        try { records = await decryptWithDataKey(loaded.envelope, vaultKey); }
        catch { return; }
      }
      envelope = loaded.envelope;
      notice = vaultKey ? "Encrypted changes received from Chrome Sync." : "Encrypted vault received from Chrome Sync. Unlock to continue.";
      noticeKind = "success";
      if (!document.activeElement?.matches("input,textarea")) render();
    }
  }).catch(() => { /* The locked screen remains usable with the last local envelope. */ });
});

boot();
