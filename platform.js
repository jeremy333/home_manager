/* Home dashboard, GitHub version.
   Data stays on this phone (inside the installed app). Backups go to the person's own Google Drive
   automatically, or as a file they can send to Dropbox, Drive or anywhere with one tap.
   Google Calendar and Drive use each person's own Google account (optional). */
(function(){
if(window.claude&&window.claude.use)return;
const C=window.HOME_CONFIG||{},LS=localStorage;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const get=(k,d)=>{try{const v=LS.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set=(k,v)=>{try{LS.setItem(k,JSON.stringify(v))}catch(e){}};
if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});

/* Google sign-in tokens, one per service, requested only when the person taps something */
const SC={'Google Calendar':'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events','Drive':'https://www.googleapis.com/auth/drive.file'};
let tok=get('hh-tok',{});if(tok.Gmail){delete tok.Gmail;try{localStorage.setItem('hh-tok',JSON.stringify(tok))}catch(e){}}
const hasTok=s=>tok[s]&&tok[s].exp>Date.now()+60000;
function token(server){if(hasTok(server))return Promise.resolve(tok[server].v);
  if(!C.googleClientId)return Promise.reject({code:'server_not_connected',message:'Google sign-in is not set up for this app'});
  if(!(window.google&&google.accounts&&google.accounts.oauth2))return Promise.reject({code:'server_unavailable',message:'Google sign-in did not load. Check your connection.'});
  return new Promise((res,rej)=>{google.accounts.oauth2.initTokenClient({client_id:C.googleClientId,scope:SC[server],
    callback:r=>{if(r.error)return rej({code:'approval_required',message:r.error});tok[server]={v:r.access_token,exp:Date.now()+(+r.expires_in||3600)*1000};set('hh-tok',tok);res(r.access_token)},
    error_callback:e=>rej({code:'approval_required',message:(e&&e.type)||'closed'})}).requestAccessToken({prompt:''})})}
async function g(server,url,opt){const t=await token(server),o=Object.assign({},opt);o.headers=Object.assign({Authorization:'Bearer '+t},o.headers||{'Content-Type':'application/json'});
  const r=await fetch(url,o);if(r.status==401){delete tok[server];set('hh-tok',tok);throw{code:'approval_required',message:'Sign-in expired'}}
  if(!r.ok)throw{code:r.status==403?'blocked_by_policy':'upstream_error',message:'HTTP '+r.status};return r.status==204?{}:r.json()}
const CAL='https://www.googleapis.com/calendar/v3',TZ=Intl.DateTimeFormat().resolvedOptions().timeZone,iso=s=>new Date(s).toISOString();
const tools={'Google Calendar':{
  list_calendars:async()=>({calendars:((await g('Google Calendar',CAL+'/users/me/calendarList')).items||[]).map(c=>({id:c.id,summary:c.summaryOverride||c.summary,primary:!!c.primary}))}),
  list_events:async i=>{const q=new URLSearchParams({singleEvents:'true',orderBy:'startTime',maxResults:String(i.pageSize||100),timeMin:iso(i.startTime),timeMax:iso(i.endTime)});
    const r=await g('Google Calendar',CAL+'/calendars/'+encodeURIComponent(i.calendarId||'primary')+'/events?'+q);return{events:(r.items||[]).map(e=>({id:e.id,summary:e.summary,start:e.start,htmlLink:e.htmlLink}))}},
  create_event:async i=>{const b={summary:i.summary,description:i.description||''};
    if(i.allDay){b.start={date:i.startTime.slice(0,10)};b.end={date:i.endTime.slice(0,10)}}else{b.start={dateTime:i.startTime,timeZone:TZ};b.end={dateTime:i.endTime,timeZone:TZ}}
    if(i.recurrenceData)b.recurrence=i.recurrenceData;
    return g('Google Calendar',CAL+'/calendars/'+encodeURIComponent(i.calendarId||'primary')+'/events',{method:'POST',body:JSON.stringify(b)})}}};
const mcpApi={callTool:async(server,tool,input)=>{const f=tools[server]&&tools[server][tool];if(!f)throw{code:'not_in_manifest',message:'Not available'};return{payload:await f(input||{})}}};

/* ---------- backups ---------- */
const FN='home-dashboard-backup.json',DR='https://www.googleapis.com/drive/v3/files',UP='https://www.googleapis.com/upload/drive/v3/files';
let B=Object.assign({auto:false,last:0,fileId:'',err:'',remind:7},get('hh-backup',{}));const saveB=()=>set('hh-backup',B);
const snapshot=copy=>JSON.stringify(Object.assign({app:'home-dashboard',version:1,exported:new Date().toISOString(),data:get('hh1',{})},copy?{}:{me:get('hh1me',{})}));
const changedSince=()=>{const d=get('hh1',{});let m=0;for(const t in d)for(const id in d[t]){const a=d[t][id]&&d[t][id].at;if(a>m)m=a}return m>B.last};
async function driveBackup(){const body=snapshot();
  if(B.fileId){try{await g('Drive',UP+'/'+B.fileId+'?uploadType=media',{method:'PATCH',headers:{'Content-Type':'application/json'},body});B.last=Date.now();B.err='';saveB();return}catch(e){if(e.code!='upstream_error')throw e;B.fileId=''}}
  const found=await g('Drive',DR+'?'+new URLSearchParams({q:"name='"+FN+"' and trashed=false",spaces:'drive',fields:'files(id)'}));
  if(found.files&&found.files[0]){B.fileId=found.files[0].id;return driveBackup()}
  const bd='hhb'+Date.now(),mp='--'+bd+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify({name:FN,mimeType:'application/json'})+'\r\n--'+bd+'\r\nContent-Type: application/json\r\n\r\n'+body+'\r\n--'+bd+'--';
  const r=await g('Drive',UP+'?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+bd},body:mp});B.fileId=r.id;B.last=Date.now();B.err='';saveB()}
async function driveRestore(){const found=await g('Drive',DR+'?'+new URLSearchParams({q:"name='"+FN+"' and trashed=false",spaces:'drive',fields:'files(id,modifiedTime)'}));
  if(!found.files||!found.files[0])throw{message:'No backup found in your Google Drive yet.'};
  const t=await token('Drive'),r=await fetch(DR+'/'+found.files[0].id+'?alt=media',{headers:{Authorization:'Bearer '+t}});if(!r.ok)throw{message:'Could not download the backup.'};return r.json()}
function restoreFrom(j){if(!j||!j.data)throw{message:'That is not a Home dashboard backup.'};set('hh1',j.data);if(j.me)set('hh1me',j.me);set('hh1p',[]);location.replace(location.pathname)}
async function shareFile(copy){const name='home-dashboard-'+(copy?'copy':'backup')+'-'+new Date().toISOString().slice(0,10)+'.json',f=new File([snapshot(copy)],name,{type:'application/json'});
  if(navigator.canShare&&navigator.canShare({files:[f]})){try{await navigator.share({files:[f],title:copy?'Home dashboard data':'Home dashboard backup'});if(!copy){B.last=Date.now();saveB()}return copy?'Data sent':'Backup shared'}catch(e){if(e.name=='AbortError')return ''}}
  const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=name;document.body.appendChild(a);a.click();a.remove();if(!copy){B.last=Date.now();saveB()}return 'File saved to Downloads'}
const ago=t=>{if(!t)return 'never';const h=Math.round((Date.now()-t)/36e5);return h<1?'just now':h<24?h+' hour'+(h==1?'':'s')+' ago':Math.round(h/24)+' day'+(h<48?'':'s')+' ago'};
let msg='';
/* ---------- app updates: compares the copy on this phone with the site. Data is not touched. ---------- */
let upd='';const UPF=[location.pathname,'config.js','platform.js','qrcode.js','manifest.webmanifest'];
const online=()=>fetch(location.pathname,{method:'HEAD',cache:'no-store'}).then(r=>{if(!r.ok)throw 0}); /* HEAD skips the offline copy, so this fails when offline */
const fresh=async f=>{const r=await fetch(f,{cache:'reload'});if(!r.ok)throw 0;return r};
const updRow=()=>{const t={checking:'Checking…',updating:'Updating…',current:'✓ You have the latest version',offline:"Can't check right now. Are you online?",ready:'A new version is ready'}[upd]||'',busy=upd=='checking'||upd=='updating',go=upd=='ready'||upd=='current'||upd=='updating';
  return `<div class="row"><div style="flex:1 1 180px" role="status"><strong>${t||'App updates'}</strong><div class="note" style="margin:0">This version: ${esc(new Date(document.lastModified).toLocaleString([],{dateStyle:'medium',timeStyle:'short'}))}</div></div><button${upd=='ready'?' class="pri"':''} data-up="${go?'go':'check'}"${busy?' disabled':''}>${upd=='current'?'Reload anyway':go?'Update now':'Check for updates'}</button></div>`};
const setUpd=s=>{upd=s;const el=document.getElementById('updRow');if(el)el.innerHTML=updRow()};
async function checkUpd(){setUpd('checking');try{await online();
    const old=await Promise.all(UPF.map(async f=>{const r=await caches.match(f,{ignoreSearch:true});return r?r.text():null}));
    const now=await Promise.all(UPF.map(async f=>(await fresh(f)).text()));
    setUpd(now.some((t,i)=>t!==old[i])?'ready':'current')}catch(e){setUpd('offline')}}
async function forceUpd(){setUpd('updating');try{await online();const got=await Promise.all(UPF.map(fresh));
    for(const k of await caches.keys()){const c=await caches.open(k);await Promise.all(UPF.map((f,i)=>c.put(f,got[i].clone())))}
    const r=await navigator.serviceWorker.getRegistration();if(r)await r.update().catch(()=>{});
    location.reload()}catch(e){setUpd('offline')}}
document.addEventListener('click',e=>{const b=e.target.closest('[data-up]');if(b)b.dataset.up=='go'?forceUpd():checkUpd()});
const card=()=>`<section class="card"><h2>App updates</h2><div id="updRow">${updRow()}</div></section><section class="card"><h2>Backups</h2><p style="margin-top:0">Your data is kept on this phone. Last backup: <strong>${esc(ago(B.last))}</strong>.</p>${B.err?`<p class="warn" style="margin-top:0">${esc(B.err)}</p>`:''}
  ${C.googleClientId?`<label class="row" style="font-weight:700;margin-bottom:8px"><input type="checkbox" data-bk="auto" style="width:24px;min-height:24px"${B.auto?' checked':''}> Back up to my Google Drive automatically</label><p class="note" style="margin-top:0">Saves one file, ${FN}, in your own Drive, at most once a day when something changed. Only this app can see it.</p>`:''}
  <div class="row" style="margin-bottom:6px">${C.googleClientId?'<button class="pri" data-bk="now">Back up to Drive now</button><button data-bk="restore">Restore from Drive</button>':''}<button${C.googleClientId?'':' class="pri"'} data-bk="file">Save backup file</button></div>
  <label class="row" style="font-weight:700;margin:4px 0 8px">Remind me to save a backup file<select data-bk="remind" style="width:auto">${[[1,'Every day'],[3,'Every 3 days'],[7,'Every week'],[14,'Every 2 weeks'],[0,'Never']].map(([v,n])=>`<option value="${v}"${+B.remind==v?' selected':''}>${n}</option>`).join('')}</select></label><p class="note">Save backup file lets you send a copy to Dropbox, Google Drive, email or Files. To move to a new phone, install the app, then restore${C.googleClientId?' from Drive or':''} from that file below.</p>${msg?`<p><strong>${esc(msg)}</strong></p>`:''}</section>
  <section class="card"><h2>Share</h2><div class="row" style="margin-bottom:6px">${installed()?'':'<button class="pri" data-bk="installHelp">Install on this phone</button>'}<button class="pri" data-bk="qrApp">QR: install the app</button><button data-bk="qrData">QR: copy my data to a phone</button></div><p class="note">The first lets anyone install their own copy with nothing in it. The second sets up another phone with everything in yours.</p></section>`;
const rerender=()=>{const el=document.querySelector('[data-bk]');if(el)window.dispatchEvent(new HashChangeEvent('hashchange'))};
document.addEventListener('change',async e=>{if(e.target.dataset&&e.target.dataset.bk=='remind'){B.remind=+e.target.value;saveB();return}if(e.target.dataset&&e.target.dataset.bk=='auto'){B.auto=e.target.checked;saveB();if(B.auto){try{await driveBackup();msg='Backed up to your Google Drive'}catch(err){B.err=err.message||'Could not reach Google Drive';saveB()}}rerender()}});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-bk]');if(!b||b.type=='checkbox')return;const a=b.dataset.bk;if(!['now','file','restore','banner'].includes(a))return;msg='';
  try{if(a=='now'){b.textContent='Backing up…';await driveBackup();msg='Backed up to your Google Drive'}
    if(a=='file')msg=await shareFile();
    if(a=='restore'){if(b.dataset.sure!='1'){b.dataset.sure='1';b.textContent='Tap again: this replaces what is on this phone';return}restoreFrom(await driveRestore())}
    if(a=='file'&&bar){hideBanner();return}
    if(a=='banner'){await driveBackup();hideBanner();return}
  }catch(err){B.err=err.message||'Something went wrong';saveB()}
  hideBanner();rerender()});
/* ---------- QR codes ---------- */
const APP=location.origin+location.pathname;
function qrSvg(text){const q=qrcode(0,'M');q.addData(text);q.make();const n=q.getModuleCount(),m=3;let d='';for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))d+='M'+(c+m)+' '+(r+m)+'h1v1h-1z';
  return '<svg viewBox="0 0 '+(n+2*m)+' '+(n+2*m)+'" role="img" aria-label="QR code" style="width:min(78vw,320px);height:auto;background:#fff;border-radius:12px;display:block;margin:0 auto" shape-rendering="crispEdges"><path fill="#1b1b1f" d="'+d+'"/></svg>'}
