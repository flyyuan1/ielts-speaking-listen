let schedule = [];
const dateSelect = document.querySelector('#planDate');
function todayInPlan() {
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
  return schedule.find(d => d.date === today) || (today < schedule[0].date ? schedule[0] : schedule.at(-1));
}
function markKey(date, id) { return 'speaking-practice:' + date + ':' + id; }
function refreshProgress() {
  const day = schedule.find(d => d.date === state.day);
  if (!day) return;
  const done = day.ids.filter(id => localStorage.getItem(markKey(day.date,id)) === '1').length;
  document.querySelector('#dayProgress').textContent = '本机已完成 ' + done + ' / ' + day.ids.length + ' 题';
}
const els = {
  list: document.querySelector('#questionList'),
  detail: document.querySelector('#readerContent'),
  search: document.querySelector('#searchInput'),
  count: document.querySelector('#resultCount'),
  toast: document.querySelector('#toast'),
};

const state = {
  items: [], byId: new Map(), filter: 'priority', day: null,
  query: '', selectedId: null, voices: [],
  rate: Number(localStorage.getItem('speaking-rate')) || 0.9,
  questionVoiceName: localStorage.getItem('speaking-question-voice') || '',
  answerVoiceName: localStorage.getItem('speaking-answer-voice') ?? localStorage.getItem('speaking-voice') ?? '',
  speechToken: 0, speaking: false, paused: false,
};

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => els.toast.classList.remove('show'), 3000);
}

function setSpeechStatus(text) {
  const status = document.querySelector('#audioStatus');
  if (status) status.textContent = text;
}

function updatePauseButton() {
  const button = document.querySelector('#pauseButton');
  if (!button) return;
  button.textContent = state.paused ? '继续' : '暂停';
  button.disabled = !state.speaking;
}

function stopSpeech() {
  state.speechToken += 1;
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  state.speaking = false;
  state.paused = false;
  updatePauseButton();
  setSpeechStatus('已停止播放');
}

function splitSpeech(text) {
  return text.replace(/\s*\n+\s*/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);
}

function speak(text, kind = 'answer') {
  if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
    showToast('这个浏览器没有提供语音朗读，请用 Chrome、Edge 或 Safari 打开。');
    return;
  }
  if (!text?.trim()) return;
  stopSpeech();
  const chunks = splitSpeech(text);
  const token = state.speechToken;
  const label = kind === 'question' ? '题目' : '答案';
  const voiceName = kind === 'question' ? state.questionVoiceName : state.answerVoiceName;
  const voice = state.voices.find(v => v.name === voiceName);
  state.speaking = true;
  state.paused = false;
  updatePauseButton();
  chunks.forEach((chunk, index) => {
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.lang = voice?.lang || 'en-GB';
    if (voice) utterance.voice = voice;
    utterance.rate = state.rate;
    utterance.pitch = 1;
    utterance.onstart = () => {
      if (token !== state.speechToken) return;
      setSpeechStatus(`正在朗读${label} · 第 ${index + 1}/${chunks.length} 句`);
    };
    utterance.onend = () => {
      if (token !== state.speechToken || index !== chunks.length - 1) return;
      state.speaking = false;
      state.paused = false;
      updatePauseButton();
      setSpeechStatus('播放结束。现在遮住英文，试着自己说一遍。');
    };
    utterance.onerror = event => {
      if (token !== state.speechToken || event.error === 'canceled' || event.error === 'interrupted') return;
      state.speaking = false;
      updatePauseButton();
      setSpeechStatus('语音未能播放。可以换一个英文声音后重试。');
    };
    window.speechSynthesis.speak(utterance);
  });
}

function refreshVoices() {
  if (!('speechSynthesis' in window)) return;
  state.voices = window.speechSynthesis.getVoices().filter(v => /^en\b|^en[-_]/i.test(v.lang));
  [
    ['#questionVoiceSelect', state.questionVoiceName],
    ['#answerVoiceSelect', state.answerVoiceName],
  ].forEach(([selector, selectedName]) => {
    const select = document.querySelector(selector);
    if (!select) return;
    select.replaceChildren();
    select.add(new Option('系统默认英语', ''));
    state.voices.forEach(v => select.add(new Option(`${v.name} (${v.lang})`, v.name)));
    select.value = state.voices.some(v => v.name === selectedName) ? selectedName : '';
  });
}

