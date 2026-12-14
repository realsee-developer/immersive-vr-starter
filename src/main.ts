export {};
const params = new URLSearchParams(location.search);
if (params.get('scene-picker') === '1') {
  await import('./styles.css');
  await import('./scene-picker');
} else if (import.meta.env.STARTER_CASE && !params.has('preview')) {
  document.title = import.meta.env.STARTER_TITLE;
  await import('@case-client');
  await import('@case-entry');
} else {
  await import('./styles.css');
  await import('@tour-entry');
}
