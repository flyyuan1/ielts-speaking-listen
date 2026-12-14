let schedule = [];
let activeDay = null;
const oldOfflineKey = 'speaking-p1-completed-202612';
const offlineKey = 'speaking-p1-completed-202612-234';
const supplementDates = new Map();
const extraTab = '补问';
const originOrder = ['必考题', '保留题', '新题'];
const originStyles = ['required', 'retained', 'new'];
const movedKeys = new Set();

// Keep the original date's record. Only copy a moved main task, never a review.
function carryOverPractice() {
  const migrated = 'speaking-retained-plan-20261214';
  const firstVisit = !localStorage.getItem(migrated);
  const added = 'speaking-extra-plan-20261214';
  const update = !localStorage.getItem(added);
  for (const day of schedule) {
    for (const id of day.ids) {
      if (day.review?.includes(id)) continue;
      if (state.byId.get(id)?.supplement) supplementDates.set(id, day.date);
      const from = day.movedFrom?.[id.split('-Q')[0]];
      if (!from) continue;
      const oldKey = markKey(from, id);
      movedKeys.add(oldKey);
      if ((firstVisit || (update && id.startsWith('P1-F26-'))) && localStorage.getItem(oldKey) === '1') {
        localStorage.setItem(markKey(day.date, id), '1');
      }
    }
  }
  if (firstVisit) localStorage.setItem(migrated, '1');
  if (update) localStorage.setItem(added, '1');
}

function unpracticedP1() {
  if (localStorage.getItem(offlineKey) === '1') return [];
  const completedOriginals = localStorage.getItem(oldOfflineKey) === '1';
  return state.items.filter(item => item.part === 1 && (!completedOriginals || item.supplement) &&
    !schedule.some(day => {
      const key = markKey(day.date, item.id);
      return !movedKeys.has(key) && localStorage.getItem(key) === '1';
    }));
}

function dailyPlan(entry, addRetained = false) {
  if (!entry.phase) return entry;
  const remaining = unpracticedP1();
  const yesterday = schedule[schedule.indexOf(entry) - 1];
  const card = entry.ids.find(id => id.startsWith('P2-'));
  if (!remaining.length) {
    if (entry.phase === 'discussion') return entry;
    const follow = state.items.filter(item => item.id.startsWith(card.replace('P2-', 'P3-') + '-Q')).map(item => item.id);
    return {...entry, ids: [...entry.review, card, ...follow],
      guide: 'P1 已练完。先复答昨日小问，回忆昨天题卡的三个关键词，再练今天的一张 P2 和同主题 P3。'};
  }
  if (entry.phase === 'foundation') {
    if (entry.date < '2026-12-14') return entry;
    const previous = new Set(schedule.filter(d => d.phase === 'foundation' && d.date < entry.date)
      .flatMap(d => d.ids.filter(id => !d.review.includes(id))));
    const missed = remaining.filter(x => (x.origin === '保留题' || x.priority === 1) && previous.has(x.id) && !entry.ids.includes(x.id))
      .map(x => x.id);
    if (!missed.length || !addRetained) return {...entry, missed};
    return {...entry, missed, added: true,
      ids: [...entry.review, ...missed, ...entry.ids.slice(entry.review.length)]};
  }
  const practiced = state.items.filter(item => item.part === 1 && localStorage.getItem(markKey(yesterday.date, item.id)) === '1');
  const review = practiced.slice(-2).map(item => item.id);
  return {...entry, catchingUp: true, review, ids: [...review, ...remaining.map(item => item.id), card],
    guide: 'P1 还有 ' + remaining.length + ' 问未勾选。先复习昨天练过的题，再按必考题、保留题、新题的顺序补练，最后讲一张 P2。P1 练完再进入 P3。'};
}
const dateSelect = document.querySelector('#planDate');
function todayInPlan() {
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
  return schedule.find(d => d.date === today) || (today < schedule[0].date ? schedule[0] : schedule.at(-1));
}
function markKey(date, id) { return 'speaking-practice:' + date + ':' + id; }
function refreshProgress() {
  const day = activeDay;
  if (!day) return;
  const done = day.ids.filter(id => localStorage.getItem(markKey(day.date,id)) === '1').length;
  document.querySelector('#dayProgress').textContent = '本机已完成 ' + done + ' / ' + day.ids.length + ' 题';
}
const els = {
  list: document.querySelector('#questionList'),
  detail: document.querySelector('#readerContent'),
  search: document.querySelector('#searchInput'),
  count: document.querySelector('#resultCount'),
  origins: document.querySelector('#originTabs'),
  addRetained: document.querySelector('#addRetained'),
  toast: document.querySelector('#toast'),
};

