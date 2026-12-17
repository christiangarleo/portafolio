/* Browser QA for the feature branch. Requires playwright and a local static server on :8765. */
import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {chromium} from "playwright";

const origin="http://127.0.0.1:8765";
const screenshots="test-artifacts/notifications";
mkdirSync(screenshots,{recursive:true});

test("preview pill renders on real Chromium at desktop and mobile widths", {timeout:90000}, async t => {
  const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
    await page.goto(origin+"/portafolio/?cgaNoticesPreview=1&lang=es",{waitUntil:"domcontentloaded"});
    const notice=page.locator(".cgaPortfolioNotice.is-visible");
    await notice.waitFor({timeout:20000});
    assert.match(await notice.innerText(),/Vista previa/);
    assert.doesNotMatch(await notice.innerText(),/actividad de prueba|sin actividad real/i);
    assert.equal(await notice.locator(".cgaNoticeIcon").count(),1);
    assert.equal(await notice.locator(".cgaNoticeCopy > *").count(),3);
    assert.match(await notice.innerText(),/simulada/);
    assert.match(await notice.locator("strong").innerText(),/Visita al perfil/);
    assert.equal(await notice.evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(17, 17, 17)");
    assert.equal(await page.evaluate(()=>window.CGAPortfolioNotifications.status().previewEnabled),true);
    await page.screenshot({path:screenshots+"/desktop-light.png"});

    await page.evaluate(()=>document.documentElement.dataset.theme="dark");
    await page.waitForTimeout(200);
    assert.equal(await notice.evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(255, 255, 255)");
    await page.screenshot({path:screenshots+"/desktop-dark.png"});

    await page.setViewportSize({width:390,height:844});
    const box=await notice.boundingBox();
    assert.ok(box && box.x>=0 && box.x+box.width<=391,
      "mobile pill must fit screen: "+JSON.stringify(box));
    await page.screenshot({path:screenshots+"/mobile-dark.png"});
    await page.close();
  } finally {await browser.close();}
});

test("notification exclusions work in video paths and post-request confirmation", {timeout:90000}, async () => {
  const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.goto(origin+"/video/?cgaNoticesPreview=1",{waitUntil:"domcontentloaded"});
    assert.equal(await page.locator(".cgaPortfolioNotice").count(),0);
    await page.goto(origin+"/mensaje/?cgaNoticesPreview=1",{waitUntil:"domcontentloaded"});
    await page.waitForTimeout(250);
    assert.equal(await page.locator(".cgaPortfolioNotice").count(),0);

    await page.goto(origin+"/empresa/?cgaNoticesPreview=1",{waitUntil:"domcontentloaded"});
    const pill=page.locator(".cgaPortfolioNotice.is-visible");
    await pill.waitFor({timeout:20000});
    await page.evaluate(() => {
      const section=document.getElementById("emptySection");
      if (!section) throw new Error("Missing company confirmation element");
      section.classList.add("cgaRequestComplete");
    });
    await page.waitForFunction(() => {
      const pill=document.querySelector(".cgaPortfolioNotice");
      return pill && pill.hidden === true;
    },{timeout:5000});
    assert.equal(await pill.count(),0);
    await page.screenshot({path:screenshots+"/confirmation-excluded.png"});
    await page.close();
  } finally {await browser.close();}
});

test("synchronized index is independent of browser context and page route", {timeout:60000}, async () => {
  const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  try {
    const a=await browser.newPage(),b=await browser.newPage();
    await Promise.all([
      a.goto(origin+"/?cgaNoticesPreview=1",{waitUntil:"domcontentloaded"}),
      b.goto(origin+"/descargar/?cgaNoticesPreview=1",{waitUntil:"domcontentloaded"})
    ]);
    await Promise.all([
      a.locator(".cgaPortfolioNotice.is-visible").waitFor({timeout:20000}),
      b.locator(".cgaPortfolioNotice.is-visible").waitFor({timeout:20000})
    ]);
    const sa=await a.evaluate(()=>window.CGAPortfolioNotifications.status());
    const sb=await b.evaluate(()=>window.CGAPortfolioNotifications.status());
    assert.equal(sa.weekSlots,sb.weekSlots);
    assert.equal(sa.previewEnabled,true);
    assert.equal(sb.previewEnabled,true);
  } finally {await browser.close();}
});