function getCandidates() {
  let candidates;
  if (state.day) {
    candidates = schedule.find(d => d.date === state.day).ids.map(id => state.byId.get(id)).filter(Boolean);

  } else if (state.filter === 'all') {
    candidates = state.items;
  } else {
    candidates = state.items.filter(item => String(item.part) === state.filter);
  }
  if (state.query) {
    const base = state.day ? candidates : ['1','2','3'].includes(state.filter)
      ? candidates : state.items;
    const q = state.query.toLocaleLowerCase();
    candidates = base.filter(item => [item.id, item.topic, item.question, item.questionZh, item.answer]
      .some(value => String(value || '').toLocaleLowerCase().includes(q)));
  }
  return candidates;
}

function questionRow(item) {
  const row = el('div', 'question-row' + (item.id === state.selectedId ? ' selected' : ''));
  row.dataset.id = item.id;
  const pick = el('button', 'question-pick');
  pick.type = 'button';
  pick.setAttribute('aria-label', `打开 ${item.id} ${item.topic}`);
  const meta = el('span', 'row-meta');
  meta.append(el('span', 'row-id', item.id), el('span', 'row-part', `Part ${item.part}`));
  pick.append(meta, el('span', 'row-title', item.part === 2 ? item.topic : item.question),
    el('span', 'row-subtitle', item.part === 2 ? item.question : item.topic));
  pick.addEventListener('click', () => selectItem(item.id, true));
  const play = el('button', 'row-play', '▶');
  play.type = 'button';
  play.title = '播放英文答案';
  play.setAttribute('aria-label', `播放 ${item.id} 的英文答案`);
  play.addEventListener('click', () => {
    selectItem(item.id, true);
    speak(item.answer);
  });
  row.append(pick, play);
  if (state.day) {
    const label = el('label', 'practice-check');
    const box = document.createElement('input');
    box.type = 'checkbox';
    const key = markKey(state.day, item.id);
    box.checked = localStorage.getItem(key) === '1';
    box.setAttribute('aria-label', '标记完成 ' + item.id);
    box.addEventListener('change', () => {
      if (box.checked) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
      refreshProgress();
    });
    label.append(box, '已练');
    row.append(label);
  }
  return row;
}

function renderList() {
  const items = getCandidates();
  const groups = new Map();
  const fragment = document.createDocumentFragment();
  let previousPart = null;
  for (const item of items) {
    if (state.day && item.part !== previousPart) {
      const labels = ['P1 · 话题连答', 'P2 · 一张题卡', 'P3 · 同主题追问'];
      fragment.append(el('h3', 'daily-part', labels[item.part - 1]));
      previousPart = item.part;
    }
    const row = questionRow(item);
    if (state.day || item.part === 2) {
      fragment.append(row);
      continue;
    }
    const key = item.id.split('-Q')[0];
    let group = groups.get(key);
    if (!group) {
      const details = el('details', 'topic-group');
      const summary = el('summary', 'topic-heading');
      const title = state.filter === 'all' ? `P${item.part} · ${item.topic}` : item.topic;
      const count = el('span', 'topic-count');
      summary.append(el('span', 'topic-title', title), count);
      details.append(summary);
      details.open = Boolean(state.query);
      fragment.append(details);
      group = { details, count, size: 0 };
      groups.set(key, group);
    }
    group.details.append(row);
    group.size++;
  }
  for (const group of groups.values()) group.count.textContent = group.size + ' 题';
  const topicCount = groups.size && state.filter !== 'all' ? groups.size + ' 个主题 · ' : '';
  els.count.textContent = topicCount + items.length + ' 题';
  if (!items.length) fragment.append(el('div', 'empty-list', '没有找到对应题目。可以换个关键词或切到“全部”。'));
  els.list.replaceChildren(fragment);
  els.list.scrollTop = 0;
}

