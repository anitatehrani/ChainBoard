# SOP-CC-04: Temperature Logging and Hand-over Procedure

*Fictional demo document for ChainBoard. Version 1.2.*

## 1. Temperature logging

1.1 Each pallet carries one calibrated data logger, plus one spare. Calibration certificates must be less than 12 months old.

1.2 Loggers record the temperature **every 5 minutes**. The allowed range is **2 °C to 8 °C**.

1.3 An **excursion** is any reading outside 2-8 °C that lasts **more than 30 minutes**, or any single reading above 12 °C or below 0 °C.

1.4 The logger file (CSV export) is attached to the shipment task in ChainBoard at every hand-over. The file is stored on IPFS, so its fingerprint proves it was not edited afterwards.

## 2. Reporting an excursion

2.1 The party holding the pallet when the excursion is detected reports it to the **QA lead within 24 hours**.

2.2 The report is a comment on the shipment task with: lot id, start and end time of the excursion, minimum or maximum temperature, and the logger file.

2.3 The lot is placed in **quarantine** until the QA lead decides. The QA lead records the decision (release, quarantine or destroy) as a comment and moves the task to Done only after the decision.

## 3. Lot identifiers

3.1 Lot ids follow the pattern **ORG-YYYY-NNNN**, for example LIB-2026-0042, where ORG is the manufacturer code.

3.2 The lot id is printed as a GS1 DataMatrix code on every case and on the pallet label.

## 4. Hand-over checklist

At every hand-over (plant → carrier, carrier → distributor):

1. Scan the lot id on the pallet label and check it matches the task.
2. Check the logger is running and the battery is above 20%.
3. Download the logger data and attach the CSV to the task.
4. Check the logger data for excursions (section 1.3). If there is one, follow section 2 before accepting the pallet.
5. The **receiving** party signs the hand-over by moving the task to the next status in ChainBoard and adding a comment "received by <name>, <site>".

A hand-over is complete only when step 5 is done. Unsigned hand-overs older than 24 hours are escalated to the site lead.

## 5. Records

All records are kept for 5 years. Because ChainBoard keeps every change on the ledger, records are not deleted at the end of the pilot; a project is archived instead.
