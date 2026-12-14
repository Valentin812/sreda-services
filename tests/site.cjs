// Запуск: node tests/site.cjs (Playwright и Chromium или Chrome).
// Локальные страницы и имитация ответов CRM. Реальных сетевых запросов нет.
const assert = require('node:assert/strict');
const {existsSync} = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {products} = require('../products.json');

const root = path.resolve(__dirname, '..');
const base = 'https://sredadop.ru/';

async function check(browser, mobile) {
  const viewport = mobile ? {width: 320, height: 640} : {width: 1280, height: 720};
  const context = await browser.newContext({viewport, isMobile: mobile, hasTouch: mobile,
    reducedMotion: 'reduce', serviceWorkers: 'block'});
  const unexpected = [], errors = [], crmLeads = [], checks = [];
  let state = {json: {active: false}}, crmAnswer = {json: {ok: true}};
  let catalogAvailable = true;
  await context.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.href === 'https://crmdop.ru/webhooks/site-leads/sreda') {
      if (req.method() === 'GET') {
        checks.push(req.postData());
        return state === 'offline' ? route.abort() : route.fulfill(state);
      }
      if (req.method() === 'POST') {
        crmLeads.push(JSON.parse(req.postData()));
        return crmAnswer === 'offline' ? route.abort() : route.fulfill(crmAnswer);
      }
      return route.abort();
    }
    if (req.method() !== 'GET' || (!url.href.startsWith(base) && ['fetch','xhr','ping'].includes(req.resourceType()))) {
      unexpected.push([req.method(), url.origin]);
      return route.abort();
    }
    if (url.href.startsWith(base)) {
      const file = url.pathname === '/' ? 'index.html' : path.basename(url.pathname);
      if (file === 'products.json' && !catalogAvailable) return route.fulfill({status: 503});
      return route.fulfill({path: path.join(root, file)});
    }
    if (req.resourceType() === 'stylesheet') return route.fulfill({contentType: 'text/css', body: ''});
    if (req.resourceType() === 'image') return route.fulfill({path: path.join(root, 'favicon.svg')});
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  const open = async file => {
    await page.goto(base + file);
    const canonical = file === 'index.html' ? base : base + file;
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), canonical);
    assert.equal(await page.locator('meta[property="og:url"]').getAttribute('content'), canonical);
    assert.deepEqual(await page.locator('a.brand,a.footer-brand').evaluateAll(as => as.map(a => a.href)), [base, base]);
  };
  const dialog = page.locator('#lead-modal');
  const field = name => dialog.locator(`[name="${name}"]`);
  const submit = dialog.locator('button[type=submit]');
  const note = dialog.locator('#lead-note');
  const send = async (posts = 1) => {
    const before = crmLeads.length, checked = checks.length;
    await submit.click();
    await page.waitForFunction(() => !document.querySelector('#lead-form button').disabled);
    assert.equal(checks.length, checked + 1);
    assert.equal(crmLeads.length, before + posts);
    assert.deepEqual(unexpected, [], 'Единственный получатель заявки — CRM');
    if (posts) assert.deepEqual(Object.keys(crmLeads.at(-1)).sort(), ['company','email','name','page','phone','position','staff']);
  };

  await open('');
  await page.locator('.hero a').click();
  const row = page.locator('.service-row').last();
  assert.equal(await page.locator('.service-row').count(), 6);
  assert.equal(await row.getAttribute('href'), '#mortgage');
  if (!mobile) {
    const box = await row.boundingBox();
    assert.ok(box.y + box.height <= viewport.height);
    assert.equal(box.height, 75);
    await row.hover();
    assert.equal((await row.boundingBox()).height, 112);
  }
  if (mobile) await row.tap();
  else await row.click();
  assert.equal(await row.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
  if (!mobile) assert.ok(await page.locator('#mortgage .button').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  assert.doesNotMatch(await page.locator('#mortgage').innerText(), /₽|пакет|калькулятор/i);
  await page.locator('.lead-fab').click();
  assert.equal(await dialog.locator('#lead-product').textContent(), 'Ипотечный сервис');
  await field('name').fill('Тест');
  await field('phone').fill('+7 (000) 000-00-00');
  await field('consent').check();
  await send(0);
  assert.deepEqual(checks, [null]);
  assert.match(await note.innerText(), /приостановлен.*не отправлены/i);
  assert.equal(await field('phone').inputValue(), '+7 (000) 000-00-00');
  state = {json: {active: true}};
  await send();
  assert.deepEqual(crmLeads[0], {name:'Тест', phone:'+7 (000) 000-00-00', email:'', company:'', position:'', staff:'', page:'/mortgage.html'});
  assert.match(await note.innerText(), /Заявка отправлена/);
  await page.keyboard.press('Escape');
  await page.locator('#mortgage .button').click();
  await page.waitForURL(base + 'mortgage.html');
  await page.locator('.contact-panel [data-lead]').click();
  assert.ok(await dialog.isVisible());
  await submit.focus();
  await page.keyboard.press('Tab');
  assert.ok(await dialog.locator('[data-close]').evaluate(el => el === document.activeElement));
  await page.keyboard.press('Shift+Tab');
  assert.ok(await submit.evaluate(el => el === document.activeElement));
  await field('name').fill('Тест');
  await field('phone').fill('x');
  await field('consent').check();
  await submit.click();
  assert.equal(await field('phone').getAttribute('aria-invalid'), 'true');
  await field('phone').fill('+7 (000) 000-00-00');
  for (const [name, value] of [['email','ошибка'], ['staff','-1'], ['staff','1.5']]) {
    await field(name).fill(value);
    await submit.click();
    assert.equal(await field(name).getAttribute('aria-invalid'), 'true');
    await field(name).clear();
  }
  await field('consent').uncheck();
  await submit.click();
  assert.equal(crmLeads.length, 1, 'Невалидная заявка не должна уходить');
  assert.equal(checks.length, 2);
  await field('consent').check();
  for (state of [{status: 503, json: {active: true}}, {json: {active: 'true'}}, {body: '<html>Вход</html>'}, 'offline']) {
    await send(0);
    assert.match(await note.innerText(), /Данные не отправлены/i);
    assert.equal(await field('name').inputValue(), 'Тест');
  }
  state = {json: {active: true}};
  for (crmAnswer of [{status: 503, json: {ok: true}}, {status: 403, json: {ok: false}}, {json: {ok: false}},
    {json: {success: true}}, {body: 'OK'}, {body: '<html>Вход</html>'},
    {headers: {'Access-Control-Allow-Origin': 'https://other.invalid'}, json: {ok: true}}, 'offline']) {
    await send();
    assert.match(await note.innerText(), /не удалось подтвердить/i, JSON.stringify(crmAnswer));
    assert.equal(await field('name').inputValue(), 'Тест');
    assert.ok(await field('consent').isChecked());
  }
  crmAnswer = {json: {ok: true}};
  const prior = crmLeads.length, checked = checks.length;
  await dialog.locator('form').evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
  await page.waitForFunction(() => !document.querySelector('#lead-form button').disabled);
  assert.equal(checks.length, checked + 1);
  assert.equal(crmLeads.length, prior + 1, 'Повторное нажатие не создаёт вторую заявку');
  assert.match(await note.innerText(), /Заявка отправлена/);
  assert.equal(await field('phone').inputValue(), '');
  await page.keyboard.press('Escape');
  await page.locator('.single [data-lead]').click();
  assert.equal(await note.textContent(), '');
  await dialog.locator('[data-close]').click();

  for (const [i, product] of products.entries()) {
    await open(product.page);
    const links = await page.locator('.detail-navigation a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    assert.deepEqual(links, [products.at(i - 1).page, 'index.html#services', products[(i + 1) % products.length].page]);
    await page.locator('main [data-lead],.lead-fab').first().click();
    assert.ok(await dialog.isVisible());
    await field('name').fill('Тест');
    await field('phone').fill('80000000000');
    await field('consent').check();
    await send();
    assert.equal(crmLeads.at(-1).page, '/' + product.page);
    assert.match(await note.innerText(), /Заявка отправлена/);
  }
  assert.equal(crmLeads.length, prior + 1 + products.length);
  assert.ok(checks.every(body => body === null));
  assert.deepEqual(unexpected, []);
  catalogAvailable = false;
  await open('index.html');
  assert.equal(await page.locator('.service-row').count(), products.length);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`${viewport.width}×${viewport.height}: каталог, навигация, формы, заявки только в CRM — OK`);
}

(async () => {
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : {channel: 'chrome'});
  try {
    await check(browser, false);
    await check(browser, true);
  } finally {
    await browser.close();
  }
})();
