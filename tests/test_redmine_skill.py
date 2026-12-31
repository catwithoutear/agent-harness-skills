#!/usr/bin/env python3
"""Unit tests validating the Redmine skill structure, CLI, and client surface."""

import os
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True

try:
    import requests  # noqa: F401
except ImportError:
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
SKILL_DIR = ROOT / "skills" / "redmine"
SCRIPT_DIR = SKILL_DIR / "scripts"
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))


class RedmineSkillTests(unittest.TestCase):
    def test_imports(self):
        from redmine_client import RedmineClient
        import redmine_cli

        self.assertIsNotNone(RedmineClient)
        self.assertIsNotNone(redmine_cli)

    def test_client_instantiation(self):
        from redmine_client import RedmineClient

        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(ValueError) as ctx:
                RedmineClient()
            self.assertIn("REDMINE_BASE_URL", str(ctx.exception))

        with RedmineClient(
            base_url="https://redmine.example.test",
            api_key="synthetic-key",
        ) as client:
            self.assertEqual(client.base_url, "https://redmine.example.test/")

    def test_cli_exists(self):
        cli_path = SCRIPT_DIR / "redmine_cli.py"
        self.assertTrue(cli_path.exists(), f"CLI script not found: {cli_path}")
        self.assertTrue(os.access(cli_path, os.R_OK), f"CLI script not readable: {cli_path}")

    def test_documentation(self):
        docs = [
            "SKILL.md",
            "README.md",
            "references/api-reference.md",
            "references/context-optimization.md",
            "references/examples.md",
            "references/troubleshooting.md",
        ]
        for doc in docs:
            doc_path = SKILL_DIR / doc
            self.assertTrue(doc_path.exists(), f"Missing documentation file: {doc}")
            self.assertGreater(doc_path.stat().st_size, 0, f"Empty documentation file: {doc}")

    def test_cli_features(self):
        import redmine_cli

        for feature in ("read_content", "format_output", "main"):
            self.assertTrue(hasattr(redmine_cli, feature), f"Missing CLI feature: {feature}")

    def test_api_methods(self):
        from redmine_client import RedmineClient

        methods = (
            "get_issues",
            "get_issue",
            "create_issue",
            "update_issue",
            "get_wiki_page",
            "create_wiki_page",
            "update_wiki_page",
            "delete_wiki_page",
            "upload_file",
            "download_file",
            "get_projects",
            "get_project",
            "get_users",
            "get_current_user",
            "__enter__",
            "__exit__",
        )
        for method in methods:
            self.assertTrue(hasattr(RedmineClient, method), f"Missing client method: {method}")
        self.assertTrue(hasattr(RedmineClient, "MAX_RETRIES"))
        self.assertTrue(hasattr(RedmineClient, "TIMEOUT"))


if __name__ == "__main__":
    unittest.main()
