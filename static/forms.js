import { esc, icon, tool, button, priority, minutes, dates } from './icons.js';
import { seoulDay, seoulTime, fromSeoul } from './metrics.js';

export const editor=document.querySelector('#editor');
const value=(name,v,max=120,required=true)=>`<input name="${name}" value="${esc(v)}" maxlength="${max}" ${required?'required':''}>`;
const dateField=(name,v)=>`<input type="date" name="${name}" value="${v}" min="1000-01-01" max="9999-12-31" required>`;
const duration=(v,name='expected_minutes')=>`<input name="${name}" type="number" min="${name==='actual_minutes'?1:0}" max="${name==='actual_minutes'?1440:999999}" value="${v}" required>`;
const importance=(n=2)=>`<select name="priority">${[1,2,3].map(i=>`<option value="${i}" ${n===i?'selected':''}>${priority[i]}</option>`).join('')}</select>`;
export function show(title,html,submitLabel,save){
  editor.innerHTML=`<div class="dialog-head"><h2 id="dialogTitle">${title}</h2>${tool('close','닫기','close','')}</div>
    <form>${html}<div class="error" role="alert" hidden></div>
    <div class="actions">${button('close',save?'취소':'닫기')}${save?`<button class="primary" type="submit">${submitLabel}</button>`:''}</div></form>`;
  const form=editor.querySelector('form');
  editor.querySelectorAll('[data-act="close"]').forEach(b=>b.onclick=()=>editor.close());
  const error=form.querySelector('.error');
  form.onsubmit=async e=>{
    e.preventDefault();
    if(!save || form.dataset.busy)return;
    form.dataset.busy='1';
    form.querySelector('[type=submit]').disabled=true;
    error.hidden=true;
    try{
      const d=Object.fromEntries(new FormData(form));
      for (const key of ['expected_minutes','actual_minutes','priority','task_id','perTask']) if(key in d)d[key]=Number(d[key]);
      await save(d);
      if(form.isConnected)editor.close();
    }catch(err){
      error.hidden=false;
      error.textContent=err.message;
      error.scrollIntoView({block:'nearest'});
    }finally{
      delete form.dataset.busy;
      form.querySelector('[type=submit]').disabled=false;
    }
  };
  editor.showModal();
  editor.scrollTop=0;
  return form;
}
export function planForm(p,source,save){
  const today=seoulDay();
  const week=new Date(Date.parse(today)+6*86400000).toISOString().slice(0,10);
  show(p?'계획 수정':'새 계획 만들기',`
    ${source?`<div class="callout">지난 회고에서 가져온 개선점<br><b>${esc(source.improvement)}</b></div>`:''}
    <label>계획 이름${value('title',p?.title)}</label>
    <div class="pair"><label>시작일${dateField('start_date',p?.start_date||today)}</label><label>종료일${dateField('target_date',p?.target_date||week)}</label></div>
    <label>성공 기준<textarea name="purpose" maxlength="500" rows="2" placeholder="어떤 결과가 나오면 성공인가요?" required>${esc(p?.purpose)}</textarea></label>
    <div class="pair"><label>우선순위${importance(p?.priority)}</label><label>계획 예상 시간 (분)${duration(p?.expected_minutes??0)}</label></div>
    ${p?'':`<div class="batch"><label>할 일 한 번에 추가 <small>선택</small>
      <textarea name="bulk" rows="4" placeholder="한 줄에 하나씩 입력하세요."></textarea></label>
      <label>각 할 일의 예상 시간 (분)${duration(0,'perTask')}</label>
      <small>마감일은 계획 종료일로 설정돼요. 각 할 일에서 따로 수정할 수 있어요.</small></div>`}`,
    '계획 저장',d=>{
      const {bulk,perTask,...fields}=d;
      if(!p)fields.tasks=bulk.split('\n').map(x=>x.trim()).filter(Boolean).map(title=>({
        title,expected_minutes:perTask,priority:d.priority,due_date:d.target_date,tag:''
      }));
      if(source)fields.source_review_id=source.id;
      return save(fields);
    });
}