let modal=null;function closeModal(){if(modal)modal.remove();modal=null}
function openModal(html){closeModal();modal=document.createElement('div');modal.setAttribute('role','dialog');modal.style.cssText='position:fixed;inset:0;z-index:40;background:var(--band);color:var(--bink);overflow:auto;padding:calc(20px + env(safe-area-inset-top)) 18px 30px;text-align:center';
  modal.innerHTML='<div style="max-width:420px;margin:auto">'+html+'<p><button data-bk="close" style="min-height:44px;padding:0 22px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);font-weight:800">Done</button></p></div>';document.body.appendChild(modal)}
const stepS='text-align:left;background:var(--card);color:var(--ink);border-radius:14px;padding:12px 14px;margin:12px 0';
function showAppQR(){openModal('<h2 style="font-size:26px;margin:0 0 6px">Install Home Manager</h2><p style="margin:0 0 14px">Scan with the other phone\'s camera, open the link, then tap the pink <strong>Install</strong> bar at the bottom and follow the steps. No security settings need changing. They start with an empty app of their own.</p>'+qrSvg(APP)+'<p style="font-size:14px;word-break:break-all">'+esc(APP)+'</p><button data-bk="shareLink" style="min-height:44px;padding:0 20px;border:0;border-radius:12px;background:var(--acc);color:var(--onacc);font-weight:800">Share the link instead</button>')}
function showDataQR(){openModal('<h2 style="font-size:26px;margin:0 0 6px">Copy my data to another phone</h2><p style="margin:0">This copies everything in your app: menus, food on hand, lists, chores and the rest. Your email and calendar links stay on this phone.</p>'
  +'<div style="'+stepS+'"><strong>1. On the other phone,</strong> scan this with the camera and open the link. Install the app if it asks.</div>'+qrSvg(APP+'?receive=1')
  +'<div style="'+stepS+'"><strong>2. On this phone,</strong> tap Send my data and pick Nearby Share, Messages or email to send it to that phone.<p style="margin:10px 0 0"><button data-bk="sendData" style="min-height:44px;padding:0 20px;border:0;border-radius:12px;background:var(--acc);color:var(--onacc);font-weight:800">Send my data</button></p></div>'
  +'<div style="'+stepS+'"><strong>3. On the other phone,</strong> tap Choose the file and pick the file you sent. Done.</div>')}
