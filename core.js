export const LOCK_AFTER_MS = 15 * 60 * 1000;
export const SYNC_CHUNK_SIZE = 5000;
const ITERATIONS = 310_000;
const LOCAL_KEY = "mdacEncryptedVault";
const MANIFEST_KEY = "mdacEncryptedVaultManifest";
const CHUNK_PREFIX = "mdacVaultChunk_";
const AAD_KEY = new TextEncoder().encode("mdac-vault-dek-v1");
const AAD_RECORDS = new TextEncoder().encode("mdac-vault-records-v1");

const toBase64 = (bytes) => {
  const array = new Uint8Array(bytes);
  let binary = "";
  for (let offset = 0; offset < array.length; offset += 0x8000) binary += String.fromCharCode(...array.subarray(offset, offset + 0x8000));
  return btoa(binary);
};
const fromBase64 = (value) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
const randomBytes = (length) => crypto.getRandomValues(new Uint8Array(length));

async function derivePassphraseKey(passphrase, salt, iterations = ITERATIONS) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function deriveRecoveryKey(recoveryKey) {
  const material = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(recoveryKey.trim()));
  return crypto.subtle.importKey("raw", material, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function wrapKey(keyToWrap, wrappingKey) {
  const iv = randomBytes(12);
  const wrapped = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD_KEY }, wrappingKey, keyToWrap);
  return { iv: toBase64(iv), ciphertext: toBase64(wrapped) };
}

async function unwrapKey(wrapped, wrappingKey) {
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(wrapped.iv), additionalData: AAD_KEY }, wrappingKey, fromBase64(wrapped.ciphertext));
}

async function encryptRecords(key, records) {
  const iv = randomBytes(12);
  const plaintext = new TextEncoder().encode(JSON.stringify(records));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD_RECORDS }, key, plaintext);
  return { iv: toBase64(iv), ciphertext: toBase64(ciphertext) };
}

async function decryptRecords(key, data) {
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(data.iv), additionalData: AAD_RECORDS }, key, fromBase64(data.ciphertext));
  return JSON.parse(new TextDecoder().decode(plaintext));
}

export function newId() {
  return crypto.randomUUID();
}

export function emptyRecords() {
  return { profiles: [], trips: [] };
}

export function normalizeRecords(records) {
  const profiles = Array.isArray(records?.profiles) ? records.profiles : [];
  const trips = Array.isArray(records?.trips) ? records.trips : [];
  const profileIds = new Set(profiles.map((profile) => profile.id));
  return {
    profiles,
    trips: trips.map((trip) => ({
      ...trip,
      passengerIds: (trip.passengerIds ?? []).filter((id) => profileIds.has(id)),
      overrides: trip.overrides ?? {},
    })),
  };
}

export function addCalendarMonths(dateString, months) {
  const date = parseISODate(dateString);
  if (!date) return "";
  const day = date.getUTCDate();
  const targetMonth = date.getUTCMonth() + months;
  const first = new Date(Date.UTC(date.getUTCFullYear(), targetMonth, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, lastDay));
  return formatISODate(first);
}

export function parseISODate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.valueOf()) || formatISODate(date) !== value ? null : date;
}

export function formatISODate(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export function formatMDACDate(value) {
  const date = parseISODate(value);
  return date ? `${String(date.getUTCDate()).padStart(2, "0")}/${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}` : "";
}

export function expiryWarning(profile, trip) {
  const threshold = addCalendarMonths(trip.arrivalDate, 6);
  const expiry = parseISODate(profile.passportExpiry);
  const arrival = parseISODate(trip.arrivalDate);
  if (!threshold || !expiry || !arrival || expiry >= arrival && expiry >= parseISODate(threshold)) return null;
  return { name: profile.displayName, expiryDate: profile.passportExpiry, thresholdDate: threshold, expiredAtArrival: expiry < arrival };
}

export function validateProfile(profile) {
  const required = ["displayName", "passportName", "passportNumber", "nationality", "placeOfBirth", "sex", "dateOfBirth", "passportExpiry", "email", "phoneCode", "mobile"];
  const missing = required.filter((field) => !String(profile[field] ?? "").trim());
  for (const field of ["dateOfBirth", "passportExpiry"]) if (profile[field] && !parseISODate(profile[field])) missing.push(`${field} (valid date required)`);
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) missing.push("email (valid email required)");
  if (profile.passportName?.length > 60) missing.push("passportName (maximum 60 characters on MDAC)");
  if (profile.passportNumber && (!/^[A-Za-z0-9 ]+$/.test(profile.passportNumber) || profile.passportNumber.length > 12)) missing.push("passportNumber (use up to 12 letters, numbers, or spaces)");
  if (profile.email?.length > 100) missing.push("email (maximum 100 characters on MDAC)");
  if (profile.mobile && !/^\d{1,12}$/.test(profile.mobile)) missing.push("mobile (use 1–12 digits, as accepted by MDAC)");
  if (profile.nationality && !/^[A-Za-z0-9]{3}$/.test(profile.nationality)) missing.push("nationality (enter the exact 3-character MDAC value)");
  if (profile.placeOfBirth && !/^[A-Za-z0-9]{3}$/.test(profile.placeOfBirth)) missing.push("placeOfBirth (enter the exact 3-character MDAC value)");
  return missing;
}

