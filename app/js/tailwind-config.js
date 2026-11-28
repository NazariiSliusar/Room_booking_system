// Tailwind theme for every page (loaded right after the Tailwind CDN script).
// The design tokens live here once instead of in each HTML file.
// The room screen (wall display) uses only the fonts and colours, not the spacing / radius
// overrides: <script src="js/tailwind-config.js" data-variant="screen"></script>.
(function () {
  const variant = document.currentScript && document.currentScript.dataset.variant;
  const colors = {
    primary: '#0B3A7A',
    'primary-dark': '#082A59',
    'primary-tint': '#E6EEF9',
    bg: '#F5F7FA',
    surface: '#FFFFFF',
    border: '#D9DFE7',
    text: '#1B2430',
    'text-secondary': '#5B6675',
    status: { free: '#1E9E5A', reserved: '#6B4FBB', occupied: '#D64545', ghost: '#E0A100' },
  };
  const extend = { fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] }, colors };
  if (variant === 'screen') {
    // keep the room screen exactly as before: it never had bg / surface / border tokens
    delete colors.bg; delete colors.surface; delete colors.border;
  } else {
    extend.spacing = { '1': '4px', '2': '8px', '3': '12px', '4': '16px', '6': '24px', '8': '32px', '12': '48px' };
    extend.borderRadius = { sm: '6px', DEFAULT: '8px', md: '8px', lg: '12px' };
  }
  window.tailwind.config = { theme: { extend } };
})();
