# Deployment (Vercel + MongoDB Atlas)

## 1. Services

| Service | What for | Free tier is enough |
|---|---|---|
| MongoDB Atlas | database | M0 cluster. Network Access: allow `0.0.0.0/0` (Vercel IPs change). |
| Pusher Channels | live updates | Sandbox app, cluster `ap2`. **Client events OFF.** |
| Cloudinary | voice notes + photos | Free plan. |
| Vercel | hosting + daily purge cron | Hobby. |

## 2. Environment variables (Vercel → Project → Settings → Environment Variables)

| Variable | Value |
|---|---|
| `MONGODB_URI` | Atlas string with database name `flight-talk` (URL-encode special characters in the password) |
| `JWT_ACCESS_SECRET` | random, 32+ characters |
| `JWT_REFRESH_SECRET` | a **different** random 32+ characters |
| `APP_URL` | `https://<your-app>.vercel.app` |
| `PUSHER_APP_ID`, `PUSHER_KEY`, `PUSHER_SECRET`, `PUSHER_CLUSTER` | from the Pusher app |
| `NEXT_PUBLIC_PUSHER_KEY`, `NEXT_PUBLIC_PUSHER_CLUSTER` | same as `PUSHER_KEY` / `PUSHER_CLUSTER` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary → Settings → API Keys |
| `CRON_SECRET` | random, 32+ characters (Vercel sends it to the cron as a Bearer token) |

Generate a secret: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
In production the app **refuses to start** if a required variable is missing or a secret is shorter than 32 characters.

## 3. Go-live checklist

1. Push to GitHub; CI must be green.
2. Import the repo in Vercel, add the variables above, deploy.
3. **Replace the demo passwords.** From your computer, with `MONGODB_URI` pointing at the live database:
   `npm run seed:lock` — every seeded account must choose a new password at next sign-in.
   (The seed script itself refuses to run when `NODE_ENV=production`; create further accounts from the **Staff** page.)
4. Open `/api/health` (should report the database as up) and sign in as the manager; the header shows **Live**.
5. Run the [demo script](DEMO_SCRIPT.md) once on the deployed URL.
6. Check the cron: Vercel → Project → Cron Jobs shows `/api/cron/purge-media` daily at 03:00 UTC.

## 4. Known limits (be honest about them in a report)

- Offline: queued **text** survives a refresh; queued voice notes/photos are kept only while the tab stays open.
  Ticking a checklist item needs signal (the app shows the error and the item stays unticked).
- Pusher and Cloudinary free tiers have connection/storage limits.
- Fonts (Barlow) are fetched from Google Fonts at build time by `next/font`.
