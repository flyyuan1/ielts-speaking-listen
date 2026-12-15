// One private pairing code, two independent derived keys. No secret in the public build.
window.pocket = (() => {
  const endpoint = 'https://hgdnugbunlmhaaackqjc.supabase.co/rest/v1/pocket_items';
  const api = 'sb_publishable_GkBirM5ifhSkXrhbb6DA7A_2Ksu8maU';
  const encoder = new TextEncoder();
  const $ = id => document.getElementById(id);
  const codeKey = 'pocket-pair-v1', stamps = 'pocket-dates-v1', last = 'speaking-position';
  const gone = '00000000-0000-0000-0000-000000000000';
  const valid = k => /^speaking-(practice:\d{4}-\d\d-\d\d:P[123]-F\d+(-Q\d+)?|p1-completed-202612(-234)?|narrator-(question|answer)|rate|position)$/.test(k);
  const read = k => JSON.parse(localStorage.getItem(k) || '{}');
  const write = (k,v) => localStorage.setItem(k,JSON.stringify(v));
  const digest = s => crypto.subtle.digest('SHA-256',encoder.encode(s));
  const hex = async s => Array.from(new Uint8Array(await digest(s)),x=>x.toString(16).padStart(2,'0')).join('');
  const paired = () => localStorage.getItem(codeKey);
  let working=false, timer, again=false, pending='', link='';
  if (location.hash.startsWith('#sync=')) {
    link=location.hash.slice(6);
    history.replaceState(null,'',location.pathname+location.search);
  }
  function note() {
    return paired() ? '录音保存在本机，联网后加密同步。' : '仅存此浏览器，清除网站数据前请下载备份。';
  }
  function status(label,info) {
    $('syncButton').textContent=label;
    $('syncInfo').textContent=info;
    const n=document.querySelector('.record-note');
    if(n && !n.textContent.includes('无法访问')) n.textContent=note();
  }
  function controls() {
    const enabled=!!paired();
    $('copyCode').hidden=$('disconnect').hidden=!enabled;
    $('syncCode').hidden=enabled;
    $('syncNow').textContent=enabled?'立即同步':'开启同步';
    $('syncNow').disabled=working;
  }
  function schedule() {
    if (!paired()) return;
    if (working) { again=true; return; }
    clearTimeout(timer);
    timer=setTimeout(sync,350);
  }
  function change(key) {
    const dates=read(stamps);
    dates[key]=Math.max(Date.now(),(dates[key]||0)+1);
    write(stamps,dates);
    schedule();
  }
  function position(id,day) {
    write(last,{id,day});
    change(last);
    $('continueLast').hidden=true;
  }
  function resume() {
    const {id,day}=read(last);
    const button=$('continueLast');
    button.hidden=!state.byId.has(id) || state.selectedId===id;
    if (button.hidden) return;
    button.textContent='继续上次练习 · '+id;
    button.onclick=()=>{
      if(day && scheduleDays().includes(day)) setFilter('priority',day);
      if(!getCandidates().some(i=>i.id===id)) setFilter('all');
      const group=els.list.querySelector('[data-id="'+id+'"]')?.closest('details');
      if(group)group.open=true;
      selectItem(id,true);
    };
  }
  function scheduleDays(){return Array.from(document.getElementById('planDate').options,o=>o.value)}
  const uid=t=>[t.questionId,t.createdAt,t.blob.size].join('/');
  function deleted(t) {
    const key='pocket-remove-'+uid(t);
    localStorage.setItem(key,'1');
    schedule();
  }
  function base64(bytes) {
    let s='';
    for(let i=0;i<bytes.length;i+=16384) s+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(s);
  }
  const bytes=s=>Uint8Array.from(atob(s),ch=>ch.charCodeAt(0));
  async function session(code) {
    const auth=await hex('auth:'+code);
    const key=await crypto.subtle.importKey('raw',await digest('storage:'+code),'AES-GCM',false,['encrypt','decrypt']);
    const alg=(id,iv)=>({name:'AES-GCM',iv,additionalData:encoder.encode(id)});
    async function seal(id,obj) {
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const data=await crypto.subtle.encrypt(alg(id,iv),key,encoder.encode(JSON.stringify(obj)));
      return base64(iv)+base64(new Uint8Array(data));
    }
    async function open(id,str) {
      const data=await crypto.subtle.decrypt(alg(id,bytes(str.slice(0,16))),key,bytes(str.slice(16)));
      return JSON.parse(new TextDecoder().decode(data));
    }
    async function request(query,body,method='GET',prefer='return=representation') {
      if(code!==paired() && code!==pending) throw Error('disabled');
      const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),45000);
      try {
        const response=await fetch(endpoint+'?'+query,{method,cache:'no-store',signal:controller.signal,
          headers:{apikey:api,'x-pocket':auth,'Content-Type':'application/json',Prefer:prefer},
          body:body?JSON.stringify(body):undefined});
        if(!response.ok) throw Error('HTTP '+response.status);
        const data=await response.text();
        if(code!==paired() && code!==pending) throw Error('disabled');
        return data?JSON.parse(data):[];
      } finally {clearTimeout(timeout)}
    }
    return {request,seal,open};
  }
  async function profile({request,open,seal}) {
    const [row]=await request('id=eq.profile&select=revision,payload');
    if(!row) throw Error('pair');
    if(pending){
      localStorage.setItem(codeKey,pending);
      pending='';
      $('syncCode').value='';
      controls();
    }
    const remote=row.payload?await open('profile',row.payload):{};
    const dates=read(stamps);
    let dirty=false, updated=false;
    const keys=new Set([...Object.keys(localStorage),...Object.keys(dates),...Object.keys(remote)]);
    for(const k of keys){
      if(!valid(k))continue;
      const value=localStorage.getItem(k);
      const time=dates[k] || (value===null?0:1);
      const other=remote[k];
      if(other && (other[0]>time || (other[0]===time && other[1]!==value))){
        if(other[1]===null)localStorage.removeItem(k);
        else localStorage.setItem(k,other[1]);
        dates[k]=other[0];
        updated=true;
      }else if(time && (!other || time>other[0])){
        remote[k]=[time,value];
        dirty=true;
      }
    }
    write(stamps,dates);
    if(updated){
      playback.refreshSettings();
      for(const box of els.list.querySelectorAll('input[data-mark]'))box.checked=localStorage.getItem(box.dataset.mark)==='1';
      if(state.day)refreshProgress();
    }
    resume();
    if(dirty){
      const result=await request('id=eq.profile&revision=eq.'+row.revision+'&select=revision',
        {payload:await seal('profile',remote),revision:crypto.randomUUID()},'PATCH');
      if(!result.length) again=true;
    }
  }
  const known=new Map();
  async function audioSync({request,open,seal}) {
    const local=new Map(), cloud=new Map();
    const removePrefix='pocket-remove-';
    for(const k of Object.keys(localStorage).filter(k=>k.startsWith(removePrefix))){
      const id='r'+await hex(k.slice(removePrefix.length));
      await request('',{id,revision:gone,payload:null},'POST','resolution=merge-duplicates,return=minimal');
      localStorage.removeItem(k);
    }
    for(let offset=0;;offset+=500) {
      const rows=await request('id=neq.profile&select=id,revision&order=id&limit=500&offset='+offset);
      for(const row of rows)cloud.set(row.id,row.revision);
      if(rows.length<500)break;
    }
    const db=recordings.transact;
    // Avoid reading every recording into memory on each background check.
    const keys=await db('readonly',s=>s.getAllKeys());
    for(const key of keys) {
      if(typeof key==='string'){local.set(key,key);continue}
      if(!known.has(key)){
        const t=await recordings.get(key);
        if(!t)continue;
        known.set(key,'r'+await hex(uid(t)));
      }
      local.set(known.get(key),key);
    }
    let refresh=false;
    try {
      for(const [id,key] of local) {
        if(!paired())return;
        if(cloud.get(id)===gone) {
          await db('readwrite',s=>s.delete(key));
          known.delete(key);
          refresh=true;
        } else if(!cloud.has(id)){
          const t=await recordings.get(key);
          if(!t)continue;
          const {questionId,createdAt,seconds,blob}=t;
          const payload=await seal(id,{questionId,createdAt,seconds,type:blob.type,data:base64(new Uint8Array(await blob.arrayBuffer()))});
          await request('',{id,payload},'POST','resolution=ignore-duplicates,return=minimal');
        }
      }
      for(const [id,revision] of cloud){
        if(local.has(id)||revision===gone)continue;
        const [row]=await request('select=payload&id=eq.'+id);
        if(!row?.payload)continue;
        const {questionId,createdAt,seconds,type,data}=await open(id,row.payload);
        const t={questionId,createdAt,seconds,blob:new Blob([bytes(data)],{type})};
        if(!paired() || localStorage.getItem(removePrefix+uid(t)))continue;
        if('r'+await hex(uid(t))!==id)throw Error('invalid audio');
        await recordings.save({...t,id});
        refresh=true;
      }
    } finally { if(refresh)recordings.refresh(); }
  }
  async function sync() {
    clearTimeout(timer);
    if(working){again=true;return}
    if(!pending&&!paired())return;
    working=true;
    controls();
    status('同步中…','正在合并进度和录音。首次同步时请保持网页打开。');
    try {
      const s=await session(pending||paired());
      await profile(s);
      await audioSync(s);
      status('已同步','上次同步于 '+new Date().toLocaleTimeString('zh-CN')+'。用配对链接连接自己的其他设备，请勿转发给他人。');
    } catch(err) {
      pending='';
      if(err.message==='pair') status('配对失败','同步码不匹配，请重新粘贴完整的私人同步码。');
      else status(paired()?'待同步':'连接失败',paired()?'同步暂未完成。请检查网络和存储空间，网页会自动重试。':'连接失败，请检查网络后重试。');
    } finally {
      working=false;
      controls();
      if(again){again=false;schedule()}
    }
  }
  function init(){
    if(!window.isSecureContext || !crypto.subtle)return;
    const panel=$('syncPanel'),button=$('syncButton');
    button.hidden=false;
    button.onclick=()=>{panel.hidden=!panel.hidden};
    $('syncForm').onsubmit=e=>{
      e.preventDefault();
      if(!paired()){
        const code=$('syncCode').value.trim().split('#sync=').pop();
        if(!/^[\w-]{32}$/.test(code))return status('跨端同步','请粘贴完整的同步码或配对链接。');
        pending=code;
      }
      sync();
    };
    $('copyCode').onclick=async()=>{
      const url=location.origin+location.pathname+'#sync='+paired();
      try {await navigator.clipboard.writeText(url);showToast('已复制私人配对链接，请勿公开分享。')}
      catch {prompt('复制私人配对链接',url)}
    };
    $('disconnect').onclick=()=>{
      if(!confirm('停止这台设备的同步？本地和云端的现有记录都会保留。'))return;
      localStorage.removeItem(codeKey);
      location.reload();
    };
    controls();
    if(link && !paired()){
      panel.hidden=false;
      $('syncCode').value=link;
      $('syncForm').requestSubmit();
    } else if(paired())sync();
    setInterval(()=>{if(!document.hidden && paired() && !working)sync()},30000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});
    window.addEventListener('online',schedule);
    window.addEventListener('hashchange',()=>{if(location.hash.startsWith('#sync='))location.reload()});
    window.addEventListener('storage',e=>{if(e.key===codeKey)location.reload()});
  }
  return {init,position,change,deleted,schedule,note};
})();
