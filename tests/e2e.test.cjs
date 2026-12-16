/* End-to-end smoke test for TaskFlow using headless Chrome (Puppeteer).
   Run: node tests/e2e.test.cjs
   Serves the project folder itself on a random localhost port. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('/home/hatch/workspace/tools/media-stack/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.md': 'text/markdown' };

let passed = 0;
function check(name, condition) {
  if (!condition) throw new Error('FAIL: ' + name);
  passed += 1;
  console.log('PASS ' + passed + '. ' + name);
}

async function main() {
  const server = http.createServer((req, res) => {
    const urlPath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
    const file = path.join(ROOT, urlPath);
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';

  const browser = await puppeteer.launch({
    executablePath: '/home/hatch/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1360, height: 900 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  const text = (sel) => page.$eval(sel, (el) => el.textContent.trim());
  const count = (sel) => page.$$eval(sel, (els) => els.length);
  const visibleTitles = () => page.$$eval('.task-title', (els) => els.map((e) => e.textContent));

  await page.goto(url, { waitUntil: 'networkidle0' });
  check('page loads with seeded sample tasks', (await count('.task')) === 3);
  check('stats: total=3 completed=1 pending=2',
    (await text('#statTotal')) === '3' && (await text('#statCompleted')) === '1' && (await text('#statPending')) === '2');
  check('progress bar shows 33%', (await text('#progressPercent')) === '33%');
  check('clear-search button hidden until searching',
    await page.$eval('#clearSearchBtn', (el) => getComputedStyle(el).display === 'none'));

  // Validation: empty title
  await page.click('#addBtn');
  check('empty title shows validation error', await page.$eval('#formError', (el) => !el.hidden && el.textContent.length > 0));
  check('empty title did not add a task', (await count('.task')) === 3);

  // Add a high-priority task with notes
  await page.type('#taskTitle', 'Buy milk for testing');
  await page.type('#taskNotes', 'Oat milk, 1 litre');
  await page.select('#taskPriority', 'high');
  await page.click('#addBtn');
  check('add task works (now 4)', (await count('.task')) === 4 && (await text('#statTotal')) === '4');
  check('new task is first with High badge',
    (await visibleTitles())[0] === 'Buy milk for testing' &&
    (await page.$eval('.task .badge', (el) => el.textContent)) === 'high');

  // Search + clear search
  await page.type('#searchInput', 'milk');
  check('search filters to 1 result', (await count('.task')) === 1);
  await page.click('#clearSearchBtn');
  check('clear search restores list', (await count('.task')) === 4);
  await page.type('#searchInput', 'zzz-no-match');
  check('no-match search shows empty state', await page.$eval('#emptyState', (el) => !el.hidden));
  await page.click('#clearSearchBtn');

  // Status filter chips
  await page.click('[data-filter="completed"]');
  check('Completed chip shows only completed', (await count('.task')) === 1);
  await page.click('[data-filter="pending"]');
  check('Pending chip shows only pending', (await count('.task')) === 3);
  await page.click('[data-filter="all"]');

  // Sidebar priority view
  await page.click('[data-view="high"]');
  check('sidebar High view filters by priority', (await count('.task')) === 2);
  check('page title updates to High priority', (await text('#pageTitle')) === 'High priority');
  await page.click('[data-view="all"]');

  // Complete the milk task
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('.task')]
      .find((el) => el.querySelector('.task-title').textContent === 'Buy milk for testing');
    item.querySelector('[data-action="toggle"]').click();
  });
  check('toggle complete updates stats (completed=2)', (await text('#statCompleted')) === '2');

  // Edit it
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('.task')]
      .find((el) => el.querySelector('.task-title').textContent === 'Buy milk for testing');
    item.querySelector('[data-action="edit"]').click();
  });
  check('edit dialog opens', await page.$eval('#editBackdrop', (el) => !el.hidden));
  await page.evaluate(() => { document.getElementById('editTitle').value = ''; });
  await page.type('#editTitle', 'Buy oat milk (edited)');
  await page.select('#editPriority', 'low');
  await page.click('#editSaveBtn');
  check('edit saves new title + priority',
    (await visibleTitles()).includes('Buy oat milk (edited)'));

  // Edit validation
  await page.evaluate(() => document.querySelector('.task [data-action="edit"]').click());
  await page.evaluate(() => { document.getElementById('editTitle').value = '   '; });
  await page.click('#editSaveBtn');
  check('edit with blank title is rejected', await page.$eval('#editError', (el) => !el.hidden));
  await page.click('#editCancelBtn');
  check('edit cancel closes dialog', await page.$eval('#editBackdrop', (el) => el.hidden));

  // Sort A-Z
  await page.select('#sortSelect', 'title');
  const titles = await visibleTitles();
  check('sort by title A-Z works', JSON.stringify(titles) === JSON.stringify([...titles].sort((a, b) => a.localeCompare(b))));
  await page.select('#sortSelect', 'created-desc');

  // XSS safety
  await page.type('#taskTitle', '<img src=x onerror=alert(1)>');
  await page.click('#addBtn');
  check('XSS payload rendered as text, no <img> injected',
    (await count('.task img')) === 0 && (await visibleTitles()).some((t) => t.includes('<img')));
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('.task')]
      .find((el) => el.querySelector('.task-title').textContent.includes('<img'));
    item.querySelector('[data-action="delete"]').click();
  });

  // Delete + Undo
  const beforeDelete = await count('.task');
  await page.evaluate(() => document.querySelector('.task [data-action="delete"]').click());
  check('delete removes task', (await count('.task')) === beforeDelete - 1);
  await page.click('#toastActionBtn');
  check('undo restores deleted task', (await count('.task')) === beforeDelete);

  // Dark mode + persistence across reload
  await page.click('#themeToggle');
  check('dark mode toggle works', await page.$eval('html', (el) => el.getAttribute('data-theme')) === 'dark');
  const totalBefore = await text('#statTotal');
  await page.reload({ waitUntil: 'networkidle0' });
  check('tasks persist after refresh (LocalStorage)', (await text('#statTotal')) === totalBefore);
  check('dark theme persists after refresh',
    await page.$eval('html', (el) => el.getAttribute('data-theme')) === 'dark');
  await page.screenshot({ path: path.join(ROOT, 'screenshot-dark.png') });
  await page.click('#themeToggle');
  await page.screenshot({ path: path.join(ROOT, 'screenshot-light.png') });
  check('light mode toggle back works', await page.$eval('html', (el) => el.getAttribute('data-theme')) === 'light');

  // Clear completed
  const completedBefore = Number(await text('#statCompleted'));
  await page.click('#clearCompletedBtn');
  check('clear completed removes completed tasks',
    completedBefore > 0 && (await text('#statCompleted')) === '0');
  check('clear completed button disables when none left',
    await page.$eval('#clearCompletedBtn', (el) => el.disabled));

  // Mobile layout does not overflow horizontally
  await page.setViewport({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'networkidle0' });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('mobile layout has no horizontal overflow', overflow <= 1);
  await page.screenshot({ path: path.join(ROOT, 'screenshot-mobile.png') });

  check('no console/page errors during the whole run', errors.length === 0);
  if (errors.length) console.error(errors);

  await browser.close();
  server.close();
  console.log('\nALL ' + passed + ' CHECKS PASSED');
}

main().catch((err) => { console.error(err.message); process.exit(1); });
