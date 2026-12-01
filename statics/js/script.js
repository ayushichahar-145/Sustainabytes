document.addEventListener("DOMContentLoaded", () => {
    const categories = [
        "Yellow (Infectious)",
        "Red (Recyclable Contaminated)",
        "Blue (Glassware)",
        "White (Sharps)",
    ];
    const storageKey = "sustainabytes.requests.v1";
    const categoryColors = ["yellow", "red", "blue", "white"];
    const form = document.getElementById("request-form");
    const editDialog = document.getElementById("edit-dialog");
    const editForm = document.getElementById("edit-form");
    const rowsContainer = document.getElementById("queue-rows");
    const searchInput = document.getElementById("queue-search");
    const statusFilter = document.getElementById("queue-filter");
    const dateFilter = document.getElementById("date-filter");
    const refreshButton = document.getElementById("refresh-queue");
    const exportButton = document.getElementById("export-queue");
    const printButton = document.getElementById("print-dashboard");
    const locationInput = document.getElementById("pickup-location");
    const scheduleInput = document.getElementById("pickup-schedule");
    const editLocationInput = document.getElementById("edit-location");
    const editScheduleInput = document.getElementById("edit-schedule");
    const editLatitudeInput = document.getElementById("edit-latitude");
    const editLongitudeInput = document.getElementById("edit-longitude");
    const latitudeInput = document.getElementById("pickup-latitude");
    const longitudeInput = document.getElementById("pickup-longitude");
    const locateButton = document.getElementById("locate-button");
    const locationFeedback = document.getElementById("location-feedback");
    const requestsById = new Map();
    let requests = [];
    let serverAvailable = false;
    let editingRequestId = null;
    let editingOriginalSchedule = "";

    const elements = {
        pending: document.getElementById("pending-count"),
        completed: document.getElementById("completed-count"),
        weight: document.getElementById("total-weight"),
        facilities: document.getElementById("facility-count"),
        navCount: document.getElementById("nav-count"),
        queueTotal: document.getElementById("queue-total"),
        totalCount: document.getElementById("total-count"),
        visibleCount: document.getElementById("visible-count"),
        categoryList: document.getElementById("category-list"),
        locationCount: document.getElementById("location-count"),
        locationTotal: document.getElementById("location-total"),
        noResults: null,
        storageMode: document.getElementById("storage-mode"),
        connectionLabel: document.getElementById("connection-label"),
        currentDateTime: document.getElementById("current-datetime"),
        errorNotice: document.getElementById("error-notice"),
        errorMessage: document.getElementById("error-message"),
        editError: document.getElementById("edit-error"),
        editErrorMessage: document.getElementById("edit-error-message"),
        successNotice: document.getElementById("success-notice"),
        successMessage: document.getElementById("success-message"),
    };

    function showError(message) {
        elements.successNotice.hidden = true;
        elements.errorMessage.textContent = message;
        elements.errorNotice.hidden = false;
    }

    function showEditError(message) {
        elements.editErrorMessage.textContent = message;
        elements.editError.hidden = false;
    }

    function showSuccess(message) {
        elements.errorNotice.hidden = true;
        elements.successMessage.textContent = message;
        elements.successNotice.hidden = false;
    }

    function storeLocally() {
        try {
            localStorage.setItem(storageKey, JSON.stringify(requests));
            return true;
        } catch (error) {
            showError("Your browser could not save this request. Check available storage and try again.");
            return false;
        }
    }

    function setStorageMode() {
        elements.storageMode.textContent = serverAvailable
            ? "Synced to your workspace"
            : "Saved in this browser";
        document.querySelector(".live-status").classList.toggle("offline", !serverAvailable);
        elements.connectionLabel.textContent = serverAvailable
            ? "All systems operational"
            : "Browser-only mode";
    }

    function toLocalDateTimeValue(date) {
        return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
            .toISOString()
            .slice(0, 16);
    }

    function readRequestPayload(sourceForm) {
        const data = new FormData(sourceForm);
        return {
            facility_name: String(data.get("facility_name") || "").trim(),
            waste_category: String(data.get("waste_category") || ""),
            weight: Number(data.get("weight")),
            location: String(data.get("location") || "").trim(),
            scheduled_at: String(data.get("scheduled_at") || ""),
            latitude: String(data.get("latitude") || ""),
            longitude: String(data.get("longitude") || ""),
        };
    }

    function validateRequestPayload(payload, previousSchedule, reportError) {
        if (!payload.facility_name || payload.facility_name.length > 120) {
            reportError("Enter a facility name between 1 and 120 characters.");
            return false;
        }
        if (!categories.includes(payload.waste_category)) {
            reportError("Choose a valid waste category.");
            return false;
        }
        if (!Number.isFinite(payload.weight) || payload.weight <= 0) {
            reportError("Weight must be greater than zero.");
            return false;
        }
        if (!payload.location || payload.location.length > 240) {
            reportError("Enter a pickup address or use the location button.");
            return false;
        }
        const scheduleTime = new Date(payload.scheduled_at).getTime();
        if (
            !payload.scheduled_at
            || !Number.isFinite(scheduleTime)
            || (scheduleTime < Date.now() && payload.scheduled_at !== previousSchedule)
        ) {
            reportError("Choose a pickup date and time that is not in the past.");
            return false;
        }
        return true;
    }

    function setDefaultSchedule() {
        const now = new Date();
        const nextHour = new Date(now.getTime() + 60 * 60 * 1000);
        nextHour.setSeconds(0, 0);
        scheduleInput.min = toLocalDateTimeValue(now);
        scheduleInput.value = toLocalDateTimeValue(nextHour);
    }

    function updateClock() {
        const now = new Date();
        elements.currentDateTime.dateTime = now.toISOString();
        elements.currentDateTime.textContent = new Intl.DateTimeFormat(undefined, {
            weekday: "short",
            month: "short",
            day: "numeric",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit",
        }).format(now);
    }

    function makeCell(className, text) {
        const cell = document.createElement("td");
        if (className) cell.className = className;
        cell.textContent = text;
        return cell;
    }

    function makeEmptyRow(title, description, className) {
        const row = document.createElement("tr");
        row.className = className;
        const cell = document.createElement("td");
        cell.colSpan = 8;
        const icon = document.createElement("span");
        icon.className = "empty-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = "✓";
        const heading = document.createElement("strong");
        heading.textContent = title;
        const detail = document.createElement("span");
        detail.textContent = description;
        cell.append(icon, heading, detail);
        row.append(cell);
        return row;
    }

    function getWeight(item) {
        const weight = Number(item.Weight_kg);
        return Number.isFinite(weight) && weight > 0 ? weight : 0;
    }

    function timestampValue(item) {
        const timestamp = new Date(String(item.Timestamp || "").replace(" ", "T")).getTime();
        return Number.isFinite(timestamp) ? timestamp : 0;
    }

    function formatDateTime(value) {
        const date = new Date(String(value || "").replace(" ", "T"));
        return Number.isFinite(date.getTime())
            ? new Intl.DateTimeFormat(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
                hour: "numeric",
                minute: "2-digit",
            }).format(date)
            : "Not recorded";
    }

    function renderQueue() {
        rowsContainer.replaceChildren();
        requestsById.clear();
        requests.sort((first, second) => timestampValue(second) - timestampValue(first));
        if (requests.length === 0) {
            rowsContainer.append(makeEmptyRow(
                "Your queue is clear.",
                "New pickup requests will show up here.",
                "empty-row",
            ));
        } else {
            requests.forEach((item) => {
                requestsById.set(item.Request_ID, item);
                const row = document.createElement("tr");
                const isPending = item.Status === "Pending Pickup";
                row.className = "queue-row";
                row.dataset.status = isPending ? "pending" : "completed";
                row.dataset.requestId = item.Request_ID;
                row.dataset.timestamp = String(item.Timestamp || "").replace(" ", "T");
                row.dataset.scheduled = String(item.Scheduled_At || item.Timestamp || "").replace(" ", "T");
                row.dataset.search = [
                    item.Request_ID,
                    item.Facility_Name,
                    item.Location,
                    item.Waste_Category,
                    item.Status,
                    item.Timestamp,
                    item.Scheduled_At,
                    item.Collected_At,
                ].join(" ").toLocaleLowerCase();

                const id = makeCell("", item.Request_ID);
                id.firstChild.className = "request-id";
                const facility = makeCell("", item.Facility_Name);
                facility.firstChild.className = "facility-name";

                const locationCell = document.createElement("td");
                locationCell.className = "location-cell";
                const locationName = document.createElement("span");
                locationName.className = "location-text";
                locationName.textContent = item.Location || "Not provided";
                locationCell.append(locationName);
                if (item.Location) {
                    const mapLink = document.createElement("a");
                    mapLink.className = "map-link";
                    mapLink.href = getMapUrl(item);
                    mapLink.target = "_blank";
                    mapLink.rel = "noopener noreferrer";
                    mapLink.textContent = "Map";
                    mapLink.setAttribute(
                        "aria-label",
                        "Open pickup location for " + item.Facility_Name + " in OpenStreetMap",
                    );
                    locationCell.append(mapLink);
                }

                const categoryCell = document.createElement("td");
                const categoryTag = document.createElement("span");
                const categoryIndex = categories.indexOf(item.Waste_Category);
                const categoryName = item.Waste_Category || "Uncategorized";
                categoryTag.className = "waste-tag tag-" + (categoryColors[categoryIndex] || "white");
                categoryTag.textContent = categoryName;
                categoryCell.append(categoryTag);

                const weightCell = document.createElement("td");
                const weight = document.createElement("span");
                weight.className = "weight-value";
                weight.textContent = String(item.Weight_kg);
                const unit = document.createElement("small");
                unit.textContent = "kg";
                weight.append(" ", unit);
                weightCell.append(weight);

                const statusCell = document.createElement("td");
                const badge = document.createElement("span");
                badge.className = "status-badge " + (isPending ? "status-pending" : "status-completed");
                const indicator = document.createElement("i");
                indicator.setAttribute("aria-hidden", "true");
                badge.append(indicator, document.createTextNode(isPending ? " Awaiting pickup" : " Collected"));
                statusCell.append(badge);

                const dateCell = document.createElement("td");
                dateCell.className = "schedule-cell";
                const scheduled = document.createElement("time");
                scheduled.className = "schedule-primary";
                scheduled.textContent = item.Scheduled_At
                    ? formatDateTime(item.Scheduled_At)
                    : "Schedule not recorded";
                if (item.Scheduled_At) scheduled.dateTime = item.Scheduled_At;
                dateCell.append(scheduled);
                const logged = document.createElement("span");
                logged.className = "schedule-secondary";
                logged.textContent = "Logged " + formatDateTime(item.Timestamp);
                dateCell.append(logged);
                if (item.Collected_At) {
                    const collected = document.createElement("span");
                    collected.className = "schedule-secondary";
                    collected.textContent = "Collected " + formatDateTime(item.Collected_At);
                    dateCell.append(collected);
                }

                const actionCell = document.createElement("td");
                actionCell.className = "action-cell";
                const actions = document.createElement("div");
                actions.className = "action-buttons";

                const edit = document.createElement("button");
                edit.className = "row-action-button edit-button";
                edit.type = "button";
                edit.dataset.requestId = item.Request_ID;
                edit.dataset.action = "edit";
                edit.setAttribute("aria-label", "Edit " + item.Request_ID);
                edit.textContent = "Edit";

                const action = document.createElement("button");
                action.className = "collect-button" + (isPending ? "" : " reopen-button");
                action.type = "button";
                action.dataset.requestId = item.Request_ID;
                action.dataset.action = isPending ? "collect" : "reopen";
                action.setAttribute(
                    "aria-label",
                    (isPending ? "Mark " : "Reopen ") + item.Request_ID + (isPending ? " collected" : " pickup"),
                );
                action.textContent = isPending ? "Complete" : "Reopen";
                const remove = document.createElement("button");
                remove.className = "row-action-button delete-button";
                remove.type = "button";
                remove.dataset.requestId = item.Request_ID;
                remove.dataset.action = "delete";
                remove.setAttribute("aria-label", "Delete " + item.Request_ID);
                remove.textContent = "Delete";

                actions.append(edit, action, remove);
                actionCell.append(actions);

                row.append(id, facility, locationCell, categoryCell, weightCell, statusCell, dateCell, actionCell);
                rowsContainer.append(row);
            });
        }

        elements.queueTotal.textContent = String(requests.length);
        elements.totalCount.textContent = String(requests.length);
        filterQueue();
        renderStats();
    }

    function renderStats() {
        const pending = requests.filter((item) => item.Status === "Pending Pickup").length;
        const completed = requests.filter((item) => item.Status === "Collected & Segregated").length;
        const totalWeight = requests.reduce((sum, item) => sum + getWeight(item), 0);
        const facilities = new Set(
            requests.map((item) => (item.Facility_Name || "").trim().toLocaleLowerCase()).filter(Boolean),
        );
        elements.pending.textContent = String(pending);
        elements.completed.textContent = String(completed);
        elements.weight.textContent = totalWeight.toFixed(1);
        elements.facilities.textContent = String(facilities.size);
        elements.navCount.textContent = String(pending);
        elements.locationCount.textContent = String(
            requests.filter((item) => (item.Location || "").trim()).length,
        );
        elements.locationTotal.textContent = String(requests.length);

        elements.categoryList.replaceChildren();
        categories.forEach((category, index) => {
            const categoryWeight = requests
                .filter((item) => item.Waste_Category === category)
                .reduce((sum, item) => sum + getWeight(item), 0);
            const item = document.createElement("div");
            item.className = "category-item";
            const meta = document.createElement("div");
            meta.className = "category-meta";
            const name = document.createElement("span");
            name.className = "category-name";
            const dot = document.createElement("i");
            dot.className = "category-dot dot-" + (index + 1);
            dot.setAttribute("aria-hidden", "true");
            name.append(dot, document.createTextNode(category.split(" (")[0]));
            const weight = document.createElement("span");
            weight.className = "category-weight";
            weight.append(document.createTextNode(categoryWeight.toFixed(1) + " "));
            const unit = document.createElement("small");
            unit.textContent = "kg";
            weight.append(unit);
            meta.append(name, weight);
            const track = document.createElement("div");
            track.className = "progress-track";
            track.setAttribute("role", "progressbar");
            track.setAttribute("aria-label", category + " share of total waste");
            track.setAttribute("aria-valuemin", "0");
            track.setAttribute("aria-valuemax", "100");
            const share = totalWeight ? Math.round((categoryWeight / totalWeight) * 100) : 0;
            track.setAttribute("aria-valuenow", String(share));
            const fill = document.createElement("span");
            fill.className = "progress-fill fill-" + (index + 1);
            fill.style.width = share + "%";
            track.append(fill);
            item.append(meta, track);
            elements.categoryList.append(item);
        });
    }

    function filterQueue() {
        const query = searchInput.value.trim().toLocaleLowerCase();
        const status = statusFilter.value;
        const dateRange = dateFilter.value;
        const rows = Array.from(rowsContainer.querySelectorAll(".queue-row"));
        let visible = 0;
        rows.forEach((row) => {
            const matchesSearch = row.dataset.search.includes(query);
            const matchesStatus = status === "all" || row.dataset.status === status;
            const timestamp = new Date(row.dataset.scheduled).getTime();
            const rowDate = Number.isFinite(timestamp) ? new Date(timestamp) : null;
            const today = new Date();
            const matchesDate = dateRange === "all"
                || (dateRange === "today" && rowDate
                    && rowDate.getFullYear() === today.getFullYear()
                    && rowDate.getMonth() === today.getMonth()
                    && rowDate.getDate() === today.getDate())
                || (dateRange !== "today" && dateRange !== "all" && rowDate
                    && rowDate >= new Date(today.getFullYear(), today.getMonth(), today.getDate())
                    && rowDate < new Date(today.getFullYear(), today.getMonth(), today.getDate() + Number(dateRange)));
            row.hidden = !(matchesSearch && matchesStatus && matchesDate);
            if (!row.hidden) visible += 1;
        });
        elements.visibleCount.textContent = String(visible);
        if (rows.length === 0) {
            elements.noResults = null;
            return;
        }
        let noResults = rowsContainer.querySelector(".no-results");
        if (!noResults) {
            noResults = document.createElement("tr");
            noResults.className = "no-results";
            const cell = document.createElement("td");
            cell.colSpan = 8;
            cell.textContent = "No requests match your search.";
            noResults.append(cell);
            rowsContainer.append(noResults);
        }
        noResults.hidden = visible > 0;
    }

    function readLocalRequests() {
        try {
            const saved = localStorage.getItem(storageKey);
            const parsed = saved ? JSON.parse(saved) : [];
            if (!Array.isArray(parsed)) throw new Error("Saved requests are not a list.");
            return parsed;
        } catch (error) {
            showError("Could not read saved requests from this browser. Clear this site's saved data and reload.");
            return [];
        }
    }

    async function refreshQueue() {
        refreshButton.disabled = true;
        refreshButton.setAttribute("aria-busy", "true");
        try {
            if (serverAvailable) {
                const response = await fetch("/api/requests", {
                    headers: { Accept: "application/json" },
                });
                const data = await readApiResponse(response);
                if (!Array.isArray(data)) throw new Error("The server returned an invalid request list.");
                requests = data;
                storeLocally();
            } else {
                requests = readLocalRequests();
            }
            setStorageMode();
            renderQueue();
            showSuccess(serverAvailable
                ? "Dispatch queue refreshed."
                : "Browser-saved requests refreshed.");
        } catch (error) {
            if (error instanceof TypeError) {
                serverAvailable = false;
                setStorageMode();
            }
            showError("Could not refresh the dispatch queue: " + error.message);
        } finally {
            refreshButton.disabled = false;
            refreshButton.removeAttribute("aria-busy");
        }
    }

    function getMapUrl(item) {
        const latitude = Number(item.Latitude);
        const longitude = Number(item.Longitude);
        if (
            item.Latitude
            && item.Longitude
            && Number.isFinite(latitude)
            && Number.isFinite(longitude)
            && Math.abs(latitude) <= 90
            && Math.abs(longitude) <= 180
        ) {
            return "https://www.openstreetmap.org/?mlat=" + latitude
                + "&mlon=" + longitude + "#map=16/" + latitude + "/" + longitude;
        }
        return "https://www.openstreetmap.org/search?query=" + encodeURIComponent(item.Location || "");
    }

    function exportVisibleRequests() {
        const visibleRequests = Array.from(rowsContainer.querySelectorAll(".queue-row"))
            .filter((row) => !row.hidden)
            .map((row) => requestsById.get(row.dataset.requestId))
            .filter(Boolean);
        if (visibleRequests.length === 0) {
            showError("There are no visible requests to export. Adjust the filters and try again.");
            return;
        }
        const columns = [
            ["Request ID", "Request_ID"],
            ["Facility", "Facility_Name"],
            ["Pickup location", "Location"],
            ["Latitude", "Latitude"],
            ["Longitude", "Longitude"],
            ["Waste category", "Waste_Category"],
            ["Weight (kg)", "Weight_kg"],
            ["Status", "Status"],
            ["Scheduled pickup", "Scheduled_At"],
            ["Logged at", "Timestamp"],
            ["Collected at", "Collected_At"],
            ["Last updated", "Updated_At"],
        ];
        const quote = (value) => '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"';
        const csv = [
            columns.map((column) => quote(column[0])).join(","),
            ...visibleRequests.map((item) => columns.map((column) => quote(item[column[1]])).join(",")),
        ].join("\r\n");
        const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
        const downloadUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = downloadUrl;
        link.download = "sustainabytes-requests-" + toLocalDateTimeValue(new Date()).slice(0, 10) + ".csv";
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
        showSuccess("Exported " + visibleRequests.length + " visible request"
            + (visibleRequests.length === 1 ? "" : "s") + " to CSV.");
    }

    async function readApiResponse(response) {
        let payload;
        try {
            payload = await response.json();
        } catch (error) {
            throw new Error("The server returned an invalid response.");
        }
        if (!response.ok) {
            throw new Error(payload.error || "The server could not complete the request.");
        }
        return payload;
    }

    async function initialize() {
        try {
            const response = await fetch("/api/requests", { headers: { Accept: "application/json" } });
            const data = await readApiResponse(response);
            if (!Array.isArray(data)) throw new Error("The server returned an invalid request list.");
            requests = data;
            serverAvailable = true;
            storeLocally();
        } catch (error) {
            requests = readLocalRequests();
            serverAvailable = false;
            if (location.protocol !== "file:") {
                showError("The server is unavailable; this page is using browser storage instead. Start the server to sync requests.");
            }
        }
        setStorageMode();
        renderQueue();
    }

    function createLocalRequest(payload) {
        const id = globalThis.crypto && typeof globalThis.crypto.randomUUID === "function"
            ? globalThis.crypto.randomUUID()
            : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
        const now = toLocalDateTimeValue(new Date());
        const timestamp = now.replace("T", " ");
        return {
            Request_ID: "REQ-" + id.replace(/-/g, "").slice(0, 12).toUpperCase(),
            Facility_Name: payload.facility_name,
            Waste_Category: payload.waste_category,
            Weight_kg: String(payload.weight),
            Status: "Pending Pickup",
            Timestamp: timestamp,
            Location: payload.location,
            Latitude: payload.latitude,
            Longitude: payload.longitude,
            Scheduled_At: payload.scheduled_at,
            Collected_At: "",
            Updated_At: now,
        };
    }

    async function submitRequest(payload) {
        if (serverAvailable) {
            try {
                const response = await fetch("/api/requests", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Accept: "application/json" },
                    body: JSON.stringify(payload),
                });
                return await readApiResponse(response);
            } catch (error) {
                if (error instanceof TypeError) {
                    serverAvailable = false;
                    showError("The server connection was lost. This request is being saved in this browser only.");
                } else {
                    throw error;
                }
            }
        }
        return createLocalRequest(payload);
    }

    async function saveRequest(requestId, payload) {
        const current = requestsById.get(requestId);
        if (!current) throw new Error("Pickup request not found.");
        if (serverAvailable) {
            try {
                const response = await fetch(
                    "/api/requests/" + encodeURIComponent(requestId),
                    {
                        method: "PUT",
                        headers: {
                            "Content-Type": "application/json",
                            Accept: "application/json",
                        },
                        body: JSON.stringify(payload),
                    },
                );
                return await readApiResponse(response);
            } catch (error) {
                if (error instanceof TypeError) {
                    serverAvailable = false;
                    showError("The server connection was lost. This edit will be saved in this browser only.");
                } else {
                    throw error;
                }
            }
        }
        return {
            ...current,
            Facility_Name: payload.facility_name,
            Waste_Category: payload.waste_category,
            Weight_kg: String(payload.weight),
            Location: payload.location,
            Latitude: payload.latitude,
            Longitude: payload.longitude,
            Scheduled_At: payload.scheduled_at,
            Updated_At: toLocalDateTimeValue(new Date()),
        };
    }

    async function deleteRequestRecord(requestId) {
        if (serverAvailable) {
            try {
                const response = await fetch(
                    "/api/requests/" + encodeURIComponent(requestId),
                    {
                        method: "DELETE",
                        headers: { Accept: "application/json" },
                    },
                );
                return await readApiResponse(response);
            } catch (error) {
                if (error instanceof TypeError) {
                    serverAvailable = false;
                    showError("The server connection was lost. This deletion will apply in this browser only.");
                } else {
                    throw error;
                }
            }
        }
        return { deleted: true, Request_ID: requestId };
    }

    function openEditDialog(item) {
        editingRequestId = item.Request_ID;
        document.getElementById("edit-facility").value = item.Facility_Name || "";
        document.getElementById("edit-category").value = item.Waste_Category || "";
        editLocationInput.value = item.Location || "";
        editLatitudeInput.value = item.Latitude || "";
        editLongitudeInput.value = item.Longitude || "";
        document.getElementById("edit-weight").value = item.Weight_kg || "";

        const storedSchedule = String(item.Scheduled_At || "").replace(" ", "T").slice(0, 16);
        const storedScheduleTime = new Date(storedSchedule).getTime();
        editScheduleInput.value = Number.isFinite(storedScheduleTime)
            ? storedSchedule
            : toLocalDateTimeValue(new Date(Date.now() + 60 * 60 * 1000));
        editingOriginalSchedule = editScheduleInput.value;
        elements.editError.hidden = true;
        editDialog.showModal();
        document.getElementById("edit-facility").focus();
    }

    async function updateRequestStatus(requestId, action) {
        const current = requestsById.get(requestId);
        if (!current) return;
        if (serverAvailable) {
            try {
                const response = await fetch(
                    "/api/requests/" + encodeURIComponent(requestId) + "/" + action,
                    {
                    method: "PATCH",
                    headers: { Accept: "application/json" },
                    },
                );
                return await readApiResponse(response);
            } catch (error) {
                if (error instanceof TypeError) {
                    serverAvailable = false;
                    showError("The server connection was lost. The status change will be saved in this browser only.");
                } else {
                    throw error;
                }
            }
        }
        return {
            ...current,
            Status: action === "collect" ? "Collected & Segregated" : "Pending Pickup",
            Collected_At: action === "collect" ? toLocalDateTimeValue(new Date()) : "",
            Updated_At: toLocalDateTimeValue(new Date()),
        };
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        elements.errorNotice.hidden = true;
        if (!form.reportValidity()) return;

        const payload = readRequestPayload(form);
        if (!validateRequestPayload(payload, "", showError)) return;

        const button = form.querySelector("button[type='submit']");
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        try {
            const created = await submitRequest(payload);
            if (!serverAvailable) requests = readLocalRequests();
            requests.unshift(created);
            if (!storeLocally() && !serverAvailable) return;
            setStorageMode();
            renderQueue();
            form.reset();
            setDefaultSchedule();
            locationFeedback.textContent = "Address or GPS pin. GPS is used only when you tap the button.";
            showSuccess("Pickup request added to the dispatch queue.");
        } catch (error) {
            showError(error.message);
        } finally {
            button.disabled = false;
            button.removeAttribute("aria-busy");
        }
    });

    editForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        elements.editError.hidden = true;
        if (!editForm.reportValidity()) return;

        const payload = readRequestPayload(editForm);
        if (!validateRequestPayload(payload, editingOriginalSchedule, showEditError)) return;

        const button = editForm.querySelector("button[type='submit']");
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        try {
            const updated = await saveRequest(editingRequestId, payload);
            requests = requests.map((item) =>
                item.Request_ID === editingRequestId ? updated : item,
            );
            if (!storeLocally() && !serverAvailable) return;
            setStorageMode();
            renderQueue();
            editDialog.close();
            showSuccess("Pickup request updated.");
        } catch (error) {
            showEditError(error.message);
        } finally {
            button.disabled = false;
            button.removeAttribute("aria-busy");
        }
    });

    rowsContainer.addEventListener("click", async (event) => {
        const button = event.target.closest("button[data-request-id]");
        if (!button) return;
        const requestId = button.dataset.requestId;
        const action = button.dataset.action;

        if (action === "edit") {
            const item = requestsById.get(requestId);
            if (item) openEditDialog(item);
            return;
        }
        if (action === "delete") {
            if (!window.confirm("Delete " + requestId + "? This permanently removes it from workspace storage.")) {
                return;
            }
            button.disabled = true;
            try {
                await deleteRequestRecord(requestId);
                requests = requests.filter((item) => item.Request_ID !== requestId);
                if (!storeLocally() && !serverAvailable) return;
                setStorageMode();
                renderQueue();
                showSuccess("Pickup request deleted from storage.");
            } catch (error) {
                button.disabled = false;
                showError(error.message);
            }
            return;
        }

        button.disabled = true;
        try {
            const updated = await updateRequestStatus(requestId, action);
            requests = requests.map((item) => item.Request_ID === requestId ? updated : item);
            if (!storeLocally() && !serverAvailable) return;
            setStorageMode();
            renderQueue();
            showSuccess(action === "collect"
                ? "Pickup marked as collected and segregated."
                : "Pickup reopened and returned to the dispatch queue.");
        } catch (error) {
            button.disabled = false;
            showError(error.message);
        }
    });

    locateButton.addEventListener("click", () => {
        if (!navigator.geolocation) {
            const message = "Your browser does not support device location. Enter the address manually.";
            locationFeedback.textContent = message;
            showError(message);
            return;
        }

        locateButton.disabled = true;
        locateButton.setAttribute("aria-busy", "true");
        locationFeedback.textContent = "Waiting for device location permission…";
        navigator.geolocation.getCurrentPosition(
            (position) => {
                const latitude = position.coords.latitude;
                const longitude = position.coords.longitude;
                latitudeInput.value = latitude.toFixed(6);
                longitudeInput.value = longitude.toFixed(6);
                locationInput.value = "GPS pin: " + latitude.toFixed(5) + ", " + longitude.toFixed(5);
                locationFeedback.textContent = "Pinned (about "
                    + Math.round(position.coords.accuracy)
                    + " m accuracy). Coordinates stay in this app unless you open a map.";
                elements.errorNotice.hidden = true;
                locateButton.disabled = false;
                locateButton.removeAttribute("aria-busy");
            },
            (error) => {
                const messages = {
                    1: "Location permission was denied. Allow it in your browser or enter the address manually.",
                    2: "Your device could not determine a location. Try again or enter the address manually.",
                    3: "Location lookup timed out. Try again or enter the address manually.",
                };
                const message = messages[error.code]
                    || "Could not get your location. Enter the address manually.";
                locationFeedback.textContent = message;
                showError(message);
                locateButton.disabled = false;
                locateButton.removeAttribute("aria-busy");
            },
            { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
        );
    });

    locationInput.addEventListener("input", () => {
        if (latitudeInput.value || longitudeInput.value) {
            latitudeInput.value = "";
            longitudeInput.value = "";
            locationFeedback.textContent = "Address updated. The previous GPS pin was cleared.";
        }
    });

    editLocationInput.addEventListener("input", () => {
        if (editLatitudeInput.value || editLongitudeInput.value) {
            editLatitudeInput.value = "";
            editLongitudeInput.value = "";
        }
    });

    editForm.addEventListener("input", () => {
        elements.editError.hidden = true;
    });

    document.getElementById("close-edit").addEventListener("click", () => editDialog.close());
    document.getElementById("cancel-edit").addEventListener("click", () => editDialog.close());
    editDialog.addEventListener("close", () => {
        editingRequestId = null;
        editingOriginalSchedule = "";
    });

    searchInput.addEventListener("input", filterQueue);
    statusFilter.addEventListener("change", filterQueue);
    dateFilter.addEventListener("change", filterQueue);
    refreshButton.addEventListener("click", refreshQueue);
    exportButton.addEventListener("click", exportVisibleRequests);
    printButton.addEventListener("click", () => window.print());
    document.getElementById("current-year").textContent = String(new Date().getFullYear());
    setDefaultSchedule();
    updateClock();
    window.setInterval(updateClock, 30000);
    initialize();
});
