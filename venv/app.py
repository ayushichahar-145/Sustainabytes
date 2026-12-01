import csv
import json
import math
import mimetypes
import os
import tempfile
import threading
import uuid
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit


APP_DIR = os.path.abspath(os.path.dirname(__file__))
PROJECT_DIR = os.path.dirname(APP_DIR)
TEMPLATE_PATH = os.path.join(PROJECT_DIR, "templates", "index.html")
STATIC_DIR = os.path.join(PROJECT_DIR, "statics")
DATA_DIR = os.path.join(APP_DIR, "data")
CSV_FILE_PATH = os.path.join(DATA_DIR, "waste_logs.csv")
PREVIOUS_FIELDNAMES = [
    "Request_ID",
    "Facility_Name",
    "Waste_Category",
    "Weight_kg",
    "Status",
    "Timestamp",
    "Location",
    "Latitude",
    "Longitude",
]
LEGACY_FIELDNAMES = PREVIOUS_FIELDNAMES[:6]
FIELDNAMES = PREVIOUS_FIELDNAMES + [
    "Scheduled_At",
    "Collected_At",
    "Updated_At",
]
CATEGORIES = [
    "Yellow (Infectious)",
    "Red (Recyclable Contaminated)",
    "Blue (Glassware)",
    "White (Sharps)",
]
DATA_LOCK = threading.Lock()


def ensure_database():
    os.makedirs(DATA_DIR, exist_ok=True)
    if not os.path.exists(CSV_FILE_PATH):
        with open(CSV_FILE_PATH, "w", newline="", encoding="utf-8") as file:
            csv.writer(file).writerow(FIELDNAMES)
        return

    with open(CSV_FILE_PATH, "r", newline="", encoding="utf-8-sig") as file:
        reader = csv.DictReader(file)
        if reader.fieldnames == FIELDNAMES:
            return
        if reader.fieldnames not in (PREVIOUS_FIELDNAMES, LEGACY_FIELDNAMES):
            actual_fields = ", ".join(reader.fieldnames or [])
            raise ValueError(
                "The waste log CSV has an invalid header. "
                "Expected: %s. Found: %s."
                % (", ".join(FIELDNAMES), actual_fields or "(empty)")
            )
        requests = []
        for row in reader:
            request = {field: row.get(field, "") or "" for field in FIELDNAMES}
            if not request["Updated_At"]:
                request["Updated_At"] = request["Timestamp"]
            requests.append(request)
    write_requests(requests)


def read_requests():
    ensure_database()
    with open(CSV_FILE_PATH, "r", newline="", encoding="utf-8-sig") as file:
        reader = csv.DictReader(file)
        if reader.fieldnames != FIELDNAMES:
            actual_fields = ", ".join(reader.fieldnames or [])
            raise ValueError(
                "The waste log CSV has an invalid header. "
                "Expected: %s. Found: %s."
                % (", ".join(FIELDNAMES), actual_fields or "(empty)")
            )
        return list(reader)


def write_requests(requests):
    directory = os.path.dirname(CSV_FILE_PATH)
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            "w", newline="", encoding="utf-8", dir=directory, delete=False
        ) as file:
            temp_path = file.name
            writer = csv.DictWriter(file, fieldnames=FIELDNAMES)
            writer.writeheader()
            writer.writerows(requests)
        os.replace(temp_path, CSV_FILE_PATH)
    finally:
        if temp_path and os.path.exists(temp_path):
            os.remove(temp_path)


