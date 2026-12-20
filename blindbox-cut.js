/* 每日驚喜盒的共用開盒元件。
   拖曳可看 3D，點一下自動拆開；拆開後由 caller 呼叫 server。
   正式站一律以 server 回傳的盒子與優惠為準。 */
(function () {
  'use strict';

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

  const frontContent = `
    <span class="mellow-box__front-top">Mellow Nail Club</span>
    <span class="mellow-box__seal" aria-hidden="true">M</span>
    <span class="mellow-box__front-title">Daily Surprise</span>
    <span class="mellow-box__front-zh">每日驚喜盒</span>
    <span class="mellow-box__front-foot">Tap to unwrap</span>
    <i class="mellow-box__foil"></i>
    <i class="mellow-box__glare"></i>
  `;

  const rays = Array.from({ length: 12 }, (_, index) => `<i style="--ray:${index}" aria-hidden="true"></i>`).join('');

  function create(options = {}) {
    const theme = options.theme === 'card' ? 'card' : 'daily';
    const preview = Boolean(options.preview);
    const root = document.createElement('div');
    root.className = `mellow-box mellow-box--${theme}`;
    if (preview) {
      root.classList.add('is-preview');
      root.setAttribute('aria-hidden', 'true');
      root.style.pointerEvents = 'none';
    } else {
      root.tabIndex = 0;
      root.setAttribute('role', 'button');
      root.setAttribute(
        'aria-label',
        options.label || '每日驚喜盒：拖曳可看立體，點一下即可拆開。',
      );
    }
    root.dataset.state = 'sealed';
    root.innerHTML = `
      <div class="mellow-box__scene">
        <div class="mellow-box__float">
          <div class="mellow-box__rotator">
            <div class="mellow-box__cube">
              <div class="mellow-box__face mellow-box__face--front">
                <div class="mellow-box__front">${frontContent}</div>
              </div>
              <div class="mellow-box__face mellow-box__face--back" aria-hidden="true">
                <div class="mellow-box__front">${frontContent}</div>
              </div>
              <div class="mellow-box__face mellow-box__face--right" aria-hidden="true">
                <span class="mellow-box__side-mark">Mellow</span>
                <i class="mellow-box__foil mellow-box__foil--edge"></i>
              </div>
              <div class="mellow-box__face mellow-box__face--left" aria-hidden="true">
                <span class="mellow-box__side-mark">Mellow</span>
                <i class="mellow-box__foil mellow-box__foil--edge"></i>
              </div>
              <div class="mellow-box__face mellow-box__face--top" aria-hidden="true">
                <span class="mellow-box__top-mark">M</span>
                <i class="mellow-box__foil mellow-box__foil--edge"></i>
              </div>
              <div class="mellow-box__face mellow-box__face--bottom" aria-hidden="true"></div>
              <div class="mellow-box__core" aria-hidden="true">
                <i class="mellow-box__core-face mellow-box__core-face--front"></i>
                <i class="mellow-box__core-face mellow-box__core-face--back"></i>
                <i class="mellow-box__core-face mellow-box__core-face--right"></i>
                <i class="mellow-box__core-face mellow-box__core-face--left"></i>
                <i class="mellow-box__core-face mellow-box__core-face--top"></i>
                <i class="mellow-box__core-face mellow-box__core-face--bottom"></i>
              </div>
            </div>
          </div>
        </div>
        <div class="mellow-box__halves" aria-hidden="true">
          <div class="mellow-box__half mellow-box__half--a"><div class="mellow-box__front">${frontContent}</div></div>
          <div class="mellow-box__half mellow-box__half--b"><div class="mellow-box__front">${frontContent}</div></div>
        </div>
        <div class="mellow-box__cutline" aria-hidden="true"></div>
        <div class="mellow-box__burst" aria-hidden="true">${rays}</div>
        <div class="mellow-box__flash" aria-hidden="true"></div>
      </div>
    `;

    const onCut = typeof options.onCut === 'function' ? options.onCut : null;
    const onOpened = typeof options.onOpened === 'function' ? options.onOpened : null;
    const onError = typeof options.onError === 'function' ? options.onError : null;

    let state = 'sealed';
    let pointer = null;
    let cutPromise = null;
    let errorTimer = 0;
    let destroyed = false;

    const resetTilt = () => {
      root.classList.remove('is-dragging');
      root.style.removeProperty('--rx');
      root.style.removeProperty('--ry');
      root.style.removeProperty('--pointer-x');
      root.style.removeProperty('--pointer-y');
      root.style.removeProperty('--effect-intensity');
    };

    const setCutGeometry = (angle, rect) => {
      const gradient = angle + 180;
      const shift = Math.max(48, Math.min(84, rect.width * 0.3));
      const radians = (gradient * Math.PI) / 180;
      const vx = Math.sin(radians);
      const vy = -Math.cos(radians);
      root.style.setProperty('--cut-angle', `${angle.toFixed(2)}deg`);
      root.style.setProperty('--cut-grad', `${gradient.toFixed(2)}deg`);
      root.style.setProperty('--half-a-x', `${(-vx * shift).toFixed(1)}px`);
      root.style.setProperty('--half-a-y', `${(-vy * shift).toFixed(1)}px`);
      root.style.setProperty('--half-b-x', `${(vx * shift).toFixed(1)}px`);
      root.style.setProperty('--half-b-y', `${(vy * shift).toFixed(1)}px`);
      root.style.setProperty('--half-a-rot', `${(-9 - angle * 0.06).toFixed(1)}deg`);
      root.style.setProperty('--half-b-rot', `${(9 + angle * 0.06).toFixed(1)}deg`);
    };

    const restore = () => {
      root.classList.remove('is-cut', 'is-opening', 'is-open', 'is-dragging');
      root.dataset.state = 'sealed';
      state = 'sealed';
      cutPromise = null;
      resetTilt();
      for (const name of [
        '--cut-angle',
        '--cut-grad',
        '--half-a-x',
        '--half-a-y',
        '--half-b-x',
        '--half-b-y',
        '--half-a-rot',
        '--half-b-rot',
      ]) {
        root.style.removeProperty(name);
      }
    };

    const showError = (error) => {
      if (destroyed) return;
      window.clearTimeout(errorTimer);
      root.classList.add('is-error');
      errorTimer = window.setTimeout(() => root.classList.remove('is-error'), 380);
      if (onError) {
        try {
          onError(error);
        } catch {
          /* 錯誤提示失敗不影響收合 */
        }
      }
    };

    const triggerCut = async (angle = 0) => {
      if (state !== 'sealed' || cutPromise) return cutPromise || Promise.resolve(false);
      const rect = root.getBoundingClientRect();
      state = 'cutting';
      root.dataset.state = 'cutting';
      pointer = null;
      root.classList.remove('is-dragging');
      root.classList.add('is-cut');
      setCutGeometry(Number.isFinite(angle) ? angle : 0, rect);
      const startedAt = performance.now();
      window.setTimeout(() => {
        if (!destroyed && root.classList.contains('is-cut')) root.classList.add('is-opening');
      }, 120);

      cutPromise = (async () => {
        try {
          const result = onCut ? await onCut({ angle }) : null;
          const remaining = Math.max(0, 900 - (performance.now() - startedAt));
          if (remaining) await wait(remaining);
          if (destroyed) return false;
          root.classList.add('is-open');
          root.dataset.state = 'open';
          state = 'open';
          if (onOpened) await onOpened(result);
          return true;
        } catch (error) {
          if (!destroyed) {
            restore();
            showError(error);
          }
          return false;
        }
      })();
      return cutPromise;
    };

    const finishPointer = (event, cancelled = false) => {
      if (!pointer || event.pointerId !== pointer.id) return;
      const current = pointer;
      pointer = null;
      root.classList.remove('is-dragging');
      try {
        root.releasePointerCapture?.(event.pointerId);
      } catch {
        /* 可能已自動釋放 */
      }
      if (cancelled || state !== 'sealed') {
        resetTilt();
        return;
      }
      const moved = Math.hypot(event.clientX - current.startX, event.clientY - current.startY) > 10;
      resetTilt();
      if (!moved) triggerCut(20);
    };

    const onPointerDown = (event) => {
      if (state !== 'sealed' || pointer) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = root.getBoundingClientRect();
      pointer = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        rect,
      };
      root.classList.add('is-dragging');
      try {
        root.setPointerCapture?.(event.pointerId);
      } catch {
        /* 沒有 pointer capture 仍可拖曳 */
      }
      root.style.setProperty('--effect-intensity', '0.95');
    };

    const onPointerMove = (event) => {
      if (!pointer || event.pointerId !== pointer.id || state !== 'sealed') return;
      event.preventDefault();
      event.stopPropagation();
      const dx = event.clientX - pointer.startX;
      const dy = event.clientY - pointer.startY;
      const rx = clamp(-13 - (dy / pointer.rect.height) * 31, -36, 26);
      const ry = clamp((dx / pointer.rect.width) * 40, -38, 38);
      root.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
      root.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
      const px = clamp(((event.clientX - pointer.rect.left) / pointer.rect.width) * 100, 0, 100);
      const py = clamp(((event.clientY - pointer.rect.top) / pointer.rect.height) * 100, 0, 100);
      root.style.setProperty('--pointer-x', `${px.toFixed(1)}%`);
      root.style.setProperty('--pointer-y', `${py.toFixed(1)}%`);
      root.style.setProperty('--effect-intensity', '0.95');
    };

    const onPointerUp = (event) => finishPointer(event, false);
    const onPointerCancel = (event) => finishPointer(event, true);
    const onKeyDown = (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      triggerCut(-18);
    };

    if (!preview) {
      root.addEventListener('pointerdown', onPointerDown);
      root.addEventListener('pointermove', onPointerMove);
      root.addEventListener('pointerup', onPointerUp);
      root.addEventListener('pointercancel', onPointerCancel);
      root.addEventListener('lostpointercapture', (event) => {
        if (pointer && event.pointerId === pointer.id) {
          pointer = null;
          root.classList.remove('is-dragging');
          resetTilt();
        }
      });
      root.addEventListener('keydown', onKeyDown);
    }

    const controller = {
      root,
      cut(angle) {
        return triggerCut(angle);
      },
      reset() {
        cutPromise = null;
        restore();
      },
      destroy() {
        destroyed = true;
        root.removeEventListener('pointerdown', onPointerDown);
        root.removeEventListener('pointermove', onPointerMove);
        root.removeEventListener('pointerup', onPointerUp);
        root.removeEventListener('pointercancel', onPointerCancel);
        root.removeEventListener('keydown', onKeyDown);
        window.clearTimeout(errorTimer);
      },
    };
    root.mellowBlindBox = controller;
    return controller;
  }

  window.MellowBlindBox = { create };
})();