function showReceive(){const has=Object.values(get('hh1',{})).some(c=>c&&Object.keys(c).length);
  openModal('<h2 style="font-size:26px;margin:0 0 6px">Get data from another phone</h2><div style="'+stepS+'"><strong>1. On the other phone,</strong> tap <em>Send my data</em> and send the file to this phone.</div><div style="'+stepS+'"><strong>2. Here,</strong> choose that file.'+(has?' <span style="color:var(--acc);font-weight:800">It replaces what is already in the app on this phone.</span>':'')+'<input type="file" id="rcvF" accept=".json,application/json" style="display:block;width:100%;margin-top:10px;min-height:44px"></div><p id="rcvM" style="font-weight:700"></p>');
  modal.querySelector('#rcvF').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;try{restoreFrom(JSON.parse(await f.text()))}catch(err){modal.querySelector('#rcvM').textContent=err.message||'That file could not be read.'}})}
document.addEventListener('click',async e=>{const b=e.target.closest('[data-bk]');if(!b)return;const a=b.dataset.bk;
  if(a=='qrApp')showAppQR();if(a=='qrData')showDataQR();if(a=='close'){closeModal();if(/receive=1/.test(location.search))history.replaceState(null,'',location.pathname+location.hash)}
  if(a=='shareLink'){try{if(navigator.share)await navigator.share({title:'Home Manager',text:'A family planner app for your phone',url:APP});else{await navigator.clipboard.writeText(APP);b.textContent='Link copied'}}catch(err){}}
  if(a=='sendData'){const r=await shareFile(true);if(r)b.textContent=r}});
