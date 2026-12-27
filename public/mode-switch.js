(() => {
  const triggers = () => [...document.querySelectorAll('#enableLiteModeBtn, [data-enable-lite-mode]')];
  async function activateLite(clickedBtn) {
    const buttons = triggers();
    const labels = new Map(buttons.map(b => [b, b.textContent]));
    buttons.forEach(b => { b.disabled = true; });
    if (clickedBtn) clickedBtn.textContent = 'Lite wird vorbereitet …';
    const error = document.getElementById('liteModeError');
    if (error) error.textContent = '';
    try {
      if (window.voiceChanger?.isActive) await window.voiceChanger.stop();
      const response = await fetch('/api/lite/mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }) });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || 'Moduswechsel fehlgeschlagen.');
      location.replace('/lite.html');
    } catch (failure) {
      if (error) error.textContent = failure.message;
      if (typeof window.showToast === 'function') window.showToast(failure.message, '#ef4444');
      buttons.forEach(b => { b.disabled = false; b.textContent = labels.get(b) || 'Lite-Modus einschalten'; });
    }
  }
  triggers().forEach(btn => btn.addEventListener('click', () => activateLite(btn)));
  window.switchToLiteMode = () => activateLite(document.getElementById('enableLiteModeBtn') || triggers()[0]);
  // A browser tab opened while Lite is already selected must use the small renderer too.
  fetch('/api/settings').then(r => r.json()).then(settings => {
    if (settings.liteMode) location.replace('/lite.html');
  }).catch(() => {});
})();
