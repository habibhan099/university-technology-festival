# University Technology Festival Client

React and Vite frontend for the University Technology Festival Management System.

## Run

```powershell
npm install
npm run dev
```

The frontend expects the API at `http://localhost:5000/api`. Set `VITE_API_URL` to use another API URL.

## Build and lint

```powershell
npm run build
npm run lint
```

## Server run, test and seed

From `server`:

```powershell
npm install
npm start
npm test
```

Copy `server/.env.example` to `server/.env` and configure it locally. Never commit `server/.env`.

Seed P36 demo accounts and open events:

```powershell
node scripts/seedP36.js
```

The seed script requires dedicated account credentials to be supplied through the environment variables documented in `server/.env.example`. Do not put credentials in README files or source control.
