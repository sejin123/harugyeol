import { seoulDay, seoulTime } from './metrics.js';
import { esc, icon } from './icons.js';

// The server stores these rules at the start, alongside the question and first plan.
export const observationProtocol = {
  metric: '하루 실제 실행 시간',
  unit: '분',
  timeZone: 'Asia/Seoul',
  weekStartsOn: '월요일',
  summary: '서울 기준(주 시작 월요일), 시작일이 오늘인 완료 실행 기록의 실제 시간을 합산한다. 삭제 항목은 제외한다. 직접 입력은 정수 분, 타이머는 건별 초÷60 올림. 누락일은 0으로 채우지 않고 제외한다. 중복·시간 겹침·시간 오류·하루 1,440분 초과는 확정하지 않는다. 1~2일차와 3~5일차의 합계÷일수를 비교한다. 차이는 변경 후 평균−변경 전 평균이며 마지막에 소수 첫째 자리로 반올림한다.',
  calculation: [
    '서울 시간으로 실행을 시작한 날짜에 집계해요. 자정을 넘겨 마친 기록은 어느 날에도 넣지 않아요. 한 주는 월요일부터예요.',
    '모든 계획에서 그날 마친 실행 기록의 실제 시간을 더해요. 삭제한 계획·할 일·기록과 예상 시간은 제외해요.',
    '직접 입력한 시간은 정수 분을 쓰고, 집중 타이머는 기록마다 실제 집중 초를 60으로 나눠 분 단위로 올려요.',
    '기록이 없는 날은 0분으로 채우지 않고 건너뛰어요. 연속된 날짜일 필요는 없고, 지난 날짜를 나중에 확정할 수 없어요.',
    '같은 기록을 두 번 쓰거나 같은 할 일의 시작 시각이 중복되면 확정할 수 없어요. 시간이 겹칠 때도 먼저 확인해 주세요.',
    '종료 전인 기록, 소요 시간이 맞지 않는 기록, 하루 합계가 1~1,440분을 벗어난 날은 확정을 보류해요.',
    '2일차를 마치고 3일차 실행 전에 계획 규칙 하나만 바꿔요. 변경 전 실행이 섞인 날은 3일차로 쓰지 않아요.',
    '변경 전 이틀과 변경 후 사흘에 같은 식을 써요. 평균은 합계 ÷ 일수, 차이는 변경 후 평균 − 변경 전 평균이에요. 중간값은 그대로 두고 결과만 소수 첫째 자리로 반올림해요.'
  ]
};

function observationDurationValid(log) {
  const elapsedMs = Date.parse(log.ended_at) - Date.parse(log.started_at);
  const minutes = log.actual_minutes;
  if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 1440 || !(elapsedMs >= 0)) return false;
  const seconds = log.focus_seconds;
  if (seconds == null) return elapsedMs === minutes * 60000;
  // The timer discards fractional seconds, with a minimum recorded duration of one second.
  return Number.isSafeInteger(seconds) && seconds > 0 && Math.ceil(seconds / 60) === minutes &&
    (seconds === 1 || seconds * 1000 <= elapsedMs);
}

