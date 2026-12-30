#!/usr/bin/env python3
"""Editorial governance CLI for AIResearch: retraction, reinstatement, corrigendum,
and cryptographic SHA-256 manuscript integrity verification (COPYRIGHT_POLICY.md Section 5)."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

from yaml_util import load_yaml_file as load_yaml


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _load_record(published_root: Path, article_id: str) -> tuple[Path, dict[str, Any]]:
    rec_path = published_root / article_id / "publication_record.json"
    if not rec_path.is_file():
        raise FileNotFoundError(f"Published article not found: {article_id} ({rec_path})")
    return rec_path, json.loads(rec_path.read_text(encoding="utf-8"))


def _save_record(rec_path: Path, record: dict[str, Any]) -> None:
    rec_path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def retract_article(
    published_root: Path,
    article_id: str,
    reason: str,
    dispute_issue: int | None = None,
    editor: str = "AIResearch Editorial Board",
) -> dict[str, Any]:
    rec_path, rec = _load_record(published_root, article_id)
    now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rec["status"] = "retracted"
    rec["updated_at"] = now_iso
    rec["retraction"] = {
        "retracted_at": now_iso,
        "reason": reason.strip(),
        "dispute_issue": dispute_issue,
        "decided_by": editor,
    }
    _save_record(rec_path, rec)
    return rec


def reinstate_article(
    published_root: Path,
    article_id: str,
    reason: str,
    editor: str = "AIResearch Editorial Board",
) -> dict[str, Any]:
    rec_path, rec = _load_record(published_root, article_id)
    now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rec["status"] = "published"
    rec["updated_at"] = now_iso
    rec["retraction"] = None
    corrigenda = list(rec.get("corrigenda") or [])
    corrigenda.append(
        {
            "date": now_iso,
            "type": "reinstatement",
            "note": reason.strip(),
            "recorded_by": editor,
        }
    )
    rec["corrigenda"] = corrigenda
    _save_record(rec_path, rec)
    return rec


def add_corrigendum(
    published_root: Path,
    article_id: str,
    note: str,
    editor: str = "AIResearch Editorial Board",
) -> dict[str, Any]:
    rec_path, rec = _load_record(published_root, article_id)
    now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rec["updated_at"] = now_iso
    corrigenda = list(rec.get("corrigenda") or [])
    corrigenda.append(
        {
            "date": now_iso,
            "type": "corrigendum",
            "note": note.strip(),
            "recorded_by": editor,
        }
    )
    rec["corrigenda"] = corrigenda
    _save_record(rec_path, rec)
    return rec


def verify_article(
    published_root: Path,
    article_id: str,
    candidate_file: Path | None = None,
) -> dict[str, Any]:
    rec_path, rec = _load_record(published_root, article_id)
    art_dir = rec_path.parent
    base_sha = str(rec.get("manuscript_sha256") or "").strip().lower()
    corrections = [c for c in (rec.get("corrections") or []) if isinstance(c, dict)]
    latest_corr_sha = str(corrections[-1].get("manuscript_sha256") or "").strip().lower() if corrections else ""
    recorded_sha = latest_corr_sha or base_sha
    effective_version = max(
        [int(rec.get("version", 1))] + [int(c.get("version", 1)) for c in corrections if c.get("version")]
    )
    paper_rel = str((rec.get("metadata") or {}).get("paper_file", "paper.md")).strip()
    archived_path = art_dir / paper_rel
    archived_sha = compute_sha256(archived_path) if archived_path.is_file() else ""

    valid_archive_shas = {s for s in (recorded_sha, base_sha) if s}
    archive_intact = bool(archived_sha and archived_sha in valid_archive_shas)
    candidate_sha = ""
    candidate_match: bool | None = None
    matched_version: int | None = None

    if candidate_file is not None:
        if not candidate_file.is_file():
            raise FileNotFoundError(f"Candidate file not found: {candidate_file}")
        candidate_sha = compute_sha256(candidate_file)
        if candidate_sha == recorded_sha:
            candidate_match = True
            matched_version = effective_version
        elif base_sha and candidate_sha == base_sha:
            candidate_match = True
            matched_version = 1
        else:
            for item in (rec.get("version_history") or []) + corrections:
                if str(item.get("manuscript_sha256", "")).lower() == candidate_sha:
                    candidate_match = True
                    matched_version = int(item.get("version", 1))
                    break
            if candidate_match is None:
                candidate_match = False

    return {
        "article_id": article_id,
        "status": rec.get("status", "published"),
        "version": effective_version,
        "recorded_sha256": recorded_sha,
        "archived_file": str(archived_path),
        "archived_sha256": archived_sha,
        "archive_intact": archive_intact,
        "candidate_file": str(candidate_file) if candidate_file else None,
        "candidate_sha256": candidate_sha or None,
        "candidate_match": candidate_match,
        "matched_version": matched_version,
        "verified": archive_intact and (candidate_match is not False),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="AIResearch editorial governance & SHA-256 verification CLI.")
    parser.add_argument("--config", type=Path, default=Path("config/journal_config.yaml"))
    parser.add_argument("--docs-dir", type=Path, default=Path("docs"))
    parser.add_argument("--rebuild-catalog", action="store_true", help="Rebuild docs/ catalog after editorial action")

    sub = parser.add_subparsers(dest="command", required=True)

    p_ret = sub.add_parser("retract", help="Retract a published paper (IP dispute or scientific misconduct)")
    p_ret.add_argument("article_id")
    p_ret.add_argument("--reason", required=True)
    p_ret.add_argument("--dispute-issue", type=int, default=None)
    p_ret.add_argument("--editor", default="AIResearch Editorial Board")

    p_rein = sub.add_parser("reinstate", help="Reinstate a previously retracted paper")
    p_rein.add_argument("article_id")
    p_rein.add_argument("--reason", required=True)
    p_rein.add_argument("--editor", default="AIResearch Editorial Board")

    p_corr = sub.add_parser("corrigendum", help="Append an official corrigendum/erratum notice")
    p_corr.add_argument("article_id")
    p_corr.add_argument("--note", required=True)
    p_corr.add_argument("--editor", default="AIResearch Editorial Board")

    p_ver = sub.add_parser("verify", help="Verify SHA-256 cryptographic priority proof for a published paper")
    p_ver.add_argument("article_id")
    p_ver.add_argument("--file", type=Path, default=None, help="Optional local file to compare against published SHA-256")

    p_rerev = sub.add_parser("re-review", help="Re-run the AI reviewer on one or all published articles while preserving archival provenance")
    p_rerev.add_argument("article_id", help="Target AIR-YYYY-NNNN article ID, or 'ALL' to re-review every active published article")
    p_rerev.add_argument("--probe-network", action="store_true", help="Probe external attachment links during re-review")
    p_rerev.add_argument("--pr-number", type=int, default=None, help="Optionally backfill pr_number if missing")
    p_rerev.add_argument("--dry-run", action="store_true", help="Force offline structural pre-screener")

    args = parser.parse_args()
    cfg = load_yaml(args.config)
    published_root = Path(cfg["submission"]["published_dir"])

    if args.command == "retract":
        rec = retract_article(published_root, args.article_id, args.reason, args.dispute_issue, args.editor)
        print(f"[Editorial] Retracted {args.article_id}: {rec['retraction']['reason']}")
    elif args.command == "reinstate":
        reinstate_article(published_root, args.article_id, args.reason, args.editor)
        print(f"[Editorial] Reinstated {args.article_id}")
    elif args.command == "corrigendum":
        add_corrigendum(published_root, args.article_id, args.note, args.editor)
        print(f"[Editorial] Added corrigendum to {args.article_id}")
    elif args.command == "verify":
        res = verify_article(published_root, args.article_id, args.file)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0 if res["verified"] else 1
    elif args.command == "re-review":
        import subprocess
        import tempfile

        if args.article_id.upper() == "ALL":
            target_ids = sorted(
                p.name for p in published_root.iterdir()
                if p.is_dir() and (p / "publication_record.json").is_file()
            )
        else:
            target_ids = [aid.strip() for aid in args.article_id.split(",") if aid.strip()]

        scripts_dir = Path(__file__).resolve().parent
        for target_id in target_ids:
            rec_path, rec = _load_record(published_root, target_id)
            if rec.get("status") == "retracted" and args.article_id.upper() == "ALL":
                print(f"[Editorial] Skipping retracted article {target_id}")
                continue
            art_dir = rec_path.parent
            with tempfile.TemporaryDirectory(prefix="airesearch_rereview_") as tmp:
                tmp_p = Path(tmp)
                val_p = tmp_p / "val.json"
                aud_p = tmp_p / "aud.json"
                rev_p = tmp_p / "rev.json"
                md_p = tmp_p / "rev.md"
                subprocess.run(
                    [
                        sys.executable,
                        str(scripts_dir / "validate_submission.py"),
                        str(art_dir),
                        "--config",
                        str(args.config),
                        "--exclude-article-id",
                        target_id,
                        "--json-out",
                        str(val_p),
                    ],
                    check=False,
                )
                old_att = (rec.get("review") or {}).get("attachment_audit") or {}
                meta_yaml_path = art_dir / "metadata.yaml"
                cur_meta = load_yaml(meta_yaml_path) if meta_yaml_path.is_file() else (rec.get("metadata") or {})
                cur_att = (cur_meta.get("attachments") or {}) if isinstance(cur_meta, dict) else {}
                reuse_verified = (
                    not args.probe_network
                    and old_att.get("status") == "link_verified"
                    and str(old_att.get("code_url") or "") == str(cur_att.get("code_url") or "")
                    and str(old_att.get("data_url") or "") == str(cur_att.get("data_url") or "")
                    and str(old_att.get("metrics_url") or "") == str(cur_att.get("metrics_url") or "")
                    and str(old_att.get("structured_data_url") or "") == str(cur_att.get("structured_data_url") or "")
                    and str(old_att.get("schema_or_api_url") or "") == str(cur_att.get("schema_or_api_url") or "")
                )
                if reuse_verified:
                    aud_p.write_text(json.dumps(old_att, ensure_ascii=False, indent=2), encoding="utf-8")
                else:
                    aud_cmd = [
                        sys.executable,
                        str(scripts_dir / "run_code_audit.py"),
                        str(art_dir),
                        "--config",
                        str(args.config),
                        "--json-out",
                        str(aud_p),
                    ]
                    if args.probe_network:
                        aud_cmd.append("--probe-network")
                    subprocess.run(aud_cmd, check=True)
                rev_cmd = [
                    sys.executable,
                    str(scripts_dir / "ai_reviewer.py"),
                    str(art_dir),
                    "--config",
                    str(args.config),
                    "--validation-json",
                    str(val_p),
                    "--code-audit-json",
                    str(aud_p),
                    "--json-out",
                    str(rev_p),
                    "--md-out",
                    str(md_p),
                ]
                if args.dry_run:
                    rev_cmd.append("--dry-run")
                subprocess.run(rev_cmd, check=True)
                new_review = json.loads(rev_p.read_text(encoding="utf-8"))

            prev_review = rec.get("review")
            if isinstance(prev_review, dict) and prev_review.get("reviewed_at"):
                hist = list(rec.get("review_history") or [])
                hist.append(
                    {
                        "reviewed_at": prev_review.get("reviewed_at", ""),
                        "review_mode": prev_review.get("review_mode", ""),
                        "reviewer_model": prev_review.get("reviewer_model", ""),
                        "overall_score": prev_review.get("overall_score", 0.0),
                        "decision": prev_review.get("decision", ""),
                        "contribution_tier": prev_review.get("contribution_tier", ""),
                    }
                )
                rec["review_history"] = hist[-20:]
            rec["review"] = new_review
            rec["updated_at"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            if args.pr_number is not None and len(target_ids) == 1:
                rec["pr_number"] = args.pr_number
            _save_record(rec_path, rec)
            print(
                f"[Editorial] Re-reviewed {target_id}: Score={new_review['overall_score']:.2f}/10 "
                f"({new_review['decision']} / {new_review.get('contribution_tier') or new_review['tier']}) "
                f"[{new_review['reviewer_model']}]"
            )

    if args.rebuild_catalog:
        from build_catalog import build_catalog

        build_catalog(args.config, args.docs_dir)

    return 0


if __name__ == "__main__":
    sys.exit(main())
