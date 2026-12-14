# ChainBoard

**A decentralized project management system on Hyperledger Fabric and IPFS.**
Accounts, projects, tasks and every change to them are blockchain transactions, so the history of who did what, and when, cannot be edited or erased. Attachments live on IPFS and are referenced by content ID.

Master's thesis project, Università di Genova (DIBRIS). Advisor: Prof. Marina Ribaudo. Reviewer: Prof. Gianna Reggio.

![node](https://img.shields.io/badge/node-%3E%3D20.9-blue) ![fabric](https://img.shields.io/badge/Hyperledger%20Fabric-2.x-informational) ![ipfs](https://img.shields.io/badge/IPFS-Kubo-lightgrey)

---

## What it does

- **Projects and roles, enforced by the chaincode.** Create a project, add people as owner, admin or contributor. The ledger itself decides who may do what: only owners and admins add members or archive tasks, only the owner archives a project, contributors work on tasks assigned to them or unassigned, and non-members can do nothing. The UI explains disabled buttons, but the chaincode is the authority.
- **Tamper-evident, verifiable history.** Every task, project and account has a history built from Fabric's `getHistoryForKey`, shown as sentences such as "Status To Do → In Progress" or "Sam joined as admin". "Verify audit trail" checks every transaction against the peer, computes a SHA-256 digest chain over the whole history, and lets you download the report. `npm run verify-audit -- report.json` re-checks it offline: any edited, removed, inserted or re-ordered record is detected.
- **Boards read from the ledger.** A project's board is loaded from the chaincode (`getProjectTasks`), so it never depends on what one browser remembers.
- **Kanban board.** To Do, In Progress and Done columns with drag and drop. Overdue, done and archived tasks are visible at a glance, in words as well as colour.
- **Tasks.** Priorities, due dates, assignees, comments and file attachments (stored on IPFS).
- **Real accounts.** Sign up and sign in with email or username, Google sign-in, optional email confirmation, password change, and an on-chain security log per account.
- **AI task assistant with verifiable answers (RAG).** Owners and admins add the project's documents (briefs, specs, procedures: PDF, Markdown, text) to a **Knowledge** section. Inside any task, a member can ask the assistant to *explain the task*, *suggest the steps* to complete it, or answer a free question. Answers cite the exact passages they used. Every answer is **recorded on the ledger as fingerprints**: the question hash, the IPFS CID and SHA-256 of each source passage, the model and the answer hash. So anyone can later prove what the assistant said and what it was based on, even offline. See [AI task assistant](#ai-task-assistant-rag).
- **Profile and settings.** A read-only profile (roles, teammates), light/dark/system theme, text size, reduced motion, and automatic refresh of the open screen.

## Why a blockchain

A project tracker is only as trustworthy as its history. In a normal database an administrator can quietly change a status, a due date or a comment. Here each change is an endorsed transaction on a permissioned ledger, so the earlier versions stay on the ledger and any attempt to rewrite the history is detected.

## Architecture

```mermaid
flowchart LR
  B["Browser<br/>React + Vite"] -- "/api (same origin, cookie)" --> A["Backend<br/>Node + Express"]
  A -- "fabric-gateway (gRPC)" --> F["Hyperledger Fabric<br/>chaincode pmcc, channel mychannel"]
  B -- "upload / download by CID" --> I["IPFS (Kubo)"]
  A -. "sessions, mail log, rate limits" .-> S[("off-chain store<br/>data/")]
```

| Part | Folder | Role |
|---|---|---|
| Chaincode | `pm-chaincode/` | The business rules and the source of truth: users, projects, tasks, comments, attachment CIDs, index keys, history |
| Backend | `pm-backend/` | REST API, password hashing, login sessions, Google token check, rate limits. Talks to the ledger through one small adapter (`lib/ledger.js`) |
| Frontend | `pm-frontend/` | React client. Screen decisions live in plain, tested `*Logic.js` files |

### What lives on the ledger and what does not

| On the ledger | Off the ledger, on purpose |
|---|---|
| Accounts (name, username, phone, email, password **hash**, Google id) | Login sessions (HttpOnly cookie, hashed tokens): short-lived and high-churn |
| Projects, members and roles, tasks, comments, attachment CIDs | Email confirmation tokens, mail log, rate-limit counters |
| Uniqueness of username, phone and Google id (index keys written in the same transaction) | Attachment bytes (IPFS) |
| Every change to any of the above, as history | Browser preferences (theme, text size) |

Design rules the chaincode follows: it is **deterministic** (no hashing, randomness or wall-clock time inside; the transaction timestamp is used), and it uses **index keys** instead of queries because the default LevelDB world state has none.

## Quick start

### The short way: one command

With the prerequisites below installed and Docker running, from the repository folder:

```bash
bash start.sh              # Fabric network + chaincode, IPFS, backend, frontend
bash start.sh --fresh      # wipe and recreate the ledger first, then load the demo data
bash start.sh --seed       # also load the demo data into a running network
bash start.sh --no-ipfs    # skip IPFS (attachments will not work)
bash start.sh --help       # list the options

bash stop.sh               # stop backend and frontend
bash stop.sh --all         # also stop IPFS and the Fabric network
```

`start.sh` starts everything in order: it checks Docker and Node.js, reuses a Fabric network that is already running (or creates one and deploys the `pmcc` chaincode), starts the IPFS daemon, installs the dependencies, and starts the backend on port 3000 and the frontend on port 5173. When it creates a new, empty ledger, it also loads the demo data. Logs are written to `.run/` (`backend.log`, `frontend.log`, `ipfs.log`, `network.log`).

Open <http://localhost:5173> and sign in as `anita.tehrani` (see the demo data section). The step-by-step version below is what the script does.

### Prerequisites

- Linux or WSL2 with Docker, and the Hyperledger Fabric binaries and `test-network` from [fabric-samples](https://github.com/hyperledger/fabric-samples)
- **Node.js 20.9 or newer** (required by `@hyperledger/fabric-gateway`)
- An IPFS node ([Kubo](https://docs.ipfs.tech/install/command-line/)) for attachments

This repository is meant to sit **inside** your `fabric-samples` folder (the backend reads the test-network certificates from `~/fabric-samples/test-network`).

```bash
cd ~/fabric-samples
git clone https://github.com/anitatehrani/ChainBoard.git dpm-project
```

### 1. Start the network and deploy the chaincode

```bash
cd ~/fabric-samples/test-network
./network.sh down
./network.sh up createChannel -c mychannel
./network.sh deployCC -ccn pmcc -ccp ../dpm-project/pm-chaincode -ccl javascript -ccv 1.0 -ccs 1
```

Redeploying after a chaincode change: increase both `-ccv` and `-ccs` (for example `-ccv 1.1 -ccs 2`) and run the same `deployCC` command again. The permission change altered the arguments of the project and task functions, so deploy the chaincode and the backend together. If you are unsure, start from a fresh network (`./network.sh down`), which is the simplest on a development machine.

### 2. Start IPFS (for attachments)

```bash
ipfs daemon
# once, so the browser may upload to the local node:
ipfs config --json API.HTTPHeaders.Access-Control-Allow-Origin '["http://localhost:5173"]'
ipfs config --json API.HTTPHeaders.Access-Control-Allow-Methods '["PUT","POST"]'
```

### 3. Start the backend

```bash
cd ~/fabric-samples/dpm-project/pm-backend
npm install
cp .env.example .env      # every value is optional for local use
npm run dev               # restarts on every change; "node app.js" also works
```

### 4. Start the frontend

```bash
cd ~/fabric-samples/dpm-project/pm-frontend
npm install
npm run dev               # http://localhost:5173 (proxies /api to :3000)
```

### 5. Load demo data (optional)

```bash
cd ~/fabric-samples/dpm-project/pm-backend
npm run seed
```

The seed script uses the normal API, so everything it creates is a real transaction. It makes five accounts and four projects with tasks in every state (overdue, due today, done, archived, reopened, with comments and files). Sign in as:

| | |
|---|---|
| Username | `anita.tehrani` (or `anita.tehrani@example.com`) |
| Password | `Blockchain&IPFS-Genova-2026` |

The other demo users are `marco.rossi`, `giulia.bianchi`, `sara.conti` and `luca.ferrari`, with the same password. These are demo credentials for a local test network only. The ledger cannot be edited, so to start over, wipe the network (`./network.sh down`) and redeploy.

Boards load their tasks from the ledger, so the seeded tasks appear as soon as you open a project.

## AI task assistant (RAG)

```mermaid
flowchart LR
  U["Owner / admin"] -- "upload PDF, .md, .txt" --> A["Backend"]
  A -- "bytes" --> I["IPFS"]
  A -- "addProjectDocument: CID + SHA-256" --> F["Ledger"]
  A -- "text → passages → embeddings (local model)" --> X[("search index<br/>data/, a cache")]
  M["Member, inside a task"] -- "explain / steps / question" --> A
  A -- "task + top passages" --> C["Claude"]
  A -- "recordAiAnswer: question hash, source CIDs + passage hashes, model, answer hash" --> F
  A -- "full answer bundle" --> I
```

**How it works.** Uploaded documents go to IPFS, and their CID and SHA-256 are written to the project on the ledger (`addProjectDocument`), so all organizations see the same list of sources. The backend extracts the text, splits it into passages and embeds them with a small model that runs **locally** (`all-MiniLM-L6-v2` through transformers.js; document text is not sent anywhere for indexing). The index in `pm-backend/data/` is only a cache: if it is missing, documents are fetched again from IPFS and checked against the SHA-256 on the ledger before being indexed.

When a member asks, the backend retrieves the best passages (vector similarity plus a keyword bonus), sends the task and those passages to Claude, keeps only the passages the answer actually cites, stores the full **answer bundle** on IPFS and on the server, and writes a **record of fingerprints** to the task (`recordAiAnswer`). The record then appears in the task's activity ("AI answer recorded") and is covered by the task's audit report and digest chain like any other change. The assistant panel re-verifies every stored answer against its ledger record when it loads.

**Check an answer offline:**

```bash
cd pm-backend
npm run verify-answer -- ans-xxxx.json audit-task-cc-02.json   # "Download answer" + "Verify audit trail" → download
```

It re-checks the audit report's digest chain, finds the answer's record in the ledger history, and re-computes the hashes of the question, the answer and every source passage. Any edited word is reported.

**Setup.** Put a Claude API key in `pm-backend/.env` (`ANTHROPIC_API_KEY=…`; on a developer machine `ant auth login` also works). The model defaults to `claude-opus-5-5` (`CLAUDE_MODEL`, `CLAUDE_EFFORT` to change). The embedding model (~25 MB) is downloaded from Hugging Face on first use and cached in `pm-backend/data/models`; offline, the assistant falls back to keyword hashing (`RAG_EMBEDDER=hash` forces that). IPFS must be running. `AI_ASSISTANT=off` turns the feature off.

**Upgrading an existing network:** the chaincode has three new functions (`addProjectDocument`, `retireProjectDocument`, `recordAiAnswer`), so redeploy it with a higher version, for example `./network.sh deployCC -ccn pmcc -ccp ../dpm-project/pm-chaincode -ccl javascript -ccv 1.1 -ccs 2`, or start from a fresh network.

**Demo data:** after `npm run seed`, run `npm run seed-knowledge` to add a fictional *Cold-Chain Traceability Pilot* (manufacturer, carrier and distributor) with three tasks and two knowledge documents. `npm run seed-knowledge -- --ask` also asks the assistant once.

**What it does not do (yet).** Scanned PDFs (no OCR), Word files, streaming answers, per-document permissions (every project member can ask from every active document), and conversations (each question stands alone). The fingerprints prove *what* was answered from *which* passages; they do not prove that the answer is correct.

## Tests

```bash
cd pm-backend  && npm install && npm test     # 195 tests, about 8 s
cd pm-frontend && npm install && npm test     # 110 tests, under 1 s
```

**305 automated tests, all passing.** The backend tests run the **real chaincode** (`pm-chaincode/index.js`) on an in-memory mock stub behind the real Express app, so no Fabric network is needed. They cover sign-up and sign-in, sessions, CSRF, rate limiting, password rules (including a client/server parity check), Google sign-in, email confirmation, ownership from the session, role-based permissions, the audit digest chain, the task and project rules, and the AI assistant (knowledge documents, permissions, recorded answers and tamper detection, with an in-memory IPFS and a fake model, so no API key is needed). The frontend tests cover the decision logic of every screen with Node's built-in runner, no browser needed.

## Evaluation

```bash
cd pm-backend
npm run benchmark                                      # write/read latency, throughput, MVCC contention
npm run verify-audit -- audit-task-demo-t08.json       # offline check of a downloaded audit report
node scripts/demo-tamper.js audit-task-demo-t08.json   # alter copies of the report and see them rejected
```

On the test laptop, a write takes about 2.1 s (mostly the orderer's 2 s batch timeout), a read about 30 ms, and throughput grows from 0.48 to 3.73 tx/s between 1 and 8 concurrent clients. The full results, the test environment and the threat model (what the blockchain does and does not protect against) are in [`pm-backend/docs/EVALUATION.md`](pm-backend/docs/EVALUATION.md).

## Security summary

Passwords are hashed with scrypt (salted, off-chain) and only the hash is stored. Sessions use an HttpOnly, SameSite=Lax cookie holding a random token; only its SHA-256 is stored. State-changing requests are checked against Origin/Host (CSRF), there is no CORS, and responses carry security headers and `Cache-Control: no-store`. Sign-in, sign-up, username lookups, Google endpoints and outgoing mail are rate limited. Google sign-in never takes over an existing password account. Owner, author and similar identities always come from the verified session, never from the request body. Details and reasoning: [`pm-backend/AUTH.md`](pm-backend/AUTH.md).

## Project layout

```
pm-chaincode/    Fabric chaincode (JavaScript, fabric-shim)
pm-backend/      Express API, lib/ (passwords, sessions, ledger adapter, audit, mailer…), test/,
                 lib/rag/ (text extraction, embeddings, search index, IPFS, Claude adapter, answer records),
                 scripts/ (seed-demo, seed-knowledge, benchmark, verify-audit, verify-answer, demo-tamper),
                 AUTH.md, docs/EVALUATION.md
pm-frontend/     React + Vite client, src/*Logic.js (+ tests), src/components, src/design/tokens.css, docs/DESIGN.md
start.sh         start the whole system (see Quick start)
stop.sh          stop it
```

More documentation: [`pm-backend/AUTH.md`](pm-backend/AUTH.md) (authentication design), [`pm-backend/docs/EVALUATION.md`](pm-backend/docs/EVALUATION.md) (benchmark method and threat model) and [`pm-frontend/docs/DESIGN.md`](pm-frontend/docs/DESIGN.md) (design decisions per screen).

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| "The backend is not responding" in the browser | Backend is not running: `npm run dev` in `pm-backend` and read its terminal |
| "Cross-site request blocked" | The dev proxy must keep the original Host. `pm-frontend/vite.config.js` sets `changeOrigin: false`; restart `npm run dev` |
| Sign-up fails with "Expected: email, name, passwordHash…" | An older chaincode is still deployed. Redeploy on a fresh network |
| "Expected: … actorId" errors | The chaincode is older than the backend (or the other way round). Redeploy the chaincode from this repository |
| "Permission denied: …" | Working as intended: the chaincode refused an action the person's role does not allow |
| Attachments fail to upload | IPFS daemon not running, or the CORS settings from step 2 are missing |
| "The AI assistant is not set up" | No valid `ANTHROPIC_API_KEY` in `pm-backend/.env`; restart the backend after adding it |
| "Expected: projectId, documentJson, actorId" or "Unknown function: addProjectDocument" | The chaincode is older than the backend: redeploy it (see AI task assistant) |
| Knowledge upload says IPFS is not reachable | Start `ipfs daemon` (or set `IPFS_API_URL`) |
| Engine warning about Node 18 | Upgrade to Node 20 or newer |

## Author

Anita Tehrani, Università di Genova, DIBRIS.
