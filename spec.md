# MDAC Family Autofill — Product Specification

**Status:** Confirmed product requirements
**Target:** Private-use Chrome desktop extension
**Reference form:** <https://imigresen-online.imi.gov.my/mdac/main?registerMain>

## 1. Product goal

Let one person prepare Malaysia Digital Arrival Card registrations for their family without retyping each traveller’s passport and contact details. The user enters and saves each traveller’s details once, enters shared trip details once per trip, then reviews and fills the official MDAC form for each passenger individually.

The extension is a typing aid. The traveller checks the completed government form, completes any CAPTCHA, and submits it themselves.

## 2. Confirmed scope

### In scope

- Chrome desktop extension using the Chrome side panel.
- User-entered traveller profiles managed by the extension; no use of Chrome’s built-in Autofill records.
- Separate profiles for family members, with add, edit, and delete actions. Deleting a profile removes its references from saved trips too.
- Trip records with a passenger list; add or remove passengers without deleting their profiles.
- Shared trip answers with optional per-passenger overrides.
- One-person-at-a-time MDAC form filling, with a preview before values are written.
- Six-month passport-expiry warning relative to trip arrival.
- Encrypted profile and trip sync through the signed-in user’s Chrome Sync account.
- Personal use first; no public Chrome Web Store release in this scope.

### Out of scope

- Taking passport photos, importing passport images, OCR, MRZ parsing, or storing passport scans.
- Phone companion, QR pairing, or a photo-transfer service.
- Automatic submission, CAPTCHA interaction or solving, submission retries, or calling undocumented MDAC APIs.
- Cloud app account, third-party backup service, or analytics containing profile/trip data.
- User-editable DOM selector or field-mapping editor. The extension ships a fixed MDAC mapping and stops if it cannot safely recognize the form.
- Firefox, Safari, or mobile-browser extension support.

## 3. User and operating model

The primary user is one family organizer using Chrome on desktop. That person manually types each traveller’s passport and contact details into a reusable profile, creates a trip, chooses passengers, and completes each official MDAC registration in sequence.

Each passenger has an individual MDAC form. A trip in the extension is a convenience grouping; it is not a family/group submission to the government site.

## 4. Core workflows

### 4.1 Create or edit a traveller

1. Open the extension side panel and choose **Add traveller**.
2. Enter the passport and contact fields listed in §5.
3. Review the values and save. The user may reopen and correct them at any time.
4. The extension stores the profile encrypted and syncs its encrypted record through Chrome Sync.

Passport values are manually entered. The extension must not imply that it verified them against a passport document.

### 4.2 Create a trip

1. Choose **New trip** and enter the arrival and departure dates.
2. Enter all details the live MDAC form requires: mode of travel, last port of embarkation, transport number, and accommodation fields when the passenger’s form requires them.
3. Select saved traveller profiles.
4. Apply shared trip answers to every selected passenger. Allow a passenger-specific override where that person’s trip differs.
5. Keep the trip until the user deletes it. A new trip is entered separately; there is no duplicate-trip shortcut in the first version.

For land travel, ask for the transport-number value on each trip and label the field with the MDAC wording, **Flight / Vessel / Transportation No.** Do not assume that a private-car license plate is an appropriate value. Leave the decision and text to the user.

### 4.3 Fill a passenger’s MDAC form

1. In the trip passenger list, select **Prepare form** for one traveller.
2. Confirm the current tab is the MDAC registration form on the expected host and that required controls match the built-in mapping.
3. Show a preview of the selected traveller and trip values. Clearly identify missing or unmatched values.
4. On explicit confirmation, fill the matched fields in the current MDAC form and verify that the visible controls contain the intended values.
5. Leave CAPTCHA and the government form’s submit action to the user.
6. Wait for the user to choose **Next passenger**. Do not detect or record whether MDAC accepted or received the registration.

If the target form is wrong, a required field cannot be confidently matched, or the page structure has changed, stop without filling and explain that the MDAC form mapping needs review. Never guess a selector, option, or value.

## 5. Data requirements

### 5.1 Traveller profile

One profile per traveller:

