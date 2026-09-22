// Presentation-only comparison. No storage, tracking, or changes to CTA routing.
document.documentElement.dataset.direction =
  new URLSearchParams(window.location.search).get('direction') === 'lilac' ? 'lilac' : 'warm';