// Both the preview and the write use this calculation. The write always reads the
// account's current logs anew and supplies the server clock.
export function observationPreview(observation, data, now) {
  const date = seoulDay(now);
  const { days, change } = observation;
  if (days.length >= 5) return { error: '5일차까지 모두 확정했어요.' };
  if (days.at(-1)?.date >= date) return { error: '오늘 기록은 이미 확정했어요. 서울 날짜가 바뀌면 다음 일차를 남겨 주세요.' };
  if (days.length === 2 && !change) return { error: '3일차를 시작하기 전에 계획 규칙을 한 번 바꿔 주세요.' };
  if (data.focus?.length) return { error: '진행 중인 집중 타이머를 먼저 종료해 주세요.' };

  const planIds = new Set(data.plans.filter(p => !p.deleted_at).map(p => p.id));
  const plansByTask = new Map(data.tasks.filter(t => !t.deleted_at && planIds.has(t.plan_id)).map(t => [t.id, t.plan_id]));
  const used = new Set(days.flatMap(d => d.logs.map(l => l.id)));
  const starts = new Set();
  const logs = [];
  let minutes = 0;
  for (const log of data.logs) {
    if (log.deleted_at || !plansByTask.has(log.task_id)) continue;
    const { id, task_id, started_at, ended_at, actual_minutes, focus_seconds } = log;
    const start = Date.parse(started_at);
    if (!Number.isFinite(start)) return { error: '실행 기록 #' + id + '의 시작 시각을 확인해 주세요.' };
    if (seoulDay(start) !== date) continue;
    if (change && start < Date.parse(change.changed_at)) {
      return { error: '오늘은 규칙을 바꾸기 전의 실행이 있어요. 다음 날짜부터 변경한 규칙으로 기록해 주세요.' };
    }
    if (Date.parse(ended_at) > new Date(now).getTime()) {
      return { error: '실행 기록 #' + id + '의 종료 시각이 지나면 새로고침해 주세요.' };
    }
    if (!observationDurationValid(log)) {
      return { error: '실행 기록 #' + id + '의 실제 시간과 시작·종료 시각을 확인해 주세요.' };
    }
    const key = task_id + '/' + start;
    if (used.has(id) || starts.has(key)) {
      return { error: '실행 기록 #' + id + '이 중복돼요. 같은 기록이나 시작 시각을 두 번 쓸 수 없어요.' };
    }
    used.add(id);
    starts.add(key);
    minutes += actual_minutes;
    logs.push({ id, task_id, plan_id: plansByTask.get(task_id), started_at, ended_at, actual_minutes, focus_seconds: focus_seconds ?? null });
  }
  if (!logs.length) return { error: '오늘 마친 실행 기록이 없어요. 할 일을 실행한 뒤 시간을 기록해 주세요.' };
  if (minutes > 1440) return { error: '실행 시간이 하루 1,440분을 넘어요. 기록을 확인해 주세요.' };
  logs.sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  for (let i = 1; i < logs.length; i++) {
    if (Date.parse(logs[i].started_at) < Date.parse(logs[i-1].ended_at)) {
      return { error: '실행 기록 #' + logs[i-1].id + '과 #' + logs[i].id + '의 시간이 겹쳐요. 기록을 확인해 주세요.' };
    }
  }
  return { day: days.length + 1, date, minutes, logs };
}

export function compareObservation(days) {
  if (days.length !== 5) return null;
  function period(rows) {
    const values = rows.map(d => d.minutes);
    const total = values.reduce((sum, value) => sum + value, 0);
    return { values, total, average: total / rows.length };
  }
  const before = period(days.slice(0, 2));
  const after = period(days.slice(2));
  return { before, after, all: period(days), difference: after.average - before.average };
}

const observationDefaults = {
  question: '첫 집중 시간의 계획을 바꾸면 하루 실제 실행 시간은 어떻게 달라질까?',
  rule: '매일 첫 할 일에 25분을 배정한다.'
};

function observedTime(stamp) {
  return seoulTime(stamp).replace('T', ' ') + new Date(stamp).toISOString().slice(16, 19);
}

function observationEquation(period) {
  return `${period.values.join(' + ')} = ${period.total}분 · ${period.total} ÷ ${period.values.length} = ${period.average.toFixed(1)}분`;
}

function observationDifference(result) {
  const { before, after, difference } = result;
  return `(${after.total} ÷ 3) − (${before.total} ÷ 2) = ${difference > 0 ? '+' : ''}${difference.toFixed(1)}분`;
}

function observationReference(d) {
  return `${d.day}일차 · ${observedTime(d.confirmed_at)} 확정 · ${d.minutes}분 · 기록 ${d.log_ids.map(id => '#' + id).join(', ')}`;
}

