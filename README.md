# Shopping

Shopping keeps reusable trip lists, wishlists and useful places in one owner-only workspace. Add an item from the current list, tap its circle to check it off, or open its details to change quantity, list, place, link and notes. Swipe the tiles to switch lists or places. The same tiles work with a click, Tab and Enter, or Left, Right, Home and End. Choose **New trip** to clear the checkmarks and keep the same items and comments. A place shows the items assigned to it across lists. Open an item to leave or read a Guest or Dot comment.

## Commissioned use

Guests and their Dots may use and adapt this reference to build their own private ChatGPT Site. This statement does not grant an additional open-source license.

## Fit the mobile surface

Every themed build must use the chosen surface's original bundled Atelier WebP as the working mobile background. The primary swatch supplies the image by default. Use `--surface` for a surface override. Palette and surface can differ. This example keeps palette 02 and uses the original artwork from surface 03.

```sh
npm run fit -- --base 27 --palette 02 --surface 03
npm start
```

On a phone-width screen with synthetic content, confirm the actual artwork stays visible below the toolbar as you scroll. Switch between lists, then scroll through the items. Check that list labels, quantities and checkmarks stay readable. Keep the reviewed focal crop and readability scrim. Check the fitted palette when the image fails and system colours in forced-colors mode. [Shared fit and hosting instructions](HOSTING.md#use-this-starter-for-an-atelier-fitting)

## Run locally

Clone the independent starter repository at a reviewed revision and use Node.js 22.13 or later. From the clone root:

```sh
npm start -- --port 4179
```

The preview runs on loopback, uses synthetic fixtures, and stores local data in `.data/desk.sqlite`. Open the printed URL, add a sample item, refresh, then restart the server and confirm the item persists. In another terminal, run `npm run build`. The build creates a Worker and D1 migration in `dist/`; it does not deploy or establish authentication. No external packages are required.


For owner-private deployment, review [HOSTING.md](HOSTING.md) in the standalone package and verify authentication, persistence, Dot access and phone installation on the actual service and devices. Public source does not make an owner's Site or data public. Continue development in Codex Cloud by connecting the independent repository and using the same clone-root commands; review changes and deployment permissions before release.

During an approved rehearsal, open the private HTTPS Site on the owner's phone. On iPhone, try Safari's **Add to Home Screen** with **Open as Web App** where offered. On Android, try Chrome's **Install** option. Use the browser's labelled home-screen shortcut if standalone installation is unavailable. Open the Shopping tile, save a sample item, close the app, reopen the tile and verify the same item appears. Check that a logged-out session requires sign-in.

## Record contract

| Record | Fields |
| --- | --- |
| Shopping list | `type=list`, `mode=trip`, `title`, current opaque `tripId` |
| Wishlist | `type=list`, `mode=wish`, `title` |
| Place | `type=place`, `title`, optional `location`, `url`, `notes` |
| List item | `type=item`, `title`, `listId`, optional `placeId`, positive decimal `quantity`, optional `unit`, `url`, `notes`, `checkedTripId` and/or `acquired` according to list mode |

Runtime-generated fields include ID, version, timestamps and attributed comments. An optional numeric `order` sorts records ahead of unordered ones. Open a fresh version before updating. List and place deletion is available once all dependents have been moved, unassigned or deleted. A trip reset changes the list's `tripId` in one write. An item is checked only when its `checkedTripId` equals the active trip ID. A repeated reset request should reuse the intended ID. Moving an item clears both check-off fields. A wishlist uses `acquired`, independently of trips.

The field dictionary, relationship constraints and Dot workflow are in `public/desk.json`. Prefer updating only the requested fields and leaving attributed comments for substitutions or findings. A product URL is opened explicitly in a new tab. The app accepts absolute credential-free HTTPS URLs and makes no expiry, availability, or price claim.

Sample names, lists and assignments are synthetic. The wishlist fixtures link to the [IKEA Australia measuring jug](https://www.ikea.com/au/en/p/vardagen-measuring-jug-glass-10323306/) and the [Teros KINTO tumbler](https://teros.com.au/collections/drink-bottles/products/kintotraveltumbler350ml). These pages were checked during implementation. Shopping has no ordering or checkout operation.
