// ============================================================
// 1. CONNECT TO SUPABASE
// ============================================================
const SUPABASE_URL = "https://rgesjrpztpvlxhnfesny.supabase.co/";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJnZXNqcnB6dHB2bHhobmZlc255Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg1OTczNDUsImV4cCI6MjExNDE3MzM0NX0.b5aR9kUel7JMb6UjPkIHlZGjDNaPUWIAIJjuIbfZbdI";

// Create the Supabase client object we will use for login and database calls
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Keep track of the currently signed-in user, their profile, and admin logs
let currentUser = null;
let currentProfile = null;
let cachedAdminLogs = [];

// Active segment state (saved in localStorage so closing the app mid-shift doesn't lose work)
const ACTIVE_SEGMENT_KEY = "crew_active_segment";
const OFFLINE_QUEUE_KEY = "crew_offline_segments";

let activeSegment = JSON.parse(localStorage.getItem(ACTIVE_SEGMENT_KEY) || "null");
let offlineQueue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "[]");

// ============================================================
// 2. GRAB HTML ELEMENTS BY THEIR ID
// ============================================================
const loginSection = document.getElementById("loginSection");
const workerSection = document.getElementById("workerSection");
const adminSection = document.getElementById("adminSection");

const userGreeting = document.getElementById("userGreeting");
const logoutBtn = document.getElementById("logoutBtn");

const emailInput = document.getElementById("emailInput");
const passwordInput = document.getElementById("passwordInput");
const loginBtn = document.getElementById("loginBtn");
const loginError = document.getElementById("loginError");

const statusText = document.getElementById("statusText");
const syncStatus = document.getElementById("syncStatus");

// Wrapper containing dropdowns, comment box, and active shift action buttons
const activeShiftControls = document.getElementById("activeShiftControls");

const locationSelect = document.getElementById("locationSelect");
const taskSelect = document.getElementById("taskSelect");
const equipmentSelect = document.getElementById("equipmentSelect");
const noteInput = document.getElementById("noteInput");

const startShiftBtn = document.getElementById("startShiftBtn");
const UpdateStatusBtn = document.getElementById("UpdateStatusBtn");
const breakBtn = document.getElementById("breakBtn");
const travelBtn = document.getElementById("travelBtn");
const endShiftBtn = document.getElementById("endShiftBtn");

// Admin Dashboard Elements
const tabLogsBtn = document.getElementById("tabLogsBtn");
const tabListsBtn = document.getElementById("tabListsBtn");
const adminLogsPanel = document.getElementById("adminLogsPanel");
const adminListsPanel = document.getElementById("adminListsPanel");

const exportCsvBtn = document.getElementById("exportCsvBtn");
const crewLogsContainer = document.getElementById("crewLogsContainer");

const listCategorySelect = document.getElementById("listCategorySelect");
const newItemInput = document.getElementById("newItemInput");
const addItemBtn = document.getElementById("addItemBtn");
const manageListsContainer = document.getElementById("manageListsContainer");

// ============================================================
// 3. GPS CAPTURE WITH 6-SECOND DEAD-ZONE TIMEOUT
// ============================================================
function getCurrentGPS() {
  return new Promise(function (resolve) {
    if (!navigator.geolocation) {
      resolve({ lat: null, lng: null });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      function (position) {
        resolve({
          lat: position.coords.latitude,
          lng: position.coords.longitude
        });
      },
      function () {
        resolve({ lat: null, lng: null });
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 15000 }
    );
  });
}

// ============================================================
// 4. OFFLINE QUEUE & AUTOMATIC SYNC TO SUPABASE
// ============================================================
function saveState() {
  if (activeSegment) {
    localStorage.setItem(ACTIVE_SEGMENT_KEY, JSON.stringify(activeSegment));
  } else {
    localStorage.removeItem(ACTIVE_SEGMENT_KEY);
  }
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(offlineQueue));
  updateUI();
}

