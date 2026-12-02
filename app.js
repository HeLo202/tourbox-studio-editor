import {ACTIONS,ROTARIES,KEYS,defaults,validate,consoleOwned,label,patchPackage} from './web-profile.js';
import {boardMarkup} from './board-view.js';
import {StudioDevice} from './device.js';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STORE='tourbox-studio-profiles-v2',EFFECTS=['关闭','常亮','呼吸','彩虹','追逐'];
let profiles,current=0,selected=2,tab='keys',device=null,busy=false,testing=false,timer,lastStatus,seen=new Set(),logs=[],previousCounts=Array(20).fill(0),testToken=0,toastTimer,readConfig;
try{const saved=JSON.parse(localStorage.getItem(STORE)||localStorage.getItem('tourbox-studio-profiles-v1')||'null');profiles=Array.isArray(saved)&&saved.length?saved.map(validate):[defaults()];}catch{profiles=[defaults()];notice('无法读取旧预设，已打开空白预设；旧存储没有被删除。',true);}
const profile=()=>profiles[current];
function notice(text,error=false){$('#message').textContent=text;$('#message').classList.toggle('error',error);}
function toast(text){$('#toast').textContent=text;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4000);}
function save(){try{profiles[current]=validate(profile());localStorage.setItem(STORE,JSON.stringify(profiles));$('#save-state').textContent='已保存到浏览器 · 待应用';}catch(e){$('#save-state').textContent='未保存';notice(e.message,true);}}
function renderList(){$('#profile-list').innerHTML=profiles.map((p,i)=>`<button class="profile ${i===current?'active':''}" data-profile="${i}"><span class="profile-icon">${String(i+1).padStart(2,'0')}</span>${esc(p.name)}</button>`).join('');}
function refresh(){const p=profile();renderList();$('#profile-name').value=p.name;$('#mode').value=p.mode;$('#mode-description').textContent=p.mode?'30 个动作均由本页配置，直接作为 USB 键盘输出。':'原版按键和旋转由官方 Console 配置；新增键与摇杆使用网页配置。';renderRGB();select(selected);controls();}
function controls(){const modern=!!device?.modern;$('#connect').disabled=busy||!!device;$('#disconnect').hidden=!device;$('#disconnect').disabled=busy;$('#read-device').disabled=!device||busy||testing;$('#apply').disabled=!modern||busy||testing;$('#apply-rgb').disabled=!modern||busy||testing;$('#toggle-test').disabled=!modern||busy;$('#download').disabled=busy;$('#toggle-test').textContent=testing?'结束测试':'开始测试';$('#test-state').textContent=testing?'实体输入测试 · 正在监听':'实体输入测试 · 未开始';$('#device-status').classList.toggle('connected',!!device);$('#device-status').textContent=device?`已连接${device.serial?' · '+device.serial.slice(-6):''}`:'未连接设备';}
function select(slot){selected=slot;const a=ACTIONS[slot];$$('[data-physical]').forEach(el=>{const chosen=el.dataset.physical===a.ref;el.classList.toggle('selected',chosen);el.setAttribute('aria-pressed',String(chosen));});$$('[data-slot]').forEach(el=>{el.classList.toggle('selected',Number(el.dataset.slot)===slot);el.setAttribute('aria-pressed',String(Number(el.dataset.slot)===slot));});renderInspector();}
function renderInspector(){
  const p=profile(),a=ACTIONS[selected],key=p.actions[selected];
  if(tab==='rgb'){$('#inspector').innerHTML=`<div class="section-head"><span class="eyebrow">LIGHTING NOTES</span><h2>让灯光跟随你。</h2><p>WS2812 · 最多 15 颗 · 全局灯效</p></div><h3>即时应用</h3><p>左侧预览会随设置变化。点击“应用灯效到设备”，收到设备回读确认后才算应用完成。</p><h3>保存到设备</h3><p>下载含预设的固件并刷入后，灯效在断电后继续保留。</p><p class="hint">首次测试建议选择常亮、低亮度。若颜色交换，可调整 GRB / RGB 顺序；若完全不亮，需要检查实际灯珠供电和数据线。</p>`;return;}
  const head=`<div class="section-head"><span class="eyebrow">${tab==='test'?'LIVE INPUT':'CONTROL SETTINGS'}</span><h2>${esc(a.name)}</h2><p>${esc(a.detail)}</p><span class="ref-tag">${esc(a.ref)}</span></div>`;
  if(tab==='test'){$('#inspector').innerHTML=head+`<h3>来自设备的真实输入</h3><p class="steps-note">1. 连接设备并开始测试。<br>2. 依次按下、松开实体按键。<br>3. 转动三个旋钮并移动摇杆。</p><p class="hint">深绿表示正在按下，浅绿表示本轮已触发。数字是设备去抖后的按压次数。点击网页图案仅选择控件，不会记为触发。</p><h3>最近输入</h3><div id="capture-log" class="capture-log"></div>`;renderLogs();return;}
  const owned=!p.mode&&consoleOwned(selected),related=ACTIONS.filter(x=>x.ref===a.ref);
  let html=head+`<div class="subactions">${related.map(x=>`<button data-action="${x.slot}" class="${x.slot===selected?'active':''}">${esc(x.slot<20?'按压':x.name.replace(/^(Knob|Dial|Scroll|摇杆)\s*/,''))}</button>`).join('')}</div>`;
  if(owned)html+=`<p class="hint">当前由官方 TourBox Console 配置。切换到“网页改键模式”后，此处快捷键会生效；两种模式各自保留设置。</p>`;
  html+=`<h3>键盘快捷键</h3><p>${selected>=20&&selected<26?'每个旋转步发送一次按下和松开。':'按住时发送，松开时释放。'}</p><label class="field-label" for="key-select">普通按键</label><select id="key-select" class="select">${KEYS.map(([v,n])=>`<option value="${v}" ${v===key.key?'selected':''}>${esc(n)}</option>`).join('')}</select><span class="field-label">修饰键</span><div class="mods">${['Ctrl','Shift','Alt','Win / Cmd'].map((n,i)=>`<label class="mod"><input type="checkbox" data-mod="${1<<i}" ${key.mod&(1<<i)?'checked':''}>${n}</label>`).join('')}</div><details><summary class="field-label">右侧修饰键</summary><div class="mods">${['右 Ctrl','右 Shift','右 Alt','右 Win'].map((n,i)=>`<label class="mod"><input type="checkbox" data-mod="${16<<i}" ${key.mod&(16<<i)?'checked':''}>${n}</label>`).join('')}</div></details><div class="shortcut-preview"><small>${owned?'网页模式备用动作':'当前预设动作'}</small><strong id="shortcut-label">${esc(label(key))}</strong></div><button id="clear-key" class="text-button fullwidth">清除此动作</button>`;
  const encoder=ROTARIES.indexOf(a.ref);
  if(encoder>=0)html+=`<h3>网页模式旋转设置</h3><label class="field-label">每步相位数<select id="encoder-steps" data-encoder="${encoder}" class="select">${[1,2,4].map(n=>`<option value="${n}" ${p.encoders[encoder].steps===n?'selected':''}>${n}</option>`).join('')}</select></label><label class="mod"><input id="encoder-reverse" data-encoder="${encoder}" type="checkbox" ${p.encoders[encoder].reverse?'checked':''}>反向旋转</label>`;
  if(a.ref==='main.VR1')html+=`<h3>摇杆校准</h3><p>先在按键测试中保持摇杆居中，再读取中心。轴方向以实物为准。</p><div class="cal-grid">${[['centerX','X 中心',300,3795],['centerY','Y 中心',300,3795],['threshold','触发阈值',200,1800],['hysteresis','迟滞',0,900]].map(([k,n,min,max])=>`<label class="field-label">${n}<input type="number" class="number" data-cal="${k}" min="${min}" max="${max}" value="${p.calibration[k]}"></label>`).join('')}</div><button id="read-center" class="text-button fullwidth">使用最近测试读数作为中心</button>`;
  $('#inspector').innerHTML=html;
}
async function operation(fn){if(busy)return;busy=true;controls();try{await fn();}catch(e){notice(e.message||String(e),true);}finally{busy=false;controls();}}
function switchTab(next){if(next!==tab&&testing)void stopTest().catch(e=>notice(e.message,true));tab=next;const texts={keys:['MAKE IT YOURS','每个按键，都合你意。','选择板上的控件，给它一个顺手的快捷键。','01'],test:['EVERY INPUT COUNTS','按一下，看得见。','实时查看实体输入，逐个确认你的设备。','02'],rgb:['A LITTLE BRIGHTER','你的桌面，你的颜色。','选择一种灯效，让设备有自己的节奏。','03']}[tab];['section-kicker','section-title','section-description','section-number'].forEach((id,i)=>$('#'+id).textContent=texts[i]);$$('[data-tab]').forEach(el=>{el.classList.toggle('active',el.dataset.tab===tab);if(el.dataset.tab===tab)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');});['keys','test','rgb'].forEach(id=>$('#'+id+'-panel').hidden=id!==tab);$('#board-card').hidden=tab==='rgb';$('#board-card').classList.toggle('test-view',tab==='test');$('#input-counts').hidden=$('#encoder-state').hidden=$('#keyboard-test').hidden=tab!=='test';$('#apply-strip').hidden=tab==='test';$('#legend-text').textContent=tab==='test'?'实体触发':'当前选择';renderInspector();}
function renderRGB(){const r=profile().rgb,hex='#'+[r.r,r.g,r.b].map(v=>v.toString(16).padStart(2,'0')).join('');$('#rgb-color').value=hex;$('#color-value').textContent=hex.toUpperCase();$('#brightness').value=r.brightness;$('#speed').value=r.speed;$('#led-count').value=r.count;$('#led-order').value=r.order;$('#brightness-value').textContent=`${r.brightness} / 255 · ${(r.brightness/255*100).toFixed(1)}%`;$('#speed-value').textContent=r.speed+' / 10';$('#effect-name').textContent=r.effect?EFFECTS[r.effect]:'灯光关闭';$('#effects').innerHTML=EFFECTS.map((n,i)=>`<button data-effect="${i}" class="${r.effect===i?'active':''}" aria-pressed="${r.effect===i}">${n}</button>`).join('');$('#rgb-color').disabled=r.effect===3;}
function animate(now){if(tab==='rgb'){const r=profile().rgb,phase=(now*r.speed/20)%256;$$('.preview-led').forEach((el,i)=>{let amount=r.brightness/32;if(!r.effect||i>=r.count)amount=0;if(r.effect===2)amount*=phase<128?phase/128:(255-phase)/128;if(r.effect===4&&i!==Math.floor(now/(60*(11-r.speed)))%r.count)amount=0;const color=r.effect===3?`hsl(${(phase+i*256/r.count)*360/256} 85% 65%)`:`rgb(${r.r} ${r.g} ${r.b})`;el.style.background=amount?color:'#45563e';el.style.opacity=amount?.3+amount*.7:.4;el.style.boxShadow=amount?`0 0 ${8+amount*15}px ${color}`:'none';});}requestAnimationFrame(animate);}
function renderLogs(){const el=$('#capture-log');if(el)el.innerHTML=logs.length?logs.map(x=>`<div><small>${esc(x.time)}</small>${esc(x.text)}</div>`).join(''):'<p>尚未收到实体输入</p>';}
function log(text){logs.unshift({time:new Date().toLocaleTimeString('zh-CN',{hour12:false}),text});logs=logs.slice(0,8);renderLogs();}
function showStatus(s){lastStatus=s;$('#firmware-version').textContent='固件 '+s.version;$('#scan-state').textContent=s.nfc?'NFC 引脚未释放':s.faults?'故障 '+s.faults:s.active===15?'全部输入已启用':'尚未启用';$('#adc-state').textContent=s.adcValid?`X ${s.adc[0]} / Y ${s.adc[1]}`:'暂无采样';if(!testing)return;
  s.counts.forEach((n,i)=>{if(n){seen.add(i);}if(n!==previousCounts[i])log(`${ACTIONS[i].ref} 按压 × ${n}`);});previousCounts=s.counts.slice();$('#tested-keys').textContent=`${seen.size} / 20`;$('#input-counts').innerHTML=s.counts.map((n,i)=>`<div class="count-item ${seen.has(i)?'seen':''}">${esc(ACTIONS[i].ref.replace('main.','主 ').replace('sub.','副 '))}<strong>${n}</strong></div>`).join('');
  $$('[data-physical]').forEach(el=>{const a=ACTIONS.find(a=>a.slot<20&&a.ref===el.dataset.physical);el.classList.toggle('pressed',!!a&&!!(s.stable&(1<<a.slot)));el.classList.toggle('tested',!!a&&seen.has(a.slot));});
  $('#encoder-state').innerHTML=s.encoders.map((n,i)=>`<span>${esc(ROTARIES[i])} · 相位 ${n} · 异常 ${s.invalid[i]}</span>`).join('');const c=(readConfig||profile()).calibration;const axis=[s.adc[1]<c.centerY-c.threshold,s.adc[1]>c.centerY+c.threshold,s.adc[0]<c.centerX-c.threshold,s.adc[0]>c.centerX+c.threshold];$$('#directions button').forEach((el,i)=>el.classList.toggle('pressed',s.adcValid&&axis[i]));
}
async function poll(token){if(!testing||token!==testToken)return;try{const s=await device.status();if(token!==testToken)return;showStatus(s);if(!s.testing){await stopTest();notice('设备已退出测试；可重新开始。');return;}timer=setTimeout(()=>poll(token),80);}catch(e){testing=false;++testToken;clearTimeout(timer);controls();notice('测试已中断：'+e.message,true);clearPressed();}}
function clearPressed(){$$('.pressed').forEach(el=>el.classList.remove('pressed'));}
async function stopTest(){testing=false;++testToken;clearTimeout(timer);controls();clearPressed();if(device?.modern)await device.test(false);}
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function filename(){return profile().name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,40)||'preset';}
async function disconnect(){await stopTest().catch(()=>{});const old=device;device=null;await old?.close();$('#device-name').textContent='等待连接';$('#device-id').textContent='通过数据线连接你的设备';$('#firmware-version').textContent='完整功能需要固件 0.3.0';lastStatus=null;readConfig=null;controls();}
$('#pcb-board').innerHTML=boardMarkup(undefined,{all:true});$('#directions').innerHTML=['↑','↓','←','→'].map((x,i)=>`<button class="direction" data-slot="${26+i}" aria-label="${ACTIONS[26+i].name}" aria-pressed="false">${x}</button>`).join('');$('#led-ring').innerHTML=Array.from({length:15},(_,i)=>`<i class="preview-led" style="--i:${i}"></i>`).join('');
document.addEventListener('click',e=>{
  const control=e.target.closest('[data-physical]');if(control){select(ACTIONS.find(a=>a.ref===control.dataset.physical).slot);return;}
  const slot=e.target.closest('[data-slot],[data-action]');if(slot){select(Number(slot.dataset.slot??slot.dataset.action));return;}
  const button=e.target.closest('[data-tab]');if(button){switchTab(button.dataset.tab);return;}
  const item=e.target.closest('[data-profile]');if(item){current=Number(item.dataset.profile);refresh();return;}
  const effect=e.target.closest('[data-effect]');if(effect){profile().rgb.effect=Number(effect.dataset.effect);save();renderRGB();return;}
  if(e.target.id==='clear-key'){profile().actions[selected]={mod:0,key:0};save();renderInspector();}
  if(e.target.id==='read-center'){if(!lastStatus?.adcValid){notice('请先开始实体按键测试，并在摇杆居中时结束测试。',true);return;}const p=structuredClone(profile());[p.calibration.centerX,p.calibration.centerY]=lastStatus.adc;try{profiles[current]=validate(p);save();renderInspector();}catch(err){notice(err.message,true);}}
});
document.addEventListener('keydown',e=>{const el=e.target.closest('[data-physical]');if(el&&['Enter',' '].includes(e.key)){e.preventDefault();select(ACTIONS.find(a=>a.ref===el.dataset.physical).slot);}});
document.addEventListener('change',e=>{
  const el=e.target,p=structuredClone(profile());let changed=true;
  if(el.id==='key-select')p.actions[selected].key=Number(el.value);
  else if(el.dataset.mod){const bit=Number(el.dataset.mod);p.actions[selected].mod=el.checked?p.actions[selected].mod|bit:p.actions[selected].mod&~bit;}
  else if(el.dataset.cal)p.calibration[el.dataset.cal]=Number(el.value);
  else if(el.id==='encoder-steps')p.encoders[Number(el.dataset.encoder)].steps=Number(el.value);
  else if(el.id==='encoder-reverse')p.encoders[Number(el.dataset.encoder)].reverse=el.checked;
  else if(el.id==='mode')p.mode=Number(el.value);
  else if(el.id==='profile-name')p.name=el.value;
  else if(el.id==='led-count')p.rgb.count=Number(el.value);
  else if(el.id==='led-order')p.rgb.order=Number(el.value);
  else changed=false;
  if(changed)try{profiles[current]=validate(p);save();refresh();}catch(err){notice(err.message,true);refresh();}
});
['rgb-color','brightness','speed'].forEach(id=>$('#'+id).addEventListener('input',e=>{const r=profile().rgb;if(id==='rgb-color')[r.r,r.g,r.b]=[1,3,5].map(i=>parseInt(e.target.value.slice(i,i+2),16));else r[id==='brightness'?'brightness':'speed']=Number(e.target.value);save();renderRGB();}));
$('#connect').onclick=()=>operation(async()=>{
  if(!window.isSecureContext||!navigator.hid)throw Error('请使用桌面 Chrome 或 Edge，通过 HTTPS 或 localhost 打开页面。');
  const choices=await navigator.hid.requestDevice({filters:[{vendorId:0xc251,productId:0x2005,usagePage:0xff60,usage:0x61}]});
  if(!choices.length)return;if(choices.length!==1)throw Error('请一次只选择一台设备。');
  const candidate=new StudioDevice(choices[0]);const p=await candidate.open();
  try{if(candidate.modern)await candidate.identity();}catch(e){await candidate.close();throw e;}
  device=candidate;readConfig=p;$('#device-name').textContent=choices[0].productName||'TourBox Studio';$('#device-id').textContent=candidate.serial||'旧版固件：无法读取硬件编号';
  if(candidate.modern){showStatus(await device.status());notice(`已连接设备 ${candidate.serial}。当前配置已读取；点击“读取设备配置为新预设”可载入编辑。`);}
  else{$('#firmware-version').textContent='需要升级至 0.3.0';notice('已连接旧版固件。请先通过项目 USB 更新脚本升级到 0.3.0，再使用完整改键、测试和 RGB。',true);}
});
$('#disconnect').onclick=()=>operation(async()=>{await disconnect();notice('已断开连接。');});
$('#read-device').onclick=()=>operation(async()=>{readConfig=await device.read();profiles.push({...readConfig,name:'设备预设 '+(profiles.length+1)});current=profiles.length-1;save();refresh();notice('已读取设备当前内存配置为新预设。');});
$('#apply').onclick=()=>operation(async()=>{readConfig=await device.apply(profile());showStatus(await device.status());$('#save-state').textContent='设备已回读确认 · 内存配置';notice(`完整预设已应用至 ${device.serial} 并回读核对；断电保存请刷入预设固件。`);});
$('#apply-rgb').onclick=()=>operation(async()=>{readConfig=await device.applyRGB(structuredClone(profile().rgb));const s=await device.status();showStatus(s);if(s.rgbFault)throw Error('设备灯光驱动报告故障，请检查连接后重启。');notice(`设备 ${device.serial} 已确认灯光设置；请观察实际灯珠效果。`);});
$('#toggle-test').onclick=()=>operation(async()=>{if(testing){await stopTest();notice('实体测试已结束，正常输出已恢复。');return;}readConfig=await device.read();await device.test(true);seen.clear();logs=[];previousCounts=Array(20).fill(0);testing=true;const token=++testToken;$$('.tested').forEach(el=>el.classList.remove('tested'));renderInspector();notice('正在监听实体输入，快捷键输出已暂停。请按设备上的按键。');void poll(token);});
$('#new-profile').onclick=()=>{profiles.push(defaults('新预设 '+(profiles.length+1)));current=profiles.length-1;save();refresh();};
$('#import-button').onclick=()=>$('#import-file').click();$('#import-file').onchange=()=>operation(async()=>{const file=$('#import-file').files[0];if(!file)return;try{if(file.size>100000)throw Error('预设文件过大');const p=validate(JSON.parse(await file.text()));profiles.push(p);current=profiles.length-1;save();refresh();toast('已导入预设');}finally{$('#import-file').value='';}});
$('#export-button').onclick=()=>download(filename()+'.json',JSON.stringify(validate(profile()),null,2),'application/json');
$('#download').onclick=()=>operation(async()=>{const base='./assets/tourbox-studio-v0-3-0-app-26000',responses=await Promise.all([fetch(base+'.uf2',{cache:'no-store'}),fetch(base+'.update.json',{cache:'no-store'})]);if(responses.some(r=>!r.ok))throw Error('无法下载固件模板，请检查网络后重试');const result=await patchPackage(new Uint8Array(await responses[0].arrayBuffer()),await responses[1].json(),profile()),name='tourbox-studio-'+filename();download(name+'.uf2',result.uf2,'application/octet-stream');let button=$('#download-manifest');if(!button){button=document.createElement('button');button.id='download-manifest';button.className='button outline';$('#download').after(button);}button.textContent='下载校验清单';button.onclick=()=>download(name+'.update.json',JSON.stringify(result.manifest,null,2),'application/json');notice('固件已生成。请再点击“下载校验清单”，将两个文件放在一起，用更新脚本加 --use-packaged-profile 刷入。');});
['keydown','keyup'].forEach(type=>$('#keyboard-pad').addEventListener(type,e=>{if(e.key==='Tab'&&!e.ctrlKey&&!e.altKey&&!e.metaKey)return;e.preventDefault();if(!e.isTrusted)return;const parts=[e.ctrlKey?'Ctrl':'',e.shiftKey?'Shift':'',e.altKey?'Alt':'',e.metaKey?'Win / Cmd':'',e.code].filter(Boolean);$('#keyboard-output').textContent=`${type==='keydown'?'按下':'松开'} · ${parts.join(' + ')}${e.repeat?' · 重复':''}`;}));
navigator.hid?.addEventListener('disconnect',e=>{if(device?.device===e.device){void disconnect();notice('USB 设备已断开，测试已停止。',true);}});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&testing)void stopTest().catch(()=>{});});
window.addEventListener('pagehide',()=>{testing=false;++testToken;clearTimeout(timer);void device?.close();});
refresh();requestAnimationFrame(animate);
if(!window.isSecureContext||!navigator.hid)notice('当前浏览器无法直连 USB。可先编辑和导出预设；连接设备请使用桌面 Chrome 或 Edge 的 HTTPS 页面。',true);
