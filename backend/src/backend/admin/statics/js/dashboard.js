(function initializeAdminDashboard() {
  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  const formatters = {
    count(value) {
      return new Intl.NumberFormat().format(value);
    },
    currency_cents(value) {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: "USD",
      }).format(value / 100);
    },
  };

  function revealElements() {
    const elements = document.querySelectorAll("[data-dashboard-reveal]");
    if (prefersReducedMotion || !("IntersectionObserver" in window)) {
      for (const element of elements) {
        element.classList.add("is-visible");
      }
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            continue;
          }
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.16 }
    );

    for (const element of elements) {
      observer.observe(element);
    }
  }

  function animateCount(node) {
    const rawValue = node.getAttribute("data-countup-value");
    if (!rawValue) {
      return;
    }
    const value = Number(rawValue);
    if (!Number.isFinite(value)) {
      return;
    }
    const kind = node.getAttribute("data-countup-kind") || "count";
    const formatter = formatters[kind];
    if (!formatter || prefersReducedMotion) {
      return;
    }

    const duration = 750;
    const start = performance.now();

    function frame(now) {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const currentValue = Math.round(value * eased);
      node.textContent = formatter(currentValue);
      if (progress < 1) {
        requestAnimationFrame(frame);
      }
    }

    requestAnimationFrame(frame);
  }

  function animateCounts() {
    const nodes = document.querySelectorAll(".dashboard-count[data-countup-value]");
    for (const node of nodes) {
      animateCount(node);
    }
  }

  // ── Revenue chart ────────────────────────────────────────────────────

  let revenueChartInstance = null;

  function destroyRevenueChart() {
    if (revenueChartInstance) {
      revenueChartInstance.destroy();
      revenueChartInstance = null;
    }
  }

  function initRevenueChart() {
    const canvas = document.getElementById("dashboard-revenue-chart");
    if (!canvas) {
      return;
    }

    if (typeof Chart === "undefined") {
      // Chart.js not yet available — try again shortly
      setTimeout(initRevenueChart, 100);
      return;
    }

    destroyRevenueChart();

    const dataEl = document.getElementById("dashboard-revenue-data");
    if (!dataEl) {
      return;
    }

    let chartData;
    try {
      chartData = JSON.parse(dataEl.textContent);
    } catch {
      return;
    }

    if (!chartData.labels || chartData.labels.length === 0) {
      return;
    }

    const style = getComputedStyle(document.documentElement);
    const primaryRaw = style.getPropertyValue("--tblr-primary-rgb").trim();
    const infoRaw = style.getPropertyValue("--tblr-info-rgb").trim();
    const primary = primaryRaw ? `rgb(${primaryRaw})` : "rgb(6, 111, 209)";
    const info = infoRaw ? `rgb(${infoRaw})` : "rgb(66, 153, 225)";

    revenueChartInstance = new Chart(canvas, {
      type: "bar",
      data: {
        labels: chartData.labels,
        datasets: [
          {
            label: "Gross bookings",
            data: chartData.gross,
            backgroundColor: primary.replace("rgb(", "rgba(").replace(")", ", 0.75)"),
            borderColor: primary,
            borderWidth: 1,
            borderRadius: 4,
            borderSkipped: false,
          },
          {
            label: "Platform fees",
            data: chartData.fees,
            backgroundColor: info.replace("rgb(", "rgba(").replace(")", ", 0.45)"),
            borderColor: info,
            borderWidth: 1,
            borderRadius: 4,
            borderSkipped: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: prefersReducedMotion ? 0 : 600 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: {
            position: "top",
            align: "end",
            labels: { boxWidth: 12, boxHeight: 12, padding: 16, font: { size: 12 } },
          },
          tooltip: {
            callbacks: {
              label(ctx) {
                const val = ctx.parsed.y ?? 0;
                return ` ${ctx.dataset.label}: ${new Intl.NumberFormat(undefined, {
                  style: "currency",
                  currency: "USD",
                }).format(val)}`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxRotation: 45, font: { size: 11 } },
          },
          y: {
            grid: { color: "rgba(148,163,184,0.15)" },
            ticks: {
              font: { size: 11 },
              callback(val) {
                return new Intl.NumberFormat(undefined, {
                  style: "currency",
                  currency: "USD",
                  notation: "compact",
                }).format(val);
              },
            },
          },
        },
      },
    });
  }

  // ── Updated-at label ─────────────────────────────────────────────────

  function updateTimestamp() {
    const el = document.getElementById("dashboard-updated-label");
    if (!el) {
      return;
    }
    const now = new Date();
    const month = now.toLocaleString("default", { month: "short" });
    const day = now.getDate();
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    el.textContent = `${month} ${day}, ${hours}:${minutes}`;
  }

  // ── Dashboard init ────────────────────────────────────────────────────

  function initDashboard() {
    revealElements();
    animateCounts();
    initRevenueChart();
  }

  window.initDashboard = initDashboard;

  // Run on initial page load (Chart.js is in <head> so it's ready here)
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initDashboard);
  } else {
    // DOM already ready (e.g. script loaded late)
    initDashboard();
  }

  // Re-run after HTMX partial swaps
  document.addEventListener("htmx:afterSwap", (evt) => {
    const target = evt.detail && evt.detail.target;
    if (target && target.id === "dashboard-root") {
      updateTimestamp();
      initDashboard();
    }
  });
})();
