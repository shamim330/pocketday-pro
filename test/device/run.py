"""Drives the signed release on an emulator in airplane mode, the way a person would. Writes results/report.md."""
import re, subprocess, sys, time, os, xml.etree.ElementTree as ET
OUT, RES, API = sys.argv[1], sys.argv[2], int(sys.argv[3]); os.makedirs(RES, exist_ok=True); P = 'com.pocketday.pro'; rows = []
def sh(*a, t=120, b=False):
    r = subprocess.run(['adb', *a], capture_output=True, timeout=t); return r.stdout if b else (r.stdout + r.stderr).decode('utf8', 'replace')
def say(n, ok, note=''): rows.append((n, ok, note)); print(('PASS ' if ok else 'FAIL ') + n, note if not ok else '', flush=True)
def nodes(depth=0):
    for _ in range(4):
        sh('shell', 'uiautomator', 'dump', '/sdcard/u.xml'); x = sh('exec-out', 'cat', '/sdcard/u.xml', b=True)
        try: r = [n.attrib for n in ET.fromstring(x).iter('node')]
        except ET.ParseError: time.sleep(1); continue
        # A slow emulator sometimes shows "<system app> isn't responding" over everything. Waiting is the safe answer.
        if depth < 3 and any("isn't responding" in (n.get('text') or '') for n in r):
            w = [n for n in r if (n.get('text') or '') == 'Wait']
            if w: b = list(map(int, re.findall(r'\d+', w[0]['bounds']))); sh('shell', 'input', 'tap', str((b[0] + b[2]) // 2), str((b[1] + b[3]) // 2)); time.sleep(2); return nodes(depth + 1)
        return r
    return []
box = lambda n: list(map(int, re.findall(r'\d+', n['bounds'])))
def find(s, exact=False, cls=None):
    r = []
    for n in nodes():
        for v in (n.get('content-desc', ''), n.get('text', '')):
            if (v == s if exact else s.lower() in v.lower()) and (not cls or cls in n['class']): r.append(n); break
    return [n for n in r if box(n)[3] > box(n)[1] and box(n)[2] > box(n)[0]]
def wait(s, t=20, **k):
    e = time.time() + t
    while time.time() < e:
        r = find(s, **k)
        if r: return r
        time.sleep(.6)
    raise AssertionError(f'"{s}" did not appear')
def touch(x, y): sh('shell', 'input', 'tap', str(x), str(y)); time.sleep(.7)
W = H = 0
def swipe(up=True): sh('shell', 'input', 'swipe', str(W // 2), str(int(H * (.7 if up else .35))), str(W // 2), str(int(H * (.35 if up else .7))), '350'); time.sleep(.8)
def tap(s, exact=False, scroll=6, last=True, **k):
    for i in range(scroll + 1):
        r = [n for n in find(s, exact, **k) if box(n)[1] > 60]
        if r: b = box(r[-1 if last else 0]); touch((b[0] + b[2]) // 2, (b[1] + b[3]) // 2); return
        if i < scroll: swipe() if i else time.sleep(1)
    raise AssertionError(f'"{s}" not found')
def typ(label, text):
    tap(label, cls='EditText'); sh('shell', 'input', 'text', text.replace(' ', '%s')); time.sleep(.4); sh('shell', 'input', 'keyevent', '111'); time.sleep(.5)
def back(): sh('shell', 'input', 'keyevent', '4'); time.sleep(.9)
def seen(): return ' | '.join((n.get('content-desc') or '') + ' ' + (n.get('text') or '') for n in nodes())
def shot(n): open(f'{RES}/{n}.png', 'wb').write(sh('exec-out', 'screencap', '-p', b=True))
def start(): sh('shell', 'am', 'start', '-n', f'{P}/.MainActivity'); time.sleep(3)
SETUP = ('Android parts: keys, receipt encryption, English and Bengali text reading, PDF, backup, reminders', 'Airplane mode is on before installing', 'Signed release installs on a clean device', 'Installed app does not hold the internet permission')
def home():
    if P not in sh('shell', 'dumpsys', 'activity', 'activities')[:200000] or not find('Total Available Balance') and not find('মোট ব্যবহারযোগ্য ব্যালেন্স'):
        start(); time.sleep(1)
        if find('Enter your PIN'): pin()
        for _ in range(4):
            if find('Total Available Balance') or find('মোট ব্যবহারযোগ্য ব্যালেন্স'): break
            back()
            if P not in sh('shell', 'dumpsys', 'window', 'windows')[:400000]: start()
def step(n, fresh=True):
    def d(f):
        try:
            if fresh and rows and rows[-1][0] not in SETUP: home()
            r = f(); say(n, r is not False, '' if r is not False else 'unexpected result')
        except Exception as e:
            say(n, False, str(e)[:300]); k = re.sub(r'\W+', '_', n)[:40]; shot('fail_' + k); open(f'{RES}/fail_{k}.txt', 'w').write(seen())
    return d
def keys(s):
    for c in s: tap({'+': 'Add', '00': '00'}.get(c, c), exact=True, scroll=0)
def goto(route):
    sh('shell', 'am', 'start', '-n', f'{P}/.MainActivity', '--es', 'com.pocketday.pro.ROUTE', route); time.sleep(2.5)
    if find('Enter your PIN') or find('আপনার পিন লিখুন'): pin()
    time.sleep(1.5)
def pin():
    bn = bool(find('৪', exact=True))
    for c in '2468': tap('০১২৩৪৫৬৭৮৯'[int(c)] if bn else c, exact=True, scroll=0)
    time.sleep(2)
sz = re.findall(r'(\d+)x(\d+)', sh('shell', 'wm', 'size'))[-1]; W, H = map(int, sz); device = sh('shell', 'getprop', 'ro.product.model').strip()
sh('shell', 'settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0'); sh('shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1')
for _ in range(60):  # let the launcher settle after boot before testing
    if sh('shell', 'getprop', 'sys.boot_completed').strip() == '1': break
    time.sleep(2)
time.sleep(25 if API >= 30 else 5); nodes()

@step('Android parts: keys, receipt encryption, English and Bengali text reading, PDF, backup, reminders')
def _():
    sh('install', '-r', '-g', f'{OUT}/debug.apk', t=400); sh('install', '-r', f'{OUT}/debug-test.apk', t=400); r = sh('shell', 'am', 'instrument', '-w', f'{P}.test/androidx.test.runner.AndroidJUnitRunner', t=900); open(f'{RES}/instrumented.txt', 'w').write(r)
    for f in ('report.pdf', 'report.png'): sh('pull', f'/sdcard/Android/data/{P}/files/{f}', f'{RES}/{f}')
    sh('uninstall', P + '.test'); sh('uninstall', P); m = re.search(r'OK \((\d+) tests?\)', r)
    if not m: raise AssertionError(re.sub(r'\s+', ' ', ' '.join(re.findall(r'(?:Error in|Failure|Exception|AssertionError)[^\n]*', r)))[:280] or r[-280:])
@step('Airplane mode is on before installing')
def _():
    if API >= 30: sh('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable')
    else: sh('root'); time.sleep(3); sh('shell', 'settings', 'put', 'global', 'airplane_mode_on', '1'); sh('shell', 'am', 'broadcast', '-a', 'android.intent.action.AIRPLANE_MODE', '--ez', 'state', 'true')
    time.sleep(3); return '1' in sh('shell', 'settings', 'get', 'global', 'airplane_mode_on')
@step('Signed release installs on a clean device')
def _(): return 'Success' in sh('install', f'{OUT}/PocketDay-Pro.apk', t=400)
@step('Installed app does not hold the internet permission')
def _(): d = sh('shell', 'dumpsys', 'package', P); open(f'{RES}/permissions.txt', 'w').write('\n'.join(sorted(set(re.findall(r'android\.permission\.\w+', d))))); return 'android.permission.INTERNET' not in d
@step('First launch and setup work offline')
def _():
    sh('logcat', '-c'); start(); wait('Skip intro', 40); tap('Skip intro'); typ('Full name', 'Shamim'); tap('Next', exact=True); tap('Next', exact=True); tap('Next', exact=True)
    wait('New PIN', cls='EditText'); typ('New PIN', '2468'); typ('Enter it again', '2468'); shot('setup_pin'); tap('Finish', exact=True); time.sleep(4)
    for _ in range(3):
        if find('Allow', exact=True): tap('Allow', exact=True, scroll=0); time.sleep(1)
    shot('after_setup'); wait('Total Available Balance', 30)
@step('Screenshots are blocked by default')
def _():
    from PIL import Image; import io
    raw = sh('exec-out', 'screencap', '-p', b=True)
    if len(raw) < 100: return True
    try: i = Image.open(io.BytesIO(raw)).convert('L')
    except Exception: return True
    return i.getextrema()[1] < 40 or len(i.crop((0, 200, W, H - 200)).getcolors(300) or []) == 1
@step('Salary of 50,000 is recorded with the keypad')
def _(): tap('Add', exact=True, scroll=0); tap('Income. Money'); wait('Amount'); [tap(k, exact=True, scroll=0) for k in ('5', '00', '00')]; tap('Salary', exact=True); tap('Save'); wait('৳50,000')
@step('Expense typed as 17,000 + 500 is saved as 17,500, once, after a double tap')
def _():
    tap('Add', exact=True, scroll=0); tap('Expense. Money'); wait('Amount'); keys(['1', '7', '00', '0', '+', '5', '00']); tap('Food & Dining', exact=True); r = find('Save')[-1]; b = box(r); x, y = (b[0] + b[2]) // 2, (b[1] + b[3]) // 2
    sh('shell', f'input tap {x} {y} & input tap {x} {y}'); time.sleep(2); wait('৳32,500')
@step('Records survive force stop, and the app asks for the PIN')
def _(): sh('shell', 'am', 'force-stop', P); start(); wait('Enter your PIN', 30); assert '৳' not in seen(), 'amount visible on the lock screen'; pin(); wait('৳32,500')
@step('Wrong PIN is refused')
def _():
    sh('shell', 'am', 'force-stop', P); start(); wait('Enter your PIN', 30); [tap('1', exact=True, scroll=0) for _ in range(4)]; time.sleep(2); wait('not correct'); pin(); wait('Total Available Balance')
@step('Update to a newer version keeps every record')
def _():
    assert 'Success' in sh('install', '-r', f'{OUT}/upgrade.apk', t=400); time.sleep(4)
    for _ in range(3):
        start()
        if find('Enter your PIN'): break
    wait('Enter your PIN', 30); pin(); wait('৳32,500'); return 'versionCode=2' in sh('shell', 'dumpsys', 'package', P)
@step('Receipt is read offline, corrected and saved once')
def _():
    from PIL import Image, ImageDraw, ImageFont
    i = Image.new('RGB', (1000, 900), 'white'); d = ImageDraw.Draw(i); f = ImageFont.truetype('assets/fonts/Inter-Regular.ttf', 48)
    for k, s in enumerate(['SHWAPNO', 'Date: 15/01/2025', 'Rice 5kg   450.00', 'Egg 12   180.00', 'Grand Total   630.00']): d.text((70, 90 + k * 110), s, fill='black', font=f)
    i.save('/tmp/receipt.jpg'); sh('push', '/tmp/receipt.jpg', '/sdcard/Download/receipt.jpg'); sh('shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', 'file:///sdcard/Download/receipt.jpg'); time.sleep(2)
    tap('Add', exact=True, scroll=0); tap('Scan receipt. Fill'); wait('Choose an image'); tap('Choose an image'); time.sleep(3)
    if not find('receipt.jpg'):
        for s in ('Show roots', ): tap(s, scroll=0)
        tap('Downloads', scroll=0); time.sleep(1.5)
    tap('receipt.jpg,', scroll=2) if find('receipt.jpg,') else tap('receipt.jpg', exact=True, scroll=2); wait('Read receipt', 25); tap('Read receipt'); wait('Check the details', 60); s = seen(); assert 'SHWAPNO' in s and '630' in s, 'text not read: ' + s[:200]
    typ_total = find('Total', cls='EditText')[0]; b = box(typ_total); touch((b[0] + b[2]) // 2, (b[1] + b[3]) // 2); [sh('shell', 'input', 'keyevent', '67') for _ in range(8)]; sh('shell', 'input', 'text', '500'); sh('shell', 'input', 'keyevent', '111'); time.sleep(.6)
    tap('Continue', exact=True); wait('New transaction'); tap('Save ৳500'); time.sleep(3); wait('৳32,000')
@step('Force stop after saving the receipt keeps it')
def _(): sh('shell', 'am', 'force-stop', P); start(); wait('Enter your PIN', 30); pin(); wait('৳32,000')
@step('Database file on disk is encrypted', fresh=False)
def _():
    sh('root'); time.sleep(4); sh('wait-for-device'); l = sh('shell', f'find /data/data/{P} /data/user/0/{P} -name "pocketday.db*" 2>/dev/null').split(); open(f'{RES}/dbfiles.txt', 'w').write(' '.join(l)); assert l, 'database file not found'
    b = sh('exec-out', 'dd', 'if=' + [x for x in l if x.endswith('.db')][0], 'bs=16', 'count=1', b=True)[:16]; open(f'{RES}/dbfiles.txt', 'a').write('\n' + b.hex() + ' ' + repr(b[:40])); return len(b) == 16 and b'SQLite format' not in b
@step('Lock after leaving the app')
def _(): sh('shell', 'input', 'keyevent', '3'); time.sleep(2); start(); wait('Enter your PIN', 20); pin(); wait('Total Available Balance')
@step('Home screen fills real cards for the six featured themes')
def _():
    goto('Security'); tap('Block screenshots'); back()
    goto('Profile'); shot('screen_profile'); goto('Wallets'); shot('screen_wallets')
    for n in ('Hologram', 'Midnight', 'Lime', 'Lagoon', 'Violet', 'Sand'):
        goto('Themes'); tap(f'{n}. ', scroll=3); time.sleep(1.5); tap('Apply suggested layout', scroll=0); tap('Apply', exact=True, scroll=0); time.sleep(1); goto('Wallets'); tap('Home', exact=True, scroll=0); time.sleep(3.5); shot('theme_' + n.lower())
        assert re.search(r'Total Available Balance.{0,40}৳[0-9]', seen()), n
@step('Bengali interface')
def _(): goto('Settings'); tap('বাংলা', scroll=0); time.sleep(1.5); assert 'সেটিংস' in seen(); shot('bengali_settings'); goto('Wallets'); tap('হোম', exact=True, scroll=0); time.sleep(2); assert 'মোট ব্যবহারযোগ্য ব্যালেন্স' in seen(); shot('bengali_home'); goto('Statistics'); shot('bengali_statistics'); goto('Wallets'); tap('হোম', exact=True, scroll=0)
@step('All main tools open without a crash')
def _():
    bad = []
    for r in ('Budgets', 'Goals', 'Loans', 'Investments', 'Calendar', 'Recurring', 'Reports', 'Insights', 'Calculators', 'Categories', 'Backup', 'Receipts', 'Trips', 'Splits', 'Rates', 'Bin', 'Transactions', 'Notifications', 'Customize'):
        goto(r); s = seen(); shot('screen_' + r.lower())
        if 'সমস্যা হয়েছে' in s or 'had a problem' in s or len(s) < 80: bad.append(r)
    assert not bad, str(bad)
@step('No crash in the system log')
def _(): l = sh('logcat', '-d', '-b', 'crash,main'); open(f'{RES}/logcat.txt', 'w').write(l[-400000:]); c = [x for x in l.splitlines() if 'FATAL EXCEPTION' in x or ('Fatal signal' in x and P[:15] in x)]; assert not c, c[0]
@step('Log contains no amounts, names or PIN')
def _(): l = sh('logcat', '-d', '--pid=' + sh('shell', 'pidof', P).strip()); return 'SHWAPNO' not in l and 'Shamim' not in l and '2468' not in l
n = sum(1 for r in rows if r[1]); open(f'{RES}/report.md', 'w').write(f'## {device}, Android API {API}, signed release\n\n| Check | Result | Note |\n| --- | --- | --- |\n' + ''.join(f"| {a} | {'Pass' if b else 'FAIL'} | {c.replace('|', '/')} |\n" for a, b, c in rows)); print(n, 'of', len(rows)); sys.exit(0 if n == len(rows) else 1)
