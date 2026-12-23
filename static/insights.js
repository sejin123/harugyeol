import { aggregate, seoulDay } from './metrics.js';
import { shift, monday, month } from './days.js';

export const sum=logs=>logs.reduce((n,l)=>n+l.actual_minutes,0);
export function timeline(data,planId,anchor,unit){
  const weekly=unit==='week',start=weekly?monday(anchor):anchor.slice(0,7)+'-01';
  const end=weekly?shift(start,6):shift(month(start,1),-1);
  const previous=weekly?shift(start,-7):month(start,-1);
  const next=shift(end,1);
  const all=aggregate(data,planId);
  const current=aggregate(data,planId,start,end);
  const slots=[];
  for(let day=start;day<=end;day=shift(day,1)){
    const due=all.tasks.filter(t=>t.due_date===day);
    const done=due.filter(t=>t.status==='done').length;
    const time=sum(all.logs.filter(l=>seoulDay(l.started_at)===day));
    slots.push({day,done,total:due.length,rate:due.length?Math.round(done*100/due.length):0,time});
  }
  return {start,end,previous,next,slots,current,activeMinutes:slots.reduce((n,d)=>n+d.time,0)};
}

export function analyze(model){
  const reasons=new Map(),spent=new Map();
  for(const log of model.logs){
    const reason=log.reason.trim();
    if(reason)reasons.set(reason,1+(reasons.get(reason)||0));
    spent.set(log.task_id,(spent.get(log.task_id)||0)+log.actual_minutes);
  }
  const common=[...reasons].sort((a,b)=>b[1]-a[1]);
  const comparisons=model.tasks.filter(t=>t.expected_minutes>0&&spent.has(t.id)).map(t=>{
    const actual=spent.get(t.id),diff=actual-t.expected_minutes;
    return {task:t,actual,diff,rate:Math.round(100*Math.abs(diff)/t.expected_minutes)};
  }).sort((a,b)=>b.diff-a.diff);
  const completed=comparisons.filter(c=>c.task.status==='done');
  const accuracy=completed.length?Math.round(completed.filter(c=>Math.abs(c.diff)<=c.task.expected_minutes*.2).length*100/completed.length):null;
  const top=completed[0];
  const notes=[];
  if(!model.total)notes.push('기간에 포함된 할 일이 없어요. 마감일 범위를 확인해 보세요.');
  else if(!model.logs.length)notes.push('실행 기록을 남기면 예상 시간과 차이를 비교할 수 있어요.');
  else if(!completed.length)notes.push('예상 시간과 실행 기록이 모두 있는 할 일을 완료하면 시간 예측을 분석해 드려요.');
  else if(top.diff>0)notes.push(`‘${top.task.title}’에 예상보다 ${top.diff}분 더 걸렸어요. 비슷한 일을 다시 계획한다면 ${top.actual}분을 잡아 보세요.`);
  else notes.push(`비교 가능한 완료 항목 ${completed.length}개를 모두 예상 시간 안에 마쳤어요. 다음 계획에도 이번 소요 시간을 참고하세요.`);
  if(common.length)notes.push(`‘${common[0][0]}’ 사유가 ${common[0][1]}회 기록됐어요. 다음에는 시작 전에 이 문제를 줄일 준비 단계를 추가해 보세요.`);
  if(model.late)notes.push(`마감일이 지난 ${model.late}개 중 하나를 골라 오늘 마칠 수 있는 단위로 나눠 보세요.`);
  return {comparisons,accuracy,common,notes,completed:completed.length};
}
export function growth(data,today=seoulDay()){
  const m=aggregate(data),days=new Map();
  for(const l of m.logs){
    const key=seoulDay(l.started_at);
    if(key<=today)days.set(key,(days.get(key)||0)+l.actual_minutes);
  }
  let streak=0;
  for(let d=days.has(today)?today:shift(today,-1);days.has(d);d=shift(d,-1))streak++;
  const reviews=data.reviews.filter(r=>data.plans.some(p=>!p.deleted_at&&p.id===r.plan_id)).length;
  const xp=m.done*20+m.logs.length*5+reviews*15+data.journal.length*5;
  const badges=[['첫걸음',m.logs.length,1,'실행 기록'],['꾸준한 하루',streak,3,'연속 기록일'],['마무리의 힘',m.done,5,'완료한 일'],
    ['한 시간 몰입',m.actual,60,'실행 분'],['돌아보기',reviews,1,'저장한 회고'],['마음 기록',data.journal.length,7,'한 줄 일기']];
  return {m,days,streak,reviews,xp,level:1+Math.floor(xp/100),badges,plant:xp>=300?4:xp>=150?3:xp>=50?2:xp>0?1:0};
}

export function requirements(data,planId){
  const m=aggregate(data,planId);
  return [['계획',Number(!!data.plans.find(p=>p.id===planId&&!p.deleted_at)),1],['할 일',m.total,5],['실행 기록',m.logs.length,3],['회고 실제 시간(분)',m.actual,1]];
}