async function syncOfflineQueue() {
  if (offlineQueue.length === 0) {
    updateUI();
    return;
  }

  syncStatus.textContent = `Sync: Uploading ${offlineQueue.length} saved segment(s)...`;

  const remaining = [];
  for (let i = 0; i < offlineQueue.length; i++) {
    const seg = offlineQueue[i];
    const { error } = await supabaseClient.from("segments").insert([seg]);
    if (error) {
      console.warn("Sync paused (offline or error):", error.message);
      remaining.push(seg);
    }
  }

  offlineQueue = remaining;
  saveState();

  // Refresh Admin logs automatically if an Admin just logged a segment
  if (currentProfile && currentProfile.is_admin) {
    await loadAdminLogs();
  }
}

// ============================================================
// 5. SHIFT & SEGMENT ACTIONS (START, SWITCH, BREAK, TRAVEL, END)
// ============================================================
async function closeCurrentSegment(gps, closingNote) {
  if (!activeSegment) return;

  const finishedSegment = {
    ...activeSegment,
    end_time: new Date().toISOString(),
    end_lat: gps.lat,
    end_lng: gps.lng,
    closing_note: closingNote || null
  };

  offlineQueue.push(finishedSegment);
  activeSegment = null;
}

async function startNewSegment(segmentType, shiftId, gps) {
  activeSegment = {
    shift_id: shiftId,
    user_id: currentUser.id,
    segment_type: segmentType,
    location_id: locationSelect.value || null,
    task_id: taskSelect.value || null,
    equipment_id: equipmentSelect.value || null,
    start_time: new Date().toISOString(),
    start_lat: gps.lat,
    start_lng: gps.lng
  };
}

async function handleStartShift() {
  if (activeSegment) {
    alert("You already have an active shift running.");
    return;
  }

  // Site and task are optional when starting a shift; values default to null
  statusText.textContent = "Capturing GPS...";
  const gps = await getCurrentGPS();
  const newShiftId = crypto.randomUUID();

  await startNewSegment("WORK", newShiftId, gps);
  saveState();
}

async function handleUpdateStatus() {
  if (!activeSegment) {
    alert("Start your shift first.");
    return;
  }
  if (!locationSelect.value || !taskSelect.value) {
    alert("Please select the new Work Location and Task.");
    return;
  }

  statusText.textContent = "Switching task/location...";
  const gps = await getCurrentGPS();
  const shiftId = activeSegment.shift_id;
  const note = noteInput.value.trim();

  await closeCurrentSegment(gps, note);
  noteInput.value = "";
  await startNewSegment("WORK", shiftId, gps);
  saveState();
  await syncOfflineQueue();
}

async function handleBreak() {
  if (!activeSegment) {
    alert("Start your shift first.");
    return;
  }

  statusText.textContent = "Updating status...";
  const gps = await getCurrentGPS();
  const shiftId = activeSegment.shift_id;
  const note = noteInput.value.trim();
  const nextType = activeSegment.segment_type === "BREAK" ? "WORK" : "BREAK";

  await closeCurrentSegment(gps, note);
  noteInput.value = "";
  await startNewSegment(nextType, shiftId, gps);
  saveState();
  await syncOfflineQueue();
}

async function handleTravel() {
  if (!activeSegment) {
    alert("Start your shift first.");
    return;
  }

  statusText.textContent = "Updating status...";
  const gps = await getCurrentGPS();
  const shiftId = activeSegment.shift_id;
  const note = noteInput.value.trim();
  const nextType = activeSegment.segment_type === "TRAVEL" ? "WORK" : "TRAVEL";

  await closeCurrentSegment(gps, note);
  noteInput.value = "";
  await startNewSegment(nextType, shiftId, gps);
  saveState();
  await syncOfflineQueue();
}

