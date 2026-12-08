const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const ABCD = ['A', 'B', 'C', 'D'];
const number = new Intl.NumberFormat('th-TH');
const sessions = sessionStorage;
const requestTimeout = 5000;
const pollInterval = 600;
let config;
let connection;
let polling;
let timer;
let toastTimer;
let renderKey;
let current;
let formBusy = false;

const icon = name => `<span class="icon" style="--icon:url('/icons/${name}.svg')" aria-hidden="true"></span>`;
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const logo = () => `<a class="brand" href="/" aria-label="QuizMix หน้าหลัก"><span class="brand-icon">${icon('zap')}</span><span>QuizMix<span class="brand-dot">.</span></span></a>`;
const categoryById = id => config.categories.find(category => category.id === id);
const letter = (value, extra = '') => `<span class="letter letter-${value.toLowerCase()} ${extra}">${value}</span>`;
const button = (label, action, symbol, extra = '') => `<button class="button ${extra}" data-action="${action}">${symbol ? icon(symbol) : ''}${label}</button>`;

async function request(path, { body, token } = {}) {
  const options = { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(requestTimeout) };
  if (token) options.headers.Authorization = 'Bearer ' + token;
  if (body) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  let data;
  try {
    response = await fetch(path, options);
    data = await response.json();
  } catch {
    if (options.signal.aborted) throw new Error('การเชื่อมต่อใช้เวลานานเกินไป');
    if (!response || response.ok) throw new Error('เชื่อมต่อระบบไม่ได้ ลองอีกครั้ง');
    data = {};
  }
  if (!response.ok) throw Object.assign(new Error(data.error || 'เชื่อมต่อระบบไม่ได้ ลองอีกครั้ง'), { status: response.status });
  return data;
}

function notify(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
}

function artwork() {
  return `<div class="hero-art" aria-hidden="true">
    <div class="orbit orbit-one"></div><div class="orbit orbit-two"></div>
    <span class="art-dot dot-one"></span><span class="art-dot dot-two"></span><span class="art-dot dot-three"></span>
    <span class="spark spark-one">✦</span><span class="spark spark-two">✧</span><span class="spark spark-three">✦</span>
    <div class="art-card art-back"><i></i><i></i><i></i></div>
    <div class="art-card art-front"><span>?</span></div>
    <div class="art-tile art-check">${icon('check')}</div>
    <div class="art-tile art-zap">${icon('zap')}</div>
  </div>`;
}

function sidebar() {
  return `<aside class="sidebar">
    ${logo()}
    <div class="nav-group">
      <span class="nav-caption">เมนูหลัก</span>
      <nav aria-label="เมนูหลัก">
        <a class="nav-item active" href="/" aria-current="page" aria-label="หน้าหลัก">${icon('layout-grid')}<span>หน้าหลัก</span></a>
        <button class="nav-item" data-action="setup" aria-label="สร้างห้อง">${icon('circle-plus')}<span>สร้างห้อง</span></button>
        <button class="nav-item" data-action="join" aria-label="เข้าร่วมห้อง">${icon('scan-line')}<span>เข้าร่วมห้อง</span></button>
        <a class="nav-item" href="#categories" aria-label="คลังคำถาม">${icon('library-big')}<span>คลังคำถาม</span></a>
      </nav>
    </div>
    <div class="side-bottom">
      <button class="nav-item" data-action="help" aria-label="วิธีเล่น">${icon('circle-help')}<span>วิธีเล่น</span></button>
      <div class="side-rule"></div>
      <div class="connection"><span></span> พร้อมเล่น</div>
    </div>
  </aside>`;
}

