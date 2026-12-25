#!/usr/bin/env python3
"""Aggregate authenticated GitHub issue-form ratings into a public, identity-free JSON file.

One eligible vote per GitHub account and article. Accounts younger than the configured
age threshold are excluded. The public aggregate uses a median and hides the score
until enough eligible votes exist. Raw user identities remain in public GitHub issues,
not in the generated aggregate file.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import urllib.error
import statistics
import urllib.request
from pathlib import Path

REPO = "l1Ha/AIResearch"
ISSUE_TITLE = "[Reader Rating]"
ARTICLE_RE = re.compile(r"^AIR-[0-9]{4}-[0-9]{4}$")
AGE_DAYS = 30
MIN_VOTES = 10
MIN_VOTE_DAYS = 3
DAILY_ACCOUNT_VOTE_CAP = 10
SCORE_RE = re.compile(r"^([1-5])(?:\s*[-–—:].*)?$")


def title_matches_article(title: str, article_id: str) -> bool:
    prefix = ISSUE_TITLE
    title = title.strip()
    if not title.startswith(prefix):
        return False
    suffix = title[len(prefix):].strip()
    return not suffix or suffix == article_id or suffix == "AIR-YYYY-NNNN"


def parse_form_body(body: str) -> tuple[str, int] | None:
    """Parse the stable GitHub issue-form headings, rejecting ambiguous input."""
    fields = {}
    current = None
    for line in body.splitlines():
        m = re.match(r"^###\s+(.+?)\s*$", line)
        if m:
            current = m.group(1).strip().lower()
            if current in fields:
                return None
            fields[current] = []
        elif current is not None:
            fields[current].append(line.strip())
    article_raw = " ".join(fields.get("article id", [])).strip()
    score_raw = " ".join(fields.get("score", [])).strip()
    if not ARTICLE_RE.fullmatch(article_raw):
        return None
    match = SCORE_RE.fullmatch(score_raw)
    if not match:
        return None
    return article_raw, int(match.group(1))


def parse_created_at(value: str) -> dt.datetime | None:
    try:
        parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=dt.timezone.utc)
    except (AttributeError, TypeError, ValueError):
        return None


def account_age_eligible(created_at: str, now: dt.datetime) -> bool:
    created = parse_created_at(created_at)
    if not created or created > now:
        return False
    return now - created >= dt.timedelta(days=AGE_DAYS)


def aggregate_issues(issues, accounts, now, known_article_ids):
    """Count the earliest eligible vote per paper, using GitHub numeric IDs."""
    candidates = []
    for issue in issues:
        user = issue.get("user") or {}
        account_id = user.get("id")
        created = parse_created_at(issue.get("created_at"))
        number = issue.get("number")
        if (issue.get("pull_request") or issue.get("state") != "open" or user.get("type") != "User"
                or type(number) is not int or type(account_id) is not int
                or created is None or created > now or account_id not in accounts
                or issue.get("last_edited_at") is not None):
            continue
        if not account_age_eligible(accounts[account_id].isoformat(), created):
            continue
        parsed = parse_form_body(str(issue.get("body") or ""))
        if parsed is None:
            continue
        article, score = parsed
        if article not in known_article_ids or not title_matches_article(str(issue.get("title", "")), article):
            continue
        if any(label.get("name") == "rating-excluded" for label in issue.get("labels", [])):
            continue
        candidates.append((created, number, account_id, article, score))

    activity = {}
    ballots = {}
    seen = set()
    for created, _, account_id, article, score in sorted(candidates):
        key = (account_id, article)
        if key in seen:
            continue
        recent = [date for date in activity.get(account_id, [])
                  if created - date < dt.timedelta(hours=24)]
        if len(recent) >= DAILY_ACCOUNT_VOTE_CAP:
            continue
        seen.add(key)
        activity[account_id] = recent + [created]
        ballots.setdefault(article, []).append((score, created))

    papers = {}
    for article, entries in sorted(ballots.items()):
        votes = [score for score, _ in entries]
        days = {created.astimezone(dt.timezone.utc).date() for _, created in entries}
        ready = len(votes) >= MIN_VOTES and len(days) >= MIN_VOTE_DAYS
        papers[article] = {
            "status": "published" if ready else "collecting",
            "count": len(votes),
            "active_days": len(days),
            "median": statistics.median(votes) if ready else None,
            "distribution": {str(i): votes.count(i) for i in range(1, 6)} if ready else None,
        }
    return {"schema_version": 1, "generated_at": now.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "min_votes": MIN_VOTES, "min_vote_days": MIN_VOTE_DAYS,
            "account_age_days": AGE_DAYS, "daily_account_vote_cap": DAILY_ACCOUNT_VOTE_CAP,
            "aggregation": "median", "papers": papers}

def write_snapshot(output: Path, result: dict) -> bool:
    """Write only when the public rating policy or aggregate actually changes."""
    stable_keys = ("schema_version", "min_votes", "min_vote_days", "account_age_days",
                   "daily_account_vote_cap", "aggregation", "papers")
    if output.is_file():
        try:
            previous = json.loads(output.read_text(encoding="utf-8"))
            if isinstance(previous, dict) and all(previous.get(key) == result.get(key) for key in stable_keys):
                return False
        except (OSError, ValueError):
            pass
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + chr(10), encoding="utf-8")
    return True


def api_request(url: str, token: str, payload: dict | None = None) -> dict | list:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers={
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json",
        "Authorization": f"Bearer {token}",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "AIResearch-Reader-Rating-Bot",
    })
    with urllib.request.urlopen(req, timeout=30) as response:
        return json.load(response)


def paginated_issues(token: str) -> list[dict]:
    all_issues = []
    page = 1
    while True:
        url = f"https://api.github.com/repos/{REPO}/issues?state=all&per_page=100&page={page}&sort=created&direction=asc"
        batch = api_request(url, token)
        if not isinstance(batch, list):
            raise ValueError("Unexpected GitHub issue list response")
        if not batch:
            break
        all_issues.extend(batch)
        if len(batch) < 100:
            break
        page += 1
    return all_issues


def check_issue_edits(issues, token):
    """Read body-edit timestamps without treating issue comments as edits."""
    query = """query($ids: [ID!]!) {
      nodes(ids: $ids) {
        ... on Issue { id body title lastEditedAt }
      }
    }"""
    for start in range(0, len(issues), 100):
        batch = {issue["node_id"]: issue for issue in issues[start:start + 100]}
        response = api_request("https://api.github.com/graphql", token,
                               {"query": query, "variables": {"ids": list(batch)}})
        if response.get("errors"):
            raise ValueError("GitHub could not verify reader rating issue edits")
        for node in response["data"]["nodes"]:
            if not node:
                continue
            issue = batch[node["id"]]
            if node["body"] == issue["body"] and node["title"] == issue["title"]:
                yield {**issue, "last_edited_at": node["lastEditedAt"]}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("docs/data/reader_ratings.json"))
    args = parser.parse_args()
    token = os.environ.get("GITHUB_TOKEN")
    if not token:
        parser.error("GITHUB_TOKEN is required")
    catalog = json.loads(Path("docs/data/papers.json").read_text(encoding="utf-8"))
    known = {paper["article_id"] for paper in catalog["papers"]}
    candidates = [issue for issue in paginated_issues(token)
                  if str(issue.get("title", "")).startswith(ISSUE_TITLE)
                  and issue.get("state") == "open" and not issue.get("pull_request")]
    issues = list(check_issue_edits(candidates, token))
    users = {(issue.get("user") or {}).get("id") for issue in issues
             if (issue.get("user") or {}).get("type") == "User"
             and type((issue.get("user") or {}).get("id")) is int}
    accounts = {}
    for account_id in sorted(users):
        if type(account_id) is not int or account_id <= 0:
            continue
        try:
            profile = api_request(f"https://api.github.com/user/{account_id}", token)
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                continue
            raise
        created = parse_created_at(profile.get("created_at"))
        if profile.get("id") == account_id and profile.get("type") == "User" and created:
            accounts[account_id] = created
    result = aggregate_issues(issues, accounts, dt.datetime.now(dt.timezone.utc), known)
    changed = write_snapshot(args.output, result)
    print("rating snapshot changed" if changed else "rating snapshot unchanged")
    return 0


if __name__ == "__main__":
    sys.exit(main())
