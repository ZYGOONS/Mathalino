# Mathalino Web ↔ Android Handoff — Secure Teacher Proof Viewer

Date: 07 December 2026

## Final decision

Teacher proof remains stored in Cloudinary as an **authenticated** asset. Mathalino does not make teacher IDs or employment certificates public.

The web administrator can now click **View uploaded proof** and see the document directly inside Mathalino. The administrator does **not** sign in to Cloudinary during review.

## Security flow

1. Android/web teacher registration uploads the proof using the existing Cloudinary authenticated upload contract.
2. `teacherApplications/{uid}` continues to store the same 17-field payload, including immutable `assetId`.
3. The web admin sends its Firebase ID token to the Mathalino proof-viewer Worker.
4. The Worker verifies the current Firebase user is an admin by reading Firestore with that ID token.
5. The Worker reads the target `teacherApplications/{teacherUid}` record.
6. The Worker uses server-side Cloudinary API credentials and `/asset/download` with the stored `assetId`.
7. The protected bytes are streamed back with `Cache-Control: no-store` and shown inside the Mathalino admin modal.

## Android impact

No Android schema or approval-flow changes are required.

Android must continue to:

- use `teacherApplications/{uid}.status` as the approval authority;
- upload proof as Cloudinary `authenticated` delivery;
- store the existing 17 application fields only;
- retain `assetId`, `publicId`, `resourceType`, `deliveryType`, `format`, `bytes`, `version`, and `cloudName`;
- never store Cloudinary API secrets, signed URLs, or public proof URLs;
- preserve pending → rejected/resubmit → approved behavior.

## Web-only infrastructure

The viewer Worker is hosted separately so Firebase can remain on the current plan. Cloudinary API key/secret are Worker secrets and are never bundled into React or Android.

The Worker URL is configured in the web build with:

`VITE_TEACHER_PROOF_VIEWER_URL=https://<worker>.workers.dev`

## Important

Cloudflare login is a **developer deployment step only**. Teachers and administrators do not need Cloudflare or Cloudinary accounts during normal Mathalino use.