function renderHome() {
  const total = config.categories.reduce((count, item) => count + item.count, 0);
  app.innerHTML = `<div class="dashboard">
    ${sidebar()}
    <main class="main">
      <header class="topbar">
        <div class="page-name"><span class="top-home">${icon('layout-grid')}</span><span>หน้าหลัก</span></div>
        <div class="mobile-brand">${logo()}</div>
        ${button('วิธีเล่น', 'help', 'circle-help', 'button-white small top-help')}
      </header>
      <div class="content">
        <section class="hero">
          <div class="hero-copy">
            <div class="hero-label"><span></span> เกมตอบคำถามแบบเล่นสด</div>
            <h1>พร้อมประลอง<br><em>ความรู้รอบตัว?</em></h1>
            <p>ชวนเพื่อนมาแข่งตอบคำถาม 20 ข้อ<br>ตอบถูก ยิ่งไว ยิ่งได้คะแนน!</p>
            ${button('สร้างห้องเกม', 'setup', 'plus', 'button-lime hero-button')}
          </div>
          ${artwork()}
        </section>
        <section class="quick-grid" aria-label="เริ่มเล่น">
          <article class="quick-card">
            <span class="quick-icon violet">${icon('monitor')}</span>
            <div class="quick-copy"><h2>เป็นโฮสต์</h2><p>เปิดจอหลัก สร้างห้อง แล้วชวนเพื่อนมาสแกน QR</p></div>
            <button class="icon-button quick-arrow" data-action="setup" aria-label="สร้างห้องเกม">${icon('arrow-right')}</button>
          </article>
          <article class="quick-card">
            <span class="quick-icon mint">${icon('smartphone')}</span>
            <div class="quick-copy"><h2>เข้าร่วมห้อง</h2><p>มีรหัสห้องแล้ว? ใช้มือถือเข้ามาเล่นได้เลย</p></div>
            <button class="icon-button quick-arrow" data-action="join" aria-label="เข้าร่วมห้อง">${icon('arrow-right')}</button>
          </article>
        </section>
        <section class="categories" id="categories">
          <div class="section-head">
            <div><h2>คลังคำถาม</h2><p>สุ่มคำถามยากง่ายจากหลายหมวดในแต่ละเกม</p></div>
            <span class="count-pill">${icon('layers-3')} ${total} คำถาม</span>
          </div>
          <div class="category-grid">
            ${config.categories.map(category => `<article class="category-card"><span class="category-icon ${category.color}">${icon(category.icon)}</span><div><h3>${category.name}</h3><p>${category.count} คำถาม</p></div></article>`).join('')}
          </div>
        </section>
        <footer class="dashboard-footer"><span>QuizMix</span><span>20 ข้อ · 4 ตัวเลือก</span></footer>
      </div>
    </main>
  </div>`;
}

function modal(title, subtitle, contents) {
  dialog.innerHTML = `<div class="dialog-inner">
    <button type="button" class="icon-button dialog-close" data-action="close" aria-label="ปิด">${icon('x')}</button>
    <h2>${title}</h2><p class="muted dialog-subtitle">${subtitle}</p>${contents}
  </div>`;
  dialog.setAttribute('aria-label', title);
  if (!dialog.open) dialog.showModal();
}

function showSetup() {
  modal('สร้างห้องเกม', 'เลือกหมวดและเวลาตอบ แล้วให้เพื่อนสแกน QR เพื่อเข้าห้อง', `
    <form id="setup-form">
      <fieldset><legend>หมวดคำถาม <span class="muted">(เลือกอย่างน้อย 1 หมวด)</span></legend>
        <div class="topic-options">
          ${config.categories.map(category => `<label class="topic-option"><input type="checkbox" name="category" value="${category.id}" checked>
          <span class="category-icon ${category.color}">${icon(category.icon)}</span><span>${category.name}</span>${icon('check')}</label>`).join('')}
        </div>
      </fieldset>
      <label class="form-label" for="seconds">เวลาต่อข้อ</label>
      <select id="seconds" name="seconds">${config.allowedSeconds.map(seconds => `<option value="${seconds}" ${seconds === config.defaultSeconds ? 'selected' : ''}>${seconds} วินาที</option>`).join('')}</select>
      <p class="field-error" role="alert"></p>
      <button class="button button-primary wide" type="submit">${icon('plus')} สร้างห้องเกม</button>
    </form>`);
}

function joinForm(code = '') {
  return `<form id="join-form">
    <label class="form-label" for="room-code">รหัสห้อง</label>
    <input id="room-code" name="code" value="${escape(code)}" placeholder="เช่น M7K9Q2" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="6" minlength="6" pattern="[A-Za-z0-9]{6}" required>
    <label class="form-label" for="nickname">ชื่อเล่น</label>
    <input id="nickname" name="name" placeholder="ชื่อที่จะแสดงในเกม" maxlength="24" autocomplete="nickname" required>
    <p class="field-error" role="alert"></p>
    <button class="button button-primary wide" type="submit">${icon('arrow-right')} เข้าร่วมห้อง</button>
  </form>`;
}

