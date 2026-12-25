(function () {
  "use strict";
  const MIN_VOTES = 10;
  function esc(value) {
    return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function rateUrl(articleId) {
    return `https://github.com/l1Ha/AIResearch/issues/new?template=reader_rating.yml&title=${encodeURIComponent(`[Reader Rating] ${articleId}`)}`;
  }
  async function render(node) {
    const articleId = node.dataset.articleId || "";
    const ratingsUrl = node.dataset.ratingsUrl || "data/reader_ratings.json";
    try {
      const response = await fetch(`${ratingsUrl}?v=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const rating = data.papers?.[articleId] || { status: "collecting", count: 0 };
      const link = `<a class="btn btn-card-secondary" href="${esc(rateUrl(articleId))}" target="_blank" rel="noopener">使用 GitHub 账号评分</a>`;
      if (rating.status !== "published") {
        node.innerHTML = `<h2>读者评分</h2><p>评分收集中（${Number(rating.count || 0)}/${Number(data.min_votes || MIN_VOTES)} 个合格账号，${Number(rating.active_days || 0)}/${Number(data.min_vote_days || 3)} 个 UTC 日期）。AI 审稿分与读者评分分开。</p>${link}`;
        return;
      }
      const distribution = [1, 2, 3, 4, 5].map((score) => `${score}★ ${Number(rating.distribution?.[String(score)] || 0)}`).join(" · ");
      node.innerHTML = `<h2>读者评分（与 AI 审稿分开）</h2><p><strong>${Number(rating.median).toFixed(1)} / 5</strong> · ${Number(rating.count)} 个合格 GitHub 账号 · 中位数</p><p class="reader-rating-muted">${esc(distribution)}</p>${link}`;
    } catch (error) {
      node.innerHTML = "<h2>读者评分</h2><p>评分汇总暂不可用。</p>";
    }
  }
  document.querySelectorAll("[data-reader-rating]").forEach(render);
})();
