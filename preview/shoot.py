# Drives the preview: onboarding, then every screen, recording crashes and screenshots.
import sys, asyncio, json, http.server, threading, functools
from playwright.sync_api import sync_playwright
D=sys.argv[1]; OUT=sys.argv[2]; LANG=sys.argv[3] if len(sys.argv)>3 else 'en'; W=int(sys.argv[4]) if len(sys.argv)>4 else 390
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
h=functools.partial(Q,directory=D)
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),h); threading.Thread(target=s.serve_forever,daemon=True).start()
SEED=open('preview/seed.js').read()
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':W,'height':844},device_scale_factor=1)
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:200]+' '+(e.stack or '')[:500])); pg.on('console',lambda m: errs.append('console: '+m.text[:400]) if m.type=='error' else None)
    pg.goto(f'http://127.0.0.1:{s.server_port}/index.html'); pg.wait_for_timeout(4000)
    if errs: print('startup',errs[:4])
    pg.wait_for_function('window.PD&&PD.state.useApp.getState().phase!="boot"',timeout=20000); pg.wait_for_timeout(700)
    pg.screenshot(path=f'{OUT}/onboard1.png')
    if LANG=='bn': pg.evaluate("PD.state.setLang('bn')")
    pg.get_by_role('button').filter(has_text='Skip intro' if LANG=='en' else 'পরিচিতি বাদ দিন').click(); pg.wait_for_timeout(300); pg.screenshot(path=f'{OUT}/onboard2.png')
    pg.locator('input').first.fill('Shamim'); 
    nx='Next' if LANG=='en' else 'পরবর্তী'
    for i in range(3): pg.get_by_role('button',name=nx,exact=True).click(); pg.wait_for_timeout(250); pg.screenshot(path=f'{OUT}/onboard{3+i}.png')
    pg.get_by_role('button',name='Skip for now' if LANG=='en' else 'এখন নয়').click(); pg.wait_for_function('PD.state.useApp.getState().phase=="ready"'); pg.wait_for_timeout(900)
    pg.screenshot(path=f'{OUT}/home_empty.png'); print('after onboarding',errs); errs.clear()
    ids=pg.evaluate(SEED); pg.wait_for_timeout(1200); pg.screenshot(path=f'{OUT}/home.png')
    only=set(sys.argv[5].split(',')) if len(sys.argv)>5 else None
    R=[('Statistics',None),('Wallets',None),('Profile',None)]
    for n,_ in R:
        if only and n not in only: continue
        pg.evaluate("n=>PD.navRef.navigate('Main',{screen:n})",n); pg.wait_for_timeout(900); pg.screenshot(path=f'{OUT}/{n}.png')
        if errs: print(n,errs[:3]); errs.clear()
    S=['Transactions','Entry','Scan','Receipts','Bin','Budgets','BudgetEdit','Goals','GoalEdit','Loans','LoanEdit','Recurring','RecurringEdit','Calendar','Investments','AssetEdit','Insights','Notifications','Reports','Calculators','Rates','Categories','Templates','Splits','SplitEdit','Trips','TripEdit','ProfileEdit','Themes','Customize','Security','Settings','Backup','WalletEdit',('TxDetail','tx'),('Wallet','wallet'),('Goal','goal'),('Loan','loan'),('Asset','asset'),('Trip','trip'),('EntryTransfer','x')]
    for x in S:
        n,k=(x,None) if isinstance(x,str) else x
        if only and n not in only: continue
        r='Entry' if n=='EntryTransfer' else n
        par={'id':ids.get(k)} if k and k!='x' else ({'type':'transfer'} if k else None)
        pg.evaluate("([n,p])=>PD.navRef.navigate(n,p)",[r,par]); pg.wait_for_timeout(650); pg.screenshot(path=f'{OUT}/{n}.png')
        over=pg.evaluate("()=>{const w=innerWidth;let m=0;document.querySelectorAll('[dir=auto]').forEach(e=>{const r=e.getBoundingClientRect();if(r.width&&r.right>w+2&&r.top>=0&&r.top<innerHeight){let q=e,s=false;while(q=q.parentElement){const o=getComputedStyle(q).overflowX;if(o==='auto'||o==='scroll'){if(q.scrollWidth>q.clientWidth+2&&q.clientWidth<=w){s=true;break}}}if(!s)m++}});return m}")
        bad=pg.get_by_text('This screen had a problem').count()
        if errs or bad or over: print(n,'CRASH' if bad else '','overflow' if over else '',errs[:2]); errs.clear()
        pg.evaluate("PD.navRef.canGoBack()&&PD.navRef.goBack()"); pg.wait_for_timeout(250)
    pg.evaluate("PD.navRef.navigate('Main',{screen:'Home'})")
    for t in ['midnight','lime','lagoon','violet','sand']:
        if only and 'themes' not in only: break
        pg.evaluate("t=>PD.state.saveSettings({theme:t,order:PD.layout(t),hidden:PD.state.DEFAULTS.hidden.filter(h=>!PD.layout(t).slice(0,3).includes(h))})",t); pg.wait_for_timeout(1300); pg.screenshot(path=f'{OUT}/theme_{t}.png')
        if errs: print(t,errs[:2]); errs.clear()
    b.close()
print('done')