function showHelp() {
  const steps = [
    ['monitor', 'สร้างห้องบนจอหลัก', 'โฮสต์เลือกหมวดและเวลาตอบ แล้วแสดง QR หรือส่งลิงก์ให้เพื่อน'],
    ['scan-line', 'สแกนเพื่อเข้าห้อง', 'ใช้กล้องมือถือสแกน QR หรือกรอกรหัสห้อง แล้วตั้งชื่อเล่น'],
    ['timer', 'เลือก A–D ให้ทันเวลา', 'อ่านโจทย์และช้อยส์จากจอหลัก กดคำตอบครั้งเดียวบนมือถือ คนอื่นจะไม่เห็นว่าคุณเลือกอะไร'],
    ['trophy', 'ชนะด้วยคะแนนรวม', 'ตอบถูกได้ 500 คะแนน บวกโบนัสความเร็วสูงสุด 500 คะแนน ครบ 20 ข้อ คะแนนสูงสุดเป็นผู้ชนะร่วมกันได้หากเสมอ'],
  ];
  modal('วิธีเล่น', 'หนึ่งจอหลักสำหรับโจทย์ และมือถือคนละเครื่องสำหรับตอบ', `
    <ol class="help-list">${steps.map(([image, title, text]) => `<li><span class="quick-icon violet">${icon(image)}</span><div><strong>${title}</strong><p>${text}</p></div></li>`).join('')}</ol>
    ${button('เข้าใจแล้ว', 'close', 'check', 'button-primary wide')}`);
}

function playerShell(contents, sub = '') {
  return `<main class="player-page">
    <header class="player-header">${logo()}${sub}</header>
    <div class="player-content">${contents}</div>
  </main>`;
}

function renderJoin(code) {
  app.innerHTML = playerShell(`<section class="player-card">
    <span class="quick-icon violet">${icon('scan-line')}</span>
    <h1>เข้าร่วมห้อง</h1><p class="muted">ใส่รหัสห้องจากจอหลักและชื่อเล่นของคุณ</p>
    ${joinForm(code)}
    <a class="text-link" href="/">${icon('arrow-left')} กลับหน้าหลัก</a>
  </section>`);
}

function hostShell(contents, code) {
  return `<main class="host-page">
    <header class="host-header">
      ${logo()}
      <div class="host-header-right"><span class="host-chip">${icon('monitor')} จอหลัก</span><span class="room-pill">รหัสห้อง <b>${code}</b></span></div>
    </header>
    <div class="host-content">${contents}</div>
  </main>`;
}

function lobby(state) {
  const tags = state.categoryIds.map(id => categoryById(id)).map(category => `<span class="tag ${category.color}">${category.name}</span>`).join('');
  return `<div class="host-title"><span class="eyebrow">${icon('radio')} ล็อบบี้</span><h1>ชวนเพื่อนเข้าห้อง</h1><p class="muted">ให้ผู้เล่นใช้มือถือสแกน QR หรือกรอกรหัสห้อง</p></div>
    <div class="lobby-grid">
      <section class="panel qr-panel">
        <div class="qr-image"><img id="room-qr" alt="สแกน QR เพื่อเข้าห้อง ${state.code}" width="210" height="210"></div>
        <span class="muted">รหัสห้อง</span>
        <strong class="room-code">${state.code}</strong>
        <div class="share-buttons">${button('คัดลอกลิงก์', 'copy', 'link', 'button-outline small')}${button('เปิดหน้าตอบ', 'open-join', 'external-link', 'button-outline small')}</div>
      </section>
      <section class="panel roster-panel">
        <div class="panel-title"><h2>${icon('users')} ผู้เล่นในห้อง</h2><span class="count-pill">${state.playerCount} คน</span></div>
        <div class="roster-list">${state.players.length ? state.players.map((player, index) => `<span class="roster-player"><span class="avatar avatar-${index % 4}">${escape([...player.name][0])}</span>${escape(player.name)}</span>`).join('') : `<div class="roster-empty"><span class="quick-icon violet">${icon('users')}</span><p>กำลังรอผู้เล่นเข้าห้อง</p></div>`}</div>
        <div class="room-settings"><span>${icon('list-checks')} ${state.questionCount} ข้อ</span><span>${icon('timer')} ${state.seconds} วินาทีต่อข้อ</span></div>
        <div class="room-tags">${tags}</div>
        <button class="button button-primary wide" data-action="start" ${state.playerCount ? '' : 'disabled'}>${icon('play')} เริ่มเกม</button>
      </section>
    </div>`;
}