if(/[?&]receive=1/.test(location.search))addEventListener('load',()=>setTimeout(showReceive,300));

/* ---------- install help ---------- */
const UA=navigator.userAgent,isIOS=/iPhone|iPad|iPod/.test(UA)||(navigator.platform=='MacIntel'&&navigator.maxTouchPoints>1),isAndroid=/Android/.test(UA),
  inApp=/FBAN|FBAV|Instagram|Line\/|; wv\)|GSA\//.test(UA),isSamsung=/SamsungBrowser/.test(UA),
  installed=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
let deferred=null;addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;if(installBar)showInstall(true)});
addEventListener('appinstalled',()=>{set('hh-installed',1);hideInstall();showFound()});
const li=s=>'<li style="margin:6px 0">'+s+'</li>';
function installSteps(){
  if(inApp)return '<p><strong>This screen is inside another app</strong> (like Gmail, Messages or Facebook), which can\'t install apps.</p><ol style="text-align:left;padding-left:22px">'+li('Tap the <strong>⋮</strong> or <strong>…</strong> menu at the top.')+li('Tap <strong>Open in Chrome</strong> (or <strong>Open in browser</strong>).')+li('Then come back here and tap Install.')+'</ol>';
  if(isIOS)return '<ol style="text-align:left;padding-left:22px">'+li('Make sure this page is open in <strong>Safari</strong>.')+li('Tap the <strong>Share</strong> button (the square with an arrow pointing up) at the bottom of the screen.')+li('Scroll down and tap <strong>Add to Home Screen</strong>.')+li('Tap <strong>Add</strong>. The Home Manager icon appears on your home screen.')+'</ol>';
  return (deferred?'<p><button data-bk="doInstall" style="min-height:52px;padding:0 28px;border:0;border-radius:14px;background:var(--acc);color:var(--onacc);font:800 18px Nunito,system-ui,sans-serif">Install Home Manager</button></p><p style="font-size:14px">Then tap <strong>Install</strong> when your phone asks.</p>':'')
   +'<p style="margin-bottom:4px"><strong>'+(deferred?'If that button does nothing:':'To install:')+'</strong></p><ol style="text-align:left;padding-left:22px">'
   +(isSamsung?li('Tap the <strong>☰</strong> menu at the bottom right.')+li('Tap <strong>Add page to</strong>, then <strong>Home screen</strong>.'):li('Make sure this page is open in <strong>Chrome</strong>.')+li('Tap the <strong>⋮</strong> menu at the top right.')+li('Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>, then <strong>Install</strong>.'))
   +li('If your phone asks <strong>Add to home screen?</strong>, tap <strong>Add</strong> (or <strong>Add automatically</strong>).')+li('Open <strong>Home Manager</strong> from its icon.')+'</ol>'
   +'<p style="font-size:14px;text-align:left;background:var(--card);color:var(--ink);border-radius:12px;padding:10px 12px"><strong>No security settings to change.</strong> Home is a web app installed by your browser, not a download from outside the Play Store, so you don\'t need to turn on "Install unknown apps." If your phone shows that warning, you\'ve opened a file instead: come back to this page and use the steps above.</p>'}
