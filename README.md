# MDAC Family Autofill

Private-use Chrome desktop extension for preparing one Malaysia Digital Arrival Card registration at a time from reusable traveller profiles and saved trip details.

**Download:** [MDAC Family Autofill v0.1.0](https://github.com/ernesttan1976/mdac-automation/releases/download/v0.1.0/MDAC-Family-Autofill-v0.1.0.zip)

## Screenshot walkthrough

These screenshots use synthetic demo values only (`TEST000001`, `TEST000002`, and `example.test` email addresses). Do not replace them with real passport details in screenshots.

### Download the ZIP

Open the [GitHub release](https://github.com/ernesttan1976/mdac-automation/releases/tag/v0.1.0) and download `MDAC-Family-Autofill-v0.1.0.zip`.

<p><img src="docs/screenshots/01-github-release-download.png" alt="GitHub release page with the MDAC ZIP asset" width="720"></p>
<p><img src="docs/screenshots/02-chrome-downloads.png" alt="Chrome download history showing the downloaded ZIP" width="720"></p>

### Install manually in Chrome

1. Extract the ZIP to a folder.
2. Open `chrome://extensions` and switch on **Developer mode**.
3. Choose **Load unpacked** and select the extracted folder containing `manifest.json`.

<p><img src="docs/screenshots/03-chrome-developer-mode.png" alt="Chrome Extensions page with Developer mode on and Load unpacked available" width="720"></p>
<p><img src="docs/screenshots/04-chrome-extension-installed.png" alt="MDAC Family Autofill shown as an installed Chrome extension" width="720"></p>

### Create demo travellers and a trip

Create the encrypted vault, save two demo traveller profiles, then make one trip and select both travellers. The values shown here are synthetic examples, not valid travel credentials.

<p><img src="docs/screenshots/06-create-demo-vault.png" alt="Create the encrypted vault before adding demo data" width="420"></p>
<p><img src="docs/screenshots/07-two-demo-travellers.png" alt="Two saved demo traveller profiles" width="420"></p>

<details>
<summary>View the trip setup and saved trip screenshots</summary>

<p><img src="docs/screenshots/08-demo-trip-setup.png" alt="Demo trip form with both travellers selected and synthetic trip details" width="360"></p>
<p><img src="docs/screenshots/09-demo-trip-board.png" alt="Saved demo trip showing both travellers" width="420"></p>
</details>

### Review the MDAC form before filling

Open the official registration page and choose **Prepare form** for one traveller at a time. Review the preview before filling. The captured walkthrough stops at that review screen; no MDAC submission was made.

<details>
<summary>View the blank MDAC form and demo preview screenshots</summary>

<p><img src="docs/screenshots/05-mdac-registration-form.png" alt="Official MDAC registration form before demo values are entered" width="720"></p>
<p><img src="docs/screenshots/10-traveller-one-preview.png" alt="Pre-fill preview for the first synthetic demo traveller" width="420"></p>
</details>

## Load in Chrome

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select the extracted ZIP folder containing `manifest.json` (or the repository folder if using a source checkout).
3. Open the extension from Chrome’s toolbar to use the side panel.
4. Create a vault passphrase and save the recovery key shown after setup.
5. Open the official MDAC registration page in the active tab `https://imigresen-online.imi.gov.my/mdac/`. Nationality, place-of-birth, and phone-code choices refresh silently when a traveller profile opens and when the MDAC page updates those lists. If the extension was already installed before updating its files, reload it at `chrome://extensions` and reload the MDAC tab.

The extension has no build step or third-party runtime dependencies. Run the local checks with `npm test`.

## Simple guide: prepare MDAC forms

You do not need to know how to code to use the extension. Open the extension side panel and the [official MDAC registration page](https://imigresen-online.imi.gov.my/mdac/) in Chrome, then:

1. **Add each traveller first.** Fill in every traveller’s details and have their passport information ready. Save each traveller profile.
2. **Add the trip.** Enter the trip details, including the vehicle number and the full address: both address lines and the postal code. Save the trip.
3. **Add travellers to the trip.** Open the trip you just created and add the travellers who are going on it.
4. **Prepare and submit the first traveller’s form.** Select a traveller and click **Prepare form**. Check the MDAC form on the left, solve the CAPTCHA yourself, then click **Submit** on the MDAC page.
5. **Continue with the next traveller.** Click **Next traveller** and repeat step 4 for each remaining traveller.

Review the filled-in information before submitting each form. The extension fills the form but does not solve CAPTCHAs or submit forms for you.

## Data and recovery

Traveller profiles and trip records are encrypted in the extension before they are written to `chrome.storage.local` or split into encrypted chunks for `chrome.storage.sync`. The passphrase is never saved. The encryption key is unwrapped only in the open side-panel page and is cleared when that page locks or closes. Inactivity locks the vault after 15 minutes. A terminated service worker does not control the unlocked session.

The vault uses AES-256-GCM for records and key wrapping, with a PBKDF2-HMAC-SHA-256 passphrase key (310,000 iterations) and a random salt. The random recovery key wraps the same data key and is not stored in plaintext. If the passphrase is forgotten, unlock with the recovery key and use **Create new recovery key** to rotate it. If both credentials are lost, records cannot be recovered. Chrome Sync quota failures are reported; encrypted local saves remain available.

Chrome Sync stores ciphertext, cryptographic parameters, and wrapped-key metadata. It does not receive plaintext profiles or trip data. The extension does not send profile data to an app service, capture passport images, read CAPTCHA, click submit, or determine whether MDAC accepted a registration.

## MDAC integration boundary

The connector runs only on [https://imigresen-online.imi.gov.my/mdac/](https://imigresen-online.imi.gov.my/mdac/). It recognizes the registration form by its `permohonan` form name and the fixed IDs/names in `spec.md`; it uses visible controls and input/change events. Profile dropdown choices are read from those visible MDAC selects and cached locally; the cache contains only public option values and labels. The trip editor offers dependent state and city dropdowns from the MDAC option set checked on 27 December 2026 (16 states/territories and 511 city entries). Nationality and state changes are allowed to populate the site’s dependent options, and the saved phone code, state, and city must then match an exact option. If a required control or exact option cannot be matched, the connector stops and explains the issue. It never selects a first-option fallback or submits the form.

The live page was rechecked on 27 December 2026. It exposes the specified control names plus a required **Place of Birth** select (`pob`), which is stored in the traveller profile and filled from an exact option value. The page uses day-first dates and dependent option lists for phone region and accommodation city. Its accommodation section is nationality-dependent. Recheck that official form before publishing any new extension build because it may change without notice.
