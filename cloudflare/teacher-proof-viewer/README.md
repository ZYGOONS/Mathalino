# Mathalino Secure Teacher Proof Viewer

This Worker lets a signed-in Mathalino administrator view a protected Cloudinary teacher proof directly inside the Mathalino admin page without a Cloudinary login and without changing the Firebase billing plan.

## One-time developer deployment

```bash
npx wrangler login
npx wrangler secret put CLOUDINARY_API_KEY
npx wrangler secret put CLOUDINARY_API_SECRET
npx wrangler deploy
```

Cloudflare login is required only to deploy/manage the Worker. Normal Mathalino admins never sign in to Cloudflare or Cloudinary.

Copy the deployed `https://...workers.dev` URL and create `admin-web/.env.local`:

```text
VITE_TEACHER_PROOF_VIEWER_URL=https://YOUR-WORKER.workers.dev
```

Restart `npm run dev` after changing `.env.local`.

## Security

- Web sends the current Firebase ID token.
- Worker verifies the Firebase user and requires `role=admin` through Firestore Security Rules.
- Worker reads `teacherApplications/{teacherId}` and uses the stored immutable `assetId`.
- Cloudinary API credentials remain Worker secrets only.
- The authenticated asset is streamed with `Cache-Control: no-store`.
- No signed/public URL is persisted in Firestore.
