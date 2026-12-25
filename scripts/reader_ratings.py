#!/usr/bin/env python3
"""Anti-Abuse Reader Rating Engine for AIResearch.

Protects community reader ratings against vote stuffing, sockpuppets, self-rating,
copy-paste comment collusion, gibberish spam, and coordinated review bombing via 7 defense layers:
  1. Authenticated voter identity & 1-account-1-vote upsert (keyed by immutable user_id / salted IP hash).
  2. Sybil & bot blocking (minimum GitHub account age >= 30 days, bot type rejection, tiered trust weights).
  3. Author Conflict-of-Interest (self-rating) detection against paper metadata/PR submitter.
  4. Comment hygiene: Unicode NFKC + bidi/zero-width stripping, entropy/anti-gibberish guard,
     and cross-voter n-gram Jaccard copy-paste collusion rejection.
  5. Per-user daily velocity limit & per-article edit limit.
  6. Coordinated extreme-vote burst (brigading) detection & automatic weight dampening.
  7. Robust statistical aggregation (MAD outlier dampening + Bayesian shrinkage prior + cold-start
     confidence tiering + sub-dimension averages), strictly separated from AI Peer Review scores,
     plus moderator quarantine CLI with full audit trail.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import statistics
import sys
import unicodedata
from pathlib import Path
from typing import Any

from yaml_util import load_yaml_file as load_yaml

DEFAULT_RATING_CFG: dict[str, Any] = {
    "enabled": True,
    "scale_min": 1,
    "scale_max": 10,
    "min_comment_chars": 10,
    "max_comment_chars": 1000,
    "min_github_account_age_days": 30,
    "block_bot_accounts": True,
    "block_author_self_rating": True,
    "max_ratings_per_user_per_day": 10,
    "max_edits_per_article_per_user": 3,
    "min_votes_for_established_ranking": 3,
    "comment_collusion_jaccard_threshold": 0.85,
    "gateway_pow_difficulty_bits": 14,
    "gateway_max_ratings_per_ip_per_hour": 5,
    "gateway_max_ratings_per_subnet_per_hour": 10,
    "gateway_cooldown_seconds": 30,
    "bayesian_prior_mean": 7.5,
    "bayesian_prior_weight": 5.0,
    "outlier_mad_threshold": 2.5,
    "outlier_weight_factor": 0.35,
    "brigade_window_minutes": 60,
    "brigade_min_extreme_votes": 4,
    "brigade_weight_factor": 0.25,
}

RATING_SECTION_KEYWORDS: list[tuple[str, str]] = [
    ("article id", "article_id"),
    ("论文刊号", "article_id"),
    ("overall score", "score"),
    ("综合评分", "score"),
    ("clarity", "clarity_score"),
    ("可读性", "clarity_score"),
    ("usefulness", "usefulness_score"),
    ("启发", "usefulness_score"),
    ("reproducibility", "reproducibility_score"),
    ("复现价值", "reproducibility_score"),
    ("comment", "comment"),
    ("简短评语", "comment"),
]

# Strip zero-width, BOM, and bidirectional override characters used to evade spam filters or spoof UI text
INVISIBLE_CHARS_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]")


def load_rating_config(config_path: Path) -> dict[str, Any]:
    cfg = dict(DEFAULT_RATING_CFG)
    if config_path.is_file():
        full = load_yaml(config_path)
        if isinstance(full.get("reader_ratings"), dict):
            cfg.update(full["reader_ratings"])
    return cfg


def parse_iso_utc(ts: str) -> dt.datetime | None:
    raw = str(ts or "").strip()
    if not raw:
        return None
    try:
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        parsed = dt.datetime.fromisoformat(raw)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except Exception:
        return None


def sanitize_comment_text(raw_comment: str, max_chars: int = 1000) -> str:
    norm = unicodedata.normalize("NFKC", str(raw_comment or ""))
    norm = INVISIBLE_CHARS_RE.sub("", norm)
    norm = "".join(ch for ch in norm if ch.isprintable() or ch in ("\n", "\t", " "))
    return re.sub(r"\s+", " ", norm).strip()[:max_chars]


def validate_comment_quality(comment: str, min_chars: int = 10) -> tuple[bool, str]:
    """Reject empty, low-entropy gibberish, repeated-character, or pure-punctuation/digit spam comments."""
    if len(comment) < min_chars:
        return (
            False,
            f"Please include a substantive rating comment (>= {min_chars} chars) to prevent low-effort spam.",
        )

    compact = re.sub(r"\s+", "", comment)
    if len(compact) < min_chars:
        return False, "Comment contains mostly whitespace; please write substantive feedback."

    if re.search(r"(.)\1{5,}", compact):
        return False, "Comment rejected by anti-spam guard (excessive repeated characters)."

    # Require meaningful alphabetic or CJK content, not just digits/punctuation
    meaningful_chars = re.findall(r"[A-Za-z\u4e00-\u9fff]", compact)
    if len(meaningful_chars) < 6:
        return False, "Comment must contain substantive text rather than only numbers or symbols."

    unique_ratio_chars = set(compact.lower())
    if len(unique_ratio_chars) < 5:
        return False, "Comment rejected by anti-gibberish entropy guard (too few distinct characters)."

    return True, ""


def _char_trigrams(text: str) -> set[str]:
    norm = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", text.lower())
    if len(norm) < 3:
        return {norm} if norm else set()
    return {norm[i : i + 3] for i in range(len(norm) - 2)}


def detect_duplicate_comment_collusion(
    new_comment: str,
    voter_key: str,
    existing_ratings: list[dict[str, Any]],
    threshold: float = 0.85,
) -> tuple[bool, str]:
    """Reject copy-pasted or near-duplicate comments posted by different voter accounts on the same article."""
    new_grams = _char_trigrams(new_comment)
    if len(new_grams) < 4:
        return False, ""
    for item in existing_ratings:
        if str(item.get("voter_key", "")) == voter_key:
            continue
        other_grams = _char_trigrams(str(item.get("comment", "")))
        if not other_grams:
            continue
        union_len = len(new_grams | other_grams)
        if union_len == 0:
            continue
        jaccard = len(new_grams & other_grams) / union_len
        if jaccard >= threshold:
            return (
                True,
                f"Anti-collusion guard: comment is nearly identical ({jaccard:.0%}) to an existing rating on this article.",
            )
    return False, ""


def _extract_known_author_handles(pub_record: dict[str, Any]) -> set[str]:
    """Extract GitHub handles / emails / identifiers associated with the paper's authors to block self-rating."""
    handles: set[str] = set()
    meta = pub_record.get("metadata") or {}

    def _scan_text(text: str) -> None:
        for m in re.findall(r"@([A-Za-z0-9](?:[A-Za-z0-9\-]{0,38}))", text):
            handles.add(m.lower())

    for a in meta.get("authors") or []:
        if not isinstance(a, dict):
            continue
        for k in ("name", "affiliation", "github", "handle"):
            if a.get(k):
                val = str(a[k]).strip()
                _scan_text(val)
                if k in {"github", "handle"}:
                    handles.add(val.lstrip("@").lower())
        if a.get("email"):
            handles.add(str(a["email"]).strip().lower())

    corr_email = str(meta.get("corresponding_email") or pub_record.get("corresponding_email") or "").strip().lower()
    if corr_email:
        for part in re.split(r"[,，;；]+", corr_email):
            if part.strip():
                handles.add(part.strip())
    for raw_list in (meta.get("corresponding_emails"), pub_record.get("corresponding_emails")):
        if isinstance(raw_list, list):
            for ce in raw_list:
                if str(ce).strip():
                    handles.add(str(ce).strip().lower())

    disc = meta.get("ai_disclosure") or {}
    if isinstance(disc, dict):
        for v in disc.values():
            if isinstance(v, str):
                _scan_text(v)

    if pub_record.get("pr_author"):
        handles.add(str(pub_record["pr_author"]).strip().lstrip("@").lower())

    return handles


