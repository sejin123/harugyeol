export function shift(day,n){
  return new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
}
export function month(day,n){
  const d=new Date(day);
  const end=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+n+1,0));
  end.setUTCDate(Math.min(d.getUTCDate(),end.getUTCDate()));
  return end.toISOString().slice(0,10);
}
export const monday=day=>shift(day,-((new Date(day).getUTCDay()+6)%7));
export function occurrence(day,rule,i){
  return rule==='monthly'?month(day,i):shift(day,i*(rule==='weekly'?7:1));
}
export function elapsed(timer,now=Date.now()){
  return timer.elapsed_ms+(timer.running_since?Math.max(0,now-Date.parse(timer.running_since)):0);
}
export const stage=t=>t.status==='done'?'done':t.doing?'doing':'todo';
export const stageNames={todo:'대기',doing:'진행 중',done:'완료'};
export const recurrence={daily:'매일',weekly:'매주',monthly:'매월'};