function questionHeader(state) {
  const category = categoryById(state.category);
  return `<div class="question-meta"><span class="eyebrow">คำถาม ${state.index + 1} / ${state.questionCount}</span><span class="tag ${category.color}">${icon(category.icon)} ${category.name}</span></div>
    <div class="progress" aria-label="ความคืบหน้า"><span style="width:${(state.index + 1) * 100 / state.questionCount}%"></span></div>`;
}

function ticking() {
  return `<div class="timer-group"><span class="timer-number">${icon('timer')} <strong data-time>–</strong> วินาที</span><div class="time-track"><span data-time-bar></span></div></div>`;
}

function nextCountdown(state) {
  const label = state.index === state.questionCount - 1 ? 'แสดงผลเกมใน' : 'ข้อถัดไปใน';
  return `<span class="muted next-countdown">${label} <strong data-next-time>–</strong> วินาที</span>`;
}

function pauseNotice(state) {
  return state.pausedAt ? `<div class="pause-notice" role="status">${icon('pause')} เกมหยุดชั่วคราว</div>` : '';
}

function hostQuestion(state) {
  const reveal = state.phase === 'reveal';
  const advanceButton = state.pausedAt ? '' : button(state.index === state.questionCount - 1 ? 'สรุปผลเกม' : 'คำถามถัดไป', 'next', 'arrow-right', 'button-primary');
  return `<div class="round-controls" role="group" aria-label="ควบคุมเกม">
    ${state.pausedAt ? button('เล่นต่อ', 'resume', 'play', 'button-primary small') : button('หยุดชั่วคราว', 'pause', 'pause', 'button-outline small')}
    ${button('จบรอบ', 'confirm-end', 'square', 'button-outline small')}
  </div><section class="panel question-panel">
    ${questionHeader(state)}
    ${pauseNotice(state)}
    <div class="question-title"><h1>${escape(state.question.prompt)}</h1>${reveal ? `<span class="reveal-label">${icon('circle-check')} เฉลย</span>` : ticking()}</div>
    <div class="answer-grid">${state.question.options.map((option, index) => `<div class="answer-option ${reveal ? index === state.question.correct ? 'is-correct' : 'is-dim' : ''}">
      ${letter(ABCD[index])}<strong>${escape(option)}</strong>${reveal && index === state.question.correct ? icon('circle-check') : ''}</div>`).join('')}</div>
    <div class="question-footer"><span>${icon('users')} ตอบแล้ว <strong data-answer-count>${state.answerCount}</strong> / ${state.playerCount} คน</span>
      ${reveal ? `<div class="reveal-actions">${nextCountdown(state)}${advanceButton}</div>` : '<span class="muted">เลือกคำตอบบนมือถือ</span>'}</div>
  </section>`;
}

function playerQuestion(state) {
  const reveal = state.phase === 'reveal';
  const answered = Number.isInteger(state.me.choice);
  let status = 'อ่านคำถามและตัวเลือกจากจอหลัก';
  if (reveal) status = answered ? (state.me.points ? `ตอบถูก! +${number.format(state.me.points)} คะแนน` : 'ข้อนี้ได้ 0 คะแนน') : 'หมดเวลา ข้อนี้ได้ 0 คะแนน';
  else if (answered) status = 'ส่งคำตอบแล้ว รอเฉลยจากจอหลัก';
  return `<section class="player-card player-question">
    ${questionHeader(state)}
    ${pauseNotice(state)}
    <h1>${reveal ? 'จบข้อนี้แล้ว' : answered ? 'ส่งคำตอบแล้ว' : 'เลือกคำตอบ'}</h1>
    <p class="${reveal && state.me.points ? 'points-message' : 'muted'}" aria-live="polite">${status}</p>
    ${reveal ? nextCountdown(state) : ticking()}
    <div class="phone-choices">${ABCD.map((value, index) => `<button class="letter letter-${value.toLowerCase()} phone-choice ${state.me.choice === index ? 'selected' : ''}" data-choice="${index}" aria-pressed="${state.me.choice === index}" ${reveal || answered || state.pausedAt ? 'disabled' : ''}>${value}${state.me.choice === index ? icon('check') : ''}</button>`).join('')}</div>
    <div class="private-note">${icon('lock-keyhole')} คำตอบของคุณเป็นส่วนตัว</div>
  </section>`;
}

