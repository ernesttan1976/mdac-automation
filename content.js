const REQUIRED_FIELDS = [
  "name", "passNo", "nationality", "pob", "sex", "dob", "passExpDte", "email", "confirmEmail",
  "region", "mobile", "arrDt", "depDt", "trvlMode", "embark", "vesselNm",
];
const ACCOMMODATION_FIELDS = [
  "accommodationStay", "accommodationAddress1", "accommodationState", "accommodationCity", "accommodationPostcode",
];
const EXPECTED_LABELS = {
  name: "Name", passNo: "Passport No.", nationality: "Nationality / Citizenship", pob: "Place of Birth",
  sex: "Sex", dob: "Date of Birth", passExpDte: "Date of Passport Expiry", email: "Email Address",
  confirmEmail: "Confirm Email Address", region: "Country / Region Code", mobile: "Mobile No.",
  arrDt: "Date of Arrival", depDt: "Date of Departure", trvlMode: "Mode of Travel",
  embark: "Last Port of Embarkation before Malaysia", vesselNm: "Flight / Vessel / Transportation No.",
  accommodationStay: "Accommodation of Stay", accommodationAddress1: "Address (In Malaysia)",
  accommodationState: "State", accommodationCity: "City", accommodationPostcode: "Postcode",
};
let dropdownCacheTimer = null;
let dropdownCacheRunning = false;
let dropdownCacheRequested = false;

function findControl(form, name) {
  const byId = [...form.querySelectorAll(`[id="${CSS.escape(name)}"]`)];
  const byName = [...form.querySelectorAll(`[name="${CSS.escape(name)}"]`)];
  const matches = [...new Set([...byId, ...byName])];
  return matches.length === 1 ? matches[0] : null;
}

function getForm() {
  const forms = [...document.querySelectorAll('form[name="permohonan"]')];
  return forms.length === 1 ? forms[0] : null;
}

function visibility(element) {
  if (!element) return false;
  const style = getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
}

function labelFor(form, control) {
  const labels = [...form.querySelectorAll("label")];
  const linked = labels.find((label) => label.htmlFor && label.htmlFor === control.id);
  const parent = control.closest(".form-group")?.querySelector("label");
  return (linked ?? parent)?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

function inspect(requestedNationality = "") {
  if (location.protocol !== "https:" || location.hostname !== "imigresen-online.imi.gov.my" || !location.pathname.startsWith("/mdac/")) {
    return { ok: false, reason: "Open the official MDAC registration page before preparing a form." };
  }
  const form = getForm();
  if (!form) return { ok: false, reason: "The expected MDAC registration form was not found. The page mapping needs review." };
  const missing = REQUIRED_FIELDS.filter((name) => {
    const control = findControl(form, name);
    return !control || !visibility(control) || !normalize(labelFor(form, control)).includes(normalize(EXPECTED_LABELS[name]));
  });
  if (missing.length) return { ok: false, reason: `Required MDAC controls are missing or ambiguous: ${missing.join(", ")}. The page mapping needs review.` };
  const nationality = requestedNationality || findControl(form, "nationality")?.value || "";
  return { ok: true, accommodationRequired: isAccommodationRequired(nationality) };
}

function normalize(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().toLocaleUpperCase();
}

function findOption(select, value) {
  if (!(select instanceof HTMLSelectElement)) return null;
  const wanted = normalize(value);
  const byValue = [...select.options].filter((option) => option.value !== "" && normalize(option.value) === wanted);
  if (byValue.length) return byValue.every((option) => option.value === byValue[0].value) ? byValue[0] : null;
  const byLabel = [...select.options].filter((option) => option.value !== "" && normalize(option.textContent) === wanted);
  return byLabel.length === 1 ? byLabel[0] : null;
}

function setValue(control, value) {
  if (control instanceof HTMLSelectElement) {
    const option = findOption(control, value);
    if (!option) return false;
    control.value = option.value;
  } else if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
    const prototype = control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value").set.call(control, String(value ?? ""));
  } else return false;
  control.dispatchEvent(new Event("input", { bubbles: true }));
  control.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function restoreSelect(control, value) {
  control.value = value;
  control.dispatchEvent(new Event("input", { bubbles: true }));
  control.dispatchEvent(new Event("change", { bubbles: true }));
}

function waitFor(predicate, timeout = 4500) {
  return new Promise((resolve) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve(true);
      } else if (Date.now() - started >= timeout) {
        clearInterval(timer);
        resolve(false);
      }
    }, 100);
  });
}