function renderDetail(item) {
  els.detail.innerHTML = `<div class="reader-top"></div>
    <p class="reader-topic"></p><h2 class="reader-question"></h2><p class="reader-question-zh"></p>
    <div class="cue-card" hidden><strong>题卡提示</strong><ul></ul></div>
    <div class="audio-panel">
      <button id="playAnswer" class="play-main" type="button">▶ 听英文答案</button>
      <button id="playQuestion" class="audio-secondary" type="button">听题目</button>
      <button id="pauseButton" class="audio-secondary" type="button" disabled>暂停</button>
      <button id="stopButton" class="audio-secondary" type="button">停止</button>
      <label class="audio-select">语速 <select id="rateSelect" aria-label="选择朗读语速">
        <option value="0.75">0.75×</option><option value="0.85">0.85×</option><option value="0.9">0.9×</option>
        <option value="1">1.0×</option><option value="1.1">1.1×</option><option value="1.2">1.2×</option>
      </select></label>
      <div class="voice-settings">
        <label class="voice-choice">题目声音 <select id="questionVoiceSelect" aria-label="选择题目朗读声音"></select></label>
        <label class="voice-choice">答案声音 <select id="answerVoiceSelect" aria-label="选择答案朗读声音"></select></label>
      </div>
      <div id="audioStatus" class="audio-status" role="status">题目和答案可以分别选声音，语速共用。</div>
    </div>
    <div class="answer-header"><h3>参考答案</h3><div class="answer-tools"><button id="toggleAnswer" class="text-toggle" type="button">遮住英文</button></div></div>
    <div id="answerBody" class="answer-body"></div><div id="extraContent"></div>`;
  const tags = els.detail.querySelector('.reader-top');
  tags.append(el('span', 'tag', `PART ${item.part}`), el('span', 'tag code', item.id));
  if (item.part === 2 && item.provenanceType) tags.append(el('span', 'tag story', item.provenanceType));
  els.detail.querySelector('.reader-topic').textContent = item.topic;
  els.detail.querySelector('.reader-question').textContent = item.question;
  els.detail.querySelector('.reader-question-zh').textContent = item.questionZh || '';
  if (item.warning) {
    const warning = el('div', 'provenance');
    warning.append(el('strong', '', '题意提醒：'), document.createTextNode(item.warning));
    if (item.clarification) warning.append(el('p', '', `可先澄清：${item.clarification}`));
    els.detail.querySelector('.reader-question-zh').after(warning);
  }

  if (item.part === 2 && item.cueCard?.length) {
    const card = els.detail.querySelector('.cue-card');
    card.hidden = false;
    const list = card.querySelector('ul');
    item.cueCard.forEach((line, i) => {
      const li = el('li', '', line);
      if (item.cueCardZh?.[i]) li.append(el('div', 'zh-note', item.cueCardZh[i]));
      list.append(li);
    });
  }

  const body = els.detail.querySelector('#answerBody');
  if (item.part === 2) {
    const keywords = el('p', 'keywords');
    keywords.append(el('strong', '', '回忆关键词：'), document.createTextNode(item.keywords.join(' → ')));
    body.append(keywords);
    item.paragraphs.forEach((paragraph, index) => {
      body.append(el('p', 'answer-paragraph', paragraph));
      if (item.cluesZh?.[index]) body.append(el('p', 'zh-note', item.cluesZh[index]));
    });
  } else {
    body.append(el('p', 'short-answer', item.answer));
    if (item.ideaZh) body.append(el('p', 'zh-note', item.ideaZh));
    if (item.vocab) body.append(el('p', 'word-note', `词汇提示：${item.vocab}`));
  }
  const extra = els.detail.querySelector('#extraContent');
  if (item.part === 2 && item.extension) {
    const details = el('details', 'extension');
    details.append(el('summary', '', '可选延伸 · 需要继续说时再用'), el('p', '', item.extension));
    if (item.extensionZh) details.append(el('p', 'zh-note', item.extensionZh));
    extra.append(details);
  }
  if (item.provenance) {
    const note = el('div', 'provenance');
    note.append(el('strong', '', '素材说明：'), document.createTextNode(item.provenance));
    extra.append(note);
  }

  const supported = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  els.detail.querySelectorAll('.audio-panel button').forEach(button => { if (button.id !== 'stopButton') button.disabled = !supported; });
  if (!supported) setSpeechStatus('此浏览器没有提供朗读功能。请换用 Chrome、Edge 或 Safari。');
  els.detail.querySelector('#playAnswer').addEventListener('click', () => speak(item.answer));
  els.detail.querySelector('#playQuestion').addEventListener('click', () => speak(item.question, 'question'));
  els.detail.querySelector('#stopButton').addEventListener('click', stopSpeech);
  els.detail.querySelector('#pauseButton').addEventListener('click', () => {
    if (!state.speaking) return;
    if (state.paused) {
      window.speechSynthesis.resume();
      state.paused = false;
      setSpeechStatus('继续朗读');
    } else {
      window.speechSynthesis.pause();
      state.paused = true;
      setSpeechStatus('已暂停');
    }
    updatePauseButton();
  });
  const rateSelect = els.detail.querySelector('#rateSelect');
  rateSelect.value = String(state.rate);
  rateSelect.addEventListener('change', event => {
    state.rate = Number(event.target.value);
    localStorage.setItem('speaking-rate', String(state.rate));
    showToast('语速已设置，下次播放生效。');
  });
  els.detail.querySelector('#questionVoiceSelect').addEventListener('change', event => {
    state.questionVoiceName = event.target.value;
    localStorage.setItem('speaking-question-voice', state.questionVoiceName);
    showToast('题目声音已设置，下次播放生效。');
  });
  els.detail.querySelector('#answerVoiceSelect').addEventListener('change', event => {
    state.answerVoiceName = event.target.value;
    localStorage.setItem('speaking-answer-voice', state.answerVoiceName);
    showToast('答案声音已设置，下次播放生效。');
  });
  refreshVoices();
  els.detail.querySelector('#toggleAnswer').addEventListener('click', event => {
    const hidden = body.classList.toggle('hidden-english');
    event.target.textContent = hidden ? '显示英文' : '遮住英文';
  });
}

