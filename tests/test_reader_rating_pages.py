import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from build_article_pages import build_page


class ReaderRatingPageTests(unittest.TestCase):
    def test_stable_article_page_loads_rating_snapshot(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            published = root / "published"
            docs = root / "docs"
            article = published / "AIR-2026-9999"
            article.mkdir(parents=True)
            docs.mkdir()
            (article / "metadata.yaml").write_text(
                "title: Test paper\n"
                "authors: [{name: Test Author}]\n"
                "discipline: Test\n"
                "autonomy_level: L1-Assisted\n"
                "paper_file: paper.md\n"
                "abstract: A test abstract\n"
                "copyright: {holder: Test, paper_license: CC-BY-NC-4.0}\n"
                "attachments: {}\n",
                encoding="utf-8")
            (article / "paper.md").write_text("# Test\nBody", encoding="utf-8")
            (article / "publication_record.json").write_text("{}", encoding="utf-8")
            out = build_page(article, docs, published)
            html = out.read_text(encoding="utf-8")
            self.assertIn("data-reader-rating", html)
            self.assertIn("AIR-2026-9999", html)
            self.assertIn("../../reader_ratings.js", html)
            self.assertIn("../../data/reader_ratings.json", html)


if __name__ == "__main__":
    unittest.main()