def validate_request_fields(payload, existing=None):
    facility = payload.get("facility_name")
    category = payload.get("waste_category")
    weight_value = payload.get("weight")
    location = payload.get("location", "")
    scheduled_value = payload.get("scheduled_at")
    latitude_value = payload.get("latitude", "")
    longitude_value = payload.get("longitude", "")

    if not isinstance(facility, str) or not facility.strip() or len(facility.strip()) > 120:
        raise ValueError("Enter a facility name between 1 and 120 characters.")
    if category not in CATEGORIES:
        raise ValueError("Select a valid waste category.")
    try:
        weight = float(weight_value)
    except (TypeError, ValueError):
        raise ValueError("Enter a valid waste weight.") from None
    if not math.isfinite(weight) or weight <= 0:
        raise ValueError("Weight must be greater than zero.")
    if (
        not isinstance(location, str)
        or not location.strip()
        or len(location.strip()) > 240
    ):
        raise ValueError("Enter a pickup location of 1 to 240 characters.")
    if not isinstance(scheduled_value, str):
        raise ValueError("Choose a pickup date and time.")
    try:
        scheduled_at = datetime.strptime(scheduled_value, "%Y-%m-%dT%H:%M")
    except ValueError:
        raise ValueError("Enter a valid pickup date and time.") from None
    scheduled_text = scheduled_at.isoformat(timespec="minutes")
    existing_schedule = existing.get("Scheduled_At", "") if existing else ""
    if (
        scheduled_at < datetime.now().replace(second=0, microsecond=0)
        and scheduled_text != existing_schedule
    ):
        raise ValueError("Pickup date and time cannot be in the past.")

    latitude = ""
    longitude = ""
    latitude_present = latitude_value is not None and str(latitude_value).strip() != ""
    longitude_present = longitude_value is not None and str(longitude_value).strip() != ""
    if latitude_present != longitude_present:
        raise ValueError("Latitude and longitude must be provided together.")
    if latitude_present:
        try:
            latitude_number = float(latitude_value)
            longitude_number = float(longitude_value)
        except (TypeError, ValueError):
            raise ValueError("Enter valid map coordinates.") from None
        if (
            not math.isfinite(latitude_number)
            or not math.isfinite(longitude_number)
            or not -90 <= latitude_number <= 90
            or not -180 <= longitude_number <= 180
        ):
            raise ValueError("Map coordinates are outside valid ranges.")
        latitude = format(latitude_number, ".6f")
        longitude = format(longitude_number, ".6f")

    return {
        "Facility_Name": facility.strip(),
        "Waste_Category": category,
        "Weight_kg": format(weight, "g"),
        "Location": location.strip(),
        "Latitude": latitude,
        "Longitude": longitude,
        "Scheduled_At": scheduled_text,
    }


