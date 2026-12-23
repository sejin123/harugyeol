// YYYY-MM-DD fields are calendar dates. Only instants cross the UTC boundary.
const kst = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
export const seoulTime = (instant = Date.now()) => kst.format(new Date(instant)).replace(' ', 'T');
export const seoulDay = instant => seoulTime(instant).slice(0,10);
export const fromSeoul = local => new Date(local + ':00+09:00').toISOString();

export function aggregate(data, planId, start = '', end = '', today = seoulDay()) {
  const active = new Set(data.plans.filter(p=>!p.deleted_at).map(p=>p.id));
  const tasks = data.tasks.filter(t => !t.deleted_at && active.has(t.plan_id) && (!planId || t.plan_id === planId)
    && (!start || start <= t.due_date) && (!end || end >= t.due_date));
  const ids = new Set(tasks.map(t=>t.id));
  const logs = data.logs.filter(l=>!l.deleted_at && ids.has(l.task_id));
  const blockedIds = new Set(logs.filter(l=>l.reason.trim()).map(l=>l.task_id));
  const done = tasks.filter(t=>t.status==='done');
  const late = tasks.filter(t=>t.status!=='done' && t.due_date<today);
  const blocked = tasks.filter(t=>blockedIds.has(t.id));
  const expected = tasks.reduce((sum,t)=>sum+t.expected_minutes,0);
  const actual = logs.reduce((sum,l)=>sum+l.actual_minutes,0);
  return {total:tasks.length,done:done.length,late:late.length,blocked:blocked.length,
    expected,actual,delta:actual-expected, logs, tasks, sources:{total:tasks,done,late,blocked,expected:tasks,actual:logs,delta:tasks}};
}
