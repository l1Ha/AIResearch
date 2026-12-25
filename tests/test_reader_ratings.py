import datetime as dt
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from process_reader_ratings import account_age_eligible, aggregate_issues, parse_form_body, write_snapshot

NOW = dt.datetime(2026, 12, 24, tzinfo=dt.timezone.utc)
ACCOUNTS = {i: dt.datetime(2020, 1, 1, tzinfo=dt.timezone.utc) for i in range(1, 30)}


def issue(number, account_id, score, created="2024-01-01T00:00:00Z", article="AIR-2026-0001", title=None):
    return {
        "number": number,
        "title": title or f"[Reader Rating] {article}",
        "created_at": created,
        "updated_at": created,
        "state": "open",
        "labels": [],
        "user": {"id": account_id, "login": f"user-{account_id}", "type": "User"},
        "body": f"### Article ID\n\n{article}\n\n### Score\n\n{score} - Good",
    }


class ReaderRatingTests(unittest.TestCase):
    def test_parse_issue_form(self):
        self.assertEqual(parse_form_body("### Article ID\n\nAIR-2026-0001\n\n### Score\n\n4 - Good"),
                         ("AIR-2026-0001", 4))

    def test_rejects_invalid_article_score_and_duplicate_fields(self):
        self.assertIsNone(parse_form_body("### Article ID\n\nnot-a-paper\n\n### Score\n\n4 - Good"))
        self.assertIsNone(parse_form_body("### Article ID\n\nAIR-2026-0001\n\n### Score\n\n6 - Great"))
        self.assertIsNone(parse_form_body("### Article ID\n\nAIR-2026-0001\n\n### Article ID\n\nAIR-2026-0002\n\n### Score\n\n4 - Good"))

    def test_snapshot_write_is_idempotent(self):
        import tempfile
        from pathlib import Path
        base = {"schema_version": 1, "min_votes": 10, "min_vote_days": 3,
                "account_age_days": 30, "daily_account_vote_cap": 10,
                "aggregation": "median", "papers": {}}
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "ratings.json"
            first = {**base, "generated_at": "2026-01-01T00:00:00Z"}
            second = {**base, "generated_at": "2026-01-02T00:00:00Z"}
            self.assertTrue(write_snapshot(output, first))
            first_stat = output.stat().st_mtime_ns
            self.assertFalse(write_snapshot(output, second))
            self.assertEqual(output.stat().st_mtime_ns, first_stat)

    def test_account_age_requires_thirty_days_and_not_future(self):
        now = dt.datetime(2026, 12, 24, tzinfo=dt.timezone.utc)
        recent = (now - dt.timedelta(days=29)).isoformat()
        old = (now - dt.timedelta(days=30)).isoformat()
        future = (now + dt.timedelta(days=1)).isoformat()
        self.assertFalse(account_age_eligible(recent, now))
        self.assertTrue(account_age_eligible(old, now))
        self.assertFalse(account_age_eligible(future, now))

    def test_one_numeric_account_counts_once_earliest_vote_wins(self):
        issues = [issue(1, 1, 1), issue(2, 1, 5), issue(3, 2, 5),
                  issue(4, 3, 4), issue(5, 4, 3), issue(6, 5, 5)]
        result = aggregate_issues(issues, ACCOUNTS, NOW, {"AIR-2026-0001"})
        paper = result["papers"]["AIR-2026-0001"]
        self.assertEqual(paper["count"], 5)
        self.assertEqual(paper["status"], "collecting")
        self.assertIsNone(paper["median"])
        self.assertNotIn("user-1", str(result))

    def test_score_hidden_until_ten_eligible_accounts(self):
        issues = [issue(i, i, 4, created=f"2024-01-0{1 + (i - 1) // 3}T00:00:00Z")
                  for i in range(1, 10)]
        result = aggregate_issues(issues, ACCOUNTS, NOW, {"AIR-2026-0001"})
        paper = result["papers"]["AIR-2026-0001"]
        self.assertEqual(paper["status"], "collecting")
        self.assertIsNone(paper["median"])
        self.assertIsNone(paper["distribution"])
        self.assertEqual(paper["count"], 9)
        self.assertEqual(paper["active_days"], 3)

    def test_cap_rejected_vote_can_retry_after_window(self):
        issues = [issue(i, 1, 4, article=f"AIR-2026-{i:04d}", created="2024-01-01T00:00:00Z") for i in range(1, 11)]
        issues.extend([issue(11, 1, 5, article="AIR-2026-0011", created="2024-01-01T01:00:00Z"),
                       issue(12, 1, 5, article="AIR-2026-0011", created="2024-01-03T02:00:00Z")])
        ids = {f"AIR-2026-{i:04d}" for i in range(1, 12)}
        result = aggregate_issues(issues, ACCOUNTS, NOW, ids)
        self.assertEqual(result["papers"]["AIR-2026-0011"]["count"], 1)

    def test_score_releases_only_after_ten_accounts_over_three_days(self):
        issues = [issue(i, i, (i - 1) % 5 + 1, created=f"2024-01-0{1 + (i - 1) // 4}T00:00:00Z")
                  for i in range(1, 11)]
        result = aggregate_issues(issues, ACCOUNTS, NOW, {"AIR-2026-0001"})
        paper = result["papers"]["AIR-2026-0001"]
        self.assertEqual(paper["status"], "published")
        self.assertEqual(paper["count"], 10)
        self.assertEqual(paper["active_days"], 3)
        self.assertEqual(paper["median"], 3)
        self.assertEqual(paper["distribution"], {str(score): 2 for score in range(1, 6)})

    def test_same_day_ratings_stay_hidden(self):
        issues = [issue(i, i, 4, article="AIR-2026-0001") for i in range(1, 12)]
        result = aggregate_issues(issues, ACCOUNTS, NOW, {"AIR-2026-0001"})
        self.assertEqual(result["papers"]["AIR-2026-0001"]["status"], "collecting")

    def test_daily_account_cap_limits_cross_paper_votes(self):
        ids = {f"AIR-2026-{i:04d}" for i in range(1, 13)}
        issues = [issue(i, 1, 5, article=f"AIR-2026-{i:04d}") for i in range(1, 13)]
        result = aggregate_issues(issues, ACCOUNTS, NOW, ids)
        self.assertEqual(sum(p["count"] for p in result["papers"].values()), 10)
        self.assertEqual(result["daily_account_vote_cap"], 10)

    def test_title_must_match_body_but_template_placeholder_is_allowed(self):
        bad = issue(1, 1, 5, title="[Reader Rating] AIR-2026-0002")
        placeholder = issue(2, 2, 4, title="[Reader Rating] AIR-YYYY-NNNN")
        result = aggregate_issues([bad, placeholder], ACCOUNTS, NOW, {"AIR-2026-0001"})
        self.assertEqual(result["papers"]["AIR-2026-0001"]["count"], 1)

    def test_edited_vote_is_not_counted(self):
        edited = issue(1, 1, 5)
        edited["last_edited_at"] = "2024-01-02T00:00:00Z"
        commented = issue(2, 2, 4)
        commented["updated_at"] = "2024-01-02T00:00:00Z"
        result = aggregate_issues([edited, commented], ACCOUNTS, NOW, {"AIR-2026-0001"})
        self.assertEqual(result["papers"]["AIR-2026-0001"]["count"], 1)
        self.assertEqual(aggregate_issues([edited], ACCOUNTS, NOW, {"AIR-2026-0001"})["papers"], {})

    def test_closed_or_moderator_excluded_votes_do_not_count(self):
        withdrawn = issue(1, 1, 5); withdrawn["state"] = "closed"
        excluded = issue(2, 2, 1); excluded["labels"] = [{"name": "rating-excluded"}]
        result = aggregate_issues([withdrawn, excluded], ACCOUNTS, NOW, {"AIR-2026-0001"})
        self.assertEqual(result["papers"], {})

    def test_ignores_invalid_actor_unknown_paper_and_pull_request(self):
        issues = [issue(1, 99, 5), issue(2, 1, 4, article="AIR-2025-0001"),
                  dict(issue(3, 2, 3), pull_request={"url": "x"}),
                  dict(issue(4, 3, 3), user={"id": 3, "login": "bot", "type": "Bot"})]
        result = aggregate_issues(issues, ACCOUNTS, NOW, {"AIR-2026-0001"})
        self.assertEqual(result["papers"], {})


if __name__ == "__main__":
    unittest.main()
