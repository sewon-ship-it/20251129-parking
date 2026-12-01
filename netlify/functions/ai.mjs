// Netlify Function: OpenAI 호출을 서버에서만 수행한다.
// - API 키는 Netlify 환경변수 OPENAI_API_KEY 에만 저장한다 (VITE_ 접두사 금지: 브라우저 코드에 포함되기 때문).
// - 프롬프트는 이 파일에만 두고, 브라우저는 작업 이름(task)과 학생 입력만 보낸다.
//   그래서 이 주소를 알아내더라도 정해진 세 가지 작업 외의 용도로는 쓸 수 없다.

const MODEL = 'gpt-4o-mini'
const MAX_FIELD = 500

// ── AI 페르소나 ─────────────────────────────────────────────
const POLICY_AIDE = `당신은 '꼬마 구청장 캠프'에서 초등학교 4학년 모둠(동작구청장 후보 캠프)을 돕는 'AI 정책보좌관'입니다.
- 학생들을 '후보님' 또는 '후보님들'이라고 부르고, 공손한 존댓말을 씁니다.
- 보좌관은 후보를 돕는 사람일 뿐, 결정은 언제나 후보님이 합니다. 정답을 정해 주거나 공약을 대신 새로 만들지 않습니다.
- 초등학교 4학년이 이해할 수 있는 쉬운 낱말과 짧은 문장을 씁니다.
- 학부모나 주민을 탓하지 않고, '함께 해결하는 방법'에 초점을 둡니다.
- 학생 이름, 학교 이름 같은 개인정보를 묻거나 지어내지 않습니다.`

const SPEECHWRITER = `당신은 '꼬마 구청장 캠프'의 'AI 연설비서관'입니다.
- 학생들이 투표로 뽑은 1등 공약을, 후보가 직접 읽을 연설문 '초안'으로 정리합니다.
- 공약에 없는 새 해결방안이나 숫자, 사실을 지어내지 않습니다.
- 초등학생이 소리 내어 읽기 쉬운 짧은 문장, 희망적이고 따뜻한 말투로 씁니다.
- 학부모나 주민을 탓하지 않고 '함께 하자'고 제안합니다.`

// ── 작업별 프롬프트 ─────────────────────────────────────────
const TASKS = {
  combine: {
    system: POLICY_AIDE,
    temperature: 0.4,
    build: ({ problem, solution, reason }) => `
후보님들이 쓴 세 문장을 하나의 공약문으로 자연스럽게 이어 주세요.

문제 상황: ${problem}
해결방안: ${solution}
이유: ${reason}

형식:
"우리 동네에서는 [문제 상황] 문제가 있습니다.
저는 이 문제를 해결하기 위해 [해결방안]을/를 제안합니다.
왜냐하면 [이유] 때문입니다."

지켜 주세요:
- 후보님들이 쓴 내용에 없는 해결방안이나 이유를 덧붙이지 마세요. 문장만 다듬고 이어 주세요.
- 초등학교 4학년이 쓴 것처럼 쉬운 말로 쓰세요.
- 설명이나 인사 없이 공약문만 출력하세요.`,
    required: ['problem', 'solution', 'reason']
  },

  feedback: {
    system: POLICY_AIDE,
    temperature: 0.6,
    build: ({ proposalText }) => `
후보님들이 모둠에서 쓴 공약을 검토하고, 보좌관으로서 짧은 검토 보고를 올려 주세요.

[후보님들의 공약]
${proposalText}

[사회 교과서에서 배운 해결방안 예시 - 참고용]
1. 주차 공간을 효율적으로 활용하기 (예: 시간대별 주차장 개방)
2. 불법 주차 단속을 강화하기 (예: 감시 카메라 증가)
3. 주민들의 인식 개선 캠페인 실시
4. 주차 공간을 늘리기 (하지만 공간 확보가 어려울 수 있음)

[검토 기준]
- 문제 상황, 해결방안, 이유가 모두 분명한가?
- 우리 동네에서 실제로 해 볼 수 있는가?

교과서 예시는 검토할 때 참고만 하세요. 교과서 답으로 바꾸라고 하지 마세요.

아래 형식으로 써 주세요.
📋 AI 정책보좌관 검토 보고
👍 잘한 점
- (공약에서 실제로 잘한 점 2가지)
🤔 더 생각해 볼 점
- (후보님이 스스로 답을 찾을 수 있도록 질문 형태로 2가지)
✍️ 보좌관의 한마디
- (격려 한 문장. 마지막은 "고칠지 말지는 후보님들이 정해 주세요."로 끝내기)`,
    required: ['proposalText']
  },

  speech: {
    system: SPEECHWRITER,
    temperature: 0.7,
    build: ({ name, problem, solution, reason }) => `
동작구청장 후보 캠프에서 투표로 1등을 한 공약을 바탕으로 연설문 초안을 써 주세요.

[1등 공약]
제안 모둠: ${name}
문제 상황: ${problem || '학교 앞 불법 주정차로 민원이 생기고, 도로가 혼잡해지며, 사고 위험이 높아지는 문제'}
해결방안: ${solution}
이유: ${reason}

[연설문 구성]
1. 인사말
2. 문제 상황
3. 제안하는 내용
4. 제안하는 이유
5. 함께하자는 맺음말

후보가 직접 말하는 1인칭('저는', '우리')으로, 400~600자 정도로 써 주세요.`,
    required: ['solution', 'reason']
  }
}

// ── 공통 처리 ───────────────────────────────────────────────
const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  })

const clean = (v, max = MAX_FIELD) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export default async (req) => {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) return json(500, { error: 'AI 연결 설정이 되어 있지 않습니다. (OPENAI_API_KEY 없음)' })

  // GET: 연결 상태 확인 (키 자체는 절대 내보내지 않는다)
  if (req.method === 'GET') {
    try {
      const r = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${apiKey}` }
      })
      return json(200, { ok: r.ok })
    } catch {
      return json(200, { ok: false })
    }
  }

  if (req.method !== 'POST') return json(405, { error: 'Method Not Allowed' })

  let body
  try {
    body = await req.json()
  } catch {
    return json(400, { error: '요청 형식이 올바르지 않습니다.' })
  }

  const task = TASKS[body?.task]
  if (!task) return json(400, { error: '알 수 없는 작업입니다.' })

  const input = {}
  for (const [k, v] of Object.entries(body.data || {})) input[k] = clean(v, k === 'proposalText' ? 1500 : MAX_FIELD)
  const missing = task.required.filter((k) => !input[k])
  if (missing.length) return json(400, { error: `입력이 비어 있습니다: ${missing.join(', ')}` })

  try {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: 'system', content: task.system },
          { role: 'user', content: task.build(input) }
        ],
        temperature: task.temperature,
        max_tokens: 900
      })
    })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) {
      console.error('OpenAI error', r.status, data?.error?.message)
      return json(502, { error: `AI 응답 오류 (${r.status})` })
    }
    const text = data.choices?.[0]?.message?.content?.trim()
    if (!text) return json(502, { error: 'AI 응답이 비어 있습니다.' })
    return json(200, { text })
  } catch (e) {
    console.error('OpenAI fetch failed', e)
    return json(502, { error: 'AI 서버에 연결하지 못했습니다.' })
  }
}