function results(state, host) {
  const winners = state.standings.filter(player => player.place === 1);
  const mine = state.standings.find(player => player.id === state.me?.id);
  const playedCount = state.index + 1;
  const endedEarly = playedCount < state.questionCount;
  return `<section class="panel results-panel">
    <div class="results-hero"><span class="trophy-tile">${icon('trophy')}</span><h1>จบเกมแล้ว!</h1>
      ${endedEarly ? `<p>โฮสต์จบรอบหลังเปิดคำถาม ${playedCount} จาก ${state.questionCount} ข้อ</p>` : ''}
      <p>${winners.length > 1 ? 'ผู้ชนะร่วม' : 'ผู้ชนะ'} <strong>${winners.map(player => escape(player.name)).join(', ')}</strong></p>
      <span class="winner-score">${number.format(winners[0].score)} คะแนน</span>
    </div>
    ${mine ? `<div class="personal-result">คุณได้อันดับ <strong>${mine.place}</strong> · <strong>${number.format(mine.score)}</strong> คะแนน</div>` : ''}
    <div class="standings"><h2>อันดับคะแนน</h2>
      <ol>${state.standings.map(player => `<li class="${player.id === state.me?.id ? 'mine' : ''}">
        <span class="rank ${player.place === 1 ? 'first' : ''}">${player.place}</span><strong>${escape(player.name)}</strong>
        <span class="correct-count">ถูก ${player.correct}/${playedCount}</span><b>${number.format(player.score)}</b></li>`).join('')}</ol>
    </div>
    <div class="results-actions">${host ? button('เล่นอีกครั้ง', 'replay', 'rotate-ccw', 'button-primary') : ''}<a class="button button-outline" href="/">${icon('house')} หน้าหลัก</a></div>
  </section>`;
}

function renderRoom(state) {
  const host = connection.role === 'host';
  if (host) {
    const content = state.phase === 'lobby' ? lobby(state)
      : state.phase === 'finished' ? results(state, true) : hostQuestion(state);
    app.innerHTML = hostShell(content, state.code);
    if (state.phase === 'lobby') loadQr();
    return;
  }
  const content = state.phase === 'lobby' ? `<section class="player-card wait-card">
    <span class="quick-icon mint">${icon('circle-check')}</span><h1>เข้าห้องแล้ว!</h1>
    <p class="muted">สวัสดี ${escape(state.me.name)} รอโฮสต์เริ่มเกม แล้วดูคำถามบนจอหลัก</p>
    <span class="count-pill">${icon('users')} ${state.playerCount} คนในห้อง</span></section>`
    : state.phase === 'finished' ? results(state, false) : playerQuestion(state);
  app.innerHTML = playerShell(content, `<span class="room-pill">${state.code}</span>`);
}

function joinLink() {
  return new URL('/join/' + connection.code, config.publicOrigin || location.origin).href;
}

function loadQr() {
  const room = connection;
  const img = document.querySelector('#room-qr');
  if (!img) return;
  if (room.qr) {
    img.src = room.qr;
    return;
  }
  if (room.qrLoading) return;
  room.qrLoading = true;
  const query = new URLSearchParams({ origin: location.origin });
  fetch(`/api/rooms/${room.code}/qr?${query}`, { headers: { Authorization: 'Bearer ' + room.token } })
    .then(response => {
      if (!response.ok) throw new Error('QR');
      return response.blob();
    }).then(blob => {
      room.qr = URL.createObjectURL(blob);
      if (connection === room && document.querySelector('#room-qr')) document.querySelector('#room-qr').src = room.qr;
    }).catch(() => {
      if (connection === room) notify('โหลด QR ไม่สำเร็จ ใช้รหัสห้องหรือลิงก์เพื่อเข้าร่วม');
    }).finally(() => { room.qrLoading = false; });
}

