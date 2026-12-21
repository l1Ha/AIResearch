#!/usr/bin/env python3
"""AIResearch Direct Web Upload & Submission Portal Server.

Serves the Reader Portal (`/` -> `docs/index.html`) and the Online Submission Webpage
(`/submit.html` -> `docs/submit.html`), AND provides `POST /api/submit` so authors can
directly upload `*.md`, `*.pdf`, or `*.docx` files + metadata in their browser without Git!

When `--push-github` is enabled (and `gh` CLI is logged in), every valid browser upload
automatically creates a branch `submit/<slug>`, pushes the manuscript + `metadata.yaml`
to `l1Ha/AIResearch`, and opens an AI Peer Review Pull Request!
"""

from __future__ import annotations

import argparse
import base64
import functools
import http.server
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

from run_code_audit import run_code_audit
from validate_submission import validate_submission
from yaml_util import dump_yaml_file

REPO_ROOT = Path(__file__).resolve().parent.parent
DOCS_DIR = REPO_ROOT / "docs"
CONFIG_PATH = REPO_ROOT / "config" / "journal_config.yaml"


def run_cmd(cmd: list[str], check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, cwd=REPO_ROOT, text=True, capture_output=True, check=check)


class SubmissionPortalHandler(http.server.SimpleHTTPRequestHandler):
    push_github: bool = False
    upstream_repo: str = "l1Ha/AIResearch"

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(DOCS_DIR), **kwargs)

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self) -> None:
        self._send_json(200, {"ok": True})

    def do_GET(self) -> None:
        if self.path.split("?")[0] == "/api/health":
            self._send_json(
                200,
                {
                    "ok": True,
                    "service": "AIResearch Direct Submission Gateway",
                    "push_github": self.push_github,
                    "upstream_repo": self.upstream_repo,
                },
            )
            return
        super().do_GET()

    def do_POST(self) -> None:
        if self.path.split("?")[0] != "/api/submit":
            self._send_json(404, {"ok": False, "error": "Unknown endpoint"})
            return

        try:
            content_len = int(self.headers.get("Content-Length", "0"))
            if content_len <= 0 or content_len > 35 * 1024 * 1024:
                self._send_json(400, {"ok": False, "error": "Payload size invalid or exceeds 25 MB file limit."})
                return

            body = json.loads(self.rfile.read(content_len).decode("utf-8"))
            raw_slug = re.sub(r"[^a-zA-Z0-9\-]+", "-", str(body.get("slug", "submission"))).strip("-")
            orig_filename = Path(str(body.get("filename", "paper.md"))).name
            ext = Path(orig_filename).suffix.lower()
            if ext not in {".md", ".pdf", ".docx"}:
                self._send_json(400, {"ok": False, "error": f"Unsupported file format '{ext}'. Use .md, .pdf, or .docx."})
                return

            file_bytes = base64.b64decode(body["file_base64"])
            meta = body.get("metadata")
            if not isinstance(meta, dict):
                self._send_json(400, {"ok": False, "error": "Missing structured metadata."})
                return

            sub_dir = REPO_ROOT / "submissions" / raw_slug
            sub_dir.mkdir(parents=True, exist_ok=True)

            paper_filename = f"paper{ext}"
            meta["paper_file"] = paper_filename
            (sub_dir / paper_filename).write_bytes(file_bytes)
            dump_yaml_file(meta, sub_dir / "metadata.yaml")

            # Run authoritative server-side validation
            val = validate_submission(sub_dir, CONFIG_PATH)
            if not val["valid"]:
                import shutil

                shutil.rmtree(sub_dir, ignore_errors=True)
                self._send_json(400, {"ok": False, "error": "; ".join(val["errors"]), "validation": val})
                return

            att = run_code_audit(sub_dir, CONFIG_PATH, probe_network=False)
            if att["status"] == "broken_link":
                import shutil

                shutil.rmtree(sub_dir, ignore_errors=True)
                self._send_json(400, {"ok": False, "error": "Invalid external attachment URL format."})
                return

            rel_sub = str(sub_dir.relative_to(REPO_ROOT))
            pr_url = ""
            msg = f"稿件已通过预检并保存至 {rel_sub}。"

            if self.push_github:
                branch = f"submit/{raw_slug}"
                orig_branch = run_cmd(["git", "rev-parse", "--abbrev-ref", "HEAD"]).stdout.strip() or "main"
                try:
                    run_cmd(["git", "checkout", "-B", branch])
                    run_cmd(["git", "add", rel_sub])
                    run_cmd(
                        [
                            "git",
                            "-c",
                            "user.name=AIResearch Web Portal",
                            "-c",
                            "user.email=portal@airesearch.local",
                            "commit",
                            "-m",
                            f"submission(web): {meta.get('title', raw_slug)}",
                        ]
                    )
                    run_cmd(["git", "push", "-u", "origin", branch, "--force"])
                    authors_str = ", ".join(a.get("name", "") for a in (meta.get("authors") or []))
                    pr_body = (
                        f"## 📄 Web Portal Manuscript Submission\n\n"
                        f"- **Title**: {meta.get('title', '')}\n"
                        f"- **Corresponding Email**: `{meta.get('corresponding_email', '')}`\n"
                        f"- **Authors**: {authors_str}\n"
                        f"- **Manuscript**: `{rel_sub}/{paper_filename}`\n"
                        f"- **Code Attachment URL**: {(meta.get('attachments') or {}).get('code_url') or 'None'}\n"
                    )
                    pr_res = run_cmd(
                        [
                            "gh",
                            "pr",
                            "create",
                            "--repo",
                            self.upstream_repo,
                            "--base",
                            "main",
                            "--head",
                            branch,
                            "--title",
                            f"[Submission] {meta.get('title', raw_slug)}",
                            "--body",
                            pr_body,
                        ]
                    )
                    pr_url = pr_res.stdout.strip()
                    msg = "已成功上传原稿并在 GitHub 自动创建审稿 Pull Request！"
                finally:
                    run_cmd(["git", "checkout", orig_branch], check=False)

            self._send_json(
                200,
                {
                    "ok": True,
                    "slug": raw_slug,
                    "sub_dir": rel_sub,
                    "paper_file": paper_filename,
                    "pr_url": pr_url,
                    "message": msg,
                },
            )
        except Exception as exc:
            self._send_json(500, {"ok": False, "error": str(exc)})


def main() -> int:
    parser = argparse.ArgumentParser(description="Run AIResearch Web Portal & Direct Manuscript Upload Server.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Bind port (default: 8765)")
    parser.add_argument(
        "--push-github",
        action="store_true",
        help="Automatically push uploaded manuscripts to GitHub and open review PRs via `gh`",
    )
    parser.add_argument("--repo", default="l1Ha/AIResearch", help="Target GitHub repository")
    args = parser.parse_args()

    handler_cls = functools.partial(SubmissionPortalHandler)
    SubmissionPortalHandler.push_github = args.push_github
    SubmissionPortalHandler.upstream_repo = args.repo

    server = http.server.ThreadingHTTPServer((args.host, args.port), handler_cls)
    mode = "LIVE GITHUB PR AUTO-PUSH" if args.push_github else "LOCAL STAGING"
    print(f"============================================================")
    print(f"AIResearch Journal & Direct Upload Server [{mode}]")
    print(f"  Reader Portal     : http://{args.host}:{args.port}/index.html")
    print(f"  Online Submission : http://{args.host}:{args.port}/submit.html")
    print(f"============================================================")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
