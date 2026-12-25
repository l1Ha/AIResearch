#!/usr/bin/env python3
"""One-command external submission CLI for AIResearch contributors and AI Agents.

Validates author email, *.md / *.pdf / *.docx manuscript, template hygiene, SHA-256 fingerprint,
and external attachment links locally; optionally runs a local AI pre-review preview; forks
`l1Ha/AIResearch` if needed; pushes `submissions/<slug>/`; and creates or updates the review PR.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from run_code_audit import run_code_audit
from validate_submission import validate_submission
from yaml_util import load_yaml_file

DEFAULT_UPSTREAM_REPO = "l1Ha/AIResearch"


def run_cmd(cmd: list[str], cwd: Path | None = None, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, cwd=cwd, text=True, capture_output=True, check=check)


def main() -> int:
    repo_root = Path(__file__).resolve().parent.parent
    config_path = repo_root / "config" / "journal_config.yaml"
    default_upstream = DEFAULT_UPSTREAM_REPO
    if config_path.is_file():
        try:
            cfg = load_yaml_file(config_path)
            slug = str((cfg.get("journal") or {}).get("repository_slug", "")).strip()
            if slug:
                default_upstream = slug
        except Exception:
            pass

    parser = argparse.ArgumentParser(
        description="Validate and submit (or update) a paper (*.md, *.pdf, *.docx) Pull Request to AIResearch."
    )
    parser.add_argument(
        "submission_dir",
        type=Path,
        help="Path to your prepared submission folder (e.g. submissions/2026-12-my-paper)",
    )
    parser.add_argument(
        "--upstream",
        default=default_upstream,
        help=f"Target journal GitHub repository (default: {default_upstream})",
    )
    parser.add_argument(
        "--probe-links",
        action="store_true",
        help="Verify HTTP reachability of external code_url / data_url before submitting",
    )
    parser.add_argument(
        "--run-review",
        action="store_true",
        help="Run local AI/heuristic pre-review preview and display score summary before submitting",
    )
    parser.add_argument(
        "--trigger-rereview",
        action="store_true",
        help="If a PR already exists for this branch, post '/re-review' after pushing updates",
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="Only run local format, email, manuscript & link checks without pushing to GitHub",
    )
    args = parser.parse_args()

    src_dir = args.submission_dir.resolve()
    if not src_dir.is_dir():
        print(f"[Error] Directory not found: {src_dir}", file=sys.stderr)
        return 1

    submissions_root = (repo_root / "submissions").resolve()
    if src_dir.parent != submissions_root:
        target_dir = submissions_root / src_dir.name
        if target_dir.exists():
            shutil.rmtree(target_dir)
        shutil.copytree(src_dir, target_dir)
        sub_dir = target_dir
        print(f"==> Staged external folder into {sub_dir.relative_to(repo_root)}")
    else:
        sub_dir = src_dir

    rel_sub = sub_dir.relative_to(repo_root)

    print("==> [1/4] Validating metadata, author email, SHA-256 fingerprint, manuscript & citations...")
    val = validate_submission(sub_dir, config_path)
    if not val["valid"]:
        print("[Validation Failed] Please fix the following errors before submitting:", file=sys.stderr)
        for err in val["errors"]:
            print(f"  - {err}", file=sys.stderr)
        return 1
    for w in val.get("warnings", []):
        print(f"  [Warning] {w}")
    print(
        f"  ✓ Validation passed (Format: .{val['paper_format']}, Contact: {val['corresponding_email']}, "
        f"SHA-256: {val['manuscript_sha256'][:16]}...)."
    )

    print("==> [2/4] Checking external attachment links...")
    audit = run_code_audit(sub_dir, config_path, probe_network=args.probe_links)
    if audit["status"] == "broken_link":
        print(f"[Attachment Link Error] One or more attachment URLs are invalid or unreachable:\n{audit}", file=sys.stderr)
        return 1
    print(f"  ✓ Attachment link status: {audit['status']}")

    if args.run_review:
        print("==> [Preview] Running local AI/structural pre-review...")
        with tempfile.TemporaryDirectory(prefix="airesearch_preview_") as tmp:
            tmp_path = Path(tmp)
            val_p = tmp_path / "validation.json"
            aud_p = tmp_path / "audit.json"
            rev_json = tmp_path / "review.json"
            rev_md = tmp_path / "review.md"
            val_p.write_text(json.dumps(val, ensure_ascii=False, indent=2), encoding="utf-8")
            aud_p.write_text(json.dumps(audit, ensure_ascii=False, indent=2), encoding="utf-8")
            proc = run_cmd(
                [
                    sys.executable,
                    str(repo_root / "scripts" / "ai_reviewer.py"),
                    str(sub_dir),
                    "--config",
                    str(config_path),
                    "--validation-json",
                    str(val_p),
                    "--code-audit-json",
                    str(aud_p),
                    "--json-out",
                    str(rev_json),
                    "--md-out",
                    str(rev_md),
                ],
                cwd=repo_root,
                check=False,
            )
            if proc.returncode == 0 and rev_json.is_file():
                rep = json.loads(rev_json.read_text(encoding="utf-8"))
                print(
                    f"  ✓ Preview Score: {rep['overall_score']:.2f}/10 ({rep['decision']} / {rep['tier']}) "
                    f"[{rep['reviewer_model']}]"
                )
                if rep.get("major_issues"):
                    print("  ! Major issues flagged in preview:")
                    for m in rep["major_issues"]:
                        print(f"    - {m}")
            else:
                print(f"  [Warning] Local pre-review failed: {proc.stderr or proc.stdout}")

    if args.check_only:
        print("==> Pre-flight check succeeded (--check-only). Ready to submit!")
        return 0

    if shutil.which("gh") is None:
        print(
            "[Error] GitHub CLI (`gh`) is required for automated PR submission.\n"
            "Install `gh` and run `gh auth login`, or open a Pull Request / Issue on GitHub.",
            file=sys.stderr,
        )
        return 1

    auth = run_cmd(["gh", "auth", "status"], check=False)
    if auth.returncode != 0:
        print("[Error] Not logged into GitHub CLI. Run `gh auth login` first.", file=sys.stderr)
        return 1

    gh_user = run_cmd(["gh", "api", "user", "-q", ".login"]).stdout.strip()
    meta = load_yaml_file(sub_dir / "metadata.yaml")
    branch_name = f"submit/{sub_dir.name}"

    print(f"==> [3/4] Preparing branch '{branch_name}' under GitHub user '{gh_user}'...")
    if gh_user.lower() == args.upstream.split("/")[0].lower():
        push_remote = "origin"
        head_ref = branch_name
    else:
        run_cmd(["gh", "repo", "fork", args.upstream, "--remote=false"], cwd=repo_root, check=False)
        fork_slug = f"{gh_user}/{args.upstream.split('/')[1]}"
        proto = run_cmd(["gh", "config", "get", "-h", "github.com", "git_protocol"], check=False).stdout.strip()
        if proto == "ssh":
            fork_url = f"git@github.com:{fork_slug}.git"
        else:
            fork_url = f"https://github.com/{fork_slug}.git"
        remotes = run_cmd(["git", "remote"], cwd=repo_root).stdout.split()
        if "contributor-fork" in remotes:
            run_cmd(["git", "remote", "set-url", "contributor-fork", fork_url], cwd=repo_root)
        else:
            run_cmd(["git", "remote", "add", "contributor-fork", fork_url], cwd=repo_root)
        push_remote = "contributor-fork"
        head_ref = f"{gh_user}:{branch_name}"

    run_cmd(["git", "checkout", "-B", branch_name], cwd=repo_root)
    run_cmd(["git", "add", str(rel_sub)], cwd=repo_root)
    status = run_cmd(["git", "status", "--porcelain", str(rel_sub)], cwd=repo_root).stdout.strip()
    if status:
        run_cmd(
            ["git", "commit", "-m", f"submission: {meta.get('title', sub_dir.name)}"],
            cwd=repo_root,
        )

    print(f"==> [4/4] Pushing branch and opening/updating Pull Request to {args.upstream}...")
    run_cmd(["git", "push", "-u", push_remote, branch_name, "--force-with-lease"], cwd=repo_root)

    # Check whether an open PR already exists for this submission branch (idempotent revision workflow)
    existing_pr = run_cmd(
        [
            "gh",
            "pr",
            "list",
            "--repo",
            args.upstream,
            "--head",
            head_ref,
            "--base",
            "main",
            "--state",
            "open",
            "--json",
            "number,url",
        ],
        cwd=repo_root,
        check=False,
    )
    if existing_pr.returncode == 0 and existing_pr.stdout.strip():
        try:
            prs = json.loads(existing_pr.stdout)
        except Exception:
            prs = []
        if prs:
            pr_num = prs[0]["number"]
            pr_url = prs[0]["url"]
            print(f"\n🔄 Updated existing submission Pull Request #{pr_num}:\n{pr_url}")
            if args.trigger_rereview:
                run_cmd(
                    ["gh", "pr", "comment", str(pr_num), "--repo", args.upstream, "--body", "/re-review"],
                    cwd=repo_root,
                    check=False,
                )
                print("  ✓ Triggered `/re-review` on the existing Pull Request.")
            return 0

    authors_str = ", ".join(a.get("name", "Unknown") for a in (meta.get("authors") or []))
    att = meta.get("attachments") or {}
    cp = meta.get("copyright") or {}
    code_link = att.get("code_url") or "None"
    data_link = att.get("data_url") or "None"

    pr_body = (
        f"## 📄 AIResearch Manuscript Submission\n\n"
        f"- **Title**: {meta.get('title', '')}\n"
        f"- **Corresponding Email**: `{meta.get('corresponding_email', '')}`\n"
        f"- **Authors / AI Models**: {authors_str}\n"
        f"- **Copyright**: `© {cp.get('holder', 'The Author(s)')}` (`{cp.get('paper_license', 'CC-BY-NC-4.0')}`)\n"
        f"- **SHA-256 Priority Fingerprint**: `{val.get('manuscript_sha256', '')}`\n"
        f"- **Manuscript File**: `{rel_sub}/{meta.get('paper_file', '')}`\n"
        f"- **Discipline**: `{meta.get('discipline', '')}`\n"
        f"- **Autonomy Level**: `{meta.get('autonomy_level', '')}`\n"
        f"- **Code Attachment Link**: {code_link}\n"
        f"- **Data Attachment Link**: {data_link}\n\n"
        f"### Abstract\n{str(meta.get('abstract', '')).strip()}\n"
    )

    pr_proc = run_cmd(
        [
            "gh",
            "pr",
            "create",
            "--repo",
            args.upstream,
            "--base",
            "main",
            "--head",
            head_ref,
            "--title",
            f"[Submission] {meta.get('title', sub_dir.name)}",
            "--body",
            pr_body,
        ],
        cwd=repo_root,
        check=False,
    )
    if pr_proc.returncode != 0:
        print(pr_proc.stderr or pr_proc.stdout, file=sys.stderr)
        return pr_proc.returncode

    print(f"\n🎉 Submission Pull Request opened!\n{pr_proc.stdout.strip()}")
    print("The AIResearch peer-review bot will post scores and review comments on this PR automatically.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