function updateTimer() {
  if (!current) return;
  const elapsed = performance.now() - current.receivedAt;
  const serverNow = current.pausedAt ?? (current.serverTime + elapsed);
  if (current.phase === 'reveal') {
    const readout = document.querySelector('[data-next-time]');
    if (readout) readout.textContent = Math.max(0, Math.ceil((current.revealDeadline - serverNow) / 1000));
    return;
  }
  if (current.phase !== 'question') return;
  const remaining = Math.min(current.seconds * 1000, Math.max(0, current.deadline - serverNow));
  const readout = document.querySelector('[data-time]');
  const bar = document.querySelector('[data-time-bar]');
  if (readout) readout.textContent = Math.ceil(remaining / 1000);
  if (bar) {
    bar.style.width = (remaining / (current.seconds * 10)) + '%';
    bar.classList.toggle('urgent', remaining <= 5000);
  }
  if (remaining === 0) {
    document.querySelectorAll('[data-choice]').forEach(button => { button.disabled = true; });
  }
}

function applyState(state) {
  current = { ...state, receivedAt: performance.now() };
  const { serverTime, answerCount, ...view } = state;
  const key = JSON.stringify(view);
  if (key !== renderKey) {
    renderKey = key;
    renderRoom(state);
  } else {
    const count = document.querySelector('[data-answer-count]');
    if (count && count.textContent !== String(answerCount)) count.textContent = answerCount;
  }
  updateTimer();
}

function roomError(message) {
  app.innerHTML = playerShell(`<section class="player-card">
    <span class="quick-icon violet">${icon('circle-alert')}</span><h1>เปิดห้องไม่ได้</h1>
    <p class="muted">${escape(message)}</p>
    <a class="button button-primary wide" href="/">${icon('house')} กลับหน้าหลัก</a>
  </section>`);
}

function scheduleRoomPoll(delay = pollInterval) {
  if (!connection || connection.busy || connection.polling) return;
  clearTimeout(polling);
  polling = setTimeout(pollRoom, delay);
}

async function pollRoom() {
  const room = connection;
  if (!room || room.busy || room.polling) return;
  const revision = room.revision;
  room.polling = true;
  try {
    const state = await request('/api/rooms/' + room.code, { token: room.token });
    if (connection !== room || revision !== room.revision) return;
    if (room.offline) {
      room.offline = false;
      notify('เชื่อมต่อกลับมาแล้ว');
    }
    applyState(state);
  } catch (error) {
    if (connection !== room || revision !== room.revision) return;
    if ([401, 404].includes(error.status)) {
      sessions.removeItem(room.role + ':' + room.code);
      connection = null;
      clearInterval(timer);
      if (room.role === 'player' && error.status === 401) renderJoin(room.code);
      else roomError(error.message);
      return;
    }
    if (!room.offline) {
      room.offline = true;
      notify('การเชื่อมต่อขัดข้อง กำลังเชื่อมต่อใหม่');
    }
  } finally {
    room.polling = false;
    if (connection === room) scheduleRoomPoll();
  }
}

function connect(role, code, token) {
  clearTimeout(polling);
  clearInterval(timer);
  if (connection?.qr) URL.revokeObjectURL(connection.qr);
  current = null;
  renderKey = null;
  connection = { role, code, token, revision: 0 };
  sessions.setItem(role + ':' + code, token);
  app.innerHTML = playerShell('<p class="loading" role="status">กำลังเปิดห้อง…</p>');
  void pollRoom();
  timer = setInterval(updateTimer, 100);
}

async function mutate(endpoint, body) {
  const room = connection;
  if (!room || room.busy) return;
  room.busy = true;
  room.revision++;
  const buttons = [...document.querySelectorAll(endpoint === 'answer' ? '[data-choice]:enabled' : `[data-action="${body.action}"]:enabled`)];
  buttons.forEach(button => { button.disabled = true; });
  try {
    const state = await request(`/api/rooms/${room.code}/${endpoint}`, { token: room.token, body });
    if (connection === room) applyState(state);
  } catch (error) {
    notify(error.message);
    buttons.forEach(button => { button.disabled = false; });
    updateTimer();
  } finally {
    room.busy = false;
    if (connection === room) scheduleRoomPoll(0);
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) scheduleRoomPoll(0);
});
window.addEventListener('online', () => scheduleRoomPoll(0));