async function handleEndShift() {
  if (!activeSegment) {
    alert("No active shift to end.");
    return;
  }

  statusText.textContent = "Ending shift & syncing...";
  const gps = await getCurrentGPS();
  const note = noteInput.value.trim();

  await closeCurrentSegment(gps, note);
  noteInput.value = "";
  saveState();
  await syncOfflineQueue();
}

// ============================================================
// 6. UPDATE SCREEN LABELS, VISIBILITY & BUTTON STATES
// ============================================================
function updateUI() {
  if (!activeSegment) {
    // OFF SHIFT: Show only Start Shift button; hide all dropdowns & other buttons
    statusText.textContent = "Status: Off Shift";
    startShiftBtn.hidden = false;
    startShiftBtn.disabled = false;

    if (activeShiftControls) {
      activeShiftControls.hidden = true;
    }

    updateStatusBtn.disabled = true;
    breakBtn.disabled = true;
    travelBtn.disabled = true;
    endShiftBtn.disabled = true;
    breakBtn.textContent = "Start Break";
    travelBtn.textContent = "Start Travel";
  } else {
    // ON SHIFT: Hide Start Shift button; show dropdowns & shift action buttons
    const startClock = new Date(activeSegment.start_time).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit"
    });
    statusText.textContent = `Status: ${activeSegment.segment_type} (since ${startClock})`;

    startShiftBtn.hidden = true;
    startShiftBtn.disabled = true;

    if (activeShiftControls) {
      activeShiftControls.hidden = false;
    }

    updateStatusBtn.disabled = false;
    breakBtn.disabled = false;
    travelBtn.disabled = false;
    endShiftBtn.disabled = false;

      breakBtn.textContent = activeSegment.segment_type === "BREAK" ? "End Break (Resume Work)" : "Start Break";
    travelBtn.textContent = activeSegment.segment_type === "TRAVEL" ? "End Travel (Resume Work)" : "Start Travel";
  }

  if (offlineQueue.length > 0) {
    syncStatus.textContent = `Sync: ${offlineQueue.length} segment(s) saved offline (will auto-sync)`;
  } else {
    syncStatus.textContent = "Sync: All saved";
  }
}

// ============================================================
// 7. ADMIN DASHBOARD: CREW LOGS, CSV EXPORT & LIST MANAGEMENT
// ============================================================
function switchAdminTab(tabName) {
  if (tabName === "logs") {
    adminLogsPanel.hidden = false;
    adminListsPanel.hidden = true;
    loadAdminLogs();
  } else {
    adminLogsPanel.hidden = true;
    adminListsPanel.hidden = false;
    loadAdminLists();
  }
}