const FIND='<h3 style="font-size:18px;margin:16px 0 4px;text-align:left">Installed but can\'t see the icon?</h3><ol style="text-align:left;padding-left:22px">'+li('Swipe up on your home screen to open the list of all apps, and look for <strong>Home Manager</strong> (or type it in the search box at the top).')+li('Press and hold the icon, then drag it onto your home screen.')+li('Samsung phones: to have new apps added automatically, open Settings, then Home screen, and turn on <strong>Add new apps to Home screen</strong>.')+li('Still not there? In Chrome, open this page, tap ⋮, and look for <strong>Open app</strong>. If you see Install app instead, it did not install: tap it and then Install.')+'</ol>';
function showFound(){openModal('<h2 style="font-size:26px;margin:0 0 6px">Home Manager is installed</h2><p>Open it from its icon from now on. It opens full screen and works without a signal.</p>'+FIND)}
function showInstallHelp(){openModal('<h2 style="font-size:26px;margin:0 0 6px">Put Home Manager on your phone</h2><p style="margin:0 0 10px">It opens like any other app, works without a signal, and keeps your data on this phone.</p><div style="text-align:left">'+installSteps()+FIND+'</div>')}
let installBar=null;function hideInstall(){if(installBar)installBar.remove();installBar=null}
function showInstall(refresh){if(installed()||get('hh-installed',0))return;const snooze=get('hh-install-snooze',0);if(!refresh&&snooze>Date.now())return;
  if(installBar)installBar.remove();installBar=document.createElement('div');installBar.style.cssText='position:fixed;left:10px;right:10px;bottom:calc(72px + env(safe-area-inset-bottom));z-index:9;display:flex;gap:8px;align-items:center;background:var(--acc);color:var(--onacc);border-radius:14px;padding:8px 8px 8px 14px;font-weight:800;max-width:700px;margin:auto;box-shadow:0 4px 14px rgba(0,0,0,.2)';
  installBar.innerHTML='<span style="flex:1">Install Home Manager</span><button data-bk="'+(deferred?'doInstall':'installHelp')+'" style="min-height:40px;border:0;border-radius:10px;padding:0 16px;background:#fff;color:#b0386a;font-weight:900">'+(deferred?'Install':'Show me how')+'</button><button data-bk="installLater" aria-label="Not now" style="min-height:40px;border:0;background:none;color:inherit;font-size:18px">✕</button>';
  document.body.appendChild(installBar)}
