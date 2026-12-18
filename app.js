let schedule = [];
let activeDay = null;
const oldOfflineKey = 'speaking-p1-completed-202612';
const offlineKey = 'speaking-p1-completed-202612-234';
const supplementDates = new Map();
const extraTab = '补问';
const originOrder = ['必考题', '保留题', '新题'];
const originStyles = ['required', 'retained', 'new'];
const movedKeys = new Set();
const recallKey = 'speaking-recall-mode';
const modes = {keywords:'关键词', chinese:'中文思路', exam:'考场模拟', full:'完整答案'};
const savedMode = localStorage.getItem(recallKey);
let practiceMode = Object.keys(modes).includes(savedMode) ? savedMode : 'keywords';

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

// A bank mark belongs to a question, even when it has no scheduled date or
// several reviews. Unchecking it must never erase a past day's practice.
function practicedIds() {
  const ids = new Set();
  const overrides = new Map();
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith('speaking-practice:') || movedKeys.has(key)) continue;
    const [,date,id] = key.split(':');
    if (!state.byId.has(id)) continue;
    const marked = localStorage.getItem(key) === '1';
    if (date === 'bank') overrides.set(id, marked);
    else if (marked) ids.add(id);
  }
  for (const [id,marked] of overrides) {
    if (marked) ids.add(id);
    else ids.delete(id);
  }
  return ids;
}

function unpracticedP1() {
  if (localStorage.getItem(offlineKey) === '1') return [];
  const completedOriginals = localStorage.getItem(oldOfflineKey) === '1';
  const done = practicedIds();
  return state.items.filter(item => item.part === 1 && (!completedOriginals || item.supplement) &&
    !done.has(item.id));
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
      guide: 'P1 已练完。先复答昨日小问，回忆昨天题卡的关键词，再练今天的一张 P2 和同主题 P3。'};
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
  query: '', origin: '', selectedId: null,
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

function stopSpeech() {
  playback.stop();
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
      ...item.recall.flat(), item.supplement, item.supplement && ('安小雅 补问 第' + (item.priority === 1 ? '一' : '二') + '优先级')]
      .some(value => String(value || '').toLocaleLowerCase().includes(q)));
  }
  return candidates;
}

function labelRowPlay(button, id) {
  const exam = practiceMode === 'exam';
  button.title = exam ? '只播放英文题目' : '依次播放英文题目和答案';
  button.setAttribute('aria-label', '播放 ' + id + (exam ? ' 的英文题目' : ' 的英文题目和答案'));
}

function updateBankCounts() {
  const groups = els.list.querySelectorAll('.topic-group');
  for (const group of groups) {
    const done = group.querySelectorAll('input[data-mark]:checked').length;
    const total = group.querySelectorAll('input[data-mark]').length;
    const count = group.querySelector('.topic-count');
    count.textContent = done + '/' + total;
    count.title = '已练 ' + done + ' 题，共 ' + total + ' 题';
    count.classList.toggle('complete', done === total);
  }
  const topics = groups.length && state.filter !== 'all' ? groups.length + ' 个主题 · ' : '';
  const done = els.list.querySelectorAll('input[data-mark]:checked').length;
  const total = els.list.querySelectorAll('input[data-mark]').length;
  els.count.textContent = topics + '已练 ' + done + '/' + total + ' 题';
}

function refreshPracticeMarks() {
  const bank = state.day ? null : practicedIds();
  for (const box of els.list.querySelectorAll('input[data-mark]')) {
    box.checked = bank ? bank.has(box.closest('.question-row').dataset.id) :
      localStorage.getItem(box.dataset.mark) === '1';
  }
  if (state.day) refreshProgress();
  else updateBankCounts();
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
  labelRowPlay(play, item.id);
  play.addEventListener('click', () => {
    selectItem(item.id, true);
    playback.play('q', practiceMode === 'exam' ? null : 'a');
  });
  row.append(pick, play);
  const label = el('label', 'practice-check');
  const box = document.createElement('input');
  box.type = 'checkbox';
  const bankKey = markKey('bank', item.id);
  const key = state.day ? markKey(state.day, item.id) : bankKey;
  box.dataset.mark = key;
  box.setAttribute('aria-label', '标记完成 ' + item.id);
  box.addEventListener('change', () => {
    if (key === bankKey) {
      localStorage.setItem(key, box.checked ? '1' : '0');
      window.pocket?.change(key);
      updateBankCounts();
      return;
    }
    if (box.checked) {
      localStorage.setItem(key, '1');
      // A new daily practice counts again after a manual bank reset.
      if (localStorage.getItem(bankKey) === '0') {
        localStorage.removeItem(bankKey);
        window.pocket?.change(bankKey);
      }
    } else localStorage.removeItem(key);
    window.pocket?.change(key);
    refreshProgress();
    if (box.checked && item.part === 1 && !activeDay.ids.some(id => id.startsWith('P3-')) && !unpracticedP1().length) {
      setFilter('priority', state.day);
    }
  });
  label.append(box, '已练');
  row.append(label);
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
      group = details;
      groups.set(key, group);
    }
    group.append(row);
  }
  if (state.day) els.count.textContent = items.length + ' 题';
  if (!items.length) fragment.append(el('div', 'empty-list', '没有找到对应题目。可以换个关键词或切到“全部”。'));
  els.list.replaceChildren(fragment);
  refreshPracticeMarks();
  els.list.scrollTop = 0;
}

