# Shopping

Shopping keeps reusable trip lists, wishlists and useful places in one owner-only workspace. Add an item from the current list, tap its circle to check it off, or open its details to change quantity, list, place, link and notes. Swipe the tiles to switch lists or places. The same tiles work with a click, Tab and Enter, or Left, Right, Home and End. Choose **New trip** to clear the checkmarks and keep the same items and comments. A place shows the items assigned to it across lists. Open an item to leave or read a Guest or Dot comment.

## Run privately

From the repository root, run `node reference-apps/tools/prepare.mjs --app shopping <private-output-directory>`, then run `npm start -- --port 4179` from the prepared Shopping directory. The preview binds to loopback and initializes synthetic fixtures. See the generated HOSTING.md for private Sites identity and runtime setup. The Site UI uses the owner session. An approved Dot connection uses the same store through the runtime tools. The starter includes a standalone manifest and its own iOS, Android and favicon artwork. Test installation and owner access on the intended HTTPS host and phones.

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
