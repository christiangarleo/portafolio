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
    assert.match(await notice.locator("strong").innerText(),/Solicitud de currículum/);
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
