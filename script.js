/* ===================================================================
   Projector Borrowing & Scheduling System
   Pure HTML / CSS / JS — no frameworks, no backend.

   Persistence: everything is stored in the browser's localStorage
   under the key "projectorReservations". localStorage is scoped to
   this site's origin *in this specific browser on this device* —
   it survives page refreshes and browser restarts, but it will not
   follow the user to a different browser or a different computer
   (there is no server, so nothing syncs between devices).
   =================================================================== */

(function () {
  "use strict";

  /* ---------------- configuration ---------------- */
  const TOTAL_PROJECTORS = 5;
  const SLOT_START_HOUR  = 7;   // schedule board starts at 7 AM
  const SLOT_END_HOUR    = 17;  // schedule board ends at 5 PM (last column = 4-5 PM)
  const STORAGE_KEY      = "projectorReservations";

  /* ---------------- DOM references ---------------- */
  const form           = document.getElementById("reservation-form");
  const nameInput       = document.getElementById("student-name");
  const dateInput       = document.getElementById("res-date");
  const startInput      = document.getElementById("start-time");
  const endInput        = document.getElementById("end-time");
  const liveStatus       = document.getElementById("live-status");

  const scheduleHeadRow = document.getElementById("schedule-head-row");
  const scheduleBody    = document.getElementById("schedule-body");
  const scheduleEmpty   = document.getElementById("schedule-empty");

  const reservationsBody  = document.getElementById("reservations-body");
  const reservationsEmpty = document.getElementById("reservations-empty");

  const modalBackdrop = document.getElementById("modal-backdrop");
  const modalIcon      = document.getElementById("modal-icon");
  const modalTitle     = document.getElementById("modal-title");
  const modalMessage   = document.getElementById("modal-message");
  const modalClose     = document.getElementById("modal-close");

  /* =========================================================
     STORAGE HELPERS (localStorage)
     ========================================================= */
  function loadReservations() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (err) {
      console.error("Could not read reservations from localStorage:", err);
      return [];
    }
  }

  function saveReservations(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (err) {
      console.error("Could not save reservations to localStorage:", err);
    }
  }

  /* =========================================================
     TIME HELPERS
     ========================================================= */
  // "14:30" -> 870 (minutes since midnight)
  function toMinutes(hhmm) {
    if (!hhmm) return null;
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
  }

  // 14 -> "2 PM", 0 -> "12 AM", 12 -> "12 PM"
  function formatHour(hour24) {
    const period = hour24 >= 12 ? "PM" : "AM";
    let h = hour24 % 12;
    if (h === 0) h = 12;
    return h + " " + period;
  }

  // "14:30" -> "2:30 PM"
  function formatTime(hhmm) {
    if (!hhmm) return "";
    const [h, m] = hhmm.split(":").map(Number);
    const period = h >= 12 ? "PM" : "AM";
    let h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return h12 + ":" + String(m).padStart(2, "0") + " " + period;
  }

  function formatDateLong(isoDate) {
    if (!isoDate) return "";
    // Build the date from parts so it is not shifted by timezone.
    const [y, m, d] = isoDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
  }

  // Two ranges [aStart,aEnd) and [bStart,bEnd) overlap if they share any minute.
  function rangesOverlap(aStart, aEnd, bStart, bEnd) {
    return aStart < bEnd && bStart < aEnd;
  }

  /* =========================================================
     AVAILABILITY LOGIC
     ========================================================= */
  // Reservations that are on `date` and overlap [startMin, endMin), excluding excludeId.
  function overlappingReservations(date, startMin, endMin, excludeId) {
    const all = loadReservations();
    return all.filter(r =>
      r.date === date &&
      r.id !== excludeId &&
      rangesOverlap(startMin, endMin, toMinutes(r.startTime), toMinutes(r.endTime))
    );
  }

  // Returns { ok, reason, used, remaining, projectorNumber }
  function checkAvailability(date, startTime, endTime, excludeId) {
    if (!date || !startTime || !endTime) {
      return { ok: false, reason: "incomplete" };
    }
    const startMin = toMinutes(startTime);
    const endMin   = toMinutes(endTime);

    if (endMin <= startMin) {
      return { ok: false, reason: "invalid-range" };
    }

    const clashing = overlappingReservations(date, startMin, endMin, excludeId);
    const used = clashing.length;
    const remaining = TOTAL_PROJECTORS - used;

    if (remaining <= 0) {
      return { ok: false, reason: "full", used, remaining: 0 };
    }

    // Assign the lowest-numbered projector not already in use during this window.
    const takenNumbers = new Set(clashing.map(r => r.projectorNumber));
    let projectorNumber = null;
    for (let n = 1; n <= TOTAL_PROJECTORS; n++) {
      if (!takenNumbers.has(n)) { projectorNumber = n; break; }
    }

    return { ok: true, used, remaining, projectorNumber };
  }

  /* =========================================================
     LIVE AVAILABILITY DISPLAY
     ========================================================= */
  function updateLiveStatus() {
    const date  = dateInput.value;
    const start = startInput.value;
    const end   = endInput.value;

    liveStatus.classList.remove("live-status--idle", "live-status--ok", "live-status--warn", "live-status--bad");

    if (!date || !start || !end) {
      liveStatus.classList.add("live-status--idle");
      liveStatus.textContent = "Fill in the date and time to check availability.";
      return;
    }

    if (toMinutes(end) <= toMinutes(start)) {
      liveStatus.classList.add("live-status--bad");
      liveStatus.textContent = "End time must be later than the start time.";
      return;
    }

    const result = checkAvailability(date, start, end, null);

    if (!result.ok) {
      liveStatus.classList.add("live-status--bad");
      liveStatus.textContent =
        "All " + TOTAL_PROJECTORS + " projectors are already booked for this time — please choose another slot.";
      return;
    }

    if (result.remaining === TOTAL_PROJECTORS) {
      liveStatus.classList.add("live-status--ok");
      liveStatus.textContent = "All " + TOTAL_PROJECTORS + "/" + TOTAL_PROJECTORS + " projectors free for this time.";
    } else {
      liveStatus.classList.add("live-status--warn");
      liveStatus.textContent =
        result.remaining + " of " + TOTAL_PROJECTORS + " projectors still available (" +
        result.used + "/" + TOTAL_PROJECTORS + " currently reserved for this time).";
    }
  }

  /* =========================================================
     MODAL
     ========================================================= */
  function openModal({ ok, title, message }) {
    modalIcon.className = "modal__icon " + (ok ? "modal__icon--ok" : "modal__icon--bad");
    modalIcon.textContent = ok ? "\u2713" : "\u2715";
    modalTitle.textContent = title;
    modalMessage.textContent = message;
    modalBackdrop.hidden = false;
    modalClose.focus();
  }

  function closeModal() {
    modalBackdrop.hidden = true;
  }

  modalClose.addEventListener("click", closeModal);
  modalBackdrop.addEventListener("click", (e) => {
    if (e.target === modalBackdrop) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modalBackdrop.hidden) closeModal();
  });

  /* =========================================================
     RENDER: SCHEDULE BOARD
     ========================================================= */
  function buildHourSlots() {
    const slots = [];
    for (let h = SLOT_START_HOUR; h < SLOT_END_HOUR; h++) {
      slots.push({ startHour: h, endHour: h + 1 });
    }
    return slots;
  }
  const HOUR_SLOTS = buildHourSlots();

  function renderScheduleHead() {
    // Keep the first "Date" header, append one column per hour slot.
    scheduleHeadRow.innerHTML = "<th scope=\"col\">Date</th>";
    HOUR_SLOTS.forEach(slot => {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = formatHour(slot.startHour) + "\u2013" + formatHour(slot.endHour);
      scheduleHeadRow.appendChild(th);
    });
  }

  function renderScheduleBody() {
    const all = loadReservations();

    // Collect every date that has at least one reservation, plus the date
    // currently selected in the form (so a user previews before booking).
    const dateSet = new Set(all.map(r => r.date));
    if (dateInput.value) dateSet.add(dateInput.value);
    const dates = Array.from(dateSet).sort();

    scheduleBody.innerHTML = "";

    if (dates.length === 0) {
      scheduleEmpty.hidden = false;
      return;
    }
    scheduleEmpty.hidden = true;

    dates.forEach(date => {
      const tr = document.createElement("tr");

      const dateCell = document.createElement("td");
      dateCell.textContent = formatDateLong(date);
      tr.appendChild(dateCell);

      HOUR_SLOTS.forEach(slot => {
        const slotStartMin = slot.startHour * 60;
        const slotEndMin   = slot.endHour * 60;

        const clashing = all.filter(r =>
          r.date === date &&
          rangesOverlap(slotStartMin, slotEndMin, toMinutes(r.startTime), toMinutes(r.endTime))
        );
        const used = clashing.length;

        const td = document.createElement("td");
        const span = document.createElement("span");
        span.className = "slot";

        if (used === 0) {
          span.classList.add("slot--free");
          span.textContent = "FREE";
        } else if (used >= TOTAL_PROJECTORS) {
          span.classList.add("slot--full");
          span.textContent = "FULL";
          const small = document.createElement("small");
          small.textContent = TOTAL_PROJECTORS + "/" + TOTAL_PROJECTORS;
          span.appendChild(small);
        } else {
          span.classList.add("slot--reserved");
          span.textContent = used + "/" + TOTAL_PROJECTORS;
          const small = document.createElement("small");
          small.textContent = "RESERVED";
          span.appendChild(small);
        }

        if (used > 0) {
          const names = clashing.map(r => r.name).join(", ");
          td.title = names;
        }

        td.appendChild(span);
        tr.appendChild(td);
      });

      scheduleBody.appendChild(tr);
    });
  }

  /* =========================================================
     RENDER: RESERVATIONS LIST
     ========================================================= */
  function renderReservationsList() {
    const all = loadReservations().slice().sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return toMinutes(a.startTime) - toMinutes(b.startTime);
    });

    reservationsBody.innerHTML = "";

    if (all.length === 0) {
      reservationsEmpty.hidden = false;
      return;
    }
    reservationsEmpty.hidden = true;

    all.forEach(r => {
      const tr = document.createElement("tr");

      const nameTd = document.createElement("td");
      nameTd.textContent = r.name;

      const dateTd = document.createElement("td");
      dateTd.textContent = formatDateLong(r.date);

      const timeTd = document.createElement("td");
      timeTd.textContent = formatTime(r.startTime) + " \u2013 " + formatTime(r.endTime);

      const projTd = document.createElement("td");
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = "#" + r.projectorNumber;
      projTd.appendChild(chip);

      const actionTd = document.createElement("td");
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "link-btn";
      cancelBtn.textContent = "Cancel";
      cancelBtn.addEventListener("click", () => cancelReservation(r.id));
      actionTd.appendChild(cancelBtn);

      tr.appendChild(nameTd);
      tr.appendChild(dateTd);
      tr.appendChild(timeTd);
      tr.appendChild(projTd);
      tr.appendChild(actionTd);

      reservationsBody.appendChild(tr);
    });
  }

  function cancelReservation(id) {
    const all = loadReservations();
    const next = all.filter(r => r.id !== id);
    saveReservations(next);
    renderAll();
  }

  function renderAll() {
    renderScheduleBody();
    renderReservationsList();
  }

  /* =========================================================
     FORM SUBMISSION
     ========================================================= */
  function handleSubmit(e) {
    e.preventDefault();

    const name  = nameInput.value.trim();
    const date  = dateInput.value;
    const start = startInput.value;
    const end   = endInput.value;

    if (!name) {
      openModal({
        ok: false,
        title: "Missing name",
        message: "Please enter the student's name before reserving a projector."
      });
      return;
    }

    if (!date || !start || !end) {
      openModal({
        ok: false,
        title: "Missing information",
        message: "Please fill in the date, start time, and end time."
      });
      return;
    }

    if (toMinutes(end) <= toMinutes(start)) {
      openModal({
        ok: false,
        title: "Invalid time range",
        message: "The end time must be later than the start time. Please correct the schedule."
      });
      return;
    }

    const result = checkAvailability(date, start, end, null);

    if (!result.ok) {
      openModal({
        ok: false,
        title: "No projectors available",
        message:
          "All " + TOTAL_PROJECTORS + " projectors are already reserved for " +
          formatDateLong(date) + " from " + formatTime(start) + " to " + formatTime(end) +
          ". Please choose a different time or date."
      });
      return;
    }

    const reservation = {
      id: (crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random(),
      name,
      date,
      startTime: start,
      endTime: end,
      projectorNumber: result.projectorNumber,
      createdAt: Date.now()
    };

    const all = loadReservations();
    all.push(reservation);
    saveReservations(all);

    openModal({
      ok: true,
      title: "Reservation confirmed",
      message:
        name + ", Projector #" + result.projectorNumber + " is booked for " +
        formatDateLong(date) + ", " + formatTime(start) + " \u2013 " + formatTime(end) + "."
    });

    // Reset just the name field; keep date/time so the user can see the
    // board update, but re-run the live check for the new state.
    nameInput.value = "";
    renderAll();
    updateLiveStatus();
    nameInput.focus();
  }

  /* =========================================================
     INIT
     ========================================================= */
  function init() {
    // Default the date picker to today and disallow past dates.
    const today = new Date();
    const iso = today.getFullYear() + "-" +
      String(today.getMonth() + 1).padStart(2, "0") + "-" +
      String(today.getDate()).padStart(2, "0");
    dateInput.min = iso;
    if (!dateInput.value) dateInput.value = iso;

    renderScheduleHead();
    renderAll();
    updateLiveStatus();

    form.addEventListener("submit", handleSubmit);
    dateInput.addEventListener("change", () => { updateLiveStatus(); renderScheduleBody(); });
    startInput.addEventListener("change", updateLiveStatus);
    endInput.addEventListener("change", updateLiveStatus);
    // Also react as the user types/scrubs a time input, not just on blur.
    startInput.addEventListener("input", updateLiveStatus);
    endInput.addEventListener("input", updateLiveStatus);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
