# Plan: Tentative Slots (TS1 + TS2) and EUT Links in Test Details

**Status:** Plan only. Nothing here is built yet.
**Date:** 18 Nov 2026
**Covers:** request items 4 and 7 (tentative slots, hatched display) and item 5 (link EUT rows to test details).

---

## Part A: Tentative slots

### A1. How it works today

| | TS1 (`Slotbook/Slotbooking.js`, `bookings_table`) | TS2 (`EMI/EMISlotBooking.jsx`, `emi_slot_table`) |
|---|---|---|
| A booking | company, customer, test, chamber, start, end, remarks, booked by | the same + slot type (Pre-Compliance / Compliance), test type, standard |
| Status | **None**: a booking simply exists or is deleted | **None** |
| Clash check | in the browser only (same chamber, overlapping time) | in the browser only |
| Colours | by date only: past / running / future | by date only: past / running / today / future |
| Link to the job card | none | none |

**The problem you described:**
1. Customer A books chamber 1 for 10–12 Dec.
2. Customer B wants the same dates, so B is given 15–17 Dec.
3. A cancels or doesn't come.
4. Someone has to notice this, delete A's booking by hand, and re-type B's booking to move it to 10–12 Dec.

Nothing tells anyone that A's slot was never confirmed, and nobody remembers that B wanted the earlier dates.

### A2. The idea, in one sentence

Every booking is **Tentative** until the customer confirms (or the EUT arrives). If a tentative booking isn't confirmed by its **hold-until** time, it **lapses automatically**, the chamber shows as free, and anyone **waiting** for that time is told.

### A3. Booking states (only four)

```
            confirm (PO / customer says yes / EUT received)
 Tentative ───────────────────────────────────────────► Confirmed ──► (test runs, job card)
     │  hold-until passes, not confirmed                     │
     ▼                                                       ▼ cancelled by us / customer
  Lapsed  (kept for history, chamber free)               Cancelled (kept for history, chamber free)
```

| State | Meaning | Blocks the chamber? | Looks like (item 7) |
|---|---|---|---|
| **Tentative** | Asked for, not confirmed. Has a *hold until* date/time. | **Softly.** Another tentative booking may overlap with a warning ("2nd in line"). A confirmed one may not. | Calendar block with **slanted (diagonal) stripes**, the lighter colour of its group, dashed border, a small "⏳ until 08 Dec 17:00" label |
| **Confirmed** | The customer confirmed / PO received / EUT arrived. | **Yes, hard.** No other booking can overlap it. | Solid colour (as today) |
| **Lapsed** | The hold time passed without confirmation (set automatically). | No | Hidden by default; "Show lapsed / cancelled" toggle shows them grey, struck through |
| **Cancelled** | Cancelled by a person (with a reason). | No | Same as Lapsed |

Bookings are no longer **deleted**. They are cancelled or lapse, so the history ("A cancelled twice this year") is kept. Delete stays for Admin only, for wrong entries.

### A4. The waiting line (the "second customer")