document.addEventListener('click',async e=>{const b=e.target.closest('[data-bk]');if(!b)return;const a=b.dataset.bk;
  if(a=='installHelp')showInstallHelp();
  if(a=='installLater'){set('hh-install-snooze',Date.now()+3*864e5);hideInstall()}
  if(a=='doInstall'){if(!deferred)return showInstallHelp();deferred.prompt();const r=await deferred.userChoice.catch(()=>({}));deferred=null;if(r.outcome=='accepted'){set('hh-installed',1);hideInstall();showFound()}else showInstallHelp()}});
addEventListener('load',()=>setTimeout(()=>showInstall(false),1200));

/* automatic: quietly when Google access is still fresh, otherwise a small reminder bar */
let bar=null;function hideBanner(){if(bar)bar.remove();bar=null}
function showBanner(text,act){if(bar)return;bar=document.createElement('div');bar.style.cssText='position:fixed;left:10px;right:10px;bottom:calc('+(installBar?132:72)+'px + env(safe-area-inset-bottom));z-index:8;display:flex;gap:8px;align-items:center;background:var(--ink);color:var(--bg);border-radius:14px;padding:8px 8px 8px 14px;font-weight:700;max-width:700px;margin:auto';
  bar.innerHTML='<span style="flex:1">'+esc(text)+'</span><button data-bk="'+act+'" style="min-height:40px;border:0;border-radius:10px;padding:0 14px;background:var(--acc);color:var(--onacc);font-weight:800">Back up</button><button aria-label="Later" style="min-height:40px;border:0;background:none;color:inherit;font-size:18px" onclick="this.parentNode.remove()">✕</button>';document.body.appendChild(bar)}