async function loadAdminLogs() {
  crewLogsContainer.innerHTML = "<p>Loading crew logs...</p>";

  // Fetch segments alongside lookup tables so we can match IDs to readable names
  const [segRes, profRes, locRes, taskRes, eqRes] = await Promise.all([
    supabaseClient.from("segments").select("*").order("start_time", { ascending: false }).limit(200),
    supabaseClient.from("profiles").select("id, full_name, email"),
    supabaseClient.from("locations").select("id, name"),
    supabaseClient.from("tasks").select("id, name"),
    supabaseClient.from("equipment").select("id, name")
  ]);

  if (segRes.error) {
    crewLogsContainer.innerHTML = `<p>Error loading logs: ${segRes.error.message}</p>`;
    return;
  }

  // Build quick ID -> Name lookup maps
  const userMap = Object.fromEntries((profRes.data || []).map((p) => [p.id, p.full_name || p.email]));
  const locMap = Object.fromEntries((locRes.data || []).map((l) => [l.id, l.name]));
  const taskMap = Object.fromEntries((taskRes.data || []).map((t) => [t.id, t.name]));
  const eqMap = Object.fromEntries((eqRes.data || []).map((e) => [e.id, e.name]));

  const rows = segRes.data || [];
  if (rows.length === 0) {
    cachedAdminLogs = [];
    crewLogsContainer.innerHTML = "<p>No shift segments logged yet.</p>";
    return;
  }

  crewLogsContainer.innerHTML = "";
  cachedAdminLogs = rows.map(function (seg) {
    const startObj = new Date(seg.start_time);
    const endObj = seg.end_time ? new Date(seg.end_time) : null;
    const durationMins = endObj ? Math.round((endObj - startObj) / 60000) : 0;

    const formatted = {
      worker: userMap[seg.user_id] || seg.user_id,
      type: seg.segment_type,
      location: locMap[seg.location_id] || "-",
      task: taskMap[seg.task_id] || "-",
      equipment: eqMap[seg.equipment_id] || "-",
      start: startObj.toLocaleString(),
      end: endObj ? endObj.toLocaleString() : "In progress",
      minutes: durationMins,
      startGPS: seg.start_lat ? `${seg.start_lat.toFixed(5)}, ${seg.start_lng.toFixed(5)}` : "No GPS",
      endGPS: seg.end_lat ? `${seg.end_lat.toFixed(5)}, ${seg.end_lng.toFixed(5)}` : "No GPS",
      note: seg.closing_note || ""
    };

    // Create visual card for Admin view
    const card = document.createElement("div");
    card.className = "log-card";
    card.innerHTML = `
      <strong>${formatted.worker}</strong> — <span>${formatted.type}</span> (${formatted.minutes} min)<br>
      <b>Site:</b> ${formatted.location} | <b>Task:</b> ${formatted.task} | <b>Equip:</b> ${formatted.equipment}<br>
      <b>Time:</b> ${formatted.start} → ${formatted.end}<br>
      <b>GPS:</b> ${formatted.startGPS} → ${formatted.endGPS}
      ${formatted.note ? `<br><b>Note:</b> ${formatted.note}` : ""}
    `;
    crewLogsContainer.appendChild(card);

    return formatted;
  });
}