async function copyLink() {
  const link = joinLink();
  try {
    await navigator.clipboard.writeText(link);
    notify('คัดลอกลิงก์เข้าห้องแล้ว');
  } catch {
    modal('ลิงก์เข้าห้อง', 'เลือกและคัดลอกลิงก์นี้เพื่อแชร์ให้ผู้เล่น', `<input id="share-url" aria-label="ลิงก์เข้าห้อง" readonly value="${escape(link)}">`);
    document.querySelector('#share-url').select();
  }
}

document.addEventListener('click', event => {
  const target = event.target.closest('button[data-action], button[data-choice]');
  if (!target) return;
  if (target.dataset.choice !== undefined) {
    if (current?.phase === 'question' && !current.pausedAt) void mutate('answer', { choice: Number(target.dataset.choice), index: current.index });
    return;
  }
  const action = target.dataset.action;
  if (action === 'setup') showSetup();
  if (action === 'join') modal('เข้าร่วมห้อง', 'ใส่รหัสห้องจากจอหลักและชื่อเล่นของคุณ', joinForm());
  if (action === 'help') showHelp();
  if (action === 'close') dialog.close();
  if (action === 'copy') void copyLink();
  if (action === 'open-join') window.open(joinLink(), '_blank', 'noopener');
  if (action === 'confirm-end') modal('จบรอบนี้หรือไม่?', 'เกมจะแสดงอันดับจากคะแนนที่ผู้เล่นเก็บได้ถึงตอนนี้',
    `<div class="confirm-actions">${button('ยกเลิก', 'close', null, 'button-outline')}${button('จบรอบและดูคะแนน', 'end', 'square', 'button-primary')}</div>`);
  if (action === 'end') dialog.close();
  if (['start', 'next', 'replay', 'pause', 'resume', 'end'].includes(action)) void mutate('action', { action, index: current?.index });
});

dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close();
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!['setup-form', 'join-form'].includes(form.id)) return;
  event.preventDefault();
  if (formBusy) return;
  const values = new FormData(form);
  const submit = form.querySelector('button[type="submit"]');
  const message = form.querySelector('.field-error');
  formBusy = true;
  submit.disabled = true;
  message.textContent = '';
  try {
    if (form.id === 'setup-form') {
      const categories = values.getAll('category');
      const data = await request('/api/rooms', { body: { categories, seconds: Number(values.get('seconds')) } });
      sessions.setItem('host:' + data.code, data.hostToken);
      location.assign('/host/' + data.code);
    } else {
      const code = String(values.get('code')).trim().toUpperCase();
      const saved = sessions.getItem('player:' + code);
      let playerToken = saved;
      if (saved) {
        try {
          await request('/api/rooms/' + code, { token: saved });
        } catch (error) {
          if (error.status !== 401) throw error;
          playerToken = null;
        }
      }
      if (!playerToken) {
        const data = await request(`/api/rooms/${code}/join`, { body: { name: values.get('name') } });
        playerToken = data.token;
      }
      sessions.setItem('player:' + code, playerToken);
      location.assign('/join/' + code);
    }
  } catch (error) {
    message.textContent = error.message;
  } finally {
    formBusy = false;
    submit.disabled = false;
  }
});

async function init() {
  try {
    config = await request('/api/config');
  } catch {
    roomError('เชื่อมต่อระบบไม่ได้ ลองเปิดหน้าใหม่อีกครั้ง');
    return;
  }
  const [route, rawCode] = location.pathname.split('/').filter(Boolean);
  const code = rawCode?.toUpperCase() || '';
  if (route === 'host') {
    const hostToken = sessions.getItem('host:' + code);
    if (hostToken) connect('host', code, hostToken);
    else roomError('เปิดลิงก์นี้จากแท็บที่ใช้สร้างห้อง หรือสร้างห้องใหม่');
  } else if (route === 'join') {
    const playerToken = sessions.getItem('player:' + code);
    if (playerToken) connect('player', code, playerToken);
    else renderJoin(code);
  } else {
    renderHome();
  }
}

void init();
