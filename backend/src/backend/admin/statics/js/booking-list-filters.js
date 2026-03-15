(function preserveBookingListFilters() {
  const filterKeys = ["cleaner_profile_id", "customer_profile_id"];
  const preserved = {};

  const currentUrl = new URL(window.location.href);
  for (const key of filterKeys) {
    const value = currentUrl.searchParams.get(key);
    if (value) {
      preserved[key] = value;
    }
  }

  if (
    Object.keys(preserved).length === 0 &&
    typeof model?.apiUrl === "string" &&
    model.apiUrl
  ) {
    const apiUrl = new URL(model.apiUrl, window.location.origin);
    for (const key of filterKeys) {
      const value = apiUrl.searchParams.get(key);
      if (value) {
        preserved[key] = value;
      }
    }
  }

  if (Object.keys(preserved).length === 0) {
    return;
  }

  const originalReplaceState = history.replaceState.bind(history);

  history.replaceState = function replaceStateWithPreservedFilters(
    state,
    unused,
    url
  ) {
    if (typeof url !== "string") {
      return originalReplaceState(state, unused, url);
    }

    const nextUrl = new URL(url, window.location.origin);
    if (nextUrl.pathname === currentUrl.pathname) {
      for (const [key, value] of Object.entries(preserved)) {
        if (!nextUrl.searchParams.has(key)) {
          nextUrl.searchParams.set(key, value);
        }
      }
      return originalReplaceState(
        state,
        unused,
        nextUrl.pathname + nextUrl.search + nextUrl.hash
      );
    }

    return originalReplaceState(state, unused, url);
  };

  let needsUpdate = false;
  for (const [key, value] of Object.entries(preserved)) {
    if (currentUrl.searchParams.get(key) !== value) {
      currentUrl.searchParams.set(key, value);
      needsUpdate = true;
    }
  }

  if (needsUpdate) {
    originalReplaceState(
      history.state,
      "",
      currentUrl.pathname + currentUrl.search + currentUrl.hash
    );
  }
})();