| Profile field | MDAC purpose |
|---|---|
| Traveller display name | Identifies the person in the trip list; not necessarily submitted. |
| Passport name | MDAC Name. |
| Passport number | MDAC Passport No. |
| Nationality / citizenship | MDAC Nationality / Citizenship. |
| Place of birth | MDAC Place of Birth. Added after the live-form recheck found this required select. |
| Sex | MDAC Sex selection. |
| Date of birth | MDAC Date of Birth. |
| Passport expiry date | MDAC Date of Passport Expiry and trip warning. |
| Email | MDAC Email and Confirm Email; fill both with this saved value. |
| Phone country/region code | MDAC Country / Region Code selection. |
| Mobile number | MDAC Mobile No. |

The profile form must use plain labels and validation for required values and date formats. Validation catches missing or malformed entries but does not claim to establish passport validity or eligibility to enter Malaysia.

### 5.2 Trip record

| Trip field | MDAC purpose |
|---|---|
| Trip name/label | User-facing identifier. |
| Arrival date in Malaysia | MDAC Date of Arrival. |
| Departure date from Malaysia / return date | MDAC Date of Departure. |
| Mode of travel | MDAC Mode of Travel. |
| Transport number | MDAC Flight / Vessel / Transportation No.; user-entered each trip. |
| Last port of embarkation before Malaysia | MDAC Last Port of Embarkation. This is a location, not a separate date. |
| Accommodation type | MDAC Accommodation of Stay when shown. |
| Malaysian address lines | MDAC Address (In Malaysia). |
| State, city, postcode | MDAC accommodation location controls when shown. |
| Selected traveller IDs | Passengers whose registrations are part of this trip. |
| Per-passenger overrides | Values that differ from the shared trip answers. |

The trip wizard collects every field required by a selected passenger’s form. If accommodation controls are not shown for a passenger, do not force or fill those fields for that passenger. The form’s own nationality-dependent behavior is authoritative.

## 6. Expiry warning

For each selected passenger, compare the passport expiry date with the trip arrival date plus six calendar months. Show a warning when expiry is earlier than that threshold, including the passenger’s name, expiry date, and threshold date. A passport already expired by arrival also receives a warning.

Warnings are non-blocking: after acknowledging one, the user may continue to preview and fill. Do not show a rolling six-month alert unrelated to a trip. Do not state that the warning is an official immigration determination or a guarantee of entry.

## 7. MDAC page integration

The fixed mapping is scoped to `https://imigresen-online.imi.gov.my/mdac/` and should match the live form by stable `name`/`id` attributes and labels, not visual coordinates. Current observed fields include:

`name`, `passNo`, `nationality`, `pob` (Place of Birth), `sex`, `dob`, `passExpDte`, `email`, `confirmEmail`, `region`, `mobile`, `arrDt`, `depDt`, `trvlMode`, `embark`, `vesselNm`, `accommodationStay`, `accommodationAddress1`, `accommodationAddress2`, `accommodationState`, `accommodationCity`, and `accommodationPostcode`.

Integration requirements:

- Use the page’s visible controls and normal input/change events; do not submit requests directly.
- Format dates as the form currently displays them (`DD/MM/YYYY`).
- Trigger the normal change behavior for dependent selects (for example, nationality, accommodation state, and city), wait for dependent options to load, then choose the exact matching option.
- Treat accommodation as conditional and fill it only when the form displays it.
- Duplicate the saved email into both email fields.
- Never choose the first dropdown option as a fallback.
- Check that each filled control visibly reflects the intended value; report missing or unmatched controls before the user submits.
- CAPTCHA must remain untouched and user-operated. The extension must not click the submit button.

The live form was inspected on 27 December 2026. The implementation recheck found a required **Place of Birth** select (`pob`) in addition to the traveller fields originally listed in §5.1, so it is saved with each profile and included in the fixed mapping. The form currently asks for arrival and departure dates and a last port, not a separate embarkation date. It currently has one passenger’s data fields per form. Recheck the live site during implementation and testing; this specification does not assume the government page is static.

## 8. Side-panel screens

