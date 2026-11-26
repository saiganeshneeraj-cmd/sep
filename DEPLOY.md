# NeuralPrep — Deploy to Vercel (via GitHub)

## 1. Push to GitHub
Push the contents of this folder (`smart-exam-scheduler/`) as the repository root, so that
`vercel.json`, `api/` and `backend/` sit at the top level of the repo.
`node_modules/` and `.env` are already in `.gitignore`.

## 2. Import in Vercel
1. Vercel → **Add New… → Project** → select the GitHub repo.
2. Framework Preset: **Other**. Leave Build Command and Output Directory empty.
3. Click **Deploy**.

## 3. Add a database for Study Groups (required)
Study groups are stored in Redis. Without it, a group created by one student is not visible to
the students who join later, because each request may run on a different server instance.

1. Vercel project → **Storage** → **Create Database** → **Upstash for Redis** (or **KV**).
2. Connect it to this project. Vercel adds the environment variables `KV_REST_API_URL` and
   `KV_REST_API_TOKEN` automatically (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` also work).
3. **Redeploy** (Deployments → ⋯ → Redeploy) so the new variables are picked up.

## 4. Optional environment variables
| Name | Purpose |
|---|---|
| `GEMINI_API_KEY` | AI chat and AI topic suggestions. The app still works without it (fallback answers). |
| `SG_MAX_FILE_MB` | Max size of a file shared in a group. Default `1`, maximum `3`. |

## 5. Check it works
- `https://<your-app>.vercel.app/health` → `{"status":"ok",...}`
- Create a group on one device, join it with the code on another device.

## Local development
```bash
npm install
cp .env.example .env     # optional: add GEMINI_API_KEY
npm start                # http://localhost:3000
```
Without KV credentials, groups are kept in memory on your computer (they reset when the server restarts).

## Study group limits
- Groups expire after 7 days without activity.
- Max 30 students and 20 files per group; files up to `SG_MAX_FILE_MB` (default 1 MB).
- Vercel limits request bodies to about 4.5 MB, which is why file sharing uses a small cap.
  For larger files, add Vercel Blob storage later.
