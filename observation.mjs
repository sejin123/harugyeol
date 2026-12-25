import { InputError } from './commands.mjs';
import { observationPreview, observationProtocol } from './static/observation.js';

function observationText(value, label, limit = 200, required = true) {
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) {
    throw new InputError(label + ' 항목에 ' + limit + '자 이내로 적어 주세요.');
  }
  return value.trim().replace(/\s+/gu, ' ');
}

function requireObservationFields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !allowed.includes(key))) {
    throw new InputError('관찰 입력 항목을 확인해 주세요. 날짜와 시간은 서버가 기록해요.');
  }
}

function observationRule(value) {
  const rule = observationText(value, '계획 규칙');
  if (!/[\p{L}\p{N}]/u.test(rule)) throw new InputError('계획 규칙을 한 문장으로 적어 주세요.');
  return rule;
}

export function applyObservation(currentObservation, action, body, data, now = new Date()) {
  const stamp = now.toISOString();
  if (action === 'start') {
    requireObservationFields(body, ['question', 'rule']);
    if (currentObservation) throw new InputError('이미 관찰을 시작했어요. 진행 중인 기록을 확인해 주세요.');
    return {
      question: observationText(body.question, '관찰 질문'),
      rule: observationRule(body.rule),
      ...observationProtocol,
      calculation: [...observationProtocol.calculation],
      started_at: stamp,
      days: [],
      change: null
    };
  }
  if (!currentObservation) throw new InputError('5일 관찰을 먼저 시작해 주세요.');
  const { days, change, rule, started_at } = currentObservation;
  const last = days.length === 2 && change ? change.changed_at : days.at(-1)?.confirmed_at ?? started_at;
  if (stamp < last) throw new InputError('이전 기록보다 이른 시각에는 저장할 수 없어요.');
  if (action === 'change') {
    requireObservationFields(body, ['rule', 'reason']);
    if (change) throw new InputError('이미 규칙을 한 번 바꿨어요.');
    if (days.length !== 2 || stamp <= last) throw new InputError('2일차 확정 후 3일차 실행 전에 규칙을 바꿔 주세요.');
    const newRule = observationRule(body.rule);
    const normalize = value => value.normalize('NFKC').replace(/[\s\p{P}]/gu, '').toLowerCase();
    if (normalize(newRule) === normalize(rule)) throw new InputError('처음과 다른 계획 규칙을 적어 주세요.');
    return {
      ...currentObservation,
      change: {
        rule: newRule,
        reason: observationText(body.reason, '변경 이유', 500),
        changed_at: stamp,
        references: days.map(d => ({
          day: d.day, date: d.date, confirmed_at: d.confirmed_at,
          minutes: d.minutes, log_ids: d.logs.map(l => l.id)
        }))
      }
    };
  }
  if (action === 'day') {
    requireObservationFields(body, ['note']);
    const result = observationPreview(currentObservation, data, stamp);
    if (result.error) throw new InputError(result.error);
    if (change && stamp <= change.changed_at) throw new InputError('규칙을 변경한 뒤 실행한 기록이 필요해요.');
    const note = observationText(body.note ?? '', '관찰 메모', 500, false);
    return { ...currentObservation, days: [...days, { ...result, note, confirmed_at: stamp }] };
  }
  throw new InputError('지원하지 않는 관찰 요청입니다.');
}