function waitForOptionsUpdate(select, predicate, timeout = 4500) {
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      if (!predicate()) return;
      observer.disconnect();
      clearTimeout(timer);
      resolve(true);
    });
    const timer = setTimeout(() => {
      observer.disconnect();
      resolve(false);
    }, timeout);
    observer.observe(select, { childList: true, subtree: true, attributes: true });
  });
}

function isAccommodationRequired(nationality) {
  const countryField = document.querySelector("#mdacVisaCountry");
  if (!countryField?.value) return null;
  const countries = countryField.value.split(",").map((value) => value.trim());
  return countries.includes("ALL") || countries.includes(nationality);
}

function optionList(form, name) {
  const select = findControl(form, name);
  if (!(select instanceof HTMLSelectElement)) return [];
  return [...select.options]
    .filter((option) => option.value.trim())
    .map((option) => ({ value: option.value, label: normalize(option.textContent) }));
}

function dropdownOptionLists(form) {
  return {
    nationality: optionList(form, "nationality"),
    placeOfBirth: optionList(form, "pob"),
    phoneRegion: optionList(form, "region"),
    embark: optionList(form, "embark"),
    accommodationState: optionList(form, "accommodationState"),
  };
}

async function readDropdownOptions() {
  if (location.protocol !== "https:" || location.hostname !== "imigresen-online.imi.gov.my" || !location.pathname.startsWith("/mdac/")) {
    return { ok: false, reason: "Open the official MDAC registration page before loading dropdown choices." };
  }
  const form = getForm();
  if (!form) return { ok: false, reason: "The expected MDAC registration form was not found. The page mapping needs review." };
  const fields = ["nationality", "pob", "region"];
  const invalid = fields.filter((name) => {
    const control = findControl(form, name);
    return !(control instanceof HTMLSelectElement) || !visibility(control);
  });
  if (invalid.length) return { ok: false, reason: `MDAC dropdown controls are missing or ambiguous: ${invalid.join(", ")}. The page mapping needs review.` };

  let lists = dropdownOptionLists(form);
  const complete = () => ["nationality", "placeOfBirth", "phoneRegion"].every((key) => lists[key].length > 0);
  if (!complete()) {
    await waitFor(() => {
      lists = dropdownOptionLists(form);
      return complete();
    }, 10000);
  }
  if (!complete()) {
    return { ok: false, reason: "The MDAC dropdown lists are still empty. Wait for the registration form to finish loading and retry." };
  }
  return { ok: true, options: { ...lists, fetchedAt: Date.now() } };
}

async function cacheInitialDropdownOptions() {
  const result = await readDropdownOptions();
  if (!result.ok) return;
  const { mdacDropdownOptions } = await chrome.storage.local.get("mdacDropdownOptions");
  const keys = ["nationality", "placeOfBirth", "phoneRegion", "embark", "accommodationState"];
  const unchanged = keys.every((key) => JSON.stringify(mdacDropdownOptions?.[key]) === JSON.stringify(result.options[key]));
  if (!unchanged) await chrome.storage.local.set({ mdacDropdownOptions: result.options });
}

function scheduleDropdownOptionCache() {
  dropdownCacheRequested = true;
  clearTimeout(dropdownCacheTimer);
  dropdownCacheTimer = setTimeout(async () => {
    if (dropdownCacheRunning) return;
    dropdownCacheRunning = true;
    try {
      while (dropdownCacheRequested) {
        dropdownCacheRequested = false;
        try { await cacheInitialDropdownOptions(); } catch { /* Keep the last successful local option cache. */ }
      }
    } finally {
      dropdownCacheRunning = false;
    }
  }, 250);
}

