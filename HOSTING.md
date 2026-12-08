# Private desk runtime

This package runs on Node 22.13+ without external dependencies. From its root, run `npm start -- --port 4173`. The development server binds to 127.0.0.1 and shares one synthetic guest desk between the browser and local MCP client. It stores records in `.data/desk.sqlite` by default. Use `--db :memory:` for a disposable session or `--db <path>` to choose a database. The first browser visit seeds the app's synthetic fixtures if the local desk has no writes. A hosted desk starts empty.

Run `npm run build` to produce the Worker and a D1 migration in `dist/.openai/drizzle`. The browser checks for changes every 12 seconds while visible.

## Durable persistence for every utility

- Use the shared owner-scoped D1 store for submitted tasks, comments, flags, favourites and other record changes the utility supports. Browser and authorised Dot writes share the store. Scope records by verified owner identity so the same signed-in owner can return across sessions, browsers and devices. Keep the same private Site and D1 database on redeploy. Apply migrations in place and retain existing records, revisions and operation receipts.
- Sync ordinary edits automatically once valid, including field changes and toggles. The server coordinates browser and authorised Dot updates using the same record and version checks. Use **Add** for a new record and **Post** for a new comment as usual. Existing edits need no extra **Save** or **Sync** click. Show sync progress and acknowledgement as status feedback. On failure or conflict, keep a reviewable draft when possible and show the available recovery action.
- Treat the server's latest revision as authoritative. Send the version last reviewed when editing or deleting a record. Refresh and surface conflicts for review. Browser storage may cache data or queue unconfirmed writes. Keep it isolated by owner and Site. Discard stale responses and honour server deletions when reconciling. A queued edit to a deleted record must fail.
- Show “Saved” only after the server acknowledges the operation. When confirmation is missing, show that state and offer a retry for the same intent. Preserve its operation ID and full payload, including generated record IDs and values. The store records the receipt with the write and rejects reuse of an ID with different details. Assign a fresh operation ID and record ID to a deliberate second submission after confirmation, even when the entered values match. The shared browser client retains unconfirmed IDs in the open desk. If the desk was closed, check the latest records before resubmitting. Any persistent retry queue must retain the original operation identity across reloads.
- At the exact starter revision, check both directions in a fixture. Edit a record in the browser and read the acknowledged change through the simulated Dot's actual MCP handler. Edit it through that handler and observe the browser update via normal automatic refresh without an extra **Save** or **Sync** click. Record one persisted record after a lost acknowledgement and retry, then two after a deliberate identical submission. Check the same signed-in owner can read and edit records after reopening in a fresh session and after a redeploy, and verify denial for a second signed-in account. Report fixture, hosted D1 and physical device checks separately.

The runtime implements `desk_list`, `desk_add`, `desk_edit` (including status) and `desk_comment` for a Site MCP connection. Availability and access must be verified on the target service. The transport sets browser or Dot attribution on each comment. Review the app's field contract and workflow through `desk_list`.

## Prepare a private Site

1. Confirm the target Sites workflow supports owner-private access, D1 and MCP for the intended account. With approval, register a private Site and capture its actual project ID. If any requirement is unavailable, stop and report the blocker.
2. Create `.openai/hosting.json` with `{"project_id":"<actual Site ID>","d1":"DB","r2":null,"capabilities":["mcp"]}` and run `npm run build`. Use the Sites workflow to save and deploy privately only after approval.
3. Set the expected owner's exact ChatGPT account email as `DESK_OWNER_EMAIL` using Sites runtime secrets. Use `DESK_OWNER_ID` if the authenticated site-scoped user ID is available. Both must match when both are configured. Set runtime secrets before deployment. The runtime expects verified identity from the hosting gateway. Confirm that the target service supplies and verifies it; keep the Worker behind that gateway and test owner-only access before putting real data in the Site.
4. Check that D1 migrations applied and run the persistence checks above with synthetic records in the approved private environment. Verify a signed-out visitor and a second account cannot read, edit or call desk tools. With the owner's approval, connect the Site's own private MCP plugin, invoke its list tool, add an attributed test comment, and check that it appears in the browser.
5. On a physical iPhone, sign in as the owner and add a synthetic item in Safari. Open the installed, labelled Home Screen tile as the same owner and verify the item. Make a normal edit in the tile and wait for automatic sync confirmation. Return to Safari, verify the updated value, then reload Safari and check it again. Make another normal edit in Safari and verify it appears when returning to the tile. Use neither a **Save** nor a **Sync** button for either edit. Verify a second signed-in account is denied access to the item. Check Android installation and authenticated launch separately on the intended device.