function selectItem(id, scroll = false) {
  const item = state.byId.get(id);
  if (!item) return;
  stopSpeech();
  state.selectedId = id;
  if (!state.day && location.hash.slice(1) !== id) history.replaceState(null, '', `#${id}`);
  els.list.querySelector('.question-row.selected')?.classList.remove('selected');
  const row = els.list.querySelector(`[data-id="${CSS.escape(id)}"]`);
  row?.classList.add('selected');
  renderDetail(item);
  if (scroll && matchMedia('(max-width: 960px)').matches) {
    document.querySelector('.reader').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function setFilter(filter, day = null) {
  stopSpeech();
  if (filter === 'priority' && !day) day = dateSelect.value || todayInPlan().date;
  state.query = ''; els.search.value = '';
  state.filter = filter;
  state.day = day;
  document.querySelectorAll('.filter-tab').forEach(button => {
    const active = button.dataset.filter === filter;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  document.querySelector('.day-strip').hidden = !day;
  if (day) {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    dateSelect.value = day;
    const entry = schedule.find(d => d.date === day);
    document.querySelector('#dayGuide').textContent = entry.minutes + ' 分钟 · ' + entry.guide;
    refreshProgress();
  }
  renderList();
  const first = getCandidates()[0];
  if (first) selectItem(first.id);
}

async function init() {
  try {
    const response = await fetch('./data.json?v=20261211-study');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const planResponse = await fetch('./schedule.json?v=20261211-order');
    if (!planResponse.ok) throw new Error('计划载入失败');
    schedule = await planResponse.json();
    for (const day of schedule) dateSelect.add(new Option(day.date.slice(5).replace('-', '/') + '　' + day.title, day.date));
    dateSelect.value = todayInPlan().date;
    state.items = data.items;
    state.byId = new Map(state.items.map(item => [item.id, item]));
    if (data.items.length !== 503 || data.counts.p1 !== 205 || data.counts.p2 !== 53 || data.counts.p3 !== 245) {
      throw new Error('题库条目数量不正确');
    }
    const originalHashId = decodeURIComponent(location.hash.slice(1));
    const hashId = data.legacyIdMap?.[originalHashId] || originalHashId;
    if (originalHashId && !state.byId.has(hashId)) showToast('这个旧题号未直接对应最终版原题，已打开当前练习清单。');
    if (hashId && state.byId.has(hashId)) {
      state.filter = String(state.byId.get(hashId).part);
      setFilter(state.filter);
      const group = els.list.querySelector(`[data-id="${CSS.escape(hashId)}"]`)?.closest('details');
      if (group) group.open = true;
      selectItem(hashId);
    } else {
      setFilter('priority', todayInPlan().date);
    }
    if ('speechSynthesis' in window) {
      refreshVoices();
      window.speechSynthesis.onvoiceschanged = refreshVoices;
    }
  } catch (error) {
    els.detail.replaceChildren(el('div', 'reader-loading', `题库暂时载入失败：${error.message}。请刷新网页重试。`));
    els.count.textContent = '载入失败';
  }
}

document.querySelectorAll('.filter-tab').forEach(button => button.addEventListener('click', () => setFilter(button.dataset.filter)));
dateSelect.addEventListener('change', () => setFilter('priority', dateSelect.value));
document.querySelector('#todayBtn').addEventListener('click', () => setFilter('priority', todayInPlan().date));
els.search.addEventListener('input', event => { state.query = event.target.value.trim(); renderList(); });
window.addEventListener('hashchange', () => {
  const id = decodeURIComponent(location.hash.slice(1));
  if (state.byId.has(id) && id !== state.selectedId) selectItem(id);
});
window.addEventListener('beforeunload', stopSpeech);
init();