function observeDropdownOptions() {
  const form = getForm();
  if (!form) return;
  const names = ["nationality", "pob", "region", "embark", "accommodationState"];
  const observer = new MutationObserver(scheduleDropdownOptionCache);
  for (const name of names) {
    const select = findControl(form, name);
    if (select instanceof HTMLSelectElement) {
      observer.observe(select, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["value"] });
    }
  }
  form.addEventListener("change", (event) => {
    if (names.some((name) => event.target?.id === name || event.target?.name === name)) scheduleDropdownOptionCache();
  });
}

function preflight(profile, trip, form) {
  const controls = Object.fromEntries([...REQUIRED_FIELDS, ...ACCOMMODATION_FIELDS, "accommodationAddress2"].map((name) => [name, findControl(form, name)]));
  const missing = REQUIRED_FIELDS.filter((name) => !controls[name] || !visibility(controls[name]));
  if (missing.length) return { error: `Required MDAC controls are missing or ambiguous: ${missing.join(", ")}. The page mapping needs review.` };
  const requiredAccommodation = isAccommodationRequired(profile.nationality);
  if (requiredAccommodation === null) return { error: "MDAC has not finished loading its accommodation rules. Wait for the page to finish loading and try again." };
  if (requiredAccommodation) {
    const missingAccommodation = ACCOMMODATION_FIELDS.filter((name) => !controls[name] || !normalize(labelFor(form, controls[name])).includes(normalize(EXPECTED_LABELS[name])));
    if (missingAccommodation.length) return { error: `Accommodation is required, but these controls are missing or ambiguous: ${missingAccommodation.join(", ")}. The page mapping needs review.` };
  }
  const values = {
    name: profile.passportName,
    passNo: profile.passportNumber,
    nationality: profile.nationality,
    pob: profile.placeOfBirth,
    sex: profile.sex,
    dob: profile.dateOfBirth,
    passExpDte: profile.passportExpiry,
    email: profile.email,
    confirmEmail: profile.email,
    region: profile.phoneCode,
    mobile: profile.mobile,
    arrDt: trip.arrivalDate,
    depDt: trip.departureDate,
    trvlMode: trip.mode,
    embark: trip.lastPort,
    vesselNm: trip.transportNo,
  };
  if (requiredAccommodation) Object.assign(values, {
    accommodationStay: trip.accommodationType,
    accommodationAddress1: trip.address1,
    accommodationAddress2: trip.address2 ?? "",
    accommodationState: trip.state,
    accommodationCity: trip.city,
    accommodationPostcode: trip.postcode,
  });
  const absentValues = Object.entries(values).filter(([name, value]) => !["accommodationAddress1", "accommodationAddress2"].includes(name) && !String(value ?? "").trim()).map(([name]) => name);
  if (absentValues.length) return { error: `The preview has no value for required MDAC controls: ${absentValues.join(", ")}. Update the traveller or trip first.` };
  if (requiredAccommodation) {
    const address = String(values.accommodationAddress1).trim();
    if (/^(NA|N\/A|NULL|NIL)$/i.test(address)) return { error: "MDAC does not accept NA, N/A, NULL, or NIL as the accommodation address." };
    if (!/^\d{5}$/.test(String(values.accommodationPostcode))) return { error: "MDAC requires a five-digit accommodation postcode." };
    if (String(values.accommodationAddress1).length > 100 || String(values.accommodationAddress2 ?? "").length > 100) return { error: "MDAC accommodation address lines allow up to 100 characters each." };
  }
  for (const [name, value] of Object.entries(values)) {
    if (!value && name === "accommodationAddress2") continue;
    const control = controls[name];
    if (!control && name === "accommodationAddress2") continue;
    if (control instanceof HTMLSelectElement && !["accommodationCity", "region"].includes(name) && !findOption(control, value)) {
      return { error: `The exact saved value for “${labelFor(form, control) || name}” does not appear in the MDAC options. No form values were filled.` };
    }
    if (!(control instanceof HTMLSelectElement) && !(control instanceof HTMLInputElement) && !(control instanceof HTMLTextAreaElement)) {
      return { error: `The MDAC control “${name}” is not a supported visible input. No form values were filled.` };
    }
  }
  return { controls, values, requiredAccommodation };
}

