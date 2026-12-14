export {};
const params = new URLSearchParams(location.search);
const picking = params.get('scene-picker') === '1';

if (picking && (!import.meta.env.STARTER_CASE || params.has('pair'))) {
  await import('./styles.css');
  await import('./scene-picker');
} else if (import.meta.env.STARTER_CASE && !params.has('preview')) {
  document.title = import.meta.env.STARTER_TITLE;
  if (!picking || (await import('./project-picker')).selected) {
    await import('@case-client');
    await import('@case-entry');
  }
} else {
  await import('./styles.css');
  await import('@tour-entry');
}
