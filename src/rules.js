// 장면 판정 규칙: 지문과 내레이션 글에서 날씨·장소·시간·분위기·사건을 읽는다.
// 틀린 소리는 소리가 없는 것보다 몰입을 더 깬다. 그래서 확실한 표현에만 반응하고,
// 헷갈리는 낱말(눈동자의 「눈」, 준비가의 「비가」, 똑똑하다의 「똑똑」)은 규칙에서 막는다.
(function (global) {
  'use strict';

  // 앞 글자가 한글이 아닐 때만 맞는다. 「준비가 오래」의 「비가 오」 같은 오판을 막는다.
  const H = '(?<![가-힣])';
  // 의성어 뒤에 오는 문장부호나 공백, 또는 글 끝.
  const P = '(?=[,!.?\\s…~\\-]|$)';
  const re = (src) => new RegExp(src, 'g');

  const WEATHER = [
    { id: 'storm', re: re('(천둥|뇌성|벼락|번개가|번갯불|폭풍우|우르릉|콰르릉)') },
    { id: 'heavyRain', re: re(`(폭우|장대비|억수같이|${H}비(?:가|는) (?:억수|세차게|거세게|퍼붓|쏟아)|빗줄기가 (?:거세|굵어|굵게|세차))`) },
    { id: 'rain', re: re(`(${H}비(?:가|는|도) (?:내리|오|와|온|떨어|흩뿌|계속)|빗방울|빗소리|빗줄기|빗물|이슬비|가랑비|보슬비|소나기|우산을 (?:쓰|펴|펼|접|들|씌)|비에 (?:젖|흠뻑|홀딱)|비를 (?:맞|피하))`) },
    { id: 'snow', re: re('(눈(?:이|은|도) (?:내리(?!깔)|오(?:는|고|기|던|더|자|네)|와서|왔|쌓|흩날|펑펑|소복)|눈발|함박눈|눈송이|눈보라|첫눈|싸락눈|진눈깨비|눈 ?덮인|설원|눈길을 (?:걷|밟|헤치)|눈을 (?:맞으며|밟))') },
    { id: 'wind', re: re('(바람이 (?:거세|세차|휘몰|윙윙|매서|매섭|사나|사납|불어오|불어 닥)|강풍|돌풍|칼바람|찬바람이|바람 소리|폭풍이 (?:몰아|불|휘몰|거세|치))') },
    // 「비가 내리다가 이내 그쳤다」처럼 그친다는 말이 뒤에 오면, 그 자리(그쳤)를 위치로 삼아 비보다 나중으로 친다.
    { id: 'clear', re: re(`((?<=${H}(?:비|눈)(?:가|이|는|은|도)?[^.!?]{0,14})(?:그치|그쳤|멎|멈추|멈췄)|하늘이 (?:개|갰|맑)|맑게 갠|구름 한 점 없)`) },
  ];

  const PLACE = [
    { id: 'sea', re: re('(바닷가|바다|해변|해안|파도|백사장|모래사장|부두|항구|갑판|선착장|방파제)') },
    { id: 'forest', re: re('(숲속|숲길|숲으로|숲에|숲은|숲이|숲 속|오솔길|산길|산속|등산로|계곡|나무 사이|수풀|덤불)') },
    { id: 'fire', re: re('(모닥불|벽난로|화롯불|화롯가|장작|캠프파이어|난롯가)') },
    { id: 'cafe', re: re('(카페|커피숍|찻집|레스토랑|식당|술집|주점|선술집|이자카야|매점|구내식당|푸드코트|연회장|파티장)') },
    { id: 'city', re: re('(번화가|도심|시내|횡단보도|교차로|광장|길거리|밤거리|골목|대로변|인파|사거리|정류장)') },
    { id: 'indoor', re: re(`(방 안|침실|거실|사무실|교실|도서관|복도|집무실|${H}서재(?=[에로의는을가 ,.]|$)|병실|자취방|원룸|안방|침대|엘리베이터|식탁|소파|부엌|주방|욕실|화장실|현관|방으로|방에서|실내)`) },
    // 사람들로 북적이는 곳(학교 복도, 연회장 등). 소리는 카페와 같은 웅성거림을 쓴다.
    { id: 'crowd', re: re('(웅성|시끌벅적|북적이|북적거|북적대|떠들썩|왁자지껄|인파 속)') },
  ];

  const TIME = [
    { id: 'night', re: re(`(밤하늘|한밤|자정|달빛|별빛|가로등|야경|밤이 (?:깊|되|찾아|내려)|깊은 밤|늦은 밤|밤공기|밤바람|어두운 밤|밤길|${H}밤에|${H}밤이었|${H}밤의|${H}밤,)`) },
    { id: 'dawn', re: re('(새벽|동이 트|여명|동틀 녘)') },
    { id: 'sunset', re: re('(노을|석양|해 ?질 ?녘|해가 (?:지|저물|기울)|황혼|저녁놀|붉게 물든 하늘|땅거미)') },
    { id: 'day', re: re(`(아침 햇살|햇살이|햇볕|한낮|정오|대낮|아침이 (?:밝|되)|해가 (?:뜨|떴|중천)|${H}아침에|${H}오후[에의](?! ?[0-9]))`) },
  ];

  const MOOD = [
    { id: 'tense', re: re('(긴장감|섬뜩|소름이 (?:돋|끼)|오싹|공포|등골이|살기|정적이 (?:흘렀|감돌|내려))') },
    { id: 'warm', re: re('(얼굴이 (?:붉어|빨개|달아오)|볼이 (?:붉어|빨개|발그)|귀가 빨개|설렘|설레)') },
  ];

  // 사건: 위에 있을수록 먼저 잡는다. 「문을 쾅 닫았다」는 폭발이 아니라 문 소리로 잡힌다.
  const EVENTS = [
    { id: 'doorSlam', sfx: 'slam', fx: 'shakeSmall', re: re('(문을 (?:쾅|세게 닫|거칠게 닫|박차|걷어차)|문이 (?:쾅|거칠게 닫|세게 닫))') },
    { id: 'knock', sfx: 'knock', re: re('(똑똑(?![하해히한])|노크|문을 (?:두드|두들))') },
    { id: 'door', sfx: 'door', re: re('(문을 (?:열|닫|밀|당겨|여는|열었|닫았|열고|닫고)|문이 (?:열|닫|스르륵)|문고리|딸깍|철컥)') },
    { id: 'thunder', sfx: 'thunder', fx: 'lightning', re: re('(천둥|벼락|번개가 (?:치|번쩍|내리)|번갯불|우르릉|콰르릉)') },
    { id: 'gunshot', sfx: 'gunshot', fx: 'flash', re: re(`(총성|총소리|${H}탕${P}|${H}타앙|방아쇠를 당|총을 (?:쏘|쐈|발사|갈기)|발포)`) },
    { id: 'explosion', sfx: 'boom', fx: 'shake', re: re(`((?<!(?:감정|분노|화|울음|웃음|짜증|인기|불만|얼굴|머리|귀|심장|가슴|이성)[이가] ?)폭발|굉음|${H}쾅${P}|${H}콰(?:앙|광|쾅)|폭탄이)`) },
    { id: 'glassBreak', sfx: 'shatter', fx: 'shake', re: re('(유리가 (?:깨|박살|산산)|와장창|쨍그랑|창문이 깨)') },
    { id: 'blade', sfx: 'blade', fx: 'flashSmall', re: re(`((?:칼|검|단검|장검|칼날)을 (?:뽑|휘두|빼|겨누|들이)|(?:칼날|검|칼)이 (?:부딪|번뜩|맞부딪)|챙그랑|${H}채앵|${H}스릉|검집에서)`) },
    { id: 'clink', sfx: 'clink', re: re(`(잔을 (?:부딪|맞대)|건배|${H}챙${P}|${H}쨍${P})`) },
    { id: 'heartbeat', sfx: 'heartbeat', fx: 'pulse', re: re('(심장이 (?:쿵|두근|빠르게|요동|터질|내려앉|미친 듯|세차게)|두근(?:거|두근|대)|가슴이 (?:쿵|두근|철렁|뛰)|심장 소리|심장 박동|쿵쾅(?:대|거리)는 (?:가슴|심장))') },
    { id: 'phone', sfx: 'buzz', re: re('((?:휴대폰|핸드폰|스마트폰|전화기|폰)이 (?:울|진동|떨)|전화(?:벨)?이 (?:울|왔|걸려)|진동이 (?:울|왔)|지이잉|위이잉)') },
    { id: 'notify', sfx: 'ding', re: re('(띠링|띠롱|띵동|알림음|알림이 (?:울|떴|왔)|메시지 알림|전자음이 울)') },
    { id: 'doorbell', sfx: 'bell', re: re('(초인종|딩동|벨이 울|벨 소리)') },
    { id: 'camera', sfx: 'shutter', fx: 'flashSmall', re: re('(찰칵|셔터 소리|셔터를 누르|플래시가 (?:터지|번쩍|연달아))') },
    // 「딱 멈춰 섰다」의 딱은 소리가 아니라서 넣지 않는다.
    { id: 'tap', sfx: 'tap', re: re(`(${H}탁${P}|탁 하고|탁하고)`) },
    { id: 'faint', sfx: 'faint', fx: 'blackout', re: re('(정신을 잃|기절(?:했|하고|해 버|한 채)|의식이 (?:흐려|끊|멀어|아득)|눈앞이 (?:캄캄|깜깜|아득|새까|하얘)|시야가 (?:암전|까맣게|어두워|흐려))') },
    { id: 'slap', sfx: 'slap', fx: 'shakeSmall', re: re(`(뺨을 (?:때|후려|갈기|쳤|치)|따귀|${H}짝${P}|철썩)`) },
    { id: 'steps', sfx: 'steps', re: re('(발소리|발걸음 소리|발자국 소리|저벅|뚜벅|또각|터벅|구두 굽|계단을 (?:오르|올라|내려))') },
  ];

  // 바로 뒤에 「못·않·없」이 오면 일어나지 않은 일이다(「노크조차 못하고」「문을 열지 않았다」「발소리도 없이」).
  // 「아무도 없었다」의 「도 없」은 부정이 아니므로 뺀다.
  const NEG = /^[^.!?,]{0,6}?(?:지|조차|(?<!아무)도)\s?(?:못|않|없)/;
  // 가정·의도: 「뺨을 때리기 위해서?」「문을 열려고」「문을 열면」
  const HYPO = /^[^.!?,]{0,4}?(?:기 위해|려고|려는|면(?:\s|$)|으면|을까|을지)/;
  // 비유: 「벼락이라도 맞은 듯」「천둥 같은 목소리」. 「심장이 터질 듯」은 진짜 두근거림이라 심장 소리는 예외.
  const SIMILE = /^[^.!?,]{0,8}?(?:듯|처럼|마냥|같은 )/;
  const notHappening = (text, end, allowSimile) => {
    const after = text.slice(end, end + 14);
    return NEG.test(after) || HYPO.test(after) || (!allowSimile && SIMILE.test(after));
  };

  function matches(text, rx, allowSimile = false) {
    const out = [];
    rx.lastIndex = 0;
    let m;
    while ((m = rx.exec(text))) {
      if (m[0].length && notHappening(text, m.index + m[0].length, allowSimile)) continue;
      out.push({ at: m.index, end: m.index + m[0].length, text: m[0] });
      if (m[0].length === 0) rx.lastIndex++;
    }
    return out;
  }

  // 같은 글 안에서 여러 표현이 나오면 가장 나중에 나온 것이 지금 장면이다.
  function latest(text, table) {
    let id = null;
    let at = -1;
    for (const entry of table) {
      for (const m of matches(text, entry.re)) {
        if (m.at > at) {
          at = m.at;
          id = entry.id;
        }
      }
    }
    return id;
  }

  function events(text) {
    const taken = [];
    for (const entry of EVENTS) {
      for (const m of matches(text, entry.re, entry.id === 'heartbeat')) {
        const overlaps = taken.some((t) => m.at < t.end && t.at < m.end);
        if (!overlaps) taken.push({ id: entry.id, sfx: entry.sfx, fx: entry.fx || null, at: m.at, end: m.end, text: m.text });
      }
    }
    taken.sort((a, b) => a.at - b.at);
    const seen = new Set();
    return taken.filter((e) => (seen.has(e.id) ? false : seen.add(e.id)));
  }

  // text: 지문·내레이션 글. 반환값의 null 은 「이번 글에 언급 없음」(이전 장면 유지)이다.
  // weather 가 'clear' 이면 비·눈을 멈춘다.
  function analyze(text) {
    const t = String(text || '');
    return {
      weather: latest(t, WEATHER),
      place: latest(t, PLACE),
      time: latest(t, TIME),
      mood: latest(t, MOOD),
      events: events(t),
    };
  }

  const api = { analyze, tables: { WEATHER, PLACE, TIME, MOOD, EVENTS } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ZSL_RULES = api;
})(typeof window !== 'undefined' ? window : globalThis);
