import test from 'node:test';
import assert from 'node:assert/strict';
import { InputError } from '../commands.mjs';
import { applyObservation } from '../observation.mjs';
import { compareObservation, observationNotes, observationPage } from '../static/observation.js';

// In-memory fixtures only. The application never accepts a client-specified clock.
const at = (date, clock) => new Date('2026-05-' + String(date).padStart(2, '0') + 'T' + clock + '+09:00');
const begin = { question: '첫 집중 계획을 바꾸면 실행 시간이 어떻게 달라질까?', rule: '첫 집중은 20분으로 계획한다.' };
const revise = { rule: '첫 집중은 30분으로 계획한다.', reason: '첫 이틀은 집중을 이어갈 수 있는 여유가 있었다.' };
function fixture(...logs) {
  return {
    plans: [{ id: 8 }, { id: 9 }, { id: 10, deleted_at: 'deleted' }],
    tasks: [{ id: 1, plan_id: 8 }, { id: 2, plan_id: 9 }, { id: 3, plan_id: 10 }, { id: 4, plan_id: 8, deleted_at: 'deleted' }],
    logs, focus: []
  };
}
function log(date, actual_minutes = 30, options = {}) {
  const start = at(date, '09:00');
  return {
    id: date, task_id: 1, started_at: start.toISOString(),
    ended_at: new Date(+start + actual_minutes * 60000).toISOString(),
    actual_minutes, note: '공유하지 않는 실행 메모', reason: '내부 사유', ...options
  };
}
const start = () => applyObservation(null, 'start', begin, fixture(), at(1, '10:00'));
const confirm = (obs, date, data = fixture(log(date))) => applyObservation(obs, 'day', {}, data, at(date, '21:00'));
const second = () => confirm(confirm(start(), 1), 2);
const change = obs => applyObservation(obs, 'change', revise, fixture(), at(2, '21:05'));
function rejected(fn, message) {
  assert.throws(fn, error => error instanceof InputError && message.test(error.message));
}

test('start fixes a question, planning rule, minutes, calculation, KST and Monday', () => {
  const obs = start();
  assert.equal(obs.question, begin.question);
  assert.equal(obs.rule, begin.rule);
  assert.equal(obs.metric, '하루 실제 실행 시간');
  assert.equal(obs.unit, '분');
  assert.equal(obs.timeZone, 'Asia/Seoul');
  assert.equal(obs.weekStartsOn, '월요일');
  assert.match(obs.calculation.join(' '), /반올림/);
  assert.equal(obs.started_at, at(1, '10:00').toISOString());
  assert.deepEqual(obs.days, []);
  assert.equal(obs.change, null);
  rejected(() => applyObservation(obs, 'start', begin, fixture(), at(1, '12:30')), /이미/);
  for (const body of [null, [], {}, { ...begin, question: ' ' }, { ...begin, rule: '' }, { ...begin, rule: 'x'.repeat(201) }]) {
    assert.throws(() => applyObservation(null, 'start', body, fixture(), at(1, '10:00')), InputError);
  }
  rejected(() => confirm(null, 1), /먼저/);
});

test('requests cannot supply a clock, number, calculation, evidence, or references', () => {
  for (const [action, current, base] of [['start', null, begin], ['day', start(), {}], ['change', second(), revise]]) {
    for (const field of ['date', 'day', 'now', 'confirmed_at', 'changed_at', 'started_at', 'metric', 'logs', 'minutes', 'references', 'unit', 'calculation']) {
      rejected(() => applyObservation(current, action, { ...base, [field]: 'forged' }, fixture(log(3)), at(3, '17:00')), /서버/);
    }
  }
});

test('only active same-day logs count across all plans, evidence remains unchanged after edits', () => {
  const previous = start();
  const data = fixture(
    log(1, 20, { id: 7, task_id: 2, started_at: at(1, '11:00').toISOString(), ended_at: at(1, '11:20').toISOString() }),
    log(1), log(1, 60, { id: 10, deleted_at: 'deleted' }), log(1, 45, { id: 11, task_id: 3 }),
    log(1, 30, { id: 12, task_id: 4 }), log(2), log(3)
  );
  const next = applyObservation(previous, 'day', { note: '  계획대로 실행했다. ' }, data, at(1, '19:30'));
  data.logs[1].actual_minutes = 45;
  data.tasks[0].deleted_at = 'deleted';
  assert.deepEqual(previous.days, []);
  assert.equal(next.days[0].minutes, 50);
  assert.equal(next.days[0].note, '계획대로 실행했다.');
  assert.deepEqual(next.days[0].logs.map(l => [l.id, l.task_id, l.plan_id, l.actual_minutes]), [[1,1,8,30],[7,2,9,20]]);
  assert.equal(next.days[0].logs[0].started_at, at(1, '09:00').toISOString());
  assert.equal(next.days[0].logs[0].ended_at, at(1, '09:30').toISOString());
  assert.doesNotMatch(JSON.stringify(next.days), /공유하지|내부 사유/);
  rejected(() => confirm(next, 2, fixture(log(2, 20, { id: 7 }))), /중복/);
});