def evaluate_voter_eligibility(
    voter_profile: dict[str, Any],
    pub_record: dict[str, Any],
    cfg: dict[str, Any],
    now_utc: dt.datetime | None = None,
) -> tuple[bool, str, float, str]:
    """Check whether a voter is eligible and compute their trust weight and tier."""
    now = now_utc or dt.datetime.now(dt.timezone.utc)
    source = str(voter_profile.get("source", "github")).strip().lower()

    if source == "gateway":
        if bool(voter_profile.get("authenticated_github")):
            source = "github"
        else:
            return True, "", 0.60, "verified_gateway"

    acct_type = str(voter_profile.get("type", "User")).strip()
    if cfg.get("block_bot_accounts", True) and acct_type.lower() != "user":
        return False, f"Bot or non-human account ('{acct_type}') is not allowed to submit reader ratings.", 0.0, "blocked"

    login = str(voter_profile.get("login", "")).strip().lower()
    voter_email = str(voter_profile.get("email") or "").strip().lower()
    if not login:
        return False, "Missing authenticated GitHub username.", 0.0, "blocked"

    if cfg.get("block_author_self_rating", True):
        author_handles = _extract_known_author_handles(pub_record)
        if login in author_handles or (voter_email and voter_email in author_handles):
            return (
                False,
                f"Conflict of Interest: author/submitter account '@{login}' cannot rate their own paper.",
                0.0,
                "blocked",
            )

    min_age_days = int(cfg.get("min_github_account_age_days", 30))
    created_dt = parse_iso_utc(str(voter_profile.get("created_at", "")))
    if created_dt is None:
        return False, "Unable to verify GitHub account creation date (anti-Sybil guard).", 0.0, "blocked"

    age_days = (now - created_dt).total_seconds() / 86400.0
    if age_days < min_age_days:
        return (
            False,
            f"Anti-Sybil guard: GitHub account '@{login}' is {int(age_days)} days old "
            f"(minimum required: {min_age_days} days).",
            0.0,
            "blocked",
        )

    public_repos = int(voter_profile.get("public_repos") or 0)
    followers = int(voter_profile.get("followers") or 0)

    if public_repos == 0 and followers == 0:
        return True, "", 0.35, "low_activity"
    if age_days >= 365 and (public_repos >= 2 or followers >= 2):
        return True, "", 1.00, "trusted_senior"
    if age_days >= 90:
        return True, "", 0.75, "verified_regular"
    return True, "", 0.50, "verified_new"