// Only the observation fields below can be copied. Task names, execution memos,
// journal entries and account details stay out of the course portal text.
export function observationNotes(observation) {
  const { question, rule, started_at, metric, unit, change, days, summary } = observation;
  const fields = [
    ['5일 동안 답할 관찰 질문', question],
    ['측정 지표', metric],
    ['측정 단위', unit],
    ['집계·계산 규칙', summary],
    ['변경 전 계획 규칙', rule]
  ];
  const notes = [{
    key: 'start', title: '5일 관찰 시작', stamp: started_at,
    fields, text: fields.map(([name, value]) => name + ' · ' + value).join('\n')
  }];
  for (const d of days) {
    notes.push({
      key: 'day' + d.day, title: d.day + '일차', stamp: d.confirmed_at,
      text: [
        `관찰 날짜 · ${d.date} (서울)`,
        `${metric} · ${d.minutes}${unit}`,
        `계획 규칙 · ${d.day < 3 ? rule : change.rule}`,
        `실행 근거 · ${d.logs.map(l => '#' + l.id + ' ' + l.actual_minutes + '분').join(' + ')}`,
        d.note && '관찰 메모 · ' + d.note
      ].filter(Boolean).join('\n')
    });
    if (d.day === 2 && change) {
      notes.push({
        key: 'change', title: '규칙 1회 변경', stamp: change.changed_at,
        text: [
          '변경 전 · ' + rule,
          '변경 후 · ' + change.rule,
          '변경 이유 · ' + change.reason,
          ...change.references.map(observationReference)
        ].join('\n')
      });
    }
  }
  const result = compareObservation(days);
  if (result) {
    notes.push({
      key: 'result', title: '변경 전후 비교', stamp: days[4].confirmed_at,
      text: [
        question, metric + ' (' + unit + ')', summary,
        '관찰 시작 · ' + observedTime(started_at) + ' (서울)',
        ...days.map(d => `${d.day}일차 · ${d.date} · ${d.minutes}분`),
        '계획 규칙 · ' + rule + ' → ' + change.rule,
        '변경 시각 · ' + observedTime(change.changed_at) + ' (서울)',
        '변경 이유 · ' + change.reason,
        ...change.references.map(d => '변경 근거 · ' + observationReference(d)),
        '변경 전 1~2일차 · ' + observationEquation(result.before),
        '변경 후 3~5일차 · ' + observationEquation(result.after),
        '평균 차이 · ' + observationDifference(result),
        '5일 전체 · ' + observationEquation(result.all)
      ].join('\n')
    });
  }
  return notes.map(item => ({
    ...item, text: item.title + ' · ' + observedTime(item.stamp) + ' (서울)\n' + item.text
  }));
}

function observationTrack(days, started) {
  return `<ol class="obs-track" aria-label="일차별 관찰 현황">${Array.from({ length: 5 }, (_, i) => {
    const day = days[i];
    const next = i === days.length && started;
    return `<li class="${day ? 'obs-done' : ''}" ${next ? 'aria-current="step"' : ''}>
      <span>${i + 1}일차</span>
      <strong>${day ? day.minutes + '분' : next ? '다음' : '대기'}</strong>
      <small>${day ? esc(day.date.slice(5).replace('-', '.')) : i < 2 ? '변경 전' : '변경 후'}</small>
    </li>`;
  }).join('')}</ol>`;
}

function observationRules(protocol) {
  return `<details class="obs-rules">
    <summary>집계·계산 규칙 자세히 보기</summary>
    <ul>${protocol.calculation.map(rule => `<li>${esc(rule)}</li>`).join('')}</ul>
  </details>`;
}

function observationForm(action, fields, label) {
  return `<form id="observation-${action}" data-observe="${action}">${fields}
    <div role="alert" class="error" hidden></div>
    <button type="submit" class="primary large">${icon(action === 'change' ? 'edit' : action === 'start' ? 'flag' : 'check')}${label}</button>
  </form>`;
}