// Keep each passage in one text node so dictionary tools can read its spaces.
const spokenWords = /[A-Za-zé0-9]+(?:['’‐‑-][A-Za-zé0-9]+)*/g;
function addWordPlayback(node, key, firstWord = 0) {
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
    let word = firstWord;
    for (const sentence of sentences) {
      for (const match of sentence.matchAll(spokenWords)) {
        const start = offset + match.index;
        range.setStart(source, start);
        range.setEnd(source, start + match[0].length);
        for (const rect of range.getClientRects()) {
          if (event.clientX >= rect.left && event.clientX <= rect.right &&
              event.clientY >= rect.top && event.clientY <= rect.bottom) {
            playback.play(key, null, word, sentence.slice(match.index).trimEnd());
            return;
          }
        }
        word++;
      }
      offset += sentence.length;
    }
  });
}

function translatedLines(lines) {
  const list = el('ol', 'zh-note answer-translation');
  list.setAttribute('aria-label', '逐句译文');
  for (const line of lines) list.append(el('li', '', line));
  return list;
}

function applyMode() {
  const root = els.detail;
  root.dataset.mode = practiceMode;
  for (const button of root.querySelectorAll('.mode-choice')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === practiceMode));
  }
  const full = practiceMode === 'full';
  const exam = practiceMode === 'exam';
  const recall = root.querySelector('.recall');
  recall.hidden = exam;
  recall.classList.toggle('zh-only', practiceMode === 'chinese' ||
    (full && root.querySelector('#answerBody').classList.contains('hidden-english')));
  // Keep the script close to its controls in full mode; put hints first during recall.
  root.querySelector(full ? '#extraContent' : '.cue-card').after(recall);
  for (const node of root.querySelectorAll('.answer-header,#answerBody,#extraContent')) node.hidden = !full;
  for (const node of root.querySelectorAll('.reader-topic,.reader-question-zh,.tag.story,.provenance,.cue-card .zh-note,#playAnswer,.answer-voice')) node.hidden = exam;
}

function mountRecall(item) {
  const controls = els.detail.querySelector('.practice-modes');
  for (const [mode,label] of Object.entries(modes)) {
    const button = el('button','mode-choice',label);
    button.type = 'button';
    button.dataset.mode = mode;
    button.addEventListener('click', event => {
      if (event.detail) button.blur();
      if (mode === practiceMode) return;
      const changeAudio = mode === 'exam' || practiceMode === 'exam';
      if (mode === 'exam') stopSpeech();
      practiceMode = mode;
      localStorage.setItem(recallKey,mode);
      applyMode();
      if (changeAudio) {
        for (const row of els.list.querySelectorAll('.question-row')) {
          labelRowPlay(row.querySelector('.row-play'), row.dataset.id);
        }
      }
    });
    controls.append(button);
  }
  const list = els.detail.querySelector('.recall-list');
  for (const [zh,en] of item.recall) {
    const step = el('li');
    const phrase = el('span', 'recall-en', en);
    phrase.lang = 'en';
    step.append(el('span','recall-zh',zh), phrase);
    list.append(step);
  }
  applyMode();
}