def count_voter_ratings_last_24h(
    published_root: Path,
    voter_key: str,
    exclude_article_id: str | None = None,
    now_utc: dt.datetime | None = None,
) -> int:
    now = now_utc or dt.datetime.now(dt.timezone.utc)
    cutoff = now - dt.timedelta(hours=24)
    count = 0
    if not published_root.is_dir():
        return 0
    for pub_dir in published_root.iterdir():
        if not pub_dir.is_dir():
            continue
        if exclude_article_id and pub_dir.name == exclude_article_id:
            continue
        ledger_file = pub_dir / "reader_ratings.json"
        if not ledger_file.is_file():
            continue
        try:
            data = json.loads(ledger_file.read_text(encoding="utf-8"))
        except Exception:
            continue
        for entry in data.get("ratings") or []:
            if str(entry.get("voter_key", "")) == voter_key:
                ts = parse_iso_utc(str(entry.get("updated_at") or entry.get("created_at") or ""))
                if ts is not None and ts >= cutoff:
                    count += 1
                    break
    return count


def detect_brigading_burst(
    ratings: list[dict[str, Any]],
    cfg: dict[str, Any],
) -> set[str]:
    window_min = int(cfg.get("brigade_window_minutes", 60))
    min_votes = int(cfg.get("brigade_min_extreme_votes", 4))
    dampened: set[str] = set()

    for polarity in ("low", "high"):
        extreme_entries: list[tuple[dt.datetime, str]] = []
        for r in ratings:
            score = float(r.get("score", 0.0))
            is_extreme = (score <= 2.0) if polarity == "low" else (score >= 9.5)
            trust = float(r.get("trust_weight", 1.0))
            if is_extreme and trust < 0.9:
                ts = parse_iso_utc(str(r.get("updated_at") or r.get("created_at") or ""))
                if ts is not None:
                    extreme_entries.append((ts, str(r.get("voter_key", ""))))

        extreme_entries.sort(key=lambda x: x[0])
        left = 0
        for right in range(len(extreme_entries)):
            while (extreme_entries[right][0] - extreme_entries[left][0]).total_seconds() > window_min * 60:
                left += 1
            if (right - left + 1) >= min_votes:
                for k in range(left, right + 1):
                    dampened.add(extreme_entries[k][1])

    return dampened


