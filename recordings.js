// Each take has its own key. The question ID is shared across all practice views.
const recordings = (() => {
  let database;
  let active = null;
  let pendingSaves = 0;
  let panel;
  let revision = 0;
  const urls = [];
  const counts = new Map();
  const temporary = [];
  const mic = `<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"
    fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <rect x="9" y="2" width="6" height="13" rx="3"/>
    <path d="M5 11a7 7 0 0 0 14 0M12 18v4M9 22h6"/></svg>`;

  function openDatabase() {
    if (!database) {
      database = new Promise((resolve, reject) => {
        const request = indexedDB.open('speaking-pocket-recordings', 1);
        request.onupgradeneeded = () => {
          const store = request.result.createObjectStore('takes', { keyPath: 'id', autoIncrement: true });
          store.createIndex('question', 'questionId');
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch(error => {
        database = null;
        throw error;
      });
    }
    return database;
  }

  async function transact(mode, operation) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('takes', mode);
      const request = operation(tx.objectStore('takes'));
      // A successful request can still be rolled back, e.g. if the quota is full.
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error);
    });
  }

  async function loadCounts() {
    const totals = new Map();
    try {
      await transact('readonly', store => {
        const request = store.index('question').openKeyCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          totals.set(cursor.key, (totals.get(cursor.key) || 0) + 1);
          cursor.continue();
        };
      });
      totals.forEach((count, id) => counts.set(id, count));
      els.list.querySelectorAll('.row-record').forEach(updateButton);
    } catch {
      // The detail panel warns about unavailable storage and offers downloads.
    }
  }

  function clock(seconds) {
    const pad = value => String(value).padStart(2, '0');
    return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
  }

  function updateButton(button) {
    const id = button.dataset.question;
    const current = active?.questionId === id;
    const label = current ? (active.recorder ? '停止并保存' : '取消授权等待') : '开始录音';
    const count = counts.get(id) || 0;
    button.title = label;
    button.setAttribute('aria-label', label + ' ' + id + (count ? '，已有 ' + count + ' 条录音' : ''));
    button.classList.toggle('is-active', current);
    if (button.classList.contains('row-record')) {
      button.querySelector('.record-count').textContent = count || '';
    } else {
      button.querySelector('.record-label').textContent = label;
    }
  }

  function refreshControls(id) {
    els.list.querySelectorAll(`.question-row[data-id="${CSS.escape(id)}"] .row-record`).forEach(updateButton);
    if (panel?.dataset.question !== id) return;
    updateButton(panel.querySelector('.record-main'));
    const timer = panel.querySelector('time');
    timer.hidden = active?.questionId !== id || !active.recorder;
    if (!timer.hidden) timer.textContent = clock(Math.floor((performance.now() - active.started) / 1000));
  }

  function makeButton(id, row) {
    const button = el('button', row ? 'row-record' : 'record-main');
    button.type = 'button';
    button.dataset.question = id;
    button.innerHTML = mic;
    button.append(el('span', row ? 'record-count' : 'record-label'));
    updateButton(button);
    button.addEventListener('click', () => {
      if (active?.questionId === id) return stop();
      if (state.selectedId !== id) selectItem(id, true);
      else if (row) document.querySelector('.reader').scrollIntoView({block: 'nearest'});
      start(id);
    });
    return button;
  }

  function pauseHistory() {
    panel?.querySelectorAll('audio').forEach(audio => audio.pause());
  }

  function allowPlayback() {
    if (active) {
      showToast('请先结束录音，再播放。');
      return false;
    }
    pauseHistory();
    return true;
  }

  function clearPlayers() {
    pauseHistory();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
  }

  function mount(node, id) {
    panel = node;
    panel.dataset.question = id;
    panel.innerHTML = `<div class="record-tools"><time hidden></time></div>
      <p class="record-note">仅存此浏览器，清除网站数据前请下载备份。</p>
      <details class="record-history" hidden><summary></summary><div class="record-list"></div></details>`;
    panel.querySelector('.record-tools').prepend(makeButton(id, false));
    refreshControls(id);
    renderHistory(id);
  }

  function renderTake(take) {
    const row = el('div', 'record-take');
    const date = new Date(take.createdAt);
    const stamp = date.toLocaleString('zh-CN', {hour12: false});
    const meta = el('div', 'record-meta');
    const audio = el('audio');
    audio.controls = true;
    audio.preload = 'none';
    audio.setAttribute('aria-label', '回听 ' + stamp);
    audio.src = URL.createObjectURL(take.blob);
    urls.push(audio.src);
    audio.onplay = () => {
      if (active) {
        audio.pause();
        showToast('请先结束录音，再回听。');
        return;
      }
      stopSpeech();
      panel.querySelectorAll('audio').forEach(other => { if (other !== audio) other.pause(); });
    };
    const download = el('a', '', '下载');
    const type = take.blob.type;
    const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
    download.href = audio.src;
    download.download = `${take.questionId}-${take.createdAt}.${ext}`;
    const remove = el('button', '', '删除');
    remove.type = 'button';
    remove.onclick = async () => {
      if (!confirm('删除 ' + stamp + ' 的这条录音？删除后无法恢复。')) return;
      if (take.id != null) {
        try {
          await transact('readwrite', store => store.delete(take.id));
          counts.set(take.questionId, counts.get(take.questionId) - 1);
        } catch {
          showToast('删除失败，请重试。');
          return;
        }
      } else {
        temporary.splice(temporary.indexOf(take), 1);
      }
      refreshControls(take.questionId);
      renderHistory(take.questionId);
    };
    meta.append(el('span', '', stamp + ' · ' + clock(take.seconds)), download, remove);
    if (take.id == null) row.append(el('strong', 'record-warning', '未能保存，离开网页前请下载这条录音。'));
    row.append(meta, audio);
    return row;
  }

  async function renderHistory(id, expand = false) {
    if (panel?.dataset.question !== id) return;
    const version = ++revision;
    let takes = [];
    try {
      takes = await transact('readonly', store => store.index('question').getAll(id));
    } catch {
      if (version !== revision) return;
      panel.querySelector('.record-note').textContent = '无法访问浏览器存储。请在录音结束后立即下载。';
    }
    if (version !== revision) return;
    clearPlayers();
    const details = panel.querySelector('details');
    const unsaved = temporary.filter(take => take.questionId === id);
    takes.push(...unsaved);
    takes.sort((a, b) => b.createdAt - a.createdAt);
    details.hidden = !takes.length;
    details.querySelector('summary').textContent = '我的录音（' + takes.length + '）';
    details.querySelector('.record-list').replaceChildren(...takes.map(renderTake));
    if (expand || unsaved.length) details.open = true;
  }

  async function finish(session) {
    if (active === session) stop();
    const {questionId, chunks, recorder, createdAt, seconds} = session;
    const blob = new Blob(chunks, {type: chunks[0]?.type || recorder.mimeType});
    try {
      if (!blob.size) {
        showToast('没有录到声音，请检查麦克风后再试。');
        return;
      }
      const take = {questionId, createdAt, seconds, blob};
      try {
        await transact('readwrite', store => store.add(take));
        counts.set(questionId, (counts.get(questionId) || 0) + 1);
        showToast(questionId + (session.interrupted ? ' 录音中断，已保存录到的部分' : ' 录音已保存'));
      } catch {
        temporary.push(take);
        showToast(questionId + ' 保存失败，请打开本题下载录音。');
      }
      refreshControls(questionId);
      renderHistory(questionId, true);
    } finally {
      pendingSaves--;
    }
  }

  function stop() {
    const session = active;
    if (!session) return;
    active = null;
    if (session.recorder) {
      pendingSaves++;
      clearInterval(session.interval);
      session.seconds = Math.max(1, Math.round((performance.now() - session.started) / 1000));
      if (session.recorder.state !== 'inactive') session.recorder.stop();
      session.stream.getTracks().forEach(track => track.stop());
    }
    refreshControls(session.questionId);
  }

  async function start(questionId) {
    if (!window.isSecureContext) return showToast('请通过 HTTPS 或 localhost 打开网页后录音。');
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      return showToast('当前浏览器不支持录音，请用新版 Chrome、Edge 或 Safari 打开。');
    }
    stopSpeech();
    pauseHistory();
    const session = {questionId, chunks: []};
    active = session;
    refreshControls(questionId);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      session.stream = stream;
      if (active !== session) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = event => {
        if (event.data.size) session.chunks.push(event.data);
      };
      recorder.onerror = () => { session.interrupted = true; };
      recorder.onstop = () => finish(session);
      recorder.start();
      session.recorder = recorder;
      session.createdAt = Date.now();
      session.started = performance.now();
      refreshControls(questionId);
      session.interval = setInterval(() => {
        panel.querySelector('time').textContent = clock(Math.floor((performance.now() - session.started) / 1000));
      }, 500);
    } catch (error) {
      session.stream?.getTracks().forEach(track => track.stop());
      if (active !== session) return;
      active = null;
      refreshControls(questionId);
      showToast(error.name === 'NotAllowedError' ? '请在浏览器的网站设置中允许麦克风，再点录音。'
        : '无法开始录音，请检查麦克风连接或是否被占用。');
    }
  }

  function leaveQuestion(nextId) {
    if (active && active.questionId !== nextId) stop();
    clearPlayers();
  }

  window.addEventListener('beforeunload', event => {
    if (!active?.recorder && !pendingSaves && !temporary.length) return;
    event.preventDefault();
    event.returnValue = true;
  });
  window.addEventListener('pagehide', stop);

  return {rowButton: id => makeButton(id, true), mount, leaveQuestion, allowPlayback, loadCounts};
})();