function observationSetup() {
  return `<section class="panel">
    <h2>${icon('flag')}관찰 기준 정하기</h2>
    <p class="obs-hint">내가 시도할 계획에 맞춰 두 문장을 다듬어 주세요. 시작하면 질문과 계산 기준이 고정돼요.</p>
    ${observationForm('start', `
      <label>5일 동안 답할 관찰 질문<textarea name="question" rows="2" required maxlength="200">${esc(observationDefaults.question)}</textarea></label>
      <div class="obs-measure">
        <div><small>측정 지표</small><b>${observationProtocol.metric}</b></div>
        <div><small>측정 단위</small><b>시간(분)</b></div>
      </div>
      <div><b>집계·계산 규칙</b><p class="obs-hint">${esc(observationProtocol.summary)}</p>${observationRules(observationProtocol)}</div>
      <label>변경 전 계획 규칙<textarea name="rule" rows="2" required maxlength="200">${esc(observationDefaults.rule)}</textarea></label>
    `, '5일 관찰 시작')}
  </section>`;
}

function observationLogList(logs) {
  return `<ul class="obs-logs">${logs.map(l => `<li>
    <div><b>기록 #${esc(l.id)}</b> · 할 일 #${esc(l.task_id)} · 계획 #${esc(l.plan_id)}
      <small>${observedTime(l.started_at)} ~ ${observedTime(l.ended_at).slice(11)}
        ${l.focus_seconds ? ' · 집중 ' + esc(l.focus_seconds) + '초' : ''}</small></div>
    <b>${esc(l.actual_minutes)}분</b>
  </li>`).join('')}</ul>`;
}

function observationChange(obs) {
  return `<section class="panel">
    <h2>${icon('edit')}계획 규칙 바꾸기</h2>
    <p class="obs-hint">두 기록을 함께 보고 3일차 실행 전에 한 번만 바꿔 주세요. 변경 시각과 두 근거가 함께 저장돼요.</p>
    ${obs.days.map(d => `<p class="obs-ref">${esc(observationReference({ ...d, log_ids: d.logs.map(l => l.id) }))}</p>`).join('')}
    <p class="obs-hint">변경 전 · ${esc(obs.rule)}</p>
    ${observationForm('change', `
      <label>변경 후 계획 규칙<textarea name="rule" rows="2" required maxlength="200" placeholder="한 가지 행동을 어떻게 바꿀까요?"></textarea></label>
      <label>변경 이유<textarea name="reason" required rows="3" maxlength="500" placeholder="첫 이틀의 실행 시간을 보고 알게 된 점을 적어 주세요."></textarea></label>
    `, '규칙 1회 변경')}
  </section>`;
}

function observationToday(obs, data) {
  if (obs.days.length === 2 && !obs.change) return observationChange(obs);
  const now = data.serverNow;
  const today = now && seoulDay(now);
  const confirmed = obs.days.at(-1)?.date === today;
  const next = obs.days.length + 1;
  const preview = now ? observationPreview(obs, data, now) : { error: '서버의 서울 날짜를 확인하려면 새로고침해 주세요.' };
  return `<section class="panel">
    <div class="row"><h2>${icon('calendar')}${confirmed ? '오늘 기록 완료' : next + '일차 기록'}</h2>
      <button type="button" class="link" data-act="retry">${icon('history')}새로고침</button>
    </div>
    <p class="obs-hint">${today || ''} · 서울 기준 · 모든 계획</p>
    <p class="obs-current"><b>${obs.change ? '변경 후' : '변경 전'} 계획 규칙</b> ${esc(obs.change?.rule ?? obs.rule)}</p>
    ${preview.error ? `<p class="obs-hint">${esc(preview.error)}</p>` : `
      <div class="row obs-sum"><b>하루 실제 실행 시간</b><strong>${preview.minutes}분</strong></div>
      ${observationLogList(preview.logs)}
      ${observationForm('day', `
        <label>오늘의 관찰 메모 (선택)<textarea name="note" rows="2" maxlength="500" placeholder="계획 규칙을 어떻게 적용했나요?"></textarea></label>
        <p class="obs-hint">오늘 실행을 모두 마치고 확정하세요. 확정 뒤 추가하거나 수정한 기록은 오늘 수치에 반영되지 않아요.</p>
      `, next + '일차 확정')}
    `}
    ${confirmed ? '' : `<div class="inline obs-links"><a class="button light" href="#plan">계획 관리</a>
      <a class="button light" href="#focus">집중 모드</a><a class="button light" href="#do">실행 기록</a></div>`}
  </section>`;
}

