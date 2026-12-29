const $ = (id) => document.getElementById(id);

function makeGrainDataURL() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

let subtitleTimer = null;
let flashTimer = null;

export const ui = {
  el: {},

  init() {
    this.el = {
      boot: $('boot'),
      bootFill: $('boot-fill'),
      bootText: $('boot-text'),
      menu: $('menu'),
      overlay: $('overlay'),
      hud: $('hud'),
      lobbyUi: $('lobby-ui'),
      lobbyInfo: $('lobby-info'),
      objective: $('obj-text'),
      battery: $('battery-fill'),
      sanity: $('sanity-fill'),
      keyCount: $('key-count'),
      prompt: $('prompt'),
      subtitle: $('subtitle'),
      chatlog: $('chatlog'),
      chatbar: $('chatbar'),
      chatinput: $('chatinput'),
      netstatus: $('netstatus'),
      loading: $('loading'),
      loadingText: $('loading-text'),
      panel: $('panel'),
      panelTitle: $('panel-title'),
      panelBody: $('panel-body'),
      crosshair: $('crosshair'),
      danger: $('fx-danger'),
      flash: $('fx-flash'),
      grain: $('fx-grain'),
    };
    this.el.grain.style.backgroundImage = `url(${makeGrainDataURL()})`;
  },

  /* ---------- boot / menus ---------- */
  bootProgress(pct, text) {
    if (this.el.bootFill) this.el.bootFill.style.width = `${Math.round(pct * 100)}%`;
    if (text && this.el.bootText) this.el.bootText.textContent = text;
  },
  showBoot() {
    this.el.boot?.classList.remove('hidden');
    this.el.menu?.classList.add('hidden');
  },
  showMenu() {
    this.el.boot?.classList.add('hidden');
    this.el.menu?.classList.remove('hidden');
    this.el.overlay?.classList.remove('hidden');
    document.body.classList.remove('playing');
  },
  hideMenu() {
    this.el.menu?.classList.add('hidden');
    this.el.overlay?.classList.add('hidden');
    document.body.classList.add('playing');
  },

  bindMenu(handler) {
    this.el.menu?.querySelectorAll('button[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => handler(btn.dataset.act));
    });
  },

  /* ---------- panels ---------- */
  openPanel(title, html) {
    this.el.panelTitle.textContent = title;
    this.el.panelBody.innerHTML = html;
    this.el.panel.classList.remove('hidden');
    this.el.overlay.classList.remove('hidden');
    const close = this.el.panel.querySelector('[data-act="close"]');
    if (close) close.onclick = () => this.closePanel();
    return this.el.panelBody;
  },
  closePanel() {
    this.el.panel.classList.add('hidden');
    if (!this.el.menu.classList.contains('hidden') || !this.el.boot.classList.contains('hidden')) return;
    this.el.overlay.classList.add('hidden');
  },

  /* ---------- hud ---------- */
  showHud(show) {
    this.el.hud.classList.toggle('hidden', !show);
  },
  showLobbyUi(show) {
    this.el.lobbyUi.classList.toggle('hidden', !show);
  },
  setObjective(text) {
    this.el.objective.textContent = text;
  },
  setBattery(v) {
    this.el.battery.style.width = `${Math.max(0, Math.min(100, v))}%`;
    this.el.battery.style.background = v < 20 ? 'linear-gradient(90deg,#8e1f1c,#d1413c)' : '';
  },
  setSanity(v) {
    this.el.sanity.style.width = `${Math.max(0, Math.min(100, v))}%`;
  },
  setKeys(n) {
    this.el.keyCount.textContent = String(n);
  },
  prompt(text) {
    if (!text) {
      this.el.prompt.classList.add('hidden');
      this.el.crosshair.classList.remove('active');
      return;
    }
    this.el.prompt.textContent = text;
    this.el.prompt.classList.remove('hidden');
    this.el.crosshair.classList.add('active');
  },

  /* ---------- subtitles ---------- */
  subtitle(who, text, duration = 4200) {
    const el = this.el.subtitle;
    el.innerHTML = `${who ? `<span class="who">${who}</span>` : ''}${text}`;
    el.classList.add('show');
    clearTimeout(subtitleTimer);
    subtitleTimer = setTimeout(() => el.classList.remove('show'), duration);
  },
  say(lines, who, gap = 4200) {
    lines.forEach((line, i) => {
      setTimeout(() => this.subtitle(who, line, gap), i * gap);
    });
  },
  clearSubtitle() {
    clearTimeout(subtitleTimer);
    this.el.subtitle.classList.remove('show');
  },

  /* ---------- chat ---------- */
  chat(who, text, cls = '') {
    const div = document.createElement('div');
    div.className = `msg ${cls}`;
    div.innerHTML = cls === 'sys' ? text : `<span class="who">${who}</span>${text.replace(/</g, '&lt;')}`;
    this.el.chatlog.appendChild(div);
    while (this.el.chatlog.children.length > 9) this.el.chatlog.firstChild.remove();
    setTimeout(() => div.style.opacity = '0.6', 9000);
  },
  sys(text) {
    this.chat('', text, 'sys');
  },
  alert(text) {
    this.chat('', text, 'alert');
  },
  openChatInput(onSubmit) {
    this.el.chatbar.classList.remove('hidden');
    this.el.chatinput.value = '';
    this.el.chatinput.focus();
    const submit = () => {
      const v = this.el.chatinput.value.trim();
      this.el.chatbar.classList.add('hidden');
      this.el.chatinput.blur();
      if (v) onSubmit(v);
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => {
      if (e.code === 'Enter') {
        e.preventDefault();
        submit();
      } else if (e.code === 'Escape') {
        this.el.chatbar.classList.add('hidden');
        this.el.chatinput.blur();
        document.removeEventListener('keydown', onKey);
      }
    };
    this.el.chatinput.onblur = () => {
      this.el.chatbar.classList.add('hidden');
      document.removeEventListener('keydown', onKey);
    };
    document.addEventListener('keydown', onKey);
  },
  setNetStatus(text) {
    this.el.netstatus.textContent = text || '';
  },

  /* ---------- fx ---------- */
  flash(alpha = 1, duration = 260) {
    const el = this.el.flash;
    el.style.transition = 'none';
    el.style.opacity = String(alpha);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      el.style.transition = `opacity ${duration}ms ease-out`;
      el.style.opacity = '0';
    }, 30);
  },
  danger(v) {
    this.el.danger.style.opacity = String(Math.max(0, Math.min(1, v)));
  },
  loading(show, text = '불러오는 중…') {
    this.el.loading.classList.toggle('hidden', !show);
    this.el.loadingText.textContent = text;
  },
};

export { $ };