def aggregate_ratings(
    ratings: list[dict[str, Any]],
    cfg: dict[str, Any],
    prior_mean_override: float | None = None,
    rejected_attempts: int = 0,
) -> dict[str, Any]:
    """Compute transparent raw statistics, subscore averages, confidence level, and anti-abuse protected score."""
    scale_min = int(cfg.get("scale_min", 1))
    scale_max = int(cfg.get("scale_max", 10))
    min_established = int(cfg.get("min_votes_for_established_ranking", 3))
    histogram = {str(s): 0 for s in range(scale_min, scale_max + 1)}

    if not ratings:
        return {
            "count": 0,
            "confidence_level": "none",
            "min_votes_for_established": min_established,
            "raw_mean": None,
            "median": None,
            "protected_score": None,
            "effective_weight": 0.0,
            "prior_mean": round(
                float(prior_mean_override if prior_mean_override is not None else cfg.get("bayesian_prior_mean", 7.5)), 2
            ),
            "prior_weight": float(cfg.get("bayesian_prior_weight", 5.0)),
            "subscore_averages": {},
            "histogram": histogram,
            "anomaly_flags": [],
            "dampened_count": 0,
            "rejected_attempts": int(rejected_attempts),
        }

    scores = [max(float(scale_min), min(float(scale_max), float(r["score"]))) for r in ratings]
    for sc in scores:
        bucket = str(int(round(sc)))
        if bucket in histogram:
            histogram[bucket] += 1

    raw_mean = statistics.mean(scores)
    med = statistics.median(scores)

    mad_thresh = float(cfg.get("outlier_mad_threshold", 2.5))
    outlier_factor = float(cfg.get("outlier_weight_factor", 0.35))
    brigade_factor = float(cfg.get("brigade_weight_factor", 0.25))

    mad = statistics.median([abs(x - med) for x in scores]) if len(scores) >= 5 else 0.0
    robust_sigma = max(1.4826 * mad, 0.5) if len(scores) >= 5 else 999.0

    brigaded_keys = detect_brigading_burst(ratings, cfg)
    anomaly_flags: list[str] = []
    if brigaded_keys:
        anomaly_flags.append("burst_extreme_dampened")

    weighted_sum = 0.0
    eff_weight_sum = 0.0
    dampened_count = 0
    sub_weighted: dict[str, list[tuple[float, float]]] = {"clarity": [], "usefulness": [], "reproducibility": []}

    for r, sc in zip(ratings, scores):
        w = max(0.05, min(1.0, float(r.get("trust_weight", 0.6))))
        is_dampened = False
        if len(scores) >= 5 and abs(sc - med) > mad_thresh * robust_sigma:
            w *= outlier_factor
            is_dampened = True
        if str(r.get("voter_key", "")) in brigaded_keys:
            w *= brigade_factor
            is_dampened = True
        if is_dampened:
            dampened_count += 1
        weighted_sum += w * sc
        eff_weight_sum += w

        subs = r.get("subscores") or {}
        if isinstance(subs, dict):
            for k in sub_weighted:
                if subs.get(k) is not None:
                    try:
                        sv = max(float(scale_min), min(float(scale_max), float(subs[k])))
                        sub_weighted[k].append((sv, w))
                    except Exception:
                        pass

    if dampened_count > 0 and "outlier_dampened" not in anomaly_flags and not brigaded_keys:
        anomaly_flags.append("outlier_dampened")

    subscore_averages: dict[str, dict[str, Any]] = {}
    for k, pairs in sub_weighted.items():
        if pairs:
            w_tot = sum(wt for _, wt in pairs)
            avg_val = sum(v * wt for v, wt in pairs) / w_tot if w_tot > 0 else 0.0
            subscore_averages[k] = {"mean": round(avg_val, 2), "count": len(pairs)}

    prior_mean = float(prior_mean_override if prior_mean_override is not None else cfg.get("bayesian_prior_mean", 7.5))
    prior_weight = float(cfg.get("bayesian_prior_weight", 5.0))
    protected_score = (prior_weight * prior_mean + weighted_sum) / (prior_weight + eff_weight_sum)
    confidence_level = "established" if len(ratings) >= min_established else "provisional"

    return {
        "count": len(ratings),
        "confidence_level": confidence_level,
        "min_votes_for_established": min_established,
        "raw_mean": round(raw_mean, 2),
        "median": round(med, 2),
        "protected_score": round(protected_score, 2),
        "effective_weight": round(eff_weight_sum, 2),
        "prior_mean": round(prior_mean, 2),
        "prior_weight": round(prior_weight, 2),
        "subscore_averages": subscore_averages,
        "histogram": histogram,
        "anomaly_flags": anomaly_flags,
        "dampened_count": dampened_count,
        "rejected_attempts": int(rejected_attempts),
    }


