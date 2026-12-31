#!/usr/bin/env python3
"""Unit tests for the Redmine client upload strategy and download hardening.

Some Redmine instances reject multipart/form-data uploads with HTTP 406 and
only accept a raw octet-stream body. Attachment downloads must also prevent
filename path traversal and never leak X-Redmine-API-Key to foreign origins.
"""

import importlib.util
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True

try:
    import requests
except ImportError:  # The suite runs on a bare python3; the client only needs these names.
    requests = types.ModuleType("requests")

    class _RequestException(Exception):
        pass

    class _HTTPError(_RequestException):
        def __init__(self, message="", response=None):
            super().__init__(message)
            self.response = response

    class _Session:
        def __init__(self):
            self.headers = {}

        def close(self):
            pass

    requests.Session = _Session
    requests.exceptions = types.SimpleNamespace(
        RequestException=_RequestException,
        HTTPError=_HTTPError,
        Timeout=_RequestException,
        ConnectionError=_RequestException,
    )
    sys.modules["requests"] = requests

ROOT = Path(__file__).resolve().parents[1]
CLIENT = ROOT / "skills" / "redmine" / "scripts" / "redmine_client.py"

spec = importlib.util.spec_from_file_location("redmine_client_under_test", CLIENT)
redmine_client = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = redmine_client
spec.loader.exec_module(redmine_client)


class FakeResponse:
    def __init__(self, status_code, payload=None, text="", headers=None, chunks=None):
        self.status_code = status_code
        self._payload = payload if payload is not None else {}
        self.text = text
        self.headers = dict(headers or {})
        self._chunks = list(chunks if chunks is not None else [b""])
        self.closed = False

    def json(self):
        return self._payload

    def iter_content(self, chunk_size=8192):
        for chunk in self._chunks:
            yield chunk

    def close(self):
        self.closed = True

    def raise_for_status(self):
        if self.status_code >= 400:
            error = requests.exceptions.HTTPError(f"HTTP {self.status_code}")
            error.response = self
            raise error


class FakeSession:
    def __init__(self, responses):
        self.headers = {}
        self._responses = list(responses)
        self.calls = []

    def post(self, url, **kwargs):
        self.calls.append((url, kwargs))
        return self._responses.pop(0)

    def get(self, url, **kwargs):
        self.calls.append((url, kwargs))
        return self._responses.pop(0)


class UploadFileTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.path = Path(self._tmp.name) / "probe.txt"
        self.path.write_bytes(b"hello")
        self.client = redmine_client.RedmineClient(
            base_url="https://example.test/redmine", api_key="test-key"
        )

    def test_session_does_not_force_content_type(self):
        self.assertNotIn("Content-Type", self.client.session.headers)

    def test_uses_raw_octet_stream_upload_first(self):
        session = FakeSession([FakeResponse(201, {"upload": {"token": "tok"}})])
        self.client.session = session

        result = self.client.upload_file(str(self.path), "probe")

        self.assertEqual(result, {"upload": {"token": "tok"}})
        self.assertEqual(len(session.calls), 1)
        url, kwargs = session.calls[0]
        self.assertTrue(url.endswith("/uploads.json"))
        self.assertEqual(kwargs["headers"]["Content-Type"], "application/octet-stream")
        self.assertEqual(kwargs["params"]["filename"], "probe.txt")
        self.assertEqual(kwargs["data"], b"hello")

    def test_falls_back_to_multipart_when_raw_is_rejected(self):
        session = FakeSession([
            FakeResponse(406, text="Not Acceptable"),
            FakeResponse(201, {"upload": {"token": "tok"}}),
        ])
        self.client.session = session

        result = self.client.upload_file(str(self.path))

        self.assertEqual(result, {"upload": {"token": "tok"}})
        self.assertEqual(len(session.calls), 2)
        multipart_kwargs = session.calls[1][1]
        self.assertNotIn("Content-Type", multipart_kwargs["headers"])
        self.assertEqual(multipart_kwargs["files"]["file"][0], "probe.txt")

    def test_reports_both_attempts_on_failure(self):
        session = FakeSession([
            FakeResponse(406, text="raw rejected"),
            FakeResponse(500, text="multipart rejected"),
        ])
        self.client.session = session

        with self.assertRaises(Exception) as ctx:
            self.client.upload_file(str(self.path))

        message = str(ctx.exception)
        self.assertIn("raw", message)
        self.assertIn("multipart", message)


class DownloadFileSecurityTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.save_dir = self.root / "downloads"
        self.client = redmine_client.RedmineClient(
            base_url="https://example.test/redmine", api_key="secret-api-key"
        )

    def test_downloads_same_origin_and_subpath_relative_urls(self):
        urls = (
            "https://example.test/redmine/attachments/download/7/report.txt",
            "/redmine/attachments/download/7/report.txt",
            "/attachments/download/7/report.txt",
            "attachments/download/7/report.txt",
        )
        for idx, content_url in enumerate(urls):
            with self.subTest(content_url=content_url):
                session = FakeSession([FakeResponse(200, chunks=[b"payload-", str(idx).encode()])])
                self.client.session = session
                with patch.object(
                    self.client,
                    "_request",
                    return_value={
                        "attachment": {
                            "content_url": content_url,
                            "filename": f"report_{idx}.txt",
                        }
                    },
                ):
                    saved = Path(self.client.download_file(7, self.save_dir))
                self.assertEqual(saved, (self.save_dir / f"report_{idx}.txt").resolve())
                self.assertEqual(saved.read_bytes(), f"payload-{idx}".encode())
                self.assertEqual(len(session.calls), 1)
                called_url, kwargs = session.calls[0]
                self.assertEqual(
                    called_url,
                    "https://example.test/redmine/attachments/download/7/report.txt",
                )
                self.assertEqual(kwargs["allow_redirects"], False)
                self.assertEqual(kwargs["headers"]["X-Redmine-API-Key"], "secret-api-key")

    def test_rejects_path_traversal_and_special_filenames(self):
        bad_names = (
            "../outside.txt",
            "../../outside.txt",
            "..\\outside.txt",
            "/etc/passwd",
            "nested/file.txt",
            ".",
            "..",
            "",
        )
        for bad_name in bad_names:
            with self.subTest(explicit_filename=bad_name):
                session = FakeSession([])
                self.client.session = session
                with patch.object(
                    self.client,
                    "_request",
                    return_value={
                        "attachment": {
                            "content_url": "/redmine/attachments/download/7/ok.txt",
                            "filename": "ok.txt",
                        }
                    },
                ):
                    with self.assertRaises(ValueError):
                        self.client.download_file(7, self.save_dir, filename=bad_name)
                self.assertEqual(session.calls, [])

        for server_name in ("../outside.txt", "../../outside.txt", "..\\outside.txt", ".", ".."):
            with self.subTest(server_filename=server_name):
                session = FakeSession([])
                self.client.session = session
                with patch.object(
                    self.client,
                    "_request",
                    return_value={
                        "attachment": {
                            "content_url": "/redmine/attachments/download/7/ok.txt",
                            "filename": server_name,
                        }
                    },
                ):
                    with self.assertRaises(ValueError):
                        self.client.download_file(7, self.save_dir)
                self.assertEqual(session.calls, [])

    def test_rejects_symlink_escape_inside_save_dir(self):
        self.save_dir.mkdir(parents=True, exist_ok=True)
        outside = self.root / "outside.txt"
        outside.write_bytes(b"intact")
        (self.save_dir / "escape.txt").symlink_to(outside)

        session = FakeSession([])
        self.client.session = session
        with patch.object(
            self.client,
            "_request",
            return_value={
                "attachment": {
                    "content_url": "/redmine/attachments/download/7/escape.txt",
                    "filename": "escape.txt",
                }
            },
        ):
            with self.assertRaises(ValueError):
                self.client.download_file(7, self.save_dir)
        self.assertEqual(session.calls, [])
        self.assertEqual(outside.read_bytes(), b"intact")

    def test_blocks_cross_origin_content_url_before_sending_api_key(self):
        blocked_urls = (
            "https://attacker.invalid/attachments/download/7/report.txt",
            "http://example.test/redmine/attachments/download/7/report.txt",
            "https://example.test:8443/redmine/attachments/download/7/report.txt",
            "//attacker.invalid/report.txt",
            "file:///etc/passwd",
        )
        for bad_url in blocked_urls:
            with self.subTest(content_url=bad_url):
                session = FakeSession([])
                self.client.session = session
                with patch.object(
                    self.client,
                    "_request",
                    return_value={
                        "attachment": {
                            "content_url": bad_url,
                            "filename": "report.txt",
                        }
                    },
                ):
                    with self.assertRaises(ValueError):
                        self.client.download_file(7, self.save_dir)
                self.assertEqual(session.calls, [], f"API key must not be sent to {bad_url}")

    def test_blocks_cross_origin_redirect_and_allows_same_origin_redirect(self):
        cross_origin_session = FakeSession([
            FakeResponse(
                302,
                headers={"Location": "https://storage.attacker.invalid/bucket/report.txt"},
            )
        ])
        self.client.session = cross_origin_session
        with patch.object(
            self.client,
            "_request",
            return_value={
                "attachment": {
                    "content_url": "https://example.test/redmine/attachments/download/7/report.txt",
                    "filename": "report.txt",
                }
            },
        ):
            with self.assertRaises(ValueError):
                self.client.download_file(7, self.save_dir)
        self.assertEqual(len(cross_origin_session.calls), 1)
        self.assertEqual(
            cross_origin_session.calls[0][0],
            "https://example.test/redmine/attachments/download/7/report.txt",
        )
        self.assertEqual(cross_origin_session.calls[0][1]["allow_redirects"], False)

        same_origin_session = FakeSession([
            FakeResponse(302, headers={"Location": "/redmine/files/7/report.txt"}),
            FakeResponse(200, chunks=[b"redirected-ok"]),
        ])
        self.client.session = same_origin_session
        with patch.object(
            self.client,
            "_request",
            return_value={
                "attachment": {
                    "content_url": "https://example.test/redmine/attachments/download/7/report.txt",
                    "filename": "report.txt",
                }
            },
        ):
            saved = Path(self.client.download_file(7, self.save_dir))
        self.assertEqual(saved.read_bytes(), b"redirected-ok")
        self.assertEqual(len(same_origin_session.calls), 2)
        self.assertEqual(
            same_origin_session.calls[1][0],
            "https://example.test/redmine/files/7/report.txt",
        )


if __name__ == "__main__":
    unittest.main()
