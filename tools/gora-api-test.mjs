// 楽天GORA API テスト(golf.otsdguide.org 用の事前検証)
// 秘密情報(アプリID・アクセスキー・アフィリエイトID)はログに出さない。

const APP_ID = process.env.RAKUTEN_APP_ID || "";
const ACCESS_KEY = process.env.RAKUTEN_ACCESS_KEY || "";
const AFFILIATE_ID = process.env.RAKUTEN_AFFILIATE_ID || "";
const SITE_URL = process.env.SITE_BASE_URL || "https://otsdguide.org/";

const BASE = "https://openapi.rakuten.co.jp/engine/api/Gora";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;

async function call(api, params) {
  const wait = 1300 - (Date.now() - last);
  if (wait > 0) await sleep(wait);
  last = Date.now();
  const url = new URL(`${BASE}/${api}/20170623`);
  url.searchParams.set("applicationId", APP_ID);
  url.searchParams.set("accessKey", ACCESS_KEY);
  if (AFFILIATE_ID) url.searchParams.set("affiliateId", AFFILIATE_ID);
  url.searchParams.set("format", "json");
  url.searchParams.set("formatVersion", "2");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  for (let i = 0; i < 3; i++) {
    const res = await fetch(url, { headers: { Origin: SITE_URL, Referer: SITE_URL } });
    if (res.status === 429) { await sleep(5000); continue; }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    if (!res.ok) return { ok: false, status: res.status, body: text.slice(0, 300) };
    return { ok: true, json };
  }
  return { ok: false, status: 429, body: "rate limited" };
}

function ymd(d) {
  return d.toISOString().slice(0, 10);
}
function jst(offsetDays) {
  const d = new Date(Date.now() + 9 * 3600e3);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d;
}
const hr = (t) => console.log(`\n========== ${t} ==========`);

function plansOf(item) {
  return item.planInfo || item.PlanInfo || [];
}

