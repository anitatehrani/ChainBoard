# Cold-Chain Traceability Pilot: Project Brief

*Fictional demo document for ChainBoard. Organizations and numbers are invented.*

## Purpose

Three organizations run a 12-week pilot to trace temperature-sensitive vaccine shipments from the manufacturer to regional pharmacies:

- **Liguria Biologics** (manufacturer) packs and labels the lots.
- **TransAlp Logistics** (carrier) moves the pallets and keeps the temperature loggers.
- **FarmaNord** (distributor) receives the pallets and delivers to 40 pharmacies.

None of the three wants one of the others to own the records. Every hand-over, excursion and corrective action is recorded in ChainBoard, so each party can verify the history independently.

## Scope of the pilot

- 2 vaccine products, about 60 lots in total.
- Route: Genova plant → TransAlp hub in Alessandria → FarmaNord warehouse in Milano → pharmacies.
- Out of scope: invoices, customs, last-mile delivery to patients.

## Success criteria

1. Every lot has a complete chain of custody: manufacturer, carrier and distributor hand-overs, each signed by the receiving party.
2. 100% of temperature excursions are reported to the QA lead within 24 hours.
3. Any participant can produce a verifiable audit report for a lot in under 5 minutes.
4. No participant can change a past record without it being detected.

## Roles

- **Project owner:** pilot manager at Liguria Biologics. Approves changes to procedures.
- **QA lead:** quality assurance at Liguria Biologics. Receives every excursion report and decides whether a lot is released, quarantined or destroyed.
- **Site leads:** one per organization. Make sure hand-overs are signed on time.

## Timeline

| Week | Milestone |
|---|---|
| 1-2 | Sensors calibrated and configured, test shipment |
| 3-4 | First 10 lots shipped with full traceability |
| 5-10 | Full pilot volume |
| 11-12 | Evaluation report and go/no-go for production |

## Risks

- **Sensor gaps.** A logger battery dies mid-route and the record has holes. Mitigation: spare logger in every pallet, battery check at each hand-over.
- **Late signatures.** A receiving site signs the hand-over days later. Mitigation: hand-over is not complete until it is signed in ChainBoard; daily reminder to site leads.
- **Disputed excursions.** Carrier and manufacturer disagree on where an excursion happened. Mitigation: logger data is attached to the task at every hand-over, so the timeline is shared.