function handleExportCSV() {
  if (cachedAdminLogs.length === 0) {
    alert("No logs available to export.");
    return;
  }

  const headers = [
    "Worker",
    "Segment Type",
    "Location",
    "Task",
    "Equipment",
    "Start Time",
    "End Time",
    "Duration (Mins)",
    "Start GPS",
    "End GPS",
    "Closing Note"
  ];

  const escapeCSV = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;

  const csvLines = [headers.join(",")];
  cachedAdminLogs.forEach(function (row) {
    csvLines.push(
      [
        row.worker,
        row.type,
        row.location,
        row.task,
        row.equipment,
        row.start,
        row.end,
        row.minutes,
        row.startGPS,
        row.endGPS,
        row.note
      ]
        .map(escapeCSV)
        .join(",")
    );
  });

  const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const today = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `crew-shift-logs-${today}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

async function loadAdminLists() {
  const tableName = listCategorySelect.value;
  manageListsContainer.innerHTML = "<p>Loading items...</p>";

  const { data, error } = await supabaseClient
    .from(tableName)
    .select("*")
    .order("name", { ascending: true });

  if (error) {
    manageListsContainer.innerHTML = `<p>Error: ${error.message}</p>`;
    return;
  }

  manageListsContainer.innerHTML = "";
  (data || []).forEach(function (item) {
    const row = document.createElement("div");
    row.className = "list-item-row";

    const label = document.createElement("span");
    label.textContent = `${item.name} (${item.is_active ? "Active" : "Inactive"})`;

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.textContent = item.is_active ? "Disable" : "Enable";
    toggleBtn.style.backgroundColor = item.is_active ? "#6b7280" : "#16a34a";
    toggleBtn.addEventListener("click", async function () {
      await supabaseClient
        .from(tableName)
        .update({ is_active: !item.is_active })
        .eq("id", item.id);
      await loadAdminLists();
      await refreshAllWorkerDropdowns();
    });

    row.appendChild(label);
    row.appendChild(toggleBtn);
    manageListsContainer.appendChild(row);
  });
}

async function handleAddListItem() {
  const tableName = listCategorySelect.value;
  const itemName = newItemInput.value.trim();

  if (!itemName) {
    alert("Please type a name first.");
    return;
  }

  const { error } = await supabaseClient
    .from(tableName)
    .insert([{ name: itemName, is_active: true }]);

  if (error) {
    alert("Could not add item: " + error.message);
    return;
  }

  newItemInput.value = "";
  await loadAdminLists();
  await refreshAllWorkerDropdowns();
}

// ============================================================
// 8. AUTHENTICATION, PROFILE & DROPDOWNS
// ============================================================
async function handleLogin() {
  loginError.textContent = "";
  const email = emailInput.value.trim();
  const password = passwordInput.value;

  if (!email || !password) {
    loginError.textContent = "Please enter both email and password.";
    return;
  }

  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if (error) {
    loginError.textContent = error.message;
    return;
  }

  passwordInput.value = "";
  await loadUserWorkspace(data.user);
}

async function handleLogout() {
  await supabaseClient.auth.signOut();
  currentUser = null;
  currentProfile = null;
  userGreeting.textContent = "Not signed in";
  logoutBtn.hidden = true;
  workerSection.hidden = true;
  adminSection.hidden = true;
  loginSection.hidden = false;
}

async function refreshAllWorkerDropdowns() {
  await populateDropdown("locations", locationSelect, "-- Select Location --");
  await populateDropdown("tasks", taskSelect, "-- Select Task --");
  await populateDropdown("equipment", equipmentSelect, "-- Select Equipment --");
}

async function loadUserWorkspace(user) {
  currentUser = user;
  const { data: profile, error } = await supabaseClient
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (error) {
    loginError.textContent = "Could not load profile: " + error.message;
    return;
  }

  currentProfile = profile;
  userGreeting.textContent = "Signed in: " + (profile.full_name || profile.email);
  logoutBtn.hidden = false;
  loginSection.hidden = true;
  workerSection.hidden = false;
  adminSection.hidden = !profile.is_admin;

  await refreshAllWorkerDropdowns();
  updateUI();
  await syncOfflineQueue();

  if (profile.is_admin) {
    await loadAdminLogs();
  }
}

async function populateDropdown(tableName, selectElement, placeholderText) {
  const { data, error } = await supabaseClient
    .from(tableName)
    .select("id, name")
    .eq("is_active", true)
    .order("name", { ascending: true });

  if (error) {
    console.error("Error loading " + tableName + ":", error.message);
    return;
  }

  selectElement.innerHTML = `<option value="">${placeholderText}</option>`;
  data.forEach(function (item) {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.name;
    selectElement.appendChild(option);
  });
}

// ============================================================
// 9. EVENT LISTENERS & AUTO-SYNC WHEN SIGNAL RETURNS
// ============================================================
loginBtn.addEventListener("click", handleLogin);
logoutBtn.addEventListener("click", handleLogout);

startShiftBtn.addEventListener("click", handleStartShift);
updateStatusBtn.addEventListener("click", handleUpdateStatus);
breakBtn.addEventListener("click", handleBreak);
travelBtn.addEventListener("click", handleTravel);
endShiftBtn.addEventListener("click", handleEndShift);

// Admin tab & button listeners
tabLogsBtn.addEventListener("click", () => switchAdminTab("logs"));
tabListsBtn.addEventListener("click", () => switchAdminTab("lists"));
exportCsvBtn.addEventListener("click", handleExportCSV);
listCategorySelect.addEventListener("change", loadAdminLists);
addItemBtn.addEventListener("click", handleAddListItem);

window.addEventListener("online", syncOfflineQueue);

async function initApp() {
  const { data } = await supabaseClient.auth.getSession();
  if (data.session && data.session.user) {
    await loadUserWorkspace(data.session.user);
  }
}

initApp();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(function (err) {
    console.warn("Service worker registration skipped:", err);
  });
}