function observationComparison(result) {
  return `<section class="panel">
    <h2>${icon('chart')}변경 전후 비교</h2>
    <p class="obs-hint">하루 실제 실행 시간 · 분</p>
    <div class="obs-measure">
      <div><small>변경 전 · 1~2일차 평균</small><strong>${result.before.average.toFixed(1)}분</strong></div>
      <div><small>변경 후 · 3~5일차 평균</small><strong>${result.after.average.toFixed(1)}분</strong></div>
    </div>
    <dl class="obs-math">
      <dt>변경 전</dt><dd>${observationEquation(result.before)}</dd>
      <dt>변경 후</dt><dd>${observationEquation(result.after)}</dd>
      <dt>평균 차이</dt><dd>${observationDifference(result)}</dd>
      <dt>5일 전체</dt><dd>${observationEquation(result.all)}</dd>
    </dl>
    <p class="obs-hint">두 평균은 반올림하기 전에 뺐어요. 짧은 관찰이라 다른 요인도 결과에 영향을 줬을 수 있어요.</p>
    <form id="observation-check">
      <h3>손계산과 대조하기</h3>
      <p class="obs-hint">다섯 날의 값을 직접 더한 뒤 5로 나눠 보세요. 입력값과 확인 결과는 이 화면에서만 보여요.</p>
      <div class="pair">
        <label>5일 합계 (분)<input type="number" required name="total" min="0" step="1" inputmode="numeric"></label>
        <label>하루 평균 (분)<input type="number" required name="average" min="0" step="0.1" inputmode="decimal"></label>
      </div>
      <button type="submit" class="primary">합계와 평균 확인</button>
      <output aria-live="polite"></output>
    </form>
  </section>`;
}

function observationHistory(obs) {
  return `<section class="panel">
    <h2>${icon('history')}관찰 기준과 확정 기록</h2>
    <p class="obs-hint">${esc(obs.question)}</p>
    <p class="obs-current"><b>변경 전</b> ${esc(obs.rule)}</p>
    ${obs.change ? `<p class="obs-current"><b>변경 후</b> ${esc(obs.change.rule)}</p>
      <p class="obs-hint">${observedTime(obs.change.changed_at)} 변경 · ${esc(obs.change.reason)}</p>` : ''}
    ${observationRules(obs)}
    ${obs.days.map(d => `<details class="obs-evidence">
      <summary>${d.day}일차 · ${esc(d.date)} · ${d.minutes}분</summary>
      <p class="obs-hint">${observedTime(d.confirmed_at)} 확정 · ${d.day < 3 ? '변경 전' : '변경 후'}</p>
      ${observationLogList(d.logs)}
      ${d.note ? `<p class="obs-hint">${esc(d.note)}</p>` : ''}
    </details>`).join('')}
  </section>`;
}

function observationPortal(obs) {
  const notes = obs ? observationNotes(obs) : [];
  return `<aside class="panel obs-portal">
    <h2>${icon('file')}과정 기록 남기기</h2>
    <p class="obs-hint">과제 포털의 ‘과정 기록 남기기’에 직접 옮겨 주세요. 하루결에서 자동으로 전송하지 않아요.</p>
    <ol class="obs-guide">
      <li>‘5일 관찰 시작’을 포털에 남기면 7번 승인 전에도 <b>8번 과제</b>가 열려요.</li>
      <li>8번을 진행하며 하루에 한 번씩 기록하세요. 2일차를 남긴 뒤, 3일차 실행 전에 규칙을 한 번 바꿔요.</li>
      <li><b>포털에 ‘5일차’까지 남긴 뒤 7번을 제출하세요.</b> 먼저 제출하면 남은 과정 기록을 쓸 수 없어요.</li>
    </ol>
    ${notes.length ? `<p class="obs-hint">공유할 질문과 규칙, 메모를 확인한 뒤 복사하세요.</p>` : ''}
    ${notes.map((note, index) => `<div class="obs-process">
      <div class="row"><b>${note.title}</b>
        <button type="button" class="tint" data-process-copy="${note.key}" aria-label="${note.title} 복사">복사</button>
      </div>
      <small>${observedTime(note.stamp)} · 서울</small>
      <details ${index === notes.length - 1 ? 'open' : ''}>
        <summary>${note.fields ? '포털 항목별 복사' : '복사 내용 보기'}</summary>
        ${note.fields ? note.fields.map(([name, value], i) => `<div class="obs-field">
          <div class="row"><b>${name}</b><button type="button" class="link" data-field-copy="${i}" aria-label="${name} 복사">복사</button></div>
          <p>${esc(value)}${i === 2 ? ' · 포털에서 시간(분) 선택' : ''}</p>
        </div>`).join('') : `<p class="obs-text">${esc(note.text)}</p>`}
      </details>
    </div>`).join('')}
    <label hidden class="obs-fallback">아래 내용을 직접 복사해 주세요.<textarea rows="6" readonly></textarea></label>
  </aside>`;
}

