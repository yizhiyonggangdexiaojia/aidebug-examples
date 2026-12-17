'use strict';

if (window.Aidebug?.isDark) {
  document.documentElement.dataset.theme = window.Aidebug.isDark() ? 'dark' : 'light';
}

const $ = id => document.getElementById(id);
const DIR = '/data/adb/aidebug/modules/hide-my-app-list';
const esc = value => String(value ?? '').replace(/[&<>"']/g,
  c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const packageList = value => [...new Set(String(value).split(/[\s,，]+/).filter(Boolean))];
const isPackage = value => typeof value === 'string' && /^[A-Za-z0-9_][A-Za-z0-9._]*$/.test(value);
const icon = name => '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';

let config = {}, apps = [], appIndex = new Map(), loaded = false, saving = false;
let page = 'home', draft = null, picker = null, jsonDirty = false;
let appLoadError = '', snackbarTimer, statusInFlight = null;

function ruleFields(rule) {
  const hide = Array.isArray(rule) || typeof rule === 'string' ? rule : rule.hide;
  return {
    hide: Array.isArray(hide) ? hide.slice() : hide && hide !== '*' ? [hide] : [],
    all: hide === '*' || rule.all === true,
    aggressiveFilter: rule.aggressiveFilter === true
  };
}

function rulesKey(value = config) {
  return value.rules !== undefined ? 'rules' : value.apps !== undefined ? 'apps' : 'rules';
}

function validate(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      (value.exempt !== undefined && (!Array.isArray(value.exempt) || value.exempt.some(name => !isPackage(name)))) ||
      (value.verbose !== undefined && typeof value.verbose !== 'boolean')) {
    throw new Error('配置需要有效的 exempt 包名数组与 verbose 布尔值。');
  }
  for (const key of ['rules', 'apps']) {
    if (value[key] === undefined) continue;
    if (!value[key] || typeof value[key] !== 'object' || Array.isArray(value[key])) {
      throw new Error(key + ' 需要调用应用到隐藏规则的对象。');
    }
    for (const [caller, rule] of Object.entries(value[key])) {
      if (caller !== '*' && !isPackage(caller)) throw new Error('调用应用需要有效包名，或 *。');
      const hide = Array.isArray(rule) || typeof rule === 'string' ? rule : rule?.hide;
      if ((!Array.isArray(rule) && typeof rule !== 'string' &&
          (!rule || typeof rule !== 'object' || (rule.all !== undefined && typeof rule.all !== 'boolean') ||
           (rule.aggressiveFilter !== undefined && typeof rule.aggressiveFilter !== 'boolean'))) ||
          (hide !== undefined && !(Array.isArray(hide) ? hide.every(isPackage) : hide === '*' || isPackage(hide)))) {
        throw new Error('规则需要包名、*、包名数组或 hide / all / aggressiveFilter 对象；开关必须为布尔值。');
      }
    }
  }
}

// 未变更的规则保持原始结构；编辑对象规则时保留自定义字段。
function serializeRule(row) {
  const previous = row.original === undefined ? null : ruleFields(row.original);
  if (previous && previous.all === row.all && previous.aggressiveFilter === row.aggressiveFilter &&
      JSON.stringify(previous.hide) === JSON.stringify(row.hide)) return row.original;
  if (row.original && typeof row.original === 'object' && !Array.isArray(row.original)) {
    return {...row.original, hide: row.hide, all: row.all, aggressiveFilter: row.aggressiveFilter};
  }
  if (row.aggressiveFilter) return {hide: row.hide, all: row.all, aggressiveFilter: true};
  return row.all ? {hide: row.hide, all: true} : row.hide;
}

function showError(id, text = '') {
  $(id).textContent = text;
  $(id).hidden = !text;
}

function notify(text) {
  clearTimeout(snackbarTimer);
  $('snackbar').textContent = text;
  $('snackbar').hidden = false;
  snackbarTimer = setTimeout(() => { $('snackbar').hidden = true; }, 4200);
}

async function exec(command) {
  if (window.Aidebug?.exec) return await window.Aidebug.exec(command);
  if (window.ksu?.exec) return await window.ksu.exec(command);
  throw new Error('请在 aidebug 管理器中打开模块配置。');
}

async function persist(next) {
  if (!loaded) throw new Error('设备配置尚未读取，请重新打开模块页面。');
  if (saving) throw new Error('正在保存，请稍候。');
  validate(next);
  saving = true;
  $('top-action').disabled = true;
  $('apply').disabled = true;
  $('verbose').disabled = true;
  try {
    const body = JSON.stringify(next, null, 2);
    if (window.Aidebug?.writeConfig) {
      const result = await window.Aidebug.writeConfig(body);
      if (!result?.ok) throw new Error(result?.stderr || result?.error || '保存失败。');
    } else {
      const encoded = btoa(unescape(encodeURIComponent(body)));
      const result = await exec("echo '" + encoded + "' | base64 -d > '" + DIR +
        "/config.json.new' && chmod 600 '" + DIR + "/config.json.new' && mv -f '" +
        DIR + "/config.json.new' '" + DIR + "/config.json'");
      if (result.errno !== 0) throw new Error(result.stderr || '保存失败。');
    }
    config = next;
    renderOverview();
    notify('配置已保存');
    void loadStatus();
  } finally {
    saving = false;
    $('top-action').disabled = false;
    $('apply').disabled = false;
    $('verbose').disabled = false;
  }
}

function appDetails(name) {
  return name === '*' ? {package: '*', label: '所有普通应用'} :
    appIndex.get(name) || {package: name, label: name};
}

function appContent(name) {
  const app = appDetails(name);
  return '<span class="app-icon">' + icon(name === '*' ? 'apps' : 'android') +
    '</span><span class="row-text"><span class="app-label">' + esc(app.label) +
    '</span><span class="package-name">' + esc(name) + '</span>';
}

function emptyState(title, description) {
  return '<div class="empty-state">' + icon('apps') + '<strong>' + esc(title) +
    '</strong><p>' + esc(description) + '</p></div>';
}

function matches(name, search) {
  const app = appDetails(name);
  return (app.label + ' ' + name).toLocaleLowerCase().includes(search);
}

function renderOverview() {
  const count = Object.keys(config[rulesKey()] || {}).length;
  $('home-count').textContent = count;
  $('exempt-count').textContent = (config.exempt || []).length;
  $('settings-exempt-summary').textContent = (config.exempt || []).length + ' 个应用 · 仅对隐藏全部生效';
  $('filter-count').textContent = '已配置 ' + count + ' 个应用';
  $('verbose').checked = !!config.verbose;
  $('json-summary').textContent = jsonDirty ? '有尚未应用的 JSON 修改' : '查看和编辑完整规则';
  $('add-rule').disabled = !loaded;
  $('home-exempt').disabled = !loaded;
  $('settings-exempt').disabled = !loaded;
  $('verbose').disabled = !loaded;
  $('apply').disabled = !loaded;
  renderRules();
}

function renderRules() {
  const entries = Object.entries(config[rulesKey()] || {});
  const search = $('rule-search').value.trim().toLocaleLowerCase();
  const filtered = entries.filter(([caller]) => matches(caller, search));
  $('apps-summary').textContent = '已配置 ' + entries.length + ' 个应用' +
    (search ? ' · 找到 ' + filtered.length + ' 个' : '');
  $('rule-list').innerHTML = filtered.length ? filtered.map(([caller, rule]) => {
    const fields = ruleFields(rule);
    return '<button class="app-row" data-caller="' + esc(caller) + '">' + appContent(caller) +
      '<span class="rule-description">' + (fields.all ? '隐藏全部普通应用' : '隐藏 ' + fields.hide.length + ' 个应用') +
      '</span></span>' + icon('next') + '</button>';
  }).join('') : emptyState(search ? '未找到应用' : '尚未配置应用',
    search ? '试试应用名称或完整包名。' : '点击右下角的 +，为应用设置隐藏规则。');
}

const titles = {home: 'Hide My App List', apps: '应用管理', rule: '应用设置',
  picker: '选择应用', logs: '日志', settings: '设置', advanced: 'JSON 配置'};

function showPage(next) {
  if (!titles[next]) next = 'home';
  if (next === 'rule' && !draft) next = 'apps';
  if (next === 'picker' && !picker) next = 'apps';
  page = next;
  for (const section of document.querySelectorAll('.page')) section.hidden = section.id !== 'page-' + page;
  $('topbar').classList.toggle('home-bar', page === 'home');
  $('back').hidden = ['home', 'logs', 'settings'].includes(page);
  $('page-title').textContent = page === 'picker' ? picker.title : titles[page];
  $('top-action').hidden = !['rule', 'picker'].includes(page);
  $('top-action').textContent = page === 'rule' ? '保存' : '确定';
  $('bottom-nav').hidden = ['rule', 'picker', 'advanced'].includes(page);
  for (const button of document.querySelectorAll('.nav-item')) {
    const active = button.dataset.route === (page === 'apps' ? 'home' : page);
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (page === 'apps') renderRules();
  if (page === 'rule') renderDraft();
  if (page === 'picker') renderPicker();
  if (page === 'settings') void syncIsolation();
  if (page === 'advanced' && !jsonDirty) $('json').value = JSON.stringify(config, null, 2);
  if (page === 'logs') void loadStatus();
  window.scrollTo(0, 0);
}

function navigate(next) {
  if (next === page) return;
  history.pushState(null, '', '#' + next);
  showPage(next);
}

function confirmAction(title, text, action) {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-ok').textContent = action;
  $('confirm-dialog').showModal();
  return new Promise(resolve => {
    $('confirm-ok').onclick = () => { $('confirm-dialog').close(); resolve(true); };
    $('confirm-cancel').onclick = () => { $('confirm-dialog').close(); resolve(false); };
    $('confirm-dialog').oncancel = () => resolve(false);
  });
}

// 只管理系统属性，不写入模块规则，也不在模块加载时重放。
const isolationOptions = [
  {input: $('app-data'), name: 'App Data', property: 'persist.zygote.app_data_isolation', fallback: true},
  {input: $('vold-data'), name: 'Vold App Data', property: 'persist.sys.vold_app_data_isolation_enabled', fallback: false}
];
let isolationBusy = false;

function isolationValue(raw) {
  if (raw === 'unset') return null;
  if (['1', 'true', 'y', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'n', 'no', 'off'].includes(raw)) return false;
  throw new Error('无法识别系统数据隔离属性，请检查系统配置。');
}

async function readIsolation() {
  const commands = ['getprop ro.build.version.sdk', ...isolationOptions.map(o => 'getprop ' + o.property + ' unset')];
  const result = await exec(commands.join(' && '));
  if (result.errno !== 0) throw new Error(result.stderr || result.error || '读取系统数据隔离设置失败。');
  const [sdk, ...values] = result.stdout.trim().split(/\r?\n/);
  if (!/^\d+$/.test(sdk) || values.length !== isolationOptions.length) {
    throw new Error('系统版本或数据隔离属性读取不完整。');
  }
  if (Number(sdk) < 30) return null;
  return values.map(isolationValue);
}

async function syncIsolation(change) {
  if (isolationBusy) return;
  isolationBusy = true;
  const note = $('isolation-note');
  const options = $('isolation-options');
  const enabled = change?.input.checked;
  for (const {input} of isolationOptions) input.disabled = true;
  showError('isolation-error');
  let writeError = '';
  try {
    if (change) {
      change.input.checked = !enabled; // 确认并回读前保留原状态。
      const action = enabled ? '开启' : '关闭';
      const warning = !enabled ? '关闭可能降低应用之间的数据隔离程度。' :
        change.input.id === 'vold-data' ? '部分系统可能不支持此功能，开启后可能出现存储访问异常或系统不稳定。' : '';
      if (!await confirmAction(action + ' ' + change.name + ' 隔离？',
        warning + '这会修改全设备的持久设置，重启后应用。停用或卸载模块不会还原。', action)) return;
      try {
        const result = await exec('setprop ' + change.property + (enabled ? ' 1' : ' 0'));
        if (result.errno !== 0) writeError = result.stderr || result.error || '写入失败，请检查 root 权限。';
      } catch (error) { writeError = error.message; }
    }

    // 即使写命令超时或报错，也以重新读取的值显示；不自动重试写入。
    const values = await readIsolation();
    options.hidden = !values;
    if (!values) {
      note.textContent = '系统数据隔离需要 Android 11 或更高版本。';
      return;
    }
    isolationOptions.forEach(({input, fallback}, index) => {
      input.checked = values[index] ?? fallback;
      $(input.id + '-state').textContent = (values[index] === null ? '未设置，默认' : '已配置为') +
        (input.checked ? '开启' : '关闭');
    });
    note.textContent = '仅显示系统配置，不代表当前挂载状态。修改需要 root 权限和重启设备，停用模块不会还原。';
    if (change) {
      if (writeError) showError('isolation-error', writeError);
      else if (values[isolationOptions.indexOf(change)] !== enabled) {
        showError('isolation-error', '属性回读与预期不符，已显示实际配置。');
      } else notify(change.name + ' 隔离设置已保存，请重启设备。');
    }
  } catch (error) {
    options.hidden = true;
    note.textContent = '无法确认当前配置，请重新进入设置页读取。';
    showError('isolation-error', [writeError, error.message].filter(Boolean).join(' '));
  } finally {
    for (const {input} of isolationOptions) input.disabled = options.hidden;
    isolationBusy = false;
  }
}

for (const option of isolationOptions) option.input.onchange = () => syncIsolation(option);

async function startRule(caller) {
  if (!loaded) return;
  if (draft?.dirty && !await confirmAction('放弃未保存的修改？', '当前应用设置尚未保存。', '放弃')) return;
  const original = caller === undefined ? undefined : config[rulesKey()][caller];
  draft = {caller: caller ?? '', originalCaller: caller, original,
    ...(original === undefined ? {hide: [], all: false, aggressiveFilter: false} : ruleFields(original)), dirty: false};
  showError('rule-error');
  navigate('rule');
  if (!draft.caller) openPicker('caller');
}

function renderDraft() {
  $('rule-app').innerHTML = draft.caller ? appContent(draft.caller) + '</span>' :
    '<span class="app-icon">' + icon('apps') + '</span><span class="row-text">选择调用应用</span>';
  $('caller-summary').textContent = draft.caller || '请选择一个应用';
  $('rule-all').checked = draft.all;
  $('rule-aggressive').checked = draft.aggressiveFilter;
  $('hidden-summary').textContent = draft.hide.length + ' 个应用' + (draft.all ? ' · 仍可指定强制隐藏名单' : '');
  $('hidden-preview').textContent = draft.hide.map(name => appDetails(name).label === name ?
    name : appDetails(name).label + ' · ' + name).join('\n');
  $('hidden-preview').hidden = !draft.hide.length;
  $('delete-rule').hidden = draft.originalCaller === undefined;
}

async function saveRule() {
  try {
    if (jsonDirty) throw new Error('请先应用或撤销高级 JSON 的修改。');
    const caller = draft.caller.trim();
    if (caller !== '*' && !isPackage(caller)) throw new Error('请选择调用应用或填写有效包名。');
    const key = rulesKey(), rules = {...config[key]};
    if (caller !== draft.originalCaller && Object.hasOwn(rules, caller)) {
      throw new Error('该应用已有规则，请返回应用管理编辑。');
    }
    if (draft.originalCaller !== undefined && caller !== draft.originalCaller) delete rules[draft.originalCaller];
    // 用定义属性的方式保留所有有效包名，包括 __proto__。
    Object.defineProperty(rules, caller, {value: serializeRule(draft), enumerable: true, configurable: true, writable: true});
    await persist({...config, [key]: rules});
    draft = null;
    navigate('apps');
  } catch (error) { showError('rule-error', error.message); }
}

function openPicker(kind, returnPage = page) {
  if (!loaded) return;
  picker = {
    kind, returnPage,
    title: kind === 'caller' ? '选择调用应用' : kind === 'hide' ? '选择隐藏应用' : '例外应用',
    selected: new Set(kind === 'caller' ? [draft.caller].filter(Boolean) :
      kind === 'hide' ? draft.hide : config.exempt || [])
  };
  $('app-search').value = '';
  $('show-system').checked = false;
  showError('picker-error');
  navigate('picker');
}

function renderPicker() {
  const search = $('app-search').value.trim().toLocaleLowerCase();
  const available = new Set(apps.map(app => app.package));
  for (const name of picker.selected) available.add(name);
  if (picker.kind === 'caller') available.add('*');
  const filtered = [...available].filter(name =>
    (name === '*' || $('show-system').checked || !appIndex.get(name)?.system || picker.selected.has(name)) &&
    matches(name, search)).sort((a, b) => {
      if (a === '*' || b === '*') return a === b ? 0 : a === '*' ? -1 : 1;
      return Number(picker.selected.has(b)) - Number(picker.selected.has(a)) ||
        appDetails(a).label.localeCompare(appDetails(b).label, 'zh-CN');
    });
  $('selection-count').textContent = '已选择 ' + picker.selected.size + ' 个应用';
  $('picker-list').innerHTML = filtered.length ? filtered.map(name =>
    '<label class="app-row">' + appContent(name) + '</span><input type="' +
    (picker.kind === 'caller' ? 'radio' : 'checkbox') + '" name="picked-app" data-package="' +
    esc(name) + '" aria-label="' + esc('选择 ' + appDetails(name).label) + '" ' +
    (picker.selected.has(name) ? 'checked' : '') + '></label>').join('') :
    emptyState('未找到应用', appLoadError || '可使用下方的手动输入包名。');
  if (appLoadError) showError('picker-error', appLoadError + ' 已有包名仍可手动编辑。');
}

async function acceptPicker() {
  try {
    if (picker.kind === 'caller') {
      if (picker.selected.size !== 1) throw new Error('请选择一个调用应用。');
      draft.caller = [...picker.selected][0];
      draft.dirty = true;
    } else if (picker.kind === 'hide') {
      draft.hide = [...picker.selected];
      draft.dirty = true;
    } else {
      if (jsonDirty) throw new Error('请先应用或撤销高级 JSON 的修改。');
      await persist({...config, exempt: [...picker.selected]});
    }
    const target = picker.returnPage;
    picker = null;
    navigate(target);
  } catch (error) { showError('picker-error', error.message); }
}

function openManualPackages() {
  $('package-dialog-title').textContent = picker.kind === 'caller' ? '调用应用包名' : '编辑应用包名';
  $('package-dialog-help').textContent = picker.kind === 'caller' ?
    '填写一个包名，或用 * 匹配所有普通应用。' : '一行一个包名，或用逗号分隔。删除包名可移出名单。';
  $('package-input').value = [...picker.selected].join('\n');
  showError('package-error');
  $('package-dialog').showModal();
  $('package-input').focus();
}

function loadStatus() {
  if (statusInFlight) return statusInFlight;
  statusInFlight = refreshStatus().finally(() => { statusInFlight = null; });
  return statusInFlight;
}

async function refreshStatus() {
  try {
    const result = await exec(
      "if [ -f '" + DIR + "/disable' ]; then echo disabled; fi; " +
      "if [ -f /data/adb/aidebug/attach.conf ]; then " +
      "awk '$2 == \"system_server\" && $5 == \"hide-my-app-list\" {print \"bound\"; exit}' " +
      "/data/adb/aidebug/attach.conf || exit $?; fi; " +
      "echo '@@LOG@@'; if [ -f /data/adb/aidebug/service.log ]; then " +
      "grep -F 'hide-my-app-list' /data/adb/aidebug/service.log | tail -n 80; fi");
    if (result.errno !== 0) throw new Error(result.stderr || '运行状态读取失败。');
    const [state, logs = ''] = (result.stdout || '').split('@@LOG@@');
    const states = new Set(state.trim().split(/\s+/));

    // 单独执行状态请求，保留 adctl 的退出码和错误，不让后续日志命令掩盖失败。
    const response = await exec("/data/adb/aidebug/bin/adctl request '{\"id\":1,\"method\":\"status\"}'");
    let service = null;
    if (!(response.errno !== 0 && /^SERVICE_NOT_RUNNING:/m.test(response.stderr || ''))) {
      let reply;
      try { reply = JSON.parse(response.stdout || ''); }
      catch (error) {
        throw new Error(response.stderr?.trim() || response.error ||
          (response.errno === 0 ? '服务状态返回了空响应或无效 JSON。' :
            '运行状态查询失败（退出码 ' + response.errno + '）。'));
      }
      if (response.errno !== 0 || reply?.error) {
        throw new Error(reply?.error?.message || response.stderr?.trim() || '运行状态查询失败。');
      }
      if (reply?.result?.service !== 'aidebug') {
        throw new Error('服务状态响应缺少有效的 aidebug 运行信息。');
      }
      service = reply.result;
    }
    const running = service?.service === 'aidebug';
    const bound = states.has('bound'), disabled = states.has('disabled');
    const processes = (service?.loaded || []).filter(item =>
      item.id === 'hide-my-app-list' && item.process === 'system_server');
    const failure = (service?.failed || []).find(item =>
      item.id === 'hide-my-app-list' && item.process === 'system_server');
    const active = running && bound && !disabled && processes.length > 0 && !failure;
    $('state').textContent = disabled ? '模块已停用' : !bound ? '模块未激活' :
      !running ? '服务未运行' : failure ? '模块加载失败' : active ? '模块已加载' : '等待模块加载';
    $('service-state').textContent = !bound ? '请在管理器中选择 system_server 作用域' :
      !running ? '服务已停止' : failure ? failure.error :
      active ? 'system_server 已加载 · PID ' + processes.map(item => item.pid).join(', ') :
      '服务运行中，等待 system_server 加载结果';
    $('status-card').classList.toggle('inactive', !active);
    $('status-icon').innerHTML = '<use href="#i-' + (active ? 'shield' : 'warning') + '"/>';
    $('log-state').textContent = running ? '服务运行中' : '服务已停止';
    $('logs').textContent = (failure ? failure.error + '\n' : '') +
      (logs.trim() || '暂无模块运行记录。');
  } catch (error) {
    const connected = !!(window.Aidebug?.exec || window.ksu?.exec);
    $('state').textContent = connected ? '状态读取失败' : '设备接口未连接';
    $('service-state').textContent = connected ? error.message : '请通过 aidebug 管理器打开';
    $('status-card').classList.add('inactive');
    $('status-icon').innerHTML = '<use href="#i-warning"/>';
    $('log-state').textContent = '运行状态未知';
    $('logs').textContent = error.message;
  }
}

async function load() {
  renderOverview();
  try {
    const result = await exec("cat '" + DIR + "/config.json'");
    if (result.errno !== 0) throw new Error(result.stderr || '配置读取失败。');
    config = JSON.parse(result.stdout);
    validate(config);
    loaded = true;
    renderOverview();
    const metadata = window.Aidebug?.moduleInfo ? await window.Aidebug.moduleInfo() : null;
    if (metadata?.version) $('version').textContent = metadata.version + ' · ' + (metadata.author || 'aidebug');
  } catch (error) { showError('load-error', error.message); }
  await loadStatus();
  try {
    if (!window.Aidebug?.apps) throw new Error('当前管理器未提供应用列表。');
    const result = await window.Aidebug.apps();
    if (!Array.isArray(result)) throw new Error(result?.error || '设备应用列表读取失败。');
    apps = result.filter(app => isPackage(app.package) && typeof app.label === 'string');
    appIndex = new Map(apps.map(app => [app.package, app]));
    renderRules();
    if (page === 'picker') renderPicker();
    if (page === 'rule') renderDraft();
  } catch (error) {
    appLoadError = error.message;
    if (page === 'picker') renderPicker();
  }
}

document.querySelectorAll('[data-route]').forEach(button => {
  button.onclick = () => navigate(button.dataset.route);
});
$('status-card').onclick = () => navigate('logs');
$('home-exempt').onclick = () => openPicker('exempt');
$('settings-exempt').onclick = () => openPicker('exempt');
$('add-rule').onclick = () => startRule();
$('rule-list').onclick = event => {
  const button = event.target.closest('[data-caller]');
  if (button) void startRule(button.dataset.caller);
};
$('rule-search').oninput = renderRules;
$('choose-caller').onclick = () => openPicker('caller');
$('choose-hidden').onclick = () => openPicker('hide');
$('rule-all').onchange = () => { draft.all = $('rule-all').checked; draft.dirty = true; renderDraft(); };
$('rule-aggressive').onchange = () => {
  draft.aggressiveFilter = $('rule-aggressive').checked;
  draft.dirty = true;
  renderDraft();
};
$('top-action').onclick = () => page === 'rule' ? saveRule() : acceptPicker();
$('app-search').oninput = renderPicker;
$('show-system').onchange = renderPicker;
$('picker-list').onchange = event => {
  const name = event.target.dataset.package;
  if (!name) return;
  if (picker.kind === 'caller') picker.selected.clear();
  if (event.target.checked) picker.selected.add(name);
  else picker.selected.delete(name);
  $('selection-count').textContent = '已选择 ' + picker.selected.size + ' 个应用';
};
$('manual-package').onclick = openManualPackages;
$('package-cancel').onclick = () => $('package-dialog').close();
$('package-form').onsubmit = event => {
  event.preventDefault();
  const names = packageList($('package-input').value);
  if (picker.kind === 'caller' ? names.length !== 1 || (names[0] !== '*' && !isPackage(names[0])) :
    names.some(name => !isPackage(name))) {
    showError('package-error', picker.kind === 'caller' ? '请填写一个有效包名，或 *。' : '名单中含无效包名。');
    return;
  }
  picker.selected = new Set(names);
  $('package-dialog').close();
  renderPicker();
};
$('delete-rule').onclick = async () => {
  if (!await confirmAction('删除应用规则？', '删除后，此应用将不再使用当前隐藏设置。', '删除')) return;
  try {
    if (jsonDirty) throw new Error('请先应用或撤销高级 JSON 的修改。');
    const key = rulesKey(), rules = {...config[key]};
    delete rules[draft.originalCaller];
    await persist({...config, [key]: rules});
    draft = null;
    navigate('apps');
  } catch (error) { showError('rule-error', error.message); }
};
$('verbose').onchange = async () => {
  showError('settings-error');
  try {
    if (jsonDirty) throw new Error('请先应用或撤销高级 JSON 的修改。');
    await persist({...config, verbose: $('verbose').checked});
  } catch (error) {
    $('verbose').checked = !!config.verbose;
    showError('settings-error', error.message);
  }
};
$('json').oninput = () => { jsonDirty = true; renderOverview(); };
$('apply').onclick = async () => {
  showError('json-error');
  try {
    const next = JSON.parse($('json').value);
    await persist(next);
    jsonDirty = false;
    draft = null;
    renderOverview();
    navigate('settings');
  } catch (error) { showError('json-error', error.message); }
};
$('back').onclick = async () => {
  if (page === 'picker') {
    const target = picker.returnPage;
    picker = null;
    navigate(target);
  } else if (page === 'rule') {
    if (draft.dirty && !await confirmAction('放弃未保存的修改？', '当前应用设置尚未保存。', '放弃')) return;
    draft = null;
    navigate('apps');
  } else if (page === 'advanced') {
    if (jsonDirty && !await confirmAction('放弃 JSON 修改？', '当前 JSON 尚未应用和保存。', '放弃')) return;
    jsonDirty = false;
    renderOverview();
    navigate('settings');
  } else navigate('home');
};
$('refresh').onclick = () => { void loadStatus(); };
window.addEventListener('popstate', () => showPage(location.hash.slice(1)));
window.addEventListener('scroll', () => {
  $('topbar').classList.toggle('collapsed', window.scrollY > 80);
}, {passive: true});
window.addEventListener('beforeunload', event => {
  if (draft?.dirty || jsonDirty) { event.preventDefault(); event.returnValue = ''; }
});
showPage(location.hash.slice(1));
void load();
setInterval(() => { if (!document.hidden) void loadStatus(); }, 5000);