export function taskForm(t,p,save,due=p.target_date){
  show(t?'할 일 수정':'할 일 추가',`<small>계획 · ${esc(p.title)}</small><label>할 일 이름${value('title',t?.title)}</label>
    <div class="pair"><label>마감일${dateField('due_date',t?.due_date||due)}</label>
    <label>예상 시간 (분)${duration(t?.expected_minutes??0)}</label></div>
    <div class="pair"><label>우선순위${importance(t?.priority??p.priority)}</label>
    <label>태그 (선택)${value('tag',t?.tag,40,false)}</label></div>
    ${t?(t.repeat_rule?'<small>반복 일정 중 이 항목만 수정합니다.</small>':''):`<div class="pair">
      <label>반복 주기<select name="repeat_rule"><option value="">반복 안 함</option><option value="daily">매일</option><option value="weekly">매주</option><option value="monthly">매월</option></select></label>
      <label>반복 종료일${dateField('repeat_until',due>p.target_date?due:p.target_date)}</label></div>
      <small>마감일부터 종료일까지 각각 할 일을 만듭니다. 최대 366개까지 만들 수 있어요.</small>`}`,
    '할 일 저장',d=>save({...d,plan_id:p.id}));
}

export function logForm(log,tasks,tid,save){
  const form=show(log?'실행 기록 수정':'실행 기록 추가',`
    <label>연결할 할 일<select name="task_id" required>${tasks.map(t=>`<option value="${t.id}" ${t.id===(log?.task_id||tid)?'selected':''}>${esc(t.title)}</option>`).join('')}</select></label>
    <div class="pair time"><label>시작 시각 (서울)<input type="datetime-local" name="local" value="${seoulTime(log?.started_at??Date.now()-30*60000)}" required></label>
    <label>실제 소요 (분)${duration(log?.actual_minutes??30,'actual_minutes')}</label></div>
    <output class="end"></output>
    <label>실행 메모 (선택)<textarea rows="3" name="note" maxlength="1500">${esc(log?.note)}</textarea></label>
    <label>막힌 이유 (선택)${value('reason',log?.reason,500,false)}</label>
    <small>막힘이 없으면 비워 두세요. 할 일 완료는 목록에서 따로 체크해요.</small>`,
    '기록 저장',({local,...d})=>save(local?{...d,started_at:fromSeoul(local)}:d));
  const updateEnd=()=>{
    const {local,actual_minutes}=form.elements;
    form.querySelector('output').textContent=local.validity.valid && actual_minutes.validity.valid ?
      '종료 시각  ·  '+seoulTime(Date.parse(fromSeoul(local.value))+Number(actual_minutes.value)*60000).replace('T',' ')+' (서울)':'시작 시각과 소요 시간을 입력하세요.';
  };
  if(log?.focus_seconds){
    for(const key of ['task_id','local','actual_minutes'])form.elements[key].disabled=true;
    form.querySelector('output').textContent='집중 기록은 시간과 할 일이 고정됩니다. 메모와 막힘 사유만 수정할 수 있어요.';
    return;
  }
  form.oninput=updateEnd;
  updateEnd();
}
export function reviewForm(plan_id,start_date,end_date,m,save){
  show('회고 작성',`<div class="callout">완료 ${m.done}/${m.total}개 · 예상 ${minutes(m.expected)} · 실제 ${minutes(m.actual)}</div>
    <label>돌아보기 (선택)<textarea name="note" rows="4" maxlength="1500" placeholder="계획과 실제가 달랐던 이유는 무엇인가요?"></textarea></label>
    <label>다음 계획에 반영할 점<textarea name="improvement" rows="3" maxlength="500" required></textarea></label>`,
    '회고 저장',d=>save({...d,plan_id,start_date,end_date}));
}
export function history(p,versions){
  const items=[p,...versions.filter(v=>v.plan_id===p.id)];
  show('계획 수정 이력',items.map((v,i)=>`<article class="history"><small>${i?'이전 버전':'현재 계획'} · ${seoulTime(v.updated_at).replace('T',' ')}</small>
    <h3>${esc(v.title)}</h3><p>${esc(v.purpose)}</p><small>${dates(v.start_date,v.target_date)} · 우선순위 ${priority[v.priority]} · ${minutes(v.expected_minutes)}</small></article>`).join(''));
}
