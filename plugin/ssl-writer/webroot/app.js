'use strict';
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const bytesOf = message => Uint8Array.from(atob(message?.bodyBase64 || ''), c => c.charCodeAt(0));
const header = (message, key) => message?.headers.find(h => h.name.toLowerCase() === key)?.value || '';
const flowKey = f => f.captureId + ':' + f.id;
const size = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const phone = !!window.Aidebug?.exec;
const maxDisplayBody = 8 * 1048576;
// root shell 继承管理器的挂载视图；通过 init 的根目录读取实际用户数据。
const historyRoot = '/proc/1/root';
let sessions = [], active = '', selected = '', tab = 'overview', bodyMode = 'pretty';
let domain = '', favoritesOnly = false, tree = false, paused = false, busy = false, paint = 0;
let currentStats = null, noticeTimer, detailVersion = 0;
let remoteRevision = 0;
let sessionSignature = '';
let renderedDetailKey = '';
const closedFolders = new Set();
const marks = new Set(JSON.parse(localStorage.getItem('ssl-writer-bookmarks') || '[]'));
const deviceReaders = new Map(), ignored = new Set();
if (window.Aidebug?.isDark) document.documentElement.dataset.theme = window.Aidebug.isDark() ? 'dark' : 'light';

function notify(text) {
  $('notice').textContent = text; $('notice').hidden = false;
  clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 5500);
}
async function api(path, options) {
  const response = await fetch('/api/' + path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || response.statusText);
  return data;
}
async function exec(command) {
  const result = await window.Aidebug.exec(command);
  if (result.errno !== 0) throw new Error(result.stderr || '读取手机历史失败：' + JSON.stringify(result));
  return result.stdout;
}
function group(id = active) { return sessions.find(s => s.id === id); }
function current() { return group()?.flows.find(f => flowKey(f) === selected); }
function matches(flow) {
  const query = $('search').value.trim().toLowerCase(), method = $('method').value, status = $('status').value;
  if (domain && flow.host !== domain || method && method !== flow.method ||
      favoritesOnly && !marks.has(flowKey(flow))) return false;
  if (status === 'pending' && flow.response || status === 'error' && flow.state !== 'error' ||
      /^\d$/.test(status) && String(flow.response?.status || '')[0] !== status) return false;
  if (!query) return true;
  const headers = [flow.request, flow.response].map(m => m?.headers.map(h => h.name + ':' + h.value).join('\n')).join('\n');
  const text = [flow.request, flow.response].map(m => new TextDecoder().decode(bytesOf(m))).join('\n');
  return (flow.url + '\n' + headers + '\n' + text).toLowerCase().includes(query);
}
function schedule() {
  if (!paint) paint = requestAnimationFrame(() => { paint = 0; render(); });
}
function render() {
  $('sessions').innerHTML = sessions.map(s =>
    '<button data-session="' + esc(s.id) + '" class="' + (s.id === active ? 'active' : '') + '">' +
    esc(s.name) + ' · ' + s.flows.length + '</button>').join('') +
    (!phone ? '<button data-action="new">＋ 新会话</button>' : '') +
    '<button data-action="clear">' + (phone ? '清空视图' : '清空当前') + '</button>';
  $('sessions').querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'});
  if(group()?.imported)$('target').textContent='HAR · '+group().name;
  const all = group()?.flows || [], visible = all.filter(matches), counts = new Map();
  all.forEach(f => counts.set(f.host, (counts.get(f.host) || 0) + 1));
  $('domains').innerHTML = [...counts].sort((a,b) => b[1]-a[1]).map(([host,n]) =>
    '<button class="domain ' + (host === domain ? 'active' : '') + '" data-host="' + esc(host) +
    '"><span>' + esc(host || 'unknown') + '</span><span>' + n + '</span></button>').join('');
  $('all-count').textContent = all.length;
  $('favorite-count').textContent = all.filter(f => marks.has(flowKey(f))).length;
  $('all').classList.toggle('active', !favoritesOnly && !domain);
  $('favorites').classList.toggle('active', favoritesOnly);
  function row(flow) {
    const status = flow.response?.status || (flow.state === 'error' ? 'ERR' : '…');
    return '<button role="listitem" class="row ' + (flowKey(flow) === selected ? 'active' : '') +
      '" data-key="' + esc(flowKey(flow)) + '"><span class="index">' +
      (marks.has(flowKey(flow)) ? '★' : flow.id) + '</span><span class="method">' + esc(flow.method) +
      '</span><span class="status ' + (status >= 400 || status === 'ERR' ? 'bad' : status < 400 ? 'good' : '') +
      '">' + esc(status) + '</span><span class="address"><span class="host">' + esc(flow.host) +
      '</span><div class="path">' + esc(flow.path) + '</div></span><span class="size">' +
      size(flow.response?.bodySize || flow.request?.bodySize || 0) + '</span><span class="duration">' +
      (flow.duration === null ? '—' : flow.duration + ' ms') + '</span></button>';
  }
  if(tree){
    $('list').querySelectorAll('details[data-folder]').forEach(el=>{
      if(el.open)closedFolders.delete(el.dataset.folder);else closedFolders.add(el.dataset.folder);
    });
    const root={folders:new Map(),flows:[],count:0};
    for(const flow of visible){
      const parts=[flow.host||'unknown',...flow.path.split('?')[0].split('/').filter(Boolean).slice(0,-1)];
      let node=root;node.count++;
      for(const part of parts){
        if(!node.folders.has(part))node.folders.set(part,{folders:new Map(),flows:[],count:0});
        node=node.folders.get(part);node.count++;
      }
      node.flows.push(flow);
    }
    function folder(node,path=''){
      return [...node.folders].sort((a,b)=>a[0].localeCompare(b[0])).map(([name,child])=>
        '<details class="tree-folder" data-folder="'+esc(path+'/'+name)+'" '+(closedFolders.has(path+'/'+name)?'':'open')+
        '><summary>'+esc(name)+' <span>'+child.count+'</span></summary>'+
        folder(child,path+'/'+name)+'</details>').join('')+node.flows.map(row).join('');
    }
    $('list').innerHTML=folder(root);
  }else $('list').innerHTML=visible.map(row).join('');
  $('empty').hidden = !!visible.length;
  if (!visible.length && all.length) $('empty').textContent = '没有匹配的请求，请调整筛选条件。';
  else if (!all.length) $('empty').textContent = phone ?
    '等待会话。请在模块作用域选择目标应用并启动运行，再让应用发起网络请求。' : '等待目标应用发起网络请求。';
  $('count').textContent = visible.length + ' / ' + all.length + ' 条请求';
  renderStats();
  void detail();
}
function renderStats() {
  const invalid = phone ? (deviceReaders.get(active)?.invalid || 0) : 0;
  if(group()?.imported){$('stats').textContent='导入的 HAR 会话';return;}
  if (currentStats) {
    const problems = currentStats.storageError ? ' · 历史保存失败' : currentStats.diskFull ? ' · 磁盘已达上限' : '';
    $('stats').textContent = (currentStats.writes || 0) + ' 写 / ' + (currentStats.reads || 0) +
      ' 读 · ' + (currentStats.parseErrors || 0) + ' 解析错误' + problems +
      (invalid ? ' · 跳过 ' + invalid + ' 条损坏历史记录' : '');
  }
}
function table(rows) {
  if (!rows.length) return '<div class="warning">无</div>';
  return '<table class="key-values">' + rows.map(([key,v]) =>
    '<tr><td>' + esc(key) + '</td><td>' + esc(v) + '</td></tr>').join('') + '</table>';
}
async function decoded(message) {
  let bytes = bytesOf(message);
  const encoding = header(message, 'content-encoding').toLowerCase();
  if (encoding && encoding !== 'identity') {
    if (message.bodyTruncated) throw new Error('压缩正文已截断，无法解压；可查看 Hex / Base64 原始字节。');
    if (!window.DecompressionStream || !['gzip','deflate'].includes(encoding))
      throw new Error('当前环境无法解码 ' + encoding + '；可查看 Hex / Base64 原始字节。');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(encoding));
    const reader = stream.getReader(), chunks = [];
    let total = 0;
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.length;
        if (total > maxDisplayBody) throw new Error('解压正文超过 8 MiB 展示上限');
        chunks.push(value);
      }
    } finally { await reader.cancel(); }
    bytes = new Uint8Array(total);
    let offset = 0; chunks.forEach(c => { bytes.set(c,offset); offset += c.length; });
  }
  return bytes;
}
function hex(bytes) {
  const lines = [];
  for (let i=0;i<bytes.length;i+=16) {
    const part=bytes.slice(i,i+16);
    lines.push(i.toString(16).padStart(8,'0')+'  '+[...part].map(b=>b.toString(16).padStart(2,'0')).join(' ').padEnd(47,' ')+'  '+
      [...part].map(b=>b>=32&&b<127?String.fromCharCode(b):'.').join(''));
  }
  return lines.join('\n');
}
async function detail() {
  const flow = current(), key=flow ? [flowKey(flow),flow.revision,tab,bodyMode,marks.has(flowKey(flow))].join(':') : 'empty';
  if(key===renderedDetailKey)return;
  const version = ++detailVersion;
  $('favorite').disabled = $('curl').disabled = !flow;
  if (!flow) { $('detail').innerHTML = '<div class="empty-detail">选择一条请求，查看请求与响应。</div>'; renderedDetailKey=key;return; }
  $('favorite').textContent = marks.has(flowKey(flow)) ? '★' : '☆';
  $('detail-title').textContent = flow.method + ' ' + flow.path;
  const message = tab === 'response' ? flow.response : flow.request;
  let html = '';
  if (tab === 'overview') {
    html = '<div class="url">' + esc(flow.url) + '</div><span class="badge">' + esc(flow.protocol) +
      '</span><span class="badge">' + esc(flow.state) + '</span>' +
      (flow.error ? '<div class="warning">' + esc(flow.error) + '</div>' : '') +
      table([['方法',flow.method],['状态',flow.response ? flow.response.status + ' ' + flow.response.statusText : '等待响应'],
        ['主机',flow.host],['连接',flow.connectionId],['HTTP/2 Stream',flow.streamId || '—'],
        ['开始',new Date(flow.at).toLocaleString()],['耗时',flow.duration === null ? '—' : flow.duration + ' ms'],
        ['请求实体',size(flow.request.bodySize)],['响应实体',flow.response ? size(flow.response.bodySize) : '—']]);
  } else if (tab === 'timing') {
    html = '<h4>应用内观测时间</h4><div class="timing-bar"></div>' +
      table([['请求开始',new Date(flow.at).toISOString()],['最后更新',new Date(flow.updatedAt).toISOString()],
        ['已观测耗时',flow.duration === null ? '等待响应' : flow.duration + ' ms']]) +
      '<p class="warning">时间来自 TLS 明文调用。这里无法推导 DNS、TCP 建连与 TLS 握手各阶段的耗时。</p>';
  } else if (!message) html = '<div class="empty-detail">尚未捕获响应。</div>';
  else {
    html = '<h4>Headers</h4>' + table(message.headers.map(h => [h.name,h.value]));
    if (message.trailers?.length) html += '<h4>Trailers</h4>' + table(message.trailers.map(h => [h.name,h.value]));
    if (tab === 'request') {
      let query = []; try { query = [...new URL(flow.url).searchParams]; } catch (_) {}
      if (query.length) html += '<h4>Query</h4>' + table(query);
      const cookie = header(message,'cookie');
      if (cookie) html += '<h4>Cookies</h4>' + table(cookie.split(';').map(p => {
        const at=p.indexOf('='); return [p.slice(0,at).trim(),p.slice(at+1)];
      }));
    } else {
      const cookies = message.headers.filter(h => h.name.toLowerCase() === 'set-cookie');
      if (cookies.length) html += '<h4>Set-Cookie</h4>' + table(cookies.map(h => [h.name,h.value]));
    }
    html += '<h4>Body</h4>' + (message.bodyTruncated ? '<p class="warning">正文已截断：捕获 ' +
      size(message.bodyCaptured) + '，实体总计 ' + size(message.bodySize) + '。</p>' : '') +
      (!message.complete ? '<p class="warning">报文尚未完成，当前展示已捕获的部分。</p>' : '') +
      '<div class="body-tools">' + ['pretty','text','hex','base64'].map(mode =>
        '<button data-body="' + mode + '" class="' + (mode === bodyMode ? 'active' : '') + '">' +
        ({pretty:'格式化',text:'Text',hex:'Hex',base64:'Base64'}[mode]) + '</button>').join('') +
      '<span>' + size(message.bodyCaptured) + '</span></div>';
    let text = '';
    try {
      if (message.bodyCaptured > maxDisplayBody) throw new Error('正文超过 8 MiB 展示上限，未展开显示；已捕获内容可导出 HAR。');
      if (bodyMode === 'hex') text = hex(bytesOf(message));
      else if (bodyMode === 'base64') text = message.bodyBase64;
      else {
        const bytes = await decoded(message), charset = /charset=([^;]+)/i.exec(header(message,'content-type'))?.[1].replace(/["']/g,'') || 'utf-8';
        text = new TextDecoder(charset).decode(bytes);
        if (bodyMode === 'pretty') {
          if (header(message,'content-type').includes('x-www-form-urlencoded'))
            html += table([...new URLSearchParams(text)]);
          else { try { text = JSON.stringify(JSON.parse(text),null,2); } catch (_) {} }
        }
      }
      if (text.length > maxDisplayBody) throw new Error('正文格式化后超过 8 MiB 展示上限，未展开显示；已捕获内容可导出 HAR。');
    } catch (error) { text = ''; html += '<p class="warning">' + esc(error.message) + '</p>'; }
    html += '<pre>' + esc(text || (message.bodySize ? '' : '(空正文)')) + '</pre>';
  }
  if (version === detailVersion) {$('detail').innerHTML = html;renderedDetailKey=key;}
}
function merge(data) {
  if (data.sessions) {
    const signature=JSON.stringify(data.sessions);
    if(signature===sessionSignature&&!(data.updates||[]).length){
      remoteRevision=data.revision;currentStats=data.stats||currentStats;
      if(data.target&&!group()?.imported)$('target').textContent=data.target;
      renderStats();return;
    }
    sessionSignature=signature;
    const imported = sessions.filter(s => s.imported);
    sessions = data.sessions.map(s => {
      const previous=group(s.id), keys=new Set(s.keys);
      return {...s,flows:(previous?.flows||[]).filter(f=>keys.has(flowKey(f)))};
    }).concat(imported);
    for (const item of data.updates || []) {
      const session=group(item.sessionId);
      if (!session) continue;
      const at=session.flows.findIndex(f=>flowKey(f)===flowKey(item.flow));
      if(at<0)session.flows.push(item.flow);else session.flows[at]=item.flow;
      session.flows.sort((a,b)=>a.at-b.at||a.id-b.id);
    }
    remoteRevision=data.revision;
  }
  if (!group()) active = sessions[0]?.id || '';
  currentStats = data.stats || currentStats;
  if (data.target&&!group()?.imported) $('target').textContent = data.target;
  schedule();
}
async function deviceRefresh() {
  const text = await exec("test -d "+historyRoot+"/data/user && { for f in "+historyRoot+
    "/data/user/*/*/cache/.ssl-writer/*/session.json; do [ -f \"$f\" ] && { cat \"$f\"; printf '\\n'; }; done; :; }");
  const metadata = text.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)).sort((a,b)=>b.startedAt-a.startedAt);
  let newSession=false;
  for (const meta of metadata.slice(0,64)) {
    if (!/^\/data\/user\/\d+\/[A-Za-z0-9_.]+\/cache\/\.ssl-writer\/[A-Za-z0-9-]+$/.test(meta.path)) continue;
    if (!group(meta.id)) {sessions.push({ id:meta.id, name:meta.process + ' · ' + new Date(meta.startedAt).toLocaleTimeString(), flows:[] });newSession=true;}
  }
  if (!active) active = sessions[0]?.id || '';
  const meta = metadata.find(m=>m.id === active);
  if (!meta) return;
  const dir=historyRoot+meta.path;
  $('target').textContent = meta.process + ' · PID ' + meta.pid;
  const statusText=await exec("if [ -f '"+dir+"/status.json' ]; then cat '"+dir+"/status.json'; fi");
  if(statusText){try{currentStats=JSON.parse(statusText);}catch(_){}}
  let reader = deviceReaders.get(meta.id);
  if (!reader) { reader = {offset:0,carry:'',invalid:0}; deviceReaders.set(meta.id,reader); }
  const block=65536, skip=Math.floor(reader.offset/block);
  const raw = await exec("if [ -f '" + dir + "/flows.jsonl' ]; then dd if='" + dir +
    "/flows.jsonl' bs=65536 skip=" + skip + " count=16 2>/dev/null; fi");
  const chunk=raw.slice(reader.offset%block);
  reader.offset+=chunk.length;
  const lines=(reader.carry+chunk).split('\n'); reader.carry=lines.pop();
  const store=new Map(group().flows.map(f=>[flowKey(f),f]));
  for (const line of lines) {
    if (!line) continue;
    let flow;
    try { flow=JSON.parse(line); }
    catch (_) { reader.invalid++; continue; }
    const key=flowKey(flow);
    if (!ignored.has(key)) store.set(key,flow);
  }
  group().flows=[...store.values()].sort((a,b)=>a.id-b.id).slice(-meta.maxFlows);
  $('stats').textContent=size(reader.offset)+' 历史记录 · '+ (reader.offset>=meta.maxDiskBytes?'磁盘已达上限':'本地存储');
  if(newSession||lines.some(Boolean))schedule();else renderStats();
}
async function refresh() {
  if (busy || paused || document.hidden) return;
  busy=true;
  try {
    if (phone) await deviceRefresh();
    else merge(await api('state?after='+remoteRevision));
    $('dot').classList.remove('paused');
  } catch (error) {
    $('target').textContent=error.message;$('dot').classList.add('paused');
    if(!sessions.length){$('empty').textContent=error.message;$('empty').hidden=false;}
  }
  finally { busy=false; }
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); notify('已复制'); }
  catch (_) {
    // Android file:// 的 WebView 未必提供 Clipboard API，显示可手动复制的文本。
    $('detail').innerHTML='<h4>复制内容</h4><textarea style="width:100%;height:65%;font-family:monospace" readonly>'+esc(text)+'</textarea>';
    $('detail').querySelector('textarea').select(); document.execCommand('copy'); notify('复制内容已展开');
  }
}
function shellQuote(text) { return "'" + text.replace(/'/g,"'\\''") + "'"; }
function curl(flow) {
  const args=['curl', '-X '+shellQuote(flow.method), shellQuote(flow.url)];
  flow.request.headers.filter(h=>!h.name.startsWith(':')&&!['host','content-length'].includes(h.name.toLowerCase()))
    .forEach(h=>args.push('-H '+shellQuote(h.name+': '+h.value)));
  if (flow.request.bodySize) {
    if (flow.request.bodyTruncated) throw new Error('请求正文已截断，无法生成完整 cURL');
    const bytes=bytesOf(flow.request);
    if (bytes.some(b=>b===0)) throw new Error('二进制请求请导出 HAR；cURL 文本无法携带 NUL 字节');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    args.push('--data-binary '+shellQuote(text));
  }
  return args.join(' \\\n  ');
}
async function har(flows) {
  const entries=[];
  for (const f of flows) {
    const request=f.request, response=f.response;
    let query=[]; try { query=[...new URL(f.url).searchParams].map(([name,value])=>({name,value})); } catch (_) {}
    const content={size:response?.bodySize||0,mimeType:header(response,'content-type').split(';')[0]||'application/octet-stream',
      text:response?.bodyBase64||'',encoding:'base64',_truncated:response?.bodyTruncated||false,
      _contentEncoding:header(response,'content-encoding')};
    if(response&&!response.bodyTruncated&&header(response,'content-encoding')){
      try{
        const bytes=await decoded(response);let text='';bytes.forEach(b=>{text+=String.fromCharCode(b);});
        content.text=btoa(text);content.size=bytes.length;content.compression=bytes.length-response.bodySize;
      }catch(_){content._compressed=true;}
    }
    let postData;
    if(request.bodySize){
      postData={mimeType:header(request,'content-type'),_truncated:request.bodyTruncated};
      try{postData.text=new TextDecoder('utf-8',{fatal:true}).decode(bytesOf(request));}
      catch(_){postData.text=request.bodyBase64;postData._encoding='base64';}
    }
    entries.push({startedDateTime:new Date(f.at).toISOString(),time:f.duration||0,
      request:{method:f.method,url:f.url,httpVersion:f.protocol,headers:request.headers,queryString:query,cookies:[],
        headersSize:-1,bodySize:request.bodySize,
        ...(postData?{postData}:{})},
      response:{status:response?.status||0,statusText:response?.statusText||'',httpVersion:f.protocol,
        headers:response?.headers||[],cookies:[],content,redirectURL:header(response,'location'),headersSize:-1,bodySize:response?.bodySize||0},
      cache:{},timings:{send:-1,wait:-1,receive:-1},connection:String(f.connectionId),
      _sslWriter:f});
  }
  return {log:{version:'1.2',creator:{name:'aidebug SSL Writer',version:'2.0.1'},entries}};
}
async function download(name,text) {
  if (phone) {
    const encoded=btoa(unescape(encodeURIComponent(text)));
    // 使用共享下载目录便于文件选择器访问；文件名只由固定前缀与数字组成。
    const file='/sdcard/Download/'+name, temp=file+'.b64';
    await exec("printf '' > '"+temp+"'");
    try{
      for(let i=0;i<encoded.length;i+=48000)
        await exec("printf '%s' '"+encoded.slice(i,i+48000)+"' >> '"+temp+"'");
      await exec("base64 -d '"+temp+"' > '"+file+"'");
    }finally{await exec("rm -f '"+temp+"'");}
    notify('已保存到 Download/'+name); return;
  }
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'})), link=document.createElement('a');
  link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('list').onclick=event=>{
  const row=event.target.closest('[data-key]');if(!row)return;
  selected=row.dataset.key;document.body.classList.add('detail-open');schedule();
};
$('tabs').onclick=event=>{
  const button=event.target.closest('[data-tab]');if(!button)return;tab=button.dataset.tab;
  $('tabs').querySelectorAll('button').forEach(b=>b.classList.toggle('active',b===button));void detail();
};
$('detail').onclick=event=>{
  const button=event.target.closest('[data-body]');if(button){bodyMode=button.dataset.body;void detail();}
};
$('sessions').onclick=async event=>{
  const button=event.target.closest('button');if(!button)return;
  try {
    if(button.dataset.session){
      active=button.dataset.session;selected='';domain='';schedule();
      if(!phone&&!group()?.imported)merge(await api('activate',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({id:active,after:remoteRevision})}));
      await refresh();
    }
    else if(button.dataset.action==='new'){
      const data=await api('sessions',{method:'POST',body:JSON.stringify({after:remoteRevision})});
      merge(data);active=data.active;selected='';schedule();
    }else if(button.dataset.action==='clear'){
      if(phone){group()?.flows.forEach(f=>ignored.add(flowKey(f)));if(group())group().flows=[];selected='';schedule();}
      else if(group()?.imported){group().flows=[];selected='';schedule();}
      else merge(await api('clear',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:active,after:remoteRevision})}));
    }
  }catch(error){notify(error.message);}
};
$('domains').onclick=event=>{const button=event.target.closest('[data-host]');if(button){domain=button.dataset.host;favoritesOnly=false;schedule();}};
$('all').onclick=()=>{domain='';favoritesOnly=false;schedule();};
$('favorites').onclick=()=>{domain='';favoritesOnly=true;schedule();};
$('tree-mode').onclick=()=>{tree=!tree;$('tree-mode').textContent=tree?'列表':'结构树';schedule();};
$('back').onclick=()=>document.body.classList.remove('detail-open');
for(const id of ['search','method','status'])$(id).addEventListener('input',schedule);
$('favorite').onclick=()=>{const f=current();if(!f)return;const key=flowKey(f);if(marks.has(key))marks.delete(key);else marks.add(key);localStorage.setItem('ssl-writer-bookmarks',JSON.stringify([...marks]));schedule();};
$('curl').onclick=()=>{try{void copy(curl(current()));}catch(error){notify(error.message);}};
$('pause').onclick=()=>{paused=!paused;$('pause').textContent=paused?'继续刷新':'暂停刷新';$('dot').classList.toggle('paused',paused);if(!paused)void refresh();};
$('refresh').onclick=()=>{paused=false;$('pause').textContent='暂停刷新';void refresh();};
$('export').onclick=async()=>{try{const data=await har((group()?.flows||[]).filter(matches));await download('ssl-writer-'+Date.now()+'.har',JSON.stringify(data,null,2));}catch(error){notify(error.message);}};
$('import').onclick=()=>$('file').click();
$('file').onchange=async()=>{
  try{
    const file=$('file').files[0];if(!file)return;if(file.size>32*1048576)throw new Error('HAR 超过 32 MiB 导入上限');
    const data=JSON.parse(await file.text());if(!Array.isArray(data.log?.entries))throw new Error('需要 HAR 1.2 文件');
    const id='import-'+Date.now(), encoder=new TextEncoder();
    function encode(text){let out='';encoder.encode(text||'').forEach(b=>{out+=String.fromCharCode(b);});return btoa(out);}
    const flows=data.log.entries.slice(0,2000).map((entry,i)=>{
      if(entry._sslWriter)return {...entry._sslWriter,captureId:id,id:i+1};
      const req=entry.request,res=entry.response,url=new URL(req.url),at=Date.parse(entry.startedDateTime)||Date.now();
      const body=res.content?.text||'',body64=res.content?.encoding==='base64'?body:encode(body);
      const request64=req.postData?req.postData._encoding==='base64'?req.postData.text:encode(req.postData.text):'';
      return {id:i+1,captureId:id,connectionId:entry.connection||'',streamId:null,at,updatedAt:at+(entry.time||0),method:req.method,
        host:url.host,path:url.pathname+url.search,url:req.url,protocol:req.httpVersion,state:'complete',duration:entry.time||0,
        request:{headers:req.headers||[],bodySize:req.bodySize>0?req.bodySize:atob(request64).length,bodyCaptured:atob(request64).length,
          bodyBase64:request64,complete:true,bodyTruncated:!!req.postData?._truncated},
        response:{headers:res.headers||[],status:res.status,statusText:res.statusText,bodySize:res.bodySize>0?res.bodySize:atob(body64).length,
          bodyCaptured:atob(body64).length,bodyBase64:body64,complete:true,bodyTruncated:false}};
    });
    sessions.push({id,name:file.name,flows,imported:true});active=id;selected='';schedule();
    notify('已导入 '+flows.length+' 条请求');
  }catch(error){notify(error.message);}finally{$('file').value='';}
};
async function settings(){
  try{
    if(!phone)throw new Error('电脑端采集参数由 capture 命令设置：--flows、--include、--exclude');
    const c=await window.Aidebug.readConfig();
    $('max-flows').value=c.maxFlows??500;$('max-disk').value=(c.maxDiskBytes??16777216)/1048576;
    $('include-hosts').value=(c.includeHosts||[]).join(',');$('exclude-hosts').value=(c.excludeHosts||[]).join(',');
    $('text-shadow').checked=c.textShadow!==false;
    $('save-device').checked=c.saveOnDevice!==false;$('settings-dialog').showModal();
  }catch(error){notify(error.message);}
}
$('settings').onclick=()=>void settings();
$('save-settings').onclick=async()=>{
  try{
    if(!$('settings-dialog').querySelector('form').reportValidity())return;
    const c=await window.Aidebug.readConfig(),list=id=>$(id).value.split(/[,\s]+/).filter(Boolean);
    delete c.maxBody;
    Object.assign(c,{maxFlows:Number($('max-flows').value),
      maxDiskBytes:Number($('max-disk').value)*1048576,includeHosts:list('include-hosts'),excludeHosts:list('exclude-hosts'),
      textShadow:$('text-shadow').checked,saveOnDevice:$('save-device').checked});
    const result=await window.Aidebug.writeConfig(c);if(!result.ok)throw new Error(result.stderr||'保存失败');
    $('settings-dialog').close();notify('配置已保存，模块下次加载时生效');
  }catch(error){notify(error.message);}
};
document.addEventListener('keydown',event=>{
  if(['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName))return;
  if(event.key==='Escape'){document.body.classList.remove('detail-open');return;}
  if(!['ArrowUp','ArrowDown'].includes(event.key))return;
  const visible=(group()?.flows||[]).filter(matches);if(!visible.length)return;
  event.preventDefault();let index=visible.findIndex(f=>flowKey(f)===selected);
  index=Math.max(0,Math.min(visible.length-1,index+(event.key==='ArrowDown'?1:-1)));
  selected=flowKey(visible[index]);schedule();
});
void refresh();setInterval(()=>void refresh(),phone?1500:700);