## Owner-approved recurring review

After the live plugin test, find the Site's existing linked automations and reuse a matching task. With the owner's approval, use the Site's supported scheduling surface with the approved cadence and timezone. Confirm an unattended task can read the private desk and call the authorized writer, then read its synthetic update back. Preserve credentials solely in supported platform connections. An open browser periodically reads records for display and has no scheduling role.

Suggested task instruction: “Read the connected private desk and follow its saved workflow. Review open Dot-owned records. Keep within my approved scope. If a record has a new concrete result or blocker, append a brief comment with a stable operation ID derived from the item and the work performed. Reuse the same operation ID on retry. Preserve current values with version checks. Skip unchanged records. Bring decisions and new permission requests back to me.”

## Use this starter for an Atelier fitting

After you clone a reviewed, pinned revision of this standalone repository, run `npm start` to exercise the synthetic phone workflow. Run `npm run build` from this directory to build the Worker. The repository includes the runtime; there is no workspace preparation step inside a standalone clone.

Read the guest's staged style and pilot briefs. Every themed build must use the selected surface's original bundled Atelier WebP as the working mobile background. The primary swatch supplies the image by default. Use the surface override when the guest chooses one. Palette changes affect colour independently.

From this standalone repository, list the reviewed Atelier recipes and apply the guest's primary swatch and any selected override IDs. This example uses palette 02 and surface 03.

```sh
npm run fit -- --list
npm run fit -- --base 27 --palette 02 --surface 03 --light 02 --motif 01
npm start
npm run build
```

For a single swatch, use `npm run fit -- --base 27`. IDs `01` through `50` can fill any slot. Each omitted axis takes the specified base. Apply a revised fit by passing its complete set of overrides. The command saves the five IDs in `material-fit.json`, sets the base construction and surface selection on `public/index.html`, and writes `public/materials/fit.css`. Review these changes together. The build reads the saved selection. Both preview and build use the checked-in `public/materials/material-kits.css`, adapter and artwork without a network fetch.

The base supplies heading typography, control construction and default effects. `--palette` sets its nine measured color roles. `--surface` supplies the original image, focal crop, texture, plate and cut profile. Keep the reviewed mobile and desktop crop positions, and use the scrim and panel tints to preserve readable text, controls and focus indicators. If the image fails to load, the fitted palette supplies the background. In forced-colors mode, use the system colours for the app surface and focus.

`surface-sources/` contains all 50 reviewed WebPs and an index recording each original Atelier path and checksum. A fit verifies and copies the selected image to `public/materials/surface/` and removes the previous generated image. The Worker embeds the current fitted image only. A plain starter build has no swatch image. The existing version 1 selection remains valid and a rebuild regenerates its fitted image.

Before delivery, open the working app at 320–430 px with representative synthetic data. Scroll through its normal content and confirm that the actual selected artwork remains visible below the toolbar. Check navigation, selection, completion, focus and the primary action for readability. Block the image and repeat the key checks, then check forced-colors mode separately.

`--light` casts the chosen recipe's highlight and detail through its construction family's lighting gradient for the seam and control rims. `--motif` sets the decorative cut, position, rotation and state marker. Revise the actual desk components when the guest's fit or workflow calls for it.

Apply the guest's surface and palette to this app's symbol, such as a checked box for Actions, spiral notepad for Shopping, folio for Briefing or flask for Research. Supply a favicon, opaque 180 px Apple touch icon, and 192 / 512 px install and maskable assets at the paths used by the HTML and manifest. Check the symbol at favicon size and on the actual Home Screen.

If the approved ChatGPT Sites workflow supports and verifies owner-only access, use it to deliver the utility. On revision, update that same Site. Give the guest its verified link as soon as the first task works and ask what they would change. If private hosting is unavailable, explain the blocker in one sentence.

## Continue development

The standalone repository includes its runtime and can be connected to Codex Cloud for continued development. Use Node.js 22.13 or later and run `npm start -- --port 4173` and `npm run build` from the repository root. Review generated changes and validate locally before any separately approved deployment. Keep credentials and real guest data out of the source repository.