function renderDetail(item) {
  els.detail.innerHTML = `<div class="practice-modes" role="group" aria-label="练习模式"></div>
    <div class="reader-top"></div>
    <p class="reader-topic"></p><h2 class="reader-question"></h2><p class="reader-question-zh"></p>
    <div class="record-panel"></div>
    <div class="cue-card" hidden><div class="cue-heading"><strong>题卡提示</strong>
      <button type="button" id="playCue" class="listen-more">听提示</button></div><ul></ul></div>
    <section class="recall" aria-label="答题思路">
      <h3>答题思路</h3><ol class="recall-list"></ol>
    </section>
    <div class="audio-panel">
      <button id="playAnswer" class="play-main" type="button">▶ 听英文答案</button>
      <button id="playQuestion" class="audio-secondary" type="button">听题目</button>
      <button id="pauseButton" class="audio-secondary" type="button" aria-keyshortcuts="Space" title="空格键暂停或继续" disabled>暂停</button>
      <button id="stopButton" class="audio-secondary" type="button">停止</button>
      <label class="audio-select">语速 <select id="rateSelect" aria-label="选择朗读语速">
        <option value="0.75">0.75×</option><option value="0.85">0.85×</option><option value="0.9">0.9×</option>
        <option value="1">1.0×</option><option value="1.1">1.1×</option><option value="1.2">1.2×</option>
      </select></label>
      <div class="voice-settings">
        <label class="voice-choice">题目声音 <select id="questionVoiceSelect" aria-label="选择题目朗读声音"></select></label>
        <label class="voice-choice answer-voice">答案声音 <select id="answerVoiceSelect" aria-label="选择答案朗读声音"></select></label>
      </div>
      <div id="audioStatus" class="audio-status" role="status">点题目或原文中的单词读到句末。按空格键暂停或继续。</div>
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
    let cueOffset = 0;
    item.cueCard.forEach((line, i) => {
      const li = el('li', '', line);
      addWordPlayback(li, 'c', cueOffset);
      cueOffset += line.match(spokenWords).length;
      if (item.cueCardZh?.[i]) li.append(el('div', 'zh-note', item.cueCardZh[i]));
      list.append(li);
    });
  }

  const body = els.detail.querySelector('#answerBody');
  if (item.part === 2) {
    let answerOffset = 0;
    item.paragraphs.forEach((paragraph, index) => {
      const node = el('p', 'answer-paragraph', paragraph);
      addWordPlayback(node, 'a', answerOffset);
      answerOffset += paragraph.match(spokenWords).length;
      body.append(node);
      body.append(translatedLines(item.answerZh[index]));
    });
  } else {
    const node = el('p', 'short-answer', item.answer);
    addWordPlayback(node, 'a');
    body.append(node);
    body.append(translatedLines(item.answerZh[0]));
    if (item.vocab) body.append(el('p', 'word-note', `词汇提示：${item.vocab}`));
  }
  const extra = els.detail.querySelector('#extraContent');
  if (item.part === 2 && item.extension) {
    const details = el('details', 'extension');
    const listen = el('button', 'listen-more', '听延伸答案');
    listen.type = 'button';
    listen.id = 'playExtra';
    const line = el('p', '', item.extension);
    addWordPlayback(line, 'x');
    details.append(el('summary', '', '可选延伸 · 需要继续说时再用'), listen, line);
    details.append(translatedLines(item.extensionZh));
    extra.append(details);
  }
  if (item.provenance) {
    const note = el('div', 'provenance');
    note.append(el('strong', '', '素材说明：'), document.createTextNode(item.provenance));
    extra.append(note);
  }

  addWordPlayback(els.detail.querySelector('.reader-question'), 'q');
  mountRecall(item);
  playback.mount(item);
  els.detail.querySelector('#toggleAnswer').addEventListener('click', event => {
    const hidden = body.classList.toggle('hidden-english');
    applyMode();
    event.target.textContent = hidden ? '显示英文' : '遮住英文';
    // After a mouse click, Space should still control the clip while practising.
    if (event.detail && !document.getElementById('pauseButton').disabled) event.target.blur();
  });
}

function selectItem(id, scroll = false) {
  const item = state.byId.get(id);
  if (!item) return;
  recordings.leaveQuestion(id);
  stopSpeech();
  state.selectedId = id;
  if (scroll) window.pocket?.position(id, state.day);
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
  }
  renderList();
  const first = getCandidates()[0];
  if (first) selectItem(first.id);
}

async function loadJSON(name, signal) {
  const embedded = document.getElementById('offline-' + name);
  if (embedded) return JSON.parse(embedded.textContent);
  const version = name === 'data' ? '20261218-recall1' : '20261216-voices1';
  const response = await fetch('./' + name + '.json?v=' + version, {signal});
  if (!response.ok) throw new Error(name + ' HTTP ' + response.status);
  return response.json();
}

async function loadVoices() {
  if (document.getElementById('offline-data')) return null;
  // A stalled index must not block practice or recording indefinitely.
  const request = new AbortController();
  const timeout = setTimeout(() => request.abort(), 12000);
  try {
    return await loadJSON('voices', request.signal);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function init() {
  try {
    const [data, plan, voices] = await Promise.all([
      loadJSON('data'), loadJSON('schedule'), loadVoices(),
    ]);
    schedule = plan;
    playback.init(voices);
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
    window.pocket?.init();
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
    window.pocket?.change(offlineKey);
    setFilter('priority', state.day);
  }
});
dateSelect.addEventListener('change', () => setFilter('priority', dateSelect.value));
document.querySelector('#todayBtn').addEventListener('click', () => setFilter('priority', todayInPlan().date));
els.search.addEventListener('input', event => { state.query = event.target.value.trim(); renderList(); });
window.addEventListener('hashchange', () => {
  const id = decodeURIComponent(location.hash.slice(1));
  const item = state.byId.get(id);
  if (!item || id === state.selectedId) return;
  const selector = `.question-row[data-id="${CSS.escape(id)}"]`;
  if (!els.list.querySelector(selector)) setFilter(String(item.part));
  const group = els.list.querySelector(selector)?.closest('details');
  if (group) group.open = true;
  selectItem(id);
});
window.addEventListener('beforeunload', stopSpeech);
window.addEventListener('storage', event => {
  if (event.key?.startsWith('speaking-practice:')) refreshPracticeMarks();
});
init();
