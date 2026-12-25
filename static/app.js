import { icon, esc, priority, button, tool, minutes, dates } from './icons.js';
import { aggregate, seoulTime, seoulDay } from './metrics.js';
import { editor, show, planForm, taskForm, logForm, reviewForm, history } from './forms.js';
import { stage, stageNames, recurrence } from './days.js';
import * as ui from './views.js';
import { growth, timeline } from './insights.js';
import { evidence } from './report.js';
import { accountDialog, accountPanel, showAuth } from './account.js';
import { observationPage, bindObservation } from './observation.js';
const hosted=document.documentElement.dataset.hosted==='true';
const initialState=()=>({date:seoulDay(),calendar:'month',unit:'week',anchor:seoulDay(),view:'list',focusId:0});
const state=initialState();
const pref=key=>localStorage.getItem('hg-'+key);
function setPref(key,val){
  localStorage.setItem('hg-'+key,val);
  colors();
}
function colors(){
  document.documentElement.dataset.theme=pref('theme')||'light';
  document.documentElement.dataset.color=pref('color')||'violet';
}
colors();
let integrity;
const activePlans=()=>data.plans.filter(p=>!p.deleted_at);

const $=s=>document.querySelector(s);
const page=$('#page');
let data, plan, tab, model, toastTimer, username;
let session=new AbortController();
const authChanges='BroadcastChannel' in window?new BroadcastChannel('harugyeol-account'):null;
let lastToggle;
const cleanFilters=()=>({status:'all',sort:'due',query:'',start:'',end:'',detail:''});
let filters=cleanFilters();
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)));
const dateLabel=()=>new Intl.DateTimeFormat('ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Seoul'}).format(new Date());
const find=(group,id)=>data[group].find(item=>item.id===id);
const signed=n=>(n>0?'+':'')+minutes(n);
const statusLabels={all:'전체',todo:'대기',doing:'진행 중',done:'완료',late:'지연'};
const metricNames={total:'할 일',done:'완료',late:'지연',blocked:'막힘',expected:'예상 시간',actual:'실제 시간',delta:'시간 차이'};
function toast(message){
  if(!username)return;
  clearTimeout(toastTimer);
  $('#toast').hidden=false;
  $('#toast').textContent=message;
  toastTimer=setTimeout(()=>$('#toast').hidden=true,3200);
}
function clearDiary(){
  session.abort();
  session=new AbortController();
  $('#diary').hidden=true;
  $('#welcome').hidden=false;
  if(editor.open)editor.close();
  editor.replaceChildren();
  page.replaceChildren();
  $('#printReport')?.remove();
  $('#toast').hidden=true;
  for(const selector of ['#toast','#username','#location','#ongoing','#auth'])$(selector).replaceChildren();
  $('#bell').innerHTML=icon('bell');
  $('#bell').removeAttribute('title');
  document.querySelectorAll('nav a').forEach(a=>{
    a.removeAttribute('aria-current');
    a.hash=a.hash.split('/')[0];
  });
  username=data=plan=tab=model=lastToggle=integrity=dragId=null;
  filters=cleanFilters();
  Object.assign(state,initialState());
}
const sendAuth=(action,body,method='POST')=>request('auth/'+action,{
  method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
});
function signedOut(notice='',notify=true){
  clearDiary();
  if(notify)authChanges?.postMessage('logout');
  window.history.replaceState(null,'',location.pathname);
  showAuth(sendAuth,enter, {notice});
  window.scrollTo(0,0);
}
async function logout(){
  if($('#diary').inert)return;
  $('#diary').inert=true;
  try{
    await sendAuth('logout',{});
    signedOut();
  }catch(err){toast(err.message)}
  finally{$('#diary').inert=false}
}
$('#logout').onclick=logout;
if(authChanges)authChanges.onmessage=({data:action})=>{
  if(username)signedOut(action==='logout'?'다른 탭에서 로그아웃했어요.':'다른 탭에서 계정이 바뀌었어요. 다시 로그인해 주세요.',false);
};
async function fetchSession(path,options={}){
  const {signal}=session;
  let r;
  try{r=await fetch('/api/'+path,{cache:'no-store',signal,...options})}
  catch{signal.throwIfAborted();throw Error('서버에 연결할 수 없어요. 연결 상태를 확인하고 다시 시도해 주세요.')}
  signal.throwIfAborted();
  if(r.status===401 && username){
    signedOut('로그인이 만료됐어요. 다시 로그인해 주세요.',false);
    throw Error('다시 로그인해 주세요.');
  }
  return r;
}
async function request(path,options={}){
  const {signal}=session;
  const r=await fetchSession(path,options);
  const payload=await r.json().catch(()=>null);
  signal.throwIfAborted();
  if(!r.ok || !payload)throw Error(payload?.error||'서버에서 데이터를 읽지 못했어요.');
  return payload;
}
async function save(kind,id,body,method=id?'PATCH':'POST'){
  const result=await request(kind+(id?'/'+id:''),{
    method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  });
  data=result.data;
  integrity=null;
  if(kind==='import'){
    navigate('home',activePlans()[0]?.id);
    toast('백업을 복원했어요.');
    return;
  }
  if(kind==='plans' && !id){
    filters=cleanFilters();
    navigate('plan',result.id);
  }else{
    if(kind==='tasks' && !id) Object.assign(filters,{query:'',status:'all'});
    render();
  }
  toast(method==='DELETE'?'삭제했어요.':'저장했어요.');
}
function navigate(section,id){
  const hash='#'+section+(id?'/'+id:'');
  if(location.hash===hash)render();
  else location.hash=hash;
}
function planBar(){
  if(!plan)return '';
  return `<div class="row switch">
    <label class="select-plan">${icon('book')}<select aria-label="계획 선택" id="plans">
    ${activePlans().map(p=>`<option value="${p.id}" ${p.id===plan.id?'selected':''}>${esc(p.title)}</option>`).join('')}</select>${icon('down')}</label>
    ${button('newPlan','새 계획','plus','primary')}</div>`;
}
function hero(){
  const review=plan && find('reviews',plan.source_review_id);
  return `<section class="hero ${plan?'filled':''}">
    <div class="hero-copy">
      <div class="eyeline">${icon('calendar')}${plan?dates(plan.start_date,plan.target_date):dateLabel()}</div>
      <h1>${plan?esc(plan.title):'첫 계획을 세워볼까요?'}</h1>
      <p>${plan?esc(plan.purpose):'할 일을 정하고, 실행한 시간을 기록하고, 하루를 돌아보세요.'}</p>
      ${review?`<p class="carry">지난 회고에서 · ${esc(review.improvement)}</p>`:''}
      ${plan?`<div class="row meta">계획 #${plan.id} · 우선순위 ${priority[plan.priority]} · 예상 ${minutes(plan.expected_minutes)}</div>
        <div class="inline">${button('editPlan','수정','edit','glass')}${button('history','수정 이력','history','glass')}${tool('removePlan','계획 삭제','trash',plan.id)}</div>`:
        button('newPlan','계획 만들기','plus','primary large')}
    </div>
    <img class="desk" src="/desk.svg" alt="">
  </section>`;
}
function placeholder(title,subtitle,ico){
  return `<div class="empty"><span>${icon(ico)}</span><strong>${title}</strong>${subtitle?`<p>${subtitle}</p>`:''}</div>`;
}
function rowTask(t,readonly=false){
  const done=t.status==='done',late=!done && t.due_date<seoulDay();
  const spent=data.logs.filter(l=>!l.deleted_at&&l.task_id===t.id).reduce((n,l)=>n+l.actual_minutes,0);
  return `<div class="task record ${done?'done':''}" id="task-${t.id}">
    ${readonly?'':`<button class="tick" aria-pressed="${done}" aria-label="${done?'완료 취소':'완료'} · ${esc(t.title)}" data-act="toggle" data-id="${t.id}">${done?icon('check'):''}</button>`}
    <div class="grow"><b>${esc(t.title)}</b>${t.repeat_rule?` <small>↻ ${recurrence[t.repeat_rule]}</small>`:''}
      <div class="meta">${tab==='home'?esc(find('plans',t.plan_id).title)+' · ':''}<span class="${late?'late':''}">${late?'지연 · ':''}${t.due_date}</span> · ${stageNames[stage(t)]} · ${priority[t.priority]} · 예상 ${minutes(t.expected_minutes)} · 실제 ${minutes(spent)} ${t.tag?' · #'+esc(t.tag):''} · ID ${t.id}</div>
    </div>
    ${readonly?'':`<div class="inline">${done?'':tool('focusTask','집중 모드','timer',t.id)}${tool('record','실행 기록 추가','play',t.id)}${tool('editTask','할 일 수정','edit',t.id)}${tool('removeTask','할 일 삭제','trash',t.id)}</div>`}
  </div>`;
}
function taskRows(){
  const sort={
    due:(a,b)=>a.due_date.localeCompare(b.due_date),
    priority:(a,b)=>a.priority-b.priority,
    recent:(a,b)=>b.id-a.id
  }[filters.sort];
  const rows=model.tasks.filter(t=>
    (filters.status==='all'||filters.status===stage(t)||filters.status==='late'&&model.sources.late.includes(t)) &&
    (t.title+' '+t.tag).toLowerCase().includes(filters.query.trim().toLowerCase())
  ).sort((a,b)=>sort(a,b)||a.id-b.id);
  if(state.view==='board')return ui.board(rows);
  if(!model.tasks.length)return placeholder('아직 할 일이 없어요',plan?'할 일을 추가하고 하나씩 체크해 보세요.':'계획을 만들면 여기에 할 일을 추가할 수 있어요.','list');
  return rows.map(t=>rowTask(t)).join('')||placeholder('조건에 맞는 할 일이 없어요','검색어나 상태를 바꿔 보세요.','search');
}
function tasks(){
  return `<section class="panel tasks">
  <div class="row"><h2>${icon('list')}할 일 목록 <span class="count">${model.total}</span></h2>${button('newTask','할 일 추가','plus','tint')}</div>
  <div class="modes">${ui.switcher('view',state.view,{list:'목록',board:'칸반 보드'})}</div>
  <div class="filters">
    <div class="inline pills">${Object.entries(statusLabels).map(([key,label])=>
      `<button data-act="filter" data-id="${key}" aria-pressed="${filters.status===key}">${label}</button>`).join('')}</div>
    <label class="sort">${icon('sort')}<select id="sort" aria-label="정렬 기준">${Object.entries({due:'마감일순',priority:'우선순위순',recent:'최신순'}).map(([k,v])=>`<option value="${k}" ${filters.sort===k?'selected':''}>${v}</option>`).join('')}</select></label>
  </div>
  ${model.tasks.length?`<label class="search">${icon('search')}<input type="search" aria-label="할 일 검색" placeholder="할 일이나 태그 검색" value="${esc(filters.query)}" id="query"></label>`:''}
  <div id="rows">${taskRows()}</div></section>`;
}
function progress(){
  const percent=model.total?Math.round(100*model.done/model.total):0;
  return `<section class="panel progress">
    <div class="row"><h2>${icon('pie')}진행 현황</h2>${button('see','회고 보기','','link')}</div>
    <div class="progress-body"><div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r="52" stroke="#efedf8" stroke-width="11" fill="none"/>
      ${percent?`<circle cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="${percent} 100" stroke-linecap="round" stroke="#7964df" stroke-width="11" fill="none" transform="rotate(-90 60 60)"/>`:''}
      </svg><div><strong>${percent}<small>%</small></strong><span>완료율</span></div></div>
      <div class="legend">${[['완료',model.done],['남은 일',model.total-model.done-model.late],['지연',model.late]].map(([label,n])=>`<div><i></i>${label}<b>${n}개</b></div>`).join('')}</div></div>
    <div class="times"><div><span>${icon('clock')}예상 시간</span><b>${minutes(model.expected)}</b></div>
      <div><span>${icon('timer')}실제 시간</span><b>${minutes(model.actual)}</b></div></div>
  </section>`;
}
function rowLog(l,readonly=false){
  const task=find('tasks',l.task_id);
  const [date,time]=seoulTime(l.started_at).split('T'),end=seoulTime(l.ended_at);
  return `<div class="record log">
    <span class="spent">${l.focus_seconds?Math.floor(l.focus_seconds/60)+'분 '+l.focus_seconds%60+'초':minutes(l.actual_minutes)}</span><div class="grow">
    <b>${esc(task.title)}</b><div class="meta">${date} · ${time} – ${end.startsWith(date)?end.slice(11):end.replace('T',' ')} (서울) · 기록 #${l.id} · 할 일 #${l.task_id}</div>
    ${l.note?`<p class="note">${esc(l.note)}</p>`:''}${l.reason?`<p class="reason">막힘 · ${esc(l.reason)}</p>`:''}
    </div>${readonly?'':`<div class="inline">${tool('editLog','기록 수정','edit',l.id)}${tool('removeLog','기록 삭제','trash',l.id)}</div>`}
  </div>`;
}
function logs(preview=false){
  const rows=preview?model.logs.slice(0,3):model.logs;
  return `<section class="panel logs">
    <div class="row"><h2>${icon('timer')}${preview?'최근 실행 기록':'실행 기록'} <span class="count">${model.logs.length}</span></h2>
      ${preview?button('do','전체 보기','','link'):button('newLog','기록 추가','plus','primary')}</div>
    ${rows.map(l=>rowLog(l)).join('')||placeholder('아직 실행 기록이 없어요','할 일에 시작 시각과 실제 소요 시간을 기록해 보세요.','timer')}
  </section>`;
}
function reviewPage(){
  const {start,end,detail}=filters;
  const m=aggregate(data,plan?.id,start,end);
  const reviews=data.reviews.filter(r=>r.plan_id===plan?.id);
  let sources='';
  if(detail){
    const items=detail==='actual'?m.logs.map(l=>rowLog(l,true)):
      m.sources[detail].flatMap(t=>[rowTask(t,true),...(['delta','blocked'].includes(detail)?
        m.logs.filter(l=>l.task_id===t.id&&(detail!=='blocked'||l.reason)).map(l=>rowLog(l,true)):[])]);
    sources=`<section class="sources" tabindex="-1"><div class="row"><h3>${metricNames[detail]} 계산 근거</h3>${tool('detail','근거 닫기','close','')}</div>
      ${items.join('')||'<p class="muted">해당 기록이 없습니다.</p>'}</section>`;
  }
  return `<section class="panel review">
    <div class="row"><h2>${icon('chart')}회고</h2>${button('newReview','회고 작성','edit','primary')}</div>
    <form id="range" class="range">
      <label>마감일 시작<input type="date" name="start" value="${start}"></label>
      <label>마감일 끝<input type="date" name="end" value="${end}"></label>
      <button class="light">적용</button>${button('reset','전체 기간','','link')}
    </form>
    <p class="muted">${start||end?`${start||'처음'} ~ ${end||'현재 이후 포함'}`:'전체 기간'} · 할 일 마감일 기준 · 수치를 누르면 근거 기록이 열려요.</p>
    <div class="metrics">${Object.entries(metricNames).map(([k,v])=>`<button data-act="detail" data-id="${k}" aria-pressed="${detail===k}">
    <span>${v}</span><b>${k==='delta'?signed(m.delta):['expected','actual'].includes(k)?minutes(m[k]):m[k]+'개'}</b></button>`).join('')}</div>
    <small>시간 차이 = 실제 시간 − 예상 시간 · 막힘은 이유가 있는 할 일마다 한 번만 세요.</small>
    ${sources}
  </section>
  ${plan?ui.analysisPage(data,plan,state,m):''}
  <section class="panel"><div class="row"><h2>${icon('book')}저장한 회고 <span class="count">${reviews.length}</span></h2></div>
  ${reviews.map(r=>{
    const next=data.plans.find(p=>p.source_review_id===r.id);
    return `<article class="history"><div class="row"><b>${seoulTime(r.created_at).replace('T',' ')} · 회고 #${r.id}</b>
      ${next?.deleted_at?button('open','휴지통에서 복원','trash','light','settings'):next?button('nextPlan','이어진 계획 보기','','link',next.id):button('carry','다음 계획에 반영','plus','tint',r.id)}</div>
      <p class="meta">마감일 ${r.start_date||'전체 시작'} ~ ${r.end_date||'전체 끝'} · 완료 ${r.done_count}/${r.task_count} · 지연 ${r.late_count} · 막힘 ${r.blocked_count} · 예상 ${minutes(r.expected_minutes)} · 실제 ${minutes(r.actual_minutes)}</p>
      <p class="note">${esc(r.note)}</p><p class="callout">개선점 · ${esc(r.improvement)}</p></article>`;
  }).join('')||placeholder('아직 저장한 회고가 없어요','돌아본 내용을 적고 다음 계획에 개선점을 반영해 보세요.','book')}</section>`;
}
function homeHero(){
  if(!plan)return hero();
  const due=ui.dueSoon(data,0).filter(t=>t.due_date===seoulDay());
  return `<section class="hero"><div class="hero-copy"><div class="eyeline">${icon('calendar')}${dateLabel()}</div>
    <h1>${due.length?'오늘 마감할 일이 '+due.length+'개 있어요':'오늘은 어디에 집중할까요?'}</h1>
    <p>${due.length?'할 일을 하나 골라 집중 시간을 기록해 보세요.':'진행할 일을 고르고 나만의 속도로 시작해 보세요.'}</p>
    <div class="inline">${button('open','집중 모드','play','primary','focus')}${button('newPlan','새 계획','plus','glass')}</div>
  </div><img class="desk" src="/desk.svg" alt=""></section>`;
}
function render(){
  if(!data)return;
  const [,route,pid]=location.hash.match(/^#(home|observation|plan|do|see|calendar|focus|grow|report|settings)(?:\/(\d+))?$/)||[];
  tab=route||'home';
  plan=activePlans().find(p=>p.id===Number(pid))||activePlans()[0];
  model=aggregate(data,plan?.id);
  document.querySelectorAll('nav a').forEach(a=>{
    const name=a.getAttribute('href').split('#')[1].split('/')[0];
    a.href='#'+name+(plan?'/'+plan.id:'');
    if(name===tab){
      a.setAttribute('aria-current','page');
      $('#location').textContent=a.textContent;
    }else a.removeAttribute('aria-current');
  });
  if((plan?.id||0)!==(Number(pid)||0))window.history.replaceState(null,'','#'+tab+(plan?'/'+plan.id:''));
  const views={
    home:()=>ui.dashboard(data,growth(data),seoulDay(),homeHero(),rowTask),
    observation:()=>observationPage(data),
    plan:()=>planBar()+hero()+(state.view==='list'?`<div class="columns">${tasks()}${progress()}</div>`:tasks())+logs(true),
    do:()=>planBar()+(!plan?hero():'')+logs(),
    see:()=>planBar()+(!plan?hero():'')+reviewPage(),
    grow:()=>ui.growthPage(data,growth(data),seoulDay()),
    calendar:()=>planBar()+ui.calendar(data,state,seoulDay()),
    focus:()=>ui.focusPage(data,state.focusId),
    settings:()=>ui.settings(data,pref,integrity,accountPanel(username)),
    report:()=>plan?planBar()+ui.reportPage(data,plan,integrity):hero()
  };
  page.innerHTML=views[tab]()+`<footer>${icon('clock')}서울 시간 기준 · 하루결 3.0</footer>`;
  if(tab==='observation')bindObservation(page,data,save,toast);
  const count=pref('alert')==='off'?0:ui.dueSoon(data,Number(pref('alert')||1)).length;
  $('#bell').innerHTML=icon('bell')+(count?`<b>${count}</b>`:'');
  $('#bell').title='지연 및 마감 임박 '+count+'건';
  if(tab==='report'&&!integrity)checkIntegrity(true).catch(e=>toast(e.message));
  tick();
  if(hosted){
    for(const el of document.querySelectorAll('[data-act="pdf"],[data-act="periodPdf"]')){
      el.textContent=el.dataset.act==='pdf'?'PDF로 저장':'기간 PDF로 저장';
    }
    document.querySelector('[data-act="print"]')?.remove();
  }
  if($('#importFile'))$('#importFile').onchange=e=>previewFile(e.target.files[0]);
  if($('#plans'))$('#plans').onchange=e=>navigate(tab,e.target.value);
  if($('#query'))$('#query').oninput=e=>{filters.query=e.target.value;$('#rows').innerHTML=taskRows()};
  if($('#sort'))$('#sort').onchange=e=>{filters.sort=e.target.value;$('#rows').innerHTML=taskRows()};
  if($('#range'))$('#range').onsubmit=e=>{
    e.preventDefault();
    const {start,end}=Object.fromEntries(new FormData(e.target));
    if(start && end && start>end)return toast('시작일이 종료일보다 늦어요.');
    Object.assign(filters,{start,end,detail:''});
    render();
  };
}
function addPlan(source){
  planForm(null,source,d=>save('plans',null,d));
}
function addTask(t,due){
  taskForm(t,t?find('plans',t.plan_id):plan,d=>save('tasks',t?.id,d),due);
}
function addLog(l,tid){
  const choices=tid?aggregate(data,find('tasks',tid).plan_id).tasks:model.tasks;
  if(!choices.length){toast('기록할 할 일을 먼저 추가해 주세요.');return addTask()}
  logForm(l,choices,tid,d=>save('logs',l?.id,d));
}
function confirmDelete(kind,id){
  const task=kind==='tasks';
  show(task?'할 일 삭제':'실행 기록 삭제',`<p>${task?'연결된 실행 기록도 목록과 회고에서 제외됩니다.':'이 기록은 목록과 회고에서 제외됩니다.'} 삭제 이력은 전체 내보내기에 남습니다.</p>`,
    '삭제',()=>save(kind,id,{},'DELETE'));
}
page.addEventListener('click',async e=>{
  const el=e.target.closest('[data-act]');
  if(!el)return;
  const {act,id:key}=el.dataset, id=Number(key);
  if(!plan && ['newTask','newLog','newReview','dateTask'].includes(act)){
    toast('시작하려면 먼저 계획을 만들어 주세요.');
    return addPlan();
  }
  const actions={
    open:()=>navigate(key,plan?.id),
    view:()=>{state.view=key;filters.status='all';render();if(key==='board')$('.tasks').scrollIntoView({block:'start'})},
    removePlan:()=>show('계획을 휴지통으로 이동', '<p>연결된 할 일과 실행 기록, 회고도 함께 숨겨집니다. 설정에서 복원할 수 있어요.</p>','이동',()=>save('plans',id,{},'DELETE')),
    selectDate:()=>{state.date=key;render()},
    calUnit:()=>{state.calendar=key;render()},
    dateTask:()=>addTask(null,state.date),
    day:()=>{state.date=key;navigate('calendar',plan?.id)},
    journal:()=>entryForm(key),
    deleteEntry:()=>show('일기 삭제','이 일기를 영구 삭제합니다.','삭제',()=>save('journal',id,{},'DELETE')),
    focusTask:()=>{state.focusId=id;navigate('focus',find('tasks',id).plan_id)},
    timer:()=>timer(key),
    cancelFocus:()=>show('집중 취소','진행 중인 시간은 저장되지 않아요.','집중 취소',()=>timer('cancel')),
    period:()=>{state.unit=key;state.anchor=seoulDay();render()},
    anchor:()=>{state.anchor=key;render()},
    applyPeriod:()=>{
      const {start,end}=timeline(data,plan.id,state.anchor,state.unit);
      Object.assign(filters,{start,end,detail:''});render();$('.review').scrollIntoView();
    },
    check:()=>checkIntegrity(false),
    pdf:()=>downloadPdf(el,false),periodPdf:()=>downloadPdf(el,true),
    print:()=>window.print(),
    theme:()=>{setPref('theme',key);render()},
    color:()=>{setPref('color',key);render()},
    alert:()=>{setPref('alert',key);render()},
    restore:()=>{const [resource,num]=key.split('-');return save(resource,Number(num),{restore:true})},
    chooseImport:()=>$('#importFile').click(),
    logout,
    changePassword:()=>accountDialog(username,false,sendAuth,signedOut),
    deleteAccount:()=>accountDialog(username,true,sendAuth,signedOut),
    newPlan:()=>addPlan(),editPlan:()=>planForm(plan,null,d=>save('plans',plan.id,d)),
    history:()=>history(plan,data.versions),
    newTask:()=>addTask(null,tab==='home'?seoulDay():undefined),editTask:()=>addTask(find('tasks',id)),removeTask:()=>confirmDelete('tasks',id),
    toggle:()=>save('tasks',id,{status:find('tasks',id).status==='done'?'todo':'done'}),
    filter:()=>{filters.status=key;render()},
    newLog:()=>addLog(),record:()=>addLog(null,id),editLog:()=>addLog(find('logs',id)),
    removeLog:()=>confirmDelete('logs',id),
    do:()=>navigate('do',plan?.id),see:()=>navigate('see',plan?.id),
    reset:()=>{Object.assign(filters,{start:'',end:'',detail:''});render()},
    newReview:()=>reviewForm(plan.id,filters.start,filters.end,aggregate(data,plan.id,filters.start,filters.end),d=>save('reviews',null,d)),
    detail:()=>{
      filters.detail=filters.detail===key?'':key;
      render();
      $('.sources')?.focus();
    },
    carry:()=>addPlan(find('reviews',id)), nextPlan:()=>navigate('plan',id),
    retry:async()=>{data=await request('snapshot');integrity=null;render()}
  };
  try{
    if(act==='toggle'){
      if(lastToggle?.id===id && performance.now()-lastToggle.at<450)return;
      lastToggle={id,at:performance.now()};
      el.disabled=true;
    }
    await actions[act]();
  }catch(err){toast(err.message)}
  finally{el.disabled=false}
});
function retry(err){
  clearDiary();
  $('#auth').innerHTML=`<p class="error" role="alert">${esc(err.message)}</p>${button('retry','다시 시도','','primary')}`;
  $('#auth button').onclick=load;
}
async function enter(name,notify=true){
  const {signal}=session;
  username=name;
  if(notify)authChanges?.postMessage('login');
  $('#auth').innerHTML='<p class="muted">다이어리를 불러오고 있어요…</p>';
  try{
    data=await request('snapshot');
    $('#username').textContent=name;
    render();
    document.title='하루결 · 나의 다이어리';
    $('#welcome').hidden=true;
    $('#diary').hidden=false;
    window.scrollTo(0,0);
  }catch(err){if(!signal.aborted)retry(err)}
}
async function load(){
  const {signal}=session;
  $('#auth').innerHTML='<p class="muted">로그인을 확인하고 있어요…</p>';
  try{
    const account=await request('auth/status');
    if(account.username)await enter(account.username,false);
    else showAuth(sendAuth,enter);
  }catch(err){if(!signal.aborted)retry(err)}
}
async function verifySession(){
  if(!username||document.hidden)return;
  try{
    const account=await request('auth/me');
    if(account?.username!==username)signedOut('계정이 바뀌었어요. 다시 로그인해 주세요.',false);
  }catch{/* A 401 locks the diary in fetchSession. A lost connection is retried later. */}
}
window.addEventListener('pagehide',clearDiary);
window.addEventListener('pageshow',e=>{if(e.persisted)load()});
document.addEventListener('visibilitychange',verifySession);
setInterval(verifySession,60000);
window.addEventListener('hashchange',()=>{
  filters=cleanFilters();
  if(editor.open)editor.close();
  render();
  window.scrollTo(0,0);
});
function entryForm(day){
  const j=data.journal.find(i=>i.day===day);
  show('하루 한 줄 · '+day,`<label>오늘의 기분<select name="mood">
    ${ui.moods.map((v,i)=>`<option value="${i+1}" ${(j?.mood||3)===i+1?'selected':''}>${v}</option>`).join('')}
    </select></label><label>한 줄 일기<textarea name="line" maxlength="250" rows="3" required>${esc(j?.line)}</textarea></label>
    <small>한 줄 일기는 내 계정에 저장돼요. JSON 백업에 포함되고 증빙 화면에서는 제외돼요.</small>`,'저장',d=>save('journal',null,{day,mood:Number(d.mood),line:d.line}));
}
function timer(action){
  return save('focus',null,{action,started_at:data.focus[0]?.started_at,task_id:Number($('#focusTask')?.value)});
}
let dayNow=seoulDay();
function tick(){
  if(!data)return;
  const f=data.focus[0];
  $('#ongoing').hidden=!f||tab==='focus';
  if(f)$('#ongoing').textContent=(f.running_since?'집중 ':'정지 ')+ui.clockText(f);
  if($('#elapsed'))$('#elapsed').textContent=ui.clockText(f);
  if(!editor.open && dayNow!==seoulDay()){dayNow=seoulDay();render()}
}
setInterval(tick,500);
async function checkIntegrity(quiet){
  const source=data,report=await request('integrity');
  if(data!==source)return;
  integrity=report;
  if(tab==='settings'||tab==='report')render();
  if(!quiet)toast(report.ok?'무결성 검사 정상':'점검이 필요한 데이터가 있어요.');
}
async function previewFile(file){
  if(!file)return;
  const {signal}=session;
  $('#importFile').value='';
  try{
    if(file.size>(hosted?2:32)*1024*1024)throw Error();
    const backup=JSON.parse(await file.text());
    if(signal.aborted)return;
    if(backup.schemaVersion!=='pds-schema-v2'||![backup.plans,backup.tasks,backup.logs].every(Array.isArray))throw Error();
    show('백업으로 교체',`<p>${esc(file.name)}</p><p>계획 ${backup.plans.length}개 · 할 일 ${backup.tasks.length}개 · 실행 ${backup.logs.length}건</p>
    <div class="callout">${esc(username)} 계정의 다이어리를 이 파일로 교체합니다. 현재 5일 관찰은 유지되고 파일의 관찰 내용은 불러오지 않습니다.</div>
    <label class="confirm"><input type="checkbox" required> 내 다이어리 교체에 동의합니다.</label>`,'복원',()=>save('import',null,{confirm:true,backup}));
  }catch{toast((hosted?'2':'32')+'MB 이하의 하루결 JSON 백업을 선택하세요.')}
}
async function download(path,filename){
  const {signal}=session;
  const r=await fetchSession(path);
  if(!r.ok)throw Error();
  const blob=await r.blob();
  signal.throwIfAborted();
  const link=document.createElement('a');
  link.download=filename;
  link.href=URL.createObjectURL(blob);
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
$('#diary').addEventListener('click',e=>{
  if(!e.target.closest('a[href="/api/export"]'))return;
  e.preventDefault();
  download('export','pds-'+seoulDay()+'.json').catch(()=>toast('내보내기에 실패했어요. 다시 시도해 주세요.'));
});
async function downloadPdf(el,period){
  const params=new URLSearchParams({plan:plan.id});
  if(period){
    const t=timeline(data,plan.id,state.anchor,state.unit);
    params.set('start',t.start);params.set('end',t.end);
  }
  if(hosted){
    const print=document.createElement('div');
    print.id='printReport';
    print.innerHTML=evidence(data,plan.id,params.get('start')||'',params.get('end')||'');
    document.body.append(print);
    window.addEventListener('afterprint',()=>print.remove(),{once:true});
    window.print();
    return;
  }
  const label=el.innerHTML;
  el.disabled=true;el.textContent='만드는 중…';
  try{
    await download('report?'+params,'하루결-'+(period?params.get('start'):seoulDay())+'.pdf');
  }catch{toast('PDF 작성에 실패했어요. 증빙 화면에서 인쇄를 선택해 주세요.')}
  finally{el.innerHTML=label;el.disabled=false}
}
$('#theme').onclick=()=>{setPref('theme',pref('theme')==='dark'?'light':'dark');if(tab==='settings')render()};
$('#bell').onclick=()=>{
  if(!data)return;
  show('마감 알림',pref('alert')==='off'?'<p>설정에서 마감 알림을 켤 수 있어요.</p>':ui.alertList(ui.dueSoon(data,Number(pref('alert')||1))));
  editor.querySelectorAll('[data-task]').forEach(b=>b.onclick=()=>{
    editor.close();
    state.date=find('tasks',Number(b.dataset.task)).due_date;
    navigate('calendar',plan?.id);
  });
};
async function changeStage(id,status){
  try{await save('tasks',id,{status})}
  catch(e){render();toast(e.message)}
}
page.addEventListener('change',e=>{
  const id=e.target.dataset.stage;
  if(id)changeStage(Number(id),e.target.value);
});
let dragId;
page.addEventListener('dragstart',e=>{
  const card=e.target.closest('[data-drag]');
  if(!card)return;
  dragId=Number(card.dataset.drag);
  e.dataTransfer.setData('text/plain',String(dragId));
});
page.addEventListener('dragover',e=>{
  const lane=e.target.closest('[data-lane]');
  if(lane&&dragId){e.preventDefault();lane.classList.add('over')}
});
page.addEventListener('dragleave',e=>e.target.closest('[data-lane]')?.classList.remove('over'));
page.addEventListener('drop',e=>{
  const lane=e.target.closest('[data-lane]');
  if(!dragId||!lane)return;
  e.preventDefault();lane.classList.remove('over');
  changeStage(dragId,lane.dataset.lane);dragId=null;
});
page.addEventListener('dragend',()=>{dragId=null;document.querySelectorAll('.over').forEach(l=>l.classList.remove('over'))});
load();
