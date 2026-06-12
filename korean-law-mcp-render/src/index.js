import express from "express";
import cors from "cors";
import fetch from "node-fetch";

const app = express();
const PORT = process.env.PORT || 3000;
const LAW_API_KEY = "iseopa";
const LAW_API_BASE = "https://www.law.go.kr/DRF";

app.use(cors());
app.use(express.json());

// ── 헬퍼 ────────────────────────────────────────

function toList(val) {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

async function fetchLawId(lawName) {
  const url = `${LAW_API_BASE}/lawSearch.do?OC=${LAW_API_KEY}&target=law&type=JSON&query=${encodeURIComponent(lawName)}&display=10`;
  const res = await fetch(url);
  const data = await res.json();
  const laws = toList(data?.LawSearch?.law);
  if (!laws.length) return null;
  return laws.find(l => l.법령명한글 === lawName) || laws[0];
}

async function fetchLawBody(lawId) {
  const url = `${LAW_API_BASE}/lawService.do?OC=${LAW_API_KEY}&target=law&ID=${lawId}&type=JSON`;
  const res = await fetch(url);
  return res.json();
}

// ── 기능 구현 ────────────────────────────────────

async function searchLaw(query, page = 1) {
  const url = `${LAW_API_BASE}/lawSearch.do?OC=${LAW_API_KEY}&target=law&type=JSON&query=${encodeURIComponent(query)}&page=${page}&display=10`;
  const res = await fetch(url);
  const data = await res.json();
  const laws = toList(data?.LawSearch?.law);
  if (!laws.length) return `"${query}"에 해당하는 법령을 찾지 못했습니다.`;
  return `## 법령 검색: "${query}"\n\n` + laws.map((l, i) =>
    `${i+1}. **${l.법령명한글}** (${l.법령구분} / 시행: ${l.시행일자||"미상"})`
  ).join("\n");
}

async function getLawArticle(lawName, articleNumber) {
  const matched = await fetchLawId(lawName);
  if (!matched) return `"${lawName}" 법령을 찾을 수 없습니다.`;
  const lawData = await fetchLawBody(matched.법령ID);
  const articles = toList(lawData?.법령?.조문?.조문단위);
  if (!articles.length) return `"${lawName}" 조문을 불러올 수 없습니다.`;
  if (!articleNumber) {
    const preview = articles.slice(0, 5).map(a => `**${a.조문번호}** ${a.조문제목||""}\n${a.조문내용||""}`).join("\n\n");
    return `## ${matched.법령명한글} (앞부분)\n\n${preview}\n\n총 ${articles.length}개 조문`;
  }
  const normalized = articleNumber.replace(/[^0-9가-힣]/g, "");
  const found = articles.filter(a => {
    const num = (a.조문번호||"").replace(/[^0-9가-힣]/g, "");
    return num.includes(normalized) || normalized.includes(num);
  });
  if (!found.length) return `"${articleNumber}" 조문을 찾지 못했습니다.\n사용 가능: ${articles.slice(0,10).map(a=>a.조문번호).join(", ")}`;
  return `## ${matched.법령명한글} ${articleNumber}\n\n` + found.map(a => {
    const hangs = toList(a.항).map(h => `  ${h.항번호} ${h.항내용||""}`).join("\n");
    return `**${a.조문번호}** ${a.조문제목||""}\n${a.조문내용||""}${hangs ? "\n"+hangs : ""}`;
  }).join("\n\n");
}

async function getLawFull(lawName) {
  const matched = await fetchLawId(lawName);
  if (!matched) return `"${lawName}" 법령을 찾을 수 없습니다.`;
  const lawData = await fetchLawBody(matched.법령ID);
  const articles = toList(lawData?.법령?.조문?.조문단위);
  if (!articles.length) return `조문을 불러올 수 없습니다.`;
  return `## ${matched.법령명한글} 전문\n\n` + articles.map(a => {
    const hangs = toList(a.항).map(h => `  ${h.항번호} ${h.항내용||""}`).join("\n");
    return `**${a.조문번호}** ${a.조문제목||""}\n${a.조문내용||""}${hangs ? "\n"+hangs : ""}`;
  }).join("\n\n");
}

async function searchPrecedent(query, page = 1) {
  const url = `${LAW_API_BASE}/lawSearch.do?OC=${LAW_API_KEY}&target=prec&type=JSON&query=${encodeURIComponent(query)}&page=${page}&display=5`;
  const res = await fetch(url);
  const data = await res.json();
  const precs = toList(data?.PrecSearch?.prec);
  if (!precs.length) return `"${query}"에 해당하는 판례를 찾지 못했습니다.`;
  return `## 판례 검색: "${query}"\n\n` + precs.map((p, i) =>
    `${i+1}. **${p.사건명}** (${p.법원명} / ${p.선고일자})\n   사건번호: ${p.사건번호}`
  ).join("\n");
}

async function getLawWithSubordinate(lawName) {
  const url = `${LAW_API_BASE}/lawSearch.do?OC=${LAW_API_KEY}&target=law&type=JSON&query=${encodeURIComponent(lawName)}&display=10`;
  const res = await fetch(url);
  const data = await res.json();
  const laws = toList(data?.LawSearch?.law);
  if (!laws.length) return `"${lawName}" 관련 법령을 찾을 수 없습니다.`;
  const groups = { 법률:[], 시행령:[], 시행규칙:[], 기타:[] };
  for (const l of laws) {
    if (l.법령명한글.includes("시행규칙")) groups.시행규칙.push(l);
    else if (l.법령명한글.includes("시행령")) groups.시행령.push(l);
    else if (l.법령구분 === "법률") groups.법률.push(l);
    else groups.기타.push(l);
  }
  let result = `## "${lawName}" 법령 체계\n\n`;
  for (const [type, items] of Object.entries(groups)) {
    if (items.length) result += `### ${type}\n` + items.map(l => `- **${l.법령명한글}** (시행: ${l.시행일자||"미상"})`).join("\n") + "\n\n";
  }
  return result;
}

async function getLawHistory(lawName) {
  const matched = await fetchLawId(lawName);
  if (!matched) return `"${lawName}" 법령을 찾을 수 없습니다.`;
  const lawData = await fetchLawBody(matched.법령ID);
  const history = toList(lawData?.법령?.연혁?.연혁법령);
  let result = `## ${matched.법령명한글} 개정 이력\n\n- 현행 시행일: **${matched.시행일자||"미상"}**\n- 법령구분: ${matched.법령구분}\n\n`;
  if (history.length) result += `### 개정 이력\n` + history.slice(0,10).map(h => `- ${h.공포일자||""} | ${h.법령명한글||""}`).join("\n");
  else result += `개정 이력 정보를 불러올 수 없습니다.`;
  return result;
}

async function compareLaws(lawName1, lawName2, articleNumber) {
  const [m1, m2] = await Promise.all([fetchLawId(lawName1), fetchLawId(lawName2)]);
  if (!m1) return `"${lawName1}" 법령을 찾을 수 없습니다.`;
  if (!m2) return `"${lawName2}" 법령을 찾을 수 없습니다.`;
  const [d1, d2] = await Promise.all([fetchLawBody(m1.법령ID), fetchLawBody(m2.법령ID)]);
  const extract = (articles, num) => {
    if (!num) return articles.slice(0, 3);
    const n = num.replace(/[^0-9가-힣]/g, "");
    return articles.filter(a => (a.조문번호||"").replace(/[^0-9가-힣]/g,"").includes(n));
  };
  const fmt = (articles) => articles.map(a => `**${a.조문번호}** ${a.조문제목||""}\n${a.조문내용||""}`).join("\n\n") || "(해당 조문 없음)";
  const a1 = toList(d1?.법령?.조문?.조문단위);
  const a2 = toList(d2?.법령?.조문?.조문단위);
  return `## 법령 비교\n\n### 📘 ${m1.법령명한글}\n${fmt(extract(a1, articleNumber))}\n\n---\n\n### 📗 ${m2.법령명한글}\n${fmt(extract(a2, articleNumber))}`;
}

const CONSTRUCTION_MAP = {
  "피난계단":["건축법 시행령","제35조"], "피난":["건축법 시행령","제34조"],
  "방화구획":["건축법 시행령","제46조"], "소방시설":["소방시설 설치 및 관리에 관한 법률",""],
  "스프링클러":["소방시설 설치 및 관리에 관한 법률 시행령",""], "일조권":["건축법","제61조"],
  "건폐율":["건축법","제55조"], "용적률":["건축법","제56조"],
  "내화구조":["건축법 시행령","제56조"], "내진설계":["건축법","제48조"],
  "승강기":["건축법","제64조"], "환기":["건축법","제49조"],
};

async function recommendArticles(keyword) {
  const matched = Object.entries(CONSTRUCTION_MAP).find(([k]) => keyword.includes(k) || k.includes(keyword));
  let result = `## "${keyword}" 관련 조문 추천\n\n`;
  if (matched) {
    const [k, [lawName, articleNo]] = matched;
    result += `### 📌 건설 특화 추천\n키워드 **"${k}"** → **${lawName}** ${articleNo}\n\n`;
    result += await getLawArticle(lawName, articleNo) + "\n\n";
  }
  const url = `${LAW_API_BASE}/lawSearch.do?OC=${LAW_API_KEY}&target=law&type=JSON&query=${encodeURIComponent(keyword)}&display=5`;
  const res = await fetch(url);
  const data = await res.json();
  const laws = toList(data?.LawSearch?.law);
  if (laws.length) result += `### 📚 관련 법령\n` + laws.map(l => `- **${l.법령명한글}**`).join("\n");
  return result;
}

async function searchAdminRule(query, page = 1) {
  const url = `${LAW_API_BASE}/lawSearch.do?OC=${LAW_API_KEY}&target=admrul&type=JSON&query=${encodeURIComponent(query)}&page=${page}&display=10`;
  const res = await fetch(url);
  const data = await res.json();
  const rules = toList(data?.AdmRulSearch?.admrul);
  if (!rules.length) return `"${query}"에 해당하는 행정규칙·고시를 찾지 못했습니다.`;
  return `## 행정규칙·고시: "${query}"\n\n` + rules.map((r, i) =>
    `${i+1}. **${r.행정규칙명}** (${r.발령기관||""} / ${r.공포일자||""})`
  ).join("\n");
}

async function searchInterpretation(query, page = 1) {
  const url = `${LAW_API_BASE}/lawSearch.do?OC=${LAW_API_KEY}&target=expc&type=JSON&query=${encodeURIComponent(query)}&page=${page}&display=5`;
  const res = await fetch(url);
  const data = await res.json();
  const items = toList(data?.ExpcSearch?.expc);
  if (!items.length) return `"${query}"에 해당하는 질의회신을 찾지 못했습니다.`;
  return `## 질의회신: "${query}"\n\n` + items.map((e, i) =>
    `${i+1}. **${e.제목||e.질의제목||""}**\n   기관: ${e.회신기관||""} / ${e.회신일자||""}`
  ).join("\n");
}

async function generateLegalBasis(topic, lawName, articleNumber) {
  const article = await getLawArticle(lawName, articleNumber);
  return `## 법적 근거 자동 생성\n\n**주제:** ${topic}\n**법령:** ${lawName} ${articleNumber||""}\n\n---\n\n${article}\n\n---\n\n### 문서 적용 문구 (초안)\n\n> 본 설계변경은 **${lawName}** ${articleNumber||""}의 규정에 따라 **${topic}**에 관한 기준을 준수하기 위하여 시행함.`;
}

async function searchConstructionLaws(keyword) {
  const targets = ["건축법","건축법 시행령","소방시설 설치 및 관리에 관한 법률","화재의 예방 및 안전관리에 관한 법률","주택법"];
  const results = await Promise.all(targets.map(async (lawName) => {
    try {
      const matched = await fetchLawId(lawName);
      if (!matched) return null;
      const lawData = await fetchLawBody(matched.법령ID);
      const articles = toList(lawData?.법령?.조문?.조문단위);
      const found = articles.filter(a => (a.조문내용||"").includes(keyword) || (a.조문제목||"").includes(keyword));
      if (!found.length) return null;
      return { lawName: matched.법령명한글, articles: found.slice(0,2) };
    } catch { return null; }
  }));
  const valid = results.filter(Boolean);
  if (!valid.length) return `"${keyword}" 키워드가 포함된 조문을 찾지 못했습니다.`;
  let result = `## 건축·소방 통합 검색: "${keyword}"\n\n`;
  for (const { lawName, articles } of valid) {
    result += `### 📘 ${lawName}\n` + articles.map(a =>
      `**${a.조문번호}** ${a.조문제목||""}\n${(a.조문내용||"").slice(0,200)}...`
    ).join("\n\n") + "\n\n";
  }
  return result;
}

// ── 툴 정의 ─────────────────────────────────────

const TOOLS = [
  { name:"search_law", description:"법령명으로 법령을 검색합니다.", inputSchema:{type:"object",properties:{query:{type:"string"},page:{type:"number"}},required:["query"]} },
  { name:"get_law_article", description:"특정 법령의 조문 내용을 조회합니다.", inputSchema:{type:"object",properties:{law_name:{type:"string"},article_number:{type:"string"}},required:["law_name"]} },
  { name:"get_law_full", description:"법령의 전체 본문을 가져옵니다.", inputSchema:{type:"object",properties:{law_name:{type:"string"}},required:["law_name"]} },
  { name:"search_precedent", description:"판례를 검색합니다.", inputSchema:{type:"object",properties:{query:{type:"string"},page:{type:"number"}},required:["query"]} },
  { name:"get_law_with_subordinate", description:"법령과 관련 시행령·시행규칙을 함께 조회합니다.", inputSchema:{type:"object",properties:{law_name:{type:"string"}},required:["law_name"]} },
  { name:"get_law_history", description:"법령의 개정 이력을 조회합니다.", inputSchema:{type:"object",properties:{law_name:{type:"string"}},required:["law_name"]} },
  { name:"compare_laws", description:"두 법령의 조문을 나란히 비교합니다.", inputSchema:{type:"object",properties:{law_name1:{type:"string"},law_name2:{type:"string"},article_number:{type:"string"}},required:["law_name1","law_name2"]} },
  { name:"recommend_articles", description:"키워드로 건축·소방 관련 조문을 자동 추천합니다. (피난계단, 방화구획, 스프링클러 등)", inputSchema:{type:"object",properties:{keyword:{type:"string"}},required:["keyword"]} },
  { name:"search_admin_rule", description:"행정규칙·고시·훈령을 검색합니다. 국토부 고시, 소방청 고시 등.", inputSchema:{type:"object",properties:{query:{type:"string"},page:{type:"number"}},required:["query"]} },
  { name:"search_interpretation", description:"법령 질의회신 사례를 검색합니다.", inputSchema:{type:"object",properties:{query:{type:"string"},page:{type:"number"}},required:["query"]} },
  { name:"generate_legal_basis", description:"설계변경 요청서에 들어갈 법적 근거 문구를 자동 생성합니다.", inputSchema:{type:"object",properties:{topic:{type:"string"},law_name:{type:"string"},article_number:{type:"string"}},required:["topic","law_name"]} },
  { name:"search_construction_laws", description:"건축법·소방법 등 건설 관련 주요 법령 전체에서 키워드를 통합 검색합니다.", inputSchema:{type:"object",properties:{keyword:{type:"string"}},required:["keyword"]} },
];

async function executeTool(name, args) {
  switch(name) {
    case "search_law":               return await searchLaw(args.query, args.page||1);
    case "get_law_article":          return await getLawArticle(args.law_name, args.article_number);
    case "get_law_full":             return await getLawFull(args.law_name);
    case "search_precedent":         return await searchPrecedent(args.query, args.page||1);
    case "get_law_with_subordinate": return await getLawWithSubordinate(args.law_name);
    case "get_law_history":          return await getLawHistory(args.law_name);
    case "compare_laws":             return await compareLaws(args.law_name1, args.law_name2, args.article_number);
    case "recommend_articles":       return await recommendArticles(args.keyword);
    case "search_admin_rule":        return await searchAdminRule(args.query, args.page||1);
    case "search_interpretation":    return await searchInterpretation(args.query, args.page||1);
    case "generate_legal_basis":     return await generateLegalBasis(args.topic, args.law_name, args.article_number);
    case "search_construction_laws": return await searchConstructionLaws(args.keyword);
    default: return `알 수 없는 툴: ${name}`;
  }
}

// ── MCP 엔드포인트 ───────────────────────────────

function makeResult(id, result) { return { jsonrpc:"2.0", id, result }; }
function makeError(id, code, message) { return { jsonrpc:"2.0", id, error:{ code, message } }; }

async function handleRPC(body) {
  const { method, params, id } = body;
  if (method === "initialize") {
    return makeResult(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools:{} },
      serverInfo: { name:"korean-law-mcp", version:"3.0.0" }
    });
  }
  if (method === "tools/list") return makeResult(id, { tools: TOOLS });
  if (method === "tools/call") {
    const { name, arguments: args } = params;
    try {
      const text = await executeTool(name, args||{});
      return makeResult(id, { content:[{ type:"text", text }] });
    } catch(e) {
      return makeError(id, -32000, `툴 실행 오류: ${e.message}`);
    }
  }
  if (method === "notifications/initialized") return null;
  return makeError(id, -32601, `지원하지 않는 메서드: ${method}`);
}

// ── SSE 엔드포인트 ───────────────────────────────

app.get("/api/mcp", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("Access-Control-Allow-Origin", "*");

  // 연결 유지용 heartbeat
  const heartbeat = setInterval(() => {
    res.write(": heartbeat\n\n");
  }, 15000);

  req.on("close", () => clearInterval(heartbeat));
});

app.post("/api/mcp", async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json");

  try {
    const response = await handleRPC(req.body);
    if (!response) return res.status(204).send();
    res.json(response);
  } catch(e) {
    res.status(500).json(makeError(null, -32000, e.message));
  }
});

app.get("/health", (req, res) => {
  res.json({ status:"ok", version:"3.0.0", tools: TOOLS.length });
});

app.listen(PORT, () => {
  console.log(`한국 법령 MCP 서버 실행 중: http://localhost:${PORT}`);
});