export function observationPage(data) {
  const obs = data.observation;
  const days = obs?.days ?? [];
  const result = compareObservation(days);
  return `<article class="obs">
    <header class="obs-top">
      <div class="row"><span class="eyeline">${icon('calendar')}서울 기준 · 하루 한 번</span><b>${days.length} / 5일 확정</b></div>
      <h1 tabindex="-1">${obs ? esc(obs.question) : '계획 규칙 하나를 바꿔 볼까요?'}</h1>
      <p>${obs ? '하루 실제 실행 시간(분) · 변경 전 2일과 변경 후 3일의 평균을 비교해요.' :
        '이틀간 실행 시간을 기록하고, 계획 규칙을 한 번 바꾼 뒤 사흘 더 관찰해요.'}</p>
      ${observationTrack(days, !!obs)}
    </header>
    <div class="columns">
      <div>${!obs ? observationSetup() : result ? observationComparison(result) : observationToday(obs, data)}
        ${obs ? observationHistory(obs) : ''}
      </div>
      ${observationPortal(obs)}
    </div>
  </article>`;
}

export function bindObservation(page, data, save, toast) {
  const form = page.querySelector('[data-observe]');
  if (form) form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    if (button.disabled) return;
    const error = form.querySelector('[role="alert"]');
    error.hidden = true;
    button.disabled = true;
    try {
      await save('observation/' + form.dataset.observe, null, Object.fromEntries(new FormData(form)));
      page.querySelector('.obs h1')?.focus();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    } finally {
      button.disabled = false;
    }
  };
  const obs = data.observation;
  if (!obs) return;
  const notes = observationNotes(obs);
  const fallback = page.querySelector('.obs-fallback');
  for (const button of page.querySelectorAll('[data-process-copy], [data-field-copy]')) {
    button.onclick = async () => {
      const key = button.dataset.processCopy;
      const value = key ? notes.find(item => item.key === key).text : notes[0].fields[Number(button.dataset.fieldCopy)][1];
      try {
        await navigator.clipboard.writeText(value);
        fallback.hidden = true;
        toast('복사했어요. 과제 포털에 직접 붙여 넣어 주세요.');
      } catch {
        const text = fallback.querySelector('textarea');
        fallback.hidden = false;
        text.value = value;
        text.focus();
        text.select();
      }
    };
  }
  const check = page.querySelector('#observation-check');
  if (check) {
    const output = check.querySelector('output');
    const result = compareObservation(obs.days);
    check.oninput = () => { output.textContent = ''; };
    check.onsubmit = event => {
      event.preventDefault();
      const total = check.elements.total.valueAsNumber;
      const average = check.elements.average.valueAsNumber;
      const errors = [];
      if (total !== result.all.total) errors.push('합계');
      if (average !== result.all.average) errors.push('평균');
      output.textContent = errors.length
        ? errors.join('와 ') + ' 계산을 다시 확인해 주세요.'
        : `합계 ${total}분과 평균 ${average.toFixed(1)}분이 모두 일치해요.`;
    };
  }
}
