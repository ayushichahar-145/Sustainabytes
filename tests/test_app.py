import csv
import importlib.util
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen


APP_PATH = Path(__file__).resolve().parents[1] / "venv" / "app.py"
SPEC = importlib.util.spec_from_file_location("sustainabytes_app", APP_PATH)
APP = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(APP)


class RequestStorageApiTests(unittest.TestCase):
    def setUp(self):
        self.data_directory = tempfile.TemporaryDirectory()
        APP.DATA_DIR = self.data_directory.name
        APP.CSV_FILE_PATH = str(Path(self.data_directory.name) / "waste_logs.csv")
        APP.ensure_database()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), APP.WebsiteHandler)
        self.server_thread = threading.Thread(
            target=self.server.serve_forever,
            daemon=True,
        )
        self.server_thread.start()
        self.base_url = "http://127.0.0.1:%s" % self.server.server_port

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.server_thread.join()
        self.data_directory.cleanup()

    def request(self, method, path, payload=None):
        body = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {"Content-Type": "application/json"} if body else {}
        request = Request(
            self.base_url + path,
            data=body,
            headers=headers,
            method=method,
        )
        try:
            with urlopen(request, timeout=5) as response:
                return response.status, json.loads(response.read().decode("utf-8"))
        except HTTPError as error:
            status = error.code
            body = error.read()
            error.close()
            return status, json.loads(body.decode("utf-8"))

    def create_request(self):
        payload = {
            "facility_name": "Storage test clinic",
            "waste_category": "Blue (Glassware)",
            "weight": 2.5,
            "location": "First Road",
            "scheduled_at": "2099-04-04T10:00",
        }
        status, created = self.request("POST", "/api/requests", payload)
        self.assertEqual(status, 201)
        return created

    def test_create_edit_and_delete_request(self):
        created = self.create_request()
        updated_fields = {
            "facility_name": "Updated clinic",
            "waste_category": "White (Sharps)",
            "weight": 4.5,
            "location": "Updated Road",
            "scheduled_at": "2099-05-05T13:00",
        }

        status, updated = self.request(
            "PUT",
            "/api/requests/" + created["Request_ID"],
            updated_fields,
        )
        self.assertEqual(status, 200)
        self.assertEqual(updated["Facility_Name"], "Updated clinic")
        self.assertEqual(updated["Weight_kg"], "4.5")
        self.assertEqual(updated["Timestamp"], created["Timestamp"])

        status, deleted = self.request(
            "DELETE",
            "/api/requests/" + created["Request_ID"],
        )
        self.assertEqual(status, 200)
        self.assertTrue(deleted["deleted"])
        self.assertEqual(self.request("GET", "/api/requests"), (200, []))

    def test_invalid_edit_leaves_stored_request_unchanged(self):
        created = self.create_request()
        invalid_fields = {
            "facility_name": "Changed clinic",
            "waste_category": "Blue (Glassware)",
            "weight": -3,
            "location": "Changed Road",
            "scheduled_at": "2099-04-04T10:00",
        }

        status, error = self.request(
            "PUT",
            "/api/requests/" + created["Request_ID"],
            invalid_fields,
        )
        self.assertEqual(status, 400)
        self.assertIn("Weight", error["error"])
        status, requests = self.request("GET", "/api/requests")
        self.assertEqual(status, 200)
        self.assertEqual(requests[0]["Facility_Name"], created["Facility_Name"])
        self.assertEqual(requests[0]["Weight_kg"], created["Weight_kg"])

    def test_delete_unknown_request_returns_not_found(self):
        status, error = self.request("DELETE", "/api/requests/REQ-MISSING")
        self.assertEqual(status, 404)
        self.assertEqual(error["error"], "Pickup request not found.")

    def test_collection_timestamps_are_saved_and_cleared_on_reopen(self):
        created = self.create_request()

        status, collected = self.request(
            "PATCH",
            "/api/requests/" + created["Request_ID"] + "/collect",
        )
        self.assertEqual(status, 200)
        self.assertTrue(collected["Collected_At"])
        self.assertEqual(collected["Updated_At"], collected["Collected_At"])

        status, reopened = self.request(
            "PATCH",
            "/api/requests/" + created["Request_ID"] + "/reopen",
        )
        self.assertEqual(status, 200)
        self.assertEqual(reopened["Collected_At"], "")
        self.assertTrue(reopened["Updated_At"])

    def test_past_pickup_schedule_is_rejected(self):
        payload = {
            "facility_name": "Storage test clinic",
            "waste_category": "Blue (Glassware)",
            "weight": 2.5,
            "location": "First Road",
            "scheduled_at": "2000-01-01T10:00",
        }

        status, error = self.request("POST", "/api/requests", payload)
        self.assertEqual(status, 400)
        self.assertIn("past", error["error"])
        self.assertEqual(self.request("GET", "/api/requests"), (200, []))

    def test_previous_csv_schema_is_migrated_without_losing_records(self):
        previous_fields = APP.PREVIOUS_FIELDNAMES
        previous_record = [
            "REQ-LEGACY",
            "Legacy Clinic",
            "Yellow (Infectious)",
            "3.5",
            "Pending Pickup",
            "2026-01-02 12:30",
            "Legacy Street",
            "",
            "",
        ]
        with open(APP.CSV_FILE_PATH, "w", newline="", encoding="utf-8") as file:
            writer = csv.writer(file)
            writer.writerow(previous_fields)
            writer.writerow(previous_record)

        APP.ensure_database()
        migrated = APP.read_requests()[0]

        self.assertEqual(migrated["Request_ID"], "REQ-LEGACY")
        self.assertEqual(migrated["Location"], "Legacy Street")
        self.assertEqual(migrated["Scheduled_At"], "")
        self.assertEqual(migrated["Updated_At"], "2026-01-02 12:30")


if __name__ == "__main__":
    unittest.main()
