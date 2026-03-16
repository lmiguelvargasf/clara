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

  document.addEventListener("DOMContentLoaded", () => {
    revealElements();
    animateCounts();
  });
})();
