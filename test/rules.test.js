// 실행: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('../src/rules.js');

const ids = (r) => r.events.map((e) => e.id);

test('제타 대화 지문 모양: 식당, 긴장감, 오판 없음', () => {
  const r = analyze(
    '「버릇」이라는 말에 포크를 쥔 손끝이 떨렸다. 그 말을 곱씹으며, 푸른 눈동자가 가늘어졌다. ' +
      '고기 한 점을 입에 넣고 천천히 씹으며, 맞은편을 쏘아보았다. ' +
      '레아의 인내심이 바닥나고 있었다. 식당 안의 소음이 두 사람 사이의 긴장감과 묘하게 대비되었다.'
  );
  assert.equal(r.place, 'cafe');
  assert.equal(r.mood, 'tense');
  assert.equal(r.weather, null, '눈동자를 눈으로 읽으면 안 된다');
  assert.deepEqual(ids(r), []);
});

test('날씨: 비·폭우·눈·그침', () => {
  assert.equal(analyze('창밖에는 비가 내리고 있었다.').weather, 'rain');
  assert.equal(analyze('빗방울이 창문을 두드렸다.').weather, 'rain');
  assert.equal(analyze('비가 세차게 쏟아지기 시작했다.').weather, 'heavyRain');
  assert.equal(analyze('함박눈이 소복이 쌓였다.').weather, 'snow');
  assert.equal(analyze('눈이 내리는 거리를 걸었다.').weather, 'snow');
  assert.equal(analyze('비가 내리다가 이내 그쳤다.').weather, 'clear', '나중에 나온 표현이 이긴다');
});

test('날씨 오판 막기', () => {
  assert.equal(analyze('준비가 오래 걸렸다.').weather, null);
  assert.equal(analyze('그는 비밀을 털어놓았다. 비명이 들렸다.').weather, null);
  assert.equal(analyze('그녀는 눈을 내리깔았다.').weather, null);
  assert.equal(analyze('눈이 마주치자 고개를 돌렸다.').weather, null);
  assert.equal(analyze('눈물이 흘렀다. 눈빛이 흔들렸다.').weather, null);
  assert.equal(analyze('사비가 필요하다.').weather, null);
});

test('장소와 시간', () => {
  assert.equal(analyze('파도가 발밑까지 밀려왔다.').place, 'sea');
  assert.equal(analyze('모닥불 앞에 둘러앉았다.').place, 'fire');
  assert.equal(analyze('카페 창가 자리에 앉았다.').place, 'cafe');
  assert.equal(analyze('숲속 오솔길을 따라 걸었다.').place, 'forest');
  assert.equal(analyze('달빛이 방 안을 비췄다.').time, 'night');
  assert.equal(analyze('노을이 하늘을 붉게 물들였다.').time, 'sunset');
  assert.equal(analyze('알밤에 대해 말했다.').time, null);
  assert.equal(analyze('그와 거리를 두었다.').place, null, '「거리를 두다」는 장소가 아니다');
});

test('사건: 문 소리는 폭발보다 먼저 잡힌다', () => {
  assert.deepEqual(ids(analyze('그는 문을 쾅 닫고 나갔다.')), ['doorSlam']);
  assert.deepEqual(ids(analyze('쾅! 건물 한쪽이 무너졌다.')), ['explosion']);
  assert.deepEqual(ids(analyze('똑똑, 누군가 문을 두드렸다.')), ['knock']);
  assert.deepEqual(ids(analyze('문을 열고 들어갔다.')), ['door']);
});

test('사건 오판 막기', () => {
  assert.deepEqual(ids(analyze('그는 정말 똑똑한 사람이었다.')), []);
  assert.deepEqual(ids(analyze('분노가 폭발했다.')), []);
  assert.deepEqual(ids(analyze('사탕 하나를 건넸다. 목욕탕에 갔다.')), []);
  assert.deepEqual(ids(analyze('짝사랑이었다. 단짝 친구였다.')), []);
  assert.deepEqual(ids(analyze('짐을 챙겨 나왔다.')), []);
  assert.deepEqual(ids(analyze('기절할 것 같은 기분이었다.')), []);
});

test('사건: 여러 개는 나온 순서대로, 같은 사건은 한 번만', () => {
  const r = analyze('발소리가 다가왔다. 똑똑. 문이 열렸다. 심장이 쿵 내려앉았다. 다시 발소리.');
  assert.deepEqual(ids(r), ['steps', 'knock', 'door', 'heartbeat']);
});

test('사건: 총·칼·잔·휴대폰·기절·뺨', () => {
  assert.deepEqual(ids(analyze('탕! 총성이 울렸다.')), ['gunshot']);
  assert.deepEqual(ids(analyze('그가 검을 뽑아 들었다.')), ['blade']);
  assert.deepEqual(ids(analyze('두 사람은 잔을 부딪쳤다.')), ['clink']);
  assert.deepEqual(ids(analyze('휴대폰이 울렸다.')), ['phone']);
  assert.deepEqual(ids(analyze('그대로 정신을 잃었다.')), ['faint']);
  assert.deepEqual(ids(analyze('짝! 그녀가 뺨을 때렸다.')), ['slap']);
});
