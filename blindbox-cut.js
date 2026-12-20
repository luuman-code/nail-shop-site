/* 每日驚喜盒的共用開盒元件。
   拖曳時是 3D 盒，快速劃過才會切割；切割後由 caller 呼叫 server，再開盒。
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
    <span class="mellow-box__front-foot">Slash to unwrap</span>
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
        options.label || '每日驚喜盒：拖曳可看立體，快速劃過即可拆開。',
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
      <svg class="mellow-box__trail" viewBox="0 0 1000 1280" preserveAspectRatio="none" aria-hidden="true">
        <path class="trail-shadow"></path>
        <path class="trail-core"></path>
      </svg>
    `;

    const trailShadow = root.querySelector('.trail-shadow');
    const trailCore = root.querySelector('.trail-core');
    const onCut = typeof options.onCut === 'function' ? options.onCut : null;
    const onOpened = typeof options.onOpened === 'function' ? options.onOpened : null;
    const onError = typeof options.onError === 'function' ? options.onError : null;
    const onCutStart = typeof options.onCutStart === 'function' ? options.onCutStart : null;
    const onCutCancel = typeof options.onCutCancel === 'function' ? options.onCutCancel : null;

    let state = 'sealed';
    let pointer = null;
    let cutPromise = null;
    let trailTimer = 0;
    let errorTimer = 0;
    let destroyed = false;

    const setTrail = (points) => {
      if (!points?.length) {
        trailShadow.setAttribute('d', '');
        trailCore.setAttribute('d', '');
        return;
      }
      const d = points
        .map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
        .join(' ');
      trailShadow.setAttribute('d', d);
      trailCore.setAttribute('d', d);
    };

    const clearTrail = () => {
      root.classList.remove('is-slashing');
      window.clearTimeout(trailTimer);
      trailTimer = window.setTimeout(() => {
        if (!root.classList.contains('is-cut')) setTrail([]);
      }, 180);
    };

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
      root.classList.remove('is-cut', 'is-opening', 'is-open', 'is-dragging', 'is-slashing');
      root.dataset.state = 'sealed';
      state = 'sealed';
      cutPromise = null;
      setTrail([]);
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
      root.classList.remove('is-dragging', 'is-slashing');
      root.classList.add('is-cut');
      clearTrail();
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
      clearTrail();
      if (cancelled || state !== 'sealed') {
        if (onCutCancel) {
          try {
            onCutCancel({ reason: 'pointer_cancel', progressRatio: 0 });
          } catch {
            /* 追蹤不影響收合 */
          }
        }
        resetTilt();
        return;
      }
      const dx = event.clientX - current.startX;
      const dy = event.clientY - current.startY;
      const duration = Math.max(1, performance.now() - current.startTime);
      const distance = Math.hypot(dx, dy);
      const speed = current.pathLength / duration;
      const enough = distance >= Math.max(104, current.rect.width * 0.42) || current.pathLength >= current.rect.width * 0.66;
      if (enough && duration <= 820 && speed >= 0.34) {
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        triggerCut(angle);
        return;
      }
      if (onCutCancel) {
        try {
          onCutCancel({
            reason: cancelled ? 'pointer_cancel' : 'released_early',
            progressRatio: Number(
              Math.min(1, Math.max(distance / (current.rect.width * 0.75), current.pathLength / (current.rect.width * 1.2))).toFixed(3),
            ),
          });
        } catch {
          /* 追蹤不影響收合 */
        }
      }
      resetTilt();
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
        lastX: event.clientX,
        lastY: event.clientY,
        startTime: performance.now(),
        lastTime: performance.now(),
        pathLength: 0,
        rect,
        points: [],
      };
      root.classList.add('is-dragging', 'is-slashing');
      if (onCutStart) {
        try {
          onCutStart({});
        } catch {
          /* 追蹤不影響拖曳 */
        }
      }
      try {
        root.setPointerCapture?.(event.pointerId);
      } catch {
        /* 沒有 pointer capture 仍可拖曳 */
      }
      root.style.setProperty('--effect-intensity', '0.95');
      const x = clamp(((event.clientX - rect.left) / rect.width) * 1000, 0, 1000);
      const y = clamp(((event.clientY - rect.top) / rect.height) * 1280, 0, 1280);
      pointer.points.push({ x, y });
      setTrail(pointer.points);
    };

    const onPointerMove = (event) => {
      if (!pointer || event.pointerId !== pointer.id || state !== 'sealed') return;
      event.preventDefault();
      event.stopPropagation();
      const now = performance.now();
      const dx = event.clientX - pointer.startX;
      const dy = event.clientY - pointer.startY;
      const stepX = event.clientX - pointer.lastX;
      const stepY = event.clientY - pointer.lastY;
      pointer.pathLength += Math.hypot(stepX, stepY);
      pointer.lastX = event.clientX;
      pointer.lastY = event.clientY;
      pointer.lastTime = now;
      const rx = clamp(-13 - (dy / pointer.rect.height) * 31, -36, 26);
      const ry = clamp((dx / pointer.rect.width) * 40, -38, 38);
      root.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
      root.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
      const px = clamp(((event.clientX - pointer.rect.left) / pointer.rect.width) * 100, 0, 100);
      const py = clamp(((event.clientY - pointer.rect.top) / pointer.rect.height) * 100, 0, 100);
      root.style.setProperty('--pointer-x', `${px.toFixed(1)}%`);
      root.style.setProperty('--pointer-y', `${py.toFixed(1)}%`);
      root.style.setProperty('--effect-intensity', '0.95');
      const x = clamp(((event.clientX - pointer.rect.left) / pointer.rect.width) * 1000, -80, 1080);
      const y = clamp(((event.clientY - pointer.rect.top) / pointer.rect.height) * 1280, -80, 1360);
      const lastPoint = pointer.points[pointer.points.length - 1];
      if (!lastPoint || Math.hypot(x - lastPoint.x, y - lastPoint.y) >= 8) {
        pointer.points.push({ x, y });
        if (pointer.points.length > 80) pointer.points.shift();
        setTrail(pointer.points);
      }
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
          if (onCutCancel) {
            try {
              onCutCancel({ reason: 'pointer_cancel', progressRatio: 0 });
            } catch {
              /* 追蹤不影響收合 */
            }
          }
          pointer = null;
          root.classList.remove('is-dragging');
          clearTrail();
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
        window.clearTimeout(trailTimer);
        window.clearTimeout(errorTimer);
      },
    };
    root.mellowBlindBox = controller;
    return controller;
  }

  window.MellowBlindBox = { create };
})();