async function autoCheck(){const day=864e5,since=Date.now()-B.last;
  if(B.auto&&C.googleClientId&&since>day&&changedSince()){if(hasTok('Drive')){try{await driveBackup()}catch(e){}}else showBanner('Time for your daily backup to Google Drive','banner')}
  else if(!B.auto&&+B.remind&&since>B.remind*day&&changedSince())showBanner(B.last?'Backup due: last one was '+ago(B.last):'Save your first backup','file')}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&B.auto&&hasTok('Drive')&&changedSince()&&Date.now()-B.last>36e5)driveBackup().catch(()=>{})});
addEventListener('load',()=>setTimeout(autoCheck,2500));


/* ---------- voice: the phone's own speech recognition ---------- */
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
const dictApi=SR?(()=>{let rec=null,hp=()=>{},hf=()=>{},hs=()=>{};return{onPartial:f=>{hp=f},onFinal:f=>{hf=f},onState:f=>{hs=f},
  start(){try{rec=new SR();rec.lang=navigator.language||'en-US';rec.interimResults=true;rec.continuous=false;
    rec.onresult=e=>{let part='';for(let i=e.resultIndex;i<e.results.length;i++){const r=e.results[i];if(r.isFinal)hf({text:r[0].transcript});else part+=r[0].transcript}if(part)hp({text:part})};
    rec.onerror=e=>{if(/not-allowed|service-not-allowed/.test(e.error))alertBar('Microphone not allowed. Allow it for this app in your phone settings, or type instead.')};
    rec.onend=()=>hs({state:'idle',reason:'stopped'});rec.start();hs({state:'listening'});return Promise.resolve()}catch(err){return Promise.reject({code:'failed'})}},
  stop(){try{if(rec)rec.stop()}catch(e){}return Promise.resolve()}}})():null;
function alertBar(t){const el=document.getElementById('toast');if(el){el.textContent=t;el.classList.add('on');setTimeout(()=>el.classList.remove('on'),4000)}}

window.HOME_PLATFORM={card,
  driveOn:()=>!!(B.auto&&B.last&&!B.err),driveErr:()=>B.err||'',
  linkDrive:async()=>{B.auto=true;saveB();try{await driveBackup();return 'Google Drive linked. Backups save there automatically.'}catch(e){B.err=(e&&e.message)||'Could not reach Google Drive';saveB();return B.err}}};
window.claude={use:async n=>n=='dictation'?dictApi:(n=='mcp'&&C.googleClientId?mcpApi:null)};
if('serviceWorker' in navigator){const had=!!navigator.serviceWorker.controller;let done=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(had&&!done){done=true;location.reload()}});addEventListener('load',()=>navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(r=>r.update()).catch(()=>{}))}
})();
