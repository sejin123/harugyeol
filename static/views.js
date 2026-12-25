import { icon, button, minutes, esc, tool } from './icons.js';
import { aggregate, seoulDay, seoulTime } from './metrics.js';
import { analyze, timeline, growth, requirements } from './insights.js';
import { stage, stageNames, shift, month, monday, elapsed } from './days.js';
import { evidence } from './report.js';
export const moods=['힘든 날','아쉬움','평온','좋음','신남'];
const labels='월화수목금토일'.split('');
const bar=(n,d)=>`<progress max="${d||1}" value="${n}"></progress>`;
const tag=(label,content,action='')=>`<section class="panel"><div class="row"><h2>${label}</h2>${action}</div>${content}</section>`;
const hint=t=>`<p class="muted hint">${t}</p>`;
const item=(k,v)=>`<div><small>${k}</small><strong>${v}</strong></div>`;
const link=(key,label,id='')=>button(key,label,'','link',id);
export const dueSoon=(data,days=1)=>aggregate(data).tasks.filter(t=>t.status!=='done'&&t.due_date<=shift(seoulDay(),days));
export function alertList(tasks){
  return tasks.map(t=>`<button type="button" class="deadline" data-task="${t.id}"><span>${esc(t.title)}</span><b class="${t.due_date<seoulDay()?'late':''}">${t.due_date}</b></button>`).join('')||hint('마감이 임박하거나 지난 할 일이 없습니다.');
}
export function dashboard(data,g,today,hero,rows){
  const entry=data.journal.find(j=>j.day===today),due=g.m.tasks.filter(t=>t.due_date===today);
  const todo=due.filter(t=>t.status!=='done');
  const others=g.m.tasks.filter(t=>t.due_date!==today&&t.status!=='done').sort((a,b)=>Math.abs(Date.parse(a.due_date)-Date.parse(today))-Math.abs(Date.parse(b.due_date)-Date.parse(today)));
  const soon=[...todo,...others,...due.filter(t=>t.status==='done')].slice(0,5);
  return hero+`<div class="strip">
    ${item('오늘 마감',`${due.length}개`)}${item('오늘 실행',minutes(g.days.get(today)||0))}
    ${item('전체 완료율',g.m.total?Math.round(g.m.done*100/g.m.total)+'%':'0%')}${item('연속 기록',g.streak+'일')}</div>
    <div class="columns"><div>
    ${tag(icon('list')+'오늘과 가까운 할 일',soon.length?soon.map(t=>rows(t)).join(''):hint('오늘 할 일을 추가하고 완료한 항목을 체크해 보세요.'),button('newTask','할 일 추가','plus','tint'))}
    ${grass(g,today,17)}
    </div><div>${garden(g)}
    ${tag(icon('book')+'하루 한 줄',entry?`<div class="noteBox"><b>${moods[entry.mood-1]}</b><p>${esc(entry.line)}</p></div>`:hint('오늘의 기분과 기억하고 싶은 한 줄을 남겨 보세요.'),button('journal',entry?'수정':'쓰기','edit','tint',today))}
    </div></div>`;
}
function grass(g,today,weeks){
  const first=shift(monday(today),-7*(weeks-1));
  return tag(icon('calendar')+'활동 잔디',`<div class="grass">${Array.from({length:weeks*7},(_,i)=>{
    const d=shift(first,i),n=g.days.get(d)||0,level=d>today?'future':n>=90?4:n>=45?3:n>=15?2:n?1:0;
    return `<button data-act="day" data-id="${d}" class="intensity i${level}" title="${d} · ${minutes(n)}" aria-label="${d} · ${minutes(n)}"></button>`;
  }).join('')}</div><div class="row legendline"><small>${first} ~ ${today}</small><span>0분 <i></i><i class="i1"></i><i class="i2"></i><i class="i3"></i><i class="i4"></i> 90분+</span></div>`,link('open','달력','calendar'));
}
function plant(level){
  return `<svg viewBox="0 0 190 160" class="plant" role="img" aria-label="성장 단계 ${level+1}">
    <ellipse cx="95" cy="143" rx="62" ry="7" fill="#ded7fe"/>
    <g stroke="#50466a" stroke-width="2.7" stroke-linejoin="round">
    <path d="M95 104Q95 77 94 ${76-level*12}" stroke="#478669" stroke-width="5" fill="none"/>
    ${Array.from({length:level+1},(_,i)=>`<g transform="translate(95 ${91-i*12}) scale(${i%2?-1:1} 1)">
      <path d="M0 0Q-36 3-39-27Q-6-30 0 0" fill="#76c5a0"/>
      <path d="M1-6Q3-33 35-32Q34-6 1-6" fill="#a5df99"/></g>`).join('')}
    ${level===4?'<circle cx="95" cy="20" r="15" fill="#ffa1ac"/><circle cx="95" cy="20" r="6" fill="#ffdb82"/>':''}
    <path d="M58 98H132L124 135Q122 143 112 143H78Q68 143 66 135Z" fill="#ffbe85"/>
    <rect x="53" y="91" width="84" height="14" rx="6" fill="#ffda9e"/>
    <path d="M89 125Q95 132 101 125" fill="none" stroke-linecap="round"/></g>
    <g fill="#4b3c65"><circle cx="78" cy="119" r="3"/><circle cx="112" cy="119" r="3"/></g>
    <path fill="#f6b947" d="M36 36l3 9 9 3-9 3-3 9-3-9-9-3 9-3zm114 26 3 7 7 3-7 3-3 7-3-7-7-3 7-3z"/></svg>`;
}
function garden(g){
  return tag(icon('leaf')+'나의 정원',`<div class="garden">${plant(g.plant)}<div><small>LEVEL ${g.level}</small>
    <h3>${['작은 새싹','돋아난 잎','튼튼한 줄기','푸른 나무','활짝 핀 꽃'][g.plant]}</h3>
    ${bar(g.xp%100,100)}<small>${g.xp} / ${g.level*100} XP</small></div></div>`,link('open','성장 기록','grow'));
}
export function growthPage(data,g,today){
  return `<div class="columns"><div>${grass(g,today,24)}
    ${tag(icon('flag')+'목표 달성 배지',`<div class="badges">${g.badges.map(([name,n,target,unit])=>`<article class="${n>=target?'earned':''}">${icon(n>=target?'check':'flag')}<b>${name}</b><small>${unit} ${n}/${target}</small></article>`).join('')}</div>`)}
    </div><div>${garden(g)}
    ${tag('경험치',`<h3 class="hint">${g.streak}일 연속 · ${g.xp} XP</h3>`+hint('할 일 완료 20 · 실행 기록 5 · 회고 15 · 일기 5 XP. 100 XP마다 레벨이 올라가요. 식물은 5, 50, 150, 300 XP에서 자랍니다.'))}
    </div></div>${tag(icon('book')+'기분과 한 줄 일기',data.journal.map(j=>`<div class="record"><small>${j.day}</small><b>${moods[j.mood-1]}</b><span class="grow">${esc(j.line)}</span>${tool('journal','일기 수정','edit',j.day)}${tool('deleteEntry','일기 삭제','trash',j.id)}</div>`).join('')||hint('아직 남긴 일기가 없어요.'),button('journal','오늘 쓰기','plus','tint',today))}`;
}
export function board(tasks){
  return `<div class="kanban">${Object.entries(stageNames).map(([key,name])=>{
    const items=tasks.filter(t=>stage(t)===key);
    return `<div class="lane" data-lane="${key}"><h3>${name} <small>${items.length}</small></h3>
      ${items.map(t=>`<article draggable="true" data-drag="${t.id}"><b>${esc(t.title)}</b>
      <small>${t.due_date} · ${minutes(t.expected_minutes)}</small><div class="row">
      <select data-stage="${t.id}" aria-label="상태 변경 · ${esc(t.title)}">${Object.entries(stageNames).map(([k,v])=>`<option value="${k}" ${k===key?'selected':''}>${v}</option>`).join('')}</select>
      ${tool('editTask','할 일 수정','edit',t.id)}</div></article>`).join('')||hint('여기로 이동')}
    </div>`;
  }).join('')}</div>`;
}
export function calendar(data,state,today){
  const d=state.date,weekly=state.calendar==='week',m=aggregate(data);
  const first=weekly?monday(d):monday(d.slice(0,7)+'-01');
  const days=Array.from({length:weekly?7:42},(_,i)=>shift(first,i));
  const list=m.tasks.filter(t=>t.due_date===d),logs=m.logs.filter(l=>seoulDay(l.started_at)===d);
  const move=n=>weekly?shift(d,n*7):month(d,n);
  const cell=day=>{
    const due=m.tasks.filter(t=>t.due_date===day);
    const style=(t)=>t.status==='done'?'finished':t.due_date<today?'overdue':'pending';
    return `<button data-act="selectDate" data-id="${day}" aria-pressed="${day===d}" class="calcell ${day===today?'today':''} ${!weekly&&day.slice(0,7)!==d.slice(0,7)?'outside':''}">
      <b>${Number(day.slice(-2))}</b>
      ${due.slice(0,weekly?6:2).map(t=>`<span class="${style(t)}">${esc(t.title)}</span>`).join('')}
      ${due.length>(weekly?6:2)?`<small>+${due.length-(weekly?6:2)}</small>`:''}</button>`;
  };
  const header=`<div class="row calctrl"><div class="inline">${tool('selectDate','이전','back',move(-1))}<h2>${weekly?first.slice(5)+' ~ '+days[6].slice(5):d.slice(0,4)+'년 '+Number(d.slice(5,7))+'월'}</h2>${tool('selectDate','다음','next',move(1))}</div>
    <div class="inline">${button('selectDate','오늘','','light',today)}${switcher('calUnit',state.calendar,{month:'월간',week:'주간'})}</div></div>`;
  return `<section class="panel">${header}<div class="calgrid">${labels.map(l=>`<small>${l}</small>`).join('')}${days.map(cell).join('')}</div>
    <div class="key"><span class="pending">예정</span><span class="finished">완료</span><span class="overdue">지연</span></div></section>
    ${tag(d+' · 할 일',list.map(t=>`<div class="record"><button data-act="toggle" data-id="${t.id}" class="tick ${t.status==='done'?'ticked':''}" aria-label="완료 전환">${t.status==='done'?icon('check'):''}</button><b class="grow">${esc(t.title)}</b><small>${esc(data.plans.find(p=>p.id===t.plan_id).title)}</small>${tool('editTask','수정','edit',t.id)}</div>`).join('')||hint('이날 마감하는 할 일이 없어요.'),button('dateTask','할 일 추가','plus','tint'))}
    ${tag('이날의 실행 기록',logs.map(l=>`<div class="record">${seoulTime(l.started_at).slice(11)}<b class="grow">${esc(m.tasks.find(t=>t.id===l.task_id).title)}</b>${minutes(l.actual_minutes)}</div>`).join('')||hint('이날의 실행 기록이 없어요.'),button('journal','일기','edit','tint',d))}`;
}
export const switcher=(action,active,items)=>`<div class="inline pills">${Object.entries(items).map(([k,v])=>`<button data-act="${action}" data-id="${k}" aria-pressed="${active===k}">${v}</button>`).join('')}</div>`;
export function clockText(timer){
  const n=timer?Math.floor(elapsed(timer)/1000):0;
  return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':');
}
export function focusPage(data,selection){
  const f=data.focus[0],tasks=aggregate(data).tasks.filter(t=>t.status!=='done');
  const choices=tasks.map(t=>`<option value="${t.id}" ${(f?.task_id||selection)===t.id?'selected':''}>${esc(data.plans.find(p=>p.id===t.plan_id).title)} · ${esc(t.title)}</option>`).join('');
  return `<section class="panel focusbox"><div class="eyeline">${icon('timer')}${f?f.running_since?'집중 중':'잠시 멈춤':'집중할 할 일을 골라 보세요'}</div>
    ${tasks.length?`<select id="focusTask" aria-label="집중할 할 일" ${f?'disabled':''}>${choices}</select>`:''}
    <div id="elapsed">${clockText(f)}</div>
    <div class="controls">${f?button('timer',f.running_since?'일시정지':'다시 시작',f.running_since?'pause':'play','light large',f.running_since?'pause':'resume')+
      button('timer','종료하고 저장','stop','primary large','finish'):
      tasks.length?button('timer','집중 시작','play','primary large','start'):button('newTask','할 일 추가','plus','primary large')}</div>
    ${f?button('cancelFocus','기록 없이 취소','','link'):''}
    ${hint('멈춘 시간을 제외하고 초 단위로 기록합니다. 회고에는 분 단위로 올림해 반영해요.')}
    </section>`;
}
export function analysisPage(data,p,state,m){
  const a=analyze(m), t=timeline(data,p.id,state.anchor,state.unit);
  const max=Math.max(1,...t.slots.map(s=>s.time));
  return `<section class="panel analytics">
    <div class="row"><h2>${icon('chart')}기간별 변화</h2>${switcher('period',state.unit,{week:'주간',month:'월간'})}</div>
    <div class="row calctrl"><div class="inline">${tool('anchor','이전 기간','back',t.previous)}<b>${t.start} ~ ${t.end}</b>${tool('anchor','다음 기간','next',t.next)}</div>
    ${button('periodPdf','기간 보고서 PDF','download','light')}</div>
    <div class="plot"><svg viewBox="0 0 680 144" role="img" aria-label="날짜별 실제 실행 시간과 마감 할 일 완료율">
      ${[0,1,2,3].map(i=>`<path d="M0 ${i*36+10}h680" stroke="currentColor" opacity=".09"/>`).join('')}
      ${t.slots.map((d,i)=>{
        const gap=680/t.slots.length,x=(i+.5)*gap,h=d.time/max*108,w=Math.min(30,gap*.62);
        return `<g><title>${d.day} · ${d.time}분 · 완료 ${d.done}/${d.total}</title>
        <rect x="${x-w/2}" width="${w}" y="${118-h}" height="${h}" rx="3" fill="var(--accent)" opacity=".8"/>
        <text fill="currentColor" x="${x}" y="138" font-size="12" text-anchor="middle">${Number(d.day.slice(-2))}</text></g>`;
      }).join('')}
      <polyline fill="none" stroke="#e78945" stroke-width="2.5" points="${t.slots.map((d,i)=>[(i+.5)*680/t.slots.length,118-d.rate*1.08].join(',')).join(' ')}"/>
      ${t.slots.map((d,i)=>`<circle cx="${(i+.5)*680/t.slots.length}" cy="${118-d.rate*1.08}" r="3" fill="#e78945"><title>${d.day} · ${d.rate}%</title></circle>`).join('')}
    </svg></div>
    <div class="key"><span class="pending">실행일 기준 ${minutes(t.activeMinutes)} · 최대 ${minutes(max===1&&!t.activeMinutes?0:max)}</span>
    <span class="overdue">마감일 기준 완료율 ${t.current.total?Math.round(t.current.done/t.current.total*100):0}%</span></div>
    ${button('applyPeriod','위 집계와 분석에도 이 기간 적용','calendar','link')}
    </section>
    <div class="columns"><div>
    ${tag(icon('pie')+'예상 시간 정확도 · '+(a.accuracy===null?'집계 전':a.accuracy+'%'),
    hint(`완료한 일 중 비교 가능한 ${a.completed}건에서 오차가 ±20% 이내인 비율입니다.`)+a.comparisons.slice(0,10).map(c=>`<div class="record"><b class="grow">${esc(c.task.title)}</b><span>${c.task.expected_minutes} → ${c.actual}분</span><b class="${c.diff>0?'late':''}">${c.diff>0?'+':''}${c.diff}분</b></div>`).join(''))}
    </div><div>${tag(icon('flag')+'막힘 사유',a.common.map(([v,n])=>`<div class="record"><span class="grow">${esc(v)}</span><b>${n}회</b></div>`).join('')||hint('기록한 막힘 사유가 없어요.'))}</div></div>
    ${tag(icon('leaf')+'기록으로 보는 다음 계획',a.notes.map(n=>`<p class="callout">${esc(n)}</p>`).join(''))}`;
}
export function reportPage(data,p,check){
  const ok=requirements(data,p.id).every(([,n,g])=>n>=g);
  return `<div class="report-actions row"><div><b>${ok?'데이터 수량 충족':'데이터 입력 필요'}</b>
    <p class="muted">${check?check.ok?'무결성 검사 정상':esc(check.problems.join(' · ')):'무결성 검사 대기'} · 내보내기 전에 기록을 확인하세요.</p></div>
    <div class="inline">${button('check','다시 검사','check','light')}${button('pdf','PDF 내보내기','download','primary')}${button('print','인쇄','','light')}</div></div>${evidence(data,p.id)}`;
}
export function settings(data,pref,check,account){
  const trash=[];
  for(const [key,k] of [['plans','계획'],['tasks','할 일'],['logs','실행 기록']]){
    for(const r of data[key].filter(i=>i.deleted_at)){
      const name=r.title||data.tasks.find(t=>t.id===r.task_id)?.title+' · '+seoulTime(r.started_at).replace('T',' ');
      trash.push(`<div class="record"><small>${k}</small><b class="grow">${esc(name)}</b>${button('restore','복원','history','light',key+'-'+r.id)}</div>`);
    }
  }
  return `<div class="columns"><div>
    ${tag(icon('moon')+'화면 설정',`<div class="row setting"><b>테마</b>${switcher('theme',pref('theme')||'light',{light:'라이트',dark:'다크'})}</div>
    <div class="row setting"><b>강조 색상</b>${switcher('color',pref('color')||'violet',{violet:'보라',teal:'초록',blue:'파랑',rose:'장미'})}</div>
    <div class="row setting"><b>마감 알림</b>${switcher('alert',pref('alert')||'1',{'0':'당일','1':'하루 전','3':'3일 전',off:'끄기'})}</div>
    <small>앱에서 마감이 가까운 일과 지연된 일을 알려 드려요. 화면과 알림 설정은 이 브라우저에 저장돼요.</small>`)}
    ${tag(icon('trash')+'휴지통',hint('계획이나 할 일을 먼저 복원하면 연결된 기록도 다시 보여요.')+(trash.join('')||hint('휴지통이 비어 있어요.')))}
    </div><div>${account}${tag(icon('download')+'백업과 복원',hint('한 줄 일기, 휴지통, 집중 상태와 5일 관찰까지 내보냅니다. JSON 파일은 안전한 곳에 보관하세요.')+`<a class="button primary setting" href="/api/export" download>JSON 내보내기</a>${button('chooseImport','JSON 불러오기','history','light wide')}<input id="importFile" type="file" accept=".json,application/json" hidden>${hint('하루결 2.0 백업도 불러올 수 있어요. 복원 시 현재 5일 관찰은 유지돼요.')}`)}
    ${tag(icon('check')+'데이터 무결성',hint(check?(check.ok?'연결 관계, 완료 상태, 날짜와 합계가 정상입니다.':esc(check.problems.join(' · '))):'저장된 기록의 연결과 시간을 검사합니다.')+button('check','무결성 검사','check','light'))}</div></div>`;
}
