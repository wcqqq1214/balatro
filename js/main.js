/* ==========================================================================
 *  入口：初始化各模块
 * ========================================================================== */
(function () {
  'use strict';
  const B = window.B;

  function boot() {
    B.audio.music.on = true; // 浏览器要求用户手势后才能发声：首次点击 / 按键时自动开始
    B.fx.init();
    B.bg.init(document.getElementById('bg'));
    B.ui.init();
    B.game.boot();

    // 字体就绪后重新量一次位置（避免首屏布局跳动）
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => B.ui.fit()).catch(() => {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
