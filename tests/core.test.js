import test from "node:test";
import assert from "node:assert/strict";
import {
  addCalendarMonths, createVault, emptyRecords, expiryWarning, formatMDACDate,
  loadBestEnvelope, normalizeRecords, parseISODate, persistEnvelope, rotateRecoveryKey, unlockWithPassphrase,
  unlockWithRecoveryKey, validateProfile, validateTrip,
} from "../core.js";
import { ACCOMMODATION_CITIES, ACCOMMODATION_STATES } from "../accommodation-options.js";

const profile = {
  id: "p1", displayName: "Ari", passportName: "ARI TAN", passportNumber: "X12345",
  nationality: "AUS", placeOfBirth: "SGP", sex: "1", dateOfBirth: "1990-02-14", passportExpiry: "2027-01-30",
  email: "ari@example.com", phoneCode: "61", mobile: "412345678",
};
const trip = {
  id: "t1", label: "Winter", arrivalDate: "2026-08-31", departureDate: "2026-09-06",
  mode: "1", lastPort: "SIN", transportNo: "QF1", passengerIds: ["p1", "deleted"],
};

test("calendar-month comparison clamps to the last valid day", () => {
  assert.equal(addCalendarMonths("2026-08-31", 6), "2027-02-28");
  assert.equal(addCalendarMonths("2024-08-31", 6), "2025-02-28");
  assert.equal(addCalendarMonths("2024-08-29", 6), "2025-02-28");
});

test("invalid calendar dates are rejected and MDAC dates are day-first", () => {
  assert.equal(parseISODate("2026-02-30"), null);
  assert.equal(formatMDACDate("2026-12-07"), "07/12/2026");
});

test("MDAC accommodation options cover all states and preserve city codes", () => {
  const expectedCityCounts = { "01": 62, "02": 35, "03": 23, "04": 21, "05": 45, "06": 39, "07": 26, "08": 73, "09": 7, "10": 63, "11": 21, "12": 33, "13": 56, "14": 5, "15": 1, "16": 1 };
  assert.equal(ACCOMMODATION_STATES.length, 16);
  assert.equal(Object.keys(ACCOMMODATION_CITIES).length, ACCOMMODATION_STATES.length);
  let cityCount = 0;
  for (const state of ACCOMMODATION_STATES) {
    const cities = ACCOMMODATION_CITIES[state.value];
    assert.ok(cities.length > 0, `${state.label} must have a city option`);
    assert.equal(cities.length, expectedCityCounts[state.value], `${state.label} city count must match the live form`);
    assert.ok(cities.every((city) => city.value.startsWith(state.value)), `${state.label} city codes must be state-prefixed`);
    assert.equal(new Set(cities.map((city) => city.value)).size, cities.length, `${state.label} city codes must be unique`);
    cityCount += cities.length;
  }
  assert.equal(cityCount, 511);
  assert.deepEqual(ACCOMMODATION_CITIES["15"], [{ value: "1501", label: "W.P LABUAN" }]);
  assert.equal(ACCOMMODATION_CITIES["10"].filter((city) => city.label === "BANDAR PUNCAK ALAM").length, 2);
});

test("expiry warning uses arrival plus six calendar months and catches expired-at-arrival", () => {
  assert.equal(expiryWarning({ ...profile, passportExpiry: "2027-02-28" }, trip), null);
  assert.deepEqual(expiryWarning({ ...profile, passportExpiry: "2027-02-27" }, trip), {
    name: "Ari", expiryDate: "2027-02-27", thresholdDate: "2027-02-28", expiredAtArrival: false,
  });
  assert.equal(expiryWarning({ ...profile, passportExpiry: "2026-08-30" }, trip).expiredAtArrival, true);
});

test("normalizing removed traveller also removes stale trip passenger references", () => {
  const normalized = normalizeRecords({ profiles: [profile], trips: [trip] });
  assert.deepEqual(normalized.trips[0].passengerIds, ["p1"]);
  assert.deepEqual(normalizeRecords(emptyRecords()), { profiles: [], trips: [] });
});

test("profile and trip validation check required values, dates, and ordering", () => {
  assert.deepEqual(validateProfile(profile), []);
  assert.deepEqual(validateTrip(trip), []);
  assert.ok(validateProfile({ ...profile, email: "bad", passportExpiry: "2026-02-30" }).length > 0);
  assert.ok(validateProfile({ ...profile, placeOfBirth: "" }).includes("placeOfBirth"));
  assert.ok(validateTrip({ ...trip, departureDate: "2026-08-30" }).includes("departureDate (must be on or after arrival)"));
});

test("vault encrypts records and supports passphrase and recovery unlock", async () => {
  const created = await createVault("a long memorable passphrase", { profiles: [profile], trips: [trip] });
  assert.equal(typeof created.envelope.data.ciphertext, "string");
  assert.ok(!created.envelope.data.ciphertext.includes("ARI TAN"));
  assert.deepEqual((await unlockWithPassphrase(created.envelope, "a long memorable passphrase")).records, { profiles: [profile], trips: [{ ...trip, passengerIds: ["p1"] , overrides: {} }] });
  await assert.rejects(unlockWithPassphrase(created.envelope, "incorrect passphrase"));
  assert.deepEqual((await unlockWithRecoveryKey(created.envelope, created.recoveryKey)).records.profiles, [profile]);
});

test("rotating the recovery key invalidates the old key and preserves encrypted records", async () => {
  const created = await createVault("another long memorable phrase", { profiles: [profile], trips: [] });
  const rotated = await rotateRecoveryKey(created.envelope, created.key, created.records);
  assert.notEqual(rotated.recoveryKey, created.recoveryKey);
  assert.deepEqual((await unlockWithRecoveryKey(rotated.envelope, rotated.recoveryKey)).records.profiles, [profile]);
  await assert.rejects(unlockWithRecoveryKey(rotated.envelope, created.recoveryKey));
  assert.deepEqual((await unlockWithPassphrase(rotated.envelope, "another long memorable phrase")).records.profiles, [profile]);
});

test("local and Chrome Sync storage contain only the encrypted vault envelope", async () => {
  const priorChrome = globalThis.chrome;
  const local = {};
  const sync = {};
  const select = (store, keys) => {
    if (keys === null) return { ...store };
    const names = Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(names.filter((key) => key in store).map((key) => [key, store[key]]));
  };
  globalThis.chrome = { storage: {
    local: {
      get: async (keys) => select(local, keys),
      set: async (values) => Object.assign(local, values),
    },
    sync: {
      get: async (keys) => select(sync, keys),
      set: async (values) => Object.assign(sync, values),
      remove: async (keys) => (Array.isArray(keys) ? keys : [keys]).forEach((key) => delete sync[key]),
    },
  } };
  try {
    const created = await createVault("storage test passphrase", { profiles: [profile], trips: [] });
    const result = await persistEnvelope(created.envelope);
    assert.equal(result.synced, true);
    assert.equal(JSON.stringify(local).includes("ARI TAN"), false);
    assert.equal(JSON.stringify(sync).includes("X12345"), false);
    assert.equal(JSON.stringify(sync).includes("ari@example.com"), false);
    const loaded = await loadBestEnvelope();
    assert.equal(loaded.syncAvailable, true);
    assert.deepEqual((await unlockWithPassphrase(loaded.envelope, "storage test passphrase")).records.profiles, [profile]);
  } finally {
    if (priorChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = priorChrome;
  }
});
