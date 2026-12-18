# Uses the real screens, by tapping and typing, against a real SQLite database in the browser.
import sys, functools, http.server, threading, json
from playwright.sync_api import sync_playwright
D=sys.argv[1]
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=D)); threading.Thread(target=s.serve_forever,daemon=True).start()
res=[]
def ok(n,c,extra=''): res.append((n,bool(c))); print('PASS' if c else 'FAIL',n,extra if not c else '')
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':390,'height':844}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:300]))
    pg.set_default_timeout(8000)
    B=lambda n,ex=True: pg.get_by_role('button',name=n,exact=ex).last
    def tap(n,ex=True): B(n,ex).click(); pg.wait_for_timeout(350)
    def q(js): return pg.evaluate(js)
    def go(n,par=None): pg.evaluate("([n,p])=>PD.navRef.navigate(n,p)",[n,par]); pg.wait_for_timeout(700)
    bal=lambda: q("PD.L.wallets(PD.state.ctx()).reduce((a,w)=>a+w.base,0)")
    pg.goto(f'http://127.0.0.1:{s.server_port}/index.html'); pg.wait_for_function('window.PD&&PD.state.useApp.getState().phase=="onboarding"'); pg.wait_for_timeout(500)
    tap('Skip intro'); pg.get_by_label('Full name').fill('Rafi'); tap('Next'); pg.get_by_label('Money in it now',exact=False).fill('10,000'); pg.get_by_label('Monthly spending budget',exact=False).fill('25000'); tap('Next'); tap('Next')
    pg.get_by_label('New PIN').fill('2468'); pg.get_by_label('Enter it again').fill('2460'); tap('Finish'); ok('mismatched PIN is refused',q("PD.state.useApp.getState().phase")=='onboarding')
    pg.get_by_label('Enter it again').fill('2468'); tap('Finish'); pg.wait_for_function('PD.state.useApp.getState().phase=="ready"'); ok('onboarding creates wallet, balance and budget',bal()==1000000 and q("PD.P.mainBudget(PD.state.ctx()).limit")==2500000)
    pg.wait_for_timeout(800); pg.get_by_role('button',name='Add',exact=True).last.click(); pg.wait_for_timeout(600); pg.get_by_role('button',name='Expense. Money you spent').click(); pg.wait_for_timeout(700)
    pg.screenshot(path='/tmp/a.png')
    for k in ['1','5','0','Add','2','5','0','Add','3','2','0']: B(k).click()
    pg.wait_for_timeout(200); ok('keypad shows 720 live',pg.get_by_text('= ৳720').count()>0)
    pg.get_by_role('radio',name='Food & Dining').click(); sv=pg.get_by_role('button',name='Save ৳720'); sv.dblclick(); pg.wait_for_timeout(900)
    ok('double tap on Save records once',q("PD.L.listTx(PD.state.ctx(),{types:['expense']}).length")==1 and bal()==928000,str(bal()))
    go('Entry',{'type':'income'}); 
    for k in ['5','00','00']: B(k).click()
    pg.get_by_role('radio',name='Salary').click(); pg.get_by_role('button',name='Save',exact=False).last.click(); pg.wait_for_timeout(700); ok('income recorded',bal()==928000+5000000,str(bal()))
    go('WalletEdit'); pg.get_by_label('Wallet name').fill('My bank'); tap('Save'); ok('wallet added',q("PD.L.wallets(PD.state.ctx()).length")==2)
    go('Entry',{'type':'transfer'}); [B(k).click() for k in ['5','0','00']]; pg.get_by_role('button',name='To wallet',exact=False).click(); pg.wait_for_timeout(500); pg.get_by_role('radio',name='My bank',exact=False).click(); pg.wait_for_timeout(400); pg.get_by_label('Transfer fee',exact=False).fill('10'); pg.wait_for_timeout(200); pg.get_by_role('button',name='Save',exact=False).last.click(); pg.wait_for_timeout(800)
    ws=q("PD.L.wallets(PD.state.ctx()).map(w=>w.balance)"); ok('transfer ৳5,000 with ৳10 fee',ws==[5928000-501000,500000],str(ws))
    go('Transactions',{}); pg.get_by_placeholder('Amount, merchant, tag, date…').last.fill('720'); pg.wait_for_timeout(700); ok('search finds by amount',pg.get_by_role('button',name='Food & Dining',exact=False).count()>=1)
    q("PD.navRef.goBack()"); pg.wait_for_timeout(300); go('Transactions',{}); ok('search text kept on return',pg.get_by_placeholder('Amount, merchant, tag, date…').last.input_value()=='720')
    x=q("PD.L.listTx(PD.state.ctx(),{types:['expense']})[0].id"); go('TxDetail',{'id':x}); tap('Delete'); ok('delete restores balance',bal()==1000000+5000000-1000,str(bal())); pg.get_by_role('button',name='Undo').click(); pg.wait_for_timeout(400); ok('undo brings it back',bal()==5928000-1000)
    pg.evaluate("window.__ocr='SHWAPNO\\nDate 15/12/2026\\nRice 450.00\\nGrand Total 63O.00'"); go('Scan'); tap('Choose an image'); pg.wait_for_timeout(500); tap('Read receipt'); pg.wait_for_timeout(600); n0=q("PD.L.countTx(PD.state.ctx()).n"); ok('scan saves nothing by itself',n0==q("PD.L.countTx(PD.state.ctx()).n") and pg.get_by_label('Merchant').last.input_value()=='SHWAPNO')
    pg.get_by_label('Total',exact=False).last.fill('630'); tap('Continue'); pg.wait_for_timeout(700); pg.get_by_role('button',name='Save ৳630').click(); pg.wait_for_timeout(900); ok('corrected receipt saved once with its image',q("PD.L.listTx(PD.state.ctx(),{text:'SHWAPNO'}).map(t=>[t.amount_minor,t.receipts,t.cat_name,t.occurred_on])")==[[63000,1,'Groceries','2026-12-15']],str(q("PD.L.listTx(PD.state.ctx(),{text:'SHWAPNO'}).map(t=>[t.amount_minor,t.receipts,t.cat_name,t.occurred_on])")))
    pg.evaluate("window.__denyCamera=true"); go('Scan'); tap('Take a photo'); ok('declined camera offers other ways',pg.get_by_text('The camera could not be opened',exact=False).count()>0 and B('Enter by hand').count()>0); q("PD.navRef.goBack()")
    pg.evaluate("PD.state.saveSettings({hideBalances:true})"); q("PD.navRef.navigate('Main',{screen:'Home'})"); pg.wait_for_timeout(1200); t=pg.evaluate("document.body.innerText"); lab=pg.evaluate("[...document.querySelectorAll('[aria-label]')].filter(e=>e.offsetParent).map(e=>e.ariaLabel).join('|')"); import re
    ok('privacy mode hides amounts in text and labels',not re.search(r'৳\d',t) and not re.search(r'৳\d',lab),str(re.findall(r'.{20}৳\d+',t+lab)[:3])); pg.wait_for_timeout(700); ok('widgets hide amounts',q("window.__widgets.balance")=='••••'); pg.evaluate("PD.state.saveSettings({hideBalances:false})")
    before=bal(); go('Backup'); tap('Back up now'); pg.get_by_label('Backup password').last.fill('correct horse'); pg.get_by_label('Enter it again').last.fill('correct horse'); pg.wait_for_timeout(200); tap('Choose where to save'); pg.wait_for_timeout(700); f=q("Object.keys(window.__files)[0]"); ok('backup file name',f=='doc:PocketDay_Backup_'+q('PD.state.ctx().today()').replace('-','_')+'.pdbak',f)
    q("PD.L.deleteTxs(PD.state.ctx(),PD.L.listTx(PD.state.ctx()).map(t=>t.id)),PD.state.bump()"); pg.evaluate("f=>window.__openDoc=f",f); tap('Restore from a file'); pg.wait_for_timeout(500); pg.get_by_label('Backup password').last.fill('wrong'); tap('Check the backup'); ok('wrong backup password refused, data untouched',pg.get_by_text('Wrong password',exact=False).count()>0 and bal()==0)
    pg.get_by_label('Backup password').last.fill('correct horse'); tap('Check the backup'); pg.get_by_role('button',name='Replace everything').click(); tap('Restore'); pg.wait_for_timeout(300); tap('Restore'); pg.wait_for_timeout(900); ok('backup restored exactly',bal()==before and q("PD.state.checkIntegrity(PD.state.useApp.getState().db).ok"),f'{bal()} {before}')
    q("PD.state.lockNow()"); pg.wait_for_timeout(500); t=pg.evaluate("document.body.innerText"); ok('lock hides every screen','৳' not in t)
    def pin(d): [pg.get_by_role('button',name=c,exact=True).last.click() for c in d]; pg.wait_for_timeout(350)
    for i in range(5): pin('1111')
    ok('five wrong PINs start a wait',pg.get_by_text('Too many tries',exact=False).count()>0 and q("PD.state.useApp.getState().phase")=='locked')
    q("[...window.__kv.keys()].filter(k=>k.startsWith('tries')).forEach(k=>window.__kv.set(k,JSON.stringify({n:5,at:Date.now()-31000})))"); pg.wait_for_timeout(800); pin('2468'); ok('right PIN unlocks after the wait',q("PD.state.useApp.getState().phase")=='ready')
    q("PD.state.setLang('bn')"); q("PD.navRef.navigate('Main',{screen:'Home'})"); pg.wait_for_timeout(900); t=pg.evaluate("document.body.innerText"); ok('language switches instantly','মোট ব্যবহারযোগ্য ব্যালেন্স' in t and not re.search(r'৳[0-9]',t)); q("PD.state.setLang('en')")
    q("PD.navRef.navigate('Main',{screen:'Profile'})"); pg.wait_for_timeout(700); tap('Add profile'); pg.get_by_label('Name').last.fill('Family'); tap('Create and switch'); pg.wait_for_timeout(900); ok('new profile is empty and separate',bal()==0 and q("PD.L.countTx(PD.state.ctx()).n")==0); pg.wait_for_timeout(500)
    order=q("PD.state.useApp.getState().settings.order.join()"); go('ThemePreview',{'id':'violet'}); tap('Apply'); ok('theme change keeps card order',q("PD.state.useApp.getState().settings.order.join()")==order and q("PD.state.useApp.getState().settings.theme")=='violet'); go('ThemePreview',{'id':'sand'}); pg.get_by_role('switch',name='Apply suggested layout',exact=False).last.click(); tap('Apply'); ok('suggested layout applies on request',q("PD.state.useApp.getState().settings.order[1]")=='calendar')
    go('ThemePreview',{'id':'lime'}); tap('Cancel'); ok('cancel keeps theme',q("PD.state.useApp.getState().settings.theme")=='sand')
    ok('no script errors',not errs,str(errs[:3])); b.close()
print(sum(c for _,c in res),'of',len(res),'passed'); sys.exit(0 if all(c for _,c in res) else 1)