async function fill(payload) {
  const status = inspect(payload.profile?.nationality);
  if (!status.ok) return status;
  const form = getForm();
  const checked = preflight(payload.profile, payload.trip, form);
  if (checked.error) return { ok: false, reason: checked.error };
  const { controls, values, requiredAccommodation } = checked;

  // Place of birth and nationality both refresh dependent controls on MDAC.
  // Resolve them in sequence so a late response cannot overwrite the final
  // nationality-driven phone-code list.
  const nationalityControl = controls.nationality;
  const previousNationality = nationalityControl.value;
  const placeOfBirthControl = controls.pob;
  const previousPlaceOfBirth = placeOfBirthControl.value;
  const regionControl = controls.region;
  const placeOption = findOption(placeOfBirthControl, values.pob);
  const nationalityOption = findOption(nationalityControl, values.nationality);
  if (!placeOption) return { ok: false, reason: "The exact place-of-birth value is not present in MDAC’s options. No form values were filled." };
  if (!nationalityOption) return { ok: false, reason: "The exact nationality value is not present in MDAC’s options. No form values were filled." };
  if (placeOfBirthControl.value !== placeOption.value) {
    const updated = waitForOptionsUpdate(regionControl, () => true);
    if (!setValue(placeOfBirthControl, values.pob)) return { ok: false, reason: "MDAC did not accept the exact place-of-birth value. No form values were filled." };
    if (!await updated) {
      restoreSelect(placeOfBirthControl, previousPlaceOfBirth);
      return { ok: false, reason: "MDAC did not refresh dependent options after place of birth changed. The place-of-birth selection was restored; no other values were filled." };
    }
  }
  const refreshedRegion = waitForOptionsUpdate(regionControl, () => Boolean(findOption(regionControl, values.region)));
  if (!setValue(nationalityControl, values.nationality)) {
    restoreSelect(placeOfBirthControl, previousPlaceOfBirth);
    return { ok: false, reason: "MDAC did not accept the exact nationality value. No other values were filled." };
  }
  if (!await refreshedRegion) {
    restoreSelect(nationalityControl, previousNationality);
    restoreSelect(placeOfBirthControl, previousPlaceOfBirth);
    return { ok: false, reason: "MDAC did not load an exact matching phone country/region code after nationality changed. The temporary selections were restored; no other values were filled." };
  }
  if (requiredAccommodation) {
    const accommodation = document.querySelector("#formAccommodation");
    const visible = await waitFor(() => visibility(accommodation), 1500);
    const missingAccommodation = ACCOMMODATION_FIELDS.filter((name) => !controls[name] || !visibility(controls[name]));
    if (!visible || missingAccommodation.length) {
      restoreSelect(nationalityControl, previousNationality);
      restoreSelect(placeOfBirthControl, previousPlaceOfBirth);
      return { ok: false, reason: `Accommodation is required for this nationality, but MDAC did not show all expected controls: ${missingAccommodation.join(", ") || "accommodation section"}. The nationality selection was restored; no other values were filled.` };
    }
  }

  // The MDAC city list is populated after a state change. Resolve it before writing
  // traveller or trip details, and restore the prior state if the exact city is absent.
  let cityOption = null;
  let previousState = "";
  if (requiredAccommodation) {
    const stateControl = controls.accommodationState;
    previousState = stateControl.value;
    const cityControl = controls.accommodationCity;
    const stateOption = findOption(stateControl, values.accommodationState);
    if (!stateOption) {
      restoreSelect(nationalityControl, previousNationality);
      restoreSelect(placeOfBirthControl, previousPlaceOfBirth);
      return { ok: false, reason: "The exact accommodation state is not present in MDAC’s options. The nationality selection was restored; no other values were filled." };
    }
    let ready = stateControl.value === stateOption.value && cityControl.options.length > 1;
    if (!ready) {
      const cityLoaded = waitForOptionsUpdate(cityControl, () => cityControl.options.length > 1 && Boolean(findOption(cityControl, values.accommodationCity)), 5000);
      if (!setValue(stateControl, values.accommodationState)) {
        restoreSelect(nationalityControl, previousNationality);
        restoreSelect(placeOfBirthControl, previousPlaceOfBirth);
        return { ok: false, reason: "MDAC did not accept the exact accommodation state. The nationality selection was restored; no other values were filled." };
      }
      ready = await cityLoaded;
    }
    cityOption = ready ? findOption(cityControl, values.accommodationCity) : null;
    if (!cityOption) {
      restoreSelect(stateControl, previousState);
      restoreSelect(nationalityControl, previousNationality);
      restoreSelect(placeOfBirthControl, previousPlaceOfBirth);
      return { ok: false, reason: "The exact accommodation city did not appear after selecting the state. The temporary selections were restored and no other values were filled; check the trip’s city and the MDAC mapping." };
    }
  }

  const dateFields = new Set(["dob", "passExpDte", "arrDt", "depDt"]);
  const ordered = ["name", "passNo", "sex", "dob", "passExpDte", "email", "confirmEmail", "region", "mobile", "arrDt", "depDt", "trvlMode", "embark", "vesselNm"];
  for (const name of ordered) {
    const value = dateFields.has(name) ? formatDate(values[name]) : values[name];
    if (!setValue(controls[name], value)) return { ok: false, reason: `MDAC did not accept the exact value for “${labelFor(form, controls[name]) || name}”. Review the form; nothing was submitted.` };
  }
  if (requiredAccommodation) {
    const accommodationOrder = ["accommodationStay", "accommodationAddress1", "accommodationAddress2"];
    for (const name of accommodationOrder) {
      if (!controls[name]) continue;
      if (!setValue(controls[name], values[name])) return { ok: false, reason: `MDAC did not accept the exact accommodation value for “${name}”. Review the form; nothing was submitted.` };
    }
    if (!setValue(controls.accommodationCity, cityOption.value)) return { ok: false, reason: "MDAC did not accept the matched city. Review the form; nothing was submitted." };
    if (!setValue(controls.accommodationPostcode, values.accommodationPostcode)) return { ok: false, reason: "MDAC did not accept the saved postcode. Review the form; nothing was submitted." };
  }

  const failed = Object.entries(values).filter(([name, intended]) => {
    const control = controls[name];
    if (!control) return name !== "accommodationAddress2" || Boolean(intended);
    if (control instanceof HTMLSelectElement) return control.value !== (name === "accommodationCity" ? cityOption?.value : findOption(control, intended)?.value);
    return normalize(control.value) !== normalize(dateFields.has(name) ? formatDate(intended) : intended);
  }).map(([name]) => name);
  if (failed.length) return { ok: false, reason: `MDAC’s visible controls did not retain these values: ${failed.join(", ")}. Review each field before continuing.` };
  return { ok: true, reason: "Values are filled and verified. Review the page, complete CAPTCHA yourself, and submit on MDAC when ready." };
}

