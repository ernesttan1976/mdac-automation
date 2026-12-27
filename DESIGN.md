# MDAC Family Autofill — Product Design

The extension is a Chrome side panel for preparing a family’s Malaysia Digital Arrival Card registrations. The organizer types passport and contact details into reusable traveller profiles, creates a trip with shared arrival, departure, transport, and accommodation details, and selects which family members are travelling.

The trip becomes a queue of individual MDAC forms. Before filling a passenger, the extension previews that person’s saved details and the shared trip answers, then writes them only after confirmation. The user reviews the official page, handles CAPTCHA, and submits it. A trip-relative passport-expiry warning calls out profiles that may be short of six months’ validity at arrival.

Passport and trip values are encrypted with a separate vault passphrase and synced through Chrome Sync. There is no camera capture, passport image storage, OCR, or phone companion; profile data is typed by the user. The full confirmed requirements and acceptance criteria are in [`spec.md`](spec.md).