class WebsiteHandler(BaseHTTPRequestHandler):
    server_version = "Sustainabytes/1.0"

    def log_message(self, format_string, *args):
        print("%s - %s" % (self.address_string(), format_string % args))

    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def serve_file(self, file_path):
        try:
            with open(file_path, "rb") as file:
                body = file.read()
        except FileNotFoundError:
            self.send_error(404, "File not found")
            return
        content_type = mimetypes.guess_type(file_path)[0] or "application/octet-stream"
        if content_type.startswith("text/") or content_type in (
            "application/javascript",
            "application/json",
        ):
            content_type += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if path == "/api/requests":
            try:
                with DATA_LOCK:
                    requests = read_requests()
            except (OSError, ValueError) as error:
                self.send_json({"error": str(error)}, 500)
                return
            self.send_json(requests)
            return
        if path == "/":
            self.serve_file(TEMPLATE_PATH)
            return
        if path.startswith("/statics/"):
            relative_path = path[len("/statics/") :]
            requested_path = os.path.abspath(
                os.path.join(STATIC_DIR, *relative_path.split("/"))
            )
            if os.path.commonpath((STATIC_DIR, requested_path)) != STATIC_DIR:
                self.send_error(404, "File not found")
                return
            self.serve_file(requested_path)
            return
        self.send_error(404, "Not found")

    def read_json_body(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ValueError("Invalid request body length.") from None
        if length <= 0 or length > 16384:
            raise ValueError("Request body must be between 1 and 16384 bytes.")
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ValueError("Request body must contain valid JSON.") from None
        if not isinstance(payload, dict):
            raise ValueError("Request body must be a JSON object.")
        return payload

    def do_POST(self):
        path = unquote(urlsplit(self.path).path)
        if path != "/api/requests":
            self.send_error(404, "Not found")
            return
        try:
            payload = self.read_json_body()
        except ValueError as error:
            self.send_json({"error": str(error)}, 400)
            return

        try:
            fields = validate_request_fields(payload)
        except ValueError as error:
            self.send_json({"error": str(error)}, 400)
            return

        logged_at = datetime.now().replace(second=0, microsecond=0).isoformat(
            sep=" ", timespec="minutes"
        )
        new_request = {
            "Request_ID": "REQ-" + uuid.uuid4().hex[:12].upper(),
            **fields,
            "Status": "Pending Pickup",
            "Timestamp": logged_at,
            "Collected_At": "",
            "Updated_At": logged_at,
        }
        try:
            with DATA_LOCK:
                requests = read_requests()
                requests.append(new_request)
                write_requests(requests)
        except (OSError, ValueError) as error:
            self.send_json({"error": "Could not save pickup request: " + str(error)}, 500)
            return
        self.send_json(new_request, 201)

    def update_request(self, request_id):
        try:
            payload = self.read_json_body()
        except ValueError as error:
            self.send_json({"error": str(error)}, 400)
            return

        try:
            with DATA_LOCK:
                requests = read_requests()
                match = next(
                    (item for item in requests if item["Request_ID"] == request_id),
                    None,
                )
                if match is None:
                    self.send_json({"error": "Pickup request not found."}, 404)
                    return
                try:
                    fields = validate_request_fields(payload, existing=match)
                except ValueError as error:
                    self.send_json({"error": str(error)}, 400)
                    return
                match.update(fields)
                match["Updated_At"] = datetime.now().replace(
                    second=0, microsecond=0
                ).isoformat(sep="T", timespec="minutes")
                write_requests(requests)
        except (OSError, ValueError, KeyError) as error:
            self.send_json({"error": "Could not update pickup request: " + str(error)}, 500)
            return
        self.send_json(match)

    def delete_request(self, request_id):
        try:
            with DATA_LOCK:
                requests = read_requests()
                remaining = [
                    item for item in requests if item["Request_ID"] != request_id
                ]
                if len(remaining) == len(requests):
                    self.send_json({"error": "Pickup request not found."}, 404)
                    return
                write_requests(remaining)
        except (OSError, ValueError, KeyError) as error:
            self.send_json({"error": "Could not delete pickup request: " + str(error)}, 500)
            return
        self.send_json({"deleted": True, "Request_ID": request_id})

    def do_PUT(self):
        path = unquote(urlsplit(self.path).path)
        prefix = "/api/requests/"
        if path.startswith(prefix):
            request_id = path[len(prefix) :]
            if request_id and "/" not in request_id:
                self.update_request(request_id)
                return
        self.send_error(404, "Not found")

    def do_DELETE(self):
        path = unquote(urlsplit(self.path).path)
        prefix = "/api/requests/"
        if path.startswith(prefix):
            request_id = path[len(prefix) :]
            if request_id and "/" not in request_id:
                self.delete_request(request_id)
                return
        self.send_error(404, "Not found")

    def update_request_status(self, request_id, status):
        try:
            with DATA_LOCK:
                requests = read_requests()
                match = next(
                    (item for item in requests if item["Request_ID"] == request_id),
                    None,
                )
                if match is None:
                    self.send_json({"error": "Pickup request not found."}, 404)
                    return
                if match["Status"] != status:
                    match["Status"] = status
                    changed_at = datetime.now().replace(second=0, microsecond=0).isoformat(
                        sep="T", timespec="minutes"
                    )
                    match["Updated_At"] = changed_at
                    match["Collected_At"] = changed_at if status == "Collected & Segregated" else ""
                    write_requests(requests)
        except (OSError, ValueError, KeyError) as error:
            self.send_json({"error": "Could not update pickup request: " + str(error)}, 500)
            return
        self.send_json(match)

    def do_PATCH(self):
        path = unquote(urlsplit(self.path).path)
        prefix = "/api/requests/"
        if not path.startswith(prefix):
            self.send_error(404, "Not found")
            return
        request_id, separator, action = path[len(prefix) :].rpartition("/")
        if separator and request_id and "/" not in request_id:
            statuses = {
                "collect": "Collected & Segregated",
                "reopen": "Pending Pickup",
            }
            if action in statuses:
                self.update_request_status(request_id, statuses[action])
                return
        self.send_error(404, "Not found")


def main():
    ensure_database()
    port = int(os.environ.get("PORT", "5000"))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", port), WebsiteHandler)
    except OSError as error:
        raise SystemExit(
            "Could not start Sustainabytes on port %s: %s. "
            "Close the other app using that port or set PORT to another port."
            % (port, error)
        ) from error
    print("Sustainabytes is running at http://127.0.0.1:%s" % port)
    print("Press Ctrl+C to stop the server.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Sustainabytes.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