function validatePreview(profile, trip) {
  const status = inspect(profile?.nationality);
  if (!status.ok) return status;
  const checked = preflight(profile, trip, getForm());
  if (checked.error) return { ok: false, reason: checked.error };
  return {
    ok: true,
    accommodationRequired: checked.requiredAccommodation,
    reason: checked.requiredAccommodation
      ? "Required controls and available options match. Phone region is checked after nationality refresh; the city is checked after its state-dependent list loads, before other values are filled."
      : "Required controls and available options match. Phone region is checked after the nationality-dependent list loads, before other values are filled.",
  };
}

function formatDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "mdac-get-dropdown-options") {
    readDropdownOptions().then(sendResponse).catch(() => sendResponse({ ok: false, reason: "Could not read the MDAC dropdown choices. Reload the registration page and retry." }));
    return true;
  }
  if (message?.type === "mdac-inspect") {
    sendResponse(inspect(message.nationality));
    return false;
  }
  if (message?.type === "mdac-validate") {
    sendResponse(validatePreview(message.profile, message.trip));
    return false;
  }
  if (message?.type === "mdac-fill") {
    fill(message.payload).then(sendResponse).catch(() => sendResponse({ ok: false, reason: "MDAC could not safely complete the fill. Review the form; nothing was submitted." }));
    return true;
  }
  return false;
});

scheduleDropdownOptionCache();
observeDropdownOptions();