- When a booking overlaps a **tentative** one, Lab Bee asks: *"Chamber 1 is held for Customer A until 08 Dec. Book B as 2nd in line for these dates, or pick other dates?"*
- **2nd in line** = B's booking is also Tentative, for the same dates, with `waiting_for = A's booking`. In the calendar it appears as a thin stripe under A's block ("+1 waiting").
- When A **lapses or is cancelled**, B moves up automatically: B becomes first in line, and its hold-until is reset (e.g. +2 working days). The person who booked B and the Lab Manager get a notification ("Chamber 1 10–12 Dec is free: B moved up, confirm with the customer").
- B can also have a **fallback booking** (15–17 Dec). When B moves up to the earlier dates and is confirmed, Lab Bee offers to cancel the fallback in one click. This replaces "delete A + edit B" by hand.

### A5. The automatic update

- A small job runs every 15 minutes (in the backend, the same way the RFQ intake scheduler runs):
  1. Tentative bookings with `hold_until < now` → **Lapsed** (`lapsed_at`, reason "not confirmed by hold-until").
  2. Anyone waiting for them → moves up (A4) + notification.
  3. Bookings **starting tomorrow** that are still Tentative → reminder to the person who booked them ("confirm or release by today 17:00").
- **No-show:** a Confirmed booking whose start time passed by N hours (setting, e.g. 4 h) with **no job card / test started for that slot** → marked *"Not started"* (orange) for a person to decide. It is not cancelled automatically, because a confirmed customer may just be late.

### A6. Default hold time (simple rule, can be changed in settings)

| Booked how far ahead | Default hold until |
|---|---|
| Start within 3 days | 24 hours after booking |
| Start in 4–14 days | 3 days after booking, at 17:00 |
| Start more than 14 days ahead | 3 days before the slot start, at 17:00 |

The person booking can change the hold-until (e.g. the customer promised the PO by Friday).

### A7. Screens (kept close to today's)

- **Booking form:** add **Status** (Tentative / Confirmed, default Tentative) and **Hold until** (filled in from A6, editable). Optional **Job card / enquiry** link. Everything else stays as it is.
- **Calendar:**
  - Tentative blocks are hatched with diagonal stripes;
  - confirmed blocks are solid;
  - the legend explains the four looks.
  - Click a tentative block → **Confirm**, **Extend hold**, **Cancel** buttons.
- **New "Tentative" section (item 7):** a tab / side list next to the calendar, *"Tentative slots"*:
  - all bookings not yet confirmed, soonest hold-until first;
  - colours: red = lapses today, amber = this week;
  - shows the waiting line;
  - one-click Confirm / Extend / Cancel.

  This is the daily to-do list for whoever handles bookings.
- **Chamber grid view (`ChamberGridView.jsx`):** the same hatching for tentative days.

**Hatching (item 7):** done with CSS only in `eventPropGetter`, no new library:

```css
background-image: repeating-linear-gradient(135deg, rgba(255,255,255,.55) 0 6px, transparent 6px 12px);
border: 1px dashed <group colour>;
```

### A8. Data changes

Same columns in both `bookings_table` (TS1) and `emi_slot_table` (TS2), added on start-up like other migrations:

```sql
status        ENUM('tentative','confirmed','lapsed','cancelled') NOT NULL DEFAULT 'confirmed',  -- old rows = confirmed
hold_until    DATETIME NULL,
waiting_for   INT NULL,          -- the booking this one is 2nd in line behind
fallback_of   INT NULL,          -- this booking is the "other dates" of booking X
jc_number     VARCHAR(255) NULL, -- optional link, used for the no-show check
confirmed_by  VARCHAR(255), confirmed_at DATETIME,
closed_reason VARCHAR(500), closed_by VARCHAR(255), closed_at DATETIME   -- lapsed / cancelled
```

- Existing bookings become **Confirmed**, so nothing changes for them.
- A history table `slot_booking_events` records who created / confirmed / extended / cancelled, and when.
- **The clash check moves to the server** (it is browser-only today, so two people can double-book at the same moment): a confirmed overlap is refused, and a tentative overlap needs the "2nd in line" choice.

### A9. Build steps (each tested before the next)

1. Columns + server-side clash check + status in the form (TS1 and TS2). Old behaviour stays.
2. Hatched calendar + legend + Confirm / Extend / Cancel from the calendar.
3. "Tentative slots" section (item 7).
4. Automatic lapse job + notifications + waiting line moving up.
5. No-show flag (needs the job card link) + small report: lapsed / cancelled per month and per customer.

### A10. Decisions for you

1. Default hold-until rule (A6): OK, or a single fixed rule (e.g. always 48 h)?
2. Who may **confirm** a booking: whoever booked it + Lab Manager / Lab Incharge + Accounts (PO received)?
3. Lapse **automatically** (proposed), or only *suggest* it ("hold expired: release?") and let a person click?
4. No-show after how many hours: 4 h (proposed)?
5. Should the customer get an email when their tentative slot lapses? (Proposed: **no**. Staff are told and contact the customer, like the enquiry emails.)

---

## Part B: Linking EUT rows to test details (item 5)

### B1. The problem today

- The report finds a test's EUTs by **matching text**: the test's "EUT Sl No" against the serial numbers in the EUT details table (`prepareReportData` in `JC/TS1ReportDocument.js`).
- "As attached", "All", a typo, a blank, or EUTs without serial numbers → **no match** → no EUT table in the report or on the graph page.

**Already fixed today (stop-gap):** when nothing matches, the report uses **all** the job card's EUTs, and the report builder shows a note to remove the ones not tested. "Reload from the job card" then works too, and the graph-page EUT table uses the builder's rows. That avoids empty reports, but it is still a guess.

### B2. The proper fix: pick the EUTs, don't type them

In **Test details** (job card step 3), replace the free-text **EUT Sl No** with an **EUT picker**:
- a multi-select listing the job card's EUT rows as *"1. Power Supply Unit, S/N 1234 (Qty 2)"*;
- **"All EUTs"** as the first option (the common case, and what "as attached" usually means);
- **Free text** is still allowed for remarks (e.g. "S/N 1–5 only"), shown under the picker.

The rest of the test details row is unchanged.

### B3. How it is stored

```sql
ALTER TABLE tests_details ADD COLUMN eut_ids JSON NULL;   -- [12, 15] = eut_details.id; ["all"] = all EUTs
```

- `eutSerialNo` is kept, filled automatically from the chosen rows ("1234, 5678" or "All"). Old screens, exports and the job card preview keep working.
- **One thing to check during the build:** the job card save must keep EUT row ids stable when EUT rows are edited (`Backend/ts1/jobcardRows.js` saveRows updates rows by id). If a row is deleted, the test's link to it is removed and the test row is flagged "EUT removed - choose again".

### B4. How the report uses it (in this order)

1. `eut_ids` set → exactly those EUT rows (or all for `["all"]`).
2. Otherwise (old job cards) → today's serial-number match.
3. Otherwise → all EUTs + the builder note (today's stop-gap).

ESS reports: the union of the EUTs of the selected tests, in EUT table order.

### B5. Helping the user

- New test row: the picker **defaults to "All EUTs"** when the job card has one EUT row, and is empty (required) when it has several.
- A test row whose old free text matches no EUT shows a small amber "Choose the EUTs" hint, so old job cards can be tidied when they are next edited.
- Optional one-time tidy-up script (dry-run first): for existing tests, fill `eut_ids` where the old serial text matches exactly. Others are left for people to pick.

### B6. Build steps

1. Column + picker in TS1 Test details (form + preview) + save / load.
2. Report uses `eut_ids` (B4) + ESS union.
3. Hints for old rows + optional tidy-up script.

(TS2 / EMI job cards keep their current EUT handling unless you want the same there.)

### B7. Decision for you

- Is "All EUTs" the right default for a single-EUT job card, and should the picker be **required** (a test can't be saved without EUTs) or just strongly suggested?