const state = {
  items: [], byId: new Map(), filter: 'priority', day: null,
  query: '', origin: '', selectedId: null, voices: [],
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

function originBadge(item) {
  const badge = el('span', 'origin-badge ' + originStyles[originOrder.indexOf(item.origin)], item.origin);
  badge.title = item.id.startsWith('P1-F35-') ? '按安小雅的保留题标记' :
    item.part === 3 ? '沿用对应 P2 题卡的分类' : '按最终版 PDF 的主题分类';
  return badge;
}

function renderOrigins() {
  const part = Number(state.filter);
  els.origins.hidden = !part;
  els.origins.replaceChildren();
  if (!part) return;
  const items = state.items.filter(x => x.part === part);
  for (const origin of ['', ...originOrder, extraTab]) {
    const count = items.filter(x => matchesOrigin(x, origin)).length;
    if (!count) continue;
    const tab = el('button', 'origin-tab', (origin || '全部') + ' ' + count);
    tab.type = 'button';
    tab.setAttribute('aria-pressed', String(origin === state.origin));
    tab.addEventListener('click', () => {
      state.origin = origin;
      for (const btn of els.origins.children) btn.setAttribute('aria-pressed', String(btn === tab));
      if (origin === extraTab) {
        state.query = '';
        els.search.value = '';
      }
      renderList();
      if (origin === extraTab) els.list.querySelector('details').open = true;
      const first = getCandidates()[0];
      if (first) selectItem(first.id);
    });
    els.origins.append(tab);
  }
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

function speak(text, kind = 'answer', nextAnswer = '') {
  if (!recordings.allowPlayback()) return;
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
      if (nextAnswer) return speak(nextAnswer);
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

function matchesOrigin(item, origin) {
  return origin === extraTab ? Boolean(item.supplement) : !origin || item.origin === origin;
}

function getCandidates() {
  let candidates;
  if (state.day) {
    candidates = activeDay.ids.map(id => state.byId.get(id)).filter(Boolean);

  } else if (state.filter === 'all') {
    candidates = state.items;
  } else {
    candidates = state.items.filter(item => String(item.part) === state.filter && matchesOrigin(item, state.origin));
    if (state.origin === extraTab) candidates.sort((a,b) => a.priority - b.priority ||
      supplementDates.get(a.id).localeCompare(supplementDates.get(b.id)));
  }
  if (state.query) {
    const q = state.query.toLocaleLowerCase();
    candidates = candidates.filter(item => [item.id, item.topic, item.question, item.questionZh, item.answer, item.origin,
      item.supplement, item.supplement && ('安小雅 补问 第' + (item.priority === 1 ? '一' : '二') + '优先级')]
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
  meta.append(el('span', 'row-id', item.id), item.supplement
    ? el('span', 'extra-label', item.priority === 1 ? '补问 ①' : '补问 ②')
    : el('span', 'row-part', `Part ${item.part}`));
  if (!state.day && item.part === 2) meta.append(originBadge(item));
  pick.append(meta, el('span', 'row-title', item.part === 2 ? item.topic : item.question),
    el('span', 'row-subtitle', item.part === 2 ? item.question : item.topic));
  pick.addEventListener('click', () => selectItem(item.id, true));
  const play = el('button', 'row-play', '▶');
  play.type = 'button';
  play.title = '依次播放英文题目和答案';
  play.setAttribute('aria-label', `播放 ${item.id} 的英文题目和答案`);
  play.addEventListener('click', () => {
    selectItem(item.id, true);
    speak(item.question, 'question', item.answer);
  });
  row.append(pick, play);
  const checkDate = state.day || (state.origin === extraTab && supplementDates.get(item.id));
  if (checkDate) {
    const label = el('label', 'practice-check');
    const box = document.createElement('input');
    box.type = 'checkbox';
    const key = markKey(checkDate, item.id);
    box.checked = localStorage.getItem(key) === '1';
    box.setAttribute('aria-label', '标记完成 ' + item.id);
    box.addEventListener('change', () => {
      if (box.checked) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
      if (!state.day) return;
      refreshProgress();
      if (box.checked && item.part === 1 && !activeDay.ids.some(id => id.startsWith('P3-')) && !unpracticedP1().length) {
        setFilter('priority', state.day);
      }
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
  let previousLabel = '';
  let priority = 0;
  for (const item of items) {
    if (state.origin === extraTab && item.priority !== priority) {
      priority = item.priority;
      fragment.append(el('h3', 'daily-part', priority === 1 ? '第一优先级 · 学习、住所和讲笑话' : '第二优先级 · 其他主题'));
    }
    if (state.day) {
      const review = activeDay.review?.includes(item.id);
      const extra = activeDay.added && activeDay.missed.includes(item.id);
      const label = review ? '昨日复习 · 闭卷再答'
        : extra ? '补练 · ' + item.topic
        : item.id.startsWith('P1-F18-') && item.supplement ? 'P1 · Study 学习'
        : item.part === 1 ? 'P1 · ' + item.topic
        : item.part === 2 ? 'P2 · 一张题卡' : 'P3 · 同主题追问';
      if (label !== previousLabel) {
        const heading = el('h3', 'daily-part', label);
        if (!review) heading.append(originBadge(item));
        fragment.append(heading);
      }
      previousLabel = label;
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
      const title = state.filter === 'all' ? `P${item.part} · ${item.topic}`
        : state.origin === extraTab && key === 'P1-F18' ? 'Study 学习' : item.topic;
      const count = el('span', 'topic-count');
      summary.append(el('span', 'topic-title', title), originBadge(item), count);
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

// Keep each passage in one text node so dictionary tools can read its spaces.
function addWordPlayback(node, kind) {
  const source = node.firstChild;
  if (!source || source.nodeType !== Node.TEXT_NODE) return;
  const text = source.data;
  const sentences = typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter('en', {granularity: 'sentence'}).segment(text), part => part.segment)
    : text.match(/[^.!?]+(?:[.!?]+|$)\s*/g) || [text];
  node.classList.add('speech-text');
  node.addEventListener('click', event => {
    if (event.target !== node || !window.getSelection()?.isCollapsed) return;
    const range = document.createRange();
    let offset = 0;
    for (const sentence of sentences) {
      for (const match of sentence.matchAll(/[A-Za-z0-9]+(?:['’‐‑-][A-Za-z0-9]+)*/g)) {
        const start = offset + match.index;
        range.setStart(source, start);
        range.setEnd(source, start + match[0].length);
        for (const rect of range.getClientRects()) {
          if (event.clientX >= rect.left && event.clientX <= rect.right &&
              event.clientY >= rect.top && event.clientY <= rect.bottom) {
            speak(sentence.slice(match.index).trimEnd(), kind);
            return;
          }
        }
      }
      offset += sentence.length;
    }
  });
}

function renderDetail(item) {
  els.detail.innerHTML = `<div class="reader-top"></div>
    <p class="reader-topic"></p><h2 class="reader-question"></h2><p class="reader-question-zh"></p>
    <div class="record-panel"></div>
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
      <div id="audioStatus" class="audio-status" role="status">点英文单词，从该词读到本句末尾。</div>
    </div>
    <div class="answer-header"><h3>参考答案</h3><div class="answer-tools"><button id="toggleAnswer" class="text-toggle" type="button">遮住英文</button></div></div>
    <div id="answerBody" class="answer-body"></div><div id="extraContent"></div>`;
  const tags = els.detail.querySelector('.reader-top');
  tags.append(el('span', 'tag', `PART ${item.part}`), el('span', 'tag code', item.id), originBadge(item));
  if (item.id === 'P1-F18-Q00') tags.append(el('span', 'tag code', '自补开场问'));
  if (item.supplement) {
    const date = supplementDates.get(item.id).slice(5).replace('-', '/');
    tags.append(el('span','tag extra-label', '安小雅 · 第' + (item.priority === 1 ? '一' : '二') + '优先级 · ' + date));
  }
  if (item.part === 2 && item.provenanceType) tags.append(el('span', 'tag story', item.provenanceType));
  els.detail.querySelector('.reader-topic').textContent = item.topic;
  els.detail.querySelector('.reader-question').textContent = item.question;
  els.detail.querySelector('.reader-question-zh').textContent = item.questionZh || '';
  recordings.mount(els.detail.querySelector('.record-panel'), item.id);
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
      addWordPlayback(li, 'question');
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

  addWordPlayback(els.detail.querySelector('.reader-question'), 'question');
  els.detail.querySelectorAll('.short-answer, .answer-paragraph, .extension p:not(.zh-note)').forEach(node => addWordPlayback(node, 'answer'));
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
  recordings.leaveQuestion(id);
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

function setFilter(filter, day = null, addRetained = false) {
  stopSpeech();
  if (filter === 'priority' && !day) day = dateSelect.value || todayInPlan().date;
  state.query = ''; els.search.value = '';
  state.filter = filter;
  state.origin = '';
  state.day = day;
  renderOrigins();
  document.querySelectorAll('.filter-tab').forEach(button => {
    const active = button.dataset.filter === filter;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  document.querySelector('.day-strip').hidden = !day;
  if (day) {
    const dailyUrl = new URL(location.href);
    dailyUrl.searchParams.delete('p1');
    dailyUrl.hash = '';
    if (location.href !== dailyUrl.href) history.replaceState(null, '', dailyUrl);
    dateSelect.value = day;
    const entry = dailyPlan(schedule.find(d => d.date === day), addRetained);
    activeDay = entry;
    els.addRetained.hidden = !entry.missed?.length;
    els.addRetained.setAttribute('aria-pressed', String(Boolean(entry.added)));
    els.addRetained.textContent = entry.added ? '收起补练' : '补练往日重点题（' + (entry.missed?.length || 0) + '）';
    document.querySelector('#p1Offline').hidden = !entry.catchingUp;
    const guide = document.querySelector('#dayGuide');
    guide.replaceChildren();
    if (entry.phase === 'foundation') {
      const topics = entry.ids.filter(id => id.startsWith('P1-') && !entry.review.includes(id) &&
        !(entry.added && entry.missed.includes(id))).map(id => id.startsWith('P1-F18-') && state.byId.get(id).supplement
          ? '学习' : state.byId.get(id).topic.split(' ').at(-1));
      if (topics.length) guide.append(el('strong', 'day-topics', [...new Set(topics)].join('、')));
    }
    guide.append(document.createTextNode(entry.minutes + ' 分钟 · ' + entry.guide));
    refreshProgress();
  }
  renderList();
  const first = getCandidates()[0];
  if (first) selectItem(first.id);
}

async function loadJSON(name) {
  const embedded = document.getElementById('offline-' + name);
  if (embedded) return JSON.parse(embedded.textContent);
  const response = await fetch('./' + name + '.json?v=20261215-simple1');
  if (!response.ok) throw new Error(name + ' HTTP ' + response.status);
  return response.json();
}

async function init() {
  try {
    const data = await loadJSON('data');
    schedule = await loadJSON('schedule');
    for (const day of schedule) {
      const title = day.phase === 'foundation' ? day.title.split('／').at(-1) : day.title.replace('P2＋P3／', '');
      const option = new Option(day.date.slice(5).replace('-', '/') + '　' + title, day.date);
      option.title = day.title;
      dateSelect.add(option);
    }
    dateSelect.value = todayInPlan().date;
    state.items = data.items.map(item => {
      const key = item.id.split('-Q')[0].replace('P3-', 'P2-');
      const origin = data.topicOrigins[key];
      if (!originOrder.includes(origin)) throw new Error('缺少主题分类 ' + key);
      return {...item, origin};
    }).sort((a,b) => a.part - b.part || originOrder.indexOf(a.origin) - originOrder.indexOf(b.origin));
    state.byId = new Map(state.items.map(item => [item.id, item]));
    if (data.items.length !== 532 || data.counts.p1 !== 234 || data.counts.p2 !== 53 || data.counts.p3 !== 245) {
      throw new Error('题库条目数量不正确');
    }
    carryOverPractice();
    const originalHashId = decodeURIComponent(location.hash.slice(1));
    const hashId = data.legacyIdMap?.[originalHashId] || originalHashId;
    if (originalHashId && !state.byId.has(hashId)) showToast('这个旧题号未直接对应最终版原题，已打开当前练习清单。');
    if (new URLSearchParams(location.search).get('p1') === 'extra' && (!hashId || state.byId.get(hashId)?.supplement)) {
      setFilter('1');
      els.origins.lastElementChild.click();
      if (hashId) {
        els.list.querySelector(`[data-id="${CSS.escape(hashId)}"]`).closest('details').open = true;
        selectItem(hashId);
      }
    } else if (hashId && state.byId.has(hashId)) {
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
els.addRetained.addEventListener('click', () => setFilter('priority', state.day, !activeDay.added));
document.querySelector('#p1Offline').addEventListener('click', () => {
  if (window.confirm('确认已练完全部 234 道 P1（含 29 道补问）？确认后将在这台设备上进入 P2＋P3。')) {
    localStorage.setItem(offlineKey, '1');
    setFilter('priority', state.day);
  }
});
dateSelect.addEventListener('change', () => setFilter('priority', dateSelect.value));
document.querySelector('#todayBtn').addEventListener('click', () => setFilter('priority', todayInPlan().date));
els.search.addEventListener('input', event => { state.query = event.target.value.trim(); renderList(); });
window.addEventListener('hashchange', () => {
  const id = decodeURIComponent(location.hash.slice(1));
  if (state.byId.has(id) && id !== state.selectedId) selectItem(id);
});
window.addEventListener('beforeunload', stopSpeech);
init();