test('Seoul midnight allows one new day even within the same UTC date', () => {
  const first = applyObservation(start(), 'day', {}, fixture(log(1)), at(1, '23:59'));
  rejected(() => applyObservation(first, 'day', {}, fixture(log(1)), at(1, '23:59:59')), /이미/);
  const midnight = log(2, 1, { started_at: at(2, '00:00').toISOString(), ended_at: at(2, '00:01').toISOString() });
  const next = applyObservation(first, 'day', {}, fixture(log(1), midnight), at(2, '00:01'));
  assert.deepEqual(next.days.map(d => [d.day, d.date, d.minutes]), [[1,'2026-05-01',30],[2,'2026-05-02',1]]);
  rejected(() => confirm(next, 1), /이른/);
});

test('missing, incomplete, duplicate, overlapping, or invalid times do not fabricate a valid day', () => {
  const obs = start();
  rejected(() => confirm(obs, 2, fixture(log(1))), /없어요/);
  rejected(() => confirm(obs, 1, { ...fixture(log(1)), focus: [{ id: 1 }] }), /타이머/);
  rejected(() => confirm(obs, 1, fixture(log(1), log(1, 50, { id: 2 }))), /중복/);
  rejected(() => confirm(obs, 1, fixture(log(1), log(1, 50, { id: 2, task_id: 2 }))), /겹쳐/);
  rejected(() => confirm(obs, 1, fixture(log(1, 800))), /종료 시각/);
  rejected(() => confirm(obs, 1, fixture(log(1, 600), log(1, 600, {id: 2,task_id: 2}),
    log(1, 600, { id: 3, started_at: at(1, '10:00').toISOString(), ended_at: at(1, '20:00').toISOString() }))), /1,440분/);
  for (const invalid of [log(1, 0), log(1, 1.5), log(1, 30, { actual_minutes: 31 }), log(1, 30, { focus_seconds: 61 })]) {
    rejected(() => confirm(obs, 1, fixture(invalid)), /실제 시간/);
  }
  const timer = log(1, 2, { focus_seconds: 61, ended_at: at(1, '09:01:01').toISOString() });
  assert.equal(confirm(obs, 1, fixture(timer)).days[0].minutes, 2);
});

test('one real change between days two and three with exact references and a required reason', () => {
  rejected(() => change(start()), /2일차/);
  rejected(() => change(confirm(start(), 1)), /2일차/);
  const obs = second();
  rejected(() => confirm(obs, 3), /규칙/);
  rejected(() => applyObservation(obs, 'change', revise, fixture(), at(2, '21:00')), /2일차/);
  rejected(() => applyObservation(obs, 'change', { ...revise, reason: ' ' }, fixture(), at(2, '21:03')), /변경 이유/);
  rejected(() => applyObservation(obs, 'change', { ...revise, rule: begin.rule + ' !' }, fixture(), at(2, '21:03')), /다른/);
  const changed = change(obs);
  assert.equal(obs.change, null);
  assert.equal(changed.change.rule, revise.rule);
  assert.equal(changed.change.reason, revise.reason);
  assert.deepEqual(changed.change.references, obs.days.map(d => ({
    day: d.day, date: d.date, confirmed_at: d.confirmed_at, minutes: 30, log_ids: [d.day]
  })));
  const third = confirm(changed, 3);
  assert.ok(third.days[1].confirmed_at < changed.change.changed_at && changed.change.changed_at < third.days[2].confirmed_at);
  rejected(() => change(changed), /이미/);
  rejected(() => applyObservation(third, 'change', revise, fixture(), at(3, '21:01')), /이미/);
  const lateChange = applyObservation(obs, 'change', revise, fixture(), at(3, '10:00'));
  rejected(() => confirm(lateChange, 3), /바꾸기 전/);
  assert.equal(confirm(lateChange, 4).days[2].date, '2026-05-04');
});

