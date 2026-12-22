"""Optional local Chromium fixture. No external network or actual submission."""
from pathlib import Path
from playwright.sync_api import sync_playwright
source=(Path(__file__).resolve().parents[2]/'extension/src/shared/dom.js').read_text().replace('export function pageTask','function pageTask',1)
html='''<!doctype html><html><body><form><label for="changing-plan">Has Free Plan</label><input id="changing-plan" style="position:absolute;opacity:0;width:1px;height:1px" type="checkbox" checked><div><button type="button" role="checkbox" aria-label="Has Free Trial" aria-checked="true" onclick="this.setAttribute('aria-checked',String(this.getAttribute('aria-checked')!=='true'))">Has Free Trial</button></div></form></body></html>'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'],timeout=10000)
    page=browser.new_page()
    page.set_content(html)
    # Supply a synthetic location only inside the local fixture. No website is loaded.
    page.evaluate("(()=>{const location=new URL('https://aipulse.fyi/submit');"+source+'\nwindow.task=pageTask})()')
    def state(target):return page.evaluate('(target)=>window.task({mode:"booleanState",target})',target)
    def apply(target,wanted):
        before=state(target);assert before['ok'],before
        if before['checked']!=wanted:page.evaluate('(target)=>window.task({mode:"element",target}).click()',target)
        assert state(target)=={'ok':True,'checked':wanted}
    for free in [True,False]:
        for trial in [True,False]:
            apply('boolean=Has Free Plan',free);apply('boolean=Has Free Trial',trial)
            assert state('boolean=Has Free Plan')['checked']==free and state('boolean=Has Free Trial')['checked']==trial
    page.evaluate("document.querySelector('form').insertAdjacentHTML('beforeend','<label><input type=checkbox>Has Free Plan</label>')")
    assert not state('boolean=Has Free Plan')['ok']
    browser.close()
print('PASS: four independent AI Pulse checkbox combinations, generated ID independence, ambiguity rejection (synthetic Chromium fixture)')