async function main() {
  console.log(`appId:${APP_ID ? "set" : "MISSING"} accessKey:${ACCESS_KEY ? "set" : "MISSING"} affiliateId:${AFFILIATE_ID ? "set" : "empty"} site:${SITE_URL}`);

  // 1. エリアコードの確認(千葉=12を想定)
  hr("1. ゴルフ場検索 areaCode=12");
  const c1 = await call("GoraGolfCourseSearch", { areaCode: 12, hits: 30, page: 1 });
  if (!c1.ok) { console.log("FAILED", c1.status, c1.body); return; }
  const j1 = c1.json;
  console.log("count:", j1.count, "pageCount:", j1.pageCount);
  const it1 = j1.Items || [];
  console.log("first item keys:", Object.keys(it1[0] || {}).join(","));
  for (const it of it1.slice(0, 8)) console.log(" -", it.golfCourseName, "|", it.address, "| 平日最安", it.lowestWeekdayPrice ?? it.lowestPrice, "| 休日最安", it.lowestHolidayPrice, "| 評価", it.evaluation);

  // 2. 千葉の全ゴルフ場名から「ショート」を探す
  hr("2. 千葉のショートコース(名前に「ショート」「ショートコース」「ガーデン」)");
  const all = [...it1];
  for (let p = 2; p <= Math.min(j1.pageCount || 1, 8); p++) {
    const r = await call("GoraGolfCourseSearch", { areaCode: 12, hits: 30, page: p });
    if (r.ok) all.push(...(r.json.Items || []));
  }
  console.log("千葉の掲載ゴルフ場数(取得分):", all.length);
  const shorts = all.filter((x) => /ショート|short|パー3|par3|9H|ガーデン/i.test(x.golfCourseName + (x.golfCourseCaption || "")));
  console.log("名前・説明にショート系の語を含む:", shorts.length);
  for (const s of shorts.slice(0, 15)) console.log(" -", s.golfCourseName, "|", (s.golfCourseCaption || "").slice(0, 40));
  const k = await call("GoraGolfCourseSearch", { keyword: "ショート", areaCode: 12, hits: 30 });
  console.log("keyword=ショート 検索:", k.ok ? `${k.json.count}件 ` + (k.json.Items || []).slice(0, 10).map((x) => x.golfCourseName).join(" / ") : `FAILED ${k.status} ${k.body}`);

  // 3. プラン検索(次の土曜)
  const today = jst(0);
  const sat = jst((6 - today.getUTCDay() + 7) % 7 || 7);
  hr(`3. プラン検索 千葉 ${ymd(sat)}(土) 安い順`);
  const p1 = await call("GoraPlanSearch", { areaCode: 12, playDate: ymd(sat), sort: "price", hits: 30 });
  if (!p1.ok) { console.log("FAILED", p1.status, p1.body); }
  else {
    const items = p1.json.Items || [];
    console.log("count:", p1.json.count, "pageCount:", p1.json.pageCount);
    console.log("item keys:", Object.keys(items[0] || {}).join(","));
    const pl = plansOf(items[0])[0] || {};
    console.log("plan keys:", Object.keys(pl).join(","));
    const cal = pl.callInfo || pl.CallInfo;
    if (cal) console.log("callInfo keys:", Object.keys(Array.isArray(cal) ? cal[0] : cal).join(","));
    for (const it of items.slice(0, 6)) {
      const p = plansOf(it)[0] || {};
      console.log(" -", it.golfCourseName, "|", p.planName, "|", p.price, "円 | 昼食", p.lunch, "| 2サム", p.plan2sum ?? "", "| ラウンド", p.round);
    }
    const sample = plansOf(items[0])[0] || {};
    const ci = sample.callInfo || {};
    const anyUrl = JSON.stringify(sample).match(/https?:\/\/[^"]+/g) || [];
    console.log("URLs in first plan (host only):", [...new Set(anyUrl.map((u) => new URL(u).host + new URL(u).pathname.split("/").slice(0, 3).join("/")))].join(" , "));
    console.log("affiliate形式のURLを含むか:", /hb\.afl\.rakuten|afl\.rakuten/.test(JSON.stringify(items)) ? "YES" : "NO");
    // 1人予約・オープンコンペ・レッスンの手がかり
    const names = items.flatMap((it) => plansOf(it).map((p) => p.planName || ""));
    console.log("プラン名に『1人』『一人』『ひとり』:", names.filter((n) => /1人|一人|ひとり/.test(n)).length, "/", names.length);
  }

  // 4. 条件つき(昼食付き・2サム・オープンコンペ・レッスン・ハーフ・早朝)
  hr(`4. 条件つきプラン件数 ${ymd(sat)}`);
  for (const [label, prm] of [["昼食付き", { planLunch: 1 }], ["2サム保証", { plan2sum: 1 }], ["オープンコンペ", { planOpenCompe: 1 }], ["レッスン付き", { planLesson: 1 }], ["ハーフ", { planHalfRound: 1 }], ["早朝", { planEarly: 1 }], ["GORA限定", { planGoraOrg: 1 }]]) {
    const r = await call("GoraPlanSearch", { areaCode: 12, playDate: ymd(sat), sort: "price", hits: 3, ...prm });
    if (!r.ok) { console.log(label, "FAILED", r.status, r.body); continue; }
    const top = (r.json.Items || [])[0];
    const tp = top ? plansOf(top)[0] || {} : {};
    console.log(`${label}: ${r.json.count}件  最安: ${top ? top.golfCourseName + " " + tp.price + "円" : "-"}`);
  }

  // 5. 14日分の最安値
  hr("5. 今後14日の千葉の最安プラン");
  for (let d = 1; d <= 14; d++) {
    const day = jst(d);
    const r = await call("GoraPlanSearch", { areaCode: 12, playDate: ymd(day), sort: "price", hits: 1 });
    const w = "日月火水木金土"[day.getUTCDay()];
    if (!r.ok) { console.log(ymd(day), w, "FAILED", r.status); continue; }
    const top = (r.json.Items || [])[0];
    const tp = top ? plansOf(top)[0] || {} : {};
    console.log(`${ymd(day)}(${w}) 件数${r.json.count} 最安 ${tp.price ?? "-"}円 ${top ? top.golfCourseName : ""}`);
  }
  console.log("\nDONE");
}

main().catch((e) => { console.error("ERROR", e.message); process.exit(1); });
