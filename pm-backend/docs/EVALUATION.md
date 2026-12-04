# ChainBoard: evaluation and threat model

This document summarizes how ChainBoard was evaluated and which threats it does and does not address. The full discussion is in Chapter 5 of the thesis.

## 1. Test environment

All measurements were taken on one laptop that hosted the Fabric test network, a local IPFS node, the backend and the frontend.

| Item | Value |
|---|---|
| CPU | Intel Core i5-1335U (13th gen), 12 logical CPUs |
| RAM available to WSL | 7.6 GiB |
| Operating system | Windows 11, WSL2 with Ubuntu 24.04.1 LTS |
| Docker, Node.js | 26.0.0, 20.20.2 |
| Hyperledger Fabric | 2.5.16 |
| Peers, orderers | 2 peers (one per organization), 1 orderer |
| Batch timeout of the orderer | 2 s (test network default) |
| IPFS (Kubo) | 0.29.0 |

## 2. Automated tests

```bash
cd pm-backend  && npm test     # 176 tests, about 8 s
cd pm-frontend && npm test     # 102 tests, under 1 s
```

The backend tests start the real Express application and replace only the ledger adapter with an in-memory ledger that loads the real chaincode (`pm-chaincode/index.js`). The rules under test are therefore exactly those that run on the peers. The frontend tests check the decision logic of each screen (`src/*Logic.js`) without a browser.

| Area | Tests |
|---|---|
| Projects, tasks, transitions, ownership from the session | 18 |
| Permissions (every role and action) | 14 |
| History, digest chain and audit verification | 17 |
| Accounts: sign-up, sign-in, sessions, passwords, Google, e-mail | 98 |
| Security: CSRF, headers, route protection, rate limits, bad input | 24 |
| Benchmark statistics helpers | 5 |
| **Backend total** | **176** |
| Frontend decision logic (14 files) | 102 |
| **Total** | **278** (all passing) |

The functional scenarios of the thesis (F1–F11) were also run on the real Fabric network. The storage of attachments on IPFS is checked only there, because the automated tests run without an IPFS node.

## 3. Audit verification

```bash
cd pm-backend
npm run verify-audit -- audit-task-demo-t08.json     # check a downloaded report offline
node scripts/demo-tamper.js audit-task-demo-t08.json # show what happens when a copy is altered
```

`demo-tamper.js` makes four altered copies of a report in memory: it edits a field, deletes a record, swaps two records and inserts a fake record. The verifier rejects each of them and points to the first record whose digest no longer matches.

## 4. Performance

```bash
cd pm-backend && npm run benchmark
# options: WRITES=40 READS=200 LEVELS=1,2,4,8 CONTENDERS=8 BASE_URL=http://localhost:3000
```

The script sends real HTTP requests through the backend, so each write goes through endorsement, ordering and commit. It uses its own temporary account and project and does not touch other data. Results are printed and saved to `benchmark-results.json` and `benchmark-results.csv`. The benchmark was run three times, and the tables report the median of the three runs.

**Single operations**

| Operation | p50 (ms) | p95 (ms) | Failed |
|---|---:|---:|---:|
| Write one task (`createTask`) | 2087 | 2129 | 0 / 40 |
| Read one task | 30 | 44 | 0 / 200 |
| Read all tasks of a project | 30 | 57 | 0 / 200 |

**Write throughput with concurrent clients (different tasks)**

| Clients | Throughput (tx/s) | p50 (ms) | p95 (ms) |
|---:|---:|---:|---:|
| 1 | 0.48 | 2076 | 2099 |
| 2 | 0.95 | 2101 | 2124 |
| 4 | 1.89 | 2116 | 2142 |
| 8 | 3.73 | 2143 | 2172 |

**Contention:** when 8 clients edited the same task at once, 1 edit was committed and 7 were rejected by Fabric's MVCC check, in all three runs. The backend returns these as HTTP 409, so the user can try again.

**Interpretation**

- A write takes about 2.1 s. This is mostly the orderer's 2 s batch timeout, plus about 100 ms for endorsement, validation and commit.
- A read takes about 30 ms, because one peer answers from its local state.
- Throughput doubles with the number of clients, because writes sent in the same 2 s window share a block. At 8 clients the limit had not been reached.
- Everything ran on one machine, with the load generator sharing the CPU. These figures therefore give an approximate idea of the cost of each operation, not the maximum performance of Fabric.

## 5. Threat model

**Trust assumptions**

- Browsers are not trusted. Every rule is checked again by the chaincode.
- The backend is trusted. It holds the organization's Fabric identity, verifies the login session and tells the chaincode who is acting.
- No single party controls both the endorsing peers and the ordering service.

**What the design protects against**

| Threat | Protection |
|---|---|
| Someone quietly changes a status, due date or comment | Every change is a new endorsed transaction, and the earlier versions remain in the history |
| Someone edits a downloaded copy of the history | The digest chain no longer matches, and `verify-audit` points to the first altered record |
| A user performs an action that their role does not allow, even through the API or because of a backend bug | The chaincode checks the role of the acting person on every write |
| Two accounts claim the same username, phone number or Google account | Index keys are written in the same transaction, and Fabric's MVCC check rejects the second writer |
| An attached file is replaced | The file is identified by its CID; different bytes produce a different CID |

**Remaining risks**

| Threat | Why it remains, and how it could be fixed |
|---|---|
| Compromised backend | Fabric sees only the organization, so the chaincode trusts the backend about who is acting. Fix: one Fabric certificate per person |
| One organization controls all endorsers | The test network has two organizations but one trust domain. Fix: require both organizations to endorse critical actions |
| Stolen password or session | A standard web risk, reduced by scrypt hashing, HttpOnly cookies, hashed session tokens, rate limits and CSRF checks |
| Reading without permission | Reads are not checked by role. Fix: role-checked reads or Fabric private data collections |
| Lost attachments | The local node pins each uploaded file (`pin=true`), but no other node is obliged to keep it. Fix: a pinning service or an IPFS cluster |
| Personal data on the ledger | Ledger data cannot be erased, which conflicts with the GDPR right to erasure. Fix: keep personal data off-chain and store only hashes |
