# Private desk runtime

This package runs on Node 22.13+ without external dependencies. From its root, run `npm start -- --port 4173`. The development server binds to 127.0.0.1 and shares one synthetic guest desk between the browser and local MCP client. It stores records in `.data/desk.sqlite` by default. Use `--db :memory:` for a disposable session or `--db <path>` to choose a database. The first browser visit seeds the app's synthetic fixtures if the local desk has no writes. A hosted desk starts empty.

Run `npm run build` to produce the Worker and a D1 migration in `dist/.openai/drizzle`. Work and comments share a server-side data source; the browser checks for changes every 12 seconds while visible. Direct edits require the record version. Concurrent stale edits return a conflict and the browser reloads the latest state. Comments append independently. MCP writes require a stable operation ID. A receipt makes repeating the same accepted operation a no-op and returns the current item when it still exists. A repeated ID with different details is rejected.

The runtime implements `desk_list`, `desk_add`, `desk_edit` (including status) and `desk_comment` for a Site MCP connection. Availability and access must be verified on the target service. The transport sets browser or Dot attribution on each comment. Review the app's field contract and workflow through `desk_list`.

## Prepare a private Site

1. Confirm the target Sites workflow supports owner-private access, D1 and MCP for the intended account. With approval, register a private Site and capture its actual project ID. If any requirement is unavailable, stop and report the blocker.
2. Create `.openai/hosting.json` with `{"project_id":"<actual Site ID>","d1":"DB","r2":null,"capabilities":["mcp"]}` and run `npm run build`. Use the Sites workflow to save and deploy privately only after approval.
3. Set the expected owner's exact ChatGPT account email as `DESK_OWNER_EMAIL` using Sites runtime secrets. Use `DESK_OWNER_ID` if the authenticated site-scoped user ID is available. Both must match when both are configured. Set runtime secrets before deployment. The runtime expects verified identity from the hosting gateway. Confirm that the target service supplies and verifies it; keep the Worker behind that gateway and test owner-only access before putting real data in the Site.
4. Check that D1 migrations applied. From the intended account, create a synthetic item, close and reopen the Site, and read the item. Verify a signed-out visitor and a second account cannot read, edit or call desk tools. Connect the Site's own private MCP plugin, invoke its list tool, add an attributed test comment, and check that it appears in the browser.
5. Verify the labeled Home Screen tile and authenticated launch on the guest's actual iPhone or Android. Compare a private URL within a signed-in session and after closing the web app.

## Owner-approved recurring review

After the live plugin test, find the Site's existing linked automations and reuse a matching task. With the owner's approval, use the Site's supported scheduling surface with the approved cadence and timezone. Confirm an unattended task can read the private desk and call the authorized writer, then read its synthetic update back. Preserve credentials solely in supported platform connections. An open browser periodically reads records for display and has no scheduling role.

Suggested task instruction: “Read the connected private desk and follow its saved workflow. Review open Dot-owned records. Keep within my approved scope. If a record has a new concrete result or blocker, append a brief comment with a stable operation ID derived from the item and the work performed. Reuse the same operation ID on retry. Preserve current values with version checks. Skip unchanged records. Bring decisions and new permission requests back to me.”

## Use this starter for a Sommelier fitting

After you clone a reviewed, pinned revision of this standalone repository, run `npm start` to exercise the synthetic phone workflow. Run `npm run build` from this directory to build the Worker. The repository includes the runtime; there is no workspace preparation step inside a standalone clone.

Read the guest's staged style and pilot briefs. From this standalone repository, list the reviewed Sommelier recipes and apply the guest's primary swatch and any selected override IDs.

```sh
npm run fit -- --list
npm run fit -- --base 27 --palette 02 --surface 03 --light 02 --motif 01
npm start
npm run build
```

For a single swatch, use `npm run fit -- --base 27`. IDs `01` through `50` can fill any slot. Each omitted axis takes the specified base. Apply a revised fit by passing its complete set of overrides. The command saves the five IDs in `material-fit.json`, sets the base construction on `public/index.html`, and writes `public/materials/fit.css`. Review these changes together. The build reads the saved selection. Both preview and build use the checked-in `public/materials/material-kits.css` and adapter without a network fetch.

The base supplies heading typography, control construction and default effects. `--palette` sets its nine measured color roles. `--surface` imports texture, plate and cut profile. `--light` casts the chosen recipe's highlight and detail through its construction family's lighting gradient for the seam and control rims. `--motif` sets the decorative cut, position, rotation and state marker. Check the working nav, selection, completion, focus and action on a 320–430 px screen with representative data. Revise the actual desk components when the guest's fit or workflow calls for it.

Apply the guest's surface and palette to this app's symbol, such as a checked box for Actions, spiral notepad for Shopping, folio for Briefing or flask for Research. Supply a favicon, opaque 180 px Apple touch icon, and 192 / 512 px install and maskable assets at the paths used by the HTML and manifest. Check the symbol at favicon size and on the actual Home Screen.

If the approved ChatGPT Sites workflow supports and verifies owner-only access, use it to deliver the utility. On revision, update that same Site. Give the guest its verified link as soon as the first task works and ask what they would change. If private hosting is unavailable, explain the blocker in one sentence.

## Continue development

The standalone repository includes its runtime and can be connected to Codex Cloud for continued development. Use Node.js 22.13 or later and run `npm start -- --port 4173` and `npm run build` from the repository root. Review generated changes and validate locally before any separately approved deployment. Keep credentials and real guest data out of the source repository.