test('gaps are skipped, comparison uses unrounded means, day six is blocked', () => {
  const first = confirm(start(), 1, fixture(log(1, 39)));
  const revised = applyObservation(confirm(first, 5), 'change', revise, fixture(), at(5, '21:06'));
  const fourth = confirm(confirm(revised, 6, fixture(log(6, 45))), 10);
  assert.equal(compareObservation(fourth.days), null);
  const fifth = confirm(fourth, 11, fixture(log(11, 32)));
  const result = compareObservation(fifth.days);
  assert.equal(result.before.total, 69);
  assert.equal(result.before.average, 34.5);
  assert.equal(result.after.total, 107);
  assert.equal(result.after.average, 107 / 3);
  assert.equal(result.difference.toFixed(1), '1.2');
  assert.equal(result.all.total, 176);
  assert.equal(result.all.average, 35.2);
  rejected(() => confirm(fifth, 12), /5일차/);
});

test('a log across midnight cannot be confirmed unfinished or moved to the next start date', () => {
  const overnight = log(1, 20, {
    started_at: at(1, '23:50').toISOString(), ended_at: at(2, '00:10').toISOString()
  });
  const obs = start();
  const data = fixture(overnight);
  rejected(() => applyObservation(obs, 'day', {}, data, at(1, '23:59')), /종료 시각/);
  rejected(() => confirm(obs, 2, data), /없어요/);
  assert.equal(confirm(obs, 2, fixture(overnight, log(2))).days[0].minutes, 30);
});

test('portal notes show KST dates, references, arithmetic, but exclude account and log details', () => {
  let obs = applyObservation(start(), 'day', { note: '첫날에만 공유할 메모' }, fixture(log(1)), at(1, '12:00'));
  obs = change(confirm(obs, 2));
  for (let d = 3; d <= 5; d++) obs = confirm(obs, d, fixture(log(d, 35)));
  const notes = observationNotes(obs);
  assert.deepEqual(notes.map(n => n.key), ['start','day1','day2','change','day3','day4','day5','result']);
  assert.equal(notes[0].fields.length, 5);
  assert.deepEqual(notes[0].fields.map(f => f[1]), [obs.question, obs.metric, obs.unit, obs.summary, obs.rule]);
  assert.match(notes[1].text, /첫날에만 공유할 메모/);
  assert.match(notes[1].text, /2026-05-01 12:00:00/);
  assert.match(notes[3].text, /2026-05-02 21:05:00/);
  assert.match(notes[3].text, /1일차 .*기록 #1/);
  assert.match(notes[3].text, /2일차 .*기록 #2/);
  const final = notes.at(-1).text;
  assert.match(final, /5일차 · 2026-05-05 · 35분/);
  assert.match(final, /변경 시각 · 2026-05-02 21:05:00/);
  assert.match(final, /105 ÷ 3/);
  assert.match(final, /165 ÷ 5 = 33.0분/);
  assert.match(final, /\+5.0분/);
  assert.ok(final.includes(revise.reason));
  assert.doesNotMatch(final, /첫날에만/);
  assert.doesNotMatch(JSON.stringify(notes), /공유하지|내부 사유/);
});

test('page enables only valid actions and escapes text in history and copied previews', () => {
  const draw = (observation, day = 1, data = fixture(log(day))) =>
    observationPage({ ...data, observation, serverNow: at(day, '21:00').toISOString() });
  assert.match(draw(null), /id="observation-start"/);
  assert.doesNotMatch(draw(null), /data-process-copy/);
  const first = start();
  assert.doesNotMatch(draw(first, 1, fixture()), /id="observation-day"/);
  assert.doesNotMatch(draw(first, 1, fixture(log(1, 0))), /id="observation-day"/);
  assert.match(draw(first), /id="observation-day"/);
  const once = confirm(first, 1);
  assert.doesNotMatch(draw(once), /id="observation-day"/);
  assert.match(draw(once, 2), /2일차 확정/);
  const twice = confirm(once, 2);
  assert.match(draw(twice, 2), /id="observation-change"/);
  assert.doesNotMatch(draw(twice, 3), /id="observation-day"/);
  const changed = change(twice);
  assert.match(draw(changed, 3), /3일차 확정/);
  const done = confirm(confirm(confirm(changed, 3), 4), 5);
  done.days[0].note = done.question = done.rule = done.change.reason = '<unsafe & "text">';
  const page = draw(done, 5);
  assert.match(page, /id="observation-check"/);
  assert.match(page, /data-process-copy="result"/);
  assert.doesNotMatch(page, /<unsafe|id="observation-day"|id="observation-change"/);
  assert.match(page, /&#60;unsafe/);
});
