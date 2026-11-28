// Loads the page data and fills the page: every element with data-field="a.b.0.c" gets that value as its text,
// every element with data-aria-field gets it as aria-label. Fields missing in the data keep their stub text.
// Other scripts (filters.js) add App.state (sent with the request), App.beforeRender and App.afterRender hooks.
(function () {
  const App = (window.App = window.App || {});
  // Pages without filters.js (booking, my bookings) send their URL parameters, e.g. booking.html?room=Z.3.03.
  App.state = App.state || Object.fromEntries(new URLSearchParams(location.search));
  App.afterRender = App.afterRender || [];
  App.get = (obj, path) => path.split('.').reduce((v, key) => (v == null ? v : v[key]), obj);

  function render(data) {
    for (const el of document.querySelectorAll('[data-field]')) {
      const value = App.get(data, el.dataset.field);
      if (value != null) el.textContent = value;
    }
    for (const el of document.querySelectorAll('[data-aria-field]')) {
      const value = App.get(data, el.dataset.ariaField);
      if (value != null) el.setAttribute('aria-label', value);
    }
  }

  App.render = render;

  let latest = 0; // a slower, older answer must not overwrite a newer one (e.g. timer refresh vs. a filter change)
  App.load = async function () {
    const page = document.body.dataset.page;
    const id = ++latest;
    try {
      const data = await window.Api.getPageData(page, App.state);
      if (id !== latest) return;
      App.data = data;
      for (const hook of App.beforeRender || []) hook(data); // e.g. live-view.js adds timeline rows before they are filled
      render(data);
      for (const hook of App.afterRender) hook(data);
    } catch (err) {
      // Keep what is on screen; the stub values stay visible until the backend answers.
      console.error(`Could not load data for "${page}":`, err);
    }
    if (id === latest) document.body.classList.add('ready'); // css/*.css hides the page until now, so stub values never flash
  };

  App.load();
  const { useStubs, refreshMs } = window.APP_CONFIG;
  if (!useStubs && refreshMs > 0) setInterval(App.load, refreshMs);
})();
