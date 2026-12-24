# Dash Contract Visualizer

An interactive **UML / Merise** diagram of any Dash Platform **data contract**. Fetch a
contract by id (or paste its JSON) and see its document types as draggable entity
tables: fields, **indexes**, the settings of each type, and the **references** between
them, on a pan/zoom canvas.

- **Read-only.** Queries are proof-verified via the [Evo SDK](https://www.npmjs.com/package/@dashevo/evo-sdk) (trusted mode). No wallet, no writes.
- **Protocol version 14 aware.** Reads the full Platform 5.0 contract language: declared references (`refersTo`), typed arrays, `ttl`, `immutable`, `propertyConstraints`, action fees, moderation, ranked, time-range and integer-range indexes, index-only types and the rest. See [What the diagram shows](#what-the-diagram-shows).
- **Contracts with code.** From protocol version 17 a contract can have WebAssembly modules (DashVM). Its modules, methods, predicates and capabilities are drawn beside the document types they work on. See [Contracts with code](#contracts-with-code).
- **Two notations**, toggle any time: **UML** class diagram and **Merise** (conceptual) view.
- **Static.** Vite + React + TS, WASM inlined → deploys to GitHub Pages with no backend.
- **Offline-capable.** Paste contract JSON or open a bundled example without any network.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
```

Then either:
- open one of the **Examples** (or visit `?example=marketplace`, `?demo=1` for the default);
- pick a **network**, paste a **contract id**, and click **Load** (a devnet also needs its name, e.g. `moutai`);
- put a **link to a contract JSON file** in the same box, or open `?url=<link>`: handy for a contract in a pull request that is not registered yet. GitHub page links (`github.com/<owner>/<repo>/blob/<ref>/<path>`) are fetched from `raw.githubusercontent.com`; any other host must allow cross-origin reads; or
- click **Paste JSON** to diagram a contract (or a bare document-schemas block) locally, handy while authoring a schema before it is registered. **Open files…** in the same dialog reads files from your disk, such as the JSON files of a built contract package.

## How relationships work

Since protocol version 14 a contract can **declare** what an identifier points at, and the
platform checks it whenever a document is written. Those declarations are drawn as solid
edges, coloured by what they point at, leaving from the exact field that declares them:

| Declaration | Edge |
|---|---|
| `refersTo` on a property | from that field, to a document type of this contract, another contract's document type, or a platform object (identity, identity key, data contract, token) |
| `refersTo` on a typed array's `items` | from the array field, multiplicity `0..∗` / `(0,n)` |
| `ownerRefersTo` / `creatorRefersTo` | from the `$ownerId` / `$creatorId` row, labelled `«owner»` / `«creator»` |
| `anyOf` / `allOf` | one edge per operand, labelled `anyOf 1/2`, `anyOf 2/2`, … |
| `findBy` | labelled `via <index>`, the unique index of the target over exactly the properties `findBy` names |
| `inList` | ends on the list field of the target, labelled `∈ <list>` |
| `moderatedDocument` | labelled `moderated` (the target leaves only through a moderator's recorded removal) |
| `deletableDocument` | labelled `deletable` (checked again on every replace) |

An optional field gives `0..1` / `(0,1)`, a required one `1` / `(1,1)`. Other contracts'
document types get their own node (system contracts are named, e.g. **DPNS**), with an
**Open this contract** button in the inspector.

Fields that declare nothing still get the old naming heuristics, drawn **dashed** and
labelled *inferred*: an identifier named `<x>Id` / `<x>Ref` → the type `<x>`, a field named
like another type's single-field unique key, or two types indexing the same user field.
System fields (`$ownerId`, `$createdAt`) never produce an inferred edge. Treat inferred
edges as hints; hide any edge from the inspector, or a whole kind from the legend.

## What the diagram shows

Every keyword links to its chapter of [The Dash Platform Book](https://dashpay.github.io/platform/contract-keywords.html) from the inspector.

- **Moderation**, when the contract's config declares it: a **Moderation** panel (top left) says who moderates (the contract owner, appointed identities or an elected team, with its interim and election terms), the contract-wide ban, suspension and warning lists, and, per document type, everything the moderators may do: delete within a window (`deleteWithin`), delete a settled document as a team (`deleteSettled`), write the fields only they write (`changeFields`), whether a deletion leaves a record or is final, whether the owner is refunded, and what the seated team holds on the type (`moderatedDocumentTypes`). Each moderated type wears the same list in a **moderators may** band under its header, and the fields a removal record keeps carry `kept on removal`.
- **Removal records** (the shadow a moderator's deletion leaves): a dashed «shadow record» node beside each type whose deletions keep one (`deleteKeepsRecord`, on by default), linked by an `on moderator delete` edge. It lists the record's fields (`documentOwnerId`, `moderatorId`, `reason`, `removedAt`, `documentHash`, `restoration`) and the `keptFields` copied from the document (`deleteKeepsFields`), typed as the document types them, plus the `moderatedDocument` references that read the record once the document is gone. Hide them from the legend.
- **Document type chips** under each header: `ttl 30d`, `no edits`, `no delete`, `mods delete ≤1w` (`moderatorAbilities.delete`), `mods write` (`moderatorAbilities.changeFields`), `owner creates`, `transferable`, `for sale`, `history`, `logged` (transfer / purchase / pricing history), `fees` (`actionFees`), `token cost`, `count` / `Σ x` / `id ranges`, `sig critical`, `enc keys` / `dec keys`. An **index-only** type has a dashed border and the `«index-only type»` stereotype.
- **Fields**: required dot, `key` / `ix` markers, a coloured `→` for a declared reference, and chips for `fixed` (`immutable`), `fixed when` (an `immutable` entry with a condition), `generated` (`generatedFrom`), `mods only` (`moderatorAbilities.changeFields`), `transient`, `v2+` (`requiredSince`), `enc` (`encryptedFor`), `≠ $ownerId` (`distinctFrom`) and `payload` (`entryPayload`). Nested objects are indented under their parent; typed arrays show as `string[]`, `identifier[]`; a `$ref` shows its `schemaDefs` name.
- **Indexes**: fields in order plus chips for `contested`, `count`, `Σ x`, `range`, `top-K count/sum/avg` (ranked), `window 1d/1h` (`timeRange`), `bands 100/100` (`integerRange`), `→ $ownerId` (`terminal`), `prealloc`, `skip absent`, `outlives delete`, `via ref` (a value read from a referenced document), `no nulls`.
- **Property constraints** get their own compartment, rendered as formulas: `rewardSplit.leader + rewardSplit.equal + rewardSplit.actions = 100`.
- **Contract metadata** (top-left): id, owner, version, timestamps, keywords, description, config, **moderation** (lists, who moderates, election windows, moderated types), `schemaDefs`, and every type's chips.

## Contracts with code

From protocol version 17 a data contract can have code: WebAssembly modules that every validator
runs ([dashpay/platform#7422](https://github.com/dashpay/platform/pull/7422), not released yet).
The diagram adds:

- **The contract's code** (`«smart contract»`): what it may ask the network for (its capabilities;
  anything else is refused), who may replace the version, the notice it promises, its receipts and
  what it takes in. For a deployed contract also which version is shown, whether it is active,
  frozen or wiped, the credits in each bucket and the scheduled calls.
- **One card for each module** (`«code module»`): its size and hash, its **methods** with their
  arguments, what they return, who may call them and what a call may hand them, the functions
  **for other modules**, and its **predicates**.
- **Edges**: `calls` between modules, `judges create, replace` from a predicate to the document
  type whose writes it decides on, and `only code creates` to each type with
  `creationRestrictionMode: 2`. Such types also carry the chips `code creates` and `code judges …`.

The manifest does not say which module writes which document type, so the diagram does not either.

Where the code comes from:

| Source | What it shows |
|---|---|
| A package that `cargo dash-contract build` wrote | Everything. Open `contract.json`, `manifest.json`, `interface.json` and `build.json` together with **Open files…**, or give a link to its `contract.json` or `manifest.json`: the others are read from beside it |
| One JSON object `{ contract, manifest, interface, build }` | The same, with the content of those files |
| `manifest.json` alone, or what `cargo dash-contract inspect` prints | The code without the document types |
| A registered contract id | The version that runs (or the one that waits, when none runs yet), its buckets and scheduled calls. A node does not know the arguments of a method, so only names are shown. This needs an `@dashevo/evo-sdk` with `smartContracts`, which is not released yet; until then a contract from the network shows without its code |

**Compare** also covers the code: methods, functions, predicates and modules that were added,
removed or changed, and the capabilities and policy. A removed or changed method says that the
contracts and scheduled calls that use it may fail, and any change of a version that is final
(`update: never`) counts as refused. What only one side knows, such as the arguments of a deployed
version's methods, is named as not compared.

The integer types these contracts use (`u32`, `i64`, …) came with protocol version 16, which the pinned SDK does not know, so **GroveDB layout**
and **Cost** say that they are not available for such a type until the SDK is updated.

## How a document type is stored (GroveDB layout)

Select a document type and click **GroveDB layout** in the inspector to see every tree and
element Drive writes for it, under `[64, contract id, 1, <type>]`: the documents by id (with
their revisions when the type keeps history) and, for each index, the property and value
trees down to the `[0]` where the index ends. Each layer shows:

- its key (a fixed key, or `‹…›` for one key per document or value; a time window level
  shows its grid, `‹$createdAt window: 1d every 1h›`);
- its element, coloured by what it totals: a plain tree, a count, sum or count-and-sum tree
  (provable or not), a ranked indexed tree with its axes, or a value / reference;
- the wrapper a continuation tree gets under a counting or summing value tree
  (`NonCounted`, `NotSummed`, `NotCountedOrSummed`);
- the indexes that use it, and conditions: the tree a unique index falls back to when a
  value is null, `nullSearchable`, `skipIfAbsent`, preallocated indexes, time window overlap;
- a `↗` link to that kind of layer in the
  [GroveDB structure viewer](https://dashpay.github.io/grovedb-structure-viewer/), which holds
  the general description (element flags, Merk shapes, ...).

The layout is computed by Drive's own rules (`documentTypeLayout` in `@dashevo/evo-sdk`,
[dashpay/platform#5153](https://github.com/dashpay/platform/pull/5153)), held to what Drive
writes by a Drive test, and needs no network.

## What a document costs

Selecting a document type shows about what creating one of its documents costs, in Dash and
dollars; **Cost** (or *details*) opens the full breakdown:

- two totals: the first document with a set of index values (it creates their trees) and a later
  document with the same values (it adds only its own entries);
- the storage, byte for byte: the document itself, and **each index on its own**, with the part it
  shares with other indexes (a common prefix, paid once) and the part only it adds; trees prepaid
  for other types' preallocated indexes; a `ttl` type's expiration entry;
- the processing: the signature and identity fetch (exact) and the writes (estimated for a number
  of stored documents you can change, with the signing key type and a fee increase);
- what the contract charges: its action fee, a token cost, a contest's vote fund;
- what deleting the document refunds;
- **Adjust the document**: an on/off switch for each optional field and a length for each
  variable-size one (strings, byte arrays, arrays). Fixed-size fields (identifiers, numbers,
  booleans, dates) need no input. By default each variable field sits at the middle of its bounds,
  the size Drive's own fee estimates assume, and each optional field is present.

The numbers come from Drive (`documentCreateCost` in `@dashevo/evo-sdk`), which prices every
element an insert writes with GroveDB's byte formulas and is held to the fees Drive charges by its
tests; see [What a Document Costs](https://dashpay.github.io/platform/fees/document-cost.html).
The Dash price comes from CoinGecko (Coinbase if that fails), and you can type your own. Like the
layout, it needs an SDK release that includes it; until then the inspector says so.

## Compare two versions (contract updates)

**Compare** in the toolbar diagrams two versions of a contract at once: the union of both,
with added parts in green (`+`), removed parts struck out in red (`−`) and changed parts in
amber (`~`), for document types, properties, indexes, property constraints and reference
edges. Unchanged types are dimmed (or hidden with *hide unchanged types*).

- **Base** and **head** are each a registered contract id (fetched from the toolbar's network),
  a link to a contract JSON file, `example:<key>`, or empty for none.
- **From a GitHub pull request:** paste the PR link and pick one of its changed JSON files.
  Base is the file at the merge base, head at the PR head, as in GitHub's *Files changed* tab.
  This uses the public GitHub API (60 requests an hour without signing in; a PR takes three or four).
- Deep links: `?pr=https://github.com/<owner>/<repo>/pull/<n>&file=<path>` or
  `?base=<source>&head=<source>` (plus `network` / `devnet` when a source is a contract id).
  A typical update review: `?base=<registered contract id>&head=<link to the PR's JSON>&network=testnet`.

The **Changes** panel lists every change as *before → after*, grouped by document type.
Clicking a change centers its type and opens it in the inspector. Each change is judged by
the update rule of its keyword in [The Dash Platform Book](https://dashpay.github.io/platform/contract-keywords.html)
(the *On update* row of each keyword's table):

- **✕ refused**: a contract update with this change would be refused, with the consensus
  error the book names (`IncompatibleDocumentTypeSchemaError` 10246, `DocumentTypeUpdateError`
  40212, `DataContractInvalidIndexDefinitionUpdateError` 10217,
  `DataContractInvalidRequiredFieldsUpdateError` 10276, `DataContractConfigUpdateError` 40002,
  `InvalidDataContractVersionError` 10212, ...) and a link to the rule;
- **? check**: allowed unless something the schema text does not settle, such as a new integer
  bound that changes how the integer is stored, or a changed `schemaDefs` entry that must stay compatible.

These verdicts only matter for an **update** of the base. Registering the head as a new contract
is not bound by them. They mirror the book, not the validator. The platform's own check is
`DataContract::validate_update` in rs-dpp, which the wasm SDK does not expose yet. Config
defaults are filled in on both sides, so a fetched contract (which writes every config key)
and a file (which usually leaves defaults out) compare equal.

## Examples

Bundled and offline. The two contracts with code are what `cargo dash-contract build` wrote, which
holds them to the rules of protocol version 17. Each other one passes the protocol version 14 contract parser as
`@dashevo/evo-sdk` compiles it (`DataContract.fromJSON(json, true, 14)`), checked in CI.
The SDK is built without dpp's `validation` feature, so this does not run the document
meta-schema or the parser checks gated behind that feature:

| Key | What it shows |
|---|---|
| `marketplace` | An illustrative contract, not registered anywhere, that uses the protocol 14 keywords together |
| `moderation-charters` | The system contract behind elected moderation: `findBy` through unique indexes, `inList`, `where`, an `anyOf` `ownerRefersTo`, encrypted join requests |
| `yappr-likes` | Index-only types from the Drive test suite: terminals, preallocated trees, ranked and time-range indexes |
| `score-board` | A contract with code, the example of the DashVM SDK (`packages/dash-contract-example`): two modules, seven methods, documents only the code creates and a predicate |
| `counter` | The contract `cargo dash-contract new` starts with |
| `dpns`, `dashpay`, `app-connect`, `keyword-search`, `withdrawals` | System contracts, as in the platform repo |
| `dash-qa` | A contract with no declared references, so every edge is inferred |

`npm run validate:examples` validates them and checks the fixtures in `src/model/fixtures/`
that the unit tests read: the SDK's own reading of their references, which the diagram's
parser is compared against, and the GroveDB layout and create cost Drive computes for three
document types. `-- --write` regenerates them after an SDK bump or a change to an example.

## Interaction, export, deep links

- **Drag** entities; pan/zoom; minimap; **re-layout** (elk auto-layout) button.
- Click any field / index / constraint / entity / edge / external node for details in the inspector.
- **JSON**: the inspector of a document type, an index or a property ends with its JSON exactly as the contract writes it (an object property with its members), collapsed until opened, with a **Copy** button. In compare mode it is the head's JSON, or the base's for what the head removed, and says which.
- Legend (bottom) with filters: declared, inferred, platform objects, removal records, code.
- **Export** the diagram to PNG or SVG.
- Deep links: `?contract=<id>&network=testnet&view=uml`, `?contract=<id>&network=devnet&devnet=moutai`, `?url=<link to a contract JSON file>`, `?example=<key>` (and `?demo=1`), shareable; the URL updates as you load contracts. For example, a contract file in a pull request: `https://dashpay.github.io/contract-visualizer/?url=https://github.com/<owner>/<repo>/blob/<commit>/contracts/<file>.json`.

The Vite dev server reads `?url` as its own asset-import query; a small dev-only plugin in `vite.config.ts` serves the app for such page requests. Static hosting needs nothing.

## SDK version

`@dashevo/evo-sdk` is pinned to **5.0.0-beta.1**, the first release with Drive's
`documentTypeLayout` and `documentCreateCost`. It reads contracts from testnet and mainnet,
and from devnets on protocol version 14. Its parser refuses the spellings that 5.0 replaced
(`lookup`, `propertyAgreement` and `type: "listElement"` in a `refersTo`, and
`immutableAllowSetting`). So a contract registered with them on a 4.2 devnet no longer loads
until that devnet is re-cut.

## Scripts

```bash
npm run dev                # dev server (serves from / locally)
npm run build              # typecheck + production build to dist/
npm run preview            # serve the production build
npm test                   # unit tests
npm run typecheck          # tsc, no emit
npm run validate:examples  # examples through the platform parser; fixture freshness
```

## Deployment (GitHub Pages)

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) typechecks, tests, validates
the examples, builds, and publishes `dist/` to Pages on push to `main`. The build base path
is `/contract-visualizer/` (the repo name); set `VITE_BASE=/` for a custom domain or Vercel.
Optionally set the `CONTRACT_ID` / `NETWORK` repository variables to pre-load a contract on
first paint.

One-time: repo settings → **Pages → Source: GitHub Actions**.

## Project structure

```
src/
  config.ts              # contract id / example / link + network + view resolution (URL / localStorage / env)
  urlSource.ts           # ?url= and pasted links: GitHub blob -> raw, fetch + parse
  price.ts               # the Dash price in dollars (CoinGecko, then Coinbase) and a typed-in override
  github.ts              # a PR's changed JSON files at merge base and head (GitHub REST API)
  sdk/
    client.ts            # Evo SDK trusted connection, memoised per network
    code.ts              # a deployed contract's code: manifest, state, buckets and jobs (feature-detected)
    contract.ts          # any source (id, link, example) -> contract JSON -> ContractModel
    local.ts             # the SDK functions that run from a contract's JSON alone
    layout.ts            # documentTypeLayout through the SDK (feature-detected)
    cost.ts              # documentCreateCost through the SDK (feature-detected)
    pool.ts              # pooled connections, resettable without loading the SDK
  examples/              # bundled example contracts + registry
  model/
    introspect.ts        # document schemas -> ContractModel (fields, indexes, keywords)
    references.ts        # refersTo / ownerRefersTo / creatorRefersTo -> declared edges
    relationships.ts     # declared + inferred relationships
    constraints.ts       # propertyConstraints -> formulas
    describe.ts          # keyword chips and plain-language descriptions
    code.ts              # contracts with code: package and manifest -> modules, methods, predicates; descriptions
    codeDiff.ts          # compare two versions of the code
    diff.ts              # compare two versions: changes, statuses, the union model
    layout.ts            # a document type's GroveDB layout (from the SDK) and its display helpers
    cost.ts              # what a document costs (from the SDK) and its formatting helpers
    jsonTokens.ts        # JSON syntax highlighting tokens for the inspector
    updateRules.ts       # each keyword's update rule, per the book, with its error code
    types.ts
    fixtures/            # the SDK's reading of the examples' references
  flow/
    diagramToFlow.ts     # model + view + filters -> React Flow nodes/edges
    layout.ts            # elk layered auto-layout
    EntityNode.tsx       # document type card (UML / Merise rendering)
    CodeNodes.tsx        # the contract's code and its modules
    ExternalNode.tsx     # identity / key / contract / token / other contract's type
    Canvas.tsx           # React Flow canvas, legend, export/re-layout panel
    selection.ts, exportImage.ts
  components/            # Toolbar, InspectorPanel, CodeInspector, ContractMetaPanel, PasteContractModal,
                         # CompareModal, ChangesPanel, LayoutPanel, CostPanel, CostLine
  App.tsx, main.tsx, styles.css
scripts/
  validate-examples.mjs  # examples through DataContract.fromJSON(…, true, 14)
```

## License

MIT