1. **Unlock vault:** passphrase entry; link to import recovery key if needed.
2. **Trip list / trip board:** saved trips, new trip, expiry warnings for selected passengers, and the ordered passenger list.
3. **Traveller list and editor:** add/edit/delete manually entered profiles and show expiry dates.
4. **Trip editor:** shared required trip details, passenger selection, and explicit per-person overrides.
5. **Fill preview:** passenger identity, source values, missing fields, and a clear **Fill this form** confirmation.
6. **After-fill state:** reminder to review values, complete CAPTCHA, and submit on MDAC; button to continue to the next passenger. This is transient UI state, not a persistent submission record.

Visually distinguish values by origin: **Saved traveller**, **This trip**, or **Passenger-specific change**. Do not silently overwrite one category with another.

## 9. Security, sync, and retention

- Store profile and trip records as encrypted data managed by the extension; use Chrome Sync to carry encrypted records between installations signed into the same Chrome account.
- Require a separate vault passphrase. The extension must not sync or persist the passphrase or an unwrapped encryption key.
- Provide a user-exportable recovery key. There is no account-based reset; if both passphrase and recovery key are lost, encrypted records cannot be recovered.
- Lock the vault when Chrome closes and after 15 minutes without extension activity. A terminated service worker while Chrome remains open must not by itself count as the browser closing.
- Sync profiles and trips, including accommodation addresses. Clearly disclose that encrypted records are stored via Chrome Sync.
- Provide delete actions for travellers and trips; remove deleted records from the local extension and propagate deletion through sync. Deleting a traveller removes its references from saved trips rather than retaining a hidden copy of passport/contact values.
- Never store passport images because image capture/import is out of scope. Do not log plaintext fields, passphrases, recovery keys, or decrypted records.
- Request only the permissions required for the side panel, encrypted storage/sync, and the MDAC host. Do not request access to all websites.

## 10. Functional requirements

- **FR-01:** Create, edit, and delete multiple traveller profiles using typed values.
- **FR-02:** Store a separate email and phone contact on each traveller; autofill confirmation email from the saved email.
- **FR-03:** Create, edit, and delete trips; retain trips until the user deletes them.
- **FR-04:** Add/remove travellers from a trip without deleting their profiles.
- **FR-05:** Ask for shared trip details once and allow passenger-specific overrides.
- **FR-06:** Collect the complete set of fields required by the selected passenger’s current MDAC form, including conditional accommodation fields.
- **FR-07:** Show the trip-arrival-based six-month passport warning; allow continuation after acknowledgement.
- **FR-08:** Preview one passenger’s values and require explicit confirmation before filling.
- **FR-09:** Fill only a recognized MDAC registration form, verify visible values, and fail safely when the site mapping is uncertain.
- **FR-10:** Leave CAPTCHA, submission, and confirmation of successful submission to the user.
- **FR-11:** Encrypt profile and trip records before Chrome Sync; support passphrase unlock, recovery-key import/export, and the selected auto-lock behavior.

## 11. Acceptance criteria

- A user can save at least two distinct manually entered traveller profiles and select any subset for a trip.
- A user can remove one passenger from a trip without removing that traveller’s reusable profile.
- The trip wizard asks for arrival/departure, mode, last port, transport number, and all currently required accommodation details once, then applies shared values with an override option.
- The email is entered on the form in both email fields; each traveller’s phone code and mobile are taken from that traveller’s profile.
- The expiry warning identifies the affected passenger and exact comparison dates and can be acknowledged without blocking filling.
- A preview is shown before the extension changes the MDAC form; one passenger is filled per confirmation.
- If the user navigates away from MDAC or required controls are missing/ambiguous, the extension stops without filling and explains why.
- The extension never handles CAPTCHA or submits the MDAC form.
- Two Chrome installations using the same Chrome account can sync encrypted profiles and trips after vault unlock; plaintext is not present in sync records.
- Closing Chrome or 15 minutes of extension inactivity locks the vault; the user can unlock again with the passphrase.
- The user can export and later import a recovery key; there is no service that can reset a forgotten passphrase.

## 12. Open implementation choices

The user confirmed product behavior and privacy expectations. These implementation choices remain open for engineering and should be selected without changing the product requirements above:

- UI framework and build tooling.
- Exact encryption/KDF implementation and reviewed library choice.
- Chrome Sync quota handling and how to clearly report a sync failure.
- Automated test strategy and how to test the live government form without submitting registrations.
