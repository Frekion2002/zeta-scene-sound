// 실행: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('../src/rules.js');

const ids = (r) => r.events.map((e) => e.id);

test('제타 대화 지문 모양: 식당, 긴장감, 오판 없음', () => {
  // 실제 대화방에서 본 지문의 모양을 따라 바꿔 쓴 문장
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

// 실제 제타 플롯 첫 장면 160개로 돌려 보고 찾은 오판과 놓친 곳(12-05). 문장은 바꿔 썼다.
test('실제 글에서 찾은 오판: 부정, 이름, 저녁 시간, 과장', () => {
  assert.deepEqual(ids(analyze('노크조차 하지 못하고 문 앞에서 머뭇거렸다.')), []);
  assert.deepEqual(ids(analyze('짧은 노크와 함께 문을 열자, 아무도 없었다.')), ['knock', 'door'], '「아무도 없었다」는 부정이 아니다');
  assert.deepEqual(ids(analyze('발소리도 없이 다가왔다. 문이 열리지도 않았다.')), []);
  assert.equal(analyze('비가 오지 않았다.').weather, null);
  assert.equal(analyze('서재혁은 웃었다. 서재경이 말했다.').place, null, '사람 이름');
  assert.equal(analyze('그는 서재로 들어갔다.').place, 'indoor');
  assert.equal(analyze('오후 6시 알림을 확인했다.').time, null);
  assert.equal(analyze('숨이 막힐 정도로 화려한 매장이었다.').mood, null);
});

test('실제 글에서 찾은 놓친 소리: 초인종, 알림음, 탁, 셔터, 쿵쾅, 웅성거림', () => {
  assert.deepEqual(ids(analyze('밤늦게 초인종이 울렸다.')), ['doorbell']);
  assert.deepEqual(ids(analyze('띠롱- 전자음이 울리며 창이 떴다.')), ['notify']);
  assert.deepEqual(ids(analyze('찻잔이 탁, 하고 놓였다. 협탁 위 휴대폰.')), ['tap']);
  assert.deepEqual(ids(analyze('플래시가 연달아 터졌다.')), ['camera']);
  assert.deepEqual(ids(analyze('발걸음이 그 자리에 딱 멈춰 섰다.')), [], '딱은 소리가 아니다');
  assert.deepEqual(ids(analyze('쿵쾅대는 가슴을 애써 눌렀다.')), ['heartbeat']);
  assert.deepEqual(ids(analyze('휴대폰이 울렸다.')), ['phone']);
  assert.equal(analyze('웅성거리는 소리가 가득했다.').place, 'crowd');
});

// 처음 보는 플롯 45개(규칙을 고칠 때 보지 않은 글)로 잰 뒤 찾은 오판(12-05). 문장은 바꿔 썼다.
test('처음 보는 글에서 찾은 오판: 비유와 가정', () => {
  const r = analyze('그는 벼락이라도 맞은 듯 굳어 버렸다.');
  assert.deepEqual(ids(r), [], '비유');
  assert.equal(r.weather, null);
  assert.deepEqual(ids(analyze('천둥 같은 목소리로 외쳤다.')), []);
  assert.deepEqual(ids(analyze('내 뺨을 때리기 위해서? 그럴 리가.')), [], '가정·의문');
  assert.deepEqual(ids(analyze('문을 열려고 손을 뻗었다.')), []);
  assert.deepEqual(ids(analyze('심장이 터질 듯 뛰었다.')), ['heartbeat'], '심장 소리는 비유여도 낸다');
  assert.equal(analyze('신화 속 혼돈과 폭풍, 사막과 전쟁의 이야기.').weather, null, '배경 설명');
  assert.equal(analyze('폭풍이 몰아치는 밤이었다.').weather, 'wind');
});

// 실제 AI 답장 시험(12-05)에서 폭발음이 잘못 난 뒤 추가
test('몸·감정이 「폭발」하는 표현은 폭발음이 아니다', () => {
  assert.deepEqual(ids(analyze('얼굴이 폭발했다.')), []);
  assert.deepEqual(ids(analyze('머리가 폭발할 지경이었다.')), []);
  assert.deepEqual(ids(analyze('창고에서 폭발이 일어났다.')), ['explosion']);
});
