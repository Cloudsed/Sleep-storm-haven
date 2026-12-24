// Thin layer between the DOM (title screen, HUD, chapter cards) and the world.

const SLEEP_PRESETS = {
  drizzle: {
    label: '细雨润眠',
    mixer: { rain: 0.86, surface: 1.0, seaWind: 0.45, fire: 0.85, thunder: 0.0, warmth: 0.78, reverb: 1.05 },
  },
  cabin: {
    label: '檐下暴雨',
    mixer: { rain: 1.18, surface: 1.4, seaWind: 0.78, fire: 1.05, thunder: 0.42, warmth: 0.64, reverb: 1.05 },
  },
  canopy: {
    label: '伞下听潮',
    mixer: { rain: 1.12, surface: 1.52, seaWind: 0.88, fire: 0.3, thunder: 0.32, warmth: 0.58, reverb: 1.0 },
  },
  leaves: {
    label: '芭蕉夜雨',
    mixer: { rain: 1.04, surface: 1.62, seaWind: 0.52, fire: 0.55, thunder: 0.18, warmth: 0.68, reverb: 1.1 },
  },
  cavern: {
    label: '深洞听雨',
    mixer: { rain: 0.96, surface: 0.72, seaWind: 0.68, fire: 0.35, thunder: 0.25, warmth: 0.9, reverb: 1.5 },
  },
  pure: {
    label: '极简纯雨',
    mixer: { rain: 1.1, surface: 0.92, seaWind: 0.18, fire: 0.0, thunder: 0.0, warmth: 0.82, reverb: 0.9 },
  },
};

