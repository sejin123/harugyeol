import { esc, minutes } from './icons.js';
import { aggregate, seoulTime, seoulDay } from './metrics.js';
import { analyze, requirements, timeline } from './insights.js';

const table=(headers,rows)=>`<table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(cells=>`<tr>${cells.map(c=>`<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
export function evidence(data,planId,start='',end=''){
  const p=data.plans.find(p=>p.id===planId&&!p.deleted_at);
  if(!p)return '<p>계획을 먼저 선택하세요.</p>';
  const m=aggregate(data,p.id,start,end),insight=analyze(m);
  const reviews=data.reviews.filter(r=>r.plan_id===p.id);
  const names=new Map(m.tasks.map(t=>[t.id,t.title]));
  const goals=requirements(data,p.id);
  const period=start&&end?timeline(data,p.id,start,(Date.parse(end)-Date.parse(start))/86400000===6?'week':'month'):null;
  return `<article class="paper">
    <div class="report-top"><b>하루결 2.0 &nbsp; / &nbsp; PLAN · DO · SEE</b><span>${seoulDay()} · 서울</span></div>
    <h1>${esc(p.title)}</h1><p>${esc(p.purpose)}</p>
    <p>계획 #${p.id} &nbsp; ${p.start_date} ~ ${p.target_date} &nbsp; | &nbsp; 마감일 ${start||'처음'} ~ ${end||'끝'}</p>
    ${!start&&!end?`<h3>과제 데이터 기준</h3><div class="criteria">${goals.map(([k,n,g])=>`<span>${k} ${n} / ${g} · ${n>=g?'충족':'미달'}</span>`).join('')}</div>`:''}
    <h3>01 &nbsp; 계획과 할 일</h3>
    ${table(['ID','할 일','마감일','상태','예상'],m.tasks.map(t=>[t.id,t.title,t.due_date,t.status==='done'?'완료':m.sources.late.includes(t)?'지연':t.doing?'진행':'대기',minutes(t.expected_minutes)]))}
    <h3>02 &nbsp; 실행 기록</h3>
    ${table(['ID','할 일','시작 시각','실제','막힌 이유'],m.logs.map(l=>[l.id,names.get(l.task_id),seoulTime(l.started_at).replace('T',' '),minutes(l.actual_minutes),l.reason||'–']))}
    <h3>03 &nbsp; 회고</h3>
    <div class="totals">할 일 ${m.total}개 · 완료 ${m.done}개 · 지연 ${m.late}개 · 막힘 ${m.blocked}개<br>
      예상 ${minutes(m.expected)} · 실제 ${minutes(m.actual)} · 차이 ${m.delta>0?'+':''}${minutes(m.delta)}</div>
    ${insight.notes.map(n=>`<p>${esc(n)}</p>`).join('')}
    ${period?`<h3>04 &nbsp; 기간별 변화</h3><p>실행일 기준 ${minutes(period.activeMinutes)} · 마감일 기준 완료율 ${m.total?Math.round(100*m.done/m.total):0}%</p>
    ${table(['날짜','마감한 일 중 완료','완료율','실행 시간'],period.slots.filter(d=>d.total||d.time).map(d=>[d.day,d.done+' / '+d.total,d.total?d.rate+'%':'–',minutes(d.time)]))}`:''}
    ${!start&&!end&&reviews.length?`<h3>저장한 회고와 개선점</h3>${reviews.map(r=>`<p>${r.as_of} · ${esc(r.note)}<br>다음 계획 &nbsp; ${esc(r.improvement)}</p>`).join('')}`:''}
  </article>`;
}
