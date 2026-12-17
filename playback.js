// One media element carries both voices, including the automatic hand-off on iOS.
const playback = (() => {
  const audio = new Audio();
  audio.preload = 'none';
  audio.preservesPitch = true;
  const synth = window.speechSynthesis;
  const canSpeak = Boolean(synth && window.SpeechSynthesisUtterance);
  const labels = {q:'题目', a:'答案', c:'题卡提示', x:'延伸答案'};
  const speakers = {question:'Emma', answer:'George'};
  const natural = '@natural';
  const pref = role => 'speaking-narrator-' + role;
  const voice = {
    question: localStorage.getItem(pref('question')) ?? natural,
    answer: localStorage.getItem(pref('answer')) ?? natural,
  };
  let rate = Number(localStorage.getItem('speaking-rate')) || 1;
  let pack = {};
  let current;
  let active = null;
  let nativeVoices = [];

  function status(message) {
    const node = document.getElementById('audioStatus');
    if (node && node.textContent !== message) node.textContent = message;
  }

  function controls() {
    const pause = document.getElementById('pauseButton');
    if (!pause) return;
    pause.disabled = !active;
    pause.textContent = active?.paused ? '继续' : '暂停';
    document.getElementById('stopButton').disabled = !active;
  }

  function release() {
    const old = active;
    active = null;
    if (!old) return;
    if (old.native) {
      if (synth.paused) synth.resume();
      synth.cancel();
    } else {
      clearInterval(old.watch);
      clearTimeout(old.timeout);
      audio.onplaying = audio.onloadedmetadata = audio.onended = null;
      audio.ontimeupdate = audio.onerror = audio.onwaiting = audio.onpause = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
  }

  function stop(message = '已停止播放') {
    release();
    controls();
    status(message);
  }

  function finish(job) {
    if (active !== job) return;
    if (job.next) return start(job.next);
    if (job.word != null) return stop('本句播放结束。');
    stop(job.key === 'a' ? '播放结束。现在遮住英文，试着自己说一遍。' : labels[job.key] + '播放结束。');
  }

  function useSystem(job, fallback = false) {
    if (!canSpeak) return stop('无法播放，请检查网络后重试。');
    job.native = true;
    const name = voice[job.role];
    const selected = nativeVoices.find(v => v.name === name);
    const chunks = job.text.trim().replace(/([.!?])\s+(?=[A-Z])/g, '$1\n').split(/\n+/);
    const prefix = fallback ? '音频加载失败，暂用设备朗读' : '设备朗读';
    chunks.forEach((line, i) => {
      const u = new SpeechSynthesisUtterance(line);
      u.lang = selected?.lang || 'en-GB';
      if (selected) u.voice = selected;
      u.rate = rate;
      u.onstart = () => {
        if (job === active) status(prefix + ' · ' + labels[job.key] + ' · ' + (i+1) + '/' + chunks.length + ' 句');
      };
      u.onend = () => { if (i === chunks.length-1) finish(job); };
      u.onerror = () => {
        if (job === active) stop('设备朗读不可用，请换一个声音重试。');
      };
      synth.speak(u);
    });
  }

  function failed(job, error) {
    if (job !== active || job.paused) return;
    clearTimeout(job.timeout);
    if (error?.name === 'NotAllowedError') {
      job.paused = true;
      controls();
      status('浏览器暂停了播放，点“继续”即可播放。');
      return;
    }
    if (audio.currentTime > 0 && job.started) {
      // A long answer was interrupted. Avoid restarting it in a different voice.
      return stop('音频中断。请检查网络，或点英文单词从该处跟读。');
    }
    release();
    active = {...job};
    useSystem(active, true);
  }

  function playMedia(job) {
    clearTimeout(job.timeout);
    job.timeout = setTimeout(() => failed(job), 12000);
    audio.playbackRate = rate;
    audio.play().then(() => clearTimeout(job.timeout)).catch(error => {
      if (error.name !== 'AbortError') failed(job, error);
    });
  }

  function useClip(job, clip) {
    const from = job.word == null ? 0 : clip.words[job.word] / 1000;
    const to = job.word == null ? null : clip.ends.find(([end]) => end > job.word)[1] / 1000;
    const name = speakers[job.role] + ' · ' + labels[job.key];
    status('正在加载 ' + name + '…');
    const progress = () => {
      if (active !== job || job.paused || audio.seeking || audio.readyState < 2) return;
      const ms = audio.currentTime * 1000;
      if (to != null && ms >= to * 1000) return finish(job);
      const i = clip.ends.findIndex(([,end]) => ms < end);
      const part = job.word != null ? '点词跟读' :
        (clip.ends.length > 1 && i >= 0 ? (i+1) + '/' + clip.ends.length + ' 句' : '播放中');
      status(name + ' · ' + part);
    };
    audio.onloadedmetadata = () => {
      // Setting the seek point before metadata is ready is unreliable on WebKit.
      if (from) audio.currentTime = from;
      audio.playbackRate = rate;
    };
    audio.onplaying = () => {
      job.started = true;
      clearTimeout(job.timeout);
      progress();
    };
    audio.onwaiting = () => {
      if (job.paused) return;
      status('正在缓冲 ' + name + '…');
      clearTimeout(job.timeout);
      job.timeout = setTimeout(() => failed(job), 12000);
    };
    audio.ontimeupdate = progress;
    audio.onended = () => finish(job);
    audio.onerror = () => failed(job);
    audio.onpause = () => {
      if (!audio.paused || audio.ended || job.paused || active !== job) return;
      clearTimeout(job.timeout);
      job.paused = true;
      controls();
      status('已暂停');
    };
    if (to != null) job.watch = setInterval(progress, 30);
    audio.src = './voice/' + clip.file + '.mp3';
    audio.defaultPlaybackRate = rate;
    playMedia(job);
  }

  function start(step) {
    release();
    const job = {...step, role: step.key === 'q' || step.key === 'c' ? 'question' : 'answer'};
    active = job;
    controls();
    const clip = current.tracks[job.key];
    if (clip && (voice[job.role] === natural || !canSpeak)) useClip(job, clip);
    else useSystem(job, voice[job.role] === natural && location.protocol !== 'file:');
  }

  function play(key, nextKey = null, word = null, text = null) {
    if (!recordings.allowPlayback()) return;
    const next = nextKey && {key:nextKey, text:current.text[nextKey]};
    start({key, text:text || current.text[key], word, next});
  }

  function pauseOrResume() {
    if (!active) return;
    const job = active;
    job.paused = !job.paused;
    if (job.paused) {
      if (job.native) synth.pause();
      else {
        clearTimeout(job.timeout);
        audio.pause();
      }
      status('已暂停');
    } else {
      status('继续朗读');
      if (job.native) synth.resume();
      else if (audio.error) failed(job);
      else playMedia(job);
    }
    controls();
  }

  function updateVoices() {
    if (!current) return;
    nativeVoices = canSpeak ? synth.getVoices().filter(v => /^en\b|^en[-_]/i.test(v.lang)) : [];
    for (const role of ['question', 'answer']) {
      const select = document.getElementById(role + 'VoiceSelect');
      const available = current.tracks[role === 'question' ? 'q' : 'a'];
      select.replaceChildren();
      if (available) {
        const gender = role === 'question' ? '女声' : '男声';
        select.add(new Option(speakers[role] + ' · 英音' + gender + ' (AI)', natural));
      }
      if (canSpeak) {
        const device = document.createElement('optgroup');
        device.label = '设备语音';
        device.append(new Option('系统默认英语', ''));
        for (const v of nativeVoices) device.append(new Option(v.name + ' (' + v.lang + ')',v.name));
        select.append(device);
      }
      if (voice[role] === natural) select.value = available ? natural : '';
      else if (canSpeak) select.value = nativeVoices.some(v => v.name === voice[role]) ? voice[role] : '';
      select.disabled = !select.options.length;
    }
  }

  function mount(item) {
    const text = {
      q:item.question, a:item.paragraphs?.join('\n') || item.answer,
      c:item.cueCard?.join('\n'), x:item.extension
    };
    const tracks = {};
    // Pair the audio with the exact transcript, even across a cached data update.
    for (const [key, clip] of Object.entries(pack[item.id] || {})) {
      let hash = 0;
      for (const ch of text[key] || '') hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
      if (hash === clip.text && clip.words?.length && clip.ends?.length) tracks[key] = clip;
    }
    current = {text, tracks};
    for (const [id, key] of [['playAnswer','a'],['playQuestion','q'],['playCue','c'],['playExtra','x']]) {
      const button = document.getElementById(id);
      if (!button) continue;
      button.disabled = !tracks[key] && !canSpeak;
      button.onclick = () => play(key);
    }
    document.getElementById('stopButton').onclick = () => stop();
    document.getElementById('pauseButton').onclick = pauseOrResume;
    const speed = document.getElementById('rateSelect');
    speed.value = String(rate);
    speed.onchange = () => {
      rate = Number(speed.value);
      localStorage.setItem('speaking-rate', String(rate));
      window.pocket?.change('speaking-rate');
      if (active && !active.native) audio.playbackRate = rate;
      if (active?.native) showToast('新语速将在下次朗读时生效。');
    };
    for (const role of ['question','answer']) {
      document.getElementById(role + 'VoiceSelect').onchange = event => {
        voice[role] = event.target.value;
        localStorage.setItem(pref(role), voice[role]);
        window.pocket?.change(pref(role));
        if (active) showToast('新声音将在下次播放时生效。');
      };
    }
    controls();
    updateVoices();
    if (!tracks.a && !canSpeak) status('当前无法朗读，请检查网络后刷新。');
    else if (!tracks.a && location.protocol !== 'file:') status('暂时使用设备语音，刷新后可重试 AI 语音。');
  }

  function onSpace(event) {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        (event.code !== 'Space' && event.key !== ' ')) return;
    const target = event.target;
    if (target.isContentEditable || target.closest('input,textarea,select,summary,a,audio,video,[role="textbox"],[role="slider"]')) return;
    // Keep a play button's focus after a click without starting the track again on Space.
    if (target.closest('button') && !target.closest('.row-play,#playQuestion,#playAnswer,#playCue,#playExtra,#pauseButton')) return;
    const player = recordings.historyPlayer();
    if (!active && !player) return;
    event.preventDefault();
    if (event.repeat) return;
    if (active) pauseOrResume();
    else if (!player.paused) player.pause();
    else player.play().catch(() => showToast('请点录音旁的播放键重试。'));
  }

  function init(index) {
    pack = index || {};
    document.addEventListener('keydown', onSpace);
    if (canSpeak) synth.addEventListener?.('voiceschanged',updateVoices);
  }
  function refreshSettings() {
    rate = Number(localStorage.getItem('speaking-rate')) || 1;
    for (const role of ['question','answer']) voice[role] = localStorage.getItem(pref(role)) ?? natural;
    const select = document.getElementById('rateSelect');
    if (select) select.value = String(rate);
    updateVoices();
  }
  return {init, mount, play, refreshSettings, stop: () => stop()};
})();