test("nine activity categories render bilingual with identifiable simulation and semantic assets", {timeout:180000}, async () => {
  const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
    await page.goto(origin+"/portafolio/?cgaNoticesPreview=1&lang=es",{waitUntil:"domcontentloaded"});
    await page.locator(".cgaPortfolioNotice.is-visible").waitFor({timeout:25000});
    await page.waitForFunction(()=>window.CGAPortfolioNotifications.previewCount()===100,{timeout:20000});
    const icons=["request","cv","portfolio","profile","video","contact","linkedin","share","whatsapp"];
    for(const language of ["es","en"]) {
      await page.evaluate(l=>{document.documentElement.lang=l},language);
      for(const theme of ["light","dark"]) {
        await page.evaluate(t=>{document.documentElement.dataset.theme=t},theme);
        for(const icon of icons) {
          const ok=await page.evaluate(i=>window.CGAPortfolioNotifications.previewByIcon(i),icon);
          assert.equal(ok,true,"Missing preview "+icon);
          const notice=page.locator(".cgaPortfolioNotice.is-visible");
          assert.equal(await notice.locator(".cgaNoticeIcon").getAttribute("data-icon"),icon);
          assert.equal(await notice.evaluate(el=>getComputedStyle(el).backgroundColor),theme==="dark"?"rgb(255, 255, 255)":"rgb(17, 17, 17)");
          assert.equal(await notice.locator(".cgaNoticeCopy > *").count(),3);
          const lines=await notice.locator(".cgaNoticeCopy > *").allInnerTexts();
          assert.ok(lines[0] && lines[1] && lines[2]);
          assert.match(lines[2],language==="es"?/Vista previa · simulada/:/Preview · simulated/);
          const img=notice.locator(".cgaNoticeArtwork");
          assert.equal(await img.count(),1);
          assert.match(await img.getAttribute("src"),new RegExp("/notification-icons/"+icon+"\\.webp$"));
          await img.evaluate(node=>node.decode());
          assert.equal(await img.evaluate(node=>node.naturalWidth>0),true);
          await notice.screenshot({path:screenshots+"/activity-"+icon+"-"+language+"-"+theme+".png"});
        }
      }
    }
    await page.setViewportSize({width:390,height:844});
    for(const language of ["es","en"]) {
      await page.evaluate(l=>{document.documentElement.lang=l},language);
      for(const theme of ["light","dark"]) {
        await page.evaluate(t=>{document.documentElement.dataset.theme=t},theme);
        for(const icon of icons) {
          assert.equal(await page.evaluate(i=>window.CGAPortfolioNotifications.previewByIcon(i),icon),true);
          const notice=page.locator(".cgaPortfolioNotice.is-visible");
          const box=await notice.boundingBox();
          assert.ok(box && box.width<=280 && box.x>=0 && box.x+box.width<=391,"mobile bounds "+icon+" "+language);
          assert.match(await notice.locator("small").innerText(),language==="es"?/^Simulada · /:/^Simulated · /);
          const actionLayout=await notice.locator(".cgaNoticeCopy > span").evaluate(el=>({height:el.getBoundingClientRect().height,lineHeight:parseFloat(getComputedStyle(el).lineHeight),whiteSpace:getComputedStyle(el).whiteSpace}));
          assert.equal(actionLayout.whiteSpace,"nowrap");
          assert.ok(actionLayout.height<=actionLayout.lineHeight+1,"mobile action must remain one visual line: "+icon);
          assert.equal(await notice.evaluate(el=>getComputedStyle(el).backgroundColor),theme==="dark"?"rgb(255, 255, 255)":"rgb(17, 17, 17)");
          await notice.screenshot({path:screenshots+"/activity-mobile-"+icon+"-"+language+"-"+theme+".png"});
        }
      }
    }
  } finally {await browser.close();}
});

test("public mode never renders unverified activity or editorial CTA as live social proof", {timeout:30000}, async () => {
  const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    await page.goto(origin+"/portafolio/?lang=es",{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>Boolean(window.CGAPortfolioNotifications),{timeout:15000});
    assert.equal(await page.evaluate(()=>window.CGAPortfolioNotifications.status().previewEnabled),false);
    assert.equal(await page.locator(".cgaPortfolioNotice.is-visible").count(),0);
    await page.waitForTimeout(1200);
    assert.equal(await page.locator(".cgaPortfolioNotice.is-visible").count(),0);
  } finally {await browser.close();}
});