export class UI {
  constructor({ onEnter, onScene, onToggleMute, onHelp, onMixerOpen, onMixerChange, onSleepTimer, onToggleDim, onTimeOfDay }) {
    this.onEnter = onEnter;
    this.onScene = onScene;
    this.onToggleMute = onToggleMute;
    this.onHelp = onHelp;
    this.onMixerOpen = onMixerOpen;
    this.onMixerChange = onMixerChange;
    this.onSleepTimer = onSleepTimer;
    this.onToggleDim = onToggleDim;
    this.onTimeOfDay = onTimeOfDay;

    this.boot = document.getElementById('boot');
    this.hud = document.getElementById('hud');
    this.enterBtn = document.getElementById('enter');
    this.bootStatus = document.getElementById('boot-status');
    this.loadText = document.getElementById('load-text');
    this.loadPct = document.getElementById('load-pct');
    this.loadBar = document.getElementById('load-bar');
    this.loadFill = document.getElementById('load-fill');
    this.promptEl = document.getElementById('prompt');
    this.titleCard = document.getElementById('title-card');
    this.tcKicker = document.getElementById('tc-kicker');
    this.tcTitle = document.getElementById('tc-title');
    this.tcPoem = document.getElementById('tc-poem');
    this.markerIndex = document.getElementById('marker-index');
    this.markerName = document.getElementById('marker-name');
    this.mixerBtn = document.getElementById('btn-mixer');
    this.todSwitcher = document.getElementById('tod-switcher');
    this.todClock = document.getElementById('tod-clock');
    this.todBar = document.getElementById('tod-bar');
    this.todButtons = [...document.querySelectorAll('.tod-btn')];
    this.dimBtn = document.getElementById('btn-dim');
    this.timerBadge = document.getElementById('timer-badge');
    this.audioBtn = document.getElementById('btn-audio');
    this.helpBtn = document.getElementById('btn-help');
    this.hideBtn = document.getElementById('btn-hide');
    this.helpPanel = document.getElementById('help-panel');
    this.helpClose = document.getElementById('btn-help-close');
    this.mixerDrawer = document.getElementById('mixer-drawer');
    this.mixerClose = document.getElementById('btn-mixer-close');
    this.mixerDimBtn = document.getElementById('btn-mixer-dim');
    this.mixerDimState = document.getElementById('mixer-dim-state');
    this.mixerTimerStatus = document.getElementById('mixer-timer-status');
    this.presetButtons = [...document.querySelectorAll('.preset-chip')];
    this.timerButtons = [...document.querySelectorAll('.timer-chip')];
    this.mixerSliders = [...document.querySelectorAll('input[data-mix]')];
    this.toastEl = document.getElementById('toast');
    this.introHint = document.getElementById('intro-hint');
    this.sceneButtons = [...document.querySelectorAll('.scene-btn')];
    this.toastTimer = 0;
    this.titleTimer = 0;
    this.titleHideTimer = 0;
    this.helpOpen = false;
    this.mixerOpen = false;
    this.started = false;

    this.enterBtn.addEventListener('click', () => {
      if (this.enterBtn.disabled) return;
      this.enterBtn.classList.add('is-waiting');
      this.enterBtn.disabled = true;
      this.onEnter?.();
    });

    for (const btn of this.sceneButtons) {
      btn.addEventListener('click', () => {
        this.onScene?.(btn.dataset.scene);
      });
    }

    this.mixerBtn?.addEventListener('click', () => this.toggleMixer());
    this.mixerClose?.addEventListener('click', () => this.closeMixer());
    for (const btn of this.todButtons) {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onTimeOfDay?.(btn.dataset.tod);
      });
    }
    this.dimBtn?.addEventListener('click', () => this.onToggleDim?.());
    this.mixerDimBtn?.addEventListener('click', () => this.onToggleDim?.());

    for (const btn of this.presetButtons) {
      btn.addEventListener('click', () => {
        const key = btn.dataset.preset;
        const preset = SLEEP_PRESETS[key];
        if (!preset) return;
        this.applyMixerPreset(key);
        this.onMixerChange?.(preset.mixer);
        this.toast(`已切换「${preset.label}」雨境`, 1800);
      });
    }

    for (const input of this.mixerSliders) {
      input.addEventListener('input', () => {
        const key = input.dataset.mix;
        const val = Number(input.value);
        this._updateSliderLabel(key, val);
        for (const p of this.presetButtons) p.classList.remove('is-active');
        this.onMixerChange?.({ [key]: val });
      });
    }

    for (const btn of this.timerButtons) {
      btn.addEventListener('click', () => {
        const mins = Number(btn.dataset.min || 0);
        for (const b of this.timerButtons) b.classList.toggle('is-active', b === btn);
        this.onSleepTimer?.(mins);
      });
    }

    this.audioBtn.addEventListener('click', () => this.onToggleMute?.());
    this.helpBtn.addEventListener('click', () => this.openHelp());
    this.helpClose.addEventListener('click', () => this.closeHelp());
    this.helpPanel.addEventListener('click', (e) => {
      if (e.target === this.helpPanel) this.closeHelp();
    });
    this.hideBtn.addEventListener('click', () => this.toggleHud(false));

    try {
      if (matchMedia('(pointer: coarse)').matches) {
        const note = document.querySelector('.boot-note');
        if (note) note.textContent = '建议使用电脑 Chrome / Edge · 触屏可拖拽环顾，但无法行走';
      }
    } catch (_) {
      /* ignore */
    }
  }

  setProgress(progress01, text) {
    const pct = Math.max(0, Math.min(100, Math.round(progress01 * 100)));
    if (text && this.loadText) this.loadText.textContent = text;
    if (this.loadPct) this.loadPct.textContent = `${pct}%`;
    if (this.loadFill) this.loadFill.style.width = `${pct}%`;
    if (this.loadBar) this.loadBar.setAttribute('aria-valuenow', String(pct));
  }

  setReady() {
    this.setProgress(1, '雨已经落下 · 可推门而入');
    this.bootStatus?.classList.add('is-ready');
    this.enterBtn.disabled = false;
  }

  finishBoot() {
    this.started = true;
    this.boot.classList.add('is-gone');
    this.hud.classList.add('is-visible');
    this.audioBtn.classList.remove('is-off');
  }

  skipBoot() {
    this.started = true;
    this.boot.classList.add('is-gone');
    this.hud.classList.add('is-visible');
  }

  showHud() {
    this.hud.classList.add('is-visible');
    this.hud.classList.remove('is-hidden');
  }

  setLoading(text) {
    this.loadText.textContent = text;
  }

  updateScene(scene) {
    this.markerIndex.textContent = scene.index;
    this.markerName.textContent = scene.title;
    for (const btn of this.sceneButtons) {
      btn.classList.toggle('is-active', btn.dataset.scene === scene.id);
    }
  }

  showIntroHint() {
    this.introHint?.classList.add('is-visible');
  }

  hideIntroHint() {
    this.introHint?.classList.remove('is-visible');
  }

  hideHudForIntro() {
    this.hud.classList.remove('is-visible');
    this.hud.classList.add('is-hidden');
  }

  showHudForIntroEnd() {
    this.hud.classList.remove('is-hidden');
    this.hud.classList.add('is-visible');
  }

  showTitle(scene, duration = 4600) {
    clearTimeout(this.titleTimer);
    clearTimeout(this.titleHideTimer);
    this.tcKicker.textContent = scene.kicker || 'CHAPTER';
    this.tcTitle.textContent = scene.title;
    this.tcPoem.innerHTML = (scene.poem || '').split('\n').join('<br />');
    this.titleCard.classList.add('is-visible');
    this.titleCard.setAttribute('aria-hidden', 'false');
    this.titleTimer = setTimeout(() => {
      this.titleCard.classList.remove('is-visible');
      this.titleCard.setAttribute('aria-hidden', 'true');
    }, duration);
  }

  hideTitle() {
    clearTimeout(this.titleTimer);
    this.titleCard.classList.remove('is-visible');
    this.titleCard.setAttribute('aria-hidden', 'true');
  }

  showPrompt(text) {
    if (!text) {
      this.promptEl.classList.remove('is-visible');
      this.promptEl.textContent = '';
      return;
    }
    this.promptEl.innerHTML = text;
    this.promptEl.classList.add('is-visible');
  }

  toast(text, duration = 2400) {
    clearTimeout(this.toastTimer);
    this.toastEl.textContent = text;
    this.toastEl.classList.add('is-visible');
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('is-visible'), duration);
  }

  setMuted(muted) {
    this.audioBtn.classList.toggle('is-off', muted);
    this.audioBtn.querySelector('.ico-sound').textContent = muted ? '○' : '◉';
    this.audioBtn.setAttribute('aria-label', muted ? '恢复声音' : '静音');
  }

  openHelp() {
    if (!this.started) return;
    if (this.mixerOpen) this.closeMixer();
    this.helpOpen = true;
    this.helpPanel.classList.add('is-visible');
    this.helpPanel.setAttribute('aria-hidden', 'false');
    this.onHelp?.(true);
  }

  closeHelp() {
    if (!this.helpOpen) return;
    this.helpOpen = false;
    this.helpPanel.classList.remove('is-visible');
    this.helpPanel.setAttribute('aria-hidden', 'true');
    this.onHelp?.(false);
  }

  openMixer() {
    if (!this.started || !this.mixerDrawer) return;
    if (this.helpOpen) this.closeHelp();
    this.mixerOpen = true;
    this.mixerDrawer.classList.add('is-visible');
    this.mixerDrawer.setAttribute('aria-hidden', 'false');
    this.mixerBtn?.classList.add('is-open');
    this.onMixerOpen?.(true);
  }

  closeMixer() {
    if (!this.mixerOpen || !this.mixerDrawer) return;
    this.mixerOpen = false;
    this.mixerDrawer.classList.remove('is-visible');
    this.mixerDrawer.setAttribute('aria-hidden', 'true');
    this.mixerBtn?.classList.remove('is-open');
    this.onMixerOpen?.(false);
  }

  toggleMixer() {
    if (this.mixerOpen) this.closeMixer();
    else this.openMixer();
  }

  applyMixerPreset(key) {
    const preset = SLEEP_PRESETS[key];
    if (!preset) return;
    for (const btn of this.presetButtons) {
      btn.classList.toggle('is-active', btn.dataset.preset === key);
    }
    this.syncMixerValues(preset.mixer);
  }

  syncMixerValues(values = {}) {
    for (const input of this.mixerSliders) {
      const k = input.dataset.mix;
      if (values[k] !== undefined) {
        input.value = String(values[k]);
        this._updateSliderLabel(k, values[k]);
      }
    }
  }

  _updateSliderLabel(key, val) {
    const el = this.mixerDrawer?.querySelector(`em[data-val="${key}"]`);
    if (el) el.textContent = `${Math.round(Number(val) * 100)}%`;
  }

  setDimMode(active) {
    this.dimBtn?.classList.toggle('is-active', !!active);
    this.mixerDimBtn?.classList.toggle('is-active', !!active);
    if (this.mixerDimState) this.mixerDimState.textContent = active ? '已开启' : '关闭';
  }

  setTimeOfDay(mode, { animating = false, progress = 1, clockText = null } = {}) {
    for (const btn of this.todButtons) {
      btn.classList.toggle('is-active', btn.dataset.tod === mode);
    }
    if (this.todSwitcher) {
      this.todSwitcher.classList.toggle('is-shifting', !!animating);
    }
    if (this.todClock && clockText) {
      this.todClock.textContent = clockText;
    }
    if (this.todBar) {
      this.todBar.style.transform = `scaleX(${animating ? Math.max(0.02, Math.min(1, progress)) : 0})`;
    }
  }

  updateSleepTimer(remainingSec, active) {
    if (!active || remainingSec <= 0) {
      if (this.timerBadge) {
        this.timerBadge.hidden = true;
        this.timerBadge.textContent = '';
      }
      if (this.mixerTimerStatus) this.mixerTimerStatus.textContent = '未开启';
      return;
    }
    const mins = Math.floor(remainingSec / 60);
    const secs = Math.floor(remainingSec % 60);
    const label = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    if (this.timerBadge) {
      this.timerBadge.hidden = false;
      this.timerBadge.textContent = label;
    }
    if (this.mixerTimerStatus) {
      this.mixerTimerStatus.textContent = remainingSec <= 60 ? `渐弱中 ${label}` : `剩余 ${label}`;
    }
  }

  hideHud() {
    if (this.mixerOpen) this.closeMixer();
    this.hud.classList.add('is-hidden');
  }

  toggleHud(force) {
    const hidden = typeof force === 'boolean' ? !force : !this.hud.classList.contains('is-hidden');
    if (hidden && this.mixerOpen) this.closeMixer();
    this.hud.classList.toggle('is-hidden', hidden);
    return !hidden;
  }

  showError(message) {
    const el = document.getElementById('error');
    const text = document.getElementById('error-text');
    if (text) text.textContent = String(message || 'Unknown WebGL error');
    if (el) el.hidden = false;
    this.boot?.classList.add('is-gone');
  }
}