export function validateTrip(trip) {
  const required = ["label", "arrivalDate", "departureDate", "mode", "transportNo", "lastPort"];
  const missing = required.filter((field) => !String(trip[field] ?? "").trim());
  for (const field of ["arrivalDate", "departureDate"]) if (trip[field] && !parseISODate(trip[field])) missing.push(`${field} (valid date required)`);
  if (parseISODate(trip.arrivalDate) && parseISODate(trip.departureDate) && trip.departureDate < trip.arrivalDate) missing.push("departureDate (must be on or after arrival)");
  if (trip.transportNo && trip.transportNo.length > 30) missing.push("transportNo (maximum 30 characters on MDAC)");
  return missing;
}

export async function createVault(passphrase, records = emptyRecords()) {
  if (passphrase.length < 12) throw new Error("Use a vault passphrase of at least 12 characters.");
  const salt = randomBytes(16);
  const dek = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const rawDek = await crypto.subtle.exportKey("raw", dek);
  const recoveryKey = toBase64(randomBytes(32)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const passKey = await derivePassphraseKey(passphrase, salt);
  const recoveryWrappingKey = await deriveRecoveryKey(recoveryKey);
  const envelope = {
    version: 1,
    updatedAt: Date.now(),
    salt: toBase64(salt),
    iterations: ITERATIONS,
    passphraseWrap: await wrapKey(rawDek, passKey),
    recoveryWrap: await wrapKey(rawDek, recoveryWrappingKey),
    data: await encryptRecords(dek, normalizeRecords(records)),
  };
  return { envelope, recoveryKey, key: dek, records: normalizeRecords(records) };
}

export async function unlockWithPassphrase(envelope, passphrase) {
  const wrappingKey = await derivePassphraseKey(passphrase, fromBase64(envelope.salt), envelope.iterations ?? ITERATIONS);
  const rawDek = await unwrapKey(envelope.passphraseWrap, wrappingKey);
  return unlockWithDek(envelope, rawDek);
}

export async function unlockWithRecoveryKey(envelope, recoveryKey) {
  const wrappingKey = await deriveRecoveryKey(recoveryKey);
  const rawDek = await unwrapKey(envelope.recoveryWrap, wrappingKey);
  return unlockWithDek(envelope, rawDek);
}

async function unlockWithDek(envelope, rawDek) {
  const key = await crypto.subtle.importKey("raw", rawDek, { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
  return { key, records: normalizeRecords(await decryptRecords(key, envelope.data)) };
}

export async function decryptWithDataKey(envelope, key) {
  return normalizeRecords(await decryptRecords(key, envelope.data));
}

export async function rotateRecoveryKey(envelope, key, records) {
  const recoveryKey = toBase64(randomBytes(32)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const dek = await crypto.subtle.exportKey("raw", key);
  const recoveryWrappingKey = await deriveRecoveryKey(recoveryKey);
  return {
    recoveryKey,
    envelope: { ...envelope, updatedAt: Date.now(), recoveryWrap: await wrapKey(dek, recoveryWrappingKey), data: await encryptRecords(key, normalizeRecords(records)) },
  };
}

export async function reencrypt(envelope, key, records) {
  return { ...envelope, updatedAt: Date.now(), data: await encryptRecords(key, normalizeRecords(records)) };
}

export function recoveryKeyText(key) {
  return key.match(/.{1,8}/g)?.join("-") ?? key;
}

export function parseRecoveryKey(text) {
  return text.replace(/-/g, "").trim();
}

function chunkKey(generation, index) {
  return `${CHUNK_PREFIX}${generation}_${index}`;
}

export async function loadBestEnvelope() {
  const localResult = await chrome.storage.local.get(LOCAL_KEY);
  let manifestResult = {};
  try { manifestResult = await chrome.storage.sync.get(MANIFEST_KEY); } catch { /* Local encrypted copy remains usable when Sync is unavailable. */ }
  let local = localResult[LOCAL_KEY] ?? null;
  const manifest = manifestResult[MANIFEST_KEY];
  let synced = null;
  if (manifest?.generation && Number.isInteger(manifest.chunkCount)) {
    try {
      const keys = Array.from({ length: manifest.chunkCount }, (_, index) => chunkKey(manifest.generation, index));
      const chunkResult = await chrome.storage.sync.get(keys);
      const ciphertext = keys.map((key) => chunkResult[key] ?? "").join("");
      if (ciphertext.length === manifest.ciphertextLength) synced = { ...manifest.envelope, data: { iv: manifest.dataIv, ciphertext } };
    } catch { /* A partial or unavailable Sync copy never replaces the local envelope. */ }
  }
  const best = !local || (synced && synced.updatedAt > local.updatedAt) ? synced : local;
  if (best && best !== local) await chrome.storage.local.set({ [LOCAL_KEY]: best });
  return { envelope: best, syncAvailable: Boolean(synced), hasLocal: Boolean(local) };
}

export async function persistEnvelope(envelope) {
  await chrome.storage.local.set({ [LOCAL_KEY]: envelope });
  try {
    await syncEnvelope(envelope);
    return { synced: true, message: "Encrypted vault saved on this device and to Chrome Sync." };
  } catch {
    return { synced: false, message: "Saved encrypted on this device. Chrome Sync could not be updated; check sync space and try another edit." };
  }
}

async function syncEnvelope(envelope) {
  const generation = crypto.randomUUID().replace(/-/g, "");
  const ciphertext = envelope.data.ciphertext;
  const chunks = [];
  for (let offset = 0; offset < ciphertext.length; offset += SYNC_CHUNK_SIZE) chunks.push(ciphertext.slice(offset, offset + SYNC_CHUNK_SIZE));
  const old = await chrome.storage.sync.get(null);
  const oldKeys = Object.keys(old).filter((key) => key.startsWith(CHUNK_PREFIX));
  const oldValues = Object.fromEntries(oldKeys.map((key) => [key, old[key]]));
  const oldManifest = old[MANIFEST_KEY];
  const freshKeys = chunks.map((_, index) => chunkKey(generation, index));
  const { data, ...envelopeMetadata } = envelope;
  const manifest = {
    generation,
    chunkCount: chunks.length,
    ciphertextLength: ciphertext.length,
    dataIv: envelope.data.iv,
    updatedAt: envelope.updatedAt,
    envelope: envelopeMetadata,
  };
  try {
    if (oldKeys.length) await chrome.storage.sync.remove(oldKeys);
    for (let offset = 0; offset < chunks.length; offset += 8) {
      await chrome.storage.sync.set(Object.fromEntries(chunks.slice(offset, offset + 8).map((chunk, index) => [freshKeys[offset + index], chunk])));
    }
    await chrome.storage.sync.set({ [MANIFEST_KEY]: manifest });
  } catch (error) {
    const current = await chrome.storage.sync.get(null);
    const created = Object.keys(current).filter((key) => key.startsWith(CHUNK_PREFIX));
    if (created.length) await chrome.storage.sync.remove(created);
    if (Object.keys(oldValues).length) await chrome.storage.sync.set(oldValues);
    if (oldManifest) await chrome.storage.sync.set({ [MANIFEST_KEY]: oldManifest });
    throw error;
  }
}

export function isMdacUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === "imigresen-online.imi.gov.my" && parsed.pathname.startsWith("/mdac/");
  } catch {
    return false;
  }
}
