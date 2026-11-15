# Putting ChopDeck online, and installing it

ChopDeck is a "static" web app: a folder of files with no server program behind it.
Your songs and projects never leave your browser, online or not.

## 1. Make the folder to upload
In Terminal, inside the project folder:

    npm run build

This creates a folder called `dist`. That folder is the whole app.

## 2. Put it online (free options)
| Option | How | Notes |
|---|---|---|
| **Netlify Drop** (simplest) | Open https://app.netlify.com/drop and drag the `dist` folder onto the page | Needs a free Netlify account. You get an address like `https://something.netlify.app`. To update, drag the new `dist` folder onto the site's "Deploys" page. |
| Cloudflare Pages | Create a Pages project, choose "Upload assets", upload `dist` | Free account. |
| GitHub Pages | Push the project to GitHub and publish `dist` | Needs the GitHub repository set up first. |

The site must be served over `https://` (all three do this). Nothing else needs configuring.

## 3. Install it like an app
Open the online address in Chrome or Edge. An install icon appears at the right of the address
bar (or use the browser menu → "Install ChopDeck"). It then opens in its own window and works
with no internet connection.

On this Mac it also works from `http://localhost:5173` when started with
`Start ChopDeck.command` (not while Claude's development server is the one running).

## Important: your work does not move by itself
A browser keeps saved work separately for each address. Projects made at
`http://localhost:5173` do not appear at the online address, and the other way round.
To move a project: project menu (▾) → **Download backup**, then on the other address
▾ → **Restore from backup…**.