def load_article_ratings_ledger(pub_dir: Path) -> dict[str, Any]:
    ledger_path = pub_dir / "reader_ratings.json"
    if ledger_path.is_file():
        try:
            data = json.loads(ledger_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {
        "article_id": pub_dir.name,
        "updated_at": "",
        "rejected_attempts": 0,
        "moderation_log": [],
        "summary": {},
        "ratings": [],
    }


def upsert_reader_rating(
    published_root: Path,
    article_id: str,
    voter_profile: dict[str, Any],
    score: float,
    comment: str,
    config_path: Path,
    subscores: dict[str, float] | None = None,
    now_utc: dt.datetime | None = None,
    record_rejected_to_disk: bool = True,
) -> dict[str, Any]:
    """Validate voter against all anti-abuse rules, upsert rating into ledger, and recompute summary."""
    now = now_utc or dt.datetime.now(dt.timezone.utc)
    now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    cfg = load_rating_config(config_path)

    pub_dir = published_root / article_id
    rec_path = pub_dir / "publication_record.json"
    if not pub_dir.is_dir() or not rec_path.is_file():
        return {"accepted": False, "error": f"Published article '{article_id}' not found."}

    pub_rec = json.loads(rec_path.read_text(encoding="utf-8"))
    if pub_rec.get("status") == "retracted":
        return {"accepted": False, "error": f"Article '{article_id}' has been retracted and is closed for ratings."}

    s_min = float(cfg.get("scale_min", 1))
    s_max = float(cfg.get("scale_max", 10))
    try:
        numeric_score = round(float(score), 1)
    except Exception:
        return {"accepted": False, "error": "Invalid numeric score."}
    if numeric_score < s_min or numeric_score > s_max:
        return {"accepted": False, "error": f"Score must be between {int(s_min)} and {int(s_max)}."}

    clean_comment = sanitize_comment_text(comment, max_chars=int(cfg.get("max_comment_chars", 1000)))
    ok_comment, comment_err = validate_comment_quality(clean_comment, min_chars=int(cfg.get("min_comment_chars", 10)))
    if not ok_comment:
        return {"accepted": False, "error": comment_err}

    ledger = load_article_ratings_ledger(pub_dir)
    ledger_path = pub_dir / "reader_ratings.json"

    def _bump_rejected() -> None:
        if not record_rejected_to_disk:
            return
        ledger["rejected_attempts"] = int(ledger.get("rejected_attempts", 0)) + 1
        ledger["updated_at"] = now_iso
        ledger["summary"] = aggregate_ratings(
            ledger.get("ratings") or [],
            cfg,
            rejected_attempts=ledger["rejected_attempts"],
        )
        ledger_path.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    allowed, reject_reason, trust_weight, trust_tier = evaluate_voter_eligibility(
        voter_profile, pub_rec, cfg, now_utc=now
    )
    if not allowed:
        _bump_rejected()
        return {"accepted": False, "error": reject_reason, "trust_tier": trust_tier}

    source = str(voter_profile.get("source", "github")).lower()
    if source == "github" and voter_profile.get("id"):
        voter_key = f"gh:{voter_profile['id']}"
        display_name = f"@{voter_profile.get('login', 'reader')}"
    elif voter_profile.get("voter_key"):
        voter_key = str(voter_profile["voter_key"])
        display_name = sanitize_comment_text(str(voter_profile.get("display_name") or "Verified Reader"), max_chars=36)
    else:
        raw_id = str(voter_profile.get("login") or "anon")
        voter_key = "id:" + hashlib.sha256(raw_id.encode("utf-8")).hexdigest()[:16]
        display_name = sanitize_comment_text(raw_id, max_chars=36)

    # Reject copy-pasted / near-duplicate comments across different accounts on the same article
    ratings_list: list[dict[str, Any]] = list(ledger.get("ratings") or [])
    is_collusion, collusion_err = detect_duplicate_comment_collusion(
        clean_comment,
        voter_key,
        ratings_list,
        threshold=float(cfg.get("comment_collusion_jaccard_threshold", 0.85)),
    )
    if is_collusion:
        _bump_rejected()
        return {"accepted": False, "error": collusion_err}

    max_daily = int(cfg.get("max_ratings_per_user_per_day", 10))
    recent_count = count_voter_ratings_last_24h(published_root, voter_key, exclude_article_id=article_id, now_utc=now)
    if recent_count >= max_daily:
        _bump_rejected()
        return {
            "accepted": False,
            "error": f"Rate limit exceeded: max {max_daily} distinct articles rated per 24 hours.",
        }

    existing_idx = next((i for i, r in enumerate(ratings_list) if str(r.get("voter_key")) == voter_key), None)
    max_edits = int(cfg.get("max_edits_per_article_per_user", 3))

    clean_subscores: dict[str, float] = {}
    if isinstance(subscores, dict):
        for k in ("clarity", "usefulness", "reproducibility"):
            if subscores.get(k) is not None and str(subscores.get(k)).strip() != "":
                try:
                    sv = round(max(s_min, min(s_max, float(subscores[k]))), 1)
                    clean_subscores[k] = sv
                except Exception:
                    pass

    action = "created"
    if existing_idx is not None:
        prev = ratings_list[existing_idx]
        edit_count = int(prev.get("edit_count", 0))
        if edit_count >= max_edits:
            return {
                "accepted": False,
                "error": f"Maximum edit limit ({max_edits}) reached for your rating on {article_id}.",
            }
        ratings_list[existing_idx] = {
            **prev,
            "display_name": display_name,
            "score": numeric_score,
            "subscores": clean_subscores,
            "comment": clean_comment,
            "trust_weight": trust_weight,
            "trust_tier": trust_tier,
            "source": source,
            "updated_at": now_iso,
            "edit_count": edit_count + 1,
        }
        action = "updated"
    else:
        ratings_list.append(
            {
                "voter_key": voter_key,
                "display_name": display_name,
                "score": numeric_score,
                "subscores": clean_subscores,
                "comment": clean_comment,
                "trust_weight": trust_weight,
                "trust_tier": trust_tier,
                "source": source,
                "created_at": now_iso,
                "updated_at": now_iso,
                "edit_count": 0,
            }
        )

    summary = aggregate_ratings(
        ratings_list,
        cfg,
        rejected_attempts=int(ledger.get("rejected_attempts", 0)),
    )
    ledger["article_id"] = article_id
    ledger["updated_at"] = now_iso
    ledger["ratings"] = ratings_list
    ledger["summary"] = summary
    ledger_path.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return {
        "accepted": True,
        "action": action,
        "article_id": article_id,
        "display_name": display_name,
        "score": numeric_score,
        "trust_weight": trust_weight,
        "trust_tier": trust_tier,
        "summary": summary,
    }


def moderate_remove_voter(
    published_root: Path,
    article_id: str,
    voter_key: str,
    reason: str,
    config_path: Path,
    moderator: str = "AIResearch Editorial Board",
) -> dict[str, Any]:
    """Remove/quarantine a confirmed spam or abusive rating with a permanent moderation audit log."""
    pub_dir = published_root / article_id
    ledger = load_article_ratings_ledger(pub_dir)
    ledger_path = pub_dir / "reader_ratings.json"
    ratings_list = list(ledger.get("ratings") or [])
    kept = [r for r in ratings_list if str(r.get("voter_key", "")) != voter_key]
    removed_count = len(ratings_list) - len(kept)
    if removed_count == 0:
        return {"removed": False, "error": f"Voter '{voter_key}' not found in {article_id} ratings."}

    now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    cfg = load_rating_config(config_path)
    mod_log = list(ledger.get("moderation_log") or [])
    mod_log.append(
        {
            "timestamp": now_iso,
            "action": "remove_voter",
            "voter_key": voter_key,
            "reason": reason.strip(),
            "moderator": moderator,
        }
    )
    ledger["ratings"] = kept
    ledger["moderation_log"] = mod_log
    ledger["rejected_attempts"] = int(ledger.get("rejected_attempts", 0)) + removed_count
    ledger["updated_at"] = now_iso
    ledger["summary"] = aggregate_ratings(kept, cfg, rejected_attempts=ledger["rejected_attempts"])
    ledger_path.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return {"removed": True, "removed_count": removed_count, "summary": ledger["summary"]}


def parse_rating_issue_body(body: str) -> dict[str, str]:
    pattern = re.compile(r"^###\s+(.+?)\s*$", flags=re.MULTILINE)
    matches = list(pattern.finditer(body or ""))
    out: dict[str, str] = {}
    for idx, m in enumerate(matches):
        heading = m.group(1).strip().lower()
        start = m.end()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(body)
        val = body[start:end].strip()
        if val == "_No response_":
            val = ""
        key = heading
        for needle, mapped in RATING_SECTION_KEYWORDS:
            if needle in heading:
                key = mapped
                break
        out[key] = val
    return out


def _extract_leading_number(raw: str) -> float | None:
    m = re.search(r"(\d+(?:\.\d+)?)", str(raw or ""))
    return float(m.group(1)) if m else None


def main() -> int:
    parser = argparse.ArgumentParser(description="AIResearch Anti-Abuse Reader Rating Engine CLI.")
    parser.add_argument("--config", type=Path, default=Path("config/journal_config.yaml"))
    sub = parser.add_subparsers(dest="command", required=True)

    p_in = sub.add_parser("intake-issue", help="Process a reader-rating GitHub Issue with full anti-abuse verification")
    p_in.add_argument("--issue-json", type=Path, required=True)
    p_in.add_argument("--user-json", type=Path, required=True, help="GitHub /users/<login> JSON payload")
    p_in.add_argument("--out-result", type=Path, required=True)

    p_sum = sub.add_parser("summary", help="Print aggregated anti-abuse rating summary for an article")
    p_sum.add_argument("article_id")

    p_mod = sub.add_parser("moderate", help="Quarantine/remove an abusive or spam voter from an article ledger")
    p_mod.add_argument("article_id")
    p_mod.add_argument("--remove-voter", required=True, help="voter_key to remove (e.g. gh:12345 or gw:...)")
    p_mod.add_argument("--reason", required=True)
    p_mod.add_argument("--moderator", default="AIResearch Editorial Board")

    args = parser.parse_args()
    cfg_full = load_yaml(args.config)
    published_root = Path(cfg_full["submission"]["published_dir"])
    if not published_root.is_absolute():
        published_root = args.config.resolve().parent.parent / published_root

    if args.command == "summary":
        ledger = load_article_ratings_ledger(published_root / args.article_id)
        summary = aggregate_ratings(
            ledger.get("ratings") or [],
            load_rating_config(args.config),
            rejected_attempts=int(ledger.get("rejected_attempts", 0)),
        )
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    if args.command == "moderate":
        res = moderate_remove_voter(
            published_root,
            args.article_id,
            args.remove_voter,
            args.reason,
            args.config,
            moderator=args.moderator,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0 if res.get("removed") else 1

    issue = json.loads(args.issue_json.read_text(encoding="utf-8"))
    user_data = json.loads(args.user_json.read_text(encoding="utf-8"))
    fields = parse_rating_issue_body(issue.get("body") or "")

    article_id = str(fields.get("article_id") or "").strip().upper()
    if not article_id:
        m_id = re.search(r"(AIR-\d{4}-\d{4})", str(issue.get("title") or ""), re.I)
        article_id = m_id.group(1).upper() if m_id else ""

    score_val = _extract_leading_number(fields.get("score", ""))
    subscores = {
        "clarity": _extract_leading_number(fields.get("clarity_score", "")),
        "usefulness": _extract_leading_number(fields.get("usefulness_score", "")),
        "reproducibility": _extract_leading_number(fields.get("reproducibility_score", "")),
    }

    voter_profile = {
        "source": "github",
        "id": user_data.get("id") or (issue.get("user") or {}).get("id"),
        "login": user_data.get("login") or (issue.get("user") or {}).get("login"),
        "type": user_data.get("type") or (issue.get("user") or {}).get("type") or "User",
        "created_at": user_data.get("created_at", ""),
        "public_repos": user_data.get("public_repos", 0),
        "followers": user_data.get("followers", 0),
        "email": user_data.get("email") or "",
    }

    if not article_id or score_val is None:
        result: dict[str, Any] = {
            "accepted": False,
            "article_id": article_id,
            "error": "Missing valid Article ID (e.g. AIR-2026-0001) or numeric score (1-10).",
        }
    else:
        result = upsert_reader_rating(
            published_root=published_root,
            article_id=article_id,
            voter_profile=voter_profile,
            score=score_val,
            comment=fields.get("comment", ""),
            config_path=args.config,
            subscores=subscores,
        )

    args.out_result.parent.mkdir(parents=True, exist_ok=True)
    args.out_result.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
