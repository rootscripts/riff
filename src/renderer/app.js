
'use strict';

window.__getDpr = () => window.devicePixelRatio || 1;

function dismissBootSkeleton() {
  const s = document.getElementById('boot-skeleton');
  if (!s) return;
  s.remove();
}

var homeNextToSearch = localStorage.getItem('riff_home_next_to_search') !== '0';
document.body.classList.toggle('home-next-to-search', homeNextToSearch);

document.addEventListener('DOMContentLoaded', async () => {
  const runDeferredStartup = () => {
    if (runDeferredStartup._ran) return;
    runDeferredStartup._ran = true;
    if (typeof init10BandEqUI === 'function') init10BandEqUI();
    if (typeof syncSettingsSlidersToState === 'function') syncSettingsSlidersToState();
    if (typeof updateHqRouting === 'function') updateHqRouting();
    if (typeof renderPresets === 'function') renderPresets();
    if (typeof initHqSliders === 'function') initHqSliders();
    if (typeof loadPlugins === 'function') loadPlugins();
    if (typeof fetchPersonalVibe === 'function') fetchPersonalVibe();
    if (typeof loadCustomThemes === 'function') loadCustomThemes();
    if (typeof checkToolsStatus === 'function') checkToolsStatus(false);
    if (typeof window.syncAnimationPreferences === 'function') window.syncAnimationPreferences();
  };

  document.body.classList.remove('app-skeleton-boot');
  dismissBootSkeleton();
  if (typeof window.syncAnimationPreferences === 'function') window.syncAnimationPreferences();
  window.__riffSplashDone = true;
  window.dispatchEvent(new CustomEvent('riff-splash-done'));
  const scheduleIdle = typeof window.requestIdleCallback === 'function'
    ? (fn) => window.requestIdleCallback(fn, { timeout: 250 })
    : (fn) => setTimeout(fn, 0);
  requestAnimationFrame(() => scheduleIdle(runDeferredStartup));
});

document.addEventListener('DOMContentLoaded', () => {
  if (typeof deduplicateSidebarNavIcons === 'function') deduplicateSidebarNavIcons();

  const btnCollapseRightPanel = document.getElementById('btn-collapse-right-panel');
  const rightPanel = document.getElementById('right-panel');
  if (btnCollapseRightPanel && rightPanel) {
    btnCollapseRightPanel.addEventListener('click', () => {
      rightPanel.classList.toggle('is-collapsed');
    });
  }
});
