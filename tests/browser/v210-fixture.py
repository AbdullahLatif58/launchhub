from pathlib import Path
from playwright.sync_api import sync_playwright
source=(Path(__file__).resolve().parents[2]/'extension/src/shared/dom.js').read_text().replace('export function pageTask','function pageTask',1)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'],timeout=10000)
    page=browser.new_page()
    def fixture(html,url):
        page.set_content(html)
        page.evaluate("(()=>{const location=new URL("+repr(url)+");"+source+'\nwindow.task=pageTask})()')
    def task(mode,target=None):return page.evaluate('(p)=>window.task(p)',{'mode':mode,'target':target})
    variants=[
        '''<label><input type="checkbox">Has Free Plan</label><label><input type="checkbox" checked>Has Free Trial</label>''',
        '''<label for="changed-plan">Has Free Plan</label><input id="changed-plan" type="checkbox" style="width:1px;height:1px;opacity:0;position:absolute" checked><div><button type="button" role="checkbox" aria-checked="false" aria-label="Has Free Trial" onclick="this.setAttribute('aria-checked',String(this.getAttribute('aria-checked')!=='true'))">Has Free Trial</button></div>''',
        '''<div><button type="button" role="checkbox" aria-checked="false" onclick="const b=this.getAttribute('aria-checked')!=='true';this.setAttribute('aria-checked',String(b));this.nextElementSibling.checked=b;">X</button><input type="checkbox" style="width:1px;height:1px;opacity:0;position:absolute"><span>Has Free Plan</span></div><div><button type="button" data-state="unchecked" aria-label="Has Free Trial" onclick="this.dataset.state=this.dataset.state==='checked'?'unchecked':'checked'">Has Free Trial</button></div>'''
    ]
    # No generated ID is used by the locator. Hidden mirrors and independent
    # checkbox states are tested across both true/false values.
    variants[2]=variants[2].replace('>X</button>','><svg width="12" height="12"></svg></button>')
    total=0
    for html in variants:
        fixture('<form>'+html+'</form>','https://aipulse.fyi/submit')
        for free in (True,False):
            for trial in (True,False):
                for target,wanted in [('boolean=Has Free Plan',free),('boolean=Has Free Trial',trial)]:
                    before=task('booleanState',target);assert before['ok'],(target,before,html)
                    if before['checked']!=wanted:page.evaluate('(target)=>window.task({mode:"element",target}).click()',target)
                    assert task('booleanState',target)=={'ok':True,'checked':wanted}
                total+=1
        page.evaluate("document.querySelector('form').insertAdjacentHTML('beforeend','<label><input type=checkbox>Has Free Plan</label>')")
        assert not task('booleanState','boolean=Has Free Plan')['ok']
    for html in ['<a href="/dashboard/listings/new">+ New listing</a><button>Create listing</button>','<button>Create listing</button>']:
        fixture(html,'https://findasaas.com/dashboard')
        assert task('findasaasSession')['listingReady']
        assert task('resolve','findasaas=new-listing')['found']
    fixture('<button>Continue with Google</button>','https://findasaas.com/login')
    assert task('findasaasSession')['login'] and not task('findasaasSession')['authenticated']
    assert not task('resolve','findasaas=new-listing')['found']
    fixture('<button>New listing</button><button>New listing</button>','https://findasaas.com/dashboard')
    assert not task('findasaasSession')['authenticated']
    fixture('<button>New listing</button>','https://unrelated.test/dashboard')
    assert not task('resolve','findasaas=new-listing')['found']
    browser.close()
print(f'PASS: {total} pricing combinations across three DOM structures; duplicate rejection; dashboard link/button, signed-out, ambiguous and foreign-origin checks')
