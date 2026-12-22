from pathlib import Path
from playwright.sync_api import sync_playwright
source=(Path(__file__).resolve().parents[2]/'extension/src/shared/dom.js').read_text().replace('export function pageTask','function pageTask',1)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'],timeout=10000)
    page=browser.new_page()
    def fixture(html,url):
        page.set_content(html)
        page.evaluate("(()=>{const location=new URL("+repr(url)+");"+source+'\nwindow.task=pageTask})()')
    def task(mode,target=None,**kw):return page.evaluate('(p)=>window.task(p)',{'mode':mode,'target':target,**kw})
    def found(target):return task('resolve',target)['found']
    def click(target):page.evaluate('(target)=>window.task({mode:"element",target}).click()',target)
    fixture('''<main><form>
    <label for="new-website">Product URL *</label><input id="new-website" type="url">
    <label for="new-title">Product Title *</label><input id="new-title">
    <label for="new-summary">Product Summary *</label><input id="new-summary">
    <label for="new-category">Category</label><select id="new-category"><option>Choose automatically</option><option>AI Chat &amp; Agents</option></select>
    <label for="new-pricing">Product pricing</label><select id="new-pricing"><option>Free</option><option>Freemium</option><option>Paid</option></select>
    <label for="new-tags">Tags</label><input id="new-tags">
    <label for="new-description">Product Description *</label><textarea id="new-description"></textarea>
    <button type="button" onclick="document.querySelector('[role=dialog]').hidden=false">Submit Product</button></form></main>
    <div role="dialog" hidden><h2>Confirm product submission</h2><button>Cancel</button><button onclick="document.body.innerHTML='Your product has been submitted'">Confirm</button></div>''','https://curateclick.com/submit?package=free')
    for key,value in {'website':'https://example.test','title':'Example','summary':'Short summary','tags':'ai-tools, developer-api','description':'A longer product description.'}.items():
        target='curateclick='+key;assert found(target),target
        assert task('fill',target,value=value)['ok'],target
        assert task('verifyValue',target,value=value)['ok'],target
    for key,value in [('category','AI Chat & Agents'),('pricing','Paid')]:
        target='curateclick='+key;assert task('select',target,value=value)['ok'];assert task('verifyValue',target,value=value)['ok']
    assert page.locator('#new-summary').input_value()=='Short summary'
    assert page.locator('#new-description').input_value()=='A longer product description.'
    click('curateclick=submit');assert found('curateclick=confirm');click('curateclick=confirm');assert task('receipt')['found']
    fixture('<div role="dialog"><h2>Confirm paid listing</h2><p>Purchase for $9</p><button>Confirm</button></div>','https://curateclick.com/submit');assert not found('curateclick=confirm')
    print('PASS CurateClick: dynamic form IDs, separate summary/description, tags, native selects, confirmation, paid-dialog rejection')
    fixture('<header><a href="/submit">Submit product</a><span>A</span><a href="/login">Login</a></header>','https://noonlaunch.com/');assert not found('noonlaunch=session');assert not found('noonlaunch=submit-link')
    fixture('<header><a href="/submit">Submit product</a><span>M</span></header>','https://noonlaunch.com/');assert found('noonlaunch=session');assert found('noonlaunch=submit-link')
    fixture('''<header><a href="/submit">Submit product</a><button aria-label="Account">M</button></header><main>
    <label>Website <span>Autofill from site</span><input type="url"></label><label>Product name<input></label>
    <label>Tagline <span>0 / 70</span><input></label><label>Description <span>0 / 600</span><textarea></textarea></label><button>Next</button></main>''','https://noonlaunch.com/submit')
    for key,val in [('website','https://example.test'),('name','Example'),('tagline','Useful product tagline'),('description','Full description')]:
        target='noonlaunch=product-'+key;assert found(target),target;assert task('fill',target,value=val)['ok']
    assert not found('noonlaunch=free-plan');assert page.locator('input[type=url]').input_value()=='https://example.test'
    fixture('<main><h2>Step 2 of 2</h2><h3>Launch plan</h3><button>Free</button><button>Paid</button></main>','https://noonlaunch.com/submit');assert found('noonlaunch=free-plan');assert not found('noonlaunch=product-website')
    print('PASS NoonLaunch: signed-out rejection, authenticated navigation, required fields, screen guard')
    fixture('<header><button aria-label="Account">A</button></header><section><input id="pro-website"><button>Analyze My Website</button></section>','https://shipgrowth.dev/submit/free-submit');assert found('shipgrowth=session');assert found('shipgrowth=analyze')
    fixture('''<header><button aria-label="Account">A</button></header><button>Submit</button><section><h2>Choose How to Publish</h2><div class="cards"><div id="free"><h3>Free – Queue</h3><div><span>$0</span></div><div><button role="combobox" aria-controls="slot-menu" aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');document.getElementById('slot-menu').hidden=false">Pick a publish date</button></div><button id="free-submit" disabled onclick="document.body.innerHTML='<h2>Your listing has been scheduled</h2>'">Submit</button></div><div><h3>Basic</h3><button>Publish Basic – $9.99</button></div><div><h3>Pro</h3><button>Publish Pro – $29.99</button></div></div></section><div id="slot-menu" role="listbox" hidden><div role="option" aria-disabled="true">Nov 10 – (3/3)</div><div role="option">Nov 11 – (3/3)</div><div role="option" data-disabled>Nov 12 – (1/3)</div><div role="option" onclick="const c=document.querySelector('[role=combobox]');c.innerText=this.innerText;c.setAttribute('aria-expanded','false');document.getElementById('slot-menu').hidden=true;document.getElementById('free-submit').disabled=false">Nov 16 – (1/3)</div><div role="option">Nov 17 – (2/3)</div></div>''','https://shipgrowth.dev/submit/example')
    assert found('shipgrowth=queue-dropdown');assert not found('shipgrowth=free-publish');click('shipgrowth=queue-dropdown');assert task('resolve','shipgrowth=available-slot')['optionLabel']=='Nov 16 – (1/3)';assert not found('shipgrowth=free-publish');click('shipgrowth=available-slot');assert task('resolve','shipgrowth=queue-dropdown')['slotText']=='Nov 16 – (1/3)';assert found('shipgrowth=free-publish');assert page.evaluate("window.task({mode:'element',target:'shipgrowth=free-publish'}).id")=='free-submit';click('shipgrowth=free-publish');assert task('receipt')['found'];assert not found('shipgrowth=free-publish')
    print('PASS ShipGrowth: Analyze, queue scan, full/disabled rejection, exact free Submit, no paid click, receipt')
    fixture('<main><div><div></div><div>'+''.join('<div><button>Step '+str(i)+'</button></div>' for i in range(1,8))+'</div></div></main>','https://www.directree.io/submit');assert task('resolve','xpath=/html/body/main/div/div[2]/div[7]/button')['label']=='Step 7'
    print('PASS Directree: requested exact Step 9 XPath')
    browser.close()
